/** 강모 붓의 획 전체를 한 번에 펼치고 화소로 찍는다. 한 걸음의 계산은 `bristle-model.ts`에 있다. */

import {
  type BristleBrushConfig,
  type BristleBrushState,
  BristleModelError,
  type BristleSample,
  type BristleStepReport,
  clamp,
  createBristleBrush,
  stepBristles,
} from "./bristle-model";

import type { RasterStrokeSample } from "./raster-compile";
import type { ModeledSampleIR } from "@toonstudio/studio-project-model";

// ---------------------------------------------------------------------------
// Presets (둥근붓 / 평붓 / 갈필용 거친붓)
// ---------------------------------------------------------------------------

export type BristlePresetId = "round" | "flat" | "rough";

/**
 * Three tufts with genuinely different physics, not three colours of the same
 * brush: the round tip keeps a soft edge and holds ink, the flat tip is a wide
 * pre-splayed blade with a hard edge, the rough tip is a sparse stiff-and-
 * uneven tuft that starves early and frays on the first fast stroke (갈필).
 */
export const BRISTLE_PRESETS: Readonly<Record<BristlePresetId, BristleBrushConfig>> =
  Object.freeze({
    round: Object.freeze({
      bristleCount: 16,
      stiffness: 0.55,
      spreadResponse: 0.9,
      inkCapacity: 1,
      seed: 0x5eed_1001,
      baseRadiusPx: 14,
      tipProfile: "round",
      coverage: 1.7,
      hysteresis: 0.35,
      capacityVariation: 0.3,
      splitThreshold: 0.35,
    }),
    flat: Object.freeze({
      bristleCount: 24,
      stiffness: 0.75,
      spreadResponse: 0.45,
      inkCapacity: 1.25,
      seed: 0x5eed_2002,
      baseRadiusPx: 20,
      tipProfile: "flat",
      coverage: 1.9,
      hysteresis: 0.22,
      spreadExponent: 1.1,
      tiltShift: 0.55,
      tiltContact: 0.85,
      layoutJitter: 0.12,
      stiffnessVariation: 0.15,
      radiusVariation: 0.1,
      capacityVariation: 0.2,
      bristlesPerClump: 6,
      splitThreshold: 0.45,
    }),
    rough: Object.freeze({
      bristleCount: 12,
      stiffness: 0.85,
      spreadResponse: 1.35,
      inkCapacity: 0.55,
      seed: 0x5eed_3003,
      baseRadiusPx: 16,
      tipProfile: "irregular",
      coverage: 1.45,
      hysteresis: 0.5,
      flowRate: 0.008,
      capillary: 0.12,
      inkFadeFraction: 0.5,
      layoutJitter: 0.6,
      stiffnessVariation: 0.55,
      radiusVariation: 0.45,
      capacityVariation: 0.55,
      bristlesPerClump: 2,
      splitThreshold: 0.15,
      splitAmplitude: 0.7,
      liftFraction: 0.7,
    }),
  } satisfies Record<BristlePresetId, BristleBrushConfig>);

/** Preset constructor; `overrides` are validated exactly like a raw config. */
export function createBristleBrushFromPreset(
  preset: BristlePresetId,
  overrides: Partial<BristleBrushConfig> = {},
): BristleBrushState {
  const base = BRISTLE_PRESETS[preset];
  if (!base) {
    throw new BristleModelError(`unknown bristle preset ${String(preset)}`);
  }
  return createBristleBrush({ ...base, ...overrides });
}

/** Re-dip the brush. `load` 1 = full, 0.5 = half-loaded. */
export function reloadBristleBrush(state: BristleBrushState, load = 1): void {
  if (!Number.isFinite(load) || load < 0 || load > 1) {
    throw new BristleModelError(`reload load must be within [0, 1], got ${load}`);
  }
  for (let index = 0; index < state.layout.length; index += 1) {
    state.ink[index] = state.layout[index].capacity * load;
  }
}

