/**
 * 도킹형 미니 플립북(2~6프레임) 및 2.5D 스크롤 정지 모션 컷 엔진.
 *
 * - 2..6프레임 델타 벡터 레이어를 문자열 바이트까지 포함한 컷당 512 KiB 이하 예산으로 관리한다.
 * - `once-on-stop` 정지 시점 앵커(`scrollStoppedAtMs`), `ping-pong` 진행 방향 인식 어니언 스킨,
 *   비정형/null 입력 fail-closed 검증, 접근성·저전력·스크롤 속도 잠금을 제공한다.
 */

export const MIN_FLIPBOOK_FRAMES = 2;
export const MAX_FLIPBOOK_FRAMES = 6;
export const MIN_FLIPBOOK_FPS = 4;
export const MAX_FLIPBOOK_FPS = 12;
export const MAX_FLIPBOOK_CUT_BYTES = 512 * 1024;
export const MAX_FLIPBOOK_STROKE_WIDTH_PX = 64;
export const DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC = 40;

export const FLIPBOOK_STRING_LIMITS = Object.freeze({
  maxCutIdChars: 128,
  maxTitleChars: 160,
  maxFrameLabelChars: 80,
  maxStrokeIdChars: 96,
  maxColorCssChars: 64,
});

export const FLIPBOOK_MOTION_PRESETS = [
  "hair-breeze",
  "eye-blink",
  "rain-fall",
  "blade-glint",
  "custom",
] as const;
export type FlipbookMotionPresetId = (typeof FLIPBOOK_MOTION_PRESETS)[number];

export const FLIPBOOK_LOOP_MODES = ["loop", "ping-pong", "once-on-stop"] as const;
export type FlipbookLoopMode = (typeof FLIPBOOK_LOOP_MODES)[number];

export interface FlipbookPoint2D {
  readonly x: number;
  readonly y: number;
}

export interface FlipbookVectorStroke {
  readonly id: string;
  readonly points: readonly FlipbookPoint2D[];
  readonly strokeWidthPx: number;
  readonly colorOklch: string;
  readonly opacity?: number;
}

export interface FlipbookMotionFrame {
  readonly frameIndex: number;
  readonly labelKo: string;
  readonly deltaStrokes: readonly FlipbookVectorStroke[];
  /** 선택적 추가 바이너리/래스터 델타 바이트(예산 초과 검증용). */
  readonly extraPayloadBytes?: number;
}

export interface MiniFlipbookCutSpec {
  readonly cutId: string;
  readonly preset: FlipbookMotionPresetId;
  readonly titleKo: string;
  readonly frames: readonly FlipbookMotionFrame[];
  readonly fps: number;
  readonly loopMode: FlipbookLoopMode;
  readonly heroStaticFrameIndex: number;
  readonly scrollStopVelocityThresholdPxPerSec?: number;
}

export type FlipbookValidationErrorCode =
  | "INVALID_FRAME_COUNT"
  | "INVALID_FPS"
  | "INVALID_LOOP_MODE"
  | "INVALID_HERO_FRAME_INDEX"
  | "INVALID_FRAME_INDEX_SEQUENCE"
  | "DUPLICATE_STROKE_ID"
  | "INVALID_STROKE_COLOR"
  | "STRING_LIMIT_EXCEEDED"
  | "NON_FINITE_FRAME_DATA"
  | "MEMORY_BUDGET_EXCEEDED";

export interface FlipbookSpecValidationResult {
  readonly ok: boolean;
  readonly totalBytes: number;
  readonly budgetBytes: number;
  readonly budgetUtilizationRatio: number;
  readonly errorCode?: FlipbookValidationErrorCode;
  readonly messageKo: string;
}

export type FlipbookStaticFallbackReason =
  | "prefers-reduced-motion"
  | "low-power-device"
  | "paused-by-user"
  | "scrolling-above-threshold"
  | "invalid-spec-budget-exceeded"
  | "invalid-spec-malformed";

