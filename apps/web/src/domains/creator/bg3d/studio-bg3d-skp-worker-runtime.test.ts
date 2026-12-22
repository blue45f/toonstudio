// @vitest-environment node

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { create as createSkpBuilder } from "openskp";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getReadyScene3dWasmKernel,
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

// 실제 런타임이 openskp 를 동적 import 로 불러올 때의 실패 경로와 WASM64 사전 예열/폴백 경로를 증명한다.
// 성공 경로(실제 모듈을 한 번만 불러와 재사용)는 studio-bg3d-skp-converter.test.ts 가 실제 openskp 로 다룬다.

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WASM64_PATH = path.resolve(
  THIS_DIR,
  "../../../../public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
);

/** 모듈 레지스트리를 비운 뒤 런타임과 계약을 같은 레지스트리에서 불러와 오류 클래스 판정(instanceof)이 맞게 한다. */
async function freshModules() {
  vi.resetModules();
  const contract = await import("./studio-bg3d-skp-contract");
  const runtime = await import("./studio-bg3d-skp-worker-runtime");
  return { contract, runtime };
}

function makeSimpleSkpBytes(): Uint8Array {
  const builder = createSkpBuilder();
  builder.addFace([
    [0, 0, 0],
    [100, 0, 0],
    [100, 100, 0],
    [0, 100, 0],
  ]);
  return builder.toBytes();
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("실패해야 하는 호출이 성공했습니다.");
}

afterEach(() => {
  vi.doUnmock("openskp");
  vi.doUnmock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader");
  resetScene3dWasmKernelCache(null);
});

describe("loadStudioBg3dOpenSkpModule", () => {
  it("fails honestly with converter-unavailable, keeping the cause, when the openskp chunk cannot be loaded", async () => {
    vi.doMock("openskp", () => {
      throw new Error("chunk 404");
    });
    const { contract, runtime } = await freshModules();
    const error = await rejectionOf(runtime.loadStudioBg3dOpenSkpModule());
    expect(error).toBeInstanceOf(contract.StudioBg3dSkpConverterUnavailableError);
    if (!(error instanceof contract.StudioBg3dSkpConverterUnavailableError)) return;
    expect(error.code).toBe("skp-converter-unavailable");
    expect(error.reason).toBe("loader-failed");
    expect(error.cause).toBeDefined();
  });

  it("rejects a module that does not expose the conversion API instead of trusting the import", async () => {
    // vitest 의 모듈 모의는 정의하지 않은 export 를 읽으면 던지므로, 있어야 할 이름을 함수가 아닌 값으로 둔다.
    vi.doMock("openskp", () => ({ buildScene: () => ({}), toGLB: "not a function", parseSkp: () => ({}) }));
    const { contract, runtime } = await freshModules();
    const error = await rejectionOf(runtime.loadStudioBg3dOpenSkpModule());
    expect(error).toBeInstanceOf(contract.StudioBg3dSkpConverterUnavailableError);
    if (!(error instanceof contract.StudioBg3dSkpConverterUnavailableError)) return;
    expect(error.reason).toBe("converter-api-mismatch");
  });

  it("does not cache a failed load, so the next request tries again", async () => {
    let attempts = 0;
    vi.doMock("openskp", () => {
      attempts += 1;
      if (attempts === 1) throw new Error("network down");
      return {
        buildScene: () => ({}), toGLB: () => new Uint8Array(0), parseSkp: () => ({}),
        buildInstancedScene: undefined, toInstancedGLB: undefined,
      };
    });
    const { runtime } = await freshModules();
    await expect(runtime.loadStudioBg3dOpenSkpModule()).rejects.toThrow();
    const loaded = await runtime.loadStudioBg3dOpenSkpModule();
    expect(typeof loaded.buildScene).toBe("function");
    expect(attempts).toBe(2);
    // 성공한 로드는 다시 부르지 않고 재사용한다.
    expect(await runtime.loadStudioBg3dOpenSkpModule()).toBe(loaded);
    expect(attempts).toBe(2);
  });
});

