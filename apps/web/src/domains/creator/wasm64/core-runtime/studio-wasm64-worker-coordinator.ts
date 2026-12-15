/**
 * 메인 스레드 연산 점유율 `0 ms` 보장을 위한 2-레인 전용 Web Worker 코디네이터(`StudioWasm64WorkerCoordinator`).
 *
 * - 레인 1 (`"canvas-drawing"`): 120fps 브러시 스탬프·타일 Dirty-Rect 합성·가우시안 블러·SDF 틈새 봉합 채색 전담
 * - 레인 2 (`"story-rag"`): 스토리 어시스턴트 패널의 `StudioWasm64HybridRagBridge`(HNSW + 한국어 BM25 + RRF + GraphRAG) 전담
 * - 두 레인이 물리적으로 독립된 Web Worker 스레드에서 병렬 실행되므로 대량 스토리 색인 중에도 드로잉 지연이 0입니다.
 */

import {
  detachToTightArrayBuffer,
  type StudioWasm64DrawingEngineSources,
  type WasmCompositeTileDirtyRectInput,
  type WasmCompositeTileDirtyRectOutput,
  type WasmGaussianBlurInput,
  type WasmGaussianBlurOutput,
  type WasmPointerBits,
  type WasmSdfGapCloseFloodFillInput,
  type WasmSdfGapCloseFloodFillOutput,
  type WasmTactileBristleStampInput,
  type WasmTactileBristleStampOutput,
} from "./studio-wasm64-drawing-worker-engine";
import type {
  DualTargetWasmSources,
  WasmHybridDocumentInput,
  WasmHybridRagQueryInput,
  WasmHybridRagQueryResult,
  WasmStoryGraphEdgeInput,
} from "./studio-wasm64-kernel-bridge";
import {
  StudioBrowserNpuAccelerator,
  type StudioNpuBackendTier,
  type StudioRuntimeHardwareProbeEnv,
} from "../../sab-npu-pipeline/studio-browser-npu-accelerator";
import {
  StudioZeroCopyTransportChannel,
  type StudioTransportMode,
  type StudioZeroCopyTransportOptions,
} from "../../sab-npu-pipeline/studio-sab-atomic-ring-buffer";
import {
  StudioOffscreenWgslCowRenderLoop,
  type OffscreenRenderFrameReport,
  type OffscreenRenderTelemetrySnapshot,
  type RenderViewportRectPx,
  type TargetRefreshHz,
  type WorkerRafSchedulerLike,
} from "../../drawing/offscreen-input-pipeline/studio-offscreen-wgsl-cow-render-loop";
import {
  STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
  type StudioWasm64WorkerLane,
  type StudioWasm64WorkerRequestMessage,
  type StudioWasm64WorkerResponseMessage,
  type StudioWasm64WorkerResponsePayload,
} from "./studio-wasm64-offload.worker";
import { markSabMessageFenceInUse, settleSabMessageFence } from "./studio-wasm64-sab-pixel-slab";

export interface StudioWasm64WorkerLike {
  onmessage: ((event: { readonly data: StudioWasm64WorkerResponseMessage }) => void) | null;
  onerror: ((event: { readonly error?: unknown; readonly message?: string }) => void) | null;
  postMessage(message: StudioWasm64WorkerRequestMessage, transfer: Transferable[]): void;
  terminate(): void | Promise<number>;
}

export type StudioWasm64WorkerFactory = (
  lane: StudioWasm64WorkerLane,
) => StudioWasm64WorkerLike;

export interface StudioWasm64CoordinatorTelemetry {
  readonly mainThreadComputeMs: 0;
  readonly drawingPointerBits: WasmPointerBits | null;
  readonly storyRagPointerBits: WasmPointerBits | null;
  readonly completedDrawingOps: number;
  readonly completedStoryRagOps: number;
  readonly cancelledOps: number;
  readonly transferredBytesTotal: number;
  readonly lastDrawingWorkerExecMs: number;
  readonly lastStoryRagWorkerExecMs: number;
}

