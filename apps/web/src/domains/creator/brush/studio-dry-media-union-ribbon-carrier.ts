/**
 * Stroke-local union carrier for the five built-in dry-media brushes.
 *
 * The anisotropic bridge still owns the pressure/material response and emits three or five
 * independent fibres per source station. This adapter changes only their transport: instead of
 * source-over stamping every fibre footprint, it sweeps each footprint from its immutable
 * `segmentStartFrame` and fills every contour in one operation. Consequently a self-crossing or
 * A→B→A retrace is covered once inside one stroke, while separate DrawEls still build pigment in
 * the ordinary destination compositor.
 */

import {
  isStudioDryMediaUnionComposableProgramPin,
  STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST,
  STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_VERSION,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
  type StudioDynamicBrushSegmentStartFrame,
} from "./studio-brush-dynamics";
import {
  studioDryMediaDynamicBridgeMarkMultiplier,
  type StudioDynamicBrushMaterialIdentity,
} from "./studio-dry-media-dynamic-bridge";
import {
  resolveStudioDryMediaKernelTipMaterial,
  studioDryMediaKernelDabPathOwnsMaterial,
  type StudioDryMediaCoreId,
} from "./studio-dry-media-kernel-tip";

import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

export const STUDIO_DRY_MEDIA_UNION_RIBBON_CARRIER_VERSION =
  "dry-media-union-ribbon-carrier-v1" as const;
export {
  STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST,
  STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_VERSION,
} from "./studio-brush-dynamics";

export interface StudioDryMediaUnionComposableGroup {
  /** Immutable global causal station, independent from pointer delivery chunking. */
  readonly stationIndex: number;
  /** Positive carrier bodies and only the pores physically authored inside those bodies. */
  readonly polygons: readonly (readonly number[])[];
}
export const STUDIO_DRY_MEDIA_UNION_RIBBON_MAX_MARKS = 524_288;

export interface StudioDryMediaUnionRibbonPolygon {
  readonly kind: "dry-media-union-ribbon-polygon";
  readonly version: typeof STUDIO_DRY_MEDIA_UNION_RIBBON_CARRIER_VERSION;
  readonly role: "stroke-union";
  /**
   * Positive-winding pigment contours followed by deterministic opposite-winding micro pores.
   * One non-zero fill therefore deposits a continuous bed while revealing paper tooth without
   * painting the background colour or source-over stacking transparent stamps.
   */
  readonly polygons: readonly (readonly number[])[];
  /**
   * New strokes use fixed causal-station groups. Each group is rasterized with one nonzero Path,
   * then alpha-max-unioned into the stroke-local coverage bitmap. A later pore therefore reveals
   * only its own wax carrier and never erases pigment already laid by an earlier station.
   */
  readonly compositing?: Readonly<{
    readonly kind: "causal-group-alpha-max";
    readonly version: typeof STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_VERSION;
    readonly programDigest: typeof STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST;
    readonly groups: readonly StudioDryMediaUnionComposableGroup[];
  }>;
}

export interface StudioDryMediaUnionRibbonSourceMark {
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  readonly alpha: number;
  readonly color: string;
  readonly texture?: Readonly<{
    readonly kind: "alpha-map";
    readonly alphaMap: StudioBrushTipAlphaMap;
  }>;
  readonly falloff?: Readonly<{
    readonly kind: "analytic-radial";
    readonly exponent: number;
  }>;
}

export interface StudioDryMediaUnionRibbonCoverageMark
  extends Omit<StudioDryMediaUnionRibbonSourceMark, "falloff" | "texture"> {
  readonly ribbon: StudioDryMediaUnionRibbonPolygon;
}

export type StudioDryMediaUnionRibbonPlanResult =
  | Readonly<{
      readonly applied: true;
      readonly marks: readonly StudioDryMediaUnionRibbonCoverageMark[];
    }>
  | Readonly<{
      readonly applied: false;
      readonly reason:
        | "ineligible-material"
        | "invalid-geometry"
        | "mark-dab-mismatch"
        | "mark-budget";
      readonly marks: readonly StudioDryMediaUnionRibbonSourceMark[];
    }>;