export interface FlipbookPlaybackInput {
  readonly spec: MiniFlipbookCutSpec;
  readonly elapsedMs: number;
  /** `once-on-stop` 모드에서 스크롤이 정지한 기준 시각(ms). */
  readonly scrollStoppedAtMs?: number;
  readonly isPlaying: boolean;
  readonly scrollVelocityPxPerSec: number;
  readonly prefersReducedMotion: boolean;
  readonly lowPowerDevice: boolean;
}

export interface FlipbookPlaybackState {
  readonly playbackActive: boolean;
  readonly activeFrameIndex: number;
  readonly currentStepIndex: number;
  readonly pingPongDirection: 1 | -1;
  readonly onceCycleCompleted: boolean;
  readonly heroStaticFrameIndex: number;
  readonly staticFallbackReason: FlipbookStaticFallbackReason | null;
  readonly totalBytes: number;
  readonly budgetBytes: number;
  readonly budgetWithinLimit: boolean;
  readonly statusLabelKo: string;
}

export interface OnionSkinOverlayWeight {
  readonly frameIndex: number;
  readonly role: "previous" | "next";
  readonly distance: number;
  readonly opacity: number;
  readonly tintOklch: string;
}

export interface OnionSkinConfig {
  readonly activeFrameIndex: number;
  readonly frameCount: number;
  readonly loopMode: FlipbookLoopMode;
  readonly enabled: boolean;
  /** `ping-pong` 왕복 방향 판별용 현재 정수 스텝 인덱스(선택). */
  readonly currentStepIndex?: number;
  /** `ping-pong` 진행 방향(`1`: 정방향, `-1`: 역방향, `currentStepIndex` 미전달 시 사용). */
  readonly pingPongDirection?: 1 | -1;
  readonly maxPreviousFrames?: number;
  readonly maxNextFrames?: number;
  readonly baseOpacity?: number;
}

export const ONION_SKIN_TINTS_OKLCH = Object.freeze({
  previousWarm: "oklch(0.66 0.16 44)",
  nextCool: "oklch(0.64 0.12 224)",
});

const STRICT_OKLCH_CSS_RE =
  /^oklch\(\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*\)$/u;

const BYTES_PER_FRAME_HEADER = 96;
const BYTES_PER_STROKE_HEADER = 64;
const BYTES_PER_POINT_F64 = 16;
const TEXT_ENCODER = typeof TextEncoder === "function" ? new TextEncoder() : null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function measureConservativeStringBytes(value: unknown): number {
  if (typeof value !== "string") return 0;
  const utf16Bytes = value.length * 2;
  const utf8Bytes = TEXT_ENCODER ? TEXT_ENCODER.encode(value).length : value.length * 3;
  return Math.max(utf16Bytes, utf8Bytes);
}

/**
 * 미니 플립북 컷(또는 프레임 배열)의 모든 문자열·벡터 좌표·페이로드 바이트를 보수적으로 합산한다.
 */