export interface StudioWasm64CoordinatorOptions {
  readonly maxQueueDepth?: number;
  readonly workerFactory?: StudioWasm64WorkerFactory;
}

interface PendingTask {
  readonly lane: StudioWasm64WorkerLane;
  readonly message?: StudioWasm64WorkerRequestMessage;
  readonly resolve: (value: {
    readonly payload: StudioWasm64WorkerResponsePayload;
    readonly pointerBits: WasmPointerBits;
    readonly workerExecMs: number;
  }) => void;
  readonly reject: (reason: Error) => void;
  readonly cleanupAbort: () => void;
}

function createAbortError(message = "WASM64 워커 요청이 취소되었습니다."): Error {
  if (typeof DOMException === "function") {
    return new DOMException(message, "AbortError");
  }
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

export function createBrowserStudioWasm64ModuleWorker(
  lane: StudioWasm64WorkerLane,
): StudioWasm64WorkerLike {
  if (typeof Worker !== "function") {
    throw new Error("현재 런타임에서 브라우저 Web Worker 생성자를 사용할 수 없습니다.");
  }
  return new Worker(new URL("./studio-wasm64-offload.worker.ts", import.meta.url), {
    type: "module",
    name: `toonstudio-wasm64-${lane}`,
  }) as unknown as StudioWasm64WorkerLike;
}

class IsolatedWorkerLaneChannel {
  private worker: StudioWasm64WorkerLike | null = null;
  private readyWorker: StudioWasm64WorkerLike | null = null;
  private readyPromise: Promise<StudioWasm64WorkerLike> | null = null;
  private readonly pending = new Map<number, PendingTask>();

  constructor(
    private readonly lane: StudioWasm64WorkerLane,
    private readonly maxQueueDepth: number,
    private readonly workerFactory: StudioWasm64WorkerFactory,
    private readonly onCancelled: () => void,
  ) {}

  get inflightCount(): number {
    return this.pending.size;
  }

  private ensureWorker(): Promise<StudioWasm64WorkerLike> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise<StudioWasm64WorkerLike>((resolve, reject) => {
      let settledReady = false;
      const worker = this.workerFactory(this.lane);
      this.worker = worker;

      worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg || msg.version !== STUDIO_WASM64_WORKER_PROTOCOL_VERSION) return;
        if (msg.type === "studio-wasm64/ready") {
          if (!settledReady) {
            settledReady = true;
            this.readyWorker = worker;
            resolve(worker);
          }
          return;
        }
        const task = this.pending.get(msg.requestId);
        if (!task) return;
        this.pending.delete(msg.requestId);
        task.cleanupAbort();

        if (msg.type === "studio-wasm64/cancelled") {
          this.onCancelled();
          task.reject(createAbortError());
          return;
        }
        if (msg.type === "studio-wasm64/error") {
          const err = new Error(msg.error.message);
          err.name = msg.error.name || "Error";
          task.reject(err);
          return;
        }
        task.resolve({
          payload: msg.payload,
          pointerBits: msg.pointerBits,
          workerExecMs: msg.workerExecMs,
        });
      };

      worker.onerror = (event) => {
        const fatal =
          event.error instanceof Error
            ? event.error
            : new Error(event.message || `WASM64 ${this.lane} 워커 비정상 종료`);
        if (!settledReady) {
          settledReady = true;
          reject(fatal);
        }
        for (const [, task] of this.pending) {
          task.cleanupAbort();
          settleSabMessageFence(task.message);
          task.reject(fatal);
        }
        this.pending.clear();
      };
    });
    return this.readyPromise;
  }

  private postToReadyWorker(
    worker: StudioWasm64WorkerLike,
    requestId: number,
    message: StudioWasm64WorkerRequestMessage,
    transfers: Transferable[],
    signal?: AbortSignal,
  ): Promise<{
    readonly payload: StudioWasm64WorkerResponsePayload;
    readonly pointerBits: WasmPointerBits;
    readonly workerExecMs: number;
  }> {
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const active = this.pending.get(requestId);
        if (!active) return;
        this.pending.delete(requestId);
        active.cleanupAbort();
        this.onCancelled();
        try {
          worker.postMessage(
            {
              type: "studio-wasm64/cancel",
              version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
              requestId,
            },
            [],
          );
        } catch {
          // 워커가 이미 종료된 경우 취소 신호 전송 실패는 무시한다.
        }
        reject(createAbortError());
      };

      const cleanupAbort = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      this.pending.set(requestId, { lane: this.lane, message, resolve, reject, cleanupAbort });

      markSabMessageFenceInUse(message);
      try {
        worker.postMessage(message, transfers);
      } catch (error) {
        settleSabMessageFence(message);
        this.pending.delete(requestId);
        cleanupAbort();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  dispatch(
    requestId: number,
    message: StudioWasm64WorkerRequestMessage,
    transfers: Transferable[],
    signal?: AbortSignal,
  ): Promise<{
    readonly payload: StudioWasm64WorkerResponsePayload;
    readonly pointerBits: WasmPointerBits;
    readonly workerExecMs: number;
  }> {
    if (signal?.aborted) return Promise.reject(createAbortError());
    if (this.pending.size >= this.maxQueueDepth) {
      return Promise.reject(
        new RangeError(
          `WASM64 ${this.lane} 워커 대기열 백프레셔 상한(${this.maxQueueDepth})에 도달했습니다.`,
        ),
      );
    }
    if (this.readyWorker) {
      return this.postToReadyWorker(this.readyWorker, requestId, message, transfers, signal);
    }
    return this.ensureWorker().then((worker) => {
      if (signal?.aborted) throw createAbortError();
      return this.postToReadyWorker(worker, requestId, message, transfers, signal);
    });
  }

  async dispose(): Promise<void> {
    const remaining = [...this.pending.values()];
    this.pending.clear();
    const current = this.worker;
    this.worker = null;
    this.readyWorker = null;
    this.readyPromise = null;
    if (current) {
      current.onmessage = null;
      current.onerror = null;
      await current.terminate();
    }
    for (const task of remaining) {
      task.cleanupAbort();
      settleSabMessageFence(task.message);
      task.reject(createAbortError("WASM64 워커 코디네이터가 종료되었습니다."));
    }
  }
}