const COORDINATE_LIMIT = 1_000_000_000;
const QUANTIZATION = 10_000;
const EPSILON = 1e-6;
const TAU = Math.PI * 2;

type CoreDryMediaId = StudioDryMediaCoreId;

interface DryMediaNegativeGrainPolicy {
  /** Probability that one causal lane segment exposes a paper-tooth slit. */
  readonly density: number;
  /** Slit length as a fraction of the causal segment, before the absolute fine-grain bound. */
  readonly lengthRatio: number;
  /** Slit width as a fraction of the narrowest connected pigment half-width. */
  readonly widthRatio: number;
  readonly maximumHalfLength: number;
  readonly maximumHalfWidth: number;
  readonly lateralWander: number;
}

const DRY_MEDIA_NEGATIVE_GRAIN_POLICY = Object.freeze({
  // Continuous anisotropic wax tooth: longer, slightly denser slits along the travel direction
  // so the bed never reads as isotropic noise tiles or isolated lozenges.
  crayon: Object.freeze({
    density: 0.42,
    lengthRatio: 0.52,
    widthRatio: 0.1,
    maximumHalfLength: 0.88,
    maximumHalfWidth: 0.2,
    lateralWander: 0.34,
  }),
  // Many hairline carbon gaps preserve a fibrous stick texture.
  charcoal: Object.freeze({
    density: 0.68,
    lengthRatio: 0.58,
    widthRatio: 0.09,
    maximumHalfLength: 0.82,
    maximumHalfWidth: 0.2,
    lateralWander: 0.56,
  }),
  // Shorter mineral pores read as chalk tooth rather than square pigment flakes.
  chalk: Object.freeze({
    density: 0.6,
    lengthRatio: 0.3,
    widthRatio: 0.18,
    maximumHalfLength: 0.48,
    maximumHalfWidth: 0.34,
    lateralWander: 0.62,
  }),
  // Fine, moderately dense paper tooth under soft powder.
  pastel: Object.freeze({
    density: 0.5,
    lengthRatio: 0.34,
    widthRatio: 0.14,
    maximumHalfLength: 0.56,
    maximumHalfWidth: 0.3,
    lateralWander: 0.52,
  }),
  // Oil pastel is smoother and more occlusive, with only occasional wax grooves.
  "oil-pastel": Object.freeze({
    density: 0.24,
    lengthRatio: 0.5,
    widthRatio: 0.08,
    maximumHalfLength: 0.7,
    maximumHalfWidth: 0.18,
    lateralWander: 0.34,
  }),
} as const satisfies Readonly<Record<CoreDryMediaId, DryMediaNegativeGrainPolicy>>);

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function quantize(value: number): number {
  return Math.round(
    clamp(finite(value, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT) * QUANTIZATION,
  ) / QUANTIZATION;
}

/**
 * Union-carrier ownership is the legacy byte authority of the T1 de-polygon flip, defined as the
 * exact complement of the kernel dab path over eligible materials (fail-safe): it keeps every
 * eligible stroke whose dynamics do NOT carry the explicit fresh-authoring `dryMediaKernelProgram`
 * marker. That set is every persisted pre-wave document — unpinned causal strokes included —
 * plus every explicitly pinned element, so historical replay is byte-identical to the pre-flip
 * output instead of being silently re-rendered by the kernel tips. Only freshly authored core
 * dry-media strokes (whose preset snapshots mint the marker) leave this carrier.
 */
export function studioDryMediaUnionRibbonCarrierOwnsMaterial(
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
  dynamics: NormalizedStudioBrushDynamicsSettings,
): boolean {
  return resolveStudioDryMediaKernelTipMaterial(materialIdentity, dynamics) !== null
    && studioDryMediaKernelDabPathOwnsMaterial(materialIdentity, dynamics) === null;
}

function validFrame(
  frame: StudioDynamicBrushSegmentStartFrame | undefined,
): frame is StudioDynamicBrushSegmentStartFrame {
  return frame !== undefined
    && Number.isSafeInteger(frame.index)
    && frame.index >= 0
    && Number.isFinite(frame.sourceX)
    && Number.isFinite(frame.sourceY)
    && Number.isFinite(frame.direction)
    && Number.isFinite(frame.size)
    && frame.size > 0
    && Number.isFinite(frame.roundness)
    && frame.roundness > 0;
}

function validPair(
  dab: StudioDynamicBrushDab,
  mark: StudioDryMediaUnionRibbonSourceMark,
): boolean {
  return Number.isFinite(dab.sourceX)
    && Number.isFinite(dab.sourceY)
    && Number.isFinite(dab.size)
    && dab.size > 0
    && Number.isFinite(dab.direction)
    && Number.isFinite(dab.distanceFromPrevious)
    && finite(mark.x, Number.NaN) === mark.x
    && finite(mark.y, Number.NaN) === mark.y
    && finite(mark.radiusX, Number.NaN) === mark.radiusX
    && mark.radiusX > 0
    && finite(mark.radiusY, Number.NaN) === mark.radiusY
    && mark.radiusY > 0
    && Number.isFinite(mark.alpha)
    && mark.alpha >= 0
    && mark.alpha <= 1
    && typeof mark.color === "string"
    && mark.color.length > 0;
}

function signedArea(points: readonly number[]): number {
  let area = 0;
  const len = points.length;
  for (let index = 0; index < len; index += 2) {
    const next = index + 2 === len ? 0 : index + 2;
    area += points[index]! * points[next + 1]!
      - points[next]! * points[index + 1]!;
  }
  return area / 2;
}

function finalizeWinding(
  quantized: number[],
  wantNegative: boolean,
): readonly number[] {
  if ((signedArea(quantized) < 0) !== wantNegative) {
    for (let lo = 0, hi = quantized.length - 2; lo < hi; lo += 2, hi -= 2) {
      const x = quantized[lo]!;
      const y = quantized[lo + 1]!;
      quantized[lo] = quantized[hi]!;
      quantized[lo + 1] = quantized[hi + 1]!;
      quantized[hi] = x;
      quantized[hi + 1] = y;
    }
  }
  return Object.freeze(quantized);
}

function deterministicUnit(
  seed: number,
  stationIndex: number,
  laneIndex: number,
  channel: number,
): number {
  let value = (
    (seed >>> 0)
    ^ Math.imul((stationIndex + 1) >>> 0, 0x9e37_79b1)
    ^ Math.imul((laneIndex + 1) >>> 0, 0x85eb_ca77)
    ^ Math.imul((channel + 1) >>> 0, 0xc2b2_ae3d)
  ) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b) >>> 0;
  value ^= value >>> 16;
  return (value >>> 0) / 0x1_0000_0000;
}

