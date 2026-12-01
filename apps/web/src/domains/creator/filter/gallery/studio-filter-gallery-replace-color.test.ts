/**
 * 필터 갤러리 · 색 바꾸기(color.replace-color) 시험.
 *
 * - 명세 계약, 결정성(시드와 무관), 알파·투명 픽셀 숨은 RGB 보존.
 * - 선택: 기준 색과 같은 색은 가중치 1, 먼 색은 그대로, 허용 범위·경계 부드러움 사이는 부분 적용, 기준 색 수만큼만 쓴다.
 * - 바꾸기: 색상·채도·명도 이동은 HSL 식 그대로, 대상 색으로는 기준 색 1 이 대상 색이 되고 명암 순서가 남는다.
 * - 슬라이더 무효 칸: 이웃한 두 칸이 같은 그림이 되지 않는다(허용 범위는 가장 먼 색까지 다 고른 뒤의 칸을 뺀다).
 */
import { describe, expect, it } from "vitest";

import { hslToRgb, rgbToHsl } from "./studio-filter-gallery-kernel-utils";
import { STUDIO_FILTER_GALLERY_REPLACE_COLOR_EFFECTS } from "./studio-filter-gallery-replace-color";

import type {
  StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParamSpec, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

type SliderSpec = Extract<StudioFilterGalleryParamSpec, { control: "slider" }>;

const EFFECT: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_REPLACE_COLOR_EFFECTS[0]!;
const RED = [216, 69, 59] as const; // 기준 색 1 기본값 #d8453b
const YELLOW = [240, 210, 50] as const; // 기준 색 2 기본값 #f0d232

const defaults = (): StudioFilterGalleryParams => Object.fromEntries(EFFECT.params.map((spec) => [spec.key, spec.default]));

/** 모듈과 같은 redmean 가중 RGB 거리(흑↔백 약 255). 시험 색이 허용 범위·경계 어디에 드는지 밝히는 데 쓴다(1% = 2.55). */
function redmean(left: readonly number[], right: readonly number[]): number {
  const mean = (left[0]! + right[0]!) / 2, dr = left[0]! - right[0]!, dg = left[1]! - right[1]!, db = left[2]! - right[2]!;
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db) / 3;
}
const hexRgb = (hex: string): number[] => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

