/**
 * `navigator.hardwareConcurrency` 기반 동적 로드 밸런싱 Zero-Copy 멀티스레드 워커 풀.
 *
 * - `SharedArrayBuffer` + `Atomics` 링버퍼(COOP/COEP `crossOriginIsolated` 가능 시) 및
 *   `Transferable` `ArrayBuffer` 소유권 이전을 자동으로 협상해 메인 스레드 복사 부하를 제거한다.
 * - 워커별 큐 깊이(queueDepth)와 최근 처리 지연 EWMA(`ewmaLatencyMs`)를 가중 합산해 최소 부하 워커를 선택한다.
 * - 큐 상한 도달 시 백프레셔(`reject` / `drop-lowest` / `wait`)를 적용하며, Worker 미지원 환경에서는
 *   비차단 청크 분할 메인 스레드 폴백(`main-thread-chunked`)으로 안전하게 완수한다.
 */

import {
  SabByteRingBuffer,
  createWorkerRing,
  prepareWorkerBinary,
  type WorkerBinaryPacket,
  type WorkerBinarySource,
  collectUniqueTransferableBuffers,
  measureTransferablesByteLength,
  resolveOptimalWorkerPoolSize,
} from "./zero-copy-transport-buffers";

export {
  SabByteRingBuffer,
  collectUniqueTransferableBuffers,
  measureTransferablesByteLength,
  resolveOptimalWorkerPoolSize,
};

export type ZeroCopyTransportMode =
  | "shared-array-buffer-ring"
  | "transferable-array-buffer"
  | "main-thread-chunked";

export type WorkerPoolTaskPriority = "high" | "normal" | "low";
export type WorkerPoolBackpressureMode = "reject" | "drop-lowest" | "wait";

export class WorkerPoolBackpressureError extends Error {
  readonly code = "BACKPRESSURE_QUEUE_FULL";
  readonly queueDepth: number;
  readonly maxQueueDepth: number;

  constructor(queueDepth: number, maxQueueDepth: number) {
    super(`워커 풀 대기열 포화(${queueDepth}/${maxQueueDepth})로 새 작업을 거절했어요.`);
    this.name = "WorkerPoolBackpressureError";
    this.queueDepth = queueDepth;
    this.maxQueueDepth = maxQueueDepth;
  }
}

export class WorkerPoolAbortedError extends Error {
  readonly code = "TASK_ABORTED";
  constructor(message = "작업이 AbortSignal에 의해 취소됐어요.") {
    super(message);
    this.name = "WorkerPoolAbortedError";
  }
}

export interface ZeroCopyPoolWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
}

export interface ZeroCopyPoolOutboundMessage<TPayload> {
  readonly kind: "run-task";
  readonly taskId: number;
  readonly slotIndex: number;
  readonly transportMode: ZeroCopyTransportMode;
  readonly payload: TPayload;
  readonly binaryBytes?: Uint8Array;
  readonly sabHeader?: WorkerBinaryPacket["sabHeader"];
}

export interface ZeroCopyPoolInboundMessage<TResult> {
  readonly kind: "task-result" | "task-error";
  readonly taskId: number;
  readonly result?: TResult;
  readonly error?: string;
}

export interface WorkerSlotSnapshot {
  readonly slotIndex: number;
  readonly queueDepth: number;
  readonly active: boolean;
  readonly ewmaLatencyMs: number;
  readonly completedCount: number;
  readonly failedCount: number;
  readonly loadScore: number;
}

export interface ZeroCopyWorkerPoolTelemetry {
  readonly workerCount: number;
  readonly transportMode: ZeroCopyTransportMode;
  readonly crossOriginIsolated: boolean;
  readonly sabRingCapacityBytes: number;
  readonly sabRingUsedBytes: number;
  readonly queuedCount: number;
  readonly activeCount: number;
  readonly maxQueueDepth: number;
  readonly completedTasks: number;
  readonly failedTasks: number;
  readonly cancelledTasks: number;
  readonly backpressureEvents: number;
  readonly zeroCopyBytesTransferred: number;
  readonly sabRingWrites: number;
  readonly chunkedFallbackSlices: number;
  readonly slots: readonly WorkerSlotSnapshot[];
}

