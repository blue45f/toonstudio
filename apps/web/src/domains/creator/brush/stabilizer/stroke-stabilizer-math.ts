/**
 * Pure numeric, timing and curve helpers for live stroke stabilization.
 *
 * Hot-path functions write into caller-provided or module-private Float64Array scratch buffers so
 * pointer-move sampling avoids intermediate tuple, closure and wrapper-object allocations.
 */

import { STABILIZER_MAX } from "../brush";
import {
  FIXED_RATE_STROKE_FILTER_TICK_MS,
  resolveFixedRateStrokeFilterParameters,
} from "../../workspace/fixed-rate-stroke-filter";

/** Neutral starting estimate for common 120Hz pen hardware. Replaced by the first valid dt. */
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
/** 속도 게이트 경계 램프 폭(CSS px/ms). 경계에서 보정량이 0↔1로 튀지 않게 한다. */
export const STUDIO_STABILIZER_SPEED_GATE_RAMP_PX_PER_MS = 0.08;
/** Weighted: 이 화면 속도(CSS px/ms)에서 도출 필압이 하한에 닿는다. */
export const STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS = 2.4;
/** Weighted: 도출 필압 하한. 완전히 사라지지 않아 획이 끊기지 않는다. */
export const STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE = 0.25;
const WEIGHTED_MAX_VELOCITY_PX_PER_MS = 50;
const STANDARD_LATENCY_RESPONSE_TARGET = 0.9;
const STANDARD_LATENCY_ESTIMATE_LIMIT_MS = 5_000;

/**
 * Reusable single-threaded scratch buffers for synchronous hot-path reads.
 * - `STABILIZER_TIMING_SCRATCH`: `[elapsedMs, timeStamp, sampleIntervalMs]`
 * - `STABILIZER_POINT_SCRATCH`: `[outputX, outputY, velocityX, velocityY, derivedPressure]`
 */
export const STABILIZER_TIMING_SCRATCH = new Float64Array(3);
export const STABILIZER_POINT_SCRATCH = new Float64Array(5);

let latencyStagesScratch = new Float64Array(8);

export function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clampStrength(value: unknown): number {
  return clamp(finiteNumber(value, 0), 0, STABILIZER_MAX);
}

export function safeCoordinateScale(value: unknown): number {
  return clamp(finiteNumber(value, 1), 0.01, 64);
}

export function safeTimeStamp(value: unknown, fallback: number): number {
  const timeStamp = finiteNumber(value, fallback);
  return timeStamp >= 0 ? timeStamp : fallback;
}

export function safeSampleInterval(value: unknown): number {
  return clamp(
    finiteNumber(value, STUDIO_POINTER_DEFAULT_SAMPLE_INTERVAL_MS),
    MIN_SAMPLE_MS,
    MAX_SAMPLE_MS
  );
}

/**
 * Resolves monotonic elapsed time and trustworthy cadence into `STABILIZER_TIMING_SCRATCH`
 * (`[elapsedMs, timeStamp, sampleIntervalMs]`) while re-anchoring to native timestamps.
 *
 * Advancing the stored timestamp by a synthetic cadence can outrun subsequent native samples,
 * making a healthy stream look permanently regressing. Re-anchoring recovers on the next valid dt.
 */
export function resolveSampleTimingInto(
  previousTimeStamp: number,
  previousSampleIntervalMs: number,
  sampleTimeStamp: unknown,
  out3: Float64Array = STABILIZER_TIMING_SCRATCH
): void {
  const rawTimeStamp = safeTimeStamp(sampleTimeStamp, previousTimeStamp);
  const rawElapsed = rawTimeStamp - previousTimeStamp;
  if (Number.isFinite(rawElapsed) && rawElapsed > 0) {
    const elapsedMs = clamp(rawElapsed, MIN_SAMPLE_MS, MAX_SAMPLE_MS);
    out3[0] = elapsedMs;
    out3[1] = rawTimeStamp;
    // A long pause is not a hardware cadence. Keep the prior estimate for a subsequent
    // reduced-timestamp sample instead of making that sample look artificially slow.
    out3[2] = rawElapsed <= MAX_SAMPLE_MS
      ? elapsedMs
      : safeSampleInterval(previousSampleIntervalMs);
    return;
  }
  const elapsedMs = safeSampleInterval(previousSampleIntervalMs);
  out3[0] = elapsedMs;
  out3[1] = rawTimeStamp;
  out3[2] = elapsedMs;
}

