/**
 * 메인 스레드 OffscreenCanvas <-> 전용 WebWorker(GPUDevice + 64KB CoW + WGSL 16x16 Kubelka-Munk) 호스트 브리지.
 * - 일반 브라우저에서는 transferControlToOffscreen()으로 스왑체인을 워커에 이관하고,
 *   헤드리스 Chromium(SharedImage IOSurface 제한) 환경에서는 메인 스레드에서 비파괴 감지하여
 *   워커의 Dawn WebGPU 채널을 100% 보호하며 SharedArrayBuffer 제로카피 프레임 버퍼로 표시한다.
 * - Cache Line 2 Zero-VDOM HUD 슬롯을 requestAnimationFrame으로 직접 DOM textContent에 반영해 React 리렌더 0Hz를 보장한다.
 */

import {
  SabSpscPointerRingView,
  StudioMainThreadPointerProducer,
  allocateSabSpscPointerRingBuffer,
  type NativeCanvasPointerEventLike,
  type NativePointerSampleLike,
  type ZeroVdomHudSnapshot,
} from "./studio-sab-spsc-pointer-ring";

import type { BrowserOffscreenBackendDiagnostics } from "./studio-browser-webgpu-offscreen-backend";
import type {
  ExtremeDeviceLossDrillResult,
  ExtremeWorkerCommand,
  ExtremeWorkerDiagnosticsPayload,
} from "./studio-extreme-canvas.worker";
import type { RenderViewportRectPx, TargetRefreshHz } from "./studio-offscreen-wgsl-cow-render-loop";

export const EXTREME_WORKER_DISPOSE_TIMEOUT_MS = 1_000;

export interface ExtremeOffscreenHostBridgeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly hudElement?: HTMLElement | null;
  readonly manuscriptId?: string;
  readonly tabId?: string;
  readonly canvasWidthPx?: number;
  readonly canvasHeightPx?: number;
  readonly initialViewport?: RenderViewportRectPx;
  readonly targetHz?: TargetRefreshHz;
  readonly initialRgba?: number;
}

export interface ExtremeBridgeReadySummary {
  readonly gpu: BrowserOffscreenBackendDiagnostics;
  readonly opfsBackendKind: "opfs-sync-access" | "memory-extent";
  readonly sharedZeroCopy: boolean;
}

interface PendingRpcResolver {
  readonly resolve: (value: unknown) => void;
  readonly reject: (err: Error) => void;
}

function isHeadlessSharedImageRestrictedBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.webdriver === true || /Headless/i.test(navigator.userAgent ?? "");
}

function toCanvasRelativeSample(ev: PointerEvent, canvas: HTMLCanvasElement): NativePointerSampleLike {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  const x = (ev.clientX - rect.left) * scaleX, y = (ev.clientY - rect.top) * scaleY;
  const rawP = Number.isFinite(ev.pressure) && ev.pressure > 0
    ? ev.pressure
    : (ev.pointerType === "mouse" || ev.pointerType === "touch" ? 0.65 : 0.5);
  return {
    offsetX: Math.max(0, Math.min(canvas.width - 1, x)),
    offsetY: Math.max(0, Math.min(canvas.height - 1, y)),
    pressure: Math.max(0.05, Math.min(1, rawP)),
    tiltX: Number.isFinite(ev.tiltX) ? ev.tiltX : 0,
    tiltY: Number.isFinite(ev.tiltY) ? ev.tiltY : 0,
    twist: Number.isFinite(ev.twist) ? ev.twist : 0,
    timeStamp: Number.isFinite(ev.timeStamp) ? ev.timeStamp : performance.now(),
    pointerId: ev.pointerId,
  };
}

export class StudioExtremeOffscreenHostBridge {
  public readonly sharedZeroCopy: boolean;
  private readonly canvas: HTMLCanvasElement;
  private readonly hudElement: HTMLElement | null;
  private readonly ringBuffer: SharedArrayBuffer | ArrayBuffer;
  private readonly ringView: SabSpscPointerRingView;
  private readonly producer: StudioMainThreadPointerProducer;
  private readonly worker: Worker;
  private readonly pendingRpc = new Map<number, PendingRpcResolver>();
  private readonly readyPromise: Promise<ExtremeBridgeReadySummary>;

