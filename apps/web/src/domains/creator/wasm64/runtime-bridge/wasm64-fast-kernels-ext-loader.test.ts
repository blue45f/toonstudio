import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  denoiseStudioRgbaAtrous,
  getStudioDenoiseWasm64Accelerator,
  registerStudioDenoiseWasm64Accelerator,
} from "../../workspace/denoise-atrous";
import {
  createDualAddressWidthWasmAdapter,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
  WASM_SCALAR_PROBE_BYTES,
} from "./index";
import {
  createFastKernelsExtFromBytes,
  createFastKernelsExtJsFallbackRuntime,
  FAST_KERNELS_EXT_EXPECTED_ABI,
  FAST_KERNELS_EXT_EXPECTED_CAPS,
  FAST_KERNELS_EXT_EXPECTED_EXT_CAPS,
  loadFastKernelsExtRuntime,
  STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL,
  STUDIO_WASM64_FAST_KERNELS_URL,
  type FastKernelsExtRuntime,
} from "./wasm64-fast-kernels-ext-loader";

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

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function countByteDiffs(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length);
  let diffs = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) diffs += 1;
  }
  return diffs;
}

function maxByteDiff(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length);
  let maxD = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

function buildNoisyInkEdgeRgba(width: number, height: number, seed: number): Uint8Array {
  const rng = createRng(seed);
  const rgba = new Uint8Array(width * height * 4);
  const splitX = width >> 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const off = (y * width + x) * 4;
      const noise = Math.trunc((rng() - 0.5) * 28);
      if (x < splitX) {
        rgba[off] = Math.min(255, Math.max(0, 236 + noise));
        rgba[off + 1] = Math.min(255, Math.max(0, 230 + noise));
        rgba[off + 2] = Math.min(255, Math.max(0, 222 + noise));
      } else {
        rgba[off] = Math.min(255, Math.max(0, 22 + Math.trunc(noise / 2)));
        rgba[off + 1] = Math.min(255, Math.max(0, 24 + Math.trunc(noise / 2)));
        rgba[off + 2] = Math.min(255, Math.max(0, 30 + Math.trunc(noise / 2)));
      }
      rgba[off + 3] = 255;
    }
  }
  return rgba;
}

