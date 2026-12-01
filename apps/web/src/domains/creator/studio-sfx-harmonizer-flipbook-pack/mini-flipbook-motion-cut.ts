/**
 * 도킹형 미니 플립북(2~6프레임) 및 2.5D 스크롤 정지 모션 컷 엔진.
 *
 * - Procreate Dreams 2 스타일의 경량 2..6프레임 델타 벡터 레이어를 컷당 512 KiB 이하 예산으로 관리한다.
 * - 재생 FPS(4..12), 루프 모드(loop | ping-pong | once-on-stop), 스크롤 정지 임계값(<= 40 px/s)을
 *   결정론적으로 계산하며, 음수·NaN·Infinity 시간값에서도 안전하게 프레임 인덱스를 반환한다.
 * - 접근성·저사양 보호: `prefersReducedMotion === true` 또는 `lowPowerDevice === true`이면
 *   즉시 대표 정지 키프레임(`heroStaticFrameIndex`)에 잠가 프레임 끊김과 시각 피로를 방지한다.
 */

export const MIN_FLIPBOOK_FRAMES = 2;
export const MAX_FLIPBOOK_FRAMES = 6;
export const MIN_FLIPBOOK_FPS = 4;
export const MAX_FLIPBOOK_FPS = 12;
export const MAX_FLIPBOOK_CUT_BYTES = 512 * 1024;
export const DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC = 40;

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
  | "invalid-spec-budget-exceeded";

export interface FlipbookPlaybackInput {
  readonly spec: MiniFlipbookCutSpec;
  readonly elapsedMs: number;
  readonly isPlaying: boolean;
  readonly scrollVelocityPxPerSec: number;
  readonly prefersReducedMotion: boolean;
  readonly lowPowerDevice: boolean;
}

export interface FlipbookPlaybackState {
  readonly playbackActive: boolean;
  readonly activeFrameIndex: number;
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
  readonly maxPreviousFrames?: number;
  readonly maxNextFrames?: number;
  readonly baseOpacity?: number;
}

export const ONION_SKIN_TINTS_OKLCH = Object.freeze({
  previousWarm: "oklch(0.66 0.16 44)",
  nextCool: "oklch(0.64 0.12 224)",
});

const BYTES_PER_FRAME_HEADER = 96;
const BYTES_PER_STROKE_HEADER = 64;
const BYTES_PER_POINT_F64 = 16;

/**
 * 미니 플립북 컷의 결정론적 메모리 점유량(바이트)을 산출한다.
 */
export function estimateFlipbookCutMemoryBytes(frames: readonly FlipbookMotionFrame[]): number {
  let total = 256;
  for (const frame of frames) {
    total += BYTES_PER_FRAME_HEADER;
    for (const stroke of frame.deltaStrokes) {
      total += BYTES_PER_STROKE_HEADER + stroke.points.length * BYTES_PER_POINT_F64;
    }
    if (frame.extraPayloadBytes !== undefined) {
      if (!Number.isFinite(frame.extraPayloadBytes) || frame.extraPayloadBytes < 0) {
        return Number.POSITIVE_INFINITY;
      }
      total += Math.ceil(frame.extraPayloadBytes);
    }
  }
  return total;
}

/**
 * 미니 플립북 컷 명세가 2~6프레임·4~12fps·512 KiB 메모리 예산을 만족하는지 검증한다.
 */
