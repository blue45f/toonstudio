// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  autoSealPinholesAndTrimBleed,
  createDemoCutPixelBuffers,
  scanPinholeAndColorBleed,
} from "../auto-qa-pixel-engine/pinhole-bleed-scanner";
import {
  applyCrossMediaInteraction,
  applyImpastoReliefLighting,
  depositImpastoBristleRidge,
  simulateCapillarySoakAndWetEdge,
} from "../brush-physics-pro/wet-soak-impasto-wax-resist";
import {
  STUDIO_DUAL_BRUSH_TEXTURES,
  clearDualBrushTileCache,
  compositeDualBrushFloatBuffer,
  generateTextureTile,
} from "../drawing/studio-dual-brush";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
} from "./studio-wasm64-drawing-tools-bridge";

const REPO_ROOT = path.resolve(process.cwd());
const MEM64_WASM = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);
const WASM32_WASM = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite.wasm",
);

afterEach(() => {
  resetStudioWasmDrawingToolsBridge();
  clearDualBrushTileCache();
});

describe("스튜디오 내추럴 미디어 · 듀얼 브러시 · 핀홀 QA Native wasm64 (memory64) 브리지 통합 검증", () => {
  it("듀얼 브러시 6종 절차적 타일 및 5종 블렌드 마스크 합성이 memory64 · wasm32 · TS 간 일치한다", async () => {
    resetStudioWasmDrawingToolsBridge();
    const tsTiles = STUDIO_DUAL_BRUSH_TEXTURES.map((t) =>
      generateTextureTile(t.id, { size: 32, seed: 4242 }),
    );
    const baseMask = Float32Array.from({ length: 24 * 24 }, (_, i) => ((i * 17) % 100) / 100);
    const tsComp = compositeDualBrushFloatBuffer(
      baseMask,
      tsTiles[0]!,
      32,
      24,
      24,
      { blendMode: "hard-light", textureStrength: 0.72, textureScale: 0.85 },
    );

    const tel64 = await attachStudioWasmDrawingToolsFromBytes(readFileSync(MEM64_WASM));
    expect(tel64.addressBits).toBe(64);
    expect(tel64.memory64Active).toBe(true);

    const w64Tiles = STUDIO_DUAL_BRUSH_TEXTURES.map((t) =>
      generateTextureTile(t.id, { size: 32, seed: 4242 }),
    );
    const w64Comp = compositeDualBrushFloatBuffer(
      baseMask,
      w64Tiles[0]!,
      32,
      24,
      24,
      { blendMode: "hard-light", textureStrength: 0.72, textureScale: 0.85 },
    );

    const tel32 = await attachStudioWasmDrawingToolsFromBytes(readFileSync(WASM32_WASM));
    expect(tel32.addressBits).toBe(32);
    const w32Comp = compositeDualBrushFloatBuffer(
      baseMask,
      w64Tiles[0]!,
      32,
      24,
      24,
      { blendMode: "hard-light", textureStrength: 0.72, textureScale: 0.85 },
    );

    for (let k = 0; k < tsTiles.length; k += 1) {
      const a = w64Tiles[k]!;
      const b = tsTiles[k]!;
      for (let i = 0; i < a.length; i += 1) {
        expect(Math.abs((a[i] ?? 0) - (b[i] ?? 0))).toBeLessThan(1e-5);
      }
    }
    expect(Array.from(w64Comp)).toEqual(Array.from(w32Comp));
    for (let i = 0; i < w64Comp.length; i += 1) {
      expect(Math.abs((w64Comp[i] ?? 0) - (tsComp[i] ?? 0))).toBeLessThan(1e-5);
    }
  });

  it("수채 모세관 번짐 · 임파스토 브리슬/Sobel 광원 · 교차 매체 3종이 memory64와 TS 간 동치다", async () => {
    const w = 24;
    const h = 24;
    const makeCanvas = () => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i += 1) {
        rgba[i * 4] = 248;
        rgba[i * 4 + 1] = 244;
        rgba[i * 4 + 2] = 236;
        rgba[i * 4 + 3] = 255;
      }
      for (let y = 7; y < 17; y += 1) {
        for (let x = 7; x < 17; x += 1) {
          const off = (y * w + x) * 4;
          rgba[off] = 42;
          rgba[off + 1] = 104;
          rgba[off + 2] = 188;
        }
      }
      return rgba;
    };

    resetStudioWasmDrawingToolsBridge();
    const tsSoak = simulateCapillarySoakAndWetEdge(makeCanvas(), w, h, {
      paperPreset: "cold-press-watercolor",
      iterations: 3,
    });
    const tsRidgeRgba = makeCanvas();
    const tsHf = new Float32Array(w * h);
    const tsTouched = depositImpastoBristleRidge(tsRidgeRgba, tsHf, w, h, {
      x0: 4,
      y0: 12,
      x1: 20,
      y1: 12,
      radiusPx: 4,
      pigmentRgb: [212, 68, 44],
    });
    const tsLit = applyImpastoReliefLighting(tsRidgeRgba, tsHf, w, h, {
      lightAzimuthDeg: 35,
      paperPreset: "oil-linen-canvas",
    });
    const waxMask = Float32Array.from({ length: w * h }, (_, i) => (i % w < 12 ? 0.9 : 0));
    const tsWax = applyCrossMediaInteraction({
      mode: "wax-resist",
      baseRgba: makeCanvas(),
      width: w,
      height: h,
      paperPreset: "cold-press-watercolor",
      waxMask,
    });
    const tsStump = applyCrossMediaInteraction({
      mode: "blending-stump",
      baseRgba: makeCanvas(),
      width: w,
      height: h,
      paperPreset: "rough-sketch-tooth",
    });

    await attachStudioWasmDrawingToolsFromBytes(readFileSync(MEM64_WASM));
    const w64Soak = simulateCapillarySoakAndWetEdge(makeCanvas(), w, h, {
      paperPreset: "cold-press-watercolor",
      iterations: 3,
    });
    const w64RidgeRgba = makeCanvas();
    const w64Hf = new Float32Array(w * h);
    const w64Touched = depositImpastoBristleRidge(w64RidgeRgba, w64Hf, w, h, {
      x0: 4,
      y0: 12,
      x1: 20,
      y1: 12,
      radiusPx: 4,
      pigmentRgb: [212, 68, 44],
    });
    const w64Lit = applyImpastoReliefLighting(w64RidgeRgba, w64Hf, w, h, {
      lightAzimuthDeg: 35,
      paperPreset: "oil-linen-canvas",
    });
    const w64Wax = applyCrossMediaInteraction({
      mode: "wax-resist",
      baseRgba: makeCanvas(),
      width: w,
      height: h,
      paperPreset: "cold-press-watercolor",
      waxMask,
    });
    const w64Stump = applyCrossMediaInteraction({
      mode: "blending-stump",
      baseRgba: makeCanvas(),
      width: w,
      height: h,
      paperPreset: "rough-sketch-tooth",
    });

    expect(w64Soak.diffusedPixelCount).toBe(tsSoak.diffusedPixelCount);
    expect(w64Soak.wetEdgePixelCount).toBe(tsSoak.wetEdgePixelCount);
    expect(Array.from(w64Soak.rgba)).toEqual(Array.from(tsSoak.rgba));
    expect(w64Touched).toBe(tsTouched);
    expect(Array.from(w64RidgeRgba)).toEqual(Array.from(tsRidgeRgba));
    expect(w64Lit.litPixelCount).toBe(tsLit.litPixelCount);
    expect(Array.from(w64Lit.rgba)).toEqual(Array.from(tsLit.rgba));
    expect(Array.from(w64Wax.rgba)).toEqual(Array.from(tsWax.rgba));
    expect(Array.from(w64Stump.rgba)).toEqual(Array.from(tsStump.rgba));
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThanOrEqual(5);
  });

  it("웹툰 96×96 데모 컷 핀홀·블리드 검출 및 원클릭 Auto-Seal/Trim이 memory64와 TS 간 0-diff다", async () => {
    const demo = createDemoCutPixelBuffers();

    resetStudioWasmDrawingToolsBridge();
    const tsScan = scanPinholeAndColorBleed(
      demo.lineartRgba,
      demo.flatRgba,
      demo.width,
      demo.height,
    );
    const tsSealed = autoSealPinholesAndTrimBleed(
      demo.lineartRgba,
      demo.flatRgba,
      demo.width,
      demo.height,
    );

    await attachStudioWasmDrawingToolsFromBytes(readFileSync(MEM64_WASM));
    const w64Scan = scanPinholeAndColorBleed(
      demo.lineartRgba,
      demo.flatRgba,
      demo.width,
      demo.height,
    );
    const w64Sealed = autoSealPinholesAndTrimBleed(
      demo.lineartRgba,
      demo.flatRgba,
      demo.width,
      demo.height,
    );

    expect(w64Scan.pinholes).toEqual(tsScan.pinholes);
    expect(w64Scan.colorBleeds).toEqual(tsScan.colorBleeds);
    expect(w64Scan.redlinePins).toEqual(tsScan.redlinePins);
    expect(w64Sealed.sealedPinholeCount).toBe(3);
    expect(w64Sealed.trimmedBleedCount).toBe(2);
    expect(w64Sealed.modifiedPixelCount).toBe(tsSealed.modifiedPixelCount);
    expect(Array.from(w64Sealed.rgba)).toEqual(Array.from(tsSealed.rgba));
  });
});
