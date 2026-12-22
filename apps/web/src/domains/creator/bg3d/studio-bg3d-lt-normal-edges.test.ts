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
import { extractStudioBg3dLtNormalEdges } from "./studio-bg3d-lt-normal-edges";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

function fixture() {
  const width = 8;
  const height = 6;
  const normalRgba = new Uint8Array(width * height * 4);
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const depth = new Float32Array(width * height).fill(0.5);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      normalRgba.set(x < 4 ? [128, 128, 255, 255] : [255, 128, 128, 255], (y * width + x) * 4);
    }
  }
  return { width, height, normalRgba, depth, rgba };
}

describe("LT geometry-normal creases", () => {
  it("uses the artist's crease angle and emits only one side of an equal-depth crease", () => {
    const input = fixture();
    const low = extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: 30 });
    const high = extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: 120 });
    expect(Array.from(low).filter(Boolean)).toHaveLength(input.height);
    expect(high.every((value) => value === 0)).toBe(true);
    for (let y = 0; y < input.height; y += 1) {
      expect(low[y * input.width + 3]).toBe(255);
      expect(low[y * input.width + 4]).toBe(0);
    }
  });

  it("does not create lines on constant normals, background, or behind an occlusion", () => {
    const input = fixture();
    for (let pixel = 0; pixel < input.depth.length; pixel += 1) {
      input.normalRgba.set([128, 128, 255, 255], pixel * 4);
    }
    expect(extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: 0 }).some(Boolean)).toBe(false);
    const hidden = fixture();
    for (let y = 0; y < hidden.height; y += 1) {
      for (let x = 4; x < hidden.width; x += 1) hidden.depth[y * hidden.width + x] = 0.9;
    }
    expect(extractStudioBg3dLtNormalEdges({ ...hidden, creaseAngleDegrees: 30 }).some(Boolean)).toBe(false);
    const background = fixture();
    for (let pixel = 0; pixel < background.depth.length; pixel += 1) background.normalRgba[pixel * 4 + 3] = 0;
    expect(extractStudioBg3dLtNormalEdges({ ...background, creaseAngleDegrees: 30 }).some(Boolean)).toBe(false);
  });

  it.each([20, 1000])("orthographic far %s distinguishes an occlusion from a local crease", (farMeters) => {
    const input = fixture();
    const depthProjection = { kind: "orthographic" as const, nearMeters: 0.1, farMeters };
    const edge = (back: number) => {
      const depth = Float32Array.from(input.depth, (_, i) =>
        ((i % input.width < 4 ? 5 : back) - 0.1) / (farMeters - 0.1));
      return extractStudioBg3dLtNormalEdges({ ...input, depth, depthProjection, creaseAngleDegrees: 30 });
    };
    expect(edge(10).some(Boolean)).toBe(false);
    expect(edge(5.1).filter(Boolean)).toHaveLength(input.height);
  });

  it("changes actual exported line pixels, while legacy no-normal input stays compatible", () => {
    const input = fixture();
    const before = input.normalRgba.slice();
    const settings = {
      line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, enabled: true, strength: 1,
        widthPx: 1, depthEnabled: true, depthStrength: 1, depthOutlineOnly: false,
        exteriorOutlineStrength: 0, textureLineEnabled: false, creaseAngleDegrees: 30 },
      tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" as const },
    };
    const low = renderStudioBg3dLtLayers(input, settings);
    const high = renderStudioBg3dLtLayers(input, { ...settings, line: { ...settings.line, creaseAngleDegrees: 120 } });
    expect(low.layers.find((layer) => layer.role === "main-line")?.data.some(Boolean)).toBe(true);
    expect(high.layers).toEqual([]);
    const legacy = { width: input.width, height: input.height, rgba: input.rgba, depth: input.depth };
    expect(renderStudioBg3dLtLayers(legacy, settings).layers).toEqual([]);
    expect(input.normalRgba).toEqual(before);
    expect(renderStudioBg3dLtLayers(input, { ...settings, line: { ...settings.line, depthOutlineOnly: true } }).layers).toEqual([]);
  });

  it("rejects malformed or mismatched normal payloads and invalid angles", () => {
    const input = fixture();
    expect(() => extractStudioBg3dLtNormalEdges({ ...input, normalRgba: new Uint8Array(1), creaseAngleDegrees: 30 })).toThrow(TypeError);
    expect(() => extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: Number.NaN })).toThrow(RangeError);
    expect(() => extractStudioBg3dLtNormalEdges({ ...input, width: 100_000, height: 100_000, creaseAngleDegrees: 30 })).toThrow(RangeError);
    input.depth[0] = Number.NaN;
    expect(() => extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: 30 })).toThrow(RangeError);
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