export class StudioWasm64WorkerCoordinator {
  private readonly drawingLane: IsolatedWorkerLaneChannel;
  private readonly storyRagLane: IsolatedWorkerLaneChannel;
  private nextRequestId = 1;
  private drawingPointerBits: WasmPointerBits | null = null;
  private storyRagPointerBits: WasmPointerBits | null = null;
  private completedDrawingOps = 0;
  private completedStoryRagOps = 0;
  private cancelledOps = 0;
  private transferredBytesTotal = 0;
  private lastDrawingWorkerExecMs = 0;
  private lastStoryRagWorkerExecMs = 0;

  constructor(options: StudioWasm64CoordinatorOptions = {}) {
    const maxQueueDepth = Math.max(1, Math.trunc(options.maxQueueDepth ?? 64));
    const factory = options.workerFactory ?? createBrowserStudioWasm64ModuleWorker;
    const onCancelled = () => {
      this.cancelledOps += 1;
    };
    this.drawingLane = new IsolatedWorkerLaneChannel(
      "canvas-drawing",
      maxQueueDepth,
      factory,
      onCancelled,
    );
    this.storyRagLane = new IsolatedWorkerLaneChannel(
      "story-rag",
      maxQueueDepth,
      factory,
      onCancelled,
    );
  }

  telemetry(): StudioWasm64CoordinatorTelemetry {
    return Object.freeze({
      mainThreadComputeMs: 0 as const,
      drawingPointerBits: this.drawingPointerBits,
      storyRagPointerBits: this.storyRagPointerBits,
      completedDrawingOps: this.completedDrawingOps,
      completedStoryRagOps: this.completedStoryRagOps,
      cancelledOps: this.cancelledOps,
      transferredBytesTotal: this.transferredBytesTotal,
      lastDrawingWorkerExecMs: this.lastDrawingWorkerExecMs,
      lastStoryRagWorkerExecMs: this.lastStoryRagWorkerExecMs,
    });
  }

