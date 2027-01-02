import { clearStudioCanvas2dDabSurface, renderStudioCanvas2dDabSurface } from "../canvas/canvas2d-dab-surface";
import {
  createConfiguredSurfaceState, recordConfiguredSurfaceState, resetConfiguredSurfaceState,
  safeDestroyGpuDevice as safeDestroyDevice, safeUnconfigureCanvasContext as safeUnconfigure,
} from "./studio-webgpu-presentation-cache";
import { snapshotStudioGpuStrokes, type StudioGpuStroke } from "./studio-webgpu-stroke";
import type {
  StudioGpuStrokeOperationsAppendPatch, StudioGpuStrokeSuffixBatchPatch, StudioGpuStrokeSuffixPatch,
} from "./studio-webgpu-stroke-feed";
import type { StudioGpuDabRenderUpdate } from "./studio-webgpu-dab-plan-contract";
import type {
  StudioGpuBackend, StudioGpuFrameReadbackRequest, StudioGpuFrameReadbackResult,
  StudioGpuFrameReceipt, StudioGpuPerformanceMetrics,
} from "./studio-webgpu-frame-contract";
import type { StudioGpuViewport } from "./studio-webgpu-viewport-contract";
import {
  applySurfaceDimensions, applySurfaceVisibility, normalizeViewport, planStudioGpuResize, resetSurfaceBackingStores,
  STUDIO_GPU_MAX_PRESENTATIONS_IN_FLIGHT, type StudioGpuFrameSnapshot, type StudioGpuPendingRenderRequest,
  type StudioGpuStrokeJournalSuffixBatchPatch, type StudioGpuStrokeJournalSuffixPatch,
  type StudioWebGpuResizeOptions, type StudioWebGpuResizeOutcome,
} from "./webgpu-engine/engine-contracts";
import {
  createEmptyRenderedFrameState, createStudioGpuFrameReceipt, planStudioGpuRenderUpdateForState,
  recordRenderedFrameState, recordRenderedTileFrameState, resetRenderedFrameState,
} from "./webgpu-engine/frame-receipt";
import {
  configureWebGpuCanvasContext, initializeStudioWebGpuPipelineResources, isConfiguredSurfaceMatching,
  StudioGpuBufferAndBindingCache, type StudioGpuPipelineResources,
} from "./webgpu-engine/pipeline-resources";
import { StudioGpuReadbackSnapshotPool } from "./webgpu-engine/readback-snapshot-pool";
import {
  appendStrokeFeedJournalSuffixBatchOnHost, appendStrokeFeedJournalSuffixOnHost,
  appendStrokeFeedOperationsOnHost, appendStrokeFeedSuffixBatchOnHost, appendStrokeFeedSuffixOnHost,
  replaceStrokeFeedJournalBaselineOnHost, replaceStrokeFeedOnHost, type StudioGpuStrokeFeedHost,
} from "./webgpu-engine/stroke-feed-patches";
import { StudioGpuTileRenderRunner } from "./webgpu-engine/tile-render-runner";

