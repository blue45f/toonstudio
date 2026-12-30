/**
 * 모션 웹툰 음성 인식 워커 쪽 런타임·자산 로더(REA 15회차). 전용 워커(`motion-webtoon-whisper.worker.ts`)만 이 모듈을
 * import한다. 워커 코어와 시험은 타입만 가져온다(`?url` 모델 import를 시험이 풀지 않게).
 *
 * 순서가 중요하다(설치본 transformers.web.js 4.3.2를 읽어 확인, 계약 시험이 문자열로 고정한다).
 * 1. 앱의 다른 ONNX 기능과 같은 onnxruntime-web 1.31.1 JSEP 빌드를 가져오고, wasm·mjs를 같은 출처 `?url`(빌드 해시)로
 *    `env.wasm.wasmPaths`에 고정한다. 고정하지 않으면 transformers가 jsDelivr 주소를 채우는데 운영 CSP가 막는다.
 * 2. `globalThis[Symbol.for("onnxruntime")]`에 그 런타임을 넣는다. transformers는 모듈을 평가할 때 이 심볼이 있으면 그
 *    런타임을 쓰고 `InferenceSession`도 그때 읽으므로 반드시 transformers import보다 먼저 한다.
 * 3. transformers env를 정한다. 원격 모델은 끄고, 가상 루트의 요청은 검증 매퍼(`env.fetch`)가 받는다. 브라우저·wasm·사용자
 *    캐시는 끈다. 그 캐시는 가상 경로를 키로 저장해, 배포가 바뀌어도 무결성 확인 없이 옛 모델을 쓸 수 있기 때문이다.
 *    캐시는 해시 이름을 쓰는 HTTP·서비스 워커 캐시에 맡긴다.
 * 4. `device: "auto"`로 부른다. 런타임을 주입하면 지원 장치 목록이 비어, 장치를 생략할 때 고르는 "wasm"이 Unsupported
 *    device 예외를 낸다. "auto"는 빈 목록을 돌려주고 우리가 준 `executionProviders: ["wasm"]`이 그대로 남는다.
 * 5. `progress_callback`은 넘기지 않는다. 넘기면 로컬 파일 메타데이터를 본문 전체 GET으로 조회한다. 진행률은 매퍼가 센다.
 */
import configUrl from "../../assets/whisper-base-config.json?url&no-inline";
import decoderUrl from "../../assets/whisper-base-decoder-merged-q8.onnx?url";
import encoderUrl from "../../assets/whisper-base-encoder-q8.onnx?url";
import generationConfigUrl from "../../assets/whisper-base-generation-config.json?url&no-inline";
import preprocessorConfigUrl from "../../assets/whisper-base-preprocessor-config.json?url&no-inline";
import tokenizerConfigUrl from "../../assets/whisper-base-tokenizer-config.json?url&no-inline";
import tokenizerUrl from "../../assets/whisper-base-tokenizer.json?url&no-inline";
import { createSha256Portable } from "../../studio-sha256";
import { buildSyncOnnxHardwareReport, configureStudioOnnxWasmEnv } from "../../toon-silicon-runtime/studio-onnx-session-cascade";

import { createMotionWebtoonWhisperAssetFetch, type MotionWebtoonWhisperAssetFailure } from "./motion-webtoon-whisper-asset-fetch";
import {
  MOTION_WEBTOON_WHISPER_FILES,
  MOTION_WEBTOON_WHISPER_MODEL_ID,
  MOTION_WEBTOON_WHISPER_VIRTUAL_ROOT,
  type MotionWebtoonWhisperFileId,
  type MotionWebtoonWhisperLanguage,
} from "./motion-webtoon-whisper-model";
import { isMotionWebtoonWhisperMemoryFailure, MotionWebtoonWhisperLoadError } from "./motion-webtoon-whisper-worker-protocol";

export interface MotionWebtoonWhisperCallOptions {
  readonly language: MotionWebtoonWhisperLanguage;
  readonly task: "transcribe";
  readonly return_timestamps: true;
  readonly chunk_length_s: 30;
  readonly stride_length_s: 5;
}

/** 워커 코어가 쓰는 파이프라인 모양(transformers의 음성 인식 파이프라인). */
export interface MotionWebtoonWhisperPipelineLike {
  (audio: Float32Array, options: MotionWebtoonWhisperCallOptions): Promise<unknown>;
  readonly model: { generate: (...args: unknown[]) => Promise<unknown> };
}

export interface MotionWebtoonWhisperLoadHooks {
  /** 네트워크로 받은 바이트와 전체 바이트. */
  onDownload(loaded: number, total: number): void;
  /** 인코더·디코더 검증이 끝나 세션을 만들기 시작할 때. */
  onSessionStage(): void;
}

