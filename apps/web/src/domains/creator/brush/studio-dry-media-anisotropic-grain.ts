/**
 * 마른 재료(크레용·목탄·분필·파스텔)의 결, 목록 이름마다 쓸 재료, 한 번 찍을 때의 모양.
 *
 * 난수처럼 보이는 값은 획의 씨앗, 자리 번호, 섬유 줄로만 정해진다. 획 전체를 알갱이 자리로 미리 펼치는 계산은
 * `studio-dry-media-grain-stroke-plan.ts`에 있다.
 */

import { STUDIO_MATERIAL_BRUSH_DEFINITIONS } from "./studio-material-brush-catalog";

export const TAU = Math.PI * 2;
export const POINT_EPSILON = 1e-7;
const UINT32_RANGE = 0x1_0000_0000;

export type StudioDryMediaAnisotropicPresetIdV1 =
  | "crayon"
  | "charcoal"
  | "chalk"
  | "pastel";

export type StudioDryMediaAnisotropicMarkShapeV1 =
  | "wax-ribbon"
  | "carbon-fiber"
  | "mineral-flake"
  | "soft-pigment-fiber";

export interface StudioDryMediaAnisotropicPresetV1 {
  readonly id: StudioDryMediaAnisotropicPresetIdV1;
  readonly shape: StudioDryMediaAnisotropicMarkShapeV1;
  readonly laneCount: number;
  readonly minimumLaneCount: number;
  readonly density: number;
  readonly spacingRatio: number;
  readonly minimumSpacing: number;
  readonly widthScale: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
    readonly pressureCurve: number;
  }>;
  readonly opacityScale: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
    readonly pressureCurve: number;
  }>;
  readonly flowScale: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
    readonly pressureCurve: number;
  }>;
  readonly halfLengthRatio: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
  readonly halfThicknessRatio: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
  /** Every emitted mark satisfies this, preventing a round-dot silhouette at any zoom. */
  readonly minimumAspectRatio: number;
  readonly lateralSpread: number;
  readonly longitudinalJitter: number;
  readonly orientationJitterRadians: number;
  readonly tangentResponse: number;
  readonly tiltOrientationInfluence: number;
  readonly twistInfluence: number;
  readonly hardness: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
  readonly edgeRoughness: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
  readonly grainFrequency: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
  /** 2 is an ellipse; larger values form a flatter mineral/wax flake. */
  readonly superellipseExponent: Readonly<{
    readonly minimum: number;
    readonly maximum: number;
  }>;
}

function freezePreset(
  preset: StudioDryMediaAnisotropicPresetV1,
): StudioDryMediaAnisotropicPresetV1 {
  return Object.freeze({
    ...preset,
    widthScale: Object.freeze({ ...preset.widthScale }),
    opacityScale: Object.freeze({ ...preset.opacityScale }),
    flowScale: Object.freeze({ ...preset.flowScale }),
    halfLengthRatio: Object.freeze({ ...preset.halfLengthRatio }),
    halfThicknessRatio: Object.freeze({ ...preset.halfThicknessRatio }),
    hardness: Object.freeze({ ...preset.hardness }),
    edgeRoughness: Object.freeze({ ...preset.edgeRoughness }),
    grainFrequency: Object.freeze({ ...preset.grainFrequency }),
    superellipseExponent: Object.freeze({ ...preset.superellipseExponent }),
  });
}

/**
 * Four material responses intentionally differ in density, edge shape and fibre geometry instead
 * of merely changing opacity on one circular stamp.
 */
