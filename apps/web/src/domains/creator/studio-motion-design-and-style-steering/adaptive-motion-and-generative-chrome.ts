/**
 * ToonStudio 어댑티브 모션 라우터 및 생성형 캔버스 크롬 엔진.
 *
 * - 5대 모션 채널(motion · spring-gesture · scroll-scrub · state-machine-vector · off-thread-compositor) 통합 라우팅.
 * - RK4 임계 감쇠 스프링 물리 솔버로 핀치·회전 플링 속도 연속성을 유지한다.
 * - 6대 창작 의도와 줌·화면 폭(320~2560px)에 맞춰 핵심 액션 5~9개와
 *   캔버스 가시 면적 82% 이상(정밀 펜선 2.0x 이상 시 88% 이상)을 수학적으로 보장한다.
 */

import {
  CALM_CHROME_ACTION_BUDGET,
  COMPOSITOR_ONLY_PROPERTIES,
  CREATIVE_INTENT_CHROME_CATALOG,
  FORBIDDEN_LAYOUT_PROPERTIES,
  type ChromeActionSpec,
  type CompositorTier,
  type DisplayRefreshRateHz,
  type MotionChannelId,
  type MotionInteractionKind,
  type StudioCreativeIntent,
  type StudioViewportBreakpoint,
  type VectorMicroState,
} from "./creative-intent-chrome-catalog";

export {
  CALM_CHROME_ACTION_BUDGET,
  COMPOSITOR_ONLY_PROPERTIES,
  CREATIVE_INTENT_CHROME_CATALOG,
  FORBIDDEN_LAYOUT_PROPERTIES,
  MOTION_CHANNEL_IDS,
  STUDIO_CREATIVE_INTENTS,
} from "./creative-intent-chrome-catalog";

export type {
  ChromeActionSpec,
  CompositorTier,
  CreativeIntentCatalogEntry,
  DisplayRefreshRateHz,
  MotionChannelId,
  MotionInteractionKind,
  StudioCreativeIntent,
  StudioViewportBreakpoint,
  VectorMicroState,
} from "./creative-intent-chrome-catalog";

export interface SpringPhysicsConfig {
  readonly stiffness: number;
  readonly damping?: number;
  readonly mass?: number;
  readonly enforceCriticalDamping?: boolean;
  readonly restPositionEpsilon?: number;
  readonly restVelocityEpsilon?: number;
}

export interface SpringState {
  readonly position: number;
  readonly velocity: number;
  readonly target: number;
  readonly elapsedSec: number;
  readonly atRest: boolean;
  readonly overshoot: number;
  readonly travelSign?: -1 | 0 | 1;
}

export interface SpringTrajectorySample {
  readonly timeSec: number;
  readonly position: number;
  readonly velocity: number;
  readonly normalizedProgress: number;
}

export interface SpringTrajectoryOptions {
  readonly initialPosition: number;
  readonly targetPosition: number;
  readonly initialVelocity?: number;
  readonly config: SpringPhysicsConfig;
  readonly durationSec?: number;
  readonly sampleCount?: number;
  readonly prefersReducedMotion?: boolean;
}

export interface SpringTrajectoryResult {
  readonly samples: readonly SpringTrajectorySample[];
  readonly settledAtSec: number | null;
  readonly maxOvershoot: number;
  readonly dampingRatio: number;
  readonly naturalFrequencyRad: number;
  readonly finalState: SpringState;
}

export interface VerticalScrollScrubInput {
  readonly scrollY: number;
  readonly cutStartPx: number;
  readonly cutEndPx: number;
  readonly parallaxTravelPx?: number;
  readonly prefersReducedMotion: boolean;
}

export interface VerticalScrollScrubState {
  readonly ratio: 1;
  readonly clampedProgress: number;
  readonly parallaxTranslateYPx: number;
  readonly opacity: number;
  readonly phase: "before" | "scrubbing" | "settled";
}

export interface StudioMotionRouteInput {
  readonly interaction: MotionInteractionKind;
  readonly intent: StudioCreativeIntent;
  readonly prefersReducedMotion: boolean;
  readonly refreshRateHz?: DisplayRefreshRateHz;
  readonly recentFrameTimeMs?: number;
  readonly droppedFramesWindow?: number;
  readonly layoutId?: string;
  readonly initialVelocity?: number;
  readonly scrollProgress?: number;
  readonly vectorState?: VectorMicroState;
}

