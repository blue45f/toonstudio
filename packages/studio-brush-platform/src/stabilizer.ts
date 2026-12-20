import {
  createOneEuroCentripetalConfig,
  filter1EuroCentripetalSplineSoA,
} from "./extreme-brush-hotpath";
import { getStudioBrushWasm64Accelerator } from "./wasm64-brush-kernel-bridge";

import type {
  ModeledSampleIR,
  StabilizerGraphIR,
} from "@toonstudio/studio-project-model";

/**
 * Custom stabilizer stage (ADR 0005 + Extreme Brush Hot-Path AC-002):
 *
 * - "ema": exponential moving average on positions. Zero-lag start, endpoint
 *   resolved so line endings stay where the artist lifted the pen.
 * - "spring": critically-damped spring follower — heavier smoothing with the
 *   pulled-string feel used for long inking strokes.
 * - "one-euro": pixel-velocity-calibrated zero-phase isotropic 1-Euro filter +
 *   macro-chord comic ink corner clamping + C2/G2 quintic-Hermite centripetal
 *   (alpha = 0.5) adaptive subdivision (< 0.035 px chord error).
 */

let stabilizerPackedScratch = new Float64Array(0);
let stabilizerOutScratch = new Float64Array(0);
let oneEuroInScratch = new Float64Array(0);
let oneEuroOutScratch = new Float64Array(0);

function getStabilizerPackedScratch(minLength: number): Float64Array {
  if (stabilizerPackedScratch.length < minLength) {
    let nextLen = Math.max(256 * 3, stabilizerPackedScratch.length);
    while (nextLen < minLength) nextLen *= 2;
    stabilizerPackedScratch = new Float64Array(nextLen);
  }
  return stabilizerPackedScratch;
}

function getStabilizerOutScratch(minLength: number): Float64Array {
  if (stabilizerOutScratch.length < minLength) {
    let nextLen = Math.max(256 * 2, stabilizerOutScratch.length);
    while (nextLen < minLength) nextLen *= 2;
    stabilizerOutScratch = new Float64Array(nextLen);
  }
  return stabilizerOutScratch.subarray(0, minLength);
}

function ensureOneEuroScratch(sampleCount: number): void {
  const minIn = sampleCount * 4;
  if (oneEuroInScratch.length < minIn) {
    oneEuroInScratch = new Float64Array(Math.max(1024, oneEuroInScratch.length * 2, minIn));
  }
  const minOut = Math.max(sampleCount * 32, 1024) * 4;
  if (oneEuroOutScratch.length < minOut) {
    oneEuroOutScratch = new Float64Array(Math.max(4096, oneEuroOutScratch.length * 2, minOut));
  }
}

export function applyStabilizer(
  samples: readonly ModeledSampleIR[],
  config: StabilizerGraphIR,
): ModeledSampleIR[] {
  if (config.kind === "none" || config.strength === 0 || samples.length < 3) {
    return [...samples];
  }
  if (config.kind === "one-euro") {
    return oneEuroCentripetalStabilize(samples, config);
  }
  const wasmAccel = getStudioBrushWasm64Accelerator();
  if (
    wasmAccel &&
    (config.kind === "ema" || config.kind === "spring") &&
    Number.isFinite(config.strength)
  ) {
    const sampleCount = samples.length;
    const packedLen = sampleCount * 3;
    const packed = getStabilizerPackedScratch(packedLen);
    let allFinite = true;
    for (let i = 0; i < sampleCount; i += 1) {
      const s = samples[i]!;
      const x = s.x;
      const y = s.y;
      const tMs = s.tMs;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(tMs)) {
        allFinite = false;
        break;
      }
      const base = i * 3;
      packed[base] = x;
      packed[base + 1] = y;
      packed[base + 2] = tMs;
    }
    if (allFinite) {
      try {
        const outLen = sampleCount * 2;
        const xyOut = wasmAccel.stabilizeStrokeSamples(
          packed.subarray(0, packedLen),
          config.kind,
          config.strength,
          getStabilizerOutScratch(outLen),
        );
        if (xyOut.length === outLen) {
          const out = new Array<ModeledSampleIR>(sampleCount);
          const lastIdx = sampleCount - 1;
          for (let i = 0; i < lastIdx; i += 1) {
            const s = samples[i]!;
            const base = i * 2;
            out[i] = { ...s, x: xyOut[base]!, y: xyOut[base + 1]! };
          }
          out[lastIdx] = { ...samples[lastIdx]! };
          return out;
        }
      } catch {
        // Fail-Closed: TS 참조 보정기로 즉시 복귀
      }
    }
  }
  const smoothed =
    config.kind === "ema" ? emaStabilize(samples, config) : springStabilize(samples, config);
  return resolveEndpointTail(smoothed, samples, config.strength);
}

