/**
 * 모션 웹툰 컷별 대사·BGM 덕킹 엔벨로프(`duckingDb`)·효과음(`sfxCues`) 타임라인 스크럽 및 구간 미리듣기 모델.
 *
 * - 단일 컷(`[0, durationSeconds]`)의 어택·홀드·릴리즈 BGM 게인 오토메이션을 SVG 좌표와 샘플러로 변환한다.
 * - 포인터 드래그 비율(`0~1`)을 플레이헤드 시각(초), 덕킹 감쇠량(`-24dB ~ 0dB`), 효과음 시각(`atSeconds`),
 *   대사 진입 오프셋(`startOffsetSeconds`)으로 정규화한다.
 * - 플레이헤드 현재 위치에서 지정 길이(기본 `1.5`초)만큼의 16-bit RIFF/WAVE 오디오 슬라이스를 합성해
 *   편집 즉시 실시간 미리듣기를 제공한다.
 */

import { synthesizeMotionEpisodeAudio } from "./motion-webtoon-audio-bounce";
import {
  buildEpisodeAudioAutomationCurve,
  clampDuckingDb,
  sampleAudioGainAtTime,
} from "./motion-webtoon-ducking-envelope";
import {
  clampCutDuration,
  type DialogueLine,
  type MotionCut,
  type MotionEpisode,
  type MotionSfxCue,
} from "./motion-webtoon-model";

export const ENVELOPE_SVG_WIDTH = 320;
export const ENVELOPE_SVG_HEIGHT = 88;
export const ENVELOPE_TOP_Y = 14;
export const ENVELOPE_BOTTOM_Y = 74;
export const MIN_SCRUB_DUCKING_DB = -24;

export interface CutEnvelopeSvgPoint {
  readonly atSeconds: number;
  readonly gain: number;
  readonly activeDuckingDb: number;
  readonly ratioX: number;
  readonly ratioY: number;
  readonly svgX: number;
  readonly svgY: number;
}

export interface CutDuckingEnvelopeGeometry {
  readonly durationSeconds: number;
  readonly duckingDb: number;
  readonly points: readonly CutEnvelopeSvgPoint[];
  readonly svgLinePath: string;
  readonly svgAreaPath: string;
  readonly handleRatioX: number;
  readonly handleRatioY: number;
}

export interface CutPlayheadGainSample {
  readonly localSeconds: number;
  readonly durationSeconds: number;
  readonly gain: number;
  readonly gainPercent: number;
  readonly activeDuckingDb: number;
}

