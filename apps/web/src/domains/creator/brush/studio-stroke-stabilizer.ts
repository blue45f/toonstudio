/**
 * Studio live stroke stabilization.
 *
 * The browser delivers coalesced pointer samples at device-dependent rates, so the stabilizer
 * keeps its own raw/output sample state and normalizes time before choosing a response. All
 * functions are pure and deterministic: the canvas, brush library and tests can share the same
 * behavior without a DOM or Konva dependency.
 */

import { STABILIZER_MAX } from "../studio-brush";
import { normalizeStudioStabilizerSpeedSamples, stabilizerStrengthForSpeedSamples, type StudioStabilizerSpeedSamples } from "./studio-stabilizer-speed-samples";
import {
  FIXED_RATE_STROKE_FILTER_TICK_MS,
  resolveFixedRateStrokeFilterParameters,
} from "../studio-fixed-rate-stroke-filter";
import {
  createStudioLazyBrushStabilizer,
  normalizeStudioLazyBrushOptions,
  shouldApplyStudioLazyBrush,
  type StudioLazyBrushPointerPolicyInput,
  type StudioLazyBrushPointerType,
  type StudioLazyBrushStabilizer,
} from "../studio-lazy-brush-stabilizer";

export const STUDIO_STABILIZER_MODES = [
  {
    id: "standard",
    label: "고정 주기",
    description: "보정 0은 코얼레스트 입력을 즉시 반영하고, 0보다 크면 5ms 단계식 필터를 적용해요.",
  },
  {
    id: "adaptive",
    label: "속도 적응",
    description: "느린 선은 더 안정시키고 빠른 플릭은 지연을 줄여요.",
  },
  {
    id: "precision",
    label: "정밀 추적",
    description: "펜 끝을 가상의 끈으로 의도적으로 뒤따라 긴 선화와 곡선을 정교하게 만들어요.",
  },
  {
    id: "weighted",
    label: "무게 추",
    description: "질량을 가진 추가 펜을 끌듯 따라오고, 이동 속도에서 필압을 도출해 빠른 획 끝이 자연스럽게 가늘어져요.",
  },
] as const;

export type StudioStabilizerMode = (typeof STUDIO_STABILIZER_MODES)[number]["id"];

export type StudioStabilizerLatencyKind =
  | "instant"
  | "estimated"
  | "variable"
  | "guided";

export interface StudioStabilizerLatencyDescription {
  kind: StudioStabilizerLatencyKind;
  /** Compact status text intended for controls and badges. */
  label: string;
  /** Accessible explanation of what the status means for the current mode. */
  description: string;
  /** Standard-mode 90% step-response estimate. Categorical modes intentionally return null. */
  estimatedMs: number | null;
}

export interface StudioStabilizerPointSample {
  x: number;
  y: number;
  timeStamp?: number;
}

export interface StudioStrokeStabilizerState {
  rawX: number;
  rawY: number;
  outputX: number;
  outputY: number;
  timeStamp: number;
  /** Last trustworthy hardware cadence, reused when a browser timestamp repeats or regresses. */
  sampleIntervalMs: number;
  /**
   * Weighted-mode spring velocity in logical px/ms. Optional and only populated after a weighted
   * sample: the three original modes never read or write it, so their state stays byte-identical.
   */
  velocityX?: number;
  velocityY?: number;
}

/** 화면 CSS 좌표 기준 속도 추적 상태. 캔버스 줌과 기기 샘플 주기의 영향을 분리한다. */
export interface StudioPointerVelocityState {
  clientX: number;
  clientY: number;
  timeStamp: number;
  /** Last trustworthy hardware cadence, reused when a browser timestamp repeats or regresses. */
  sampleIntervalMs: number;
}

export interface StudioPointerVelocityResult {
  distance: number;
  elapsedMs: number;
  speed: number;
  state: StudioPointerVelocityState;
}

/**
 * 속도 게이트: 정규화된 화면 속도(CSS px/ms)가 구간 안에 있을 때만 보정을 적용한다.
 * Lazy Nezumi의 Speed Smooth처럼 "느릴 때만 보정"을 표현한다. 경계에서는
 * STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS 폭으로 선형 램프를 걸어 보정량이 튀지 않게 한다.
 */
export interface StudioStabilizerSpeedGate {
  /** 구간 하한(CSS px/ms). 이보다 느리면 게이트 밖이다. */
  minSpeed: number;
  /** 구간 상한(CSS px/ms). 이보다 빠르면 게이트 밖이다. */
  maxSpeed: number;
  /** true면 구간 밖에서만 보정을 적용한다(빠를 때만 보정). */
  invert?: boolean;
  /** 경계 램프 폭(CSS px/ms, 기본 0.08)과 게이트가 닫혀도 남기는 최소 계수(0..1, 기본 0: 고정 + 빠를 때 조합). */
  ramp?: number; floor?: number;
}

