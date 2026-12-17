/**
 * 모션 웹툰 음성 인식 워커 클라이언트(REA 15회차). 자막 패널이 [이 기기에서 전사해 자막 만들기]를 누를 때 동적
 * import로 불러온다. REA 9 깊이 워커 클라이언트(`onnx-depth/studio-depth-worker-client.ts`)와 같은 규칙을 따른다.
 *
 * - 한 번에 하나만 돈다. 돌고 있는 동안 들어온 요청은 busy로 거절하고, 돌고 있는 요청은 건드리지 않는다.
 * - 진짜 취소는 worker.terminate()뿐이다(ORT 웹은 실행 중 취소가 없다). 취소하면 AbortError로 끝나고, 다음 요청은
 *   워커를 새로 만든다(모델은 HTTP 캐시에서 받고 세션은 다시 만든다).
 * - 시간 제한은 단계마다 다시 건다. 준비(모듈 평가) 15초, 내려받기는 소식 없이 45초(워커 안 매퍼는 30초 무응답이면
 *   modelLoad로 끝낸다), 세션 180초(메모리가 적은 기기 300초, 첫 실행은 엔진 wasm 29.5MB도 이때 받는다), 전사는 창
 *   (30초 오디오) 하나마다 180초(300초).
 * - 오류·취소·시간 초과면 워커를 끝낸다(WASM 힙을 돌려받는다). 마지막 결과 60초 뒤와 패널이 닫힐 때도 끝낸다.
 * - 워커를 만들 수 없으면 worker 오류다. 메인 스레드에서 대신 돌리지 않는다(화면 멈춤·힙 증가).
 */
import {
  MOTION_WEBTOON_WHISPER_SAMPLE_RATE,
  type MotionWebtoonWhisperLanguage,
} from "./motion-webtoon-whisper-model";
import {
  isMotionWebtoonWhisperWorkerResponse,
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  MotionWebtoonWhisperError,
  type MotionWebtoonWhisperChunk,
  type MotionWebtoonWhisperRunRequest,
  type MotionWebtoonWhisperTimings,
  type MotionWebtoonWhisperWorkerResponse,
} from "./motion-webtoon-whisper-worker-protocol";

export const MOTION_WEBTOON_WHISPER_CLIENT_TIMEOUTS = Object.freeze({
  readyMs: 15_000,
  downloadStallMs: 45_000,
  sessionMs: 180_000,
  constrainedSessionMs: 300_000,
  windowMs: 180_000,
  constrainedWindowMs: 300_000,
  idleMs: 60_000,
});

export type MotionWebtoonWhisperClientTimeouts = typeof MOTION_WEBTOON_WHISPER_CLIENT_TIMEOUTS;

/** REA 9의 StudioDepthWorkerLike와 같은 모양(시험은 가짜 워커를 넣는다). */
export interface MotionWebtoonWhisperWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: { readonly message?: string; preventDefault?(): void }) => void) | null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

export type MotionWebtoonWhisperProgress =
  | { readonly stage: "download"; readonly loaded: number; readonly total: number }
  | { readonly stage: "session" }
  | { readonly stage: "transcribe"; readonly done: number; readonly total: number };

export interface MotionWebtoonWhisperRunInput {
  /** 16 kHz 모노 float32. 워커로 넘기면(전달) 이 배열은 비워진다. */
  readonly samples: Float32Array;
  readonly language: MotionWebtoonWhisperLanguage;
  /** constrained면 세션·창 시간 제한이 길다. */
  readonly deviceClass: "standard" | "constrained";
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: MotionWebtoonWhisperProgress) => void;
}

export interface MotionWebtoonWhisperRunOutput {
  readonly text: string;
  readonly chunks: readonly MotionWebtoonWhisperChunk[];
  readonly timings: MotionWebtoonWhisperTimings;
  /** ONNX Runtime WASM 스레드 수(교차 출처 격리가 없으면 1). */
  readonly threads: number;
}