/** Lift the brush: fan relaxes, contact clears, ink is kept. */
export function resetBristleStroke(state: BristleBrushState): void {
  state.spread = 0;
  state.splitDrive = 0;
  state.pressure = 0;
  state.arcLengthPx = 0;
  state.stepCount = 0;
  state.lastDeposited = 0;
  state.contactAlpha.fill(0);
  state.contactRadius.fill(0);
}

// ---------------------------------------------------------------------------
// Footprint
// ---------------------------------------------------------------------------

/**
 * One bristle's contact disc. Shape-compatible with the analytic dab the
 * raster/WebGPU stamp lanes consume (centre, radius, alpha) — see
 * {@link bristleStrokeTracks} for the Hokusai `addSample` join.
 */
export interface BristleStamp {
  readonly bristleIndex: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  /** Ink left in this hair after the step that produced the stamp. */
  readonly ink: number;
}

export interface BristleFootprint {
  readonly stamps: readonly BristleStamp[];
  readonly contactCount: number;
  /** Alpha-weighted contact centroid — moves with tilt. */
  readonly centroidX: number;
  readonly centroidY: number;
  /** Contact extent measured along the cross-section normal, px. */
  readonly contactWidthPx: number;
  readonly spread: number;
  readonly splitDrive: number;
  readonly inkRatio: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly tangentX: number;
  readonly tangentY: number;
}

const EMPTY_FOOTPRINT_STAMPS: readonly BristleStamp[] = Object.freeze([]);

/**
 * Project the current contact state into a dab-stamp list. Pure: calling it
 * twice without stepping returns identical stamps.
 */
export function bristleFootprint(state: BristleBrushState): BristleFootprint {
  const stamps: BristleStamp[] = [];
  let weight = 0;
  let centroidX = 0;
  let centroidY = 0;
  let minProjection = Number.POSITIVE_INFINITY;
  let maxProjection = Number.NEGATIVE_INFINITY;
  let inkTotal = 0;
  let capacityTotal = 0;

  for (let index = 0; index < state.layout.length; index += 1) {
    inkTotal += state.ink[index];
    capacityTotal += state.layout[index].capacity;
    const alpha = state.contactAlpha[index];
    if (alpha <= 0) continue;
    const x = state.contactX[index];
    const y = state.contactY[index];
    const radius = state.contactRadius[index];
    stamps.push({
      bristleIndex: index,
      x,
      y,
      radius,
      alpha,
      ink: state.ink[index],
    });
    weight += alpha;
    centroidX += x * alpha;
    centroidY += y * alpha;
    const projection = (x - state.x) * state.normalX + (y - state.y) * state.normalY;
    if (projection - radius < minProjection) minProjection = projection - radius;
    if (projection + radius > maxProjection) maxProjection = projection + radius;
  }

  const hasContact = stamps.length > 0;
  return {
    stamps: hasContact ? stamps : EMPTY_FOOTPRINT_STAMPS,
    contactCount: stamps.length,
    centroidX: hasContact && weight > 0 ? centroidX / weight : state.x,
    centroidY: hasContact && weight > 0 ? centroidY / weight : state.y,
    contactWidthPx: hasContact ? maxProjection - minProjection : 0,
    spread: state.spread,
    splitDrive: state.splitDrive,
    inkRatio: capacityTotal > 0 ? clamp(inkTotal / capacityTotal, 0, 1) : 0,
    normalX: state.normalX,
    normalY: state.normalY,
    tangentX: state.tangentX,
    tangentY: state.tangentY,
  };
}

// ---------------------------------------------------------------------------
// Whole-stroke helpers
// ---------------------------------------------------------------------------

/**
 * Per-bristle sample track, byte-compatible with {@link RasterStrokeSample}:
 * feed `samples` straight to `renderCompiledBrushStroke(..., { samples })` and
 * the existing Hokusai/libmypaint dab engine paints that single hair.
 */
