/**
 * 필터 갤러리 · 망점 톤(sketch.screentone) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(스케치 분류 끝, 선화·톤 변환 앞), 작업량(풀컬러가 더 무거움), 작은 그림·양 끝 값·모든 선택지,
 *   명세 범위로 읽기, 모래 말고는 시드와 무관.
 * - 농도: 고정 농도에서 모든 모양의 잉크 넓이가 농도와 같고(순위 표), 원본 명암은 검정 → 잉크·흰색 → 종이, 그라데이션은 한쪽으로
 *   갈수록 짙다.
 * - 스크린: 간격 = 해상도 기준 / 선수 문서 px × context.scale, 각도 90° 선은 세로줄, 위치 50% 는 반 칸 밀림.
 * - 색: 불투명 종이는 종이 색과 잉크 색 사이, 종이 투명은 잉크 색에 알파 = 원래 알파 × 덮임, 알파 0 픽셀은 그대로, 원본 색 점은
 *   원본 색, 풀컬러는 순수 청록 → 청록 판만·흰색 → 종이.
 * - 슬라이더: 이웃한 두 칸이 언제나 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_SCREENTONE_EFFECTS } from "./studio-filter-gallery-screentone";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_SCREENTONE_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
const SHAPES = ["round", "square", "diamond", "ellipse", "line", "cross", "x", "star", "sand"] as const;
/** 잉크 #1a1a1a 위 덮임(빨강 채널, 종이 흰색). */
const coverageOf = (value: number): number => (255 - value) / (255 - 0x1a);

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const flat = (width: number, height: number, rgb: readonly [number, number, number] = [128, 128, 128], alpha = 255): StudioFilterGalleryImage =>
  paint(width, height, () => [rgb[0], rgb[1], rgb[2], alpha]);

function run(params: StudioFilterGalleryParams, input: StudioFilterGalleryImage, context = { seed: 7, scale: 1 }): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

/** 직사각형 영역의 평균 잉크 덮임. */
function meanCoverage(image: StudioFilterGalleryImage, x0 = 0, y0 = 0, x1 = image.width, y1 = image.height): number {
  let sum = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) sum += coverageOf(image.data[(y * image.width + x) * 4]!);
  return sum / ((x1 - x0) * (y1 - y0));
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

describe("필터 갤러리 · 망점 톤 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 스케치 분류 끝(선화·톤 변환 앞)에 들어간다", () => {
    expect(effect.id).toBe("sketch.screentone");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("sketch");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "mode", "shape", "lpi", "dpi", "angle", "source", "density", "offsetX", "offsetY", "ink", "paper", "transparentPaper",
    ]);
    const sketch = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "sketch").map((candidate) => candidate.id);
    expect(sketch.slice(-3)).toEqual(["sketch.screentone", "sketch.lines-and-tones", "sketch.line-levels"]);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS)).toBe(effect.cost);
    expect(registered.costFor!({ ...DEFAULTS, mode: "cmyk" })).toBeGreaterThan(effect.cost);
  });

  it("작은 그림·양 끝 값·모든 선택지에서 던지지 않고, 명세 범위로 읽으며, 모래 말고는 시드와 무관하다", () => {
    const input = paint(40, 30, (x, y) => [x * 6, y * 8, 128, 255]);
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        expect(run(params, flat(width, height)).data).toHaveLength(width * height * 4);
      }
    }
    for (const spec of effect.params) {
      if (spec.control !== "select") continue;
      for (const option of spec.options) expect(() => run({ [spec.key]: option.value }, input)).not.toThrow();
    }
    const baseline = run({}, input).data;
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(run({ [spec.key]: spec.max + 1000 }, input).data).toEqual(run({ [spec.key]: spec.max }, input).data);
      expect(run({ [spec.key]: spec.min - 1000 }, input).data).toEqual(run({ [spec.key]: spec.min }, input).data);
      expect(run({ [spec.key]: Number.NaN }, input).data).toEqual(baseline);
    }
    for (const shape of SHAPES) {
      const same = sameBytes(run({ shape }, input, { seed: 8, scale: 1 }).data, run({ shape }, input).data);
      expect(same, shape).toBe(shape !== "sand");
    }
  });
});