export const STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1 = Object.freeze({
  crayon: freezePreset({
    id: "crayon",
    shape: "wax-ribbon",
    laneCount: 5,
    minimumLaneCount: 3,
    density: 0.9,
    spacingRatio: 0.26,
    minimumSpacing: 0.4,
    // Strong wax pack under pressure: light touch scuffs paper tooth, heavy contact occludes it.
    widthScale: { minimum: 0.34, maximum: 1.16, pressureCurve: 0.72 },
    opacityScale: { minimum: 0.28, maximum: 0.96, pressureCurve: 0.68 },
    flowScale: { minimum: 0.4, maximum: 0.98, pressureCurve: 0.76 },
    // Longer anisotropic ribbons keep continuous tooth; thickness stays narrow so lanes read as
    // wax streaks rather than isotropic noise tiles or isolated lozenges.
    halfLengthRatio: { minimum: 0.58, maximum: 0.82 },
    halfThicknessRatio: { minimum: 0.09, maximum: 0.14 },
    minimumAspectRatio: 3.6,
    lateralSpread: 0.3,
    longitudinalJitter: 0.06,
    orientationJitterRadians: 0.032,
    tangentResponse: 0.9,
    tiltOrientationInfluence: 0.36,
    twistInfluence: 0.1,
    hardness: { minimum: 0.62, maximum: 0.94 },
    edgeRoughness: { minimum: 0.22, maximum: 0.54 },
    grainFrequency: { minimum: 1.15, maximum: 2.6 },
    superellipseExponent: { minimum: 2.9, maximum: 5.2 },
  }),
  charcoal: freezePreset({
    id: "charcoal",
    shape: "carbon-fiber",
    laneCount: 7,
    minimumLaneCount: 3,
    density: 0.72,
    spacingRatio: 0.27,
    minimumSpacing: 0.4,
    widthScale: { minimum: 0.35, maximum: 1.22, pressureCurve: 0.66 },
    opacityScale: { minimum: 0.2, maximum: 0.82, pressureCurve: 0.82 },
    flowScale: { minimum: 0.3, maximum: 0.84, pressureCurve: 0.72 },
    halfLengthRatio: { minimum: 0.68, maximum: 0.95 },
    halfThicknessRatio: { minimum: 0.16, maximum: 0.2 },
    minimumAspectRatio: 3.4,
    lateralSpread: 0.46,
    longitudinalJitter: 0.1,
    orientationJitterRadians: 0.075,
    tangentResponse: 0.7,
    tiltOrientationInfluence: 0.48,
    twistInfluence: 0.12,
    hardness: { minimum: 0.32, maximum: 0.7 },
    edgeRoughness: { minimum: 0.48, maximum: 0.92 },
    grainFrequency: { minimum: 1.25, maximum: 3.4 },
    superellipseExponent: { minimum: 1.8, maximum: 2.5 },
  }),
  chalk: freezePreset({
    id: "chalk",
    shape: "mineral-flake",
    laneCount: 7,
    minimumLaneCount: 5,
    density: 0.64,
    spacingRatio: 0.38,
    minimumSpacing: 0.55,
    widthScale: { minimum: 0.48, maximum: 1.12, pressureCurve: 0.88 },
    opacityScale: { minimum: 0.26, maximum: 0.78, pressureCurve: 0.9 },
    flowScale: { minimum: 0.35, maximum: 0.76, pressureCurve: 0.9 },
    halfLengthRatio: { minimum: 0.38, maximum: 0.6 },
    halfThicknessRatio: { minimum: 0.15, maximum: 0.2 },
    minimumAspectRatio: 2.1,
    lateralSpread: 0.43,
    longitudinalJitter: 0.12,
    orientationJitterRadians: 0.11,
    tangentResponse: 0.62,
    tiltOrientationInfluence: 0.36,
    twistInfluence: 0.08,
    hardness: { minimum: 0.5, maximum: 0.86 },
    edgeRoughness: { minimum: 0.58, maximum: 0.98 },
    grainFrequency: { minimum: 1.8, maximum: 4.2 },
    superellipseExponent: { minimum: 3.2, maximum: 6 },
  }),
  pastel: freezePreset({
    id: "pastel",
    shape: "soft-pigment-fiber",
    laneCount: 7,
    minimumLaneCount: 5,
    density: 0.88,
    spacingRatio: 0.24,
    minimumSpacing: 0.35,
    widthScale: { minimum: 0.4, maximum: 1.16, pressureCurve: 0.72 },
    opacityScale: { minimum: 0.3, maximum: 0.86, pressureCurve: 0.76 },
    flowScale: { minimum: 0.42, maximum: 0.9, pressureCurve: 0.72 },
    halfLengthRatio: { minimum: 0.68, maximum: 0.92 },
    halfThicknessRatio: { minimum: 0.17, maximum: 0.22 },
    minimumAspectRatio: 3.05,
    lateralSpread: 0.48,
    longitudinalJitter: 0.08,
    orientationJitterRadians: 0.075,
    tangentResponse: 0.76,
    tiltOrientationInfluence: 0.42,
    twistInfluence: 0.1,
    hardness: { minimum: 0.2, maximum: 0.58 },
    edgeRoughness: { minimum: 0.28, maximum: 0.64 },
    grainFrequency: { minimum: 0.9, maximum: 2.6 },
    superellipseExponent: { minimum: 1.8, maximum: 2.8 },
  }),
} as const satisfies Readonly<
  Record<StudioDryMediaAnisotropicPresetIdV1, StudioDryMediaAnisotropicPresetV1>
>);

