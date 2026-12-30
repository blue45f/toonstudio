import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  applyVividWatercolorEdgeRgba,
  applyVividWatercolorEdgeRgbaInplace,
  applyVividWatercolorEdgeToImageData,
} from "../../brush/studio-watercolor-and-bristle-enhancements";
import {
  createFastKernelsExtFromBytes,
  registerFastKernelsExtRuntime,
  type FastKernelsExtRuntime,
} from "./wasm64-fast-kernels-ext-loader";
import {
  releaseWasmWatercolorEdgeScratch,
  tryWasmVividWatercolorEdgeRgba,
  tryWasmVividWatercolorEdgeRgbaInplace,
} from "./wasm64-watercolor-edge-bridge";

const WASM_DIR = path.resolve(process.cwd(), "apps/web/public/wasm");

function makeWatercolorBlobRgba(w: number, h: number, seed = 42): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  let s = seed >>> 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const off = (y * w + x) * 4;
      const inBlob = Math.hypot(x - w / 2, y - h / 2) < Math.min(w, h) * 0.38;
      s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
      buf[off] = s >>> 24;
      s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
      buf[off + 1] = s >>> 24;
      s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
      buf[off + 2] = s >>> 24;
      s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
      buf[off + 3] = inBlob ? 100 + (s >>> 25) : (s >>> 24) < 30 ? s >>> 24 : 0;
    }
  }
  return buf;
}

function maxByteDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): { maxLsb: number; diffBytes: number } {
  let maxLsb = 0;
  let diffBytes = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs(a[i]! - b[i]!);
    if (d > maxLsb) maxLsb = d;
    if (d > 0) diffBytes += 1;
  }
  return { maxLsb, diffBytes };
}