export interface StudioStrokeStabilizerOptions {
  strength: number;
  mode: StudioStabilizerMode;
  /** 캔버스 논리 좌표 1px이 차지하는 CSS px. 줌과 무관한 속도·가이드 반경에 사용한다. */
  coordinateScale?: number;
  /** 지정하면 실효 강도에 속도 게이트 계수(0..1)를 곱한다. 미지정 시 기존 동작과 동일하다. */
  speedGate?: StudioStabilizerSpeedGate;
  /** 느린 획과 빠른 획의 보정 강도. 없으면 요청 강도만 쓴다. */
  speedSamples?: StudioStabilizerSpeedSamples;
}

/**
 * Explicit opt-in for the stateful lazy-brush provider.
 *
 * `stabilizeStudioStrokeSample()` deliberately stays pure because StudioPage also calls it with
 * speculative pointer predictions and then discards the returned state. A mutable dependency in
 * that function would make previews alter the next real point. Consumers that can distinguish
 * committed from predicted samples may use `StudioStrokeStabilizerBridge` instead.
 */
export interface StudioStrokeStabilizerBridgeOptions extends StudioStrokeStabilizerOptions {
  /** Keep false/omitted to preserve the existing pure precision behavior. */
  useLazyPrecision?: boolean;
  /** Additional lazy-brush drag after the guide radius. */
  lazyFriction?: number;
  /**
   * Precision mode is already an explicit artist choice, so the bridge enables all pointer types
   * by default. A caller may still limit the provider to mouse/touch or pen explicitly.
   */
  lazyPointerPolicy?: StudioLazyBrushPointerPolicyInput;
}

export interface StudioStrokeStabilizerBridgeSample extends StudioStabilizerPointSample {
  pointerType?: StudioLazyBrushPointerType;
  pointerId?: number;
}

export interface StudioStrokeStabilizerResult {
  point: readonly [number, number];
  state: StudioStrokeStabilizerState;
  /** 실제 샘플에 적용된 0..10 강도. 속도 적응 UI/진단에서 사용할 수 있다. */
  effectiveStrength: number;
  /** 정규화된 입력 속도(px/ms). 표준·정밀 모드에서도 진단 일관성을 위해 반환한다. */
  speed: number;
  /**
   * Weighted 모드에서 속도로 도출한 필압 배율(0.25..1). 그 외 모드에서는 undefined다.
   * 소비자는 하드웨어 필압에 이 값을 곱해 빠른 획 끝이 가늘어지는 자동 테이퍼를 얻는다.
   */
  derivedPressure?: number;
}

export type StudioStrokeStabilizerProvider = "pure" | "lazy-brush";
export type StudioStrokeStabilizerBridgePhase = "committed" | "preview" | "flushed";

export interface StudioStrokeStabilizerBridgeResult extends StudioStrokeStabilizerResult {
  /** False means the sample was rejected without changing the last committed provider state. */
  accepted: boolean;
  provider: StudioStrokeStabilizerProvider;
  phase: StudioStrokeStabilizerBridgePhase;
}

/**
 * 포인터를 놓는 순간 라이브 필터의 지연을 확정 raw endpoint까지 따라잡는다. 이 단계가 없으면
 * 강한 EMA/정밀 가이드에서 문서에 저장된 획이 실제 펜을 놓은 위치보다 짧게 끝난다.
 */
export function flushStudioStrokeStabilizerEndpoint(
  state: StudioStrokeStabilizerState
): StudioStrokeStabilizerResult {
  const fallbackX = finiteNumber(state.outputX, 0);
  const fallbackY = finiteNumber(state.outputY, 0);
  const rawX = finiteNumber(state.rawX, fallbackX);
  const rawY = finiteNumber(state.rawY, fallbackY);
  const timeStamp = safeTimeStamp(state.timeStamp, 0);
  return {
    point: [rawX, rawY],
    state: {
      rawX,
      rawY,
      outputX: rawX,
      outputY: rawY,
      timeStamp,
      sampleIntervalMs: safeSampleInterval(state.sampleIntervalMs),
    },
    effectiveStrength: 0,
    speed: 0,
  };
}

/** Neutral starting estimate for common 120Hz pen hardware. It is replaced by the first valid dt. */
export const STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS = 1000 / 120;
const MIN_SAMPLE_MS = 1;
const MAX_SAMPLE_MS = 64;
const ADAPTIVE_SLOW_SPEED = 0.08;
const ADAPTIVE_FAST_SPEED = 1.8;
/** Shared time-constant curve: about 13ms at strength 1 and 56ms at strength 10. */
export const STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS = 8;
export const STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS = 4.8;
/** Maximum steady-state spatial trail allowed by adaptive mode, in CSS pixels. */
export const STUDIO_ADAPTIVE_STABILIZER_BASE_LAG_BUDGET_PX = 2;
export const STUDIO_ADAPTIVE_STABILIZER_LAG_BUDGET_PER_STRENGTH_PX = 0.75;

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampStrength(value: unknown): number {
  return clamp(finiteNumber(value, 0), 0, STABILIZER_MAX);
}