export interface BristleTrack {
  readonly bristleIndex: number;
  readonly samples: readonly RasterStrokeSample[];
  /** Mean contact radius of this hair, px (see `radiusLog2`). */
  readonly meanRadiusPx: number;
  /** Peak contact radius, px. */
  readonly maxRadiusPx: number;
  /**
   * `brush.setRadiusLog()` argument reproducing `meanRadiusPx`.
   * Honesty: a Hokusai stroke carries ONE radius, so the per-step radius
   * modulation in `radiusModulation` is what that lane cannot express —
   * it must be lowered into the brush's pressure→radius curve instead.
   */
  readonly radiusLog2: number;
  /** max/mean radius ratio; 1 means the fixed-radius lane is exact. */
  readonly radiusModulation: number;
}

export interface BristleStrokeRun {
  readonly footprints: readonly BristleFootprint[];
  readonly reports: readonly BristleStepReport[];
  readonly steps: number;
  /** Ink units laid down across the whole stroke. */
  readonly deposited: number;
}

export interface RunBristleStrokeOptions {
  /** Collect a footprint per step (default true). Off = simulation only. */
  readonly collectFootprints?: boolean;
  /** Collect a step report per step (default true). */
  readonly collectReports?: boolean;
}

/** Step a whole stroke. The brush state is advanced in place. */
export function runBristleStroke(
  state: BristleBrushState,
  samples: readonly BristleSample[],
  options: RunBristleStrokeOptions = {},
): BristleStrokeRun {
  if (samples.length === 0) {
    throw new BristleModelError("runBristleStroke needs at least one sample");
  }
  const collectFootprints = options.collectFootprints ?? true;
  const collectReports = options.collectReports ?? true;
  const footprints: BristleFootprint[] = [];
  const reports: BristleStepReport[] = [];
  let deposited = 0;
  for (const sample of samples) {
    const report = stepBristles(state, sample);
    deposited += report.deposited;
    if (collectReports) reports.push(report);
    if (collectFootprints) footprints.push(bristleFootprint(state));
  }
  return { footprints, reports, steps: samples.length, deposited };
}

/**
 * Split a stroke's footprints into one `RasterStrokeSample[]` per bristle —
 * the join to the existing dab pipeline. Alpha lowers to the sample's
 * `pressure` so the dab engine's own pressure dynamics carry the fade, and
 * hairs that never touched the surface are omitted entirely.
 */
export function bristleStrokeTracks(
  footprints: readonly BristleFootprint[],
  options: { readonly tiltX?: number; readonly tiltY?: number; readonly stepMs?: number } = {},
): BristleTrack[] {
  const stepMs = options.stepMs ?? 8;
  if (!Number.isFinite(stepMs) || stepMs <= 0) {
    throw new BristleModelError(`stepMs must be a positive number, got ${stepMs}`);
  }
  const tiltX = options.tiltX ?? 0;
  const tiltY = options.tiltY ?? 0;
  const byBristle = new Map<number, { samples: RasterStrokeSample[]; radii: number[] }>();

  footprints.forEach((footprint, step) => {
    for (const stamp of footprint.stamps) {
      let track = byBristle.get(stamp.bristleIndex);
      if (!track) {
        track = { samples: [], radii: [] };
        byBristle.set(stamp.bristleIndex, track);
      }
      track.samples.push({
        x: stamp.x,
        y: stamp.y,
        pressure: clamp(stamp.alpha, 0, 1),
        tiltX,
        tiltY,
        tMs: step * stepMs,
      });
      track.radii.push(stamp.radius);
    }
  });

  const tracks: BristleTrack[] = [];
  for (const bristleIndex of [...byBristle.keys()].sort((a, b) => a - b)) {
    const track = byBristle.get(bristleIndex);
    if (!track || track.radii.length === 0) continue;
    let sum = 0;
    let max = 0;
    for (const radius of track.radii) {
      sum += radius;
      if (radius > max) max = radius;
    }
    const mean = sum / track.radii.length;
    tracks.push({
      bristleIndex,
      samples: track.samples,
      meanRadiusPx: mean,
      maxRadiusPx: max,
      radiusLog2: Math.log2(Math.max(mean, 1e-6)),
      radiusModulation: mean > 0 ? max / mean : 1,
    });
  }
  return tracks;
}