export function validateFlipbookCutSpec(spec: MiniFlipbookCutSpec): FlipbookSpecValidationResult {
  const frameCount = spec.frames.length;
  if (frameCount < MIN_FLIPBOOK_FRAMES || frameCount > MAX_FLIPBOOK_FRAMES) {
    return {
      ok: false,
      totalBytes: 0,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetUtilizationRatio: 0,
      errorCode: "INVALID_FRAME_COUNT",
      messageKo: `미니 플립북은 ${MIN_FLIPBOOK_FRAMES}~${MAX_FLIPBOOK_FRAMES}프레임만 허용합니다(현재 ${frameCount}프레임).`,
    };
  }

  if (!Number.isFinite(spec.fps) || spec.fps < MIN_FLIPBOOK_FPS || spec.fps > MAX_FLIPBOOK_FPS) {
    return {
      ok: false,
      totalBytes: 0,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetUtilizationRatio: 0,
      errorCode: "INVALID_FPS",
      messageKo: `재생 FPS는 ${MIN_FLIPBOOK_FPS}~${MAX_FLIPBOOK_FPS} 범위의 유한 숫자여야 합니다.`,
    };
  }

  if (!(FLIPBOOK_LOOP_MODES as readonly string[]).includes(spec.loopMode)) {
    return {
      ok: false,
      totalBytes: 0,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetUtilizationRatio: 0,
      errorCode: "INVALID_LOOP_MODE",
      messageKo: "지원하지 않는 플립북 루프 모드입니다.",
    };
  }

  if (
    !Number.isInteger(spec.heroStaticFrameIndex) ||
    spec.heroStaticFrameIndex < 0 ||
    spec.heroStaticFrameIndex >= frameCount
  ) {
    return {
      ok: false,
      totalBytes: 0,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetUtilizationRatio: 0,
      errorCode: "INVALID_HERO_FRAME_INDEX",
      messageKo: "대표 정지 키프레임 인덱스가 프레임 범위를 벗어났습니다.",
    };
  }

  for (const frame of spec.frames) {
    if (
      frame.extraPayloadBytes !== undefined &&
      (!Number.isFinite(frame.extraPayloadBytes) || frame.extraPayloadBytes < 0)
    ) {
      return {
        ok: false,
        totalBytes: Number.POSITIVE_INFINITY,
        budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
        budgetUtilizationRatio: 1,
        errorCode: "NON_FINITE_FRAME_DATA",
        messageKo: "프레임 페이로드 크기 값이 유효하지 않습니다.",
      };
    }
    for (const stroke of frame.deltaStrokes) {
      if (!Number.isFinite(stroke.strokeWidthPx) || stroke.strokeWidthPx <= 0) {
        return {
          ok: false,
          totalBytes: 0,
          budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
          budgetUtilizationRatio: 0,
          errorCode: "NON_FINITE_FRAME_DATA",
          messageKo: "델타 스트로크 두께가 유한 양수가 아닙니다.",
        };
      }
      for (const pt of stroke.points) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          return {
            ok: false,
            totalBytes: 0,
            budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
            budgetUtilizationRatio: 0,
            errorCode: "NON_FINITE_FRAME_DATA",
            messageKo: "프레임 벡터 스트로크에 비유한 좌표가 포함되어 있습니다.",
          };
        }
      }
    }
  }

  const totalBytes = estimateFlipbookCutMemoryBytes(spec.frames);
  const ratio = Number(Math.min(9.99, totalBytes / MAX_FLIPBOOK_CUT_BYTES).toFixed(4));
  if (!Number.isFinite(totalBytes) || totalBytes > MAX_FLIPBOOK_CUT_BYTES) {
    return {
      ok: false,
      totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetUtilizationRatio: ratio,
      errorCode: "MEMORY_BUDGET_EXCEEDED",
      messageKo: `모션 컷 용량(${Math.round(totalBytes / 1024)} KiB)이 상한(512 KiB)을 초과했습니다.`,
    };
  }

  return {
    ok: true,
    totalBytes,
    budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
    budgetUtilizationRatio: ratio,
    messageKo: `모션 컷 검증 통과 (${(totalBytes / 1024).toFixed(1)} / 512 KiB)`,
  };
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

  if (loopMode === "once-on-stop") {
    return Math.min(frameCount - 1, step);
  }

  if (loopMode === "ping-pong") {
    const period = 2 * (frameCount - 1);
    const phase = step % period;
    return phase < frameCount ? phase : period - phase;
  }

  return step % frameCount;
}

/**
 * 접근성(모션 줄이기)·저전력 기기·스크롤 정지 임계값·512 KiB 메모리 예산을 통합 평가해
 * 현재 재생 여부와 표시 프레임 인덱스를 반환한다.
 */
