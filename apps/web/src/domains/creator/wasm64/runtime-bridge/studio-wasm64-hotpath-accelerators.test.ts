// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderStudioBg3dLtLayers } from "../../bg3d/studio-bg3d-lt-render";
import { computeMultiPassPsdCrc32, encodeMultiPassPsdChannelPackbits } from "../../bg3d/studio-bg3d-multipass-psd";
import {
  solveStageFingerFabrik,
  solveStageFootGroundAndLookAtIk,
  solveStageSpineCcdIk,
  stepStageClothPropXpbd,
} from "../../character-platform/sculpt-workspace/character-stage-ik-duo-solver";
import {
  buildDeformableGridMesh,
  computeMlsRigidDeformation,
  createDefaultWebtoonPuppetPins,
} from "../../puppet-mesh-warp/puppet-warp-mls-engine";
import {
  eraseVectorPolylinesAtIntersections,
  type VectorPolylineStroke,
} from "../../drawing/colordrop-quickshape/studio-vector-intersection-eraser";
import { rgbaToCmykBytes } from "../../export/studio-pdf-print-export";
import { expandSubinkAntibleedMask } from "../../fill/studio-advanced-fill-expansion";
import {
  computeExactSquaredDistanceField,
  floodFillWithGapClosing,
} from "../../fill/studio-lineart-gap-closing";
import {
  compressTilePackbitsRle,
  computeTileCrc32Ieee,
  computeTileXorDeltaBytes,
  decompressTilePackbitsRle,
} from "../../giga-canvas-virtual-swap/giga-canvas-tile-codec";
import { convertStudioLtImage } from "../../lt-convert/studio-lt-convert";
import {
  dedupWebtoonStripTilesFnv64,
  planSmartPixelStripSlices,
} from "../../publishing/platform-preflight/smart-cut-safe-slicer";
import { applyHalftone, type HalftonePattern } from "../../studio-halftone";
import { deformPuppetPointsRigidMls } from "../../workspace/puppet-warp";
import {
  polylineCutParameters,
  simplifyKnifeCutPolyline,
  smoothKnifeCutPolyline,
} from "../../vector/studio-stroke-knife";
import { compositeTilePremulFast } from "../../render/studio-cumulative-layer-bake-bridge";
import { jsUnsharpMaskRgba } from "./wasm64-hotpath-js-fallback";
import {
  getHotpathAcceleratorAvailability,
  tryWasmCompositeRgbaFixedSimd,
  tryWasmCrc32IeeeU8,
  tryWasmGaussianBlurRgba,
  tryWasmHalftoneRotScreenU8,
  tryWasmKuwaharaInkSmoothRgba,
  tryWasmMeijsterEdt2dSqF32,
  tryWasmPackbitsRleEncode,
  tryWasmPhotoSketchExtractLines,
  tryWasmPolylineIntersectEraseSpansF32,
  tryWasmRcasSharpenTileRgba,
  tryWasmRgbaToCmykGcrU8,
  tryWasmStampSoftDabRgbaSimd,
  tryWasmUnsharpMaskRgba,
  tryWasmWetPaperCapillaryStep,
} from "./studio-wasm64-hotpath-accelerators";
import { tryWasmWarpMeshRigidMls } from "./studio-wasm64-warp-mesh-accelerator";
import {
  attachStudioWasmFastKernelsFromBytes,
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "./studio-wasm64-studio-bootstrap";

const REPO_ROOT = path.resolve(process.cwd());
const FAST64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm");
const FAST32_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels.wasm");
const SUITE64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm");

function makeTestRgba(w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      data[o] = (x * 11 + y * 5 + 32) & 0xff;
      data[o + 1] = (x * 7 + y * 13 + 64) & 0xff;
      data[o + 2] = ((x ^ y) * 9 + 96) & 0xff;
      data[o + 3] = y % 7 === 0 ? 180 : 255;
    }
  }
  return data;
}

function makeBoxWithGapLineart(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const drawInk = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    data[o] = 10; data[o + 1] = 10; data[o + 2] = 10; data[o + 3] = 255;
  };
  for (let x = 8; x <= 32; x += 1) {
    if (x < 19 || x > 21) drawInk(x, 8); // 3px 상단 틈새
    drawInk(x, 32);
  }
  for (let y = 8; y <= 32; y += 1) {
    drawInk(8, y);
    drawInk(32, y);
  }
  // 미세 폐곡선 하이라이트 (< 24px², 3x3 내부 = 9px²)
  for (let x = 14; x <= 18; x += 1) { drawInk(x, 14); drawInk(x, 18); }
  for (let y = 14; y <= 18; y += 1) { drawInk(14, y); drawInk(18, y); }
  return { width: w, height: h, data };
}

