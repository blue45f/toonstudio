/**
 * Shared types, constants, pure validation helpers, and default surface factory for the bounded
 * stroke-local dynamic brush coverage renderer.
 */

import type {
  NormalizedStudioBrushDynamicsSettings,
  StudioDynamicBrushDab,
} from "../studio-brush-dynamics";
import type {
  StudioDynamicBrushAcceptedPrefixReceipt,
  StudioDynamicBrushRenderStampGrid,
} from "../studio-brush-render-budget";
import {
  STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
  type StudioBrushSoftFalloffStampTone,
} from "../studio-brush-soft-falloff-stamp";
import { studioBrushTextureAlphaMapIsValid } from "../studio-brush-textured-stamp";
import type {
  NormalizedStudioBrushTipSettings,
  StudioBrushTipAlphaMap,
} from "../studio-brush-tip-stamp";
import type { StudioDynamicBrushMaterialIdentity } from "../studio-dry-media-dynamic-bridge";
import type { StudioDryMediaUnionRibbonPolygon } from "../studio-dry-media-union-ribbon-carrier";
import type {
  StudioPaperGranulationSettings,
  StudioPaperSurfaceSettings,
} from "../studio-paper-granulation-runtime";
import type { StudioPaperMediumV1 } from "../studio-paper-media-profile";
import type { StudioPaperSubstrateModel } from "../studio-paper-substrate-model";
import type { StudioPhysicalMediaProgramPin } from "../studio-physical-media-texture-bridge";
import type { StudioCompetitorSpecialtyRibbonPolygon } from "../../workspace/competitor-specialty-ribbon-carrier";
import type { StudioFlatNibRibbonPolygon } from "../../workspace/flat-nib-ribbon-carrier";
import type { StudioPaintRollerRibbonPolygon } from "../../workspace/paint-roller-ribbon-carrier";
import type { StudioProfessionalShelfRibbonPolygon } from "../../workspace/professional-shelf-ribbon-carrier";

export const STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE = 256;
export const STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS = 2;
/**
 * Live and committed passes intentionally share the same surface policy. A lower live resolution
 * produced a visible sharpness/texture pop at pointer-up on Retina and zoomed canvases. Live work
 * remains bounded by its upstream draft mark ceiling; causal-v3 committed continuation can exceed
 * the historical 65k ceiling and switches to the one-surface streaming compositor below.
 */
export const STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET = 64 * 1024 * 1024;
export const STUDIO_DYNAMIC_COVERAGE_COMMITTED_BYTE_BUDGET =
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET;
export const STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET = 262_144;
export const STUDIO_DYNAMIC_COVERAGE_COMMITTED_TILE_MARK_REFERENCE_BUDGET =
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET;
/**
 * Temporary exact Canvas/SVG R8 bridge bakes paper into one Float32 tip map per retained dab.
 * Bound that retained plan memory before allocating any per-dab maps; the future native GPU/SVG
 * sampler can replace this bridge without changing persisted source identity.
 */
export const STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET =
  16 * 1_024 * 1_024;

export const COVERAGE_TAU = Math.PI * 2;
export const ANALYTIC_FALLOFF_EXPONENT_MIN = 0.125;
export const ANALYTIC_FALLOFF_EXPONENT_MAX = 8;

