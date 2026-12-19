/**
 * 무비 타임라인 온디바이스 절차적 폴리(Foley) 효과음 합성 및 16비트 PCM RIFF WAV 인코더.
 *
 * - 외부 음원 파일 의존 없이 상업 이용이 100% 자유로운 자체 물리 모델 파형(빗소리·발걸음·타격·시계·바람)을
 *   사전 할당된 Float32Array 버퍼에서 합성해 표준 `.wav` 바이너리와 DataURL을 즉시 생성한다.
 */
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type MovieSfxPresetId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export const MOVIE_AUDIO_SAMPLE_RATE = 22_050;
export const MAX_MOVIE_AUDIO_SECONDS = 120;

function nextLcg(seed: number): number {
  return (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
}

function lcgSigned(seed: number): number {
  return (seed / 2_147_483_648) - 1;
}

function renderClipSfxIntoMix(options: {
  readonly mix: Float32Array;
  readonly startSample: number;
  readonly sampleCount: number;
  readonly sampleRate: number;
  readonly preset: MovieSfxPresetId;
  readonly fadeIn: boolean;
  readonly fadeOut: boolean;
  readonly reversed: boolean;
  readonly seedBase: number;
}): void {
  const { mix, startSample, sampleCount, sampleRate, preset, fadeIn, fadeOut, reversed } = options;
  if (sampleCount <= 0 || preset === "none") return;

  let rng = (options.seedBase ^ 0x9e3779b9) >>> 0;
  let lpState = 0;
  let bpState = 0;
  const fadeSamples = Math.min(Math.floor(sampleCount * 0.25), Math.floor(sampleRate * 0.35));

  for (let i = 0; i < sampleCount; i += 1) {
    const dstIdx = startSample + i;
    if (dstIdx < 0 || dstIdx >= mix.length) break;

    const localIdx = reversed ? sampleCount - 1 - i : i;
    const tSec = localIdx / sampleRate;
    rng = nextLcg(rng);
    const white = lcgSigned(rng);

    let sample: number;
    if (preset === "rain") {
      lpState = lpState * 0.86 + white * 0.14;
      const dropGate = (rng & 0x03ff) === 7 ? 0.28 : 0;
      sample = lpState * 0.32 + dropGate * Math.sin(2 * Math.PI * 1_420 * tSec);
    } else if (preset === "footstep") {
      const stepPeriod = 0.55;
      const phase = tSec % stepPeriod;
      const env = phase < 0.11 ? Math.exp(-phase * 38) : 0;
      lpState = lpState * 0.78 + white * 0.22;
      sample = env * (Math.sin(2 * Math.PI * 92 * phase) * 0.55 + lpState * 0.35);
    } else if (preset === "impact") {
      const env = tSec < 0.85 ? Math.exp(-tSec * 6.2) : 0;
      const sweepHz = 42 + 135 * Math.exp(-tSec * 14);
      const crack = tSec < 0.045 ? white * Math.exp(-tSec * 70) * 0.5 : 0;
      sample = env * Math.sin(2 * Math.PI * sweepHz * tSec) * 0.72 + crack;
    } else if (preset === "clock") {
      const beat = tSec % 0.5;
      const isTick = Math.floor(tSec * 2) % 2 === 0;
      const freq = isTick ? 2_150 : 1_680;
      const env = beat < 0.03 ? Math.exp(-beat * 145) : 0;
      sample = env * Math.sin(2 * Math.PI * freq * beat) * 0.52;
    } else {
      const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.42 * tSec);
      lpState = lpState * (0.93 - lfo * 0.06) + white * 0.09;
      bpState = bpState * 0.88 + (lpState - bpState) * 0.18;
      sample = bpState * (0.45 + 0.35 * lfo);
    }

    let gain = 1;
    if (fadeIn && fadeSamples > 0 && i < fadeSamples) {
      gain *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    }
    if (fadeOut && fadeSamples > 0 && i > sampleCount - fadeSamples) {
      const rem = sampleCount - i;
      gain *= 0.5 * (1 - Math.cos((Math.PI * rem) / fadeSamples));
    }

    mix[dstIdx] = (mix[dstIdx] ?? 0) + sample * gain;
  }
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i);
  }
}

/**
 * 무비 타임라인의 전체 클립 효과음·페이드·역방향·배속을 합성해 표준 16비트 PCM `.wav` 바이트를 생성한다.
 */
export function synthesizeMovieTimelineWavBytes(
  timeline: StoryMovieTimelineState,
  sampleRate = MOVIE_AUDIO_SAMPLE_RATE,
): Uint8Array {
  const safeRate = Number.isFinite(sampleRate)
    ? Math.max(8_000, Math.min(44_100, Math.round(sampleRate)))
    : MOVIE_AUDIO_SAMPLE_RATE;
  const durationSec = totalMovieTimelineDurationSec(timeline);
  if (!Number.isFinite(durationSec) || durationSec > MAX_MOVIE_AUDIO_SECONDS) {
    throw new RangeError("Movie soundtrack exceeds supported duration");
  }
  const totalSec = Math.max(0.5, durationSec);
  const totalSamples = Math.max(1, Math.round(totalSec * safeRate));
  const mix = new Float32Array(totalSamples);

  let cursorSamples = 0;
  timeline.clips.forEach((clip, idx) => {
    const durSec = effectiveClipDurationSec(clip);
    const clipSamples = Math.max(1, Math.round(durSec * safeRate));
    renderClipSfxIntoMix({
      mix,
      startSample: cursorSamples,
      sampleCount: clipSamples,
      sampleRate: safeRate,
      preset: clip.sfxPresetId,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      reversed: clip.reversed,
      seedBase: (idx + 1) * 7919,
    });
    cursorSamples += clipSamples;
  });

  const dataBytes = totalSamples * 2;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);

  writeAscii(wav, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(wav, 8, "WAVE");
  writeAscii(wav, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(wav, 36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < totalSamples; i += 1) {
    const softClipped = Math.tanh(mix[i] ?? 0);
    const pcm = Math.max(-32_768, Math.min(32_767, Math.round(softClipped * 30_000)));
    view.setInt16(44 + i * 2, pcm, true);
  }
  return wav;
}

export function encodeWavBytesToDataUrl(wavBytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x4000;
  for (let offset = 0; offset < wavBytes.length; offset += chunk) {
    const sub = wavBytes.subarray(offset, Math.min(wavBytes.length, offset + chunk));
    for (let i = 0; i < sub.length; i += 1) bin += String.fromCharCode(sub[i] ?? 0);
  }
  return `data:audio/wav;base64,${btoa(bin)}`;
}

export function triggerStoryWavDownload(filename: string, wavBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(wavBytes.byteLength);
    copy.set(wavBytes);
    const blob = new Blob([copy.buffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
