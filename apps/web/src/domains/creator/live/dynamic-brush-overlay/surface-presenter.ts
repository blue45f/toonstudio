import {
  drawCanvasRectWithStudioTactileRelief,
  getStudioTactileReliefMode,
  resolveStudioTactileReliefProfileForBrush,
} from "../../brush/studio-tactile-physical-relief-runtime";
import {
  renderStudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMark,
} from "../../studio-dynamic-brush-coverage-renderer";
import type { DrawEl } from "../../studio-element-model";
import {
  acquireStudioLowLatencyCanvas2dContext,
  STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS,
} from "../../studio-low-latency-canvas";
import {
  CoverageIdleParkController,
  LivePreviewTailController,
} from "../studio-live-dynamic-brush-incremental";
import {
  recordStudioReliefTiles,
  studioClipReliefPreviewTile,
  studioCopyExactReliefPreview,
  studioLiveReliefPreviewKey,
} from "../studio-live-dynamic-relief-preview-receipt";
import type { StudioLiveInkSurface } from "../studio-live-ink-overlay";
import {
  clearStudioLiveOverlayCanvas,
  releaseStudioLiveOverlayCanvas,
} from "../studio-live-overlay-canvas-cleanup";
import {
  appendPaintTubeMarkPolygons,
  computePaintTubeDirtyPixelRect,
  drawPaintTubeDirtyRegion,
} from "../studio-live-paint-tube-cache";
import {
  unionPresentationPixelRects,
  type PresentationPixelRect,
} from "../studio-live-presentation-pixel-rect";
import {
  clamp01,
  finiteCoordinate,
  POINT_EPSILON,
  type ActiveDynamicStroke,
  type DetachedDynamicStrokeStyle,
  type StudioLiveDynamicBrushOverlayCanvases,
} from "./contracts";
import {
  liveDynamicDevicePixelRatio,
  nativeStudioDevicePixelRatio,
  presentationRectForMarks,
  projectDocumentBoundsToPixelRect,
  sealDebugCensus,
} from "./presentation-geometry";

export interface SurfacePresenterStateCallbacks {
  readonly hasActiveOrPending: () => boolean;
  readonly getSettledCount: () => number;
  readonly getActiveBrushInfo: () => {
    readonly brushId: string | undefined;
    readonly hasPaintTubeCache: boolean;
  };
}

export class DynamicBrushOverlaySurfacePresenter {
  private activeCanvas: HTMLCanvasElement | null = null;
  private presentationCanvas: HTMLCanvasElement | null = null;
  private settledCanvas: HTMLCanvasElement | null = null;
  private activeContext: CanvasRenderingContext2D | null = null;
  private presentationContext: CanvasRenderingContext2D | null = null;
  private settledContext: CanvasRenderingContext2D | null = null;
  private surface: StudioLiveInkSurface | null = null;
  private surfaceUsableState = false;
  private dpr = 1;
  private pendingReliefTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly idleCoveragePark: CoverageIdleParkController;
  private paintedReliefPreviewKey: string | null = null;
  private pendingReliefTiles = new Map<string, PresentationPixelRect>();
  private settleFlattenUnionRect: PresentationPixelRect | null = null;
  private contactPlaceholderRect: PresentationPixelRect | null = null;
  private readonly previewTail = new LivePreviewTailController();

  constructor(private readonly callbacks: SurfacePresenterStateCallbacks) {
    this.idleCoveragePark = new CoverageIdleParkController(() => this.parkCoverageBackingStoreIfIdle());
  }

  get surfaceUsable(): boolean {
    return this.surfaceUsableState;
  }

  get backingPixelCount(): number {
    return (this.activeCanvas?.width ?? 0) * (this.activeCanvas?.height ?? 0)
      + (this.presentationCanvas?.width ?? 0) * (this.presentationCanvas?.height ?? 0)
      + (this.settledCanvas?.width ?? 0) * (this.settledCanvas?.height ?? 0);
  }

  cancelIdleCoveragePark(): void {
    this.idleCoveragePark.cancel();
  }

  disposePreviewTail(): void {
    this.previewTail.dispose();
  }

  resetActivePresentation(): void {
    this.cancelReliefDebounce();
    this.pendingReliefTiles.clear();
    this.previewTail.reset();
  }