export interface StudioDynamicBrushCoverageMark {
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  /** Dab opacity × flow × tip alpha × grain. Element/stroke opacity is deliberately absent. */
  readonly alpha: number;
  readonly color: string;
  /**
   * Connected hard flat/chisel carrier. It is mutually exclusive with texture/falloff and carries
   * the exact polygon shared by live, retained Canvas and SVG export.
   */
  readonly ribbon?:
    | StudioFlatNibRibbonPolygon
    | StudioPaintRollerRibbonPolygon
    | StudioDryMediaUnionRibbonPolygon
    | StudioProfessionalShelfRibbonPolygon
    | StudioCompetitorSpecialtyRibbonPolygon;
  /**
   * Full alpha-map stamp rendered by one affine `drawImage`. The immutable map is shared by every
   * dab; deterministic world/stroke grain is footprint-integrated into `alpha` so Canvas and SVG
   * share the same pulse-resistant material response.
   */
  readonly texture?: Readonly<{
    readonly kind: "alpha-map";
    readonly alphaMap: StudioBrushTipAlphaMap;
  }>;
  /**
   * Procedural soft tips remain one analytic mark instead of expanding into a grid of small
   * circles. Absence means the historical solid-ellipse/custom-alpha mark.
   */
  readonly falloff?: Readonly<{
    readonly kind: "analytic-radial";
    /** Alpha at normalized radius r is `(1 - r) ^ exponent`. */
    readonly exponent: number;
    /**
     * Versioned mask tone. Present only on marks planned from dynamics carrying the explicit
     * `softFalloffLinearProgram` pin: the ramp above is re-encoded through
     * `linearizeStudioBrushSoftFalloffCoverageAlpha` so overlapping skirts accumulate like linear
     * light. Absence keeps the historical sRGB ramp byte-identically.
     */
    readonly tone?: StudioBrushSoftFalloffStampTone;
  }>;
}

export interface StudioDynamicBrushCoverageBudgetContract {
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly materialMarkMultiplier: number;
  readonly specialistCarrier:
    | "competitor-specialty-ribbon"
    | "paint-roller-ribbon"
    | "professional-shelf-ribbon"
    | null;
}

/**
 * A variation can retain the causal-v3 continuation boundaries instead of flattening every dab
 * into one second, million-entry array at pointer-up. Consumers iterate the immutable segments in
 * order, and accepted-prefix truncation only slices the one boundary segment.
 */
export interface StudioDynamicBrushSegmentedDabVariation {
  readonly kind: "studio-dynamic-brush-segmented-dab-variation";
  readonly segments: readonly (readonly StudioDynamicBrushDab[])[];
}

export type StudioDynamicBrushDabVariation =
  | readonly StudioDynamicBrushDab[]
  | StudioDynamicBrushSegmentedDabVariation;

export interface StudioDynamicBrushR8TextureAlphaMapReceipt {
  readonly policy: "r8-texture-alpha-map-bytes-v1";
  /** Identity-deduplicated maps actually retained by the returned marks. */
  readonly uniqueAlphaMapCount: number;
  readonly alphaMapBytes: number;
  readonly alphaMapByteBudget: number;
}

export interface StudioDynamicBrushCoverageMarkPlanInput {
  readonly dabVariations: readonly StudioDynamicBrushDabVariation[];
  /**
   * Explicit persisted/runtime material identity. A mapped dry medium is lowered through the
   * anisotropic bridge; an unsupported identity keeps its authored tip renderer unchanged.
   */
  readonly materialIdentity?: StudioDynamicBrushMaterialIdentity;
  /**
   * Optional full-stroke origins for suffix-only planning. Without this, each variation's first
   * supplied dab is the origin, which is correct for full plans but would shift stroke-fixed grain
   * when an incremental caller supplies only newly appended dabs.
   */
  readonly strokeOrigins?: readonly Readonly<{ x: number; y: number }>[];
  readonly dynamics: NormalizedStudioBrushDynamicsSettings;
  readonly dynamicSeed: number;
  readonly stroke: string;
  readonly stampGrid: StudioDynamicBrushRenderStampGrid;
  /** Same live/committed mark ceiling used to plan the dab count and stamp grid. */
  readonly markBudget: number;
  /**
   * Optional remaining stroke-wide R8 allocation. Full retained/export plans omit it and receive
   * the global 16 MiB allowance; incremental live callers pass the unspent suffix budget.
   */
  readonly r8AlphaMapByteBudget?: number;
  /**
   * Core dry-media live suffixes may prepend complete causal source dabs solely to recover the
   * exact previous fibre centres. The bridge and carrier consume that context but omit its
   * polygons from the returned marks. Full retained/export plans leave this at zero.
   */
  readonly dryMediaUnionLeadingSourceDabsToSkip?: number;
  /** 지우개 획. 질감 반전이 켜져 있으면 패턴을 뒤집는다. */
  readonly erasing?: boolean;
  /**
   * 종이 결 침착. 브러시 반응(`studio-paper-brush-response`)만 넘기면 문서가 깔아 둔 종이는
   * 렌더러가 직접 조회한다. 생략하면 정확한 항등이라 기존 호출부의 픽셀은 한 비트도 바뀌지
   * 않는다 — 배선은 호출부마다 독립적으로 켤 수 있다.
   */
  readonly paper?: Readonly<{
    readonly response: StudioPaperGranulationSettings;
    readonly surface?: StudioPaperSurfaceSettings;
    /** 획이 태어날 때 얼린 substrate 세대. 생략 = 레거시 valley-multiply(픽셀 불변). */
    readonly model?: StudioPaperSubstrateModel;
    /** 극성 taxonomy상의 상호작용 매체. `model`이 있을 때만 채워진다. */
    readonly medium?: StudioPaperMediumV1;
  }>;
  readonly physicalMediaProgram?: StudioPhysicalMediaProgramPin;
}