describe("Track-2 Real Rust WASM64 Fast-Kernels 확장 3종 (À-Trous · 600DPI Hairline · Anti-Bleed)", () => {
  let wasm64Bytes: Uint8Array;
  let wasm32Bytes: Uint8Array;
  let rt64: FastKernelsExtRuntime;
  let rt32: FastKernelsExtRuntime;
  let rtJs: FastKernelsExtRuntime;

  beforeAll(async () => {
    wasm64Bytes = readWasmBinary("studio-wasm64-fast-kernels-memory64.wasm");
    wasm32Bytes = readWasmBinary("studio-wasm64-fast-kernels.wasm");
    rt64 = await createFastKernelsExtFromBytes(wasm64Bytes, {
      expectMemory64: true,
      resolvedUrl: STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL,
    });
    rt32 = await createFastKernelsExtFromBytes(wasm32Bytes, {
      expectMemory64: false,
      resolvedUrl: STUDIO_WASM64_FAST_KERNELS_URL,
    });
    rtJs = createFastKernelsExtJsFallbackRuntime("test-oracle");
  });

  afterEach(() => {
    registerStudioDenoiseWasm64Accelerator(null);
  });

  afterAll(() => {
    rt64.dispose();
    rt32.dispose();
    rtJs.dispose();
  });

  it("1. 실물 .wasm 바이너리 2종의 매직 헤더·Section 5 memory64(0x04)/wasm32(0x00) 플래그·로컬 경로 미포함을 검증한다", () => {
    const sec64 = inspectWasmBinaryMemorySection(wasm64Bytes);
    const sec32 = inspectWasmBinaryMemorySection(wasm32Bytes);

    expect(sec64.validWasmHeader).toBe(true);
    expect(sec64.hasMemorySection).toBe(true);
    expect((sec64.flags ?? 0) & WASM_MEMORY64_FLAG).toBe(WASM_MEMORY64_FLAG);
    expect(sec64.isMemory64).toBe(true);
    expect(sec64.addressBits).toBe(64);

    expect(sec32.validWasmHeader).toBe(true);
    expect(sec32.hasMemorySection).toBe(true);
    expect(sec32.flags).toBe(0x00);
    expect(sec32.isMemory64).toBe(false);
    expect(sec32.addressBits).toBe(32);

    const latin64 = Buffer.from(wasm64Bytes).toString("latin1");
    const latin32 = Buffer.from(wasm32Bytes).toString("latin1");
    for (const marker of ["/Users/", "/home/", "\\Users\\"]) {
      expect(latin64.includes(marker)).toBe(false);
      expect(latin32.includes(marker)).toBe(false);
    }
  });

  it("2. 실물 WASM64/WASM32 메타데이터가 ABI v1, 기본 caps=0x0F(하위 호환), 확장 extCaps=0x07을 정확히 보고한다", () => {
    const m64 = rt64.getMetadata();
    const m32 = rt32.getMetadata();
    expect(m64.backend).toBe("wasm64");
    expect(m64.addressBits).toBe(64);
    expect(m64.memory64Active).toBe(true);
    expect(m64.abiVersion).toBe(FAST_KERNELS_EXT_EXPECTED_ABI);
    expect(m64.capabilitiesMask).toBe(FAST_KERNELS_EXT_EXPECTED_CAPS);
    expect(m64.extCapabilitiesMask).toBe(FAST_KERNELS_EXT_EXPECTED_EXT_CAPS);
    expect(m64.wasmByteLength).toBe(wasm64Bytes.byteLength);

    expect(m32.backend).toBe("wasm32");
    expect(m32.addressBits).toBe(32);
    expect(m32.memory64Active).toBe(false);
    expect(m32.capabilitiesMask).toBe(0x0f);
    expect(m32.extCapabilitiesMask).toBe(0x07);
  });

  it("3. loadFastKernelsExtRuntime auto 모드는 memory64 지원 런타임에서 wasm64를 우선 선택한다", async () => {
    const seen: string[] = [];
    const rt = await loadFastKernelsExtRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seen.push(url);
        return url === STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL
          ? makeWasmResponse(wasm64Bytes)
          : new Response(null, { status: 404 });
      },
    });
    try {
      expect(seen).toEqual([STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL]);
      expect(rt.backend).toBe("wasm64");
      expect(rt.addressBits).toBe(64);
    } finally {
      rt.dispose();
    }
  });

  it("4. memory64 404 응답 시 wasm32 바이너리로 무중단 폴백한다", async () => {
    const seen: string[] = [];
    const rt = await loadFastKernelsExtRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seen.push(url);
        return url === STUDIO_WASM64_FAST_KERNELS_URL
          ? makeWasmResponse(wasm32Bytes)
          : new Response(null, { status: 404 });
      },
    });
    try {
      expect(seen).toEqual([
        STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL,
        STUDIO_WASM64_FAST_KERNELS_URL,
      ]);
      expect(rt.backend).toBe("wasm32");
      expect(rt.addressBits).toBe(32);
    } finally {
      rt.dispose();
    }
  });

  it("5. Safari 등 memory64 미지원 런타임 시뮬레이션에서 즉시 wasm32 경로로 로드한다", async () => {
    const seen: string[] = [];
    const rt = await loadFastKernelsExtRuntime({
      validateFn: (b) => b === WASM_SCALAR_PROBE_BYTES,
      fetchFn: async (input) => {
        const url = String(input);
        seen.push(url);
        return makeWasmResponse(wasm32Bytes);
      },
    });
    try {
      expect(seen).toEqual([STUDIO_WASM64_FAST_KERNELS_URL]);
      expect(rt.backend).toBe("wasm32");
    } finally {
      rt.dispose();
    }
  });

  it("6. 오프라인·fetch 실패 및 forceJsFallback 옵션에서 순수 JS 폴백으로 안전 전환한다", async () => {
    const offline = await loadFastKernelsExtRuntime({
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(offline.backend).toBe("js");
    expect(offline.getMetadata().fallbackReason).toContain("wasm-load-fallback");

    const forced = await loadFastKernelsExtRuntime({ forceJsFallback: true });
    expect(forced.backend).toBe("js");
    expect(forced.getMetadata().fallbackReason).toBe("forceJsFallback");
  });

  it("7. expectMemory64 불일치 바이너리는 인스턴스화 전에 즉시 거부한다", async () => {
    await expect(
      createFastKernelsExtFromBytes(wasm32Bytes, { expectMemory64: true }),
    ).rejects.toThrow(/memory64/u);
    await expect(
      createFastKernelsExtFromBytes(wasm64Bytes, { expectMemory64: false }),
    ).rejects.toThrow(/wasm32/u);
  });

  it("8. [À-Trous] 노이즈 종이 + 선명한 잉크 엣지에서 WASM64/WASM32/JS 0-diff 일치 및 엣지 보존을 검증한다", () => {
    const w = 40;
    const h = 32;
    const src = buildNoisyInkEdgeRgba(w, h, 20261201);
    const out64 = new Uint8Array(src.length);
    const out32 = new Uint8Array(src.length);
    const outJs = new Uint8Array(src.length);

    expect(rt64.atrousDenoiseStepRgba(src, out64, w, h, 1, 26, 1.8)).toBe(w * h);
    expect(rt32.atrousDenoiseStepRgba(src, out32, w, h, 1, 26, 1.8)).toBe(w * h);
    expect(rtJs.atrousDenoiseStepRgba(src, outJs, w, h, 1, 26, 1.8)).toBe(w * h);

    expect(countByteDiffs(out64, out32)).toBe(0);
    expect(countByteDiffs(out64, outJs)).toBe(0);

    // 경계(x=19 밝음 vs x=20 어두움)가 번지지 않고 유지되어야 한다.
    for (let y = 4; y < h - 4; y += 1) {
      expect(out64[(y * w + 19) * 4]).toBeGreaterThanOrEqual(215);
      expect(out64[(y * w + 20) * 4]).toBeLessThanOrEqual(40);
    }
  });

  it("9. [À-Trous] 다중 옥타브(step=1, 2, 4) 연쇄 패스에서 노이즈 분산 감소 및 WASM64/JS 0-diff 일치를 검증한다", () => {
    const w = 48;
    const h = 48;
    const src = buildNoisyInkEdgeRgba(w, h, 777);
    let c64 = new Uint8Array(src);
    let n64 = new Uint8Array(src.length);
    let cJs = new Uint8Array(src);
    let nJs = new Uint8Array(src.length);

    for (const step of [1, 2, 4]) {
      rt64.atrousDenoiseStepRgba(c64, n64, w, h, step, 28, 1.8);
      rtJs.atrousDenoiseStepRgba(cJs, nJs, w, h, step, 28, 1.8);
      [c64, n64] = [n64, c64];
      [cJs, nJs] = [nJs, cJs];
    }

    expect(countByteDiffs(c64, cJs)).toBe(0);
    let srcErr = 0;
    let dstErr = 0;
    for (let y = 6; y < h - 6; y += 1) {
      for (let x = 6; x < 18; x += 1) {
        srcErr += Math.abs(src[(y * w + x) * 4] - 236);
        dstErr += Math.abs(c64[(y * w + x) * 4] - 236);
      }
    }
    expect(dstErr * 3).toBeLessThan(srcErr);
  });

  it("10. [À-Trous] 투명(A=0)/불투명(A=255) 경계에서 알파 헤일로 번짐 차단 및 0-diff를 검증한다", () => {
    const w = 16;
    const h = 16;
    const src = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const off = (y * w + x) * 4;
        src[off] = 220;
        src[off + 1] = 40;
        src[off + 2] = 60;
        src[off + 3] = 255;
      }
    }
    const out64 = new Uint8Array(src.length);
    const outJs = new Uint8Array(src.length);
    rt64.atrousDenoiseStepRgba(src, out64, w, h, 1, 20, 1.5);
    rtJs.atrousDenoiseStepRgba(src, outJs, w, h, 1, 20, 1.5);

    expect(countByteDiffs(out64, outJs)).toBe(0);
    expect(out64[(8 * w + 8) * 4 + 3]).toBe(0);
    expect(out64[(8 * w + 7) * 4 + 3]).toBe(255);
  });

  it("11. [À-Trous] 단색 타일 불변성 및 비정방(37×23)·단일 픽셀(1×1) 경계 안전성을 검증한다", () => {
    const solid = new Uint8Array(37 * 23 * 4);
    for (let i = 0; i < solid.length; i += 4) {
      solid[i] = 91;
      solid[i + 1] = 142;
      solid[i + 2] = 203;
      solid[i + 3] = 250;
    }
    const out = new Uint8Array(solid.length);
    expect(rt64.atrousDenoiseStepRgba(solid, out, 37, 23, 2, 24, 1.6)).toBe(37 * 23);
    expect(countByteDiffs(solid, out)).toBe(0);

    const onePx = new Uint8Array([10, 20, 30, 40]);
    const oneOut = new Uint8Array(4);
    expect(rt64.atrousDenoiseStepRgba(onePx, oneOut, 1, 1, 1, 20, 1.5)).toBe(1);
    expect(Array.from(oneOut)).toEqual([10, 20, 30, 40]);
  });

  it("12. [À-Trous] 잘못된 파라미터(step=0, sigma<=0, 버퍼 길이 불일치)에 결정적 오류를 던진다", () => {
    const src = new Uint8Array(4 * 4 * 4);
    const dst = new Uint8Array(4 * 4 * 4);
    expect(() => rt64.atrousDenoiseStepRgba(src, dst, 4, 4, 0, 20, 1.5)).toThrow();
    expect(() => rt64.atrousDenoiseStepRgba(src, dst, 4, 4, 1, 0, 1.5)).toThrow();
    expect(() => rt64.atrousDenoiseStepRgba(src, new Uint8Array(8), 4, 4, 1, 20, 1.5)).toThrow(RangeError);
  });

  it("13. [600DPI Hairline] 0°/45°/90°/135° 희미한 안티앨리어싱 세선(120..205) 100% 생존 및 0-diff 일치를 검증한다", () => {
    const w = 48;
    const h = 48;
    const gray = new Uint8Array(w * h).fill(255);
    for (let x = 4; x < 44; x += 1) gray[6 * w + x] = 198; // 0°
    for (let y = 14; y < 44; y += 1) gray[y * w + 6] = 202; // 90°
    for (let t = 0; t < 18; t += 1) gray[(14 + t) * w + (14 + t)] = 190; // 45°
    for (let t = 0; t < 18; t += 1) gray[(40 - t) * w + (24 + t)] = 195; // 135°

    const b64 = new Uint8Array(w * h);
    const b32 = new Uint8Array(w * h);
    const bJs = new Uint8Array(w * h);
    const c64 = rt64.hairlineDarkRidgeBinarizeU8(gray, b64, w, h, 128, 20);
    const c32 = rt32.hairlineDarkRidgeBinarizeU8(gray, b32, w, h, 128, 20);
    const cJs = rtJs.hairlineDarkRidgeBinarizeU8(gray, bJs, w, h, 128, 20);

    expect(c64).toBe(c32);
    expect(c64).toBe(cJs);
    expect(countByteDiffs(b64, b32)).toBe(0);
    expect(countByteDiffs(b64, bJs)).toBe(0);

    for (let x = 6; x < 42; x += 1) expect(b64[6 * w + x]).toBe(1);
    for (let y = 16; y < 42; y += 1) expect(b64[y * w + 6]).toBe(1);
    for (let t = 2; t < 16; t += 1) {
      expect(b64[(14 + t) * w + (14 + t)]).toBe(1);
      expect(b64[(40 - t) * w + (24 + t)]).toBe(1);
    }
  });

  it("14. [600DPI Hairline] 1px 밝은 골짜기로 분리된 평행 머리카락 가닥이 유착 없이 분리 유지된다", () => {
    const w = 40;
    const h = 24;
    const gray = new Uint8Array(w * h).fill(255);
    for (let x = 4; x < 36; x += 1) {
      gray[8 * w + x] = 168;
      gray[9 * w + x] = 212;
      gray[10 * w + x] = 168;
      gray[11 * w + x] = 214;
      gray[12 * w + x] = 172;
    }
    const b64 = new Uint8Array(w * h);
    const bJs = new Uint8Array(w * h);
    rt64.hairlineDarkRidgeBinarizeU8(gray, b64, w, h, 128, 20);
    rtJs.hairlineDarkRidgeBinarizeU8(gray, bJs, w, h, 128, 20);

    expect(countByteDiffs(b64, bJs)).toBe(0);
    for (let x = 6; x < 34; x += 1) {
      expect(b64[8 * w + x]).toBe(1);
      expect(b64[9 * w + x]).toBe(0);
      expect(b64[10 * w + x]).toBe(1);
      expect(b64[11 * w + x]).toBe(0);
      expect(b64[12 * w + x]).toBe(1);
    }
  });

  it("15. [600DPI Hairline] 고립 1px 먼지 점은 억제하고 전역 임계 이하 굵은 잉크는 보존한다", () => {
    const w = 24;
    const h = 24;
    const gray = new Uint8Array(w * h).fill(255);
    gray[5 * w + 5] = 158; // 고립 먼지
    gray[0] = 164; // 코너 고립 먼지
    gray[12 * w + 12] = 64; // 굵은 실선 코어

    const bits = new Uint8Array(w * h);
    const ink = rt64.hairlineDarkRidgeBinarizeU8(gray, bits, w, h, 128, 20);
    expect(ink).toBe(1);
    expect(bits[5 * w + 5]).toBe(0);
    expect(bits[0]).toBe(0);
    expect(bits[12 * w + 12]).toBe(1);
  });

  it("16. [600DPI Hairline] 균일 중간 회색(오검출 0)과 음영 스캔 종이 위 펜선 복구 및 0-diff를 검증한다", () => {
    const w = 32;
    const h = 32;
    const uniform = new Uint8Array(w * h).fill(164);
    const uBits64 = new Uint8Array(w * h);
    const uBitsJs = new Uint8Array(w * h);
    expect(rt64.hairlineDarkRidgeBinarizeU8(uniform, uBits64, w, h, 128, 20)).toBe(0);
    expect(rtJs.hairlineDarkRidgeBinarizeU8(uniform, uBitsJs, w, h, 128, 20)).toBe(0);
    expect(countByteDiffs(uBits64, uBitsJs)).toBe(0);

    const shaded = new Uint8Array(w * h).fill(188);
    for (let x = 6; x < 26; x += 1) {
      shaded[14 * w + x] = 136;
      shaded[15 * w + x] = 136;
    }
    const s64 = new Uint8Array(w * h);
    const sJs = new Uint8Array(w * h);
    const ink64 = rt64.hairlineDarkRidgeBinarizeU8(shaded, s64, w, h, 128, 20);
    const inkJs = rtJs.hairlineDarkRidgeBinarizeU8(shaded, sJs, w, h, 128, 20);
    expect(ink64).toBe(inkJs);
    expect(ink64).toBeGreaterThanOrEqual(32);
    expect(countByteDiffs(s64, sJs)).toBe(0);
    expect(s64[14 * w + 16]).toBe(1);
    expect(s64[2 * w + 2]).toBe(0);
  });

  it("17. [600DPI Hairline] 128×128 합성 원고에서 WASM64/WASM32/JS 0-diff 동등성을 검증한다", () => {
    const w = 128;
    const h = 128;
    const rng = createRng(162600);
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i += 1) {
      gray[i] = 236 + Math.trunc(rng() * 19);
    }
    for (let k = 0; k < 10; k += 1) {
      const y = 8 + k * 11;
      for (let x = 8; x < 120; x += 1) {
        gray[y * w + x] = 140 + ((k * 7 + x) % 60);
      }
    }
    const b64 = new Uint8Array(w * h);
    const b32 = new Uint8Array(w * h);
    const bJs = new Uint8Array(w * h);
    expect(rt64.hairlineDarkRidgeBinarizeU8(gray, b64, w, h, 128, 18)).toBe(
      rtJs.hairlineDarkRidgeBinarizeU8(gray, bJs, w, h, 128, 18),
    );
    rt32.hairlineDarkRidgeBinarizeU8(gray, b32, w, h, 128, 18);
    expect(countByteDiffs(b64, b32)).toBe(0);
    expect(countByteDiffs(b64, bJs)).toBe(0);
  });

  it("18. [600DPI Hairline] ridgeThreshold=0 및 버퍼 길이 불일치 오류를 검증한다", () => {
    const g = new Uint8Array(16).fill(255);
    const o = new Uint8Array(16);
    expect(() => rt64.hairlineDarkRidgeBinarizeU8(g, o, 4, 4, 128, 0)).toThrow();
    expect(() => rtJs.hairlineDarkRidgeBinarizeU8(g, o, 4, 4, 128, 0)).toThrow(RangeError);
    expect(() => rt64.hairlineDarkRidgeBinarizeU8(g, new Uint8Array(8), 4, 4, 128, 20)).toThrow(RangeError);
  });

  it("19. [Anti-Bleed] 반투명·불투명 선화 하부 확장 + 전경 깊이 우선 경합 + 0-diff 일치를 검증한다", () => {
    const w = 24;
    const h = 16;
    const ink = new Uint8Array(w * h);
    const labelsIn = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = y * w + x;
        if (x <= 9) labelsIn[idx] = 2;
        else if (x === 10 || x === 12) ink[idx] = 90;
        else if (x === 11) ink[idx] = 255;
        else if (x >= 13 && x <= 18) labelsIn[idx] = 5;
        else if (x === 19) ink[idx] = 240;
      }
    }
    const out64 = new Uint8Array(w * h);
    const out32 = new Uint8Array(w * h);
    const outJs = new Uint8Array(w * h);

    const f64 = rt64.subinkAntibleedDilateU8(ink, labelsIn, out64, w, h, 16, 4);
    const f32 = rt32.subinkAntibleedDilateU8(ink, labelsIn, out32, w, h, 16, 4);
    const fJs = rtJs.subinkAntibleedDilateU8(ink, labelsIn, outJs, w, h, 16, 4);

    expect(f64).toBe(h * 4);
    expect(f64).toBe(f32);
    expect(f64).toBe(fJs);
    expect(countByteDiffs(out64, out32)).toBe(0);
    expect(countByteDiffs(out64, outJs)).toBe(0);

    for (let y = 0; y < h; y += 1) {
      expect(out64[y * w + 10]).toBe(2); // 좌측 AA 가장자리: 영역 2
      expect(out64[y * w + 11]).toBe(5); // 중앙 불투명 잉크: 전경(5) 승리
      expect(out64[y * w + 12]).toBe(5); // 우측 AA 가장자리: 영역 5
      expect(out64[y * w + 19]).toBe(5); // 외곽 잉크: 영역 5
      for (let x = 20; x < w; x += 1) {
        expect(out64[y * w + x]).toBe(0); // 잉크 너머 비선화 영역 누출 0건
      }
    }
  });

  it("20. [Anti-Bleed] 기존 비영(core) 레이어는 어떤 반경에서도 절대 덮어쓰지 않는다", () => {
    const w = 16;
    const h = 16;
    const ink = new Uint8Array(w * h).fill(200);
    const labelsIn = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (x < 6) labelsIn[y * w + x] = 1;
        else if (x >= 10) labelsIn[y * w + x] = 7;
      }
    }
    const out = new Uint8Array(w * h);
    rt64.subinkAntibleedDilateU8(ink, labelsIn, out, w, h, 10, 8);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < 6; x += 1) expect(out[y * w + x]).toBe(1);
      for (let x = 10; x < w; x += 1) expect(out[y * w + x]).toBe(7);
    }
  });

  it("21. [Anti-Bleed] 직교 이웃이 없는 45° 대각선 반투명 가장자리도 누락 없이 채우고 0-diff를 유지한다", () => {
    const w = 10;
    const h = 10;
    const ink = new Uint8Array(w * h);
    const labelsIn = new Uint8Array(w * h);
    labelsIn[3 * w + 3] = 4;
    ink[4 * w + 4] = 48;
    const out64 = new Uint8Array(w * h);
    const outJs = new Uint8Array(w * h);
    expect(rt64.subinkAntibleedDilateU8(ink, labelsIn, out64, w, h, 16, 2)).toBe(1);
    expect(rtJs.subinkAntibleedDilateU8(ink, labelsIn, outJs, w, h, 16, 2)).toBe(1);
    expect(out64[4 * w + 4]).toBe(4);
    expect(countByteDiffs(out64, outJs)).toBe(0);
  });

  it("22. [Anti-Bleed] maxRadius=0 불변 복사 및 inkFloor=0/길이 불일치 오류를 검증한다", () => {
    const w = 8;
    const h = 8;
    const ink = new Uint8Array(w * h).fill(255);
    const labelsIn = new Uint8Array(w * h);
    labelsIn[0] = 3;
    const out = new Uint8Array(w * h);
    expect(rt64.subinkAntibleedDilateU8(ink, labelsIn, out, w, h, 16, 0)).toBe(0);
    expect(countByteDiffs(labelsIn, out)).toBe(0);
    expect(() => rt64.subinkAntibleedDilateU8(ink, labelsIn, out, w, h, 0, 2)).toThrow();
    expect(() => rtJs.subinkAntibleedDilateU8(ink, labelsIn, out, w, h, 0, 2)).toThrow(RangeError);
    expect(() => rt64.subinkAntibleedDilateU8(ink, labelsIn, new Uint8Array(4), w, h, 16, 2)).toThrow(RangeError);
  });

  it("23. [Live Wiring] registerDenoiseAccelerator: true 로드 시 denoiseStudioRgbaAtrous가 실물 WASM64로 가속 실행된다", async () => {
    const rt = await loadFastKernelsExtRuntime({
      forceBackend: "wasm64",
      wasm64Bytes,
      registerDenoiseAccelerator: true,
    });
    try {
      expect(getStudioDenoiseWasm64Accelerator()).toBe(rt);

      const w = 32;
      const h = 32;
      const src = buildNoisyInkEdgeRgba(w, h, 9001);
      const wasmRes = denoiseStudioRgbaAtrous(src, w, h, {
        levels: 3,
        sigmaColor: 26,
        sigmaSpatial: 1.8,
      });
      const jsRes = denoiseStudioRgbaAtrous(src, w, h, {
        levels: 3,
        sigmaColor: 26,
        sigmaSpatial: 1.8,
        accelerator: null,
      });

      expect(wasmRes.backend).toBe("wasm64");
      expect(wasmRes.accelerated).toBe(true);
      expect(wasmRes.levelsExecuted).toBe(3);
      expect(wasmRes.processedPixels).toBe(w * h);

      expect(jsRes.backend).toBe("js");
      expect(jsRes.accelerated).toBe(false);
      // 실물 f32 Rust WASM64와 f64 JS 폴백이 최대 1 LSB 이내로 정밀 일치해야 한다.
      expect(maxByteDiff(wasmRes.output, jsRes.output)).toBeLessThanOrEqual(1);
    } finally {
      rt.dispose();
    }
    expect(getStudioDenoiseWasm64Accelerator()).toBeNull();
  });

  it("24. [Live Wiring] 명시적 wasm32 가속기 주입 및 dispose 후 호출 차단과 선형 메모리 재사용을 검증한다", async () => {
    const src = buildNoisyInkEdgeRgba(24, 24, 42);
    const res32 = denoiseStudioRgbaAtrous(src, 24, 24, { accelerator: rt32, levels: 2 });
    expect(res32.backend).toBe("wasm32");
    expect(res32.accelerated).toBe(true);

    // 동일 크기 30회 반복 호출 시 선형 메모리 무한 증가가 없어야 한다.
    const out = new Uint8Array(src.length);
    rt64.atrousDenoiseStepRgba(src, out, 24, 24, 1, 24, 1.8);
    const memBefore = rt64.getLinearMemoryBytes();
    for (let i = 0; i < 30; i += 1) {
      rt64.atrousDenoiseStepRgba(src, out, 24, 24, 1, 24, 1.8);
    }
    expect(rt64.getLinearMemoryBytes()).toBe(memBefore);

    const tempRt = await createFastKernelsExtFromBytes(wasm64Bytes, { expectMemory64: true });
    tempRt.dispose();
    expect(tempRt.getLinearMemoryBytes()).toBe(0);
    expect(() => tempRt.atrousDenoiseStepRgba(src, out, 24, 24, 1, 24, 1.8)).toThrow();
  });

  it("25. [Dual ABI i64 FFI] createDualAddressWidthWasmAdapter 원시 BigInt(i64) 포인터 호출 및 null/별칭(-1) 방어를 검증한다", async () => {
    const { instance } = await WebAssembly.instantiate(wasm64Bytes.slice().buffer, {});
    const dual = createDualAddressWidthWasmAdapter<Record<string, unknown>>(instance.exports, {
      binaryBytes: wasm64Bytes,
    });
    expect(dual.addressBits).toBe(64);
    expect(dual.memory64Active).toBe(true);
    expect(dual.callKernel("wasm_fast_kernels_ext_capabilities")).toBe(0x07);

    const ptr = dual.allocBigInt(64);
    expect(typeof ptr).toBe("bigint");
    expect(ptr > BigInt(0)).toBe(true);
    try {
      // null 포인터 및 동일 포인터(overlap/alias)는 FFI_ERR_NULL_OR_ALIAS(-1) 반환
      expect(dual.callKernel("wasm_atrous_denoise_step_rgba", BigInt(0), ptr, 4, 4, 1, 20, 1.5)).toBe(-1);
      expect(dual.callKernel("wasm_atrous_denoise_step_rgba", ptr, ptr, 4, 4, 1, 20, 1.5)).toBe(-1);
      expect(dual.callKernel("wasm_hairline_dark_ridge_binarize_u8", ptr, ptr, 4, 4, 128, 20)).toBe(-1);
      expect(dual.callKernel("wasm_subink_antibleed_dilate_u8", ptr, ptr, ptr, 4, 4, 16, 2)).toBe(-1);
    } finally {
      dual.freeBigInt(ptr, 64);
    }
  });

  it("26. [Source Hygiene] 신규 Track-2 TS 소스 파일이 720줄 상한, 무-스토리지, 무-ts-nocheck 규정을 준수한다", () => {
    const sourceFiles = [
      path.join(BRIDGE_DIR, "wasm64-fast-kernels-ext-loader.ts"),
      path.join(BRIDGE_DIR, "wasm64-fast-kernels-ext-js-fallback.ts"),
      path.join(BRIDGE_DIR, "wasm64-fast-kernels-codec-js-fallback.ts"),
    ];
    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, "utf8");
      const lines = content.split("\n").length;
      expect(lines).toBeLessThanOrEqual(720);
      expect(content).not.toMatch(/\b(?:localStorage|sessionStorage)\b/u);
      expect(content).not.toContain("@ts-nocheck");
    }
    const testLines = readFileSync(
      path.join(BRIDGE_DIR, "wasm64-fast-kernels-ext-loader.test.ts"),
      "utf8",
    ).split("\n").length;
    expect(testLines).toBeLessThanOrEqual(720);
  });

  it("27. [Streaming Instantiate] URL 로드 시 Content-Length 없이도 instantiateStreaming을 우선 사용하고 실패 시 arrayBuffer 폴백한다", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    try {
      const rtStream = await loadFastKernelsExtRuntime({
        fetchFn: async () => new Response(wasm64Bytes.slice().buffer, { status: 200, headers: { "content-type": "application/wasm" } }),
      });
      expect(streamSpy).toHaveBeenCalledTimes(1);
      expect(rtStream.backend).toBe("wasm64");
      rtStream.dispose();

      streamSpy.mockRejectedValueOnce(new TypeError("stream fail"));
      const rtFallback = await loadFastKernelsExtRuntime({
        fetchFn: async () => new Response(wasm64Bytes.slice().buffer, { status: 200, headers: { "content-type": "application/wasm" } }),
      });
      expect(rtFallback.backend).toBe("wasm64");
      expect(rtFallback.getMetadata().wasmByteLength).toBe(wasm64Bytes.byteLength);
      rtFallback.dispose();
    } finally {
      streamSpy.mockRestore();
    }
  });

  it("28. [Slot OOM] ensureSlot 확장 실패 시 dispose() 이중 해제가 0건이다", async () => {
    const freeCounts = new Map<string, number>();
    let failAlloc = false;
    const orig = WebAssembly.instantiate.bind(WebAssembly);
    const spy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (s: BufferSource, i?: WebAssembly.Imports) => {
      const r = await orig(s, i), e = r.instance.exports;
      const w = { ...e, wasm_alloc: (n: number) => (failAlloc ? 0 : (e.wasm_alloc as (x: number) => number)(n)),
        wasm_free: (p: number, n: number) => { const k = `${p}:${n}`; freeCounts.set(k, (freeCounts.get(k) ?? 0) + 1); (e.wasm_free as (a: number, b: number) => void)(p, n); } };
      return { module: r.module, instance: { exports: w } as WebAssembly.Instance };
    }) as typeof WebAssembly.instantiate);
    try {
      const rt = await createFastKernelsExtFromBytes(wasm32Bytes, { expectMemory64: false });
      rt.crc32IeeeU8(new Uint8Array(64));
      failAlloc = true;
      expect(() => rt.crc32IeeeU8(new Uint8Array(256))).toThrow(/할당 실패/);
      rt.dispose();
      for (const [k, c] of freeCounts) expect(c, k).toBe(1);
    } finally { spy.mockRestore(); }
  });
});