export interface ZeroCopyTaskRequest<TPayload, TResult> {
  readonly payload: TPayload;
  readonly priority?: WorkerPoolTaskPriority;
  readonly transferables?: readonly Transferable[];
  /** payload에는 메타데이터만 담는다. 바이너리 소유권은 전송 시 워커로 넘어간다. */
  readonly binaryBytes?: WorkerBinarySource;
  readonly signal?: AbortSignal;
  /** Worker 미지원·메인 스레드 청크 폴백 또는 로컬 실행기용 순수 함수 */
  readonly fallbackExecute: (payload: TPayload, signal: AbortSignal, binaryBytes?: Uint8Array) => Promise<TResult> | TResult;
}

export interface ZeroCopyWorkerPoolOptions {
  readonly maxWorkers?: number;
  readonly hardwareConcurrency?: number;
  readonly reserveMainThreadCores?: number;
  readonly maxQueueDepth?: number;
  readonly backpressureMode?: WorkerPoolBackpressureMode;
  readonly sabRingCapacityBytes?: number;
  readonly crossOriginIsolatedOverride?: boolean;
  readonly forceMainThreadFallback?: boolean;
  readonly chunkYieldBudgetMs?: number;
  readonly workerFactory?: (slotIndex: number) => ZeroCopyPoolWorkerLike;
  readonly nowMs?: () => number;
}

const PRIORITY_RANK: Readonly<Record<WorkerPoolTaskPriority, number>> = Object.freeze({
  high: 0,
  normal: 1,
  low: 2,
});

function defaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

interface InternalSlot {
  readonly slotIndex: number;
  readonly ring: SabByteRingBuffer | null;
  worker: ZeroCopyPoolWorkerLike | null;
  activeTask: InternalTask<unknown, unknown> | null;
  pendingCount: number;
  ewmaLatencyMs: number;
  completedCount: number;
  failedCount: number;
}

interface InternalTask<TPayload, TResult> {
  readonly taskId: number;
  readonly priorityRank: number;
  readonly enqueueSeq: number;
  readonly request: ZeroCopyTaskRequest<TPayload, TResult>;
  readonly assignedSlotIndex: number;
  readonly enqueuedAtMs: number;
  startedAtMs: number;
  sabReservedBytes: number;
  settled: boolean;
  readonly resolve: (value: TResult) => void;
  readonly reject: (reason: Error) => void;
}

export class ZeroCopyWorkerPool {
  readonly workerCount: number;
  readonly transportMode: ZeroCopyTransportMode;
  readonly crossOriginIsolated: boolean;
  readonly maxQueueDepth: number;
  readonly backpressureMode: WorkerPoolBackpressureMode;

  private readonly nowMs: () => number;
  private readonly chunkYieldBudgetMs: number;
  private readonly workerFactory: ((slotIndex: number) => ZeroCopyPoolWorkerLike) | null;
  private readonly slots: InternalSlot[] = [];
  private readonly queue: InternalTask<unknown, unknown>[] = [];
  private readonly waitRoom: Array<() => void> = [];

  private nextTaskId = 1;
  private enqueueSeq = 0;
  private inlineActiveCount = 0;
  private completedTasks = 0;
  private failedTasks = 0;
  private cancelledTasks = 0;
  private backpressureEvents = 0;
  private zeroCopyBytesTransferred = 0;
  private sabRingWrites = 0;
  private chunkedFallbackSlices = 0;
  private disposed = false;

  constructor(options: ZeroCopyWorkerPoolOptions = {}) {
    this.nowMs = options.nowMs ?? defaultNowMs;
    this.chunkYieldBudgetMs = Math.max(1, options.chunkYieldBudgetMs ?? 8);
    this.maxQueueDepth = Math.max(1, Math.floor(options.maxQueueDepth ?? 64));
    this.backpressureMode = options.backpressureMode ?? "reject";

    this.workerCount = resolveOptimalWorkerPoolSize({
      hardwareConcurrency: options.hardwareConcurrency,
      maxWorkers: options.maxWorkers,
      reserveMainThreadCores: options.reserveMainThreadCores,
    });

    const g = globalThis as typeof globalThis & { readonly crossOriginIsolated?: boolean };
    this.crossOriginIsolated =
      typeof options.crossOriginIsolatedOverride === "boolean"
        ? options.crossOriginIsolatedOverride
        : g.crossOriginIsolated === true;

    const hasWorkerApi =
      !options.forceMainThreadFallback
      && typeof options.workerFactory === "function";
    const capacity = options.sabRingCapacityBytes ?? 256 * 1024;
    const ring = hasWorkerApi ? createWorkerRing(capacity, this.crossOriginIsolated) : null;
    this.transportMode = !hasWorkerApi ? "main-thread-chunked"
      : ring ? "shared-array-buffer-ring" : "transferable-array-buffer";
    this.workerFactory = hasWorkerApi ? (options.workerFactory ?? null) : null;

    for (let i = 0; i < this.workerCount; i += 1) {
      this.slots.push({
        slotIndex: i,
        ring: !ring || i === 0 ? ring : createWorkerRing(capacity, this.crossOriginIsolated),
        worker: null,
        activeTask: null,
        pendingCount: 0,
        ewmaLatencyMs: 4,
        completedCount: 0,
        failedCount: 0,
      });
    }
  }