describe("wasm64-watercolor-edge-bridge", () => {
  let rt32: FastKernelsExtRuntime;
  let rt64: FastKernelsExtRuntime;

  beforeAll(async () => {
    const wasm32Bytes = new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels.wasm")));
    const wasm64Bytes = new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels-memory64.wasm")));
    rt32 = await createFastKernelsExtFromBytes(wasm32Bytes, { expectMemory64: false });
    rt64 = await createFastKernelsExtFromBytes(wasm64Bytes, { expectMemory64: true });
  });

  afterEach(() => {
    releaseWasmWatercolorEdgeScratch(rt32.getRawExports?.());
    releaseWasmWatercolorEdgeScratch(rt64.getRawExports?.());
    registerFastKernelsExtRuntime(null);
  });

  it("미예열 상태에서는 null을 반환하고 JS 참조 경로로 동작한다", () => {
    const src = makeWatercolorBlobRgba(16, 16);
    expect(tryWasmVividWatercolorEdgeRgbaInplace(src, 16, 16, 0.85, 0.35, 0.22)).toBeNull();
    const res = applyVividWatercolorEdgeRgba(src, 16, 16, { strength01: 0.85 });
    expect(res.vividEdgePixelCount).toBeGreaterThan(0);
  });

  it("wasm32 및 memory64가 JS 참조와 동등한 결과(edgeCount 동일, maxLsb <= 1)를 내고 입력 불변/제자리 계약을 지킨다", () => {
    const cases: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [13, 11, 0.78, 0.35, 0.22],
      [64, 64, 0.85, 0.35, 0.22],
      [256, 256, 0.85, 0.35, 0.22],
      [29, 19, 1.0, 0.9, 0.6],
    ];
    for (const [w, h, s, c, cl] of cases) {
      const src = makeWatercolorBlobRgba(w, h, w * 31 + h * 17);
      const srcSnapshot = new Uint8ClampedArray(src);
      registerFastKernelsExtRuntime(null);
      const jsRef = applyVividWatercolorEdgeRgba(src, w, h, {
        strength01: s,
        chromaBoost01: c,
        interiorClarify01: cl,
      });

      for (const rt of [rt32, rt64]) {
        registerFastKernelsExtRuntime(rt);
        const outCopy = applyVividWatercolorEdgeRgba(src, w, h, {
          strength01: s,
          chromaBoost01: c,
          interiorClarify01: cl,
        });
        expect(src).toEqual(srcSnapshot);
        expect(outCopy.vividEdgePixelCount).toBe(jsRef.vividEdgePixelCount);
        expect(Math.abs(outCopy.edgeToInteriorContrastRatio - jsRef.edgeToInteriorContrastRatio)).toBeLessThan(1e-5);
        expect(maxByteDiff(outCopy.rgba, jsRef.rgba).maxLsb).toBeLessThanOrEqual(1);

        const inplaceBuf = new Uint8ClampedArray(src);
        const inplaceStats = applyVividWatercolorEdgeRgbaInplace(inplaceBuf, w, h, {
          strength01: s,
          chromaBoost01: c,
          interiorClarify01: cl,
        });
        expect(inplaceStats.vividEdgePixelCount).toBe(jsRef.vividEdgePixelCount);
        expect(inplaceBuf).toEqual(outCopy.rgba);
      }
    }
  });

  it("JS 경계 알파 70/90/140/180/190 및 edgeCount===0 내부 타일 비변경 계약을 지킨다", () => {
    const vals = [70, 90, 140, 180, 190];
    const w = vals.length * 3 + 1;
    const h = 3;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < vals.length; i += 1) {
      const a0 = vals[i]!;
      const mn = Math.floor((a0 * 9) / 10);
      const x = 1 + i * 3;
      const off = (w + x) * 4;
      src[off] = 200;
      src[off + 1] = 80;
      src[off + 2] = 40;
      src[off + 3] = a0;
      src[x * 4 + 3] = mn;
      src[(2 * w + x) * 4 + 3] = 255;
      src[(w + x - 1) * 4 + 3] = mn;
      src[(w + x + 1) * 4 + 3] = 255;
    }
    registerFastKernelsExtRuntime(null);
    const jsRef = applyVividWatercolorEdgeRgba(src, w, h, {
      strength01: 0.85,
      chromaBoost01: 0.4,
      interiorClarify01: 0.25,
    });
    for (const rt of [rt32, rt64]) {
      registerFastKernelsExtRuntime(rt);
      const wasmRes = applyVividWatercolorEdgeRgba(src, w, h, {
        strength01: 0.85,
        chromaBoost01: 0.4,
        interiorClarify01: 0.25,
      });
      expect(wasmRes.vividEdgePixelCount).toBe(jsRef.vividEdgePixelCount);
      expect(wasmRes.rgba).toEqual(jsRef.rgba);

      const solidData = new Uint8ClampedArray(8 * 8 * 4);
      for (let i = 0; i < 64; i += 1) {
        solidData[i * 4] = 100;
        solidData[i * 4 + 1] = 140;
        solidData[i * 4 + 2] = 200;
        solidData[i * 4 + 3] = 180;
      }
      const solidSnapshot = new Uint8ClampedArray(solidData);
      const changed = applyVividWatercolorEdgeToImageData(
        { data: solidData, width: 8, height: 8 },
        0.85,
      );
      expect(changed).toBe(0);
      expect(solidData).toEqual(solidSnapshot);
    }
  });

  it("후행 바이트 보존·비정수 치수 null 반환·WASM 커널 음수 코드 예외 전파(ADR-0018)를 지킨다", () => {
    registerFastKernelsExtRuntime(rt32);
    const srcWithTail = new Uint8ClampedArray(8 * 8 * 4 + 5);
    srcWithTail.set(makeWatercolorBlobRgba(8, 8, 7), 0);
    srcWithTail.set([11, 22, 33, 44, 55], 8 * 8 * 4);
    const copyRes = applyVividWatercolorEdgeRgba(srcWithTail, 8, 8, { strength01: 0.8 });
    expect(Array.from(copyRes.rgba.subarray(8 * 8 * 4))).toEqual([11, 22, 33, 44, 55]);

    expect(tryWasmVividWatercolorEdgeRgba(srcWithTail, srcWithTail, 8.5, 8, 0.8, 0.35, 0.22)).toBeNull();
    expect(tryWasmVividWatercolorEdgeRgba(srcWithTail, srcWithTail, 2, 8, 0.8, 0.35, 0.22)).toBeNull();

    const raw = rt32.getRawExports?.();
    expect(raw).toBeTruthy();
    const faultyRt: FastKernelsExtRuntime = {
      ...rt32,
      getRawExports: () => ({
        ...raw,
        wasm_vivid_watercolor_edge_rgba_inplace: () => -7,
      }),
    };
    registerFastKernelsExtRuntime(faultyRt);
    expect(() =>
      tryWasmVividWatercolorEdgeRgbaInplace(new Uint8ClampedArray(4 * 4 * 4), 4, 4, 0.8, 0.35, 0.22),
    ).toThrow(/wasm_vivid_watercolor_edge_rgba_inplace.*-7/u);
  });

  it("wasm32에서 byteLen > MAX_U32 사전 가드와 memory64 4GiB 이상 정렬 포인터를 안전 처리한다", () => {
    registerFastKernelsExtRuntime(rt32);
    // width * height * 4 = 32768 * 32768 * 4 = 4_294_967_296 (> MAX_U32)
    const fakeLargeView = { length: 32768 * 32768 * 4 } as unknown as Uint8ClampedArray;
    expect(tryWasmVividWatercolorEdgeRgba(fakeLargeView, fakeLargeView, 32768, 32768, 0.8, 0.35, 0.22)).toBeNull();

    // memory64 > 4GiB 정렬 오프셋(2^32 + 4)에서 statPtr % 4 === 0 통과 & >>> 2 절단 없음 검증
    const highPtr = BigInt(0x1_0000_0004);
    const raw64 = rt64.getRawExports?.();
    expect(raw64).toBeTruthy();
    let seenStatPtr: unknown = null;
    const mockMem = new WebAssembly.Memory({ initial: 1 });
    let allocCount = 0;
    const highAddrRt: FastKernelsExtRuntime = {
      ...rt64,
      getRawExports: () => ({
        ...raw64,
        memory: mockMem,
        wasm_alloc: () => {
          allocCount += 1;
          return allocCount === 1 ? BigInt(16) : highPtr;
        },
        wasm_free: () => undefined,
        wasm_vivid_watercolor_edge_rgba_inplace: (
          _rgbaPtr: unknown,
          _w: number,
          _h: number,
          _s: number,
          _c: number,
          _i: number,
          statPtrArg: unknown,
        ) => {
          seenStatPtr = statPtrArg;
          return 0;
        },
      }),
    };
    registerFastKernelsExtRuntime(highAddrRt);
    const small = new Uint8ClampedArray(4 * 4 * 4);
    // f32[highPtr / 4] out-of-bounds read yields undefined -> fallback 1 without corrupting f32[1] (offset 4)
    const f32View = new Float32Array(mockMem.buffer);
    f32View[1] = 42.5;
    const res = tryWasmVividWatercolorEdgeRgbaInplace(small, 4, 4, 0.8, 0.35, 0.22);
    expect(seenStatPtr).toBe(highPtr);
    expect(res).toEqual({ vividEdgePixelCount: 0, edgeToInteriorContrastRatio: 1 });
    expect(f32View[1]).toBe(42.5);
  });
});
