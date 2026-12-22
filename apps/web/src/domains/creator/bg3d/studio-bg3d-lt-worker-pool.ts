/**
 * 유휴 TTL 기반 상주 LT Dedicated Worker 풀.
 *
 * - `keepAlive` 워커와 워밍업된 WASM64 선형 메모리 아레나를 멀티샷 배치에서 재사용한다.
 * - `AbortSignal` 취소·타임아웃·프로토콜 위반·런타임 오류 시 오염 워커를 즉시 `terminate()`한다(fail-closed).
 */

import type { StudioBg3dLtRasterInput, StudioBg3dLtRenderResult, StudioBg3dLtRenderSettings } from "./studio-bg3d-lt-render";
import {
  StudioBg3dLtRenderWorkerError,
  createStudioBg3dLtRenderModuleWorker,
  parseStudioBg3dLtWorkerResponse,
  prepareStudioBg3dLtWorkerRequest,
  readStudioBg3dLtWorkerRequestId,
  renderStudioBg3dLtLayersInWorker,
  resolveStudioBg3dLtWorkerTimeoutMs,
  type StudioBg3dLtRenderWorkerErrorCode,
  type StudioBg3dLtRenderWorkerFactory,
  type StudioBg3dLtRenderWorkerLike,
  type StudioBg3dLtRenderWorkerOptions,
} from "./studio-bg3d-lt-render-worker-client";
import {
  isStudioBg3dLtRenderWorkerResponse,
  studioBg3dLtRenderWorkerRequestTransfers,
  type StudioBg3dLtRenderWorkerRequest,
} from "./studio-bg3d-lt-render-worker-protocol";

export const STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT = 4;
export const STUDIO_BG3D_LT_WORKER_POOL_DEFAULT_IDLE_TTL_MS = 45_000;

interface WorkerMessageEventLike { readonly data: unknown }
interface WorkerErrorEventLike { preventDefault?(): void }

export interface StudioBg3dLtWorkerPoolOptions {
  readonly maxWorkers?: number;
  readonly idleTtlMs?: number;
  readonly defaultTimeoutMs?: number;
  readonly workerFactory?: StudioBg3dLtRenderWorkerFactory;
}

export interface StudioBg3dLtWorkerPoolStats {
  readonly maxWorkers: number;
  readonly activeWorkers: number;
  readonly idleWorkers: number;
  readonly queuedTasks: number;
  readonly disposed: boolean;
}

export interface StudioBg3dLtWorkerPool {
  render(
    input: StudioBg3dLtRasterInput,
    settings: StudioBg3dLtRenderSettings,
    options?: Omit<StudioBg3dLtRenderWorkerOptions, "workerFactory">,
  ): Promise<StudioBg3dLtRenderResult>;
  getStats(): StudioBg3dLtWorkerPoolStats;
  dispose(): void;
}

