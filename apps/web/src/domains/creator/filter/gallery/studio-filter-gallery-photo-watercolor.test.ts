/**
 * 필터 갤러리 · 자동 수채화(artistic.photo-watercolor) 시험.
 *
 * Curtis 외 "Computer-Generated Watercolor"(SIGGRAPH 1997)의 Kubelka-Munk 안료 모델과 자동 수채화를 기능으로 보고:
 * - 계약: id·분류·참조·매개변수, 등록부 순서(예술 효과 확장 계열 뒤, 색·선 아티스틱 앞), 작업량, 작은 그림·양 끝 값·명세 범위.
 * - 투명 픽셀은 숨은 RGB 까지 그대로이고 알파는 바뀌지 않는다. 종이 색·흰 그림은 종이 색으로 남는다(과립·얼룩을 끄면 바이트까지).
 * - 회색 계단은 밝기 순서를 지키고, 안료 색이 결과 색조를 정하며, 농도 범위를 낮추거나 불투명도를 올리면 검정이 밝게 남는다.
 * - 덧칠 단계가 적을수록 색 수가 줄고, 단순화를 키우면 잔무늬가 사라지며, 가장자리 짙어짐은 바림 경계 안쪽을 짙게 한다.
 * - 과립·물 얼룩은 문맥 시드로 정하고(둘 다 끄면 시드와 무관하다), px 값과 노이즈 크기는 문서 px 다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PHOTO_WATERCOLOR_EFFECTS } from "./studio-filter-gallery-photo-watercolor";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryContext, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_PHOTO_WATERCOLOR_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
/** 과립·물 얼룩을 끈 값(시드 노이즈 없이 색 분해·바림·가장자리만 본다). */
const QUIET: StudioFilterGalleryParams = { granulation: 0, flow: 0 };

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(rgba(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/** 사진형: 기울기와 어두운 원판, 왼쪽 띠는 숨은 RGB 가 쓰레기 값인 투명. 픽셀 가운데 좌표의 함수라 두 배 그림과 맞물린다. */
const photo = (width: number, height: number): StudioFilterGalleryImage => paint(width, height, (x, y) => {
  if (x < (3 * width) / 64) return [9, 250, 9, 0];
  const u = (x + 0.5) / width, v = (y + 0.5) / height;
  if ((u - 0.6) ** 2 + (v - 0.5) ** 2 < 0.04) return [40, 30, 60, 255];
  return [60 + 170 * u, 80 + 140 * v, 200 - 120 * u, 255];
});
const PHOTO = photo(64, 48);
const flat = (rgba: readonly number[]): StudioFilterGalleryImage => paint(16, 16, () => rgba);

function run(
  source: StudioFilterGalleryImage, params: StudioFilterGalleryParams = {}, context: StudioFilterGalleryContext = { seed: 7, scale: 1 },
): Uint8ClampedArray {
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image.data;
}

const pixel = (data: Uint8ClampedArray, width: number, x: number, y: number): number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

function luminance(data: Uint8ClampedArray, width: number, x: number, y: number): number {
  const [red, green, blue] = pixel(data, width, x, y);
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

function colorCount(data: Uint8ClampedArray): number {
  const seen = new Set<number>();
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3]) seen.add((data[offset]! << 16) | (data[offset + 1]! << 8) | data[offset + 2]!);
  }
  return seen.size;
}

describe("필터 갤러리 · 자동 수채화 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부에서 예술 효과 확장 계열 뒤, 색·선 아티스틱 앞에 오며 cost 는 실측 21.6 이다", () => {
    expect(effect.id).toBe("artistic.photo-watercolor");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("artistic");
    expect(effect.references).toContain("https://grail.cs.washington.edu/projects/watercolor/");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "pigment1", "pigment2", "pigment3", "opacity", "density", "washes", "softness", "edgeDarkening", "granulation", "flow", "paper",
    ]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id), at = ids.indexOf(effect.id);
    expect(ids.slice(at - 1, at + 2)).toEqual(["artistic.superpixel", "artistic.photo-watercolor", "artistic.color-and-lines"]);
    expect(effect.cost).toBe(21.6);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS) ?? registered.cost).toBe(effect.cost);
  });

  it("작은 그림·양 끝 값·문맥 배율에서 던지지 않고 슬라이더를 명세 범위로 읽는다", () => {
    for (const [width, height] of [[0, 0], [1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        for (const scale of [0.25, 1, 4]) {
          expect(run(paint(width, height, () => [120, 130, 140, 200]), params, { seed: -3, scale })).toHaveLength(width * height * 4);
        }
      }
    }
    const baseline = run(PHOTO);
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(run(PHOTO, { [spec.key]: spec.max + 1000 })).toEqual(run(PHOTO, { [spec.key]: spec.max }));
      expect(run(PHOTO, { [spec.key]: spec.min - 1000 })).toEqual(run(PHOTO, { [spec.key]: spec.min }));
      expect(run(PHOTO, { [spec.key]: Number.NaN })).toEqual(baseline);
    }
  });
});