function ellipsePolygon(
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  angle: number,
  vertexCount = 12,
  opposite = false,
): readonly number[] {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const points = new Array<number>(vertexCount * 2);
  for (let index = 0; index < vertexCount; index += 1) {
    const theta = index / vertexCount * TAU;
    const localX = Math.cos(theta) * radiusX;
    const localY = Math.sin(theta) * radiusY;
    const offset = index * 2;
    points[offset] = quantize(centerX + localX * cosine - localY * sine);
    points[offset + 1] = quantize(centerY + localX * sine + localY * cosine);
  }
  return finalizeWinding(points, opposite);
}

function coverageHalfWidth(
  mark: StudioDryMediaUnionRibbonSourceMark,
): number {
  // Pigment/grain alpha becomes edge density instead of repeated transparent stamp opacity.
  // This keeps paper-tooth variation without allowing overlaps inside one DrawEl to darken.
  return Math.max(
    0.18,
    mark.radiusY * (0.52 + Math.sqrt(clamp(mark.alpha, 0, 1)) * 0.48),
  );
}

interface MutableFiberCenter {
  x: number;
  y: number;
  halfWidth: number;
}

function writePreviousFiberCenter(
  out: MutableFiberCenter,
  dab: StudioDynamicBrushDab,
  mark: StudioDryMediaUnionRibbonSourceMark,
  endHalfWidth: number,
  frame: StudioDynamicBrushSegmentStartFrame,
): void {
  const currentDirection = finite(dab.direction, 0) * Math.PI / 180;
  const previousDirection = frame.direction * Math.PI / 180;
  const delta = previousDirection - currentDirection;
  const cosine = Math.cos(delta);
  const sine = Math.sin(delta);
  const scale = clamp(frame.size / Math.max(EPSILON, dab.size), 0.2, 5);
  const offsetX = mark.x - dab.sourceX;
  const offsetY = mark.y - dab.sourceY;
  out.x = frame.sourceX + (offsetX * cosine - offsetY * sine) * scale;
  out.y = frame.sourceY + (offsetX * sine + offsetY * cosine) * scale;
  out.halfWidth = endHalfWidth * scale;
}

