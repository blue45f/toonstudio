/**
 * 필터 갤러리 · 선화·톤 변환(sketch.lines-and-tones) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(망점 톤 뒤·선화 추출(레벨) 앞), 작업량, 작은 그림·양 끝 값·모든 선택지, 명세 범위로 읽기.
 * - 채움: 흰색은 종이, 검정 채움 문턱 아래는 잉크, 중간 회색은 톤 단계의 농도(망점 넓이·회색 톤), 톤 단계 0 이면 종이.
 * - 선: 세로 경계를 따라 선 굵기만큼 한 줄, 굵기 0 이면 선 없음, 세기가 약한 경계를 잡는지 정하고, 조각 지우기가 작은 얼룩의 윤곽을
 *   지운다.
 * - 색: 종이 투명은 잉크 색에 알파 = 원래 알파 × 덮임, 알파 0 픽셀은 그대로다.
 * - 슬라이더: 선 굵기·세기·검정 채움·톤 단계·추출 전 포스터화의 이웃한 두 칸이 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_LINES_AND_TONES_EFFECTS } from "./studio-filter-gallery-lines-and-tones";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_LINES_AND_TONES_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
/** 잉크 #1a1a1a 의 흰 종이 위 덮임(빨강 채널). */
const coverageOf = (value: number): number => (255 - value) / (255 - 0x1a);

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const gray = (width: number, height: number, value: number): StudioFilterGalleryImage => paint(width, height, () => [value, value, value, 255]);

function run(params: StudioFilterGalleryParams, input: StudioFilterGalleryImage, context = { seed: 7, scale: 1 }): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

function meanCoverage(image: StudioFilterGalleryImage, x0 = 0, y0 = 0, x1 = image.width, y1 = image.height): number {
  let sum = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) sum += coverageOf(image.data[(y * image.width + x) * 4]!);
  return sum / ((x1 - x0) * (y1 - y0));
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

describe("필터 갤러리 · 선화·톤 변환 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 스케치 분류 끝 쪽(망점 톤 뒤·선화 추출(레벨) 앞)에 들어간다", () => {
    expect(effect.id).toBe("sketch.lines-and-tones");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("sketch");
    expect(effect.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Convert_to_lines_and_tones_(EX_only).htm");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "lineWidth", "strength", "fragments", "posterize", "blackFill", "toneLevels", "grayTone", "shape", "lpi", "dpi", "angle", "ink",
      "transparentPaper",
    ]);
    const sketch = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "sketch").map((candidate) => candidate.id);
    expect(sketch.slice(-3)).toEqual(["sketch.screentone", "sketch.lines-and-tones", "sketch.line-levels"]);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS) ?? registered.cost).toBe(effect.cost);
  });

  it("작은 그림·양 끝 값·모든 선택지에서 던지지 않고 명세 범위로 읽는다", () => {
    const input = paint(40, 30, (x, y) => [x * 6, y * 8, 128, 255]);
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        expect(run(params, gray(width, height, 100)).data).toHaveLength(width * height * 4);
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
  });
});

describe("필터 갤러리 · 선화·톤 변환 채움", () => {
  it("흰색은 종이, 검정 채움 문턱 아래는 잉크, 중간 회색은 톤 단계 농도, 톤 단계 0 은 종이다", () => {
    expect(meanCoverage(run({}, gray(60, 60, 255)))).toBe(0);
    expect(meanCoverage(run({}, gray(60, 60, 20)))).toBeCloseTo(1, 5);
    // 휘도 0.5, 검정 12%: (0.5 − 0.12)/0.88 × 3 = 1.3 → 둘째 칸, 농도 (2 − 1)/3.
    const half = gray(120, 120, 128);
    expect(Math.abs(meanCoverage(run({ lpi: 35 }, half)) - 1 / 3)).toBeLessThan(0.02);
    const flatGray = run({ grayTone: true }, half);
    for (let offset = 0; offset < flatGray.data.length; offset += 4) expect(Math.abs(coverageOf(flatGray.data[offset]!) - 1 / 3)).toBeLessThan(0.01);
    expect(meanCoverage(run({ toneLevels: 0 }, half))).toBe(0);
    // 검정 채움을 5% 로 낮추면 휘도 약 0.08 은 잉크가 아니라 가장 짙은 톤이 된다.
    const dark = gray(60, 60, 20);
    expect(meanCoverage(run({ blackFill: 5, lpi: 35 }, dark))).toBeLessThan(0.9);
  });
});