export interface LoadedMotionWebtoonWhisper {
  readonly pipe: MotionWebtoonWhisperPipelineLike;
  /** ONNX Runtime WASM 스레드 수(교차 출처 격리가 없으면 1). */
  readonly threads: number;
}

const ASSET_URLS: Readonly<Record<MotionWebtoonWhisperFileId, string>> = Object.freeze({
  encoder: encoderUrl,
  decoder: decoderUrl,
  config: configUrl,
  generationConfig: generationConfigUrl,
  preprocessorConfig: preprocessorConfigUrl,
  tokenizer: tokenizerUrl,
  tokenizerConfig: tokenizerConfigUrl,
});

const ORT_SYMBOL = Symbol.for("onnxruntime");
/** 청크(동적 import)나 모델 파일을 받지 못했을 때의 메시지. */
const MISSING_RESOURCE = /dynamically imported module|Importing a module script failed|not found locally|Could not locate file/u;

function classifyLoadFailure(cause: unknown, failure: MotionWebtoonWhisperAssetFailure | null): MotionWebtoonWhisperLoadError {
  if (failure) {
    return failure.code === "modelLoad" && failure.status !== undefined
      ? new MotionWebtoonWhisperLoadError("modelLoad", failure.status, { cause })
      : new MotionWebtoonWhisperLoadError(failure.code, undefined, { cause });
  }
  if (isMotionWebtoonWhisperMemoryFailure(cause)) return new MotionWebtoonWhisperLoadError("memory", undefined, { cause });
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  if (MISSING_RESOURCE.test(text)) return new MotionWebtoonWhisperLoadError("modelLoad", undefined, { cause });
  return new MotionWebtoonWhisperLoadError("session", undefined, { cause });
}

/**
 * 음성 인식 파이프라인을 만든다. 실패하면 진행 중인 내려받기를 끊고 MotionWebtoonWhisperLoadError로 끝난다.
 * 취소는 워커를 끝내는 것으로 한다(이 함수는 신호를 받지 않는다).
 */
export async function loadMotionWebtoonWhisperPipeline(hooks: MotionWebtoonWhisperLoadHooks): Promise<LoadedMotionWebtoonWhisper> {
  const assetFetch = createMotionWebtoonWhisperAssetFetch({
    files: MOTION_WEBTOON_WHISPER_FILES,
    urls: ASSET_URLS,
    origin: self.location.origin,
    fetchImpl: (url, init) => fetch(url, init),
    createSha256: createSha256Portable,
    onProgress: (loaded, total) => hooks.onDownload(loaded, total),
    onModelFilesVerified: () => hooks.onSessionStage(),
  });
  let transformersEnv: { fetch?: (input: string | URL, init?: RequestInit) => Promise<Response> } | null = null;
  try {
    const [ort, jsepWasm, jsepMjs] = await Promise.all([
      import("onnxruntime-web/webgpu"),
      import("onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url"),
      import("onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url"),
    ]);
    const wasmPaths = { wasm: jsepWasm.default, mjs: jsepMjs.default };
    ort.env.wasm.wasmPaths = wasmPaths;
    // transformers import보다 먼저 넣어야 한다(모듈 평가 때 읽는다).
    (globalThis as unknown as Record<symbol, unknown>)[ORT_SYMBOL] = ort;
    const { env, pipeline, LogLevel } = await import("@huggingface/transformers");
    transformersEnv = env;
    // transformers가 평가 중에 wasm 설정을 건드려도 우리 값으로 되돌린다.
    ort.env.wasm.wasmPaths = wasmPaths;
    ort.env.wasm.proxy = false;
    const { numThreads } = configureStudioOnnxWasmEnv(ort.env, buildSyncOnnxHardwareReport(false));
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = MOTION_WEBTOON_WHISPER_VIRTUAL_ROOT;
    env.useBrowserCache = false;
    env.useWasmCache = false;
    env.useCustomCache = false;
    env.fetch = assetFetch.fetch;
    env.logLevel = LogLevel.ERROR;
    const pipe = await pipeline("automatic-speech-recognition", MOTION_WEBTOON_WHISPER_MODEL_ID, {
      device: "auto",
      dtype: "q8",
      session_options: { executionProviders: ["wasm"] },
    });
    return { pipe: pipe as unknown as MotionWebtoonWhisperPipelineLike, threads: numThreads };
  } catch (cause) {
    assetFetch.abortAll();
    throw classifyLoadFailure(cause, assetFetch.failure());
  } finally {
    assetFetch.releaseMemory();
    if (transformersEnv?.fetch === assetFetch.fetch) {
      transformersEnv.fetch = () => Promise.resolve(new Response(null, { status: 404 }));
    }
  }
}