// jsdom에는 ImageData 생성자가 없으므로 픽셀 버퍼 컨테이너만 제공한다.
// 실제 WASM 실행 및 모든 픽셀 동등성 검사는 그대로 수행한다.
beforeEach(() => {
  if (typeof globalThis.ImageData !== "undefined") return;
  vi.stubGlobal("ImageData", class {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    readonly colorSpace = "srgb";
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      if (width <= 0 || height <= 0 || data.length !== width * height * 4) {
        throw new RangeError("ImageData dimensions must match the RGBA buffer");
      }
      this.data = data;
      this.width = width;
      this.height = height;
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetStudioWasm64SuiteBootstrapForTests();
});

describe("studio-wasm64-hotpath-accelerators (실물 WASM64/WASM32 10대 핫패스 동등성·Fail-Closed)", () => {
  it("WASM 미예열(cold) 시 모든 tryWasm* 호출이 null을 반환하고 순수 JS 폴백이 정상 동작한다", () => {
    const avail = getHotpathAcceleratorAvailability();
    expect(avail.fastKernelsReady).toBe(false);
    expect(avail.extendedSuiteReady).toBe(false);
    expect(tryWasmMeijsterEdt2dSqF32(new Uint8Array(16), 4, 4)).toBeNull();
    expect(tryWasmKuwaharaInkSmoothRgba(new Uint8ClampedArray(64), 4, 4, 2)).toBeNull();
    expect(tryWasmRgbaToCmykGcrU8(new Uint8ClampedArray(16), 400)).toBeNull();
    expect(tryWasmHalftoneRotScreenU8(new Uint8ClampedArray(64), 4, 4, 4, 15, 100, 0)).toBeNull();
    expect(tryWasmPolylineIntersectEraseSpansF32(new Float32Array(4), new Uint32Array(4), 1, new Float32Array(2), null, new Float32Array(6))).toBeNull();
    expect(tryWasmWarpMeshRigidMls(new Float32Array(4), new Float32Array(10), 2)).toBeNull();
    expect(tryWasmGaussianBlurRgba(new Uint8ClampedArray(64), 4, 4, 1)).toBeNull();
    expect(tryWasmUnsharpMaskRgba(new Uint8ClampedArray(64), 4, 4, 1, 1.25, 2)).toBeNull();
    expect(tryWasmCompositeRgbaFixedSimd(new Uint8ClampedArray(64), new Uint8ClampedArray(64), 0, 255)).toBeNull();
    expect(tryWasmPackbitsRleEncode(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(tryWasmCrc32IeeeU8(new Uint8Array([1, 2, 3]))).toBeNull();

    // JS 폴백 검증
    const cmyk = rgbaToCmykBytes(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]));
    expect(Array.from(cmyk)).toEqual([0, 0, 0, 0, 0, 0, 0, 255]);
  });

  it.each([
    ["memory64", FAST64_PATH, 64],
    ["wasm32", FAST32_PATH, 32],
  ] as const)("실물 fast-kernels(%s) + extended-suite 동시 장착 후 10대 핫패스 0-diff/허용오차 동등성을 검증한다", async (_label, fastPath, expectedFastBits) => {
    const fastBytes = new Uint8Array(readFileSync(fastPath));
    const suiteBytes = new Uint8Array(readFileSync(SUITE64_PATH));

    // --- Cold JS 기준값 먼저 산출 ---
    const lineart = makeBoxWithGapLineart(40, 40);
    const edtMask = new Uint8Array(40 * 40);
    edtMask[10 * 40 + 10] = 1;
    edtMask[30 * 40 + 25] = 1;
    const jsEdt = computeExactSquaredDistanceField(edtMask, 40, 40);
    const jsGapFill = floodFillWithGapClosing(lineart, { x: 24, y: 24 }, { gapCloseRadiusPx: 3 });

    const gridMesh = buildDeformableGridMesh(240, 300, 6, 8);
    const basePins = createDefaultWebtoonPuppetPins(240, 300).map((p) =>
      p.id === "head" ? { ...p, targetX: p.restX + 18, targetY: p.restY + 10, rotationDeg: 0 } : { ...p, rotationDeg: 0 },
    );
    const jsMls = computeMlsRigidDeformation(gridMesh, basePins, 2.0);

    const strokes: VectorPolylineStroke[] = [
      { id: "h", points: [{ x: 0, y: 50, width: 2 }, { x: 100, y: 50, width: 2 }] },
      { id: "v", points: [{ x: 50, y: 0, width: 2 }, { x: 50, y: 100, width: 2 }] },
    ];
    const jsErase = eraseVectorPolylinesAtIntersections(strokes, { x: 80, y: 50, radiusPx: 4 });
    const longPoly: number[] = [];
    for (let i = 0; i < 40; i += 1) longPoly.push(i * 4, 20 + Math.sin(i * 0.2) * 3);
    const knifeCut = { x1: 80, y1: 0, x2: 80, y2: 60 };
    const jsKnifeCuts = polylineCutParameters(longPoly, knifeCut);
    expect(jsKnifeCuts).toHaveLength(1);
    const jsSoftClothPos = new Float32Array([0, 1, 0, 0, 0.4, 0]);
    const jsSoftClothStep = stepStageClothPropXpbd({
      positions: jsSoftClothPos, invMass: new Float32Array([0, 1]), edges: new Uint32Array([0, 1]),
      restLengths: new Float32Array([0.5]), lambdas: new Float32Array([0]), iterations: 4,
    });
    expect(jsSoftClothStep.usedWasm).toBe(false);

    const rgba32 = makeTestRgba(32, 32);
    const jsCmyk = rgbaToCmykBytes(rgba32);
    const jsHalftones = new Map<string, Uint8ClampedArray>();
    const patterns: readonly HalftonePattern[] = ["circle", "line", "diamond", "cross", "star"];
    for (const pattern of patterns) {
      for (const mode of ["mono", "cmyk"] as const) {
        const buf = new Uint8ClampedArray(rgba32);
        applyHalftone({ data: buf, width: 32, height: 32 }, { dotSize: 4, angle: 15, mode, strength: 100, pattern, invert: false });
        jsHalftones.set(`${mode}:${pattern}`, buf);
      }
    }

    const rawBytes = new TextEncoder().encode("123456789");
    const jsCrc = computeTileCrc32Ieee(rawBytes);

    // Premul RGBA tile (4096B = 32x32) & Unsharp mask JS 기준값
    const premulSrc = new Uint8ClampedArray(32 * 32 * 4);
    const premulDst255 = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < premulSrc.length; i += 4) {
      const sa = (i % 7 === 0 ? 0 : (i * 17) & 0xff);
      premulSrc[i + 3] = sa;
      premulSrc[i] = Math.min(sa, (i * 11) & 0xff);
      premulSrc[i + 1] = Math.min(sa, (i * 23) & 0xff);
      premulSrc[i + 2] = Math.min(sa, (i * 31) & 0xff);
      premulDst255[i + 3] = 200;
      premulDst255[i] = 40;
      premulDst255[i + 1] = 80;
      premulDst255[i + 2] = 120;
    }
    const premulDst128 = new Uint8ClampedArray(premulDst255);
    const jsComposite255 = new Uint8ClampedArray(premulDst255);
    const jsComposite128 = new Uint8ClampedArray(premulDst128);
    expect(compositeTilePremulFast(jsComposite255, premulSrc, 255)).toBe(32 * 32);
    expect(compositeTilePremulFast(jsComposite128, premulSrc, 128)).toBe(32 * 32);
    const jsUnsharp = jsUnsharpMaskRgba(new Uint8Array(rgba32), 32, 32, 1.4, 1.25, 4);

    // --- Real WASM 장착 ---
    await attachStudioWasmSuiteAcceleratorFromBytes(suiteBytes);
    const boot = await attachStudioWasmFastKernelsFromBytes(fastBytes);
    expect(boot.ready).toBe(true);
    expect(boot.fastKernelsActive).toBe(true);
    const avail = getHotpathAcceleratorAvailability();
    expect(avail.fastKernelsReady).toBe(true);
    expect(avail.fastKernelsBackend).toBe(expectedFastBits === 64 ? "wasm64" : "wasm32");
    expect(avail.extendedSuiteReady).toBe(true);

    // 1) Fill EDT + Gap-Close Flood Fill (미세 디테일 < 24px² 보호 포함, 0-diff)
    const wasmEdt = computeExactSquaredDistanceField(edtMask, 40, 40);
    expect(Array.from(wasmEdt)).toEqual(Array.from(jsEdt));
    const wasmGapFill = floodFillWithGapClosing(lineart, { x: 24, y: 24 }, { gapCloseRadiusPx: 3 });
    expect(wasmGapFill.filledPixelCount).toBe(jsGapFill.filledPixelCount);
    expect(wasmGapFill.leakedToBorder).toBe(false);
    expect(wasmGapFill.gapClose.microDetailProtection.protectedPixelCount).toBeGreaterThan(0);
    expect(wasmGapFill.mask[16 * 40 + 16]).toBe(0); // 미세 하이라이트 보호 불변식

    // 2) Sub-Ink Anti-Bleed Dilate
    const subinkExpanded = expandSubinkAntibleedMask(wasmGapFill.mask, 40, 40, lineart, { maxRadiusPx: 2, inkFloor: 24 });
    expect(subinkExpanded.length).toBe(1600);
    expect(subinkExpanded[8 * 40 + 12]).toBe(255); // 선화 하부로 확장
    expect(subinkExpanded[0]).toBe(0); // 비선화 외부 누출 0건

    // 3) Puppet Warp MLS (both engines)
    const wasmMls = computeMlsRigidDeformation(gridMesh, basePins, 2.0);
    let maxMlsDiff = 0;
    for (let i = 0; i < jsMls.length; i += 1) {
      maxMlsDiff = Math.max(maxMlsDiff, Math.hypot(wasmMls[i]!.x - jsMls[i]!.x, wasmMls[i]!.y - jsMls[i]!.y));
    }
    expect(maxMlsDiff).toBeLessThan(1e-2);
    const studioPts = deformPuppetPointsRigidMls([{ x: 0.5, y: 0.5 }], [{ id: "p1", restX: 0.5, restY: 0.5, x: 0.6, y: 0.45 }]);
    expect(Math.hypot(studioPts[0]!.x - 0.6, studioPts[0]!.y - 0.45)).toBeLessThan(1e-3);

    // 4) LT Convert & BG3D LT Render (Kuwahara, Gaussian, G-Buffer, Hairline, Rotational Halftone)
    const ltRes = convertStudioLtImage(
      { width: 32, height: 32, data: rgba32 },
      {
        toneDensity: 4, lineThickness: 2, lineThreshold: 0.25, screentone: true,
        cleanPlateSmoothing: true, cleanPlateRadiusPx: 2, hairlineRidgeBinarize: true,
        rotationalScreentone: { dotSize: 4, angle: 45, pattern: 0 },
      },
    );
    expect(ltRes.lineLayer.width).toBe(32);
    expect(ltRes.toneLayer.data.length).toBe(32 * 32 * 4);
    const bgDepth = new Float32Array(32 * 32).fill(0.5);
    const bgNorm = new Uint8ClampedArray(32 * 32 * 4).fill(128);
    const bgRes = renderStudioBg3dLtLayers(
      { width: 32, height: 32, rgba: rgba32, depth: bgDepth, normalRgba: bgNorm },
      {
        line: {
          enabled: true, layerType: "raster", color: "#111111", widthPx: 2, strength: 0.9, accuracy: 0.8,
          scaleAwareAccuracy: false, exteriorOutlineStrength: 1, depthEnabled: true, depthStrength: 0.7,
          depthOutlineOnly: false, smoothing: 0.2, textureLineEnabled: true, textureLineStrength: 0.6,
          creaseAngleDegrees: 45, hiddenLineRemoval: false,
        },
        tone: { mode: "screentone", type: "pattern", pattern: "dot", levels: 4, opacity: 1, frequency: 60, angleDegrees: 45 },
        cleanPlateSmoothing: true, cleanPlateRadiusPx: 2, useWasmAcceleratedPasses: true,
      },
    );
    expect(bgRes.layers.length).toBeGreaterThanOrEqual(1);

    // 5) Vector Intersection Eraser & Stroke Knife
    const wasmErase = eraseVectorPolylinesAtIntersections(strokes, { x: 80, y: 50, radiusPx: 4 });
    expect(wasmErase.erasedSpanCount).toBe(jsErase.erasedSpanCount);
    expect(wasmErase.intersections.length).toBe(jsErase.intersections.length);
    expect(wasmErase.strokes.length).toBe(jsErase.strokes.length);
    expect(wasmErase.strokes[0]!.points[wasmErase.strokes[0]!.points.length - 1]!.x).toBeCloseTo(50, 2);

    const wasmKnifeCuts = polylineCutParameters(longPoly, knifeCut);
    expect(wasmKnifeCuts).toHaveLength(1);
    expect(wasmKnifeCuts[0]).toBeCloseTo(jsKnifeCuts[0] ?? -1, 5);
    expect(polylineCutParameters(longPoly, { x1: 0, y1: 0, x2: 0, y2: 60 })).toEqual([]);
    expect(polylineCutParameters(longPoly, { x1: 156, y1: 0, x2: 156, y2: 60 })).toEqual([]);
    expect(simplifyKnifeCutPolyline(longPoly, 1.5).length).toBeLessThan(longPoly.length);
    expect(smoothKnifeCutPolyline([0, 0, 10, 0, 10, 10], 1, false).length).toBeGreaterThan(6);

    // 6) Halftone (5 patterns x 2 modes, max channel diff <= 1)
    for (const pattern of patterns) {
      for (const mode of ["mono", "cmyk"] as const) {
        const buf = new Uint8ClampedArray(rgba32);
        applyHalftone({ data: buf, width: 32, height: 32 }, { dotSize: 4, angle: 15, mode, strength: 100, pattern, invert: false });
        const ref = jsHalftones.get(`${mode}:${pattern}`)!;
        let maxDiff = 0;
        for (let i = 0; i < buf.length; i += 1) maxDiff = Math.max(maxDiff, Math.abs(buf[i]! - ref[i]!));
        expect(maxDiff).toBeLessThanOrEqual(1);
      }
    }

    // 7) PDF Print Export CMYK GCR 100% (0-diff) + TAC 280%
    const wasmCmyk = rgbaToCmykBytes(rgba32);
    expect(Array.from(wasmCmyk)).toEqual(Array.from(jsCmyk));
    const tac280 = rgbaToCmykBytes(new Uint8ClampedArray([10, 20, 30, 255]), { tacLimitPct: 280 });
    expect(((tac280[0]! + tac280[1]! + tac280[2]! + tac280[3]!) * 100) / 255).toBeLessThanOrEqual(282);

    // 8) Tile Codec & Multipass PSD (PackBits, XOR Delta, CRC32)
    const sampleTile = new Uint8Array(256).map((_, i) => (i < 128 ? 42 : i & 0xff));
    const packed = compressTilePackbitsRle(sampleTile);
    expect(Array.from(decompressTilePackbitsRle(packed, sampleTile.length))).toEqual(Array.from(sampleTile));
    const nextTile = sampleTile.map((v, i) => (i % 5 === 0 ? v ^ 0x5a : v));
    const xorDelta = computeTileXorDeltaBytes(sampleTile, nextTile);
    expect(Array.from(computeTileXorDeltaBytes(sampleTile, xorDelta))).toEqual(Array.from(nextTile));
    expect(computeTileCrc32Ieee(rawBytes)).toBe(0xcbf43926);
    expect(computeTileCrc32Ieee(rawBytes)).toBe(jsCrc);
    expect(computeMultiPassPsdCrc32(rawBytes)).toBe(0xcbf43926);
    expect(encodeMultiPassPsdChannelPackbits(sampleTile).length).toBeLessThan(sampleTile.length);

    // 9) Publishing Preflight Smart Slicer & Tile Dedup
    const stripRgba = new Uint8ClampedArray(64 * 128 * 4).fill(255);
    const slices = planSmartPixelStripSlices(stripRgba, 64, 128, { targetHeightPx: 64, minHeightPx: 32, maxHeightPx: 64 });
    expect(slices.length).toBeGreaterThanOrEqual(2);
    const dedup = dedupWebtoonStripTilesFnv64(stripRgba, 64, 128, 32);
    expect(dedup.usedWasm).toBe(true);
    expect(dedup.totalTiles).toBe(8);
    expect(dedup.uniqueTiles).toBe(1);

    // 10) Character Shaper IK & XPBD Cloth
    const footIk = solveStageFootGroundAndLookAtIk({
      leftLeg: { hipWorld: [-0.1, 0.9, 0], kneeWorld: [-0.1, 0.5, 0.05], footWorld: [-0.1, 0.08, 0] },
      lookAt: { headWorld: [0, 1.5, 0], targetWorld: [0.2, 1.5, 1.2] },
    });
    expect(footIk.leftFoot.grounded).toBe(true);
    const spineIk = solveStageSpineCcdIk({
      jointsXyz: new Float32Array([0, 0.9, 0, 0, 1.15, 0, 0, 1.4, 0]),
      target: [0.12, 1.38, 0.15],
    });
    expect(spineIk.usedWasm).toBe(true);
    const fingerIk = solveStageFingerFabrik({
      jointsXyz: new Float32Array([0, 0, 0, 0, 0, 0.04, 0, 0, 0.07, 0, 0, 0.09]),
      boneLengths: new Float32Array([0.04, 0.03, 0.02]),
      targetXyz: new Float32Array([0, -0.04, 0.06]),
    });
    expect(fingerIk.usedWasm).toBe(true);
    const softClothPos = new Float32Array([0, 1, 0, 0, 0.4, 0]);
    const softClothStep = stepStageClothPropXpbd({
      positions: softClothPos, invMass: new Float32Array([0, 1]), edges: new Uint32Array([0, 1]),
      restLengths: new Float32Array([0.5]), lambdas: new Float32Array([0]), iterations: 4,
    });
    expect(softClothStep.usedWasm).toBe(true);
    for (let index = 0; index < softClothPos.length; index += 1) {
      expect(softClothPos[index]).toBeCloseTo(jsSoftClothPos[index] ?? -1, 6);
    }
    // 기본 유연도는 신축을 허용하므로 강체의 정지 길이 계약은 compliance=0으로 검사한다.
    const clothPos = new Float32Array([0, 1, 0, 0, 0.4, 0]);
    const clothStep = stepStageClothPropXpbd({
      positions: clothPos, invMass: new Float32Array([0, 1]), edges: new Uint32Array([0, 1]),
      restLengths: new Float32Array([0.5]), lambdas: new Float32Array([0]), iterations: 4, compliance: 0,
    });
    expect(clothStep.usedWasm).toBe(true);
    expect(Math.abs((clothPos[1]! - clothPos[4]!) - 0.5)).toBeLessThan(0.01);

    // Extra fast-kernels wrappers smoke check
    const pigment = Float32Array.from({ length: 64 }, (_, index) => ((index % 4) + 1) * 0.2);
    const pigmentOut = new Float32Array(64), wetnessOut = new Float32Array(16);
    expect(tryWasmWetPaperCapillaryStep(pigment, new Float32Array(16).fill(0.8), new Float32Array(16).fill(0.5), pigmentOut, wetnessOut, 4, 4, 0.2, 0.05, 0.1)).toBe(16);
    expect(Array.from(pigmentOut)).toEqual(Array.from(pigment));
    for (const wetness of wetnessOut) expect(wetness).toBeCloseTo(0.8 * (1 - 0.05 * 0.15), 6);
    expect(tryWasmWetPaperCapillaryStep(new Float32Array(16), new Float32Array(16), new Float32Array(16), new Float32Array(16), new Float32Array(16), 4, 4, 0.2, 0.05, 0.1)).toBeNull();
    expect(tryWasmPhotoSketchExtractLines(rgba32, 32, 32, 2, 1.0, 0.1)?.length).toBe(32 * 32 * 4);
    expect(tryWasmStampSoftDabRgbaSimd(new Uint8ClampedArray(rgba32), 32, 32, 16, 16, 6, 0.5, 0xff224466)).toBeGreaterThan(0);
    expect(tryWasmRcasSharpenTileRgba(rgba32, 32, 32, 0.5)?.length).toBe(32 * 32 * 4);

    // 11) Premul Fixed-Point SIMD Composite (Normal opacity 255 & 128 0-diff + Multiply/Screen/Overlay) + Unsharp Mask
    expect(tryWasmCompositeRgbaFixedSimd(premulDst255, premulSrc, 0, 255)).toBe(32 * 32);
    expect(Array.from(premulDst255)).toEqual(Array.from(jsComposite255));
    expect(tryWasmCompositeRgbaFixedSimd(premulDst128, premulSrc, 0, 128)).toBe(32 * 32);
    expect(Array.from(premulDst128)).toEqual(Array.from(jsComposite128));
    expect(tryWasmCompositeRgbaFixedSimd(new Uint8ClampedArray(16).fill(100), new Uint8ClampedArray(16).fill(100), 1, 200)).toBe(4);
    expect(tryWasmCompositeRgbaFixedSimd(new Uint8ClampedArray(16), new Uint8ClampedArray(16), 9, 255)).toBeNull();

    const wasmUnsharp = tryWasmUnsharpMaskRgba(rgba32, 32, 32, 1.4, 1.25, 4);
    expect(wasmUnsharp).not.toBeNull();
    expect(Array.from(wasmUnsharp!)).toEqual(Array.from(jsUnsharp.output));
  });
});