function writeActualPreviousFiberCenter(
  out: MutableFiberCenter,
  dabs: readonly StudioDynamicBrushDab[],
  marks: readonly StudioDryMediaUnionRibbonSourceMark[],
  index: number,
  laneCount: number,
  frame: StudioDynamicBrushSegmentStartFrame,
): boolean {
  const previousIndex = index - laneCount;
  if (previousIndex < 0) return false;
  const previousDab = dabs[previousIndex];
  const previousMark = marks[previousIndex];
  if (!previousDab || !previousMark) {
    return false;
  }

  // The bridge emits every physical lane in a stable station-major order. A full-prefix replay
  // therefore has the exact previous footprint at `index - laneCount`; use that authored geometry
  // instead of rotating the current station's freshly seeded offset backwards. The reconstruction
  // remains the causal-suffix fallback when the preceding station is intentionally not supplied.
  if (
    Math.abs(previousDab.sourceX - frame.sourceX) > EPSILON
    || Math.abs(previousDab.sourceY - frame.sourceY) > EPSILON
  ) {
    return false;
  }
  if (
    Number.isFinite(previousDab.distanceFromStrokeStart)
    && Number.isFinite(frame.distanceFromStrokeStart)
    && Math.abs(
      previousDab.distanceFromStrokeStart! - frame.distanceFromStrokeStart!,
    ) > EPSILON
  ) {
    return false;
  }
  out.x = previousMark.x;
  out.y = previousMark.y;
  out.halfWidth = coverageHalfWidth(previousMark);
  return true;
}

function segmentPolygon(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  startHalfWidth: number,
  endHalfWidth: number,
): readonly number[] | null {
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const length = Math.hypot(deltaX, deltaY);
  if (length <= EPSILON) return null;
  const normalX = -deltaY / length;
  const normalY = deltaX / length;
  return finalizeWinding([
    quantize(startX - normalX * startHalfWidth),
    quantize(startY - normalY * startHalfWidth),
    quantize(endX - normalX * endHalfWidth),
    quantize(endY - normalY * endHalfWidth),
    quantize(endX + normalX * endHalfWidth),
    quantize(endY + normalY * endHalfWidth),
    quantize(startX + normalX * startHalfWidth),
    quantize(startY + normalY * startHalfWidth),
  ], false);
}

