/// <reference lib="webworker" />
/**
 * 깊이 추정 전용 모듈 워커(REA 9회차). 메인 스레드 공유 런타임(SlimSAM·말풍선 글자 읽기가 쓰는 전경 런타임)과
 * WASM 힙을 나누지 않는다. WASM 메모리는 줄어들지 않으므로 클라이언트가 워커를 끝내야(terminate) 약 1 GB를 돌려받는다.
 *
 * 흐름: 모델 받기(진행률) → 공급자(WASM 하나, 세션 전에 SHA-256·입출력 이름 확인) → 전처리 → 추론 → predicted_depth를
 * Transferable로 돌려준다. 실패는 오류 코드로만 알린다(문구는 화면이 고른다). DOM을 쓰지 않는다.
 */
import { StudioOnnxInferenceError, createStudioOnnxInferenceProvider, type StudioOnnxInferenceProvider } from "../studio-onnx-inference-provider";

import {
  StudioDepthAssetError,
  loadStudioDepthAnythingModelBytes,
  loadStudioDepthRuntime,
  studioDepthRuntimeThreadCount,
} from "./studio-depth-runtime-assets";
import {
  isStudioDepthWorkerRunMessage,
  STUDIO_DEPTH_WORKER_PROTOCOL_VERSION,
  studioDepthResultTransfers,
  type StudioDepthWorkerErrorCode,
  type StudioDepthWorkerResponse,
  type StudioDepthWorkerRunMessage,
} from "./studio-depth-worker-protocol";
import {
  createStudioDepthAnythingModelRegistry,
  preprocessStudioDepthPixels,
  STUDIO_DEPTH_ANYTHING_MODEL_VERSION,
  STUDIO_DEPTH_ANYTHING_TENSORS,
  studioDepthAnythingModelIdForSize,
} from "./studio-onnx-depth-anything";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const PROTOCOL = STUDIO_DEPTH_WORKER_PROTOCOL_VERSION;

let provider: StudioOnnxInferenceProvider | null = null;
const loadedModels = new Set<string>();
let modelBytes: Uint8Array | null = null;

function post(message: StudioDepthWorkerResponse): void {
  scope.postMessage(message, studioDepthResultTransfers(message));
}

function isMemoryFailure(cause: unknown): boolean {
  if (cause instanceof RangeError) return true;
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  return /out of memory|memory access out of bounds|could not allocate|bad_alloc|allocation failed|OOM/iu.test(text);
}

/** 실패 원인을 오류 코드로 바꾼다. stage는 어느 단계에서 났는지다. */
function classify(cause: unknown, stage: "download" | "session" | "infer"): { code: StudioDepthWorkerErrorCode; status?: number } {
  if (cause instanceof StudioDepthAssetError) return cause.status === undefined ? { code: cause.code } : { code: cause.code, status: cause.status };
  if (isMemoryFailure(cause)) return { code: "memory" };
  if (cause instanceof StudioOnnxInferenceError) {
    if (cause.code === "model-digest-mismatch" || cause.code === "model-byte-budget-exceeded") return { code: "modelIntegrity" };
    if (cause.code === "model-load-failed") return { code: "modelLoad" };
    if (cause.code === "session-create-failed" || cause.code === "model-schema-mismatch") {
      return isMemoryFailure(cause.cause) ? { code: "memory" } : { code: "session" };
    }
    return { code: "inference" };
  }
  return { code: stage === "infer" ? "inference" : stage === "session" ? "session" : "modelLoad" };
}

async function run(message: StudioDepthWorkerRunMessage): Promise<void> {
  const { id, size } = message;
  const modelId = studioDepthAnythingModelIdForSize(size);
  let stage: "download" | "session" | "infer" = "download";
  try {
    let downloadMs = 0;
    let sessionMs = 0;
    if (!loadedModels.has(modelId)) {
      const downloadStarted = performance.now();
      post({ type: "progress", protocol: PROTOCOL, id, stage: "download", loaded: 0, total: 0 });
      let lastPercent = -1;
      modelBytes ??= await loadStudioDepthAnythingModelBytes((loaded, total) => {
        const percent = total > 0 ? Math.floor((loaded / total) * 100) : 0;
        if (percent === lastPercent) return;
        lastPercent = percent;
        post({ type: "progress", protocol: PROTOCOL, id, stage: "download", loaded, total });
      });
      downloadMs = performance.now() - downloadStarted;

      stage = "session";
      post({ type: "progress", protocol: PROTOCOL, id, stage: "session" });
      const sessionStarted = performance.now();
      provider ??= createStudioOnnxInferenceProvider({
        registry: createStudioDepthAnythingModelRegistry(),
        executionProvider: "wasm",
        loadRuntime: loadStudioDepthRuntime,
      });
      await provider.loadModel({
        modelId,
        version: STUDIO_DEPTH_ANYTHING_MODEL_VERSION,
        source: { kind: "bytes", bytes: modelBytes },
      });
      loadedModels.add(modelId);
      // 세션을 만들면 공급자가 복사본을 들고 있으므로 받은 바이트를 놓는다(다른 크기는 다시 받는다).
      modelBytes = null;
      sessionMs = performance.now() - sessionStarted;
    }
    const active = provider;
    if (!active) throw new StudioOnnxInferenceError("disposed", "The depth provider is missing.");

    stage = "infer";
    post({ type: "progress", protocol: PROTOCOL, id, stage: "infer" });
    const inferenceStarted = performance.now();
    const input = preprocessStudioDepthPixels(message.rgba, size);
    const result = await active.infer({
      modelId,
      version: STUDIO_DEPTH_ANYTHING_MODEL_VERSION,
      epoch: active.epoch,
      inputs: [{ name: STUDIO_DEPTH_ANYTHING_TENSORS.input, elementType: "float32", dims: [1, 3, size, size], data: input }],
      zeroCopyTransfer: true,
    });
    const inferenceMs = performance.now() - inferenceStarted;
    const depth = result.outputs[STUDIO_DEPTH_ANYTHING_TENSORS.output]?.data;
    if (!(depth instanceof Float32Array) || depth.length !== size * size) {
      throw new StudioOnnxInferenceError("malformed-output", "predicted_depth is not a float32 size² buffer.");
    }
    post({
      type: "result",
      protocol: PROTOCOL,
      id,
      size,
      depth,
      timings: { downloadMs, sessionMs, inferenceMs },
      threads: await studioDepthRuntimeThreadCount(),
    });
  } catch (cause) {
    post({ type: "error", protocol: PROTOCOL, id, ...classify(cause, stage) });
  }
}

let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event: MessageEvent<unknown>) => {
  const message = event.data;
  if (!isStudioDepthWorkerRunMessage(message)) return;
  // 클라이언트는 한 번에 하나만 보내지만, 들어온 순서대로 하나씩 처리한다.
  queue = queue.then(() => run(message));
};

post({ type: "ready", protocol: PROTOCOL });