function oneEuroCentripetalStabilize(
  samples: readonly ModeledSampleIR[],
  config: StabilizerGraphIR,
): ModeledSampleIR[] {
  const n = samples.length;
  ensureOneEuroScratch(n);
  for (let i = 0; i < n; i += 1) {
    const s = samples[i]!;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.tMs)
      || !Number.isFinite(s.altitudeDeg) || !Number.isFinite(s.azimuthDeg)
      || (i > 0 && s.tMs < samples[i - 1]!.tMs)) {
      return [...samples];
    }
    const b = i * 4;
    oneEuroInScratch[b] = s.x;
    oneEuroInScratch[b + 1] = s.y;
    oneEuroInScratch[b + 2] = s.tMs;
    oneEuroInScratch[b + 3] = Number.isFinite(s.pressure) ? s.pressure : 0.5;
  }
  const cfg = createOneEuroCentripetalConfig(config.strength);
  const outCount = filter1EuroCentripetalSplineSoA(oneEuroInScratch, n, cfg, oneEuroOutScratch);
  if (outCount <= 0) return [...samples];

  const firstRaw = samples[0]!;
  const lastRaw = samples[n - 1]!;
  const out = new Array<ModeledSampleIR>(outCount);
  let orientationIndex = 0;
  for (let i = 0; i < outCount; i += 1) {
    const b = i * 4;
    const x = i === 0 ? firstRaw.x : i === outCount - 1 ? lastRaw.x : oneEuroOutScratch[b]!;
    const y = i === 0 ? firstRaw.y : i === outCount - 1 ? lastRaw.y : oneEuroOutScratch[b + 1]!;
    const tMs = oneEuroOutScratch[b + 2]!;
    const pressure = oneEuroOutScratch[b + 3]!;
    while (orientationIndex + 1 < n - 1 && samples[orientationIndex + 1]!.tMs <= tMs) {
      orientationIndex += 1;
    }
    const left = samples[orientationIndex]!;
    const right = samples[orientationIndex + 1]!;
    const duration = right.tMs - left.tMs;
    const weight = duration > 0 ? Math.max(0, Math.min(1, (tMs - left.tMs) / duration)) : 0;
    const turn = ((right.azimuthDeg - left.azimuthDeg + 180) % 360 + 360) % 360 - 180;
    const altitude = left.altitudeDeg + (right.altitudeDeg - left.altitudeDeg) * weight;
    const azimuth = ((left.azimuthDeg + turn * weight) % 360 + 360) % 360;
    const endpoint = i === 0 ? firstRaw : i === outCount - 1 ? lastRaw : undefined;
    let velocity = firstRaw.velocity;
    if (i > 0) {
      const pb = (i - 1) * 4;
      const dtS = Math.max(1e-4, Math.abs(tMs - oneEuroOutScratch[pb + 2]!) * 0.001);
      velocity = Math.hypot(x - oneEuroOutScratch[pb]!, y - oneEuroOutScratch[pb + 1]!) / dtS;
    }
    out[i] = {
      x,
      y,
      tMs,
      pressure,
      velocity,
      altitudeDeg: endpoint?.altitudeDeg ?? altitude,
      azimuthDeg: endpoint?.azimuthDeg ?? azimuth,
    };
  }
  return out;
}