describe("필터 갤러리 · 자동 수채화 색", () => {
  it("투명 픽셀은 숨은 RGB 까지 그대로이고 반투명 픽셀도 알파가 바뀌지 않는다", () => {
    let hidden = 0, alpha = 0;
    for (const source of [PHOTO, flat([200, 100, 50, 128])]) {
      const output = run(source);
      for (let offset = 0; offset < output.length; offset += 4) {
        if (output[offset + 3] !== source.data[offset + 3]) alpha += 1;
        if (source.data[offset + 3] !== 0) continue;
        for (let channel = 0; channel < 3; channel += 1) if (output[offset + channel] !== source.data[offset + channel]) hidden += 1;
      }
    }
    expect([hidden, alpha]).toEqual([0, 0]);
  });

  it("종이 색·흰 그림은 안료 없이 종이 색으로 남고, 과립만큼만 종이 결이 비친다", () => {
    const paper = flat([251, 248, 240, 255]);
    expect(run(paper, QUIET)).toEqual(paper.data);
    expect(pixel(run(flat([255, 255, 255, 255]), QUIET), 16, 8, 8)).toEqual([251, 248, 240, 255]);
    expect(pixel(run(flat([255, 255, 255, 255]), { ...QUIET, paper: "#e0f0ff" }), 16, 8, 8)).toEqual([0xe0, 0xf0, 0xff, 255]);
    const grained = run(paper);
    let spread = 0;
    for (let offset = 0; offset < grained.length; offset += 4) spread = Math.max(spread, Math.abs(grained[offset]! - 251));
    expect(spread).toBeGreaterThan(0);
    expect(spread).toBeLessThanOrEqual(4);
  });

  it("회색 계단은 밝기 순서를 지킨다", () => {
    const ramp = paint(64, 8, (x) => {
      const gray = Math.round((x / 63) * 255);
      return [gray, gray, gray, 255];
    });
    for (const params of [{ ...QUIET, edgeDarkening: 0, washes: 16, softness: 0 }, {}]) {
      const output = run(ramp, params), levels = [2, 10, 20, 30, 40, 50, 61].map((x) => luminance(output, 64, x, 4));
      for (let index = 1; index < levels.length; index += 1) expect(levels[index]!).toBeGreaterThan(levels[index - 1]!);
    }
  });

  it("세 겹 안료 색이 결과의 색조를 정한다", () => {
    const tint = (hex: string): number[] => pixel(run(flat([128, 128, 128, 255]), { ...QUIET, pigment1: hex, pigment2: hex, pigment3: hex }), 16, 8, 8);
    const [blueRed, blueGreen, blueBlue] = tint("#0a78e1");
    expect(blueBlue!).toBeGreaterThan(blueGreen!);
    expect(blueGreen!).toBeGreaterThan(blueRed!);
    const [magentaRed, magentaGreen, magentaBlue] = tint("#d7286e");
    expect(magentaRed!).toBeGreaterThan(magentaBlue!);
    expect(magentaBlue!).toBeGreaterThan(magentaGreen!);
    const [yellowRed, yellowGreen, yellowBlue] = tint("#fae11e");
    expect(yellowRed!).toBeGreaterThan(yellowGreen!);
    expect(yellowGreen!).toBeGreaterThan(yellowBlue!);
  });

  it("농도 범위를 낮추거나 안료 불투명도를 올리면 가장 짙은 칠이 옅어져 검정이 밝게 남는다", () => {
    const black = flat([0, 0, 0, 255]);
    const depth = (params: StudioFilterGalleryParams): number => luminance(run(black, { ...QUIET, ...params }), 16, 8, 8);
    expect(depth({ density: 25 })).toBeGreaterThan(depth({}) + 10);
    expect(depth({})).toBeGreaterThan(depth({ density: 300 }));
    expect(depth({ opacity: 50 })).toBeGreaterThan(depth({}) + 30);
    expect(depth({ opacity: 100 })).toBeGreaterThan(depth({ opacity: 50 }));
  });
});

