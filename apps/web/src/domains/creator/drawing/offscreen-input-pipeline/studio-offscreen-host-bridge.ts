/**
 * 메인 스레드 OffscreenCanvas <-> 전용 WebWorker(GPUDevice + 64KB CoW + WGSL 16x16 Kubelka-Munk) 호스트 브리지.
 * - 일반 브라우저에서는 transferControlToOffscreen()으로 스왑체인을 워커에 이관하고,
 *   헤드리스 Chromium(SharedImage 제한) 환경에서는 SAB 제로카피 프레임 버퍼로 비파괴 표시한다.
 * - ResizeObserver·스크롤 레이아웃 무효화, 중복 set-tool IPC 억제, 양자화 변경 기반 HUD 문자열 포맷팅을 완비한다.
 */

import {
  SabSpscPointerRingView, StudioMainThreadPointerProducer, allocateSabSpscPointerRingBuffer,
  type ZeroVdomHudSnapshot,
} from "./studio-sab-spsc-pointer-ring";
import type { BrowserOffscreenBackendDiagnostics } from "./studio-browser-webgpu-offscreen-backend";
import {
  ZeroAllocCanvasPointerCoalescer,
  type ExtremeBridgeReadySummary,
  type ExtremeDeviceLossDrillResult,
  type ExtremeOffscreenHostBridgeOptions,
  type ExtremePeerStrokeDrillResult,
  type ExtremeWorkerCommand,
  type ExtremeWorkerDiagnosticsPayload,
} from "./studio-worker-protocol";
import type { OrchestratorHistoryStepOutcome } from "./studio-spsc-worker-input-orchestrator";
import type { RenderViewportRectPx, TargetRefreshHz } from "./studio-offscreen-wgsl-cow-render-loop";

export type { ExtremeBridgeReadySummary, ExtremeOffscreenHostBridgeOptions };
export const EXTREME_WORKER_DISPOSE_TIMEOUT_MS = 1_000;

interface PendingRpcResolver {
  readonly resolve: (value: unknown) => void;
  readonly reject: (err: Error) => void;
}

function isHeadlessSharedImageRestrictedBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.webdriver === true || /Headless/i.test(navigator.userAgent ?? "");
}

export class StudioExtremeOffscreenHostBridge {
  public readonly sharedZeroCopy: boolean;
  private readonly canvas: HTMLCanvasElement;
  private readonly hudElement: HTMLElement | null;
  private readonly ringBuffer: SharedArrayBuffer | ArrayBuffer;
  private readonly ringView: SabSpscPointerRingView;
  private readonly producer: StudioMainThreadPointerProducer;
  private readonly coalescer = new ZeroAllocCanvasPointerCoalescer();
  private readonly worker: Worker;
  private readonly pendingRpc = new Map<number, PendingRpcResolver>();
  private readonly readyPromise: Promise<ExtremeBridgeReadySummary>;
  private readonly resizeObserver: ResizeObserver | null = null;

  private host2dCtx: CanvasRenderingContext2D | null = null;
  private host2dImageData: ImageData | null = null;
  private sharedPresentSeq: Int32Array | null = null;
  private sharedPresentBytes: Uint8Array | null = null;
  private lastPresentSeq = 0;
  private viewportX = 0;
  private viewportY = 0;
  private lastToolBrushId = 1;
  private lastToolLayerSlot = 0;
  private lastToolRgba: number;

  private nextReqId = 1;
  private activePointerId: number | null = null;
  private lastHudSeq = 0;
  private lastHudQx = -999_999;
  private lastHudQy = -999_999;
  private lastHudQp = -1;
  private lastHudWg = -1;
  private lastHudDurCentiMs = -1;
  private hudRafId = 0;
  private disposed = false;
  private workerFailed = false;
  private disposePromise: Promise<number | null> | null = null;

  private readonly hudScratch: ZeroVdomHudSnapshot = {
    signalSeq: 0, cursorX: 0, cursorY: 0, pressure: 0, tiltAzimuthRad: 0,
    activeLod: 0, transportModeCode: 0, saveStatusCode: 0,
    gpuDispatchedWorkgroups: 0, gpuCulledOffscreenTiles: 0, gpuFrameDurationMicros: 0,
  };

