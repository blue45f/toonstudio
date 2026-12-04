import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getCachedStudioWasmSuiteRuntime,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
} from "./studio-wasm64-drawing-tools-bridge";
import {
  tryWasmAlphaLockRgba,
  tryWasmBoxBlurRgbF32,
  tryWasmCielabToSrgbBatch,
  tryWasmColorRangeMaskRedmean,
  tryWasmColorToAlphaInPlace,
  tryWasmComputeHistogram256,
  tryWasmExpandDihedralSymmetryPoints,
  tryWasmGeometricDistortRgba,
  tryWasmGrabCutSegment,
  tryWasmLassoPolygonMask,
  tryWasmMeshLiquifyPoints,
  tryWasmMixPigmentsKm38,
  tryWasmQuantizeImageTraceLayers,
  tryWasmRgbLut256InPlace,
  tryWasmShrinkSelectionMask,
  tryWasmSmoothPolylineAroundAnchor,
  tryWasmSoftFalloffStampRgba,
  tryWasmSpatialPixelFilterRgba,
  tryWasmSrgbToCielabBatch,
  tryWasmTonalColorOpInPlace,
} from "./studio-wasm64-production-drawing-bridge";
import type { StudioWasm64ExtendedSuiteRuntime } from "./wasm64-extended-suite-types";