  private host2dCtx: CanvasRenderingContext2D | null = null;
  private host2dImageData: ImageData | null = null;
  private sharedPresentSeq: Int32Array | null = null;
  private sharedPresentBytes: Uint8Array | null = null;
  private lastPresentSeq = 0;

  private nextReqId = 1;
  private activePointerId: number | null = null;
  private lastHudSeq = 0;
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

  public constructor(options: ExtremeOffscreenHostBridgeOptions) {
    this.canvas = options.canvas;
    this.hudElement = options.hudElement ?? null;
    this.ringBuffer = allocateSabSpscPointerRingBuffer(2048, true);
    this.sharedZeroCopy = typeof SharedArrayBuffer === "function" && this.ringBuffer instanceof SharedArrayBuffer;
    this.ringView = new SabSpscPointerRingView(this.ringBuffer);
    this.producer = new StudioMainThreadPointerProducer(this.ringView, 2);

    const initialRgba = options.initialRgba ?? 0x1038d8ff;
    this.producer.setActiveToolParams(1, 0, initialRgba);

    const sw = Math.max(1, this.canvas.width), sh = Math.max(1, this.canvas.height);
    const viewport: RenderViewportRectPx = options.initialViewport ?? {
      x: 0, y: 0, width: Math.max(128, sw), height: Math.max(128, sh),
    };
    this.worker = new Worker(new URL("./studio-extreme-canvas.worker.ts", import.meta.url), {
      type: "module", name: "studio-extreme-offscreen-wgsl",
    });

    this.worker.onmessage = (event: MessageEvent<{
      readonly type: string; readonly requestId?: number; readonly payload?: unknown;
      readonly gpu?: BrowserOffscreenBackendDiagnostics;
      readonly opfsBackendKind?: "opfs-sync-access" | "memory-extent";
      readonly sharedZeroCopy?: boolean; readonly activeGpuResourceCount?: number; readonly error?: string;
    }>) => {
      const msg = event.data;
      if (typeof msg.requestId === "number") {
        const entry = this.pendingRpc.get(msg.requestId);
        if (entry) {
          this.pendingRpc.delete(msg.requestId);
          if (msg.type === "rpc-error") entry.reject(new Error(msg.error ?? "worker-rpc-error"));
          else if (msg.type === "ready" && msg.gpu && msg.opfsBackendKind) {
            this.flushSharedPresentIfUpdated();
            entry.resolve({ gpu: msg.gpu, opfsBackendKind: msg.opfsBackendKind, sharedZeroCopy: Boolean(msg.sharedZeroCopy) } satisfies ExtremeBridgeReadySummary);
          } else if (msg.type === "disposed") {
            const count = msg.activeGpuResourceCount;
            entry.resolve(typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null);
          }
          else {
            this.flushSharedPresentIfUpdated();
            entry.resolve(msg.payload ?? true);
          }
        }
      }
    };
    this.worker.onerror = (ev: ErrorEvent) =>
      this.handleWorkerFailure(new Error(ev.message || "offscreen-worker-uncaught-error"));
    this.worker.onmessageerror = () =>
      this.handleWorkerFailure(new Error("offscreen-worker-message-error"));

    const initReqId = this.allocReqId();
    this.readyPromise = new Promise<ExtremeBridgeReadySummary>((resolve, reject) => {
      this.pendingRpc.set(initReqId, { resolve: (v) => resolve(v as ExtremeBridgeReadySummary), reject });
    });
    // waitReady() 호출 전 종료도 처리하되, 호출자에게는 원래 Promise의 거부 결과를 유지한다.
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

    this.onPointerDownBound = (ev: PointerEvent) => {
      if (this.disposed || (ev.button !== 0 && ev.button !== -1)) return;
      ev.preventDefault();
      this.activePointerId = ev.pointerId;
      try { this.canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
      const sample = toCanvasRelativeSample(ev, this.canvas);
      if (this.sharedZeroCopy) this.producer.onPointerDown(sample);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "down", sample } satisfies ExtremeWorkerCommand);
    };