export function estimateFlipbookCutMemoryBytes(
  input: MiniFlipbookCutSpec | readonly FlipbookMotionFrame[],
): number {
  let total = 256;
  let frames: readonly FlipbookMotionFrame[];

  if (Array.isArray(input)) {
    frames = input;
  } else if (isRecord(input) && Array.isArray(input.frames)) {
    total += measureConservativeStringBytes(input.cutId);
    total += measureConservativeStringBytes(input.preset);
    total += measureConservativeStringBytes(input.titleKo);
    total += measureConservativeStringBytes(input.loopMode);
    frames = input.frames as readonly FlipbookMotionFrame[];
  } else {
    return Number.POSITIVE_INFINITY;
  }

  for (const frame of frames) {
    if (!isRecord(frame) || !Array.isArray(frame.deltaStrokes)) {
      return Number.POSITIVE_INFINITY;
    }
    total += BYTES_PER_FRAME_HEADER + measureConservativeStringBytes(frame.labelKo);
    for (const stroke of frame.deltaStrokes) {
      if (!isRecord(stroke) || !Array.isArray(stroke.points)) {
        return Number.POSITIVE_INFINITY;
      }
      total +=
        BYTES_PER_STROKE_HEADER +
        measureConservativeStringBytes(stroke.id) +
        measureConservativeStringBytes(stroke.colorOklch) +
        stroke.points.length * BYTES_PER_POINT_F64;
    }
    if (frame.extraPayloadBytes !== undefined) {
      if (
        typeof frame.extraPayloadBytes !== "number" ||
        !Number.isFinite(frame.extraPayloadBytes) ||
        frame.extraPayloadBytes < 0
      ) {
        return Number.POSITIVE_INFINITY;
      }
      total += Math.ceil(frame.extraPayloadBytes);
    }
  }
  return total;
}

function validationFail(
  errorCode: FlipbookValidationErrorCode,
  messageKo: string,
  totalBytes = 0,
): FlipbookSpecValidationResult {
  const ratio = Number.isFinite(totalBytes)
    ? Number(Math.min(9.99, totalBytes / MAX_FLIPBOOK_CUT_BYTES).toFixed(4))
    : 1;
  return {
    ok: false,
    totalBytes,
    budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
    budgetUtilizationRatio: ratio,
    errorCode,
    messageKo,
  };
}

/**
 * 미니 플립북 컷 명세가 2~6프레임·4~12fps·문자열 상한·OKLCH 색상·512 KiB 메모리 예산을
 * 만족하는지 예외 없이 fail-closed 검증한다.
 */