const MEMORY64_WASM_PATH = path.resolve(
  import.meta.dirname,
  "../../../../public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

describe("Studio Native wasm64 (memory64) Production Drawing Tools Bridge", () => {
  let suite: StudioWasm64ExtendedSuiteRuntime;

  beforeAll(async () => {
    const bytes = new Uint8Array(readFileSync(MEMORY64_WASM_PATH));
    const telemetry = await attachStudioWasmDrawingToolsFromBytes(bytes, {
      wasmUrl: "/wasm/studio-wasm64-extended-suite-memory64.wasm",
    });
    expect(telemetry.wasmReady).toBe(true);
    const attached = getCachedStudioWasmSuiteRuntime();
    expect(attached).not.toBeNull();
    suite = attached!;
  });

  afterAll(() => {
    resetStudioWasmDrawingToolsBridge();
  });

  it("loads memory64 (64-bit pointer) runtime with production drawing capability metadata", () => {
    const meta = suite.getMetadata();
    expect(meta.addressBits).toBe(64);
    expect(meta.memory64Active).toBe(true);
    expect(meta.drawingToolsProCapabilitiesMask).toBe(0x01ff);
  });

  it("executes brush promotion, soft falloff, selection, fill, and segmentation over wasm64", () => {
    const km = tryWasmMixPigmentsKm38([0, 71, 171, 255], [255, 211, 0, 255], 0.5, 1, 1);
    expect(km).not.toBeNull();
    expect(km![1]).toBeGreaterThan(km![0]);

    const stamp = tryWasmSoftFalloffStampRgba(2.4, 33, 1, true, null);
    expect(stamp?.length).toBe(35 * 35 * 4);
    expect(stamp![(17 * 35 + 17) * 4 + 3]).toBe(255);

    const rgba = new Uint8ClampedArray([
      250, 20, 20, 255,
      10, 240, 30, 255,
      255, 255, 255, 255,
      20, 20, 240, 255,
    ]);
    const redMask = tryWasmColorRangeMaskRedmean(rgba, 2, 2, 250, 20, 20, 40, false, true);
    expect(redMask?.[0]).toBe(255);
    expect(redMask?.[1]).toBe(0);

    const lasso = tryWasmLassoPolygonMask(
      new Float32Array([1, 1, 7, 1, 7, 7, 1, 7]),
      8,
      8,
      false,
    );
    expect(lasso?.coveredPixels).toBeGreaterThan(0);

    const c2aBuf = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    expect(tryWasmColorToAlphaInPlace(c2aBuf, 255, 255, 255, 1)).toBe(true);
    expect(c2aBuf[3]).toBe(0);
    expect(c2aBuf[7]).toBe(255);

    const locked = tryWasmAlphaLockRgba(
      new Uint8ClampedArray([10, 20, 30, 0, 10, 20, 30, 128]),
      new Uint8ClampedArray([10, 20, 30, 0, 10, 20, 30, 128]),
      new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 128]),
    );
    expect(locked?.changedPixelCount).toBe(1);
    expect(locked?.pixels[3]).toBe(0);
    expect(locked?.pixels[7]).toBe(128);

    const shrinkImg = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const idx = (y * 8 + x) * 4;
        const inside = x >= 2 && x <= 5 && y >= 2 && y <= 5;
        shrinkImg[idx] = inside ? 20 : 255;
        shrinkImg[idx + 1] = inside ? 20 : 255;
        shrinkImg[idx + 2] = inside ? 20 : 255;
        shrinkImg[idx + 3] = 255;
      }
    }
    const fullLasso = new Uint8Array(64).fill(255);
    const shrunk = tryWasmShrinkSelectionMask(
      shrinkImg,
      fullLasso,
      null,
      8,
      8,
      (30 & 0xff) | (1 << 16),
      4,
    );
    expect(shrunk?.selectedPixelCount).toBe(16);

    const grabRgb = new Uint8Array(8 * 8 * 3);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const o = (y * 8 + x) * 3;
        const fg = x >= 2 && x <= 5 && y >= 2 && y <= 5;
        grabRgb[o] = fg ? 240 : 10;
        grabRgb[o + 1] = fg ? 30 : 20;
        grabRgb[o + 2] = fg ? 30 : 230;
      }
    }
    const grab = tryWasmGrabCutSegment(grabRgb, 8, 8, 1, 1, 6, 6, 3, 0x9e3779b9);
    expect(grab?.length).toBe(64);
  });

  it("executes tonal, spatial filter, CIELAB, blur, histogram, vector, distort, liquify, and trace over wasm64", () => {
    const lut = new Uint8Array(768);
    for (let i = 0; i < 256; i += 1) {
      lut[i] = 255 - i;
      lut[256 + i] = 255 - i;
      lut[512 + i] = 255 - i;
    }
    const px = new Uint8ClampedArray([10, 100, 200, 255]);
    expect(tryWasmRgbLut256InPlace(px, lut, false)).toBe(true);
    expect([px[0], px[1], px[2]]).toEqual([245, 155, 55]);

    const lab = tryWasmSrgbToCielabBatch(px);
    expect(lab?.length).toBe(3);
    const roundtrip = tryWasmCielabToSrgbBatch(lab!, px);
    expect(roundtrip?.length).toBe(4);
    expect(Math.abs(roundtrip![0]! - 245)).toBeLessThanOrEqual(1);

    const img = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < img.length; i += 4) {
      img[i] = (i * 7) & 0xff;
      img[i + 1] = (i * 13) & 0xff;
      img[i + 2] = (i * 29) & 0xff;
      img[i + 3] = 255;
    }
    expect(tryWasmTonalColorOpInPlace(img, 16, 16, 0, [10, 0, -10, 5, 0, -5, 0, 0, 0, 1])).toBe(
      true,
    );

    const clouds = tryWasmSpatialPixelFilterRgba(img, 16, 16, 5, [24, 42, 0.65, 0]);
    expect(clouds?.length).toBe(16 * 16 * 4);

    const blurDst = new Float32Array(16 * 16 * 4);
    expect(tryWasmBoxBlurRgbF32(img, blurDst, 16, 16, 2)).toBe(true);

    const hist = tryWasmComputeHistogram256(img, 16, 16, 0, 1);
    expect(hist?.sampledPixels).toBe(256);

    const poly = new Float64Array([0, 0, 2, 1, 4, 8, 6, 1, 8, 0, 10, 0]);
    const smoothed = tryWasmSmoothPolylineAroundAnchor(poly, 2, 0.8, 3);
    expect(smoothed?.length).toBe(poly.length);

    const sym = tryWasmExpandDihedralSymmetryPoints(
      new Float64Array([10, 2, 14, 4]),
      0,
      0,
      6,
      true,
      true,
    );
    expect(sym?.length).toBe(12 * 4);

    const warped = tryWasmGeometricDistortRgba(img, 16, 16, 0, 0.4, 8);
    expect(warped?.length).toBe(16 * 16 * 4);

    const liq = tryWasmMeshLiquifyPoints(
      new Float64Array([10, 10, 50, 50]),
      12,
      12,
      8,
      8,
      20,
      0.7,
      0,
    );
    expect(liq?.[0]).not.toBe(10);

    const traced = tryWasmQuantizeImageTraceLayers(img, 16, 16, 4, false, 180, 1);
    expect(traced?.length).toBeGreaterThan(0);

    expect(suite.getArenaStats().activeAllocations).toBe(0);
    expect(suite.getArenaStats().liveAllocatedBytes).toBe(0);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThan(10);
  });
});
