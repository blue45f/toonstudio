/**
 * Pure bridge from the existing dynamic-dab authority to the anisotropic dry-media kernel.
 *
 * Dynamic dabs already contain the final pressure-resolved size, opacity and flow. Reapplying the
 * kernel's pressure curves here would square the stylus response, so this bridge deliberately
 * consumes only its deterministic material geometry and coverage variation. The original dab
 * remains the pigment authority; the adjusted dab and renderer-neutral mark are two equivalent
 * lowerings of that same deposit.
 *
 * The bridge is fail-closed. Unsupported identities, malformed dabs or an invalid kernel response
 * never fall back to a generic circular tip.
 */

import {
  STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1,
  resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1,
  resolveStudioDryMediaAnisotropicPresetIdV1,
  type StudioDryMediaAnisotropicBridgeGeometryScratchV1,
  type StudioDryMediaAnisotropicMarkShapeV1,
  type StudioDryMediaAnisotropicPresetIdV1,
} from "./studio-dry-media-anisotropic-grain";

import type { StudioDynamicBrushDab } from "./studio-brush-dynamics";

export const STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_VERSION = 1 as const;
export const STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_CONTRACT =
  "studio-dry-media-dynamic-bridge-v1" as const;

export interface StudioDryMediaDynamicBridgeInput {
  readonly brushId: unknown;
  readonly brushCatalogId?: unknown;
  readonly seed: number;
  readonly dabs: readonly StudioDynamicBrushDab[];
}

/**
 * Persisted material identity shared by live, retained and export planners.
 *
 * `brushId` is the runtime renderer id while `brushCatalogId` preserves the authored catalogue
 * material. The resolved preset is explicit so downstream plans can distinguish an intentionally
 * authored dry-media renderer from an anisotropic material route without guessing from dynamics.
 */
export interface StudioDynamicBrushMaterialIdentity {
  readonly brushId: string;
  readonly brushCatalogId?: string;
  readonly dryMediaPresetId: StudioDryMediaAnisotropicPresetIdV1 | null;
}

export function resolveStudioDynamicBrushMaterialIdentity(
  brushId: unknown,
  brushCatalogId?: unknown,
): StudioDynamicBrushMaterialIdentity | null {
  if (typeof brushId !== "string" || brushId.length === 0) return null;
  const normalizedCatalogId = typeof brushCatalogId === "string"
    && brushCatalogId.length > 0
    ? brushCatalogId
    : undefined;
  return Object.freeze({
    brushId,
    ...(normalizedCatalogId ? { brushCatalogId: normalizedCatalogId } : {}),
    dryMediaPresetId: resolveStudioDryMediaAnisotropicPresetIdV1(
      brushId,
      normalizedCatalogId,
    ),
  });
}

export interface StudioDryMediaDynamicBridgeMark {
  readonly kind: "studio-dry-media-dynamic-coverage-mark";
  readonly version: typeof STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_VERSION;
  readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
  readonly shape: StudioDryMediaAnisotropicMarkShapeV1;
  readonly sourceDabIndex: number;
  /** Dense product lane index, independent from the kernel preset's wider native lane table. */
  readonly laneIndex: number;
  readonly laneCount: number;
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  /** Final pressure-resolved dab opacity; pressure is not applied again. */
  readonly opacity: number;
  /** Final pressure-resolved dab flow; pressure is not applied again. */
  readonly flow: number;
  /** Seeded material coverage only, independent from the pressure channels above. */
  readonly coverageScale: number;
  /** Exact source-over alpha represented by the equivalent adjusted dab. */
  readonly alpha: number;
}

export interface StudioDryMediaDynamicBridgeReceipt {
  readonly contract: typeof STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_CONTRACT;
  readonly version: typeof STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_VERSION;
  readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
  readonly sourceDabCount: number;
  /** Number of physical fibres emitted for every source dab. */
  readonly laneCount: number;
  readonly adjustedDabs: readonly StudioDynamicBrushDab[];
  readonly marks: readonly StudioDryMediaDynamicBridgeMark[];
}

