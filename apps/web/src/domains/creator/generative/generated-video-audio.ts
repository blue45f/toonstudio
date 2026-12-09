import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { assertLipSyncActive, readLipSyncAudio } from "../animation/lip-sync-audio";
import { LIP_SYNC_MAX_AUDIO_BYTES, LIP_SYNC_MAX_DURATION_SEC, validateLipSyncAudio, type LipSyncAudio } from "../animation/lip-sync-model";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.audio", ko, en);
const MIB = 1024 * 1024;
const FRAME_EPSILON = 0.000001;
const MIX_CHUNK_FRAMES = 65536;
export const GENERATED_VIDEO_AUDIO_LIMITS = Object.freeze({
  sampleRate: 48000 as const, channels: 2 as const, maxTracks: 4, maxSourceSeconds: LIP_SYNC_MAX_DURATION_SEC,
  maxFileBytes: LIP_SYNC_MAX_AUDIO_BYTES, maxSourcePcmBytes: 128 * MIB, maxOutputSeconds: 240,
  maxOutputPcmBytes: 48 * MIB, maxTotalPcmBytes: 176 * MIB, maxVolume: 2,
});
export interface GeneratedVideoAudioTrack extends LipSyncAudio {
  readonly id: string;
  readonly timelineStartSec: number;
  readonly sourceStartSec: number;
  readonly sourceEndSec: number;
  readonly volume: number;
  readonly provenance?: StudioMediaProvenance;
}
/** 컨테이너에 넣기 전의 PCM이다. WebM에는 별도의 실제 Opus 인코딩이 필요하다. */
export interface GeneratedVideoAudioMix {
  readonly pcmS16Le: Uint8Array<ArrayBuffer>;
  readonly sampleRate: 48000;
  readonly channels: 2;
  readonly durationSec: number;
  readonly sampleFrames: number;
  readonly clippedSampleCount: number;
}
export interface GeneratedVideoAudioPcmBudget {
  readonly sourcePcmBytes: number;
  readonly outputPcmBytes: number;
  readonly peakPcmBytes: number;
  readonly sampleFrames: number;
}

