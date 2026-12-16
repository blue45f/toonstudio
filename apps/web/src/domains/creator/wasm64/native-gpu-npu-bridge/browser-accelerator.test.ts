import { describe, expect, it, vi } from "vitest";

import { openBrowserAccelerator, openBrowserInference, type BrowserProbe } from "./browser-accelerator";

describe("브라우저 가속 세션 협상", () => {
  it("실제 NPU 컨텍스트를 해제하고 ORT 연산자 거부 시 WebGPU 어댑터를 확인한다", async () => {
    const destroy = vi.fn();
    const requestAdapter = vi.fn(async () => ({}));
    const createContext = vi.fn(async () => ({ destroy }));
    const providers: unknown[] = [];
    const result = await openBrowserInference({
      probe: { resolveMl: () => ({ createContext }), resolveGpu: () => ({ requestAdapter }) },
      async createSession(options) {
        providers.push(options.executionProviders);
        if (providers.length === 1) throw new Error("op unsupported");
        return "ort";
      },
      cpu: async () => "cpu",
    });
    expect(createContext).toHaveBeenCalledWith(expect.objectContaining({ deviceType: "npu" }));
    expect(destroy).toHaveBeenCalledOnce();
    expect(requestAdapter).toHaveBeenCalledOnce();
    expect(providers).toEqual([[expect.objectContaining({ name: "webnn" })], [expect.objectContaining({ name: "webgpu" })]]);
    expect(result).toEqual({ backend: "webgpu", session: "ort" });
  });

  it("권한 거부·어댑터 부재·WebGL 손실·SIMD 미지원은 순서대로 강등한다", async () => {
    const deps: BrowserProbe = {
      resolveMl() { throw new Error("blocked"); },
      resolveGpu: () => ({ requestAdapter: async () => null }),
      hasWebGl2: () => true, validateWasm: () => true,
    };
    const open = async (backend: string) => backend;
    expect((await openBrowserAccelerator(open, deps)).backend).toBe("webgl2");
    const noGl = { ...deps, hasWebGl2: () => false };
    expect((await openBrowserAccelerator(open, noGl)).backend).toBe("wasm-simd");
    expect((await openBrowserAccelerator(open, { ...noGl, validateWasm: () => false })).backend).toBe("cpu");
  });

  it("취소된 세션은 다음 백엔드에서 재실행하지 않는다", async () => {
    const open = vi.fn(async () => 1);
    await expect(openBrowserAccelerator(open, {}, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(open).not.toHaveBeenCalled();
  });
});
