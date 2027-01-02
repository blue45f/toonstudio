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

import { studioDynamicBrushDepositPipelineUsesContinuation, type StudioDynamicBrushDab } from "../brush/studio-brush-dynamics";
import { STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET } from "../brush/studio-brush-render-budget";
import { studioDynamicBrushDabVariationsFromTransforms } from "../brush/studio-brush-symmetry";
import {
  beginStudioCausalDynamicBrushDepositV2,
  beginStudioCausalDynamicBrushDepositV3,
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
  studioCausalDynamicBrushBeginDabs,
} from "../workspace/causal-dynamic-brush-deposit";
import { planStudioWebDrawingKitOwnedDabs, studioWebDrawingKitOwnsStrokeGeometry } from "../workspace/web-drawing-stroke-bridge";
import type { DrawEl } from "../studio-element-model";
import type { StudioLiveInkSurface } from "./studio-live-ink-overlay";
import { createKitSuffixScratch, prepareKitSuffixViews, reindexKitSuffixDabs } from "./studio-live-dynamic-brush-incremental";
import { cancelStudioLiveOverlayFrame } from "./studio-live-overlay-canvas-cleanup";
import {
  appendCausalDynamicStrokeFrom,
  appendDynamicBrushDabs,
  appendFixedStamps,
  completeFixedStamps,
  rebuildAndSettleDynamicStroke,
  replayDynamicBrushOverlay,
  type ReplayPipelineHost,
} from "./dynamic-brush-overlay/append-pipeline";
import {
  dynamicBrushOperationFailure,
  finiteCoordinate,
  MAX_LEGACY_LIVE_DABS,
  POINT_EPSILON,
  type ActiveDynamicStroke,
  type DynamicStrokeSource,
  type SettledDynamicStroke,
  type StudioLiveDynamicBrushAppendResult,
  type StudioLiveDynamicBrushBeginResult,
  type StudioLiveDynamicBrushEndResult,
  type StudioLiveDynamicBrushFailureReason,
  type StudioLiveDynamicBrushOperationFailure,
  type StudioLiveDynamicBrushOverlayCanvases,
} from "./dynamic-brush-overlay/contracts";
import { initialStampGrid, planMarks, snapshotDryMediaUnionAccumulator } from "./dynamic-brush-overlay/stroke-planning";
import {
  appendSourceSample,
  detachedSource,
  dynamicSourceMatchesElement,
  liveUsesCausalDepositPipeline,
  sourceSampleAt,
  studioLiveDynamicBrushOverlaySupportsElement,
  styleFromElement,
  styleIdentityMatches,
} from "./dynamic-brush-overlay/stroke-style-and-source";
import { DynamicBrushOverlaySurfacePresenter } from "./dynamic-brush-overlay/surface-presenter";

export type {
  StudioLiveDynamicBrushAppendResult,
  StudioLiveDynamicBrushBeginResult,
  StudioLiveDynamicBrushEndResult,
  StudioLiveDynamicBrushFailureReason,
  StudioLiveDynamicBrushOperationFailure,
  StudioLiveDynamicBrushOverlayCanvases,
  StudioLiveDynamicBrushRejectedReason,
  StudioLiveDynamicBrushUnavailableReason,
} from "./dynamic-brush-overlay/contracts";
export {
  appendDryMediaUnionAccumulator,
  createDryMediaUnionAccumulator,
  snapshotDryMediaUnionAccumulator,
} from "./dynamic-brush-overlay/stroke-planning";
export { studioLiveDynamicBrushOverlaySupportsElement } from "./dynamic-brush-overlay/stroke-style-and-source";

export class StudioLiveDynamicBrushOverlayRenderer {
  private active: ActiveDynamicStroke | null = null;
  private settled: SettledDynamicStroke[] = [];
  private lastFailureReason: StudioLiveDynamicBrushFailureReason | null = null;
  private pendingFirstDab: readonly StudioDynamicBrushDab[] | null = null;
  private pendingFirstDabRaf = 0;
  private pendingBeginElement: DrawEl | null = null;
  private pendingBeginRaf = 0;
  private readonly presenter = new DynamicBrushOverlaySurfacePresenter({
    hasActiveOrPending: () => this.active !== null || this.pendingBeginElement !== null,
    getSettledCount: () => this.settled.length,
    getActiveBrushInfo: () => ({
      brushId: this.active?.style.brushId,
      hasPaintTubeCache: Boolean(this.active?.paintTubeCache),
    }),
  });
  private readonly pipelineHost: ReplayPipelineHost = {
    drawMarksToActive: (marks, opacity, bounds) => this.presenter.drawMarksToActive(marks, opacity, bounds),
    drawPaintTubeDirtySuffix: (active, suffixMark) => this.presenter.drawPaintTubeDirtySuffix(active, suffixMark),
    clearActiveRect: () => this.presenter.clearActiveRect(),
    clearSettledRect: () => this.presenter.clearSettledRect(),
    surfaceReady: () => this.presenter.surfaceReady(),
    flattenActiveToSettled: (opacity) => this.presenter.flattenActiveToSettled(opacity),
    updatePreviewTail: (brushId, opacity, marks) => this.presenter.updatePreviewTail(brushId, opacity, marks),
    recordReleaseDebug: (reason, detail) => this.presenter.recordReleaseDebug(reason, detail),
    setLastFailureReason: (reason) => { this.lastFailureReason = reason; },
    failActive: (reason) => this.failActive(reason),
  };