export function validateFlipbookCutSpec(spec: MiniFlipbookCutSpec): FlipbookSpecValidationResult {
  const raw: unknown = spec;
  if (!isRecord(raw) || !Array.isArray(raw.frames)) {
    return validationFail("NON_FINITE_FRAME_DATA", "플립북 컷 명세 또는 frames 배열이 올바른 객체 형식이 아닙니다.");
  }

  if (typeof raw.cutId !== "string" || typeof raw.titleKo !== "string" || raw.cutId.trim().length === 0) {
    return validationFail("NON_FINITE_FRAME_DATA", "컷 식별자(cutId)와 제목(titleKo)은 비어 있지 않은 문자열이어야 합니다.");
  }

  const frames = raw.frames as readonly unknown[];
  const frameCount = frames.length;
  if (frameCount < MIN_FLIPBOOK_FRAMES || frameCount > MAX_FLIPBOOK_FRAMES) {
    return validationFail(
      "INVALID_FRAME_COUNT",
      `미니 플립북은 ${MIN_FLIPBOOK_FRAMES}~${MAX_FLIPBOOK_FRAMES}프레임만 허용합니다(현재 ${frameCount}프레임).`,
    );
  }

  if (typeof raw.fps !== "number" || !Number.isFinite(raw.fps) || raw.fps < MIN_FLIPBOOK_FPS || raw.fps > MAX_FLIPBOOK_FPS) {
    return validationFail("INVALID_FPS", `재생 FPS는 ${MIN_FLIPBOOK_FPS}~${MAX_FLIPBOOK_FPS} 범위의 유한 숫자여야 합니다.`);
  }

  if (typeof raw.loopMode !== "string" || !(FLIPBOOK_LOOP_MODES as readonly string[]).includes(raw.loopMode)) {
    return validationFail("INVALID_LOOP_MODE", "지원하지 않는 플립북 루프 모드입니다.");
  }

  if (
    typeof raw.heroStaticFrameIndex !== "number" ||
    !Number.isInteger(raw.heroStaticFrameIndex) ||
    raw.heroStaticFrameIndex < 0 ||
    raw.heroStaticFrameIndex >= frameCount
  ) {
    return validationFail("INVALID_HERO_FRAME_INDEX", "대표 정지 키프레임 인덱스가 프레임 범위를 벗어났습니다.");
  }

  const totalBytes = estimateFlipbookCutMemoryBytes(spec);
  if (!Number.isFinite(totalBytes) || totalBytes > MAX_FLIPBOOK_CUT_BYTES) {
    const labelKib = Number.isFinite(totalBytes) ? `${Math.round(totalBytes / 1024)} KiB` : "비유한 크기";
    return validationFail(
      "MEMORY_BUDGET_EXCEEDED",
      `모션 컷 용량(${labelKib})이 상한(512 KiB)을 초과했습니다.`,
      totalBytes,
    );
  }

  if (
    raw.cutId.length > FLIPBOOK_STRING_LIMITS.maxCutIdChars ||
    raw.titleKo.length > FLIPBOOK_STRING_LIMITS.maxTitleChars
  ) {
    return validationFail("STRING_LIMIT_EXCEEDED", "cutId 또는 titleKo 문자열이 허용 길이 상한을 초과했습니다.", totalBytes);
  }

  const seenStrokeIds = new Set<string>();
  for (let pos = 0; pos < frames.length; pos += 1) {
    const frame = frames[pos];
    if (!isRecord(frame) || !Array.isArray(frame.deltaStrokes) || typeof frame.labelKo !== "string") {
      return validationFail("NON_FINITE_FRAME_DATA", `프레임 #${pos + 1}의 구조가 유효하지 않습니다.`, totalBytes);
    }
    if (frame.frameIndex !== pos) {
      return validationFail(
        "INVALID_FRAME_INDEX_SEQUENCE",
        `프레임 인덱스(${String(frame.frameIndex)})가 배열 위치(${pos})와 일치하지 않습니다.`,
        totalBytes,
      );
    }
    if (frame.labelKo.length > FLIPBOOK_STRING_LIMITS.maxFrameLabelChars) {
      return validationFail("STRING_LIMIT_EXCEEDED", `프레임 #${pos + 1} 라벨이 허용 길이를 초과했습니다.`, totalBytes);
    }

    for (const stroke of frame.deltaStrokes as readonly unknown[]) {
      if (!isRecord(stroke) || !Array.isArray(stroke.points) || typeof stroke.id !== "string" || typeof stroke.colorOklch !== "string") {
        return validationFail("NON_FINITE_FRAME_DATA", `프레임 #${pos + 1} 스트로크 객체가 유효하지 않습니다.`, totalBytes);
      }
      if (stroke.id.trim().length === 0 || stroke.id.length > FLIPBOOK_STRING_LIMITS.maxStrokeIdChars) {
        return validationFail("STRING_LIMIT_EXCEEDED", "스트로크 식별자 길이가 허용 범위를 벗어났습니다.", totalBytes);
      }
      if (seenStrokeIds.has(stroke.id)) {
        return validationFail("DUPLICATE_STROKE_ID", `중복된 스트로크 식별자가 감지되었습니다: ${stroke.id}`, totalBytes);
      }
      seenStrokeIds.add(stroke.id);

      if (stroke.colorOklch.length > FLIPBOOK_STRING_LIMITS.maxColorCssChars || !STRICT_OKLCH_CSS_RE.test(stroke.colorOklch)) {
        return validationFail("INVALID_STROKE_COLOR", `스트로크 색상은 엄격한 oklch(...) 형식이어야 합니다: ${stroke.id}`, totalBytes);
      }
      if (
        typeof stroke.strokeWidthPx !== "number" ||
        !Number.isFinite(stroke.strokeWidthPx) ||
        stroke.strokeWidthPx <= 0 ||
        stroke.strokeWidthPx > MAX_FLIPBOOK_STROKE_WIDTH_PX
      ) {
        return validationFail("NON_FINITE_FRAME_DATA", `스트로크 두께는 0 초과 ${MAX_FLIPBOOK_STROKE_WIDTH_PX}px 이하 유한 숫자여야 합니다.`, totalBytes);
      }
      if (
        stroke.opacity !== undefined &&
        (typeof stroke.opacity !== "number" || !Number.isFinite(stroke.opacity) || stroke.opacity < 0 || stroke.opacity > 1)
      ) {
        return validationFail("NON_FINITE_FRAME_DATA", "스트로크 불투명도는 0..1 범위의 유한 숫자여야 합니다.", totalBytes);
      }
      for (const pt of stroke.points as readonly unknown[]) {
        if (!isRecord(pt) || typeof pt.x !== "number" || typeof pt.y !== "number" || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          return validationFail("NON_FINITE_FRAME_DATA", "프레임 벡터 스트로크에 비유한 좌표가 포함되어 있습니다.", totalBytes);
        }
      }
    }
  }

  return {
    ok: true,
    totalBytes,
    budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
    budgetUtilizationRatio: Number(Math.min(9.99, totalBytes / MAX_FLIPBOOK_CUT_BYTES).toFixed(4)),
    messageKo: `모션 컷 검증 통과 (${(totalBytes / 1024).toFixed(1)} / 512 KiB)`,
  };
}