export type StudioDryMediaDynamicBridgeFailureReason =
  | "invalid-dab"
  | "invalid-seed"
  | "kernel-response"
  | "unsupported-identity";

export type StudioDryMediaDynamicBridgeResult =
  | Readonly<{
      readonly ok: true;
      readonly receipt: StudioDryMediaDynamicBridgeReceipt;
    }>
  | Readonly<{
      readonly ok: false;
      readonly reason: StudioDryMediaDynamicBridgeFailureReason;
    }>;

export interface StudioDryMediaDynamicSegmentedDabVariation {
  readonly kind: "studio-dynamic-brush-segmented-dab-variation";
  readonly segments: readonly (readonly StudioDynamicBrushDab[])[];
}

export type StudioDryMediaDynamicDabVariation =
  | readonly StudioDynamicBrushDab[]
  | StudioDryMediaDynamicSegmentedDabVariation;

export type StudioDryMediaDynamicVariationBridgeResult =
  | Readonly<{
      readonly ok: true;
      readonly applied: false;
      readonly variation: StudioDryMediaDynamicDabVariation;
    }>
  | Readonly<{
      readonly ok: true;
      readonly applied: true;
      readonly presetId: StudioDryMediaAnisotropicPresetIdV1;
      readonly variation: StudioDryMediaDynamicDabVariation;
    }>
  | Readonly<{
      readonly ok: false;
      readonly reason:
        | StudioDryMediaDynamicBridgeFailureReason
        | "invalid-material-identity";
    }>;

const UINT32_MAX = 0xffff_ffff;
const DEGREES_TO_RADIANS = Math.PI / 180;
const RADIANS_TO_DEGREES = 180 / Math.PI;
const POINT_EPSILON = 1e-8;
/**
 * Product lane counts are deliberately bounded below the full simulation's most expensive
 * presets, but never collapse a selected-width nib to one representative fibre.
 *
 * Every material runs its kernel's full native lane count. Crayon was briefly cut to three
 * because a 3,000-sample stroke plans 76,565 marks at five lanes against a quoted 65,536 ceiling.
 * That reasoning used the wrong ceiling: 65,536 is the per-segment budget, while a complete causal
 * stroke is bounded by CAUSAL_CONTINUATION_MARK_BUDGET (16x that), so those 76,565 marks are drawn
 * whole — measured, not inferred: the live renderer records all 76,565 with no accepted-prefix
 * truncation, inside the same frame-time gates. What three lanes did buy was a defect: they map
 * onto native fibres 0/2/4 and drop 1 and 3, leaving ~1.1px bare bands inside the stroke — the
 * "too much white showing" the bed was reported for. See `depositionLinearize` in the kernel tip
 * for the paired change that keeps the restored five-fibre bed off the half-tone band.
 */
const PRODUCT_LANE_COUNT = Object.freeze({
  crayon: 5,
  charcoal: 5,
  chalk: 5,
  pastel: 5,
} as const satisfies Readonly<
  Record<StudioDryMediaAnisotropicPresetIdV1, 3 | 5>
>);

/**
 * Exact physical-mark expansion applied by the dry-media bridge for one authored source dab.
 *
 * Budget planners must charge this multiplier before admitting a causal prefix. Waiting until the
 * bridge has materialized all lanes can exceed the shared mark ceiling and turn a valid long stroke
 * into an all-or-nothing `mark-budget` failure.
 */
export function studioDryMediaDynamicBridgeMarkMultiplier(
  materialIdentity?: StudioDynamicBrushMaterialIdentity | null,
): 1 | 3 | 5 {
  const presetId = materialIdentity?.dryMediaPresetId;
  return presetId === null || presetId === undefined
    ? 1
    : PRODUCT_LANE_COUNT[presetId];
}

function fail(
  reason: StudioDryMediaDynamicBridgeFailureReason,
): Readonly<{
  readonly ok: false;
  readonly reason: StudioDryMediaDynamicBridgeFailureReason;
}> {
  return Object.freeze({ ok: false, reason });
}

function finiteInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum;
}

function validDab(
  dab: StudioDynamicBrushDab,
  previousIndex: number,
): boolean {
  return typeof dab === "object"
    && dab !== null
    && Number.isSafeInteger(dab.index)
    && dab.index >= 0
    && dab.index > previousIndex
    && finiteInRange(dab.progress, 0, 1)
    && finiteInRange(dab.sourceX, -1_000_000_000, 1_000_000_000)
    && finiteInRange(dab.sourceY, -1_000_000_000, 1_000_000_000)
    && finiteInRange(dab.x, -1_000_000_000, 1_000_000_000)
    && finiteInRange(dab.y, -1_000_000_000, 1_000_000_000)
    && finiteInRange(dab.size, 0.05, 4_096)
    && finiteInRange(dab.opacity, 0, 1)
    && finiteInRange(dab.flow, 0, 1)
    && finiteInRange(dab.spacing, 0, 1_000_000)
    && finiteInRange(dab.scatter, 0, 1_000_000)
    && finiteInRange(dab.angle, -360_000, 360_000)
    && finiteInRange(dab.roundness, 0.01, 1);
}

function resolvedDabAxisRadians(dab: StudioDynamicBrushDab): number {
  // Dynamic planning has already resolved direction, twist, tilt mappings and authored jitter
  // into this angle. Treating it as the sole causal authority makes arbitrary suffix/segment
  // boundaries byte-identical to full replay; recomputing a tangent from a previous dab would make
  // every first dab in an incremental chunk differ from the retained plan.
  return dab.angle * DEGREES_TO_RADIANS;
}

function validBridgeNumbers(
  x: number,
  y: number,
  size: number,
  opacity: number,
  flow: number,
  angleDeg: number,
  roundness: number,
  radiusX: number,
  radiusY: number,
  angleRadians: number,
  laneIndex: number,
  laneCount: number,
  coverageScale: number,
  alpha: number,
): boolean {
  return (
    Number.isFinite(x)
    && Number.isFinite(y)
    && Number.isFinite(size)
    && Number.isFinite(opacity)
    && Number.isFinite(flow)
    && Number.isFinite(angleDeg)
    && Number.isFinite(roundness)
    && Number.isFinite(radiusX)
    && Number.isFinite(radiusY)
    && Number.isFinite(angleRadians)
    && Number.isFinite(coverageScale)
    && Number.isFinite(alpha)
    && radiusX > 0
    && radiusY > 0
    && laneIndex >= 0
    && laneIndex < laneCount
    && (laneCount === 3 || laneCount === 5)
    && alpha >= 0
    && alpha <= 1
  );
}

function nativeLaneIndex(
  laneIndex: number,
  laneCount: number,
  nativeLaneCount: number,
): number {
  if (laneCount <= 1 || nativeLaneCount <= 1) return 0;
  return Math.round(
    laneIndex * (nativeLaneCount - 1) / (laneCount - 1),
  );
}

const KERNEL_LANES_BY_PRESET: Readonly<Record<StudioDryMediaAnisotropicPresetIdV1, Int32Array>> = (() => {
  const build = (id: StudioDryMediaAnisotropicPresetIdV1): Int32Array => {
    const laneCount = PRODUCT_LANE_COUNT[id];
    const nativeCount = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[id].laneCount;
    const arr = new Int32Array(laneCount);
    for (let l = 0; l < laneCount; l += 1) arr[l] = nativeLaneIndex(l, laneCount, nativeCount);
    return arr;
  };
  return Object.freeze({
    crayon: build("crayon"),
    charcoal: build("charcoal"),
    chalk: build("chalk"),
    pastel: build("pastel"),
  });
})();

const BRIDGE_GEOMETRY_SCRATCH: StudioDryMediaAnisotropicBridgeGeometryScratchV1 = {
  majorAxisScale: 1,
  roundness: 1,
  angleRadians: 0,
  longitudinalOffsetRatio: 0,
  lateralOffsetRatio: 0,
  coverageScale: 1,
};

