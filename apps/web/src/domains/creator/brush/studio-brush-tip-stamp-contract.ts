/**
 * Tip shape constants, settings contracts, parametric normalization, and scalar
 * guards for the PNG-alpha brush tip stamp engine.
 */

import { STUDIO_PROCEDURAL_TIP_FIELD_LIMITS_V1 } from "./studio-procedural-tip-fields";

import type { StudioBrushTipPicture } from "./studio-brush-tip-picture";

/**
 * Procedural renderer tips use a high-resolution R8 source so a large charcoal/crayon nib does
 * not expose 8px-wide source texels. Imported in-document payloads retain their separate 64²
 * boundary below; quality growth must not silently expand collaboration/document payload size.
 */
export const STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE = { min: 8, max: 256 } as const;
export const DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE = 128;
export const STUDIO_BRUSH_TIP_STAMP_GRID_RANGE = { min: 3, max: 17 } as const;
export const DEFAULT_STUDIO_BRUSH_TIP_STAMP_GRID = 9;
export const STUDIO_BRUSH_TIP_SHAPE_IDS = [
  "round",
  "soft",
  "hard",
  "flake",
  "grain",
  "bristle",
  "sponge",
  "sumi",
  "halftone",
  "star",
  "spatter",
  "rake",
  "grass",
] as const;

export type StudioBrushTipShapeId = (typeof STUDIO_BRUSH_TIP_SHAPE_IDS)[number];

/**
 * Seed/count pair for the parametric tip fields (spatter · rake · grass).
 *
 * These three shapes are not fixed morphologies: their coverage field is generated from
 * this pair by `studio-procedural-tip-fields-v1`, so the pair is part of the saved tip
 * identity — same seed + count always rebuilds the same tip, on every client and replay.
 */
export interface StudioBrushTipParametricSettings {
  seed: number;
  count: number;
}

/** Shapes whose coverage comes from a seeded parametric field rather than a fixed formula. */
export const STUDIO_BRUSH_TIP_PARAMETRIC_SHAPE_IDS = ["spatter", "rake", "grass"] as const;
export type StudioBrushTipParametricShapeId = (typeof STUDIO_BRUSH_TIP_PARAMETRIC_SHAPE_IDS)[number];

export function isStudioBrushTipParametricShapeId(value: unknown): value is StudioBrushTipParametricShapeId {
  return typeof value === "string" && (STUDIO_BRUSH_TIP_PARAMETRIC_SHAPE_IDS as readonly string[]).includes(value);
}

export function isStudioBrushTipShapeId(value: unknown): value is StudioBrushTipShapeId {
  return typeof value === "string"
    && (STUDIO_BRUSH_TIP_SHAPE_IDS as readonly string[]).includes(value);
}

export interface StudioBrushTipSettings {
  shape?: StudioBrushTipShapeId;
  /** Edge falloff for procedural and imported tips (0 = original/sharp, 1 = softest). */
  softness?: number;
  /**
   * Seed/count for parametric shapes (spatter · rake · grass). Ignored for fixed shapes;
   * when absent on a parametric shape, the field module's per-shape defaults apply.
   */
  parametric?: StudioBrushTipParametricSettings | null;
  /**
   * Optional custom alpha channel: base64 of N×N bytes (0..255). When present and valid,
   * overrides the procedural shape — this is the in-document PNG-alpha tip payload.
   */
  alphaMapBase64?: string | null;
  alphaMapSize?: number;
  /** The same custom tip with up to 256² cells. `alphaMapBase64` keeps a small copy for editors that cannot read it. */
  alphaPicture?: StudioBrushTipPicture | null;
  /**
   * `hard-center`: a round or soft tip that is solid out to `1 - softness` of its radius, then fades to its rim.
   * Absent on every tip saved before it existed, which keep their historical falloff.
   */
  edge?: "hard-center" | null;
}

export interface NormalizedStudioBrushTipSettings {
  shape: StudioBrushTipShapeId;
  softness: number;
  alphaMapBase64: string | null;
  alphaMapSize: number;
  /**
   * Present only for parametric shapes (spatter · rake · grass), always fully resolved
   * (defaults filled, count clamped to the field module's limits). Fixed shapes omit the
   * key entirely so their serialized form — and equality checks — stay byte-identical.
   */
  parametric?: StudioBrushTipParametricSettings;
  alphaPicture?: StudioBrushTipPicture;
  edge?: "hard-center";
}