function foldStepToFrameIndex(step: number, frameCount: number, loopMode: FlipbookLoopMode): number {
  if (frameCount <= 1 || step <= 0) return 0;
  if (loopMode === "once-on-stop") {
    return Math.min(frameCount - 1, step);
  }
  if (loopMode === "ping-pong") {
    const period = 2 * (frameCount - 1);
    const phase = ((step % period) + period) % period;
    return phase < frameCount ? phase : period - phase;
  }
  return ((step % frameCount) + frameCount) % frameCount;
}

function resolvePingPongDirection(step: number, frameCount: number): 1 | -1 {
  if (frameCount <= 1 || step < 0) return 1;
  const period = 2 * (frameCount - 1);
  const phase = ((step % period) + period) % period;
  return phase < frameCount - 1 ? 1 : -1;
}

/**
 * 임의의 경과 시간(`elapsedMs`)에 대해 결정론적으로 프레임 인덱스를 해석한다.
 * 음수·NaN·Infinity 입력 시 0번 프레임으로 안전하게 폴백한다.
 */
export function resolveFlipbookFrameIndex(params: {
  readonly frameCount: number;
  readonly fps: number;
  readonly loopMode: FlipbookLoopMode;
  readonly elapsedMs: number;
}): number {
  const { frameCount, fps, loopMode, elapsedMs } = params;
  if (!Number.isInteger(frameCount) || frameCount <= 1) return 0;
  if (!Number.isFinite(fps) || fps <= 0) return 0;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;

  const clampedFps = Math.min(MAX_FLIPBOOK_FPS, Math.max(MIN_FLIPBOOK_FPS, fps));
  const step = Math.floor((elapsedMs / 1000) * clampedFps + 1e-9);
  return foldStepToFrameIndex(step, frameCount, loopMode);
}

/**
 * 접근성(모션 줄이기)·저전력 기기·스크롤 정지 임계값·512 KiB 메모리 예산을 통합 평가해
 * 현재 재생 여부와 표시 프레임 인덱스를 반환한다.
 */
