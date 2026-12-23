/** 살아 있는 잉크의 획 하나를 계산에 넘길 작업으로 만든다. 번지고 마르는 계산은 `studio-living-ink-field.ts`에 있다. */

import type { StudioWetMediaLinearRgba } from "./studio-wet-media-tile-field";
import { STUDIO_WET_MEDIA_TILE_FIELD_LIMITS } from "./studio-wet-media-tile-field-limits";

export const STUDIO_LIVING_INK_FIELD_VERSION = 1 as const;

/**
 * InkWash §06 chromatography coefficients. The WebGL2 pigment pass uploads the same numbers via
 * `studioLivingInkChromaBleedMultipliers` each step — keep this object as the single numeric source.
 */
export const STUDIO_LIVING_INK_CHROMA_COEFFS = Object.freeze({
  redGain: 0.85,
  greenGain: 0.15,
  blueLoss: 0.65,
  blueFloor: 0.25,
} as const);

/**
 * InkWash §06 chromatography: per-channel optical-density bleed rates.
 * Red-absorbing dye (reads cyan-blue) escapes fastest; blue-absorbing dye drags.
 * Shared by the WebGL2 pigment pass (uniforms) and unit tests.
 */
export function studioLivingInkChromaBleedMultipliers(
  chromaticSeparation: number,
): readonly [number, number, number] {
  const chroma = Math.min(1, Math.max(0, chromaticSeparation));
  const { redGain, greenGain, blueLoss, blueFloor } = STUDIO_LIVING_INK_CHROMA_COEFFS;
  return Object.freeze([
    1 + redGain * chroma,
    1 + greenGain * chroma,
    Math.max(blueFloor, 1 - blueLoss * chroma),
  ]);
}

export const STUDIO_LIVING_INK_LIMITS = Object.freeze({
  maxCpuCells: 262_144,
  maxMarksPerOperation: 4_096,
  maxGeneratedDepositions: STUDIO_WET_MEDIA_TILE_FIELD_LIMITS.maxDepositionOperations,
  maxBrushRadiusCells: 96,
  maxSpeedCellsPerSecond: 100_000,
  maxSnapshotBytes: 128 * 1_024 * 1_024,
  maxWhiteTransportCellWork: 8_388_608,
  cooperativeMarkBatch: 16,
  cooperativeCellBatch: 8_192,
} as const);

export interface StudioLivingInkBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioLivingInkSelectionMask {
  readonly kind: "studio-living-ink-selection-mask";
  readonly version: typeof STUDIO_LIVING_INK_FIELD_VERSION;
  readonly bounds: StudioLivingInkBounds;
  /** Row-major alpha coverage. Values are finite and in [0, 1]. */
  readonly coverage: readonly number[];
}

export interface StudioLivingInkMark {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly pressure: number;
  readonly speed: number;
  /** Nominal mass before pressure, speed and selection coverage are applied. */
  readonly waterMass: number;
  readonly pigmentMass: number;
  readonly color: StudioWetMediaLinearRgba;
}

export interface StudioLivingInkOperationBase {
  readonly version: typeof STUDIO_LIVING_INK_FIELD_VERSION;
  readonly sequence: number;
}

export interface StudioLivingInkDepositOperation extends StudioLivingInkOperationBase {
  readonly kind: "ink";
  readonly tool: "pen" | "brush" | "pigment-water-brush" | "white-gouache";
  readonly marks: readonly StudioLivingInkMark[];
  readonly selection: StudioLivingInkSelectionMask | null;
}

export interface StudioLivingInkStrokeRecipe {
  readonly fieldScale: number;
  readonly baseWidth: number;
  readonly waterLoad: number;
  readonly pigmentLoad: number;
  readonly color: StudioWetMediaLinearRgba;
  readonly tool: "pen" | "brush" | "pigment-water-brush" | "white-gouache";
}

export interface StudioLivingInkStrokeSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly timeMs: number;
}

/**
 * Exact preflight for the mark carrier below. A caller must never infer completion from a
 * truncated mark array: if one pointer segment would exceed the Worker request contract the
 * product route fails closed and preserves the complete retained-vector stroke instead.
 */
export function estimateStudioLivingInkStrokeMarkCount(
  recipe: Pick<StudioLivingInkStrokeRecipe, "baseWidth" | "fieldScale">,
  samples: readonly StudioLivingInkStrokeSample[],
): number {
  if (samples.length === 0) return 0;
  const radius = Math.max(0.25, recipe.baseWidth * recipe.fieldScale * 0.5);
  const maximumStep = Math.max(0.5, radius * 0.28);
  let count = 0;
  for (let index = 0; index < samples.length; index += 1) {
    if (index === 0) {
      count += 1;
      continue;
    }
    const current = samples[index]!;
    const previous = samples[index - 1]!;
    count += Math.max(1, Math.ceil(Math.hypot(
      current.x - previous.x,
      current.y - previous.y,
    ) / maximumStep));
    if (count > STUDIO_LIVING_INK_LIMITS.maxMarksPerOperation) return count;
  }
  return count;
}

/**
 * Adapter for the current wet-brush replay: it converts coalesced pressure samples to overlapping
 * field marks, preventing visible station gaps while retaining speed-dependent loading.
 */
export function createStudioLivingInkStrokeOperation(
  sequence: number,
  recipe: StudioLivingInkStrokeRecipe,
  samples: readonly StudioLivingInkStrokeSample[],
  selection: StudioLivingInkSelectionMask | null = null,
): StudioLivingInkDepositOperation {
  const expectedMarks = estimateStudioLivingInkStrokeMarkCount(recipe, samples);
  if (expectedMarks > STUDIO_LIVING_INK_LIMITS.maxMarksPerOperation) {
    throw new RangeError(
      `Living Ink operation requires ${expectedMarks} marks; maximum is ${STUDIO_LIVING_INK_LIMITS.maxMarksPerOperation}.`,
    );
  }
  const marks: StudioLivingInkMark[] = [];
  const radius = Math.max(0.25, recipe.baseWidth * recipe.fieldScale * 0.5);
  const maximumStep = Math.max(0.5, radius * 0.28);
  for (let index = 0; index < samples.length; index += 1) {
    const current = samples[index]!;
    const previous = samples[Math.max(0, index - 1)]!;
    const dx = current.x - previous.x;
    const dy = current.y - previous.y;
    const distance = Math.hypot(dx, dy);
    const durationSeconds = Math.max(1 / 1_000, (current.timeMs - previous.timeMs) / 1_000);
    const speed = index === 0 ? 0 : distance / durationSeconds;
    const steps = index === 0 ? 0 : Math.max(1, Math.ceil(distance / maximumStep));
    for (let step = index === 0 ? 0 : 1; step <= steps; step += 1) {
      const ratio = steps === 0 ? 0 : step / steps;
      const pressure = previous.pressure + (current.pressure - previous.pressure) * ratio;
      marks.push(Object.freeze({
        x: previous.x + dx * ratio,
        y: previous.y + dy * ratio,
        radius,
        pressure: Math.min(1, Math.max(0, pressure)),
        speed,
        waterMass: recipe.waterLoad,
        pigmentMass: recipe.pigmentLoad,
        color: recipe.color,
      }));
    }
  }
  return Object.freeze({
    kind: "ink",
    version: STUDIO_LIVING_INK_FIELD_VERSION,
    sequence,
    tool: recipe.tool,
    marks: Object.freeze(marks),
    selection,
  });
}