function roundCentis(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function singleCutEpisode(cut: MotionCut): MotionEpisode {
  return {
    id: `preview-${cut.id}`,
    titleKo: cut.altKo || "컷 미리듣기",
    titleEn: cut.altEn || "Cut preview",
    characters: [],
    cuts: [cut],
  };
}

/** 덕킹 감쇠량(`[-24, 0]` dB)을 수직 비율(`0` = 상단 `0dB`, `1` = 하단 `-24dB`)로 변환한다. */
export function duckingDbToRatioY(duckingDb: number | undefined): number {
  const clamped = clampDuckingDb(duckingDb);
  return clamp01(Math.abs(clamped) / Math.abs(MIN_SCRUB_DUCKING_DB));
}

/** 수직 포인터 비율(`0~1`)을 `0.5dB` 단위의 덕킹 감쇠량(`[-24, 0]` dB)으로 변환한다. */
export function pointerRatioYToDuckingDb(ratioY: number): number {
  const r = clamp01(ratioY);
  const rawDb = -r * Math.abs(MIN_SCRUB_DUCKING_DB);
  const snapped = Math.round(rawDb * 2) / 2;
  return clampDuckingDb(snapped);
}

/** 수평 포인터 비율(`0~1`)을 컷 로컬 시각(`0.01s` 단위)으로 변환한다. */
export function pointerRatioXToCutSeconds(
  ratioX: number,
  cutDurationSeconds: number,
): number {
  const duration = clampCutDuration(cutDurationSeconds);
  return roundCentis(clamp01(ratioX) * duration);
}

/** 효과음(`sfxCues`) 시작 시각을 `[0, duration - 0.05]` 범위로 클램프한다. */
export function clampSfxCueAtSeconds(
  atSeconds: number,
  cutDurationSeconds: number,
): number {
  const duration = clampCutDuration(cutDurationSeconds);
  const maxAt = Math.max(0, roundCentis(duration - 0.05));
  if (!Number.isFinite(atSeconds) || atSeconds <= 0) return 0;
  return Math.min(maxAt, roundCentis(atSeconds));
}

/** 대사(`dialogues`) 시작 오프셋을 자막 유효 창 `[0, duration - 0.1]` 범위로 클램프한다. */
export function clampDialogueOffsetAtSeconds(
  offsetSeconds: number,
  cutDurationSeconds: number,
): number {
  const duration = clampCutDuration(cutDurationSeconds);
  const maxOffset = Math.max(0, roundCentis(duration - 0.1));
  if (!Number.isFinite(offsetSeconds) || offsetSeconds <= 0) return 0;
  return Math.min(maxOffset, roundCentis(offsetSeconds));
}

/** 특정 효과음 인덱스의 `atSeconds`를 갱신한다. */
export function moveCutSfxCueAtIndex(
  cues: readonly MotionSfxCue[],
  cueIndex: number,
  nextAtSeconds: number,
  cutDurationSeconds: number,
): readonly MotionSfxCue[] {
  if (cueIndex < 0 || cueIndex >= cues.length) return cues;
  const clampedAt = clampSfxCueAtSeconds(nextAtSeconds, cutDurationSeconds);
  return cues.map((cue, idx) =>
    idx === cueIndex ? { ...cue, atSeconds: clampedAt } : cue,
  );
}

/** 특정 대사 인덱스의 `startOffsetSeconds`를 갱신한다. */
export function moveCutDialogueOffsetAtIndex(
  dialogues: readonly DialogueLine[],
  dialogueIndex: number,
  nextOffsetSeconds: number,
  cutDurationSeconds: number,
): readonly DialogueLine[] {
  if (dialogueIndex < 0 || dialogueIndex >= dialogues.length) return dialogues;
  const clampedOffset = clampDialogueOffsetAtSeconds(nextOffsetSeconds, cutDurationSeconds);
  return dialogues.map((line, idx) =>
    idx === dialogueIndex ? { ...line, startOffsetSeconds: clampedOffset } : line,
  );
}

/** 컷의 BGM 덕킹 엔벨로프 SVG 경로와 수직 드래그 핸들 좌표를 생성한다. */
export function buildCutDuckingEnvelopeGeometry(
  cut: MotionCut,
): CutDuckingEnvelopeGeometry {
  const durationSeconds = clampCutDuration(cut.direction.durationSeconds);
  const duckingDb = clampDuckingDb(cut.bgm.duckingDb);
  const keyframes = buildEpisodeAudioAutomationCurve(singleCutEpisode(cut));
  const spanY = ENVELOPE_BOTTOM_Y - ENVELOPE_TOP_Y;

  const points: CutEnvelopeSvgPoint[] = keyframes.map((kf) => {
    const ratioX = clamp01(kf.atSeconds / durationSeconds);
    const ratioY = duckingDbToRatioY(kf.activeDuckingDb);
    const svgX = Math.round(ratioX * ENVELOPE_SVG_WIDTH * 100) / 100;
    const svgY = Math.round((ENVELOPE_TOP_Y + ratioY * spanY) * 100) / 100;
    return {
      atSeconds: kf.atSeconds,
      gain: kf.gain,
      activeDuckingDb: kf.activeDuckingDb,
      ratioX,
      ratioY,
      svgX,
      svgY,
    };
  });

  const safePoints =
    points.length >= 2
      ? points
      : [
          {
            atSeconds: 0,
            gain: 1,
            activeDuckingDb: 0,
            ratioX: 0,
            ratioY: 0,
            svgX: 0,
            svgY: ENVELOPE_TOP_Y,
          },
          {
            atSeconds: durationSeconds,
            gain: 1,
            activeDuckingDb: 0,
            ratioX: 1,
            ratioY: 0,
            svgX: ENVELOPE_SVG_WIDTH,
            svgY: ENVELOPE_TOP_Y,
          },
        ];

  const lineCommands = safePoints.map(
    (pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.svgX} ${pt.svgY}`,
  );
  const svgLinePath = lineCommands.join(" ");
  const svgAreaPath = `${svgLinePath} L ${ENVELOPE_SVG_WIDTH} ${ENVELOPE_SVG_HEIGHT} L 0 ${ENVELOPE_SVG_HEIGHT} Z`;

  let handleRatioX = 0.28;
  if (duckingDb < 0 && safePoints.length >= 3) {
    const attackPt = safePoints[1]!;
    const holdPt = safePoints[2]!;
    handleRatioX = clamp01((attackPt.ratioX + holdPt.ratioX) / 2);
  }
  const handleRatioY = duckingDbToRatioY(duckingDb);

  return {
    durationSeconds,
    duckingDb,
    points: safePoints,
    svgLinePath,
    svgAreaPath,
    handleRatioX,
    handleRatioY,
  };
}

/** 컷 로컬 시각(`localSeconds`)에서의 보간된 BGM 게인 및 유효 덕킹 dB를 반환한다. */
export function sampleCutAudioGainAtLocalTime(
  cut: MotionCut,
  localSeconds: number,
): CutPlayheadGainSample {
  const durationSeconds = clampCutDuration(cut.direction.durationSeconds);
  const clampedLocal = Math.min(durationSeconds, Math.max(0, Number.isFinite(localSeconds) ? localSeconds : 0));
  const curve = buildEpisodeAudioAutomationCurve(singleCutEpisode(cut));
  const sampled = sampleAudioGainAtTime(curve, clampedLocal);
  return {
    localSeconds: roundCentis(clampedLocal),
    durationSeconds,
    gain: sampled.gain,
    gainPercent: Math.round(sampled.gain * 100),
    activeDuckingDb: sampled.activeDuckingDb,
  };
}

function writeWavHeader(
  target: Uint8Array,
  sampleRate: number,
  channels: number,
  dataByteLength: number,
): void {
  const writeTag = (offset: number, tag: string) => {
    for (let i = 0; i < tag.length; i += 1) {
      target[offset + i] = tag.charCodeAt(i) & 0x7f;
    }
  };
  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  const blockAlign = channels * 2;
  writeTag(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeTag(8, "WAVE");
  writeTag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeTag(36, "data");
  view.setUint32(40, dataByteLength, true);
}

/**
 * 플레이헤드 시각(`startLocalSeconds`)부터 `windowSeconds`(기본 `1.5`초) 구간의
 * 실제 BGM 패드 + 덕킹 엔벨로프 + 효과음 스팅어를 16-bit RIFF/WAVE 바이트로 추출한다.
 */
export function sliceCutPreviewWavBytes(
  cut: MotionCut,
  startLocalSeconds: number,
  windowSeconds = 1.5,
): {
  readonly wavBytes: Uint8Array;
  readonly startSeconds: number;
  readonly sliceDurationSeconds: number;
  readonly rmsAmplitude: number;
} {
  const full = synthesizeMotionEpisodeAudio(singleCutEpisode(cut), {
    sampleRate: 22050,
    channels: 1,
  });
  const totalSec = full.durationSec;
  const safeWindow = Math.max(0.25, Math.min(totalSec, windowSeconds));
  const clampedStart = Math.max(0, Math.min(Math.max(0, totalSec - 0.2), startLocalSeconds));
  const startFrame = Math.min(
    full.sampleFrames - 1,
    Math.max(0, Math.floor(clampedStart * full.sampleRate)),
  );
  const endFrame = Math.min(
    full.sampleFrames,
    Math.max(startFrame + 1, Math.ceil((clampedStart + safeWindow) * full.sampleRate)),
  );
  const sliceFrames = endFrame - startFrame;
  const sliceByteLength = sliceFrames * 2;
  const pcmSlice = full.pcmS16Le.subarray(startFrame * 2, endFrame * 2);

  let sumSq = 0;
  const pcmView = new DataView(pcmSlice.buffer, pcmSlice.byteOffset, pcmSlice.byteLength);
  for (let i = 0; i < sliceFrames; i += 1) {
    const norm = pcmView.getInt16(i * 2, true) / 32_768;
    sumSq += norm * norm;
  }
  const rmsAmplitude = Math.round(Math.sqrt(sumSq / Math.max(1, sliceFrames)) * 10000) / 10000;

  const wavBytes = new Uint8Array(44 + sliceByteLength);
  writeWavHeader(wavBytes, full.sampleRate, 1, sliceByteLength);
  wavBytes.set(pcmSlice, 44);

  return {
    wavBytes,
    startSeconds: roundCentis(clampedStart),
    sliceDurationSeconds: roundCentis(sliceFrames / full.sampleRate),
    rmsAmplitude,
  };
}

let previewAudioContext: AudioContext | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeStopTimer: ReturnType<typeof setTimeout> | null = null;

function getPreviewAudioContext(): AudioContext | null {
  if (previewAudioContext) return previewAudioContext;
  try {
    const Ctor =
      globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    previewAudioContext = new Ctor();
    return previewAudioContext;
  } catch {
    return null;
  }
}

/** 진행 중인 타임라인 구간 미리듣기를 즉시 중단한다. */
export function stopCutAudioSlicePreview(): void {
  if (activeStopTimer !== null) {
    clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // 이미 종료된 노드는 무시한다.
    }
    activeBufferSource = null;
  }
}

/**
 * 플레이헤드 현재 위치에서 오디오 슬라이스를 즉시 재생하고 완료 시 `onEnded`를 호출한다.
 * 오디오 장치가 없는 헤드리스 환경에서도 타이머 기반으로 안전하게 종료 콜백을 보장한다.
 */
export async function playCutAudioSlicePreview(
  cut: MotionCut,
  startLocalSeconds: number,
  options: { readonly windowSeconds?: number; readonly onEnded?: () => void } = {},
): Promise<{ readonly sliceDurationSeconds: number; readonly rmsAmplitude: number }> {
  stopCutAudioSlicePreview();
  const slice = sliceCutPreviewWavBytes(cut, startLocalSeconds, options.windowSeconds ?? 1.5);
  const durationMs = Math.max(200, Math.round(slice.sliceDurationSeconds * 1000));

  activeStopTimer = setTimeout(() => {
    activeStopTimer = null;
    activeBufferSource = null;
    options.onEnded?.();
  }, durationMs);

  const ctx = getPreviewAudioContext();
  if (ctx) {
    try {
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const copyBuffer = slice.wavBytes.buffer.slice(
        slice.wavBytes.byteOffset,
        slice.wavBytes.byteOffset + slice.wavBytes.byteLength,
      ) as ArrayBuffer;
      const decoded = await ctx.decodeAudioData(copyBuffer);
      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.connect(ctx.destination);
      activeBufferSource = source;
      source.start(0);
    } catch {
      // 브라우저 자동재생 제한이나 헤드리스 환경에서는 무음 타이머로 안전하게 폴백한다.
    }
  }

  return {
    sliceDurationSeconds: slice.sliceDurationSeconds,
    rmsAmplitude: slice.rmsAmplitude,
  };
}