export const STUDIO_DRY_MEDIA_ANISOTROPIC_CATALOG_PRESETS_V1 = Object.freeze({
  "powder-sketch": "chalk",
  "round-sketch": "charcoal",
  "fiber-sketch": "charcoal",
  "precision-pencil": "charcoal",
  "comfort-pencil": "charcoal",
  "needle-graphite": "charcoal",
  "chalk-powder": "chalk",
  "chalk-rough": "chalk",
  "chalk-compressed": "chalk",
  "velvet-charcoal": "charcoal",
  "scattered-flat": "pastel",
  "directional-flat": "pastel",
  "fiber-marker": "pastel",
  "rough-grain": "chalk",
  "strong-rough-grain": "chalk",
  "heavy-rough-grain": "chalk",
  "plaster-texture": "chalk",
  "paint-roller": "crayon",
  "rough-ink": "charcoal",
  "fine-rake": "charcoal",
  "wide-rake": "charcoal",
  "dry-rake": "charcoal",
  "broken-nib-ink": "charcoal",
  "side-graphite-shade": "charcoal",
  "compressed-charcoal-edge": "charcoal",
  "oil-filbert": "crayon",
  "taper-brush-marker": "pastel",
  "cloth-fold-rake": "charcoal",
  "pencil-4b-rough": "charcoal",
  "pencil-hb-mechanical": "charcoal",
  "pencil-colored-soft": "crayon",
  "pencil-charcoal-stick": "charcoal",
  "pencil-tilt-shading": "charcoal",
  "oil-dry-scumble": "crayon",
  "crayon-wax-bold": "crayon",
  "pastel-paper-soft": "pastel",
  "wood-grain-flow": "charcoal",
  "bristle-fan-dry": "charcoal",
  "bristle-flat-streak": "pastel",
  "watercolor-dry-granule": "chalk",
  "gouache-grain-flat": "crayon",
  "oil-linen-filbert": "crayon",
  "sumi-wash-fray": "charcoal",
  "wood-knot-rake": "charcoal",
  "hatching-contour-rake": "charcoal",
} as const satisfies Readonly<Record<string, StudioDryMediaAnisotropicPresetIdV1>>);

/**
 * These dry-media runtime brushes intentionally deposit recognisable motif/stamp particles.
 * Passing them through a continuous fibre carrier would erase their authored visual language, so
 * the product keeps their existing discrete renderer explicitly rather than treating them as an
 * unknown fallback.
 */
export const STUDIO_DRY_MEDIA_INTENTIONAL_DISCRETE_CATALOG_IDS_V1 =
  Object.freeze([
    "willow-fiber",
    "fabric-texture",
    "sand-texture",
    "rock-texture",
    "bumpy-grain",
    "foliage-texture",
    "loose-grass",
    "dense-grass",
    "rough-stripe",
    "cross-hatch",
    "canvas-weave",
    "sponge-stipple-dab",
    "fabric-knit-loop",
    "metal-scratch-brush",
    "tree-bark-crack",
    "rock-shard-texture",
  ] as const);

const STUDIO_DRY_MEDIA_INTENTIONAL_DISCRETE_CATALOG_ID_SET_V1 =
  new Set<string>(STUDIO_DRY_MEDIA_INTENTIONAL_DISCRETE_CATALOG_IDS_V1);

/** These material fields own their R8 footprint; a generic fibre carrier must not replace it. */
export const STUDIO_DRY_MEDIA_AUTHORED_MORPHOLOGY_CATALOG_IDS_V1: readonly string[] = Object.freeze(
  STUDIO_MATERIAL_BRUSH_DEFINITIONS.filter((row) => row.runtime === "dry-media")
    .map((row) => `material-${row.program}`),
);
const AUTHORED_MORPHOLOGY_IDS = new Set(STUDIO_DRY_MEDIA_AUTHORED_MORPHOLOGY_CATALOG_IDS_V1);