describe("필터 갤러리 · 선화·톤 변환 선", () => {
  /** 왼쪽 절반 휘도 약 0.3, 오른쪽 흰색인 세로 경계(톤·검정 채움 끔). */
  const edge = paint(60, 40, (x) => (x < 30 ? [77, 77, 77, 255] : [255, 255, 255, 255]));
  const linesOnly = { toneLevels: 0, blackFill: 0 };

  it("세로 경계를 따라 선 굵기만큼 한 줄을 긋고, 굵기 0 이면 선이 없다", () => {
    for (const lineWidth of [1, 3, 6]) {
      const output = run({ ...linesOnly, lineWidth }, edge);
      for (let y = 5; y < 35; y += 1) {
        let ink = 0, first = 60, last = -1;
        for (let x = 0; x < 60; x += 1) {
          const c = coverageOf(output.data[(y * 60 + x) * 4]!);
          ink += c;
          if (c > 0.5) { first = Math.min(first, x); last = Math.max(last, x); }
        }
        expect(Math.abs(ink - lineWidth), `굵기 ${lineWidth} 행 ${y}`).toBeLessThanOrEqual(1);
        expect(first).toBeGreaterThanOrEqual(26);
        expect(last).toBeLessThanOrEqual(33);
      }
    }
    expect(meanCoverage(run({ ...linesOnly, lineWidth: 0 }, edge))).toBe(0);
  });

  it("세기가 낮으면 약한 경계를 놓치고 높으면 잡으며, 조각 지우기는 작은 얼룩의 윤곽을 지운다", () => {
    const faint = paint(60, 40, (x) => (x < 30 ? [240, 240, 240, 255] : [255, 255, 255, 255]));
    expect(meanCoverage(run({ ...linesOnly, strength: 0 }, faint))).toBe(0);
    expect(meanCoverage(run({ ...linesOnly, strength: 100 }, faint))).toBeGreaterThan(0.01);
    const speck = paint(40, 40, (x, y) => (x >= 19 && x < 22 && y >= 19 && y < 22 ? [60, 60, 60, 255] : [255, 255, 255, 255]));
    expect(meanCoverage(run({ ...linesOnly, fragments: 0 }, speck))).toBeGreaterThan(0);
    expect(meanCoverage(run({ ...linesOnly, fragments: 60 }, speck))).toBe(0);
  });
});

describe("필터 갤러리 · 선화·톤 변환 색", () => {
  it("종이 투명은 잉크 색에 알파 = 원래 알파 × 덮임이고, 알파 0 픽셀은 그대로다", () => {
    const input = paint(48, 36, (x, y) => ((x + y) % 9 === 0 ? [9, 250, 9, 0] : [100, 100, 100, x < 24 ? 255 : 160]));
    const opaque = run({ lpi: 35 }, input), clear = run({ lpi: 35, transparentPaper: true, ink: "#204060" }, input);
    for (let offset = 0; offset < input.data.length; offset += 4) {
      if (input.data[offset + 3] === 0) {
        expect(Array.from(clear.data.subarray(offset, offset + 4))).toEqual([9, 250, 9, 0]);
        expect(Array.from(opaque.data.subarray(offset, offset + 4))).toEqual([9, 250, 9, 0]);
        continue;
      }
      const coverage = coverageOf(opaque.data[offset]!);
      if (clear.data[offset + 3]! > 0) expect(Array.from(clear.data.subarray(offset, offset + 3))).toEqual([0x20, 0x40, 0x60]);
      expect(Math.abs(clear.data[offset + 3]! - input.data[offset + 3]! * coverage)).toBeLessThanOrEqual(1.5);
    }
  });
});

describe("필터 갤러리 · 선화·톤 변환 슬라이더", () => {
  it("선 굵기·세기·검정 채움·톤 단계·추출 전 포스터화의 이웃한 두 칸이 다른 그림을 낸다", () => {
    // 가로로 밝아지는 바탕에 세기가 서로 다른 세로 경계 여럿.
    const input = paint(96, 64, (x, y) => {
      const base = 10 + x * 2.5, step = Math.floor(x / 8) * (1 + (y % 4));
      return [base + step, base + step, base + step, 255];
    });
    // 세기는 그림에 그 문턱 사이 세기의 경계가 있어야 바뀐다. 8비트 칸 그림의 경계 세기는 띄엄띄엄(약 2.7 소벨 단위 간격)이라,
    // 진폭이 가로로 커지는 물결 그림(경계 세기가 이어짐)에서 본다.
    const noise = paint(192, 128, (x, y) => {
      const value = 128 + (0.5 + x * 0.66) * Math.sin(y * 0.55 + x * 0.21);
      return [value, value, value, 255];
    });
    const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams = {}, image = input) => {
      let previous = run({ ...extra, [key]: low }, image).data;
      for (let value = low + 1; value <= high; value += 1) {
        const next = run({ ...extra, [key]: value }, image).data;
        expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep("lineWidth", 0, 10);
    sweep("strength", 0, 100, { toneLevels: 0, blackFill: 0, fragments: 0 }, noise);
    sweep("blackFill", 0, 100);
    sweep("toneLevels", 0, 4);
    sweep("posterize", 1, 8);
  });
});