const EMPTY_MARKS: readonly StudioDryMediaDynamicBridgeMark[] = Object.freeze([]);

function bridgeDynamicDabsInternal(
  presetId: StudioDryMediaAnisotropicPresetIdV1,
  seed: number,
  dabs: readonly StudioDynamicBrushDab[],
  includeMarks: boolean,
):
  | Readonly<{
      readonly ok: true;
      readonly laneCount: 3 | 5;
      readonly adjustedDabs: readonly StudioDynamicBrushDab[];
      readonly marks: readonly StudioDryMediaDynamicBridgeMark[];
    }>
  | Readonly<{
      readonly ok: false;
      readonly reason: StudioDryMediaDynamicBridgeFailureReason;
    }> {
  if (
    !Number.isSafeInteger(seed)
    || seed < 0
    || seed > UINT32_MAX
  ) {
    return fail("invalid-seed");
  }
  if (!Array.isArray(dabs)) return fail("invalid-dab");

  const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[presetId];
  const laneCount = PRODUCT_LANE_COUNT[presetId];
  const nativeCount = preset.laneCount;
  const minAspect = preset.minimumAspectRatio;
  const kernelLanes = KERNEL_LANES_BY_PRESET[presetId];

  const totalOut = dabs.length * laneCount;
  const adjustedDabs = new Array<StudioDynamicBrushDab>(totalOut);
  const marks = includeMarks ? new Array<StudioDryMediaDynamicBridgeMark>(totalOut) : null;
  let outCursor = 0;
  let previousIndex = -1;

  for (let dIdx = 0; dIdx < dabs.length; dIdx += 1) {
    const dab = dabs[dIdx]!;
    if (!validDab(dab, previousIndex)) return fail("invalid-dab");
    const tangentRadians = resolvedDabAxisRadians(dab);
    const tangentX = Math.cos(tangentRadians);
    const tangentY = Math.sin(tangentRadians);
    const baseMixedTangentRadians = Math.atan2(tangentY, tangentX);
    const normalX = -tangentY;
    const normalY = tangentX;
    const baseExpanded = dab.index * nativeCount;

    for (let laneIndex = 0; laneIndex < laneCount; laneIndex += 1) {
      const expandedIndex = baseExpanded + kernelLanes[laneIndex]!;
      if (!Number.isSafeInteger(expandedIndex)) return fail("kernel-response");
      resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1(
        preset,
        seed,
        expandedIndex,
        baseMixedTangentRadians,
        BRIDGE_GEOMETRY_SCRATCH,
      );

      const x = dab.x
        + tangentX * dab.spacing * BRIDGE_GEOMETRY_SCRATCH.longitudinalOffsetRatio
        + normalX * dab.size * BRIDGE_GEOMETRY_SCRATCH.lateralOffsetRatio;
      const y = dab.y
        + tangentY * dab.spacing * BRIDGE_GEOMETRY_SCRATCH.longitudinalOffsetRatio
        + normalY * dab.size * BRIDGE_GEOMETRY_SCRATCH.lateralOffsetRatio;
      const size = dab.size * BRIDGE_GEOMETRY_SCRATCH.majorAxisScale;
      const coverageScale = BRIDGE_GEOMETRY_SCRATCH.coverageScale;
      const roundness = BRIDGE_GEOMETRY_SCRATCH.roundness;
      const angleRadians = BRIDGE_GEOMETRY_SCRATCH.angleRadians;
      const flow = Math.min(1, Math.max(0, dab.flow * coverageScale));
      const angleDeg = angleRadians * RADIANS_TO_DEGREES;
      const radiusX = Math.max(0.125, size / 2);
      const radiusY = radiusX * roundness;
      const alpha = dab.opacity * flow;
      if (
        !validBridgeNumbers(
          x, y, size, dab.opacity, flow, angleDeg, roundness,
          radiusX, radiusY, angleRadians, laneIndex, laneCount, coverageScale, alpha,
        )
        || radiusX / radiusY + POINT_EPSILON < minAspect
      ) {
        return fail("kernel-response");
      }

      const adjusted: StudioDynamicBrushDab = {
        ...dab,
        index: expandedIndex,
        x,
        y,
        size,
        opacity: dab.opacity,
        flow,
        angle: angleDeg,
        roundness,
      };
      adjustedDabs[outCursor] = marks !== null ? Object.freeze(adjusted) : adjusted;
      if (marks !== null) {
        marks[outCursor] = Object.freeze({
          kind: "studio-dry-media-dynamic-coverage-mark",
          version: STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_VERSION,
          presetId,
          shape: preset.shape,
          sourceDabIndex: dab.index,
          laneIndex,
          laneCount,
          x,
          y,
          radiusX,
          radiusY,
          angleRadians,
          opacity: dab.opacity,
          flow: dab.flow,
          coverageScale,
          alpha,
        });
      }
      outCursor += 1;
    }
    previousIndex = dab.index;
  }

  return {
    ok: true,
    laneCount,
    adjustedDabs: marks !== null ? Object.freeze(adjustedDabs) : adjustedDabs,
    marks: marks !== null ? Object.freeze(marks) : EMPTY_MARKS,
  };
}

