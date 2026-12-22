/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildStudioLift3dDepthField } from "../../lift3d/studio-lift3d-depth";
import { extractStudioLift3dMask, resampleStudioLift3dImage } from "../../lift3d/studio-lift3d-mask";
import { liftStudioImageTo3d } from "../../lift3d/studio-lift3d-pipeline";
import {
  paintStudioLift3dDepthPreview,
  paintStudioLift3dMaskPreview,
} from "../../lift3d/studio-lift3d-preview-raster";
import {
  findStudioLift3dSymmetryAxis,
  symmetrizeStudioLift3dHeights,
} from "../../lift3d/studio-lift3d-symmetry";
import {
  discImage,
  opaqueSquareImage,
  texturedBackgroundImage,
  verticalGradientImage,
} from "../../lift3d/studio-lift3d.test-fixture";
import {
  getLift3dWasmArenaStats,
  tryWasmBuildLift3dDepthAndSymmetry,
  tryWasmBuildLift3dDepthField,
  tryWasmFindLift3dSymmetryAxis,
  tryWasmSymmetrizeLift3dHeights,
} from "./scene3d-wasm64-lift3d-ops";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");
const DEPTH_RAMP_REF: readonly (readonly [number, number, number])[] = [
  [26, 30, 58], [32, 86, 122], [64, 158, 143], [226, 178, 92], [247, 233, 213],
];

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function expectZeroUlpF64(actual: Float64Array, expected: Float64Array): void {
  expect(actual.length).toBe(expected.length);
  const aBits = new BigUint64Array(actual.buffer, actual.byteOffset, actual.length);
  const eBits = new BigUint64Array(expected.buffer, expected.byteOffset, expected.length);
  for (let i = 0; i < aBits.length; i += 1) {
    if (aBits[i] !== eBits[i]) {
      throw new Error(`0-ULP mismatch at index ${i}: actual=${actual[i]} expected=${expected[i]}`);
    }
  }
}

function paintDepthPreviewRefByteWise(cells: Uint8Array, heights: Float64Array): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(cells.length * 4);
  for (let i = 0; i < cells.length; i += 1) {
    const o = i * 4;
    if (cells[i] !== 1) {
      pixels[o] = 18; pixels[o + 1] = 17; pixels[o + 2] = 16; pixels[o + 3] = 255;
      continue;
    }
    const raw = heights[i] ?? 0;
    const clamped = raw <= 0 || !(raw > 0) ? 0 : raw >= 1 ? 1 : raw;
    const scaled = clamped * (DEPTH_RAMP_REF.length - 1);
    const low = Math.min(DEPTH_RAMP_REF.length - 1, Math.floor(scaled));
    const high = Math.min(DEPTH_RAMP_REF.length - 1, low + 1);
    const mix = scaled - low;
    const a = DEPTH_RAMP_REF[low]!;
    const b = DEPTH_RAMP_REF[high]!;
    pixels[o] = Math.round(a[0] + (b[0] - a[0]) * mix);
    pixels[o + 1] = Math.round(a[1] + (b[1] - a[1]) * mix);
    pixels[o + 2] = Math.round(a[2] + (b[2] - a[2]) * mix);
    pixels[o + 3] = 255;
  }
  return pixels;
}