function safeCoordinateScale(value: unknown): number {
  return clamp(finiteNumber(value, 1), 0.01, 64);
}

function safeTimeStamp(value: unknown, fallback: number): number {
  const timeStamp = finiteNumber(value, fallback);
  return timeStamp >= 0 ? timeStamp : fallback;
}

function safeSampleInterval(value: unknown): number {
  return clamp(
    finiteNumber(value, STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS),
    MIN_SAMPLE_MS,
    MAX_SAMPLE_MS
  );
}

interface StudioSampleTiming {
  readonly elapsedMs: number;
  /** Last native timestamp. This deliberately re-anchors after a reduced/regressing clock. */
  readonly timeStamp: number;
  /** Last trustworthy native cadence, excluding pauses and synthetic fallbacks. */
  readonly sampleIntervalMs: number;
}

/**
 * Browser clocks may repeat under timer precision reduction or regress when mixed native clocks
 * enter one coalesced delivery. Keep geometry in delivery order and reuse the last trustworthy
 * cadence for that one sample, but retain the native timestamp as the next comparison baseline.
 *
 * Advancing the stored timestamp by a synthetic cadence is subtly wrong: after one repeated
 * timestamp the synthetic clock can remain ahead of every following native sample, classifying an
 * otherwise healthy stream as permanently regressing. Adaptive stabilization then underestimates
 * speed and feels progressively heavier. Re-anchoring to the latest native timestamp lets the very
 * next valid delta recover without ever feeding a negative/zero elapsed time to the brush math.
 */
function resolveSampleTiming(
  previousTimeStamp: number,
  previousSampleIntervalMs: number,
  sampleTimeStamp: unknown
): StudioSampleTiming {
  const rawTimeStamp = safeTimeStamp(sampleTimeStamp, previousTimeStamp);
  const rawElapsed = rawTimeStamp - previousTimeStamp;
  if (Number.isFinite(rawElapsed) && rawElapsed > 0) {
    const elapsedMs = clamp(rawElapsed, MIN_SAMPLE_MS, MAX_SAMPLE_MS);
    return {
      elapsedMs,
      timeStamp: rawTimeStamp,
      // A long pause is not a hardware cadence. Keep the prior estimate for a subsequent
      // reduced-timestamp sample instead of making that sample look artificially slow.
      sampleIntervalMs: rawElapsed <= MAX_SAMPLE_MS
        ? elapsedMs
        : safeSampleInterval(previousSampleIntervalMs),
    };
  }
  const elapsedMs = safeSampleInterval(previousSampleIntervalMs);
  return {
    elapsedMs,
    timeStamp: rawTimeStamp,
    sampleIntervalMs: elapsedMs,
  };
}

export function isStudioStabilizerMode(value: unknown): value is StudioStabilizerMode {
  return STUDIO_STABILIZER_MODES.some((mode) => mode.id === value);
}

export function normalizeStudioStabilizerMode(
  value: unknown,
  fallback: StudioStabilizerMode = "adaptive"
): StudioStabilizerMode {
  return isStudioStabilizerMode(value) ? value : fallback;
}

const STANDARD_LATENCY_RESPONSE_TARGET = 0.9;
const STANDARD_LATENCY_ESTIMATE_LIMIT_MS = 5_000;

/**
 * Estimates the fixed-rate cascade's 90% unit-step response on its actual 5ms logical clock.
 * Reading the production filter parameters keeps the UI estimate aligned when the cascade is
 * tuned, without running or mutating a live stroke filter.
 */
function estimateStandardStabilizerLatencyMs(strength: number): number {
  const parameters = resolveFixedRateStrokeFilterParameters(strength);
  const stages = Array<number>(parameters.stageCount).fill(0);
  const maximumTicks = Math.ceil(
    STANDARD_LATENCY_ESTIMATE_LIMIT_MS / FIXED_RATE_STROKE_FILTER_TICK_MS
  );

  for (let tick = 1; tick <= maximumTicks; tick += 1) {
    let input = 1;
    for (let stageIndex = 0; stageIndex < stages.length; stageIndex += 1) {
      const output = stages[stageIndex]! + (input - stages[stageIndex]!) * parameters.alpha;
      stages[stageIndex] = output;
      input = output;
    }
    if (input >= STANDARD_LATENCY_RESPONSE_TARGET) {
      return tick * FIXED_RATE_STROKE_FILTER_TICK_MS;
    }
  }

  return STANDARD_LATENCY_ESTIMATE_LIMIT_MS;
}