export type StudioDynamicBrushCoverageMarkPlan =
  | {
      readonly ok: true;
      readonly marks: readonly StudioDynamicBrushCoverageMark[];
      /**
       * A causal plan that crossed the global ceiling still succeeds with this immutable complete
       * dab-wave prefix. The receipt makes truncation explicit to live, retained and SVG callers.
       */
      readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
      /**
       * Actual generated R8 alpha-map memory. Incremental callers can sum immutable receipts
       * across suffix plans instead of treating the per-call 16 MiB preflight as a stroke-wide
       * allowance.
       */
      readonly r8TextureAlphaMapReceipt?: StudioDynamicBrushR8TextureAlphaMapReceipt;
    }
  | {
      readonly ok: false;
      readonly reason:
        | "dry-media-bridge"
        | "competitor-specialty-carrier"
        | "invalid-mark"
        | "mark-budget"
        | "professional-shelf-carrier"
        | "r8-grain-unavailable"
        | "r8-grain-memory-budget";
    };

export interface StudioDynamicBrushCoverageAndLegacyMarkPlan {
  readonly coveragePlan: StudioDynamicBrushCoverageMarkPlan;
  /**
   * Complete legacy replay marks for an explicitly legacy deposit pipeline. Causal-v2 never
   * produces an unbounded second plan after a bounded preflight rejection: doing so could both
   * exceed the shared work ceiling and change the accepted live deposit sequence.
   */
  readonly legacyMarks: readonly StudioDynamicBrushCoverageMark[];
}

export type StudioCoverageSurfaceContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export type StudioCoverageSurface = CanvasImageSource & {
  width: number;
  height: number;
  getContext(
    contextId: "2d",
    options?: CanvasRenderingContext2DSettings
  ): StudioCoverageSurfaceContext | null;
};

export type StudioCoverageSurfaceFactory = (
  width: number,
  height: number
) => StudioCoverageSurface | null;

export interface StudioDynamicBrushCoverageDestinationContext {
  globalAlpha: number;
  save(): void;
  restore(): void;
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sourceWidth: number,
    sourceHeight: number,
    destinationX: number,
    destinationY: number,
    destinationWidth: number,
    destinationHeight: number
  ): void;
  /** Konva exposes the native scene context here; ordinary Canvas contexts expose getTransform. */
  _context?: Pick<CanvasRenderingContext2D, "getTransform">;
  getTransform?: () => DOMMatrix;
}

export interface StudioDynamicBrushLegacyDestinationContext
  extends StudioDynamicBrushCoverageDestinationContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradient;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number
  ): void;
  ellipse?(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number
  ): void;
  fill(fillRule?: CanvasFillRule): void;
  fill(path: Path2D, fillRule?: CanvasFillRule): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  imageSmoothingEnabled?: boolean;
  imageSmoothingQuality?: ImageSmoothingQuality;
}

export interface StudioDynamicBrushCoverageRenderOptions {
  readonly activeDraft: boolean;
  readonly opacity: number;
  readonly surfaceFactory?: StudioCoverageSurfaceFactory;
  /** Stable identity for reusing committed coverage tiles across retained redraws. */
  readonly committedCacheKey?: object | string;
  /** Optional brush identifier for 2.5D tactile relief shading on prepared tiles. */
  readonly brushId?: string;
  readonly physicalMediaProgram?: StudioPhysicalMediaProgramPin;
  readonly enablePhysicalMedia?: boolean;
}