/**
 * Lift `ModeledSampleIR` (the studio input pipeline's currency) into bristle
 * samples, mapping altitude/azimuth onto the same [-1, 1] tilt plane
 * brush-composition's `toRasterSamples` uses.
 */
export function bristleSamplesFromModeled(
  samples: readonly ModeledSampleIR[],
): BristleSample[] {
  return samples.map((sample, index) => {
    const altitudeRad = (sample.altitudeDeg * Math.PI) / 180;
    const azimuthRad = (sample.azimuthDeg * Math.PI) / 180;
    const magnitude = Math.cos(altitudeRad);
    const previous = index > 0 ? samples[index - 1] : undefined;
    return {
      x: sample.x,
      y: sample.y,
      pressure: sample.pressure,
      tiltX: magnitude * Math.cos(azimuthRad),
      tiltY: magnitude * Math.sin(azimuthRad),
      velocity: sample.velocity,
      ...(previous ? { dtMs: sample.tMs - previous.tMs } : {}),
      tMs: sample.tMs,
    };
  });
}

// ---------------------------------------------------------------------------
// Pure alpha rasterization (engine-free, for gates and previews)
// ---------------------------------------------------------------------------

export interface BristleRasterTarget {
  readonly width: number;
  readonly height: number;
  /** Scene-space coordinate that maps to pixel (0, 0). Default (0, 0). */
  readonly originX?: number;
  readonly originY?: number;
}

/**
 * Composite bristle stamps into a straight-alpha coverage buffer with
 * `dst = dst + cov·(1 − dst)`. Analytic 1px edge AA; sub-half-pixel discs are
 * attenuated by their radius so a thinning hair fades instead of popping.
 */
export function rasterizeBristleStamps(
  stamps: Iterable<BristleStamp>,
  target: BristleRasterTarget,
  into?: Float32Array,
): Float32Array {
  const { width, height } = target;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new BristleModelError("raster target width/height must be positive integers");
  }
  const originX = target.originX ?? 0;
  const originY = target.originY ?? 0;
  const buffer = into ?? new Float32Array(width * height);
  if (buffer.length !== width * height) {
    throw new BristleModelError(
      `raster buffer length ${buffer.length} does not match ${width}x${height}`,
    );
  }
  for (const stamp of stamps) {
    if (stamp.alpha <= 0 || stamp.radius <= 0) continue;
    const centerX = stamp.x - originX;
    const centerY = stamp.y - originY;
    const reach = stamp.radius + 1;
    const minX = Math.max(0, Math.floor(centerX - reach));
    const maxX = Math.min(width - 1, Math.ceil(centerX + reach));
    const minY = Math.max(0, Math.floor(centerY - reach));
    const maxY = Math.min(height - 1, Math.ceil(centerY + reach));
    const thin = stamp.radius < 0.5 ? stamp.radius / 0.5 : 1;
    for (let py = minY; py <= maxY; py += 1) {
      const dy = py + 0.5 - centerY;
      const row = py * width;
      for (let px = minX; px <= maxX; px += 1) {
        const dx = px + 0.5 - centerX;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const edge = clamp(stamp.radius + 0.5 - distance, 0, 1);
        if (edge <= 0) continue;
        const coverage = stamp.alpha * edge * thin;
        const target_ = row + px;
        buffer[target_] = buffer[target_] + coverage * (1 - buffer[target_]);
      }
    }
  }
  return buffer;
}

/** Composite every footprint of a stroke into one coverage buffer. */
export function rasterizeBristleStroke(
  footprints: readonly BristleFootprint[],
  target: BristleRasterTarget,
): Float32Array {
  const buffer = new Float32Array(target.width * target.height);
  for (const footprint of footprints) {
    rasterizeBristleStamps(footprint.stamps, target, buffer);
  }
  return buffer;
}