export function resolveFlipbookPlaybackState(input: FlipbookPlaybackInput): FlipbookPlaybackState {
  const validation = validateFlipbookCutSpec(input.spec);
  const safeHero =
    Number.isInteger(input.spec.heroStaticFrameIndex) &&
    input.spec.heroStaticFrameIndex >= 0 &&
    input.spec.heroStaticFrameIndex < input.spec.frames.length
      ? input.spec.heroStaticFrameIndex
      : 0;

  if (!validation.ok) {
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "invalid-spec-budget-exceeded",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: false,
      statusLabelKo: validation.messageKo,
    };
  }

  if (input.prefersReducedMotion) {
    return {
      playbackActive: false,
      activeFrameIndex: safeHero,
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
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "low-power-device",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `저사양 기기 보호 · 대표 정지 프레임 #${safeHero + 1} 고정`,
    };
  }

  if (!input.isPlaying) {
    const pausedFrame = resolveFlipbookFrameIndex({
      frameCount: input.spec.frames.length,
      fps: input.spec.fps,
      loopMode: input.spec.loopMode,
      elapsedMs: input.elapsedMs,
    });
    return {
      playbackActive: false,
      activeFrameIndex: pausedFrame,
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "paused-by-user",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `일시 정지 · 프레임 #${pausedFrame + 1}`,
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
      heroStaticFrameIndex: safeHero,
      staticFallbackReason: "scrolling-above-threshold",
      totalBytes: validation.totalBytes,
      budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
      budgetWithinLimit: true,
      statusLabelKo: `스크롤 이동 중 · 정지 시 자동 재생 (임계 ${threshold}px/s)`,
    };
  }

  const activeFrameIndex = resolveFlipbookFrameIndex({
    frameCount: input.spec.frames.length,
    fps: input.spec.fps,
    loopMode: input.spec.loopMode,
    elapsedMs: input.elapsedMs,
  });

  return {
    playbackActive: true,
    activeFrameIndex,
    heroStaticFrameIndex: safeHero,
    staticFallbackReason: null,
    totalBytes: validation.totalBytes,
    budgetBytes: MAX_FLIPBOOK_CUT_BYTES,
    budgetWithinLimit: true,
    statusLabelKo: `재생 중 · 프레임 #${activeFrameIndex + 1} / ${input.spec.frames.length} (${input.spec.fps}fps)`,
  };
}