export type StudioDynamicBrushCoverageRenderResult =
  | {
      readonly status: "rendered";
      readonly scale: number;
      readonly tileCount: number;
      readonly allocatedBytes: number;
      readonly tileMarkReferences: number;
    }
  | {
      readonly status: "empty";
    }
  | {
      /** The selected coverage surface cannot execute this operation. */
      readonly status: "unavailable";
      readonly reason: "surface-unavailable" | "surface-render-failed";
    }
  | {
      /** The selected coverage renderer rejected this source before destination mutation. */
      readonly status: "rejected";
      readonly reason:
        | "invalid-mark"
        | "planning-failed"
        | "surface-budget"
        | "tile-mark-budget";
    }
  | {
      /**
       * Destination composition started before the browser threw. Replaying legacy marks would
       * double-paint the completed prefix, so callers must not select another renderer for this
       * operation.
       */
      readonly status: "partial";
      readonly reason:
        | "destination-composite-failed"
        | "surface-render-failed";
    };

export interface TileBin {
  readonly tileX: number;
  readonly tileY: number;
  /**
   * Active/small committed plans use append-friendly arrays. Large committed plans use compact
   * Uint32 storage so the one-million-dab V3 ceiling cannot expand into millions of boxed JS
   * number references.
   */
  readonly markIndexes: readonly number[] | Uint32Array;
}

export interface MutableTileBin {
  readonly tileX: number;
  readonly tileY: number;
  readonly markIndexes: number[];
}

export interface TilePlan {
  readonly bins: readonly TileBin[];
  readonly scale: number;
  readonly allocatedBytes: number;
  readonly tileMarkReferences: number;
}

export interface PreparedTile extends TileBin {
  readonly surface: StudioCoverageSurface;
}

export type StudioDynamicCoverageCommittedCacheKey = object | string;

export type TilePostProcessOptions = {
  readonly brushId?: string;
  readonly physicalMediaProgram?: StudioPhysicalMediaProgramPin;
  readonly enablePhysicalMedia?: boolean;
};