export function resolveFlipbookPlaybackState(input: FlipbookPlaybackInput): FlipbookPlaybackState {
  const validation = validateFlipbookCutSpec(input.spec);
  const frameCount = isRecord(input.spec) && Array.isArray(input.spec.frames) ? input.spec.frames.length : 0;
  const safeHero =
    isRecord(input.spec) &&
    typeof input.spec.heroStaticFrameIndex === "number" &&
    Number.isInteger(input.spec.heroStaticFrameIndex) &&
    input.spec.heroStaticFrameIndex >= 0 &&
    input.spec.heroStaticFrameIndex < frameCount
      ? input.spec.heroStaticFrameIndex
      : 0;

  if (!validation.ok) {
    const reason: FlipbookStaticFallbackReason =
      validation.errorCode === "MEMORY_BUDGET_EXCEEDED"
        ? "invalid-spec-budget-exceeded"
        : "invalid-spec-malformed";
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
      currentStepIndex: safeHero,
      pingPongDirection: 1,
      onceCycleCompleted: false,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: reason,
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: validation.errorCode !== "MEMORY_BUDGET_EXCEEDED",
      statusLabelKo: validation.messageKo,
    };
  }

  if (input.prefersReducedMotion) {
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
      currentStepIndex: safeHero,
      pingPongDirection: 1,
      onceCycleCompleted: false,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "prefers-reduced-motion",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `모션 줄이기 활성 · 대표 정지 프레임 #${safeHero + 1} 고정`,
    };
  }

  if (input.lowPowerDevice) {
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
      currentStepIndex: safeHero,
      pingPongDirection: 1,
      onceCycleCompleted: false,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "low-power-device",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `저사양 기기 보호 · 대표 정지 프레임 #${safeHero + 1} 고정`,
    };
  }

  const effectiveElapsedMs =
    input.spec.loopMode === "once-on-stop" && input.scrollStoppedAtMs !== undefined
      ? Number.isFinite(input.elapsedMs) && Number.isFinite(input.scrollStoppedAtMs)
        ? Math.max(0, input.elapsedMs - input.scrollStoppedAtMs)
        : 0
      : Number.isFinite(input.elapsedMs) && input.elapsedMs > 0
        ? input.elapsedMs
        : 0;

  const clampedFps = Math.min(MAX_FLIPBOOK_FPS, Math.max(MIN_FLIPBOOK_FPS, input.spec.fps));
  const stepIndex = Math.floor((effectiveElapsedMs / 1000) * clampedFps + 1e-9);
  const resolvedFrame = foldStepToFrameIndex(stepIndex, input.spec.frames.length, input.spec.loopMode);
  const pingPongDirection = resolvePingPongDirection(stepIndex, input.spec.frames.length);
  const onceCycleCompleted =
    input.spec.loopMode === "once-on-stop" && stepIndex >= input.spec.frames.length - 1;

  if (!input.isPlaying) {
    return {
      playbackActive: false,
      activeFrameIndex: resolvedFrame,
      currentStepIndex: stepIndex,
      pingPongDirection,
      onceCycleCompleted,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "paused-by-user",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `일시 정지 · 프레임 #${resolvedFrame + 1}`,
    };
  }

  const threshold =
    input.spec.scrollStopVelocityThresholdPxPerSec !== undefined &&
    Number.isFinite(input.spec.scrollStopVelocityThresholdPxPerSec) &&
    input.spec.scrollStopVelocityThresholdPxPerSec >= 0
      ? input.spec.scrollStopVelocityThresholdPxPerSec
      : DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC;

  if (!Number.isFinite(input.scrollVelocityPxPerSec) || Math.abs(input.scrollVelocityPxPerSec) > threshold) {
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
      currentStepIndex: safeHero,
      pingPongDirection: 1,
      onceCycleCompleted: false,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "scrolling-above-threshold",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `스크롤 이동 중 · 정지 시 자동 재생 (임계 ${threshold}px/s)`,
    };
  }

  return {
    playbackActive: true,
    activeFrameIndex: resolvedFrame,
    currentStepIndex: stepIndex,
    pingPongDirection,
    onceCycleCompleted,
    heroStaticFrameIndex: safeHero,
    staticFallbackReason: null,
    totalBytes: validation.totalBytes,
    budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
    budgetWithinLimit: true,
    statusLabelKo: `재생 중 · 프레임 #${resolvedFrame + 1} / ${input.spec.frames.length} (${input.spec.fps}fps)`,
  };
}

