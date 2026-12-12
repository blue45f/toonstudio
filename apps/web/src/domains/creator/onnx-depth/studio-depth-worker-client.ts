/**
 * 깊이 추정 워커 클라이언트(REA 9회차). 자동 명암 패널이 [형태 읽기]를 누를 때 동적 import로 불러온다.
 *
 * - 한 번에 하나만 돈다. 돌고 있는 동안 들어온 요청은 busy로 거절한다(패널이 한 번에 하나만 보낸다).
 * - 진짜 취소는 worker.terminate()뿐이다(ORT 웹은 실행 중 취소가 없다). 취소하면 AbortError로 끝나고, 다음 요청은
 *   워커를 새로 만든다(모델은 HTTP 캐시에서 받고 세션은 다시 만든다).
 * - 시간 제한: 워커 준비(모듈 평가) 15초, 세션+추론 120초(메모리가 적은 기기 180초). 내려받기는 시간 대신 멈춤으로
 *   본다: 소식이 45초 동안 없으면 끊는다(워커 안 로더는 30초 무응답이면 modelLoad로 끝낸다).
 * - 오류·취소·시간 초과면 워커를 끝낸다(WASM 힙을 돌려받는다). 마지막 결과 60초 뒤와 패널이 닫힐 때도 끝낸다.
 * - 워커를 만들 수 없으면 worker 오류다. 메인 스레드에서 대신 돌리지 않는다(화면 멈춤·힙 증가).
 */
import {
  isStudioDepthWorkerResponse,
  STUDIO_DEPTH_WORKER_PROTOCOL_VERSION,
  StudioDepthError,
  studioDepthRunTransfers,
  type StudioDepthWorkerResponse,
  type StudioDepthWorkerRunMessage,
  type StudioDepthWorkerStage,
  type StudioDepthWorkerTimings,
} from "./studio-depth-worker-protocol";

import type { StudioDepthInputSize } from "./studio-onnx-depth-anything";

export interface StudioDepthWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: { readonly message?: string; preventDefault?(): void }) => void) | null;
  onmessageerror?: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: StudioDepthWorkerRunMessage, transfer: Transferable[]): void;
  terminate(): void;
}

export type StudioDepthWorkerFactory = () => StudioDepthWorkerLike;

export interface StudioDepthProgress {
  readonly stage: StudioDepthWorkerStage;
  /** 내려받기 진행률 0..1(내려받기 단계에서 전체 크기를 알 때만). */
  readonly fraction?: number;
}

export interface StudioDepthEstimateRequest {
  readonly rgba: Uint8ClampedArray;
  readonly size: StudioDepthInputSize;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: StudioDepthProgress) => void;
  /** 메모리가 적은 기기면 세션+추론 제한이 180초다. */
  readonly constrained?: boolean;
  /** 채색처럼 한 번만 쓰는 호출은 기존 세션을 비우고 끝난 뒤 워커를 바로 닫는다. */
  readonly releaseAfter?: boolean;
}

export interface StudioDepthEstimate {
  readonly depth: Float32Array;
  readonly size: StudioDepthInputSize;
  /** 요청부터 결과까지(밀리초). */
  readonly ms: number;
  readonly timings: StudioDepthWorkerTimings;
  readonly threads: number;
}

export interface StudioDepthWorkerClientOptions {
  readonly workerFactory?: StudioDepthWorkerFactory;
  readonly readyTimeoutMs?: number;
  readonly runTimeoutMs?: number;
  readonly constrainedRunTimeoutMs?: number;
  readonly downloadStallMs?: number;
  readonly idleTimeoutMs?: number;
}

interface StudioDepthWorkerTimeouts {
  readonly readyMs: number;
  readonly runMs: number;
  readonly constrainedRunMs: number;
  readonly downloadStallMs: number;
  readonly idleMs: number;
}

export const STUDIO_DEPTH_WORKER_TIMEOUTS: StudioDepthWorkerTimeouts = Object.freeze({
  readyMs: 15_000,
  runMs: 120_000,
  constrainedRunMs: 180_000,
  downloadStallMs: 45_000,
  idleMs: 60_000,
});

/** 기본 워커: 저장소의 다른 워커와 같은 `new URL(…, import.meta.url)` 모듈 워커다. */
export function createStudioDepthModuleWorker(): StudioDepthWorkerLike {
  return new Worker(new URL("./studio-depth.worker.ts", import.meta.url), {
    type: "module",
    name: "toonstudio-depth",
  }) as unknown as StudioDepthWorkerLike;
}

function abortError(): DOMException {
  return new DOMException("깊이 추정을 취소했어요.", "AbortError");
}

export class StudioDepthWorkerClient {
  private readonly factory: StudioDepthWorkerFactory;
  private readonly timeouts: StudioDepthWorkerTimeouts;
  private worker: StudioDepthWorkerLike | null = null;
  private ready = false;
  private busy = false;
  private nextId = 1;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** 지금 기다리는 단계(준비 또는 실행)를 끝내는 함수. 워커를 끝낼 때 그 사유로 끝낸다. */
  private settlePending: ((error: Error) => void) | null = null;

  constructor(options: StudioDepthWorkerClientOptions = {}) {
    this.factory = options.workerFactory ?? createStudioDepthModuleWorker;
    this.timeouts = Object.freeze({
      readyMs: options.readyTimeoutMs ?? STUDIO_DEPTH_WORKER_TIMEOUTS.readyMs,
      runMs: options.runTimeoutMs ?? STUDIO_DEPTH_WORKER_TIMEOUTS.runMs,
      constrainedRunMs: options.constrainedRunTimeoutMs ?? STUDIO_DEPTH_WORKER_TIMEOUTS.constrainedRunMs,
      downloadStallMs: options.downloadStallMs ?? STUDIO_DEPTH_WORKER_TIMEOUTS.downloadStallMs,
      idleMs: options.idleTimeoutMs ?? STUDIO_DEPTH_WORKER_TIMEOUTS.idleMs,
    });
  }