/** Pure, renderer-neutral input-latency copy for the line-correction UI. */
export function describeStudioStabilizerLatency(
  mode: StudioStabilizerMode,
  requestedStrength: number
): StudioStabilizerLatencyDescription {
  const strength = clampStrength(requestedStrength);
  if (strength <= 0) {
    return {
      kind: "instant",
      label: "즉시",
      description: "입력 보정을 우회해 펜 위치를 바로 반영해요.",
      estimatedMs: 0,
    };
  }

  const normalizedMode = normalizeStudioStabilizerMode(mode);
  if (normalizedMode === "adaptive") {
    return {
      kind: "variable",
      label: "가변 반응",
      description: "느린 선은 더 안정시키고 빠른 플릭은 보정을 줄여 반응 시간이 달라져요.",
      estimatedMs: null,
    };
  }
  if (normalizedMode === "precision") {
    return {
      kind: "guided",
      label: "의도적 후행",
      description: "가이드 끈을 따라 선이 펜 끝보다 뒤에서 움직여요.",
      estimatedMs: null,
    };
  }
  if (normalizedMode === "weighted") {
    return {
      kind: "variable",
      label: "물리 후행",
      description: "무게 추의 관성으로 따라오며, 속도에서 도출한 필압으로 빠른 획 끝이 가늘어져요.",
      estimatedMs: null,
    };
  }

  const estimatedMs = estimateStandardStabilizerLatencyMs(strength);
  return {
    kind: "estimated",
    label: `약 ${estimatedMs}ms`,
    description: "고정 주기 지원 브러시에서 큰 이동의 90%를 따라가는 예상 시간이에요.",
    estimatedMs,
  };
}

export function createStudioStrokeStabilizerState(
  sample: StudioStabilizerPointSample
): StudioStrokeStabilizerState {
  const x = finiteNumber(sample.x, 0);
  const y = finiteNumber(sample.y, 0);
  return {
    rawX: x,
    rawY: y,
    outputX: x,
    outputY: y,
    timeStamp: safeTimeStamp(sample.timeStamp, 0),
    sampleIntervalMs: STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS,
  };
}

export function createStudioPointerVelocityState(sample: {
  clientX?: unknown;
  clientY?: unknown;
  timeStamp?: unknown;
}): StudioPointerVelocityState {
  return {
    clientX: finiteNumber(sample.clientX, 0),
    clientY: finiteNumber(sample.clientY, 0),
    timeStamp: safeTimeStamp(sample.timeStamp, 0),
    sampleIntervalMs: STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS,
  };
}

export function sampleStudioPointerVelocity(
  previous: StudioPointerVelocityState,
  sample: { clientX?: unknown; clientY?: unknown; timeStamp?: unknown }
): StudioPointerVelocityResult {
  const previousX = finiteNumber(previous.clientX, 0);
  const previousY = finiteNumber(previous.clientY, 0);
  const previousTime = safeTimeStamp(previous.timeStamp, 0);
  const clientX = finiteNumber(sample.clientX, previousX);
  const clientY = finiteNumber(sample.clientY, previousY);
  const timing = resolveSampleTiming(
    previousTime,
    previous.sampleIntervalMs,
    sample.timeStamp
  );
  const distance = Math.hypot(clientX - previousX, clientY - previousY);
  return {
    distance,
    elapsedMs: timing.elapsedMs,
    speed: distance / timing.elapsedMs,
    state: {
      clientX,
      clientY,
      timeStamp: timing.timeStamp,
      sampleIntervalMs: timing.sampleIntervalMs,
    },
  };
}

function sampleTiming(
  state: StudioStrokeStabilizerState,
  rawX: number,
  rawY: number,
  sampleTimeStamp: unknown
): {
  elapsedMs: number;
  speed: number;
  timeStamp: number;
  sampleIntervalMs: number;
} {
  const timing = resolveSampleTiming(
    state.timeStamp,
    state.sampleIntervalMs,
    sampleTimeStamp
  );
  const distance = Math.hypot(rawX - state.rawX, rawY - state.rawY);
  return {
    elapsedMs: timing.elapsedMs,
    speed: distance / timing.elapsedMs,
    timeStamp: timing.timeStamp,
    sampleIntervalMs: timing.sampleIntervalMs,
  };
}

function adaptiveStrength(strength: number, speed: number): number {
  const speedProgress = clamp(
    (speed - ADAPTIVE_SLOW_SPEED) / (ADAPTIVE_FAST_SPEED - ADAPTIVE_SLOW_SPEED),
    0,
    1
  );
  // Slow detail work receives a small stability boost. Fast flicks first retain at most 30% of the
  // requested drag, then the screen-space budget below may reduce it further.
  const velocityAdjustedStrength = clamp(
    strength * (1.15 - speedProgress * 0.85),
    0,
    STABILIZER_MAX
  );
  if (speed <= Number.EPSILON) return velocityAdjustedStrength;

  // A time-only smoothing curve still trails farther as the hand moves faster. Bound that trail in
  // screen pixels so zoom, pointer report rate and canvas coordinates cannot turn correction into
  // a long rubber-band tail. Slow detail work remains governed by the requested strength.
  const spatialLagBudget =
    STUDIO_ADAPTIVE_STABILIZER_BASE_LAG_BUDGET_PX
    + strength * STUDIO_ADAPTIVE_STABILIZER_LAG_BUDGET_PER_STRENGTH_PX;
  const maximumTimeConstantMs = spatialLagBudget / speed;
  const lagBoundedStrength = (
    maximumTimeConstantMs - STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS
  ) / STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS;
  return clamp(
    Math.min(velocityAdjustedStrength, lagBoundedStrength),
    0,
    STABILIZER_MAX
  );
}