/**
 * Estimates the fixed-rate cascade's 90% unit-step response on its actual 5ms logical clock.
 * Reading production filter parameters keeps the UI estimate aligned without mutating live state.
 */
export function estimateStandardStabilizerLatencyMs(strength: number): number {
  const parameters = resolveFixedRateStrokeFilterParameters(strength);
  const stageCount = parameters.stageCount;
  if (latencyStagesScratch.length < stageCount) {
    latencyStagesScratch = new Float64Array(stageCount);
  } else {
    latencyStagesScratch.fill(0, 0, stageCount);
  }
  const stages = latencyStagesScratch;
  const alpha = parameters.alpha;
  const maximumTicks = Math.ceil(
    STANDARD_LATENCY_ESTIMATE_LIMIT_MS / FIXED_RATE_STROKE_FILTER_TICK_MS
  );

  for (let tick = 1; tick <= maximumTicks; tick += 1) {
    let input = 1;
    for (let stageIndex = 0; stageIndex < stageCount; stageIndex += 1) {
      const current = stages[stageIndex]!;
      const output = current + (input - current) * alpha;
      stages[stageIndex] = output;
      input = output;
    }
    if (input >= STANDARD_LATENCY_RESPONSE_TARGET) {
      return tick * FIXED_RATE_STROKE_FILTER_TICK_MS;
    }
  }

  return STANDARD_LATENCY_ESTIMATE_LIMIT_MS;
}

export function computeAdaptiveStrength(strength: number, speed: number): number {
  const speedProgress = clamp(
    (speed - ADAPTIVE_SLOW_SPEED) / (ADAPTIVE_FAST_SPEED - ADAPTIVE_SLOW_SPEED),
    0,
    1
  );
  // Slow detail work receives a small stability boost. Fast flicks retain at most 30% of the
  // requested drag, then the screen-space lag budget below may reduce it further.
  const velocityAdjustedStrength = clamp(
    strength * (1.15 - speedProgress * 0.85),
    0,
    STABILIZER_MAX
  );
  if (speed <= Number.EPSILON) return velocityAdjustedStrength;

  const spatialLagBudget =
    STUDIO_ADAPTIVE_STABILIZER_BASE_LAG_BUDGET_PX
    + strength * STUDIO_ADAPTIVE_STABILIZER_LAG_BUDGET_PER_STRENGTH_PX;
  const maximumTimeConstantMs = spatialLagBudget / speed;
  const lagBoundedStrength = (
    maximumTimeConstantMs - STUDIO_STABILIZER_MIN_TIME_CONSTANT_MS
  ) / STUDIO_STABILIZER_TIME_CONSTANT_PER_STRENGTH_MS;
  return clamp(
    velocityAdjustedStrength < lagBoundedStrength ? velocityAdjustedStrength : lagBoundedStrength,
    0,
    STABILIZER_MAX
  );
}

export function precisionRadiusCssPx(strength: number): number {
  return strength <= 0 ? 0 : 1.5 + strength * 2.35;
}

export function computePrecisionPointInto(
  outputX: number,
  outputY: number,
  rawX: number,
  rawY: number,
  strength: number,
  coordinateScale: number,
  out: Float64Array = STABILIZER_POINT_SCRATCH
): void {
  if (strength <= 0) {
    out[0] = rawX;
    out[1] = rawY;
    return;
  }
  const dx = rawX - outputX;
  const dy = rawY - outputY;
  const distance = Math.hypot(dx, dy);
  const radius = precisionRadiusCssPx(strength) / coordinateScale;
  if (distance <= radius || distance <= Number.EPSILON) {
    out[0] = outputX;
    out[1] = outputY;
    return;
  }
  const travel = distance - radius;
  const ratio = travel / distance;
  out[0] = outputX + dx * ratio;
  out[1] = outputY + dy * ratio;
}

