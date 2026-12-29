import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  linearSrgbToOklab,
  mixSpectral38BandSrgb8,
  oklabDeltaE,
  spectralSrgbToLinear01,
} from "../pigment/spectral-38band-km";
import {
  SPECTRAL_KM_LUT_CHANNELS,
  SPECTRAL_KM_LUT_F16_BYTES,
  SPECTRAL_KM_LUT_F32_BYTES,
  SPECTRAL_KM_LUT_FLOAT_COUNT,
  SPECTRAL_KM_LUT_SIZE,
  SPECTRAL_KM_LUT_TEXEL_COUNT,
  buildSpectralKmLut32,
  decodeFloat16BitsToFloat32,
  encodeFloat32ToFloat16Bits,
  mixSpectralKmLut32Srgb8Into,
  sampleSpectralKmLut32F16Into,
  sampleSpectralKmLut32F32Into,
  type SpectralKmLutPrecision,
} from "../pigment/spectral-km-lut";

function createMulberry32(seedInit: number): () => number {
  let seed = seedInit | 0;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("spectral-km-lut (자체 설계 32³ f32/f16 Kubelka-Munk LUT)", () => {
  it("정확한 바이트 크기(512 KiB / 256 KiB)·결정론성·유한 [-1, 1] 범위를 보장한다", () => {
    expect(SPECTRAL_KM_LUT_SIZE).toBe(32);
    expect(SPECTRAL_KM_LUT_CHANNELS).toBe(4);
    expect(SPECTRAL_KM_LUT_TEXEL_COUNT).toBe(32_768);
    expect(SPECTRAL_KM_LUT_FLOAT_COUNT).toBe(131_072);
    expect(SPECTRAL_KM_LUT_F32_BYTES).toBe(512 * 1024);
    expect(SPECTRAL_KM_LUT_F16_BYTES).toBe(256 * 1024);

    const first = buildSpectralKmLut32();
    const second = buildSpectralKmLut32();
    expect(first.f32.byteLength).toBe(SPECTRAL_KM_LUT_F32_BYTES);
    expect(first.f16.byteLength).toBe(SPECTRAL_KM_LUT_F16_BYTES);
    expect(first.f32).toStrictEqual(second.f32);
    expect(first.f16).toStrictEqual(second.f16);

    let nonFiniteCount = 0;
    let outOfRangeCount = 0;
    let maxF16QuantErr = 0;
    for (let i = 0; i < SPECTRAL_KM_LUT_FLOAT_COUNT; i += 1) {
      const f32Val = first.f32[i]!;
      const f16Val = decodeFloat16BitsToFloat32(first.f16[i]!);
      if (!Number.isFinite(f32Val) || !Number.isFinite(f16Val)) nonFiniteCount += 1;
      const limitLo = i % 4 === 0 ? 0 : -1;
      if (f32Val < limitLo || f32Val > 1) outOfRangeCount += 1;
      const err = Math.abs(f16Val - f32Val);
      if (err > maxF16QuantErr) maxF16QuantErr = err;
    }
    expect(nonFiniteCount).toBe(0);
    expect(outOfRangeCount).toBe(0);
    expect(maxF16QuantErr).toBeLessThanOrEqual(0.0005);
  });

  it("IEEE-754 binary16 인코딩·디코딩이 NaN·±Inf·±0·서브노멀·반올림 경계를 정확히 보존한다", () => {
    expect(encodeFloat32ToFloat16Bits(0)).toBe(0x0000);
    expect(Object.is(decodeFloat16BitsToFloat32(0x0000), 0)).toBe(true);
    expect(encodeFloat32ToFloat16Bits(-0)).toBe(0x8000);
    expect(Object.is(decodeFloat16BitsToFloat32(0x8000), -0)).toBe(true);

    expect(encodeFloat32ToFloat16Bits(Number.POSITIVE_INFINITY)).toBe(0x7c00);
    expect(encodeFloat32ToFloat16Bits(Number.NEGATIVE_INFINITY)).toBe(0xfc00);
    expect(decodeFloat16BitsToFloat32(0x7c00)).toBe(Number.POSITIVE_INFINITY);
    expect(decodeFloat16BitsToFloat32(0xfc00)).toBe(Number.NEGATIVE_INFINITY);

    expect(Number.isNaN(decodeFloat16BitsToFloat32(encodeFloat32ToFloat16Bits(Number.NaN)))).toBe(true);
    // 하위 맨티사 비트만 있는 NaN 도 Inf 로 붕괴하지 않고 quiet NaN 을 유지해야 한다.
    const lowBitNanBuf = new ArrayBuffer(4);
    new Uint32Array(lowBitNanBuf)[0] = 0x7f800001;
    const lowBitNan = new Float32Array(lowBitNanBuf)[0]!;
    expect(Number.isNaN(decodeFloat16BitsToFloat32(encodeFloat32ToFloat16Bits(lowBitNan)))).toBe(true);

    expect(encodeFloat32ToFloat16Bits(65504)).toBe(0x7bff);
    expect(decodeFloat16BitsToFloat32(0x7bff)).toBe(65504);
    expect(encodeFloat32ToFloat16Bits(65520)).toBe(0x7c00);
    expect(encodeFloat32ToFloat16Bits(-70000)).toBe(0xfc00);

    expect(encodeFloat32ToFloat16Bits(2 ** -14)).toBe(0x0400);
    expect(encodeFloat32ToFloat16Bits(2 ** -24)).toBe(0x0001);
    expect(encodeFloat32ToFloat16Bits(2 ** -25)).toBe(0x0000);
    expect(encodeFloat32ToFloat16Bits(3 * 2 ** -26)).toBe(0x0001);
    expect(encodeFloat32ToFloat16Bits(-3 * 2 ** -26)).toBe(0x8001);
    expect(encodeFloat32ToFloat16Bits(2 ** -30)).toBe(0x0000);
    expect(encodeFloat32ToFloat16Bits(-(2 ** -30))).toBe(0x8000);
    // 최대 서브노멀 상단 반올림 → 최소 정규수(2^-14) 승격.
    expect(encodeFloat32ToFloat16Bits(2 ** -14 - 2 ** -26)).toBe(0x0400);
    expect(decodeFloat16BitsToFloat32(encodeFloat32ToFloat16Bits(1 / 3))).toBeCloseTo(1365 / 4096, 10);
  });

  it("삼선형 조회가 격자점·클램핑·짧은 버퍼 예외를 정확히 처리한다", () => {
    const lut = buildSpectralKmLut32();
    const out = new Float64Array(4);

    // 백색(1,1,1) => u0=1, u1=0, u2=0, u3=0
    sampleSpectralKmLut32F32Into(lut.f32, 1, 1, 1, out);
    expect(Array.from(out)).toEqual([1, 0, 0, 0]);
    sampleSpectralKmLut32F16Into(lut.f16, 1, 1, 1, out);
    expect(Array.from(out)).toEqual([1, 0, 0, 0]);

    // 범위 밖 / NaN 입력은 [0, 1] 로 클램핑된다.
    sampleSpectralKmLut32F32Into(lut.f32, Number.NaN, -5, 9, out);
    const refClamped = new Float64Array(4);
    sampleSpectralKmLut32F32Into(lut.f32, 0, 0, 1, refClamped);
    expect(Array.from(out)).toEqual(Array.from(refClamped));

    expect(() => sampleSpectralKmLut32F32Into(new Float32Array(16), 0.5, 0.5, 0.5, out)).toThrow(RangeError);
    expect(() => sampleSpectralKmLut32F16Into(new Uint16Array(16), 0.5, 0.5, 0.5, out)).toThrow(RangeError);
  });

  it("32³ f32/f16 LUT 혼색이 직접 38밴드 KM 정본 대비 1 LSB 미만 오차·녹색 보존을 유지한다", () => {
    const lut = buildSpectralKmLut32();
    const rand = createMulberry32(0x20261229);
    const pairs: Array<readonly [readonly [number, number, number], readonly [number, number, number]]> = [
      [[250, 224, 13], [10, 41, 158]],
      [[250, 214, 0], [0, 54, 209]],
      [[0, 180, 235], [220, 20, 140]],
      [[220, 30, 30], [30, 160, 50]],
      [[255, 255, 255], [0, 0, 0]],
      [[2, 2, 2], [4, 4, 4]],
      [[1, 0, 5], [5, 2, 0]],
    ];
    for (let i = 0; i < 200; i += 1) {
      pairs.push([
        [Math.floor(rand() * 256), Math.floor(rand() * 256), Math.floor(rand() * 256)],
        [Math.floor(rand() * 256), Math.floor(rand() * 256), Math.floor(rand() * 256)],
      ]);
    }
    const ratios = [0.1, 0.25, 0.5, 0.75, 0.9] as const;
    const scratch = new Float64Array(3);

    for (const precision of ["f32", "f16"] as const satisfies readonly SpectralKmLutPrecision[]) {
      let maxRgb255 = 0;
      let sumRgb255 = 0;
      let maxOklabDe = 0;
      let sumOklabDe = 0;
      let count = 0;

      for (const [a, b] of pairs) {
        for (const t of ratios) {
          const ref = mixSpectral38BandSrgb8({ r: a[0], g: a[1], b: a[2] }, { r: b[0], g: b[1], b: b[2] }, t);
          mixSpectralKmLut32Srgb8Into(lut, precision, a[0], a[1], a[2], b[0], b[1], b[2], t, scratch);
          const err = Math.max(
            Math.abs(scratch[0]! - ref.r),
            Math.abs(scratch[1]! - ref.g),
            Math.abs(scratch[2]! - ref.b),
          );
          const de = oklabDeltaE(
            linearSrgbToOklab({
              r: spectralSrgbToLinear01(scratch[0]! / 255),
              g: spectralSrgbToLinear01(scratch[1]! / 255),
              b: spectralSrgbToLinear01(scratch[2]! / 255),
            }),
            linearSrgbToOklab({
              r: spectralSrgbToLinear01(ref.r / 255),
              g: spectralSrgbToLinear01(ref.g / 255),
              b: spectralSrgbToLinear01(ref.b / 255),
            }),
          );
          if (err > maxRgb255) maxRgb255 = err;
          if (de > maxOklabDe) maxOklabDe = de;
          sumRgb255 += err;
          sumOklabDe += de;
          count += 1;
        }
      }

      expect(maxRgb255).toBeLessThan(1.0);
      expect(sumRgb255 / count).toBeLessThan(0.25);
      expect(maxOklabDe).toBeLessThan(0.003);
      expect(sumOklabDe / count).toBeLessThan(0.0005);

      // 노랑+파랑 중간 혼색이 녹색 우세를 유지하고 양 끝점(t=0, t=1)이 정확히 보존된다.
      mixSpectralKmLut32Srgb8Into(lut, precision, 250, 224, 13, 10, 41, 158, 0.5, scratch);
      expect(scratch[1]!).toBeGreaterThan(scratch[0]!);
      expect(scratch[1]!).toBeGreaterThan(scratch[2]!);

      mixSpectralKmLut32Srgb8Into(lut, precision, 12, 34, 56, 200, 100, 50, 0, scratch);
      expect(Array.from(scratch)).toEqual([12, 34, 56]);
      mixSpectralKmLut32Srgb8Into(lut, precision, 12, 34, 56, 200, 100, 50, 1, scratch);
      expect(Array.from(scratch)).toEqual([200, 100, 50]);
    }
  });

  it("외부 안료 패키지 import 없이 저장소 정본 38밴드 모듈만 참조한다", () => {
    const sourcePath = resolve(__dirname, "../pigment/spectral-km-lut.ts");
    const source = readFileSync(sourcePath, "utf8");
    const imports = [...source.matchAll(/\bfrom\s+["']([^"']+)["']/gu)].map((match) => match[1]);
    expect(imports).toEqual(["./spectral-38band-km"]);
    expect(source.toLowerCase()).not.toContain("mix" + "box");
  });
});