function negativeGrainSlitPolygon(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  startHalfWidth: number,
  endHalfWidth: number,
  seed: number,
  stationIndex: number,
  laneIndex: number,
  policy: DryMediaNegativeGrainPolicy,
): readonly number[] | null {
  if (deterministicUnit(seed, stationIndex, laneIndex, 0) >= policy.density) {
    return null;
  }
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const length = Math.hypot(deltaX, deltaY);
  const minimumHalfWidth = Math.min(startHalfWidth, endHalfWidth);
  if (length <= 0.45 || minimumHalfWidth <= 0.18) return null;

  const tangentX = deltaX / length;
  const tangentY = deltaY / length;
  const normalX = -tangentY;
  const normalY = tangentX;
  const along = 0.24 + deterministicUnit(seed, stationIndex, laneIndex, 1) * 0.52;
  const lateral = (
    deterministicUnit(seed, stationIndex, laneIndex, 2) * 2 - 1
  ) * minimumHalfWidth * policy.lateralWander;
  const centerX = startX + deltaX * along + normalX * lateral;
  const centerY = startY + deltaY * along + normalY * lateral;
  const halfLength = Math.max(
    0.12,
    Math.min(
      length * 0.31,
      policy.maximumHalfLength,
      length * policy.lengthRatio * (
        0.72 + deterministicUnit(seed, stationIndex, laneIndex, 3) * 0.4
      ),
    ),
  );
  const sampledHalfWidth = Math.max(
    0.04,
    Math.min(
      minimumHalfWidth * 0.32,
      policy.maximumHalfWidth,
      minimumHalfWidth * policy.widthRatio * (
        0.78 + deterministicUnit(seed, stationIndex, laneIndex, 4) * 0.38
      ),
    ),
  );
  // A four-corner subtractive slit remained clearly rectangular at 200%+
  // zoom, especially in chalk and crayon. Keep every pore materially
  // elongated and round its ends so paper tooth never reads as a tiled square
  // particle. The bound is deterministic and independent from live chunking.
  const halfWidth = Math.min(sampledHalfWidth, halfLength / 2.8);
  if (halfLength * 2 >= length * 0.68 || halfWidth >= minimumHalfWidth * 0.4) {
    return null;
  }
  // Ten vertices keep elongated pores round enough at 200% zoom (tests require ≥20 coords).
  return ellipsePolygon(
    centerX,
    centerY,
    halfLength,
    halfWidth,
    Math.atan2(tangentY, tangentX),
    10,
    true,
  );
}