export interface StudioMotionChannelPlan {
  readonly primaryChannel: MotionChannelId;
  readonly activeChannels: readonly MotionChannelId[];
  readonly compositorTier: CompositorTier;
  readonly frameBudgetMs: number;
  readonly effectiveRefreshRateHz: number;
  readonly degradedDueToFrameDrop: boolean;
  readonly reducedMotionApplied: boolean;
  readonly compositorOnlyProperties: readonly ("transform" | "opacity")[];
  readonly forbiddenLayoutProperties: readonly string[];
  readonly layoutId: string | null;
  readonly springSpec: {
    readonly stiffness: number;
    readonly damping: number;
    readonly mass: number;
    readonly initialVelocity: number;
    readonly durationCapMs: number;
  } | null;
  readonly scrollScrubSpec: VerticalScrollScrubState | null;
  readonly vectorStateSpec: {
    readonly state: VectorMicroState;
    readonly scale: number;
    readonly transitionMs: number;
  } | null;
  readonly cssTransitionValue: string;
  readonly rationaleKo: string;
}

export interface GenerativeChromeInput {
  readonly intent: StudioCreativeIntent;
  readonly zoomFactor: number;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx?: number;
  readonly prefersReducedMotion?: boolean;
  readonly dockPinned?: boolean;
}

export interface GenerativeStudioChromeLayout {
  readonly intent: StudioCreativeIntent;
  readonly intentLabelKo: string;
  readonly intentSummaryKo: string;
  readonly accentHueDeg: number;
  readonly accentOklch: string;
  readonly breakpoint: StudioViewportBreakpoint;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly zoomFactor: number;
  readonly precisionZoomMode: boolean;
  readonly topContextBarHeightPx: number;
  readonly sideRailWidthPx: number;
  readonly bottomStripHeightPx: number;
  readonly visibleActions: readonly ChromeActionSpec[];
  readonly visibleActionCount: number;
  readonly collapsedSecondaryActions: readonly ChromeActionSpec[];
  readonly collapsedSecondaryCount: number;
  readonly canvasRect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly canvasVisibleAreaRatio: number;
  readonly canvasVisibleAreaPct: number;
  readonly minRequiredCanvasPct: number;
  readonly meetsCanvasBudget: boolean;
  readonly meetsActionBudget: boolean;
  readonly recommendedMotionChannel: MotionChannelId;
}

const MAX_RK4_SUBSTEP_SEC = 1 / 240;
const MAX_RK4_SUBSTEPS_PER_STEP = 4096;

const clampNumber = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

const roundMetric = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const toTravelSign = (value: number): -1 | 0 | 1 =>
  value > 0 ? 1 : value < 0 ? -1 : 0;

/**
 * 임계 감쇠 계수 c = 2 * sqrt(k * m)을 계산한다.
 */
export function computeCriticalDamping(stiffness: number, mass = 1): number {
  return 2 * Math.sqrt(Math.max(1, stiffness) * Math.max(0.05, mass));
}

const resolveSafeSpringDamping = (
  stiffness: number,
  mass: number,
  config: SpringPhysicsConfig,
): { readonly criticalDamping: number; readonly damping: number } => {
  const criticalDamping = computeCriticalDamping(stiffness, mass);
  const enforceCritical = config.enforceCriticalDamping !== false;
  const minDamping = enforceCritical ? criticalDamping : 0.5;
  const maxDamping = criticalDamping * 4;
  const rawDamping =
    config.damping === undefined || Number.isNaN(config.damping)
      ? criticalDamping
      : config.damping === Infinity
        ? maxDamping
        : config.damping === -Infinity
          ? minDamping
          : config.damping;
  return {
    criticalDamping,
    damping: clampNumber(rawDamping, minDamping, maxDamping),
  };
};