export type StudioDryMediaCatalogClassificationV1 =
  | Readonly<{
      readonly kind: "anisotropic-continuous";
      readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
    }>
  | Readonly<{
      readonly kind: "intentional-discrete";
    }>
  | Readonly<{ readonly kind: "authored-morphology" }>;

export function classifyStudioDryMediaCatalogIdV1(
  catalogId: unknown,
): StudioDryMediaCatalogClassificationV1 | null {
  if (typeof catalogId !== "string") return null;
  if (AUTHORED_MORPHOLOGY_IDS.has(catalogId)) {
    return Object.freeze({ kind: "authored-morphology" });
  }
  if (Object.hasOwn(STUDIO_DRY_MEDIA_ANISOTROPIC_CATALOG_PRESETS_V1, catalogId)) {
    return Object.freeze({
      kind: "anisotropic-continuous",
      presetId: STUDIO_DRY_MEDIA_ANISOTROPIC_CATALOG_PRESETS_V1[
        catalogId as keyof typeof STUDIO_DRY_MEDIA_ANISOTROPIC_CATALOG_PRESETS_V1
      ],
    });
  }
  return STUDIO_DRY_MEDIA_INTENTIONAL_DISCRETE_CATALOG_ID_SET_V1.has(catalogId)
    ? Object.freeze({ kind: "intentional-discrete" })
    : null;
}

export function isStudioDryMediaAnisotropicPresetIdV1(
  value: unknown,
): value is StudioDryMediaAnisotropicPresetIdV1 {
  return typeof value === "string"
    && Object.hasOwn(STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1, value);
}

/**
 * Resolves core physical brush ids directly and every shipped `dry-media` catalogue id through the
 * explicit classification table above. Continuous pencil, chalk, charcoal, crayon, dry-ink,
 * roller and rake materials receive an anisotropic carrier; only entries explicitly classified as
 * intentional motif/stamp deposits or authored morphologies keep their own footprint renderer. A generic `dry-media`
 * id without catalogue provenance remains unsupported rather than being guessed.
 *
 * This resolver is a stored-replay authority: persisted material identity is recomputed from it on
 * every render, so its answers are frozen for every id combination that ever shipped.
 * - The runtime brush id wins with EXACT matching only. Engine-lane ids such as
 *   `crayon--wax-scrape` or `oil-pastel--waxy-film` are pre-wave persisted dynamic lanes whose
 *   identity is null (bridge identity pass, mark multiplier 1); any prefix heuristic would flip
 *   their stored strokes into a 3–5x anisotropic lane expansion.
 * - Catalogue classification consults the explicit `brushCatalogId` key table only, never the
 *   brush id, so a core runtime id (`"chalk"`) is never overridden by its catalogue material.
 * A new lane that deserves a material identity must be added as an explicit exact entry to
 * `STUDIO_DRY_MEDIA_ANISOTROPIC_CATALOG_PRESETS_V1` instead of widening this matcher.
 */
export function resolveStudioDryMediaAnisotropicPresetIdV1(
  brushId: unknown,
  brushCatalogId?: unknown,
): StudioDryMediaAnisotropicPresetIdV1 | null {
  if (
    brushId === "crayon"
    || brushId === "charcoal"
    || brushId === "chalk"
    || brushId === "pastel"
  ) return brushId;
  if (brushId === "oil-pastel") return "pastel";
  const classification = classifyStudioDryMediaCatalogIdV1(brushCatalogId);
  return classification?.kind === "anisotropic-continuous"
    ? classification.presetId
    : null;
}

export interface StudioDryMediaAnisotropicDabResponseInputV1 {
  readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
  readonly seed: number;
  readonly stationIndex: number;
  /** Canonical pre-floor pressure. Pigment density must never be derived from a width floor. */
  readonly pressure: number;
  readonly tangentRadians: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly twist?: number;
}