describe("extractStudioBg3dLtNormalEdges WASM64 SIMD128 byte-exact parity", () => {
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

  it("matches TS reference byte-for-byte (0/255 diff) across angles, projections, subarrays, and boundaries", () => {
    const width = 48;
    const height = 36;
    const pixels = width * height;
    const backing = new Uint8Array(pixels * 4 + 16);
    const normalRgba = backing.subarray(16);
    const depth = new Float32Array(pixels);
    let state = 0x19e3_779b;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        const idx = y * width + x;
        const o = idx * 4;
        if (x === 0 && y === 0) {
          normalRgba.set([0, 0, 0, 0], o);
          depth[idx] = 0.5;
        } else if (x === width - 1 && y === height - 1) {
          normalRgba.set([255, 255, 255, 255], o);
          depth[idx] = 1;
        } else {
          normalRgba[o] = (state >>> 24) & 255;
          normalRgba[o + 1] = (state >>> 16) & 255;
          normalRgba[o + 2] = (state >>> 8) & 255;
          normalRgba[o + 3] = (x + y) % 13 === 0 ? 0 : 255;
          depth[idx] = x < width / 2 ? 0.25 + (y % 4) * 0.002 : 0.72 + (x % 3) * 0.003;
        }
      }
    }

    const normalClamped = new Uint8ClampedArray(normalRgba);
    const angles = [0, 15, 30, 45, 60, 90, 120, 150, 180];
    const projections = [
      undefined,
      { kind: "perspective" as const, nearMeters: 0.1, farMeters: 200 },
      { kind: "orthographic" as const, nearMeters: 0, farMeters: 50 },
      { kind: "orthographic" as const, nearMeters: 0.1, farMeters: 1000 },
    ];
    const counter = wrapExportCounter(kernel64, "wasm_scene3d_extract_lt_normal_edges");

    for (const depthProjection of projections) {
      for (const creaseAngleDegrees of angles) {
        const buf = creaseAngleDegrees % 30 === 0 ? normalRgba : normalClamped;
        const payload = depthProjection
          ? { width, height, normalRgba: buf, depth, depthProjection, creaseAngleDegrees }
          : { width, height, normalRgba: buf, depth, creaseAngleDegrees };

        resetScene3dWasmKernelCache(null);
        const tsOut = extractStudioBg3dLtNormalEdges(payload);

        resetScene3dWasmKernelCache(counter.kernel);
        const wasmOut = extractStudioBg3dLtNormalEdges(payload);

        expect(wasmOut).toEqual(tsOut);
      }
    }

    expect(counter.getCalls()).toBe(projections.length * angles.length);
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("preserves all fail-closed validation errors when WASM64 is active", () => {
    resetScene3dWasmKernelCache(kernel64);
    const input = fixture();
    expect(() =>
      extractStudioBg3dLtNormalEdges({ ...input, normalRgba: new Uint8Array(1), creaseAngleDegrees: 30 })
    ).toThrow(TypeError);
    expect(() => extractStudioBg3dLtNormalEdges({ ...input, creaseAngleDegrees: 181 })).toThrow(RangeError);
    expect(() =>
      extractStudioBg3dLtNormalEdges({
        ...input,
        depthProjection: { kind: "perspective", nearMeters: 0, farMeters: 10 },
        creaseAngleDegrees: 30,
      })
    ).toThrow(TypeError);
  });
});