/**
 * 4차 룽게-쿠타(RK4) 적분기로 스프링 위치와 속도를 한 프레임 전진시킨다.
 *
 * - 비유한 상태(NaN/Infinity)는 즉시 target 정지 상태로 복구해 NaN transform을 원천 차단한다.
 * - 가장 빠른 고유값(lambdaMax)에 맞춘 적응 서브스텝(|λ·dt| <= 2 < 2.785)으로 발산을 방지한다.
 * - 최초 이동 부호(travelSign)를 보존해 교차 후에도 전체 오버슈트 최댓값을 정확히 추적한다.
 */
export function stepCriticallyDampedSpring(
  state: SpringState,
  config: SpringPhysicsConfig,
  deltaSec: number,
): SpringState {
  const safeTarget = Number.isFinite(state.target) ? state.target : 0;
  const safeElapsed = Number.isFinite(state.elapsedSec) ? Math.max(0, state.elapsedSec) : 0;
  const safeOvershoot = Number.isFinite(state.overshoot) ? Math.max(0, state.overshoot) : 0;

  if (!Number.isFinite(state.position) || !Number.isFinite(state.velocity) || !Number.isFinite(state.target)) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      elapsedSec: safeElapsed,
      atRest: true,
      overshoot: safeOvershoot,
      travelSign: 0,
    };
  }

  const resolvedTravelSign: -1 | 0 | 1 =
    state.travelSign === 1 || state.travelSign === -1
      ? state.travelSign
      : toTravelSign(safeTarget - state.position) || toTravelSign(state.velocity);

  const safeDelta = clampNumber(deltaSec, 0, 0.25);
  if (safeDelta === 0) return { ...state, travelSign: resolvedTravelSign };

  const stiffness = clampNumber(config.stiffness, 10, 4000);
  const mass = clampNumber(config.mass ?? 1, 0.1, 20);
  const { damping } = resolveSafeSpringDamping(stiffness, mass, config);

  const posEps = clampNumber(config.restPositionEpsilon ?? 1e-3, 1e-6, 0.5);
  const velEps = clampNumber(config.restVelocityEpsilon ?? 1e-3, 1e-6, 0.5);
  const target = safeTarget;

  // RK4 안정 영역(|λ·dt| <= 2 < 2.785) 강제: 과감쇠 실수 고유값과 부족감쇠 고유진동수 중 최댓값 사용
  const realLambdaMax = (damping + Math.sqrt(Math.max(0, damping * damping - 4 * stiffness * mass))) / (2 * mass);
  const spectralRadius = Math.max(realLambdaMax, Math.sqrt(stiffness / mass), 1e-6);
  const maxStableDt = Math.min(MAX_RK4_SUBSTEP_SEC, 2 / spectralRadius);
  const substeps = Math.min(MAX_RK4_SUBSTEPS_PER_STEP, Math.max(1, Math.ceil(safeDelta / maxStableDt)));
  const dt = safeDelta / substeps;

  let x = state.position;
  let v = state.velocity;
  let maxOvershoot = safeOvershoot;

  const accel = (pos: number, vel: number): number => (-stiffness * (pos - target) - damping * vel) / mass;

  for (let i = 0; i < substeps; i += 1) {
    const k1x = v;
    const k1v = accel(x, v);
    const k2x = v + 0.5 * dt * k1v;
    const k2v = accel(x + 0.5 * dt * k1x, k2x);
    const k3x = v + 0.5 * dt * k2v;
    const k3v = accel(x + 0.5 * dt * k2x, k3x);
    const k4x = v + dt * k3v;
    const k4v = accel(x + dt * k3x, k4x);

    x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    v += (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);

    if (!Number.isFinite(x) || !Number.isFinite(v)) {
      return {
        position: target,
        velocity: 0,
        target,
        elapsedSec: roundMetric(safeElapsed + safeDelta, 6),
        atRest: true,
        overshoot: maxOvershoot,
        travelSign: resolvedTravelSign,
      };
    }

    if (resolvedTravelSign !== 0) {
      const signedExcess = (x - target) * resolvedTravelSign;
      if (signedExcess > maxOvershoot) maxOvershoot = signedExcess;
    }
  }

  const nextElapsed = roundMetric(safeElapsed + safeDelta, 6);
  const isSettled = Math.abs(target - x) <= posEps && Math.abs(v) <= velEps;

  return isSettled
    ? { position: target, velocity: 0, target, elapsedSec: nextElapsed, atRest: true, overshoot: maxOvershoot, travelSign: resolvedTravelSign }
    : { position: x, velocity: v, target, elapsedSec: nextElapsed, atRest: false, overshoot: maxOvershoot, travelSign: resolvedTravelSign };
}

