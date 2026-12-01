/**
 * 필터 갤러리 · 젖은 가장자리(artistic.wet-edge)·선화 추출(레벨)(sketch.line-levels) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(예술 효과 끝·스케치 끝), 작은 그림·양 끝 값·모든 선택지, 명세 범위로 읽기.
 * - 젖은 가장자리: 칠한 면의 테두리 안쪽 폭만큼만 짙어지고(테두리 쪽이 가장 짙음) 면 한가운데·투명 픽셀·알파는 그대로, 세기 0 은
 *   원본, 불투명한 그림(가장자리 없음)은 그대로, 폭·세기 이웃 칸이 다르다.
 * - 선화 추출(레벨): 밝은 점 이상은 투명, 어두운 점 이하는 원래 알파, 사이는 감마로 펴진 비율, 원래 색·잉크 색, 알파 0 은 그대로,
 *   어두운 점·중간 점·밝은 점 이웃 칸이 다르다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_INK_EDGE_EFFECTS } from "./studio-filter-gallery-ink-edges";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const byId = (id: string): StudioFilterGalleryEffectDef => STUDIO_FILTER_GALLERY_INK_EDGE_EFFECTS.find((effect) => effect.id === id)!;
const WET = byId("artistic.wet-edge"), LEVELS = byId("sketch.line-levels");
const defaults = (effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function run(effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams, input: StudioFilterGalleryImage): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...defaults(effect), ...params }, { seed: 7, scale: 1 });
  return image;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

/** 투명 바탕 위 반지름 30 의 파란 원(가장자리 1px 반투명), 숨은 RGB 는 쓰레기 값. */
const disc = paint(80, 80, (x, y) => {
  const r = Math.hypot(x + 0.5 - 40, y + 0.5 - 40);
  return r < 29.5 ? [90, 150, 220, 255] : r < 30.5 ? [90, 150, 220, 128] : [7, 240, 9, 0];
});

describe("필터 갤러리 · 젖은 가장자리·선화 추출(레벨) 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 예술 효과 끝·스케치 끝에 들어간다", () => {
    expect(STUDIO_FILTER_GALLERY_INK_EDGE_EFFECTS.map((effect) => effect.id)).toEqual(["artistic.wet-edge", "sketch.line-levels"]);
    for (const effect of STUDIO_FILTER_GALLERY_INK_EDGE_EFFECTS) expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(WET.category).toBe("artistic");
    expect(LEVELS.category).toBe("sketch");
    expect(WET.references).toContain("https://ibispaint.com/lecture/index.jsp?no=68");
    expect(LEVELS.references).toContain("https://medibangpaint.com/en/medibang-pro/manual/effects/line_extraction/");
    expect(WET.params.map((spec) => spec.key)).toEqual(["width", "strength"]);
    expect(LEVELS.params.map((spec) => spec.key)).toEqual(["shadow", "midtone", "highlight", "color", "ink"]);
    const ids = (category: string) => STUDIO_FILTER_GALLERY_EFFECTS.filter((effect) => effect.category === category).map((effect) => effect.id);
    expect(ids("artistic").at(-1)).toBe("artistic.wet-edge");
    expect(ids("sketch").at(-1)).toBe("sketch.line-levels");
  });

  it.each([WET, LEVELS].map((effect) => [effect.id, effect] as const))("%s 는 작은 그림·양 끝 값·모든 선택지에서 던지지 않고 명세 범위로 읽는다", (_id, effect) => {
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        expect(run(effect, params, paint(width, height, () => [120, 130, 140, 200])).data).toHaveLength(width * height * 4);
      }
    }
    for (const spec of effect.params) {
      if (spec.control !== "select") continue;
      for (const option of spec.options) expect(() => run(effect, { [spec.key]: option.value }, disc)).not.toThrow();
    }
    const baseline = run(effect, {}, disc).data;
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(run(effect, { [spec.key]: spec.max + 1000 }, disc).data).toEqual(run(effect, { [spec.key]: spec.max }, disc).data);
      expect(run(effect, { [spec.key]: spec.min - 1000 }, disc).data).toEqual(run(effect, { [spec.key]: spec.min }, disc).data);
      expect(run(effect, { [spec.key]: Number.NaN }, disc).data).toEqual(baseline);
    }
  });
});

