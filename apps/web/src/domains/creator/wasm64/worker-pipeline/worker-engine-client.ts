/**
 * Main-thread orchestrator managing dedicated Paint, Codec, and Inference Workers,
 * epoch cancellation/staleness filtering, and single-transfer OffscreenCanvas ownership.
 */

import { decodeCrdtBinaryFrame, encodeCrdtBinaryFrame, type CrdtBinaryFrameInput, type DecodedCrdtBinaryFrame } from "./codec-worker-processor";
import { runVerifiedInference, type InferenceExecutionResult } from "./inference-worker-processor";
import { PaintWorkerSession, type BrushStampParams, type FloodFillParams } from "./paint-worker-processor";
import { createCommandRingTransport, type CommandRingTransport } from "./sab-command-ring";

export interface WorkerPortLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", handler: (event: MessageEvent<Record<string, unknown>>) => void): void;
  removeEventListener?(type: "message", handler: (event: MessageEvent<Record<string, unknown>>) => void): void;
  terminate(): void;
}

export interface WorkerFactories {
  readonly createPaintWorker?: () => WorkerPortLike;
  readonly createCodecWorker?: () => WorkerPortLike;
  readonly createInferenceWorker?: () => WorkerPortLike;
  readonly crossOriginIsolatedHint?: boolean;
}

export function classifyWorkerResult<T extends { readonly epoch?: number; readonly ok?: boolean; readonly error?: string }>(params: {
  readonly currentEpoch: number;
  readonly requestEpoch: number;
  readonly response: T;
}): { readonly status: "accepted"; readonly value: T } | { readonly status: "discarded-stale" | "failed"; readonly reason: string } {
  if (params.requestEpoch !== params.currentEpoch) {
    return { status: "discarded-stale", reason: "Request epoch superseded before response settled" };
  }
  if (typeof params.response.epoch === "number" && params.response.epoch < params.currentEpoch) {
    return { status: "discarded-stale", reason: "Worker response originated from an older epoch" };
  }
  if (params.response.ok === false) {
    return { status: "failed", reason: params.response.error || "Worker task failed" };
  }
  return { status: "accepted", value: params.response };
}

const transferredCanvases = new WeakSet<HTMLCanvasElement>();

interface PendingRequest {
  readonly requestEpoch: number;
  readonly resolve: (value: Record<string, unknown>) => void;
  readonly reject: (err: Error) => void;
}

export class WorkerEngineClient {
  public readonly ring: CommandRingTransport;
  private paintWorker: WorkerPortLike | null = null;
  private codecWorker: WorkerPortLike | null = null;
  private inferenceWorker: WorkerPortLike | null = null;
  private readonly factories: WorkerFactories;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly fallbackPaint = new PaintWorkerSession();
  private epoch = 1;
  private nextRequestId = 1;
  private disposed = false;

  public constructor(factories: WorkerFactories = {}) {
    this.factories = factories;
    this.ring = createCommandRingTransport({
      capacitySlots: 512,
      backpressure: "drop-oldest",
      crossOriginIsolatedHint: factories.crossOriginIsolatedHint,
    });
  }

  public currentEpoch(): number {
    return this.epoch;
  }

  public advanceEpoch(): number {
    this.epoch = this.ring.advanceEpoch();
    for (const [id, entry] of this.pending.entries()) {
      if (entry.requestEpoch < this.epoch) {
        this.pending.delete(id);
        entry.reject(new Error("stale-epoch"));
      }
    }
    this.paintWorker?.postMessage({ id: this.nextRequestId++, epoch: this.epoch, type: "flush-epoch", nextEpoch: this.epoch });
    return this.epoch;
  }

  private bindWorkerMessages(worker: WorkerPortLike): WorkerPortLike {
    worker.addEventListener("message", (event) => {
      const data = event.data ?? {};
      const id = typeof data.id === "number" ? data.id : -1;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      const classified = classifyWorkerResult({
        currentEpoch: this.epoch,
        requestEpoch: entry.requestEpoch,
        response: data,
      });
      if (classified.status === "accepted") {
        entry.resolve(classified.value);
      } else {
        entry.reject(new Error(classified.reason));
      }
    });
    return worker;
  }

  private ensurePaintWorker(): WorkerPortLike | null {
    if (this.paintWorker) return this.paintWorker;
    if (this.factories.createPaintWorker) {
      this.paintWorker = this.bindWorkerMessages(this.factories.createPaintWorker());
      return this.paintWorker;
    }
    if (typeof Worker !== "function") return null;
    this.paintWorker = this.bindWorkerMessages(
      new Worker(new URL("./paint.worker.ts", import.meta.url), { type: "module" }),
    );
    return this.paintWorker;
  }

  private ensureCodecWorker(): WorkerPortLike | null {
    if (this.codecWorker) return this.codecWorker;
    if (this.factories.createCodecWorker) {
      this.codecWorker = this.bindWorkerMessages(this.factories.createCodecWorker());
      return this.codecWorker;
    }
    if (typeof Worker !== "function") return null;
    this.codecWorker = this.bindWorkerMessages(
      new Worker(new URL("./codec.worker.ts", import.meta.url), { type: "module" }),
    );
    return this.codecWorker;
  }