  private readonly onPointerDownBound: (ev: PointerEvent) => void;
  private readonly onPointerMoveBound: (ev: PointerEvent) => void;
  private readonly onPointerUpBound: (ev: PointerEvent) => void;
  private readonly onPointerCancelBound: (ev: PointerEvent) => void;
  private readonly onInvalidateLayoutBound: () => void;

  public constructor(options: ExtremeOffscreenHostBridgeOptions) {
    this.canvas = options.canvas;
    this.hudElement = options.hudElement ?? null;
    this.ringBuffer = allocateSabSpscPointerRingBuffer(2048, true);
    this.sharedZeroCopy = typeof SharedArrayBuffer === "function" && this.ringBuffer instanceof SharedArrayBuffer;
    this.ringView = new SabSpscPointerRingView(this.ringBuffer);
    this.producer = new StudioMainThreadPointerProducer(this.ringView, 2);

    const initialRgba = (options.initialRgba ?? 0x1038d8ff) >>> 0;
    this.lastToolRgba = initialRgba;
    this.producer.setActiveToolParams(1, 0, initialRgba);

    const sw = Math.max(1, this.canvas.width), sh = Math.max(1, this.canvas.height);
    const viewport: RenderViewportRectPx = options.initialViewport ?? {
      x: 0, y: 0, width: Math.max(128, sw), height: Math.max(128, sh),
    };
    this.viewportX = viewport.x;
    this.viewportY = viewport.y;

    this.worker = new Worker(new URL("./studio-canvas.worker.ts", import.meta.url), {
      type: "module", name: "studio-extreme-offscreen-wgsl",
    });

    this.worker.onmessage = (event: MessageEvent<{
      readonly type: string; readonly requestId?: number; readonly payload?: unknown;
      readonly gpu?: BrowserOffscreenBackendDiagnostics;
      readonly opfsBackendKind?: "opfs-sync-access" | "memory-extent";
      readonly sharedZeroCopy?: boolean; readonly rehydratedBootGeneration?: number;
      readonly activeGpuResourceCount?: number; readonly error?: string;
    }>) => {
      const msg = event.data;
      if (typeof msg.requestId !== "number") return;
      const entry = this.pendingRpc.get(msg.requestId);
      if (!entry) return;
      this.pendingRpc.delete(msg.requestId);
      if (msg.type === "rpc-error") entry.reject(new Error(msg.error ?? "worker-rpc-error"));
      else if (msg.type === "ready" && msg.gpu && msg.opfsBackendKind) {
        this.flushSharedPresentIfUpdated();
        entry.resolve({
          gpu: msg.gpu, opfsBackendKind: msg.opfsBackendKind,
          sharedZeroCopy: Boolean(msg.sharedZeroCopy), rehydratedBootGeneration: msg.rehydratedBootGeneration ?? 0,
        } satisfies ExtremeBridgeReadySummary);
      } else if (msg.type === "disposed") {
        const count = msg.activeGpuResourceCount;
        entry.resolve(typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null);
      } else {
        this.flushSharedPresentIfUpdated();
        entry.resolve(msg.payload ?? true);
      }
    };
    this.worker.onerror = (ev: ErrorEvent) => this.handleWorkerFailure(new Error(ev.message || "offscreen-worker-uncaught-error"));
    this.worker.onmessageerror = () => this.handleWorkerFailure(new Error("offscreen-worker-message-error"));

    const initReqId = this.allocReqId();
    this.readyPromise = new Promise<ExtremeBridgeReadySummary>((resolve, reject) => {
      this.pendingRpc.set(initReqId, { resolve: (v) => resolve(v as ExtremeBridgeReadySummary), reject });
    });
    void this.readyPromise.catch(() => undefined);

    let offscreen: OffscreenCanvas | null = null;
    let sharedPresentBuffer: SharedArrayBuffer | null = null;
    if (!isHeadlessSharedImageRestrictedBrowser() || !this.sharedZeroCopy) {
      offscreen = this.canvas.transferControlToOffscreen();
    } else {
      this.host2dCtx = this.canvas.getContext("2d", { willReadFrequently: true });
      this.host2dImageData = this.host2dCtx ? this.host2dCtx.createImageData(sw, sh) : null;
      sharedPresentBuffer = new SharedArrayBuffer(64 + sw * sh * 4);
      this.sharedPresentSeq = new Int32Array(sharedPresentBuffer, 0, 1);
      this.sharedPresentBytes = new Uint8Array(sharedPresentBuffer, 64, sw * sh * 4);
    }

    const initCmd: ExtremeWorkerCommand = {
      type: "init", requestId: initReqId, canvas: offscreen, sharedPresentBuffer,
      surfaceWidthPx: sw, surfaceHeightPx: sh, ringBuffer: this.ringBuffer, sharedZeroCopy: this.sharedZeroCopy,
      manuscriptId: options.manuscriptId ?? "studio-live-pad", tabId: options.tabId ?? "primary",
      canvasWidthPx: options.canvasWidthPx ?? Math.max(256, sw), canvasHeightPx: options.canvasHeightPx ?? 20_000,
      viewport, targetHz: options.targetHz ?? 240,
    };
    if (offscreen) this.worker.postMessage(initCmd, [offscreen]);
    else this.worker.postMessage(initCmd);
    this.worker.postMessage({ type: "set-tool", brushId: 1, layerSlot: 0, rgba: initialRgba } satisfies ExtremeWorkerCommand);

    this.onInvalidateLayoutBound = () => { this.coalescer.invalidateLayout(); };
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(this.onInvalidateLayoutBound);
      this.resizeObserver.observe(this.canvas);
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", this.onInvalidateLayoutBound, { passive: true });
      window.addEventListener("scroll", this.onInvalidateLayoutBound, { capture: true, passive: true });
    }