function precisionPoint(
  outputX: number,
  outputY: number,
  rawX: number,
  rawY: number,
  strength: number,
  coordinateScale: number
): readonly [number, number] {
  if (strength <= 0) return [rawX, rawY];
  const dx = rawX - outputX;
  const dy = rawY - outputY;
  const distance = Math.hypot(dx, dy);
  // A small dead-zone behaves like a virtual guide string. It grows with strength but remains
  // bounded enough for a 1px sample stream to advance at ordinary inking speeds.
  const radius = precisionRadiusCssPx(strength) / coordinateScale;
  if (distance <= radius || distance <= Number.EPSILON) return [outputX, outputY];
  const travel = distance - radius;
  return [outputX + (dx / distance) * travel, outputY + (dy / distance) * travel];
}

function precisionRadiusCssPx(strength: number): number {
  return strength <= 0 ? 0 : 1.5 + strength * 2.35;
}

/** 속도 게이트 경계 램프 폭(CSS px/ms). 경계에서 보정량이 0↔1로 튀지 않게 한다. */
export const STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS = 0.08;

/**
 * 게이트 구간 안쪽 계수(0..1)를 사다리꼴 창으로 계산한다. 구간 안은 1, 밖은 0, 경계 ±램프 구간에서는 선형으로 이어진다.
 * invert면 안/밖이 뒤집히고, floor 가 있으면 계수를 floor..1 로 줄여 게이트 밖에서도 그만큼 보정을 남긴다.
 */
export function studioStabilizerSpeedGateFactor(
  gate: StudioStabilizerSpeedGate | undefined,
  speedCssPxPerMs: number
): number {
  if (!gate) return 1;
  const ramp = clamp(finiteNumber(gate.ramp, STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS), 0.01, 10);
  const minSpeed = clamp(finiteNumber(gate.minSpeed, 0), 0, 100);
  const maxSpeed = clamp(finiteNumber(gate.maxSpeed, 100), minSpeed, 100);
  const speed = finiteNumber(speedCssPxPerMs, 0);
  const inside = Math.min(clamp((speed - (minSpeed - ramp)) / ramp, 0, 1), clamp(((maxSpeed + ramp) - speed) / ramp, 0, 1));
  const floor = clamp(finiteNumber(gate.floor, 0), 0, 1);
  return floor + (1 - floor) * (gate.invert ? 1 - inside : inside);
}

/** Weighted: 이 화면 속도(CSS px/ms)에서 도출 필압이 하한에 닿는다. */
export const STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS = 2.4;
/** Weighted: 도출 필압 하한. 완전히 사라지지 않아 획이 끊기지 않는다. */
export const STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE = 0.25;
const WEIGHTED_MAX_VELOCITY_PX_PER_MS = 50;

/**
 * Weighted 물리 한 걸음: 임계 감쇠 스프링-댐퍼로 추를 목표점으로 끌어당긴다.
 *
 * 강도를 ramp 추종 지연 시간(lagMs)으로 환산해 ω=2/lag, k=ω², c=2ω(ζ=1)로 두면
 * 정상 상태 후행 거리가 lagMs × 속도와 같아져 강도의 체감이 속도와 무관하게 일정하다.
 * 두 펜 좌표 사이를 직선으로 이동하는 목표에 대한 연속시간 해를 사용한다. 같은 경로를
 * 몇 번에 나눠 전달하든 필적과 속도 필압이 같고 샘플당 연산량도 일정하다.
 * derivedPressure는 추의 화면 속도에서 도출한다: 빠를수록 얇게, 멈추면 1로 복귀.
 */
function weightedPoint(
  previous: StudioStrokeStabilizerState,
  rawX: number,
  rawY: number,
  strength: number,
  elapsedMs: number,
  coordinateScale: number
): {
  point: readonly [number, number];
  velocityX: number;
  velocityY: number;
  derivedPressure: number;
} {
  if (strength <= 0) {
    return { point: [rawX, rawY], velocityX: 0, velocityY: 0, derivedPressure: 1 };
  }
  const omega = 2 / (6 + strength * 2.2);
  const phase = omega * elapsedMs;
  const decay = Math.exp(-phase);
  const stepGain = 1 - (1 + phase) * decay;
  const rampGain = 1 + decay - 2 * (1 - decay) / phase;
  const speedLimit = WEIGHTED_MAX_VELOCITY_PX_PER_MS;
  const maxTravel = speedLimit * elapsedMs;

  const advanceAxis = (output: number, from: number, to: number, previousVelocity?: number) => {
    const velocity = clamp(finiteNumber(previousVelocity, 0), -speedLimit, speedLimit);
    const gap = from - output;
    const travel = to - from;
    const displacement = gap * stepGain + velocity * elapsedMs * decay + travel * rampGain;
    const finalVelocity = gap * omega * phase * decay + velocity * (1 - phase) * decay
      + (travel / elapsedMs) * stepGain;
    return {
      position: output + clamp(displacement, -maxTravel, maxTravel),
      velocity: clamp(finalVelocity, -speedLimit, speedLimit),
    };
  };
  const xAxis = advanceAxis(previous.outputX, previous.rawX, rawX, previous.velocityX);
  const yAxis = advanceAxis(previous.outputY, previous.rawY, rawY, previous.velocityY);
  const speedCss = Math.hypot(xAxis.velocity, yAxis.velocity) * coordinateScale;
  const derivedPressure = clamp(
    1
      - (speedCss / STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS)
        * (1 - STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE),
    STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE,
    1
  );
  return {
    point: [xAxis.position, yAxis.position],
    velocityX: xAxis.velocity,
    velocityY: yAxis.velocity,
    derivedPressure,
  };
}

