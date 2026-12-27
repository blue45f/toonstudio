/**
 * Append-only live surface for versioned dynamic brushes.
 *
 * Causal-v2 pointer frames consume only the unseen accepted-sample suffix. Brushes without that
 * pipeline (imported brushes, older snapshots) place stamps and taper from the whole path, so a
 * growing stroke paints only the stamps a longer path cannot move, without the end taper.
 * Pointer-up adds the missing stamps, or redraws the stroke when the finished path changed any.
 *
 * Material planning is deliberately shared with the committed bounded-flow renderer. If the
 * current tip/grain/dual/layer/flow combination cannot produce a bounded mark plan, this renderer
 * reports an explicit rejection while retaining the accepted source/pixels for the host's
 * explicit cancellation or next-operation decision.
 */

import { unionPresentationPixelRects, type PresentationPixelRect } from "./studio-live-presentation-pixel-rect";

import {
  isStudioDynamicBrushCausalDepositPipeline,
  normalizeStudioBrushDynamicsSettings,
  planNormalizedStudioDynamicBrushDabs,
  serializeStudioBrushDynamicsSettingsCanonical,
  STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE,
  studioDynamicBrushDepositPipelineUsesContinuation,
  studioBrushDynamicsSeedFromKey,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../brush/studio-brush-dynamics";
import { studioBrushGrainSamplesImage } from "../brush/studio-brush-material-dynamics";
import {
  countStudioDynamicBrushMarksPerDab,
  planStudioDynamicBrushRenderBudget,
  selectStudioDynamicBrushCausalStampGrid,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
  studioDynamicBrushCausalStampGridRuleOf,
  type StudioDynamicBrushAcceptedPrefixReceipt,
  type StudioDynamicBrushRenderStampGrid,
} from "../brush/studio-brush-render-budget";
import {
  studioBrushSymmetryTransforms,
  studioDynamicBrushDabVariationsFromTransforms,
  transformStudioBrushSymmetryPoint,
  type StudioBrushSymmetrySpec,
  type StudioBrushSymmetryTransform,
} from "../brush/studio-brush-symmetry";
import {
  resolveStudioDynamicBrushMaterialIdentity,
  studioDryMediaDynamicBridgeMarkMultiplier,
  type StudioDynamicBrushMaterialIdentity,
} from "../brush/studio-dry-media-dynamic-bridge";
import {
  studioDryMediaUnionRibbonCarrierOwnsMaterial,
} from "../brush/studio-dry-media-union-ribbon-carrier";
import { resolveStudioPaperBrushResponse, resolveStudioPaperBrushMedium } from "../brush/studio-paper-brush-response";
import {
  resolveStudioDocumentPaperSurface,
  studioPaperGranulationIsActive,
  type StudioPaperGranulationSettings,
  type StudioPaperSurfaceSettings,
} from "../brush/studio-paper-granulation-runtime";
import {
  normalizeStudioPaperSubstrateModel,
  studioPaperUsesContactTooth,
} from "../brush/studio-paper-substrate-model";
import { isStudioBoundedFlowPaintModelCompatible } from "../brush/studio-stroke-paint-model";
import {
  appendStudioCausalDynamicBrushDepositsV2,
  appendStudioCausalDynamicBrushDepositsV3,
  beginStudioCausalDynamicBrushDepositV2,
  beginStudioCausalDynamicBrushDepositV3,
  planStudioCausalDynamicBrushDepositSegmentsV3,
  planStudioCausalDynamicBrushDepositsV2,
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
  studioCausalDynamicBrushBeginDabs,
  type StudioCausalDynamicBrushDepositStateV2,
  type StudioCausalDynamicBrushDepositStateV3,
} from "../workspace/causal-dynamic-brush-deposit";
import {
  studioCompetitorSpecialtyRibbonCarrierOwnsMaterial,
} from "../workspace/competitor-specialty-ribbon-carrier";
import {
  STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
  planStudioDynamicBrushCoverageMarks,
  renderStudioDynamicBrushCoverageMark,
  resolveStudioDynamicBrushCoverageBudgetContract,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMarkPlan,
  type StudioDynamicBrushCoverageMarkPlanInput,
  type StudioDynamicBrushSegmentedDabVariation,
} from "../studio-dynamic-brush-coverage-renderer";
import {
  acquireStudioLowLatencyCanvas2dContext,
  resolveStudioLiveSurfaceDevicePixelRatio,
  STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS,
} from "../studio-low-latency-canvas";
import { studioProfessionalShelfRibbonCarrierOwnsMaterial } from "../workspace/professional-shelf-ribbon-carrier";
import { studioSplatterOriginAnchorMarkCount } from "../workspace/splatter-origin-anchor";
import { studioWebDrawingKitOwnsStrokeGeometry, planStudioWebDrawingKitOwnedDabs, recommendStudioWebDrawingLiveMaxDabs, sliceStudioDynamicDabsForLiveFrame } from "../workspace/web-drawing-stroke-bridge";
import { appendPaintTubeMarkPolygons, computePaintTubeDirtyPixelRect, createPaintTubeCacheFromMarks, drawPaintTubeDirtyRegion, type PaintTubeIncrementalCache } from "./studio-live-paint-tube-cache";
import { recordStudioReliefTiles, studioClipReliefPreviewTile, studioCopyExactReliefPreview, studioLiveReliefPreviewKey } from "./studio-live-dynamic-relief-preview-receipt";
import type { StudioPaperMediumV1 } from "../brush/studio-paper-media-profile";
import type { DrawEl } from "../studio-element-model";
import type { StudioLiveInkSurface } from "./studio-live-ink-overlay";
import type { StudioPaperSubstrateModel } from "../brush/studio-paper-substrate-model";
import { drawCanvasRectWithStudioTactileRelief, getStudioTactileReliefMode, resolveStudioTactileReliefProfileForBrush } from "../brush/studio-tactile-physical-relief-runtime";
import { CoverageIdleParkController, LivePreviewTailController, commitFixedStampBatch, createKitSuffixScratch, planFixedStampBatch, prepareKitSuffixViews, reindexKitSuffixDabs, type FixedStampIncrementalCursor, type KitSuffixScratch } from "./studio-live-dynamic-brush-incremental";
import { cancelStudioLiveOverlayFrame, clearStudioLiveOverlayCanvas, releaseStudioLiveOverlayCanvas } from "./studio-live-overlay-canvas-cleanup";

const POINT_EPSILON = 1e-6;
const MAX_LEGACY_LIVE_DABS = STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.max;
const MAX_COORDINATE_ABS = 1_000_000_000;

export interface StudioLiveDynamicBrushOverlayCanvases {
  /** Full-opacity stroke-local coverage accumulator. This surface is never presented directly. */
  readonly activeCanvas: HTMLCanvasElement;
  /** Canvas2D-alpha-composited live pixels presented above the retained scene. */
  readonly presentationCanvas: HTMLCanvasElement;
  readonly settledCanvas: HTMLCanvasElement;
}

export type StudioLiveDynamicBrushUnavailableReason =
  | "surface-unavailable"
  | "surface-budget"
  | "surface-render";

export type StudioLiveDynamicBrushRejectedReason =
  | "unsupported-style"
  | "stroke-identity"
  | "source-prefix"
  | "invalid-sample"
  | "dab-budget"
  | "mark-budget"
  | "material-plan";

export type StudioLiveDynamicBrushFailureReason =
  | StudioLiveDynamicBrushUnavailableReason
  | StudioLiveDynamicBrushRejectedReason;

export type StudioLiveDynamicBrushOperationFailure =
  | {
      readonly status: "unavailable";
      readonly reason: StudioLiveDynamicBrushUnavailableReason;
    }
  | {
      readonly status: "rejected";
      readonly reason: StudioLiveDynamicBrushRejectedReason;
    };

function dynamicBrushOperationFailure(
  reason: StudioLiveDynamicBrushFailureReason,
): StudioLiveDynamicBrushOperationFailure {
  return reason === "surface-unavailable"
    || reason === "surface-budget"
    || reason === "surface-render"
    ? { status: "unavailable", reason }
    : { status: "rejected", reason };
}

export type StudioLiveDynamicBrushBeginResult =
  | {
      readonly status: "started";
      readonly dabCount: number;
      readonly markCount: number;
    }
  | StudioLiveDynamicBrushOperationFailure;

export type StudioLiveDynamicBrushAppendResult =
  | {
      readonly status: "appended" | "noop";
      readonly consumedSourcePoints: number;
      readonly appendedDabs: number;
      readonly appendedMarks: number;
      readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
    }
  | StudioLiveDynamicBrushOperationFailure;

export type StudioLiveDynamicBrushEndResult =
  | {
      readonly status: "settled";
      readonly dabCount: number;
      readonly markCount: number;
      readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
    }
  | StudioLiveDynamicBrushOperationFailure;

interface DynamicSourceSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly speed: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
}

interface DetachedDynamicStrokeStyle {
  readonly strokeId: string;
  readonly brushId: string;
  readonly materialIdentity: StudioDynamicBrushMaterialIdentity;
  readonly color: string;
  readonly width: number;
  readonly opacity: number;
  readonly erasing: boolean;
  readonly seed: number;
  readonly dynamics: NormalizedStudioBrushDynamicsSettings;
  readonly sourceDynamics: DrawEl["brushDynamics"];
  readonly dynamicsSignature: string;
  readonly symmetry: StudioBrushSymmetrySpec;
  readonly symmetrySignature: string;
  readonly transforms: readonly StudioBrushSymmetryTransform[];
  readonly strokeOrigins: readonly Readonly<{ x: number; y: number }>[];
  /**
   * 이 도구의 종이 반응 + 스트로크 시작 시점의 문서 종이. 획을 그리는 도중 문서 종이가 바뀌어도
   * 라이브 프리픽스와 커밋 결과가 갈라지지 않도록 시작 시 한 번 확정한다.
   */
  readonly paper?: Readonly<{
    readonly response: StudioPaperGranulationSettings;
    readonly surface: StudioPaperSurfaceSettings;
    /** 획이 태어날 때 얼린 substrate 세대. 라이브 프리픽스와 커밋이 갈라지지 않게 함께 옮긴다. */
    readonly model?: StudioPaperSubstrateModel;
    /** 극성 taxonomy상의 상호작용 매체. `model`이 있을 때만 채워진다. */
    readonly medium?: StudioPaperMediumV1;
  }>;
}

interface DynamicStrokeSource {
  readonly points: number[];
  readonly pressures: number[];
  readonly tangentialPressures: number[];
  readonly speeds: number[];
  readonly tiltXs: number[];
  readonly tiltYs: number[];
  readonly twists: number[];
}

interface ActiveDynamicStroke {
  readonly style: DetachedDynamicStrokeStyle;
  readonly source: DynamicStrokeSource;
  /** Version matches the persisted causal-v2 or segmented causal-v3 pipeline exactly. */
  causalState?:
    | StudioCausalDynamicBrushDepositStateV2
    | StudioCausalDynamicBrushDepositStateV3;
  consumedSourcePoints: number;
  previousSample: DynamicSourceSample;
  totalDistance: number;
  distanceSinceLastDab: number;
  nextDabIndex: number;
  lastSpacing: number;
  markCount: number;
  /** Stroke-wide sum of immutable R8 alpha-map receipts across incremental suffix plans. */
  r8AlphaMapBytes: number;
  acceptedCausalDabCount: number;
  plannedCausalDabCount: number;
  acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
  stampGrid: StudioDynamicBrushRenderStampGrid;
  transitionedFromTap: boolean;
  /** Last globally admitted causal dab, retained as one-station geometry context for dry media. */
  lastAcceptedCausalDab?: StudioDynamicBrushDab;
  /** Prefix-stable union geometry; suffix planning appends without rebuilding causal history. */
  dryMediaUnionAccumulator?: DryMediaUnionAccumulator;
  /** Translucent ribbon coverage alpha moved to presentation/settle composite so active canvas stays opaque. */
  ribbonCoverageAlpha?: number;
  /** Incremental multi-layer contour cache for paint-tube dirty-rect redraw. */
  paintTubeCache?: PaintTubeIncrementalCache;
  /** Accumulated document-space coverage marks for zero-replan settled handoff. */
  retainedMarks?: StudioDynamicBrushCoverageMark[];
  /** 획 전체로 자리를 정하는 브러시가 그리는 동안 찍은 도장. */
  fixedStamps?: StudioDynamicBrushDab[];
  fixedStampCursor?: FixedStampIncrementalCursor;
  kitSuffixScratch?: KitSuffixScratch;
  growingDynamics?: NormalizedStudioBrushDynamicsSettings;
}

interface SettledDynamicStroke {
  readonly style: DetachedDynamicStrokeStyle;
  readonly source: DynamicStrokeSource;
  cachedMarks?: readonly StudioDynamicBrushCoverageMark[];
}

interface ExactDynamicPlan {
  readonly dabCount: number;
  readonly lastDab?: StudioDynamicBrushDab;
  readonly marks: readonly StudioDynamicBrushCoverageMark[];
  readonly stampGrid: StudioDynamicBrushRenderStampGrid;
  readonly r8AlphaMapBytes: number;
  readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
}

type DryMediaUnionRibbon = Extract<
  NonNullable<StudioDynamicBrushCoverageMark["ribbon"]>,
  { readonly kind: "dry-media-union-ribbon-polygon" }
>;

interface DryMediaUnionAccumulatorEntry {
  readonly color: string;
  /**
   * Stroke-constant union alpha captured from the first planned mark. The carrier emits opaque
   * stroke-local coverage today, but the accumulator must not assume that: a snapshot that forced
   * alpha back to 1 would make replay/settle composite darker than the live suffix fills whenever
   * a future carrier version ships flow-scaled unions.
   */
  readonly alpha: number;
  readonly ribbonVersion: DryMediaUnionRibbon["version"];
  readonly polygons: Array<readonly number[]>;
  minimumX: number;
  minimumY: number;
  maximumX: number;
  maximumY: number;
}