/**
 * UI 미리보기와 물리 검증용 결정적 RK4 스프링 궤적 표본을 생성한다.
 */
export function simulateSpringTrajectory(options: SpringTrajectoryOptions): SpringTrajectoryResult {
  const durationSec = clampNumber(options.durationSec ?? 0.9, 0.1, 3.0);
  const sampleCount = Math.round(clampNumber(options.sampleCount ?? 48, 8, 240));
  const stiffness = clampNumber(options.config.stiffness, 10, 4000);
  const mass = clampNumber(options.config.mass ?? 1, 0.1, 20);
  const { criticalDamping, damping } = resolveSafeSpringDamping(stiffness, mass, options.config);
  const dampingRatio = roundMetric(damping / criticalDamping, 4);
  const naturalFrequencyRad = roundMetric(Math.sqrt(stiffness / mass), 4);
  const safeTarget = Number.isFinite(options.targetPosition) ? options.targetPosition : 0;
  const hasNonFiniteInputs =
    !Number.isFinite(options.initialPosition) ||
    !Number.isFinite(options.targetPosition) ||
    (options.initialVelocity !== undefined && !Number.isFinite(options.initialVelocity));

  if (options.prefersReducedMotion || hasNonFiniteInputs) {
    const instantState: SpringState = {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      elapsedSec: 0,
      atRest: true,
      overshoot: 0,
      travelSign: 0,
    };
    const samples: SpringTrajectorySample[] = [];
    for (let i = 0; i <= sampleCount; i += 1) {
      samples.push({
        timeSec: roundMetric((durationSec * i) / sampleCount, 4),
        position: safeTarget,
        velocity: 0,
        normalizedProgress: 1,
      });
    }
    return { samples, settledAtSec: 0, maxOvershoot: 0, dampingRatio, naturalFrequencyRad, finalState: instantState };
  }

  const initialVelocity = options.initialVelocity ?? 0;
  const span = safeTarget - options.initialPosition;
  const initialTravelSign: -1 | 0 | 1 = toTravelSign(span) || toTravelSign(initialVelocity);

  let current: SpringState = {
    position: options.initialPosition,
    velocity: initialVelocity,
    target: safeTarget,
    elapsedSec: 0,
    atRest: false,
    overshoot: 0,
    travelSign: initialTravelSign,
  };
  const stepDt = durationSec / sampleCount;
  const samples: SpringTrajectorySample[] = [
    { timeSec: 0, position: current.position, velocity: current.velocity, normalizedProgress: span === 0 ? 1 : 0 },
  ];
  let settledAtSec: number | null = null;
  let trajectoryMaxOvershoot = 0;

  for (let i = 1; i <= sampleCount; i += 1) {
    current = stepCriticallyDampedSpring(current, options.config, stepDt);
    if (current.overshoot > trajectoryMaxOvershoot) trajectoryMaxOvershoot = current.overshoot;
    if (current.atRest && settledAtSec === null) settledAtSec = current.elapsedSec;
    const progress = span === 0 ? 1 : (current.position - options.initialPosition) / span;
    samples.push({
      timeSec: roundMetric(current.elapsedSec, 4),
      position: roundMetric(current.position, 5),
      velocity: roundMetric(current.velocity, 5),
      normalizedProgress: roundMetric(progress, 5),
    });
  }

  return {
    samples,
    settledAtSec,
    maxOvershoot: roundMetric(trajectoryMaxOvershoot, 6),
    dampingRatio,
    naturalFrequencyRad,
    finalState: current,
  };
}

/**
 * 세로 웹툰 스크롤 1:1 컷 연출 보간기(합성기 전용 transform/opacity 출력).
 */