export interface StudioDryMediaAnisotropicDabResponseV1 {
  readonly shape: StudioDryMediaAnisotropicMarkShapeV1;
  /** Independent canonical-pressure responses for geometry and pigment deposition. */
  readonly widthScale: number;
  readonly opacityScale: number;
  readonly flowScale: number;
  /** Converts the nominal brush footprint to the fibre's major ellipse diameter. */
  readonly majorAxisScale: number;
  readonly roundness: number;
  readonly angleRadians: number;
  readonly longitudinalOffsetRatio: number;
  readonly lateralOffsetRatio: number;
  readonly coverageScale: number;
}

export interface StudioDryMediaAnisotropicBridgeGeometryScratchV1 {
  majorAxisScale: number;
  roundness: number;
  angleRadians: number;
  longitudinalOffsetRatio: number;
  lateralOffsetRatio: number;
  coverageScale: number;
}

/**
 * Zero-allocation lane geometry kernel for the dry-media dynamic bridge (`tilt = 0, twist = 0`).
 * Consumes `baseMixedTangentRadians` precomputed once per source dab, avoiding redundant trig,
 * unused pressure `Math.pow` curves, and per-lane frozen response allocations.
 */
export function resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1(
  preset: StudioDryMediaAnisotropicPresetV1,
  seed: number,
  stationIndex: number,
  baseMixedTangentRadians: number,
  out: StudioDryMediaAnisotropicBridgeGeometryScratchV1,
): void {
  const laneCount = preset.laneCount;
  const laneIndex = stationIndex % laneCount;
  const laneUnit = laneCount <= 1 ? 0 : laneIndex / (laneCount - 1) * 2 - 1;
  const orientation = normalizeRadians(
    (baseMixedTangentRadians + 0)
    + (deterministicUnit(seed, stationIndex, laneIndex, 5) * 2 - 1) * preset.orientationJitterRadians,
  );
  const halfLengthRatio = mix(
    preset.halfLengthRatio.minimum, preset.halfLengthRatio.maximum,
    deterministicUnit(seed, stationIndex, laneIndex, 3),
  );
  const sampledHalfThicknessRatio = mix(
    preset.halfThicknessRatio.minimum, preset.halfThicknessRatio.maximum,
    deterministicUnit(seed, stationIndex, laneIndex, 4),
  );
  const halfThicknessRatio = Math.max(0.01, Math.min(sampledHalfThicknessRatio, halfLengthRatio / preset.minimumAspectRatio));
  const lateralNoise = deterministicUnit(seed, stationIndex, laneIndex, 1) * 2 - 1;
  const longitudinalNoise = deterministicUnit(seed, stationIndex, laneIndex, 2) * 2 - 1;
  out.majorAxisScale = halfLengthRatio * 2;
  out.roundness = clamp(halfThicknessRatio / halfLengthRatio, 0.08, 1);
  out.angleRadians = orientation;
  out.longitudinalOffsetRatio = preset.spacingRatio * preset.longitudinalJitter * longitudinalNoise;
  out.lateralOffsetRatio = preset.lateralSpread * clamp(laneUnit * 0.92 + lateralNoise * 0.08, -1, 1);
  out.coverageScale = 0.78 + deterministicUnit(seed, stationIndex, laneIndex, 6) * 0.22;
}