/**
 * 어니언 스킨 오버레이 가중치를 계산한다(이전 프레임: 따뜻한 틴트, 다음 프레임: 차가운 틴트).
 * `ping-pong` 모드에서는 현재 진행 스텝/방향을 반영해 역방향 구간에서도 이전·다음 고스트를 정확히 매핑한다.
 */
export function computeOnionSkinWeights(config: OnionSkinConfig): readonly OnionSkinOverlayWeight[] {
  if (!config.enabled || !Number.isInteger(config.frameCount) || config.frameCount < 2) {
    return [];
  }
  const active = Math.min(config.frameCount - 1, Math.max(0, Math.floor(config.activeFrameIndex)));
  const maxPrev = Math.min(3, Math.max(0, Math.floor(config.maxPreviousFrames ?? 2)));
  const maxNext = Math.min(3, Math.max(0, Math.floor(config.maxNextFrames ?? 2)));
  const baseOpacity = Number.isFinite(config.baseOpacity)
    ? Math.min(0.75, Math.max(0.08, config.baseOpacity ?? 0.42))
    : 0.42;

  const seen = new Set<number>([active]);
  const overlays: OnionSkinOverlayWeight[] = [];

  if (config.loopMode === "ping-pong") {
    const period = 2 * (config.frameCount - 1);
    const syntheticStep =
      config.currentStepIndex !== undefined && Number.isFinite(config.currentStepIndex)
        ? Math.max(0, Math.floor(config.currentStepIndex))
        : config.pingPongDirection === -1
          ? period - active
          : active;

    for (let d = 1; d <= maxPrev; d += 1) {
      const prevStep = syntheticStep - d;
      if (prevStep < 0) continue;
      const candidate = foldStepToFrameIndex(prevStep, config.frameCount, "ping-pong");
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      overlays.push({
        frameIndex: candidate,
        role: "previous",
        distance: d,
        opacity: Number((baseOpacity * Math.pow(0.52, d - 1)).toFixed(3)),
        tintOklch: ONION_SKIN_TINTS_OKLCH.previousWarm,
      });
    }

    for (let d = 1; d <= maxNext; d += 1) {
      const candidate = foldStepToFrameIndex(syntheticStep + d, config.frameCount, "ping-pong");
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      overlays.push({
        frameIndex: candidate,
        role: "next",
        distance: d,
        opacity: Number((baseOpacity * Math.pow(0.52, d - 1)).toFixed(3)),
        tintOklch: ONION_SKIN_TINTS_OKLCH.nextCool,
      });
    }

    return overlays;
  }

  for (let d = 1; d <= maxPrev; d += 1) {
    const rawIdx = active - d;
    const candidate =
      config.loopMode === "loop"
        ? ((rawIdx % config.frameCount) + config.frameCount) % config.frameCount
        : rawIdx;
    if (candidate < 0 || candidate >= config.frameCount || seen.has(candidate)) continue;
    seen.add(candidate);
    overlays.push({
      frameIndex: candidate,
      role: "previous",
      distance: d,
      opacity: Number((baseOpacity * Math.pow(0.52, d - 1)).toFixed(3)),
      tintOklch: ONION_SKIN_TINTS_OKLCH.previousWarm,
    });
  }

  for (let d = 1; d <= maxNext; d += 1) {
    const rawIdx = active + d;
    const candidate = config.loopMode === "loop" ? rawIdx % config.frameCount : rawIdx;
    if (candidate < 0 || candidate >= config.frameCount || seen.has(candidate)) continue;
    seen.add(candidate);
    overlays.push({
      frameIndex: candidate,
      role: "next",
      distance: d,
      opacity: Number((baseOpacity * Math.pow(0.52, d - 1)).toFixed(3)),
      tintOklch: ONION_SKIN_TINTS_OKLCH.nextCool,
    });
  }

  return overlays;
}

