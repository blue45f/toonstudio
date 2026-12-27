/**
 * Studio live stroke stabilization.
 *
 * The browser delivers coalesced pointer samples at device-dependent rates, so the stabilizer
 * keeps its own raw/output sample state and normalizes time before choosing a response. All
 * functions are pure and deterministic: the canvas, brush library and tests can share the same
 * behavior without a DOM or Konva dependency.
 */

import {
  normalizeStudioStabilizerSpeedSamples,
  stabilizerStrengthForSpeedSamples,
  type StudioStabilizerSpeedSamples,
} from "./studio-stabilizer-speed-samples";
import {
  STABILIZER_POINT_SCRATCH,
  STABILIZER_TIMING_SCRATCH,
  STUDIO_ADAPTIVE_STABILIZER_BASE_LAG_BUDGET_PX,
  STUDIO_ADAPTIVE_STABILIZER_LAG_BUDGET_PER_STRENGTH_PX,
  STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS,
  STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS,
  STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS,
  STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS,
  STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE,
  STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS,
  clamp,
  clampStrength,
  computeAdaptiveStrength,
  computePrecisionPointInto,
  computeTimeNormalizedEmaPointInto,
  computeWeightedPointInto,
  estimateStandardStabilizerLatencyMs,
  finiteNumber,
  precisionRadiusCssPx,
  resolveSampleTimingInto,
  safeCoordinateScale,
  safeSampleInterval,
  safeTimeStamp,
} from "./stabilizer/stroke-stabilizer-math";
import {
  createStudioLazyBrushStabilizer,
  normalizeStudioLazyBrushOptions,
  shouldApplyStudioLazyBrush,
  type StudioLazyBrushPointerPolicyInput,
  type StudioLazyBrushPointerType,
  type StudioLazyBrushStabilizer,
} from "../workspace/lazy-brush-stabilizer";

export {
  STUDIO_ADAPTIVE_STABILIZER_BASE_LAG_BUDGET_PX,
  STUDIO_ADAPTIVE_STABILIZER_LAG_BUDGET_PER_STRENGTH_PX,
  STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS,
  STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS,
  STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS,
  STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS,
  STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE,
  STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS,
};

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
  ramp?: number;
  floor?: number;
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

export function isStudioStabilizerMode(value: unknown): value is StudioStabilizerMode {
  return value === "standard" || value === "adaptive" || value === "precision" || value === "weighted";
}

export function normalizeStudioStabilizerMode(
  value: unknown,
  fallback: StudioStabilizerMode = "adaptive"
): StudioStabilizerMode {
  return isStudioStabilizerMode(value) ? value : fallback;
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
  resolveSampleTimingInto(previousTime, previous.sampleIntervalMs, sample.timeStamp, STABILIZER_TIMING_SCRATCH);
  const elapsedMs = STABILIZER_TIMING_SCRATCH[0]!;
  const timeStamp = STABILIZER_TIMING_SCRATCH[1]!;
  const sampleIntervalMs = STABILIZER_TIMING_SCRATCH[2]!;
  const distance = Math.hypot(clientX - previousX, clientY - previousY);
  return {
    distance,
    elapsedMs,
    speed: distance / elapsedMs,
    state: {
      clientX,
      clientY,
      timeStamp,
      sampleIntervalMs,
    },
  };
}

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
  const inside = Math.min(
    clamp((speed - (minSpeed - ramp)) / ramp, 0, 1),
    clamp(((maxSpeed + ramp) - speed) / ramp, 0, 1)
  );
  const floor = clamp(finiteNumber(gate.floor, 0), 0, 1);
  return floor + (1 - floor) * (gate.invert ? 1 - inside : inside);
}

