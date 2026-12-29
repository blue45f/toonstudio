import type { StudioOilRibbonCarrierPlan } from "../brush/studio-oil-ribbon-carrier-types";
import { StudioLiveOilUnderlayPainter } from "./studio-live-oil-underlay-paint";
import { StudioMaterialBrushPlanner, renderStudioMaterialBrushMarks } from "../brush/studio-material-brush-runtime";
/**
 * Append-only live canvas for oil and pencil.
 *
 * Konva `sceneFunc` replans and repaints the whole growing stroke every pointer frame. That is
 * the 90–140ms long task on those families. This surface keeps accepted pixels and paints only
 * the unseen suffix with the same planners the committed renderer uses.
 */

import {
  mapStudioBrushAliasPressure,
  studioBrushAliasEffectiveDiameter,
} from "../brush/studio-brush-alias-profile";
import {
  advanceStudioRetainedFinitePoints,
  createStudioRetainedPointStreamCursor,
  expandStudioDocBounds,
  resolveStudioRetainedCalligraphyRenderInputIncremental,
  resolveStudioRetainedEraserRenderInputIncremental,
  resolveStudioRetainedHighlighterTapInput,
  resolveStudioRetainedPencilRenderInputIncremental,
  sameStudioNumberSeries,
  syncCopiedNumberSeries,
  type StudioRetainedPointStreamCursor,
} from "../brush/studio-brush-antigrid-parity";
import { resolveStudioBrushRuntimeProgramSet } from "../brush/studio-brush-composition-runtime";
import { resolveStudioCalligraphyRenderTip } from "../brush/studio-calligraphy-nib-profile";
import { planStudioCalligraphyRibbon } from "../brush/studio-calligraphy-ribbon";
import { studioOilFamilyPlanFields } from "../brush/studio-fluid-paint-reference";
import { resolveStudioOilRetainedPrograms } from "../brush/studio-oil-commit-cache";
import { studioLiveVisibleTapDocumentRadius } from "../brush/studio-live-visible-tap";
import {
  StudioOilRibbonCarrierPlanner,
  paintStudioOilRibbonCarrier,
  planStudioOilRibbonCarrier,
  studioOilRibbonProgramsForBrush,
  type StudioOilRibbonPaintContext,
} from "../brush/studio-oil-ribbon-carrier";
import {
  STUDIO_PENCIL_RIBBON_ALPHA_BUCKET_COUNT,
  appendStudioPencilAliasPassPointsSuffix,
  studioPencilAliasPasses,
  studioPencilRibbonAlphaBucket,
} from "../brush/studio-pencil-alias-passes";
import { isStudioBoundedFlowPaintModelCompatible } from "../brush/studio-stroke-paint-model";
import {
  createStudioIncrementalCalligraphySegmentBuilder,
  resolveStudioBrushRenderFamily,
  resolveStudioFreehandRenderPath,
  strokeRenderDistance,
  type StudioIncrementalCalligraphySegmentBuilder,
} from "../brush/brush";
import {
  FX_OIL_DAB_CAP,
  FxOilDabPlanner,
  createStudioIncrementalFxPressurePathBuilder,
  fxBrushSeedFromKey,
  isStudioFxPressureBrushId,
  planOilBrushDabs,
  type FxOilDab,
  type StudioIncrementalFxPressurePathBuilder,
} from "../workspace/fx-brush";
import {
  createStudioIncrementalHighlighterWashRibbonBuilder,
  planStudioHighlighterWashTap,
  resolveStudioHighlighterWashBrushId,
  traceStudioHighlighterWashDetail,
  traceStudioHighlighterWashPlan,
  type StudioIncrementalHighlighterWashRibbonBuilder,
} from "../workspace/highlighter-wash-ribbon";
import {
  acquireStudioLowLatencyCanvas2dContext,
  decideStudioNativeLiveSurfaceResolution,
  type StudioNativeLiveSurfaceResolutionDecision,
} from "../studio-low-latency-canvas";
import {
  createStudioIncrementalRetainedMediaCurveBuilder,
  planStudioRetainedMediaTapDab,
  resolveStudioRetainedMediaPressureProfileId,
  type StudioIncrementalRetainedMediaCurveBuilder,
} from "../workspace/retained-media-pressure";
import { planStudioRetainedMediaRibbon } from "../workspace/retained-media-ribbon";

import { paintStudioLivePencilProgram, type StudioLivePencilPaintCommand } from "./studio-live-pencil-paint-program";
import {
  paintStudioLiveRetainedCalligraphyRun,
  paintStudioLiveRetainedEllipticalTap,
  paintStudioLiveRetainedRoundStroke,
} from "./studio-live-retained-stroke-paint";

import type { DrawEl } from "../studio-element-model";
import type { StudioLiveInkSurface } from "./studio-live-ink-overlay";
import {
  clearStudioLiveOverlayCanvas,
  releaseStudioLiveOverlayCanvas,
} from "./studio-live-overlay-canvas-cleanup";

export type StudioLiveRetainedMediaKind =
  | "material"
  | "oil"
  | "pencil"
  | "calligraphy"
  | "highlighter"
  | "eraser";

export type StudioLiveRetainedMediaUnavailableReason = "surface-unavailable";
export type StudioLiveRetainedMediaRejectedReason = "unsupported" | "stroke-identity";
export type StudioLiveRetainedMediaFailureReason =
  | StudioLiveRetainedMediaUnavailableReason
  | StudioLiveRetainedMediaRejectedReason;

export type StudioLiveRetainedMediaOperationFailure =
  | {
      readonly status: "unavailable";
      readonly reason: StudioLiveRetainedMediaUnavailableReason;
    }
  | {
      readonly status: "rejected";
      readonly reason: StudioLiveRetainedMediaRejectedReason;
    };

function retainedMediaOperationFailure(
  reason: StudioLiveRetainedMediaFailureReason,
): StudioLiveRetainedMediaOperationFailure {
  return reason === "surface-unavailable"
    ? { status: "unavailable", reason }
    : { status: "rejected", reason };
}

export type StudioLiveRetainedMediaBeginResult =
  | { readonly status: "started"; readonly kind: StudioLiveRetainedMediaKind }
  | StudioLiveRetainedMediaOperationFailure;

export type StudioLiveRetainedMediaAppendResult =
  | { readonly status: "appended" | "noop" }
  | StudioLiveRetainedMediaOperationFailure;

export type StudioLiveRetainedMediaEndResult =
  | { readonly status: "settled" }
  | StudioLiveRetainedMediaOperationFailure;

export function studioLiveRetainedMediaOverlaySupportsElement(
  element: DrawEl,
): boolean {
  if ((element.kind ?? "freehand") !== "freehand") return false;
  if (element.mode === "eraser") return true;
  if ((element.mode ?? "pen") !== "pen") return false;
  if (element.fill !== undefined && element.fill !== null) return false;
  if (element.brushEnginePrograms?.material) return true;
  // bounded-flow-v2 다이내믹 획은 다이내믹 오버레이가 커밋과 동일한 dab 플랜으로 그린다.
  // 이 오버레이가 패밀리만 보고 가로채면 라이브가 일반 캐리어(균일 실선)로 그려져 커밋과
  // 갈라진다 — 장경로 실측: erodible-pencil energy 0.35 붕괴 + 79px 라이브 전용 시작원,
  // oil--knife-edge 1307px 라이브 전용 시작원. 입장 체인에서 이 판정이 다이내믹보다 먼저
  // 평가되므로 여기서 명시적으로 양보해야 한다.
  if (isStudioBoundedFlowPaintModelCompatible(element)) return false;
  const family = resolveStudioBrushRenderFamily(element.brush ?? "pen");
  return family === "oil"
    || family === "pencil"
    || family === "calligraphy"
    || family === "highlighter";
}