/** Stateless one-deposit projection used by the production causal brush resolver. */
export function resolveStudioDryMediaAnisotropicDabResponseV1(
  input: StudioDryMediaAnisotropicDabResponseInputV1,
): StudioDryMediaAnisotropicDabResponseV1 | null {
  if (
    !isStudioDryMediaAnisotropicPresetIdV1(input?.presetId)
    || !Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 0xffff_ffff
    || !Number.isSafeInteger(input.stationIndex) || input.stationIndex < 0
    || !Number.isFinite(input.pressure) || input.pressure < 0 || input.pressure > 1
    || !Number.isFinite(input.tangentRadians)
  ) return null;
  const tiltX = input.tiltX ?? 0, tiltY = input.tiltY ?? 0, twist = input.twist ?? 0;
  if (
    !Number.isFinite(tiltX) || tiltX < -90 || tiltX > 90
    || !Number.isFinite(tiltY) || tiltY < -90 || tiltY > 90
    || !Number.isFinite(twist) || twist < 0 || twist > 359
  ) return null;

  const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[input.presetId];
  const laneIndex = input.stationIndex % preset.laneCount;
  const laneUnit = preset.laneCount <= 1 ? 0 : laneIndex / (preset.laneCount - 1) * 2 - 1;
  const tiltLength = Math.hypot(tiltX, tiltY);
  const tiltMagnitude = clamp01(tiltLength / 90);
  const tiltAzimuth = tiltLength <= POINT_EPSILON ? input.tangentRadians : Math.atan2(tiltY, tiltX);
  const orientation = normalizeRadians(
    mixRadians(input.tangentRadians, tiltAzimuth, tiltMagnitude * preset.tiltOrientationInfluence)
    + twist / 360 * TAU * preset.twistInfluence
    + (deterministicUnit(input.seed, input.stationIndex, laneIndex, 5) * 2 - 1) * preset.orientationJitterRadians,
  );
  const halfLengthRatio = mix(
    preset.halfLengthRatio.minimum, preset.halfLengthRatio.maximum,
    deterministicUnit(input.seed, input.stationIndex, laneIndex, 3),
  );
  const sampledHalfThicknessRatio = mix(
    preset.halfThicknessRatio.minimum, preset.halfThicknessRatio.maximum,
    deterministicUnit(input.seed, input.stationIndex, laneIndex, 4),
  );
  const halfThicknessRatio = Math.max(0.01, Math.min(sampledHalfThicknessRatio, halfLengthRatio / preset.minimumAspectRatio));
  const lateralNoise = deterministicUnit(input.seed, input.stationIndex, laneIndex, 1) * 2 - 1;
  const longitudinalNoise = deterministicUnit(input.seed, input.stationIndex, laneIndex, 2) * 2 - 1;

  return Object.freeze({
    shape: preset.shape,
    widthScale: mappedPressure(input.pressure, preset.widthScale.minimum, preset.widthScale.maximum, preset.widthScale.pressureCurve),
    opacityScale: mappedPressure(input.pressure, preset.opacityScale.minimum, preset.opacityScale.maximum, preset.opacityScale.pressureCurve),
    flowScale: mappedPressure(input.pressure, preset.flowScale.minimum, preset.flowScale.maximum, preset.flowScale.pressureCurve),
    majorAxisScale: halfLengthRatio * 2,
    roundness: clamp(halfThicknessRatio / halfLengthRatio, 0.08, 1),
    angleRadians: orientation,
    longitudinalOffsetRatio: preset.spacingRatio * preset.longitudinalJitter * longitudinalNoise,
    lateralOffsetRatio: preset.lateralSpread * clamp(laneUnit * 0.92 + lateralNoise * 0.08, -1, 1),
    coverageScale: 0.78 + deterministicUnit(input.seed, input.stationIndex, laneIndex, 6) * 0.22,
  });
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function mix(left: number, right: number, amount: number): number {
  return left + (right - left) * amount;
}

export function normalizeRadians(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((value + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

export function mixRadians(left: number, right: number, amount: number): number {
  const t = clamp01(amount);
  const x = Math.cos(left) * (1 - t) + Math.cos(right) * t;
  const y = Math.sin(left) * (1 - t) + Math.sin(right) * t;
  if (Math.abs(x) <= POINT_EPSILON && Math.abs(y) <= POINT_EPSILON) {
    return normalizeRadians(left);
  }
  return Math.atan2(y, x);
}

function hash32(value: number): number {
  let result = value >>> 0;
  result ^= result >>> 16;
  result = Math.imul(result, 0x7feb352d);
  result ^= result >>> 15;
  result = Math.imul(result, 0x846ca68b);
  result ^= result >>> 16;
  return result >>> 0;
}

export function deterministicUnit(
  seed: number,
  stationIndex: number,
  laneIndex: number,
  channel: number,
): number {
  const value = (seed >>> 0)
    ^ Math.imul(stationIndex + 1, 0x9e3779b1)
    ^ Math.imul(laneIndex + 1, 0x85ebca77)
    ^ Math.imul(channel + 1, 0xc2b2ae3d);
  return hash32(value) / UINT32_RANGE;
}

export function mappedPressure(
  pressure: number,
  minimum: number,
  maximum: number,
  curve: number,
): number {
  return mix(minimum, maximum, Math.pow(clamp01(pressure), curve));
}