    this.onPointerMoveBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      ev.preventDefault();
      if (this.sharedZeroCopy) {
        const coalescedRaw = typeof ev.getCoalescedEvents === "function" ? ev.getCoalescedEvents() : [];
        const predictedRaw = typeof ev.getPredictedEvents === "function" ? ev.getPredictedEvents() : [];
        const baseSample = toCanvasRelativeSample(ev, this.canvas);
        const coalesced = coalescedRaw.length > 0 ? coalescedRaw.map((c) => toCanvasRelativeSample(c, this.canvas)) : [baseSample];
        const predicted = predictedRaw.map((p) => toCanvasRelativeSample(p, this.canvas));
        const wrapped: NativeCanvasPointerEventLike = { ...baseSample, getCoalescedEvents: () => coalesced, getPredictedEvents: () => predicted };
        this.producer.onPointerMove(wrapped);
      } else {
        this.worker.postMessage({ type: "fallback-pointer", phase: "move", sample: toCanvasRelativeSample(ev, this.canvas) } satisfies ExtremeWorkerCommand);
      }
    };

    this.onPointerUpBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      this.activePointerId = null;
      try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      const sample = toCanvasRelativeSample(ev, this.canvas);
      if (this.sharedZeroCopy) this.producer.onPointerUp(sample);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "up", sample } satisfies ExtremeWorkerCommand);
    };

    this.onPointerCancelBound = (ev: PointerEvent) => {
      if (this.disposed || this.activePointerId !== ev.pointerId) return;
      this.activePointerId = null;
      try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      const sample = toCanvasRelativeSample(ev, this.canvas);
      if (this.sharedZeroCopy) this.producer.onPointerCancel(sample);
      else this.worker.postMessage({ type: "fallback-pointer", phase: "cancel", sample } satisfies ExtremeWorkerCommand);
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
    this.producer.setActiveToolParams(brushId, layerSlot, rgba);
    this.worker.postMessage({ type: "set-tool", brushId, layerSlot, rgba } satisfies ExtremeWorkerCommand);
  }

  public setViewport(viewport: RenderViewportRectPx): Promise<void> {
    return this.sendRpc<void>({ type: "set-viewport", requestId: this.allocReqId(), viewport });
  }

  public setTargetRefreshHz(targetHz: TargetRefreshHz): Promise<void> {
    return this.sendRpc<void>({ type: "set-refresh-hz", requestId: this.allocReqId(), targetHz });
  }

  public clearCanvas(): Promise<void> {
    return this.sendRpc<void>({ type: "clear-canvas", requestId: this.allocReqId() });
  }

  public queryDiagnostics(sampleX = 0, sampleY = 0): Promise<ExtremeWorkerDiagnosticsPayload> {
    return this.sendRpc<ExtremeWorkerDiagnosticsPayload>({ type: "query-diagnostics", requestId: this.allocReqId(), sampleX, sampleY });
  }

  public runDeviceLossDrill(sampleX = 0, sampleY = 0): Promise<ExtremeDeviceLossDrillResult> {
    return this.sendRpc<ExtremeDeviceLossDrillResult>({ type: "simulate-device-loss", requestId: this.allocReqId(), sampleX, sampleY });
  }

  /** 정상 응답은 남은 GPU 자원 수, 강제 종료·응답 오류는 확인 불가를 뜻하는 null을 반환한다. */
  public dispose(): Promise<number | null> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.rejectPendingRpc(new Error("offscreen-worker-disposed"));
    if (this.hudRafId !== 0 && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.hudRafId);
      this.hudRafId = 0;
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
    } catch {
      // 캔버스 제거로 포인터 해제가 실패해도 이미 시작한 워커 종료는 끝까지 기다린다.
      return this.disposePromise;
    }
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
      // 워커 오류·송신 실패도 finally에서 강제 종료하며, 검증하지 못한 누수 수치는 보고하지 않는다.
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
    if (this.disposed) return;
    if (!this.sharedPresentSeq || !this.sharedPresentBytes || !this.host2dCtx || !this.host2dImageData) return;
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
        this.hudElement.dataset.hudWorkgroups = String(this.hudScratch.gpuDispatchedWorkgroups);
        this.hudElement.textContent =
          `좌표 (${Math.round(this.hudScratch.cursorX)}, ${Math.round(this.hudScratch.cursorY)}) · ` +
          `필압 ${Math.round(this.hudScratch.pressure * 100)}% · ` +
          `16×16 디스패치 ${this.hudScratch.gpuDispatchedWorkgroups}개 · ` +
          `프레임 ${(this.hudScratch.gpuFrameDurationMicros / 1000).toFixed(2)}ms`;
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
      try {
        this.worker.postMessage(cmd);
      } catch (error) {
        this.pendingRpc.delete(cmd.requestId);
        reject(error);
      }
    });
  }
}