function retainedKind(element: DrawEl): StudioLiveRetainedMediaKind | null {
  if (element.mode === "eraser") return "eraser";
  if (element.brushEnginePrograms?.material) return "material";
  const family = resolveStudioBrushRenderFamily(element.brush ?? "pen");
  return family === "oil"
    || family === "pencil"
    || family === "calligraphy"
    || family === "highlighter"
    ? family
    : null;
}

function finiteCoordinate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function oilRadiusMean(dabs: readonly { radiusY: number }[]): number {
  let sum = 0;
  for (const dab of dabs) sum += dab.radiusY;
  return Math.max(1, sum / Math.max(1, dabs.length));
}

function oilMaxPaddingRadius(dabs: readonly { radiusX: number; radiusY: number }[], minRadius: number): number {
  let max = minRadius;
  for (const dab of dabs) {
    if (dab.radiusX > max) max = dab.radiusX;
    if (dab.radiusY > max) max = dab.radiusY;
  }
  return max;
}

const OIL_REPAINT_DUTY_DIVISOR = 3;

interface ActiveRetainedStroke {
  materialPlanner?: StudioMaterialBrushPlanner;
  readonly id: string;
  readonly kind: StudioLiveRetainedMediaKind;
  element: DrawEl;
  paintedDabs: number;
  paintedOilPasses: number;
  paintedOilCoordCount: number;
  paintedOilPressures: number[] | null;
  lastOilRepaintAt: number;
  lastOilRepaintMs: number;
  paintedPencilMarks: number;
  paintedSourceSegments: number;
  oilPlanner: FxOilDabPlanner | null;
  oilCarrierPlanner: StudioOilRibbonCarrierPlanner | null;
  oilSourceCursor?: StudioRetainedPointStreamCursor;
  sourceCursor?: StudioRetainedPointStreamCursor;
  pencilJitterPoints?: number[][];
  fxPressurePathBuilder?: StudioIncrementalFxPressurePathBuilder;
  highlighterWashBuilder?: StudioIncrementalHighlighterWashRibbonBuilder;
  highlighterCoverageCanvas?: HTMLCanvasElement | null;
  highlighterCoverageContext?: CanvasRenderingContext2D | null;
  highlighterPaintedRunRefs?: WeakSet<object>;
  highlighterDocBounds?: [number, number, number, number] | null;
  highlighterLastAlpha?: number;
  calligraphySegments?: StudioIncrementalCalligraphySegmentBuilder;
  pencilCurves?: StudioIncrementalRetainedMediaCurveBuilder[];
  pencilProgram?: StudioLivePencilPaintCommand[];
}

type StudioRetainedRedoPixelSnapshot = {
  readonly strokeIds: readonly string[];
  readonly pixels: ImageData;
  readonly width: number;
  readonly height: number;
  readonly hadPixels: boolean;
};

export class StudioLiveRetainedMediaOverlayRenderer {
  readonly oilUnderlay = new StudioLiveOilUnderlayPainter();
  private activeCanvas: HTMLCanvasElement | null = null;
  private settledCanvas: HTMLCanvasElement | null = null;
  private activeContext: CanvasRenderingContext2D | null = null;
  private settledContext: CanvasRenderingContext2D | null = null;
  private surface: StudioLiveInkSurface | null = null;
  private dpr = 1;
  private resolutionDecision: StudioNativeLiveSurfaceResolutionDecision | null = null;
  private active: ActiveRetainedStroke | null = null;
  private settled: DrawEl[] = [];
  private readonly settledPencilPrograms = new Map<string, readonly StudioLivePencilPaintCommand[]>();
  private readonly settledOilPlans = new Map<string, {
    readonly element: DrawEl; readonly dabs: readonly FxOilDab[]; readonly carrier: StudioOilRibbonCarrierPlan;
    readonly radiusPx: number; readonly paddingRadiusPx: number;
  }>();
  private highlighterCoverageCanvas: HTMLCanvasElement | null = null;
  private highlighterCoverageContext: CanvasRenderingContext2D | null = null;
  private settledHasPixels = false;
  private readonly hiddenSettledStrokeIds = new Set<string>();
  /** Exact full-surface pixels retained across the single pending-stroke Undo/Redo branch. */
  private retainedRedoPixelSnapshot: StudioRetainedRedoPixelSnapshot | null = null;
  private activePaintedOntoSettled = false;
  private lastFailureReason: StudioLiveRetainedMediaFailureReason | null = null;

  /** Pending wake-up for a capped repaint this overlay deferred. */
  private capRepaintWake: unknown = null;

  private readonly now: () => number;
  private readonly scheduleWake: (run: () => void, delayMs: number) => unknown;
  private readonly cancelWake: (handle: unknown) => void;

