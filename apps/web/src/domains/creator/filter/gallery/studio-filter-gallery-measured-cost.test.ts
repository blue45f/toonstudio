/**
 * 실측 costFor 시험.
 *
 * - 모델의 효과 id·매개변수 키가 등록부와 맞는다(효과를 고치면 모델이 낡지 않게).
 * - 기본값에서는 선언 cost 를 그대로 내고, 무거운 값에서는 실측 배율만큼 크게, 가벼운 값에서도 cost 아래로 내리지 않는다.
 * - 스택 작업량(studioFilterGalleryStackCost)이 이 costFor 를 쓴다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_MEASURED_COST_IDS, STUDIO_FILTER_GALLERY_MEASURED_COST_MODELS } from "./studio-filter-gallery-measured-cost";
import { findStudioFilterGalleryEffect, studioFilterGalleryStackCost } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const defaults = (effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function effect(id: string): StudioFilterGalleryEffectDef {
  const found = findStudioFilterGalleryEffect(id);
  if (!found) throw new Error(`효과가 없습니다: ${id}`);
  return found;
}

describe("실측 costFor", () => {
  it("모델의 효과는 모두 등록부에 있고 costFor 를 갖는다", () => {
    expect(STUDIO_FILTER_GALLERY_MEASURED_COST_IDS.length).toBeGreaterThan(0);
    for (const id of STUDIO_FILTER_GALLERY_MEASURED_COST_IDS) expect(effect(id).costFor, id).toBeTypeOf("function");
  });

  it("모델의 매개변수 키와 선택지가 효과 명세와 맞고, 슬라이더 점은 값이 커지는 순서다", () => {
    for (const [id, model] of Object.entries(STUDIO_FILTER_GALLERY_MEASURED_COST_MODELS)) {
      const specs = new Map(effect(id).params.map((spec) => [spec.key, spec]));
      for (const [key, points] of Object.entries(model.sliders ?? {})) {
        const spec = specs.get(key);
        expect(spec?.control, `${id}.${key}`).toBe("slider");
        for (let index = 1; index < points.length; index += 1) expect(points[index]![0]).toBeGreaterThan(points[index - 1]![0]);
      }
      for (const [key, ratios] of Object.entries(model.selects ?? {})) {
        const spec = specs.get(key);
        expect(spec?.control, `${id}.${key}`).toBe("select");
        const values = new Set(spec?.control === "select" ? spec.options.map((option) => option.value) : []);
        for (const value of Object.keys(ratios)) expect(values.has(value), `${id}.${key}=${value}`).toBe(true);
      }
      for (const key of Object.keys(model.toggles ?? {})) expect(specs.get(key)?.control, `${id}.${key}`).toBe("toggle");
    }
  });

  it("기본값에서는 선언 cost 를 그대로 내고, 매개변수가 빠져도 기본값으로 읽는다", () => {
    for (const id of STUDIO_FILTER_GALLERY_MEASURED_COST_IDS) {
      const target = effect(id);
      expect(target.costFor!(defaults(target)), id).toBeCloseTo(target.cost, 9);
      expect(target.costFor!({}), id).toBeCloseTo(target.cost, 9);
    }
  });

  it("무거운 값은 실측 배율만큼 크게, 가벼운 값도 cost 아래로 내리지 않는다", () => {
    const quantize = effect("color.quantize");
    expect(quantize.costFor!({ colors: 256, dither: true })).toBeCloseTo(quantize.cost * 3.66 * 1.84, 6);
    expect(quantize.costFor!({ colors: 2, dither: false })).toBe(quantize.cost);
    const pick = effect("noise.pick");
    expect(pick.costFor!({ repeat: 10 })).toBeCloseTo(pick.cost * (1 + 7.78 * 1.23), 6);
    const snn = effect("blur.symmetric-nearest-neighbor");
    // 슬라이더는 기본값과 끝 사이를 선형 보간한다.
    expect(snn.costFor!({ radius: 4.5 })).toBeCloseTo(snn.cost * (1 + 2.42 / 2), 6);
    expect(snn.costFor!({ radius: 1 })).toBe(snn.cost);
  });

  it("2026-11-29 에 더한 색 바꾸기·파형 그라데이션·비침 무늬도 무거운 값에서 실측 배율을 낸다", () => {
    const replace = effect("color.replace-color");
    expect(replace.costFor!({ count: 5 })).toBeCloseTo(replace.cost * 1.87, 6);
    expect(replace.costFor!({ count: 5, fuzziness: 100, falloff: 100 })).toBeCloseTo(replace.cost * 1.87 * 1.4 * 1.55, 6);
    // 허용 범위 0 은 기본값보다 가볍지만 cost 아래로 내리지 않는다.
    expect(replace.costFor!({ fuzziness: 0, falloff: 0 })).toBe(replace.cost);
    const wave = effect("render.wave-gradation");
    expect(wave.costFor!({ type: "radial", blend: "soft-light" })).toBeCloseTo(wave.cost * 1.63 * 1.3, 6);
    expect(wave.costFor!({ type: "radial", count: 72, contrast: 100 })).toBeCloseTo(wave.cost * 1.63 * 1.05 * 1.06, 6);
    expect(wave.costFor!({ type: "parallel", blend: "replace", wavelength: 400, count: 1 })).toBe(wave.cost);
    const sheer = effect("texture.sheer");
    expect(sheer.costFor!({ pattern: "hex", spacing: 2 })).toBeCloseTo(sheer.cost * 1.7 * 1.18, 6);
    expect(sheer.costFor!({ pattern: "line", spacing: 200 })).toBe(sheer.cost);
  });

  it("2026-11-30 에 더한 렌즈 흐림은 반경에 따라 표본 수만큼 무거워진다", () => {
    const bokeh = effect("blur.lens-bokeh");
    expect(bokeh.costFor!({ radius: 60 })).toBeCloseTo(bokeh.cost * 2.05, 6);
    expect(bokeh.costFor!({ radius: 31 })).toBeCloseTo(bokeh.cost * 1.66, 6);
    expect(bokeh.costFor!({ radius: 1 })).toBe(bokeh.cost);
  });

  it("스택 작업량이 실측 costFor 를 쓴다", () => {
    const heavy = { version: 1 as const, seed: 1, entries: [{ id: "color.quantize", params: { colors: 256, dither: true } }] };
    const light = { version: 1 as const, seed: 1, entries: [{ id: "color.quantize", params: {} }] };
    expect(studioFilterGalleryStackCost(light)).toBeCloseTo(effect("color.quantize").cost, 9);
    expect(studioFilterGalleryStackCost(heavy)).toBeGreaterThan(studioFilterGalleryStackCost(light) * 6);
  });
});