    this.onPointerDownBound = (ev: PointerEvent) => {
      if (this.disposed || (ev.button !== 0 && ev.button !== -1)) return;
      ev.preventDefault();
      this.activePointerId = ev.pointerId;
      try { this.canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
      // 캔버스 위 패널이 펼쳐지거나 접혀 resize/scroll 없이 위치만 바뀌어도 새 획 좌표가 어긋나지 않도록 갱신한다.
      this.coalescer.invalidateLayout();
      const s = this.coalescer.sampleSingle(ev, this.canvas, this.viewportX, this.viewportY);
      if (this.sharedZeroCopy) this.producer.onPointerDown(s);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "down", sample: { ...s } } satisfies ExtremeWorkerCommand);
    };

    this.onPointerMoveBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      ev.preventDefault();
      if (this.sharedZeroCopy) {
        this.producer.onPointerMove(this.coalescer.sampleCoalescedMove(ev, this.canvas, this.viewportX, this.viewportY));
      } else {
        const s = this.coalescer.sampleSingle(ev, this.canvas, this.viewportX, this.viewportY);
        this.worker.postMessage({ type: "fallback-pointer", phase: "move", sample: { ...s } } satisfies ExtremeWorkerCommand);
      }
    };

    this.onPointerUpBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      this.activePointerId = null;
      try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      this.coalescer.invalidateLayout();
      const s = this.coalescer.sampleSingle(ev, this.canvas, this.viewportX, this.viewportY);
      if (this.sharedZeroCopy) this.producer.onPointerUp(s);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "up", sample: { ...s } } satisfies ExtremeWorkerCommand);
    };

    this.onPointerCancelBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      this.activePointerId = null;
      try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      this.coalescer.invalidateLayout();
      const s = this.coalescer.sampleSingle(ev, this.canvas, this.viewportX, this.viewportY);
      if (this.sharedZeroCopy) this.producer.onPointerCancel(s);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "cancel", sample: { ...s } } satisfies ExtremeWorkerCommand);
    };

    this.canvas.addEventListener("pointerdown", this.onPointerDownBound);
    this.canvas.addEventListener("pointermove", this.onPointerMoveBound);
    this.canvas.addEventListener("pointerup", this.onPointerUpBound);
    this.canvas.addEventListener("pointercancel", this.onPointerCancelBound);
    this.startZeroVdomHudPump();
  }

  public waitReady(): Promise<ExtremeBridgeReadySummary> { return this.readyPromise; }

  public setActiveToolParams(brushId: number, layerSlot: number, rgba: number): void {
    if (this.disposed) return;
    const nb = brushId & 0xffff, nl = layerSlot & 0xffff, nr = rgba >>> 0;
    if (nb === this.lastToolBrushId && nl === this.lastToolLayerSlot && nr === this.lastToolRgba) return;
    this.lastToolBrushId = nb; this.lastToolLayerSlot = nl; this.lastToolRgba = nr;
    this.producer.setActiveToolParams(nb, nl, nr);
    this.worker.postMessage({ type: "set-tool", brushId: nb, layerSlot: nl, rgba: nr } satisfies ExtremeWorkerCommand);
  }

  public setViewport(viewport: RenderViewportRectPx): Promise<void> {
    if (!this.disposed) { this.viewportX = viewport.x; this.viewportY = viewport.y; }
    return this.sendRpc<void>({ type: "set-viewport", requestId: this.allocReqId(), viewport });
  }

  public setTargetRefreshHz(targetHz: TargetRefreshHz): Promise<void> {
    return this.sendRpc<void>({ type: "set-refresh-hz", requestId: this.allocReqId(), targetHz });
  }

  public clearCanvas(): Promise<void> { return this.sendRpc<void>({ type: "clear-canvas", requestId: this.allocReqId() }); }
  public undo(): Promise<OrchestratorHistoryStepOutcome> { return this.sendRpc<OrchestratorHistoryStepOutcome>({ type: "undo", requestId: this.allocReqId() }); }
  public redo(): Promise<OrchestratorHistoryStepOutcome> { return this.sendRpc<OrchestratorHistoryStepOutcome>({ type: "redo", requestId: this.allocReqId() }); }

  public replayRemoteWireStroke(wire: Uint8Array): Promise<ExtremePeerStrokeDrillResult> {
    return this.sendRpc<ExtremePeerStrokeDrillResult>({ type: "replay-remote-stroke", requestId: this.allocReqId(), wire });
  }

  public runPeerStrokeMergeDrill(rgba?: number, y?: number): Promise<ExtremePeerStrokeDrillResult> {
    return this.sendRpc<ExtremePeerStrokeDrillResult>({ type: "simulate-peer-stroke", requestId: this.allocReqId(), rgba, y });
  }

  public queryDiagnostics(sampleX = 0, sampleY = 0): Promise<ExtremeWorkerDiagnosticsPayload> {
    return this.sendRpc<ExtremeWorkerDiagnosticsPayload>({ type: "query-diagnostics", requestId: this.allocReqId(), sampleX, sampleY });
  }

  public runDeviceLossDrill(sampleX = 0, sampleY = 0): Promise<ExtremeDeviceLossDrillResult> {
    return this.sendRpc<ExtremeDeviceLossDrillResult>({ type: "simulate-device-loss", requestId: this.allocReqId(), sampleX, sampleY });
  }

  public dispose(): Promise<number | null> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.rejectPendingRpc(new Error("offscreen-worker-disposed"));
    if (this.hudRafId !== 0 && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.hudRafId);
      this.hudRafId = 0;
    }
    this.resizeObserver?.disconnect();
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("resize", this.onInvalidateLayoutBound);
      window.removeEventListener("scroll", this.onInvalidateLayoutBound, true);
    }
    this.canvas.removeEventListener("pointerdown", this.onPointerDownBound);
    this.canvas.removeEventListener("pointermove", this.onPointerMoveBound);
    this.canvas.removeEventListener("pointerup", this.onPointerUpBound);
    this.canvas.removeEventListener("pointercancel", this.onPointerCancelBound);
    const pointerId = this.activePointerId;
    this.activePointerId = null;
    this.disposePromise = this.disposeWorker();
    try {
      if (pointerId !== null && this.canvas.hasPointerCapture(pointerId)) this.canvas.releasePointerCapture(pointerId);
    } catch { return this.disposePromise; }
    return this.disposePromise;
  }

  private async disposeWorker(): Promise<number | null> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      if (this.workerFailed) return null;
      const deadline = new Promise<null>((resolve) => {
        timeoutId = setTimeout(() => resolve(null), EXTREME_WORKER_DISPOSE_TIMEOUT_MS);
      });
      return await Promise.race([
        this.sendRpc<number | null>({ type: "dispose", requestId: this.allocReqId() }),
        deadline,
      ]);
    } catch {
      return null;
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.rejectPendingRpc(new Error("offscreen-worker-disposed"));
      this.host2dCtx = null;
      this.host2dImageData = null;
      this.sharedPresentSeq = null;
      this.sharedPresentBytes = null;
    }
  }

  private rejectPendingRpc(error: Error): void {
    for (const pending of this.pendingRpc.values()) pending.reject(error);
    this.pendingRpc.clear();
  }

  private handleWorkerFailure(error: Error): void {
    this.workerFailed = true;
    this.rejectPendingRpc(error);
    void this.dispose();
  }

  private flushSharedPresentIfUpdated(): void {
    if (this.disposed || !this.sharedPresentSeq || !this.sharedPresentBytes || !this.host2dCtx || !this.host2dImageData) return;
    const seq = Atomics.load(this.sharedPresentSeq, 0);
    if (seq === this.lastPresentSeq) return;
    this.lastPresentSeq = seq;
    this.host2dImageData.data.set(this.sharedPresentBytes);
    this.host2dCtx.putImageData(this.host2dImageData, 0, 0);
  }

  private startZeroVdomHudPump(): void {
    if (typeof requestAnimationFrame !== "function") return;
    const step = (): void => {
      if (this.disposed) return;
      this.flushSharedPresentIfUpdated();
      if (this.hudElement && this.sharedZeroCopy && this.ringView.pullZeroVdomHudIfChanged(this.lastHudSeq, this.hudScratch)) {
        this.lastHudSeq = this.hudScratch.signalSeq;
        this.hudElement.dataset.hudSeq = String(this.hudScratch.signalSeq);
        const qx = Math.round(this.hudScratch.cursorX), qy = Math.round(this.hudScratch.cursorY);
        const qp = Math.round(this.hudScratch.pressure * 100), wg = this.hudScratch.gpuDispatchedWorkgroups;
        const durCentiMs = Math.round(this.hudScratch.gpuFrameDurationMicros * 0.1);
        if (wg !== this.lastHudWg) this.hudElement.dataset.hudWorkgroups = String(wg);
        if (qx !== this.lastHudQx || qy !== this.lastHudQy || qp !== this.lastHudQp || wg !== this.lastHudWg || durCentiMs !== this.lastHudDurCentiMs) {
          this.lastHudQx = qx; this.lastHudQy = qy; this.lastHudQp = qp; this.lastHudWg = wg; this.lastHudDurCentiMs = durCentiMs;
          this.hudElement.textContent =
            `좌표 (${qx}, ${qy}) · 필압 ${qp}% · 16×16 디스패치 ${wg}개 · 프레임 ${(durCentiMs * 0.01).toFixed(2)}ms`;
        }
      }
      this.hudRafId = requestAnimationFrame(step);
    };
    this.hudRafId = requestAnimationFrame(step);
  }

  private allocReqId(): number { const id = this.nextReqId; this.nextReqId += 1; return id; }

  private sendRpc<T>(cmd: ExtremeWorkerCommand & { readonly requestId: number }): Promise<T> {
    if (this.disposed && cmd.type !== "dispose") return Promise.reject(new Error("offscreen-worker-disposed"));
    return new Promise<T>((resolve, reject) => {
      this.pendingRpc.set(cmd.requestId, { resolve: (v) => resolve(v as T), reject });
      try { this.worker.postMessage(cmd); }
      catch (error) { this.pendingRpc.delete(cmd.requestId); reject(error); }
    });
  }
}