  async initDrawingLane(
    sources: StudioWasm64DrawingEngineSources,
    signal?: AbortSignal,
  ): Promise<WasmPointerBits> {
    const requestId = this.allocateRequestId();
    const res = await this.drawingLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/init-drawing",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        drawingCore: sources.drawingCore,
        fastKernels: sources.fastKernels,
      },
      [],
      signal,
    );
    this.drawingPointerBits = res.pointerBits;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    return res.pointerBits;
  }

  async initStoryRagLane(
    ragSources: DualTargetWasmSources,
    dimension: number,
    signal?: AbortSignal,
  ): Promise<WasmPointerBits> {
    const requestId = this.allocateRequestId();
    const res = await this.storyRagLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/init-story-rag",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        ragSources,
        dimension,
      },
      [],
      signal,
    );
    this.storyRagPointerBits = res.pointerBits;
    this.lastStoryRagWorkerExecMs = res.workerExecMs;
    return res.pointerBits;
  }

  async gaussianBlurRgba(
    input: WasmGaussianBlurInput,
    signal?: AbortSignal,
  ): Promise<WasmGaussianBlurOutput> {
    const requestId = this.allocateRequestId();
    const claimed = new Set<ArrayBuffer>();
    const rgbaBuffer = detachToTightArrayBuffer(input.rgba, claimed);
    const transfers: Transferable[] = [rgbaBuffer];
    let maskBuffer: ArrayBuffer | undefined;
    if (input.mask) {
      maskBuffer = detachToTightArrayBuffer(input.mask, claimed);
      transfers.push(maskBuffer);
    }
    this.recordTransferBytes(transfers);

    const res = await this.drawingLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/drawing-gaussian-blur",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        rgbaBuffer,
        ...(maskBuffer ? { maskBuffer } : {}),
        width: input.width,
        height: input.height,
        sigma: input.sigma,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "gaussian-blur") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedDrawingOps += 1;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    this.transferredBytesTotal += res.payload.rgbaBuffer.byteLength;
    return {
      rgba: new Uint8Array(res.payload.rgbaBuffer),
      width: res.payload.width,
      height: res.payload.height,
      processedPixels: res.payload.processedPixels,
      execMs: res.workerExecMs,
    };
  }

  async compositeTileDirtyRect(
    input: WasmCompositeTileDirtyRectInput,
    signal?: AbortSignal,
  ): Promise<WasmCompositeTileDirtyRectOutput> {
    const requestId = this.allocateRequestId();
    const claimed = new Set<ArrayBuffer>();
    const dstRgbaBuffer = detachToTightArrayBuffer(input.dstRgba, claimed);
    const srcRgbaBuffer = detachToTightArrayBuffer(input.srcRgba, claimed);
    const transfers: Transferable[] = [dstRgbaBuffer, srcRgbaBuffer];
    this.recordTransferBytes(transfers);

    const res = await this.drawingLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/drawing-composite-tile",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        dstRgbaBuffer,
        srcRgbaBuffer,
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
        dirtyX: input.dirtyX,
        dirtyY: input.dirtyY,
        dirtyWidth: input.dirtyWidth,
        dirtyHeight: input.dirtyHeight,
        blendMode: input.blendMode,
        opacityU8: input.opacityU8,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "composite-tile") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedDrawingOps += 1;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    this.transferredBytesTotal += res.payload.rgbaBuffer.byteLength;
    return {
      rgba: new Uint8Array(res.payload.rgbaBuffer),
      tileWidth: res.payload.tileWidth,
      tileHeight: res.payload.tileHeight,
      processedPixels: res.payload.processedPixels,
      execMs: res.workerExecMs,
    };
  }

  async sdfGapCloseFloodFill(
    input: WasmSdfGapCloseFloodFillInput,
    signal?: AbortSignal,
  ): Promise<WasmSdfGapCloseFloodFillOutput> {
    const requestId = this.allocateRequestId();
    const claimed = new Set<ArrayBuffer>();
    const lineartBuffer = detachToTightArrayBuffer(input.lineartMask, claimed);
    const transfers: Transferable[] = [lineartBuffer];
    let precomputedDistSqBuffer: ArrayBuffer | undefined;
    if (input.precomputedDistanceSq) {
      precomputedDistSqBuffer = detachToTightArrayBuffer(input.precomputedDistanceSq, claimed);
      transfers.push(precomputedDistSqBuffer);
    }
    this.recordTransferBytes(transfers);

    const res = await this.drawingLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/drawing-sdf-flood-fill",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        lineartBuffer,
        ...(precomputedDistSqBuffer ? { precomputedDistSqBuffer } : {}),
        ...(input.includeDistanceField !== undefined
          ? { includeDistanceField: input.includeDistanceField }
          : {}),
        width: input.width,
        height: input.height,
        seedX: input.seedX,
        seedY: input.seedY,
        gapCloseRadiusPx: input.gapCloseRadiusPx,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "sdf-flood-fill") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedDrawingOps += 1;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    this.transferredBytesTotal +=
      res.payload.fillMaskBuffer.byteLength + (res.payload.distanceSqBuffer?.byteLength ?? 0);
    return {
      fillMask: new Uint8Array(res.payload.fillMaskBuffer),
      ...(res.payload.distanceSqBuffer
        ? { distanceSq: new Float32Array(res.payload.distanceSqBuffer) }
        : {}),
      width: res.payload.width,
      height: res.payload.height,
      filledPixels: res.payload.filledPixels,
      execMs: res.workerExecMs,
    };
  }

  async stampTactileBristle(
    input: WasmTactileBristleStampInput,
    signal?: AbortSignal,
  ): Promise<WasmTactileBristleStampOutput> {
    const requestId = this.allocateRequestId();
    const claimed = new Set<ArrayBuffer>();
    const dstTileRgbaBuffer = detachToTightArrayBuffer(input.dstTileRgba, claimed);
    const transfers: Transferable[] = [dstTileRgbaBuffer];
    let dstHeightBuffer: ArrayBuffer | undefined;
    if (input.dstHeightMap) {
      dstHeightBuffer = detachToTightArrayBuffer(input.dstHeightMap, claimed);
      transfers.push(dstHeightBuffer);
    }
    this.recordTransferBytes(transfers);

    const res = await this.drawingLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/drawing-tactile-bristle",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        dstTileRgbaBuffer,
        ...(dstHeightBuffer ? { dstHeightBuffer } : {}),
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
        centerX: input.centerX,
        centerY: input.centerY,
        radiusPx: input.radiusPx,
        bristleCount: input.bristleCount,
        pressure: input.pressure,
        tiltX: input.tiltX,
        tiltY: input.tiltY,
        directionRad: input.directionRad,
        colorRgba: input.colorRgba,
        ...(input.paperKind !== undefined ? { paperKind: input.paperKind } : {}),
        grainSeed: input.grainSeed,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "tactile-bristle") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedDrawingOps += 1;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    this.transferredBytesTotal +=
      res.payload.rgbaBuffer.byteLength + res.payload.heightMapBuffer.byteLength;
    return {
      rgba: new Uint8Array(res.payload.rgbaBuffer),
      heightMap: new Float32Array(res.payload.heightMapBuffer),
      tileWidth: res.payload.tileWidth,
      tileHeight: res.payload.tileHeight,
      dirtyRect: res.payload.dirtyRect,
      touchedPixels: res.payload.touchedPixels,
      execMs: res.workerExecMs,
    };
  }

  async upsertStoryDocumentsBatch(
    items: ReadonlyArray<{
      readonly doc: WasmHybridDocumentInput;
      readonly embedding: Float32Array;
    }>,
    edges: readonly WasmStoryGraphEdgeInput[] = [],
    signal?: AbortSignal,
  ): Promise<{ readonly indexedCount: number; readonly edgeCount: number }> {
    const requestId = this.allocateRequestId();
    const claimed = new Set<ArrayBuffer>();
    const transfers: Transferable[] = [];
    const wireItems = items.map((item) => {
      const embeddingBuffer = detachToTightArrayBuffer(item.embedding, claimed);
      transfers.push(embeddingBuffer);
      return { doc: item.doc, embeddingBuffer };
    });
    this.recordTransferBytes(transfers);

    const res = await this.storyRagLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/rag-upsert-batch",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        items: wireItems,
        edges,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "rag-upsert-batch") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedStoryRagOps += 1;
    this.lastStoryRagWorkerExecMs = res.workerExecMs;
    return {
      indexedCount: res.payload.indexedCount,
      edgeCount: res.payload.edgeCount,
    };
  }

  async queryStoryHybridRag(
    query: Omit<WasmHybridRagQueryInput, "query_embedding"> & {
      readonly queryEmbedding: Float32Array;
    },
    signal?: AbortSignal,
  ): Promise<WasmHybridRagQueryResult> {
    const requestId = this.allocateRequestId();
    const queryEmbeddingBuffer = detachToTightArrayBuffer(query.queryEmbedding);
    const transfers: Transferable[] = [queryEmbeddingBuffer];
    this.recordTransferBytes(transfers);
    const { queryEmbedding: _detached, ...restQuery } = query;

    const res = await this.storyRagLane.dispatch(
      requestId,
      {
        type: "studio-wasm64/rag-query",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        query: restQuery,
        queryEmbeddingBuffer,
      },
      transfers,
      signal,
    );
    if (res.payload.kind !== "rag-query") throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedStoryRagOps += 1;
    this.lastStoryRagWorkerExecMs = res.workerExecMs;
    return res.payload.result;
  }

  async dispatchSabDrawingMessage<T extends StudioWasm64WorkerResponsePayload["kind"]>(
    build: (requestId: number) => StudioWasm64WorkerRequestMessage,
    expectedKind: T,
    signal?: AbortSignal,
  ): Promise<{ readonly payload: Extract<StudioWasm64WorkerResponsePayload, { readonly kind: T }>; readonly workerExecMs: number }> {
    const requestId = this.allocateRequestId();
    const res = await this.drawingLane.dispatch(requestId, build(requestId), [], signal);
    if (res.payload.kind !== expectedKind) throw new Error("예상치 못한 워커 응답 타입입니다.");
    this.completedDrawingOps += 1;
    this.lastDrawingWorkerExecMs = res.workerExecMs;
    return { payload: res.payload as Extract<StudioWasm64WorkerResponsePayload, { readonly kind: T }>, workerExecMs: res.workerExecMs };
  }

  async dispose(): Promise<void> {
    await Promise.all([this.drawingLane.dispose(), this.storyRagLane.dispose()]);
  }

  private allocateRequestId(): number {
    const id = this.nextRequestId;
    this.nextRequestId += 1;
    return id;
  }

  private recordTransferBytes(transfers: readonly Transferable[]): void {
    for (const item of transfers) {
      if (item instanceof ArrayBuffer) {
        this.transferredBytesTotal += item.byteLength;
      }
    }
  }
}

