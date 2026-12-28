import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  extractStudioPhotoSketchLineartRgba,
  getStudioPhotoSketchWasm64Accelerator,
  registerStudioPhotoSketchWasm64Accelerator,
} from "../../lt-convert/studio-photo-lt-background";
import {
  getStudioFoleyWasm64Accelerator,
  registerStudioFoleyWasm64Accelerator,
  synthesizeLiveStrokeFoleyPcmBlock,
} from "../../studio-cuttoon-editor/studio-live-stroke-foley-pcm-bridge";
import {
  getStudioXpbdWasm64Accelerator,
  registerStudioXpbdWasm64Accelerator,
  solveXpbdDistanceConstraintsAccelerated,
} from "../../webgpu-xpbd-lighting/webgpu-xpbd-solver";
import {
  createDualAddressWidthWasmAdapter,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
  WASM_SCALAR_PROBE_BYTES,
} from "./index";
import {
  createWave2KernelsFromBytes,
  createWave2KernelsJsFallbackRuntime,
  loadWave2KernelsRuntime,
  STUDIO_WASM64_WAVE2_MEMORY64_URL,
  STUDIO_WASM64_WAVE2_URL,
  WAVE2_FOLEY_STATE_LEN,
  WAVE2_KERNELS_CAP_BIT,
  WAVE2_KERNELS_EXPECTED_ABI,
  WAVE2_KERNELS_EXPECTED_CAPS,
  WAVE2_KERNELS_EXPECTED_EXT_CAPS,
  WAVE2_KERNELS_EXPECTED_WAVE2_CAPS,
  type Wave2KernelsRuntime,
} from "./wasm64-extended-kernels-loader";
import { WASM64_PTR_PARAM_INDICES } from "./wasm64-memory64-abi-adapter";

const REPO_ROOT = path.resolve(process.cwd());
const PUBLIC_WASM_DIR = path.join(REPO_ROOT, "apps/web/public/wasm");
const BRIDGE_DIR = path.join(REPO_ROOT, "apps/web/src/domains/creator/wasm64/runtime-bridge");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeWasmResponse(bytes: Uint8Array): Response {
  return new Response(bytes.slice().buffer, {
    status: 200,
    headers: { "content-type": "application/wasm", "content-length": String(bytes.byteLength) },
  });
}

function maxFloatDiff(a: Float32Array, b: Float32Array): number {
  expect(a.length).toBe(b.length);
  let maxD = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

function countByteDiffs(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length);
  let diffs = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) diffs += 1;
  }
  return diffs;
}

function countFloatBitDiffs(a: Float32Array, b: Float32Array): number {
  expect(a.length).toBe(b.length);
  const ua = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const ub = new Uint32Array(b.buffer, b.byteOffset, b.length);
  let diffs = 0;
  for (let i = 0; i < ua.length; i += 1) {
    if (ua[i] !== ub[i]) diffs += 1;
  }
  return diffs;
}

function buildShadedSketchPhotoRgba(width: number, height: number): Uint8Array {
  const src = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const paper = Math.round(240 - (x * 140) / Math.max(1, width - 1));
      const isLine = (y === Math.floor(height / 2) || y === Math.floor(height / 2) + 1) && x >= 4 && x < width - 4;
      const v = isLine ? Math.round(paper * 0.32) : paper;
      const off = (y * width + x) * 4;
      src[off] = v;
      src[off + 1] = v;
      src[off + 2] = v;
      src[off + 3] = 255;
    }
  }
  return src;
}

function buildWetPaperGrid(width: number, height: number) {
  const n = width * height;
  const pigment = new Float32Array(n * 4);
  const wetness = new Float32Array(n);
  const grain = new Float32Array(n);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      grain[p] = 0.25 + 0.4 * (((x * 17 + y * 31) & 15) / 15);
      if (x >= 3 && x <= width - 4 && y >= 3 && y <= height - 4) {
        const rim = x === 3 || x === width - 4 || y === 3 || y === height - 4;
        wetness[p] = rim ? 0.28 : 0.92;
        const c = rim ? 0.22 : 0.48;
        pigment[p * 4] = c;
        pigment[p * 4 + 1] = c * 0.55;
        pigment[p * 4 + 2] = c * 0.85;
        pigment[p * 4 + 3] = c;
      }
    }
  }
  return { pigment, wetness, grain };
}