function polygonBounds(
  polygons: readonly (readonly number[])[],
): Readonly<{ x: number; y: number; radiusX: number; radiusY: number }> | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const count = polygons.length;
  for (let pIndex = 0; pIndex < count; pIndex += 1) {
    const polygon = polygons[pIndex]!;
    const len = polygon.length;
    if (len < 6 || (len & 1) !== 0) return null;
    for (let index = 0; index < len; index += 2) {
      const x = polygon[index]!;
      const y = polygon[index + 1]!;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return Object.freeze({
    x: quantize((minX + maxX) / 2),
    y: quantize((minY + maxY) / 2),
    radiusX: quantize(Math.max(0.25, (maxX - minX) / 2)),
    radiusY: quantize(Math.max(0.25, (maxY - minY) / 2)),
  });
}

/**
 * Replaces the complete built-in dry-media mark sequence with one opaque geometry mask.
 *
 * Opaque here is stroke-local only: the caller still composites the complete mask with the
 * DrawEl opacity once, so two independently authored strokes retain normal pigment build-up.
 */
export function planStudioDryMediaUnionRibbonCarrier(
  input: Readonly<{
    dabs: readonly StudioDynamicBrushDab[];
    marks: readonly StudioDryMediaUnionRibbonSourceMark[];
    materialIdentity?: StudioDynamicBrushMaterialIdentity;
    dynamics: NormalizedStudioBrushDynamicsSettings;
    /**
     * Physical bridged marks supplied only as causal context. They participate in predecessor
     * lookup but are omitted from the returned suffix polygons. Live drawing uses one complete
     * predecessor station so a newly appended lane starts at the exact previous fibre centre
     * without rebuilding the whole stroke.
     */
    skipLeadingMarks?: number;
  }>,
): StudioDryMediaUnionRibbonPlanResult {
  if (
    !studioDryMediaUnionRibbonCarrierOwnsMaterial(
      input.materialIdentity,
      input.dynamics,
    )
  ) {
    return Object.freeze({
      applied: false,
      reason: "ineligible-material",
      marks: input.marks,
    });
  }
  if (input.dabs.length !== input.marks.length) {
    return Object.freeze({
      applied: false,
      reason: "mark-dab-mismatch",
      marks: input.marks,
    });
  }
  if (input.marks.length > STUDIO_DRY_MEDIA_UNION_RIBBON_MAX_MARKS) {
    return Object.freeze({
      applied: false,
      reason: "mark-budget",
      marks: input.marks,
    });
  }
  if (input.marks.length === 0) {
    return Object.freeze({ applied: true, marks: Object.freeze([]) });
  }
  const laneCount = studioDryMediaDynamicBridgeMarkMultiplier(
    input.materialIdentity,
  );
  const skipLeadingMarks = input.skipLeadingMarks ?? 0;
  if (laneCount === 1 || input.dabs.length % laneCount !== 0) {
    return Object.freeze({
      applied: false,
      reason: "mark-dab-mismatch",
      marks: input.marks,
    });
  }
  if (
    !Number.isSafeInteger(skipLeadingMarks)
    || skipLeadingMarks < 0
    || skipLeadingMarks >= input.marks.length
    || skipLeadingMarks % laneCount !== 0
  ) {
    return Object.freeze({
      applied: false,
      reason: "mark-dab-mismatch",
      marks: input.marks,
    });
  }
  const firstColor = input.marks[0]!.color;
  const markCount = input.marks.length;
  for (let index = 0; index < markCount; index += 1) {
    const mark = input.marks[index]!;
    if (mark.color !== firstColor || !validPair(input.dabs[index]!, mark)) {
      return Object.freeze({
        applied: false,
        reason: "invalid-geometry",
        marks: input.marks,
      });
    }
  }

  const emitComposableGroups = isStudioDryMediaUnionComposableProgramPin(
    input.dynamics.dryMediaUnionProgram,
  );
  const polygons: Array<readonly number[]> = [];
  const composableGroups: Array<{
    stationIndex: number;
    polygons: Array<readonly number[]>;
  }> = [];
  let currentComposableGroup: {
    stationIndex: number;
    polygons: Array<readonly number[]>;
  } | null = null;
  const appendComposablePolygon = (
    stationIndex: number,
    polygon: readonly number[],
  ): void => {
    if (emitComposableGroups) {
      if (!currentComposableGroup || currentComposableGroup.stationIndex !== stationIndex) {
        if (currentComposableGroup) {
          Object.freeze(currentComposableGroup.polygons);
          Object.freeze(currentComposableGroup);
        }
        currentComposableGroup = { stationIndex, polygons: [] };
        composableGroups.push(currentComposableGroup);
      }
      currentComposableGroup.polygons.push(polygon);
    }
    polygons.push(polygon);
  };
  // Legacy-replay byte authority: the negative-grain policy is keyed by the kernel-tip material
  // id — the runtime brushId for every persisted core dry-media stroke — never by the resolved
  // anisotropic preset. `dryMediaPresetId` folds oil-pastel onto the "pastel" row and would
  // silently change the paper-tooth slit bytes of every stored oil-pastel stroke.
  const grainMaterialId = resolveStudioDryMediaKernelTipMaterial(
    input.materialIdentity,
    input.dynamics,
  );
  if (grainMaterialId === null) {
    // Unreachable behind the ownership gate above; fail closed instead of substituting a policy.
    return Object.freeze({
      applied: false,
      reason: "ineligible-material",
      marks: input.marks,
    });
  }
  const grainPolicy = DRY_MEDIA_NEGATIVE_GRAIN_POLICY[grainMaterialId];
  const grainSeed = Math.trunc(finite(input.dynamics.seed, 0)) >>> 0;
  const startCenter: MutableFiberCenter = { x: 0, y: 0, halfWidth: 0 };
  for (
    let index = skipLeadingMarks;
    index < input.dabs.length;
    index += 1
  ) {
    const dab = input.dabs[index]!;
    const mark = input.marks[index]!;
    const travel = Math.max(0, finite(dab.distanceFromPrevious, 0));
    const frame = dab.segmentStartFrame;
    const endHalfWidth = coverageHalfWidth(mark);
    // The anisotropic bridge expands one source station into several physical lanes and assigns
    // each lane an independent sampling index. Those expanded indices are texture identities,
    // not causal station identities: every initial lane belongs to source station zero.
    const stationIndex = frame ? frame.index + 1 : 0;
    if (travel > EPSILON) {
      if (!validFrame(frame)) {
        return Object.freeze({
          applied: false,
          reason: "invalid-geometry",
          marks: input.marks,
        });
      }
      if (!writeActualPreviousFiberCenter(
        startCenter,
        input.dabs,
        input.marks,
        index,
        laneCount,
        frame,
      )) {
        writePreviousFiberCenter(startCenter, dab, mark, endHalfWidth, frame);
      }
      const segment = segmentPolygon(
        startCenter.x,
        startCenter.y,
        mark.x,
        mark.y,
        startCenter.halfWidth,
        endHalfWidth,
      );
      if (!segment) {
        return Object.freeze({
          applied: false,
          reason: "invalid-geometry",
          marks: input.marks,
        });
      }
      appendComposablePolygon(stationIndex, segment);
      const grain = negativeGrainSlitPolygon(
        startCenter.x,
        startCenter.y,
        mark.x,
        mark.y,
        startCenter.halfWidth,
        endHalfWidth,
        grainSeed,
        // The carrier may receive an arbitrary causal suffix during live drawing. Local array
        // indices restart at zero for that suffix, while the segment frame retains the immutable
        // source-dab index. Seed paper tooth from that causal identity so chunking a stroke does
        // not move, add or remove grain pores compared with the pointer-up full replay.
        frame.index + 1,
        index % laneCount,
        grainPolicy,
      );
      if (grain) appendComposablePolygon(stationIndex, grain);
    } else {
      appendComposablePolygon(stationIndex, ellipsePolygon(
        mark.x,
        mark.y,
        Math.max(
          0.25,
          Math.min(mark.radiusX * 0.28, endHalfWidth * 1.8),
        ),
        endHalfWidth,
        mark.angleRadians,
      ));
    }

    // Only immutable document endpoints receive caps. A moving live suffix never leaves a
    // temporary circular stamp behind, while retained/SVG endpoints stay softly rounded.
    if (dab.progress >= 1 - EPSILON) {
      appendComposablePolygon(stationIndex, ellipsePolygon(
        mark.x,
        mark.y,
        Math.max(
          0.25,
          Math.min(mark.radiusX * 0.24, endHalfWidth * 1.65),
        ),
        endHalfWidth,
        mark.angleRadians,
      ));
    }
  }
  const bounds = polygonBounds(polygons);
  if (!bounds) {
    return Object.freeze({
      applied: false,
      reason: "invalid-geometry",
      marks: input.marks,
    });
  }
  const lastComposableGroup = composableGroups[composableGroups.length - 1];
  if (lastComposableGroup) {
    Object.freeze(lastComposableGroup.polygons);
    Object.freeze(lastComposableGroup);
  }
  return Object.freeze({
    applied: true,
    marks: Object.freeze([
      Object.freeze({
        ...bounds,
        angleRadians: 0,
        // The DrawEl/stroke opacity is applied exactly once by the coverage compositor.
        alpha: 1,
        color: firstColor,
        ribbon: Object.freeze({
          kind: "dry-media-union-ribbon-polygon",
          version: STUDIO_DRY_MEDIA_UNION_RIBBON_CARRIER_VERSION,
          role: "stroke-union",
          polygons: Object.freeze(polygons),
          ...(emitComposableGroups
            ? {
                compositing: Object.freeze({
                  kind: "causal-group-alpha-max" as const,
                  version: STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_VERSION,
                  programDigest: STUDIO_DRY_MEDIA_UNION_COMPOSABLE_PROGRAM_DIGEST,
                  groups: Object.freeze(composableGroups),
                }),
              }
            : {}),
        }),
      }),
    ]),
  });
}
