/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";
import { normalizeStudioBg3dRgbaReadback } from "./studio-bg3d-readback-normalize";

function webgpuRows(width: number, height: number): Uint8Array {
  const tightRowBytes = width * 4;
  const stride = Math.ceil(tightRowBytes / 256) * 256;
  const bytes = new Uint8Array((height - 1) * stride + tightRowBytes);
  for (let y = 0; y < height; y += 1) {
    bytes.fill(y + 1, y * stride, y * stride + tightRowBytes);
    if (y < height - 1) bytes.fill(0xee, y * stride + tightRowBytes, (y + 1) * stride);
  }
  return bytes;
}

describe("normalizeStudioBg3dRgbaReadback", () => {
  it.each([63, 64, 65, 257, 375])(
    "removes WebGPU row padding at the %ipx regression width",
    (width) => {
      const height = 3;
      const result = normalizeStudioBg3dRgbaReadback({
        width,
        height,
        rgba: webgpuRows(width, height),
      });
      const rowBytes = width * 4;

      expect(result).toHaveLength(width * height * 4);
      expect(new Set(result.subarray(0, rowBytes))).toEqual(new Set([1]));
      expect(new Set(result.subarray(rowBytes, rowBytes * 2))).toEqual(new Set([2]));
      expect(new Set(result.subarray(rowBytes * 2))).toEqual(new Set([3]));
      expect(result).not.toContain(0xee);
    }
  );

  it("normalizes bottom-up WebGL rows to the same top-down contract", () => {
    const bottomUp = Uint8Array.from([
      0, 0, 255, 255,
      255, 0, 0, 255,
    ]);

    expect(
      normalizeStudioBg3dRgbaReadback({ width: 1, height: 2, rgba: bottomUp, flipY: true })
    ).toEqual(Uint8ClampedArray.from([
      255, 0, 0, 255,
      0, 0, 255, 255,
    ]));
  });

  it("always returns a fresh tightly packed clamped array", () => {
    const source = new Uint8ClampedArray([1, 2, 3, 4]);
    const result = normalizeStudioBg3dRgbaReadback({ width: 1, height: 1, rgba: source });

    expect(result).toEqual(source);
    expect(result).not.toBe(source);
    result[0] = 255;
    expect(source[0]).toBe(1);
  });

  it("accepts an explicit valid row stride", () => {
    const source = Uint8Array.from([
      1, 2, 3, 4, 99, 99, 99, 99,
      5, 6, 7, 8,
    ]);

    expect(
      normalizeStudioBg3dRgbaReadback({
        width: 1,
        height: 2,
        rgba: source,
        rowStrideBytes: 8,
      })
    ).toEqual(Uint8ClampedArray.from([1, 2, 3, 4, 5, 6, 7, 8]));
  });

  it.each([
    { width: 0, height: 1, rgba: new Uint8Array(4) },
    { width: 1, height: 1.5, rgba: new Uint8Array(4) },
    { width: 1, height: 1, rgba: new Uint16Array(4) },
    { width: 1, height: 2, rgba: new Uint8Array(7) },
    { width: 2, height: 1, rgba: new Uint8Array(8), rowStrideBytes: 4 },
    { width: 1, height: 1, rgba: new Uint8Array(4), flipY: "yes" },
    {
      width: STUDIO_BG3D_LT_RENDER_MAX_PIXELS + 1,
      height: 1,
      rgba: new Uint8Array(),
    },
  ])("rejects malformed or over-budget layouts: %#", (input) => {
    expect(() =>
      normalizeStudioBg3dRgbaReadback(
        input as Parameters<typeof normalizeStudioBg3dRgbaReadback>[0]
      )
    ).toThrow();
  });
});

function readWasm64Bytes(): Uint8Array {
  const binaryPath = path.join(
    path.resolve(process.cwd()),
    "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm"
  );
  expect(existsSync(binaryPath)).toBe(true);
  const raw = readFileSync(binaryPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function wrapExportCounter(
  kernel: Scene3dWasmKernel,
  exportName: string
): { readonly kernel: Scene3dWasmKernel; readonly getCalls: () => number } {
  const baseRaw = kernel.getRawAccess();
  const originalFn = baseRaw.exports[exportName];
  if (typeof originalFn !== "function") {
    throw new Error(`Missing WASM export: ${exportName}`);
  }
  let calls = 0;
  const wrappedExports: WebAssembly.Exports = {
    ...baseRaw.exports,
    [exportName]: (...args: readonly unknown[]) => {
      calls += 1;
      return Reflect.apply(originalFn, undefined, args);
    },
  };
  const wrappedRaw = { ...baseRaw, exports: wrappedExports };
  return {
    kernel: { ...kernel, getRawAccess: () => wrappedRaw },
    getCalls: () => calls,
  };
}

function patternedPaddedRows(width: number, height: number, stride: number): Uint8Array {
  const tight = width * 4;
  const backing = new Uint8Array((height - 1) * stride + tight + 7);
  const bytes = backing.subarray(7);
  bytes.fill(0xee);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = y * stride + x * 4;
      bytes[o] = (x * 13 + y * 5) & 255;
      bytes[o + 1] = (x * 7 + y * 17) & 255;
      bytes[o + 2] = (x * 3 + y * 29 + 11) & 255;
      // 투명 픽셀에도 비영 RGB를 넣어 RGB 0 덮어쓰기가 없는지 검증한다.
      bytes[o + 3] = (x + y) % 5 === 0 ? 0 : 255;
    }
  }
  return bytes;
}