describe("Track-14 Real Rust WASM64 2차 실물 커널 4종 (XPBD · Wet-Paper · Sketch-Extract · Foley DSP)", () => {
  let wasm64Bytes: Uint8Array;
  let wasm32Bytes: Uint8Array;
  let rt64: Wave2KernelsRuntime;
  let rt32: Wave2KernelsRuntime;
  let rtJs: Wave2KernelsRuntime;

  beforeAll(async () => {
    wasm64Bytes = readWasmBinary("studio-wasm64-fast-kernels-memory64.wasm");
    wasm32Bytes = readWasmBinary("studio-wasm64-fast-kernels.wasm");
    rt64 = await createWave2KernelsFromBytes(wasm64Bytes, {
      expectMemory64: true,
      resolvedUrl: STUDIO_WASM64_WAVE2_MEMORY64_URL,
    });
    rt32 = await createWave2KernelsFromBytes(wasm32Bytes, {
      expectMemory64: false,
      resolvedUrl: STUDIO_WASM64_WAVE2_URL,
    });
    rtJs = createWave2KernelsJsFallbackRuntime("test-oracle");
  });

  afterEach(() => {
    registerStudioXpbdWasm64Accelerator(null);
    registerStudioFoleyWasm64Accelerator(null);
    registerStudioPhotoSketchWasm64Accelerator(null);
  });

  afterAll(() => {
    rt64.dispose();
    rt32.dispose();
    rtJs.dispose();
  });

  it("1. 실물 WASM64/WASM32 바이너리 메타데이터·Section 5 플래그·Wave-2 기능 비트(CAP_WAVE2_KERNELS)를 검증한다", () => {
    const sec64 = inspectWasmBinaryMemorySection(wasm64Bytes);
    const sec32 = inspectWasmBinaryMemorySection(wasm32Bytes);
    expect((sec64.flags ?? 0) & WASM_MEMORY64_FLAG).toBe(WASM_MEMORY64_FLAG);
    expect(sec64.addressBits).toBe(64);
    expect(sec32.flags).toBe(0x00);
    expect(sec32.addressBits).toBe(32);

    const m64 = rt64.getMetadata();
    const m32 = rt32.getMetadata();
    expect(m64.backend).toBe("wasm64");
    expect(m64.addressBits).toBe(64);
    expect(m64.memory64Active).toBe(true);
    expect(m64.abiVersion).toBe(WAVE2_KERNELS_EXPECTED_ABI);
    expect(m64.capabilitiesMask).toBe(WAVE2_KERNELS_EXPECTED_CAPS);
    expect(m64.extCapabilitiesMask).toBe(WAVE2_KERNELS_EXPECTED_EXT_CAPS);
    expect(m64.wave2CapabilitiesMask).toBe(WAVE2_KERNELS_EXPECTED_WAVE2_CAPS);
    expect(m64.wave2CapabilitiesMask & WAVE2_KERNELS_CAP_BIT).toBe(WAVE2_KERNELS_CAP_BIT);

    expect(m32.backend).toBe("wasm32");
    expect(m32.addressBits).toBe(32);
    expect(m32.wave2CapabilitiesMask).toBe(WAVE2_KERNELS_EXPECTED_WAVE2_CAPS);
  });

  it("2. loadWave2KernelsRuntime 자동 폴백 사다리(wasm64 -> wasm32 -> js) 및 expectMemory64 가드를 검증한다", async () => {
    const seenAuto: string[] = [];
    const rtAuto = await loadWave2KernelsRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seenAuto.push(url);
        return url === STUDIO_WASM64_WAVE2_MEMORY64_URL
          ? makeWasmResponse(wasm64Bytes)
          : new Response(null, { status: 404 });
      },
    });
    expect(seenAuto).toEqual([STUDIO_WASM64_WAVE2_MEMORY64_URL]);
    expect(rtAuto.backend).toBe("wasm64");
    rtAuto.dispose();

    const seenFallback32: string[] = [];
    const rtFb32 = await loadWave2KernelsRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seenFallback32.push(url);
        return url === STUDIO_WASM64_WAVE2_URL
          ? makeWasmResponse(wasm32Bytes)
          : new Response(null, { status: 404 });
      },
    });
    expect(seenFallback32).toEqual([STUDIO_WASM64_WAVE2_MEMORY64_URL, STUDIO_WASM64_WAVE2_URL]);
    expect(rtFb32.backend).toBe("wasm32");
    rtFb32.dispose();

    const rtSafari = await loadWave2KernelsRuntime({ validateFn: (b) => b === WASM_SCALAR_PROBE_BYTES, fetchFn: async () => makeWasmResponse(wasm32Bytes) });
    expect(rtSafari.backend).toBe("wasm32"); rtSafari.dispose();
    const sSpy = vi.spyOn(WebAssembly, "instantiateStreaming").mockRejectedValueOnce(new TypeError("stream off"));
    const rtFb = await loadWave2KernelsRuntime({ forceBackend: "wasm32", fetchFn: async () => makeWasmResponse(wasm32Bytes) });
    expect(sSpy).toHaveBeenCalledTimes(1); expect(rtFb.backend).toBe("wasm32"); rtFb.dispose(); sSpy.mockRestore();

    const rtOffline = await loadWave2KernelsRuntime({
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(rtOffline.backend).toBe("js");
    expect(rtOffline.getMetadata().fallbackReason).toContain("wasm-load-fallback");
    rtOffline.dispose();

    await expect(createWave2KernelsFromBytes(wasm32Bytes, { expectMemory64: true })).rejects.toThrow(
      /memory64/u,
    );
    await expect(createWave2KernelsFromBytes(wasm64Bytes, { expectMemory64: false })).rejects.toThrow(
      /wasm32/u,
    );
  });

  it("3. [XPBD] 의상 사슬 수렴·핀 고정·유연도(compliance) 스케일링에서 WASM64/WASM32/JS 0-diff 일치를 검증한다", () => {
    const initPos = new Float32Array([0, 0, 0, 0.2, -1.7, 0.1, -0.1, -3.6, 0.2, 0.4, -5.4, -0.1]);
    const invMass = new Float32Array([0, 1, 1, 1]);
    const edges = new Uint32Array([0, 1, 1, 2, 2, 3, 0, 2]);
    const rest = new Float32Array([1.0, 1.0, 1.0, 1.95]);

    const p64 = new Float32Array(initPos);
    const p32 = new Float32Array(initPos);
    const pJs = new Float32Array(initPos);

    const s64 = rt64.xpbdClothDistanceStep(p64, invMass, edges, rest, 4, 4, 16, 1e-4, 1 / 60);
    const s32 = rt32.xpbdClothDistanceStep(p32, invMass, edges, rest, 4, 4, 16, 1e-4, 1 / 60);
    const sJs = rtJs.xpbdClothDistanceStep(pJs, invMass, edges, rest, 4, 4, 16, 1e-4, 1 / 60);

    expect(s64).toBe(64);
    expect(s64).toBe(s32);
    expect(s64).toBe(sJs);
    expect(countFloatBitDiffs(p64, p32)).toBe(0);
    expect(maxFloatDiff(p64, pJs)).toBeLessThan(1e-5);
    // 고정 핀 v0(0,0,0) 불변 & compliance=1e-4(alpha~=0.36) 탄성 평형(1.05 < d01 < 1.55, 초기 1.715에서 수축)
    expect([p64[0], p64[1], p64[2]]).toEqual([0, 0, 0]);
    const d01 = Math.hypot(p64[3] - p64[0], p64[4] - p64[1], p64[5] - p64[2]);
    expect(d01).toBeGreaterThan(1.05);
    expect(d01).toBeLessThan(1.55);

    // [P2 #2] 진정한 XPBD λ 누적: inv_mass=[1,1], dist=2, rest=1, compliance/dt^2=2 -> iters=1,8,64 모두 1.5 수렴
    const m2 = new Float32Array([1, 1]);
    const e1 = new Uint32Array([0, 1]);
    const r1 = new Float32Array([1.0]);
    for (const iters of [1, 8, 64]) {
      const a64 = new Float32Array([0, 0, 0, 2, 0, 0]);
      const a32 = new Float32Array(a64);
      const aJs = new Float32Array(a64);
      expect(rt64.xpbdClothDistanceStep(a64, m2, e1, r1, 2, 1, iters, 2.0, 1.0)).toBe(iters);
      expect(rt32.xpbdClothDistanceStep(a32, m2, e1, r1, 2, 1, iters, 2.0, 1.0)).toBe(iters);
      expect(rtJs.xpbdClothDistanceStep(aJs, m2, e1, r1, 2, 1, iters, 2.0, 1.0)).toBe(iters);
      expect(Math.abs(Math.abs(a64[3] - a64[0]) - 1.5)).toBeLessThan(1e-5);
      expect(countFloatBitDiffs(a64, a32)).toBe(0);
      expect(maxFloatDiff(a64, aJs)).toBeLessThan(1e-6);
    }
  });

  it("4. [XPBD] 일치 정점 복구·영정지길이 특이점·OOB 인덱스·NaN/Inf·음수 역질량·분리 버퍼를 안전 처리한다", () => {
    // [P2 #3] 완전 붕괴 일치 정점 [0,0,0, 0,0,0] + rest=1.0 -> 결정론적 +X 법선으로 정확히 1.0 복구
    const invMass = new Float32Array([1, 1]);
    const rec64 = new Float32Array([0, 0, 0, 0, 0, 0]);
    const recJs = new Float32Array([0, 0, 0, 0, 0, 0]);
    expect(rt64.xpbdClothDistanceStep(rec64, invMass, new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, 4, 0, 1 / 60)).toBe(4);
    expect(rtJs.xpbdClothDistanceStep(recJs, invMass, new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, 4, 0, 1 / 60)).toBe(4);
    expect(Math.abs(Math.hypot(rec64[3] - rec64[0], rec64[4] - rec64[1], rec64[5] - rec64[2]) - 1.0)).toBeLessThan(1e-5);
    expect(countFloatBitDiffs(rec64, recJs)).toBe(0);

    // 일치 정점 + rest=0.0 및 자기 엣지 [0,0] -> NaN 없이 무변조 0 반환
    const singPos = new Float32Array([1, 2, 3, 1, 2, 3]);
    const singBefore = new Float32Array(singPos);
    expect(
      rt64.xpbdClothDistanceStep(singPos, invMass, new Uint32Array([0, 1, 0, 0]), new Float32Array([0, 1]), 2, 2, 4, 0, 1 / 60),
    ).toBe(0);
    expect(Array.from(singPos)).toEqual(Array.from(singBefore));

    // OOB 정점 인덱스 / NaN compliance / 음수 dt / 음수 invMass
    const pos = new Float32Array([0, 0, 0, 2, 0, 0]);
    expect(() =>
      rt64.xpbdClothDistanceStep(pos, invMass, new Uint32Array([0, 5]), new Float32Array([1]), 2, 1, 2, 0, 1 / 60),
    ).toThrow();
    expect(() =>
      rt64.xpbdClothDistanceStep(pos, invMass, new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, 2, Number.NaN, 1 / 60),
    ).toThrow(RangeError);
    expect(() =>
      rt64.xpbdClothDistanceStep(pos, new Float32Array([-1, 1]), new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, 2, 0, 1 / 60),
    ).toThrow();
    expect(() =>
      rt64.xpbdClothDistanceStep(pos, invMass, new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, Number.NaN, 0, 1 / 60),
    ).toThrow(RangeError);

    // detached ArrayBuffer 차단
    const rawBuf = new ArrayBuffer(24);
    const detachedView = new Float32Array(rawBuf);
    if (typeof structuredClone === "function") {
      structuredClone(rawBuf, { transfer: [rawBuf] });
      expect(() =>
        rt64.xpbdClothDistanceStep(detachedView, invMass, new Uint32Array([0, 1]), new Float32Array([1]), 2, 1, 1, 0, 1 / 60),
      ).toThrow(RangeError);
    }
  });

  it("5. [Wet-Paper] 가변 점성 수채 모세관 확산·커피링 역류·질량 보존·WASM64/WASM32/JS 정밀 일치를 검증한다", () => {
    const w = 16;
    const h = 16;
    const grid = buildWetPaperGrid(w, h);
    let p64 = new Float32Array(grid.pigment);
    let w64 = new Float32Array(grid.wetness);
    let p64Next = new Float32Array(p64.length);
    let w64Next = new Float32Array(w64.length);

    let p32 = new Float32Array(grid.pigment);
    let w32 = new Float32Array(grid.wetness);
    let p32Next = new Float32Array(p32.length);
    let w32Next = new Float32Array(w32.length);

    let pJs = new Float32Array(grid.pigment);
    let wJs = new Float32Array(grid.wetness);
    let pJsNext = new Float32Array(pJs.length);
    let wJsNext = new Float32Array(wJs.length);

    let initMass = 0;
    for (let i = 0; i < p64.length; i += 4) initMass += p64[i];

    for (let step = 0; step < 6; step += 1) {
      expect(rt64.wetPaperCapillaryStep(p64, w64, grid.grain, p64Next, w64Next, w, h, 0.4, 0.08, 0.85)).toBe(w * h);
      expect(rt32.wetPaperCapillaryStep(p32, w32, grid.grain, p32Next, w32Next, w, h, 0.4, 0.08, 0.85)).toBe(w * h);
      expect(rtJs.wetPaperCapillaryStep(pJs, wJs, grid.grain, pJsNext, wJsNext, w, h, 0.4, 0.08, 0.85)).toBe(w * h);
      [p64, p64Next] = [p64Next, p64];
      [w64, w64Next] = [w64Next, w64];
      [p32, p32Next] = [p32Next, p32];
      [w32, w32Next] = [w32Next, w32];
      [pJs, pJsNext] = [pJsNext, pJs];
      [wJs, wJsNext] = [wJsNext, wJs];
    }

    expect(countFloatBitDiffs(p64, p32)).toBe(0);
    expect(countFloatBitDiffs(w64, w32)).toBe(0);
    expect(maxFloatDiff(p64, pJs)).toBeLessThan(1e-5);
    expect(maxFloatDiff(w64, wJs)).toBeLessThan(1e-5);

    let finalMass = 0;
    for (let i = 0; i < p64.length; i += 4) {
      expect(Number.isFinite(p64[i])).toBe(true);
      expect(p64[i]).toBeGreaterThanOrEqual(0);
      expect(p64[i]).toBeLessThanOrEqual(1);
      finalMass += p64[i];
    }
    expect(Math.abs(finalMass - initMass)).toBeLessThan(1e-3);
    // 커피링 테두리(x=3, y=8) 농도가 초기(0.22)보다 상승해야 한다.
    expect(p64[(8 * w + 3) * 4]).toBeGreaterThan(0.25);

    // [P1 #1] 3x3 포화 회귀: 중앙(c=1,w=0), 4변 이웃(c=1,w=1), backrun=1.0에서도 총 안료 질량 보존(|Δ| < 1e-5)
    const satPig = new Float32Array(9 * 4);
    const satWet = new Float32Array(9).fill(1.0);
    satWet[4] = 0.0;
    for (const idx of [1, 3, 4, 5, 7]) satPig.fill(1.0, idx * 4, idx * 4 + 4);
    const satGrain = new Float32Array(9);
    const sOut64 = new Float32Array(36);
    const sOut32 = new Float32Array(36);
    const sOutJs = new Float32Array(36);
    const swOut = new Float32Array(9);
    expect(rt64.wetPaperCapillaryStep(satPig, satWet, satGrain, sOut64, swOut, 3, 3, 0.0, 0.0, 1.0)).toBe(9);
    expect(rt32.wetPaperCapillaryStep(satPig, satWet, satGrain, sOut32, new Float32Array(9), 3, 3, 0.0, 0.0, 1.0)).toBe(9);
    expect(rtJs.wetPaperCapillaryStep(satPig, satWet, satGrain, sOutJs, new Float32Array(9), 3, 3, 0.0, 0.0, 1.0)).toBe(9);
    expect(countFloatBitDiffs(sOut64, sOut32)).toBe(0);
    expect(maxFloatDiff(sOut64, sOutJs)).toBeLessThan(1e-6);
    let satAfter = 0;
    for (let i = 0; i < 36; i += 4) satAfter += sOut64[i];
    expect(Math.abs(satAfter - 5.0)).toBeLessThan(1e-5);
  });

  it("6. [Wet-Paper] 버퍼 중첩·비유한 입력·범위 초과 파라미터를 거부한다", () => {
    const pIn = new Float32Array(16 * 4).fill(0.3);
    const wIn = new Float32Array(16).fill(0.5);
    const grain = new Float32Array(16).fill(0.2);
    const pOut = new Float32Array(16 * 4);
    const wOut = new Float32Array(16);

    expect(() => rt64.wetPaperCapillaryStep(pIn, wIn, grain, pIn, wOut, 4, 4, 0.3, 0.1, 0.4)).toThrow(RangeError);
    expect(() => rt64.wetPaperCapillaryStep(pIn, wIn, grain, pOut, wIn, 4, 4, 0.3, 0.1, 0.4)).toThrow(RangeError);
    expect(() => rt64.wetPaperCapillaryStep(pIn, wIn, grain, pOut, wOut, 4, 4, 1.2, 0.1, 0.4)).toThrow(RangeError);
    expect(() => rt64.wetPaperCapillaryStep(pIn, wIn, grain, pOut, wOut, 4, 4, 0.3, Number.NaN, 0.4)).toThrow(RangeError);
    pIn[5] = Number.POSITIVE_INFINITY;
    expect(() => rt64.wetPaperCapillaryStep(pIn, wIn, grain, pOut, wOut, 4, 4, 0.3, 0.1, 0.4)).toThrow();
  });

  it("7. [Photo-Sketch] 불균일 그림자 제거·선명한 선화 추출 및 WASM64/WASM32/JS 0-diff 일치를 검증한다", () => {
    const w = 48;
    const h = 32;
    const src = buildShadedSketchPhotoRgba(w, h);
    const out64 = new Uint8Array(src.length);
    const out32 = new Uint8Array(src.length);
    const outJs = new Uint8Array(src.length);

    const ink64 = rt64.photoSketchExtractLines(src, out64, w, h, 6, 1.5, 0.2);
    const ink32 = rt32.photoSketchExtractLines(src, out32, w, h, 6, 1.5, 0.2);
    const inkJs = rtJs.photoSketchExtractLines(src, outJs, w, h, 6, 1.5, 0.2);

    expect(ink64).toBeGreaterThanOrEqual(60);
    expect(ink64).toBe(ink32);
    expect(ink64).toBe(inkJs);
    expect(countByteDiffs(out64, out32)).toBe(0);
    expect(countByteDiffs(out64, outJs)).toBe(0);

    // 밝은 쪽 종이(x=6, y=4) & 그림자 쪽 종이(x=42, y=4) 모두 그림자 완전 제거(A=0)
    expect(out64[(4 * w + 6) * 4 + 3]).toBe(0);
    expect(out64[(4 * w + 42) * 4 + 3]).toBe(0);
    // 밝은 쪽 펜선(x=10, y=16) & 그림자 속 펜선(x=38, y=16) 모두 선명 추출(A>=180)
    expect(out64[(16 * w + 10) * 4 + 3]).toBeGreaterThanOrEqual(180);
    expect(out64[(16 * w + 38) * 4 + 3]).toBeGreaterThanOrEqual(180);

    // 잘못된 radius / 별칭 버퍼 거부
    expect(() => rt64.photoSketchExtractLines(src, src, w, h, 6, 1.5, 0.2)).toThrow(RangeError);
    expect(() => rt64.photoSketchExtractLines(src, out64, w, h, 0, 1.5, 0.2)).toThrow(RangeError);
    expect(() => rt64.photoSketchExtractLines(src, out64, w, h, 65, 1.5, 0.2)).toThrow(RangeError);
    expect(() => rt64.photoSketchExtractLines(src, out64, w, h, 6, Number.NaN, 0.2)).toThrow(RangeError);
  });

  it("8. [Foley DSP] 모노/스테레오 [-1, 1] 하드 리미트·8-float 상태 연속성(분할 호출 비트 완전 일치)·JS 패리티를 검증한다", () => {
    // 256프레임 단일 호출 == 128 + 128 연속 호출 (블록 경계 클릭 0, 비트 완전 일치)
    const full64 = new Float32Array(256);
    const stFull64 = new Float32Array(WAVE2_FOLEY_STATE_LEN);
    expect(rt64.foleyBiquadFrictionBlock(full64, stFull64, 256, 1, 1.25, 0.78, 0.35, 0.72, 48000)).toBe(256);

    const partA = new Float32Array(128);
    const partB = new Float32Array(128);
    const stSplit = new Float32Array(WAVE2_FOLEY_STATE_LEN);
    expect(rt64.foleyBiquadFrictionBlock(partA, stSplit, 128, 1, 1.25, 0.78, 0.35, 0.72, 48000)).toBe(128);
    expect(rt64.foleyBiquadFrictionBlock(partB, stSplit, 128, 1, 1.25, 0.78, 0.35, 0.72, 48000)).toBe(128);

    const merged = new Float32Array(256);
    merged.set(partA, 0);
    merged.set(partB, 128);
    expect(countFloatBitDiffs(full64, merged)).toBe(0);
    expect(countFloatBitDiffs(stFull64, stSplit)).toBe(0);

    // 스테레오 WASM64 == WASM32 == JS 패리티
    const st64 = new Float32Array(WAVE2_FOLEY_STATE_LEN);
    const st32 = new Float32Array(WAVE2_FOLEY_STATE_LEN);
    const stJs = new Float32Array(WAVE2_FOLEY_STATE_LEN);
    const stereo64 = new Float32Array(256 * 2);
    const stereo32 = new Float32Array(256 * 2);
    const stereoJs = new Float32Array(256 * 2);

    rt64.foleyBiquadFrictionBlock(stereo64, st64, 256, 2, 1.6, 0.88, 1.1, 0.85, 44100);
    rt32.foleyBiquadFrictionBlock(stereo32, st32, 256, 2, 1.6, 0.88, 1.1, 0.85, 44100);
    rtJs.foleyBiquadFrictionBlock(stereoJs, stJs, 256, 2, 1.6, 0.88, 1.1, 0.85, 44100);

    expect(countFloatBitDiffs(stereo64, stereo32)).toBe(0);
    expect(maxFloatDiff(stereo64, stereoJs)).toBeLessThan(1e-5);

    let peak = 0;
    for (let i = 0; i < stereo64.length; i += 1) {
      expect(Number.isFinite(stereo64[i])).toBe(true);
      expect(stereo64[i]).toBeGreaterThanOrEqual(-1.0);
      expect(stereo64[i]).toBeLessThanOrEqual(1.0);
      if (Math.abs(stereo64[i]) > peak) peak = Math.abs(stereo64[i]);
    }
    expect(peak).toBeGreaterThan(1e-3);

    // 잘못된 파라미터·NaN 상태·4096 초과 거부
    expect(() =>
      rt64.foleyBiquadFrictionBlock(new Float32Array(4097), new Float32Array(8), 4097, 1, 1, 0.5, 0.2, 0.5, 48000),
    ).toThrow(RangeError);
    const badState = new Float32Array(8);
    badState[1] = Number.NaN;
    expect(() =>
      rt64.foleyBiquadFrictionBlock(new Float32Array(64), badState, 64, 1, 1, 0.5, 0.2, 0.5, 48000),
    ).toThrow();
  });

  it("9. [Raw Dual-ABI i64/i32 FFI] 포인터 맵·null/별칭(-1)·정렬(-1)·OOB(-5)·wasm32 32비트 절삭 RangeError 방어를 검증한다", async () => {
    const { instance } = await WebAssembly.instantiate(wasm64Bytes.slice().buffer, {});
    const dual = createDualAddressWidthWasmAdapter<Record<string, unknown>>(instance.exports, {
      binaryBytes: wasm64Bytes,
    });
    expect(dual.addressBits).toBe(64);
    expect(dual.callKernel("wasm_fast_kernels_wave2_capabilities")).toBe(0x0f);
    // [P2 #4] 누락된 4종 Wave-54 커널 + 갱신된 XPBD(lambdas_ptr) 포인터 인덱스 맵 검증
    expect(WASM64_PTR_PARAM_INDICES.wasm_meijster_edt2d_sq_f32).toEqual([0, 3]);
    expect(WASM64_PTR_PARAM_INDICES.wasm_sdf_gap_close_flood_fill_u8).toEqual([0, 1, 7]);
    expect(WASM64_PTR_PARAM_INDICES.wasm_pack_bc1_tile_rgba_to_64bit).toEqual([0, 3]);
    expect(WASM64_PTR_PARAM_INDICES.wasm_oil_bristle_stamp_accumulate_rgba).toEqual([0, 3]);
    expect(WASM64_PTR_PARAM_INDICES.toonstudio_xpbd_cloth_distance_step).toEqual([0, 1, 2, 3, 4]);

    const ptr = dual.allocBigInt(256);
    expect(typeof ptr).toBe("bigint");
    expect(ptr > BigInt(0)).toBe(true);
    try {
      // XPBD null & alias (positions / lambdas_ptr 포함)
      expect(dual.callKernel("toonstudio_xpbd_cloth_distance_step", BigInt(0), ptr, ptr, ptr, ptr, 2, 1, 1, 0, 0.016)).toBe(-1);
      expect(dual.callKernel("toonstudio_xpbd_cloth_distance_step", ptr, ptr, ptr, ptr, ptr + BigInt(64), 2, 1, 1, 0, 0.016)).toBe(-1);
      expect(dual.callKernel("toonstudio_xpbd_cloth_distance_step", ptr, ptr + BigInt(32), ptr + BigInt(48), ptr + BigInt(64), ptr, 2, 1, 1, 0, 0.016)).toBe(-1);
      // [P2 #4] memory64에서 wasm_meijster_edt2d_sq_f32 실호출 정상 동작 확인
      expect(dual.callKernel("wasm_meijster_edt2d_sq_f32", ptr, 2, 2, ptr + BigInt(16))).toBe(4);
      // Wet-Paper alias
      expect(dual.callKernel("toonstudio_wet_paper_capillary_step", ptr, ptr, ptr, ptr, ptr, 2, 2, 0.2, 0.1, 0.3)).toBe(-1);
      // Photo-Sketch alias & zero dim
      expect(dual.callKernel("toonstudio_photo_sketch_extract_lines", ptr, ptr, 2, 2, 1, 1.5, 0.2)).toBe(-1);
      expect(dual.callKernel("toonstudio_photo_sketch_extract_lines", ptr, ptr + BigInt(64), 0, 2, 1, 1.5, 0.2)).toBe(-2);
      // Foley alias & misaligned (+1B) & sampleCount > 4096
      expect(dual.callKernel("toonstudio_foley_biquad_friction_block", ptr, ptr, 16, 1, 1, 0.5, 0.2, 0.5, 48000)).toBe(-1);
      expect(dual.callKernel("toonstudio_foley_biquad_friction_block", ptr + BigInt(1), ptr + BigInt(128), 16, 1, 1, 0.5, 0.2, 0.5, 48000)).toBe(-1);
      expect(dual.callKernel("toonstudio_foley_biquad_friction_block", ptr, ptr + BigInt(128), 5000, 1, 1, 0.5, 0.2, 0.5, 48000)).toBe(-3);
      // 선형 메모리 끝을 넘는 거대 포인터는 ffi_range_valid -> FFI_ERR_OUT_OF_BOUNDS(-5)
      const oobPtr = BigInt(0x1_0000_0000);
      expect(dual.callKernel("toonstudio_photo_sketch_extract_lines", oobPtr, ptr, 2, 2, 1, 1.5, 0.2)).toBe(-5);
    } finally {
      dual.freeBigInt(ptr, 256);
    }

    // [P2 #5] wasm32 allocBigInt / freeBigInt 묵시적 mod 2^32 절삭 차단(RangeError) 검증
    const inst32 = (await WebAssembly.instantiate(wasm32Bytes.slice().buffer, {})).instance;
    const dual32 = createDualAddressWidthWasmAdapter<Record<string, unknown>>(inst32.exports, { binaryBytes: wasm32Bytes });
    expect(dual32.addressBits).toBe(32);
    const over32 = BigInt(2 ** 32) + BigInt(16);
    expect(() => dual32.allocBigInt(over32)).toThrow(RangeError);
    expect(() => dual32.allocBigInt(-1)).toThrow(RangeError);
    expect(() => dual32.freeBigInt(over32, 16)).toThrow(RangeError);
    expect(() => dual32.freeBigInt(16, over32)).toThrow(RangeError);
  });

  it("10. [Live Hotpaths] registerLiveHotpaths: true로 XPBD·Foley·Photo-Sketch 3종 실서비스 핫패스가 WASM64로 직결 실행되고 dispose 시 정리된다", async () => {
    const rt = await loadWave2KernelsRuntime({
      forceBackend: "wasm64",
      wasm64Bytes,
      registerLiveHotpaths: true,
    });
    try {
      expect(getStudioXpbdWasm64Accelerator()).toBe(rt);
      expect(getStudioFoleyWasm64Accelerator()).toBe(rt);
      expect(getStudioPhotoSketchWasm64Accelerator()).toBe(rt);

      // 1) XPBD 라이브 핫패스
      const pos = new Float32Array([0, 0, 0, 0, -2.0, 0]);
      const xpbdRes = solveXpbdDistanceConstraintsAccelerated(
        pos,
        new Float32Array([0, 1]),
        new Uint32Array([0, 1]),
        new Float32Array([1.0]),
        { iterations: 4, compliance: 0, dt: 1 / 60 },
      );
      expect(xpbdRes.backend).toBe("wasm64");
      expect(xpbdRes.accelerated).toBe(true);
      expect(xpbdRes.solvedConstraints).toBe(4);
      expect(Math.abs(pos[4] + 1.0)).toBeLessThan(1e-5);

      // 2) Live Foley PCM 핫패스 (연속 2블록 상태 유지)
      const foleyState = new Float32Array(8);
      const f1 = synthesizeLiveStrokeFoleyPcmBlock(
        { x: 40, y: 20, pressure: 0.75, tiltX: 18, tiltY: 12, surfaceSubstrate: "arches-300g" },
        128,
        { channels: 2, sampleRate: 48000, speedPxPerMs: 1.4, state: foleyState },
      );
      expect(f1.backend).toBe("wasm64");
      expect(f1.accelerated).toBe(true);
      expect(f1.renderedFrames).toBe(128);
      expect(f1.pcm.length).toBe(256);

      const f2 = synthesizeLiveStrokeFoleyPcmBlock(
        { x: 80, y: 24, pressure: 0.72, tiltX: 20, tiltY: 10, surfaceSubstrate: "arches-300g" },
        128,
        { channels: 2, sampleRate: 48000, speedPxPerMs: 1.5, state: f1.state },
      );
      expect(f2.backend).toBe("wasm64");
      expect(f2.pcm.some((s) => Math.abs(s) > 1e-3)).toBe(true);

      // 3) Photo-to-ToonStack 선화 추출 라이브 핫패스
      const photo = buildShadedSketchPhotoRgba(48, 32);
      const sketchRes = extractStudioPhotoSketchLineartRgba(photo, 48, 32, {
        radius: 6,
        sensitivity: 1.5,
        blackPoint: 0.2,
      });
      expect(sketchRes.backend).toBe("wasm64");
      expect(sketchRes.accelerated).toBe(true);
      expect(sketchRes.inkPixels).toBeGreaterThanOrEqual(60);
      expect(sketchRes.output[(4 * 48 + 42) * 4 + 3]).toBe(0);
      expect(sketchRes.output[(16 * 48 + 38) * 4 + 3]).toBeGreaterThanOrEqual(180);
    } finally {
      rt.dispose();
    }
    expect(getStudioXpbdWasm64Accelerator()).toBeNull();
    expect(getStudioFoleyWasm64Accelerator()).toBeNull();
    expect(getStudioPhotoSketchWasm64Accelerator()).toBeNull();
  });

  it("11. [Memory Reuse & Lifecycle] 반복 호출 시 선형 메모리 누수 0건 및 dispose 이후 호출 차단을 검증한다", async () => {
    const out = new Float32Array(256);
    const st = new Float32Array(8);
    rt64.foleyBiquadFrictionBlock(out, st, 256, 1, 1.0, 0.7, 0.3, 0.5, 48000);
    const memBefore = rt64.getLinearMemoryBytes();
    for (let i = 0; i < 40; i += 1) {
      rt64.foleyBiquadFrictionBlock(out, st, 256, 1, 1.0, 0.7, 0.3, 0.5, 48000);
    }
    expect(rt64.getLinearMemoryBytes()).toBe(memBefore);

    const tempRt = await createWave2KernelsFromBytes(wasm64Bytes, { expectMemory64: true });
    tempRt.dispose();
    expect(tempRt.getLinearMemoryBytes()).toBe(0);
    expect(() =>
      tempRt.foleyBiquadFrictionBlock(out, st, 256, 1, 1.0, 0.7, 0.3, 0.5, 48000),
    ).toThrow();
  });

  it("12. [Source Hygiene] 신규 Wave-2 TS 파일 줄 수 상한(loader<=680, test<=650), 무-스토리지, 무-ts-nocheck를 준수한다", () => {
    const loaderPath = path.join(BRIDGE_DIR, "wasm64-extended-kernels-loader.ts");
    const fallbackPath = path.join(BRIDGE_DIR, "wasm64-extended-kernels-js-fallback.ts");
    const testPath = path.join(BRIDGE_DIR, "wasm64-extended-kernels-loader.test.ts");

    const loaderContent = readFileSync(loaderPath, "utf8");
    const fallbackContent = readFileSync(fallbackPath, "utf8");
    const testContent = readFileSync(testPath, "utf8");

    expect(loaderContent.split("\n").length).toBeLessThanOrEqual(680);
    expect(fallbackContent.split("\n").length).toBeLessThanOrEqual(680);
    expect(testContent.split("\n").length).toBeLessThanOrEqual(650);

    for (const content of [loaderContent, fallbackContent]) {
      expect(content).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(content).not.toContain("@ts-nocheck");
    }
  });
});