export function interpolateVerticalScrollScrub(input: VerticalScrollScrubInput): VerticalScrollScrubState {
  const travelPx = clampNumber(input.parallaxTravelPx ?? 36, 0, 160);
  const clamped = clampNumber((input.scrollY - input.cutStartPx) / Math.max(1, input.cutEndPx - input.cutStartPx), 0, 1);

  if (input.prefersReducedMotion) {
    return { ratio: 1, clampedProgress: roundMetric(clamped, 4), parallaxTranslateYPx: 0, opacity: 1, phase: "settled" };
  }
  const phase: VerticalScrollScrubState["phase"] =
    clamped <= 0 ? "before" : clamped >= 1 ? "settled" : "scrubbing";
  return {
    ratio: 1,
    clampedProgress: roundMetric(clamped, 4),
    parallaxTranslateYPx: roundMetric((1 - clamped) * travelPx, 2),
    opacity: roundMetric(0.25 + clamped * 0.75, 4),
    phase,
  };
}

const INTERACTION_CHANNEL_MAP: Readonly<Record<MotionInteractionKind, MotionChannelId>> = Object.freeze({
  "shared-layout-transition": "motion",
  "canvas-pinch-rotate-fling": "spring-gesture",
  "vertical-cut-scroll-scrub": "scroll-scrub",
  "brush-tip-micro-response": "state-machine-vector",
  "hud-compositor-glide": "off-thread-compositor",
});

const VECTOR_STATE_SCALE: Readonly<Record<VectorMicroState, number>> = Object.freeze({
  idle: 1,
  hover: 1.03,
  press: 0.96,
  drawing: 0.92,
  settled: 1,
});

/**
 * 통합 5대 모션 아키텍처 라우터.
 * prefers-reduced-motion 즉시 비활성화 및 프레임 드롭 시 합성기 자동 경량화를 수행한다.
 */
