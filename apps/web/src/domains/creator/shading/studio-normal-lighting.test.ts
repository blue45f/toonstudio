import { describe, expect, it } from "vitest";

import { renderStudioMultiLightSurfaceCpuOracle } from "../workspace/multi-light-surface-provider";
import { composeStudioShadingBake } from "./studio-shading-layer-commit-plan";
import {
  createNormalLightingLight, DEFAULT_NORMAL_LIGHTING, normalLightingNormalMap, normalLightingRecipe,
  normalLightingSource, sampleNormalLightingRaster, splitNormalLightingResult, validateNormalLightingRaster,
} from "./studio-normal-lighting";

import type { StudioImageDataLike } from "../filter/filters";
import type { NormalLightingSettings } from "./studio-normal-lighting";

function pixels(values: number[], width = values.length / 4): StudioImageDataLike {
  return { width, height: values.length / 4 / width, data: new Uint8ClampedArray(values) };
}
function render(source: StudioImageDataLike, settings: NormalLightingSettings, normal?: StudioImageDataLike) {
  return renderStudioMultiLightSurfaceCpuOracle({
    recipe: normalLightingRecipe(settings, source.width, source.height, Boolean(normal)),
    source: normalLightingSource(source),
    ...(normal ? { normalMap: normalLightingNormalMap(source, normal, settings.convention) } : {}),
  }).image;
}

describe("RGB 노멀맵과 기존 다중 광원 계산 연결", () => {
  it("노멀 RGB는 감마 없이 정규화하며 OpenGL·DirectX Y 부호를 바꾼다", () => {
    const source = pixels([70, 90, 110, 255]);
    const normal = pixels([128, 230, 200, 255]);
    const gl = normalLightingNormalMap(source, normal, "opengl").data;
    const dx = normalLightingNormalMap(source, normal, "directx").data;
    expect(Math.hypot(...gl)).toBeCloseTo(1, 6);
    expect(gl[1]).toBeLessThan(0);
    expect(dx[1]).toBe(-gl[1]);
    expect(gl[0]).toBe(dx[0]);
    expect(gl[2]).toBe(dx[2]);
  });
  it("치수·용량·벡터·빈 노멀 픽셀을 거절하고 투명 원본 영역은 평면으로 채운다", () => {
    const source = pixels([70, 90, 110, 255]);
    expect(() => normalLightingNormalMap(source, pixels([128, 128, 255, 255, 128, 128, 255, 255]), "opengl")).toThrow("normal-size");
    expect(() => normalLightingNormalMap(source, pixels([128, 128, 255, 0]), "opengl")).toThrow("normal-empty");
    expect(() => normalLightingNormalMap(source, pixels([128, 128, 128, 255]), "opengl")).toThrow("normal-vector");
    expect([...normalLightingNormalMap(pixels([0, 0, 0, 0]), pixels([0, 0, 0, 0]), "opengl").data]).toEqual([0, 0, 1]);
    expect(() => validateNormalLightingRaster({ width: 4096, height: 4096, data: new Uint8ClampedArray(0) })).toThrow("invalid-image");
    expect(() => normalLightingRecipe({ ...DEFAULT_NORMAL_LIGHTING, lights: Array.from({ length: 9 }, (_, i) => createNormalLightingLight(String(i))) }, 2, 2, false)).toThrow("too-many-lights");
  });
  it("방향광·점광원·스포트라이트 모두 기존 오라클에서 실제 계산된다", () => {
    const source = pixels([80, 120, 170, 255, 60, 90, 130, 255, 90, 90, 90, 255, 160, 80, 30, 255], 2);
    for (const kind of ["directional", "point", "spot"] as const) {
      const settings = { ...DEFAULT_NORMAL_LIGHTING, ambient: 0, lights: [{ ...createNormalLightingLight("key"), kind, color: "#ffffff", elevation: 90 }] };
      const result = render(source, settings);
      expect(result.data.some((value, index) => index % 4 !== 3 && value > 0)).toBe(true);
      expect(result.data.every(Number.isFinite)).toBe(true);
    }
  });
  it("광원을 모두 끄거나 비워도 같은 주변광 결과이며 주변광 1은 원본, 0은 검정이다", () => {
    const source = pixels([20, 90, 170, 255, 230, 200, 140, 128]);
    const empty = { ...DEFAULT_NORMAL_LIGHTING, ambient: 1, lights: [] };
    const disabled = { ...empty, lights: [{ ...createNormalLightingLight("off"), enabled: false }] };
    expect([...render(source, disabled).data]).toEqual([...render(source, empty).data]);
    expect([...splitNormalLightingResult(source, render(source, empty)).baked.data]).toEqual([...source.data]);
    expect([...splitNormalLightingResult(source, render(source, { ...empty, ambient: 0 })).baked.data]).toEqual([0, 0, 0, 255, 0, 0, 0, 128]);
  });
  it("불투명 원본의 분리 합성과 기존 bake가 픽셀 단위로 같고 광원 결과와 최대 1단계 차이다", () => {
    const source = pixels([0, 90, 255, 255, 200, 40, 120, 255, 40, 60, 80, 255, 0, 0, 0, 0], 2);
    const output = render(source, { ...DEFAULT_NORMAL_LIGHTING, lights: [
      { ...createNormalLightingLight("warm"), color: "#ff8030" },
      { ...createNormalLightingLight("blue"), azimuth: 90, color: "#5080ff", intensity: 2 },
    ] });
    const split = splitNormalLightingResult(source, output);
    expect(split.canSplit).toBe(true);
    expect(split.baked).toEqual(composeStudioShadingBake(source, split.shadow, split.light, "multiply"));
    for (let i = 0; i < source.data.length; i += 1) {
      if (i % 4 === 3 || source.data[i - i % 4 + 3] === 0) continue;
      const linear = Math.min(1, output.data[i]);
      const target = Math.round(255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055));
      expect(Math.abs(split.baked.data[i] - target)).toBeLessThanOrEqual(1);
    }
    expect(source.data).toEqual(new Uint8ClampedArray([0, 90, 255, 255, 200, 40, 120, 255, 40, 60, 80, 255, 0, 0, 0, 0]));
  });
  it("반투명 원본의 alpha를 그대로 보존하고 분리 레이어는 허용하지 않는다", () => {
    const source = pixels([10, 80, 140, 1, 90, 140, 180, 127, 120, 160, 190, 254, 0, 0, 0, 0], 2);
    const split = splitNormalLightingResult(source, render(source, DEFAULT_NORMAL_LIGHTING));
    expect(split.canSplit).toBe(false);
    expect([...split.baked.data].filter((_, i) => i % 4 === 3)).toEqual([1, 127, 254, 0]);
  });
  it("원본과 노멀 미리보기는 같은 치수·표본 위치를 유지한다", () => {
    const image = pixels(Array.from({ length: 120 * 80 * 4 }, (_, i) => i % 251), 120);
    const a = sampleNormalLightingRaster(image, 32), b = sampleNormalLightingRaster(image, 32);
    expect([a.width, a.height]).toEqual([32, 21]);
    expect(a.data).toEqual(b.data);
    expect(image.width).toBe(120);
  });
});