describe("OpenSKP worker runtime WASM64 warmup", () => {
  it("deduplicates preloadScene3dWasmKernel via module-cached promise and awaits it before conversion completes", async () => {
    const events: string[] = [];
    let releasePreload!: () => void;
    const preload = vi.fn(
      () =>
        new Promise<Scene3dWasmKernel | null>((resolve) => {
          events.push("preload:start");
          releasePreload = () => {
            events.push("preload:done");
            resolve(null);
          };
        }),
    );

    vi.doMock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader", async (orig) => {
      const actual = await orig<typeof import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader")>();
      return {
        ...actual,
        getReadyScene3dWasmKernel: () => null,
        preloadScene3dWasmKernel: preload,
      };
    });

    const { runtime } = await freshModules();
    const p1 = runtime.warmupStudioBg3dSkpWasmKernel();
    const p2 = runtime.warmupStudioBg3dSkpWasmKernel();
    expect(p1).toBe(p2);
    await vi.waitFor(() => expect(preload).toHaveBeenCalledTimes(1));
    releasePreload();
    await expect(p1).resolves.toBeNull();
    // 이후 호출도 캐시된 프로미스를 재사용해 중복 호출하지 않는다.
    await expect(runtime.warmupStudioBg3dSkpWasmKernel()).resolves.toBeNull();
    expect(preload).toHaveBeenCalledTimes(1);

    runtime.resetStudioBg3dSkpModuleCacheForTests();
    const conversion = runtime.runStudioBg3dSkpConversion(makeSimpleSkpBytes(), {
      execution: "worker",
      maxBytes: 16 * 1024 * 1024,
      hooks: {
        onStage: (progress) => {
          events.push(`stage:${progress.stage}`);
        },
      },
    });
    await vi.waitFor(() => expect(preload).toHaveBeenCalledTimes(2));
    releasePreload();
    const result = await conversion;
    expect(result.glb.byteLength).toBeGreaterThan(0);
    expect(result.report.counts.triangles).toBe(2);
    expect(events.indexOf("preload:done")).toBeGreaterThan(-1);
    expect(events.indexOf("preload:done")).toBeLessThan(events.indexOf("stage:optimizing"));
  });

  it("falls back cleanly to JS without throwing when WASM64 preload rejects or throws synchronously", async () => {
    let calls = 0;
    const failingPreload = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error("fetch unavailable in node"));
      return Promise.resolve(null);
    });
    vi.doMock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader", async (orig) => {
      const actual = await orig<typeof import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader")>();
      return {
        ...actual,
        getReadyScene3dWasmKernel: () => null,
        preloadScene3dWasmKernel: failingPreload,
      };
    });

    const { runtime } = await freshModules();
    // 첫 실패 예열은 예외 없이 null로 수렴하며 모듈 캐시로 동일 워커 내 중복 예열을 막는다.
    await expect(runtime.warmupStudioBg3dSkpWasmKernel()).resolves.toBeNull();
    await expect(runtime.warmupStudioBg3dSkpWasmKernel()).resolves.toBeNull();
    expect(failingPreload).toHaveBeenCalledTimes(1);

    // 변환 실행도 WASM64 실패와 무관하게 JS 결정적 경로로 정상 완료된다.
    const result = await runtime.runStudioBg3dSkpConversion(makeSimpleSkpBytes(), {
      execution: "worker",
      maxBytes: 16 * 1024 * 1024,
    });
    expect(result.glb.byteLength).toBeGreaterThan(0);
    expect(result.report.counts.triangles).toBe(2);

    // 동기 throw도 안전하게 null로 폴백한다.
    runtime.resetStudioBg3dSkpModuleCacheForTests();
    failingPreload.mockImplementationOnce(() => {
      throw new Error("sync fetch error");
    });
    const beforeSync = failingPreload.mock.calls.length;
    await expect(runtime.warmupStudioBg3dSkpWasmKernel()).resolves.toBeNull();
    await expect(runtime.warmupStudioBg3dSkpWasmKernel()).resolves.toBeNull();
    expect(failingPreload).toHaveBeenCalledTimes(beforeSync + 1);
  });

  it("activates a real WASM64 kernel during runStudioBg3dSkpConversion so SKP dedup and topology analysis execute on WASM64", async () => {
    const wasmBytes = new Uint8Array(readFileSync(WASM64_PATH));
    const loadedKernels: Scene3dWasmKernel[] = [];
    vi.doMock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader", async (orig) => {
      const actual = await orig<typeof import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader")>();
      return {
        ...actual,
        preloadScene3dWasmKernel: vi.fn(async () => {
          const kernel = await actual.loadScene3dWasmKernelFromBytes(wasmBytes, {
            expectMemory64: true,
            registerReady: true,
          });
          loadedKernels.push(kernel);
          return kernel;
        }),
      };
    });

    const { runtime } = await freshModules();
    const loaderInFreshRegistry = await import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader");
    expect(loaderInFreshRegistry.getReadyScene3dWasmKernel()).toBeNull();
    try {
      const result = await runtime.runStudioBg3dSkpConversion(makeSimpleSkpBytes(), {
        execution: "worker",
        maxBytes: 16 * 1024 * 1024,
      });
      expect(result.glb.byteLength).toBeGreaterThan(0);
      expect(result.report.counts.triangles).toBe(2);
      const ready = loaderInFreshRegistry.getReadyScene3dWasmKernel();
      expect(ready).not.toBeNull();
      expect(ready?.memory64Active).toBe(true);
    } finally {
      for (const kernel of loadedKernels) kernel.dispose();
      loaderInFreshRegistry.resetScene3dWasmKernelCache(null);
    }
  });
});

// 미사용 import 방지용 타입 앵커가 아닌 실제 외부 로더 기준 상태 검증
describe("wasm64 loader baseline check", () => {
  it("loads memory64 kernel directly and clears singleton cleanly", async () => {
    const bytes = new Uint8Array(readFileSync(WASM64_PATH));
    const kernel = await loadScene3dWasmKernelFromBytes(bytes, {
      expectMemory64: true,
      registerReady: true,
    });
    try {
      expect(getReadyScene3dWasmKernel()).toBe(kernel);
      expect(kernel.memory64Active).toBe(true);
    } finally {
      kernel.dispose();
      resetScene3dWasmKernelCache(null);
    }
  });
});