/**
 * 어니언 스킨 오버레이 가중치를 계산한다(이전 프레임: 따뜻한 틴트, 다음 프레임: 차가운 틴트).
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

  for (let d = 1; d <= maxPrev; d += 1) {
    const rawIdx = active - d;
    const candidate =
      config.loopMode === "loop"
        ? ((rawIdx % config.frameCount) + config.frameCount) % config.frameCount
        : rawIdx;
    if (candidate < 0 || candidate >= config.frameCount || seen.has(candidate)) continue;
    seen.add(candidate);
    const decay = Math.pow(0.52, d - 1);
    overlays.push({
      frameIndex: candidate,
      role: "previous",
      distance: d,
      opacity: Number((baseOpacity * decay).toFixed(3)),
      tintOklch: ONION_SKIN_TINTS_OKLCH.previousWarm,
    });
  }

  for (let d = 1; d <= maxNext; d += 1) {
    const rawIdx = active + d;
    const candidate =
      config.loopMode === "loop" ? rawIdx % config.frameCount : rawIdx;
    if (candidate < 0 || candidate >= config.frameCount || seen.has(candidate)) continue;
    seen.add(candidate);
    const decay = Math.pow(0.52, d - 1);
    overlays.push({
      frameIndex: candidate,
      role: "next",
      distance: d,
      opacity: Number((baseOpacity * decay).toFixed(3)),
      tintOklch: ONION_SKIN_TINTS_OKLCH.nextCool,
    });
  }

  return overlays;
}

export function createFlipbookPresetCut(
  preset: Exclude<FlipbookMotionPresetId, "custom"> = "hair-breeze",
): MiniFlipbookCutSpec {
  const ink = "oklch(0.24 0.02 68)";
  const accent = "oklch(0.68 0.16 42)";
  const cool = "oklch(0.70 0.11 224)";

  if (preset === "eye-blink") {
    return {
      cutId: "flipbook-eye-blink-01",
      preset: "eye-blink",
      titleKo: "자연스러운 눈 깜빡임",
      fps: 8,
      loopMode: "ping-pong",
      heroStaticFrameIndex: 0,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [
        {
          frameIndex: 0,
          labelKo: "열림(대표)",
          deltaStrokes: [
            { id: "eb-0-top", points: [{ x: 118, y: 74 }, { x: 180, y: 54 }, { x: 242, y: 74 }], strokeWidthPx: 3.2, colorOklch: ink },
            { id: "eb-0-bot", points: [{ x: 124, y: 92 }, { x: 180, y: 102 }, { x: 236, y: 92 }], strokeWidthPx: 2.0, colorOklch: ink },
          ],
        },
        {
          frameIndex: 1,
          labelKo: "반감김",
          deltaStrokes: [
            { id: "eb-1-top", points: [{ x: 118, y: 79 }, { x: 180, y: 69 }, { x: 242, y: 79 }], strokeWidthPx: 3.4, colorOklch: ink },
            { id: "eb-1-bot", points: [{ x: 124, y: 90 }, { x: 180, y: 96 }, { x: 236, y: 90 }], strokeWidthPx: 2.0, colorOklch: ink },
          ],
        },
        {
          frameIndex: 2,
          labelKo: "거의 감김",
          deltaStrokes: [
            { id: "eb-2-top", points: [{ x: 118, y: 84 }, { x: 180, y: 82 }, { x: 242, y: 84 }], strokeWidthPx: 3.6, colorOklch: ink },
          ],
        },
        {
          frameIndex: 3,
          labelKo: "완전 감김",
          deltaStrokes: [
            { id: "eb-3-lid", points: [{ x: 116, y: 87 }, { x: 180, y: 93 }, { x: 244, y: 87 }], strokeWidthPx: 3.8, colorOklch: ink },
          ],
        },
      ],
    };
  }

  if (preset === "rain-fall") {
    return {
      cutId: "flipbook-rain-fall-01",
      preset: "rain-fall",
      titleKo: "빗방울 낙하 루프",
      fps: 10,
      loopMode: "loop",
      heroStaticFrameIndex: 1,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [0, 1, 2, 3].map((idx) => ({
        frameIndex: idx,
        labelKo: `빗줄기 ${idx + 1}`,
        deltaStrokes: [
          {
            id: `rf-${idx}-a`,
            points: [{ x: 96 + idx * 8, y: 20 + idx * 24 }, { x: 86 + idx * 8, y: 52 + idx * 24 }],
            strokeWidthPx: 2.2,
            colorOklch: cool,
          },
          {
            id: `rf-${idx}-b`,
            points: [{ x: 214 - idx * 6, y: 34 + ((idx * 28) % 90) }, { x: 204 - idx * 6, y: 68 + ((idx * 28) % 90) }],
            strokeWidthPx: 2.4,
            colorOklch: cool,
          },
          {
            id: `rf-${idx}-c`,
            points: [{ x: 292, y: 16 + idx * 26 }, { x: 282, y: 48 + idx * 26 }],
            strokeWidthPx: 2.0,
            colorOklch: cool,
          },
        ],
      })),
    };
  }

  if (preset === "blade-glint") {
    return {
      cutId: "flipbook-blade-glint-01",
      preset: "blade-glint",
      titleKo: "검신 빛반사 컷",
      fps: 9,
      loopMode: "once-on-stop",
      heroStaticFrameIndex: 2,
      scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
      frames: [0, 1, 2, 3].map((idx) => {
        const cx = 104 + idx * 54;
        const cy = 114 - idx * 18;
        return {
          frameIndex: idx,
          labelKo: `반사 ${idx + 1}`,
          deltaStrokes: [
            {
              id: `bg-${idx}-edge`,
              points: [{ x: 64, y: 128 }, { x: 306, y: 42 }],
              strokeWidthPx: 2.8,
              colorOklch: ink,
            },
            {
              id: `bg-${idx}-glint`,
              points: [{ x: cx - 12, y: cy - 12 }, { x: cx + 12, y: cy + 12 }],
              strokeWidthPx: 3.4,
              colorOklch: accent,
            },
          ],
        };
      }),
    };
  }

  // 기본 프리셋: hair-breeze (5프레임 바람결 머리카락 루프)
  return {
    cutId: "flipbook-hair-breeze-01",
    preset: "hair-breeze",
    titleKo: "바람에 흩날리는 머리카락",
    fps: 6,
    loopMode: "loop",
    heroStaticFrameIndex: 0,
    scrollStopVelocityThresholdPxPerSec: DEFAULT_SCROLL_STOP_THRESHOLD_PX_PER_SEC,
    frames: [0, 1, 2, 3, 4].map((idx) => {
      const wave = Math.sin((idx / 5) * Math.PI * 2) * 14;
      const tipLift = Math.cos((idx / 5) * Math.PI * 2) * 9;
      return {
        frameIndex: idx,
        labelKo: idx === 0 ? "기준 자세(대표)" : `바람결 ${idx + 1}`,
        deltaStrokes: [
          {
            id: `hb-${idx}-main`,
            points: [
              { x: 96, y: 42 },
              { x: 164, y: 66 + wave * 0.5 },
              { x: 238, y: 78 + wave },
              { x: 304, y: 68 + tipLift },
            ],
            strokeWidthPx: 3.2,
            colorOklch: ink,
          },
          {
            id: `hb-${idx}-strand`,
            points: [
              { x: 108, y: 60 },
              { x: 178, y: 94 + wave * 0.65 },
              { x: 256, y: 108 + wave * 0.9 },
              { x: 316, y: 96 + tipLift * 0.8 },
            ],
            strokeWidthPx: 2.2,
            colorOklch: accent,
          },
        ],
      };
    }),
  };
}