  attach(canvases: StudioLiveDynamicBrushOverlayCanvases | null): void {
    if (canvases === null) {
      this.pendingFirstDabRaf = cancelStudioLiveOverlayFrame(this.pendingFirstDabRaf);
      this.pendingBeginRaf = cancelStudioLiveOverlayFrame(this.pendingBeginRaf);
      this.pendingFirstDab = null;
      this.pendingBeginElement = null;
    }
    this.presenter.attachCanvases(canvases);
    if (this.active || this.settled.length > 0) this.replay();
    else this.presenter.clearSettledRect();
    this.presenter.parkCoverageBackingStoreIfIdle();
  }

  setSurface(surface: StudioLiveInkSurface | null): void {
    if (!this.presenter.replaceSurface(surface)) return;
    if (this.active || this.settled.length > 0) this.replay();
    this.presenter.parkCoverageBackingStoreIfIdle();
  }

  get isActive(): boolean { return this.active !== null || this.pendingBeginElement !== null; }
  get hasPendingBegin(): boolean { return this.pendingBeginElement !== null; }
  get hasSettledStrokes(): boolean { return this.settled.length > 0; }
  get settledStrokeCount(): number { return this.settled.length; }
  get lastOperationFailureReason(): StudioLiveDynamicBrushFailureReason | null { return this.lastFailureReason; }
  get backingPixelCount(): number { return this.presenter.backingPixelCount; }

