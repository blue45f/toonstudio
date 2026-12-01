/**
 * VRM 라이브 ARKit 52-블렌드셰이프 / MediaPipe 표정 스냅 · 한국어 바이젬(Viseme) 대사 립싱크 ·
 * 페이스락(Face-Lock) 캐릭터 비율 앵커 엔진.
 *
 * - 모든 수치 입력은 유한성(`Number.isFinite`)과 안전 범위를 검증하며, 비유한 목표 시선은 현재 시선으로 폴백한다.
 * - 한국어 대사는 `NFC` 정규화 후 한글 자모(양순 초성 + 겹받침 포함 양순 종성 6종 + 음운 정확 모음)를
 *   타이밍이 맞물린 입모양(`aa`, `oh`, `ou`, `ee`, `ih`, `closed`)으로 결정적 분해한다.
 * - 페이스락 비율 검증은 비유한/0/음수 측정값을 정본으로 치환하지 않고 `"unmeasured"`로 fail-closed 판정하며,
 *   미반올림 편차(epsilon `1e-9`)로 `<= 5%` 안전 / `> 8%` 작화 붕괴 경고를 정확히 구분한다.
 */

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const clampRange = (value: number, min: number, max: number, fallback = Math.min(max, Math.max(min, 0))): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

const roundTo = (value: number, digits = 3): number => {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

// === 1. ARKit 52-Blendshape / MediaPipe 표정 스냅 & 시선 지수 감쇠 ===

export const ARKIT_52_BLENDSHAPE_KEYS = Object.freeze([
  "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
  "cheekPuff", "cheekSquintLeft", "cheekSquintRight",
  "eyeBlinkLeft", "eyeBlinkRight", "eyeLookDownLeft", "eyeLookDownRight",
  "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight",
  "eyeLookUpLeft", "eyeLookUpRight", "eyeSquintLeft", "eyeSquintRight",
  "eyeWideLeft", "eyeWideRight",
  "jawForward", "jawLeft", "jawOpen", "jawRight",
  "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft", "mouthFrownRight",
  "mouthFunnel", "mouthLeft", "mouthLowerDownLeft", "mouthLowerDownRight",
  "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthRight",
  "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
  "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight",
  "mouthUpperUpLeft", "mouthUpperUpRight",
  "noseSneerLeft", "noseSneerRight", "tongueOut",
] as const);

export type ArkitBlendshapeKey = (typeof ARKIT_52_BLENDSHAPE_KEYS)[number];
export type ArkitBlendshapeInput = Readonly<Partial<Record<ArkitBlendshapeKey, number>>>;

export type ComicEmotionArchetypeId =
  | "surprise"
  | "anger"
  | "smile"
  | "determination"
  | "sadness"
  | "flustered"
  | "neutral"
  | "wink";

export const COMIC_EMOTION_LABELS_KO: Readonly<Record<ComicEmotionArchetypeId, string>> = Object.freeze({
  surprise: "놀람",
  anger: "분노",
  smile: "미소",
  determination: "결의",
  sadness: "슬픔",
  flustered: "당황",
  neutral: "무표정",
  wink: "윙크",
});

export const ARKIT_SAMPLE_EMOTION_PRESETS: Readonly<Record<ComicEmotionArchetypeId, ArkitBlendshapeInput>> = Object.freeze({
  surprise: Object.freeze({ jawOpen: 0.78, eyeWideLeft: 0.82, eyeWideRight: 0.84, browInnerUp: 0.72, browOuterUpLeft: 0.65, browOuterUpRight: 0.65 }),
  anger: Object.freeze({ browDownLeft: 0.86, browDownRight: 0.88, noseSneerLeft: 0.64, noseSneerRight: 0.62, mouthFrownLeft: 0.55, mouthFrownRight: 0.55, mouthPressLeft: 0.5 }),
  smile: Object.freeze({ mouthSmileLeft: 0.85, mouthSmileRight: 0.84, cheekSquintLeft: 0.52, cheekSquintRight: 0.5 }),
  determination: Object.freeze({ browDownLeft: 0.72, browDownRight: 0.74, jawForward: 0.58, mouthClose: 0.76, eyeSquintLeft: 0.52, eyeSquintRight: 0.54 }),
  sadness: Object.freeze({ browInnerUp: 0.82, mouthFrownLeft: 0.76, mouthFrownRight: 0.78, mouthLowerDownLeft: 0.35, mouthLowerDownRight: 0.35 }),
  flustered: Object.freeze({ browInnerUp: 0.62, eyeLookOutLeft: 0.75, eyeLookOutRight: 0.75, mouthStretchLeft: 0.68, mouthStretchRight: 0.68, mouthFunnel: 0.44 }),
  neutral: Object.freeze({}),
  wink: Object.freeze({ eyeBlinkLeft: 0.92, eyeBlinkRight: 0.05, mouthSmileLeft: 0.62, mouthSmileRight: 0.56 }),
});

const NEUTRAL_EMOTION_CUTOFF = 0.22;

export interface VrmExpressionSnapResult {
  readonly emotionId: ComicEmotionArchetypeId;
  readonly labelKo: string;
  readonly confidence: number;
  readonly scores: Readonly<Record<ComicEmotionArchetypeId, number>>;
  readonly clampedBlendshapes: Readonly<Record<ArkitBlendshapeKey, number>>;
  readonly vrmExpressionWeights: Readonly<{
    readonly happy: number;
    readonly angry: number;
    readonly sad: number;
    readonly surprised: number;
    readonly relaxed: number;
    readonly blinkLeft: number;
    readonly blinkRight: number;
  }>;
}

/** 입력된 ARKit/MediaPipe 블렌드셰이프를 `[0, 1]` 유한값으로 정리하고 8종 만화 표정 원형으로 스냅한다. */
export function snapArkitBlendshapesToEmotion(rawInput: ArkitBlendshapeInput): VrmExpressionSnapResult {
  const clamped = {} as Record<ArkitBlendshapeKey, number>;
  for (const key of ARKIT_52_BLENDSHAPE_KEYS) {
    clamped[key] = roundTo(clamp01(rawInput[key] ?? 0), 4);
  }

  const avg = (a: number, b: number): number => (a + b) * 0.5;
  const eyeWide = avg(clamped.eyeWideLeft, clamped.eyeWideRight);
  const browOuterUp = avg(clamped.browOuterUpLeft, clamped.browOuterUpRight);
  const browDown = avg(clamped.browDownLeft, clamped.browDownRight);
  const noseSneer = avg(clamped.noseSneerLeft, clamped.noseSneerRight);
  const mouthFrown = avg(clamped.mouthFrownLeft, clamped.mouthFrownRight);
  const mouthPress = avg(clamped.mouthPressLeft, clamped.mouthPressRight);
  const mouthSmile = avg(clamped.mouthSmileLeft, clamped.mouthSmileRight);
  const cheekSquint = avg(clamped.cheekSquintLeft, clamped.cheekSquintRight);
  const eyeSquint = avg(clamped.eyeSquintLeft, clamped.eyeSquintRight);
  const eyeLookOut = avg(clamped.eyeLookOutLeft, clamped.eyeLookOutRight);
  const mouthStretch = avg(clamped.mouthStretchLeft, clamped.mouthStretchRight);
  const blinkAsymmetry = Math.abs(clamped.eyeBlinkLeft - clamped.eyeBlinkRight);

  const surprise = clamp01(clamped.jawOpen * 0.4 + eyeWide * 0.35 + clamped.browInnerUp * 0.15 + browOuterUp * 0.1);
  const anger = clamp01(browDown * 0.42 + noseSneer * 0.28 + mouthFrown * 0.16 + mouthPress * 0.14);
  const smile = clamp01(mouthSmile * 0.72 + cheekSquint * 0.28 - blinkAsymmetry * 0.25);
  const determination = clamp01(browDown * 0.32 + clamped.mouthClose * 0.32 + clamped.jawForward * 0.2 + eyeSquint * 0.16 - noseSneer * 0.2);
  const sadness = clamp01(clamped.browInnerUp * 0.45 + mouthFrown * 0.45 + avg(clamped.mouthLowerDownLeft, clamped.mouthLowerDownRight) * 0.1 - clamped.jawOpen * 0.2);
  const flustered = clamp01(eyeLookOut * 0.38 + mouthStretch * 0.32 + clamped.browInnerUp * 0.16 + clamped.mouthFunnel * 0.14);
  const wink = blinkAsymmetry >= 0.45 ? clamp01(blinkAsymmetry * 0.7 + mouthSmile * 0.3) : 0;

  const peakNonNeutral = Math.max(surprise, anger, smile, determination, sadness, flustered, wink);
  // 0.22 미만에서는 무표정이 우세하고, 0.22 이상에서는 비무표정 최고 감정이 정확히 승자가 된다.
  const neutral = peakNonNeutral < NEUTRAL_EMOTION_CUTOFF
    ? clamp01(1 - peakNonNeutral * 2.5)
    : clamp01(NEUTRAL_EMOTION_CUTOFF * (1 - peakNonNeutral));

  const scores: Readonly<Record<ComicEmotionArchetypeId, number>> = Object.freeze({
    surprise: roundTo(surprise, 3),
    anger: roundTo(anger, 3),
    smile: roundTo(smile, 3),
    determination: roundTo(determination, 3),
    sadness: roundTo(sadness, 3),
    flustered: roundTo(flustered, 3),
    neutral: roundTo(neutral, 3),
    wink: roundTo(wink, 3),
  });

  let winner: ComicEmotionArchetypeId = "neutral";
  let winnerScore = scores.neutral;
  for (const id of ["wink", "surprise", "anger", "smile", "determination", "sadness", "flustered", "neutral"] as const) {
    if (scores[id] > winnerScore) {
      winner = id;
      winnerScore = scores[id];
    }
  }

  return Object.freeze({
    emotionId: winner,
    labelKo: COMIC_EMOTION_LABELS_KO[winner],
    confidence: roundTo(clamp01(winnerScore), 3),
    scores,
    clampedBlendshapes: Object.freeze(clamped),
    vrmExpressionWeights: Object.freeze({
      happy: roundTo(clamp01(Math.max(smile, wink * 0.7)), 3),
      angry: roundTo(clamp01(Math.max(anger, determination * 0.5)), 3),
      sad: roundTo(clamp01(sadness), 3),
      surprised: roundTo(clamp01(Math.max(surprise, flustered * 0.6)), 3),
      relaxed: roundTo(clamp01(neutral), 3),
      blinkLeft: roundTo(clamped.eyeBlinkLeft, 3),
      blinkRight: roundTo(clamped.eyeBlinkRight, 3),
    }),
  });
}

export interface GazeTargetVector {
  readonly yaw: number;
  readonly pitch: number;
  readonly depthMeters: number;
}

/**
 * 시선 목표 벡터에 지수 감쇠(exponential damping)를 적용한다.
 * 목표 성분이 비유한(`NaN`/`Infinity`)이면 극단값(-1)이 아니라 현재 시선 성분을 유지한다.
 */
export function dampGazeTargetVector(
  current: GazeTargetVector,
  target: GazeTargetVector,
  dtSec: number,
  dampingLambda = 12,
): GazeTargetVector {
  const safeDt = clampRange(dtSec, 0, 0.25, 0);
  const safeLambda = clampRange(dampingLambda, 0.5, 60, 12);
  const alpha = 1 - Math.exp(-safeLambda * safeDt);

  const curYaw = clampRange(current.yaw, -1, 1, 0);
  const curPitch = clampRange(current.pitch, -1, 1, 0);
  const curDepth = clampRange(current.depthMeters, 0.2, 10, 1.5);

  const tgtYaw = clampRange(target.yaw, -1, 1, curYaw);
  const tgtPitch = clampRange(target.pitch, -1, 1, curPitch);
  const tgtDepth = clampRange(target.depthMeters, 0.2, 10, curDepth);

  return Object.freeze({
    yaw: roundTo(clampRange(curYaw + (tgtYaw - curYaw) * alpha, -1, 1, curYaw), 4),
    pitch: roundTo(clampRange(curPitch + (tgtPitch - curPitch) * alpha, -1, 1, curPitch), 4),
    depthMeters: roundTo(clampRange(curDepth + (tgtDepth - curDepth) * alpha, 0.2, 10, curDepth), 3),
  });
}

// === 2. 한국어 바이젬(Viseme) 말풍선 대사 립싱크 ===

export type KoreanVisemeShape = "aa" | "oh" | "ou" | "ee" | "ih" | "closed";

export interface KoreanVisemeFrame {
  readonly startMs: number;
  readonly endMs: number;
  readonly viseme: KoreanVisemeShape;
  readonly weight: number;
  readonly char: string;
  readonly jamoLabel: string;
}

export interface KoreanDialogueLipSyncTimeline {
  readonly dialogueText: string;
  readonly totalDurationMs: number;
  readonly frames: readonly KoreanVisemeFrame[];
}

const HANGUL_SYLLABLE_START = 0xac00;
const HANGUL_SYLLABLE_END = 0xd7a3;
const CHOSEONG_LIST = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNGSEONG_LIST = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const BILABIAL_INITIAL_INDICES = new Set([6, 7, 8, 17]); // ㅁ, ㅂ, ㅃ, ㅍ
// 양순 단받침(ㅁ 16, ㅂ 17, ㅍ 26) + 양순 겹받침(ㄻ 10, ㄿ 14, ㅄ 18)
const BILABIAL_FINAL_INDICES = new Set([10, 14, 16, 17, 18, 26]);

interface VowelVisemeStep {
  readonly viseme: KoreanVisemeShape;
  readonly weight: number;
}

function mapJungseongToVisemes(jungIdx: number): readonly VowelVisemeStep[] {
  switch (jungIdx) {
    case 0: // ㅏ
    case 2: // ㅑ
      return [{ viseme: "aa", weight: 0.92 }];
    case 1: // ㅐ
    case 3: // ㅒ
    case 5: // ㅔ
    case 7: // ㅖ
      return [{ viseme: "ee", weight: 0.86 }];
    case 4: // ㅓ (비원순 반개모음: 약화된 oh)
    case 6: // ㅕ
      return [{ viseme: "oh", weight: 0.68 }];
    case 8: // ㅗ
    case 12: // ㅛ
      return [{ viseme: "oh", weight: 0.9 }];
    case 9: // ㅘ
      return [{ viseme: "ou", weight: 0.82 }, { viseme: "aa", weight: 0.9 }];
    case 10: // ㅙ
    case 11: // ㅚ [we]
    case 15: // ㅞ
      return [{ viseme: "ou", weight: 0.84 }, { viseme: "ee", weight: 0.86 }];
    case 13: // ㅜ
    case 17: // ㅠ
      return [{ viseme: "ou", weight: 0.9 }];
    case 14: // ㅝ
      return [{ viseme: "ou", weight: 0.84 }, { viseme: "oh", weight: 0.7 }];
    case 16: // ㅟ [wi]
      return [{ viseme: "ou", weight: 0.84 }, { viseme: "ih", weight: 0.88 }];
    case 18: // ㅡ [ɯ] (비원순 평순 모음)
      return [{ viseme: "ih", weight: 0.72 }];
    case 19: // ㅢ
    case 20: // ㅣ
      return [{ viseme: "ih", weight: 0.88 }];
    default:
      return [{ viseme: "aa", weight: 0.85 }];
  }
}

/** 한국어 말풍선 대사 문자열을 `NFC` 정규화 후 자모 분해해 시간축 바이젬 시퀀스로 합성한다. */
export function synthesizeKoreanDialogueVisemes(
  dialogueText: string,
  syllableDurationMs = 130,
): KoreanDialogueLipSyncTimeline {
  const normalizedText = typeof dialogueText === "string" ? dialogueText.normalize("NFC") : "";
  const safeDuration = Math.round(clampRange(syllableDurationMs, 50, 400, 130));
  const frames: KoreanVisemeFrame[] = [];
  let cursorMs = 0;

  for (const ch of normalizedText) {
    const code = ch.charCodeAt(0);
    if (code >= HANGUL_SYLLABLE_START && code <= HANGUL_SYLLABLE_END) {
      const offset = code - HANGUL_SYLLABLE_START;
      const choIdx = Math.floor(offset / 588);
      const jungIdx = Math.floor((offset % 588) / 28);
      const jongIdx = offset % 28;
      const choChar = CHOSEONG_LIST[choIdx] ?? "";
      const jungChar = JUNGSEONG_LIST[jungIdx] ?? "";

      const hasBilabialInitial = BILABIAL_INITIAL_INDICES.has(choIdx);
      const hasBilabialFinal = BILABIAL_FINAL_INDICES.has(jongIdx);
      const vowelSteps = mapJungseongToVisemes(jungIdx);

      const initialMs = hasBilabialInitial ? Math.round(safeDuration * 0.25) : 0;
      const finalMs = hasBilabialFinal ? Math.round(safeDuration * 0.2) : 0;
      const vowelTotalMs = Math.max(30, safeDuration - initialMs - finalMs);

      if (hasBilabialInitial) {
        frames.push(Object.freeze({
          startMs: cursorMs,
          endMs: cursorMs + initialMs,
          viseme: "closed",
          weight: 0.95,
          char: ch,
          jamoLabel: `${choChar}(양순 닫힘)`,
        }));
        cursorMs += initialMs;
      }

      const sliceMs = Math.max(20, Math.round(vowelTotalMs / vowelSteps.length));
      for (let i = 0; i < vowelSteps.length; i += 1) {
        const endMs = i === vowelSteps.length - 1 ? cursorMs + (vowelTotalMs - sliceMs * i) : cursorMs + sliceMs;
        const step = vowelSteps[i]!;
        frames.push(Object.freeze({
          startMs: cursorMs,
          endMs,
          viseme: step.viseme,
          weight: step.weight,
          char: ch,
          jamoLabel: jungChar,
        }));
        cursorMs = endMs;
      }

      if (hasBilabialFinal) {
        frames.push(Object.freeze({
          startMs: cursorMs,
          endMs: cursorMs + finalMs,
          viseme: "closed",
          weight: 0.9,
          char: ch,
          jamoLabel: "종성(양순 닫힘)",
        }));
        cursorMs += finalMs;
      }
      continue;
    }

    if (/[\s,.!?…~·]/u.test(ch)) {
      const pauseMs = /[,.!?…]/u.test(ch) ? Math.round(safeDuration * 0.65) : Math.round(safeDuration * 0.35);
      frames.push(Object.freeze({
        startMs: cursorMs,
        endMs: cursorMs + pauseMs,
        viseme: "closed",
        weight: 1,
        char: ch,
        jamoLabel: "휴지",
      }));
      cursorMs += pauseMs;
    }
  }

  return Object.freeze({
    dialogueText: normalizedText,
    totalDurationMs: cursorMs,
    frames: Object.freeze(frames),
  });
}

/** 특정 재생 시점(ms)에서 활성화된 입모양(Viseme)을 조회한다. */
export function sampleKoreanVisemeAtTime(
  timeline: KoreanDialogueLipSyncTimeline,
  timeMs: number,
): KoreanVisemeShape {
  if (!Number.isFinite(timeMs) || timeMs < 0 || timeline.frames.length === 0) return "closed";
  for (const frame of timeline.frames) {
    if (timeMs >= frame.startMs && timeMs < frame.endMs) {
      return frame.viseme;
    }
  }
  return "closed";
}

// === 3. 페이스락(Face-Lock) 캐릭터 비율 앵커 & 작화 붕괴 편차 감지기 ===

export type FaceLockMetricKey = "eyeLineRatio" | "noseBridgeRatio" | "jawWidthRatio" | "earHeightRatio";
export type FaceLockDriftSeverity = "safe" | "caution" | "drift-warning" | "unmeasured";

export interface FaceProportionRatios {
  readonly eyeLineRatio: number;
  readonly noseBridgeRatio: number;
  readonly jawWidthRatio: number;
  readonly earHeightRatio: number;
}

export interface FaceLockBlueprint {
  readonly characterId: string;
  readonly characterName: string;
  readonly canonicalEpisodeNumber: number;
  readonly ratios: FaceProportionRatios;
}

export interface FaceLockMetricDrift {
  readonly metric: FaceLockMetricKey;
  readonly labelKo: string;
  readonly canonicalValue: number;
  readonly measuredValue: number;
  readonly signedDriftPercent: number;
  readonly absDriftPercent: number;
  readonly severity: FaceLockDriftSeverity;
}

export interface FaceLockDriftReport {
  readonly characterId: string;
  readonly characterName: string;
  readonly episodeNumber: number;
  readonly status: FaceLockDriftSeverity;
  readonly isSafe: boolean;
  readonly withinSafeTolerance: boolean;
  readonly maxDriftPercent: number;
  readonly meanDriftPercent: number;
  readonly metrics: readonly FaceLockMetricDrift[];
  readonly summaryKo: string;
  readonly correctionHintKo: string;
}

export const FACE_LOCK_SAFE_THRESHOLD_PERCENT = 5;
export const FACE_LOCK_WARNING_THRESHOLD_PERCENT = 8;
const FACE_LOCK_MIN_VALID_RATIO = 0.05;
const FACE_LOCK_MAX_VALID_RATIO = 1;
const FACE_LOCK_EPSILON = 1e-9;

const FACE_LOCK_METRIC_LABELS_KO: Readonly<Record<FaceLockMetricKey, string>> = Object.freeze({
  eyeLineRatio: "눈선 높이",
  noseBridgeRatio: "콧대 길이",
  jawWidthRatio: "턱선 폭",
  earHeightRatio: "귀 위치 높이",
});

function sanitizeCanonicalRatio(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return roundTo(clampRange(value, FACE_LOCK_MIN_VALID_RATIO, FACE_LOCK_MAX_VALID_RATIO, fallback), 4);
}

/** 캐릭터의 정본 얼굴 비율 앵커(Face-Lock Blueprint)를 생성한다. */
export function createFaceLockBlueprint(params: {
  readonly characterId: string;
  readonly characterName: string;
  readonly canonicalEpisodeNumber?: number;
  readonly ratios: FaceProportionRatios;
}): FaceLockBlueprint {
  return Object.freeze({
    characterId: params.characterId.trim() || "char-main",
    characterName: params.characterName.trim() || "주인공",
    canonicalEpisodeNumber: Math.max(1, Math.round(clampRange(params.canonicalEpisodeNumber ?? 1, 1, 9999, 1))),
    ratios: Object.freeze({
      eyeLineRatio: sanitizeCanonicalRatio(params.ratios.eyeLineRatio, 0.48),
      noseBridgeRatio: sanitizeCanonicalRatio(params.ratios.noseBridgeRatio, 0.24),
      jawWidthRatio: sanitizeCanonicalRatio(params.ratios.jawWidthRatio, 0.62),
      earHeightRatio: sanitizeCanonicalRatio(params.ratios.earHeightRatio, 0.22),
    }),
  });
}

function classifyUnroundedDriftPercent(unroundedAbsPercent: number): "safe" | "caution" | "drift-warning" {
  if (unroundedAbsPercent <= FACE_LOCK_SAFE_THRESHOLD_PERCENT + FACE_LOCK_EPSILON) return "safe";
  if (unroundedAbsPercent > FACE_LOCK_WARNING_THRESHOLD_PERCENT + FACE_LOCK_EPSILON) return "drift-warning";
  return "caution";
}

/**
 * 회차별 측정 비율과 정본 Face-Lock 앵커를 비교해 작화 편차(`<= 5%` 안전, `> 8%` 경고)를 계산한다.
 * - 비유한·0·음수 측정값 또는 손상된 정본 비율은 정본으로 대체하지 않고 `"unmeasured"`로 fail-closed 판정한다.
 * - `[0.05, 1]` 범위 밖의 측정값은 클램핑으로 오차를 숨기지 않고 `"drift-warning"`으로 판정한다.
 * - 경계 판정은 반올림 이전 원시 편차(epsilon `1e-9`) 기준으로 수행한다.
 */
export function evaluateFaceLockProportionDrift(
  blueprint: FaceLockBlueprint,
  measured: FaceProportionRatios,
  episodeNumber: number,
): FaceLockDriftReport {
  const safeEpisode = Math.max(1, Math.round(clampRange(episodeNumber, 1, 9999, 1)));
  const keys: readonly FaceLockMetricKey[] = [
    "eyeLineRatio",
    "noseBridgeRatio",
    "jawWidthRatio",
    "earHeightRatio",
  ];

  const metrics: FaceLockMetricDrift[] = [];
  let maxDriftPercent = 0;
  let sumDriftPercent = 0;
  let validMetricCount = 0;
  let hasUnmeasured = false;
  let hasDriftWarning = false;
  let hasCaution = false;
  let worstMetric: FaceLockMetricDrift | null = null;

  for (const key of keys) {
    const rawCanonical = blueprint?.ratios?.[key];
    const rawMeasured = measured?.[key];
    const canonicalValid =
      typeof rawCanonical === "number" &&
      Number.isFinite(rawCanonical) &&
      rawCanonical >= FACE_LOCK_MIN_VALID_RATIO &&
      rawCanonical <= FACE_LOCK_MAX_VALID_RATIO;
    const measuredValid = typeof rawMeasured === "number" && Number.isFinite(rawMeasured) && rawMeasured > 0;

    if (!canonicalValid || !measuredValid) {
      hasUnmeasured = true;
      const item: FaceLockMetricDrift = Object.freeze({
        metric: key,
        labelKo: FACE_LOCK_METRIC_LABELS_KO[key],
        canonicalValue: canonicalValid ? roundTo(rawCanonical, 4) : 0,
        measuredValue: measuredValid ? roundTo(rawMeasured, 4) : 0,
        signedDriftPercent: 0,
        absDriftPercent: 100,
        severity: "unmeasured",
      });
      metrics.push(item);
      maxDriftPercent = Math.max(maxDriftPercent, 100);
      if (!worstMetric || worstMetric.severity !== "unmeasured") worstMetric = item;
      continue;
    }

    const unroundedSigned = ((rawMeasured - rawCanonical) / rawCanonical) * 100;
    const unroundedAbs = Math.abs(unroundedSigned);
    const outOfPhysicalBounds = rawMeasured < FACE_LOCK_MIN_VALID_RATIO || rawMeasured > FACE_LOCK_MAX_VALID_RATIO;
    const severity: FaceLockDriftSeverity = outOfPhysicalBounds
      ? "drift-warning"
      : classifyUnroundedDriftPercent(unroundedAbs);

    if (severity === "drift-warning") hasDriftWarning = true;
    else if (severity === "caution") hasCaution = true;

    const absDriftPercent = roundTo(unroundedAbs, 2);
    const signedDriftPercent = roundTo(unroundedSigned, 2);
    const item: FaceLockMetricDrift = Object.freeze({
      metric: key,
      labelKo: FACE_LOCK_METRIC_LABELS_KO[key],
      canonicalValue: roundTo(rawCanonical, 4),
      measuredValue: roundTo(rawMeasured, 4),
      signedDriftPercent,
      absDriftPercent,
      severity,
    });
    metrics.push(item);
    validMetricCount += 1;
    sumDriftPercent += absDriftPercent;
    if (absDriftPercent >= maxDriftPercent) {
      maxDriftPercent = absDriftPercent;
      if (!hasUnmeasured) worstMetric = item;
    }
  }

  const meanDriftPercent = validMetricCount > 0 ? roundTo(sumDriftPercent / validMetricCount, 2) : 100;
  const status: FaceLockDriftSeverity = hasUnmeasured
    ? "unmeasured"
    : hasDriftWarning
      ? "drift-warning"
      : hasCaution
        ? "caution"
        : "safe";
  const isSafe = status === "safe";

  const summaryKo = status === "unmeasured"
    ? `${safeEpisode}화 비율 측정 실패 — 재측정 필요`
    : status === "safe"
      ? `${safeEpisode}화 비율 안정 (최대 편차 ${maxDriftPercent}% · 5% 이내)`
      : status === "caution"
        ? `${safeEpisode}화 미세 편차 주의 (최대 편차 ${maxDriftPercent}%)`
        : `${safeEpisode}화 작화 붕괴 경고 (최대 편차 ${maxDriftPercent}% · 8% 초과)`;

  const correctionHintKo = status === "unmeasured"
    ? `${worstMetric?.labelKo ?? "얼굴 비율"} 측정값이 비어 있거나 범위를 벗어났습니다. 정면 얼굴 랜드마크를 다시 감지해 주세요.`
    : !worstMetric || status === "safe"
      ? "정본 시트와 비율이 잘 맞습니다. 그대로 선화를 진행해도 됩니다."
      : `${worstMetric.labelKo}이(가) 정본(${blueprint.canonicalEpisodeNumber}화)보다 ${worstMetric.signedDriftPercent > 0 ? `+${worstMetric.signedDriftPercent}% 커` : `${worstMetric.signedDriftPercent}% 작아`}졌습니다. 가이드선으로 비율을 맞춰 주세요.`;

  return Object.freeze({
    characterId: blueprint.characterId,
    characterName: blueprint.characterName,
    episodeNumber: safeEpisode,
    status,
    isSafe,
    withinSafeTolerance: isSafe,
    maxDriftPercent,
    meanDriftPercent,
    metrics: Object.freeze(metrics),
    summaryKo,
    correctionHintKo,
  });
}