export function stabilizeStudioStrokeSample(
  previous: StudioStrokeStabilizerState,
  sample: StudioStabilizerPointSample,
  options: StudioStrokeStabilizerOptions
): StudioStrokeStabilizerResult {
  const prevOutputX = finiteNumber(previous.outputX, 0);
  const prevOutputY = finiteNumber(previous.outputY, 0);
  const prevRawX = finiteNumber(previous.rawX, prevOutputX);
  const prevRawY = finiteNumber(previous.rawY, prevOutputY);
  const prevTimeStamp = safeTimeStamp(previous.timeStamp, 0);
  const prevSampleIntervalMs = safeSampleInterval(previous.sampleIntervalMs);
  const rawX = finiteNumber(sample.x, prevOutputX);
  const rawY = finiteNumber(sample.y, prevOutputY);
  const requestedStrength = clampStrength(options.strength);
  const mode = normalizeStudioStabilizerMode(options.mode);

  resolveSampleTimingInto(prevTimeStamp, prevSampleIntervalMs, sample.timeStamp, STABILIZER_TIMING_SCRATCH);
  const elapsedMs = STABILIZER_TIMING_SCRATCH[0]!;
  const timeStamp = STABILIZER_TIMING_SCRATCH[1]!;
  const sampleIntervalMs = STABILIZER_TIMING_SCRATCH[2]!;

  const coordinateScale = safeCoordinateScale(options.coordinateScale);
  const logicalSpeed = Math.hypot(rawX - prevRawX, rawY - prevRawY) / elapsedMs;
  const speed = logicalSpeed * coordinateScale;
  const speedSamples = options.speedSamples === undefined
    ? null
    : normalizeStudioStabilizerSpeedSamples(options.speedSamples);
  const strength = speedSamples
    ? stabilizerStrengthForSpeedSamples(speedSamples, speed)
    : requestedStrength;

  const gateFactor = options.speedGate === undefined
    ? 1
    : studioStabilizerSpeedGateFactor(options.speedGate, speed);
  const gatedStrength = strength * gateFactor;
  let effectiveStrength = gatedStrength;

  if (mode === "weighted") {
    computeWeightedPointInto(
      prevOutputX, prevOutputY, prevRawX, prevRawY, previous.velocityX, previous.velocityY,
      rawX, rawY, gatedStrength, elapsedMs, coordinateScale, STABILIZER_POINT_SCRATCH
    );
    const outputX = finiteNumber(STABILIZER_POINT_SCRATCH[0], prevOutputX);
    const outputY = finiteNumber(STABILIZER_POINT_SCRATCH[1], prevOutputY);
    return {
      point: [outputX, outputY],
      state: {
        rawX, rawY, outputX, outputY, timeStamp, sampleIntervalMs,
        velocityX: STABILIZER_POINT_SCRATCH[2]!, velocityY: STABILIZER_POINT_SCRATCH[3]!,
      },
      effectiveStrength,
      speed,
      derivedPressure: STABILIZER_POINT_SCRATCH[4]!,
    };
  }

  if (mode === "precision") {
    computePrecisionPointInto(prevOutputX, prevOutputY, rawX, rawY, gatedStrength, coordinateScale, STABILIZER_POINT_SCRATCH);
  } else {
    if (mode === "adaptive") effectiveStrength = computeAdaptiveStrength(gatedStrength, speed);
    // 적응 보정이 빠른 속도에서 0으로 내려갈 때 기본 시정수 8ms도 함께 줄여 경계 튀김을 방지한다.
    const baseResponse = mode === "adaptive" ? (effectiveStrength < 1 ? effectiveStrength : 1) : 1;
    const timeConstantMs = effectiveStrength <= 0 ? 0
      : STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS * baseResponse + STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS * effectiveStrength;
    computeTimeNormalizedEmaPointInto(prevOutputX, prevOutputY, prevRawX, prevRawY, rawX, rawY, timeConstantMs, elapsedMs, STABILIZER_POINT_SCRATCH);
  }

  const outputX = finiteNumber(STABILIZER_POINT_SCRATCH[0], prevOutputX);
  const outputY = finiteNumber(STABILIZER_POINT_SCRATCH[1], prevOutputY);
  return { point: [outputX, outputY], state: { rawX, rawY, outputX, outputY, timeStamp, sampleIntervalMs }, effectiveStrength, speed };
}

