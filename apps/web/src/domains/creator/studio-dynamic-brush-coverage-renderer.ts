/**
 * Bounded stroke-local coverage renderer for versioned dynamic brushes.
 *
 * Dynamic dabs are flattened into deterministic ellipse, analytic-falloff or full alpha-texture
 * primitives. The coverage pass bins those marks into world-aligned tiles, renders every tile
 * completely off destination, then applies element opacity once while compositing the tiles. This
 * avoids both historical per-dab opacity darkening and a canvas-sized offscreen allocation.
 */

import {
  STUDIO_BRUSH_GOLDEN_RATIO_RECIPROCAL,
  STUDIO_BRUSH_R2_ALPHA_X,
  STUDIO_BRUSH_R2_ALPHA_Y,
  resolveStudioBrushR2BlueNoiseOriginInto,
  studioBrushTipUsesAnalyticSoftFalloff,
  studioDynamicBrushUsesFullTextureAuthority,
} from "./brush/studio-brush-antigrid-parity";
import {
  STUDIO_DRY_MEDIA_KERNEL_PROGRAM_VERSION,
  isStudioDynamicBrushCausalDepositPipeline,
  isStudioSoftFalloffLinearAccumulationProgramPin,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./brush/studio-brush-dynamics";
import {
  createStudioBrushFootprintGrainKernel,
  evaluateStudioBrushFootprintGrainKernel,
  evaluateStudioBrushPointGrainAtAnchor,
  resolveStudioBrushGrainKernelDabAnchorInto,
  retargetStudioBrushFootprintGrainKernel,
} from "./brush/studio-brush-footprint-grain-kernel";
import { resolveStudioBrushGrainTileTexels } from "./brush/studio-brush-grain-tile";
import { deferStudioBrushGrainTileAlphaMap } from "./brush/studio-brush-grain-tile-composition";
import {
  resolveNormalizedStudioBrushDabColor,
  studioBrushNormalizedColorDynamicsIsActive,
} from "./brush/studio-brush-material-dynamics";
import {
  composeStudioBrushR8TipPaperAlphaMap,
  resetStudioBrushR8GrainRegistry,
  resolveStudioBrushR8GrainSampler,
} from "./brush/studio-brush-r8-grain-runtime";
import {
  planStudioDynamicBrushRenderBudget,
  type StudioDynamicBrushAcceptedPrefixReceipt,
  type StudioDynamicBrushRenderStampGrid,
} from "./brush/studio-brush-render-budget";
import {
  clearStudioBrushSoftFalloffStampCache,
  prepareStudioBrushSoftFalloffTintedStampSurface,
  STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS,
  STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION,
  type StudioBrushSoftFalloffStampTone,
} from "./brush/studio-brush-soft-falloff-stamp";
import {
  acquireStudioBrushTextureStampSurface,
  clearStudioBrushTextureStampCache,
  parseStudioBrushTextureStampColor,
  studioBrushTextureAlphaMapIsValid,
  type StudioBrushTextureStampSurfaceFactory,
} from "./brush/studio-brush-textured-stamp";
import { createStudioBrushDabGrainResolver } from "./brush/studio-brush-texture-pen-depth";
import {
  composeNormalizedStudioBrushTipLayerDab,
  composeStudioBrushDualTipAlphaMap,
  studioBrushDualBrushIsActive,
  studioBrushDualTipUsesSolidEllipse,
  type StudioBrushComposableDab,
} from "./brush/studio-brush-tip-composition";
import { flipStudioBrushTipAlphaMap } from "./brush/studio-brush-tip-flip";
import {
  buildStudioBrushTipAlphaMap,
  resolveStudioBrushTipStampPackedUnitSamples,
  studioBrushTipUsesSolidEllipse,
  type NormalizedStudioBrushTipSettings,
  type StudioBrushTipAlphaMap,
} from "./brush/studio-brush-tip-stamp";
import {
  bridgeStudioDynamicDabVariationToDryMediaV1,
  createStudioDryMediaMutableDabScratch,
  streamStudioDryMediaVariationDabsV1,
  studioDryMediaDynamicBridgeMarkMultiplier,
  type StudioDynamicBrushMaterialIdentity,
} from "./brush/studio-dry-media-dynamic-bridge";
import {
  linearizeStudioDryMediaKernelDepositionAlpha,
  resolveStudioDryMediaKernelTipAlphaMap,
  studioDryMediaKernelDabPathOwnsMaterial,
  studioDryMediaKernelStrokeToothMultiplierAt,
} from "./brush/studio-dry-media-kernel-tip";
import {
  planStudioDryMediaUnionRibbonCarrier,
  studioDryMediaUnionRibbonCarrierOwnsMaterial,
  type StudioDryMediaUnionRibbonPolygon,
} from "./brush/studio-dry-media-union-ribbon-carrier";
import {
  acquireStudioPaperGranulationTile,
  createStudioPaperContactToothDabKernel,
  prepareStudioPaperContactToothDabKernel,
  resolveStudioDocumentPaperSurface,
  resolveStudioPaperGranulationAlphaMultiplierAt,
  sampleStudioPaperContactToothDabKernelAt,
  studioPaperGranulationIsActive,
  type StudioPaperGranulationSettings,
  type StudioPaperGranulationTile,
  type StudioPaperSurfaceSettings,
} from "./brush/studio-paper-granulation-runtime";
import {
  STUDIO_PAPER_SUBSTRATE_FALLBACK_PRESSURE,
  studioPaperReachesStrokeEnd,
  studioPaperUsesContactTooth,
  type StudioPaperSubstrateModel,
} from "./brush/studio-paper-substrate-model";
import {
  composeStudioPaperTipAlphaMap,
  STUDIO_PAPER_TIP_COMPOSITION_BYTE_BUDGET,
} from "./brush/studio-paper-tip-composition";
import { deferStudioPaperTipAlphaMap } from "./brush/studio-paper-tip-map";
import {
  planStudioCompetitorSpecialtyRibbonCarrier,
  studioCompetitorSpecialtyRibbonCarrierOwnsMaterial,
  studioCompetitorSpecialtyRibbonCarrierWorkMultiplier,
  type StudioCompetitorSpecialtyRibbonPolygon,
} from "./workspace/competitor-specialty-ribbon-carrier";
import {
  planStudioFlatNibRibbonCarrier,
  studioFlatNibRibbonCarrierOwnsMaterial,
  type StudioFlatNibRibbonPolygon,
} from "./workspace/flat-nib-ribbon-carrier";
import {
  planStudioPaintRollerRibbonCarrier,
  studioPaintRollerRibbonCarrierOwnsMaterial,
  type StudioPaintRollerRibbonPolygon,
} from "./workspace/paint-roller-ribbon-carrier";
import {
  planStudioProfessionalShelfRibbonCarrier,
  studioProfessionalShelfRibbonCarrierOwnsMaterial,
  studioProfessionalShelfRibbonCarrierWorkMultiplier,
  type StudioProfessionalShelfRibbonPolygon,
} from "./workspace/professional-shelf-ribbon-carrier";
import {
  planStudioSplatterOriginAnchorDab,
  studioSplatterOriginAnchorMarkCount,
} from "./workspace/splatter-origin-anchor";

import type { StudioPaperMediumV1 } from "./brush/studio-paper-media-profile";
import type { StudioPhysicalMediaProgramPin } from "./brush/studio-physical-media-texture-bridge";
import { applyStudioTactileReliefToImageData, getStudioTactileReliefMode, resolveStudioTactileReliefProfileForBrush, type StudioTactileReliefMode } from "./brush/studio-tactile-physical-relief-runtime";
import { resolveCommittedCoverageReliefMode, runtimeCommittedCoverageCacheByteBudget } from "./brush/studio-dynamic-coverage-cache-policy";
import {
  drawOrientedStampSurface,
  drawTransformedArcEllipseFallback,
  type DirectTransformContextLike,
} from "./brush/studio-dynamic-brush-stamp-draw";
import {
  applyVividWatercolorEdgeToImageData,
  getPhysicalMediaBridgeRuntime,
  isPhysicalMediaBridgePin,
  preloadPhysicalMediaBridgeRuntime,
  resolveRecommendedEnhancementsForBrushId,
} from "./brush/studio-watercolor-and-bristle-enhancements";
import { acquireTileCanvas, releaseTileCanvas, trimTileCanvasPool } from "./brush/studio-dynamic-brush-tile-pool";

export {
  resolveStudioDynamicCoverageCommittedCacheByteBudget,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET,
  type StudioDynamicCoverageCommittedCacheDeviceProfile,
} from "./brush/studio-dynamic-coverage-cache-policy";

export const STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE = 256;

/**
 * 커널 팁 가시성 상수 — 커널 텍스처가 서브픽셀 반경에서도 알파를 남기는 최소 스탬프 크기.
 * dab 크기만의 순수 함수로 적용된다(위 주석).
 */
const STUDIO_KERNEL_TIP_MIN_VISIBLE_SIZE = 2.2;
/**
 * 커널 팁 마크의 최소 가시 알파 — 선형화 침착 × stroke tooth 조합이 단일 dab(탭)에서
 * 0.03 수준으로 내려가 저장 문서에서 획이 사라지는 것을 막는다(ADR 0010).
 */
const STUDIO_KERNEL_TIP_MIN_VISIBLE_ALPHA = 0.12;
/**
 * 하한 전액이 유지되는 획 시작 램프 길이(arc px). 탭과 빠른 짧은 터치는 이 안에서 끝나므로
 * ADR 0010의 "저장 문서에서 획이 사라지지 않는다"가 그대로 성립하고, 이 너머의 완전 pore는
 * 하한이 tooth 배율로 줄어 종이로 읽힌다(위 상수의 사용처 주석 참조).
 */
const STUDIO_KERNEL_TIP_TAP_FLOOR_REACH_PX = 8;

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
 * Returns the command-count contract used by every live, retained and SVG budget caller.
 *
 * Professional shelf ribbons intentionally replace legacy decorative tip layers with one
 * connected multi-contour command per canonical dab. The command budget still charges every
 * physical contour, so a long fan brush cannot hide ten lanes behind one nominal fill. Keeping
 * both adjustments in the shared coverage authority prevents live input from accepting a
 * different prefix than commit/export.
 */
export function resolveStudioDynamicBrushCoverageBudgetContract(
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
  dynamics: NormalizedStudioBrushDynamicsSettings,
): StudioDynamicBrushCoverageBudgetContract {
  const competitorSpecialtyRibbon =
    studioCompetitorSpecialtyRibbonCarrierOwnsMaterial(
      materialIdentity,
      dynamics,
    );
  const professionalShelfRibbon =
    studioProfessionalShelfRibbonCarrierOwnsMaterial(
      materialIdentity,
      dynamics,
    );
  const paintRollerRibbon = studioPaintRollerRibbonCarrierOwnsMaterial(
    materialIdentity,
    dynamics,
  );
  const professionalContourWork =
    studioProfessionalShelfRibbonCarrierWorkMultiplier(
      materialIdentity,
      dynamics,
    );
  const competitorContourWork =
    studioCompetitorSpecialtyRibbonCarrierWorkMultiplier(
      materialIdentity,
      dynamics,
    );
  const settings = (
    professionalShelfRibbon
    || competitorSpecialtyRibbon
  ) && dynamics.tipLayers.length > 0
    ? Object.freeze({
        ...dynamics,
        tipLayers: Object.freeze([]),
      })
    : dynamics;
  return Object.freeze({
    settings,
    materialMarkMultiplier:
      competitorSpecialtyRibbon
        ? competitorContourWork
        : professionalShelfRibbon
        ? professionalContourWork
        : paintRollerRibbon
          ? 1
        : studioDryMediaDynamicBridgeMarkMultiplier(materialIdentity),
    specialistCarrier: competitorSpecialtyRibbon
      ? "competitor-specialty-ribbon"
      : professionalShelfRibbon
        ? "professional-shelf-ribbon"
        : paintRollerRibbon
        ? "paint-roller-ribbon"
        : null,
  });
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

function isStudioDynamicBrushSegmentedDabVariation(
  variation: StudioDynamicBrushDabVariation,
): variation is StudioDynamicBrushSegmentedDabVariation {
  return !Array.isArray(variation);
}

function studioDynamicBrushDabVariationCount(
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

function studioDynamicBrushDabVariationFirst(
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

function studioDynamicBrushDabSegments(
  variation: StudioDynamicBrushDabVariation,
): readonly (readonly StudioDynamicBrushDab[])[] {
  return isStudioDynamicBrushSegmentedDabVariation(variation)
    ? variation.segments
    : [variation];
}

function studioDynamicBrushDabVariationPrefix(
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

interface TileBin {
  readonly tileX: number;
  readonly tileY: number;
  /**
   * Active/small committed plans use append-friendly arrays. Large committed plans use compact
   * Uint32 storage so the one-million-dab V3 ceiling cannot expand into millions of boxed JS
   * number references.
   */
  readonly markIndexes: readonly number[] | Uint32Array;
}

interface MutableTileBin {
  readonly tileX: number;
  readonly tileY: number;
  readonly markIndexes: number[];
}

interface TilePlan {
  readonly bins: readonly TileBin[];
  readonly scale: number;
  readonly allocatedBytes: number;
  readonly tileMarkReferences: number;
}

interface PreparedTile extends TileBin {
  readonly surface: StudioCoverageSurface;
}

type StudioDynamicCoverageCommittedCacheKey = object | string;

interface CommittedCoverageCacheEntry {
  readonly key: StudioDynamicCoverageCommittedCacheKey;
  readonly marks: readonly StudioDynamicBrushCoverageMark[];
  readonly scale: number;
  readonly tactileReliefMode: StudioTactileReliefMode;
  readonly plan: TilePlan;
  readonly prepared: readonly PreparedTile[];
  verifiedMarks: WeakSet<readonly StudioDynamicBrushCoverageMark[]> | null;
}

const TAU = Math.PI * 2;
const ANALYTIC_FALLOFF_EXPONENT_MIN = 0.125;
const ANALYTIC_FALLOFF_EXPONENT_MAX = 8;
const committedCoverageCache = new Map<
  StudioDynamicCoverageCommittedCacheKey,
  Map<number, CommittedCoverageCacheEntry>
>();
/** Insertion-ordered O(1) LRU index across all committed coverage entries for multi-hour sessions. */
const committedCoverageLru = new Map<CommittedCoverageCacheEntry, true>();
let committedCoverageCacheBytes = 0;


function clampAlpha(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function ribbonIsValid(ribbon: NonNullable<StudioDynamicBrushCoverageMark["ribbon"]>): boolean {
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

function markIsValid(mark: StudioDynamicBrushCoverageMark): boolean {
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

function proceduralSoftTipFalloffExponent(
  tip: NormalizedStudioBrushTipSettings
): number {
  // Mirrors the renderer-neutral procedural soft-tip contract in studio-brush-tip-stamp.
  return 1.4 + tip.softness * 2.2;
}

/** Path2D memo for frozen carrier ribbons, keyed by ribbon identity (see the paint path below). */
const RIBBON_PATH_CACHE = new WeakMap<object, Path2D>();
const ALPHA_MAP_MARK_TEXTURE_CACHE = new WeakMap<
  StudioBrushTipAlphaMap,
  Readonly<{ readonly kind: "alpha-map"; readonly alphaMap: StudioBrushTipAlphaMap }>
>();
function cachedAlphaMapMarkTexture(
  alphaMap: StudioBrushTipAlphaMap,
): Readonly<{ readonly kind: "alpha-map"; readonly alphaMap: StudioBrushTipAlphaMap }> {
  let wrapper = ALPHA_MAP_MARK_TEXTURE_CACHE.get(alphaMap);
  if (!wrapper) {
    wrapper = { kind: "alpha-map", alphaMap };
    ALPHA_MAP_MARK_TEXTURE_CACHE.set(alphaMap, wrapper);
  }
  return wrapper;
}

/**
 * Shared mark compositor for live, bounded committed and direct legacy paths. Keeping procedural
 * falloff here prevents pointer-up/replay from changing the airbrush footprint.
 */
const TILE_BASE_TRANSFORM_SCRATCH = new Float64Array(6);

export function renderStudioDynamicBrushCoverageMark(
  context: StudioDynamicBrushLegacyDestinationContext,
  mark: StudioDynamicBrushCoverageMark,
  alphaMultiplier = 1,
  textureSurfaceFactory: StudioBrushTextureStampSurfaceFactory =
    defaultSurfaceFactory,
  tileBaseTransform: Float64Array | null = null,
): boolean {
  context.globalAlpha = clampAlpha(mark.alpha * alphaMultiplier);
  if (mark.ribbon) {
    if (
      mark.ribbon.kind === "competitor-specialty-ribbon-polygon"
      && mark.ribbon.contourStyles
    ) {
      let contourIndex = 0;
      while (contourIndex < mark.ribbon.polygons.length) {
        const style = mark.ribbon.contourStyles[contourIndex]!;
        context.globalAlpha = clampAlpha(
          mark.alpha * alphaMultiplier * style.alphaMultiplier,
        );
        if (context.fillStyle !== style.color) context.fillStyle = style.color;
        context.beginPath();
        do {
          const points = mark.ribbon.polygons[contourIndex]!;
          const len = points.length;
          if (len >= 2) {
            const firstX = points[0];
            const firstY = points[1];
            if (firstX !== undefined && firstY !== undefined) {
              context.moveTo(firstX, firstY);
              for (let index = 2; index < len; index += 2) {
                const x = points[index];
                const y = points[index + 1];
                if (x === undefined || y === undefined) break;
                context.lineTo(x, y);
              }
              context.closePath();
            }
          }
          contourIndex += 1;
        } while (
          contourIndex < mark.ribbon.polygons.length
          && mark.ribbon.contourStyles[contourIndex]?.role === style.role
          && mark.ribbon.contourStyles[contourIndex]?.color === style.color
          && mark.ribbon.contourStyles[contourIndex]?.alphaMultiplier
            === style.alphaMultiplier
        );
        if (contourIndex > 0) {
          // Same-winding subpaths are one non-zero union. Applying alpha once to the complete
          // semantic layer prevents a cusp or self-crossing from becoming darker than a straight
          // segment while keeping body/highlight/shadow as separate physical paint layers.
          context.fill();
        }
      }
      return false;
    }
    if (context.fillStyle !== mark.color) context.fillStyle = mark.color;
    if (typeof Path2D !== "undefined") {
      let path = RIBBON_PATH_CACHE.get(mark.ribbon);
      if (!path) {
        path = new Path2D();
        const polygons = mark.ribbon.polygons;
        for (let pIndex = 0; pIndex < polygons.length; pIndex += 1) {
          const points = polygons[pIndex]!;
          const len = points.length;
          if (len < 2) continue;
          path.moveTo(points[0]!, points[1]!);
          for (let index = 2; index < len; index += 2) {
            path.lineTo(points[index]!, points[index + 1]!);
          }
          path.closePath();
        }
        RIBBON_PATH_CACHE.set(mark.ribbon, path);
      }
      try {
        context.fill(path);
        return false;
      } catch {
        // Fallback for mock contexts that do not accept Path2D in fill()
      }
    }
    context.beginPath();
    const polygons = mark.ribbon.polygons;
    for (let pIndex = 0; pIndex < polygons.length; pIndex += 1) {
      const points = polygons[pIndex]!;
      const len = points.length;
      if (len < 2) continue;
      context.moveTo(points[0]!, points[1]!);
      for (let index = 2; index < len; index += 2) {
        context.lineTo(points[index]!, points[index + 1]!);
      }
      context.closePath();
    }
    context.fill();
    return false;
  }
  if (mark.texture) {
    const alphaMap = mark.texture.alphaMap;
    const surface = acquireStudioBrushTextureStampSurface(alphaMap, mark.color, textureSurfaceFactory);
    if (!surface) throw new Error("studio-brush-texture-stamp-unavailable");
    return drawOrientedStampSurface(context as DirectTransformContextLike, surface, alphaMap.size, alphaMap.size, mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, tileBaseTransform);
  }
  if (!mark.falloff) {
    if (context.fillStyle !== mark.color) context.fillStyle = mark.color;
    if (typeof context.ellipse === "function") {
      context.beginPath();
      context.ellipse(mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, 0, TAU);
      context.fill();
      return false;
    }
    if (mark.angleRadians === 0 && mark.radiusX === mark.radiusY) {
      context.beginPath();
      context.arc(mark.x, mark.y, mark.radiusX, 0, TAU);
      context.fill();
      return false;
    }
    return drawTransformedArcEllipseFallback(context as DirectTransformContextLike, mark.x, mark.y, mark.radiusX, mark.radiusY, mark.angleRadians, tileBaseTransform);
  }

  const surface = prepareStudioBrushSoftFalloffTintedStampSurface(
    mark.falloff.exponent, mark.color, textureSurfaceFactory, STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION, mark.falloff.tone,
  );
  if (!surface) throw new Error("studio-brush-soft-falloff-stamp-unavailable");
  const overscan = (STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION + STUDIO_BRUSH_SOFT_FALLOFF_STAMP_GUTTER_PIXELS * 2) / STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION;
  return drawOrientedStampSurface(context as DirectTransformContextLike, surface, surface.width, surface.height, mark.x, mark.y, mark.radiusX * overscan, mark.radiusY * overscan, mark.angleRadians, tileBaseTransform);
}

/**
 * 종이 결을 캐리어 하나에 적분하는 사분면 표(단위 반지름, 가중치).
 *
 * `studio-brush-material-dynamics`의 `STUDIO_BRUSH_GRAIN_FOOTPRINT_SAMPLES`와 같은 배치다 —
 * 중심에 무게를 더 주고, 축 어깨가 방향성 결을 살리고, 대각이 캐리어 전체 맥동을 죽인다.
 */
/**
 * dab 안에 종이 결이 "보일" 최소 크기(종이 텍셀 수).
 *
 * 가장 성긴 프리셋(황목)의 최저 옥타브 셀이 128px 타일에서 16텍셀이고 가장 조밀한 것(세목)이
 * 4텍셀이라, 8텍셀이면 어떤 종이에서도 마루-골이 최소 한 번은 dab 안에 들어온다. 그보다 작은
 * dab은 종이 위에서 사실상 한 점이라 캐리어 스칼라와 결과가 같다.
 */
const STUDIO_PAPER_MIN_FOOTPRINT_TEXELS = 8;

/**
 * 종이 합성 맵 하나의 바이트(기본 128² Float32 = 64 KiB).
 *
 * 실제 팁 맵 크기가 아니라 고정 상수를 쓴다 — 한도가 팁 해상도에 따라 흔들리면 같은 획이
 * 브러시 설정에 따라 다른 dab에서 잘리게 되고, 무엇보다 라이브/재생 간 결정이 갈릴 수 있다.
 */
const PAPER_TIP_MAP_BYTES_ESTIMATE = 128 * 128 * 4;

const STUDIO_PAPER_FOOTPRINT_QUADRATURE = Object.freeze([
  [0, 0, 4],
  [-0.46, 0, 1],
  [0.46, 0, 1],
  [0, -0.46, 1],
  [0, 0.46, 1],
  [-0.32, -0.32, 0.75],
  [0.32, -0.32, 0.75],
  [-0.32, 0.32, 0.75],
  [0.32, 0.32, 0.75],
] as const);

/**
 * Flattens the existing dynamic-tip pipeline without changing any material channel. The returned
 * alpha intentionally excludes element opacity so both the coverage and frozen legacy compositors
 * can consume the exact same marks.
 */
export function planStudioDynamicBrushCoverageMarks(
  input: StudioDynamicBrushCoverageMarkPlanInput
): StudioDynamicBrushCoverageMarkPlan {
  const {
    dabVariations,
    dynamics,
    dynamicSeed,
    markBudget,
    stampGrid,
    stroke,
  } = input;
  const boundedMarkBudget = Number.isFinite(markBudget)
    ? Math.max(1, Math.floor(markBudget))
    : 1;
  const boundedR8AlphaMapByteBudget = Number.isFinite(
    input.r8AlphaMapByteBudget,
  )
    ? Math.max(
        0,
        Math.min(
          STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
          Math.floor(input.r8AlphaMapByteBudget as number),
        ),
      )
    : STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET;
  const r8GrainSource = dynamics.grain.amount > 0
    ? dynamics.grain.source
    : undefined;
  const r8GrainSampler = r8GrainSource
    ? resolveStudioBrushR8GrainSampler(r8GrainSource)
    : null;
  if (r8GrainSource && !r8GrainSampler) {
    // A collaborator or export worker without the exact verified decoded bytes must not silently
    // substitute procedural or identity grain: doing so would make one persisted stroke produce
    // different pixels in different realms.
    return { ok: false, reason: "r8-grain-unavailable" };
  }
  // A texture the stroke carries itself needs no registered bytes and composes each dab when drawn.
  const grainTile = dynamics.grain.amount > 0 && dynamics.grain.tile
    ? resolveStudioBrushGrainTileTexels(dynamics.grain.tile)
    : null;
  const coverageBudgetContract =
    resolveStudioDynamicBrushCoverageBudgetContract(
      input.materialIdentity,
      dynamics,
    );
  const paintRollerRibbonAuthority =
    coverageBudgetContract.specialistCarrier === "paint-roller-ribbon";
  const competitorSpecialtyRibbonAuthority =
    coverageBudgetContract.specialistCarrier === "competitor-specialty-ribbon";
  // These canonical polygons consume footprint/colour only. Per-dab paper textures are discarded
  // by their carrier; keep byte-authoritative R8 paper on its existing explicit material path.
  const competitorDirectFootprint = competitorSpecialtyRibbonAuthority
    && r8GrainSampler === null
    && grainTile === null
    && (input.materialIdentity?.brushCatalogId ?? input.materialIdentity?.brushId) === "paint-tube";
  const professionalShelfRibbonAuthority =
    coverageBudgetContract.specialistCarrier === "professional-shelf-ribbon";
  const dryMediaUnionRibbonAuthority =
    r8GrainSampler === null
    && grainTile === null
    && studioDryMediaUnionRibbonCarrierOwnsMaterial(
      input.materialIdentity,
      dynamics,
    );
  /*
   * T1 de-polygon: a core dry-media stroke leaves the union carrier only when its dynamics carry
   * the explicit fresh-authoring `dryMediaKernelProgram` marker. Marked strokes keep the same
   * bridged multi-lane dabs as ellipse/alpha-map primitives whose primary tip is a verified OSS
   * kernel bake (crayon wax / chalk powder / charcoal grit / pastel velvet / oil-pastel wax
   * film); every unmarked persisted stroke — causal or legacy — replays through the union
   * authority above byte-identically. Asset-backed R8 paper keeps its byte-authoritative composed
   * maps, so the kernel tip only engages when no R8 grain sampler is active — mirroring the union
   * authority gate above. A carried texture tile is newer than the pin: it textures the kernel tip,
   * so picking a texture never swaps the brush's own tip.
   */
  const dryMediaKernelTipMaterial = r8GrainSampler === null
    ? studioDryMediaKernelDabPathOwnsMaterial(
        input.materialIdentity,
        dynamics,
      )
    : null;
  const dryMediaUnionLeadingSourceDabsToSkip = Math.max(
    0,
    Math.floor(input.dryMediaUnionLeadingSourceDabsToSkip ?? 0),
  );
  if (
    dryMediaUnionLeadingSourceDabsToSkip > 0
    && !dryMediaUnionRibbonAuthority
  ) {
    return { ok: false, reason: "dry-media-bridge" };
  }
  const causalRenderBudget = isStudioDynamicBrushCausalDepositPipeline(
    dynamics.depositPipeline,
  )
    && dabVariations.length > 0
    ? planStudioDynamicBrushRenderBudget({
        settings: coverageBudgetContract.settings,
        dabCount: dabVariations.reduce(
          (maximum, variation) => Math.max(
            maximum,
            studioDynamicBrushDabVariationCount(variation),
          ),
          0,
        ),
        symmetryCount: dabVariations.length,
        fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
          input.materialIdentity,
          dabVariations.some(
            (variation) =>
              studioDynamicBrushDabVariationFirst(variation)?.index === 0,
            ),
        ),
        materialMarkMultiplier:
          coverageBudgetContract.materialMarkMultiplier,
        markBudget: boundedMarkBudget,
      })
    : null;
  const acceptedDabsPerVariation = causalRenderBudget
    ? causalRenderBudget.maxDabsPerVariation
    : Number.POSITIVE_INFINITY;
  const acceptedPrefixReceipt = causalRenderBudget?.acceptedPrefixReceipt;
  const acceptedDabVariations = acceptedPrefixReceipt
    ? dabVariations.map((variation) => (
        studioDynamicBrushDabVariationPrefix(
          variation,
          acceptedDabsPerVariation,
        )
      ))
    : dabVariations;
  const flatNibRibbonAuthority = studioFlatNibRibbonCarrierOwnsMaterial(
    input.materialIdentity,
    dynamics,
  );
  const anyRibbonCarrierAuthority =
    r8GrainSampler !== null
    || paintRollerRibbonAuthority
    || competitorSpecialtyRibbonAuthority
    || professionalShelfRibbonAuthority
    || dryMediaUnionRibbonAuthority
    || flatNibRibbonAuthority;
  const streamDryMediaInPlace =
    !anyRibbonCarrierAuthority
    && input.materialIdentity !== undefined;
  let materialDabVariations = acceptedDabVariations;
  if (
    input.materialIdentity
    && !streamDryMediaInPlace
    && !paintRollerRibbonAuthority
    && !competitorSpecialtyRibbonAuthority
    && !professionalShelfRibbonAuthority
  ) {
    const bridgedVariations: StudioDynamicBrushDabVariation[] = [];
    for (const variation of acceptedDabVariations) {
      const bridged = bridgeStudioDynamicDabVariationToDryMediaV1({
        materialIdentity: input.materialIdentity,
        seed: dynamicSeed,
        variation,
      });
      if (!bridged.ok) return { ok: false, reason: "dry-media-bridge" };
      bridgedVariations.push(bridged.variation);
    }
    materialDabVariations = bridgedVariations;
  }
  const layerCount = dynamics.tipLayers.length;
  const tipCount = 1 + layerCount;
  const tipDefinitions: NormalizedStudioBrushTipSettings[] = new Array(tipCount);
  tipDefinitions[0] = dynamics.tip;
  for (let i = 0; i < layerCount; i += 1) tipDefinitions[i + 1] = dynamics.tipLayers[i]!.tip;
  const grainActive = dynamics.grain.amount > 0;
  const dualBrush = dynamics.dualBrush;
  const fullTextureAuthority = studioDynamicBrushUsesFullTextureAuthority(dynamics);
  const decomposedLegacyScreenDual = !fullTextureAuthority
    && studioBrushDualBrushIsActive(dualBrush)
    && dualBrush?.blendMode === "screen"
    && dynamics.tip.shape === "soft"
    && dynamics.tip.alphaMapBase64 === null
      ? {
          settings: dualBrush,
          tip: dualBrush.tip,
          alphaMap: buildStudioBrushTipAlphaMap(dualBrush.tip),
        }
      : null;
  /*
   * Linear-accumulation opt-in (dryMediaKernelProgram idiom): only dynamics carrying the exact
   * fresh-authoring `softFalloffLinearProgram` pin mint the versioned tone onto their analytic
   * falloff marks. Every unpinned snapshot plans tone-less marks byte-identically.
   */
  const softFalloffTone: StudioBrushSoftFalloffStampTone | undefined =
    isStudioSoftFalloffLinearAccumulationProgramPin(dynamics.softFalloffLinearProgram)
      ? STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE
      : undefined;
  const buildValidatedAnalyticFalloff = (
    tip: NormalizedStudioBrushTipSettings,
  ): StudioDynamicBrushCoverageMark["falloff"] | null => {
    const exponent = proceduralSoftTipFalloffExponent(tip);
    if (!finitePositive(exponent) || exponent < ANALYTIC_FALLOFF_EXPONENT_MIN || exponent > ANALYTIC_FALLOFF_EXPONENT_MAX) return null;
    return softFalloffTone ? { kind: "analytic-radial", exponent, tone: softFalloffTone } : { kind: "analytic-radial", exponent };
  };
  const tipUsesAnalyticFalloff: boolean[] = new Array(tipCount);
  const tipAnalyticFalloffs: (StudioDynamicBrushCoverageMark["falloff"] | null)[] = new Array(tipCount);
  const tipUsesEllipse: boolean[] = new Array(tipCount);
  const tipAlphaMaps: (StudioBrushTipAlphaMap | null)[] = new Array(tipCount);
  for (let tipIndex = 0; tipIndex < tipCount; tipIndex += 1) {
    const tip = tipDefinitions[tipIndex]!;
    const useAnalytic = r8GrainSampler === null && grainTile === null
      && studioBrushTipUsesAnalyticSoftFalloff(tip, tipIndex === 0, dualBrush, fullTextureAuthority);
    const useEllipse = !grainActive && (tipIndex === 0 ? studioBrushDualTipUsesSolidEllipse(tip, dualBrush) : studioBrushTipUsesSolidEllipse(tip));
    tipUsesAnalyticFalloff[tipIndex] = useAnalytic;
    tipAnalyticFalloffs[tipIndex] = useAnalytic ? buildValidatedAnalyticFalloff(tip) : null;
    tipUsesEllipse[tipIndex] = useEllipse;
    tipAlphaMaps[tipIndex] = dryMediaUnionRibbonAuthority || (tipIndex === 0 && dryMediaKernelTipMaterial !== null) || useEllipse || useAnalytic
      ? null
      : tipIndex === 0 ? composeStudioBrushDualTipAlphaMap(tip, dualBrush) : buildStudioBrushTipAlphaMap(tip);
  }
  const secondaryScreenDualAnalytic =
    decomposedLegacyScreenDual !== null
    && studioBrushTipUsesAnalyticSoftFalloff(decomposedLegacyScreenDual.tip, false, undefined, false);
  const secondaryScreenDualFalloff = secondaryScreenDualAnalytic
    ? buildValidatedAnalyticFalloff(decomposedLegacyScreenDual.tip)
    : null;
  if (r8GrainSampler) {
    const enabledMapBytesPerDab = tipAlphaMaps.reduce((total, map, tipIndex) => {
      if (tipIndex > 0 && (dynamics.tipLayers[tipIndex - 1]?.opacity ?? 0) <= 0) {
        return total;
      }
      return total + (map?.alphas.byteLength ?? 0);
    }, 0);
    const acceptedDabCount = materialDabVariations.reduce(
      (total, variation) => (
        total + studioDynamicBrushDabVariationCount(variation)
      ),
      0,
    );
    if (
      !Number.isSafeInteger(enabledMapBytesPerDab)
      || !Number.isSafeInteger(acceptedDabCount)
      || enabledMapBytesPerDab <= 0
      || acceptedDabCount > Math.floor(
        boundedR8AlphaMapByteBudget
          / enabledMapBytesPerDab,
      )
    ) {
      return { ok: false, reason: "r8-grain-memory-budget" };
    }
  }
  const marks: StudioDynamicBrushCoverageMark[] = [];

  /*
   * 종이 결 침착 — 획 전체에 타일 하나. dab마다 노이즈를 만들지 않는다.
   *
   * 타일과 그 정착 이득은 (종이, 강도)당 한 번 계산되어 FIFO 캐시에 남고, 이 아래의 샘플
   * 루프는 문서 좌표에서 바이리니어 4-탭 조회만 한다. 비활성 브러시(잉크·기술펜)는 타일이
   * 아예 null이라 `resolveStudioPaperGranulationAlphaMultiplierAt`가 즉시 1을 돌려주고,
   * 마크 알파는 배선 전과 비트 단위로 같다.
   */
  const paperResponse = input.paper?.response;
  const paperModel = input.paper?.model;
  const paperSurface = input.paper?.surface ?? resolveStudioDocumentPaperSurface();
  const sheetContactSeed = dryMediaKernelTipMaterial !== null
    && dynamics.dryMediaKernelProgram?.version === STUDIO_DRY_MEDIA_KERNEL_PROGRAM_VERSION
    ? paperSurface.seed
    : undefined;
  const paperTile: StudioPaperGranulationTile | null =
    paperResponse && studioPaperGranulationIsActive(paperResponse)
      ? acquireStudioPaperGranulationTile(
          paperSurface,
          paperResponse,
          paperModel,
        )
      : null;
  const paperScale = paperResponse?.scale ?? 1;
  /**
   * 이 획이 교정된 substrate를 타는가. 키가 없으면 아래 조회는 **예전 함수 그대로**라
   * 기존 문서의 픽셀이 한 비트도 바뀌지 않는다.
   */
  const paperContactTooth = studioPaperUsesContactTooth(paperModel) && paperTile !== null;
  const paperMedium = paperContactTooth ? input.paper?.medium ?? null : null;
  const contactToothKernel = paperContactTooth ? createStudioPaperContactToothDabKernel() : null;
  let paperContactPressure = STUDIO_PAPER_SUBSTRATE_FALLBACK_PRESSURE;
  let preparedContactPressure = Number.NaN;
  const paperMultiplierAt = (x: number, y: number): number => {
    if (!paperContactTooth) {
      return resolveStudioPaperGranulationAlphaMultiplierAt(paperTile, x, y, paperScale);
    }
    if (paperContactPressure !== preparedContactPressure) {
      preparedContactPressure = paperContactPressure;
      prepareStudioPaperContactToothDabKernel(
        paperTile, paperScale, paperMedium, paperContactPressure, contactToothKernel!,
      );
    }
    return contactToothKernel!.active
      ? sampleStudioPaperContactToothDabKernelAt(contactToothKernel!, x, y)
      : 1;
  };
  const kernelTipPaperGainFloor = dryMediaKernelTipMaterial !== null ? 0.35 : 0;
  const paperGainFor = (x: number, y: number): number => Math.max(paperMultiplierAt(x, y), kernelTipPaperGainFloor);
  const paperTipCompositionDabCeiling = paperTile
    ? Math.floor(STUDIO_PAPER_TIP_COMPOSITION_BYTE_BUDGET / PAPER_TIP_MAP_BYTES_ESTIMATE)
    : 0;
  let paperCompositionDabIndex = 0;
  const paperAcrossFootprintWithTrig = (
    x: number, y: number, radiusX: number, radiusY: number, cosine: number, sine: number,
  ): number => {
    if (!paperTile) return 1;
    let weighted = 0, totalWeight = 0;
    for (let qIdx = 0; qIdx < STUDIO_PAPER_FOOTPRINT_QUADRATURE.length; qIdx += 1) {
      const tap = STUDIO_PAPER_FOOTPRINT_QUADRATURE[qIdx]!;
      const localX = tap[0] * radiusX, localY = tap[1] * radiusY;
      weighted += paperMultiplierAt(x + localX * cosine - localY * sine, y + localX * sine + localY * cosine) * tap[2];
      totalWeight += tap[2];
    }
    return Math.max(weighted / totalWeight, kernelTipPaperGainFloor);
  };

  // Every caller validates `markIsValid(mark)` beforehand to distinguish `invalid-mark` from `mark-budget`.
  const appendMark = (mark: StudioDynamicBrushCoverageMark): boolean => {
    if (mark.alpha <= 0) return true;
    if (marks.length >= boundedMarkBudget) return false;
    marks.push(mark);
    return true;
  };
  const colorDynamicsActive = studioBrushNormalizedColorDynamicsIsActive(dynamics.colorDynamics);
  const footprintProceduralGrainActive = dynamics.grain.amount > 0 || dynamics.grain.texture !== undefined;
  // Pen-driven texture depth: each dab picks its grain here, before any of its marks sample paper.
  const grainForDab = createStudioBrushDabGrainResolver(dynamics.grain, dynamicSeed);
  let dabGrain = dynamics.grain;
  const physicalMediaActive = isPhysicalMediaBridgePin(input.physicalMediaProgram);
  const physicalMediaId = physicalMediaActive
    ? (input.materialIdentity?.brushCatalogId ?? input.materialIdentity?.brushId ?? "pencil-grain")
    : "";
  const physicalMediaRuntime = physicalMediaActive ? getPhysicalMediaBridgeRuntime() : null;
  if (physicalMediaActive && !physicalMediaRuntime) void preloadPhysicalMediaBridgeRuntime();
  const physicalMediaAlphaThreshold01 = physicalMediaActive && physicalMediaRuntime
    ? resolveRecommendedEnhancementsForBrushId(physicalMediaId).alphaThreshold01
    : 0;
  const strokeColorValid = typeof stroke === "string" && stroke.length > 0;
  const hasTipLayers =
    !professionalShelfRibbonAuthority
    && !competitorSpecialtyRibbonAuthority
    && dynamics.tipLayers.length > 0;
  const dryMediaStreamScratch = streamDryMediaInPlace ? createStudioDryMediaMutableDabScratch() : null;
  const r2OriginsByChannel = new Map<number, Float64Array>();
  const dabAnchorScratch = new Float64Array(2);
  const oddStampGrid = stampGrid % 2 === 0 ? stampGrid + 1 : stampGrid;
  const oddStampHalf = (oddStampGrid - 1) / 2;
  const antiHalfGrid = Math.max(1, (Math.max(3, stampGrid) - 1) * 0.5);

  for (let variationIndex = 0; variationIndex < materialDabVariations.length; variationIndex += 1) {
    const dabs = materialDabVariations[variationIndex]!;
    const variationMarksStart = marks.length;
    const visiblePrimaryDabs: StudioDynamicBrushDab[] | null = anyRibbonCarrierAuthority ? [] : null;
    const visiblePrimaryMarks: StudioDynamicBrushCoverageMark[] | null = anyRibbonCarrierAuthority ? [] : null;
    const suppliedOrigin = input.strokeOrigins?.[variationIndex];
    const firstDab = studioDynamicBrushDabVariationFirst(dabs);
    const strokeOriginX = suppliedOrigin?.x ?? firstDab?.sourceX ?? firstDab?.x ?? 0;
    const strokeOriginY = suppliedOrigin?.y ?? firstDab?.sourceY ?? firstDab?.y ?? 0;
    const proceduralGrainActive = dynamics.grain.amount > 0;
    const footprintGrainKernel = footprintProceduralGrainActive
      ? createStudioBrushFootprintGrainKernel(strokeOriginX, strokeOriginY, dynamicSeed, dynamics.grain)
      : null;
    const grainAcrossFootprint = !footprintGrainKernel && !paperTile
      ? () => 1
      : footprintGrainKernel && !paperTile
        ? (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) => (
            evaluateStudioBrushFootprintGrainKernel(footprintGrainKernel, x, y, radiusX, radiusY, angleRadians)
          )
        : !footprintGrainKernel && paperTile
          ? (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) => {
              const safeAngle = Number.isFinite(angleRadians) ? angleRadians : 0;
              return paperAcrossFootprintWithTrig(x, y, radiusX, radiusY, Math.cos(safeAngle), Math.sin(safeAngle));
            }
          : (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) => {
              const safeAngle = Number.isFinite(angleRadians) ? angleRadians : 0;
              const cosine = Math.cos(safeAngle);
              const sine = Math.sin(safeAngle);
              return evaluateStudioBrushFootprintGrainKernel(
                footprintGrainKernel!, x, y, radiusX, radiusY, angleRadians, 0, cosine, sine,
              ) * paperAcrossFootprintWithTrig(x, y, radiusX, radiusY, cosine, sine);
            };
    const appendSampledTipMap = (
      sampledDab: StudioBrushComposableDab,
      alphaMap: StudioBrushTipAlphaMap,
      tipChannel: number,
      dabOrdinal: number,
      depositionAlpha: number,
      dabColor: string,
    ): "ok" | "invalid-mark" | "mark-budget" => {
      const colorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
      let r2Origin = r2OriginsByChannel.get(tipChannel);
      if (!r2Origin) {
        r2Origin = new Float64Array(3);
        resolveStudioBrushR2BlueNoiseOriginInto(dynamicSeed, tipChannel, r2Origin);
        r2OriginsByChannel.set(tipChannel, r2Origin);
      }
      const u0 = r2Origin[0]!, v0 = r2Origin[1]!, w0 = r2Origin[2]!;
      const safeDabOrdinal = Number.isFinite(dabOrdinal) ? Math.max(0, Math.trunc(dabOrdinal)) : 0;
      const dabBaseStep = safeDabOrdinal * 67 + 1;
      const safeSize = Number.isFinite(sampledDab.size) ? sampledDab.size : 1;
      const radius = Math.max(0.25, safeSize / 2);
      const safeRound = Number.isFinite(sampledDab.roundness) ? sampledDab.roundness : 1;
      const roundness = Math.min(1, Math.max(0.08, safeRound));
      const angleRad = (Number.isFinite(sampledDab.angle) ? sampledDab.angle : 0) * Math.PI / 180;
      const cos = Math.cos(angleRad), sin = Math.sin(angleRad);
      const cell = radius / Math.max(1, oddStampHalf);
      const packed = resolveStudioBrushTipStampPackedUnitSamples(alphaMap, oddStampGrid);
      const baseSampleRadius = packed.fallback ? Math.max(0.25, radius * 0.35) : Math.max(0.2, cell * 0.72);
      const antiHalfRadius = Math.max(0.25, sampledDab.size * 0.5);
      const antiMinorHalf = antiHalfRadius * Math.min(1, Math.max(0.08, sampledDab.roundness));
      const dabJitterCeiling = Math.min((antiHalfRadius / antiHalfGrid) * 0.38, Math.max(0.35, antiMinorHalf * 0.36));
      let dabAnchorX = 0, dabAnchorY = 0;
      if (proceduralGrainActive && footprintGrainKernel) {
        resolveStudioBrushGrainKernelDabAnchorInto(footprintGrainKernel, sampledDab.x, sampledDab.y, dabAnchorScratch);
        dabAnchorX = dabAnchorScratch[0]!; dabAnchorY = dabAnchorScratch[1]!;
      }
      const data = packed.data, count = packed.count, dabX = sampledDab.x, dabY = sampledDab.y, radRound = radius * roundness;
      const dabSafeFinite =
        colorOk && Math.abs(dabX) < 1e200 && Math.abs(dabY) < 1e200
        && radius < 1e100 && Number.isFinite(dabJitterCeiling) && Number.isFinite(depositionAlpha);
      const grainMode = !proceduralGrainActive ? (paperTile ? 2 : 0) : (paperTile ? 3 : 1);
      for (let s = 0; s < count; s += 1) {
        const base = s * 4;
        const sx = data[base]! * radius, sy = data[base + 1]! * radRound;
        const dx = sx * cos - sy * sin, dy = sx * sin + sy * cos;
        const sAlpha = data[base + 2]!, sRad = baseSampleRadius * data[base + 3]!;
        const step = dabBaseStep + s;
        const rawU = u0 + STUDIO_BRUSH_R2_ALPHA_X * step, u = rawU - Math.floor(rawU);
        const rawV = v0 + STUDIO_BRUSH_R2_ALPHA_Y * step, v = rawV - Math.floor(rawV);
        const rawW = w0 + STUDIO_BRUSH_GOLDEN_RATIO_RECIPROCAL * step, w = rawW - Math.floor(rawW);
        const maxJit = Math.min(sRad * 0.42, dabJitterCeiling);
        const radial = Math.sqrt(u) * maxJit, theta = v * TAU;
        const sampleX = dabX + dx + Math.cos(theta) * radial;
        const sampleY = dabY + dy + Math.sin(theta) * radial;
        const jRad = Math.max(0.2, sRad * (0.94 + w * 0.12));
        const grain = grainMode === 0
          ? 1
          : grainMode === 1
            ? evaluateStudioBrushPointGrainAtAnchor(footprintGrainKernel!, sampleX, sampleY, dabAnchorX, dabAnchorY, 0)
            : grainMode === 2
              ? paperGainFor(sampleX, sampleY)
              : evaluateStudioBrushPointGrainAtAnchor(footprintGrainKernel!, sampleX, sampleY, dabAnchorX, dabAnchorY, 0) * paperGainFor(sampleX, sampleY);
        const markAlpha = clampAlpha(depositionAlpha * sAlpha * grain);
        if (!dabSafeFinite && (!colorOk || !Number.isFinite(sampleX) || !Number.isFinite(sampleY) || !(jRad > 0) || !Number.isFinite(jRad) || !Number.isFinite(markAlpha))) {
          return "invalid-mark";
        }
        if (markAlpha <= 0) continue;
        if (marks.length >= boundedMarkBudget) return "mark-budget";
        marks.push({ x: sampleX, y: sampleY, radiusX: jRad, radiusY: jRad, angleRadians: 0, alpha: markAlpha, color: dabColor });
      }
      return "ok";
    };
    const appendTipDab = (
      composedDab: StudioBrushComposableDab & Readonly<{
        index?: number;
        distanceFromStrokeStart?: number;
      }>,
      tip: NormalizedStudioBrushTipSettings,
      tipIndex: number,
      dabColor: string
    ): "ok" | "invalid-mark" | "mark-budget" => {
      const kernelTipMaterial = tipIndex === 0 ? dryMediaKernelTipMaterial : null;
      const rawPressureAlpha = clampAlpha(composedDab.opacity * composedDab.flow);
      paperContactPressure = rawPressureAlpha;
      let depositionAlpha = kernelTipMaterial
        ? clampAlpha(linearizeStudioDryMediaKernelDepositionAlpha(kernelTipMaterial, composedDab.opacity * composedDab.flow))
        : rawPressureAlpha;
      if (physicalMediaRuntime) {
        const mod = physicalMediaRuntime.evaluatePhysicalMediaDabModulation({ brushId: physicalMediaId, dabIndex: composedDab.index ?? 0, worldX: composedDab.x, worldY: composedDab.y, strokeDistancePx: composedDab.distanceFromStrokeStart ?? 0, diameterPx: composedDab.size, pressure: depositionAlpha, seed: dynamicSeed });
        const rawA = clampAlpha(depositionAlpha * mod.alphaMultiplier);
        if (physicalMediaAlphaThreshold01 > 0) {
          const e0 = Math.max(0, physicalMediaAlphaThreshold01 - 0.04), e1 = Math.min(1, physicalMediaAlphaThreshold01 + 0.04);
          const t = e1 > e0 ? clampAlpha((rawA - e0) / (e1 - e0)) : rawA >= physicalMediaAlphaThreshold01 ? 1 : 0;
          depositionAlpha = clampAlpha(rawA * (t * t * (3 - 2 * t)));
        } else {
          depositionAlpha = rawA;
        }
      }
      if (depositionAlpha <= 0) return "ok";
      const baseTipMap = kernelTipMaterial
        ? resolveStudioDryMediaKernelTipAlphaMap(
            kernelTipMaterial, dynamics.tip, composedDab.index ?? 0, rawPressureAlpha, composedDab.roundness,
          )
        : tipAlphaMaps[tipIndex] ?? null;
      const tipAlphaMap = composedDab.flipX || composedDab.flipY
        ? flipStudioBrushTipAlphaMap(baseTipMap, composedDab)
        : baseTipMap;
      if (r8GrainSampler || grainTile) {
        if (!tipAlphaMap) return "invalid-mark";
        const radiusX = Math.max(0.25, composedDab.size / 2);
        const radiusY = radiusX * composedDab.roundness;
        const angleRadians = composedDab.angle * Math.PI / 180;
        const texturedDab = {
          tip: tipAlphaMap, grain: dabGrain,
          centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
          strokeOriginX, strokeOriginY, strokeSeed: dynamicSeed, erasing: input.erasing === true,
        };
        const composedAlphaMap = r8GrainSampler
          ? composeStudioBrushR8TipPaperAlphaMap({ ...texturedDab, sampler: r8GrainSampler })
          : deferStudioBrushGrainTileAlphaMap({ ...texturedDab, tile: grainTile! });
        if (!composedAlphaMap) return "invalid-mark";
        const mark: StudioDynamicBrushCoverageMark = {
          x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians,
          alpha: depositionAlpha, color: dabColor,
          texture: { kind: "alpha-map", alphaMap: composedAlphaMap },
        };
        if (!markIsValid(mark)) return "invalid-mark";
        return appendMark(mark) ? "ok" : "mark-budget";
      }
      if (
        !tipAlphaMap
        || (
          !kernelTipMaterial
          && (tipUsesEllipse[tipIndex] || tipUsesAnalyticFalloff[tipIndex])
        )
      ) {
        const radiusX = Math.max(0.25, composedDab.size / 2);
        const radiusY = radiusX * composedDab.roundness;
        const angleRadians = composedDab.angle * Math.PI / 180;
        const colorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
        const useFalloff = Boolean(tipUsesAnalyticFalloff[tipIndex]);
        const prebuiltFalloff = useFalloff ? tipAnalyticFalloffs[tipIndex] ?? null : null;
        const markAlpha = clampAlpha(
          depositionAlpha * grainAcrossFootprint(composedDab.x, composedDab.y, radiusX, radiusY, angleRadians),
        );
        if (
          !colorOk || !Number.isFinite(composedDab.x) || !Number.isFinite(composedDab.y)
          || !finitePositive(radiusX) || !finitePositive(radiusY)
          || !Number.isFinite(angleRadians) || !Number.isFinite(markAlpha)
          || (useFalloff && prebuiltFalloff === null)
        ) {
          return "invalid-mark";
        }
        if (markAlpha > 0) {
          if (marks.length >= boundedMarkBudget) return "mark-budget";
          marks.push(
            prebuiltFalloff !== null
              ? { x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians, alpha: markAlpha, color: dabColor, falloff: prebuiltFalloff }
              : { x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians, alpha: markAlpha, color: dabColor },
          );
        }
        if (tipIndex !== 0 || !decomposedLegacyScreenDual) return "ok";

        const secondarySize = Math.max(0.05, composedDab.size * decomposedLegacyScreenDual.settings.sizeRatio);
        const secondaryTip = decomposedLegacyScreenDual.tip;
        if (secondaryScreenDualAnalytic || studioBrushTipUsesSolidEllipse(secondaryTip)) {
          const secondaryRadiusX = Math.max(0.25, secondarySize / 2);
          const secondaryRadiusY = secondaryRadiusX * composedDab.roundness;
          const secondaryAlpha = clampAlpha(
            depositionAlpha * grainAcrossFootprint(composedDab.x, composedDab.y, secondaryRadiusX, secondaryRadiusY, angleRadians),
          );
          if (
            !finitePositive(secondaryRadiusX) || !finitePositive(secondaryRadiusY)
            || !Number.isFinite(secondaryAlpha)
            || (secondaryScreenDualAnalytic && secondaryScreenDualFalloff === null)
          ) {
            return "invalid-mark";
          }
          if (secondaryAlpha <= 0) return "ok";
          if (marks.length >= boundedMarkBudget) return "mark-budget";
          marks.push(
            secondaryScreenDualFalloff !== null
              ? { x: composedDab.x, y: composedDab.y, radiusX: secondaryRadiusX, radiusY: secondaryRadiusY, angleRadians, alpha: secondaryAlpha, color: dabColor, falloff: secondaryScreenDualFalloff }
              : { x: composedDab.x, y: composedDab.y, radiusX: secondaryRadiusX, radiusY: secondaryRadiusY, angleRadians, alpha: secondaryAlpha, color: dabColor },
          );
          return "ok";
        }
        return appendSampledTipMap(
          { ...composedDab, size: secondarySize },
          decomposedLegacyScreenDual.alphaMap,
          tipIndex + 16,
          composedDab.index ?? paperCompositionDabIndex,
          depositionAlpha,
          dabColor,
        );
      }

      if (!fullTextureAuthority) {
        return appendSampledTipMap(
          composedDab,
          tipAlphaMap,
          tipIndex,
          composedDab.index ?? paperCompositionDabIndex,
          depositionAlpha,
          dabColor,
        );
      }

      const radiusX = Math.max(0.25, composedDab.size / 2);
      const radiusY = radiusX * composedDab.roundness;
      const angleRadians = composedDab.angle * Math.PI / 180;
      const geometryAndMapValid = Number.isFinite(composedDab.x) && Number.isFinite(composedDab.y)
        && finitePositive(radiusX) && finitePositive(radiusY) && Number.isFinite(angleRadians)
        && (dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0)
        && (kernelTipMaterial !== null || studioBrushTextureAlphaMapIsValid(tipAlphaMap));
      if (!geometryAndMapValid) return "invalid-mark";
      const strokeToothMultiplier = kernelTipMaterial
        ? studioDryMediaKernelStrokeToothMultiplierAt(
            kernelTipMaterial, composedDab.index ?? 0, composedDab.x, composedDab.y,
            composedDab.distanceFromStrokeStart, strokeOriginX, strokeOriginY,
            dynamicSeed, sheetContactSeed, depositionAlpha,
          )
        : 1;
      const minVisibleFloor = kernelTipMaterial
        ? STUDIO_KERNEL_TIP_MIN_VISIBLE_ALPHA * Math.max(
            strokeToothMultiplier,
            1 - (composedDab.distanceFromStrokeStart ?? 0) / STUDIO_KERNEL_TIP_TAP_FLOOR_REACH_PX,
          )
        : 0;
      if (strokeToothMultiplier <= 0 && minVisibleFloor <= 0) return "ok";
      let texturedAlphaMap = tipAlphaMap;
      const paperFitsInsideDab = paperTile !== null
        && 2 * Math.min(radiusX, radiusY) >= STUDIO_PAPER_MIN_FOOTPRINT_TEXELS * paperScale;
      if (paperTile && paperFitsInsideDab && paperMedium && studioPaperReachesStrokeEnd(paperModel)) {
        texturedAlphaMap = deferStudioPaperTipAlphaMap({
          tip: tipAlphaMap, tile: paperTile, scale: paperScale, medium: paperMedium,
          pressure: paperContactPressure, gainFloor: kernelTipPaperGainFloor,
          centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
        });
      } else if (paperTile && paperFitsInsideDab && paperCompositionDabIndex < paperTipCompositionDabCeiling) {
        const composed = composeStudioPaperTipAlphaMap({
          tip: tipAlphaMap, tile: paperTile, scale: paperScale,
          centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
          medium: paperMedium, pressure: paperContactPressure, gainFloor: kernelTipPaperGainFloor,
        });
        if (composed) {
          if (!studioBrushTextureAlphaMapIsValid(composed)) return "invalid-mark";
          texturedAlphaMap = composed;
        }
      }
      const footprintGrain = paperFitsInsideDab && (sheetContactSeed === undefined || texturedAlphaMap !== tipAlphaMap)
        ? (footprintGrainKernel
            ? evaluateStudioBrushFootprintGrainKernel(
                footprintGrainKernel, composedDab.x, composedDab.y, radiusX, radiusY, angleRadians,
              )
            : 1)
        : grainAcrossFootprint(composedDab.x, composedDab.y, radiusX, radiusY, angleRadians);
      const texturedMarkAlpha = clampAlpha(
        Math.max(depositionAlpha * footprintGrain * strokeToothMultiplier, minVisibleFloor),
      );
      if (!Number.isFinite(texturedMarkAlpha)) return "invalid-mark";
      if (texturedMarkAlpha <= 0) return "ok";
      if (marks.length >= boundedMarkBudget) return "mark-budget";
      marks.push({
        x: composedDab.x,
        y: composedDab.y,
        radiusX,
        radiusY,
        angleRadians,
        alpha: texturedMarkAlpha,
        color: dabColor,
        texture: cachedAlphaMapMarkTexture(texturedAlphaMap),
      });
      return "ok";
    };

    const kernelTipVisibilityFloor = dryMediaKernelTipMaterial !== null
      ? STUDIO_KERNEL_TIP_MIN_VISIBLE_SIZE
      : null;
    let firstProcessedDab: StudioDynamicBrushDab | undefined = firstDab;
    let recordedFirstProcessedDab = !streamDryMediaInPlace;
    const selectGrainOf = (dab: StudioDynamicBrushDab): void => {
      dabGrain = grainForDab(dab);
      if (footprintGrainKernel) retargetStudioBrushFootprintGrainKernel(footprintGrainKernel, dabGrain);
    };

    const processVariationDab = (
      dab: StudioDynamicBrushDab,
    ): "ok" | "invalid-mark" | "mark-budget" => {
      selectGrainOf(dab);
      if (!recordedFirstProcessedDab) {
        recordedFirstProcessedDab = true;
        firstProcessedDab = dab === dryMediaStreamScratch ? { ...dab } : dab;
      }
      paperCompositionDabIndex = dab.index;
      paperContactPressure = clampAlpha(dab.opacity * dab.flow);
      const dabColor = !colorDynamicsActive && dab.subColorMix === undefined && dab.strokeColorShift === undefined
        ? stroke
        : resolveNormalizedStudioBrushDabColor(stroke, dab.index, dynamicSeed, dynamics.colorDynamics, dab);
      if (dryMediaUnionRibbonAuthority || competitorDirectFootprint) {
        const depositionAlpha = clampAlpha(dab.opacity * dab.flow);
        if (depositionAlpha <= 0) return "ok";
        const radiusX = Math.max(0.25, dab.size / 2);
        const radiusY = radiusX * dab.roundness;
        const angleRadians = dab.angle * Math.PI / 180;
        const paperWasInsideDiscardedTip = competitorDirectFootprint
          && tipAlphaMaps[0] !== null
          && !tipUsesEllipse[0]
          && !tipUsesAnalyticFalloff[0]
          && paperTile !== null
          && 2 * Math.min(radiusX, radiusY) >= STUDIO_PAPER_MIN_FOOTPRINT_TEXELS * paperScale;
        const directAlpha = clampAlpha(
          depositionAlpha * (paperWasInsideDiscardedTip
            ? (footprintGrainKernel
                ? evaluateStudioBrushFootprintGrainKernel(
                    footprintGrainKernel, dab.x, dab.y, radiusX, radiusY, angleRadians,
                  )
                : 1)
            : grainAcrossFootprint(dab.x, dab.y, radiusX, radiusY, angleRadians)),
        );
        const directColorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
        if (
          !directColorOk || !Number.isFinite(dab.x) || !Number.isFinite(dab.y)
          || !finitePositive(radiusX) || !finitePositive(radiusY)
          || !Number.isFinite(angleRadians) || !Number.isFinite(directAlpha)
        ) {
          return "invalid-mark";
        }
        if (competitorDirectFootprint && directAlpha <= 0) return "ok";
        const directMark: StudioDynamicBrushCoverageMark = {
          x: dab.x, y: dab.y, radiusX, radiusY, angleRadians, alpha: directAlpha, color: dabColor,
        };
        if (!appendMark(directMark)) return "mark-budget";
        visiblePrimaryDabs!.push(dab);
        visiblePrimaryMarks!.push(directMark);
        return "ok";
      }
      const primaryMarkStart = marks.length;
      let primaryResult: "ok" | "invalid-mark" | "mark-budget";
      if (kernelTipVisibilityFloor !== null && dab.size < kernelTipVisibilityFloor) {
        if (dab === dryMediaStreamScratch) {
          const savedSize = dab.size;
          dab.size = kernelTipVisibilityFloor;
          primaryResult = appendTipDab(dab, dynamics.tip, 0, dabColor);
          dab.size = savedSize;
        } else {
          primaryResult = appendTipDab({ ...dab, size: kernelTipVisibilityFloor }, dynamics.tip, 0, dabColor);
        }
      } else {
        primaryResult = appendTipDab(dab, dynamics.tip, 0, dabColor);
      }
      if (primaryResult !== "ok") return primaryResult;
      if (anyRibbonCarrierAuthority && marks.length >= primaryMarkStart + 1) {
        visiblePrimaryDabs!.push(dab);
        visiblePrimaryMarks!.push(marks[primaryMarkStart]!);
      }
      if (hasTipLayers) {
        const tipLayers = dynamics.tipLayers;
        for (let layerIndex = 0; layerIndex < tipLayers.length; layerIndex += 1) {
          const layer = tipLayers[layerIndex]!;
          const composedDab = composeNormalizedStudioBrushTipLayerDab(dab, layer);
          if (!composedDab) continue;
          const layerResult = appendTipDab(composedDab, layer.tip, layerIndex + 1, dabColor);
          if (layerResult !== "ok") return layerResult;
        }
      }
      return "ok";
    };

    if (streamDryMediaInPlace) {
      const streamed = streamStudioDryMediaVariationDabsV1(
        input.materialIdentity!,
        dynamicSeed,
        dabs,
        dryMediaStreamScratch!,
        processVariationDab,
      );
      if (!streamed.ok) return { ok: false, reason: "dry-media-bridge" };
      if (streamed.stop !== "ok") {
        for (let remIdx = variationIndex + 1; remIdx < materialDabVariations.length; remIdx += 1) {
          const check = streamStudioDryMediaVariationDabsV1(
            input.materialIdentity!,
            dynamicSeed,
            materialDabVariations[remIdx]!,
            dryMediaStreamScratch!,
            () => "ok",
          );
          if (!check.ok) return { ok: false, reason: "dry-media-bridge" };
        }
        return { ok: false, reason: streamed.stop };
      }
    } else {
      const dabSegments = studioDynamicBrushDabSegments(dabs);
      for (let segIdx = 0; segIdx < dabSegments.length; segIdx += 1) {
        const dabSegment = dabSegments[segIdx]!;
        for (let dabIdx = 0; dabIdx < dabSegment.length; dabIdx += 1) {
          const stepResult = processVariationDab(dabSegment[dabIdx]!);
          if (stepResult !== "ok") return { ok: false, reason: stepResult };
        }
      }
    }
    const originAnchor = planStudioSplatterOriginAnchorDab(
      input.materialIdentity,
      firstProcessedDab,
    );
    if (originAnchor) {
      selectGrainOf(originAnchor);
      paperCompositionDabIndex = originAnchor.index;
      const anchorColor = resolveNormalizedStudioBrushDabColor(
        stroke, originAnchor.index, dynamicSeed, dynamics.colorDynamics, originAnchor,
      );
      const anchorResult = appendTipDab(originAnchor, dynamics.tip, 0, anchorColor);
      if (anchorResult !== "ok") return { ok: false, reason: anchorResult };
    }
    if (!anyRibbonCarrierAuthority) continue;
    const variationMarks = marks.slice(variationMarksStart);
    const competitorSpecialtyRibbonPlan =
      planStudioCompetitorSpecialtyRibbonCarrier({
        dabs: visiblePrimaryDabs!,
        marks: visiblePrimaryMarks!,
        materialIdentity: input.materialIdentity,
        dynamics,
      });
    if (competitorSpecialtyRibbonPlan.applied) {
      marks.splice(
        variationMarksStart,
        variationMarks.length,
        ...competitorSpecialtyRibbonPlan.marks,
      );
      continue;
    }
    if (competitorSpecialtyRibbonAuthority) {
      return { ok: false, reason: "competitor-specialty-carrier" };
    }
    const professionalShelfRibbonPlan =
      planStudioProfessionalShelfRibbonCarrier({
        dabs: visiblePrimaryDabs!,
        marks: visiblePrimaryMarks!,
        materialIdentity: input.materialIdentity,
        dynamics,
      });
    if (professionalShelfRibbonPlan.applied) {
      marks.splice(
        variationMarksStart,
        variationMarks.length,
        ...professionalShelfRibbonPlan.marks,
      );
      continue;
    }
    if (professionalShelfRibbonAuthority) {
      return { ok: false, reason: "professional-shelf-carrier" };
    }
    const dryMediaRibbonPlan = planStudioDryMediaUnionRibbonCarrier({
      dabs: visiblePrimaryDabs!,
      marks: variationMarks,
      materialIdentity: input.materialIdentity,
      dynamics,
      ...(dryMediaUnionLeadingSourceDabsToSkip > 0
        ? {
            skipLeadingMarks:
              dryMediaUnionLeadingSourceDabsToSkip
              * studioDryMediaDynamicBridgeMarkMultiplier(
                input.materialIdentity,
              ),
          }
        : {}),
    });
    if (dryMediaRibbonPlan.applied) {
      marks.splice(
        variationMarksStart,
        variationMarks.length,
        ...dryMediaRibbonPlan.marks,
      );
      continue;
    }
    if (dryMediaUnionRibbonAuthority) {
      return { ok: false, reason: "dry-media-bridge" };
    }
    const ribbonPlan = planStudioFlatNibRibbonCarrier({
      dabs: visiblePrimaryDabs!,
      marks: variationMarks,
      materialIdentity: input.materialIdentity,
      dynamics,
    });
    if (ribbonPlan.applied) {
      marks.splice(
        variationMarksStart,
        variationMarks.length,
        ...ribbonPlan.marks,
      );
      continue;
    }
    const paintRollerPlan = planStudioPaintRollerRibbonCarrier({
      dabs: visiblePrimaryDabs!,
      marks: variationMarks,
      materialIdentity: input.materialIdentity,
      dynamics,
    });
    if (paintRollerPlan.applied) {
      marks.splice(
        variationMarksStart,
        variationMarks.length,
        ...paintRollerPlan.marks,
      );
    }
  }
  const r8TextureAlphaMapReceipt = r8GrainSampler
    ? (() => {
        const uniqueMaps = new Set<StudioBrushTipAlphaMap>();
        let alphaMapBytes = 0;
        for (const plannedMark of marks) {
          const alphaMap = plannedMark.texture?.alphaMap;
          if (!alphaMap || uniqueMaps.has(alphaMap)) continue;
          uniqueMaps.add(alphaMap);
          alphaMapBytes += alphaMap.alphas.byteLength;
        }
        return {
          policy: "r8-texture-alpha-map-bytes-v1" as const,
          uniqueAlphaMapCount: uniqueMaps.size,
          alphaMapBytes,
          alphaMapByteBudget: boundedR8AlphaMapByteBudget,
        };
      })()
    : undefined;
  return {
    ok: true,
    marks,
    ...(acceptedPrefixReceipt ? { acceptedPrefixReceipt } : {}),
    ...(r8TextureAlphaMapReceipt ? { r8TextureAlphaMapReceipt } : {}),
  };
}

export function planStudioDynamicBrushCoverageAndLegacyMarks(
  input: StudioDynamicBrushCoverageMarkPlanInput
): StudioDynamicBrushCoverageAndLegacyMarkPlan {
  const coveragePlan = planStudioDynamicBrushCoverageMarks(input);
  if (coveragePlan.ok) {
    return { coveragePlan, legacyMarks: coveragePlan.marks };
  }
  if (
    isStudioDynamicBrushCausalDepositPipeline(
      input.dynamics.depositPipeline,
    )
  ) {
    return { coveragePlan, legacyMarks: [] };
  }
  const legacyPlan = planStudioDynamicBrushCoverageMarks({
    ...input,
    markBudget: Number.MAX_SAFE_INTEGER,
  });
  return {
    coveragePlan,
    legacyMarks: legacyPlan.ok ? legacyPlan.marks : [],
  };
}

const MARK_TILE_RANGE_SCRATCH = new Int32Array(4);
const TILE_COORD_BIAS = 1_048_576;
const TILE_COORD_STRIDE = 2_097_152;

function packCoverageTileKey(tileX: number, tileY: number): number | string {
  if (tileX >= -TILE_COORD_BIAS && tileX < TILE_COORD_BIAS && tileY >= -TILE_COORD_BIAS && tileY < TILE_COORD_BIAS) {
    return (tileY + TILE_COORD_BIAS) * TILE_COORD_STRIDE + (tileX + TILE_COORD_BIAS);
  }
  return `${tileX}:${tileY}`;
}

function markTileRangeInto(mark: StudioDynamicBrushCoverageMark, scale: number, antialiasPadding: number, out4: Int32Array): number {
  let minX: number, minY: number, maxX: number, maxY: number;
  if (mark.ribbon) {
    minX = Number.POSITIVE_INFINITY; minY = Number.POSITIVE_INFINITY;
    maxX = Number.NEGATIVE_INFINITY; maxY = Number.NEGATIVE_INFINITY;
    for (const points of mark.ribbon.polygons) {
      for (let index = 0; index < points.length; index += 2) {
        const x = points[index]!, y = points[index + 1]!;
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
  } else if (mark.angleRadians === 0) {
    const hw = Math.abs(mark.radiusX), hh = Math.abs(mark.radiusY);
    minX = mark.x - hw; minY = mark.y - hh; maxX = mark.x + hw; maxY = mark.y + hh;
  } else {
    const cosine = Math.cos(mark.angleRadians), sine = Math.sin(mark.angleRadians);
    const halfWidth = mark.texture ? Math.abs(mark.radiusX * cosine) + Math.abs(mark.radiusY * sine) : Math.hypot(mark.radiusX * cosine, mark.radiusY * sine);
    const halfHeight = mark.texture ? Math.abs(mark.radiusX * sine) + Math.abs(mark.radiusY * cosine) : Math.hypot(mark.radiusX * sine, mark.radiusY * cosine);
    minX = mark.x - halfWidth; minY = mark.y - halfHeight; maxX = mark.x + halfWidth; maxY = mark.y + halfHeight;
  }
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const minTileX = Math.floor((minX - antialiasPadding) * scale / tilePixels);
  const minTileY = Math.floor((minY - antialiasPadding) * scale / tilePixels);
  const maxTileX = Math.floor((maxX + antialiasPadding) * scale / tilePixels);
  const maxTileY = Math.floor((maxY + antialiasPadding) * scale / tilePixels);
  const columns = maxTileX - minTileX + 1, rows = maxTileY - minTileY + 1, area = columns * rows;
  if (!Number.isSafeInteger(columns) || !Number.isSafeInteger(rows) || columns <= 0 || rows <= 0 || !Number.isSafeInteger(area)) return -1;
  out4[0] = minTileX; out4[1] = minTileY; out4[2] = maxTileX; out4[3] = maxTileY;
  return area;
}

function destinationPhysicalScale(
  context: StudioDynamicBrushCoverageDestinationContext
): number {
  try {
    const transform = context._context?.getTransform()
      ?? context.getTransform?.();
    if (!transform) return 1;
    const scaleX = Math.hypot(transform.a, transform.b);
    const scaleY = Math.hypot(transform.c, transform.d);
    const scale = Math.max(scaleX, scaleY);
    return finitePositive(scale) ? scale : 1;
  } catch {
    return 1;
  }
}

function candidateScales(
  context: StudioDynamicBrushCoverageDestinationContext,
  _activeDraft: boolean
): readonly number[] {
  const wanted = Math.min(4, Math.max(1, destinationPhysicalScale(context)));
  const out: number[] = Number.isFinite(wanted) ? [wanted] : [];
  if (2 < wanted - 1e-9) out.push(2);
  if (1 < wanted - 1e-9) out.push(1);
  return out;
}

function planTilesAtScale(
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
  byteBudget: number,
  tileMarkReferenceBudget: number,
): TilePlan | "surface-budget" | "tile-mark-budget" {
  const surfacePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE + STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS * 2;
  const bytesPerTile = surfacePixels * surfacePixels * 4;
  const maximumTiles = Math.max(1, Math.floor(byteBudget / bytesPerTile));
  const antialiasPadding = 1 / scale;
  const bins = new Map<number | string, MutableTileBin>();
  let lastKey: number | string = -1, lastBin: MutableTileBin | null = null;
  let tileMarkReferences = 0;

  for (let markIndex = 0; markIndex < marks.length; markIndex += 1) {
    const area = markTileRangeInto(marks[markIndex]!, scale, antialiasPadding, MARK_TILE_RANGE_SCRATCH);
    if (area < 0 || area > tileMarkReferenceBudget - tileMarkReferences) return "tile-mark-budget";
    const minTx = MARK_TILE_RANGE_SCRATCH[0]!, minTy = MARK_TILE_RANGE_SCRATCH[1]!;
    const maxTx = MARK_TILE_RANGE_SCRATCH[2]!, maxTy = MARK_TILE_RANGE_SCRATCH[3]!;
    for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
      for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
        const key = packCoverageTileKey(tileX, tileY);
        let bin: MutableTileBin | undefined;
        if (lastBin !== null && key === lastKey) {
          bin = lastBin;
        } else {
          bin = bins.get(key);
          if (!bin) {
            if (bins.size >= maximumTiles) return "surface-budget";
            bin = { tileX, tileY, markIndexes: [] };
            bins.set(key, bin);
          }
          lastKey = key; lastBin = bin;
        }
        bin.markIndexes.push(markIndex);
        tileMarkReferences += 1;
      }
    }
  }

  const binList = bins.size <= 1
    ? [...bins.values()]
    : [...bins.values()].sort((left, right) => left.tileY - right.tileY || left.tileX - right.tileX);
  return { bins: binList, scale, allocatedBytes: bins.size * bytesPerTile, tileMarkReferences };
}

function planCommittedStreamingTilesAtScale(
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
): TilePlan | null {
  interface CountedBin {
    readonly tileX: number; readonly tileY: number;
    count: number; cursor: number; markIndexes: Uint32Array;
  }
  try {
    const counted = new Map<number | string, CountedBin>();
    const emptyMarkIndexes = new Uint32Array(0);
    const antialiasPadding = 1 / scale;
    const markCount = marks.length;
    const cachedRanges = new Int32Array(markCount * 4);
    let lastKey: number | string = -1, lastBin: CountedBin | null = null;
    let tileMarkReferences = 0;

    for (let markIndex = 0; markIndex < markCount; markIndex += 1) {
      const area = markTileRangeInto(marks[markIndex]!, scale, antialiasPadding, MARK_TILE_RANGE_SCRATCH);
      if (area < 0) return null;
      const minTx = MARK_TILE_RANGE_SCRATCH[0]!, minTy = MARK_TILE_RANGE_SCRATCH[1]!;
      const maxTx = MARK_TILE_RANGE_SCRATCH[2]!, maxTy = MARK_TILE_RANGE_SCRATCH[3]!;
      const rOff = markIndex * 4;
      cachedRanges[rOff] = minTx; cachedRanges[rOff + 1] = minTy; cachedRanges[rOff + 2] = maxTx; cachedRanges[rOff + 3] = maxTy;
      for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
        for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
          const key = packCoverageTileKey(tileX, tileY);
          let bin: CountedBin | undefined;
          if (lastBin !== null && key === lastKey) {
            bin = lastBin; bin.count += 1;
          } else {
            bin = counted.get(key);
            if (bin) bin.count += 1;
            else { bin = { tileX, tileY, count: 1, cursor: 0, markIndexes: emptyMarkIndexes }; counted.set(key, bin); }
            lastKey = key; lastBin = bin;
          }
          tileMarkReferences += 1;
        }
      }
      if (!Number.isSafeInteger(tileMarkReferences)) return null;
    }

    if (counted.size === 1 && lastBin !== null && lastBin.count === markCount) {
      const idx = new Uint32Array(markCount);
      for (let i = 0; i < markCount; i += 1) idx[i] = i;
      lastBin.markIndexes = idx;
    } else {
      for (const bin of counted.values()) bin.markIndexes = new Uint32Array(bin.count);
      for (let markIndex = 0; markIndex < markCount; markIndex += 1) {
        const rOff = markIndex * 4;
        const minTx = cachedRanges[rOff]!, minTy = cachedRanges[rOff + 1]!, maxTx = cachedRanges[rOff + 2]!, maxTy = cachedRanges[rOff + 3]!;
        for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
          for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
            const key = packCoverageTileKey(tileX, tileY);
            const bin = lastBin !== null && key === lastKey ? lastBin : (lastKey = key, lastBin = counted.get(key)!);
            bin.markIndexes[bin.cursor] = markIndex;
            bin.cursor += 1;
          }
        }
      }
    }

    const surfacePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE + STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS * 2;
    const allocatedBytes = counted.size * (surfacePixels * surfacePixels * 4);
    if (!Number.isSafeInteger(allocatedBytes)) return null;
    const bins = counted.size <= 1
      ? [...counted.values()]
      : [...counted.values()].sort((left, right) => left.tileY - right.tileY || left.tileX - right.tileX);
    counted.clear();
    return { bins, scale, allocatedBytes, tileMarkReferences };
  } catch {
    // A compact index allocation failure is an actual host allocation failure, not a policy cap.
    return null;
  }
}

function defaultSurfaceFactory(
  width: number,
  height: number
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

function releasePreparedTiles(tiles: readonly PreparedTile[]): void {
  for (const tile of tiles) releaseTileCanvas(tile.surface);
}

function removeCommittedCoverageCacheEntry(entry: CommittedCoverageCacheEntry): void {
  committedCoverageLru.delete(entry);
  const variants = committedCoverageCache.get(entry.key);
  if (variants?.get(entry.scale) === entry) {
    variants.delete(entry.scale);
    if (variants.size === 0) committedCoverageCache.delete(entry.key);
  }
  committedCoverageCacheBytes = Math.max(0, committedCoverageCacheBytes - entry.plan.allocatedBytes);
  releasePreparedTiles(entry.prepared);
}

function evictCommittedCoverageCacheToBudget(byteBudget = runtimeCommittedCoverageCacheByteBudget()): void {
  while (committedCoverageCacheBytes > byteBudget) {
    const oldest = committedCoverageLru.keys().next().value;
    if (!oldest) { committedCoverageCacheBytes = 0; return; }
    removeCommittedCoverageCacheEntry(oldest);
  }
}

function singleCoverageMarkEqual(
  leftMark: StudioDynamicBrushCoverageMark,
  rightMark: StudioDynamicBrushCoverageMark,
): boolean {
  if (leftMark === rightMark) return true;
  if (
    leftMark.x !== rightMark.x || leftMark.y !== rightMark.y
    || leftMark.radiusX !== rightMark.radiusX || leftMark.radiusY !== rightMark.radiusY
    || leftMark.angleRadians !== rightMark.angleRadians || leftMark.alpha !== rightMark.alpha
    || leftMark.color !== rightMark.color
    || leftMark.falloff?.kind !== rightMark.falloff?.kind
    || leftMark.falloff?.exponent !== rightMark.falloff?.exponent
    || leftMark.falloff?.tone !== rightMark.falloff?.tone
    || leftMark.texture?.kind !== rightMark.texture?.kind
  ) return false;
  const leftTextureMap = leftMark.texture?.alphaMap, rightTextureMap = rightMark.texture?.alphaMap;
  if (
    leftTextureMap !== rightTextureMap
    && !(
      leftTextureMap?.revision !== undefined && rightTextureMap?.revision !== undefined
      && Object.is(leftTextureMap.revision, rightTextureMap.revision)
      && leftTextureMap.size === rightTextureMap.size
    )
  ) return false;
  const leftRibbon = leftMark.ribbon, rightRibbon = rightMark.ribbon;
  if (leftRibbon === rightRibbon) return true;
  if (
    !leftRibbon || !rightRibbon
    || leftRibbon.kind !== rightRibbon.kind || leftRibbon.version !== rightRibbon.version
    || leftRibbon.role !== rightRibbon.role || leftRibbon.polygons.length !== rightRibbon.polygons.length
  ) return false;
  for (let pIdx = 0; pIdx < leftRibbon.polygons.length; pIdx += 1) {
    const lPts = leftRibbon.polygons[pIdx]!, rPts = rightRibbon.polygons[pIdx]!;
    if (lPts !== rPts) {
      if (lPts.length !== rPts.length) return false;
      for (let i = 0; i < lPts.length; i += 1) if (lPts[i] !== rPts[i]) return false;
    }
  }
  return true;
}

function committedCoverageMarksEqual(
  left: readonly StudioDynamicBrushCoverageMark[],
  right: readonly StudioDynamicBrushCoverageMark[],
): boolean {
  if (left === right) return true;
  const len = left.length;
  if (len !== right.length) return false;
  if (len === 0) return true;
  if (!singleCoverageMarkEqual(left[0]!, right[0]!)) return false;
  if (len > 1 && !singleCoverageMarkEqual(left[len - 1]!, right[len - 1]!)) return false;
  for (let index = 1; index < len - 1; index += 1) {
    if (!singleCoverageMarkEqual(left[index]!, right[index]!)) return false;
  }
  return true;
}

function readCommittedCoverageCache(
  key: StudioDynamicCoverageCommittedCacheKey,
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
  tactileReliefMode: StudioTactileReliefMode,
): CommittedCoverageCacheEntry | null {
  const variants = committedCoverageCache.get(key);
  const entry = variants?.get(scale);
  if (!entry) return null;
  if (entry.tactileReliefMode !== tactileReliefMode) {
    removeCommittedCoverageCacheEntry(entry);
    return null;
  }
  if (entry.marks !== marks && !entry.verifiedMarks?.has(marks)) {
    if (!committedCoverageMarksEqual(entry.marks, marks)) {
      removeCommittedCoverageCacheEntry(entry);
      return null;
    }
    (entry.verifiedMarks ??= new WeakSet()).add(marks);
  }
  committedCoverageLru.delete(entry);
  committedCoverageLru.set(entry, true);
  return entry;
}

function writeCommittedCoverageCache(
  key: StudioDynamicCoverageCommittedCacheKey,
  marks: readonly StudioDynamicBrushCoverageMark[],
  plan: TilePlan,
  prepared: readonly PreparedTile[],
  tactileReliefMode: StudioTactileReliefMode,
): CommittedCoverageCacheEntry | null {
  const byteBudget = runtimeCommittedCoverageCacheByteBudget();
  if (plan.allocatedBytes <= 0 || plan.allocatedBytes > byteBudget) return null;
  const variants = committedCoverageCache.get(key) ?? new Map();
  const previous = variants.get(plan.scale);
  if (previous) removeCommittedCoverageCacheEntry(previous);
  committedCoverageCache.set(key, variants);
  const entry: CommittedCoverageCacheEntry = {
    key, marks, scale: plan.scale, tactileReliefMode, plan, prepared, verifiedMarks: null,
  };
  variants.set(plan.scale, entry);
  committedCoverageLru.set(entry, true);
  committedCoverageCacheBytes += plan.allocatedBytes;
  evictCommittedCoverageCacheToBudget(byteBudget);
  return variants.get(plan.scale) === entry ? entry : null;
}

/**
 * Releases every retained coverage surface owned by the current Studio JavaScript realm.
 * Studio's editor instance is the lifecycle owner and calls this synchronously during work/auth
 * scope teardown, before a replacement document can retain the previous document's backing store.
 */
export function disposeStudioDynamicCoverageCommittedCache(): void {
  const entries = [...committedCoverageLru.keys()];
  committedCoverageCache.clear();
  committedCoverageLru.clear();
  committedCoverageCacheBytes = 0;
  for (const entry of entries) releasePreparedTiles(entry.prepared);
  trimTileCanvasPool();
  clearStudioBrushTextureStampCache();
  clearStudioBrushSoftFalloffStampCache();
  resetStudioBrushR8GrainRegistry();
}

/** Test/debug alias retained for focused renderer isolation. */
export function clearStudioDynamicCoverageCommittedCache(): void {
  disposeStudioDynamicCoverageCommittedCache();
}

export function studioDynamicCoverageCommittedCacheStats(): Readonly<{
  bytes: number;
  entries: number;
  tiles: number;
}> {
  let entries = 0;
  let tiles = 0;
  for (const variants of committedCoverageCache.values()) {
    entries += variants.size;
    for (const entry of variants.values()) tiles += entry.prepared.length;
  }
  return Object.freeze({
    bytes: committedCoverageCacheBytes,
    entries,
    tiles,
  });
}

type TilePostProcessOptions = {
  readonly brushId?: string;
  readonly physicalMediaProgram?: StudioPhysicalMediaProgramPin;
  readonly enablePhysicalMedia?: boolean;
};

const validatedFrozenMarksCache = new WeakMap<readonly StudioDynamicBrushCoverageMark[], number>();
function markSubObjectIsImmutable(mark: StudioDynamicBrushCoverageMark): boolean {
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

function willReadTilePixels(options: TilePostProcessOptions): boolean {
  if (!options.brushId) return false;
  if (options.enablePhysicalMedia || isPhysicalMediaBridgePin(options.physicalMediaProgram)) return true;
  return getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(options.brushId) !== "none";
}

type ResolvedTilePostProcess = {
  readonly brushId: string;
  readonly wantRelief: boolean;
  readonly rt: ReturnType<typeof getPhysicalMediaBridgeRuntime>;
  readonly vividStrength: number;
};

function resolveTilePostProcess(options: TilePostProcessOptions, surfacePixels: number): ResolvedTilePostProcess | null {
  const { brushId } = options;
  if (!brushId) return null;
  const wantRelief = surfacePixels >= 3 && getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(brushId) !== "none";
  const physicalEnabled = Boolean(options.enablePhysicalMedia || isPhysicalMediaBridgePin(options.physicalMediaProgram));
  const rt = physicalEnabled ? getPhysicalMediaBridgeRuntime() : null;
  if (physicalEnabled && !rt) void preloadPhysicalMediaBridgeRuntime();
  const vividStrength = physicalEnabled ? resolveRecommendedEnhancementsForBrushId(brushId).vividEdgeStrength01 : 0;
  return wantRelief || rt || vividStrength > 0 ? { brushId, wantRelief, rt, vividStrength } : null;
}

function applyTilePostProcesses(
  surfaceContext: StudioCoverageSurfaceContext, surfacePixels: number,
  worldOriginX: number, worldOriginY: number, worldScale: number, postProcess: ResolvedTilePostProcess | null,
  leadMark?: StudioDynamicBrushCoverageMark,
): void {
  if (!postProcess) return;
  if (typeof surfaceContext.getImageData !== "function" || typeof surfaceContext.putImageData !== "function") return;
  const { brushId, wantRelief, rt, vividStrength } = postProcess;
  let img: ImageData;
  try { img = surfaceContext.getImageData(0, 0, surfacePixels, surfacePixels); } catch { return; /* 보안 오염/스텁 캔버스 보호 */ }
  let dirty = false;
  if (wantRelief) {
    try {
      if (applyStudioTactileReliefToImageData(img, { width: surfacePixels, height: surfacePixels, brushIdOrFamily: brushId, worldOriginX, worldOriginY, worldScale })) dirty = true;
    } catch { /* 실물 질감 후처리 실패 시 원본 유지 */ }
  }
  if (rt) {
    try {
      const adapter = { getImageData: () => img, putImageData: (next: ImageData) => { if (next !== img) img.data.set(next.data); dirty = true; } };
      const parsed = leadMark ? parseStudioBrushTextureStampColor(leadMark.color) : null;
      rt.applyPhysicalMediaTileToContext2d(adapter, {
        width: surfacePixels, height: surfacePixels, brushId, worldOriginX, worldOriginY,
        ...(parsed ? { pigmentRgb: [parsed[0], parsed[1], parsed[2]] as const } : leadMark ? { brushColor: leadMark.color } : {}),
        ...(leadMark ? { brushRadiusPx: Math.max(leadMark.radiusX, leadMark.radiusY) * worldScale } : {}),
      });
    } catch { /* 물리 매체 후처리 실패 시 이전 단계 결과 유지 */ }
  }
  if (vividStrength > 0) { try { if (applyVividWatercolorEdgeToImageData(img, vividStrength) > 0) dirty = true; } catch { /* 수채 경계 실패 시 이전 단계 결과 유지 */ } }
  if (dirty) { try { surfaceContext.putImageData(img, 0, 0); } catch { /* 원본 스트로크 보존 */ } }
}

function renderTileMarksToSurfaceContext(
  surfaceContext: StudioCoverageSurfaceContext, bin: TileBin, plan: TilePlan, marks: readonly StudioDynamicBrushCoverageMark[],
  factory: StudioCoverageSurfaceFactory, surfacePixels: number, tilePixels: number, bleedPixels: number,
  postProcess: ResolvedTilePostProcess | null,
): void {
  surfaceContext.setTransform(1, 0, 0, 1, 0, 0);
  surfaceContext.clearRect(0, 0, surfacePixels, surfacePixels);
  if (surfaceContext.globalCompositeOperation !== "source-over") surfaceContext.globalCompositeOperation = "source-over";
  const tx = bleedPixels - bin.tileX * tilePixels, ty = bleedPixels - bin.tileY * tilePixels;
  surfaceContext.setTransform(plan.scale, 0, 0, plan.scale, tx, ty);
  const canDirectTransform = typeof (surfaceContext as { getTransform?: unknown }).getTransform === "function";
  let tileBase: Float64Array | null = null, prevSmooth: boolean | undefined, prevQuality: ImageSmoothingQuality | undefined, dirtyTransform = false;
  const markIndexes = bin.markIndexes, idxCount = markIndexes.length;
  try {
    if (canDirectTransform) {
      TILE_BASE_TRANSFORM_SCRATCH[0] = plan.scale; TILE_BASE_TRANSFORM_SCRATCH[1] = 0;
      TILE_BASE_TRANSFORM_SCRATCH[2] = 0; TILE_BASE_TRANSFORM_SCRATCH[3] = plan.scale;
      TILE_BASE_TRANSFORM_SCRATCH[4] = tx; TILE_BASE_TRANSFORM_SCRATCH[5] = ty;
      tileBase = TILE_BASE_TRANSFORM_SCRATCH;
      if (idxCount > 0) dirtyTransform = true;
      if ("imageSmoothingEnabled" in surfaceContext && surfaceContext.imageSmoothingEnabled !== true) {
        prevSmooth = surfaceContext.imageSmoothingEnabled; surfaceContext.imageSmoothingEnabled = true;
      }
      if ("imageSmoothingQuality" in surfaceContext && surfaceContext.imageSmoothingQuality !== "high") {
        prevQuality = surfaceContext.imageSmoothingQuality; surfaceContext.imageSmoothingQuality = "high";
      }
    }
    for (let i = 0; i < idxCount; i += 1) {
      if (renderStudioDynamicBrushCoverageMark(surfaceContext, marks[markIndexes[i]!]!, 1, factory, tileBase)) dirtyTransform = true;
    }
  } finally {
    if (dirtyTransform) surfaceContext.setTransform(plan.scale, 0, 0, plan.scale, tx, ty);
    if (prevSmooth !== undefined) surfaceContext.imageSmoothingEnabled = prevSmooth;
    if (prevQuality !== undefined) surfaceContext.imageSmoothingQuality = prevQuality;
  }
  applyTilePostProcesses(surfaceContext, surfacePixels, (bin.tileX * tilePixels - bleedPixels) / plan.scale, (bin.tileY * tilePixels - bleedPixels) / plan.scale, plan.scale, postProcess, idxCount > 0 ? marks[markIndexes[0]!] : undefined);
}

function prepareTileSurfaces(
  plan: TilePlan, marks: readonly StudioDynamicBrushCoverageMark[], factory: StudioCoverageSurfaceFactory,
  options: TilePostProcessOptions,
): readonly PreparedTile[] | null {
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const bleedPixels = STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS;
  const surfacePixels = tilePixels + bleedPixels * 2;
  const postProcess = resolveTilePostProcess(options, surfacePixels);
  const needsReadback = postProcess !== null || willReadTilePixels(options);
  const usePool = factory === defaultSurfaceFactory;
  const ctxOpts = needsReadback ? { alpha: true, willReadFrequently: true } : { alpha: true };
  const prepared: PreparedTile[] = [];
  try {
    for (let i = 0; i < plan.bins.length; i += 1) {
      const bin = plan.bins[i]!;
      const surface = usePool ? acquireTileCanvas(surfacePixels, surfacePixels, { willReadFrequently: needsReadback }) : factory(surfacePixels, surfacePixels);
      if (!surface) { releasePreparedTiles(prepared); return null; }
      // Track ownership before any context or rendering operation can fail.
      prepared.push({ tileX: bin.tileX, tileY: bin.tileY, markIndexes: bin.markIndexes, surface });
      const context = surface.getContext("2d", ctxOpts);
      if (!context) { releasePreparedTiles(prepared); return null; }
      renderTileMarksToSurfaceContext(context, bin, plan, marks, factory, surfacePixels, tilePixels, bleedPixels, postProcess);
    }
    return prepared;
  } catch { releasePreparedTiles(prepared); return null; }
}

function compositePreparedTileSurfaces(
  context: StudioDynamicBrushCoverageDestinationContext, prepared: readonly PreparedTile[], plan: TilePlan, opacity: number,
): "rendered" | "partial" | "failed" {
  const tileLogicalSize = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE / plan.scale;
  const inheritedAlpha = clampAlpha(context.globalAlpha);
  let destinationStarted = false;
  try {
    context.save();
    context.globalAlpha = inheritedAlpha * opacity;
    for (const tile of prepared) {
      destinationStarted = true;
      context.drawImage(tile.surface, STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS, STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS, STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE, STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE, tile.tileX * tileLogicalSize, tile.tileY * tileLogicalSize, tileLogicalSize, tileLogicalSize);
    }
    context.restore();
    return "rendered";
  } catch {
    try { context.restore(); } catch { /* preserve fail-closed result if restore throws */ }
    return destinationStarted ? "partial" : "failed";
  }
}

type StudioCommittedCoverageStreamingResult =
  | Readonly<{ status: "rendered"; peakAllocatedBytes: number }>
  | Readonly<{ status: "failed" | "partial"; reason: "surface-render-failed" | "destination-composite-failed" }>;

/**
 * Renders an arbitrarily large committed tile plan through one reusable tile surface.
 *
 * Tile cores do not overlap at the destination, so setting inherited alpha × element opacity once
 * for the complete loop preserves the stroke-local bounded-flow contract. The bleed area remains
 * source-only antialias padding and is cropped from every draw. No dab is replayed directly and no
 * per-dab element opacity is introduced.
 */
function compositeCommittedCoverageStreaming(
  context: StudioDynamicBrushCoverageDestinationContext, marks: readonly StudioDynamicBrushCoverageMark[],
  plan: TilePlan, opacity: number, factory: StudioCoverageSurfaceFactory, options: TilePostProcessOptions,
): StudioCommittedCoverageStreamingResult {
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const bleedPixels = STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS;
  const surfacePixels = tilePixels + bleedPixels * 2;
  const peakAllocatedBytes = surfacePixels * surfacePixels * 4;
  const postProcess = resolveTilePostProcess(options, surfacePixels);
  const needsReadback = postProcess !== null || willReadTilePixels(options);
  let [destinationStarted, destinationSaved] = [false, false];
  let phase: "surface" | "destination" = "surface";
  let surface: StudioCoverageSurface | null = null;
  try {
    surface = factory === defaultSurfaceFactory ? acquireTileCanvas(surfacePixels, surfacePixels, { willReadFrequently: needsReadback }) : factory(surfacePixels, surfacePixels);
    const surfaceContext = surface?.getContext("2d", needsReadback ? { alpha: true, willReadFrequently: true } : { alpha: true });
    if (!surface || !surfaceContext) return { status: "failed", reason: "surface-render-failed" };
    phase = "destination";
    context.save();
    destinationSaved = true;
    context.globalAlpha = clampAlpha(context.globalAlpha) * opacity;
    const tileLogicalSize = tilePixels / plan.scale;
    for (let i = 0; i < plan.bins.length; i += 1) {
      const bin = plan.bins[i]!;
      phase = "surface";
      renderTileMarksToSurfaceContext(surfaceContext, bin, plan, marks, factory, surfacePixels, tilePixels, bleedPixels, postProcess);
      phase = "destination";
      destinationStarted = true;
      context.drawImage(surface, bleedPixels, bleedPixels, tilePixels, tilePixels, bin.tileX * tileLogicalSize, bin.tileY * tileLogicalSize, tileLogicalSize, tileLogicalSize);
    }
    context.restore();
    destinationSaved = false;
    return { status: "rendered", peakAllocatedBytes };
  } catch {
    if (destinationSaved) try { context.restore(); } catch { /* preserve fail-closed result */ }
    const reason = phase === "destination" ? "destination-composite-failed" : "surface-render-failed";
    return destinationStarted ? { status: "partial", reason } : { status: "failed", reason };
  } finally {
    if (surface) releaseTileCanvas(surface);
  }
}

/**
 * Renders v2 coverage. Rejected/unavailable results are returned before destination mutation.
 * They deliberately do not authorize a same-operation renderer substitution: the caller keeps
 * the immutable source and may select a different renderer only for a later operation. A partial
 * destination failure remains explicit so a completed prefix cannot be double-painted.
 */
export function renderStudioDynamicBrushCoverage(
  context: StudioDynamicBrushCoverageDestinationContext,
  marks: readonly StudioDynamicBrushCoverageMark[],
  options: StudioDynamicBrushCoverageRenderOptions,
): StudioDynamicBrushCoverageRenderResult {
  const opacity = clampAlpha(options.opacity);
  if (marks.length === 0 || opacity <= 0) return { status: "empty" };
  const frozenMarks = Object.isFrozen(marks);
  if (!frozenMarks || validatedFrozenMarksCache.get(marks) !== marks.length) {
    let allImmutable = frozenMarks;
    for (let i = 0; i < marks.length; i += 1) {
      const candidate = marks[i]!;
      if (!markIsValid(candidate)) return { status: "rejected", reason: "invalid-mark" };
      if (allImmutable && !markSubObjectIsImmutable(candidate)) allImmutable = false;
    }
    if (allImmutable) validatedFrozenMarksCache.set(marks, marks.length);
  }
  const cacheKey = !options.activeDraft ? options.committedCacheKey : undefined;
  const tactileReliefMode = cacheKey ? resolveCommittedCoverageReliefMode(options.brushId) : "off";
  const scales = candidateScales(context, options.activeDraft);
  let selectedPlan: TilePlan | null = null;
  let selectedCacheEntry: CommittedCoverageCacheEntry | null = null;
  if (cacheKey) {
    for (const scale of scales) {
      const cached = readCommittedCoverageCache(cacheKey, marks, scale, tactileReliefMode);
      if (cached) { selectedCacheEntry = cached; selectedPlan = cached.plan; break; }
    }
  }
  const byteBudget = options.activeDraft ? STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET : STUDIO_DYNAMIC_COVERAGE_COMMITTED_BYTE_BUDGET;
  const tileMarkReferenceBudget = options.activeDraft ? STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET : STUDIO_DYNAMIC_COVERAGE_COMMITTED_TILE_MARK_REFERENCE_BUDGET;
  const factory = options.surfaceFactory ?? defaultSurfaceFactory;
  let lastFailure: "surface-budget" | "tile-mark-budget" = "surface-budget";
  for (const scale of scales) {
    if (selectedCacheEntry) break;
    if (!options.activeDraft) {
      // Build one compact fixed-width index up front to avoid pointer-up boxed reference spikes.
      const committedPlan = planCommittedStreamingTilesAtScale(marks, scale);
      if (!committedPlan) return { status: "rejected", reason: "planning-failed" };
      if (committedPlan.allocatedBytes <= byteBudget && committedPlan.tileMarkReferences <= tileMarkReferenceBudget) {
        selectedPlan = committedPlan; break;
      }
      const streamed = compositeCommittedCoverageStreaming(context, marks, committedPlan, opacity, factory, options);
      if (streamed.status !== "rendered") {
        return streamed.status === "partial" ? { status: "partial", reason: streamed.reason } : { status: "unavailable", reason: "surface-render-failed" };
      }
      return { status: "rendered", scale: committedPlan.scale, tileCount: committedPlan.bins.length, allocatedBytes: streamed.peakAllocatedBytes, tileMarkReferences: committedPlan.tileMarkReferences };
    }
    const candidate = planTilesAtScale(marks, scale, byteBudget, tileMarkReferenceBudget);
    if (candidate === "surface-budget" || candidate === "tile-mark-budget") { lastFailure = candidate; continue; }
    selectedPlan = candidate; break;
  }
  if (!selectedPlan) return { status: "rejected", reason: lastFailure };
  const prepared = selectedCacheEntry?.prepared ?? prepareTileSurfaces(selectedPlan, marks, factory, options);
  if (!prepared) return { status: "unavailable", reason: options.surfaceFactory ? "surface-render-failed" : "surface-unavailable" };
  let retainedByCache = selectedCacheEntry !== null;
  if (!retainedByCache && cacheKey) retainedByCache = writeCommittedCoverageCache(cacheKey, marks, selectedPlan, prepared, tactileReliefMode) !== null;
  const composite = compositePreparedTileSurfaces(context, prepared, selectedPlan, opacity);
  if (!retainedByCache) releasePreparedTiles(prepared);
  if (composite !== "rendered") return composite === "partial" ? { status: "partial", reason: "destination-composite-failed" } : { status: "unavailable", reason: "surface-render-failed" };
  return { status: "rendered", scale: selectedPlan.scale, tileCount: selectedPlan.bins.length, allocatedBytes: selectedPlan.allocatedBytes, tileMarkReferences: selectedPlan.tileMarkReferences };
}

/** Frozen direct compositor used only when an omitted/legacy paint model selects it up front. */
export function renderStudioDynamicBrushLegacyMarks(
  context: StudioDynamicBrushLegacyDestinationContext, marks: readonly StudioDynamicBrushCoverageMark[],
  opacity: number, textureSurfaceFactory: StudioBrushTextureStampSurfaceFactory = defaultSurfaceFactory,
): void {
  context.save();
  const inheritedAlpha = clampAlpha(context.globalAlpha), strokeOpacity = clampAlpha(opacity);
  for (const mark of marks) {
    if (mark.alpha <= 0) continue;
    renderStudioDynamicBrushCoverageMark(context, mark, inheritedAlpha * strokeOpacity, textureSurfaceFactory);
  }
  context.restore();
}