function timeNormalizedEmaPoint(
  outputX: number,
  outputY: number,
  previousRawX: number,
  previousRawY: number,
  rawX: number,
  rawY: number,
  timeConstantMs: number,
  elapsedMs: number
): readonly [number, number] {
  if (timeConstantMs <= 0) return [rawX, rawY];
  const decay = Math.exp(-elapsedMs / timeConstantMs);
  // 샘플 사이 원시 포인터가 직선으로 이동했다고 보고 1차 저역통과 필터의 해를 정확히 적분한다.
  // 단순히 현재 점에 dt 보정 alpha를 곱하면 zero-order hold가 되어 선형 스트로크가 60/120/240Hz
  // 에서 서로 다른 지연을 만든다. rampGain은 그 구간의 입력 이동량을 연속시간으로 반영한다.
  const rampGain = elapsedMs - timeConstantMs * (1 - decay);
  const velocityX = (rawX - previousRawX) / elapsedMs;
  const velocityY = (rawY - previousRawY) / elapsedMs;
  return [
    outputX * decay + previousRawX * (1 - decay) + velocityX * rampGain,
    outputY * decay + previousRawY * (1 - decay) + velocityY * rampGain,
  ];
}

export function stabilizeStudioStrokeSample(
  previous: StudioStrokeStabilizerState,
  sample: StudioStabilizerPointSample,
  options: StudioStrokeStabilizerOptions
): StudioStrokeStabilizerResult {
  const fallbackX = finiteNumber(previous.outputX, 0);
  const fallbackY = finiteNumber(previous.outputY, 0);
  const rawX = finiteNumber(sample.x, fallbackX);
  const rawY = finiteNumber(sample.y, fallbackY);
  const previousTimeStamp = safeTimeStamp(previous.timeStamp, 0);
  const safePrevious: StudioStrokeStabilizerState = {
    rawX: finiteNumber(previous.rawX, fallbackX),
    rawY: finiteNumber(previous.rawY, fallbackY),
    outputX: fallbackX,
    outputY: fallbackY,
    timeStamp: previousTimeStamp,
    sampleIntervalMs: safeSampleInterval(previous.sampleIntervalMs),
    velocityX: previous.velocityX,
    velocityY: previous.velocityY,
  };
  const requestedStrength = clampStrength(options.strength);
  const mode = normalizeStudioStabilizerMode(options.mode);
  const {
    elapsedMs,
    speed: logicalSpeed,
    timeStamp,
    sampleIntervalMs,
  } = sampleTiming(safePrevious, rawX, rawY, sample.timeStamp);
  const coordinateScale = safeCoordinateScale(options.coordinateScale);
  const speed = logicalSpeed * coordinateScale;
  const speedSamples = normalizeStudioStabilizerSpeedSamples(options.speedSamples);
  const strength = speedSamples
    ? stabilizerStrengthForSpeedSamples(speedSamples, speed)
    : requestedStrength;

  const gateFactor = studioStabilizerSpeedGateFactor(options.speedGate, speed);
  const gatedStrength = strength * gateFactor;
  let effectiveStrength = gatedStrength;
  let point: readonly [number, number];
  let derivedPressure: number | undefined;
  let velocityX: number | undefined;
  let velocityY: number | undefined;
  if (mode === "weighted") {
    const weighted = weightedPoint(safePrevious, rawX, rawY, gatedStrength, elapsedMs, coordinateScale);
    point = weighted.point;
    derivedPressure = weighted.derivedPressure;
    velocityX = weighted.velocityX;
    velocityY = weighted.velocityY;
  } else if (mode === "precision") {
    point = precisionPoint(fallbackX, fallbackY, rawX, rawY, gatedStrength, coordinateScale);
  } else {
    if (mode === "adaptive") effectiveStrength = adaptiveStrength(gatedStrength, speed);
    // 적응 보정이 빠른 속도에서 0으로 내려갈 때 기본 시정수 8ms도 함께 줄여
    // 경계 양옆의 거의 같은 입력이 서로 다른 위치로 튀지 않게 한다.
    const baseResponse = mode === "adaptive" ? Math.min(1, effectiveStrength) : 1;
    const timeConstantMs = effectiveStrength <= 0 ? 0
      : STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS * baseResponse
        + STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS * effectiveStrength;
    point = timeNormalizedEmaPoint(
      fallbackX,
      fallbackY,
      safePrevious.rawX,
      safePrevious.rawY,
      rawX,
      rawY,
      timeConstantMs,
      elapsedMs
    );
  }

  const outputX = finiteNumber(point[0], fallbackX);
  const outputY = finiteNumber(point[1], fallbackY);
  return {
    point: [outputX, outputY],
    state: {
      rawX,
      rawY,
      outputX,
      outputY,
      timeStamp,
      sampleIntervalMs,
      ...(velocityX !== undefined ? { velocityX, velocityY } : {}),
    },
    effectiveStrength,
    speed,
    ...(derivedPressure !== undefined ? { derivedPressure } : {}),
  };
}