export interface StudioBrushTipAlphaMap {
  size: number;
  /** Row-major alpha samples in 0..1. Length is always size*size. */
  alphas: Float32Array;
  shape: StudioBrushTipShapeId;
  softness: number;
  custom: boolean;
  /** Resolved seed/count when this map was baked from a parametric field; absent otherwise. */
  parametric?: StudioBrushTipParametricSettings;
  /**
   * Stable content revision for immutable renderer maps. Maps without a revision are treated as
   * editable external inputs and are resampled on every call; editors may increment this value
   * after an in-place update to retain caching safely.
   */
  readonly revision?: string | number;
  /** The map computes `alphas` when read (always size*size values), so checks must not read it early. */
  readonly deferred?: boolean;
}

export interface StudioBrushTipStampSample {
  /** Offset from dab centre after angle/roundness transform, in document px. */
  dx: number;
  dy: number;
  alpha: number;
  /** Local stamp radius for this sample (document px). */
  radius: number;
}

export interface StudioBrushTipStampPlan {
  samples: StudioBrushTipStampSample[];
  tip: NormalizedStudioBrushTipSettings;
  mapSize: number;
  grid: number;
}

export type StudioBrushTipStampSampleVisitor = (
  dx: number,
  dy: number,
  alpha: number,
  radius: number
) => void;

export const DEFAULT_STUDIO_BRUSH_TIP: NormalizedStudioBrushTipSettings = {
  shape: "round",
  softness: 0.35,
  alphaMapBase64: null,
  alphaMapSize: DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE,
};

export function finiteTipNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clampTip(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampTip01(value: number): number {
  return clampTip(value, 0, 1);
}

export function asTipRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Per-shape seed/count defaults — must stay in step with the field module's own defaults. */
const STUDIO_BRUSH_TIP_PARAMETRIC_DEFAULTS: Readonly<
  Record<StudioBrushTipParametricShapeId, StudioBrushTipParametricSettings>
> = Object.freeze({
  spatter: Object.freeze({ seed: 101, count: 14 }),
  rake: Object.freeze({ seed: 707, count: 7 }),
  grass: Object.freeze({ seed: 505, count: 9 }),
});

const STUDIO_BRUSH_TIP_PARAMETRIC_COUNT_LIMITS: Readonly<
  Record<StudioBrushTipParametricShapeId, { readonly min: number; readonly max: number }>
> = Object.freeze({
  spatter: STUDIO_PROCEDURAL_TIP_FIELD_LIMITS_V1.spatterDrops,
  rake: STUDIO_PROCEDURAL_TIP_FIELD_LIMITS_V1.rakeBristles,
  grass: STUDIO_PROCEDURAL_TIP_FIELD_LIMITS_V1.grassBlades,
});

/**
 * Resolve the saved seed/count for a parametric shape. Non-parametric shapes resolve to
 * `undefined` so callers can omit the key entirely; malformed pairs fall back per-field to
 * the shape defaults instead of failing the whole tip (document-boundary fail-soft).
 */
export function normalizeStudioBrushTipParametricSettings(
  shape: StudioBrushTipShapeId,
  value?: unknown
): StudioBrushTipParametricSettings | undefined {
  if (!isStudioBrushTipParametricShapeId(shape)) return undefined;
  const defaults = STUDIO_BRUSH_TIP_PARAMETRIC_DEFAULTS[shape];
  const source = asTipRecord(value);
  if (!source) return { ...defaults };
  const rawSeed = source.seed;
  const seed = typeof rawSeed === "number" && Number.isFinite(rawSeed)
    ? Math.min(0x7fff_ffff, Math.max(-0x8000_0000, Math.trunc(rawSeed)))
    : defaults.seed;
  const limits = STUDIO_BRUSH_TIP_PARAMETRIC_COUNT_LIMITS[shape];
  const rawCount = source.count;
  const count = typeof rawCount === "number" && Number.isFinite(rawCount)
    ? Math.min(limits.max, Math.max(limits.min, Math.floor(rawCount)))
    : defaults.count;
  return { seed, count };
}

/** Field options for one parametric shape: the count key differs per field kind. */
export function studioBrushTipParametricFieldOptions(
  parametric: StudioBrushTipParametricSettings
): { seed: number; drops: number; bristles: number; blades: number } {
  return {
    seed: parametric.seed,
    drops: parametric.count,
    bristles: parametric.count,
    blades: parametric.count,
  };
}