/**
 * Converts a deterministic dynamic-dab sequence into anisotropic material coverage.
 *
 * `pressure: 0.5` is only a valid kernel-domain placeholder. The response's width/opacity/flow
 * scales are intentionally ignored; `dab.size`, `dab.opacity` and `dab.flow` have already consumed
 * the canonical stylus pressure. Geometry and seeded coverage remain material-specific.
 */
export function bridgeStudioDynamicDabsToDryMediaV1(
  input: StudioDryMediaDynamicBridgeInput,
): StudioDryMediaDynamicBridgeResult {
  const presetId = resolveStudioDryMediaAnisotropicPresetIdV1(
    input?.brushId,
    input?.brushCatalogId,
  );
  if (!presetId) return fail("unsupported-identity");
  const bridged = bridgeDynamicDabsInternal(presetId, input.seed, input.dabs, true);
  if (!bridged.ok) return bridged;
  return Object.freeze({
    ok: true,
    receipt: Object.freeze({
      contract: STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_CONTRACT,
      version: STUDIO_DRY_MEDIA_DYNAMIC_BRIDGE_VERSION,
      presetId,
      sourceDabCount: input.dabs.length,
      laneCount: bridged.laneCount,
      adjustedDabs: bridged.adjustedDabs,
      marks: bridged.marks,
    }),
  });
}

function isSegmentedVariation(
  variation: StudioDryMediaDynamicDabVariation,
): variation is StudioDryMediaDynamicSegmentedDabVariation {
  return !Array.isArray(variation);
}

/**
 * Applies the anisotropic bridge without flattening causal-v3 continuation segments.
 *
 * Unsupported identities intentionally preserve the existing authored renderer. A mapped material
 * must bridge every segment successfully; partial material conversion is rejected instead of
 * falling back to a circular carrier. Because each adjusted dab depends only on its resolved dab
 * and stable index, planning one suffix, many segments or a full replay is byte-identical.
 */