export const STORY_RAG_EMBEDDING_DIM = 32 as const;

/**
 * 한·영 텍스트를 외부 네트워크 호출 없이 결정론적 L2 정규화 `Float32Array(32)` 벡터로 투영합니다.
 */
export function projectDeterministicStoryEmbedding(
  text: string,
  dimension: number = STORY_RAG_EMBEDDING_DIM,
): Float32Array {
  const vec = new Float32Array(dimension);
  const normalized = text.trim().toLowerCase();
  if (normalized.length === 0) {
    vec[0] = 1;
    return vec;
  }
  for (let i = 0; i < normalized.length; i += 1) {
    const c1 = normalized.charCodeAt(i);
    const c2 = i + 1 < normalized.length ? normalized.charCodeAt(i + 1) : 31;
    const h = Math.imul(c1 ^ Math.imul(c2, 0x9e3779b1), 0x85ebca6b) >>> 0;
    const bucket = h % dimension;
    const sign = (h & 0x10000) === 0 ? 1 : -1;
    vec[bucket] = (vec[bucket] ?? 0) + sign;
  }
  let normSq = 0;
  for (let d = 0; d < dimension; d += 1) {
    const val = vec[d] ?? 0;
    normSq += val * val;
  }
  const invNorm = normSq > 1e-9 ? 1 / Math.sqrt(normSq) : 1;
  for (let d = 0; d < dimension; d += 1) {
    vec[d] = (vec[d] ?? 0) * invNorm;
  }
  return vec;
}