  /**
   * 큐 깊이와 최근 지연(EWMA)을 가중 결합해 최소 부하 워커 슬롯을 선택한다.
   */
  selectLeastLoadedSlot(): InternalSlot {
    let best = this.slots[0]!;
    let bestScore = this.computeSlotScore(best);
    for (let i = 1; i < this.slots.length; i += 1) {
      const candidate = this.slots[i]!;
      const score = this.computeSlotScore(candidate);
      if (
        score < bestScore
        || (Math.abs(score - bestScore) < 1e-6 && candidate.pendingCount < best.pendingCount)
      ) {
        best = candidate;
        bestScore = score;
      }
    }
    return best;
  }

  private computeSlotScore(slot: InternalSlot): number {
    const activeWeight = slot.activeTask ? 1 : 0;
    const depth = slot.pendingCount + activeWeight;
    return depth * Math.max(1, slot.ewmaLatencyMs) + (slot.activeTask ? slot.ewmaLatencyMs * 0.25 : 0);
  }

  async submit<TPayload, TResult>(request: ZeroCopyTaskRequest<TPayload, TResult>): Promise<TResult> {
    if (this.disposed) {
      throw new Error("워커 풀이 이미 해제됐어요.");
    }
    if (request.signal?.aborted) {
      this.cancelledTasks += 1;
      throw new WorkerPoolAbortedError();
    }

    while (this.queue.length >= this.maxQueueDepth) {
      this.backpressureEvents += 1;
      if (this.backpressureMode === "reject") {
        throw new WorkerPoolBackpressureError(this.queue.length, this.maxQueueDepth);
      }
      if (this.backpressureMode === "drop-lowest") {
        const incomingRank = PRIORITY_RANK[request.priority ?? "normal"];
        let dropIdx = -1;
        for (let i = this.queue.length - 1; i >= 0; i -= 1) {
          if (this.queue[i]!.priorityRank > incomingRank) {
            dropIdx = i;
            break;
          }
        }
        if (dropIdx < 0) {
          throw new WorkerPoolBackpressureError(this.queue.length, this.maxQueueDepth);
        }
        const [dropped] = this.queue.splice(dropIdx, 1);
        if (dropped) {
          this.decrementPendingSlot(dropped.assignedSlotIndex);
          dropped.settled = true;
          this.cancelledTasks += 1;
          dropped.reject(new WorkerPoolBackpressureError(this.queue.length, this.maxQueueDepth));
        }
      } else {
        await this.waitForQueueHeadroom(request.signal);
        if (this.disposed || request.signal?.aborted) {
          this.wakeWaiter();
          throw new WorkerPoolAbortedError();
        }
      }
    }

    const chosenSlot = this.selectLeastLoadedSlot();
    chosenSlot.pendingCount += 1;

    return new Promise<TResult>((resolve, reject) => {
      this.enqueueSeq += 1;
      const onAbort = () => this.cancelQueuedOrActiveTask(task as InternalTask<unknown, unknown>);
      const task: InternalTask<TPayload, TResult> = {
        taskId: this.nextTaskId++,
        priorityRank: PRIORITY_RANK[request.priority ?? "normal"],
        enqueueSeq: this.enqueueSeq,
        request,
        assignedSlotIndex: chosenSlot.slotIndex,
        enqueuedAtMs: this.nowMs(),
        startedAtMs: 0,
        sabReservedBytes: 0,
        settled: false,
        resolve(value) {
          request.signal?.removeEventListener("abort", onAbort);
          resolve(value);
        },
        reject(error) {
          request.signal?.removeEventListener("abort", onAbort);
          reject(error);
        },
      };
      request.signal?.addEventListener("abort", onAbort, { once: true });

      this.queue.push(task as InternalTask<unknown, unknown>);
      this.pump();
    });
  }