export interface MotionWebtoonWhisperWorkerClientOptions {
  /** 기본: 같은 폴더의 모듈 워커. */
  readonly factory?: () => MotionWebtoonWhisperWorkerLike;
  readonly timeouts?: MotionWebtoonWhisperClientTimeouts;
}

export interface MotionWebtoonWhisperWorkerClient {
  /** 전사한다. busy·worker·timeout·워커 오류 코드는 MotionWebtoonWhisperError, 취소는 AbortError로 끝난다. */
  run(input: MotionWebtoonWhisperRunInput): Promise<MotionWebtoonWhisperRunOutput>;
  /** 워커를 끝낸다. 돌고 있으면 그 요청은 AbortError로 끝난다. */
  dispose(): void;
}

/** 기본 워커: 저장소의 다른 워커와 같은 `new URL(…, import.meta.url)` 모듈 워커다. */
export function createMotionWebtoonWhisperModuleWorker(): MotionWebtoonWhisperWorkerLike {
  return new Worker(new URL("./motion-webtoon-whisper.worker.ts", import.meta.url), {
    type: "module",
    name: "toonstudio-whisper",
  }) as unknown as MotionWebtoonWhisperWorkerLike;
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

/** 버퍼 전체를 덮는 view만 그대로 넘기고, 아니면 복사본을 넘긴다(다른 데이터까지 분리하지 않게). */
function transferableSamples(samples: Float32Array): { readonly samples: Float32Array; readonly buffer: ArrayBuffer } {
  const buffer = samples.buffer;
  if (buffer instanceof ArrayBuffer && samples.byteOffset === 0 && samples.byteLength === buffer.byteLength) {
    return { samples, buffer };
  }
  const copy = samples.slice();
  return { samples: copy, buffer: copy.buffer };
}

const STAGE_ORDER = { download: 0, session: 1, transcribe: 2 } as const;

export function createMotionWebtoonWhisperWorkerClient(options: MotionWebtoonWhisperWorkerClientOptions = {}): MotionWebtoonWhisperWorkerClient {
  const factory = options.factory ?? createMotionWebtoonWhisperModuleWorker;
  const timeouts = options.timeouts ?? MOTION_WEBTOON_WHISPER_CLIENT_TIMEOUTS;
  let worker: MotionWebtoonWhisperWorkerLike | null = null;
  let ready = false;
  let busy = false;
  let nextId = 1;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** 지금 기다리는 단계(준비 또는 실행)를 끝내는 함수. 워커를 끝낼 때 그 사유로 끝낸다. */
  let settlePending: ((error: Error) => void) | null = null;

  const dispose = (reason: Error = abortError()): void => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
    const current = worker;
    worker = null;
    ready = false;
    if (current) {
      current.onmessage = null;
      current.onerror = null;
      current.onmessageerror = null;
      current.terminate();
    }
    const settle = settlePending;
    settlePending = null;
    settle?.(reason);
  };

  const workerFailure = (): void => dispose(new MotionWebtoonWhisperError("worker"));

  /** 워커를 만들고 `ready`를 기다린다. */
  const spawn = (): Promise<void> => {
    let created: MotionWebtoonWhisperWorkerLike;
    try {
      created = factory();
    } catch {
      return Promise.reject(new MotionWebtoonWhisperError("worker"));
    }
    worker = created;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(workerFailure, timeouts.readyMs);
      settlePending = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      created.onmessage = (event) => {
        if (!isMotionWebtoonWhisperWorkerResponse(event.data)) {
          workerFailure();
          return;
        }
        if (event.data.type !== "ready") return;
        clearTimeout(timer);
        settlePending = null;
        ready = true;
        resolve();
      };
      created.onerror = (event) => {
        event.preventDefault?.();
        workerFailure();
      };
      created.onmessageerror = workerFailure;
    });
  };

  const runOnce = (input: MotionWebtoonWhisperRunInput): Promise<MotionWebtoonWhisperRunOutput> => {
    const current = worker;
    if (!current) return Promise.reject(new MotionWebtoonWhisperError("worker"));
    const id = nextId;
    nextId += 1;
    const constrained = input.deviceClass === "constrained";
    const sessionMs = constrained ? timeouts.constrainedSessionMs : timeouts.sessionMs;
    const windowMs = constrained ? timeouts.constrainedWindowMs : timeouts.windowMs;
    return new Promise<MotionWebtoonWhisperRunOutput>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stage: keyof typeof STAGE_ORDER = "download";
      const arm = (ms: number): void => {
        clearTimeout(timer);
        timer = setTimeout(() => dispose(new MotionWebtoonWhisperError("timeout")), ms);
      };
      settlePending = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      const onResponse = (message: MotionWebtoonWhisperWorkerResponse): void => {
        // 준비 신호와 다른 요청의 늦은 응답은 버린다.
        if (message.type === "ready" || message.id !== id) return;
        if (message.type === "error") {
          dispose(new MotionWebtoonWhisperError(message.code, message.status));
          return;
        }
        if (message.type === "result") {
          clearTimeout(timer);
          settlePending = null;
          resolve({ text: message.text, chunks: message.chunks, timings: message.timings, threads: message.threads });
          return;
        }
        // 단계는 되돌아가지 않는다(앞 단계의 늦은 진행은 시간 제한을 다시 걸지 않는다).
        if (STAGE_ORDER[message.stage] < STAGE_ORDER[stage]) return;
        stage = message.stage;
        if (message.stage === "download") {
          arm(timeouts.downloadStallMs);
          input.onProgress?.({ stage: "download", loaded: message.loaded, total: message.total });
        } else if (message.stage === "session") {
          arm(sessionMs);
          input.onProgress?.({ stage: "session" });
        } else {
          arm(windowMs);
          input.onProgress?.({ stage: "transcribe", done: message.done, total: message.total });
        }
      };
      current.onmessage = (event) => {
        if (isMotionWebtoonWhisperWorkerResponse(event.data)) onResponse(event.data);
        else workerFailure();
      };
      current.onerror = (event) => {
        event.preventDefault?.();
        workerFailure();
      };
      current.onmessageerror = workerFailure;
      // 첫 소식(내려받기 진행률, 세션, 전사)이 올 때까지도 멈춤 시간으로 본다.
      arm(timeouts.downloadStallMs);
      const transfer = transferableSamples(input.samples);
      const request: MotionWebtoonWhisperRunRequest = {
        type: "run",
        protocol: MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
        id,
        language: input.language,
        sampleRate: MOTION_WEBTOON_WHISPER_SAMPLE_RATE,
        samples: transfer.samples,
      };
      try {
        current.postMessage(request, [transfer.buffer]);
      } catch {
        workerFailure();
      }
    });
  };

  const run = async (input: MotionWebtoonWhisperRunInput): Promise<MotionWebtoonWhisperRunOutput> => {
    if (busy) throw new MotionWebtoonWhisperError("busy");
    if (input.signal?.aborted) throw abortError();
    busy = true;
    clearTimeout(idleTimer);
    idleTimer = undefined;
    const onAbort = (): void => dispose(abortError());
    input.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      if (!ready) await spawn();
      return await runOnce(input);
    } finally {
      input.signal?.removeEventListener("abort", onAbort);
      busy = false;
      if (worker) idleTimer = setTimeout(() => dispose(), timeouts.idleMs);
    }
  };

  return { run, dispose: () => dispose() };
}

let shared: MotionWebtoonWhisperWorkerClient | null = null;

/** 페이지에 하나뿐인 클라이언트로 전사한다. */
export function transcribeWithMotionWebtoonWhisper(input: MotionWebtoonWhisperRunInput): Promise<MotionWebtoonWhisperRunOutput> {
  shared ??= createMotionWebtoonWhisperWorkerClient();
  return shared.run(input);
}

/** 패널이 닫힐 때 워커를 끝낸다(돌고 있으면 그 요청은 AbortError로 끝난다). */
export function disposeMotionWebtoonWhisperWorker(): void {
  shared?.dispose();
}