describe("필터 갤러리 · 망점 톤 농도", () => {
  it.each(SHAPES)("고정 농도에서 %s 모양의 잉크 넓이가 농도와 같다", (shape) => {
    const input = flat(140, 140);
    for (const density of [10, 30, 50, 70, 90]) {
      const output = run({ shape, source: "flat", density, lpi: 35, angle: 17 }, input);
      expect(Math.abs(meanCoverage(output) - density / 100), `${shape} ${density}`).toBeLessThan(0.012);
    }
  });

  it("원 모양은 50% 를 넘으면 칸 모서리에 잉크 점 없는 둥근 흰 구멍이 생기고 칸 가운데는 잉크다", () => {
    // 선수 10(350dpi, 간격 35px)·각도 0°: 칸 모서리가 (35, 35) 에 온다. 농도 80% 면 구멍 넓이 245px²(반지름 약 8.8px).
    const output = run({ shape: "round", source: "flat", density: 80, lpi: 10, angle: 0 }, flat(70, 70));
    for (let y = 29; y <= 41; y += 1) {
      for (let x = 29; x <= 41; x += 1) {
        if (Math.hypot(x + 0.5 - 35, y + 0.5 - 35) <= 6) expect(coverageOf(output.data[(y * 70 + x) * 4]!), `${x},${y}`).toBeLessThan(0.1);
      }
    }
    expect(coverageOf(output.data[(17 * 70 + 17) * 4]!)).toBe(1);
  });

  it("원본 명암은 검정을 잉크로, 흰색을 종이로 두고, 그라데이션은 한쪽으로 갈수록 짙다", () => {
    expect(meanCoverage(run({}, flat(60, 60, [0, 0, 0])))).toBeCloseTo(1, 5);
    expect(meanCoverage(run({}, flat(60, 60, [255, 255, 255])))).toBeCloseTo(0, 5);
    const input = flat(120, 120, [255, 255, 255]);
    const vertical = run({ source: "vertical", lpi: 35 }, input);
    expect(meanCoverage(vertical, 0, 0, 120, 30)).toBeLessThan(meanCoverage(vertical, 0, 90, 120, 120) - 0.5);
    const horizontal = run({ source: "horizontal", lpi: 35 }, input);
    expect(meanCoverage(horizontal, 0, 0, 30, 120)).toBeLessThan(meanCoverage(horizontal, 90, 0, 120, 120) - 0.5);
    const radial = run({ source: "radial", lpi: 35 }, input);
    expect(meanCoverage(radial, 45, 45, 75, 75)).toBeLessThan(meanCoverage(radial, 0, 0, 20, 20) - 0.5);
  });
});

describe("필터 갤러리 · 망점 톤 스크린", () => {
  /** 선 모양·각도 0°·농도 50% 에서 첫 열의 덮임(행마다). */
  const column = (image: StudioFilterGalleryImage, x = 0): number[] =>
    Array.from({ length: image.height }, (_, y) => image.data[(y * image.width + x) * 4]!);

  it("간격은 해상도 기준 / 선수 문서 px × context.scale 이다", () => {
    const input = flat(40, 80), params = { shape: "line", source: "flat", density: 50, angle: 0, lpi: 35 };
    // 350dpi / 35lpi = 10px: 줄무늬가 10 행마다 되풀이된다.
    const ten = column(run(params, input));
    for (let y = 0; y + 10 < 80; y += 1) expect(Math.abs(ten[y]! - ten[y + 10]!)).toBeLessThanOrEqual(1);
    expect(new Set(ten.slice(0, 10)).size).toBeGreaterThan(2);
    // 600dpi / 35lpi ≈ 17.1px, scale 2 면 350dpi 가 20px.
    const twenty = column(run(params, input, { seed: 7, scale: 2 }));
    for (let y = 0; y + 20 < 80; y += 1) expect(Math.abs(twenty[y]! - twenty[y + 20]!)).toBeLessThanOrEqual(1);
    expect(sameBytes(run({ ...params, dpi: "600" }, input).data, run(params, input).data)).toBe(false);
  });

  it("각도 90° 선은 세로줄이고, 위치 50% 는 반 칸 밀린다", () => {
    const input = flat(60, 40), params = { shape: "line", source: "flat", density: 50, lpi: 35 };
    const vertical = run({ ...params, angle: 90 }, input);
    for (let y = 1; y < 40; y += 1) {
      for (let x = 0; x < 60; x += 1) expect(vertical.data[(y * 60 + x) * 4]).toBe(vertical.data[x * 4]);
    }
    const base = column(run({ ...params, angle: 0 }, input)), shifted = column(run({ ...params, angle: 0, offsetY: 50 }, input));
    for (let y = 0; y + 5 < 40; y += 1) expect(Math.abs(base[y + 5]! - shifted[y]!)).toBeLessThanOrEqual(1);
  });
});

