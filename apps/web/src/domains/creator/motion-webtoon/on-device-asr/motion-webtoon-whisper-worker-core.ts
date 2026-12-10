/**
 * 모션 웹툰 음성 인식 워커의 본체(REA 15회차). 워커 껍데기(`motion-webtoon-whisper.worker.ts`)가 메시지를 넘기고, 시험은
 * 가짜 로더로 같은 흐름을 돌린다. 런타임·자산 모듈은 타입만 가져온다(`?url` 모델 import를 시험이 풀지 않게).
 *
 * 요청 하나의 흐름: 가드 → 파이프라인(없으면 불러오기: 내려받기 진행률 → 세션) → 창 수를 알리고 전사(창이 끝날 때마다
 * 진행) → 출력 검사 → 결과. 실패는 오류 코드로만 알린다(문구는 화면이 고른다). 요청은 들어온 순서대로 하나씩 돈다.
 */
import { MOTION_WEBTOON_WHISPER_TOTAL_BYTES, motionWebtoonWhisperWindowCount } from "./motion-webtoon-whisper-model";
import {
  isMotionWebtoonWhisperMemoryFailure,
  isMotionWebtoonWhisperRunRequest,
  MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION,
  MotionWebtoonWhisperLoadError,
  parseMotionWebtoonWhisperOutput,
  type MotionWebtoonWhisperRunRequest,
  type MotionWebtoonWhisperWorkerErrorCode,
  type MotionWebtoonWhisperWorkerResponse,
} from "./motion-webtoon-whisper-worker-protocol";

import type {
  LoadedMotionWebtoonWhisper,
  MotionWebtoonWhisperLoadHooks,
} from "./motion-webtoon-whisper-runtime-assets";

export interface MotionWebtoonWhisperWorkerCoreDeps {
  readonly post: (message: MotionWebtoonWhisperWorkerResponse) => void;
  readonly loadPipeline: (hooks: MotionWebtoonWhisperLoadHooks) => Promise<LoadedMotionWebtoonWhisper>;
  /** 밀리초 시계(워커는 performance.now). */
  readonly now: () => number;
}

export interface MotionWebtoonWhisperWorkerCore {
  /** 메시지 하나를 처리한다. 앞선 요청이 끝난 뒤에 돌고, 이 요청이 끝나면 resolve한다(reject하지 않는다). */
  handle(data: unknown): Promise<void>;
}

const PROTOCOL = MOTION_WEBTOON_WHISPER_PROTOCOL_VERSION;

interface LoadOutcome {
  readonly loaded: LoadedMotionWebtoonWhisper;
  readonly downloadMs: number;
  readonly sessionMs: number;
}

function loadFailureCode(cause: unknown): { code: MotionWebtoonWhisperWorkerErrorCode; status?: number } {
  if (cause instanceof MotionWebtoonWhisperLoadError) {
    return cause.status === undefined ? { code: cause.code } : { code: cause.code, status: cause.status };
  }
  return { code: isMotionWebtoonWhisperMemoryFailure(cause) ? "memory" : "session" };
}

function readRequestId(data: unknown): number | null {
  if (typeof data !== "object" || data === null) return null;
  const id = (data as { id?: unknown }).id;
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 0 ? id : null;
}