export function bridgeStudioDynamicDabVariationToDryMediaV1(
  input: Readonly<{
    materialIdentity: StudioDynamicBrushMaterialIdentity;
    seed: number;
    variation: StudioDryMediaDynamicDabVariation;
  }>,
): StudioDryMediaDynamicVariationBridgeResult {
  const canonicalIdentity = resolveStudioDynamicBrushMaterialIdentity(
    input?.materialIdentity?.brushId,
    input?.materialIdentity?.brushCatalogId,
  );
  if (
    !canonicalIdentity
    || canonicalIdentity.dryMediaPresetId
      !== input?.materialIdentity?.dryMediaPresetId
  ) {
    return Object.freeze({
      ok: false,
      reason: "invalid-material-identity",
    });
  }
  if (canonicalIdentity.dryMediaPresetId === null) {
    return Object.freeze({
      ok: true,
      applied: false,
      variation: input.variation,
    });
  }
  const presetId = canonicalIdentity.dryMediaPresetId;

  if (!isSegmentedVariation(input.variation)) {
    const adjusted = bridgeDynamicDabsInternal(presetId, input.seed, input.variation, false);
    if (!adjusted.ok) return adjusted;
    return Object.freeze({
      ok: true,
      applied: true,
      presetId,
      variation: adjusted.adjustedDabs,
    });
  }

  const adjustedSegments: Array<readonly StudioDynamicBrushDab[]> = [];
  for (const segment of input.variation.segments) {
    const adjusted = bridgeDynamicDabsInternal(presetId, input.seed, segment, false);
    if (!adjusted.ok) return adjusted;
    adjustedSegments.push(adjusted.adjustedDabs);
  }
  return Object.freeze({
    ok: true,
    applied: true,
    presetId,
    variation: Object.freeze({
      kind: "studio-dynamic-brush-segmented-dab-variation",
      segments: Object.freeze(adjustedSegments),
    }),
  });
}

export function createStudioDryMediaMutableDabScratch(): StudioDynamicBrushDab {
  return {
    index: 0,
    progress: 0,
    sourceX: 0,
    sourceY: 0,
    x: 0,
    y: 0,
    size: 1,
    opacity: 1,
    flow: 1,
    spacing: 1,
    scatter: 0,
    angle: 0,
    roundness: 1,
  };
}

/**
 * Single-pass zero-allocation dry-media lane streamer for non-ribbon coverage planning.
 * Emits identical IEEE-754 lane geometry and preserves exact validation precedence over
 * consumer stop codes (`"invalid-mark" | "mark-budget"`) without allocating intermediate dabs.
 */