function emaStabilize(
  samples: readonly ModeledSampleIR[],
  config: StabilizerGraphIR,
): ModeledSampleIR[] {
  const follow = 1 - config.strength * 0.95;
  const out = new Array<ModeledSampleIR>(samples.length);
  let x = samples[0]?.x ?? 0;
  let y = samples[0]?.y ?? 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    x += (sample.x - x) * follow;
    y += (sample.y - y) * follow;
    out[i] = { ...sample, x, y };
  }
  return out;
}

function springStabilize(
  samples: readonly ModeledSampleIR[],
  config: StabilizerGraphIR,
): ModeledSampleIR[] {
  const stiffness = 1 - config.strength * 0.9;
  const out = new Array<ModeledSampleIR>(samples.length);
  let px = samples[0]?.x ?? 0;
  let py = samples[0]?.y ?? 0;
  let vx = 0;
  let vy = 0;
  let previousT = samples[0]?.tMs ?? 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    const dt = Math.min(4, Math.max(0.5, (sample.tMs - previousT) / 8));
    previousT = sample.tMs;
    const omega = stiffness;
    const ax = omega * omega * (sample.x - px) - 2 * omega * vx;
    const ay = omega * omega * (sample.y - py) - 2 * omega * vy;
    vx += ax * dt;
    vy += ay * dt;
    px += vx * dt;
    py += vy * dt;
    out[i] = { ...sample, x: px, y: py };
  }
  return out;
}

function endpointTailSampleCount(strength: number, sampleCount: number): number {
  const follow = 1 - strength * 0.95;
  const decayPerSample = Math.max(1e-6, 1 - follow);
  const convergenceSamples = Math.log(0.1) / Math.log(decayPerSample);
  return Math.min(sampleCount - 1, Math.max(3, Math.min(24, Math.ceil(convergenceSamples))));
}

function resolveEndpointTail(
  smoothed: ModeledSampleIR[],
  samples: readonly ModeledSampleIR[],
  strength: number,
): ModeledSampleIR[] {
  const lastIndex = smoothed.length - 1;
  const rawLast = samples[lastIndex];
  const smoothedLast = smoothed[lastIndex];
  if (!rawLast || !smoothedLast) return smoothed;
  const residualX = rawLast.x - smoothedLast.x;
  const residualY = rawLast.y - smoothedLast.y;
  const tailCount = endpointTailSampleCount(strength, smoothed.length);
  for (let offset = 1; offset < tailCount; offset += 1) {
    const index = lastIndex - tailCount + offset;
    const sample = smoothed[index];
    if (!sample) continue;
    const progress = offset / tailCount;
    const weight = progress * progress * (3 - 2 * progress);
    smoothed[index] = {
      ...sample,
      x: sample.x + residualX * weight,
      y: sample.y + residualY * weight,
    };
  }
  smoothed[lastIndex] = { ...rawLast };
  return smoothed;
}

/** Mean squared perpendicular jitter against the chord — test metric. */
export function pathJitterEnergy(samples: readonly ModeledSampleIR[]): number {
  if (samples.length < 3) return 0;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return 0;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy) || 1;
  let energy = 0;
  for (const sample of samples) {
    const distance =
      Math.abs(dy * sample.x - dx * sample.y + last.x * first.y - last.y * first.x) / length;
    energy += distance * distance;
  }
  return energy / samples.length;
}

/**
 * Largest absolute turn angle (radians) across the trailing `segmentCount`
 * segments — test metric for the endpoint kink a hard final snap produces.
 */
export function pathEndpointKinkAngle(
  samples: readonly ModeledSampleIR[],
  segmentCount = 3,
): number {
  const lastIndex = samples.length - 1;
  const firstVertex = Math.max(1, lastIndex - segmentCount + 1);
  let maxTurn = 0;
  for (let index = firstVertex; index < lastIndex; index += 1) {
    const previous = samples[index - 1];
    const vertex = samples[index];
    const next = samples[index + 1];
    if (!previous || !vertex || !next) continue;
    const inX = vertex.x - previous.x;
    const inY = vertex.y - previous.y;
    const outX = next.x - vertex.x;
    const outY = next.y - vertex.y;
    if ((inX === 0 && inY === 0) || (outX === 0 && outY === 0)) continue;
    const turn = Math.abs(Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY));
    maxTurn = Math.max(maxTurn, turn);
  }
  return maxTurn;
}