  /** 워커가 살아 있는지(시험·진단용). */
  get alive(): boolean {
    return this.worker !== null;
  }

  /** 워커를 끝낸다. 기다리는 단계가 있으면 reason(기본 AbortError)으로 끝낸다. */
  dispose(reason: Error = abortError()): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const worker = this.worker;
    this.worker = null;
    this.ready = false;
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }
    const settle = this.settlePending;
    this.settlePending = null;
    settle?.(reason);
  }

  /** 깊이를 읽는다. busy·worker·timeout·워커 오류 코드는 StudioDepthError, 취소는 AbortError로 끝난다. */
  async estimate(request: StudioDepthEstimateRequest): Promise<StudioDepthEstimate> {
    if (request.signal?.aborted) throw abortError();
    if (this.busy) throw new StudioDepthError("busy");
    this.busy = true;
    if (request.releaseAfter) this.dispose();
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const started = performance.now();
    const onAbort = () => this.dispose(abortError());
    request.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      if (!this.ready) await this.spawn();
      const result = await this.runOnce(request);
      return { ...result, ms: performance.now() - started };
    } finally {
      request.signal?.removeEventListener("abort", onAbort);
      if (request.releaseAfter) this.dispose();
      this.busy = false;
      if (this.worker) this.idleTimer = setTimeout(() => this.dispose(), this.timeouts.idleMs);
    }
  }

  /** 워커를 만들고 `ready`를 기다린다. */
  private spawn(): Promise<void> {
    let worker: StudioDepthWorkerLike;
    try {
      worker = this.factory();
    } catch {
      return Promise.reject(new StudioDepthError("worker"));
    }
    this.worker = worker;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.dispose(new StudioDepthError("timeout")), this.timeouts.readyMs);
      this.settlePending = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      worker.onmessage = (event) => {
        if (!isStudioDepthWorkerResponse(event.data) || event.data.type !== "ready") return;
        clearTimeout(timer);
        this.settlePending = null;
        this.ready = true;
        resolve();
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        this.dispose(new StudioDepthError("worker"));
      };
    });
  }

  private runOnce(request: StudioDepthEstimateRequest): Promise<Omit<StudioDepthEstimate, "ms">> {
    const worker = this.worker;
    if (!worker) return Promise.reject(new StudioDepthError("worker"));
    const id = this.nextId;
    this.nextId += 1;
    const runLimit = request.constrained ? this.timeouts.constrainedRunMs : this.timeouts.runMs;
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let runClockStarted = false;
      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => this.dispose(new StudioDepthError("timeout")), ms);
      };
      this.settlePending = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      const succeed = (value: Omit<StudioDepthEstimate, "ms">) => {
        clearTimeout(timer);
        this.settlePending = null;
        resolve(value);
      };
      const onResponse = (message: StudioDepthWorkerResponse) => {
        if (message.type === "ready" || message.id !== id) return;
        if (message.type === "error") {
          this.dispose(new StudioDepthError(message.code, message.status));
          return;
        }
        if (message.type === "result") {
          if (message.size === request.size) {
            succeed({ depth: message.depth, size: message.size, timings: message.timings, threads: message.threads });
          } else {
            this.dispose(new StudioDepthError("inference"));
          }
          return;
        }
        if (message.stage === "download") {
          if (!runClockStarted) arm(this.timeouts.downloadStallMs);
          const total = message.total ?? 0;
          const fraction = total > 0 && message.loaded !== undefined ? Math.min(1, message.loaded / total) : undefined;
          request.onProgress?.(fraction === undefined ? { stage: "download" } : { stage: "download", fraction });
          return;
        }
        if (!runClockStarted) {
          runClockStarted = true;
          arm(runLimit);
        }
        request.onProgress?.({ stage: message.stage });
      };
      worker.onmessage = (event) => {
        if (isStudioDepthWorkerResponse(event.data)) onResponse(event.data);
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        this.dispose(new StudioDepthError("worker"));
      };
      worker.onmessageerror = () => this.dispose(new StudioDepthError("worker"));
      // 첫 소식(내려받기 진행률 또는 세션 단계)이 올 때까지도 멈춤 시간으로 본다.
      arm(this.timeouts.downloadStallMs);
      const message: StudioDepthWorkerRunMessage = {
        type: "run",
        protocol: STUDIO_DEPTH_WORKER_PROTOCOL_VERSION,
        id,
        size: request.size,
        rgba: request.rgba,
      };
      try {
        worker.postMessage(message, studioDepthRunTransfers(message));
      } catch {
        this.dispose(new StudioDepthError("worker"));
      }
    });
  }
}

let shared: StudioDepthWorkerClient | null = null;

/** 페이지에 하나뿐인 클라이언트로 깊이를 읽는다. */
export function estimateStudioDepth(request: StudioDepthEstimateRequest): Promise<StudioDepthEstimate> {
  shared ??= new StudioDepthWorkerClient();
  return shared.estimate(request);
}

/** 패널이 닫힐 때 워커를 끝낸다(돌고 있으면 그 요청은 AbortError로 끝난다). */
export function disposeStudioDepthWorker(): void {
  shared?.dispose();
}