  private ensureInferenceWorker(): WorkerPortLike | null {
    if (this.inferenceWorker) return this.inferenceWorker;
    if (this.factories.createInferenceWorker) {
      this.inferenceWorker = this.bindWorkerMessages(this.factories.createInferenceWorker());
      return this.inferenceWorker;
    }
    if (typeof Worker !== "function") return null;
    this.inferenceWorker = this.bindWorkerMessages(
      new Worker(new URL("./inference.worker.ts", import.meta.url), { type: "module" }),
    );
    return this.inferenceWorker;
  }

  private dispatchRequest(
    worker: WorkerPortLike,
    payload: Record<string, unknown>,
    transfer: Transferable[] = [],
  ): Promise<Record<string, unknown>> {
    if (this.disposed) return Promise.reject(new Error("WorkerEngineClient disposed"));
    const id = this.nextRequestId++;
    const requestEpoch = this.epoch;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { requestEpoch, resolve, reject });
      worker.postMessage({ ...payload, id, epoch: requestEpoch }, transfer);
    });
  }

  public async attachPaintRasterSurface(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
  ): Promise<{ readonly offscreenTransferred: boolean; readonly backend: string }> {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const worker = this.ensurePaintWorker();
    const canTransfer = typeof canvas.transferControlToOffscreen === "function" && !transferredCanvases.has(canvas);

    if (worker && canTransfer) {
      const offscreen = canvas.transferControlToOffscreen();
      offscreen.width = safeW;
      offscreen.height = safeH;
      transferredCanvases.add(canvas);
      const res = await this.dispatchRequest(
        worker,
        {
          type: "init-surface",
          width: safeW,
          height: safeH,
          canvas: offscreen,
          sabBuffer: this.ring.buffer ?? undefined,
        },
        [offscreen],
      );
      return { offscreenTransferred: true, backend: String(res.backend ?? "webgpu") };
    }

    this.fallbackPaint.width = safeW;
    this.fallbackPaint.height = safeH;
    this.fallbackPaint.surfaceRgba = new Uint8Array(safeW * safeH * 4);
    if (worker) {
      const res = await this.dispatchRequest(worker, {
        type: "init-surface",
        width: safeW,
        height: safeH,
        sabBuffer: this.ring.buffer ?? undefined,
      });
      return { offscreenTransferred: false, backend: String(res.backend ?? "wasm-cpu") };
    }
    return { offscreenTransferred: false, backend: "wasm-cpu" };
  }

  public async stampBrushDab(params: BrushStampParams): Promise<void> {
    const worker = this.ensurePaintWorker();
    if (!worker) {
      const { stampBrushDabRgba } = await import("./paint-worker-processor");
      stampBrushDabRgba(this.fallbackPaint.surfaceRgba, this.fallbackPaint.width, this.fallbackPaint.height, params);
      return;
    }
    await this.dispatchRequest(worker, { type: "stamp", params });
  }

  public async floodFill(params: FloodFillParams): Promise<{ readonly filledPixels: number }> {
    const worker = this.ensurePaintWorker();
    if (!worker) {
      const { scanlineFloodFillRgba } = await import("./paint-worker-processor");
      const res = scanlineFloodFillRgba(this.fallbackPaint.surfaceRgba, this.fallbackPaint.width, this.fallbackPaint.height, params);
      return { filledPixels: res.filledPixels };
    }
    const res = await this.dispatchRequest(worker, { type: "flood-fill", params });
    return { filledPixels: Number(res.filledPixels ?? 0) };
  }

  public requestDrainSab(): void {
    const worker = this.paintWorker;
    if (!worker || this.disposed) return;
    worker.postMessage({ id: this.nextRequestId++, epoch: this.epoch, type: "drain-sab" });
  }

  public async encodeCrdtFrame(input: CrdtBinaryFrameInput): Promise<Uint8Array> {
    const worker = this.ensureCodecWorker();
    if (!worker) return encodeCrdtBinaryFrame(input);
    const res = await this.dispatchRequest(worker, { type: "encode-crdt", input });
    return res.encoded as Uint8Array;
  }

  public async decodeCrdtFrame(frameBytes: Uint8Array): Promise<DecodedCrdtBinaryFrame> {
    const worker = this.ensureCodecWorker();
    if (!worker) return decodeCrdtBinaryFrame(frameBytes);
    const copy = new Uint8Array(frameBytes);
    const res = await this.dispatchRequest(worker, { type: "decode-crdt", frameBytes: copy }, [copy.buffer]);
    return res.decoded as DecodedCrdtBinaryFrame;
  }

  public async runInference(modelId: string, inputTensor: Float32Array): Promise<InferenceExecutionResult> {
    const worker = this.ensureInferenceWorker();
    if (!worker) {
      return runVerifiedInference({ modelId, inputTensor });
    }
    const copy = new Float32Array(inputTensor);
    const res = await this.dispatchRequest(
      worker,
      { type: "infer", modelId, inputTensor: copy },
      [copy.buffer],
    );
    return {
      modelId,
      backendUsed: res.backendUsed as InferenceExecutionResult["backendUsed"],
      outputTensor: res.outputTensor as Float32Array,
      elapsedMs: Number(res.elapsedMs ?? 0),
    };
  }

  public dispose(): void {
    this.disposed = true;
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.reject(new Error("WorkerEngineClient disposed"));
    }
    this.paintWorker?.terminate();
    this.codecWorker?.terminate();
    this.inferenceWorker?.terminate();
    this.paintWorker = null;
    this.codecWorker = null;
    this.inferenceWorker = null;
    this.ring.close();
  }
}