describe("Lift3D WASM64/WASM32 단일 호출 Zero-Copy 커널 + 32비트 프리뷰 래스터라이저 0-ULP 검증", () => {
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { expectMemory64: true, resolvedUrl: SCENE3D_WASM64_URL },
    );
    kernel32 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false, resolvedUrl: SCENE3D_WASM32_URL },
    );
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("1. 로더 rawAccess가 Lift3D 심볼을 노출하고 4종 프로파일·평활화 결과가 WASM64/WASM32/JS 0-ULP 일치한다", () => {
    for (const kernel of [kernel64, kernel32]) {
      const raw = kernel.getRawAccess();
      expect(raw.hasLift3dDepthAndSymmetry).toBe(true);
      expect(typeof raw.lift3dBuildDepthAndSymmetry).toBe("function");
    }

    const discGrid = resampleStudioLift3dImage(discImage(96), 64);
    const discMask = extractStudioLift3dMask(discGrid, { mode: "alpha" });
    const gradGrid = resampleStudioLift3dImage(verticalGradientImage(96), 64);
    const gradMask = extractStudioLift3dMask(gradGrid, { mode: "full" });

    const cases = [
      { mask: discMask, grid: discGrid, profile: "round" as const, smoothing: 3, invertRelief: false, edgeTaper: 0 },
      { mask: discMask, grid: discGrid, profile: "soft" as const, smoothing: 2, invertRelief: false, edgeTaper: 0 },
      { mask: discMask, grid: discGrid, profile: "slab" as const, smoothing: 0, invertRelief: false, edgeTaper: 0 },
      { mask: gradMask, grid: gradGrid, profile: "relief" as const, smoothing: 1, invertRelief: false, edgeTaper: 0 },
      { mask: discMask, grid: discGrid, profile: "relief" as const, smoothing: 4, invertRelief: true, edgeTaper: 0.35 },
    ];

    for (const c of cases) {
      const jsRef = buildStudioLift3dDepthField(c.mask, c.grid, {
        profile: c.profile, smoothing: c.smoothing, invertRelief: c.invertRelief,
        edgeTaper: c.edgeTaper, preferWasm: false,
      });
      for (const kernel of [kernel64, kernel32]) {
        const wasm = tryWasmBuildLift3dDepthField({
          cells: c.mask.cells, width: c.mask.width, height: c.mask.height,
          luminance: c.profile === "relief" ? c.grid.luminance : null,
          profile: c.profile, smoothing: c.smoothing, invertRelief: c.invertRelief,
          edgeTaper: c.edgeTaper,
        }, kernel);
        expect(wasm).not.toBeNull();
        expect(wasm!.backend).toBe(kernel.backend);
        expect(wasm!.maxDistance).toBe(jsRef.maxDistance);
        expectZeroUlpF64(wasm!.heights, jsRef.heights);
      }
    }
  });

  it("2. 좌우대칭 축 탐색(!inGrid 합집합 보정 포함)·대칭 높이 혼합·원샷 호출이 JS와 0-ULP 일치한다", () => {
    // 격자 밖 거울상 케이스 (.#.#####)
    const asymCells = new Uint8Array(32);
    const row = [0, 1, 0, 1, 1, 1, 1, 1];
    for (let y = 0; y < 4; y += 1) asymCells.set(row, y * 8);
    const asymMask = {
      width: 8, height: 4, cells: asymCells,
      bounds: { minX: 1, minY: 0, maxX: 7, maxY: 3 }, coverage: 24 / 32, mode: "alpha" as const, warnings: [],
    };
    const jsAsym = findStudioLift3dSymmetryAxis(asymMask, { preferWasm: false })!;

    const discGrid = resampleStudioLift3dImage(discImage(96), 64);
    const discMask = extractStudioLift3dMask(discGrid, { mode: "alpha" });
    const jsDepth = buildStudioLift3dDepthField(discMask, discGrid, { profile: "round", smoothing: 3, preferWasm: false });
    const jsSym = findStudioLift3dSymmetryAxis(discMask, { preferWasm: false })!;
    const jsBlended = symmetrizeStudioLift3dHeights(jsDepth.heights, discMask, jsSym.axisX, 0.7, { preferWasm: false });
    const jsFracAxis = symmetrizeStudioLift3dHeights(jsDepth.heights, discMask, jsSym.axisX + 0.13, 0.5, { preferWasm: false });

    for (const kernel of [kernel64, kernel32]) {
      const wAsym = tryWasmFindLift3dSymmetryAxis({ cells: asymCells, width: 8, height: 4 }, kernel)!;
      expect(wAsym.found).toBe(true);
      expect(wAsym.axisX).toBe(jsAsym.axisX);
      expect(wAsym.score).toBe(jsAsym.score);
      expect(wAsym.confident).toBe(jsAsym.confident);

      const wEmpty = tryWasmFindLift3dSymmetryAxis({ cells: new Uint8Array(16), width: 4, height: 4 }, kernel)!;
      expect(wEmpty.found).toBe(false);

      const wSym = tryWasmFindLift3dSymmetryAxis({ cells: discMask.cells, width: discMask.width, height: discMask.height }, kernel)!;
      expect(wSym.axisX).toBe(jsSym.axisX);
      expect(wSym.score).toBe(jsSym.score);
      expect(wSym.confident).toBe(jsSym.confident);

      const wBlend = tryWasmSymmetrizeLift3dHeights({
        heights: jsDepth.heights, cells: discMask.cells, width: discMask.width, height: discMask.height,
        axisX: jsSym.axisX, strength: 0.7,
      }, kernel)!;
      expect(wBlend.applied).toBe(true);
      expectZeroUlpF64(wBlend.heights, jsBlended);

      const wFrac = tryWasmSymmetrizeLift3dHeights({
        heights: jsDepth.heights, cells: discMask.cells, width: discMask.width, height: discMask.height,
        axisX: jsSym.axisX + 0.13, strength: 0.5,
      }, kernel)!;
      expectZeroUlpF64(wFrac.heights, jsFracAxis);

      const oneShot = tryWasmBuildLift3dDepthAndSymmetry({
        cells: discMask.cells, width: discMask.width, height: discMask.height,
        profile: "round", smoothing: 3, symmetryStrength: 0.7,
      }, kernel)!;
      expect(oneShot.maxDistance).toBe(jsDepth.maxDistance);
      expect(oneShot.symmetry.axisX).toBe(jsSym.axisX);
      expect(oneShot.symmetry.score).toBe(jsSym.score);
      expect(oneShot.symmetry.applied).toBe(true);
      expectZeroUlpF64(oneShot.heights, jsBlended);
    }
  });

  it("3. 전체 liftStudioImageTo3d 파이프라인의 hashStudioEditableMesh 권위 해시가 WASM64/WASM32와 JS에서 100% 동일하다", () => {
    const scenarios = [
      { source: discImage(128), request: { subject: "character" as const, resolution: 96 } },
      { source: opaqueSquareImage(96), request: { subject: "character" as const, resolution: 64 } },
      { source: discImage(96), request: { subject: "prop" as const, resolution: 80 } },
      { source: verticalGradientImage(128), request: { subject: "background" as const, resolution: 96 } },
      { source: texturedBackgroundImage(128), request: { subject: "background" as const, resolution: 96, layerBands: 5 } },
    ];

    for (const s of scenarios) {
      resetScene3dWasmKernelCache(null);
      const jsLift = liftStudioImageTo3d(s.source, s.request);
      expect(jsLift.ok).toBe(true);
      if (!jsLift.ok) continue;

      for (const kernel of [kernel64, kernel32]) {
        resetScene3dWasmKernelCache(kernel);
        const wasmLift = liftStudioImageTo3d(s.source, s.request);
        expect(wasmLift.ok).toBe(true);
        if (!wasmLift.ok) continue;
        expect(wasmLift.value.meshHash).toBe(jsLift.value.meshHash);
        expect(wasmLift.value.metrics).toEqual(jsLift.value.metrics);
        expectZeroUlpF64(wasmLift.value.depth.heights, jsLift.value.depth.heights);
      }
    }
  });

  it("4. 상주 아레나가 커널별 WeakMap에서 재사용되고 dispose 후 fail-closed(null)로 복귀한다", async () => {
    const ephemeral = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { expectMemory64: true },
    );
    const cells = new Uint8Array(64 * 64).fill(1);
    expect(tryWasmBuildLift3dDepthField({ cells, width: 64, height: 64, profile: "round", smoothing: 2 }, ephemeral)).not.toBeNull();
    const stats1 = getLift3dWasmArenaStats(ephemeral);
    expect(stats1).not.toBeNull();
    for (let i = 0; i < 5; i += 1) {
      expect(tryWasmBuildLift3dDepthField({ cells, width: 64, height: 64, profile: "round", smoothing: 2 }, ephemeral)).not.toBeNull();
    }
    const stats2 = getLift3dWasmArenaStats(ephemeral);
    expect(stats2!.allocatedBytes).toBe(stats1!.allocatedBytes);
    expect(stats2!.rebindCount).toBe(stats1!.rebindCount);

    ephemeral.dispose();
    expect(getLift3dWasmArenaStats(ephemeral)).toBeNull();
    expect(tryWasmBuildLift3dDepthField({ cells, width: 64, height: 64 }, ephemeral)).toBeNull();
    expect(tryWasmFindLift3dSymmetryAxis({ cells, width: 64, height: 64 }, ephemeral)).toBeNull();
    expect(tryWasmSymmetrizeLift3dHeights({ heights: new Float64Array(4096), cells, width: 64, height: 64, axisX: 31.5, strength: 0.7 }, ephemeral)).toBeNull();
  });

  it("5. 32비트 Uint32Array 프리뷰 래스터라이저가 기존 바이트 출력과 0/255 완전 일치한다", () => {
    const grid = resampleStudioLift3dImage(discImage(96), 64);
    const mask = extractStudioLift3dMask(grid, { mode: "alpha" });
    const depth = buildStudioLift3dDepthField(mask, grid, { profile: "round", smoothing: 2 });

    const maskPixels = paintStudioLift3dMaskPreview(mask);
    for (let i = 0; i < mask.cells.length; i += 1) {
      const o = i * 4;
      const isSubj = mask.cells[i] === 1;
      expect(maskPixels[o]).toBe(isSubj ? 236 : 18);
      expect(maskPixels[o + 1]).toBe(isSubj ? 232 : 17);
      expect(maskPixels[o + 2]).toBe(isSubj ? 226 : 16);
      expect(maskPixels[o + 3]).toBe(255);
    }

    const depthPixels = paintStudioLift3dDepthPreview(mask, depth);
    const refPixels = paintDepthPreviewRefByteWise(mask.cells, depth.heights);
    expect(Array.from(depthPixels)).toEqual(Array.from(refPixels));

    // 경계·비유한 값(-0.5, 0, 0.25, 0.5, 0.75, 1, 1.5, NaN) 포함 바이트 일치 검증
    const edgeHeights = Float64Array.from([-0.5, 0, 0.12345, 0.25, 0.5, 0.75, 1, 1.5, Number.NaN]);
    const edgeCells = new Uint8Array(9).fill(1);
    const edgeMask = { width: 3, height: 3, cells: edgeCells, bounds: { minX: 0, minY: 0, maxX: 2, maxY: 2 }, coverage: 1, mode: "full" as const, warnings: [] };
    const edgeGot = paintStudioLift3dDepthPreview(edgeMask, { width: 3, height: 3, heights: edgeHeights, maxDistance: 1 });
    expect(Array.from(edgeGot)).toEqual(Array.from(paintDepthPreviewRefByteWise(edgeCells, edgeHeights)));
  });
});