export function resolveStudioMotionChannelPlan(input: StudioMotionRouteInput): StudioMotionChannelPlan {
  const requestedHz = input.refreshRateHz ?? 120;
  const baseBudgetMs = roundMetric(1000 / requestedHz, 2);

  if (input.prefersReducedMotion) {
    const scrubProgress = clampNumber(input.scrollProgress ?? 1, 0, 1);
    return {
      primaryChannel: "off-thread-compositor",
      activeChannels: ["off-thread-compositor"],
      compositorTier: "reduced-instant",
      frameBudgetMs: baseBudgetMs,
      effectiveRefreshRateHz: requestedHz,
      degradedDueToFrameDrop: false,
      reducedMotionApplied: true,
      compositorOnlyProperties: COMPOSITOR_ONLY_PROPERTIES,
      forbiddenLayoutProperties: FORBIDDEN_LAYOUT_PROPERTIES,
      layoutId: null,
      springSpec: null,
      scrollScrubSpec:
        input.interaction === "vertical-cut-scroll-scrub"
          ? { ratio: 1, clampedProgress: roundMetric(scrubProgress, 4), parallaxTranslateYPx: 0, opacity: 1, phase: "settled" }
          : null,
      vectorStateSpec:
        input.interaction === "brush-tip-micro-response"
          ? { state: input.vectorState ?? "settled", scale: 1, transitionMs: 0 }
          : null,
      cssTransitionValue: "none",
      rationaleKo: "사용자 동작 줄이기 설정을 감지해 모든 모션을 즉시 전환으로 비활성화했습니다.",
    };
  }

  const recentMs = input.recentFrameTimeMs ?? baseBudgetMs * 0.65;
  const dropped = Math.max(0, input.droppedFramesWindow ?? 0);
  const severeDrop = recentMs > 20 || dropped >= 6;
  const mildDrop = !severeDrop && (recentMs > baseBudgetMs * 1.15 || dropped >= 3);
  const compositorTier: CompositorTier = severeDrop
    ? "lightweight-fallback"
    : mildDrop || requestedHz <= 60
      ? "balanced-60hz"
      : "full-120hz";

  const effectiveRefreshRateHz = compositorTier === "full-120hz" ? requestedHz : 60;
  const frameBudgetMs = roundMetric(1000 / effectiveRefreshRateHz, 2);
  const primaryChannel: MotionChannelId = severeDrop
    ? "off-thread-compositor"
    : INTERACTION_CHANNEL_MAP[input.interaction];
  const activeChannels: MotionChannelId[] =
    primaryChannel === "off-thread-compositor"
      ? ["off-thread-compositor"]
      : [primaryChannel, "off-thread-compositor"];

  const stiffness = input.intent === "ink" ? 360 : input.intent === "3d-stage" ? 280 : 300;
  const durationCapMs = compositorTier === "lightweight-fallback" ? 90 : compositorTier === "balanced-60hz" ? 150 : 180;
  const vectorState = input.vectorState ?? "idle";

  return {
    primaryChannel,
    activeChannels,
    compositorTier,
    frameBudgetMs,
    effectiveRefreshRateHz,
    degradedDueToFrameDrop: severeDrop || mildDrop,
    reducedMotionApplied: false,
    compositorOnlyProperties: COMPOSITOR_ONLY_PROPERTIES,
    forbiddenLayoutProperties: FORBIDDEN_LAYOUT_PROPERTIES,
    layoutId: primaryChannel === "motion" ? (input.layoutId?.trim() || `toonstudio-${input.intent}-chrome`) : null,
    springSpec:
      primaryChannel === "spring-gesture" || primaryChannel === "motion"
        ? {
            stiffness,
            damping: roundMetric(computeCriticalDamping(stiffness, 1), 3),
            mass: 1,
            initialVelocity: clampNumber(input.initialVelocity ?? 0, -4000, 4000),
            durationCapMs,
          }
        : null,
    scrollScrubSpec:
      input.interaction === "vertical-cut-scroll-scrub"
        ? interpolateVerticalScrollScrub({
            scrollY: clampNumber(input.scrollProgress ?? 0.5, 0, 1) * 1000,
            cutStartPx: 0,
            cutEndPx: 1000,
            parallaxTravelPx: severeDrop ? 0 : mildDrop ? 16 : 32,
            prefersReducedMotion: false,
          })
        : null,
    vectorStateSpec:
      input.interaction === "brush-tip-micro-response"
        ? { state: vectorState, scale: severeDrop ? 1 : VECTOR_STATE_SCALE[vectorState], transitionMs: severeDrop ? 60 : 120 }
        : null,
    cssTransitionValue:
      compositorTier === "lightweight-fallback"
        ? "opacity 90ms ease-out"
        : `transform ${durationCapMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(durationCapMs * 0.85)}ms ease-out`,
    rationaleKo: severeDrop
      ? `프레임 시간 ${roundMetric(recentMs, 1)}ms(드롭 ${dropped}회)를 감지해 오프스레드 합성기 경량 모드로 자동 전환했습니다.`
      : mildDrop
        ? `프레임 예산(${baseBudgetMs}ms)을 넘어 60Hz 균형 합성기 단계로 낮춰 입력 지연을 막았습니다.`
        : `${effectiveRefreshRateHz}Hz(${frameBudgetMs}ms) 예산 안에서 ${primaryChannel} 채널과 합성기 전용 속성을 유지합니다.`,
  };
}

const resolveBreakpoint = (widthPx: number): StudioViewportBreakpoint =>
  widthPx < 640 ? "compact-mobile" : widthPx < 1024 ? "tablet-studio" : widthPx < 1920 ? "desktop-studio" : "ultrawide-studio";

const defaultHeightForWidth = (widthPx: number): number =>
  widthPx < 640 ? 720 : widthPx < 1024 ? 768 : widthPx < 1920 ? 900 : 1280;

/**
 * 창작 의도·줌 배율·기기 폭(320~2560px)에 맞춰 5~9개 핵심 액션과 캔버스 가시 면적
 * 82% 이상(정밀 펜선 줌 2.0x 이상 시 88% 이상)을 결정적으로 계산한다.
 */