export { orderStudioGpuStrokes, studioGpuPressureRadius, STUDIO_GPU_MAX_BRUSH_SIZE } from "./studio-webgpu-stroke";
export type { StudioGpuComposite, StudioGpuStroke } from "./studio-webgpu-stroke";
export type { PlannedStudioGpuDabs, StudioGpuBatch, StudioGpuDab, StudioGpuDabRenderUpdate } from "./studio-webgpu-dab-plan-contract";
export { isStudioWebGpuCanvasActive, isValidStudioGpuStroke, planStudioGpuDabs, planStudioGpuDabsInRect, planStudioGpuDabUpdate, planStudioGpuStrokeExtensionInRect, STUDIO_GPU_MAX_DABS } from "./studio-webgpu-dab-planner";
export type { StudioGpuBackend, StudioGpuFrameReadback, StudioGpuFrameReadbackRejection, StudioGpuFrameReadbackRequest, StudioGpuFrameReadbackResult, StudioGpuFrameReceipt, StudioGpuPerformanceMetrics } from "./studio-webgpu-frame-contract";
export type { StudioGpuViewport, StudioGpuViewTransform } from "./studio-webgpu-viewport-contract";
export { STUDIO_GPU_MAX_READBACK_PIXELS, STUDIO_GPU_READBACK_BYTES_PER_PIXEL, STUDIO_GPU_READBACK_ROW_ALIGNMENT, copyStudioGpuReadbackRows, planStudioGpuReadbackLayout } from "./studio-webgpu-readback";
export type { StudioGpuReadbackArea, StudioGpuReadbackFailureReason, StudioGpuReadbackLayout, StudioGpuReadbackLayoutResult, StudioGpuReadbackPixelRect } from "./studio-webgpu-readback";
export { STUDIO_WEBGPU_SPECTRAL_38BAND_BLEND_WGSL } from "./studio-webgpu-km-wgsl";
export { StudioWebGpuFsrUpscaler } from "./studio-webgpu-fsr-upscaler";
export {
  STUDIO_GPU_MAX_CONCURRENT_READBACKS, STUDIO_GPU_MAX_PRESENTATIONS_IN_FLIGHT, STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES,
  STUDIO_GPU_MAX_READBACK_SNAPSHOT_PIXELS, STUDIO_GPU_MAX_READBACK_SNAPSHOTS, STUDIO_GPU_MAX_TILE_RESOLUTION_SCALE,
  STUDIO_GPU_MIN_TILE_RESOLUTION_SCALE, STUDIO_GPU_READBACK_SNAPSHOT_POOL_SIZE,
  type StudioGpuStrokeJournalSuffixBatchPatch, type StudioGpuStrokeJournalSuffixPatch,
  type StudioWebGpuResizeOptions, type StudioWebGpuResizeOutcome,
} from "./webgpu-engine/engine-contracts";
export { fingerprintStudioGpuFrame } from "./webgpu-engine/frame-receipt";

export interface StudioWebGpuEngineOptions {
  /** WebGPU presentation surface. It remains hidden until WebGPU owns a valid frame receipt. */
  readonly canvas: HTMLCanvasElement;
  /** Canvas2D surface used only when `selectedBackend` explicitly selects Canvas2D. */
  readonly canvas2dCanvas: HTMLCanvasElement;
  /** Immutable provider selection. Omission deliberately selects WebGPU and never implies fallback. */
  readonly selectedBackend?: StudioGpuBackend;
  /** Test/embedding override. `null` explicitly disables WebGPU. */
  readonly gpu?: GPU | null;
  readonly autoRecover?: boolean;
  /** Retains one immutable presentation texture so `captureFrame()` can read the exact receipt. */
  readonly retainReadbackSnapshot?: boolean;
  readonly onBackendChange?: (backend: StudioGpuBackend) => void;
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
  readonly onFrameInvalid?: () => void;
  readonly onFrameReady?: (receipt: StudioGpuFrameReceipt) => void;
}

let studioGpuEngineInstanceSequence = 0;