  attachCanvases(canvases: StudioLiveDynamicBrushOverlayCanvases | null): void {
    this.idleCoveragePark.cancel();
    const nextActive = canvases?.activeCanvas ?? null;
    const nextPresentation = canvases?.presentationCanvas ?? null;
    const nextSettled = canvases?.settledCanvas ?? null;
    if (canvases === null) {
      this.cancelReliefDebounce();
    }
    releaseStudioLiveOverlayCanvas(this.activeCanvas, nextActive);
    releaseStudioLiveOverlayCanvas(this.presentationCanvas, nextPresentation);
    releaseStudioLiveOverlayCanvas(this.settledCanvas, nextSettled);
    this.activeCanvas = nextActive;
    this.presentationCanvas = nextPresentation;
    this.settledCanvas = nextSettled;
    this.activeContext = this.activeCanvas
      ? this.activeCanvas.getContext("2d", { alpha: true })
      : null;
    this.presentationContext = this.presentationCanvas
      ? acquireStudioLowLatencyCanvas2dContext(this.presentationCanvas)
      : null;
    this.settledContext = this.settledCanvas
      ? this.settledCanvas.getContext("2d", { alpha: true })
      : null;
    this.applySurface();
  }

  replaceSurface(surface: StudioLiveInkSurface | null): boolean {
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
    if (!changed) return false;
    this.applySurface();
    return true;
  }

  /**
   * 브라우저 감사 진단 브레드크럼: settled 표면을 비운 마지막 주체를 전역에 남긴다. 실패
   * 프레임에서 "커밋 영수증 릴리스가 이른 것"과 "replay 실패의 조용한 전량 클리어"를 가른다.
   */
  recordReleaseDebug(
    reason: string,
    detail?: Record<string, unknown>,
  ): void {
    (globalThis as {
      __studioDynamicReleaseDebug?: Record<string, unknown>;
    }).__studioDynamicReleaseDebug = {
      reason,
      ...(detail ?? {}),
      settledCount: this.callbacks.getSettledCount(),
      at: performance.now(),
    };
  }

  recordSealDebug(
    status: string,
    sealDebugMarkCount: number,
    markCountAfter: number,
  ): void {
    const sealDiagnosticsEnabled = (globalThis as {
      __studioDynamicSealDebugEnabled?: boolean;
    }).__studioDynamicSealDebugEnabled === true;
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
      markCountAfter,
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
  }