function normalizeBridgePointerType(value: unknown): StudioLazyBrushPointerType {
  return value === "mouse" || value === "pen" || value === "touch"
    ? value
    : "unknown";
}

function isFiniteBridgeSample(
  sample: StudioStrokeStabilizerBridgeSample
): boolean {
  return Number.isFinite(sample.x) && Number.isFinite(sample.y);
}

function lazyProviderOptions(
  options: StudioStrokeStabilizerBridgeOptions
) {
  const strength = clampStrength(options.strength);
  return {
    enabled: options.useLazyPrecision === true
      && normalizeStudioStabilizerMode(options.mode) === "precision"
      && strength > 0,
    radiusCssPx: precisionRadiusCssPx(strength),
    coordinateScale: safeCoordinateScale(options.coordinateScale),
    friction: options.lazyFriction,
    pointerPolicy: options.lazyPointerPolicy ?? "all",
  } as const;
}

function bridgeResult(
  result: StudioStrokeStabilizerResult,
  input: {
    accepted: boolean;
    provider: StudioStrokeStabilizerProvider;
    phase: StudioStrokeStabilizerBridgePhase;
  }
): StudioStrokeStabilizerBridgeResult {
  return {
    point: [result.point[0], result.point[1]],
    state: { ...result.state },
    effectiveStrength: result.effectiveStrength,
    speed: result.speed,
    ...(result.derivedPressure !== undefined
      ? { derivedPressure: result.derivedPressure }
      : {}),
    accepted: input.accepted,
    provider: input.provider,
    phase: input.phase,
  };
}

function previewLazyBrushPoint(
  state: StudioStrokeStabilizerState,
  sample: StudioStrokeStabilizerBridgeSample,
  options: StudioStrokeStabilizerBridgeOptions
): readonly [number, number] {
  const normalized = normalizeStudioLazyBrushOptions(lazyProviderOptions(options));
  const pointerType = normalizeBridgePointerType(sample.pointerType);
  if (!shouldApplyStudioLazyBrush(pointerType, normalized)) {
    return [sample.x, sample.y];
  }

  const dx = sample.x - state.outputX;
  const dy = sample.y - state.outputY;
  const distance = Math.hypot(dx, dy);
  if (distance <= Number.EPSILON || normalized.radiusDocumentPx <= 0) {
    return normalized.radiusDocumentPx <= 0
      ? [sample.x, sample.y]
      : [state.outputX, state.outputY];
  }

  // Match lazy-brush 2.x's tenth-pixel boundary. Previewing is analytic and never calls update()
  // on the committed mutable provider, so a predicted pointer cannot change the next real point.
  const crossesRadius =
    Math.round((distance - normalized.radiusDocumentPx) * 10) / 10 > 0;
  if (!crossesRadius) return [state.outputX, state.outputY];

  const travel = distance - normalized.radiusDocumentPx;
  const friction = normalized.friction;
  const travelRatio = friction <= 0
    ? 1
    : 1 - Math.sqrt(1 - (1 - friction) ** 2);
  return [
    state.outputX + (dx / distance) * travel * travelRatio,
    state.outputY + (dy / distance) * travel * travelRatio,
  ];
}

/**
 * Stateful provider boundary for consumers that distinguish committed pointer input from preview
 * input. Existing call sites remain on the pure API until they opt in explicitly.
 *
 * - `commit()` is the only method that mutates lazy-brush.
 * - `preview()` analytically evaluates one speculative point from the last committed snapshot.
 * - `flush()` resolves the trailing guide to the actual raw pointer-up endpoint.
 */
export class StudioStrokeStabilizerBridge {
  private readonly lazyBrush: StudioLazyBrushStabilizer =
    createStudioLazyBrushStabilizer();
  private committedState: StudioStrokeStabilizerState | null = null;

  get initialized(): boolean {
    return this.committedState !== null;
  }

  reset(): void {
    this.lazyBrush.reset();
    this.committedState = null;
  }

