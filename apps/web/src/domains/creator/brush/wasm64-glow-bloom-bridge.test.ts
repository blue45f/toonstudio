import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  createFastKernelsExtFromBytes,
  registerFastKernelsExtRuntime,
  type FastKernelsExtRuntime,
} from "../wasm64/runtime-bridge/wasm64-fast-kernels-ext-loader";
import {
  resolveStudioFxGlowBloomProfile,
  separableBoxBlurAlpha,
} from "./studio-fx-glow-bloom-runtime";
import {
  releaseWasmGlowBloomScratch,
  tryWasmGlowBloomAlphaBlurLutRgba,
} from "./wasm64-glow-bloom-bridge";

const WASM_DIR = path.resolve(process.cwd(), "apps/web/public/wasm");

function makeMaskRgba(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  const cx = w * 0.45;
  const cy = h * 0.52;
  const r = Math.max(2, Math.min(w, h) * 0.25);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) {
        const off = (y * w + x) * 4;
        buf[off] = 255;
        buf[off + 1] = 255;
        buf[off + 2] = 255;
        buf[off + 3] = Math.round((1 - d / (r + 1)) * 255);
      }
    }
  }
  return buf;
}

function runJsReference(
  maskRgba: Uint8ClampedArray,
  lut: Uint8Array,
  w: number,
  h: number,
  sigma: number,
  cr: number,
  cg: number,
  cb: number,
  ca: number,
): Uint8ClampedArray {
  const n = w * h;
  const src = new Uint16Array(n);
  const tmp = new Uint16Array(n);
  const dst = new Uint16Array(n);
  for (let i = 0; i < n; i += 1) src[i] = maskRgba[i * 4 + 3]!;
  separableBoxBlurAlpha(src, tmp, dst, w, h, sigma);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const raw = dst[i]!;
    const a = lut[raw > 255 ? 255 : raw]!;
    const off = i * 4;
    out[off] = cr;
    out[off + 1] = cg;
    out[off + 2] = cb;
    out[off + 3] = ca >= 0.999 ? a : Math.round(a * ca);
  }
  if (w > 2 && h > 2) {
    for (let x = 0; x < w; x += 1) {
      out[x * 4 + 3] = 0;
      out[((h - 1) * w + x) * 4 + 3] = 0;
    }
    for (let y = 0; y < h; y += 1) {
      out[y * w * 4 + 3] = 0;
      out[(y * w + w - 1) * 4 + 3] = 0;
    }
  }
  return out;
}

describe("wasm64-glow-bloom-bridge", () => {
  let rt32: FastKernelsExtRuntime;
  let rt64: FastKernelsExtRuntime;

  beforeAll(async () => {
    rt32 = await createFastKernelsExtFromBytes(
      new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels.wasm"))),
      { expectMemory64: false },
    );
    rt64 = await createFastKernelsExtFromBytes(
      new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels-memory64.wasm"))),
      { expectMemory64: true },
    );
  });

  afterEach(() => {
    releaseWasmGlowBloomScratch(rt32.getRawExports?.());
    releaseWasmGlowBloomScratch(rt64.getRawExports?.());
    registerFastKernelsExtRuntime(null);
  });

  it("미예열 상태에서는 null을 반환한다", () => {
    const mask = makeMaskRgba(8, 8);
    const out = new Uint8ClampedArray(mask.length);
    const lut = resolveStudioFxGlowBloomProfile(16, false).alphaLut;
    expect(tryWasmGlowBloomAlphaBlurLutRgba(mask, out, lut, 8, 8, 3, 255, 68, 136, 1)).toBeNull();
  });

  it("wasm32 및 memory64가 JS boxesForGauss+블러+LUT+외곽1px 투명화와 비트 단위(maxLsb===0) 일치한다", () => {
    const cases: ReadonlyArray<readonly [number, number, number, boolean, number]> = [
      [2, 2, 0.05, false, 1.0],
      [2, 2, 2.0, true, 0.5],
      [31, 31, 3.0, false, 1.0],
      [63, 47, 6.0, true, 0.72],
      [128, 96, 12.5, false, 0.85],
    ];
    for (const [w, h, sigma, soft, ca] of cases) {
      const mask = makeMaskRgba(w, h);
      const lut = resolveStudioFxGlowBloomProfile(16, soft).alphaLut;
      const expected = runJsReference(mask, lut, w, h, sigma, 0x38, 0xbd, 0xf8, ca);

      for (const rt of [rt32, rt64]) {
        registerFastKernelsExtRuntime(rt);
        const got = new Uint8ClampedArray(mask.length);
        const processed = tryWasmGlowBloomAlphaBlurLutRgba(mask, got, lut, w, h, sigma, 0x38, 0xbd, 0xf8, ca);
        expect(processed).toBe(w * h);
        let maxLsb = 0;
        for (let i = 0; i < expected.length; i += 1) {
          maxLsb = Math.max(maxLsb, Math.abs(got[i]! - expected[i]!));
        }
        expect(maxLsb, `backend=${rt.backend} ${w}x${h} sigma=${sigma}`).toBe(0);
      }
    }
  });

  it("WASM 음수 반환 코드는 무음 폴백 없이 예외로 전파한다 (ADR-0018)", () => {
    const raw = rt32.getRawExports?.();
    expect(raw).toBeTruthy();
    const faulty: FastKernelsExtRuntime = {
      ...rt32,
      getRawExports: () => ({
        ...raw,
        wasm_glow_bloom_alpha_blur_lut_rgba: () => -3,
      }),
    };
    registerFastKernelsExtRuntime(faulty);
    const mask = makeMaskRgba(8, 8);
    const out = new Uint8ClampedArray(mask.length);
    const lut = resolveStudioFxGlowBloomProfile(16, false).alphaLut;
    expect(() =>
      tryWasmGlowBloomAlphaBlurLutRgba(mask, out, lut, 8, 8, 3, 255, 68, 136, 1),
    ).toThrow(/wasm_glow_bloom_alpha_blur_lut_rgba.*-3/u);
  });

  it("과도한 sigma(1e20, 16384.5)와 치수(>16384)는 할당·예외 없이 null을 반환한다", () => {
    const raw = rt32.getRawExports?.();
    let allocCalls = 0;
    const spyRt: FastKernelsExtRuntime = {
      ...rt32,
      getRawExports: () => ({
        ...raw,
        wasm_alloc: (...args: (number | bigint)[]) => {
          allocCalls += 1;
          return (raw!.wasm_alloc as (...a: (number | bigint)[]) => number | bigint)(...args);
        },
      }),
    };
    registerFastKernelsExtRuntime(spyRt);
    const mask = makeMaskRgba(8, 8);
    const out = new Uint8ClampedArray(mask.length);
    const lut = resolveStudioFxGlowBloomProfile(16, false).alphaLut;
    expect(tryWasmGlowBloomAlphaBlurLutRgba(mask, out, lut, 8, 8, 1e20, 255, 68, 136, 1)).toBeNull();
    expect(tryWasmGlowBloomAlphaBlurLutRgba(mask, out, lut, 8, 8, 16_384.5, 255, 68, 136, 1)).toBeNull();
    expect(tryWasmGlowBloomAlphaBlurLutRgba(mask, out, lut, 16_385, 1, 3, 255, 68, 136, 1)).toBeNull();
    expect(allocCalls).toBe(0);
  });
});