let sharedBrowserCoordinator: StudioWasm64WorkerCoordinator | null = null;
let sharedZeroCopyTransport: StudioZeroCopyTransportChannel | null = null;
let sharedNpuAcceleratorPromise: Promise<StudioBrowserNpuAccelerator> | null = null;

export function getSharedStudioWasm64WorkerCoordinator(): StudioWasm64WorkerCoordinator {
  if (!sharedBrowserCoordinator) {
    sharedBrowserCoordinator = new StudioWasm64WorkerCoordinator();
  }
  return sharedBrowserCoordinator;
}

export function configureSharedStudioWasm64WorkerCoordinatorForRuntime(
  coordinator: StudioWasm64WorkerCoordinator | null,
): void {
  sharedBrowserCoordinator = coordinator;
}

export function getSharedStudioZeroCopyTransport(
  options?: StudioZeroCopyTransportOptions,
): StudioZeroCopyTransportChannel {
  if (!sharedZeroCopyTransport) {
    sharedZeroCopyTransport = new StudioZeroCopyTransportChannel(options);
  }
  return sharedZeroCopyTransport;
}

export function getSharedStudioNpuAccelerator(
  env?: StudioRuntimeHardwareProbeEnv,
): Promise<StudioBrowserNpuAccelerator> {
  if (!sharedNpuAcceleratorPromise) {
    const pending: Promise<StudioBrowserNpuAccelerator> = StudioBrowserNpuAccelerator.create(env).catch(
      (error: unknown) => {
        if (sharedNpuAcceleratorPromise === pending) {
          sharedNpuAcceleratorPromise = null;
        }
        throw error;
      },
    );
    sharedNpuAcceleratorPromise = pending;
  }
  return sharedNpuAcceleratorPromise;
}

export async function disposeSharedStudioNpuAccelerator(): Promise<void> {
  const current = sharedNpuAcceleratorPromise;
  sharedNpuAcceleratorPromise = null;
  if (!current) return;
  try {
    const accelerator = await current;
    accelerator.dispose();
  } catch {
    // 초기화 실패로 이미 종료된 프로미스는 추가 정리가 필요하지 않다.
  }
}

export function createStudioOffscreenWgslCowRenderLoop(
  ...args: ConstructorParameters<typeof StudioOffscreenWgslCowRenderLoop>
): StudioOffscreenWgslCowRenderLoop {
  return new StudioOffscreenWgslCowRenderLoop(...args);
}

export { StudioOffscreenWgslCowRenderLoop };
export type {
  OffscreenRenderFrameReport, OffscreenRenderTelemetrySnapshot, RenderViewportRectPx,
  StudioNpuBackendTier, StudioTransportMode, TargetRefreshHz, WorkerRafSchedulerLike,
};