function normalizeBridgePointerType(value: unknown): StudioLazyBrushPointerType {
  return value === "mouse" || value === "pen" || value === "touch" ? value : "unknown";
}

function isFiniteBridgeSample(sample: StudioStrokeStabilizerBridgeSample): boolean {
  return Number.isFinite(sample.x) && Number.isFinite(sample.y);
}

function lazyProviderOptions(options: StudioStrokeStabilizerBridgeOptions) {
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

function copyState(state: StudioStrokeStabilizerState): StudioStrokeStabilizerState {
  if (state.velocityX !== undefined) {
    return {
      rawX: state.rawX, rawY: state.rawY, outputX: state.outputX, outputY: state.outputY,
      timeStamp: state.timeStamp, sampleIntervalMs: state.sampleIntervalMs,
      velocityX: state.velocityX, velocityY: state.velocityY,
    };
  }
  return {
    rawX: state.rawX, rawY: state.rawY, outputX: state.outputX, outputY: state.outputY,
    timeStamp: state.timeStamp, sampleIntervalMs: state.sampleIntervalMs,
  };
}

function buildBridgeResult(
  pointX: number, pointY: number, state: StudioStrokeStabilizerState,
  effectiveStrength: number, speed: number, derivedPressure: number | undefined,
  accepted: boolean, provider: StudioStrokeStabilizerProvider, phase: StudioStrokeStabilizerBridgePhase
): StudioStrokeStabilizerBridgeResult {
  if (derivedPressure !== undefined) {
    return { point: [pointX, pointY], state, effectiveStrength, speed, derivedPressure, accepted, provider, phase };
  }
  return { point: [pointX, pointY], state, effectiveStrength, speed, accepted, provider, phase };
}

function previewLazyBrushPointInto(
  state: StudioStrokeStabilizerState,
  sample: StudioStrokeStabilizerBridgeSample,
  options: StudioStrokeStabilizerBridgeOptions,
  out: Float64Array
): void {
  const normalized = normalizeStudioLazyBrushOptions(lazyProviderOptions(options));
  const pointerType = normalizeBridgePointerType(sample.pointerType);
  if (!shouldApplyStudioLazyBrush(pointerType, normalized)) {
    out[0] = sample.x;
    out[1] = sample.y;
    return;
  }

  const dx = sample.x - state.outputX;
  const dy = sample.y - state.outputY;
  const distance = Math.hypot(dx, dy);
  if (distance <= Number.EPSILON || normalized.radiusDocumentPx <= 0) {
    out[0] = normalized.radiusDocumentPx <= 0 ? sample.x : state.outputX;
    out[1] = normalized.radiusDocumentPx <= 0 ? sample.y : state.outputY;
    return;
  }

  // Match lazy-brush 2.x's tenth-pixel boundary without mutating committed provider state.
  const crossesRadius = Math.round((distance - normalized.radiusDocumentPx) * 10) / 10 > 0;
  if (!crossesRadius) {
    out[0] = state.outputX;
    out[1] = state.outputY;
    return;
  }

  const travel = distance - normalized.radiusDocumentPx;
  const friction = normalized.friction;
  const travelRatio = friction <= 0 ? 1 : 1 - Math.sqrt(1 - (1 - friction) ** 2);
  const scale = (travel * travelRatio) / distance;
  out[0] = state.outputX + dx * scale;
  out[1] = state.outputY + dy * scale;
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
  private readonly lazyBrush: StudioLazyBrushStabilizer = createStudioLazyBrushStabilizer();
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
      return buildBridgeResult(state.outputX, state.outputY, copyState(state), clampStrength(options.strength), 0, undefined, true, useLazyProvider ? "lazy-brush" : "pure", "committed");
    }

    const pureResult = stabilizeStudioStrokeSample(this.committedState, sample, options);
    if (!useLazyProvider) {
      this.lazyBrush.reset();
      this.committedState = pureResult.state;
      return buildBridgeResult(pureResult.point[0], pureResult.point[1], copyState(pureResult.state), pureResult.effectiveStrength, pureResult.speed, pureResult.derivedPressure, true, "pure", "committed");
    }

    const lazyOptions = lazyProviderOptions(options);
    if (!this.lazyBrush.initialized) {
      this.lazyBrush.begin({ x: this.committedState.outputX, y: this.committedState.outputY, pointerType: sample.pointerType, pointerId: sample.pointerId }, lazyOptions);
    }
    const lazyResult = this.lazyBrush.update(sample, lazyOptions);
    if (!lazyResult.accepted) return this.rejectedResult("committed");

    const state = lazyResult.firstPoint ? createStudioStrokeStabilizerState(sample) : pureResult.state;
    if (!lazyResult.firstPoint) {
      state.outputX = lazyResult.point[0];
      state.outputY = lazyResult.point[1];
    }
    this.committedState = state;
    return buildBridgeResult(state.outputX, state.outputY, copyState(state), pureResult.effectiveStrength, pureResult.speed, pureResult.derivedPressure, true, "lazy-brush", "committed");
  }

  preview(
    sample: StudioStrokeStabilizerBridgeSample,
    options: StudioStrokeStabilizerBridgeOptions
  ): StudioStrokeStabilizerBridgeResult {
    if (!isFiniteBridgeSample(sample)) return this.rejectedResult("preview");
    const useLazyProvider = options.useLazyPrecision === true && normalizeStudioStabilizerMode(options.mode) === "precision";
    if (!this.committedState) {
      const state = createStudioStrokeStabilizerState(sample);
      return buildBridgeResult(state.outputX, state.outputY, state, clampStrength(options.strength), 0, undefined, true, useLazyProvider ? "lazy-brush" : "pure", "preview");
    }

    const pureResult = stabilizeStudioStrokeSample(this.committedState, sample, options);
    if (!useLazyProvider) {
      return buildBridgeResult(pureResult.point[0], pureResult.point[1], pureResult.state, pureResult.effectiveStrength, pureResult.speed, pureResult.derivedPressure, true, "pure", "preview");
    }

    previewLazyBrushPointInto(this.committedState, sample, options, STABILIZER_POINT_SCRATCH);
    const previewX = STABILIZER_POINT_SCRATCH[0]!;
    const previewY = STABILIZER_POINT_SCRATCH[1]!;
    pureResult.state.outputX = previewX;
    pureResult.state.outputY = previewY;
    return buildBridgeResult(previewX, previewY, pureResult.state, pureResult.effectiveStrength, pureResult.speed, pureResult.derivedPressure, true, "lazy-brush", "preview");
  }

  flush(): StudioStrokeStabilizerBridgeResult | null {
    if (!this.committedState) return null;
    const lazyResult = this.lazyBrush.flush();
    const flushed = flushStudioStrokeStabilizerEndpoint(this.committedState);
    if (lazyResult?.accepted) {
      flushed.state.outputX = lazyResult.point[0];
      flushed.state.outputY = lazyResult.point[1];
    }
    this.committedState = flushed.state;
    return buildBridgeResult(flushed.state.outputX, flushed.state.outputY, copyState(flushed.state), flushed.effectiveStrength, flushed.speed, flushed.derivedPressure, true, lazyResult ? "lazy-brush" : "pure", "flushed");
  }

  private rejectedResult(phase: StudioStrokeStabilizerBridgePhase): StudioStrokeStabilizerBridgeResult {
    const state = this.committedState ? copyState(this.committedState) : createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
    return buildBridgeResult(state.outputX, state.outputY, state, 0, 0, undefined, false, this.lazyBrush.initialized ? "lazy-brush" : "pure", phase);
  }
}

export function createStudioStrokeStabilizerBridge(): StudioStrokeStabilizerBridge {
  return new StudioStrokeStabilizerBridge();
}