  /**
   * The clock and the timer the capped-repaint budget uses are injectable so the budget's timing
   * is exercised deterministically in tests rather than by how fast the machine happens to be.
   */
  constructor(options: {
    readonly now?: () => number;
    readonly scheduleWake?: (run: () => void, delayMs: number) => unknown;
    readonly cancelWake?: (handle: unknown) => void;
  } = {}) {
    this.now = options.now ?? (() => performance.now());
    this.scheduleWake = options.scheduleWake
      ?? ((run, delayMs) => setTimeout(run, delayMs));
    this.cancelWake = options.cancelWake
      ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  /** Drop a pending wake-up: whatever it was going to repaint is gone or already painted. */
  private clearCapRepaintWake(): void {
    if (this.capRepaintWake === null) return;
    this.cancelWake(this.capRepaintWake);
    this.capRepaintWake = null;
  }

  attach(canvases: {
    readonly activeCanvas: HTMLCanvasElement;
    readonly settledCanvas: HTMLCanvasElement;
  } | null): void {
    this.clearCapRepaintWake();
    this.oilUnderlay.reset();
    this.settledOilPlans.clear();
    releaseStudioLiveOverlayCanvas(this.highlighterCoverageCanvas);
    this.highlighterCoverageCanvas = null;
    this.highlighterCoverageContext = null;
    if (this.active) {
      this.active.highlighterCoverageCanvas = null;
      this.active.highlighterCoverageContext = null;
    }
    this.invalidateRetainedRedoPixelSnapshot();
    const nextActiveCanvas = canvases?.activeCanvas ?? null;
    const nextSettledCanvas = canvases?.settledCanvas ?? null;
    releaseStudioLiveOverlayCanvas(this.activeCanvas, nextActiveCanvas);
    releaseStudioLiveOverlayCanvas(this.settledCanvas, nextSettledCanvas);
    this.activeCanvas = nextActiveCanvas;
    this.settledCanvas = nextSettledCanvas;
    this.activeContext = this.activeCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.activeCanvas)
      : null;
    this.settledContext = this.settledCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.settledCanvas)
      : null;
    this.applySurface();
    if (this.active || this.settled.length > 0) this.replay();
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
    this.invalidateRetainedRedoPixelSnapshot();
    this.applySurface();
    if (this.active || this.settled.length > 0) this.replay();
  }

  get isActive(): boolean {
    return this.active !== null;
  }

  get hasSettledStrokes(): boolean {
    return this.settled.length > 0;
  }

  get settledStrokeCount(): number {
    return this.settled.length;
  }

  /** Diagnostics for retained-command ownership; released prefixes must return this to zero. */
  get retainedPencilCommandCount(): number {
    let count = this.active?.pencilProgram?.length ?? 0;
    for (const program of this.settledPencilPrograms.values()) count += program.length;
    return count;
  }

  get lastOperationFailureReason(): StudioLiveRetainedMediaFailureReason | null {
    return this.lastFailureReason;
  }

  get isNativeSurfaceReady(): boolean {
    return this.activeContext !== null
      && this.surface !== null
      && this.resolutionDecision?.ok === true;
  }

  begin(element: DrawEl): StudioLiveRetainedMediaBeginResult {
    this.invalidateRetainedRedoPixelSnapshot();
    if (!studioLiveRetainedMediaOverlaySupportsElement(element)) {
      return retainedMediaOperationFailure("unsupported");
    }
    if (!this.isNativeSurfaceReady) {
      return retainedMediaOperationFailure("surface-unavailable");
    }
    const kind = retainedKind(element);
    if (!kind) return retainedMediaOperationFailure("unsupported");
    if (this.active) {
      this.resetActiveState();
      this.replay();
    }
    this.active = {
      id: element.id,
      kind,
      element,
      paintedDabs: 0,
      paintedOilPasses: 0,
      paintedOilCoordCount: 0,
      paintedOilPressures: null,
      lastOilRepaintAt: 0,
      lastOilRepaintMs: 0,
      paintedPencilMarks: 0,
      paintedSourceSegments: 0,
      oilPlanner: kind === "oil" ? new FxOilDabPlanner() : null,
      oilCarrierPlanner: kind === "oil" ? new StudioOilRibbonCarrierPlanner() : null,
    };
    this.activePaintedOntoSettled = false;
    const painted = this.paintSuffix(this.active, element, this.activeContext);
    if (!painted) {
      return this.failActive("surface-unavailable");
    }
    this.lastFailureReason = null;
    return { status: "started", kind };
  }

  appendFrom(
    element: DrawEl,
    /** Internal: pointer-up, so the capped-repaint budget must not defer this paint. */
    finalize = false,
  ): StudioLiveRetainedMediaAppendResult {
    if (this.lastFailureReason) {
      return retainedMediaOperationFailure(this.lastFailureReason);
    }
    const active = this.active;
    if (!active) return retainedMediaOperationFailure("stroke-identity");
    if (element.id !== active.id || retainedKind(element) !== active.kind) {
      return this.failActive("stroke-identity");
    }
    if (!this.isNativeSurfaceReady) {
      return this.failActive("surface-unavailable");
    }
    active.element = element;
    // The oil pass counter is read on its own rather than added to the others. `paintedDabs` can
    // FALL — an authoritative draft that retracts a predicted suffix replans to fewer dabs — and a
    // drop of hundreds would swallow the `+1` a real repaint contributes, reporting `noop` for a
    // frame that cleared and repainted the canvas.
    const beforeOilPasses = active.paintedOilPasses;
    const before = active.paintedDabs
      + active.paintedPencilMarks + active.paintedSourceSegments;
    if (!this.paintSuffix(active, element, this.activeContext, finalize)) {
      return this.failActive("surface-unavailable");
    }
    const after = active.paintedDabs
      + active.paintedPencilMarks + active.paintedSourceSegments;
    const painted = active.paintedOilPasses > beforeOilPasses || after > before;
    return { status: painted ? "appended" : "noop" };
  }

  end(element: DrawEl): StudioLiveRetainedMediaEndResult {
    if (this.lastFailureReason) {
      return retainedMediaOperationFailure(this.lastFailureReason);
    }
    if (!this.active) return retainedMediaOperationFailure("stroke-identity");
    if (element.id !== this.active.id || retainedKind(element) !== this.active.kind) {
      return this.failActive("stroke-identity");
    }
    if (!this.isNativeSurfaceReady) return this.failActive("surface-unavailable");
    this.active.element = element;
    // Only a stationary pencil tap needs its screen-space visibility hint replaced at release.
    // Travel keeps its issued paint program: rebuilding thousands of points here stalls input.
    if (this.active.kind === "highlighter"
      || ((this.active.kind === "pencil" || this.active.kind === "calligraphy")
        && this.active.paintedSourceSegments === 0)
      || (this.active.kind === "eraser" && (this.surface?.documentScale ?? 1) < 1)) {
      clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
      const fullActive = StudioLiveRetainedMediaOverlayRenderer.createActiveStroke(element.id, this.active.kind, element);
      if (!this.paintSuffix(fullActive, element, this.activeContext, true)) {
        return this.failActive("surface-unavailable");
      }
      this.active.pencilProgram = fullActive.pencilProgram;
    } else {
      // Pointer-up seals whatever is on the active canvas into settled, so a capped bed that is
      // still holding a deferred tail has to flush it here. It stays a normal append otherwise:
      // a bed that already matches this element is still skipped rather than rebuilt for nothing.
      const appended = this.appendFrom(element, true);
      if (appended.status === "unavailable" || appended.status === "rejected") return appended;
    }
    if (!this.activePaintedOntoSettled && !this.flattenActiveToSettled()) {
      return this.failActive("surface-unavailable");
    }
    if (this.active.kind === "pencil" && this.active.pencilProgram) {
      this.settledPencilPrograms.set(this.active.id, this.active.pencilProgram);
    }
    this.settled.push(this.active.element);
    this.resetActiveState();
    this.clearActiveRect();
    return { status: "settled" };
  }

  releaseSettledPrefix(count: number): number {
    this.invalidateRetainedRedoPixelSnapshot();
    const requested = count === Number.POSITIVE_INFINITY
      ? this.settled.length
      : Number.isFinite(count)
        ? Math.max(0, Math.floor(count))
        : 0;
    const released = Math.min(requested, this.settled.length);
    if (released === 0) return 0;
    const releasedStrokes = this.settled.slice(0, released);
    this.settled = this.settled.slice(released);
    for (const stroke of releasedStrokes) {
      if (!this.settled.some((remaining) => remaining.id === stroke.id)) {
        this.settledPencilPrograms.delete(stroke.id);
        this.settledOilPlans.delete(stroke.id);
        this.hiddenSettledStrokeIds.delete(stroke.id);
      }
    }
    this.replay();
    return released;
  }

  resetActive(): boolean {
    const hadOperation = this.active !== null || this.lastFailureReason !== null;
    if (!hadOperation) return false;
    this.resetActiveState();
    this.lastFailureReason = null;
    this.replay();
    return true;
  }

  /** Hide only an undone batch; older strokes may still be awaiting canonical handoff. */
  hideSettledPixels(strokeIds?: readonly string[]): boolean {
    const selected = strokeIds ? new Set(strokeIds) : null;
    const strokes = this.settled.filter((stroke) => (
      (!selected || selected.has(stroke.id))
      && !this.hiddenSettledStrokeIds.has(stroke.id)
    ));
    if (strokes.length === 0) return false;
    // The product owns one pending retained-stroke redo branch. Capture the exact composited
    // pixels before hiding it so immediate Redo restores oil/bristle texture byte-for-byte rather
    // than rebuilding the stroke through a fresh incremental planner.
    if (this.hiddenSettledStrokeIds.size === 0) {
      this.captureRetainedRedoPixelSnapshot(strokes.map((stroke) => stroke.id));
    }
    for (const stroke of strokes) this.hiddenSettledStrokeIds.add(stroke.id);
    this.replaySettledOnly();
    return true;
  }

  showSettledPixels(strokeIds?: readonly string[]): boolean {
    const selected = strokeIds ? new Set(strokeIds) : null;
    const strokes = this.settled.filter((stroke) => !selected || selected.has(stroke.id));
    if (strokes.length === 0) return false;
    const hiddenStrokes = strokes.filter((stroke) => this.hiddenSettledStrokeIds.has(stroke.id));
    // Preserve the original public contract: callers can ask for a replay even when the selected
    // strokes are already visible (for example after a document/session ownership transition).
    if (hiddenStrokes.length === 0) {
      this.replaySettledOnly();
      return true;
    }
    const ids = hiddenStrokes.map((stroke) => stroke.id);
    for (const stroke of hiddenStrokes) this.hiddenSettledStrokeIds.delete(stroke.id);
    if (this.restoreRetainedRedoPixelSnapshot(ids)) return true;
    this.invalidateRetainedRedoPixelSnapshot();
    this.replaySettledOnly();
    return true;
  }

  /** A new edit invalidates the undone overlay's redo branch. */
  discardHiddenSettledStrokes(strokeIds?: readonly string[]): void {
    this.invalidateRetainedRedoPixelSnapshot();
    const discarded = new Set(strokeIds ?? this.hiddenSettledStrokeIds);
    for (const id of discarded) {
      if (!this.hiddenSettledStrokeIds.has(id)) discarded.delete(id);
    }
    if (discarded.size === 0) return;
    this.settled = this.settled.filter((stroke) => !discarded.has(stroke.id));
    for (const id of discarded) {
      this.settledPencilPrograms.delete(id);
      this.settledOilPlans.delete(id);
      this.hiddenSettledStrokeIds.delete(id);
    }
    this.replaySettledOnly();
  }

  clear(): void {
    this.invalidateRetainedRedoPixelSnapshot();
    this.resetActiveState();
    this.lastFailureReason = null;
    this.settled = [];
    this.settledPencilPrograms.clear();
    this.settledOilPlans.clear();
    this.hiddenSettledStrokeIds.clear();
    releaseStudioLiveOverlayCanvas(this.highlighterCoverageCanvas);
    this.highlighterCoverageCanvas = null;
    this.highlighterCoverageContext = null;
    this.clearActiveRect();
    this.clearSettledRect();
  }

  private paintSuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
    /** Pointer-up. The active canvas is about to be sealed into settled, so nothing is deferred. */
    finalize = false,
  ): boolean {
    if (active.kind === "material") {
      const context = this.prepared(target);
      if (!context) return false;
      try {
        const planner = active.materialPlanner ??= new StudioMaterialBrushPlanner();
        context.globalAlpha = 1;
        const result = planner.appendBatches(element, (marks) => {
          renderStudioMaterialBrushMarks(context, marks, element.symmetry);
          if (marks.length > 0) this.markSettledPaint(active, context);
        }, finalize, () => {
          if (target === this.activeContext) clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
        });
        active.paintedDabs += result.totalMarks;
        return true;
      } finally {
        context.restore();
      }
    }
    if (active.kind === "oil") return this.paintOilSuffix(active, element, target, finalize);
    if (active.kind === "pencil") {
      return this.paintPencilSuffix(active, element, target, finalize);
    }
    if (active.kind === "calligraphy") {
      return this.paintCalligraphySuffix(active, element, target, finalize);
    }
    if (active.kind === "eraser") return this.paintEraserSuffix(active, element, target, finalize);
    return this.paintHighlighterSuffix(active, element, target);
  }

  private paintOilSuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
    finalizeOil = false,
  ): boolean {
    const context = this.prepared(target);
    if (!context) return false;
    try {
      const now = this.now();
      const isActiveTarget = target === this.activeContext;
      if (isActiveTarget) {
        const cooldownRemaining = active.lastOilRepaintAt
          + active.lastOilRepaintMs * (OIL_REPAINT_DUTY_DIVISOR - 1) - now;
        if (!finalizeOil && cooldownRemaining > 0) {
          this.clearCapRepaintWake();
          this.capRepaintWake = this.scheduleWake(() => {
            this.capRepaintWake = null;
            if (this.active === active) this.paintOilSuffix(active, active.element, target);
          }, cooldownRemaining);
          return true;
        }
        this.clearCapRepaintWake();
      }
      const cachedSettled = !isActiveTarget ? this.settledOilPlans.get(element.id) : undefined;
      if (cachedSettled && cachedSettled.element === element) {
        const paintInput = {
          carrier: cachedSettled.carrier, stroke: element.stroke, opacity: element.opacity ?? 1,
          points: cachedSettled.dabs, radiusPx: cachedSettled.radiusPx, paddingRadiusPx: cachedSettled.paddingRadiusPx,
        };
        try {
          if (!this.surface || !this.oilUnderlay.paint(context, paintInput, element.id, this.surface, this.settledCanvas, false)) {
            paintStudioOilRibbonCarrier(context as unknown as StudioOilRibbonPaintContext, { ...paintInput, skipDestinationReadback: true });
          }
        } catch { return false; }
        active.paintedDabs = cachedSettled.dabs.length;
        if (target === this.settledContext) this.settledHasPixels = true;
        return true;
      }
      const oilCursor = active.oilSourceCursor ??= createStudioRetainedPointStreamCursor();
      const prefixKept = advanceStudioRetainedFinitePoints(oilCursor, element.points, true);
      const flatPoints = oilCursor.finitePoints;
      if (flatPoints.length === 0) return true;
      const unchanged = active.paintedOilPasses > 0 && prefixKept
        && flatPoints.length === active.paintedOilCoordCount
        && sameStudioNumberSeries(element.pressures, active.paintedOilPressures);
      if (isActiveTarget && unchanged) return true;
      const brush = element.brush ?? "oil";
      const runtimeEnginePrograms = resolveStudioBrushRuntimeProgramSet(brush, element.brushEnginePrograms);
      const planInput = {
        points: resolveStudioFreehandRenderPath(flatPoints, {
          sampleSpacing: element.sampleSpacing,
          legacyMinDistance: strokeRenderDistance(element.sampleSpacing), legacyTension: 0,
        }).points,
        pressures: element.pressures,
        baseWidth: studioBrushAliasEffectiveDiameter(brush, Math.max(1, element.strokeWidth)),
        seed: fxBrushSeedFromKey(element.id),
        maxDabs: FX_OIL_DAB_CAP,
        ...studioOilFamilyPlanFields(brush),
      };
      const dabs = active.oilPlanner ? active.oilPlanner.plan(planInput) : planOilBrushDabs(planInput);
      if (dabs.length === 0) return true;
      const radiusPx = oilRadiusMean(dabs);
      const programs = resolveStudioOilRetainedPrograms(studioOilRibbonProgramsForBrush(
        brush, fxBrushSeedFromKey(element.id), runtimeEnginePrograms?.oil,
      ));
      if (isActiveTarget) clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
      const carrier = active.oilCarrierPlanner ? active.oilCarrierPlanner.plan(dabs, programs) : planStudioOilRibbonCarrier(dabs, programs);
      const paddingRadiusPx = oilMaxPaddingRadius(dabs, radiusPx);
      const paintInput = { carrier, stroke: element.stroke, opacity: element.opacity ?? 1, points: dabs, radiusPx, paddingRadiusPx };
      if (!isActiveTarget) this.settledOilPlans.set(element.id, { element, dabs, carrier, radiusPx, paddingRadiusPx });
      try {
        if (!this.surface || !this.oilUnderlay.paint(context, paintInput, element.id,
          this.surface, this.settledCanvas, isActiveTarget)) {
          paintStudioOilRibbonCarrier(context as unknown as StudioOilRibbonPaintContext,
            { ...paintInput, skipDestinationReadback: true });
        }
      } catch { return false; }
      active.paintedDabs = dabs.length;
      if (isActiveTarget) {
        active.paintedOilPasses += 1;
        active.paintedOilCoordCount = flatPoints.length;
        active.paintedOilPressures = syncCopiedNumberSeries(element.pressures, active.paintedOilPressures);
        const finishedAt = this.now();
        active.lastOilRepaintMs = finishedAt - now;
        active.lastOilRepaintAt = finishedAt;
      }
      if (target === this.settledContext) this.settledHasPixels = true;
      return true;
    } finally {
      context.restore();
    }
  }

  private paintPencilSuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
    finalize = false,
  ): boolean {
    const context = this.prepared(target);
    if (!context) return false;
    try {
      const rawPointCount = Math.floor(element.points.length / 2);
      if (rawPointCount === 0) return true;
      if (finiteCoordinate(element.points[0]) === null || finiteCoordinate(element.points[1]) === null) {
        return true;
      }
      const issue = (command: StudioLivePencilPaintCommand) => {
        paintStudioLivePencilProgram(context, [command]);
        if (target === this.activeContext) (active.pencilProgram ??= []).push(command);
      };
      const sourceCursor = active.sourceCursor ??= createStudioRetainedPointStreamCursor();
      const pencilInput = resolveStudioRetainedPencilRenderInputIncremental(element, sourceCursor);
      const { brush, width, points: pencilPoints, tension, canonicalPressures, changedFromCoord } = pencilInput;
      const profile = resolveStudioRetainedMediaPressureProfileId(brush) ?? "pencil";
      const tap = active.paintedSourceSegments === 0
        ? planStudioRetainedMediaTapDab(
            pencilPoints,
            canonicalPressures,
            profile,
            { minimumDiameterRatio: element.materialMinimumDiameterRatio },
          )
        : null;
      if (tap && active.paintedSourceSegments === 0 && active.paintedPencilMarks === 0) {
        const scale = this.surface?.documentScale ?? 1;
        const liveDraft = target === this.activeContext && !finalize;
        context.globalCompositeOperation = "source-over";
        context.fillStyle = element.stroke;
        for (const pass of studioPencilAliasPasses(brush)) {
          const documentRadius = Math.max(
            0.35,
            Math.max(0.5, width * pass.widthScale) * tap.sizeScale / 2,
          );
          const radius = liveDraft
            ? studioLiveVisibleTapDocumentRadius(documentRadius, scale)
            : documentRadius;
          issue({
            kind: "circle", x: tap.x, y: tap.y, radius, color: element.stroke,
            alpha: (element.opacity ?? 1)
              * Math.min(1, pass.opacityScale * Math.sqrt(tap.opacityScale * tap.flowScale)),
          });
        }
        active.paintedPencilMarks = 1;
        return true;
      }
      if (tap) return true;
      if (target === this.activeContext
        && active.paintedSourceSegments === 0 && active.paintedPencilMarks > 0) {
        clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
        active.pencilProgram = [];
        active.paintedPencilMarks = 0;
      }

      const passes = studioPencilAliasPasses(brush);
      const curves = active.pencilCurves ??= [];
      const passJitter = active.pencilJitterPoints ??= [];
      const startSegment = active.paintedSourceSegments === 0
        ? 0
        : Math.max(0, active.paintedSourceSegments - 1);
      const passPlans = passes.map((pass, passIndex) => {
        const builder = curves[passIndex]
          ??= createStudioIncrementalRetainedMediaCurveBuilder(
            profile,
            { tension, minimumDiameterRatio: element.materialMinimumDiameterRatio },
          );
        const jittered = appendStudioPencilAliasPassPointsSuffix(
          pencilPoints,
          pass.jitterRadius,
          passJitter[passIndex] ??= [],
          changedFromCoord,
        );
        const passCurve = builder.append(jittered, canonicalPressures);
        return {
          pass,
          curve: passCurve,
          ribbon: planStudioRetainedMediaRibbon(
            startSegment === 0
              ? passCurve
              : { ...passCurve, segments: passCurve.segments.slice(startSegment) },
            Math.max(0.5, width * pass.widthScale),
          ),
        };
      });
      const curve = passPlans[0]!.curve;
      const buckets = new Map<number, number[]>();
      const collectMark = (
        points: readonly number[],
        opacityScale: number,
        flowScale: number,
        passOpacityScale: number,
      ) => {
        if (points.length < 6) return;
        const alpha = Math.min(1, passOpacityScale * Math.sqrt(opacityScale * flowScale));
        const rung = studioPencilRibbonAlphaBucket(alpha);
        if (rung === 0) return;
        let bucket = buckets.get(rung);
        if (!bucket) {
          bucket = [];
          buckets.set(rung, bucket);
        }
        for (let index = 0; index < points.length; index += 1) {
          bucket.push(points[index]!);
        }
        bucket.push(Number.NaN);
      };
      const flushBuckets = (inherited: number) => {
        for (const [rung, coords] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
          issue({
            kind: "fill", coordinates: coords, color: element.stroke,
            alpha: inherited * (element.opacity ?? 1)
              * (rung / STUDIO_PENCIL_RIBBON_ALPHA_BUCKET_COUNT),
          });
        }
        buckets.clear();
      };
      context.fillStyle = element.stroke;
      context.strokeStyle = element.stroke;
      const inherited = context.globalAlpha;
      const paintFromSegment = active.paintedSourceSegments;
      let paintedCells = 0;
      for (const { pass, ribbon } of passPlans) {
        let passCells = 0;
        for (const run of ribbon.runs) {
          for (const cell of run.cells) {
            if (cell.sourceSegmentIndex < paintFromSegment) continue;
            collectMark(cell.points, cell.opacityScale, cell.flowScale, pass.opacityScale);
            passCells += 1;
          }
          for (const cap of run.caps) {
            if (cap.role === "start" && active.paintedSourceSegments > 0) continue;
            if (cap.role === "end" && !finalize) continue;
            collectMark(cap.points, cap.opacityScale, cap.flowScale, pass.opacityScale);
          }
        }
        flushBuckets(inherited);
        paintedCells = Math.max(paintedCells, passCells);
      }
      const validPointCount = curve.sourcePointCount;
      if (validPointCount >= 2) {
        const from = Math.min(
          Math.max(0, curve.segments.length),
          validPointCount - 1,
        );
        if (from < validPointCount - 1) {
          const liveWidth = 2 * studioLiveVisibleTapDocumentRadius(
            Math.max(0.35, width / 2),
            this.surface?.documentScale ?? 1,
          );
          issue({
            kind: "stroke", color: element.stroke, width: liveWidth,
            alpha: inherited * Math.min(1, element.opacity ?? 1),
            coordinates: pencilPoints.slice(from * 2, validPointCount * 2),
          });
        }
      }
      active.paintedSourceSegments = curve.segments.length;
      active.paintedPencilMarks = Math.max(active.paintedPencilMarks, paintedCells + 1);
      return true;
    } finally {
      context.restore();
    }
  }

  private paintCalligraphySuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
    finalize = false,
  ): boolean {
    const context = this.prepared(target);
    if (!context) return false;
    try {
      const sourceCursor = active.sourceCursor ??= createStudioRetainedPointStreamCursor();
      const calInput = resolveStudioRetainedCalligraphyRenderInputIncremental(element, sourceCursor);
      const rawPointCount = Math.floor(calInput.points.length / 2);
      if (rawPointCount === 0) return true;
      const firstX = calInput.points[0]!;
      const firstY = calInput.points[1]!;
      const { brush, width, points: calPoints, tapEllipse } = calInput;
      if (rawPointCount === 1) {
        if (active.paintedSourceSegments > 0 || active.paintedPencilMarks > 0) return true;
        const scale = this.surface?.documentScale ?? 1;
        const liveDraft = target === this.activeContext && !finalize;
        const radiusX = liveDraft
          ? studioLiveVisibleTapDocumentRadius(tapEllipse.radiusX, scale)
          : tapEllipse.radiusX;
        const radiusY = liveDraft
          ? studioLiveVisibleTapDocumentRadius(tapEllipse.radiusY, scale)
          : tapEllipse.radiusY;
        paintStudioLiveRetainedEllipticalTap(context, {
          x: firstX,
          y: firstY,
          radiusX,
          radiusY,
          angleRadians: tapEllipse.angleRadians,
          color: element.stroke,
          opacity: Math.min(1, element.opacity ?? 1),
        });
        active.paintedPencilMarks = 1;
        return true;
      }
      if (target === this.activeContext
        && active.paintedSourceSegments === 0 && active.paintedPencilMarks > 0) {
        clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
        active.paintedPencilMarks = 0;
      }
      const builder = active.calligraphySegments
        ??= createStudioIncrementalCalligraphySegmentBuilder(
          width,
          resolveStudioCalligraphyRenderTip(brush, element.brushTip),
        );
      const { pressures, tiltXs, tiltYs, twists } = element;
      const segments = builder.append(
        calPoints,
        (index) => mapStudioBrushAliasPressure(brush, pressures?.[index], 0.5),
        (index) => ({
          pointerType: "pen" as const,
          tiltX: tiltXs?.[index],
          tiltY: tiltYs?.[index],
          twist: twists?.[index],
        }),
      );
      const start = active.paintedSourceSegments;
      const ribbon = planStudioCalligraphyRibbon(segments.slice(start));
      context.fillStyle = element.stroke;
      context.globalAlpha = Math.min(1, element.opacity ?? 1);
      for (const run of ribbon.runs) {
        paintStudioLiveRetainedCalligraphyRun(context, run, {
          includeStartCap: start === 0,
          includeEndCap: finalize,
        });
      }
      active.paintedSourceSegments = segments.length;
      active.paintedPencilMarks = Math.max(active.paintedPencilMarks, 1);
      return true;
    } finally {
      context.restore();
    }
  }

  private paintHighlighterSuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
  ): boolean {
    const ontoSettled = this.settledHasPixels && target === this.settledContext;
    const context = this.prepared(ontoSettled ? this.settledContext : target);
    if (!context) return false;
    try {
      const hCursor = active.sourceCursor ??= createStudioRetainedPointStreamCursor();
      advanceStudioRetainedFinitePoints(hCursor, element.points, true);
      const hPoints = hCursor.finitePoints;
      const pairCount = hPoints.length / 2;
      if (pairCount === 0) return true;
      const brush = element.brush ?? "highlighter";
      const width = studioBrushAliasEffectiveDiameter(brush, Math.max(1, element.strokeWidth));
      const brushId = resolveStudioHighlighterWashBrushId(brush);
      const composite = ontoSettled ? "multiply" : "source-over";
      context.globalCompositeOperation = composite;
      context.fillStyle = element.stroke;
      if (pairCount === 1) {
        if (target === this.activeContext) {
          clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
        }
        const tapInput = resolveStudioRetainedHighlighterTapInput(element, width);
        const tap = planStudioHighlighterWashTap({
          brushId,
          x: hPoints[0]!,
          y: hPoints[1]!,
          width: tapInput.tapWidth,
          opacityScale: tapInput.opacityScale,
        });
        context.globalAlpha = Math.min(1, tapInput.elementOpacity * tap.opacityScale);
        context.beginPath();
        traceStudioHighlighterWashPlan(context, tap);
        context.fill();
        active.paintedPencilMarks = 1;
        active.paintedSourceSegments = 1;
        this.markSettledPaint(active, context);
        return true;
      }
      const accepted = typeof element.sampleSpacing === "number" && Number.isFinite(element.sampleSpacing);
      const renderPath = accepted
        ? { points: hPoints, tension: 0.35 }
        : resolveStudioFreehandRenderPath(hPoints, {
            sampleSpacing: element.sampleSpacing,
            acceptedTension: 0.35,
            legacyMinDistance: strokeRenderDistance(element.sampleSpacing),
            legacyTension: 0.35,
          });
      const fxBuilder = active.fxPressurePathBuilder
        ??= createStudioIncrementalFxPressurePathBuilder();
      const washBuilder = active.highlighterWashBuilder
        ??= createStudioIncrementalHighlighterWashRibbonBuilder();
      const pressurePath = fxBuilder.append({
        brushId: isStudioFxPressureBrushId(brush) ? brush : "highlighter",
        points: renderPath.points,
        pressures: element.pressures,
        pressureModel: element.materialPressureModel,
        minimumDiameterRatio: element.materialMinimumDiameterRatio,
        tension: renderPath.tension,
      });
      const wash = washBuilder.plan(
        { brushId, pressurePath, baseWidth: width },
        fxBuilder.stableSegmentCount(),
        fxBuilder.generation(),
      );
      const washAlpha = Math.min(1, (element.opacity ?? 1) * wash.opacityScale);
      const canUseCoverage = target === this.activeContext
        && this.activeCanvas !== null
        && typeof document !== "undefined"
        && typeof HTMLCanvasElement !== "undefined"
        && this.activeCanvas instanceof HTMLCanvasElement;
      if (canUseCoverage && this.surface && this.activeCanvas) {
        const { width: cw, height: ch } = this.activeCanvas;
        let covCanvas = this.highlighterCoverageCanvas;
        let covCtx = this.highlighterCoverageContext;
        if (!covCanvas || !covCtx || covCanvas.width !== cw || covCanvas.height !== ch) {
          releaseStudioLiveOverlayCanvas(covCanvas);
          covCanvas = document.createElement("canvas");
          covCanvas.width = cw;
          covCanvas.height = ch;
          covCtx = acquireStudioLowLatencyCanvas2dContext(covCanvas);
          this.highlighterCoverageCanvas = covCanvas;
          this.highlighterCoverageContext = covCtx;
        }
        if (active.highlighterCoverageCanvas !== covCanvas) {
          clearStudioLiveOverlayCanvas(covCtx, covCanvas);
          active.highlighterCoverageCanvas = covCanvas;
          active.highlighterCoverageContext = covCtx;
          active.highlighterPaintedRunRefs = new WeakSet();
          active.highlighterDocBounds = null;
          active.highlighterLastAlpha = -1;
        }
        const paintedRuns = active.highlighterPaintedRunRefs ??= new WeakSet();
        let dirtyDocBounds: [number, number, number, number] | null = null;
        if (covCtx && this.prepared(covCtx)) {
          try {
            covCtx.globalCompositeOperation = "source-over";
            covCtx.globalAlpha = 1;
            covCtx.fillStyle = element.stroke;
            covCtx.beginPath();
            let drewNewRun = false;
            for (const run of wash.runs) {
              if (paintedRuns.has(run)) continue;
              paintedRuns.add(run);
              const pts = run.outlinePoints;
              if (pts.length < 4) continue;
              covCtx.moveTo(pts[0]!, pts[1]!);
              for (let idx = 2; idx + 1 < pts.length; idx += 2) covCtx.lineTo(pts[idx]!, pts[idx + 1]!);
              covCtx.closePath();
              drewNewRun = true;
              dirtyDocBounds = expandStudioDocBounds(pts, dirtyDocBounds);
              active.highlighterDocBounds = expandStudioDocBounds(pts, active.highlighterDocBounds ?? null);
            }
            if (drewNewRun) covCtx.fill();
          } finally { covCtx.restore(); }
          const alphaChanged = Math.abs(washAlpha - (active.highlighterLastAlpha ?? -1)) > 1 / 512;
          const docRect = alphaChanged ? active.highlighterDocBounds : dirtyDocBounds;
          if (docRect) {
            const surf = this.surface;
            const k = this.dpr * surf.documentScale;
            const edge = surf.flipX ? (surf.documentWidth * surf.documentScale - surf.left) * this.dpr : -surf.left * this.dpr;
            const x0 = surf.flipX ? edge - docRect[2] * k : edge + docRect[0] * k;
            const x1 = surf.flipX ? edge - docRect[0] * k : edge + docRect[2] * k;
            const dx = Math.max(0, Math.floor(Math.min(x0, x1) - 2));
            const dy = Math.max(0, Math.floor(docRect[1] * k - surf.top * this.dpr - 2));
            const dw = Math.min(cw, Math.ceil(Math.max(x0, x1) + 2)) - dx;
            const dh = Math.min(ch, Math.ceil(docRect[3] * k - surf.top * this.dpr + 2)) - dy;
            if (dw > 0 && dh > 0) {
              context.save();
              context.setTransform(1, 0, 0, 1, 0, 0);
              context.clearRect(dx, dy, dw, dh);
              context.globalCompositeOperation = composite;
              context.globalAlpha = washAlpha;
              context.drawImage(covCanvas, dx, dy, dw, dh, dx, dy, dw, dh);
              context.restore();
              if (wash.detailRuns.length > 0) {
                context.save();
                if (typeof context.rect === "function" && typeof context.clip === "function") {
                  context.setTransform(1, 0, 0, 1, 0, 0);
                  context.beginPath();
                  context.rect(dx, dy, dw, dh);
                  context.clip();
                }
                if (this.prepared(context)) {
                  try {
                    context.globalCompositeOperation = composite;
                    context.globalAlpha = washAlpha * wash.detailOpacityScale;
                    context.fillStyle = element.stroke;
                    context.beginPath();
                    traceStudioHighlighterWashDetail(context, wash);
                    context.fill();
                  } finally { context.restore(); }
                }
                context.restore();
              }
              active.highlighterLastAlpha = washAlpha;
            }
          }
        }
      } else {
        if (target === this.activeContext) {
          clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
        }
        context.globalAlpha = washAlpha;
        context.beginPath();
        traceStudioHighlighterWashPlan(context, wash);
        context.fill();
        if (wash.detailRuns.length > 0) {
          context.globalAlpha = washAlpha * wash.detailOpacityScale;
          context.beginPath();
          traceStudioHighlighterWashDetail(context, wash);
          context.fill();
        }
      }
      active.paintedSourceSegments = pairCount;
      active.paintedPencilMarks = Math.max(active.paintedPencilMarks, 1);
      this.markSettledPaint(active, context);
      return true;
    } finally {
      context.restore();
    }
  }

  private paintEraserSuffix(
    active: ActiveRetainedStroke,
    element: DrawEl,
    target: CanvasRenderingContext2D | null,
    finalize = false,
  ): boolean {
    const context = this.prepared(target);
    if (!context) return false;
    try {
      const sourceCursor = active.sourceCursor ??= createStudioRetainedPointStreamCursor();
      const eraserInput = resolveStudioRetainedEraserRenderInputIncremental(element, sourceCursor);
      const { pairs, width: docWidth, opacity } = eraserInput;
      if (pairs.length === 0 || active.paintedSourceSegments >= pairs.length) return true;
      const start = active.paintedSourceSegments === 0
        ? 0
        : Math.max(0, active.paintedSourceSegments - 1);
      const liveDraft = target === this.activeContext && !finalize;
      const width = liveDraft
        ? Math.max(
            docWidth,
            2 * studioLiveVisibleTapDocumentRadius(docWidth / 2, this.surface?.documentScale ?? 1),
          )
        : docWidth;
      paintStudioLiveRetainedRoundStroke(
        context,
        pairs,
        start,
        {
          stroke: "rgba(0,0,0,1)",
          width,
          opacity,
          composite: "destination-out",
        },
      );
      active.paintedSourceSegments = pairs.length;
      active.paintedPencilMarks = Math.max(active.paintedPencilMarks, 1);
      return true;
    } finally {
      context.restore();
    }
  }

  private markSettledPaint(
    stroke: ActiveRetainedStroke,
    context: CanvasRenderingContext2D,
  ): void {
    if (context === this.settledContext) {
      this.settledHasPixels = true;
      // Replaying an older highlighter must not claim that the current stroke was flattened.
      if (stroke === this.active) {
        this.invalidateRetainedRedoPixelSnapshot();
        this.activePaintedOntoSettled = true;
      }
    }
  }

  private flattenActiveToSettled(): boolean {
    this.invalidateRetainedRedoPixelSnapshot();
    const context = this.settledContext;
    const canvas = this.activeCanvas;
    if (!context || !canvas) return false;
    try {
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalCompositeOperation = this.active?.kind === "highlighter" && this.settledHasPixels
        ? "multiply"
        : "source-over";
      context.globalAlpha = 1;
      context.drawImage(canvas, 0, 0);
      context.restore();
      this.settledHasPixels = true;
      return true;
    } catch {
      return false;
    }
  }

  private invalidateRetainedRedoPixelSnapshot(): void {
    this.retainedRedoPixelSnapshot = null;
  }

  private captureRetainedRedoPixelSnapshot(strokeIds: readonly string[]): void {
    this.invalidateRetainedRedoPixelSnapshot();
    const context = this.settledContext;
    const canvas = this.settledCanvas;
    const uniqueIds = [...new Set(strokeIds)].sort();
    if (!context || !canvas || uniqueIds.length === 0 || canvas.width < 1 || canvas.height < 1) {
      return;
    }
    try {
      this.retainedRedoPixelSnapshot = {
        strokeIds: uniqueIds,
        pixels: context.getImageData(0, 0, canvas.width, canvas.height),
        width: canvas.width,
        height: canvas.height,
        hadPixels: this.settledHasPixels,
      };
    } catch {
      // Readback can be unavailable on a constrained/tainted surface. Vector replay remains the
      // safe fallback; never block Undo merely because the exact Redo optimization is absent.
      this.invalidateRetainedRedoPixelSnapshot();
    }
  }

  private restoreRetainedRedoPixelSnapshot(strokeIds: readonly string[]): boolean {
    const snapshot = this.retainedRedoPixelSnapshot;
    const context = this.settledContext;
    const canvas = this.settledCanvas;
    if (!snapshot || !context || !canvas) return false;
    const uniqueIds = [...new Set(strokeIds)].sort();
    if (
      uniqueIds.length !== snapshot.strokeIds.length
      || uniqueIds.some((id, index) => id !== snapshot.strokeIds[index])
      || canvas.width !== snapshot.width
      || canvas.height !== snapshot.height
    ) {
      return false;
    }
    try {
      context.putImageData(snapshot.pixels, 0, 0);
      this.settledHasPixels = snapshot.hadPixels;
      this.invalidateRetainedRedoPixelSnapshot();
      return true;
    } catch {
      return false;
    }
  }

  private static createActiveStroke(id: string, kind: StudioLiveRetainedMediaKind, element: DrawEl): ActiveRetainedStroke {
    return {
      id, kind, element,
      paintedDabs: 0, paintedOilPasses: 0, paintedOilCoordCount: 0, paintedOilPressures: null,
      lastOilRepaintAt: 0, lastOilRepaintMs: 0, paintedPencilMarks: 0, paintedSourceSegments: 0,
      oilPlanner: null, oilCarrierPlanner: null,
    };
  }

  private replaySettledOnly(): void {
    clearStudioLiveOverlayCanvas(this.settledContext, this.settledCanvas);
    this.settledHasPixels = false;
    if (!this.isNativeSurfaceReady) return;
    for (const stroke of this.settled) {
      if (this.hiddenSettledStrokeIds.has(stroke.id)) continue;
      const kind = retainedKind(stroke);
      if (!kind) continue;
      const pencilProgram = this.settledPencilPrograms.get(stroke.id);
      if (kind === "pencil" && pencilProgram) {
        this.replayPencilProgram(pencilProgram, this.settledContext);
        this.settledHasPixels = pencilProgram.length > 0 || this.settledHasPixels;
        continue;
      }
      this.paintSuffix(StudioLiveRetainedMediaOverlayRenderer.createActiveStroke(stroke.id, kind, stroke), stroke, this.settledContext, true);
    }
  }

  private replay(): void {
    this.oilUnderlay.reset();
    this.clearActiveRect();
    this.replaySettledOnly();
    if (!this.isNativeSurfaceReady) return;
    if (!this.active) return;
    if (this.active.kind === "pencil" && this.active.pencilProgram) {
      this.replayPencilProgram(this.active.pencilProgram, this.activeContext);
      return;
    }
    const replayActive: ActiveRetainedStroke = {
      ...this.active, materialPlanner: undefined,
      highlighterCoverageCanvas: null, highlighterCoverageContext: null,
      highlighterPaintedRunRefs: undefined, highlighterDocBounds: null, highlighterLastAlpha: -1,
      paintedDabs: 0, paintedOilPasses: 0, paintedOilCoordCount: 0, paintedOilPressures: null,
      lastOilRepaintAt: 0, lastOilRepaintMs: 0, paintedPencilMarks: 0, paintedSourceSegments: 0,
    };
    this.paintSuffix(replayActive, this.active.element, this.activeContext);
    this.active.materialPlanner = replayActive.materialPlanner;
    this.active.highlighterCoverageCanvas = replayActive.highlighterCoverageCanvas;
    this.active.highlighterCoverageContext = replayActive.highlighterCoverageContext;
    this.active.highlighterPaintedRunRefs = replayActive.highlighterPaintedRunRefs;
    this.active.highlighterDocBounds = replayActive.highlighterDocBounds;
    this.active.highlighterLastAlpha = replayActive.highlighterLastAlpha;
    this.active.paintedDabs = replayActive.paintedDabs;
    this.active.paintedOilPasses = replayActive.paintedOilPasses;
    this.active.paintedOilCoordCount = replayActive.paintedOilCoordCount;
    this.active.paintedOilPressures = replayActive.paintedOilPressures;
    this.active.lastOilRepaintAt = replayActive.lastOilRepaintAt;
    this.active.lastOilRepaintMs = replayActive.lastOilRepaintMs;
    this.active.paintedPencilMarks = replayActive.paintedPencilMarks;
    this.active.paintedSourceSegments = replayActive.paintedSourceSegments;
  }

  private replayPencilProgram(
    commands: readonly StudioLivePencilPaintCommand[],
    target: CanvasRenderingContext2D | null,
  ): void {
    const context = this.prepared(target);
    if (!context) return;
    try {
      paintStudioLivePencilProgram(context, commands);
    } finally {
      context.restore();
    }
  }

  private prepared(
    context: CanvasRenderingContext2D | null,
  ): CanvasRenderingContext2D | null {
    const surface = this.surface;
    if (!context || !surface || !this.isNativeSurfaceReady) return null;
    const k = this.dpr * surface.documentScale;
    context.save();
    if (surface.flipX) {
      context.setTransform(
        -k,
        0,
        0,
        k,
        (surface.documentWidth * surface.documentScale - surface.left) * this.dpr,
        -surface.top * this.dpr,
      );
    } else {
      context.setTransform(k, 0, 0, k, -surface.left * this.dpr, -surface.top * this.dpr);
    }
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalCompositeOperation = "source-over";
    return context;
  }

  private applySurface(): void {
    const surface = this.surface;
    const decision = surface
      ? decideStudioNativeLiveSurfaceResolution({
          cssWidth: surface.width,
          cssHeight: surface.height,
          devicePixelRatio: typeof globalThis.devicePixelRatio === "number"
            ? globalThis.devicePixelRatio
            : 1,
        })
      : null;
    this.resolutionDecision = decision;
    for (const canvas of [this.activeCanvas, this.settledCanvas]) {
      if (!canvas) continue;
      if (!decision || !decision.ok) {
        canvas.width = 1;
        canvas.height = 1;
        continue;
      }
      if (canvas.width !== decision.backingWidth) canvas.width = decision.backingWidth;
      if (canvas.height !== decision.backingHeight) canvas.height = decision.backingHeight;
    }
    this.dpr = decision?.ok ? decision.devicePixelRatio : 1;
    if (!decision?.ok && this.active) {
      // Canvas resizing may release pixels, but the accepted DrawEl remains intact until the host
      // explicitly cancels this operation or begins another one.
      this.lastFailureReason = "surface-unavailable";
    }
  }

  private failActive(
    reason: StudioLiveRetainedMediaFailureReason,
  ): StudioLiveRetainedMediaOperationFailure {
    this.lastFailureReason = reason;
    return retainedMediaOperationFailure(reason);
  }

  private resetActiveState(): void {
    this.oilUnderlay.reset();
    this.clearCapRepaintWake();
    if (this.active?.highlighterCoverageCanvas) {
      clearStudioLiveOverlayCanvas(this.active.highlighterCoverageContext ?? null, this.active.highlighterCoverageCanvas);
    }
    this.active = null;
    this.activePaintedOntoSettled = false;
  }

  private clearActiveRect(): void {
    clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
  }

  private clearSettledRect(): void {
    this.settledHasPixels = false;
    clearStudioLiveOverlayCanvas(this.settledContext, this.settledCanvas);
  }
}