interface IdleSlot {
  readonly worker: StudioBg3dLtRenderWorkerLike;
  readonly onIdleError: (event: WorkerErrorEventLike) => void;
  readonly onIdleMessage: (event: WorkerMessageEventLike) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface QueuedTask {
  readonly request: StudioBg3dLtRenderWorkerRequest;
  readonly signal: AbortSignal | undefined;
  readonly timeoutMs: number;
  readonly resolve: (result: StudioBg3dLtRenderResult) => void;
  readonly reject: (error: StudioBg3dLtRenderWorkerError) => void;
  onQueueAbort: (() => void) | null;
}

const safely = (callback: () => void): void => { try { callback(); } catch { /* 모의/호스트 워커 정리 예외 무시 */ } };

export function resolveDefaultStudioBg3dLtPoolMaxWorkers(): number {
  const cores = typeof navigator === "object" && navigator !== null ? navigator.hardwareConcurrency : 2;
  return typeof cores === "number" && Number.isFinite(cores) && cores >= 1
    ? Math.max(2, Math.min(STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT, Math.floor(cores)))
    : 2;
}

const clampPoolInt = (value: number | undefined, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;

/** 유휴 TTL 정리와 오염 워커 즉시 폐기를 보장하는 LT 워커 풀을 생성한다. */
export function createStudioBg3dLtWorkerPool(options: StudioBg3dLtWorkerPoolOptions = {}): StudioBg3dLtWorkerPool {
  const maxWorkers = clampPoolInt(options.maxWorkers, resolveDefaultStudioBg3dLtPoolMaxWorkers(), 1, STUDIO_BG3D_LT_WORKER_POOL_MAX_LIMIT);
  const idleTtlMs = clampPoolInt(options.idleTtlMs, STUDIO_BG3D_LT_WORKER_POOL_DEFAULT_IDLE_TTL_MS, 10, 600_000);
  const defaultTimeoutMs = options.defaultTimeoutMs;
  const workerFactory = options.workerFactory ?? createStudioBg3dLtRenderModuleWorker;

  const idleSlots: IdleSlot[] = [];
  const activeAborters = new Set<() => void>();
  const queue: QueuedTask[] = [];
  let disposed = false;

  const detachIdle = (slot: IdleSlot): void => {
    if (slot.timer !== null) { clearTimeout(slot.timer); slot.timer = null; }
    safely(() => slot.worker.removeEventListener("message", slot.onIdleMessage));
    safely(() => slot.worker.removeEventListener("error", slot.onIdleError));
    safely(() => slot.worker.removeEventListener("messageerror", slot.onIdleError));
  };

  const evictIdle = (slot: IdleSlot): void => {
    const idx = idleSlots.indexOf(slot);
    if (idx !== -1) idleSlots.splice(idx, 1);
    detachIdle(slot);
    safely(() => slot.worker.terminate());
  };

  const parkIdle = (worker: StudioBg3dLtRenderWorkerLike): void => {
    if (disposed || idleSlots.length + activeAborters.size >= maxWorkers) {
      safely(() => worker.terminate());
      return;
    }
    const slot: IdleSlot = {
      worker,
      onIdleMessage: () => evictIdle(slot),
      onIdleError: (event) => { event.preventDefault?.(); evictIdle(slot); },
      timer: null,
    };
    try {
      worker.addEventListener("message", slot.onIdleMessage);
      worker.addEventListener("error", slot.onIdleError);
      worker.addEventListener("messageerror", slot.onIdleError);
    } catch {
      detachIdle(slot);
      safely(() => worker.terminate());
      return;
    }
    slot.timer = setTimeout(() => evictIdle(slot), idleTtlMs);
    idleSlots.push(slot);
  };

  const takeIdle = (): StudioBg3dLtRenderWorkerLike | null => {
    const slot = idleSlots.pop();
    if (!slot) return null;
    detachIdle(slot);
    return slot.worker;
  };

  const dequeueValidTask = (): QueuedTask | null => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) return null;
      if (next.onQueueAbort) {
        next.signal?.removeEventListener("abort", next.onQueueAbort);
        next.onQueueAbort = null;
      }
      if (next.signal?.aborted) {
        next.reject(new StudioBg3dLtRenderWorkerError("aborted"));
        continue;
      }
      return next;
    }
    return null;
  };

  const createFreshWorker = (): StudioBg3dLtRenderWorkerLike | null => {
    try { return workerFactory(); } catch { return null; }
  };

  const drainQueue = (): void => {
    while (!disposed && queue.length > 0) {
      const reused = takeIdle();
      if (reused) {
        const next = dequeueValidTask();
        if (!next) { parkIdle(reused); return; }
        runOnWorker(reused, next);
        continue;
      }
      if (activeAborters.size >= maxWorkers) return;
      const next = dequeueValidTask();
      if (!next) return;
      const worker = createFreshWorker();
      if (!worker) { next.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable")); continue; }
      runOnWorker(worker, next);
    }
  };

  function runOnWorker(worker: StudioBg3dLtRenderWorkerLike, task: QueuedTask): void {
    let settled = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    const abortForDispose = (): void => fail("aborted");
    activeAborters.add(abortForDispose);

    const detachActive = (): void => {
      if (timeoutTimer !== null) { clearTimeout(timeoutTimer); timeoutTimer = null; }
      task.signal?.removeEventListener("abort", handleAbort);
      safely(() => worker.removeEventListener("message", handleMessage));
      safely(() => worker.removeEventListener("error", handleWorkerFailure));
      safely(() => worker.removeEventListener("messageerror", handleWorkerFailure));
      activeAborters.delete(abortForDispose);
    };

    const fail = (code: StudioBg3dLtRenderWorkerErrorCode): void => {
      if (settled) return;
      settled = true;
      detachActive();
      safely(() => worker.terminate());
      task.reject(new StudioBg3dLtRenderWorkerError(code));
      drainQueue();
    };

    const handleAbort = (): void => fail("aborted");
    const handleWorkerFailure = (event: WorkerErrorEventLike): void => { event.preventDefault?.(); fail("worker-failed"); };
    const handleMessage = (event: WorkerMessageEventLike): void => {
      const responseId = readStudioBg3dLtWorkerRequestId(event.data);
      if (responseId !== task.request.requestId || !isStudioBg3dLtRenderWorkerResponse(event.data)) { fail("protocol"); return; }
      if (event.data.kind === "error") { fail(event.data.code); return; }
      const result = parseStudioBg3dLtWorkerResponse(event.data, task.request);
      if (!result) { fail("protocol"); return; }
      if (settled) return;
      settled = true;
      detachActive();
      const next = disposed ? null : dequeueValidTask();
      if (next) runOnWorker(worker, next);
      else parkIdle(worker);
      task.resolve(result);
    };

    task.signal?.addEventListener("abort", handleAbort, { once: true });
    if (task.signal?.aborted) { fail("aborted"); return; }
    try {
      worker.addEventListener("message", handleMessage);
      worker.addEventListener("error", handleWorkerFailure);
      worker.addEventListener("messageerror", handleWorkerFailure);
      timeoutTimer = setTimeout(() => fail("timeout"), task.timeoutMs);
      worker.postMessage(task.request, studioBg3dLtRenderWorkerRequestTransfers(task.request));
    } catch {
      fail("worker-failed");
    }
  }

  return {
    render(input, settings, renderOptions = {}) {
      if (disposed) return Promise.reject(new StudioBg3dLtRenderWorkerError("worker-unavailable"));
      if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      const request = prepareStudioBg3dLtWorkerRequest(input, settings, true);
      if (!request) return Promise.reject(new StudioBg3dLtRenderWorkerError("invalid-request"));
      if (renderOptions.signal?.aborted) return Promise.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      const timeoutMs = resolveStudioBg3dLtWorkerTimeoutMs(renderOptions.timeoutMs ?? defaultTimeoutMs);
      return new Promise<StudioBg3dLtRenderResult>((resolve, reject) => {
        const task: QueuedTask = { request, signal: renderOptions.signal, timeoutMs, resolve, reject, onQueueAbort: null };
        const reused = takeIdle();
        if (reused) { runOnWorker(reused, task); return; }
        if (activeAborters.size < maxWorkers) {
          const worker = createFreshWorker();
          if (!worker) { reject(new StudioBg3dLtRenderWorkerError("worker-unavailable")); return; }
          runOnWorker(worker, task);
          return;
        }
        if (task.signal) {
          const onQueueAbort = (): void => {
            const idx = queue.indexOf(task);
            if (idx !== -1) queue.splice(idx, 1);
            task.onQueueAbort = null;
            reject(new StudioBg3dLtRenderWorkerError("aborted"));
          };
          task.onQueueAbort = onQueueAbort;
          task.signal.addEventListener("abort", onQueueAbort, { once: true });
        }
        queue.push(task);
      });
    },
    getStats() {
      return Object.freeze({
        maxWorkers, activeWorkers: activeAborters.size, idleWorkers: idleSlots.length, queuedTasks: queue.length, disposed,
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      while (queue.length > 0) {
        const task = queue.shift();
        if (!task) break;
        if (task.onQueueAbort) { task.signal?.removeEventListener("abort", task.onQueueAbort); task.onQueueAbort = null; }
        task.reject(new StudioBg3dLtRenderWorkerError("aborted"));
      }
      for (const slot of Array.from(idleSlots)) evictIdle(slot);
      for (const abortActive of Array.from(activeAborters)) abortActive();
    },
  };
}

let sharedPool: StudioBg3dLtWorkerPool | null = null;

/** 공유 유휴 TTL 워커 풀에서 LT 레이어를 렌더링한다(사용자 정의 `workerFactory` 지정 시 단발 워커로 위임). */
export function renderStudioBg3dLtLayersPooled(
  input: StudioBg3dLtRasterInput,
  settings: StudioBg3dLtRenderSettings,
  options: StudioBg3dLtRenderWorkerOptions = {},
): Promise<StudioBg3dLtRenderResult> {
  if (options.workerFactory) return renderStudioBg3dLtLayersInWorker(input, settings, options);
  sharedPool ??= createStudioBg3dLtWorkerPool();
  return sharedPool.render(input, settings, options);
}

/** 공유 LT 워커 풀의 유휴·실행 워커와 타이머를 모두 종료한다. */
export function disposeStudioBg3dLtWorkerPool(): void {
  sharedPool?.dispose();
  sharedPool = null;
}