/**
 * Weighted physics step: critically damped spring-damper analytic solution for a linear ramp
 * target. Writes `[outputX, outputY, velocityX, velocityY, derivedPressure]` into `out`.
 */
export function computeWeightedPointInto(
  prevOutputX: number,
  prevOutputY: number,
  prevRawX: number,
  prevRawY: number,
  prevVelocityX: number | undefined,
  prevVelocityY: number | undefined,
  rawX: number,
  rawY: number,
  strength: number,
  elapsedMs: number,
  coordinateScale: number,
  out: Float64Array = STABILIZER_POINT_SCRATCH
): void {
  if (strength <= 0) {
    out[0] = rawX;
    out[1] = rawY;
    out[2] = 0;
    out[3] = 0;
    out[4] = 1;
    return;
  }
  const omega = 2 / (6 + strength * 2.2);
  const phase = omega * elapsedMs;
  const decay = Math.exp(-phase);
  const stepGain = 1 - (1 + phase) * decay;
  const rampGain = 1 + decay - 2 * (1 - decay) / phase;
  const gapCoeff = omega * phase * decay;
  const velDecay = (1 - phase) * decay;
  const invElapsed = 1 / elapsedMs;
  const speedLimit = WEIGHTED_MAX_VELOCITY_PX_PER_MS;
  const maxTravel = speedLimit * elapsedMs;

  const vx0 = clamp(finiteNumber(prevVelocityX, 0), -speedLimit, speedLimit);
  const gapX = prevRawX - prevOutputX;
  const travelX = rawX - prevRawX;
  const dispX = gapX * stepGain + vx0 * elapsedMs * decay + travelX * rampGain;
  const nextVx = clamp(gapX * gapCoeff + vx0 * velDecay + travelX * invElapsed * stepGain, -speedLimit, speedLimit);

  const vy0 = clamp(finiteNumber(prevVelocityY, 0), -speedLimit, speedLimit);
  const gapY = prevRawY - prevOutputY;
  const travelY = rawY - prevRawY;
  const dispY = gapY * stepGain + vy0 * elapsedMs * decay + travelY * rampGain;
  const nextVy = clamp(gapY * gapCoeff + vy0 * velDecay + travelY * invElapsed * stepGain, -speedLimit, speedLimit);

  const speedCss = Math.hypot(nextVx, nextVy) * coordinateScale;
  const derivedPressure = clamp(
    1
      - (speedCss / STUDIO_WEIGHTED_PRESSURE_FLOOR_SPEED_PX_PER_MS)
        * (1 - STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE),
    STUDIO_WEIGHTED_MIN_DERIVED_PRESSURE,
    1
  );

  out[0] = prevOutputX + clamp(dispX, -maxTravel, maxTravel);
  out[1] = prevOutputY + clamp(dispY, -maxTravel, maxTravel);
  out[2] = nextVx;
  out[3] = nextVy;
  out[4] = derivedPressure;
}

export function computeTimeNormalizedEmaPointInto(
  outputX: number,
  outputY: number,
  previousRawX: number,
  previousRawY: number,
  rawX: number,
  rawY: number,
  timeConstantMs: number,
  elapsedMs: number,
  out: Float64Array = STABILIZER_POINT_SCRATCH
): void {
  if (timeConstantMs <= 0) {
    out[0] = rawX;
    out[1] = rawY;
    return;
  }
  const decay = Math.exp(-elapsedMs / timeConstantMs);
  const oneMinusDecay = 1 - decay;
  // Exact continuous-time integration assuming linear motion between pointer samples so 60/120/240Hz
  // produce identical lag instead of zero-order hold step drift.
  const rampGain = elapsedMs - timeConstantMs * oneMinusDecay;
  const invElapsed = 1 / elapsedMs;
  out[0] = outputX * decay + previousRawX * oneMinusDecay + (rawX - previousRawX) * invElapsed * rampGain;
  out[1] = outputY * decay + previousRawY * oneMinusDecay + (rawY - previousRawY) * invElapsed * rampGain;
}
