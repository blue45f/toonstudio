import { describe, expect, it } from "vitest";

import {
  SPECTRAL_38BAND_COUNT,
  linearRgbToSpectralReflectance38,
  mixSpectral38BandKubelkaMunk,
  mixSpectral38BandSrgb8,
  mixSpectral38BandSrgb8Into,
  oklabDeltaE,
  spectralReflectance38ToLinearRgb,
  spectralSrgbToLinear01,
} from "./spectral-38band-km";
import { SPECTRAL_38BAND_KM_WGSL_SNIPPET } from "./spectral-38band-km-wgsl";

describe("spectral-38band-km (380~750nm CIE 1931 D65 Kubelka-Munk 정본)", () => {
  it("황색+청색 혼색 시 회색 탁점 없이 녹색 스펙트럼과 높은 OKLab 채도 보존 이득을 산출한다", () => {
    const res = mixSpectral38BandKubelkaMunk({
      colorASrgb01: { r: 0.98, g: 0.88, b: 0.05 },
      colorBSrgb01: { r: 0.04, g: 0.16, b: 0.62 },
      factorA: 0.52,
      factorB: 0.48,
      tintingStrengthA: 1.0,
      tintingStrengthB: 1.15,
    });

    expect(res.spectralReflectance38).toHaveLength(SPECTRAL_38BAND_COUNT);
    expect(res.mixedSrgb01.g).toBeGreaterThan(res.mixedSrgb01.r);
    expect(res.mixedSrgb01.g).toBeGreaterThan(res.mixedSrgb01.b);
    expect(res.oklabLCh.hDeg).toBeGreaterThan(125);
    expect(res.oklabLCh.hDeg).toBeLessThan(155);
    expect(res.chromaPreservationDeltaC).toBeGreaterThan(0.055);
    expect(res.chromaPreservationGain01).toBeGreaterThan(0.42);
  });

  it("백색·중간색 왕복 스펙트럼 복원 오차가 작고 8비트 고속 경로와 일치한다", () => {
    const whiteRefl = linearRgbToSpectralReflectance38({ r: 1, g: 1, b: 1 });
    const whiteLin = spectralReflectance38ToLinearRgb(whiteRefl);
    expect(whiteLin.r).toBeCloseTo(1, 3);
    expect(whiteLin.g).toBeCloseTo(1, 3);
    expect(whiteLin.b).toBeCloseTo(1, 3);

    const fast8 = mixSpectral38BandSrgb8(
      { r: 250, g: 224, b: 13 },
      { r: 10, g: 41, b: 158 },
      0.5,
    );
    expect(fast8.g).toBeGreaterThan(fast8.r);
    expect(fast8.g).toBeGreaterThan(fast8.b);

    const scratch = new Float64Array(3);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const ref = mixSpectral38BandSrgb8({ r: 250, g: 224, b: 13 }, { r: 10, g: 41, b: 158 }, t);
      mixSpectral38BandSrgb8Into(250, 224, 13, 10, 41, 158, t, scratch);
      expect(scratch[0]).toBe(ref.r);
      expect(scratch[1]).toBe(ref.g);
      expect(scratch[2]).toBe(ref.b);
    }
  });

  it("WGSL 단일 정본 스니펫이 38밴드 테이블과 spectral38_mix_srgb 함수를 포함한다", () => {
    expect(SPECTRAL_38BAND_KM_WGSL_SNIPPET).toContain("array<f32, 38>");
    expect(SPECTRAL_38BAND_KM_WGSL_SNIPPET).toContain("fn spectral38_mix_srgb");
  });

  it("sRGB8 LUT·비정수 폴백·oklabDeltaE 극단값이 기준 수식과 일치한다", () => {
    const out = new Float64Array(3);
    for (const sample of [
      [0, 128, 255, 255, 0, 12],
      [12.5, 199.75, 260, -5, 127.25, 40.5],
    ] as const) {
      const [ar, ag, ab, br, bg, bb] = sample;
      const ref = mixSpectral38BandSrgb8({ r: ar, g: ag, b: ab }, { r: br, g: bg, b: bb }, 0.37);
      mixSpectral38BandSrgb8Into(ar, ag, ab, br, bg, bb, 0.37, out);
      expect(Object.is(out[0], ref.r)).toBe(true);
      expect(Object.is(out[1], ref.g)).toBe(true);
      expect(Object.is(out[2], ref.b)).toBe(true);
    }
    expect(spectralSrgbToLinear01(0)).toBe(0);
    expect(spectralSrgbToLinear01(1)).toBe(1);
    expect(oklabDeltaE({ L: 0.5, a: 0.1, b: -0.2 }, { L: 0.5, a: 0.1, b: -0.2 })).toBe(0);
    expect(oklabDeltaE({ L: 0, a: 0, b: 0 }, { L: 1e-200, a: 0, b: 0 })).toBe(1e-200);
    expect(oklabDeltaE({ L: 0, a: 0, b: 0 }, { L: 1e200, a: 1e200, b: 0 })).toBeCloseTo(Math.SQRT2 * 1e200, -186);
    expect(Number.isNaN(oklabDeltaE({ L: Number.NaN, a: 0, b: 0 }, { L: 0, a: 0, b: 0 }))).toBe(true);
  });
});