describe("normalizeStudioBg3dRgbaReadback WASM64 SIMD128 byte-exact parity", () => {
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    resetScene3dWasmKernelCache(null);
    kernel64.dispose();
  });

  it("matches TS reference byte-for-byte (0/255 diff) across 256B WebGPU alignment, custom stride, tight rows, and flipY", () => {
    const counter = wrapExportCounter(kernel64, "wasm_scene3d_normalize_webgpu_rgba_readback");
    let expectedCalls = 0;

    for (const width of [1, 63, 64, 65, 127, 128, 129, 257, 375]) {
      const height = 5;
      const tight = width * 4;
      const webgpuStride = Math.ceil(tight / 256) * 256;
      const webgpuBuf = patternedPaddedRows(width, height, webgpuStride);
      const tightBuf = new Uint8ClampedArray(patternedPaddedRows(width, height, tight));
      const customStride = tight + 17;
      const customBuf = patternedPaddedRows(width, height, customStride);

      const inputs = [
        { width, height, rgba: webgpuBuf, flipY: false },
        { width, height, rgba: webgpuBuf, flipY: true },
        { width, height, rgba: tightBuf, flipY: false },
        { width, height, rgba: tightBuf, flipY: true },
        { width, height, rgba: customBuf, rowStrideBytes: customStride, flipY: false },
        { width, height, rgba: customBuf, rowStrideBytes: customStride, flipY: true },
      ];

      for (const payload of inputs) {
        resetScene3dWasmKernelCache(null);
        const tsOut = normalizeStudioBg3dRgbaReadback(payload);

        resetScene3dWasmKernelCache(counter.kernel);
        const defaultOut = normalizeStudioBg3dRgbaReadback(payload);
        expect(defaultOut).toEqual(tsOut);
        const callsBeforePrefer = counter.getCalls();

        const wasmOut = normalizeStudioBg3dRgbaReadback({ ...payload, preferWasm: true });
        expectedCalls += 1;

        expect(counter.getCalls()).toBe(callsBeforePrefer + 1);
        expect(wasmOut).toEqual(tsOut);
        expect(wasmOut).toBeInstanceOf(Uint8ClampedArray);
        expect(wasmOut).not.toBe(payload.rgba);
      }
    }

    // height=1 with explicit larger stride
    const singleRow = Uint8Array.from([10, 20, 30, 0]);
    resetScene3dWasmKernelCache(null);
    const tsSingle = normalizeStudioBg3dRgbaReadback({
      width: 1,
      height: 1,
      rgba: singleRow,
      rowStrideBytes: 256,
      flipY: true,
    });
    resetScene3dWasmKernelCache(counter.kernel);
    const wasmSingle = normalizeStudioBg3dRgbaReadback({
      width: 1,
      height: 1,
      rgba: singleRow,
      rowStrideBytes: 256,
      flipY: true,
      preferWasm: true,
    });
    expectedCalls += 1;
    expect(wasmSingle).toEqual(tsSingle);

    expect(counter.getCalls()).toBe(expectedCalls);
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("preserves fail-closed error contracts when WASM64 is active", () => {
    resetScene3dWasmKernelCache(kernel64);
    expect(() =>
      normalizeStudioBg3dRgbaReadback({
        width: 1,
        height: 2,
        rgba: new Uint8Array(8),
        rowStrideBytes: 8,
        preferWasm: true,
      })
    ).toThrow(RangeError);
    expect(() =>
      normalizeStudioBg3dRgbaReadback({
        width: 1,
        height: 1,
        rgba: new Uint16Array(4) as unknown as Uint8Array,
        preferWasm: true,
      })
    ).toThrow(TypeError);
    expect(() =>
      normalizeStudioBg3dRgbaReadback({
        width: STUDIO_BG3D_LT_RENDER_MAX_PIXELS + 1,
        height: 1,
        rgba: new Uint8Array(),
        preferWasm: true,
      })
    ).toThrow(RangeError);
  });
});