describe("필터 갤러리 · 젖은 가장자리", () => {
  it("테두리 안쪽 폭만큼만 짙어지고 테두리 쪽이 가장 짙으며, 한가운데·투명 픽셀·알파는 그대로다", () => {
    const output = run(WET, { width: 10, strength: 100 }, disc);
    const red = (x: number, y: number) => output.data[(y * 80 + x) * 4]!;
    // 가로줄 y=40: x=11(테두리 바로 안) → x=20(폭 10 끝 근처) 로 갈수록 밝아지고, 한가운데는 그대로.
    expect(red(11, 40)).toBeLessThan(red(15, 40));
    expect(red(15, 40)).toBeLessThan(red(19, 40));
    expect(red(40, 40)).toBe(90);
    // 반투명 테두리(알파 128, 면 밖까지 1px)는 k = (1 − 1/10)² = 0.81 만큼 자기 곱(90 → 약 32)으로 섞여 약 43 이다.
    expect(Math.abs(red(10, 40) - (90 + ((90 * 90) / 255 - 90) * 0.81))).toBeLessThanOrEqual(1);
    for (let offset = 0; offset < disc.data.length; offset += 4) {
      expect(output.data[offset + 3]).toBe(disc.data[offset + 3]);
      if (disc.data[offset + 3] === 0) expect(Array.from(output.data.subarray(offset, offset + 3))).toEqual([7, 240, 9]);
    }
    expect(run(WET, { strength: 0 }, disc).data).toEqual(disc.data);
    const opaque = paint(40, 30, () => [200, 100, 50, 255]);
    expect(run(WET, { strength: 100, width: 50 }, opaque).data).toEqual(opaque.data);
  });

  it("폭·세기의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    let previous = run(WET, { width: 1 }, disc).data;
    for (let width = 2; width <= 30; width += 1) {
      const next = run(WET, { width }, disc).data;
      expect(sameBytes(next, previous), `폭 ${width}`).toBe(false);
      previous = next;
    }
    previous = run(WET, { strength: 0 }, disc).data;
    for (let strength = 1; strength <= 100; strength += 1) {
      const next = run(WET, { strength, width: 20 }, disc).data;
      expect(sameBytes(next, previous), `세기 ${strength}`).toBe(false);
      previous = next;
    }
  });
});

describe("필터 갤러리 · 선화 추출(레벨)", () => {
  it("밝은 점 이상은 투명, 어두운 점 이하는 원래 알파, 사이는 감마로 펴진 비율이고, 원래 색·잉크 색을 고른다", () => {
    const ramp = paint(256, 1, (x) => [x, x, x, 200]);
    const output = run(LEVELS, { shadow: 50, highlight: 200, midtone: 100 }, ramp);
    for (let x = 0; x < 256; x += 1) {
      const expected = 200 * (1 - Math.min(1, Math.max(0, (x - 50) / 150)));
      expect(Math.abs(output.data[x * 4 + 3]! - expected), `휘도 ${x}`).toBeLessThanOrEqual(1);
      expect(output.data[x * 4]).toBe(x);
    }
    // 감마 200%: t^(1/2) 라 중간 휘도가 더 투명해진다.
    const gamma = run(LEVELS, { shadow: 50, highlight: 200, midtone: 200 }, ramp);
    expect(gamma.data[125 * 4 + 3]!).toBeLessThan(output.data[125 * 4 + 3]!);
    const inked = run(LEVELS, { color: "ink", ink: "#204060" }, ramp);
    for (let x = 0; x < 256; x += 1) expect(Array.from(inked.data.subarray(x * 4, x * 4 + 3))).toEqual([0x20, 0x40, 0x60]);
    const hidden = paint(4, 1, () => [7, 240, 9, 0]);
    expect(run(LEVELS, { color: "ink" }, hidden).data).toEqual(hidden.data);
  });

  it("어두운 점·중간 점·밝은 점의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    const ramp = paint(256, 1, (x) => [x, x, x, 255]);
    const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams = {}) => {
      let previous = run(LEVELS, { ...extra, [key]: low }, ramp).data;
      for (let value = low + 1; value <= high; value += 1) {
        const next = run(LEVELS, { ...extra, [key]: value }, ramp).data;
        expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep("shadow", 0, 219);
    sweep("highlight", 51, 255);
    sweep("midtone", 10, 400);
  });
});
