import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchAndInstantiateWasmUrl, WASM_SCALAR_PROBE_BYTES } from "./wasm64-cpu-tier";

const CORE_WASM_PATH = path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-workflow-kernels.wasm");

describe("fetchAndInstantiateWasmUrl streaming & fallback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Content-Length가 없는 압축/청크 application/wasm 응답도 WebAssembly.instantiateStreaming을 사용한다", async () => {
    const wasmBytes = new Uint8Array(readFileSync(CORE_WASM_PATH));
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");

    const fetched = await fetchAndInstantiateWasmUrl("/wasm/studio-wasm64-drawing-core.wasm", async () =>
      new Response(wasmBytes.slice().buffer, {
        status: 200,
        headers: { "content-type": "application/wasm" },
      }),
    );

    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(fetched.loadSource).toBe("instantiate-streaming");
    expect(fetched.byteLength).toBe(0);
    expect(fetched.binaryBytes).toBeNull();
    expect(fetched.instance.exports.memory).toBeInstanceOf(WebAssembly.Memory);
  });

  it("Content-Length가 제공되면 streaming 인스턴스화와 함께 바이트 길이를 보존한다", async () => {
    const wasmBytes = new Uint8Array(readFileSync(CORE_WASM_PATH));
    const fetched = await fetchAndInstantiateWasmUrl("/wasm/studio-wasm64-workflow-kernels.wasm", async () =>
      new Response(wasmBytes.slice().buffer, {
        status: 200,
        headers: { "content-type": "application/wasm", "content-length": String(wasmBytes.byteLength) },
      }),
    );

    expect(fetched.loadSource).toBe("instantiate-streaming");
    expect(fetched.byteLength).toBe(wasmBytes.byteLength);
  });

  it("instantiateStreaming 실패 시 response.clone().arrayBuffer()로 안전 폴백한다", async () => {
    vi.spyOn(WebAssembly, "instantiateStreaming").mockRejectedValueOnce(new TypeError("mock stream compile failure"));
    const fetched = await fetchAndInstantiateWasmUrl("/wasm/probe.wasm", async () =>
      new Response(WASM_SCALAR_PROBE_BYTES.slice().buffer, {
        status: 200,
        headers: { "content-type": "application/wasm" },
      }),
    );

    expect(fetched.loadSource).toBe("fetch-array-buffer");
    expect(fetched.byteLength).toBe(WASM_SCALAR_PROBE_BYTES.byteLength);
    expect(fetched.binaryBytes).toEqual(WASM_SCALAR_PROBE_BYTES);
  });
});