export function streamStudioDryMediaVariationDabsV1<TStop extends string>(
  materialIdentity: StudioDynamicBrushMaterialIdentity,
  seed: number,
  variation: StudioDryMediaDynamicDabVariation,
  scratch: StudioDynamicBrushDab,
  onDab: (dab: StudioDynamicBrushDab) => "ok" | TStop,
):
  | Readonly<{ readonly ok: true; readonly stop: "ok" | TStop }>
  | Readonly<{
      readonly ok: false;
      readonly reason: StudioDryMediaDynamicBridgeFailureReason | "invalid-material-identity";
    }> {
  const canonicalIdentity = resolveStudioDynamicBrushMaterialIdentity(
    materialIdentity?.brushId,
    materialIdentity?.brushCatalogId,
  );
  if (
    !canonicalIdentity
    || canonicalIdentity.dryMediaPresetId !== materialIdentity?.dryMediaPresetId
  ) {
    return Object.freeze({ ok: false, reason: "invalid-material-identity" });
  }
  const presetId = canonicalIdentity.dryMediaPresetId;
  if (presetId === null) {
    const segments = isSegmentedVariation(variation) ? variation.segments : [variation];
    let pendingStop: "ok" | TStop = "ok";
    for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
      const seg = segments[sIdx]!;
      for (let dIdx = 0; dIdx < seg.length; dIdx += 1) {
        if (pendingStop === "ok") pendingStop = onDab(seg[dIdx]!);
      }
    }
    return { ok: true, stop: pendingStop };
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > UINT32_MAX) {
    return fail("invalid-seed");
  }
  const preset = STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1[presetId];
  const laneCount = PRODUCT_LANE_COUNT[presetId];
  const nativeCount = preset.laneCount;
  const minAspect = preset.minimumAspectRatio;
  const kernelLanes = KERNEL_LANES_BY_PRESET[presetId];
  const segments = isSegmentedVariation(variation) ? variation.segments : [variation];
  let pendingStop: "ok" | TStop = "ok";

  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const dabs = segments[sIdx]!;
    if (!Array.isArray(dabs)) return fail("invalid-dab");
    let previousIndex = -1;
    for (let dIdx = 0; dIdx < dabs.length; dIdx += 1) {
      const dab = dabs[dIdx]!;
      if (!validDab(dab, previousIndex)) return fail("invalid-dab");
      const tangentRadians = resolvedDabAxisRadians(dab);
      const tangentX = Math.cos(tangentRadians);
      const tangentY = Math.sin(tangentRadians);
      const baseMixedTangentRadians = Math.atan2(tangentY, tangentX);
      const normalX = -tangentY;
      const normalY = tangentX;
      const baseExpanded = dab.index * nativeCount;

      if (pendingStop === "ok") {
        scratch.progress = dab.progress;
        scratch.sourceX = dab.sourceX;
        scratch.sourceY = dab.sourceY;
        scratch.direction = dab.direction;
        scratch.distanceFromPrevious = dab.distanceFromPrevious;
        scratch.distanceFromStrokeStart = dab.distanceFromStrokeStart;
        scratch.contactLoadFromStrokeStart = dab.contactLoadFromStrokeStart;
        scratch.contactFactor = dab.contactFactor;
        scratch.segmentStartFrame = dab.segmentStartFrame;
        scratch.opacity = dab.opacity;
        scratch.spacing = dab.spacing;
        scratch.scatter = dab.scatter;
        scratch.flipX = dab.flipX;
        scratch.flipY = dab.flipY;
        scratch.subColorMix = dab.subColorMix;
        scratch.strokeColorShift = dab.strokeColorShift;
        scratch.textureDepthScale = dab.textureDepthScale;
      }

      for (let laneIndex = 0; laneIndex < laneCount; laneIndex += 1) {
        const expandedIndex = baseExpanded + kernelLanes[laneIndex]!;
        if (!Number.isSafeInteger(expandedIndex)) return fail("kernel-response");
        resolveStudioDryMediaAnisotropicBridgeGeometryIntoV1(
          preset,
          seed,
          expandedIndex,
          baseMixedTangentRadians,
          BRIDGE_GEOMETRY_SCRATCH,
        );
        const x = dab.x
          + tangentX * dab.spacing * BRIDGE_GEOMETRY_SCRATCH.longitudinalOffsetRatio
          + normalX * dab.size * BRIDGE_GEOMETRY_SCRATCH.lateralOffsetRatio;
        const y = dab.y
          + tangentY * dab.spacing * BRIDGE_GEOMETRY_SCRATCH.longitudinalOffsetRatio
          + normalY * dab.size * BRIDGE_GEOMETRY_SCRATCH.lateralOffsetRatio;
        const size = dab.size * BRIDGE_GEOMETRY_SCRATCH.majorAxisScale;
        const coverageScale = BRIDGE_GEOMETRY_SCRATCH.coverageScale;
        const roundness = BRIDGE_GEOMETRY_SCRATCH.roundness;
        const angleRadians = BRIDGE_GEOMETRY_SCRATCH.angleRadians;
        const flow = Math.min(1, Math.max(0, dab.flow * coverageScale));
        const angleDeg = angleRadians * RADIANS_TO_DEGREES;
        const radiusX = Math.max(0.125, size / 2);
        const radiusY = radiusX * roundness;
        const alpha = dab.opacity * flow;
        if (
          !validBridgeNumbers(
            x, y, size, dab.opacity, flow, angleDeg, roundness,
            radiusX, radiusY, angleRadians, laneIndex, laneCount, coverageScale, alpha,
          )
          || radiusX / radiusY + POINT_EPSILON < minAspect
        ) {
          return fail("kernel-response");
        }
        if (pendingStop === "ok") {
          scratch.index = expandedIndex;
          scratch.x = x;
          scratch.y = y;
          scratch.size = size;
          scratch.flow = flow;
          scratch.angle = angleDeg;
          scratch.roundness = roundness;
          pendingStop = onDab(scratch);
        }
      }
      previousIndex = dab.index;
    }
  }
  return { ok: true, stop: pendingStop };
}