interface DryMediaUnionAccumulator {
  readonly entries: DryMediaUnionAccumulatorEntry[];
}

function dryMediaUnionPolygonBounds(
  polygons: readonly (readonly number[])[],
): Readonly<{
  minimumX: number;
  minimumY: number;
  maximumX: number;
  maximumY: number;
}> | null {
  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (const polygon of polygons) {
    const len = polygon.length;
    if (len < 6 || len % 2 !== 0) return null;
    for (let index = 0; index < len; index += 2) {
      const x = polygon[index]!;
      const y = polygon[index + 1]!;
      if (x < minimumX) minimumX = x;
      if (x > maximumX) maximumX = x;
      if (y < minimumY) minimumY = y;
      if (y > maximumY) maximumY = y;
    }
  }
  return maximumX > minimumX && maximumY > minimumY
    ? { minimumX, minimumY, maximumX, maximumY }
    : null;
}

function quantizeDryMediaUnionCoordinate(value: number): number {
  return Math.round(
    clamp(value, -MAX_COORDINATE_ABS, MAX_COORDINATE_ABS) * 10_000,
  ) / 10_000;
}

/** @internal exported for the colocated overlay contract test only. */
export function createDryMediaUnionAccumulator(
  marks: readonly StudioDynamicBrushCoverageMark[],
): DryMediaUnionAccumulator | null {
  if (marks.length === 0) return null;
  const entries: DryMediaUnionAccumulatorEntry[] = [];
  for (const mark of marks) {
    const ribbon = mark.ribbon;
    if (
      ribbon?.kind !== "dry-media-union-ribbon-polygon"
      || ribbon.role !== "stroke-union"
      || mark.alpha <= 0
    ) return null;
    const bounds = dryMediaUnionPolygonBounds(ribbon.polygons);
    if (!bounds) return null;
    entries.push({
      color: mark.color,
      alpha: mark.alpha,
      ribbonVersion: ribbon.version,
      polygons: [...ribbon.polygons],
      ...bounds,
    });
  }
  return { entries };
}

/** @internal exported for the colocated overlay contract test only. */
export function appendDryMediaUnionAccumulator(
  accumulator: DryMediaUnionAccumulator,
  suffixMarks: readonly StudioDynamicBrushCoverageMark[],
): boolean {
  if (suffixMarks.length !== accumulator.entries.length) return false;
  const pending: Array<Readonly<{
    polygons: readonly (readonly number[])[];
    minimumX: number;
    minimumY: number;
    maximumX: number;
    maximumY: number;
  }>> = [];
  for (const [index, mark] of suffixMarks.entries()) {
    const entry = accumulator.entries[index];
    const ribbon = mark.ribbon;
    if (
      !entry
      // A union stroke owns one immutable colour and one stroke-local alpha. A suffix that
      // changes either is a planner contract violation, so the caller fails closed instead of
      // recording a snapshot that would settle differently from the already-presented fills.
      || ribbon?.kind !== "dry-media-union-ribbon-polygon"
      || ribbon.role !== "stroke-union"
      || ribbon.version !== entry.ribbonVersion
      || mark.alpha !== entry.alpha
      || mark.color !== entry.color
    ) return false;
    const bounds = dryMediaUnionPolygonBounds(ribbon.polygons);
    if (!bounds) return false;
    pending.push({ polygons: ribbon.polygons, ...bounds });
  }
  for (const [index, suffix] of pending.entries()) {
    const entry = accumulator.entries[index]!;
    entry.polygons.push(...suffix.polygons);
    entry.minimumX = Math.min(entry.minimumX, suffix.minimumX);
    entry.minimumY = Math.min(entry.minimumY, suffix.minimumY);
    entry.maximumX = Math.max(entry.maximumX, suffix.maximumX);
    entry.maximumY = Math.max(entry.maximumY, suffix.maximumY);
  }
  return true;
}

/**
 * Materializes the cumulative union as canonical coverage marks.
 *
 * The polygon list is shallow-copied so a retained snapshot stays immutable while later pointer
 * frames keep appending suffix contours to the live accumulator. Incremental appends never call
 * this (they only need the entry count), so the copy runs once per stroke start and replay.
 *
 * @internal exported for the colocated overlay contract test only.
 */
export function snapshotDryMediaUnionAccumulator(
  accumulator: DryMediaUnionAccumulator,
): readonly StudioDynamicBrushCoverageMark[] {
  return accumulator.entries.map((entry) => ({
    x: quantizeDryMediaUnionCoordinate((entry.minimumX + entry.maximumX) / 2),
    y: quantizeDryMediaUnionCoordinate((entry.minimumY + entry.maximumY) / 2),
    radiusX: quantizeDryMediaUnionCoordinate(
      Math.max(0.25, (entry.maximumX - entry.minimumX) / 2),
    ),
    radiusY: quantizeDryMediaUnionCoordinate(
      Math.max(0.25, (entry.maximumY - entry.minimumY) / 2),
    ),
    angleRadians: 0,
    alpha: entry.alpha,
    color: entry.color,
    ribbon: {
      kind: "dry-media-union-ribbon-polygon",
      version: entry.ribbonVersion,
      role: "stroke-union",
      polygons: [...entry.polygons],
    },
  }));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function finiteCoordinate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, -MAX_COORDINATE_ABS, MAX_COORDINATE_ABS)
    : null;
}

function rotatedEllipseExtent(
  radiusX: number,
  radiusY: number,
  angleRadians: number,
): Readonly<{ x: number; y: number }> {
  const cosine = Math.cos(angleRadians);
  const sine = Math.sin(angleRadians);
  return {
    x: Math.hypot(radiusX * cosine, radiusY * sine),
    y: Math.hypot(radiusX * sine, radiusY * cosine),
  };
}

function presentationRectForMarks(
  marks: readonly StudioDynamicBrushCoverageMark[],
  surface: StudioLiveInkSurface,
  dpr: number,
  canvas: Pick<HTMLCanvasElement, "width" | "height">,
): PresentationPixelRect | null {
  let minimumDocumentX = Number.POSITIVE_INFINITY;
  let minimumDocumentY = Number.POSITIVE_INFINITY;
  let maximumDocumentX = Number.NEGATIVE_INFINITY;
  let maximumDocumentY = Number.NEGATIVE_INFINITY;
  for (const mark of marks) {
    if (
      mark.ribbon?.role === "stroke-union"
      && Number.isFinite(mark.x)
      && Number.isFinite(mark.y)
      && Number.isFinite(mark.radiusX)
      && Number.isFinite(mark.radiusY)
      && mark.radiusX >= 0
      && mark.radiusY >= 0
    ) {
      minimumDocumentX = Math.min(minimumDocumentX, mark.x - mark.radiusX);
      minimumDocumentY = Math.min(minimumDocumentY, mark.y - mark.radiusY);
      maximumDocumentX = Math.max(maximumDocumentX, mark.x + mark.radiusX);
      maximumDocumentY = Math.max(maximumDocumentY, mark.y + mark.radiusY);
      continue;
    }
    if (mark.ribbon) {
      for (const polygon of mark.ribbon.polygons) {
        const len = polygon.length;
        for (let index = 0; index < len; index += 2) {
          const x = polygon[index];
          const y = polygon[index + 1];
          if (x === undefined || y === undefined) continue;
          minimumDocumentX = Math.min(minimumDocumentX, x);
          minimumDocumentY = Math.min(minimumDocumentY, y);
          maximumDocumentX = Math.max(maximumDocumentX, x);
          maximumDocumentY = Math.max(maximumDocumentY, y);
        }
      }
      continue;
    }
    const radiusX = Math.max(0, mark.radiusX);
    const radiusY = Math.max(0, mark.radiusY);
    const cosine = Math.cos(mark.angleRadians);
    const sine = Math.sin(mark.angleRadians);
    // Texture stamps are rotated rectangles, not ellipses. Use the complete corner footprint so
    // a dirty presentation crop never omits a grain texel that the committed tile path retains.
    const extent = mark.texture
      ? {
          x: Math.abs(radiusX * cosine) + Math.abs(radiusY * sine),
          y: Math.abs(radiusX * sine) + Math.abs(radiusY * cosine),
        }
      : rotatedEllipseExtent(radiusX, radiusY, mark.angleRadians);
    minimumDocumentX = Math.min(minimumDocumentX, mark.x - extent.x);
    minimumDocumentY = Math.min(minimumDocumentY, mark.y - extent.y);
    maximumDocumentX = Math.max(maximumDocumentX, mark.x + extent.x);
    maximumDocumentY = Math.max(maximumDocumentY, mark.y + extent.y);
  }
  if (
    !Number.isFinite(minimumDocumentX)
    || !Number.isFinite(minimumDocumentY)
    || !Number.isFinite(maximumDocumentX)
    || !Number.isFinite(maximumDocumentY)
  ) return null;

  const scale = dpr * surface.documentScale;
  const translateX = surface.flipX
    ? (surface.documentWidth * surface.documentScale - surface.left) * dpr
    : -surface.left * dpr;
  const translateY = -surface.top * dpr;
  const firstPixelX = (surface.flipX ? -scale : scale) * minimumDocumentX + translateX;
  const secondPixelX = (surface.flipX ? -scale : scale) * maximumDocumentX + translateX;
  const firstPixelY = scale * minimumDocumentY + translateY;
  const secondPixelY = scale * maximumDocumentY + translateY;
  // Canvas antialiasing and filtered alpha-map samples may touch the next pixel outside the
  // analytic footprint. Three physical pixels cover that fringe without turning an append into a
  // full-surface presentation copy.
  const fringe = 3;
  const minimumPixelX = Math.max(
    0,
    Math.floor(Math.min(firstPixelX, secondPixelX)) - fringe,
  );
  const minimumPixelY = Math.max(
    0,
    Math.floor(Math.min(firstPixelY, secondPixelY)) - fringe,
  );
  const maximumPixelX = Math.min(
    canvas.width,
    Math.ceil(Math.max(firstPixelX, secondPixelX)) + fringe,
  );
  const maximumPixelY = Math.min(
    canvas.height,
    Math.ceil(Math.max(firstPixelY, secondPixelY)) + fringe,
  );
  const width = maximumPixelX - minimumPixelX;
  const height = maximumPixelY - minimumPixelY;
  return width > 0 && height > 0
    ? {
        x: minimumPixelX,
        y: minimumPixelY,
        width,
        height,
      }
    : null;
}

function detachedSymmetry(value: DrawEl["symmetry"]): StudioBrushSymmetrySpec {
  return value
    ? {
        type: value.type,
        centerX: finiteNumber(value.centerX, 0),
        centerY: finiteNumber(value.centerY, 0),
        radialCount: value.radialCount,
      }
    : { type: "none", centerX: 0, centerY: 0 };
}

function sourceSampleAt(
  element: DrawEl,
  index: number,
  fallbackPressure: number
): DynamicSourceSample | null {
  const x = finiteCoordinate(element.points[index * 2]);
  const y = finiteCoordinate(element.points[index * 2 + 1]);
  if (x === null || y === null) return null;
  return {
    x,
    y,
    pressure: clamp01(finiteNumber(element.pressures?.[index], fallbackPressure)),
    tangentialPressure: clamp(
      finiteNumber(element.tangentialPressures?.[index], 0),
      -1,
      1,
    ),
    speed: clamp(finiteNumber(element.speeds?.[index], 0), 0, 64),
    tiltX: clamp(finiteNumber(element.tiltXs?.[index], 0), -90, 90),
    tiltY: clamp(finiteNumber(element.tiltYs?.[index], 0), -90, 90),
    twist: clamp(finiteNumber(element.twists?.[index], 0), 0, 359),
  };
}

function appendSourceSample(source: DynamicStrokeSource, sample: DynamicSourceSample): void {
  source.points.push(sample.x, sample.y);
  source.pressures.push(sample.pressure);
  source.tangentialPressures.push(sample.tangentialPressure);
  source.speeds.push(sample.speed);
  source.tiltXs.push(sample.tiltX);
  source.tiltYs.push(sample.tiltY);
  source.twists.push(sample.twist);
}

function detachedSource(source: DynamicStrokeSource): DynamicStrokeSource {
  return {
    points: [...source.points],
    pressures: [...source.pressures],
    tangentialPressures: [...source.tangentialPressures],
    speeds: [...source.speeds],
    tiltXs: [...source.tiltXs],
    tiltYs: [...source.tiltYs],
    twists: [...source.twists],
  };
}

function dynamicSourceFromElement(
  element: DrawEl,
  fallbackPressure: number,
): DynamicStrokeSource | null {
  const source: DynamicStrokeSource = {
    points: [],
    pressures: [],
    tangentialPressures: [],
    speeds: [],
    tiltXs: [],
    tiltYs: [],
    twists: [],
  };
  const total = Math.floor(element.points.length / 2);
  for (let index = 0; index < total; index += 1) {
    const sample = sourceSampleAt(element, index, fallbackPressure);
    if (!sample) return null;
    appendSourceSample(source, sample);
  }
  return source;
}

function dynamicSourceMatchesElement(
  source: DynamicStrokeSource,
  element: DrawEl,
  fallbackPressure: number,
): boolean {
  const total = Math.floor(element.points.length / 2);
  if (source.points.length !== total * 2) return false;
  for (let index = 0; index < total; index += 1) {
    const sample = sourceSampleAt(element, index, fallbackPressure);
    if (!sample) return false;
    if (
      source.points[index * 2] !== sample.x
      || source.points[index * 2 + 1] !== sample.y
      || source.pressures[index] !== sample.pressure
      || source.tangentialPressures[index] !== sample.tangentialPressure
      || source.speeds[index] !== sample.speed
      || source.tiltXs[index] !== sample.tiltX
      || source.tiltYs[index] !== sample.tiltY
      || source.twists[index] !== sample.twist
    ) return false;
  }
  return true;
}

