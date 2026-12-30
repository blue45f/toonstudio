import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadMotionWebtoonWhisperPipeline } from "./motion-webtoon-whisper-runtime-assets";

const hoisted = vi.hoisted(() => ({
  releaseMemory: vi.fn(),
  abortAll: vi.fn(),
  assetFetchFn: vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })),
  pipeline: vi.fn(),
  env: {
    allowRemoteModels: true,
    allowLocalModels: false,
    localModelPath: "",
    useBrowserCache: true,
    useWasmCache: true,
    useCustomCache: true,
    fetch: undefined as ((input: string | URL | Request, init?: RequestInit) => Promise<Response>) | undefined,
    logLevel: 0,
  },
}));

vi.mock("../../assets/whisper-base-config.json?url&no-inline", () => ({ default: "/assets/config.json" }));
vi.mock("../../assets/whisper-base-decoder-merged-q8.onnx?url", () => ({ default: "/assets/decoder.onnx" }));
vi.mock("../../assets/whisper-base-encoder-q8.onnx?url", () => ({ default: "/assets/encoder.onnx" }));
vi.mock("../../assets/whisper-base-generation-config.json?url&no-inline", () => ({ default: "/assets/gen.json" }));
vi.mock("../../assets/whisper-base-preprocessor-config.json?url&no-inline", () => ({ default: "/assets/pre.json" }));
vi.mock("../../assets/whisper-base-tokenizer-config.json?url&no-inline", () => ({ default: "/assets/tok-cfg.json" }));
vi.mock("../../assets/whisper-base-tokenizer.json?url&no-inline", () => ({ default: "/assets/tok.json" }));
vi.mock("onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url", () => ({ default: "/assets/ort.wasm" }));
vi.mock("onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url", () => ({ default: "/assets/ort.mjs" }));
vi.mock("onnxruntime-web/webgpu", () => ({
  env: { wasm: { wasmPaths: undefined, proxy: true, numThreads: 1 } },
}));
vi.mock("@huggingface/transformers", () => ({
  env: hoisted.env,
  pipeline: hoisted.pipeline,
  LogLevel: { ERROR: 40 },
}));
vi.mock("../../toon-silicon-runtime/studio-onnx-session-cascade", () => ({
  buildSyncOnnxHardwareReport: () => ({}),
  configureStudioOnnxWasmEnv: () => ({ numThreads: 2 }),
}));
vi.mock("./motion-webtoon-whisper-asset-fetch", () => ({
  createMotionWebtoonWhisperAssetFetch: () => ({
    fetch: hoisted.assetFetchFn,
    failure: () => null,
    requestedPaths: () => [],
    abortAll: hoisted.abortAll,
    releaseMemory: hoisted.releaseMemory,
  }),
}));

const ORIGINAL_SELF = globalThis.self;

beforeEach(() => {
  hoisted.releaseMemory.mockClear();
  hoisted.abortAll.mockClear();
  hoisted.assetFetchFn.mockClear();
  hoisted.pipeline.mockReset();
  hoisted.env.fetch = undefined;
  Object.defineProperty(globalThis, "self", {
    configurable: true,
    value: { location: { origin: "https://toonstudio.example" } },
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, "self", {
    configurable: true,
    value: ORIGINAL_SELF,
  });
});

describe("loadMotionWebtoonWhisperPipeline 메모리 해제", () => {
  it("초기화 완료 직후 JSON 메모리를 비우고 env.fetch를 404 스텁으로 차단한다", async () => {
    const fakePipe = Object.assign(async () => ({ text: "ok" }), {
      model: { generate: async () => [] },
    });
    hoisted.pipeline.mockResolvedValue(fakePipe);

    const loaded = await loadMotionWebtoonWhisperPipeline({
      onDownload: vi.fn(),
      onSessionStage: vi.fn(),
    });

    expect(loaded.threads).toBe(2);
    expect(hoisted.abortAll).not.toHaveBeenCalled();
    expect(hoisted.releaseMemory).toHaveBeenCalledOnce();
    expect(hoisted.env.fetch).not.toBe(hoisted.assetFetchFn);
    const blocked = await hoisted.env.fetch!("/__toonstudio-whisper__/whisper-base/config.json");
    expect(blocked.status).toBe(404);
  });

  it("초기화 오류 시 abortAll 후에도 finally에서 releaseMemory와 env.fetch 차단을 수행한다", async () => {
    hoisted.pipeline.mockRejectedValue(new Error("session init failed"));

    await expect(
      loadMotionWebtoonWhisperPipeline({
        onDownload: vi.fn(),
        onSessionStage: vi.fn(),
      }),
    ).rejects.toThrow();

    expect(hoisted.abortAll).toHaveBeenCalledOnce();
    expect(hoisted.releaseMemory).toHaveBeenCalledOnce();
    expect(hoisted.env.fetch).not.toBe(hoisted.assetFetchFn);
    const blocked = await hoisted.env.fetch!("/__toonstudio-whisper__/whisper-base/tokenizer.json");
    expect(blocked.status).toBe(404);
  });
});