export function clampAlpha(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

export function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function ribbonIsValid(
  ribbon: NonNullable<StudioDynamicBrushCoverageMark["ribbon"]>,
): boolean {
  const kind = ribbon.kind;
  if (
    kind !== "flat-nib-ribbon-polygon" && kind !== "paint-roller-ribbon-polygon"
    && kind !== "dry-media-union-ribbon-polygon" && kind !== "professional-shelf-ribbon-polygon"
    && kind !== "competitor-specialty-ribbon-polygon"
  ) return false;
  const polygons = ribbon.polygons;
  if (polygons.length === 0) return false;
  for (let p = 0; p < polygons.length; p += 1) {
    const pts = polygons[p]!;
    if (pts.length < 6 || pts.length % 2 !== 0) return false;
    for (let i = 0; i < pts.length; i += 1) {
      if (!Number.isFinite(pts[i])) return false;
    }
  }
  if (kind !== "competitor-specialty-ribbon-polygon" || ribbon.contourStyles === undefined) return true;
  const styles = ribbon.contourStyles;
  if (styles.length !== polygons.length) return false;
  for (let i = 0; i < styles.length; i += 1) {
    const s = styles[i]!;
    if (
      (s.role !== "body" && s.role !== "highlight" && s.role !== "shadow")
      || typeof s.color !== "string" || s.color.length === 0
      || !Number.isFinite(s.alphaMultiplier) || s.alphaMultiplier <= 0 || s.alphaMultiplier > 1
    ) return false;
  }
  return true;
}

export function markIsValid(mark: StudioDynamicBrushCoverageMark): boolean {
  if (
    !Number.isFinite(mark.x) || !Number.isFinite(mark.y)
    || !finitePositive(mark.radiusX) || !finitePositive(mark.radiusY)
    || !Number.isFinite(mark.angleRadians) || !Number.isFinite(mark.alpha)
    || typeof mark.color !== "string" || mark.color.length === 0
  ) return false;
  if (mark.ribbon !== undefined && !ribbonIsValid(mark.ribbon)) return false;
  if (mark.texture !== undefined && (mark.texture.kind !== "alpha-map" || !studioBrushTextureAlphaMapIsValid(mark.texture.alphaMap))) return false;
  if ((mark.texture && mark.falloff) || (mark.ribbon && (mark.texture || mark.falloff))) return false;
  if (mark.falloff === undefined) return true;
  return mark.falloff.kind === "analytic-radial"
    && finitePositive(mark.falloff.exponent)
    && mark.falloff.exponent >= ANALYTIC_FALLOFF_EXPONENT_MIN
    && mark.falloff.exponent <= ANALYTIC_FALLOFF_EXPONENT_MAX
    && (mark.falloff.tone === undefined || mark.falloff.tone === STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE);
}

export function markSubObjectIsImmutable(mark: StudioDynamicBrushCoverageMark): boolean {
  if (!Object.isFrozen(mark) || mark.texture) return false; // alphaMap.alphas는 가변 TypedArray.
  if (mark.falloff && !Object.isFrozen(mark.falloff)) return false;
  if (mark.ribbon) {
    if (!Object.isFrozen(mark.ribbon) || !Object.isFrozen(mark.ribbon.polygons)) return false;
    for (let p = 0; p < mark.ribbon.polygons.length; p += 1) {
      const pts = mark.ribbon.polygons[p]!;
      if (!Array.isArray(pts) || !Object.isFrozen(pts)) return false;
    }
  }
  return true;
}

export function proceduralSoftTipFalloffExponent(
  tip: NormalizedStudioBrushTipSettings,
): number {
  // Mirrors the renderer-neutral procedural soft-tip contract in studio-brush-tip-stamp.
  return 1.4 + tip.softness * 2.2;
}

function isStudioDynamicBrushSegmentedDabVariation(
  variation: StudioDynamicBrushDabVariation,
): variation is StudioDynamicBrushSegmentedDabVariation {
  return !Array.isArray(variation);
}

export function studioDynamicBrushDabVariationCount(
  variation: StudioDynamicBrushDabVariation,
): number {
  if (!isStudioDynamicBrushSegmentedDabVariation(variation)) {
    return variation.length;
  }
  return variation.segments.reduce(
    (count, segment) => count + segment.length,
    0,
  );
}

export function studioDynamicBrushDabVariationFirst(
  variation: StudioDynamicBrushDabVariation,
): StudioDynamicBrushDab | undefined {
  if (!isStudioDynamicBrushSegmentedDabVariation(variation)) {
    return variation[0];
  }
  for (const segment of variation.segments) {
    if (segment[0]) return segment[0];
  }
  return undefined;
}

export function studioDynamicBrushDabSegments(
  variation: StudioDynamicBrushDabVariation,
): readonly (readonly StudioDynamicBrushDab[])[] {
  return isStudioDynamicBrushSegmentedDabVariation(variation)
    ? variation.segments
    : [variation];
}

export function studioDynamicBrushDabVariationPrefix(
  variation: StudioDynamicBrushDabVariation,
  maximumDabs: number,
): StudioDynamicBrushDabVariation {
  const boundedMaximum = Math.max(0, Math.floor(maximumDabs));
  if (!isStudioDynamicBrushSegmentedDabVariation(variation)) {
    return variation.slice(0, boundedMaximum);
  }
  const acceptedSegments: Array<readonly StudioDynamicBrushDab[]> = [];
  let remaining = boundedMaximum;
  for (const segment of variation.segments) {
    if (remaining <= 0) break;
    if (segment.length <= remaining) {
      acceptedSegments.push(segment);
      remaining -= segment.length;
      continue;
    }
    acceptedSegments.push(segment.slice(0, remaining));
    remaining = 0;
  }
  return {
    kind: "studio-dynamic-brush-segmented-dab-variation",
    segments: acceptedSegments,
  };
}

export function defaultSurfaceFactory(
  width: number,
  height: number,
): StudioCoverageSurface | null {
  try {
    if (typeof globalThis.OffscreenCanvas === "function") {
      const surface = new globalThis.OffscreenCanvas(width, height);
      if (surface.getContext("2d")) return surface as StudioCoverageSurface;
    }
    if (typeof globalThis.document !== "undefined") {
      const surface = globalThis.document.createElement("canvas");
      surface.width = width;
      surface.height = height;
      return surface as StudioCoverageSurface;
    }
  } catch {
    return null;
  }
  return null;
}
