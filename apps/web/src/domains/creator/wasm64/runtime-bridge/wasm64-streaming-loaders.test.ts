import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { loadFastKernelsRuntime } from "../fast-anything-kernels/fast-kernels-wasm64-loader";
import {
  preloadScene3dWasmKernel,
  resetScene3dWasmKernelCache,
} from "../scene3d-accelerator/scene3d-wasm64-loader";
import { loadWorkflowKernelsRuntime } from "./workflow-kernels-wasm64-loader";

const WASM_DIR = resolve(process.cwd(), "apps/web/public/wasm");

function createStreamingWasmResponse(fileName: string): Response {
  const bytes = readFileSync(resolve(WASM_DIR, fileName));
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "application/wasm",
      "content-length": String(bytes.byteLength),
    },
  });
}

describe("WASM URL loaders instantiateStreaming integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetScene3dWasmKernelCache(null);
  });

  it("loadWorkflowKernelsRuntime uses instantiateStreaming on application/wasm responses", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    const fetchMock = vi.fn<typeof fetch>(async () =>
      createStreamingWasmResponse("studio-wasm64-workflow-kernels.wasm"),
    );

    const rt = await loadWorkflowKernelsRuntime({
      forceBackend: "wasm32",
      fetchFn: fetchMock,
      wasm32Url: "https://example.test/workflow.wasm",
    });
    expect(streamSpy).toHaveBeenCalledTimes(1);
    const meta = rt.getMetadata();
    expect(meta.backend).toBe("wasm32");
    expect(meta.memoryFlags).toBeNull();
    expect(meta.wasmByteLength).toBeGreaterThan(0);
    rt.dispose();
  });

  it("loadFastKernelsRuntime uses instantiateStreaming on application/wasm responses", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        createStreamingWasmResponse("studio-wasm64-fast-kernels.wasm"),
      ),
    );

    const rt = await loadFastKernelsRuntime({
      forceBackend: "wasm32",
      wasm32Url: "https://example.test/fast-kernels.wasm",
    });
    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(rt.backend).toBe("wasm32");
    expect(rt.memoryFlags).toBeNull();
    rt.dispose();
  });

  it("preloadScene3dWasmKernel uses instantiateStreaming on application/wasm responses", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    const fetchMock = vi.fn<typeof fetch>(async () =>
      createStreamingWasmResponse("studio-wasm64-scene3d-kernels.wasm"),
    );

    const kernel = await preloadScene3dWasmKernel({
      forceBackend: "wasm32",
      fetchFn: fetchMock,
      wasm32Url: "https://example.test/scene3d.wasm",
    });
    expect(kernel).not.toBeNull();
    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(kernel?.backend).toBe("wasm32");
    expect(kernel?.getMetadata().memoryFlags).toBe(0);
    kernel?.dispose();
  });

  it("loadWorkflowKernelsRuntime falls back cleanly to arrayBuffer when content-type is not application/wasm", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    const bytes = readFileSync(resolve(WASM_DIR, "studio-wasm64-workflow-kernels.wasm"));
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(bytes, {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        }),
    );

    const rt = await loadWorkflowKernelsRuntime({
      forceBackend: "wasm32",
      fetchFn: fetchMock,
      wasm32Url: "https://example.test/workflow-raw.wasm",
    });
    expect(streamSpy).not.toHaveBeenCalled();
    const meta = rt.getMetadata();
    expect(meta.backend).toBe("wasm32");
    expect(meta.memoryFlags).toBe(0);
    rt.dispose();
  });
});
