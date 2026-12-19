import { describe, expect, it, vi } from "vitest";

import { loadStudioOnnxWebgpuRuntime } from "./studio-onnx-webgpu-runtime";

const mocks = vi.hoisted(() => ({ env: { wasm: { numThreads: 3 } } }));

vi.mock("onnxruntime-web/webgpu", () => ({ env: mocks.env }));
vi.mock("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url", () => ({
  default: "/assets/ort-asyncify-hash.wasm",
}));
vi.mock("onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url", () => ({
  default: "/assets/ort-asyncify-hash.mjs",
}));

describe("Studio ONNX WebGPU runtime assets", () => {
  it("pins both Asyncify files for the current WebGPU entry without changing WASM thread settings", async () => {
    const runtime = await loadStudioOnnxWebgpuRuntime();
    expect(runtime.env.wasm).toEqual({
      numThreads: 3,
      wasmPaths: {
        wasm: "/assets/ort-asyncify-hash.wasm",
        mjs: "/assets/ort-asyncify-hash.mjs",
      },
    });
  });
});