  /**
   * 대량 배열 데이터를 청크 단위로 병렬 처리하고, 메인 스레드 폴백 시에도 프레임 히치 없이 분할 실행한다.
   */
  async mapChunks<TItem, TOut>(
    items: readonly TItem[],
    chunkSize: number,
    runner: (chunk: readonly TItem[], chunkIndex: number) => Promise<TOut> | TOut,
    options: { readonly priority?: WorkerPoolTaskPriority; readonly signal?: AbortSignal } = {},
  ): Promise<TOut[]> {
    const safeChunk = Math.max(1, Math.floor(chunkSize));
    const chunks: TItem[][] = [];
    for (let i = 0; i < items.length; i += safeChunk) {
      chunks.push(items.slice(i, i + safeChunk));
    }
    return Promise.all(
      chunks.map((chunk, chunkIndex) =>
        this.submit<readonly TItem[], TOut>({
          payload: chunk,
          priority: options.priority,
          signal: options.signal,
          fallbackExecute: (slice) => runner(slice, chunkIndex),
        }),
      ),
    );
  }

  getTelemetry(): ZeroCopyWorkerPoolTelemetry {
    const activeWorkers = this.slots.filter((slot) => slot.activeTask !== null).length;

    return Object.freeze({
      workerCount: this.workerCount,
      transportMode: this.transportMode,
      crossOriginIsolated: this.crossOriginIsolated,
      sabRingCapacityBytes: this.slots.reduce((sum, slot) => sum + (slot.ring?.capacityBytes ?? 0), 0),
      sabRingUsedBytes: this.slots.reduce((sum, slot) => sum + (slot.ring?.usedBytes() ?? 0), 0),
      queuedCount: this.queue.length,
      activeCount: activeWorkers,
      maxQueueDepth: this.maxQueueDepth,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      cancelledTasks: this.cancelledTasks,
      backpressureEvents: this.backpressureEvents,
      zeroCopyBytesTransferred: this.zeroCopyBytesTransferred,
      sabRingWrites: this.sabRingWrites,
      chunkedFallbackSlices: this.chunkedFallbackSlices,
      slots: Object.freeze(
        this.slots.map((slot) =>
          Object.freeze({
            slotIndex: slot.slotIndex,
            queueDepth: slot.pendingCount + (slot.activeTask ? 1 : 0),
            active: slot.activeTask !== null,
            ewmaLatencyMs: Number(slot.ewmaLatencyMs.toFixed(2)),
            completedCount: slot.completedCount,
            failedCount: slot.failedCount,
            loadScore: Number(this.computeSlotScore(slot).toFixed(2)),
          }),
        ),
      ),
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const task of this.queue.splice(0, this.queue.length)) {
      if (!task.settled) {
        task.settled = true;
        task.reject(new WorkerPoolAbortedError("워커 풀이 종료돼 대기 작업을 취소했어요."));
      }
    }
    for (const slot of this.slots) {
      if (slot.activeTask && !slot.activeTask.settled) {
        slot.activeTask.settled = true;
        slot.activeTask.reject(new WorkerPoolAbortedError("워커 풀이 종료돼 실행 작업을 취소했어요."));
        slot.activeTask = null;
      }
      if (slot.worker) {
        slot.worker.onmessage = null;
        slot.worker.onerror = null;
        slot.worker.terminate();
        slot.worker = null;
      }
      slot.ring?.release(slot.ring.usedBytes());
      slot.activeTask = null;
      slot.pendingCount = 0;
    }
    while (this.waitRoom.length > 0) {
      this.waitRoom.shift()?.();
    }
  }

  private waitForQueueHeadroom(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new WorkerPoolAbortedError());
    }
    return new Promise<void>((resolve, reject) => {
      const wake = () => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        const idx = this.waitRoom.indexOf(wake);
        if (idx >= 0) this.waitRoom.splice(idx, 1);
        this.cancelledTasks += 1;
        reject(new WorkerPoolAbortedError());
      };
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      this.waitRoom.push(wake);
    });
  }

  private wakeWaiter(): void {
    if (this.queue.length < this.maxQueueDepth && this.waitRoom.length > 0) {
      this.waitRoom.shift()?.();
    }
  }

  private decrementPendingSlot(slotIndex: number): void {
    const slot = this.slots[slotIndex];
    if (slot && slot.pendingCount > 0) {
      slot.pendingCount -= 1;
    }
  }

  private cancelQueuedOrActiveTask(task: InternalTask<unknown, unknown>): void {
    if (task.settled) return;
    const idx = this.queue.indexOf(task);
    if (idx >= 0) {
      this.queue.splice(idx, 1);
      this.decrementPendingSlot(task.assignedSlotIndex);
      task.settled = true;
      this.cancelledTasks += 1;
      task.reject(new WorkerPoolAbortedError());
      this.wakeWaiter();
      return;
    }
    task.settled = true;
    this.cancelledTasks += 1;
    task.reject(new WorkerPoolAbortedError());
  }

  private ensureWorker(slot: InternalSlot): ZeroCopyPoolWorkerLike | null {
    if (slot.worker) return slot.worker;
    if (!this.workerFactory) return null;
    const worker = this.workerFactory(slot.slotIndex);
    worker.onmessage = (event) => {
      const active = slot.activeTask;
      if (!active) return;
      const msg = event.data as Partial<ZeroCopyPoolInboundMessage<unknown>> | null;
      if (!msg || msg.taskId !== active.taskId || (msg.kind !== "task-result" && msg.kind !== "task-error")) return;
      this.completeSlotTask(
        slot,
        active,
        msg.kind === "task-result",
        msg.result,
        msg.kind === "task-error" ? new Error(msg.error ?? "Worker execution failed") : undefined,
      );
    };
    worker.onerror = (event) => {
      if (worker !== slot.worker) return;
      const active = slot.activeTask;
      if (slot.worker) {
        slot.worker.onmessage = null;
        slot.worker.onerror = null;
        slot.worker.terminate();
        slot.worker = null;
      }
      if (active) {
        this.completeSlotTask(
          slot,
          active,
          false,
          undefined,
          new Error(event.message ?? "Worker slot error"),
        );
      }
    };
    slot.worker = worker;
    return worker;
  }

  private updateSlotLatency(slot: InternalSlot, durationMs: number): void {
    const safe = Math.max(0.1, durationMs);
    slot.ewmaLatencyMs = slot.completedCount + slot.failedCount === 0
      ? safe
      : slot.ewmaLatencyMs * 0.65 + safe * 0.35;
  }

  private completeSlotTask(
    slot: InternalSlot,
    task: InternalTask<unknown, unknown>,
    ok: boolean,
    result: unknown,
    error?: Error,
  ): void {
    if (task.sabReservedBytes > 0) {
      slot.ring?.release(task.sabReservedBytes);
      task.sabReservedBytes = 0;
    }
    const elapsed = Math.max(0, this.nowMs() - task.startedAtMs);
    this.updateSlotLatency(slot, elapsed);
    slot.activeTask = null;

    if (!task.settled) {
      task.settled = true;
      if (ok) {
        slot.completedCount += 1;
        this.completedTasks += 1;
        task.resolve(result);
      } else {
        slot.failedCount += 1;
        this.failedTasks += 1;
        task.reject(error ?? new Error("Task failed"));
      }
    }
    this.pump();
    this.wakeWaiter();
  }

  private pump(): void {
    if (this.disposed || this.queue.length === 0) return;

    this.queue.sort((a, b) => a.priorityRank - b.priorityRank || a.enqueueSeq - b.enqueueSeq);

    if (this.transportMode !== "main-thread-chunked" && this.workerFactory) {
      // 비어 있는 슬롯에 우선 배정된 작업 또는 공용 큐의 작업을 즉시 전달
      for (const slot of this.slots) {
        if (slot.activeTask !== null) continue;
        const preferredIdx = this.queue.findIndex((t) => t.assignedSlotIndex === slot.slotIndex);
        const taskIdx = preferredIdx >= 0 ? preferredIdx : 0;
        const nextTask = this.queue.splice(taskIdx, 1)[0];
        if (!nextTask) break;

        this.decrementPendingSlot(nextTask.assignedSlotIndex);
        this.dispatchToWorkerSlot(slot, nextTask);
      }
      return;
    }

    // 메인 스레드 청크 분할 폴백
    while (this.inlineActiveCount < this.workerCount && this.queue.length > 0) {
      const slot = this.slots.find((candidate) => !candidate.activeTask);
      if (!slot) break;
      const nextTask = this.queue.shift();
      if (!nextTask) break;
      this.decrementPendingSlot(nextTask.assignedSlotIndex);
      this.dispatchInlineChunked(nextTask, slot);
    }
  }

  private dispatchToWorkerSlot(slot: InternalSlot, task: InternalTask<unknown, unknown>): void {
    if (task.settled || task.request.signal?.aborted) {
      if (!task.settled) {
        task.settled = true;
        this.cancelledTasks += 1;
        task.reject(new WorkerPoolAbortedError());
      }
      this.wakeWaiter();
      return;
    }

    let worker: ZeroCopyPoolWorkerLike | null;
    try {
      worker = this.ensureWorker(slot);
    } catch {
      worker = null;
    }
    if (!worker) {
      this.dispatchInlineChunked(task, slot);
      return;
    }

    slot.activeTask = task;
    task.startedAtMs = this.nowMs();

    try {
      const source = task.request.binaryBytes;
      const packet = source ? prepareWorkerBinary(source, slot.ring) : undefined;
      const shared = packet?.sabHeader !== undefined;
      task.sabReservedBytes = packet?.sabHeader?.byteLength ?? 0;
      const transfers = collectUniqueTransferableBuffers(task.request.payload, task.request.transferables);
      const buffer = packet?.binaryBytes.buffer;
      if (buffer instanceof ArrayBuffer && !transfers.includes(buffer)) transfers.push(buffer);
      const byteCount = measureTransferablesByteLength(transfers) + task.sabReservedBytes;
      const msg: ZeroCopyPoolOutboundMessage<unknown> = {
        kind: "run-task",
        taskId: task.taskId,
        slotIndex: slot.slotIndex,
        transportMode: shared ? "shared-array-buffer-ring" : "transferable-array-buffer",
        payload: task.request.payload,
        ...packet,
      };
      worker.postMessage(msg, transfers);
      this.zeroCopyBytesTransferred += byteCount;
      if (shared) this.sabRingWrites += 1;
    } catch (error) {
      this.completeSlotTask(
        slot,
        task,
        false,
        undefined,
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  private dispatchInlineChunked(task: InternalTask<unknown, unknown>, slot: InternalSlot): void {
    slot.activeTask = task;
    this.inlineActiveCount += 1;
    task.startedAtMs = this.nowMs();
    const abortController = new AbortController();
    const signal = task.request.signal ?? abortController.signal;

    const scheduleSlice = (): void => {
      this.chunkedFallbackSlices += 1;
      const run = () => {
        if (task.settled || signal.aborted) {
          slot.activeTask = null;
          this.inlineActiveCount = Math.max(0, this.inlineActiveCount - 1);
          if (!task.settled) {
            task.settled = true;
            this.cancelledTasks += 1;
            task.reject(new WorkerPoolAbortedError());
          }
          this.wakeWaiter();
          this.pump();
          return;
        }
        Promise.resolve()
          .then(() => {
            const source = task.request.binaryBytes;
            const bytes = source ? prepareWorkerBinary(source, null).binaryBytes : undefined;
            return task.request.fallbackExecute(task.request.payload, signal, bytes);
          })
          .then((result) => {
            slot.activeTask = null;
            this.inlineActiveCount = Math.max(0, this.inlineActiveCount - 1);
            const elapsed = Math.max(0, this.nowMs() - task.startedAtMs);
            this.updateSlotLatency(slot, elapsed);
            if (!task.settled) {
              task.settled = true;
              slot.completedCount += 1;
              this.completedTasks += 1;
              task.resolve(result);
            }
          })
          .catch((error: unknown) => {
            slot.activeTask = null;
            this.inlineActiveCount = Math.max(0, this.inlineActiveCount - 1);
            const elapsed = Math.max(0, this.nowMs() - task.startedAtMs);
            this.updateSlotLatency(slot, elapsed);
            if (!task.settled) {
              task.settled = true;
              slot.failedCount += 1;
              this.failedTasks += 1;
              task.reject(error instanceof Error ? error : new Error(String(error)));
            }
          })
          .finally(() => {
            this.pump();
            this.wakeWaiter();
          });
      };

      if (this.chunkYieldBudgetMs > 0) {
        globalThis.setTimeout(run, 0);
      } else {
        queueMicrotask(run);
      }
    };

    scheduleSlice();
  }
}

let sharedWorkerPoolInstance: ZeroCopyWorkerPool | null = null;

/**
 * 2D 이미지 분석·배치 연산에 재사용하는 공유 Zero-Copy 워커 풀 인스턴스를 반환한다.
 */
export function getSharedZeroCopyWorkerPool(): ZeroCopyWorkerPool {
  if (!sharedWorkerPoolInstance) {
    sharedWorkerPoolInstance = new ZeroCopyWorkerPool();
  }
  return sharedWorkerPoolInstance;
}