export class StudioWebGpuEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly canvas2dCanvas: HTMLCanvasElement;
  private readonly options: StudioWebGpuEngineOptions;
  private readonly hasGpuOverride: boolean;
  private readonly retainReadbackSnapshot: boolean;
  private readonly strokeFeedEngineId = ++studioGpuEngineInstanceSequence;
  private readonly backend: StudioGpuBackend;
  private readonly configuredSurface = createConfiguredSurfaceState();
  private readonly resourceCache = new StudioGpuBufferAndBindingCache();
  private readonly renderedFrame = createEmptyRenderedFrameState();
  private readonly snapshots: StudioGpuReadbackSnapshotPool;
  private readonly tileRunner: StudioGpuTileRenderRunner;
  private readonly strokeFeedHost: StudioGpuStrokeFeedHost;

  private backendAvailable = false;
  private presentationAvailable = false;
  private canvas2dContext: CanvasRenderingContext2D | null = null;
  private resources: StudioGpuPipelineResources | null = null;
  private context: GPUCanvasContext | null = null;
  private pendingWebGpuRender: StudioGpuPendingRenderRequest | null = null;
  private initializationPromise: Promise<StudioGpuBackend> | null = null;
  private initializationReplayAllowed = true;
  private pendingInitializationRender = false;
  private lifecycleGeneration = 0;
  private disposed = false;
  private suspended = false;
  private viewport = normalizeViewport({ logicalWidth: 1, logicalHeight: 1 });
  private lastStrokes: readonly StudioGpuStroke[] = [];
  private frameGeneration = 0;
  private lastRequestId = "initial";
  private deferredResizeInvalidation: { readonly requestId: string; readonly frameGeneration: number } | null = null;
  private strokeFeedSequence = 0;

  constructor(options: StudioWebGpuEngineOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.canvas2dCanvas = options.canvas2dCanvas;
    this.backend = options.selectedBackend ?? "webgpu";
    this.hasGpuOverride = Object.prototype.hasOwnProperty.call(options, "gpu");
    this.retainReadbackSnapshot = options.retainReadbackSnapshot !== false;
    this.snapshots = new StudioGpuReadbackSnapshotPool({
      isDisposed: () => this.disposed, isSuspended: () => this.suspended,
      getDevice: () => this.resources?.device ?? null, getFormat: () => this.resources?.format ?? null,
      getCanvasSize: () => this.canvas, getCanvas2dCanvas: () => this.canvas2dCanvas,
      getCanvas2dContext: () => this.canvas2dContext, getFrameGeneration: () => this.frameGeneration,
      getLastRequestId: () => this.lastRequestId, getBackend: () => this.backend,
      isBackendAvailable: () => this.backendAvailable, isPresentationAvailable: () => this.presentationAvailable,
      getViewport: () => this.viewport,
    });
    this.tileRunner = new StudioGpuTileRenderRunner({
      isDisposed: () => this.disposed, getBackend: () => this.backend,
      getResources: () => this.resources, getViewport: () => this.viewport,
      getCanvas: () => this.canvas, getFrameGeneration: () => this.frameGeneration,
      getLastRequestId: () => this.lastRequestId,
      shouldRetainReadbackSnapshot: () => this.retainReadbackSnapshot,
      onMarkUnavailable: () => this.markSelectedBackendUnavailable(),
      onCommitTileFrame: (strokes, requestId, submittedDabCount, snapshot) => {
        this.recordRenderedTileFrame(strokes, submittedDabCount);
        const receipt = this.createFrameReceipt(strokes, requestId);
        if (this.publishAuthorityFrame(receipt, snapshot)) {
          this.backendAvailable = true;
          this.presentationAvailable = true;
          this.setSurfaceVisibility("webgpu");
          this.options.onFrameReady?.(receipt);
        }
      },
      onDrainPending: () => this.drainPendingWebGpuRender(),
    }, this.resourceCache, this.snapshots);
    this.strokeFeedHost = {
      nextEpochId: () => `engine:${this.strokeFeedEngineId}:feed:${++this.strokeFeedSequence}`,
      getLastStrokes: () => this.lastStrokes,
      renderSnapshot: (strokes, requestId) => this.render(strokes, requestId),
      renderPrepared: (strokes, requestId) => this.renderPreparedStrokes(strokes, requestId),
      retain: (requestId) => this.retainStrokeFeed(requestId),
      replace: (strokes, requestId) => this.replaceStrokeFeed(strokes, requestId),
    };
    if (this.backend === "canvas2d") this.ensureSelectedCanvas2d();
    this.setSurfaceVisibility(null);
    this.options.onBackendChange?.(this.backend);
  }

  public getBackend(): StudioGpuBackend { return this.backend; }
  public isBackendAvailable(): boolean { return this.backendAvailable; }
  public getPerformanceMetrics(): StudioGpuPerformanceMetrics { return this.resourceCache.getPerformanceMetrics(); }

  public initialize(): Promise<StudioGpuBackend> {
    if (this.disposed) return Promise.resolve(this.backend);
    if (this.backend === "canvas2d") {
      this.ensureSelectedCanvas2d();
      return Promise.resolve(this.backend);
    }
    if (this.backendAvailable && this.resources) return Promise.resolve(this.backend);
    if (this.initializationPromise) return this.initializationPromise;
    if (this.resources) {
      const previousDevice = this.resources.device;
      this.snapshots.invalidateAuthorityFrame();
      this.snapshots.destroyReadbackSnapshotPool();
      this.releaseWebGpuResources(false);
      safeUnconfigure(this.context);
      resetConfiguredSurfaceState(this.configuredSurface);
      this.context = null;
      safeDestroyDevice(previousDevice);
    }
    const generation = ++this.lifecycleGeneration;
    const initialization = this.initializeWebGpu(generation)
      .then((ready) => {
        if (!ready && !this.disposed && generation === this.lifecycleGeneration) {
          this.markSelectedBackendUnavailable();
        }
        const replayInitialRequest = ready
          && this.initializationReplayAllowed
          && (this.pendingInitializationRender || this.lastStrokes.length === 0);
        this.pendingInitializationRender = false;
        this.initializationReplayAllowed = false;
        if (replayInitialRequest && !this.disposed && !this.suspended && generation === this.lifecycleGeneration) {
          this.render(this.lastStrokes);
        }
        return this.backend;
      })
      .finally(() => {
        this.initializationPromise = null;
      });
    this.initializationPromise = initialization;
    return initialization;
  }

  public resize(input: StudioGpuViewport, options: StudioWebGpuResizeOptions = {}): StudioWebGpuResizeOutcome {
    const requestId = options.requestId ?? this.lastRequestId;
    if (this.disposed) return { status: "unchanged", requestId, rerendered: false };
    const plan = planStudioGpuResize(
      this.viewport,
      input,
      this.resources?.device.limits.maxTextureDimension2D,
      this.canvas,
      this.canvas2dCanvas
    );
    if (!plan.changed) return { status: "unchanged", requestId, rerendered: false };

    options.onBeforeSurfaceMutation?.(requestId);
    this.lastRequestId = requestId;
    const frameGeneration = this.invalidateFrameReceipt();
    this.deferredResizeInvalidation = null;
    this.viewport = plan.nextViewport;
    applySurfaceDimensions(this.canvas, this.canvas2dCanvas, plan.physicalWidth, plan.physicalHeight);
    this.snapshots.evictIncompatibleReadbackSnapshots(
      this.resources?.device ?? null, this.resources?.format ?? null, plan.physicalWidth, plan.physicalHeight
    );
    this.invalidateRenderedFrame();
    const contextReady = this.backend === "webgpu"
      && !plan.physicalSizeChanged
      && this.isConfiguredSurfaceCurrent(plan.physicalWidth, plan.physicalHeight)
      ? true
      : this.configureContext();
    if (this.backend === "webgpu" && !contextReady) return { status: "resized", requestId, rerendered: false };
    if (!this.suspended && options.render !== false) {
      this.renderPreparedStrokes(this.lastStrokes, requestId, frameGeneration);
      return { status: "resized", requestId, rerendered: true };
    }
    if (options.render === false) this.deferredResizeInvalidation = { requestId, frameGeneration };
    return { status: "resized", requestId, rerendered: false };
  }

  public render(strokes: readonly StudioGpuStroke[], requestId = this.lastRequestId): void {
    if (this.disposed) return;
    this.renderPreparedStrokes(snapshotStudioGpuStrokes(strokes), requestId);
  }

  public replaceStrokeFeed(strokes: readonly StudioGpuStroke[], requestId = this.lastRequestId): void {
    if (!this.disposed) replaceStrokeFeedOnHost(this.strokeFeedHost, strokes, requestId);
  }
  public replaceStrokeFeedJournalBaseline(strokes: readonly StudioGpuStroke[], requestId = this.lastRequestId): "replaced" | "rejected" {
    return this.disposed ? "rejected" : replaceStrokeFeedJournalBaselineOnHost(this.strokeFeedHost, strokes, requestId);
  }
  public appendStrokeFeedSuffix(patch: StudioGpuStrokeSuffixPatch, requestId = this.lastRequestId): "appended" | "rebuilt" {
    return this.disposed ? "rebuilt" : appendStrokeFeedSuffixOnHost(this.strokeFeedHost, patch, requestId);
  }
  public appendStrokeFeedSuffixBatch(patch: StudioGpuStrokeSuffixBatchPatch, requestId = this.lastRequestId): "appended" | "rebuilt" {
    return this.disposed ? "rebuilt" : appendStrokeFeedSuffixBatchOnHost(this.strokeFeedHost, patch, requestId);
  }
  public appendStrokeFeedJournalSuffix(patch: StudioGpuStrokeJournalSuffixPatch, requestId = this.lastRequestId): "appended" | "rejected" {
    return this.disposed ? "rejected" : appendStrokeFeedJournalSuffixOnHost(this.strokeFeedHost, patch, requestId);
  }
  public appendStrokeFeedJournalSuffixBatch(patch: StudioGpuStrokeJournalSuffixBatchPatch, requestId = this.lastRequestId): "appended" | "rejected" {
    return this.disposed ? "rejected" : appendStrokeFeedJournalSuffixBatchOnHost(this.strokeFeedHost, patch, requestId);
  }
  public appendStrokeFeedOperations(patch: StudioGpuStrokeOperationsAppendPatch, requestId = this.lastRequestId): "appended" | "rebuilt" {
    return this.disposed ? "rebuilt" : appendStrokeFeedOperationsOnHost(this.strokeFeedHost, patch, requestId);
  }
  public retainStrokeFeed(requestId = this.lastRequestId): void {
    if (!this.disposed) this.renderPreparedStrokes(this.lastStrokes, requestId);
  }
  public resetStrokeFeed(requestId = this.lastRequestId): void {
    this.suspend(requestId);
  }

  private renderPreparedStrokes(
    strokeSnapshot: readonly StudioGpuStroke[], requestId: string, preInvalidatedGeneration?: number
  ): void {
    if (this.suspended) {
      this.suspended = false;
      this.setSurfaceVisibility(this.presentationAvailable ? this.backend : null);
    }
    this.lastStrokes = strokeSnapshot;
    this.lastRequestId = requestId;
    const deferred = this.deferredResizeInvalidation;
    this.deferredResizeInvalidation = null;
    const frameGeneration = preInvalidatedGeneration
      ?? (deferred?.requestId === requestId ? deferred.frameGeneration : this.invalidateFrameReceipt());
    if (this.backend === "canvas2d") {
      this.renderCanvas2d(strokeSnapshot, requestId, frameGeneration);
      return;
    }
    if (this.resources && this.context) {
      const request = { strokes: strokeSnapshot, requestId, frameGeneration };
      if (
        this.tileRunner.isRenderInFlight()
        || this.tileRunner.currentPresentationsInFlight() >= STUDIO_GPU_MAX_PRESENTATIONS_IN_FLIGHT
      ) {
        this.pendingWebGpuRender = request;
      } else {
        this.tileRunner.startRender(request);
      }
      return;
    }
    this.pendingWebGpuRender = null;
    this.tileRunner.cancelActiveTileFrame();
    if (this.initializationReplayAllowed) this.pendingInitializationRender = true;
    this.markSelectedBackendUnavailable({
      invalidateFrame: false,
      revokeInitializationReplay: false,
    });
  }

  public clear(): void {
    this.render([]);
  }

  public suspend(requestId = this.lastRequestId): void {
    if (this.disposed) return;
    const requestChanged = requestId !== this.lastRequestId;
    const hadPresentation = this.lastStrokes.length > 0
      || this.renderedFrame.strokes !== null
      || this.snapshots.hasAuthorityFrame();
    this.lastStrokes = [];
    this.lastRequestId = requestId;
    this.deferredResizeInvalidation = null;
    if (this.suspended && !requestChanged) return;
    this.suspended = true;
    this.presentationAvailable = false;
    this.pendingWebGpuRender = null;
    this.tileRunner.supersedeRenderFlight();
    this.tileRunner.destroyTileRuntime();
    this.invalidateRenderedFrame();
    this.invalidateFrameReceipt();
    this.snapshots.destroyReadbackSnapshotPool();
    this.resourceCache.releaseInstanceStagingScratch();
    if (hadPresentation && this.backend === "canvas2d") {
      clearStudioCanvas2dDabSurface(this.canvas2dContext, this.canvas2dCanvas.width, this.canvas2dCanvas.height);
    }
    this.setSurfaceVisibility(null);
  }

  public releaseSuspendedSurfaceBackingStores(): boolean {
    if (this.disposed || !this.suspended) return false;
    safeUnconfigure(this.context);
    resetConfiguredSurfaceState(this.configuredSurface);
    return resetSurfaceBackingStores(this.canvas, this.canvas2dCanvas);
  }

  public captureFrame(request: StudioGpuFrameReadbackRequest): Promise<StudioGpuFrameReadbackResult> {
    return this.snapshots.captureFrame(request);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.lifecycleGeneration += 1;
    this.pendingWebGpuRender = null;
    this.invalidateFrameReceipt();
    const device = this.resources?.device ?? null;
    this.releaseWebGpuResources(true);
    this.invalidateRenderedFrame();
    this.snapshots.invalidateAuthorityFrame();
    if (device) this.snapshots.destroyReadbackSnapshotsForDevice(device);
    else this.snapshots.destroyReadbackSnapshotPool();
    safeUnconfigure(this.context);
    resetConfiguredSurfaceState(this.configuredSurface);
    this.context = null;
    safeDestroyDevice(device);
    clearStudioCanvas2dDabSurface(this.canvas2dContext, this.canvas2dCanvas.width, this.canvas2dCanvas.height);
    this.backendAvailable = false;
    this.presentationAvailable = false;
    this.setSurfaceVisibility(null);
  }

  private releaseWebGpuResources(releaseScratch: boolean): void {
    this.resources = null;
    this.resourceCache.resetBindGroupsOnly();
    this.resourceCache.resetBuffers(releaseScratch);
    this.tileRunner.destroyTileRuntime();
  }

  private gpu(): GPU | null {
    if (this.hasGpuOverride) return this.options.gpu ?? null;
    return typeof navigator === "undefined" ? null : navigator.gpu ?? null;
  }

  private async initializeWebGpu(generation: number): Promise<boolean> {
    if (this.backend !== "webgpu") return false;
    const gpu = this.gpu();
    if (!gpu || this.disposed || generation !== this.lifecycleGeneration) return false;
    const initialized = await initializeStudioWebGpuPipelineResources({
      gpu, hasGpuOverride: this.hasGpuOverride, existingContext: this.context,
      canvas: this.canvas, retainReadbackSnapshot: this.retainReadbackSnapshot,
      isStale: () => this.disposed || generation !== this.lifecycleGeneration,
      onInitFailure: () => resetConfiguredSurfaceState(this.configuredSurface),
    });
    if (!initialized) return false;
    this.resources = initialized;
    this.context = initialized.context;
    this.resourceCache.resetBindGroupsOnly();
    this.resourceCache.resetBuffers(false);
    this.tileRunner.destroyTileRuntime();
    recordConfiguredSurfaceState(
      this.configuredSurface, initialized.context, initialized.device,
      initialized.format, this.canvas.width, this.canvas.height
    );
    this.markSelectedBackendAvailable();
    void initialized.device.lost.then((info) => this.handleDeviceLost(initialized.device, info));
    return true;
  }

  private handleDeviceLost(lostDevice: GPUDevice, info: GPUDeviceLostInfo): void {
    if (this.disposed || this.resources?.device !== lostDevice) return;
    const recoveryGeneration = ++this.lifecycleGeneration;
    this.pendingWebGpuRender = null;
    this.tileRunner.supersedeRenderFlight();
    this.snapshots.invalidateAuthorityFrame();
    this.snapshots.destroyReadbackSnapshotsForDevice(lostDevice);
    this.releaseWebGpuResources(true);
    safeUnconfigure(this.context);
    resetConfiguredSurfaceState(this.configuredSurface);
    this.markSelectedBackendUnavailable();
    this.options.onDeviceLost?.(info);
    if (this.options.autoRecover === false) return;
    void this.initializeWebGpu(recoveryGeneration).then((ready) => {
      if (!ready && !this.disposed && recoveryGeneration === this.lifecycleGeneration) {
        this.markSelectedBackendUnavailable();
      }
    });
  }

  private ensureSelectedCanvas2d(): CanvasRenderingContext2D | null {
    if (this.backend !== "canvas2d") return null;
    if (!this.canvas2dContext) this.canvas2dContext = this.canvas2dCanvas.getContext("2d");
    this.backendAvailable = this.canvas2dContext !== null;
    if (!this.backendAvailable) this.setSurfaceVisibility(null);
    return this.canvas2dContext;
  }

  private markSelectedBackendAvailable(): void {
    this.backendAvailable = true;
    this.presentationAvailable = false;
    this.setSurfaceVisibility(null);
  }

  private markSelectedBackendUnavailable(
    options: { readonly invalidateFrame?: boolean; readonly revokeInitializationReplay?: boolean } = {}
  ): void {
    if (options.revokeInitializationReplay !== false) {
      this.initializationReplayAllowed = false;
      this.pendingInitializationRender = false;
    }
    this.backendAvailable = false;
    this.presentationAvailable = false;
    this.pendingWebGpuRender = null;
    this.tileRunner.cancelActiveTileFrame();
    this.invalidateRenderedFrame();
    if (options.invalidateFrame !== false) this.invalidateFrameReceipt();
    else this.snapshots.invalidateAuthorityFrame();
    this.setSurfaceVisibility(null);
  }

  private setSurfaceVisibility(backend: StudioGpuBackend | null): void {
    applySurfaceVisibility(this.canvas, this.canvas2dCanvas, this.suspended, backend);
  }

  private isConfiguredSurfaceCurrent(width: number, height: number): boolean {
    return isConfiguredSurfaceMatching(this.configuredSurface, this.context, this.resources, width, height);
  }

  private configureContext(): boolean {
    if (this.backend === "canvas2d") return this.ensureSelectedCanvas2d() !== null;
    if (!configureWebGpuCanvasContext(
      this.configuredSurface, this.context, this.resources,
      this.retainReadbackSnapshot, this.canvas.width, this.canvas.height
    )) {
      if (this.context && this.resources) this.markSelectedBackendUnavailable({ invalidateFrame: false });
      return false;
    }
    return true;
  }

  private invalidateRenderedFrame(): void { resetRenderedFrameState(this.renderedFrame); }
  private invalidateFrameReceipt(): number {
    this.deferredResizeInvalidation = null;
    this.snapshots.invalidateAuthorityFrame();
    this.frameGeneration += 1;
    this.options.onFrameInvalid?.();
    return this.frameGeneration;
  }
  private publishAuthorityFrame(receipt: StudioGpuFrameReceipt, snapshot: StudioGpuFrameSnapshot | null) {
    return this.snapshots.publishAuthorityFrame(receipt, snapshot);
  }

  private planRenderUpdate(strokes: readonly StudioGpuStroke[]): StudioGpuDabRenderUpdate {
    return planStudioGpuRenderUpdateForState(this.renderedFrame, this.backend, strokes);
  }

  private recordRenderedFrame(strokes: readonly StudioGpuStroke[], update: StudioGpuDabRenderUpdate): boolean {
    return recordRenderedFrameState(this.renderedFrame, snapshotStudioGpuStrokes(strokes), this.backend, update);
  }

  private recordRenderedTileFrame(strokes: readonly StudioGpuStroke[], submittedDabCount: number): void {
    recordRenderedTileFrameState(this.renderedFrame, snapshotStudioGpuStrokes(strokes), this.backend, submittedDabCount);
  }

  private drainPendingWebGpuRender(): void {
    if (
      this.disposed || this.tileRunner.isRenderInFlight()
      || this.tileRunner.currentPresentationsInFlight() >= STUDIO_GPU_MAX_PRESENTATIONS_IN_FLIGHT
    ) return;
    const pending = this.pendingWebGpuRender;
    this.pendingWebGpuRender = null;
    if (!pending || pending.frameGeneration !== this.frameGeneration || pending.requestId !== this.lastRequestId) return;
    if (this.backend === "webgpu" && this.resources && this.context) {
      this.tileRunner.startRender(pending);
      return;
    }
    this.tileRunner.cancelActiveTileFrame();
    this.markSelectedBackendUnavailable();
  }

  private renderCanvas2d(strokes: readonly StudioGpuStroke[], requestId: string, frameGeneration: number): void {
    const context = this.ensureSelectedCanvas2d();
    if (!context) {
      this.markSelectedBackendUnavailable({ invalidateFrame: false });
      return;
    }
    const update = this.planRenderUpdate(strokes);
    renderStudioCanvas2dDabSurface({
      context, surfaceWidth: this.canvas2dCanvas.width, surfaceHeight: this.canvas2dCanvas.height, viewport: this.viewport, update,
    });
    const complete = this.recordRenderedFrame(strokes, update);
    if (complete && !this.disposed && frameGeneration === this.frameGeneration && requestId === this.lastRequestId && this.backend === "canvas2d") {
      const receipt = this.createFrameReceipt(strokes, requestId);
      if (this.publishAuthorityFrame(receipt, null)) {
        this.presentationAvailable = true;
        this.setSurfaceVisibility("canvas2d");
        this.options.onFrameReady?.(receipt);
      }
    }
  }

  private createFrameReceipt(strokes: readonly StudioGpuStroke[], requestId: string): StudioGpuFrameReceipt {
    return createStudioGpuFrameReceipt(strokes, requestId, this.viewport, this.backend, this.renderedFrame.dabCount, this.canvas.width, this.canvas.height);
  }
}