function outputFrames(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > GENERATED_VIDEO_AUDIO_LIMITS.maxOutputSeconds) throw new RangeError(t("오디오를 배치할 영상 길이는 0초 초과, 4분 이하여야 해요.", "The audio timeline must be longer than zero and no longer than four minutes."));
  return Math.max(1, Math.ceil(durationSec * GENERATED_VIDEO_AUDIO_LIMITS.sampleRate - FRAME_EPSILON));
}
/** WAV 미리듣기의 PCM 복사까지 예약하므로 출력 파일 하나의 크기보다 엄격한 메모리 한도다. */
export function generatedVideoAudioPcmBudget(sourcePcmBytes: number, totalOutputSec: number): GeneratedVideoAudioPcmBudget {
  const sampleFrames = outputFrames(totalOutputSec); const outputPcmBytes = sampleFrames * 4;
  if (!Number.isSafeInteger(sourcePcmBytes) || sourcePcmBytes < 0 || sourcePcmBytes > GENERATED_VIDEO_AUDIO_LIMITS.maxSourcePcmBytes) throw new RangeError(t("해독한 원본 오디오 합계는 128MiB 이하여야 해요. 파일이나 구간을 줄여 주세요.", "Decoded source audio must total at most 128 MiB. Use fewer or shorter files."));
  const peakPcmBytes = sourcePcmBytes + outputPcmBytes * 2;
  if (outputPcmBytes > GENERATED_VIDEO_AUDIO_LIMITS.maxOutputPcmBytes || peakPcmBytes > GENERATED_VIDEO_AUDIO_LIMITS.maxTotalPcmBytes) throw new RangeError(t("원본·혼합·WAV 미리듣기의 총 PCM이 176MiB를 넘어요. 영상 길이나 원본 파일을 줄여 주세요.", "Source, mix and WAV preview PCM exceed 176 MiB. Shorten the video or reduce the source files."));
  return { sourcePcmBytes, outputPcmBytes, peakPcmBytes, sampleFrames };
}
export function generatedVideoAudioSourcePcmBytes(tracks: readonly LipSyncAudio[]): number {
  const buffers = new Set<ArrayBufferLike>(); let total = 0;
  for (const track of tracks) for (const channel of track.channels) {
    if (!(channel instanceof Float32Array)) throw new TypeError(t("오디오 PCM 채널 형식이 올바르지 않아요.", "The audio PCM channel format is invalid."));
    if (!buffers.has(channel.buffer)) { buffers.add(channel.buffer); total += channel.buffer.byteLength; }
  }
  return total;
}
function validateSource(track: LipSyncAudio): void {
  validateLipSyncAudio(track);
  if (!(track.blob instanceof Blob) || !track.blob.size || track.blob.size > GENERATED_VIDEO_AUDIO_LIMITS.maxFileBytes) throw new RangeError(t("원본 오디오 파일은 24MiB 이하여야 해요.", "Each original audio file must be at most 24 MiB."));
}
/** 범위를 넘는 오디오는 잘라서 성공시키지 않는다. 사용자가 in/out 또는 배치를 고쳐야 한다. */
export function validateGeneratedVideoAudioTracks(tracks: readonly GeneratedVideoAudioTrack[], totalOutputSec: number): void {
  outputFrames(totalOutputSec);
  if (tracks.length > GENERATED_VIDEO_AUDIO_LIMITS.maxTracks) throw new RangeError(t("대사·효과음은 최대 4개까지 배치할 수 있어요.", "Place at most four dialogue or sound-effect tracks."));
  const ids = new Set<string>();
  for (const track of tracks) {
    validateSource(track);
    if (track.provenance) studioMediaProvenanceSchema.parse(track.provenance);
    if (!track.id.trim() || ids.has(track.id)) throw new TypeError(t("오디오 트랙 ID가 비어 있거나 중복됐어요.", "An audio track ID is empty or duplicated."));
    ids.add(track.id);
    if (![track.timelineStartSec, track.sourceStartSec, track.sourceEndSec, track.volume].every(Number.isFinite)) throw new TypeError(t("오디오 시작·구간·음량은 정상 숫자여야 해요.", "Audio placement, trim and volume must be finite numbers."));
    if (track.sourceStartSec < 0 || track.sourceEndSec <= track.sourceStartSec || track.sourceEndSec > track.durationSec + 1e-9) throw new RangeError(t("오디오 원본 구간은 파일 안에서 시작보다 끝이 늦어야 해요.", "The audio source range must end after it starts, within the file."));
    if (track.timelineStartSec < 0 || track.timelineStartSec + track.sourceEndSec - track.sourceStartSec > totalOutputSec + 1e-9) throw new RangeError(t("오디오가 영상 범위를 벗어나요. 시작 위치 또는 원본 끝을 직접 줄여 주세요.", "Audio extends beyond the video. Adjust its placement or source end."));
    if (track.volume < 0 || track.volume > GENERATED_VIDEO_AUDIO_LIMITS.maxVolume) throw new RangeError(t("오디오 음량은 0~2배 사이여야 해요.", "Audio volume must be between zero and two times."));
  }
  generatedVideoAudioPcmBudget(generatedVideoAudioSourcePcmBytes(tracks), totalOutputSec);
}
function yieldAudioWork(signal?: AbortSignal): Promise<void> {
  assertLipSyncActive(signal);
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); if (signal?.aborted) reject(new DOMException("Aborted", "AbortError")); else resolve(); }, 0);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
/** 파일 해독은 기존 실제 Web Audio 경로를 재사용하며 파일 원본과 읽은 PCM을 보존한다. */
export async function readGeneratedVideoAudio(file: File, signal?: AbortSignal): Promise<GeneratedVideoAudioTrack> {
  const audio = await readLipSyncAudio(file, signal); assertLipSyncActive(signal); validateSource(audio);
  if (generatedVideoAudioSourcePcmBytes([audio]) > GENERATED_VIDEO_AUDIO_LIMITS.maxSourcePcmBytes) throw new RangeError(t("해독한 오디오 원본이 128MiB를 넘어요.", "Decoded source audio exceeds 128 MiB."));
  for (const channel of audio.channels) for (let start = 0; start < channel.length; start += 262144) {
    assertLipSyncActive(signal);
    for (let i = start; i < Math.min(channel.length, start + 262144); i++) if (!Number.isFinite(channel[i])) throw new TypeError(t("오디오 파일에 손상된 PCM 샘플이 있어요.", "The audio file contains damaged PCM samples."));
    if (start + 262144 < channel.length) await yieldAudioWork(signal);
  }
  assertLipSyncActive(signal);
  return { ...audio, id: crypto.randomUUID(), timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: audio.durationSec, volume: 1 };
}
interface MixTrack {
  readonly startFrame: number; readonly endFrame: number; readonly sourceRate: number; readonly sourceStartSec: number;
  readonly timelineStartSec: number; readonly firstSourceSample: number; readonly lastSourceSample: number;
  readonly left: Float32Array; readonly right: Float32Array; readonly volume: number;
}
function sourceValue(channel: Float32Array, position: number, first: number, last: number): number {
  const at = Math.max(first, Math.min(last, position)); const index = Math.floor(at); const fraction = at - index;
  const a = channel[index]; const b = channel[Math.min(last, index + 1)];
  if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) throw new TypeError(t("사용할 오디오 구간에 손상된 PCM 샘플이 있어요.", "The selected audio range contains damaged PCM samples."));
  return a + (b - a) * fraction;
}
function activeIntervals(tracks: readonly MixTrack[]): { start: number; end: number }[] {
  const result: { start: number; end: number }[] = [];
  for (const track of [...tracks].sort((a, b) => a.startFrame - b.startFrame)) {
    if (!track.volume || track.startFrame >= track.endFrame) continue;
    const last = result.at(-1);
    if (last && track.startFrame <= last.end) last.end = Math.max(last.end, track.endFrame);
    else result.push({ start: track.startFrame, end: track.endFrame });
  }
  return result;
}
/** 48kHz 표본 시각에 선형 보간한다. in/start 포함·out/end 제외, 겹침 합산 뒤 한 번만 포화시킨다. */
export async function mixGeneratedVideoAudio(tracks: readonly GeneratedVideoAudioTrack[], totalOutputSec: number, signal?: AbortSignal): Promise<GeneratedVideoAudioMix> {
  assertLipSyncActive(signal); validateGeneratedVideoAudioTracks(tracks, totalOutputSec);
  const budget = generatedVideoAudioPcmBudget(generatedVideoAudioSourcePcmBytes(tracks), totalOutputSec); const sampleRate = GENERATED_VIDEO_AUDIO_LIMITS.sampleRate;
  const prepared: MixTrack[] = tracks.map((track) => {
    const left = track.channels[0]; if (!left) throw new TypeError(t("오디오 채널이 없어요.", "The audio channel is missing."));
    const first = Math.ceil(track.sourceStartSec * track.sampleRate - FRAME_EPSILON);
    const last = Math.min(left.length - 1, Math.ceil(track.sourceEndSec * track.sampleRate - FRAME_EPSILON) - 1);
    if (last < first) throw new RangeError(t("원본 오디오 구간은 최소 한 표본 이상이어야 해요.", "The source audio range must contain at least one sample."));
    return { startFrame: Math.max(0, Math.ceil(track.timelineStartSec * sampleRate - FRAME_EPSILON)), endFrame: Math.min(budget.sampleFrames, Math.ceil((track.timelineStartSec + track.sourceEndSec - track.sourceStartSec) * sampleRate - FRAME_EPSILON)), sourceRate: track.sampleRate, sourceStartSec: track.sourceStartSec,
      timelineStartSec: track.timelineStartSec, firstSourceSample: first, lastSourceSample: last, left, right: track.channels[1] ?? left, volume: track.volume };
  });
  await yieldAudioWork(signal); assertLipSyncActive(signal);
  const pcmS16Le = new Uint8Array(new ArrayBuffer(budget.outputPcmBytes)); const view = new DataView(pcmS16Le.buffer); let clippedSampleCount = 0;
  for (const interval of activeIntervals(prepared)) for (let block = interval.start; block < interval.end; block += MIX_CHUNK_FRAMES) {
    assertLipSyncActive(signal);
    for (let frame = block; frame < Math.min(interval.end, block + MIX_CHUNK_FRAMES); frame++) {
      let left = 0; let right = 0;
      for (const track of prepared) {
        if (!track.volume || frame < track.startFrame || frame >= track.endFrame) continue;
        const position = (track.sourceStartSec + frame / sampleRate - track.timelineStartSec) * track.sourceRate;
        left += sourceValue(track.left, position, track.firstSourceSample, track.lastSourceSample) * track.volume;
        right += sourceValue(track.right, position, track.firstSourceSample, track.lastSourceSample) * track.volume;
      }
      if (Math.abs(left) > 1) clippedSampleCount++;
      if (Math.abs(right) > 1) clippedSampleCount++;
      const normalizedLeft = Math.max(-1, Math.min(1, left)); const normalizedRight = Math.max(-1, Math.min(1, right));
      view.setInt16(frame * 4, Math.round(normalizedLeft * (normalizedLeft < 0 ? 32768 : 32767)), true);
      view.setInt16(frame * 4 + 2, Math.round(normalizedRight * (normalizedRight < 0 ? 32768 : 32767)), true);
    }
    if (block + MIX_CHUNK_FRAMES < interval.end) await yieldAudioWork(signal);
  }
  assertLipSyncActive(signal);
  return { pcmS16Le, sampleRate, channels: 2, durationSec: budget.sampleFrames / sampleRate, sampleFrames: budget.sampleFrames, clippedSampleCount };
}
/** 출력과 동일한 PCM을 표준 RIFF/WAVE PCM16으로 감싸 미리듣기에 사용한다. */
export function generatedVideoAudioWave(mix: GeneratedVideoAudioMix): Blob {
  if (mix.sampleRate !== 48000 || mix.channels !== 2 || !Number.isSafeInteger(mix.sampleFrames) || mix.sampleFrames < 1 || mix.sampleFrames > 48000 * 240 || mix.pcmS16Le.byteLength !== mix.sampleFrames * 4 || !Number.isFinite(mix.durationSec) || Math.abs(mix.durationSec - mix.sampleFrames / 48000) > 1 / 48000) throw new TypeError(t("혼합된 PCM의 길이나 형식이 올바르지 않아요.", "The mixed PCM length or format is invalid."));
  const header = new ArrayBuffer(44); const view = new DataView(header);
  const ascii = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  ascii(0, "RIFF"); view.setUint32(4, mix.pcmS16Le.byteLength + 36, true); ascii(8, "WAVE"); ascii(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, 48000, true); view.setUint32(28, 48000 * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, mix.pcmS16Le.byteLength, true);
  return new Blob([header, mix.pcmS16Le], { type: "audio/wav" });
}
