/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  attachStudioWasmDrawingToolsFromBytes,
  getCachedStudioWasmSuiteRuntime,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "./studio-wasm64-drawing-tools-bridge";
import { applyGlow, normalizeGlow } from "../../workspace/glow";
import {
  tryWasmAlphaLockRgba,
  tryWasmApplyGlowBloomInPlace,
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

const MEMORY64_WASM_PATH = resolve(
  __dirname,
  "../../../../../public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

describe("Studio Wave-5 Native wasm64 (memory64) Production Drawing Tools Bridge", () => {
  let suite: StudioWasm64ExtendedSuiteRuntime;

  beforeAll(async () => {
    const bytes = new Uint8Array(readFileSync(MEMORY64_WASM_PATH));
    await attachStudioWasmDrawingToolsFromBytes(bytes, {
      wasmUrl: "/wasm/studio-wasm64-extended-suite-memory64.wasm",
    });
    const mounted = getCachedStudioWasmSuiteRuntime();
    if (!mounted) {
      throw new Error("확장 Wasm64 스위트 런타임 장착에 실패했습니다");
    }
    suite = mounted;
  });

  afterAll(() => {
    resetStudioWasmDrawingToolsBridge();
  });

  it("loads memory64 (64-bit pointer) runtime with Wave-5 capability bits", () => {
    const meta = suite.getMetadata();
    expect(meta.addressBits).toBe(64);
    expect(meta.memory64Active).toBe(true);
    expect(suite.wave5.getCapabilitiesMask()).toBe(0x003f_ffff);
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
    expect(tryWasmColorToAlphaInPlace(c2aBuf, 255, 255, 255, 100)).toBe(true);
    expect(c2aBuf[3]).toBe(0);
    expect(c2aBuf[7]).toBe(255);

    const locked = tryWasmAlphaLockRgba(
      new Uint8ClampedArray([10, 20, 30, 0, 10, 20, 30, 128]),
      new Uint8ClampedArray([10, 20, 30, 0, 10, 20, 30, 128]),
      new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 255]),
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
    const shrunk = tryWasmShrinkSelectionMask(shrinkImg, fullLasso, null, 8, 8, (30 & 0xff) | (1 << 24), 4);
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
    expect(tryWasmTonalColorOpInPlace(img, 16, 16, 0, [10, 0, -10, 5, 0, -5, 0, 0, 0, 1])).toBe(true);

    const clouds = tryWasmSpatialPixelFilterRgba(img, 16, 16, 5, [24, 42, 0.65, 0]);
    expect(clouds?.length).toBe(16 * 16 * 4);

    const blurDst = new Float32Array(16 * 16 * 4);
    expect(tryWasmBoxBlurRgbF32(img, blurDst, 16, 16, 2)).toBe(true);

    const glowInput = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < glowInput.length; i += 4) {
      glowInput[i] = 16;
      glowInput[i + 1] = 16;
      glowInput[i + 2] = 20;
      glowInput[i + 3] = 211;
    }
    glowInput[(8 * 16 + 8) * 4] = 255;
    glowInput[(8 * 16 + 8) * 4 + 1] = 250;
    glowInput[(8 * 16 + 8) * 4 + 2] = 240;
    const glowWasm = glowInput.slice();
    const glowJs = glowInput.slice();
    expect(tryWasmApplyGlowBloomInPlace(glowWasm, 16, 16, 65, 12, 40, [0, 229, 255])).toBe(true);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyGlow(
      { data: glowJs, width: 16, height: 16 },
      normalizeGlow({ strength: 65, size: 12, threshold: 40, color: "#00e5ff" }),
    );
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    let maxGlowDiff = 0;
    for (let i = 0; i < glowWasm.length; i += 1) {
      const d = Math.abs(glowWasm[i]! - glowJs[i]!);
      if (d > maxGlowDiff) maxGlowDiff = d;
    }
    expect(maxGlowDiff).toBeLessThanOrEqual(1);
    expect(glowWasm[3]).toBe(211);
    expect(glowWasm[(8 * 16 + 7) * 4 + 2]!).toBeGreaterThan(glowInput[(8 * 16 + 7) * 4 + 2]!);

    const hist = tryWasmComputeHistogram256(img, 16, 16, 0, 1);
    expect(hist?.sampledPixels).toBe(256);

    const poly = new Float64Array([0, 0, 2, 1, 4, 8, 6, 1, 8, 0, 10, 0]);
    const smoothed = tryWasmSmoothPolylineAroundAnchor(poly, 2, 0.8, 3);
    expect(smoothed?.length).toBe(poly.length);

    const sym = tryWasmExpandDihedralSymmetryPoints(new Float64Array([10, 2, 14, 4]), 0, 0, 6, true, true);
    expect(sym?.length).toBe(12 * 4);

    const warped = tryWasmGeometricDistortRgba(img, 16, 16, 0, 0.4, 8);
    expect(warped?.length).toBe(16 * 16 * 4);

    const liq = tryWasmMeshLiquifyPoints(new Float64Array([10, 10, 50, 50]), 12, 12, 8, 8, 20, 0.7, 0);
    expect(liq?.[0]).not.toBe(10);

    const traced = tryWasmQuantizeImageTraceLayers(img, 16, 16, 4, false, 180, 1);
    expect(traced?.length).toBeGreaterThan(0);

    expect(suite.getArenaStats().activeAllocations).toBe(0);
    expect(suite.getArenaStats().liveAllocatedBytes).toBe(0);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThanOrEqual(18);
  });

  it("rejects short/invalid glow buffers and returns error codes instead of trapping on extreme FFI inputs", async () => {
    expect(tryWasmApplyGlowBloomInPlace(new Uint8ClampedArray(4), 4, 4, 50, 8, 50, null)).toBe(false);
    expect(tryWasmApplyGlowBloomInPlace(new Uint8ClampedArray(16 * 4), 4, 4, 50, -1, 50, null)).toBe(false);
    expect(tryWasmApplyGlowBloomInPlace(new Uint8ClampedArray(16 * 4), 4, 4, 50, 8, Number.NaN, null)).toBe(false);
    expect(() =>
      suite.wave5.applyGlowBloomInPlace(new Uint8ClampedArray(4), 4, 4, 50, 8, 50, null),
    ).toThrow(RangeError);
    expect(() =>
      suite.wave5.applyGlowBloomInPlace(new Uint8ClampedArray(16 * 4), 4, 4, 50, -2, 50, null),
    ).toThrow(RangeError);

    const rawBytes = new Uint8Array(readFileSync(MEMORY64_WASM_PATH));
    const { instance } = await WebAssembly.instantiate(rawBytes, {});
    const raw = instance.exports as {
      memory: WebAssembly.Memory;
      wasm_alloc: (bytes: bigint) => bigint;
      wasm_free: (ptr: bigint, bytes: bigint) => void;
      wasm_apply_glow_bloom_rgba: (
        ptr: bigint,
        w: number,
        h: number,
        strength: number,
        size: number,
        threshold: number,
        tintPacked: number,
        useTint: number,
      ) => number;
      wasm_smudge_stroke_rgba: (
        rp: bigint,
        w: number,
        h: number,
        pp: bigint,
        n: number,
        finger: number,
        cp: bigint,
      ) => number;
    };

    // 16384x16384 glow은 트랩 대신 FFI_ERR_OVERFLOW(-5) 반환
    expect(raw.wasm_apply_glow_bloom_rgba(BigInt(16), 16384, 16384, 65, 12, 40, 0, 0)).toBe(-5);

    // 비유한 좌표([0,0,Infinity,0] / [NaN,0,10,0]) smudge는 트랩 대신 FFI_ERR_INVALID_PARAMETER(-3) 반환
    const rp = raw.wasm_alloc(BigInt(16));
    const pp = raw.wasm_alloc(BigInt(16));
    const cp = raw.wasm_alloc(BigInt(20));
    try {
      new Float32Array(raw.memory.buffer, Number(cp), 5).set([4, 0.35, 0.5, 0, 0]);
      new Float32Array(raw.memory.buffer, Number(pp), 4).set([0, 0, Number.POSITIVE_INFINITY, 0]);
      expect(raw.wasm_smudge_stroke_rgba(rp, 2, 2, pp, 2, 0, cp)).toBe(-3);
      new Float32Array(raw.memory.buffer, Number(pp), 4).set([Number.NaN, 0, 10, 0]);
      expect(raw.wasm_smudge_stroke_rgba(rp, 2, 2, pp, 2, 0, cp)).toBe(-3);
    } finally {
      raw.wasm_free(rp, BigInt(16));
      raw.wasm_free(pp, BigInt(16));
      raw.wasm_free(cp, BigInt(20));
    }
  });
});