export function computeGenerativeStudioChromeLayout(input: GenerativeChromeInput): GenerativeStudioChromeLayout {
  const catalog = CREATIVE_INTENT_CHROME_CATALOG[input.intent];
  const viewportWidthPx = Math.round(clampNumber(input.viewportWidthPx, 320, 2560));
  const viewportHeightPx = Math.round(clampNumber(input.viewportHeightPx ?? defaultHeightForWidth(viewportWidthPx), 480, 1600));
  const zoomFactor = roundMetric(clampNumber(input.zoomFactor, 0.25, 16), 2);
  const precisionZoomMode = zoomFactor >= CALM_CHROME_ACTION_BUDGET.precisionZoomThreshold;
  const breakpoint = resolveBreakpoint(viewportWidthPx);
  const minRequiredCanvasPct = precisionZoomMode
    ? CALM_CHROME_ACTION_BUDGET.minCanvasPctPrecisionZoom
    : CALM_CHROME_ACTION_BUDGET.minCanvasPctDefault;

  let topContextBarHeightPx = 44;
  let sideRailWidthPx =
    precisionZoomMode || breakpoint === "compact-mobile"
      ? 0
      : breakpoint === "tablet-studio"
        ? 44
        : breakpoint === "desktop-studio"
          ? 48
          : 52;
  let bottomStripHeightPx = !precisionZoomMode && input.dockPinned && breakpoint === "ultrawide-studio" ? 24 : 0;

  const calcPct = (topH: number, sideW: number, bottomH: number): number =>
    ((Math.max(0, viewportWidthPx - sideW) * Math.max(0, viewportHeightPx - topH - bottomH)) /
      (viewportWidthPx * viewportHeightPx)) *
    100;

  if (calcPct(topContextBarHeightPx, sideRailWidthPx, bottomStripHeightPx) < minRequiredCanvasPct) bottomStripHeightPx = 0;
  if (calcPct(topContextBarHeightPx, sideRailWidthPx, bottomStripHeightPx) < minRequiredCanvasPct) sideRailWidthPx = 0;
  if (calcPct(topContextBarHeightPx, sideRailWidthPx, bottomStripHeightPx) < minRequiredCanvasPct) {
    topContextBarHeightPx = Math.max(36, Math.floor(viewportHeightPx * (1 - minRequiredCanvasPct / 100)));
  }

  const targetCount = precisionZoomMode
    ? 5
    : breakpoint === "compact-mobile"
      ? 5
      : breakpoint === "tablet-studio"
        ? 6
        : breakpoint === "desktop-studio"
          ? 7
          : 8;
  const visibleCount = clampNumber(
    targetCount,
    CALM_CHROME_ACTION_BUDGET.minVisible,
    Math.min(CALM_CHROME_ACTION_BUDGET.maxVisible, catalog.actions.length),
  );
  const visibleActions = catalog.actions.slice(0, visibleCount);
  const collapsedSecondaryActions = catalog.actions.slice(visibleCount);

  const canvasWidth = viewportWidthPx - sideRailWidthPx;
  const canvasHeight = viewportHeightPx - topContextBarHeightPx - bottomStripHeightPx;
  const canvasVisibleAreaRatio = roundMetric((canvasWidth * canvasHeight) / (viewportWidthPx * viewportHeightPx), 4);
  const canvasVisibleAreaPct = roundMetric(canvasVisibleAreaRatio * 100, 1);

  return {
    intent: catalog.intent,
    intentLabelKo: catalog.labelKo,
    intentSummaryKo: catalog.summaryKo,
    accentHueDeg: catalog.accentHueDeg,
    accentOklch: catalog.accentOklch,
    breakpoint,
    viewportWidthPx,
    viewportHeightPx,
    zoomFactor,
    precisionZoomMode,
    topContextBarHeightPx,
    sideRailWidthPx,
    bottomStripHeightPx,
    visibleActions,
    visibleActionCount: visibleActions.length,
    collapsedSecondaryActions,
    collapsedSecondaryCount: collapsedSecondaryActions.length,
    canvasRect: { x: sideRailWidthPx, y: topContextBarHeightPx, width: canvasWidth, height: canvasHeight },
    canvasVisibleAreaRatio,
    canvasVisibleAreaPct,
    minRequiredCanvasPct,
    meetsCanvasBudget: canvasVisibleAreaPct >= minRequiredCanvasPct,
    meetsActionBudget:
      visibleActions.length >= CALM_CHROME_ACTION_BUDGET.minVisible &&
      visibleActions.length <= CALM_CHROME_ACTION_BUDGET.maxVisible,
    recommendedMotionChannel: input.prefersReducedMotion ? "off-thread-compositor" : catalog.recommendedMotionChannel,
  };
}