  surfaceReady(): boolean {
    return this.surfaceUsableState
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

  paintImmediateContact(
    style: Pick<DetachedDynamicStrokeStyle, "color" | "width" | "opacity">,
    first: { readonly x: number; readonly y: number },
  ): void {
    const context = this.presentationContext;
    const surface = this.surface;
    if (!context || !surface || !this.surfaceUsableState) return;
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

  drawPaintTubeDirtySuffix(active: ActiveDynamicStroke, suffixMark: StudioDynamicBrushCoverageMark): boolean {
    const appended = appendPaintTubeMarkPolygons(active.paintTubeCache, suffixMark);
    if (!appended) return false;
    active.paintTubeCache = appended.cache;
    const surface = this.surface, canvas = this.activeCanvas;
    if (!surface || !canvas || !this.surfaceUsableState) return false;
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

  drawMarksToActive(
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

  flattenActiveToSettled(opacity: number): boolean {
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
      const surface = this.surface;
      const { brushId, hasPaintTubeCache } = this.callbacks.getActiveBrushInfo();
      // 기존 획 위에서의 합성 반올림은 바꾸지 않는다. 최신 질감이 완성된 빈 정착 표면에서만 재사용한다.
      if (crop && brushId && hasPaintTubeCache && this.callbacks.getSettledCount() === 0 && this.presentationCanvas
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

  updatePreviewTail(
    brushId: string,
    opacity: number,
    marks: readonly StudioDynamicBrushCoverageMark[],
  ): void {
    const rect = marks.length > 0 && this.surface && this.presentationCanvas
      ? presentationRectForMarks(marks, this.surface, this.dpr, this.presentationCanvas)
      : null;
    this.previewTail.update({
      context: this.presentationContext,
      source: this.activeCanvas,
      destination: this.presentationCanvas,
      surfaceUsable: this.surfaceUsableState,
      opacity,
      marks,
      rect,
      contactRect: this.contactPlaceholderRect,
      applyTransform: (ctx, ox, oy) => this.applyActiveTransform(ctx, ox, oy),
      onClearContact: () => { this.contactPlaceholderRect = null; },
      onReliefDirty: (dirty, w, h, op) => {
        this.paintedReliefPreviewKey = null;
        this.cancelReliefDebounce();
        if (getStudioTactileReliefMode() !== "off" && resolveStudioTactileReliefProfileForBrush(brushId) !== "none") {
          recordStudioReliefTiles(this.pendingReliefTiles, dirty, w, h);
          this.scheduleReliefDebounce(op);
        }
      },
    });
  }

  /** 활성 세션 중에는 숨겨진 커버리지 백킹을 유지하고, 유휴·트림·백그라운드·해제 시에만 `1×1` 로 파기한다. */
  scheduleIdleCoveragePark(): void {
    if (this.callbacks.hasActiveOrPending()) return;
    const canvas = this.activeCanvas;
    if (!canvas || (canvas.width <= 1 && canvas.height <= 1)) return;
    this.idleCoveragePark.schedule();
  }

  parkCoverageBackingStoreIfIdle(): void {
    this.idleCoveragePark.cancel();
    if (this.callbacks.hasActiveOrPending()) return;
    if (this.activeCanvas) releaseStudioLiveOverlayCanvas(this.activeCanvas);
  }

  restoreCoverageBackingStore(): void {
    const canvas = this.activeCanvas;
    const surface = this.surface;
    if (!canvas || !surface || !this.surfaceUsableState) return;
    const width = Math.max(1, Math.round(surface.width * this.dpr));
    const height = Math.max(1, Math.round(surface.height * this.dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  clearActiveRect(): void {
    this.paintedReliefPreviewKey = null;
    this.previewTail.clearRect();
    clearStudioLiveOverlayCanvas(this.activeContext, this.activeCanvas);
    clearStudioLiveOverlayCanvas(this.presentationContext, this.presentationCanvas);
    this.settleFlattenUnionRect = null;
    this.contactPlaceholderRect = null;
  }

  clearSettledRect(): void {
    clearStudioLiveOverlayCanvas(this.settledContext, this.settledCanvas);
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
      const { brushId } = this.callbacks.getActiveBrushInfo();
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
      const context = this.presentationContext, source = this.activeCanvas, surface = this.surface;
      const { brushId, hasPaintTubeCache } = this.callbacks.getActiveBrushInfo();
      if (!context || !source || !surface || !brushId || this.pendingReliefTiles.size === 0) return;
      const worldOriginX = surface.left / Math.max(1e-4, surface.documentScale);
      const worldOriginY = surface.top / Math.max(1e-4, surface.documentScale);
      const worldScale = this.dpr * surface.documentScale;
      const exactBounds = hasPaintTubeCache ? this.settleFlattenUnionRect : null;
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
    const rect = projectDocumentBoundsToPixelRect(
      centerX - radius,
      centerY - radius,
      centerX + radius,
      centerY + radius,
      surface,
      this.dpr,
      canvas,
    );
    if (rect) {
      this.contactPlaceholderRect = unionPresentationPixelRects(this.contactPlaceholderRect, rect);
    }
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
    if (!context || !this.surface || !this.surfaceUsableState) return null;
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
      this.surfaceUsableState = false;
      return;
    }
    const cssPixels = Math.max(1, surface.width) * Math.max(1, surface.height);
    this.surfaceUsableState = cssPixels * 3 <= STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS;
    if (!this.surfaceUsableState) {
      this.releaseSurfaceBackingStores();
      return;
    }
    this.dpr = liveDynamicDevicePixelRatio(surface);
    // Dynamic tip/grain/dual material must not become visibly softer while the pointer is down.
    // If all three live canvases cannot retain native density, fail closed before painting a
    // pixel and let the exact retained renderer remain authoritative.
    if (this.dpr + POINT_EPSILON < nativeStudioDevicePixelRatio()) {
      this.surfaceUsableState = false;
      this.releaseSurfaceBackingStores();
      return;
    }
    const width = Math.max(1, Math.round(surface.width * this.dpr));
    const height = Math.max(1, Math.round(surface.height * this.dpr));
    if (
      (activeCanvas.width !== width || activeCanvas.height !== height)
      && (this.callbacks.hasActiveOrPending() || this.callbacks.getSettledCount() > 0)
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
    this.surfaceUsableState =
      width * height * 3 <= STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS;
    if (!this.surfaceUsableState) this.releaseSurfaceBackingStores();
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
}