export function createMotionWebtoonWhisperWorkerCore(deps: MotionWebtoonWhisperWorkerCoreDeps): MotionWebtoonWhisperWorkerCore {
  const { post, now } = deps;
  /** 불러온 파이프라인(실패하거나 추론이 깨지면 비운다). */
  let pipeline: Promise<LoadedMotionWebtoonWhisper> | null = null;
  let queue: Promise<void> = Promise.resolve();

  const fail = (id: number, code: MotionWebtoonWhisperWorkerErrorCode, status?: number): void => {
    post(status === undefined
      ? { type: "error", protocol: PROTOCOL, id, code }
      : { type: "error", protocol: PROTOCOL, id, code, status });
  };

  const failLoad = (id: number, cause: unknown): null => {
    pipeline = null;
    const failure = loadFailureCode(cause);
    fail(id, failure.code, failure.status);
    return null;
  };

  /** 파이프라인을 불러온다. 실패하면 오류를 게시하고 null이다. 이미 불러왔으면 두 시간은 0이다. */
  const ensurePipeline = async (id: number): Promise<LoadOutcome | null> => {
    const cached = pipeline;
    if (cached) {
      try {
        return { loaded: await cached, downloadMs: 0, sessionMs: 0 };
      } catch (cause) {
        return failLoad(id, cause);
      }
    }
    // 클라이언트의 무진행 타이머를 다시 걸게 0%를 먼저 알린다.
    post({ type: "progress", protocol: PROTOCOL, id, stage: "download", loaded: 0, total: MOTION_WEBTOON_WHISPER_TOTAL_BYTES });
    const started = now();
    let sessionAt: number | null = null;
    let sessionPosted = false;
    let lastPercent = 0;
    const postSession = (): void => {
      sessionPosted = true;
      post({ type: "progress", protocol: PROTOCOL, id, stage: "session" });
    };
    const pending = deps.loadPipeline({
      onDownload(loaded, total) {
        // 세션 단계에 들어간 뒤의 바이트(늦게 끝난 JSON)는 알리지 않는다. 단계가 되돌아가지 않게 한다.
        if (sessionPosted || total <= 0) return;
        const percent = Math.floor((Math.min(loaded, total) / total) * 100);
        if (percent === lastPercent) return;
        lastPercent = percent;
        post({ type: "progress", protocol: PROTOCOL, id, stage: "download", loaded: Math.min(loaded, total), total });
      },
      onSessionStage() {
        if (sessionPosted) return;
        sessionAt = now();
        postSession();
      },
    });
    pipeline = pending;
    let loaded: LoadedMotionWebtoonWhisper;
    try {
      loaded = await pending;
    } catch (cause) {
      return failLoad(id, cause);
    }
    // 모델 파일 검증 알림 없이 끝났어도 단계 순서(내려받기 → 세션 → 전사)를 지킨다.
    if (!sessionPosted) postSession();
    const loadedAt = now();
    const sessionStart = sessionAt ?? loadedAt;
    return {
      loaded,
      downloadMs: Math.max(0, sessionStart - started),
      sessionMs: Math.max(0, loadedAt - sessionStart),
    };
  };

  const run = async (request: MotionWebtoonWhisperRunRequest): Promise<void> => {
    const { id, samples, language } = request;
    const outcome = await ensurePipeline(id);
    if (!outcome) return;
    const { pipe, threads } = outcome.loaded;
    const total = motionWebtoonWhisperWindowCount(samples.length);
    post({ type: "progress", protocol: PROTOCOL, id, stage: "transcribe", done: 0, total });
    const transcribeStarted = now();
    // transformers.js `_call_whisper`는 창마다 `this.model.generate`를 차례로 부른다. 그 호출을 감싸 창 진행을 센다.
    const model = pipe.model;
    const ownGenerate = Object.prototype.hasOwnProperty.call(model, "generate");
    const originalGenerate = model.generate;
    let done = 0;
    let output: unknown;
    try {
      model.generate = async (...args: unknown[]) => {
        const generated = await originalGenerate.apply(model, args);
        done += 1;
        post({ type: "progress", protocol: PROTOCOL, id, stage: "transcribe", done: Math.min(done, total), total });
        return generated;
      };
      output = await pipe(samples, {
        language,
        task: "transcribe",
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
      });
    } catch (cause) {
      pipeline = null;
      fail(id, isMotionWebtoonWhisperMemoryFailure(cause) ? "memory" : "inference");
      return;
    } finally {
      if (ownGenerate) model.generate = originalGenerate;
      else delete (model as { generate?: unknown }).generate;
    }
    const transcribeMs = Math.max(0, now() - transcribeStarted);
    const parsed = parseMotionWebtoonWhisperOutput(output);
    if (!parsed) {
      pipeline = null;
      fail(id, "inference");
      return;
    }
    post({
      type: "result",
      protocol: PROTOCOL,
      id,
      text: parsed.text,
      chunks: parsed.chunks,
      timings: { downloadMs: outcome.downloadMs, sessionMs: outcome.sessionMs, transcribeMs },
      threads,
    });
  };

  return {
    handle(data) {
      if (!isMotionWebtoonWhisperRunRequest(data)) {
        const id = readRequestId(data);
        if (id !== null) fail(id, "inference");
        return Promise.resolve();
      }
      // 클라이언트는 한 번에 하나만 보내지만, 들어온 순서대로 하나씩 처리한다.
      const next = queue.then(() => run(data)).catch(() => undefined);
      queue = next;
      return next;
    },
  };
}
