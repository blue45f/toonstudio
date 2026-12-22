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
import {
  STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS,
  extractStudioBg3dLtDepthEdgeChannels,
  extractStudioBg3dLtDepthEdges,
} from "./studio-bg3d-lt-depth-edges";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

function depthImage(
  width: number,
  height: number,
  sample: (x: number, y: number) => number
): Float32Array {
  return Float32Array.from({ length: width * height }, (_, index) =>
    sample(index % width, Math.floor(index / width))
  );
}

describe("extractStudioBg3dLtDepthEdges", () => {
  it("keeps an occlusion contour on the foreground surface without a far-side halo", () => {
    const width = 7;
    const height = 5;
    const depth = depthImage(width, height, (x) => (x < 3 ? 0.25 : 0.75));
    const response = extractStudioBg3dLtDepthEdges({
      width,
      height,
      depth,
      includeCreases: false,
    });

    for (let y = 1; y < height - 1; y += 1) {
      expect(response[y * width + 2]).toBeGreaterThan(0);
      expect(response[y * width + 3]).toBe(0);
    }
  });

  it("cancels constant depth slopes instead of turning a planar surface into line art", () => {
    const width = 9;
    const height = 7;
    const depth = depthImage(width, height, (x, y) => 0.15 + x * 0.035 + y * 0.01);
    const response = extractStudioBg3dLtDepthEdges({
      width,
      height,
      depth,
      includeCreases: false,
    });

    expect(response.every((value) => value === 0)).toBe(true);
  });

  it.each([20, 1000, 100000])("scales orthographic slopes and near-plane steps consistently (far %s)", (farMeters) => {
    const width = 9;
    const height = 7;
    const depthProjection = { kind: "orthographic" as const, nearMeters: 0, farMeters };
    const input = { width, height, depthProjection, includeCreases: true };
    const ramp = depthImage(width, height, (x, y) => (x + y) / farMeters);
    expect(extractStudioBg3dLtDepthEdges({ ...input, depth: ramp }).some(Boolean)).toBe(false);
    const step = depthImage(width, height, (x) => x < 4 ? 0 : 1 / farMeters);
    const edges = extractStudioBg3dLtDepthEdges({ ...input, depth: step });
    expect(edges[3 * width + 3]).toBe(255);
    expect(edges[3 * width + 4]).toBe(0);
  });

  it("compensates compressed far-device-depth steps while remaining bounded", () => {
    const width = 7;
    const height = 5;
    const depth = depthImage(width, height, (x) => (x < 3 ? 0.99 : 0.995));
    const response = extractStudioBg3dLtDepthEdges({
      width,
      height,
      depth,
      includeCreases: false,
    });

    expect(response[2 * width + 2]).toBeGreaterThan(100);
    expect(response[2 * width + 3]).toBe(0);
    expect(Math.max(...response)).toBeLessThanOrEqual(255);
  });

  it("adds second-order form cues only when crease extraction is requested", () => {
    const width = 7;
    const height = 5;
    const depth = depthImage(width, height, (x) => {
      const offset = x - 3;
      return 0.35 + offset * offset * 0.002;
    });
    const outlineOnly = extractStudioBg3dLtDepthEdges({
      width,
      height,
      depth,
      includeCreases: false,
    });
    const withCreases = extractStudioBg3dLtDepthEdges({
      width,
      height,
      depth,
      includeCreases: true,
    });

    expect(withCreases[2 * width + 3]).toBeGreaterThan(outlineOnly[2 * width + 3]);
  });

  it("is deterministic and never mutates or aliases the caller's depth buffer", () => {
    const depth = depthImage(5, 5, (x, y) => (x + y < 4 ? 0.2 : 0.8));
    const before = depth.slice();
    const input = { width: 5, height: 5, depth, includeCreases: true };
    const first = extractStudioBg3dLtDepthEdges(input);
    const second = extractStudioBg3dLtDepthEdges(input);

    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(depth).toEqual(before);
    first[6] = 0;
    expect(depth).toEqual(before);
  });

  it("fails closed for malformed shapes, samples, options, and pixel budgets", () => {
    const valid = {
      width: 1,
      height: 1,
      depth: new Float32Array([0.5]),
      includeCreases: false,
    };
    expect(() =>
      extractStudioBg3dLtDepthEdges(null as unknown as typeof valid)
    ).toThrow(TypeError);
    expect(() => extractStudioBg3dLtDepthEdges({ ...valid, width: 0 })).toThrow(RangeError);
    expect(() => extractStudioBg3dLtDepthEdges({ ...valid, height: 1.5 })).toThrow(RangeError);
    expect(() =>
      extractStudioBg3dLtDepthEdges({ ...valid, depth: new Float32Array(2) })
    ).toThrow(/length/u);
    expect(() =>
      extractStudioBg3dLtDepthEdges({
        ...valid,
        depth: new Float64Array([0.5]) as unknown as Float32Array,
      })
    ).toThrow(TypeError);
    expect(() =>
      extractStudioBg3dLtDepthEdges({
        ...valid,
        depth: new Float32Array([Number.NaN]),
      })
    ).toThrow(/finite/u);
    expect(() =>
      extractStudioBg3dLtDepthEdges({ ...valid, depth: new Float32Array([1.01]) })
    ).toThrow(/normalized/u);
    expect(() =>
      extractStudioBg3dLtDepthEdges({
        ...valid,
        includeCreases: "yes" as unknown as boolean,
      })
    ).toThrow(/includeCreases/u);
    expect(() =>
      extractStudioBg3dLtDepthEdges({
        width: STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS + 1,
        height: 1,
        depth: new Float32Array(),
        includeCreases: false,
      })
    ).toThrow(/pixel budget/u);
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

function pseudoRandomDepth(width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  let state = 0x51a7_3c9d;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      const idx = y * width + x;
      if (x < width / 4) {
        out[idx] = 0.08 + x * 0.012 + y * 0.004;
      } else if (x < width / 2) {
        const dx = x - width * 0.375;
        out[idx] = Math.min(1, 0.35 + dx * dx * 0.0018 + (state & 15) * 0.0005);
      } else if (x < (width * 3) / 4) {
        out[idx] = y < height / 2 ? 0.99 : 0.995;
      } else if ((x + y) % 7 === 0) {
        out[idx] = 1;
      } else if ((x + y) % 11 === 0) {
        out[idx] = 0;
      } else {
        out[idx] = (state >>> 8) / 16_777_215;
      }
    }
  }
  return out;
}

describe("extractStudioBg3dLtDepthEdges WASM64 SIMD128 byte-exact parity", () => {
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

  it("matches TS reference byte-for-byte (0/255 diff) across perspective, orthographic, channels, and crease flags", () => {
    const width = 64;
    const height = 48;
    const depth = pseudoRandomDepth(width, height);
    const depthSnapshot = depth.slice();
    const projections = [
      undefined,
      { kind: "perspective" as const, nearMeters: 0.1, farMeters: 100 },
      { kind: "orthographic" as const, nearMeters: 0, farMeters: 20 },
      { kind: "orthographic" as const, nearMeters: 0.5, farMeters: 50.5 },
      { kind: "orthographic" as const, nearMeters: 1, farMeters: 100_000 },
    ];

    const counter = wrapExportCounter(kernel64, "wasm_scene3d_extract_lt_depth_edge_channels");

    for (const depthProjection of projections) {
      const baseInput = depthProjection
        ? { width, height, depth, depthProjection }
        : { width, height, depth };

      resetScene3dWasmKernelCache(null);
      const tsChannels = extractStudioBg3dLtDepthEdgeChannels(baseInput);
      const tsOutlineOnly = extractStudioBg3dLtDepthEdges({ ...baseInput, includeCreases: false });
      const tsWithCreases = extractStudioBg3dLtDepthEdges({ ...baseInput, includeCreases: true });

      resetScene3dWasmKernelCache(counter.kernel);
      // 기본 경로는 복사 없는 V8 네이티브로 실행해 WASM export 호출 0건을 유지한다.
      const defaultChannels = extractStudioBg3dLtDepthEdgeChannels(baseInput);
      expect(defaultChannels.contour).toEqual(tsChannels.contour);
      expect(defaultChannels.crease).toEqual(tsChannels.crease);
      expect(defaultChannels.occluded).toEqual(tsChannels.occluded);
      const callsBeforePrefer = counter.getCalls();

      const wasmChannels = extractStudioBg3dLtDepthEdgeChannels({ ...baseInput, preferWasm: true });
      const wasmOutlineOnly = extractStudioBg3dLtDepthEdges({
        ...baseInput,
        includeCreases: false,
        preferWasm: true,
      });
      const wasmWithCreases = extractStudioBg3dLtDepthEdges({
        ...baseInput,
        includeCreases: true,
        preferWasm: true,
      });

      expect(counter.getCalls()).toBe(callsBeforePrefer + 3);
      expect(wasmChannels.contour).toEqual(tsChannels.contour);
      expect(wasmChannels.crease).toEqual(tsChannels.crease);
      expect(wasmChannels.occluded).toEqual(tsChannels.occluded);
      expect(wasmOutlineOnly).toEqual(tsOutlineOnly);
      expect(wasmWithCreases).toEqual(tsWithCreases);
    }

    expect(counter.getCalls()).toBe(projections.length * 3);
    expect(kernel64.getSlabUsedBytes()).toBe(0);
    expect(depth).toEqual(depthSnapshot);
  });

  it("handles small boundaries and preserves fail-closed errors when WASM64 is active", () => {
    resetScene3dWasmKernelCache(kernel64);
    for (const [w, h] of [[1, 1], [2, 2], [2, 5], [5, 2]] as const) {
      const depth = new Float32Array(w * h).fill(0.4);
      const ch = extractStudioBg3dLtDepthEdgeChannels({ width: w, height: h, depth });
      expect(ch.contour.every((v) => v === 0)).toBe(true);
      expect(ch.crease.every((v) => v === 0)).toBe(true);
      expect(ch.occluded.every((v) => v === 0)).toBe(true);
      expect(
        extractStudioBg3dLtDepthEdges({ width: w, height: h, depth, includeCreases: true }).every(
          (v) => v === 0
        )
      ).toBe(true);
    }

    expect(() =>
      extractStudioBg3dLtDepthEdges({
        width: 4,
        height: 4,
        depth: new Float32Array(16).fill(Number.NaN),
        includeCreases: false,
        preferWasm: true,
      })
    ).toThrow(RangeError);
    expect(() =>
      extractStudioBg3dLtDepthEdgeChannels({
        width: 4,
        height: 4,
        depth: new Float32Array(16).fill(0.5),
        depthProjection: { kind: "orthographic", nearMeters: 5, farMeters: 1 },
        preferWasm: true,
      })
    ).toThrow(TypeError);
  });

  it("produces 100% byte-identical full renderStudioBg3dLtLayers output with WASM64 ON vs OFF", () => {
    const width = 48;
    const height = 36;
    const depth = pseudoRandomDepth(width, height);
    const rgba = new Uint8Array(width * height * 4);
    const normalRgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x;
        const o = idx * 4;
        const opaque = x >= 2 && x < width - 2 && y >= 2 && y < height - 2;
        rgba[o] = (x * 7 + y * 3) & 255;
        rgba[o + 1] = (x * 5 + y * 11) & 255;
        rgba[o + 2] = (x * 13 + y * 2) & 255;
        rgba[o + 3] = opaque ? 255 : 0;
        normalRgba[o] = x < width / 2 ? 128 : 230;
        normalRgba[o + 1] = y < height / 2 ? 128 : 210;
        normalRgba[o + 2] = 240;
        normalRgba[o + 3] = opaque ? 255 : 0;
      }
    }

    const configs = [
      {
        input: { width, height, rgba, depth, normalRgba },
        settings: {
          line: {
            ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
            enabled: true,
            widthPx: 2.5,
            depthEnabled: true,
            depthOutlineOnly: false,
            hiddenLineRemoval: true,
            interiorSuppression: 0.65,
            textureLineEnabled: true,
            textureLineStrength: 0.5,
            creaseAngleDegrees: 35,
          },
          tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" as const },
        },
      },
      {
        input: {
          width,
          height,
          rgba,
          depth,
          depthProjection: { kind: "orthographic" as const, nearMeters: 0.5, farMeters: 50.5 },
        },
        settings: {
          line: {
            ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
            enabled: true,
            widthPx: 1.75,
            depthEnabled: true,
            depthOutlineOnly: false,
            hiddenLineRemoval: true,
            interiorSuppression: 0.8,
            textureLineEnabled: false,
          },
          tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" as const },
        },
      },
    ];

    for (const { input, settings } of configs) {
      resetScene3dWasmKernelCache(null);
      const tsRendered = renderStudioBg3dLtLayers(input, settings);

      resetScene3dWasmKernelCache(kernel64);
      const wasmRendered = renderStudioBg3dLtLayers(input, settings);

      expect(wasmRendered.width).toBe(tsRendered.width);
      expect(wasmRendered.height).toBe(tsRendered.height);
      expect(wasmRendered.layers.map((l) => l.role)).toEqual(tsRendered.layers.map((l) => l.role));
      for (let i = 0; i < tsRendered.layers.length; i += 1) {
        expect(wasmRendered.layers[i]!.data).toEqual(tsRendered.layers[i]!.data);
      }
    }
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });
});