function dynamicStyleForSourceOrigin(
  style: DetachedDynamicStrokeStyle,
  source: DynamicStrokeSource,
): DetachedDynamicStrokeStyle | null {
  const firstX = finiteCoordinate(source.points[0]);
  const firstY = finiteCoordinate(source.points[1]);
  if (firstX === null || firstY === null) return null;
  return {
    ...style,
    strokeOrigins: style.transforms.map((transform) => {
      const [x, y] = transformStudioBrushSymmetryPoint(firstX, firstY, transform);
      return Object.freeze({ x, y });
    }),
  };
}

function segmentedDabCount(
  segments: readonly (readonly StudioDynamicBrushDab[])[],
): number {
  return segments.reduce((count, segment) => count + segment.length, 0);
}

function lastSegmentedDab(
  segments: readonly (readonly StudioDynamicBrushDab[])[],
): StudioDynamicBrushDab | undefined {
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const last = segments[index]?.at(-1);
    if (last) return last;
  }
  return undefined;
}

function segmentedDabPrefix(segments: readonly (readonly StudioDynamicBrushDab[])[], maximumDabs: number): readonly (readonly StudioDynamicBrushDab[])[] {
  const accepted: Array<readonly StudioDynamicBrushDab[]> = [];
  let remaining = Math.max(0, Math.floor(maximumDabs));
  for (const segment of segments) {
    if (remaining <= 0) break;
    if (segment.length <= remaining) { accepted.push(segment); remaining -= segment.length; continue; }
    accepted.push(segment.slice(0, remaining));
    remaining = 0;
  }
  return accepted;
}

function segmentedDabVariations(segments: readonly (readonly StudioDynamicBrushDab[])[], transforms: readonly StudioBrushSymmetryTransform[]): readonly StudioDynamicBrushSegmentedDabVariation[] {
  const variationSegments = transforms.map(() => [] as Array<readonly StudioDynamicBrushDab[]>);
  for (const segment of segments) {
    const transformed = studioDynamicBrushDabVariationsFromTransforms(segment, transforms);
    for (let i = 0; i < transformed.length; i += 1) variationSegments[i]!.push(transformed[i]!);
  }
  return variationSegments.map((segmentsForVariation) => ({ kind: "studio-dynamic-brush-segmented-dab-variation", segments: segmentsForVariation }));
}

function styleIdentityMatches(element: DrawEl, style: DetachedDynamicStrokeStyle): boolean {
  const dynamicsMatches = element.brushDynamics === style.sourceDynamics
    || serializeStudioBrushDynamicsSettingsCanonical(element.brushDynamics) === style.dynamicsSignature;
  return element.id === style.strokeId && element.brush === style.brushId
    && element.brushCatalogId === style.materialIdentity.brushCatalogId && element.stroke === style.color
    && Math.max(1, finiteNumber(element.strokeWidth, 1)) === style.width
    && clamp01(finiteNumber(element.opacity, 1)) === style.opacity
    && dynamicsMatches && JSON.stringify(detachedSymmetry(element.symmetry)) === style.symmetrySignature
    && (element.mode === "eraser") === style.erasing && element.paintModel === "bounded-flow-v2";
}

export function studioLiveDynamicBrushOverlaySupportsElement(element: DrawEl): boolean {
  return isStudioBoundedFlowPaintModelCompatible(element) && typeof element.brushDynamics === "object"
    && element.brushDynamics !== null && typeof element.stroke === "string" && element.stroke.length > 0
    && Number.isFinite(element.strokeWidth) && element.strokeWidth > 0
    && Number.isFinite(element.opacity ?? 1) && (element.opacity ?? 1) > 0
    && resolveStudioDynamicBrushMaterialIdentity(element.brush, element.brushCatalogId) !== null;
}

function styleFromElement(element: DrawEl): DetachedDynamicStrokeStyle | null {
  if (!studioLiveDynamicBrushOverlaySupportsElement(element)) return null;
  const firstX = finiteCoordinate(element.points[0]), firstY = finiteCoordinate(element.points[1]);
  const sourceDynamics = element.brushDynamics;
  const materialIdentity = resolveStudioDynamicBrushMaterialIdentity(element.brush, element.brushCatalogId);
  if (!materialIdentity) return null;
  const normalized = normalizeStudioBrushDynamicsSettings(sourceDynamics);
  const width = Math.max(1, finiteNumber(element.strokeWidth, 1));
  const seed = studioBrushDynamicsSeedFromKey(`${element.id}:${normalized.seed}`);
  const dynamics = normalizeStudioBrushDynamicsSettings({ ...normalized, seed, width: { ...normalized.width, base: width } });
  const symmetry = detachedSymmetry(element.symmetry), symmetrySignature = JSON.stringify(symmetry);
  const transforms = studioBrushSymmetryTransforms(symmetry);
  const strokeOrigins = firstX === null || firstY === null ? [] : transforms.map((transform) => {
    const [x, y] = transformStudioBrushSymmetryPoint(firstX, firstY, transform);
    return Object.freeze({ x, y });
  });
  const paperBrushId = typeof element.brush === "string" && element.brush ? element.brush : "dry-media";
  const livePaperModel = normalizeStudioPaperSubstrateModel(element.paperModel);
  const livePaperMedium = studioPaperUsesContactTooth(livePaperModel) ? resolveStudioPaperBrushMedium(paperBrushId) : null;
  const paperResponse = resolveStudioPaperBrushResponse(
    paperBrushId, undefined, livePaperModel === undefined ? undefined : { model: livePaperModel, medium: livePaperMedium },
  );
  const paper = studioPaperGranulationIsActive(paperResponse)
    ? Object.freeze({ response: paperResponse, surface: resolveStudioDocumentPaperSurface(), ...(livePaperModel !== undefined ? { model: livePaperModel } : {}), ...(livePaperMedium !== null ? { medium: livePaperMedium } : {}) })
    : undefined;
  return {
    strokeId: element.id, brushId: element.brush!, materialIdentity, color: element.stroke, width,
    opacity: clamp01(finiteNumber(element.opacity, 1)), erasing: element.mode === "eraser", seed, dynamics, sourceDynamics,
    dynamicsSignature: serializeStudioBrushDynamicsSettingsCanonical(sourceDynamics), symmetry, symmetrySignature, transforms, strokeOrigins,
    ...(paper ? { paper } : {}),
  };
}

function initialStampGrid(style: DetachedDynamicStrokeStyle): StudioDynamicBrushRenderStampGrid {
  const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
    style.materialIdentity,
    style.dynamics,
  );
  if (liveUsesCausalDepositPipeline(style)) {
    // A causal stroke cannot lower its stamp lattice after marks have already been accepted:
    // doing so would require an O(N) clear/replay and would make the live prefix differ from the
    // retained result. Select the lattice from the versioned rule ONCE here — legacy snapshots
    // (no `causalStampGridRule` pin) keep the bounded three-sample lattice, rule-v2 snapshots take
    // a width-adaptive 3/5/7 grid — and reuse the same pinned grid for append, pointer-up and
    // retained replay, preserving material parity inside the live mark budget. The inputs
    // (coverage-contract settings, symmetry count) match the render-budget planner's exactly so
    // exact plans recompute the identical grid.
    return selectStudioDynamicBrushCausalStampGrid({
      rule: studioDynamicBrushCausalStampGridRuleOf(coverageBudget.settings),
      baseWidth: coverageBudget.settings.width.base,
      symmetryCount: style.transforms.length,
      activeTipLayerCount: coverageBudget.settings.tipLayers.filter(
        (layer) => layer.opacity > 0,
      ).length,
    });
  }
  return planStudioDynamicBrushRenderBudget({
    settings: coverageBudget.settings,
    dabCount: 1,
    symmetryCount: style.transforms.length,
    fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
      style.materialIdentity,
      true,
    ),
    materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
    markBudget: STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
  }).stampGrid;
}

/** 획이 시작될 때 정한 색·재질·종이로 도장을 자국으로 바꾼다. */
function planMarks(
  style: DetachedDynamicStrokeStyle,
  dabVariations: StudioDynamicBrushCoverageMarkPlanInput["dabVariations"],
  limits: Pick<StudioDynamicBrushCoverageMarkPlanInput, "stampGrid" | "markBudget" | "r8AlphaMapByteBudget" | "dryMediaUnionLeadingSourceDabsToSkip">,
): StudioDynamicBrushCoverageMarkPlan {
  const { strokeOrigins, dynamics, materialIdentity, erasing, paper } = style;
  return planStudioDynamicBrushCoverageMarks({
    dabVariations, strokeOrigins, dynamics, materialIdentity, erasing, ...(paper ? { paper } : {}),
    dynamicSeed: style.seed, stroke: style.color, ...limits,
  });
}

function causalMarkBudget(
  dynamics: NormalizedStudioBrushDynamicsSettings,
): number {
  return studioDynamicBrushDepositPipelineUsesContinuation(
    dynamics.depositPipeline,
  )
    ? STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_MARK_BUDGET
    : STUDIO_DYNAMIC_BRUSH_CAUSAL_MARK_BUDGET;
}

/** Kit-owned web brushes keep the shared kit planner, even when the catalogue snapshot is causal. */
function liveUsesCausalDepositPipeline(
  style: Pick<DetachedDynamicStrokeStyle, "brushId" | "dynamics">,
): boolean {
  return isStudioDynamicBrushCausalDepositPipeline(style.dynamics.depositPipeline)
    && !studioWebDrawingKitOwnsStrokeGeometry(style.brushId);
}

/** 도장 자리와 끝 가늘기를 획 전체 길이로 정하는 브러시: 가져온 브러시와 예전 스냅샷. */
function plansFromWholePath(style: DetachedDynamicStrokeStyle): boolean {
  return !liveUsesCausalDepositPipeline(style) && !studioWebDrawingKitOwnsStrokeGeometry(style.brushId);
}

function wholePathInput(style: DetachedDynamicStrokeStyle, source: DynamicStrokeSource) {
  return { ...source, baseWidth: style.width, baseOpacity: style.dynamics.opacity.base, seed: style.seed };
}

/** 자라는 획의 끝은 아직 진짜 끝이 아니므로, 획 길이로 재는 가늘기를 뺀다. */
function growingDynamics(dynamics: NormalizedStudioBrushDynamicsSettings): NormalizedStudioBrushDynamicsSettings {
  const csp = dynamics.cspBrushExtensions;
  return {
    ...dynamics, taper: { ...dynamics.taper, enabled: false },
    ...(csp ? { cspBrushExtensions: { ...csp, inOutTaper: { ...csp.inOutTaper, useOut: false } } } : {}),
  };
}

/** 획이 길어져도 그대로인 도장인지. 획 길이에 대한 비율과 앞 도장의 기록은 보지 않는다. */
function sameStamp(painted: StudioDynamicBrushDab, finished: StudioDynamicBrushDab | undefined): boolean {
  return finished !== undefined && (Object.keys({ ...painted, ...finished }) as (keyof StudioDynamicBrushDab)[]).every((key) => {
    const a = painted[key], b = finished[key];
    return key === "progress" || key === "segmentStartFrame"
      || (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-6 : JSON.stringify(a) === JSON.stringify(b));
  });
}

function liveDynamicDevicePixelRatio(surface: StudioLiveInkSurface): number {
  const devicePixelRatio =
    typeof globalThis.devicePixelRatio === "number"
    && Number.isFinite(globalThis.devicePixelRatio)
      ? globalThis.devicePixelRatio
      : 1;
  return resolveStudioLiveSurfaceDevicePixelRatio({
    cssWidth: surface.width,
    cssHeight: surface.height,
    devicePixelRatio,
    // Coverage, Canvas2D presentation and settled surfaces share the transient backing budget.
    maximumBackingPixels: STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS / 3,
  });
}

function nativeStudioDevicePixelRatio(): number {
  const devicePixelRatio =
    typeof globalThis.devicePixelRatio === "number"
    && Number.isFinite(globalThis.devicePixelRatio)
      ? globalThis.devicePixelRatio
      : 1;
  return clamp(devicePixelRatio, 1, 4);
}

export class StudioLiveDynamicBrushOverlayRenderer {
  private activeCanvas: HTMLCanvasElement | null = null;
  private presentationCanvas: HTMLCanvasElement | null = null;
  private settledCanvas: HTMLCanvasElement | null = null;
  private activeContext: CanvasRenderingContext2D | null = null;
  private presentationContext: CanvasRenderingContext2D | null = null;
  private settledContext: CanvasRenderingContext2D | null = null;
  private surface: StudioLiveInkSurface | null = null;
  private surfaceUsable = false;
  private dpr = 1;
  private active: ActiveDynamicStroke | null = null;
  private settled: SettledDynamicStroke[] = [];
  private lastFailureReason: StudioLiveDynamicBrushFailureReason | null = null;
  private pendingFirstDab: readonly StudioDynamicBrushDab[] | null = null;
  private pendingFirstDabRaf = 0;
  private pendingBeginElement: DrawEl | null = null;
  private pendingBeginRaf = 0;
  private pendingReliefTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly idleCoveragePark = new CoverageIdleParkController(() => this.parkCoverageBackingStoreIfIdle());
  private paintedReliefPreviewKey: string | null = null;
  private pendingReliefTiles = new Map<string, PresentationPixelRect>();
  private settleFlattenUnionRect: PresentationPixelRect | null = null;
  private contactPlaceholderRect: PresentationPixelRect | null = null;
  private readonly previewTail = new LivePreviewTailController();