describe("필터 갤러리 · 망점 톤 색", () => {
  it("불투명 종이는 종이 색과 잉크 색 사이, 종이 투명은 잉크 색에 알파 = 원래 알파 × 덮임, 알파 0 픽셀은 그대로다", () => {
    const input = paint(48, 36, (x, y) => ((x + y) % 9 === 0 ? [9, 250, 9, 0] : [128, 128, 128, x < 24 ? 255 : 160]));
    const opaque = run({ ink: "#204060", paper: "#f0e0d0" }, input), clear = run({ transparentPaper: true, ink: "#204060" }, input);
    for (let offset = 0; offset < input.data.length; offset += 4) {
      if (input.data[offset + 3] === 0) {
        expect(Array.from(opaque.data.subarray(offset, offset + 4))).toEqual([9, 250, 9, 0]);
        expect(Array.from(clear.data.subarray(offset, offset + 4))).toEqual([9, 250, 9, 0]);
        continue;
      }
      expect(opaque.data[offset + 3]).toBe(input.data[offset + 3]);
      const t = (opaque.data[offset]! - 0xf0) / (0x20 - 0xf0);
      expect(t).toBeGreaterThanOrEqual(-0.01);
      expect(t).toBeLessThanOrEqual(1.01);
      expect(Math.abs(opaque.data[offset + 2]! - (0xd0 + (0x60 - 0xd0) * t))).toBeLessThanOrEqual(1.5);
      if (clear.data[offset + 3]! > 0) expect(Array.from(clear.data.subarray(offset, offset + 3))).toEqual([0x20, 0x40, 0x60]);
      expect(Math.abs(clear.data[offset + 3]! - input.data[offset + 3]! * t)).toBeLessThanOrEqual(1.5);
    }
  });

  it("원본 색 점은 원본 색이고, 풀컬러는 순수 청록을 청록 판만으로, 흰색을 종이로 찍는다", () => {
    const red = run({ mode: "original" }, flat(48, 36, [200, 30, 30]));
    for (let offset = 0; offset < red.data.length; offset += 4) {
      const t = (255 - red.data[offset + 1]!) / (255 - 30);
      expect(Math.abs(red.data[offset]! - (255 + (200 - 255) * t))).toBeLessThanOrEqual(1.5);
    }
    expect(Array.from(run({ mode: "cmyk" }, flat(24, 24, [0, 255, 255])).data.subarray(0, 4))).toEqual([0, 255, 255, 255]);
    expect(run({ mode: "cmyk" }, flat(24, 24, [255, 255, 255])).data).toEqual(flat(24, 24, [255, 255, 255]).data);
    const cyanish = run({ mode: "cmyk", lpi: 20 }, flat(60, 60, [80, 255, 255]));
    for (let offset = 0; offset < cyanish.data.length; offset += 4) {
      expect(cyanish.data[offset + 1]).toBe(255);
      expect(cyanish.data[offset + 2]).toBe(255);
    }
  });
});

describe("필터 갤러리 · 망점 톤 슬라이더", () => {
  it("선수·각도·농도·위치의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    const input = paint(72, 54, (x, y) => [x * 3, y * 4, 160, 255]);
    const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams = {}) => {
      let previous = run({ ...extra, [key]: low }, input).data;
      for (let value = low + 1; value <= high; value += 1) {
        const next = run({ ...extra, [key]: value }, input).data;
        expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep("lpi", 5, 150);
    sweep("angle", 0, 179);
    sweep("density", 0, 100);
    // 위치 1% 는 간격의 1/100 이라, 칸이 큰(선수 10, 35px) 스크린에서 본다.
    sweep("offsetX", 0, 100, { lpi: 10 });
    sweep("offsetY", 0, 100, { lpi: 10 });
  });
});