  commit(
    sample: StudioStrokeStabilizerBridgeSample,
    options: StudioStrokeStabilizerBridgeOptions
  ): StudioStrokeStabilizerBridgeResult {
    if (!isFiniteBridgeSample(sample)) {
      return this.rejectedResult("committed");
    }

    const useLazyProvider =
      options.useLazyPrecision === true
      && normalizeStudioStabilizerMode(options.mode) === "precision";
    if (!this.committedState) {
      const state = createStudioStrokeStabilizerState(sample);
      if (useLazyProvider) {
        this.lazyBrush.begin(sample, lazyProviderOptions(options));
      } else {
        this.lazyBrush.reset();
      }
      this.committedState = state;
      return bridgeResult({
        point: [state.outputX, state.outputY],
        state,
        effectiveStrength: clampStrength(options.strength),
        speed: 0,
      }, {
        accepted: true,
        provider: useLazyProvider ? "lazy-brush" : "pure",
        phase: "committed",
      });
    }

    const pureResult = stabilizeStudioStrokeSample(
      this.committedState,
      sample,
      options
    );
    if (!useLazyProvider) {
      this.lazyBrush.reset();
      this.committedState = pureResult.state;
      return bridgeResult(pureResult, {
        accepted: true,
        provider: "pure",
        phase: "committed",
      });
    }

    if (!this.lazyBrush.initialized) {
      this.lazyBrush.begin({
        x: this.committedState.outputX,
        y: this.committedState.outputY,
        pointerType: sample.pointerType,
        pointerId: sample.pointerId,
      }, lazyProviderOptions(options));
    }
    const lazyResult = this.lazyBrush.update(sample, lazyProviderOptions(options));
    if (!lazyResult.accepted) {
      return this.rejectedResult("committed");
    }

    const state = lazyResult.firstPoint
      ? createStudioStrokeStabilizerState(sample)
      : {
        ...pureResult.state,
        outputX: lazyResult.point[0],
        outputY: lazyResult.point[1],
      };
    this.committedState = state;
    return bridgeResult({
      ...pureResult,
      point: [state.outputX, state.outputY],
      state,
    }, {
      accepted: true,
      provider: "lazy-brush",
      phase: "committed",
    });
  }

  preview(
    sample: StudioStrokeStabilizerBridgeSample,
    options: StudioStrokeStabilizerBridgeOptions
  ): StudioStrokeStabilizerBridgeResult {
    if (!isFiniteBridgeSample(sample)) {
      return this.rejectedResult("preview");
    }
    if (!this.committedState) {
      const state = createStudioStrokeStabilizerState(sample);
      return bridgeResult({
        point: [state.outputX, state.outputY],
        state,
        effectiveStrength: clampStrength(options.strength),
        speed: 0,
      }, {
        accepted: true,
        provider: options.useLazyPrecision === true
          && normalizeStudioStabilizerMode(options.mode) === "precision"
          ? "lazy-brush"
          : "pure",
        phase: "preview",
      });
    }

    const pureResult = stabilizeStudioStrokeSample(
      this.committedState,
      sample,
      options
    );
    const useLazyProvider =
      options.useLazyPrecision === true
      && normalizeStudioStabilizerMode(options.mode) === "precision";
    if (!useLazyProvider) {
      return bridgeResult(pureResult, {
        accepted: true,
        provider: "pure",
        phase: "preview",
      });
    }

    const point = previewLazyBrushPoint(this.committedState, sample, options);
    return bridgeResult({
      ...pureResult,
      point,
      state: {
        ...pureResult.state,
        outputX: point[0],
        outputY: point[1],
      },
    }, {
      accepted: true,
      provider: "lazy-brush",
      phase: "preview",
    });
  }

  flush(): StudioStrokeStabilizerBridgeResult | null {
    if (!this.committedState) return null;
    const lazyResult = this.lazyBrush.flush();
    const flushed = flushStudioStrokeStabilizerEndpoint(this.committedState);
    const result = lazyResult?.accepted
      ? {
        ...flushed,
        point: lazyResult.point,
        state: {
          ...flushed.state,
          outputX: lazyResult.point[0],
          outputY: lazyResult.point[1],
        },
      }
      : flushed;
    this.committedState = result.state;
    return bridgeResult(result, {
      accepted: true,
      provider: lazyResult ? "lazy-brush" : "pure",
      phase: "flushed",
    });
  }

  private rejectedResult(
    phase: StudioStrokeStabilizerBridgePhase
  ): StudioStrokeStabilizerBridgeResult {
    const state = this.committedState
      ? { ...this.committedState }
      : createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
    return bridgeResult({
      point: [state.outputX, state.outputY],
      state,
      effectiveStrength: 0,
      speed: 0,
    }, {
      accepted: false,
      provider: this.lazyBrush.initialized ? "lazy-brush" : "pure",
      phase,
    });
  }
}

export function createStudioStrokeStabilizerBridge(): StudioStrokeStabilizerBridge {
  return new StudioStrokeStabilizerBridge();
}