  attach(canvases: StudioLiveDynamicBrushOverlayCanvases | null): void {
    this.idleCoveragePark.cancel();
    const nextActive = canvases?.activeCanvas ?? null;
    const nextPresentation = canvases?.presentationCanvas ?? null;
    const nextSettled = canvases?.settledCanvas ?? null;
    if (canvases === null) {
      this.pendingFirstDabRaf = cancelStudioLiveOverlayFrame(this.pendingFirstDabRaf);
      this.pendingBeginRaf = cancelStudioLiveOverlayFrame(this.pendingBeginRaf);
      this.cancelReliefDebounce();
      this.pendingFirstDab = null;
      this.pendingBeginElement = null;
    }
    releaseStudioLiveOverlayCanvas(this.activeCanvas, nextActive);
    releaseStudioLiveOverlayCanvas(this.presentationCanvas, nextPresentation);
    releaseStudioLiveOverlayCanvas(this.settledCanvas, nextSettled);
    this.activeCanvas = nextActive;
    this.presentationCanvas = nextPresentation;
    this.settledCanvas = nextSettled;
    this.activeContext = this.activeCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.activeCanvas)
      : null;
    this.presentationContext = this.presentationCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.presentationCanvas)
      : null;
    this.settledContext = this.settledCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.settledCanvas)
      : null;
    this.applySurface();
    if (this.active || this.settled.length > 0) this.replay();
    else this.clearSettledRect();
    this.parkCoverageBackingStoreIfIdle();
  }

  setSurface(surface: StudioLiveInkSurface | null): void {
    const previous = this.surface;
    this.surface = surface;
    const changed =
      !previous || !surface
      || previous.left !== surface.left
      || previous.top !== surface.top
      || previous.width !== surface.width
      || previous.height !== surface.height
      || previous.documentScale !== surface.documentScale
      || previous.documentWidth !== surface.documentWidth
      || previous.flipX !== surface.flipX;
    if (!changed) return;
    this.applySurface();
    if (this.active || this.settled.length > 0) this.replay();
    this.parkCoverageBackingStoreIfIdle();
  }

  get isActive(): boolean {
    return this.active !== null || this.pendingBeginElement !== null;
  }

  get hasPendingBegin(): boolean {
    return this.pendingBeginElement !== null;
  }

  get hasSettledStrokes(): boolean {
    return this.settled.length > 0;
  }

  get settledStrokeCount(): number {
    return this.settled.length;
  }

  get lastOperationFailureReason(): StudioLiveDynamicBrushFailureReason | null {
    return this.lastFailureReason;
  }

  get backingPixelCount(): number {
    return (this.activeCanvas?.width ?? 0) * (this.activeCanvas?.height ?? 0)
      + (this.presentationCanvas?.width ?? 0) * (this.presentationCanvas?.height ?? 0)
      + (this.settledCanvas?.width ?? 0) * (this.settledCanvas?.height ?? 0);
  }

  begin(element: DrawEl): StudioLiveDynamicBrushBeginResult {
    if (!studioLiveDynamicBrushOverlaySupportsElement(element)) {
      return dynamicBrushOperationFailure("unsupported-style");
    }
    this.idleCoveragePark.cancel();
    this.restoreCoverageBackingStore();
    if (!this.surfaceReady()) {
      this.parkCoverageBackingStoreIfIdle();
      return dynamicBrushOperationFailure(
        this.surfaceUsable ? "surface-unavailable" : "surface-budget",
      );
    }
    this.paintContactFromElement(element);
    if (this.canDeferFirstDabRaster()) {
      this.pendingBeginElement = element;
      if (this.pendingBeginRaf) cancelAnimationFrame(this.pendingBeginRaf);
      this.pendingBeginRaf = requestAnimationFrame(() => {
        this.pendingBeginRaf = 0;
        const pending = this.pendingBeginElement;
        this.pendingBeginElement = null;
        if (pending) {
          const result = this.finishBegin(pending);
          if (result.status !== "started") {
            this.lastFailureReason = result.reason;
            this.parkCoverageBackingStoreIfIdle();
          }
        }
      });
      return { status: "started", dabCount: 0, markCount: 0 };
    }
    const result = this.finishBegin(element);
    if (result.status !== "started") this.parkCoverageBackingStoreIfIdle();
    return result;
  }

  private finishBegin(element: DrawEl): StudioLiveDynamicBrushBeginResult {
    const style = styleFromElement(element);
    if (!style) return dynamicBrushOperationFailure("unsupported-style");
    if (!this.surfaceReady()) {
      return dynamicBrushOperationFailure(
        this.surfaceUsable ? "surface-unavailable" : "surface-budget",
      );
    }

    if (this.active) {
      this.resetActiveState();
      this.replay();
    }
    const first = sourceSampleAt(element, 0, style.dynamics.fallbackPressure);
    if (!first) return dynamicBrushOperationFailure("invalid-sample");
    this.paintImmediateContact(style, first);

    const source: DynamicStrokeSource = {
      points: [],
      pressures: [],
      tangentialPressures: [],
      speeds: [],
      tiltXs: [],
      tiltYs: [],
      twists: [],
    };
    appendSourceSample(source, first);
    const deferFirstRaster = this.canDeferFirstDabRaster();
    const causalBegin = deferFirstRaster || !liveUsesCausalDepositPipeline(style)
      ? null
      : studioDynamicBrushDepositPipelineUsesContinuation(
          style.dynamics.depositPipeline,
        )
        ? beginStudioCausalDynamicBrushDepositV3(first, style.dynamics)
        : beginStudioCausalDynamicBrushDepositV2(
            first,
            style.dynamics,
            STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
          );
    if (causalBegin && !causalBegin.ok) {
      return dynamicBrushOperationFailure(
        causalBegin.reason === "dab-budget" ? "dab-budget" : "material-plan",
      );
    }
    const active: ActiveDynamicStroke = {
      style,
      source,
      ...(causalBegin?.ok ? { causalState: causalBegin.state } : {}),
      consumedSourcePoints: 1,
      previousSample: first,
      totalDistance: 0,
      distanceSinceLastDab: 0,
      nextDabIndex: 1,
      lastSpacing: causalBegin?.ok
        ? causalBegin.state.lastSpacing
        : Math.max(0.25, style.width * 0.35),
      markCount: 0,
      r8AlphaMapBytes: 0,
      acceptedCausalDabCount: 0,
      plannedCausalDabCount: causalBegin?.ok ? causalBegin.state.nextDabIndex : 0,
      stampGrid: initialStampGrid(style),
      transitionedFromTap: false,
    };
    this.active = active;
    let initialMarkCount = 0;
    if (causalBegin?.ok) {
      if (this.canDeferFirstDabRaster()) {
        this.pendingFirstDab = studioCausalDynamicBrushBeginDabs(causalBegin);
        this.pendingFirstDabRaf = requestAnimationFrame(() => {
          this.pendingFirstDabRaf = 0;
          this.flushPendingFirstDab();
        });
      } else {
        const rendered = this.appendDabs(active, studioCausalDynamicBrushBeginDabs(causalBegin));
        if (rendered.status === "unavailable" || rendered.status === "rejected") return rendered;
        initialMarkCount = rendered.appendedMarks;
      }
    }
    this.lastFailureReason = null;
    return {
      status: "started",
      dabCount: 1,
      markCount: initialMarkCount,
    };
  }

  /**
   * Consumes only source indices at or after `consumedSourcePoints`. Already accepted prefix slots
   * are never read or planned again on pointermove.
   */
  appendFrom(element: DrawEl): StudioLiveDynamicBrushAppendResult {
    if (this.lastFailureReason) {
      return dynamicBrushOperationFailure(this.lastFailureReason);
    }
    if (!this.active && this.pendingBeginElement) {
      const pending = this.pendingBeginElement;
      this.pendingBeginElement = null;
      if (this.pendingBeginRaf) {
        cancelAnimationFrame(this.pendingBeginRaf);
        this.pendingBeginRaf = 0;
      }
      const started = this.finishBegin(pending);
      if (started.status !== "started") {
        this.lastFailureReason = started.reason;
        this.parkCoverageBackingStoreIfIdle();
        return started;
      }
    }
    const active = this.active;
    if (!active) {
      this.parkCoverageBackingStoreIfIdle();
      return dynamicBrushOperationFailure("surface-unavailable");
    }
    if (!styleIdentityMatches(element, active.style)) {
      return this.failActive("stroke-identity");
    }
    this.flushPendingFirstDab();
    if (!active.causalState && liveUsesCausalDepositPipeline(active.style)) {
      const started = studioDynamicBrushDepositPipelineUsesContinuation(
        active.style.dynamics.depositPipeline,
      )
        ? beginStudioCausalDynamicBrushDepositV3(
            active.previousSample,
            active.style.dynamics,
          )
        : beginStudioCausalDynamicBrushDepositV2(
            active.previousSample,
            active.style.dynamics,
            STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
          );
      if (!started.ok) {
        return this.failActive(
          started.reason === "dab-budget" ? "dab-budget" : "material-plan",
        );
      }
      active.causalState = started.state;
      active.lastSpacing = started.state.lastSpacing;
      active.plannedCausalDabCount = started.state.nextDabIndex;
      this.appendDabs(active, studioCausalDynamicBrushBeginDabs(started));
    }
    const total = Math.floor(element.points.length / 2);
    if (total < active.consumedSourcePoints) return this.failActive("source-prefix");
    if (total === active.consumedSourcePoints) {
      return {
        status: "noop",
        consumedSourcePoints: total,
        appendedDabs: 0,
        appendedMarks: 0,
      };
    }
    const previousIndex = active.consumedSourcePoints - 1;
    if (
      finiteCoordinate(element.points[previousIndex * 2]) !== active.previousSample.x
      || finiteCoordinate(element.points[previousIndex * 2 + 1]) !== active.previousSample.y
    ) {
      return this.failActive("source-prefix");
    }
    if (active.causalState) {
      return this.appendCausalFrom(element, active, total);
    }
    return this.appendCanonicalFrom(element, active, total);
  }

  /**
   * Live marks already on the active surface are the accepted prefix. Seal that surface
   * directly whenever the release sample matches the live source: re-planning and repainting
   * thousands of identical marks on pointer-up only adds a long task and a visible compositor
   * handoff. Same-length post-correction still rebuilds below.
   */
  end(element: DrawEl): StudioLiveDynamicBrushEndResult {
    const sealDebugMarkCount = this.active?.markCount ?? -1;
    const appended = this.appendFrom(element);
    // 브라우저 감사 진단: 실패 프레임에서 "오버레이가 몇 개의 마크를 칠했다고 믿는지"가
    // 앱 내 계획/예산 문제와 렌더러 드로잉 드롭아웃을 가른다. 성공/실패 공통으로 남긴다.
    // 무거운 캔버스 검열(census)은 감사 하니스가 플래그를 켠 세션에서만 수행한다 — 제품
    // 경로에서는 스트로크마다 getImageData를 읽는 비용을 절대 지불하지 않는다.
    const sealDiagnosticsEnabled = (globalThis as {
      __studioDynamicSealDebugEnabled?: boolean;
    }).__studioDynamicSealDebugEnabled === true;
    const sealDebugCensus = (
      canvas: HTMLCanvasElement | null,
      context: CanvasRenderingContext2D | null,
    ): number => {
      if (!canvas || !context || canvas.width === 0 || canvas.height === 0) {
        return -1;
      }
      try {
        const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0;
        for (let index = 3; index < data.length; index += 16) {
          if ((data[index] ?? 0) > 16) ink += 1;
        }
        return ink;
      } catch {
        return -1;
      }
    };
    const recordSealDebug = (status: string): void => {
      (globalThis as {
        __studioDynamicSealDebug?: {
          status: string;
          markCountBefore: number;
          markCountAfter: number;
          at: number;
        };
      }).__studioDynamicSealDebug = {
        status,
        markCountBefore: sealDebugMarkCount,
        markCountAfter: this.active?.markCount ?? -1,
        at: performance.now(),
        ...(sealDiagnosticsEnabled
          ? {
              union: this.settleFlattenUnionRect,
              surface: this.surface
                ? { left: this.surface.left, top: this.surface.top, width: this.surface.width, height: this.surface.height, documentScale: this.surface.documentScale }
                : null,
              dpr: this.dpr,
              // 렌더러가 들고 있는 캔버스가 아직 DOM에 붙어 있는가 — seal 시점 내부 잉크와 DOM 검열 0 의 모순을 가른다.
              activeConnected: this.activeCanvas?.isConnected ?? null,
              presentationConnected: this.presentationCanvas?.isConnected ?? null,
              settledConnected: this.settledCanvas?.isConnected ?? null,
              activeInk: sealDebugCensus(this.activeCanvas, this.activeContext),
              presentationInk: sealDebugCensus(this.presentationCanvas, this.presentationContext),
              settledInk: sealDebugCensus(this.settledCanvas, this.settledContext),
            }
          : {}),
      };
    };
    if (appended.status === "unavailable" || appended.status === "rejected") {
      recordSealDebug(`append-${appended.status}:${appended.reason}`);
      return appended;
    }
    const active = this.active;
    if (!active) return dynamicBrushOperationFailure("surface-unavailable");
    if (!this.surfaceReady()) {
      return this.failActive(
        this.surfaceUsable ? "surface-unavailable" : "surface-budget",
      );
    }
    const sourceMatches = dynamicSourceMatchesElement(
      active.source,
      element,
      active.style.dynamics.fallbackPressure,
    );
    if (sourceMatches && (active.causalState || active.markCount > 0) && this.completeFixedStamps(active)) {
      recordSealDebug("seal-direct");
      const flattenOpacity = active.style.opacity * (active.ribbonCoverageAlpha ?? 1);
      if (!this.flattenActiveToSettled(flattenOpacity)) {
        return this.failActive("surface-render");
      }
      recordSealDebug("seal-direct:flattened");
      const cachedMarks = active.dryMediaUnionAccumulator
        ? snapshotDryMediaUnionAccumulator(active.dryMediaUnionAccumulator)
        : !active.paintTubeCache && active.ribbonCoverageAlpha === undefined && active.retainedMarks && active.retainedMarks.length === active.markCount
          ? [...active.retainedMarks]
          : undefined;
      this.settled.push({ style: active.style, source: detachedSource(active.source), ...(cachedMarks ? { cachedMarks } : {}) });
      const result = {
        status: "settled" as const,
        dabCount: active.causalState ? active.acceptedCausalDabCount : active.nextDabIndex,
        markCount: active.markCount,
        ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
      };
      this.resetActiveState();
      this.clearActiveRect();
      this.scheduleIdleCoveragePark();
      return result;
    }
    if (this.lastFailureReason) return dynamicBrushOperationFailure(this.lastFailureReason);

    // Same-length post-correction can replace points or sensor channels without appendFrom seeing
    // a longer suffix. Rebuild that uncommon release input instead of sealing a stale live prefix.
    const exactSource = sourceMatches
      ? active.source
      : dynamicSourceFromElement(element, active.style.dynamics.fallbackPressure);
    if (!exactSource) return this.failActive("invalid-sample");
    const exactStyle = sourceMatches
      ? active.style
      : dynamicStyleForSourceOrigin(active.style, exactSource);
    if (!exactStyle) return this.failActive("invalid-sample");
    const exact = this.exactPlan(exactStyle, exactSource);
    if (!exact) return this.failActive("material-plan");
    this.clearActiveRect();
    active.markCount = 0;
    active.stampGrid = exact.stampGrid;
    if (!this.drawMarksToActive(exact.marks)) return this.failActive("surface-render");
    active.markCount = exact.marks.length;
    recordSealDebug("seal-exact-rebuild");
    active.r8AlphaMapBytes = exact.r8AlphaMapBytes;
    if (!this.flattenActiveToSettled(active.style.opacity)) {
      return this.failActive("surface-render");
    }
    recordSealDebug("seal-exact-rebuild:flattened");
    this.settled.push({
      style: exactStyle,
      source: detachedSource(exactSource),
      cachedMarks: exact.marks,
    });
    const result = {
      status: "settled" as const,
      dabCount: exact.dabCount,
      markCount: exact.marks.length,
      ...(exact.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: exact.acceptedPrefixReceipt }
        : {}),
    };
    this.resetActiveState();
    this.clearActiveRect();
    this.scheduleIdleCoveragePark();
    return result;
  }

  releaseSettledPrefix(count: number): number {
    const requested = count === Number.POSITIVE_INFINITY
      ? this.settled.length
      : Number.isFinite(count)
        ? Math.max(0, Math.floor(count))
        : 0;
    const released = Math.min(requested, this.settled.length);
    if (released === 0) return 0;
    this.settled = this.settled.slice(released);
    this.recordReleaseDebug("release-prefix", { released, remaining: this.settled.length });
    if (this.settled.length === 0) {
      this.clearSettledRect();
      if (!this.surfaceReady()) this.recordReleaseDebug("replay-surface-not-ready");
    } else if (this.active === null) {
      this.idleCoveragePark.cancel();
    this.restoreCoverageBackingStore();
      this.replay(); 
    } else {
      this.replay();
    }
    this.scheduleIdleCoveragePark();
    return released;
  }

  /**
   * 브라우저 감사 진단 브레드크럼: settled 표면을 비운 마지막 주체를 전역에 남긴다. 실패
   * 프레임에서 "커밋 영수증 릴리스가 이른 것"과 "replay 실패의 조용한 전량 클리어"를 가른다.
   */
  private recordReleaseDebug(
    reason: string,
    detail?: Record<string, unknown>,
  ): void {
    (globalThis as {
      __studioDynamicReleaseDebug?: Record<string, unknown>;
    }).__studioDynamicReleaseDebug = {
      reason,
      ...(detail ?? {}),
      settledCount: this.settled.length,
      at: performance.now(),
    };
  }

  clearSettled(): number {
    return this.releaseSettledPrefix(this.settled.length);
  }

  resetActive(): boolean {
    const hadOperation = this.active !== null
      || this.pendingBeginElement !== null
      || this.lastFailureReason !== null;
    if (!hadOperation) return false;
    this.resetActiveState();
    this.lastFailureReason = null;
    this.clearActiveRect();
    this.parkCoverageBackingStoreIfIdle();
    return true;
  }

  clear(): void {
    this.resetActiveState();
    this.lastFailureReason = null;
    this.settled = [];
    this.clearActiveRect();
    this.clearSettledRect();
    this.parkCoverageBackingStoreIfIdle();
  }

  trimCoverageBackingStore(): void { this.parkCoverageBackingStoreIfIdle(); }
  dispose(): void { this.clear(); this.previewTail.dispose(); this.attach(null); }

  private appendDabs(
    active: ActiveDynamicStroke,
    dabs: readonly StudioDynamicBrushDab[],
  ): StudioLiveDynamicBrushAppendResult {
    if (dabs.length === 0) {
      return {
        status: "noop",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: 0,
        appendedMarks: 0,
      };
    }
    const causal = liveUsesCausalDepositPipeline(active.style);
    // 획 전체로 자리를 정하는 브러시는 뗄 때 완성된 획의 예산으로 다시 재므로, 여기서는 한 번에 찍는 양만 묶는다.
    const markBudget = causal ? causalMarkBudget(active.style.dynamics) : STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET;
    const coverageBudget = causal
      ? resolveStudioDynamicBrushCoverageBudgetContract(
          active.style.materialIdentity,
          active.style.dynamics,
        )
      : null;
    const causalBudget = causal
      ? planStudioDynamicBrushRenderBudget({
          settings: coverageBudget!.settings,
          dabCount: active.plannedCausalDabCount,
          symmetryCount: active.style.transforms.length,
          fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
            active.style.materialIdentity,
            active.plannedCausalDabCount > 0,
          ),
          materialMarkMultiplier: coverageBudget!.materialMarkMultiplier,
          markBudget,
        })
      : null;
    if (causalBudget?.acceptedPrefixReceipt) {
      active.acceptedPrefixReceipt = causalBudget.acceptedPrefixReceipt;
    }
    // Consume causal slots from the global conservative receipt, not from actual visible mark
    // count. Zero-alpha/zero-flow dabs still own an immutable prefix slot; otherwise later visible
    // dabs could appear live and disappear when pointer-up replay applies the global dab ceiling.
    const acceptedDabLimit = causalBudget
      ? Math.max(
          0,
          causalBudget.maxDabsPerVariation - active.acceptedCausalDabCount,
        )
      : dabs.length;
    const acceptedDabPrefix = acceptedDabLimit < dabs.length
      ? dabs.slice(0, acceptedDabLimit)
      : dabs;
    if (acceptedDabPrefix.length === 0) {
      return {
        status: "noop",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: 0,
        appendedMarks: 0,
        ...(active.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
          : {}),
      };
    }
    const dryMediaIncrementalUnion = causal
      && !studioBrushGrainSamplesImage(active.style.dynamics.grain)
      && studioDryMediaUnionRibbonCarrierOwnsMaterial(
        active.style.materialIdentity,
        active.style.dynamics,
      );
    const dryMediaPredecessor = dryMediaIncrementalUnion
      && active.dryMediaUnionAccumulator
      ? active.lastAcceptedCausalDab
      : undefined;
    if (
      dryMediaIncrementalUnion
      && ((active.dryMediaUnionAccumulator === undefined)
        !== (active.lastAcceptedCausalDab === undefined))
    ) {
      return this.failActive("material-plan");
    }
    const remainingMarks = dryMediaIncrementalUnion
      ? markBudget + (
          dryMediaPredecessor
            ? studioDryMediaDynamicBridgeMarkMultiplier(
                active.style.materialIdentity,
              ) * active.style.transforms.length
            : 0
        )
      : causal ? markBudget - active.markCount : markBudget;
    if (remainingMarks <= 0) {
      return {
        status: "noop",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: 0,
        appendedMarks: 0,
        ...(active.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
          : {}),
      };
    }
    const planningDabPrefix = dryMediaPredecessor
      ? [dryMediaPredecessor, ...acceptedDabPrefix]
      : acceptedDabPrefix;
    const variations = studioDynamicBrushDabVariationsFromTransforms(
      planningDabPrefix,
      active.style.transforms,
    );
    const plan = planMarks(active.style, variations, {
      stampGrid: active.stampGrid,
      markBudget: remainingMarks,
      ...(dryMediaPredecessor
        ? { dryMediaUnionLeadingSourceDabsToSkip: 1 }
        : {}),
      r8AlphaMapByteBudget: Math.max(
        0,
        STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET
          - active.r8AlphaMapBytes,
      ),
    });
    if (!plan.ok) {
      return this.failActive(
        plan.reason === "mark-budget" ? "mark-budget" : "material-plan",
      );
    }
    if (dryMediaIncrementalUnion) {
      const planAcceptedDabs = plan.acceptedPrefixReceipt
        ? plan.acceptedPrefixReceipt.acceptedDabsPerVariation
        : planningDabPrefix.length;
      // Charge multi-lane expansion at admission time and degrade gracefully. A partial accepted
      // prefix is still a valid long stroke — hard-failing mid-contact turned competitive
      // frame-budget workloads into freezes and all-or-nothing mark-budget collapse.
      const admittedPlanningDabs = Math.min(
        planAcceptedDabs,
        planningDabPrefix.length,
      );
      if (admittedPlanningDabs <= 0) {
        return {
          status: "noop",
          consumedSourcePoints: active.consumedSourcePoints,
          appendedDabs: 0,
          appendedMarks: 0,
          ...(active.acceptedPrefixReceipt
            ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
            : {}),
        };
      }
      const admittedSuffixDabs = dryMediaPredecessor
        ? Math.max(0, admittedPlanningDabs - 1)
        : admittedPlanningDabs;
      if (admittedSuffixDabs <= 0 && dryMediaPredecessor) {
        return {
          status: "noop",
          consumedSourcePoints: active.consumedSourcePoints,
          appendedDabs: 0,
          appendedMarks: 0,
          ...(active.acceptedPrefixReceipt
            ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
            : {}),
        };
      }
      let cumulativeUnionCommandCount: number;
      if (dryMediaPredecessor) {
        if (
          !active.dryMediaUnionAccumulator
          || !appendDryMediaUnionAccumulator(
            active.dryMediaUnionAccumulator,
            plan.marks,
          )
        ) {
          return this.failActive("material-plan");
        }
        // O(1) append: paint and present only the planned suffix fills. The cumulative union is
        // never re-materialized here; seal/replay bookkeeping only needs the entry count.
        if (!this.drawMarksToActive(plan.marks, active.style.opacity, plan.marks)) {
          return this.failActive("surface-render");
        }
        cumulativeUnionCommandCount = active.dryMediaUnionAccumulator.entries.length;
      } else {
        const accumulator = createDryMediaUnionAccumulator(plan.marks);
        if (!accumulator) return this.failActive("material-plan");
        active.dryMediaUnionAccumulator = accumulator;
        const cumulativeMarks = snapshotDryMediaUnionAccumulator(accumulator);
        this.clearActiveRect();
        if (!this.drawMarksToActive(cumulativeMarks, active.style.opacity)) {
          return this.failActive("surface-render");
        }
        cumulativeUnionCommandCount = cumulativeMarks.length;
      }
      active.acceptedCausalDabCount += admittedSuffixDabs;
      active.lastAcceptedCausalDab = acceptedDabPrefix[admittedSuffixDabs - 1]
        ?? acceptedDabPrefix.at(-1);
      // One stroke-local union mark was painted; seal/replay markCount must match that authority.
      active.markCount = cumulativeUnionCommandCount;
      active.r8AlphaMapBytes = 0;
      return {
        status: "appended",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: admittedSuffixDabs,
        appendedMarks: plan.marks.length,
        ...(active.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
          : {}),
      };
    }
    const overBudget = active.markCount + plan.marks.length > markBudget;
    if (causal && overBudget) return this.failActive("mark-budget");
    if (!this.drawMarksToActive(plan.marks, active.style.opacity)) {
      return this.failActive("surface-render");
    }
    const acceptedDabs = plan.acceptedPrefixReceipt ? plan.acceptedPrefixReceipt.acceptedDabsPerVariation : acceptedDabPrefix.length;
    if (causal) active.acceptedCausalDabCount += acceptedDabs;
    const retained = (active.retainedMarks ??= []);
    if (!overBudget) for (let i = 0; i < plan.marks.length; i += 1) retained.push(plan.marks[i]!);
    active.markCount += plan.marks.length;
    active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
    return {
      status: acceptedDabs > 0 ? "appended" : "noop", consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: acceptedDabs, appendedMarks: plan.marks.length,
      ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
    };
  }

  private appendCausalFrom(
    element: DrawEl,
    active: ActiveDynamicStroke,
    total: number,
  ): StudioLiveDynamicBrushAppendResult {
    const causalState = active.causalState;
    if (!causalState) return this.failActive("material-plan");
    const samples: DynamicSourceSample[] = [];
    for (
      let sourceIndex = active.consumedSourcePoints;
      sourceIndex < total;
      sourceIndex += 1
    ) {
      const next = sourceSampleAt(
        element,
        sourceIndex,
        active.style.dynamics.fallbackPressure,
      );
      if (!next) return this.failActive("invalid-sample");
      samples.push(next);
      appendSourceSample(active.source, next);
      active.consumedSourcePoints = sourceIndex + 1;
    }
    const usesContinuation = studioDynamicBrushDepositPipelineUsesContinuation(
      active.style.dynamics.depositPipeline,
    );
    if (
      usesContinuation !== (
        causalState.version === 3
      )
    ) return this.failActive("material-plan");
    const planned = causalState.version === 3
      ? appendStudioCausalDynamicBrushDepositsV3(
          causalState,
          samples,
          active.style.dynamics,
        )
      : appendStudioCausalDynamicBrushDepositsV2(
          causalState,
          samples,
          active.style.dynamics,
        );
    if (!planned.ok) {
      return this.failActive(
        planned.reason === "dab-budget"
          ? "dab-budget"
          : planned.reason === "invalid-input"
            ? "invalid-sample"
            : "material-plan",
      );
    }
    active.causalState = planned.state;
    active.previousSample = planned.state.previousSample;
    active.totalDistance = planned.state.totalDistance;
    active.distanceSinceLastDab = planned.state.distanceSinceLastDab;
    active.nextDabIndex = planned.state.nextDabIndex;
    active.plannedCausalDabCount = planned.state.nextDabIndex;
    active.lastSpacing = planned.state.lastSpacing;
    active.transitionedFromTap = planned.state.transitionedFromTap;

    const requiresWholePrefixRibbonReplay =
      studioProfessionalShelfRibbonCarrierOwnsMaterial(active.style.materialIdentity, active.style.dynamics)
      || studioCompetitorSpecialtyRibbonCarrierOwnsMaterial(active.style.materialIdentity, active.style.dynamics);
    if (requiresWholePrefixRibbonReplay) {
      if (planned.dabs.length === 0 && !planned.replaceInitialTap) {
        return {
          status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0,
          ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
        };
      }
      return this.appendRibbonSuffix(active, planned);
    }

    if (
      planned.replaceInitialTap
      // This branch relies on appendDabs' incremental-union rebuild to clear the replaced tap.
      // A stroke with a texture image never enters that rebuild, so it must keep the explicit
      // clear-then-replay replacement path below instead of double-painting the tap.
      && !studioBrushGrainSamplesImage(active.style.dynamics.grain)
      && studioDryMediaUnionRibbonCarrierOwnsMaterial(
        active.style.materialIdentity,
        active.style.dynamics,
      )
    ) {
      active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
      active.acceptedPrefixReceipt = undefined; active.lastAcceptedCausalDab = undefined;
      active.dryMediaUnionAccumulator = undefined; active.retainedMarks = undefined;
      return this.appendDabs(active, planned.dabs);
    }

    let appendedDabs = planned.dabs, replacementDabs = 0, replacementMarks = 0;
    if (planned.replaceInitialTap) {
      this.clearActiveRect();
      active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
      active.acceptedPrefixReceipt = undefined; active.lastAcceptedCausalDab = undefined;
      active.dryMediaUnionAccumulator = undefined; active.retainedMarks = undefined;
      const [replacement, ...suffix] = planned.dabs;
      if (!replacement) return this.failActive("material-plan");
      const replacementResult = this.appendDabs(active, [replacement]);
      if (
        replacementResult.status === "unavailable"
        || replacementResult.status === "rejected"
      ) return replacementResult;
      replacementDabs = replacementResult.appendedDabs;
      replacementMarks = replacementResult.appendedMarks;
      appendedDabs = suffix;
    }
    const rendered = this.appendDabs(active, appendedDabs);
    if (rendered.status === "unavailable" || rendered.status === "rejected") return rendered;
    const totalAcceptedDabs = replacementDabs + rendered.appendedDabs;
    return {
      status: totalAcceptedDabs > 0 || replacementMarks > 0
        ? "appended"
        : "noop",
      consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: totalAcceptedDabs,
      appendedMarks: replacementMarks + rendered.appendedMarks,
      ...(active.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
        : {}),
    };
  }

  private appendRibbonSuffix(
    active: ActiveDynamicStroke,
    planned: { readonly dabs: readonly StudioDynamicBrushDab[]; readonly replaceInitialTap: boolean },
  ): StudioLiveDynamicBrushAppendResult {
    active.retainedMarks = undefined;
    if (planned.replaceInitialTap) {
      this.clearActiveRect();
      active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
      active.acceptedPrefixReceipt = undefined; active.ribbonCoverageAlpha = undefined; active.paintTubeCache = undefined;
    }
    const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(active.style.materialIdentity, active.style.dynamics);
    const markBudget = causalMarkBudget(active.style.dynamics);
    const causalBudget = planStudioDynamicBrushRenderBudget({
      settings: coverageBudget.settings, dabCount: active.plannedCausalDabCount, symmetryCount: active.style.transforms.length,
      fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(active.style.materialIdentity, active.plannedCausalDabCount > 0),
      materialMarkMultiplier: coverageBudget.materialMarkMultiplier, markBudget,
    });
    if (causalBudget.acceptedPrefixReceipt) active.acceptedPrefixReceipt = causalBudget.acceptedPrefixReceipt;
    const remainingStations = Math.max(0, Math.min(2048, causalBudget.maxDabsPerVariation) - active.acceptedCausalDabCount);
    const suffixDabs = remainingStations < planned.dabs.length ? planned.dabs.slice(0, remainingStations) : planned.dabs;
    if (suffixDabs.length === 0) {
      return {
        status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0,
        ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
      };
    }
    const plan = planMarks(active.style, studioDynamicBrushDabVariationsFromTransforms(suffixDabs, active.style.transforms), {
      stampGrid: active.stampGrid, markBudget,
      r8AlphaMapByteBudget: Math.max(0, STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET - active.r8AlphaMapBytes),
    });
    if (!plan.ok || plan.marks.length === 0) return this.failActive("material-plan");
    const suffixMark = plan.marks[0]!;
    if (
      active.style.materialIdentity?.brushCatalogId === "paint-tube"
      && suffixMark.ribbon?.kind === "competitor-specialty-ribbon-polygon"
      && suffixMark.ribbon.contourStyles
    ) {
      if (!this.drawPaintTubeDirtySuffix(active, suffixMark)) return this.failActive("surface-render");
      active.markCount = 1; active.acceptedCausalDabCount += suffixDabs.length;
      active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
      return {
        status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: suffixDabs.length, appendedMarks: 1,
        ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
      };
    }
    const hasContourStyles = suffixMark.ribbon?.kind === "competitor-specialty-ribbon-polygon" && Boolean(suffixMark.ribbon.contourStyles);
    const isTranslucentUniform = suffixMark.ribbon?.role === "stroke-union" && !hasContourStyles && suffixMark.alpha < 1;
    const renderMarks = isTranslucentUniform ? plan.marks.map((m) => ({ ...m, alpha: 1 })) : plan.marks;
    if (isTranslucentUniform) active.ribbonCoverageAlpha = suffixMark.alpha;
    const effectiveOpacity = active.style.opacity * (active.ribbonCoverageAlpha ?? 1);
    if (!this.drawMarksToActive(renderMarks, effectiveOpacity, plan.marks)) return this.failActive("surface-render");
    active.markCount += renderMarks.length; active.acceptedCausalDabCount += suffixDabs.length;
    active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
    return {
      status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: suffixDabs.length, appendedMarks: renderMarks.length,
      ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
    };
  }

  private drawPaintTubeDirtySuffix(active: ActiveDynamicStroke, suffixMark: StudioDynamicBrushCoverageMark): boolean {
    const appended = appendPaintTubeMarkPolygons(active.paintTubeCache, suffixMark);
    if (!appended) return false;
    active.paintTubeCache = appended.cache;
    const surface = this.surface, canvas = this.activeCanvas;
    if (!surface || !canvas || !this.surfaceUsable) return false;
    const unionPixelRect = computePaintTubeDirtyPixelRect(appended.cache.unionBounds, surface, this.dpr, canvas, 4);
    const useScopedClear = appended.hadPolygons && unionPixelRect !== null;
    if (!useScopedClear) clearStudioLiveOverlayCanvas(this.activeContext, canvas);
    const context = this.preparedActive();
    if (!context) return false;
    this.accumulateSettleFlattenUnion([suffixMark]);
    try {
      drawPaintTubeDirtyRegion(
        context, appended.cache, useScopedClear ? unionPixelRect : null,
        (ctx) => this.applyActiveTransform(ctx),
      );
    } catch { return false; } finally { context.restore(); }
    return this.presentActiveRect([suffixMark], active.style.opacity, useScopedClear ? unionPixelRect : this.settleFlattenUnionRect);
  }

  private appendCanonicalFrom(element: DrawEl, active: ActiveDynamicStroke, total: number): StudioLiveDynamicBrushAppendResult {
    const prevConsumed = active.consumedSourcePoints, prevTotalDistance = active.totalDistance;
    for (let sourceIndex = prevConsumed; sourceIndex < total; sourceIndex += 1) {
      const next = sourceSampleAt(element, sourceIndex, active.style.dynamics.fallbackPressure);
      if (!next) return this.failActive("invalid-sample");
      const segmentLength = Math.hypot(next.x - active.previousSample.x, next.y - active.previousSample.y);
      if (!Number.isFinite(segmentLength)) return this.failActive("invalid-sample");
      appendSourceSample(active.source, next);
      active.consumedSourcePoints = sourceIndex + 1; active.totalDistance += segmentLength; active.previousSample = next;
    }
    if (studioWebDrawingKitOwnsStrokeGeometry(active.style.brushId)) {
      const remainingMarkBudget = STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET - active.markCount;
      if (remainingMarkBudget <= 0) return { status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0 };
      const startPtIdx = prevConsumed <= 1 ? 0 : prevConsumed - 1;
      const scratch = (active.kitSuffixScratch ??= createKitSuffixScratch());
      const views = prepareKitSuffixViews(active.source.points, active.source.pressures, startPtIdx, active.consumedSourcePoints, scratch);
      const suffixRaw = planStudioWebDrawingKitOwnedDabs({
        brushId: active.style.brushId, points: views.points, pressures: views.pressures,
        baseWidth: active.style.width, baseOpacity: active.style.dynamics.opacity.base, seed: active.style.seed,
        maxDabs: Math.min(MAX_LEGACY_LIVE_DABS, remainingMarkBudget), centerX: active.style.symmetry.centerX, centerY: active.style.symmetry.centerY,
      }, active.style.dynamics);
      if (!suffixRaw) return this.failActive("material-plan");
      const reindexed = reindexKitSuffixDabs(suffixRaw, prevConsumed > 1 && suffixRaw.length > 1 ? 1 : 0, active.nextDabIndex, prevTotalDistance, scratch);
      if (reindexed.length === 0) return { status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0 };
      const marks = planMarks(active.style, studioDynamicBrushDabVariationsFromTransforms(reindexed, active.style.transforms), {
        stampGrid: active.stampGrid, markBudget: remainingMarkBudget,
      });
      if (!marks.ok) return this.failActive(marks.reason === "mark-budget" ? "mark-budget" : "material-plan");
      if (marks.marks.length > 0 && !this.drawMarksToActive(marks.marks, active.style.opacity)) return this.failActive("surface-render");
      active.retainedMarks = undefined;
      active.markCount += marks.marks.length; active.r8AlphaMapBytes += marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
      active.nextDabIndex += reindexed.length; active.lastSpacing = Math.max(0.25, reindexed[reindexed.length - 1]?.spacing ?? active.lastSpacing);
      active.transitionedFromTap = active.totalDistance > POINT_EPSILON;
      return { status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: reindexed.length, appendedMarks: active.markCount };
    }
    return this.appendFixedStamps(active);
  }

  /** 획이 자라도 바뀌지 않는 고정 도장만 증분 계획해 찍고, 조건 밖이면 기존 전체 경로 계획을 쓴다. */
  private appendFixedStamps(active: ActiveDynamicStroke): StudioLiveDynamicBrushAppendResult {
    const { style } = active, painted = (active.fixedStamps ??= []);
    const coverage = resolveStudioDynamicBrushCoverageBudgetContract(style.materialIdentity, style.dynamics);
    const marksPerStamp = countStudioDynamicBrushMarksPerDab(coverage.settings, active.stampGrid)
      * coverage.materialMarkMultiplier * style.transforms.length;
    const room = Math.max(1, Math.floor(STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET / marksPerStamp) - 1);
    const growing = (active.growingDynamics ??= growingDynamics(style.dynamics));
    const batch = active.totalDistance > POINT_EPSILON
      ? planFixedStampBatch(active.fixedStampCursor, growing, style.width, style.dynamics.opacity.base, style.seed, MAX_LEGACY_LIVE_DABS, active.source, painted.length, room)
      : null;
    let fresh: StudioDynamicBrushDab[] = [], tailDabs: StudioDynamicBrushDab[] = [];
    if (batch?.kind === "incremental") { active.fixedStampCursor = batch.cursor; fresh = batch.dabs; tailDabs = batch.tailDabs; }
    else if (active.totalDistance > POINT_EPSILON) {
      const planned = planNormalizedStudioDynamicBrushDabs({ ...wholePathInput(style, active.source), maxDabs: MAX_LEGACY_LIVE_DABS }, growing);
      let seen = 0;
      for (let i = 0; i < planned.length && fresh.length < room; i += 1) {
        const dab = planned[i]!;
        if (dab.progress >= 1) continue;
        if (seen >= painted.length) fresh.push(dab);
        seen += 1;
      }
    }
    const appended = this.appendDabs(active, fresh);
    if (appended.status === "appended") { painted.push(...fresh); if (batch?.kind === "incremental") commitFixedStampBatch(batch.cursor, batch.pending); }
    if (appended.status === "appended" || appended.status === "noop") this.updatePreviewTail(active, tailDabs);
    active.nextDabIndex = painted.length;
    return appended;
  }

  /** 찍어 둔 도장이 완성된 획의 앞부분 그대로면 나머지만 더한다. 거짓이면 획을 통째로 다시 그려야 한다. */
  private completeFixedStamps(active: ActiveDynamicStroke): boolean {
    const painted = active.fixedStamps;
    if (!painted) return true;
    const { dabs, stampGrid } = this.wholePathStamps(active.style, active.source);
    // 도장을 띠로 잇는 브러시는 나눠 그리면 이음매가 겹친다.
    if (stampGrid !== active.stampGrid || active.retainedMarks?.some(({ ribbon }) => ribbon)
      || !painted.every((dab, index) => sameStamp(dab, dabs[index]))) return false;
    active.nextDabIndex = dabs.length;
    const { status } = this.appendDabs(active, dabs.slice(painted.length));
    return status === "appended" || status === "noop";
  }

  private exactPlan(
    style: DetachedDynamicStrokeStyle,
    source: DynamicStrokeSource,
  ): ExactDynamicPlan | null {
    if (liveUsesCausalDepositPipeline(style)) {
      const causalInput = {
        points: source.points,
        pressures: source.pressures,
        tangentialPressures: source.tangentialPressures,
        speeds: source.speeds,
        tiltXs: source.tiltXs,
        tiltYs: source.tiltYs,
        twists: source.twists,
        settings: style.dynamics,
      };
      const causal = studioDynamicBrushDepositPipelineUsesContinuation(
        style.dynamics.depositPipeline,
      )
        ? planStudioCausalDynamicBrushDepositSegmentsV3(causalInput)
        : planStudioCausalDynamicBrushDepositsV2({
            ...causalInput,
            maximumDabs: STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
          });
      if (!causal.ok) return null;
      const causalSegments = "segments" in causal
        ? causal.segments.map((segment) => segment.dabs)
        : null;
      const causalDabs = "dabs" in causal ? causal.dabs : null;
      const causalDabCount = causalSegments
        ? segmentedDabCount(causalSegments)
        : causalDabs!.length;
      const stampGrid = initialStampGrid(style);
      const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
        style.materialIdentity,
        style.dynamics,
      );
      const renderBudget = planStudioDynamicBrushRenderBudget({
        settings: coverageBudget.settings,
        dabCount: causalDabCount,
        symmetryCount: style.transforms.length,
        fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
          style.materialIdentity,
          causalDabCount > 0,
        ),
        materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
        markBudget: causalMarkBudget(style.dynamics),
      });
      const acceptedDabCount = renderBudget.acceptedPrefixReceipt
        ? renderBudget.acceptedPrefixReceipt.acceptedDabsPerVariation
        : causalDabCount;
      const acceptedSegments = causalSegments
        ? segmentedDabPrefix(causalSegments, acceptedDabCount)
        : null;
      const acceptedDabs = acceptedSegments
        ? null
        : causalDabs!.slice(0, acceptedDabCount);
      const dabVariations = acceptedSegments
        ? segmentedDabVariations(acceptedSegments, style.transforms)
        : studioDynamicBrushDabVariationsFromTransforms(
            acceptedDabs!,
            style.transforms,
          );
      const marks = planMarks(style, dabVariations, { stampGrid, markBudget: causalMarkBudget(style.dynamics) });
      if (!marks.ok) return null;
      const lastDab = acceptedSegments
        ? lastSegmentedDab(acceptedSegments)
        : acceptedDabs?.at(-1);
      return {
        dabCount: acceptedDabCount,
        ...(lastDab ? { lastDab } : {}),
        marks: marks.marks,
        stampGrid,
        r8AlphaMapBytes:
          marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0,
        ...(renderBudget.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: renderBudget.acceptedPrefixReceipt }
          : {}),
      };
    }
    const { dabs, stampGrid, markBudget } = this.wholePathStamps(style, source);
    const marks = planMarks(style, studioDynamicBrushDabVariationsFromTransforms(dabs, style.transforms), { stampGrid, markBudget });
    if (!marks.ok) return null;
    return {
      dabCount: dabs.length,
      ...(dabs.at(-1) ? { lastDab: dabs.at(-1) } : {}),
      marks: marks.marks,
      stampGrid,
      r8AlphaMapBytes: marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0,
    };
  }

  /** 완성된 획의 도장 자리와 격자. 키트 브러시만 작은 예산을 쓰고, 나머지는 문서에 남는 획과 같다. */
  private wholePathStamps(style: DetachedDynamicStrokeStyle, source: DynamicStrokeSource): {
    readonly dabs: readonly StudioDynamicBrushDab[];
    readonly stampGrid: StudioDynamicBrushRenderStampGrid;
    readonly markBudget: number;
  } {
    const planInput = wholePathInput(style, source);
    const markBudget = plansFromWholePath(style) ? STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET : STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET;
    const planWebDabs = (maxDabs: number): StudioDynamicBrushDab[] | null => {
      return planStudioWebDrawingKitOwnedDabs(
        {
          brushId: style.brushId,
          points: planInput.points,
          pressures: planInput.pressures,
          baseWidth: planInput.baseWidth,
          baseOpacity: planInput.baseOpacity,
          seed: planInput.seed,
          maxDabs,
          centerX: style.symmetry.centerX,
          centerY: style.symmetry.centerY,
        },
        style.dynamics,
      );
    };
    // Web kits can explode sample counts (swarm/kaleido). Cap the first live plan to the
    // mark budget before render-budget planning so pointer frames stay allocation-light.
    const webLiveCap = studioWebDrawingKitOwnsStrokeGeometry(style.brushId)
      ? recommendStudioWebDrawingLiveMaxDabs({
          brushId: style.brushId,
          points: planInput.points,
          pressures: planInput.pressures,
          baseWidth: planInput.baseWidth,
          seed: planInput.seed,
          markBudget: STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
          maxDabs: MAX_LEGACY_LIVE_DABS,
        }).maxDabs
      : MAX_LEGACY_LIVE_DABS;
    const initialLiveMaxDabs = Math.min(MAX_LEGACY_LIVE_DABS, webLiveCap);
    let dabs = planWebDabs(initialLiveMaxDabs)
      ?? planNormalizedStudioDynamicBrushDabs(
        { ...planInput, maxDabs: initialLiveMaxDabs },
        style.dynamics,
      );
    const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
      style.materialIdentity,
      style.dynamics,
    );
    const renderBudget = planStudioDynamicBrushRenderBudget({
      settings: coverageBudget.settings,
      dabCount: dabs.length,
      symmetryCount: style.transforms.length,
      fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
        style.materialIdentity,
        dabs.some((dab) => dab.index === 0),
      ),
      materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
      markBudget,
    });
    if (renderBudget.maxDabsPerVariation < dabs.length) {
      dabs = planWebDabs(renderBudget.maxDabsPerVariation)
        ?? planNormalizedStudioDynamicBrushDabs(
          { ...planInput, maxDabs: renderBudget.maxDabsPerVariation },
          style.dynamics,
        );
    }
    // Final hard slice if planner still overshoots (defensive; avoids multi-frame freezes).
    return {
      dabs: sliceStudioDynamicDabsForLiveFrame(dabs, renderBudget.maxDabsPerVariation).dabs,
      stampGrid: renderBudget.stampGrid,
      markBudget,
    };
  }

  private drawMarksToActive(
    marks: readonly StudioDynamicBrushCoverageMark[],
    presentationOpacity?: number,
    boundsMarks?: readonly StudioDynamicBrushCoverageMark[],
  ): boolean {
    const context = this.preparedActive();
    if (!context) return false;
    // Union the frame's full paint rect before any mark lands so a mid-loop throw still leaves
    // the settle-flatten crop a superset of every touched active pixel.
    this.accumulateSettleFlattenUnion(marks);
    try {
      for (const mark of marks) {
        renderStudioDynamicBrushCoverageMark(context, mark);
      }
    } catch {
      return false;
    } finally {
      context.restore();
    }
    return presentationOpacity === undefined
      || this.presentActiveRect(boundsMarks ?? marks, presentationOpacity);
  }

  private presentActiveRect(
    marks: readonly StudioDynamicBrushCoverageMark[],
    opacity: number,
    coverageRect?: PresentationPixelRect | null,
  ): boolean {
    const context = this.presentationContext, source = this.activeCanvas, destination = this.presentationCanvas, surface = this.surface;
    if (!context || !source || !destination || !surface) return false;
    const markRect = coverageRect ?? presentationRectForMarks(marks, surface, this.dpr, destination);
    if (!markRect) return true;
    const baseRect = this.contactPlaceholderRect ? unionPresentationPixelRects(this.contactPlaceholderRect, markRect) : markRect;
    const tailRect = this.previewTail.takeRect();
    const rect = tailRect ? unionPresentationPixelRects(tailRect, baseRect) : baseRect;
    this.contactPlaceholderRect = null;
    this.paintedReliefPreviewKey = null;
    this.cancelReliefDebounce();
    try {
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(rect.x, rect.y, rect.width, rect.height);
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = clamp01(opacity);
      context.drawImage(source, rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height);
      context.restore();
      const brushId = this.active?.style.brushId;
      if (brushId && getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(brushId) !== "none") {
        recordStudioReliefTiles(this.pendingReliefTiles, rect, destination.width, destination.height);
        this.scheduleReliefDebounce(opacity);
      }
      return true;
    } catch {
      try { context.restore(); } catch { /* noop */ }
      return false;
    }
  }

  private scheduleReliefDebounce(opacity: number): void {
    this.pendingReliefTimer = setTimeout(() => {
      this.pendingReliefTimer = null;
      const context = this.presentationContext, source = this.activeCanvas, surface = this.surface, brushId = this.active?.style.brushId;
      if (!context || !source || !surface || !brushId || this.pendingReliefTiles.size === 0) return;
      const worldOriginX = surface.left / Math.max(1e-4, surface.documentScale);
      const worldOriginY = surface.top / Math.max(1e-4, surface.documentScale);
      const worldScale = this.dpr * surface.documentScale;
      const exactBounds = this.active?.paintTubeCache ? this.settleFlattenUnionRect : null;
      let exact = exactBounds !== null;
      for (const tile of this.pendingReliefTiles.values()) {
        const target = exactBounds ? studioClipReliefPreviewTile(tile, exactBounds) : tile;
        if (target && !drawCanvasRectWithStudioTactileRelief(context, source, target, {
          brushIdOrFamily: brushId, opacity, worldOriginX, worldOriginY, worldScale, clearDestinationRect: true,
        })) exact = false;
      }
      if (exact) this.paintedReliefPreviewKey = studioLiveReliefPreviewKey(opacity, brushId);
      this.previewTail.repaintIfPresent(context, source, opacity, (ctx, ox, oy) => this.applyActiveTransform(ctx, ox, oy));
      this.pendingReliefTiles.clear();
    }, 48);
  }

  private cancelReliefDebounce(): void {
    if (this.pendingReliefTimer !== null) { clearTimeout(this.pendingReliefTimer); this.pendingReliefTimer = null; }
  }

  private accumulateSettleFlattenUnion(marks: readonly StudioDynamicBrushCoverageMark[]): void {
    const surface = this.surface, canvas = this.activeCanvas;
    if (!surface || !canvas) return;
    const rect = presentationRectForMarks(marks, surface, this.dpr, canvas);
    if (rect) this.settleFlattenUnionRect = unionPresentationPixelRects(this.settleFlattenUnionRect, rect);
  }

  private flattenActiveToSettled(opacity: number): boolean {
    const context = this.settledContext, canvas = this.activeCanvas;
    if (!context || !canvas) return false;
    this.cancelReliefDebounce();
    this.pendingReliefTiles.clear();
    const union = this.settleFlattenUnionRect;
    const crop = union
      ? { x: union.x, y: union.y, width: Math.min(union.width, canvas.width - union.x), height: Math.min(union.height, canvas.height - union.y) }
      : null;
    try {
      const targetRect = crop ?? { x: 0, y: 0, width: canvas.width, height: canvas.height };
      const surface = this.surface, brushId = this.active?.style.brushId;
      // 기존 획 위에서의 합성 반올림은 바꾸지 않는다. 최신 질감이 완성된 빈 정착 표면에서만 재사용한다.
      if (crop && brushId && this.active?.paintTubeCache && this.settled.length === 0 && this.presentationCanvas
        && this.paintedReliefPreviewKey === studioLiveReliefPreviewKey(opacity, brushId)) {
        studioCopyExactReliefPreview(context, this.presentationCanvas, crop);
        return true;
      }
      if (surface && targetRect.width > 0 && targetRect.height > 0 && getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(brushId) !== "none") {
        const T = 256, tx0 = Math.floor(targetRect.x / T), ty0 = Math.floor(targetRect.y / T);
        const tx1 = Math.floor((targetRect.x + targetRect.width - 1) / T), ty1 = Math.floor((targetRect.y + targetRect.height - 1) / T);
        const worldOriginX = surface.left / Math.max(1e-4, surface.documentScale);
        const worldOriginY = surface.top / Math.max(1e-4, surface.documentScale);
        const worldScale = this.dpr * surface.documentScale;
        let allOk = true;
        for (let ty = ty0; ty <= ty1; ty += 1) {
          for (let tx = tx0; tx <= tx1; tx += 1) {
            const x = Math.max(targetRect.x, tx * T), y = Math.max(targetRect.y, ty * T);
            const w = Math.min(targetRect.x + targetRect.width, (tx + 1) * T) - x;
            const h = Math.min(targetRect.y + targetRect.height, (ty + 1) * T) - y;
            if (w > 0 && h > 0 && !drawCanvasRectWithStudioTactileRelief(context, canvas, { x, y, width: w, height: h }, {
              brushIdOrFamily: brushId, opacity, worldOriginX, worldOriginY, worldScale,
            })) { allOk = false; break; }
          }
          if (!allOk) break;
        }
        if (allOk) return true;
      }
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = clamp01(opacity);
      if (!crop) context.drawImage(canvas, 0, 0);
      else if (crop.width > 0 && crop.height > 0) context.drawImage(canvas, crop.x, crop.y, crop.width, crop.height, crop.x, crop.y, crop.width, crop.height);
      context.restore();
      return true;
    } catch {
      try { context.restore(); } catch { /* noop */ }
      return false;
    }
  }

  private replay(): void {
    this.clearActiveRect();
    this.clearSettledRect();
    if (!this.surfaceReady()) {
      this.recordReleaseDebug("replay-surface-not-ready");
      return;
    }
    let replayIndex = 0;
    for (const stroke of this.settled) {
      let marks = stroke.cachedMarks;
      if (!marks) {
        const exact = this.exactPlan(stroke.style, stroke.source);
        if (exact) {
          marks = exact.marks;
          stroke.cachedMarks = marks;
        }
      }
      if (
        !marks
        || !this.drawMarksToActive(marks)
        || !this.flattenActiveToSettled(stroke.style.opacity)
      ) {
        this.lastFailureReason = "surface-render";
        this.recordReleaseDebug("replay-settled-failed", {
          failedAtIndex: replayIndex,
          exactPlanned: Boolean(marks),
        });
        this.clearActiveRect();
        this.clearSettledRect();
        return;
      }
      this.clearActiveRect();
      replayIndex += 1;
    }
    const active = this.active;
    if (!active) return;
    if (plansFromWholePath(active.style)) {
      active.fixedStamps = []; active.fixedStampCursor = undefined; active.markCount = 0; active.r8AlphaMapBytes = 0; active.retainedMarks = undefined;
      this.lastFailureReason = null;
      while (this.appendFixedStamps(active).status === "appended");
      return;
    }
    const exact = this.exactPlan(active.style, active.source);
    if (!exact || !this.drawMarksToActive(exact.marks, active.style.opacity)) {
      this.failActive("surface-render");
      return;
    }
    active.markCount = exact.marks.length;
    active.r8AlphaMapBytes = exact.r8AlphaMapBytes;
    active.acceptedCausalDabCount = exact.dabCount;
    active.acceptedPrefixReceipt = exact.acceptedPrefixReceipt;
    active.stampGrid = exact.stampGrid;
    const dryMediaAccumulator = createDryMediaUnionAccumulator(exact.marks);
    active.dryMediaUnionAccumulator = dryMediaAccumulator ?? undefined;
    active.lastAcceptedCausalDab = dryMediaAccumulator
      ? exact.lastDab
      : undefined;
    active.paintTubeCache = active.style.materialIdentity?.brushCatalogId === "paint-tube"
      ? createPaintTubeCacheFromMarks(exact.marks)
      : undefined;
    this.lastFailureReason = null;
  }

  private failActive(
    reason: StudioLiveDynamicBrushFailureReason,
  ): StudioLiveDynamicBrushOperationFailure {
    this.lastFailureReason = reason;
    // 브라우저 감사 진단 브레드크럼: 명시적 거부/사용 불가 상태는 호스트가 다음 동작을
    // 선택할 때까지 마지막으로 수락된 소스와 픽셀을 유지한다.
    (globalThis as {
      __studioDynamicOverlayDebug?: {
        lastFailure: StudioLiveDynamicBrushFailureReason;
        at: number;
      };
    }).__studioDynamicOverlayDebug = { lastFailure: reason, at: performance.now() };
    return dynamicBrushOperationFailure(reason);
  }

  private updatePreviewTail(active: ActiveDynamicStroke, tailDabs: readonly StudioDynamicBrushDab[]): void {
    const budget = STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET - active.markCount;
    const planned = tailDabs.length > 0 && budget > 0 ? planMarks(active.style, studioDynamicBrushDabVariationsFromTransforms(tailDabs, active.style.transforms), { stampGrid: active.stampGrid, markBudget: budget, r8AlphaMapByteBudget: Math.max(0, STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET - active.r8AlphaMapBytes) }) : null;
    const marks = planned?.ok ? planned.marks : [];
    const rect = marks.length > 0 && this.surface && this.presentationCanvas ? presentationRectForMarks(marks, this.surface, this.dpr, this.presentationCanvas) : null;
    this.previewTail.update({ context: this.presentationContext, source: this.activeCanvas, destination: this.presentationCanvas, surfaceUsable: this.surfaceUsable, opacity: active.style.opacity, marks, rect, contactRect: this.contactPlaceholderRect, applyTransform: (ctx, ox, oy) => this.applyActiveTransform(ctx, ox, oy), onClearContact: () => { this.contactPlaceholderRect = null; }, onReliefDirty: (dirty, w, h, op) => { this.paintedReliefPreviewKey = null; this.cancelReliefDebounce(); if (getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(active.style.brushId) !== "none") { recordStudioReliefTiles(this.pendingReliefTiles, dirty, w, h); this.scheduleReliefDebounce(op); } } });
  }

  private resetActiveState(): void {
    this.pendingFirstDabRaf = cancelStudioLiveOverlayFrame(this.pendingFirstDabRaf);
    this.pendingBeginRaf = cancelStudioLiveOverlayFrame(this.pendingBeginRaf);
    this.cancelReliefDebounce();
    this.pendingReliefTiles.clear();
    this.pendingFirstDab = null;
    this.pendingBeginElement = null;
    this.previewTail.reset();
    this.active = null;
  }

  private canDeferFirstDabRaster(): boolean {
    return typeof requestAnimationFrame === "function"
      && typeof PerformanceObserver !== "undefined"
      && PerformanceObserver.supportedEntryTypes?.includes("longtask") === true;
  }

  private flushPendingFirstDab(): void {
    const dabs = this.pendingFirstDab;
    const active = this.active;
    if (!dabs || !active) return;
    this.pendingFirstDab = null;
    if (this.pendingFirstDabRaf) {
      cancelAnimationFrame(this.pendingFirstDabRaf);
      this.pendingFirstDabRaf = 0;
    }
    this.appendDabs(active, dabs);
  }

  private surfaceReady(): boolean {
    return this.surfaceUsable
      && this.surface !== null
      && this.activeCanvas !== null
      && this.presentationCanvas !== null
      && this.settledCanvas !== null
      && this.activeContext !== null
      && this.presentationContext !== null
      && this.settledContext !== null;
  }

  paintContactFromElement(element: DrawEl): boolean {
    const x = finiteCoordinate(element.points[0]);
    const y = finiteCoordinate(element.points[1]);
    if (x === null || y === null) return false;
    this.paintImmediateContact(
      {
        color: element.stroke,
        width: Math.max(1, element.strokeWidth),
        opacity: Math.max(0, Math.min(1, element.opacity ?? 1)),
      },
      { x, y },
    );
    return this.presentationContext !== null && this.surface !== null;
  }

  private paintImmediateContact(
    style: Pick<DetachedDynamicStrokeStyle, "color" | "width" | "opacity">,
    first: { readonly x: number; readonly y: number },
  ): void {
    const context = this.presentationContext;
    const surface = this.surface;
    if (!context || !surface || !this.surfaceUsable) return;
    const scale = this.dpr * surface.documentScale;
    context.save();
    if (surface.flipX) {
      context.setTransform(
        -scale,
        0,
        0,
        scale,
        (surface.documentWidth * surface.documentScale - surface.left) * this.dpr,
        -surface.top * this.dpr,
      );
    } else {
      context.setTransform(
        scale,
        0,
        0,
        scale,
        -surface.left * this.dpr,
        -surface.top * this.dpr,
      );
    }
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = Math.max(0.72, Math.min(1, style.opacity));
    context.fillStyle = style.color;
    const radius = Math.max(2.8, style.width * 0.34);
    context.beginPath();
    context.arc(first.x, first.y, radius, 0, Math.PI * 2);
    context.fill();
    context.restore();
    this.recordContactPlaceholderRect(first.x, first.y, radius);
  }

  /**
   * {@link presentationRectForMarks}와 같은 변환·같은 3px 프린지로 자리표시 원의 픽셀 rect 를
   * 기록한다. begin 경로가 원을 두 번(요소 폭 → 스타일 폭) 그릴 수 있으므로 합집합으로 쌓는다.
   */
  private recordContactPlaceholderRect(
    centerX: number,
    centerY: number,
    radius: number,
  ): void {
    const surface = this.surface;
    const canvas = this.presentationCanvas;
    if (!surface || !canvas) return;
    const scale = this.dpr * surface.documentScale;
    const translateX = surface.flipX
      ? (surface.documentWidth * surface.documentScale - surface.left) * this.dpr
      : -surface.left * this.dpr;
    const translateY = -surface.top * this.dpr;
    const firstPixelX = (surface.flipX ? -scale : scale) * (centerX - radius) + translateX;
    const secondPixelX = (surface.flipX ? -scale : scale) * (centerX + radius) + translateX;
    const firstPixelY = scale * (centerY - radius) + translateY;
    const secondPixelY = scale * (centerY + radius) + translateY;
    const fringe = 3;
    const minimumPixelX = Math.max(
      0,
      Math.floor(Math.min(firstPixelX, secondPixelX)) - fringe,
    );
    const minimumPixelY = Math.max(
      0,
      Math.floor(Math.min(firstPixelY, secondPixelY)) - fringe,
    );
    const maximumPixelX = Math.min(
      canvas.width,
      Math.ceil(Math.max(firstPixelX, secondPixelX)) + fringe,
    );
    const maximumPixelY = Math.min(
      canvas.height,
      Math.ceil(Math.max(firstPixelY, secondPixelY)) + fringe,
    );
    const width = maximumPixelX - minimumPixelX;
    const height = maximumPixelY - minimumPixelY;
    if (width <= 0 || height <= 0) return;
    this.contactPlaceholderRect = unionPresentationPixelRects(
      this.contactPlaceholderRect,
      { x: minimumPixelX, y: minimumPixelY, width, height },
    );
  }

  private applyActiveTransform(context: CanvasRenderingContext2D, offsetX = 0, offsetY = 0): void {
    const surface = this.surface!;
    const scale = this.dpr * surface.documentScale;
    if (surface.flipX) {
      context.setTransform(-scale, 0, 0, scale, (surface.documentWidth * surface.documentScale - surface.left) * this.dpr + offsetX, -surface.top * this.dpr + offsetY);
    } else {
      context.setTransform(scale, 0, 0, scale, -surface.left * this.dpr + offsetX, -surface.top * this.dpr + offsetY);
    }
  }

  private preparedActive(): CanvasRenderingContext2D | null {
    const context = this.activeContext;
    if (!context || !this.surface || !this.surfaceUsable) return null;
    context.save();
    this.applyActiveTransform(context);
    context.globalCompositeOperation = "source-over";
    return context;
  }

  private applySurface(): void {
    const activeCanvas = this.activeCanvas;
    const presentationCanvas = this.presentationCanvas;
    const settledCanvas = this.settledCanvas;
    const surface = this.surface;
    if (!activeCanvas || !presentationCanvas || !settledCanvas || !surface) {
      this.surfaceUsable = false;
      return;
    }
    const cssPixels = Math.max(1, surface.width) * Math.max(1, surface.height);
    this.surfaceUsable = cssPixels * 3 <= STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS;
    if (!this.surfaceUsable) {
      this.releaseSurfaceBackingStores();
      return;
    }
    this.dpr = liveDynamicDevicePixelRatio(surface);
    // Dynamic tip/grain/dual material must not become visibly softer while the pointer is down.
    // If all three live canvases cannot retain native density, fail closed before painting a
    // pixel and let the exact retained renderer remain authoritative.
    if (this.dpr + POINT_EPSILON < nativeStudioDevicePixelRatio()) {
      this.surfaceUsable = false;
      this.releaseSurfaceBackingStores();
      return;
    }
    const width = Math.max(1, Math.round(surface.width * this.dpr));
    const height = Math.max(1, Math.round(surface.height * this.dpr));
    if (
      (activeCanvas.width !== width || activeCanvas.height !== height)
      && (this.active !== null || this.settled.length > 0)
    ) {
      // 치수 변경은 세 백킹 비트맵을 조용히 지운다 — setSurface 의 replay 가 복구를 맡지만,
      // 실패 프레임에서 지워진 시점을 확정할 수 있게 남긴다.
      this.recordReleaseDebug("surface-resize-wipe", {
        fromWidth: activeCanvas.width,
        fromHeight: activeCanvas.height,
        toWidth: width,
        toHeight: height,
      });
    }
    if (activeCanvas.width !== width) activeCanvas.width = width;
    if (activeCanvas.height !== height) activeCanvas.height = height;
    if (presentationCanvas.width !== width) presentationCanvas.width = width;
    if (presentationCanvas.height !== height) presentationCanvas.height = height;
    if (settledCanvas.width !== width) settledCanvas.width = width;
    if (settledCanvas.height !== height) settledCanvas.height = height;
    this.surfaceUsable =
      width * height * 3 <= STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS;
    if (!this.surfaceUsable) this.releaseSurfaceBackingStores();
  }

  /** 활성 세션 중에는 숨겨진 커버리지 백킹을 유지하고, 유휴·트림·백그라운드·해제 시에만 `1×1` 로 파기한다. */
  private scheduleIdleCoveragePark(): void {
    if (this.active !== null || this.pendingBeginElement !== null) return;
    const canvas = this.activeCanvas;
    if (!canvas || (canvas.width <= 1 && canvas.height <= 1)) return;
    this.idleCoveragePark.schedule();
  }
  private parkCoverageBackingStoreIfIdle(): void {
    this.idleCoveragePark.cancel();
    if (this.active !== null || this.pendingBeginElement !== null) return;
    if (this.activeCanvas) releaseStudioLiveOverlayCanvas(this.activeCanvas);
  }

  private restoreCoverageBackingStore(): void {
    const canvas = this.activeCanvas;
    const surface = this.surface;
    if (!canvas || !surface || !this.surfaceUsable) return;
    const width = Math.max(1, Math.round(surface.width * this.dpr));
    const height = Math.max(1, Math.round(surface.height * this.dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  private releaseSurfaceBackingStores(): void {
    this.dpr = 1;
    for (
      const canvas of [
        this.activeCanvas,
        this.presentationCanvas,
        this.settledCanvas,
      ]
    ) {
      if (!canvas) continue;
      // Resizing releases the old RGBA allocation and clears the bitmap. Keep a real 1 × 1
      // surface so a context acquired by the long-lived host remains valid for a later viewport.
      releaseStudioLiveOverlayCanvas(canvas);
    }
    // A mock canvas or an already-minimal real canvas may not observe a dimension mutation.
    // Explicitly clear all three bitmaps after the provider releases their backing stores. The
    // retained source arrays remain available for an explicit later rebuild.
    this.clearActiveRect();
    this.clearSettledRect();
  }

  private clearActiveRect(): void {
    this.paintedReliefPreviewKey = null;
    this.previewTail.clearRect();
    clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
    clearStudioLiveOverlayCanvas(this.presentationContext, this.presentationCanvas);
    this.settleFlattenUnionRect = null;
    this.contactPlaceholderRect = null;
  }

  private clearSettledRect(): void {
    clearStudioLiveOverlayCanvas(this.settledContext, this.settledCanvas);
  }
}