function imageOf(pixels: readonly (readonly number[])[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach((pixel, index) => data.set(pixel, index * 4));
  return { width: pixels.length, height: 1, data };
}

function run(image: StudioFilterGalleryImage, overrides: StudioFilterGalleryParams = {}, seed = 7): Uint8ClampedArray {
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  EFFECT.apply(copy, { ...defaults(), ...overrides }, { seed, scale: 1 });
  return copy.data;
}

const pixelAt = (data: Uint8ClampedArray, index: number): number[] => Array.from(data.subarray(index * 4, index * 4 + 4));
const alphaOf = (data: Uint8ClampedArray): number[] => Array.from(data.filter((_, index) => index % 4 === 3));

/** HSL 로 옮긴 색(공용 hslToRgb 로 계산한 기대값, 0~255 반올림 전). */
function shifted(rgb: readonly number[], hueTurn: number, saturation: (s: number) => number, lightness: (l: number) => number): number[] {
  const hsl = new Float32Array(3), out = new Float32Array(3);
  rgbToHsl(rgb[0]!, rgb[1]!, rgb[2]!, hsl);
  hslToRgb(hsl[0]! + hueTurn, saturation(hsl[1]!), lightness(hsl[2]!), out);
  return Array.from(out);
}

function expectRgbClose(actual: readonly number[], expected: readonly number[], tolerance = 1): void {
  for (let channel = 0; channel < 3; channel += 1) {
    expect(Math.abs(actual[channel]! - expected[channel]!), `채널 ${channel}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(tolerance);
  }
}

/** 사진형 시험 그림: 색상환 띠·명암, 회색 띠, 투명 띠(숨은 RGB 는 쓰레기 값), 반투명 띠. */
function photo(width = 64, height = 48): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  const rgb = new Float32Array(3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4, u = x / (width - 1), v = y / (height - 1);
      if (v > 0.85) data.set([u * 255, u * 255, u * 255, 255], offset);
      else {
        hslToRgb(u, 0.35 + 0.6 * ((x * 7 + y * 3) % 5) / 4, 0.12 + 0.76 * v, rgb);
        data.set([rgb[0]!, rgb[1]!, rgb[2]!, x < 3 ? 0 : y % 9 === 4 ? 128 : 255], offset);
        if (x < 3) data.set([(x * 91 + y * 37) & 255, (y * 53) & 255, (x * y * 29) & 255], offset);
      }
    }
  }
  return { width, height, data };
}

describe("필터 갤러리 · 색 바꾸기 명세", () => {
  it("id·분류·이름·매개변수 명세가 계약을 지킨다", () => {
    expect(STUDIO_FILTER_GALLERY_REPLACE_COLOR_EFFECTS.map((effect) => effect.id)).toEqual(["color.replace-color"]);
    expect(EFFECT.category).toBe("color");
    expect(EFFECT.label).toBe("색 바꾸기");
    expect(EFFECT.description.length).toBeGreaterThan(0);
    expect(EFFECT.references.length).toBeGreaterThan(0);
    expect(EFFECT.cost).toBeGreaterThan(0);
    expect(EFFECT.params.map((spec) => spec.key)).toEqual([
      "count", "color1", "color2", "color3", "color4", "color5", "fuzziness", "falloff", "mode", "hue", "saturation", "lightness", "target",
    ]);
    for (const spec of EFFECT.params) {
      if (spec.control === "slider") {
        expect(spec.min).toBeLessThanOrEqual(spec.default);
        expect(spec.default).toBeLessThanOrEqual(spec.max);
        expect(Number.isInteger(spec.default)).toBe(true);
      } else if (spec.control === "color") {
        expect(spec.default).toMatch(/^#[0-9a-f]{6}$/u);
      } else if (spec.control === "select") {
        expect(spec.options.map((option) => option.value)).toEqual(["shift", "replace"]);
      }
    }
    const count = EFFECT.params.find((spec): spec is SliderSpec => spec.key === "count" && spec.control === "slider");
    expect([count?.min, count?.max, count?.default]).toEqual([1, 5, 1]);
  });

  it("기본 기준 색끼리는 기본 허용 범위·경계 부드러움(약 36)보다 멀어 서로를 고르지 않는다", () => {
    const colors = EFFECT.params.filter((spec) => spec.control === "color" && spec.key.startsWith("color")).map((spec) => hexRgb(String(spec.default)));
    expect(colors).toHaveLength(5);
    expect(hexRgb("#d8453b")).toEqual([...RED]);
    expect(hexRgb("#f0d232")).toEqual([...YELLOW]);
    for (let left = 0; left < colors.length; left += 1) {
      for (let right = left + 1; right < colors.length; right += 1) expect(redmean(colors[left]!, colors[right]!)).toBeGreaterThan(90);
    }
  });
});

describe("필터 갤러리 · 색 바꾸기 동작", () => {
  it("같은 입력이면 같은 바이트이고 시드와 무관하다", () => {
    const image = photo();
    expect(run(image)).toEqual(run(image));
    expect(run(image, {}, 1)).toEqual(run(image, {}, 987654));
    expect(run(image, { mode: "replace", count: 5 }, 3)).toEqual(run(image, { mode: "replace", count: 5 }, 4));
  });

  it("기본값은 기준 색에 가까운 픽셀만 바꾸고 알파와 투명 픽셀의 숨은 RGB 는 그대로 둔다", () => {
    const image = photo();
    const cases: StudioFilterGalleryParams[] = [{}, { mode: "replace" }, { count: 5, fuzziness: 100, falloff: 100 }];
    for (const overrides of cases) {
      const out = run(image, overrides);
      expect(alphaOf(out)).toEqual(alphaOf(image.data));
      let changed = 0;
      for (let offset = 0; offset < out.length; offset += 4) {
        if (image.data[offset + 3] === 0) expect(Array.from(out.subarray(offset, offset + 3))).toEqual(Array.from(image.data.subarray(offset, offset + 3)));
        else if (out[offset] !== image.data[offset] || out[offset + 1] !== image.data[offset + 1] || out[offset + 2] !== image.data[offset + 2]) changed += 1;
      }
      expect(changed).toBeGreaterThan(20);
    }
    // 기본 기준 색(빨강) 하나로는 색상환의 일부만 바뀐다.
    const out = run(image);
    let changed = 0;
    for (let offset = 0; offset < out.length; offset += 4) if (out[offset] !== image.data[offset]) changed += 1;
    expect(changed).toBeLessThan((image.width * image.height) / 2);
  });

  it("기준 색과 같은 픽셀은 색상·채도·명도 이동 식 그대로 바뀌고, 먼 색은 그대로다", () => {
    const image = imageOf([[...RED, 255], [...RED, 90], [30, 60, 230, 255], [128, 128, 128, 255]]);
    const out = run(image);
    const expected = shifted(RED, 120 / 360, (s) => s, (l) => l);
    expectRgbClose(pixelAt(out, 0), expected);
    // 반투명 가장자리도 RGB 가 같은 색이면 같이 바뀌고 알파는 그대로다.
    expectRgbClose(pixelAt(out, 1), expected);
    expect(pixelAt(out, 1)[3]).toBe(90);
    expect(pixelAt(out, 2)).toEqual([30, 60, 230, 255]);
    expect(pixelAt(out, 3)).toEqual([128, 128, 128, 255]);
    // 채도 −100 은 회색으로(HSL 명도 유지), 명도 +100 은 흰색, −100 은 검정이다.
    const gray = pixelAt(run(image, { hue: 0, saturation: -100 }), 0);
    expect(new Set(gray.slice(0, 3)).size).toBe(1);
    expectRgbClose(gray, shifted(RED, 0, () => 0, (l) => l));
    expect(pixelAt(run(image, { lightness: 100 }), 0).slice(0, 3)).toEqual([255, 255, 255]);
    expect(pixelAt(run(image, { lightness: -100 }), 0).slice(0, 3)).toEqual([0, 0, 0]);
    // 채도 +50 은 ×1.5(1 을 넘지 않는다), 명도 +40 은 흰색 쪽으로 40%.
    expectRgbClose(pixelAt(run(image, { hue: -30, saturation: 50, lightness: 40 }), 0),
      shifted(RED, -30 / 360, (s) => Math.min(1, s * 1.5), (l) => l + (1 - l) * 0.4));
  });

  it("허용 범위 밖·경계 부드러움 안의 색은 부분만 바뀌고, 경계 부드러움 0 이면 고르거나 말거나 둘 중 하나다", () => {
    // 기준 색보다 어두운 빨강: 허용 범위 20%(51) 밖, 경계 부드러움 15%(51 + 38) 안이다. 기본값(8%·6%, 합 약 36)으로는 고르지 않는다.
    const dark = [120, 30, 30] as const;
    expect(redmean(dark, RED)).toBeGreaterThan(55);
    expect(redmean(dark, RED)).toBeLessThan(65);
    const image = imageOf([[...dark, 255]]);
    expect(pixelAt(run(image), 0)).toEqual([...dark, 255]);
    const full = shifted(dark, 120 / 360, (s) => s, (l) => l);
    const partial = pixelAt(run(image, { fuzziness: 20, falloff: 15 }), 0);
    for (let channel = 0; channel < 3; channel += 1) {
      const low = Math.min(dark[channel]!, full[channel]!), high = Math.max(dark[channel]!, full[channel]!);
      expect(partial[channel]).toBeGreaterThanOrEqual(Math.floor(low));
      expect(partial[channel]).toBeLessThanOrEqual(Math.ceil(high));
    }
    expect(partial.slice(0, 3)).not.toEqual([...dark]);
    expect(Math.abs(partial[1]! - full[1]!)).toBeGreaterThan(2);
    // 경계 부드러움 0: 허용 범위(20% = 51)가 거리보다 작으면 그대로, 크면(30% = 76.5) 통째로 바뀐다.
    expect(pixelAt(run(image, { falloff: 0, fuzziness: 20 }), 0).slice(0, 3)).toEqual([...dark]);
    expectRgbClose(pixelAt(run(image, { falloff: 0, fuzziness: 30 }), 0), full);
    // 허용 범위 0·경계 0 이면 정확히 같은 색만 바뀐다.
    const exact = imageOf([[...RED, 255], [RED[0] + 1, RED[1], RED[2], 255]]);
    const out = run(exact, { fuzziness: 0, falloff: 0 });
    expect(pixelAt(out, 0).slice(0, 3)).not.toEqual([...RED]);
    expect(pixelAt(out, 1).slice(0, 3)).toEqual([RED[0] + 1, RED[1], RED[2]]);
  });

  it("기준 색 수만큼 앞의 기준 색만 쓴다", () => {
    const image = imageOf([[...RED, 255], [...YELLOW, 255]]);
    expect(redmean(RED, YELLOW)).toBeGreaterThan(90);
    const one = run(image, { count: 1 }), two = run(image, { count: 2 });
    expect(pixelAt(one, 1)).toEqual([...YELLOW, 255]);
    expect(pixelAt(two, 1)).not.toEqual([...YELLOW, 255]);
    expect(pixelAt(one, 0)).toEqual(pixelAt(two, 0));
    // 쓰지 않는 기준 색은 결과에 영향이 없다.
    expect(run(image, { count: 1, color2: "#00ff00", color5: "#000000" })).toEqual(one);
  });

  it("대상 색으로: 기준 색 1 이 대상 색이 되고 그림자·밝은 곳의 명암 순서가 남는다", () => {
    const shades = [[...RED, 255], [176, 52, 44, 255], [236, 120, 110, 255]];
    const out = run(imageOf(shades), { mode: "replace", target: "#2f6fd0", fuzziness: 40, falloff: 10 });
    expectRgbClose(pixelAt(out, 0), [0x2f, 0x6f, 0xd0], 2);
    const lightness = (pixel: readonly number[]): number => {
      const hsl = new Float32Array(3);
      rgbToHsl(pixel[0]!, pixel[1]!, pixel[2]!, hsl);
      return hsl[2]!;
    };
    expect(lightness(pixelAt(out, 1))).toBeLessThan(lightness(pixelAt(out, 0)));
    expect(lightness(pixelAt(out, 2))).toBeGreaterThan(lightness(pixelAt(out, 0)));
    // 셋 다 파랑 계열이 된다(빨강 채널이 파랑 채널보다 작다).
    for (const index of [0, 1, 2]) expect(pixelAt(out, index)[0]).toBeLessThan(pixelAt(out, index)[2]!);
  });

  it("대상 색으로: 대상 색이 기준 색 1 과 같으면 바뀌지 않고, 회색 기준 색은 회색을 대상 색상으로 물들인다", () => {
    const image = photo();
    const same = run(image, { mode: "replace", target: "#d8453b", fuzziness: 60, falloff: 30 });
    for (let offset = 0; offset < same.length; offset += 1) expect(Math.abs(same[offset]! - image.data[offset]!)).toBeLessThanOrEqual(1);
    // 회색 기준 색 → 파랑: 같은 회색은 정확히 대상 색이 되고, 색상이 제각각인 옅은 회색도 대상 색상 쪽으로 모인다.
    const grays = imageOf([[128, 128, 128, 255], [134, 124, 128, 255], [122, 130, 126, 255]]);
    const out = run(grays, { mode: "replace", color1: "#808080", target: "#2f6fd0", fuzziness: 10, falloff: 10 });
    expectRgbClose(pixelAt(out, 0), [0x2f, 0x6f, 0xd0], 2);
    const target = new Float32Array(3), hsl = new Float32Array(3);
    rgbToHsl(0x2f, 0x6f, 0xd0, target);
    for (const index of [1, 2]) {
      const pixel = pixelAt(out, index);
      rgbToHsl(pixel[0]!, pixel[1]!, pixel[2]!, hsl);
      const hueGap = Math.abs(hsl[0]! - target[0]!);
      expect(Math.min(hueGap, 1 - hueGap)).toBeLessThan(0.03);
      expect(hsl[1]!).toBeGreaterThan(0.3);
    }
  });

  it("작은 그림·모든 슬라이더 끝·두 방식에서 던지지 않고 알파를 지킨다", () => {
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      const tiny = photo(width, height);
      for (const mode of ["shift", "replace"]) {
        for (const pick of ["min", "max"] as const) {
          const params: Record<string, number | string> = { mode };
          for (const spec of EFFECT.params) if (spec.control === "slider") params[spec.key] = spec[pick];
          expect(alphaOf(run(tiny, params))).toEqual(alphaOf(tiny.data));
        }
      }
    }
  });
});

describe("필터 갤러리 · 색 바꾸기 슬라이더 무효 칸", () => {
  /** 슬라이더 값(최소부터 1 칸씩). */
  function values(key: string, upTo?: number): number[] {
    const spec = EFFECT.params.find((candidate): candidate is SliderSpec => candidate.key === key && candidate.control === "slider");
    if (!spec) throw new Error(`슬라이더 없음: ${key}`);
    const out: number[] = [];
    for (let value = spec.min; value <= (upTo ?? spec.max); value += spec.step) out.push(value);
    return out;
  }

  function expectAllStepsDiffer(key: string, context: StudioFilterGalleryParams, upTo?: number): void {
    const image = photo(96, 64);
    const list = values(key, upTo);
    let previous = run(image, { ...context, [key]: list[0]! });
    const dead: number[] = [];
    for (const value of list.slice(1)) {
      const next = run(image, { ...context, [key]: value });
      if (next.every((byte, index) => byte === previous[index])) dead.push(value);
      previous = next;
    }
    expect(dead, key).toEqual([]);
  }

  it("색상·채도·명도·경계 부드러움·기준 색 수는 칸마다 그림이 바뀐다", () => {
    expectAllStepsDiffer("hue", {});
    expectAllStepsDiffer("saturation", { hue: 0, fuzziness: 40 });
    expectAllStepsDiffer("lightness", {});
    expectAllStepsDiffer("falloff", {});
    expectAllStepsDiffer("count", {});
  });

  it("허용 범위는 그림의 가장 먼 색까지 다 고르기 전까지 칸마다 그림이 바뀐다", () => {
    // 허용 범위 위로 경계 부드러움 띠가 함께 움직이므로 칸마다 띠 안 픽셀의 가중치가 바뀐다. 기준 색 1(빨강)에서 시험 그림의
    // 가장 먼 색까지는 redmean 거리 약 200 이라, 허용 범위가 그보다 큰 칸(약 78% 위)은 모두 같은 그림이 맞다.
    const image = photo(96, 64);
    let farthest = 0;
    for (let offset = 0; offset < image.data.length; offset += 4) {
      if (image.data[offset + 3] !== 0) farthest = Math.max(farthest, redmean(Array.from(image.data.subarray(offset, offset + 3)), RED));
    }
    expect(farthest / 2.55).toBeGreaterThan(70);
    expectAllStepsDiffer("fuzziness", {}, 70);
  });
});