  begin(element: DrawEl): StudioLiveDynamicBrushBeginResult {
    if (!studioLiveDynamicBrushOverlaySupportsElement(element)) {
      return dynamicBrushOperationFailure("unsupported-style");
    }
    this.presenter.cancelIdleCoveragePark();
    this.presenter.restoreCoverageBackingStore();
    if (!this.presenter.surfaceReady()) {
      this.presenter.parkCoverageBackingStoreIfIdle();
      return dynamicBrushOperationFailure(this.presenter.surfaceUsable ? "surface-unavailable" : "surface-budget");
    }
    this.presenter.paintContactFromElement(element);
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
            this.presenter.parkCoverageBackingStoreIfIdle();
          }
        }
      });
      return { status: "started", dabCount: 0, markCount: 0 };
    }
    const result = this.finishBegin(element);
    if (result.status !== "started") this.presenter.parkCoverageBackingStoreIfIdle();
    return result;
  }

  private finishBegin(element: DrawEl): StudioLiveDynamicBrushBeginResult {
    const style = styleFromElement(element);
    if (!style) return dynamicBrushOperationFailure("unsupported-style");
    if (!this.presenter.surfaceReady()) {
      return dynamicBrushOperationFailure(this.presenter.surfaceUsable ? "surface-unavailable" : "surface-budget");
    }
    if (this.active) { this.resetActiveState(); this.replay(); }
    const first = sourceSampleAt(element, 0, style.dynamics.fallbackPressure);
    if (!first) return dynamicBrushOperationFailure("invalid-sample");
    this.presenter.paintImmediateContact(style, first);

    const source: DynamicStrokeSource = {
      points: [], pressures: [], tangentialPressures: [], speeds: [], tiltXs: [], tiltYs: [], twists: [],
    };
    appendSourceSample(source, first);
    const deferFirstRaster = this.canDeferFirstDabRaster();
    const causalBegin = deferFirstRaster || !liveUsesCausalDepositPipeline(style)
      ? null
      : studioDynamicBrushDepositPipelineUsesContinuation(style.dynamics.depositPipeline)
        ? beginStudioCausalDynamicBrushDepositV3(first, style.dynamics)
        : beginStudioCausalDynamicBrushDepositV2(first, style.dynamics, STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS);
    if (causalBegin && !causalBegin.ok) {
      return dynamicBrushOperationFailure(causalBegin.reason === "dab-budget" ? "dab-budget" : "material-plan");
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
      lastSpacing: causalBegin?.ok ? causalBegin.state.lastSpacing : Math.max(0.25, style.width * 0.35),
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
        this.pendingFirstDabRaf = requestAnimationFrame(() => { this.pendingFirstDabRaf = 0; this.flushPendingFirstDab(); });
      } else {
        const rendered = appendDynamicBrushDabs(this.pipelineHost, active, studioCausalDynamicBrushBeginDabs(causalBegin));
        if (rendered.status === "unavailable" || rendered.status === "rejected") return rendered;
        initialMarkCount = rendered.appendedMarks;
      }
    }
    this.lastFailureReason = null;
    return { status: "started", dabCount: 1, markCount: initialMarkCount };
  }

  /**
   * Consumes only source indices at or after `consumedSourcePoints`. Already accepted prefix slots
   * are never read or planned again on pointermove.
   */
  appendFrom(element: DrawEl): StudioLiveDynamicBrushAppendResult {
    if (this.lastFailureReason) return dynamicBrushOperationFailure(this.lastFailureReason);
    if (!this.active && this.pendingBeginElement) {
      const pending = this.pendingBeginElement;
      this.pendingBeginElement = null;
      if (this.pendingBeginRaf) { cancelAnimationFrame(this.pendingBeginRaf); this.pendingBeginRaf = 0; }
      const started = this.finishBegin(pending);
      if (started.status !== "started") {
        this.lastFailureReason = started.reason;
        this.presenter.parkCoverageBackingStoreIfIdle();
        return started;
      }
    }
    const active = this.active;
    if (!active) { this.presenter.parkCoverageBackingStoreIfIdle(); return dynamicBrushOperationFailure("surface-unavailable"); }
    if (!styleIdentityMatches(element, active.style)) return this.failActive("stroke-identity");
    this.flushPendingFirstDab();
    if (!active.causalState && liveUsesCausalDepositPipeline(active.style)) {
      const started = studioDynamicBrushDepositPipelineUsesContinuation(active.style.dynamics.depositPipeline)
        ? beginStudioCausalDynamicBrushDepositV3(active.previousSample, active.style.dynamics)
        : beginStudioCausalDynamicBrushDepositV2(active.previousSample, active.style.dynamics, STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS);
      if (!started.ok) return this.failActive(started.reason === "dab-budget" ? "dab-budget" : "material-plan");
      active.causalState = started.state;
      active.lastSpacing = started.state.lastSpacing;
      active.plannedCausalDabCount = started.state.nextDabIndex;
      appendDynamicBrushDabs(this.pipelineHost, active, studioCausalDynamicBrushBeginDabs(started));
    }
    const total = Math.floor(element.points.length / 2);
    if (total < active.consumedSourcePoints) return this.failActive("source-prefix");
    if (total === active.consumedSourcePoints) {
      return { status: "noop", consumedSourcePoints: total, appendedDabs: 0, appendedMarks: 0 };
    }
    const previousIndex = active.consumedSourcePoints - 1;
    if (
      finiteCoordinate(element.points[previousIndex * 2]) !== active.previousSample.x
      || finiteCoordinate(element.points[previousIndex * 2 + 1]) !== active.previousSample.y
    ) return this.failActive("source-prefix");
    return active.causalState
      ? appendCausalDynamicStrokeFrom(this.pipelineHost, element, active, total)
      : this.appendCanonicalFrom(element, active, total);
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
    const recordSealDebug = (status: string): void => {
      this.presenter.recordSealDebug(status, sealDebugMarkCount, this.active?.markCount ?? -1);
    };
    if (appended.status === "unavailable" || appended.status === "rejected") {
      recordSealDebug(`append-${appended.status}:${appended.reason}`);
      return appended;
    }
    const active = this.active;
    if (!active) return dynamicBrushOperationFailure("surface-unavailable");
    if (!this.presenter.surfaceReady()) {
      return this.failActive(this.presenter.surfaceUsable ? "surface-unavailable" : "surface-budget");
    }
    const sourceMatches = dynamicSourceMatchesElement(active.source, element, active.style.dynamics.fallbackPressure);
    let result: StudioLiveDynamicBrushEndResult;
    if (sourceMatches && (active.causalState || active.markCount > 0) && completeFixedStamps(this.pipelineHost, active)) {
      recordSealDebug("seal-direct");
      const flattenOpacity = active.style.opacity * (active.ribbonCoverageAlpha ?? 1);
      if (!this.presenter.flattenActiveToSettled(flattenOpacity)) return this.failActive("surface-render");
      recordSealDebug("seal-direct:flattened");
      const cachedMarks = active.dryMediaUnionAccumulator
        ? snapshotDryMediaUnionAccumulator(active.dryMediaUnionAccumulator)
        : !active.paintTubeCache && active.ribbonCoverageAlpha === undefined && active.retainedMarks && active.retainedMarks.length === active.markCount
          ? [...active.retainedMarks]
          : undefined;
      this.settled.push({ style: active.style, source: detachedSource(active.source), ...(cachedMarks ? { cachedMarks } : {}) });
      result = {
        status: "settled",
        dabCount: active.causalState ? active.acceptedCausalDabCount : active.nextDabIndex,
        markCount: active.markCount,
        ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
      };
    } else if (this.lastFailureReason) {
      return dynamicBrushOperationFailure(this.lastFailureReason);
    } else {
      // Same-length post-correction can replace points or sensor channels without appendFrom seeing
      // a longer suffix. Rebuild that uncommon release input instead of sealing a stale live prefix.
      result = rebuildAndSettleDynamicStroke(this.pipelineHost, active, element, sourceMatches, recordSealDebug, this.settled);
      if (result.status !== "settled") return result;
    }
    this.resetActiveState();
    this.presenter.clearActiveRect();
    this.presenter.scheduleIdleCoveragePark();
    return result;
  }

  releaseSettledPrefix(count: number): number {
    const requested = count === Number.POSITIVE_INFINITY
      ? this.settled.length
      : Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    const released = Math.min(requested, this.settled.length);
    if (released === 0) return 0;
    this.settled = this.settled.slice(released);
    this.presenter.recordReleaseDebug("release-prefix", { released, remaining: this.settled.length });
    if (this.settled.length === 0) {
      this.presenter.clearSettledRect();
      if (!this.presenter.surfaceReady()) this.presenter.recordReleaseDebug("replay-surface-not-ready");
    } else if (this.active === null) {
      this.presenter.cancelIdleCoveragePark();
      this.presenter.restoreCoverageBackingStore();
      this.replay();
    } else {
      this.replay();
    }
    this.presenter.scheduleIdleCoveragePark();
    return released;
  }

  clearSettled(): number { return this.releaseSettledPrefix(this.settled.length); }

  resetActive(): boolean {
    const hadOperation = this.active !== null || this.pendingBeginElement !== null || this.lastFailureReason !== null;
    if (!hadOperation) return false;
    this.resetActiveState();
    this.lastFailureReason = null;
    this.presenter.clearActiveRect();
    this.presenter.parkCoverageBackingStoreIfIdle();
    return true;
  }

  clear(): void {
    this.resetActiveState();
    this.lastFailureReason = null;
    this.settled = [];
    this.presenter.clearActiveRect();
    this.presenter.clearSettledRect();
    this.presenter.parkCoverageBackingStoreIfIdle();
  }

  trimCoverageBackingStore(): void { this.presenter.parkCoverageBackingStoreIfIdle(); }
  dispose(): void { this.clear(); this.presenter.disposePreviewTail(); this.attach(null); }
  paintContactFromElement(element: DrawEl): boolean { return this.presenter.paintContactFromElement(element); }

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
      if (marks.marks.length > 0 && !this.presenter.drawMarksToActive(marks.marks, active.style.opacity)) return this.failActive("surface-render");
      active.retainedMarks = undefined;
      active.markCount += marks.marks.length; active.r8AlphaMapBytes += marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
      active.nextDabIndex += reindexed.length; active.lastSpacing = Math.max(0.25, reindexed[reindexed.length - 1]?.spacing ?? active.lastSpacing);
      active.transitionedFromTap = active.totalDistance > POINT_EPSILON;
      return { status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: reindexed.length, appendedMarks: active.markCount };
    }
    return appendFixedStamps(this.pipelineHost, active);
  }

  private replay(): void { replayDynamicBrushOverlay(this.pipelineHost, this.settled, this.active); }

  private failActive(reason: StudioLiveDynamicBrushFailureReason): StudioLiveDynamicBrushOperationFailure {
    this.lastFailureReason = reason;
    // 브라우저 감사 진단 브레드크럼: 명시적 거부/사용 불가 상태는 호스트가 다음 동작을
    // 선택할 때까지 마지막으로 수락된 소스와 픽셀을 유지한다.
    (globalThis as {
      __studioDynamicOverlayDebug?: { lastFailure: StudioLiveDynamicBrushFailureReason; at: number };
    }).__studioDynamicOverlayDebug = { lastFailure: reason, at: performance.now() };
    return dynamicBrushOperationFailure(reason);
  }

  private resetActiveState(): void {
    this.pendingFirstDabRaf = cancelStudioLiveOverlayFrame(this.pendingFirstDabRaf);
    this.pendingBeginRaf = cancelStudioLiveOverlayFrame(this.pendingBeginRaf);
    this.presenter.resetActivePresentation();
    this.pendingFirstDab = null;
    this.pendingBeginElement = null;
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
    if (this.pendingFirstDabRaf) { cancelAnimationFrame(this.pendingFirstDabRaf); this.pendingFirstDabRaf = 0; }
    appendDynamicBrushDabs(this.pipelineHost, active, dabs);
  }
}