describe("필터 갤러리 · 자동 수채화 바림", () => {
  it("덧칠 단계가 적을수록 바림 경계가 굵어져 색 수가 준다", () => {
    const counts = [2, 3, 6, 16].map((washes) => colorCount(run(PHOTO, { ...QUIET, edgeDarkening: 0, washes })));
    for (let index = 1; index < counts.length; index += 1) expect(counts[index]!).toBeGreaterThan(counts[index - 1]!);
  });

  it("단순화를 키우면 잔무늬가 뭉개져 밝기 흩어짐이 준다", () => {
    const noise = paint(48, 48, (x, y) => {
      const gray = 64 + Math.round(128 * hash(x, y, 5));
      return [gray, gray, gray, 255];
    });
    const variance = (softness: number): number => {
      const output = run(noise, { ...QUIET, softness });
      let sum = 0, squares = 0, count = 0;
      for (let y = 8; y < 40; y += 1) {
        for (let x = 8; x < 40; x += 1, count += 1) {
          const value = luminance(output, 48, x, y);
          sum += value;
          squares += value * value;
        }
      }
      return squares / count - (sum / count) ** 2;
    };
    expect(variance(0)).toBeGreaterThan(4 * variance(3));
    expect(variance(30)).toBeLessThan(1);
  });

  it("가장자리 짙어짐은 평평한 바림의 경계 안쪽을 가운데보다 짙게 하고, 0 이면 안쪽이 고르다", () => {
    const square = paint(48, 48, (x, y) => (x >= 12 && x < 36 && y >= 12 && y < 36 ? [122, 156, 204, 255] : [255, 255, 255, 255]));
    const row = (edgeDarkening: number): number[] => {
      const output = run(square, { ...QUIET, softness: 0, edgeDarkening });
      return [13, 14, 16, 24].map((x) => luminance(output, 48, x, 24));
    };
    const plain = row(0), half = row(50), full = row(100);
    expect(Math.abs(plain[0]! - plain[3]!)).toBeLessThan(0.5);
    expect(half[0]!).toBeLessThan(half[3]! - 15);
    expect(full[0]!).toBeLessThan(half[0]! - 15);
    expect(full[0]!).toBeLessThan(full[1]!);
    expect(full[1]!).toBeLessThan(full[2]!);
    expect(full[2]!).toBeLessThanOrEqual(full[3]!);
    expect(full[3]!).toBeCloseTo(plain[3]!, 6);
  });

  it("과립·물 얼룩은 문맥 시드로 정하고, 둘 다 끄면 시드와 무관하다", () => {
    expect(run(PHOTO)).toEqual(run(PHOTO));
    expect(run(PHOTO, {}, { seed: 8, scale: 1 })).not.toEqual(run(PHOTO));
    expect(run(PHOTO, QUIET, { seed: 8, scale: 1 })).toEqual(run(PHOTO, QUIET));
  });

  it("px 값과 노이즈 크기는 문서 px 이라 문서 배율 2 의 두 배 그림을 2×2 평균하면 배율 1 그림과 가깝다", () => {
    const big = photo(128, 96);
    const difference = (large: Uint8ClampedArray, small: Uint8ClampedArray): number => {
      let total = 0, count = 0;
      for (let y = 0; y < 48; y += 1) {
        for (let x = 3; x < 64; x += 1) {
          for (let channel = 0; channel < 3; channel += 1, count += 1) {
            const at = (yy: number, xx: number): number => large[(yy * 128 + xx) * 4 + channel]!;
            const average = (at(2 * y, 2 * x) + at(2 * y, 2 * x + 1) + at(2 * y + 1, 2 * x) + at(2 * y + 1, 2 * x + 1)) / 4;
            total += Math.abs(average - small[(y * 64 + x) * 4 + channel]!);
          }
        }
      }
      return total / count;
    };
    for (const params of [{}, QUIET]) {
      const small = run(PHOTO, params);
      const near = difference(run(big, params, { seed: 7, scale: 2 }), small);
      const far = difference(run(big, params, { seed: 7, scale: 1 }), small);
      expect(near).toBeLessThan(5);
      expect(near * 1.8).toBeLessThan(far);
    }
  });
});
