import { describe, expect, it } from "vitest";

import {
  dilateStudioComicOcrMask,
  estimateStudioComicOcrColors,
  isStudioComicOcrTexturedBackground,
} from "./studio-comic-ocr-colors";
import type { StudioComicOcrColors } from "./studio-comic-ocr-types";

type Rgb = readonly [number, number, number];

function rgbaOf(width: number, height: number, colorAt: (x: number, y: number) => Rgb): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) rgba.set([...colorAt(x, y), 255], (y * width + x) * 4);
  }
  return rgba;
}

/** 검토 실험과 같은 240×110 글자 영역: 검은 막대 글자 두 줄(잉크 약 17%) 아래에 바탕 무늬를 깐다. */
const REGION_WIDTH = 240;
const REGION_HEIGHT = 110;

function isGlyph(x: number, y: number): boolean {
  return ((y >= 18 && y < 46) || (y >= 62 && y < 90)) && x >= 20 && x < 220 && x % 34 < 26 && (x + y) % 9 < 5;
}

function textRegion(background: (x: number, y: number) => Rgb): StudioComicOcrColors {
  const rgba = rgbaOf(REGION_WIDTH, REGION_HEIGHT, (x, y) => (isGlyph(x, y) ? [0, 0, 0] : background(x, y)));
  return estimateStudioComicOcrColors(rgba, REGION_WIDTH, REGION_HEIGHT);
}

const WHITE: Rgb = [255, 255, 255];

/** 한 변 dot px 사각 점을 pitch px 간격으로 찍은 스크린톤(점 회색 level, 바탕 흰색). */
function dotTone(dot: number, pitch: number, level = 150) {
  return (x: number, y: number): Rgb => (x % pitch < dot && y % pitch < dot ? [level, level, level] : WHITE);
}

describe("배경색·잉크색 추정", () => {
  it("흰 바탕 검은 글자는 배경 흰색, 잉크 검정이고 편차·잔무늬·기울기가 모두 0이다", () => {
    const rgba = rgbaOf(40, 20, (x, y) => (x >= 10 && x < 20 && y >= 5 && y < 15 ? [0, 0, 0] : [255, 255, 255]));
    expect(estimateStudioComicOcrColors(rgba, 40, 20)).toEqual({
      background: { r: 255, g: 255, b: 255 },
      ink: { r: 0, g: 0, b: 0 },
      backgroundSpread: 0,
      backgroundTexture: 0,
      backgroundSlope: 0,
    });
  });

  it("채널마다 중앙값을 따로 구하고, 다수 쪽이 배경이라 어두운 바탕의 흰 글자도 배경을 어둡게 본다", () => {
    const tinted = rgbaOf(30, 30, (x, y) => {
      if (x < 6 && y < 10) return [20, 30, 160];
      if (x < 6) return [24, 36, 150];
      return x % 2 === 0 ? [250, 240, 230] : [252, 238, 234];
    });
    const colors = estimateStudioComicOcrColors(tinted, 30, 30);
    // 배경 픽셀은 (250,240,230)·(252,238,234) 반반: 채널마다 중앙값을 따로 구해 실제로 없는 조합이 나온다.
    expect(colors.background).toEqual({ r: 252, g: 240, b: 234 });
    expect(colors.ink).toEqual({ r: 24, g: 36, b: 150 });
    expect(colors.backgroundSpread).toBeLessThanOrEqual(2);
    const night = rgbaOf(30, 10, (x) => (x < 5 ? [240, 240, 240] : [10, 12, 30]));
    expect(estimateStudioComicOcrColors(night, 30, 10)).toMatchObject({
      background: { r: 10, g: 12, b: 30 },
      ink: { r: 240, g: 240, b: 240 },
    });
  });

  it("50% 바둑판 스크린톤·넓은 그라데이션은 예전처럼 편차가 질감 기준(12)을 넘고, 잔잔한 결은 넘지 않는다", () => {
    const tone = rgbaOf(64, 64, (x, y) => {
      if (x >= 20 && x < 30 && y >= 20 && y < 40) return [0, 0, 0];
      return (x + y) % 2 === 0 ? [170, 170, 170] : [250, 250, 250];
    });
    expect(estimateStudioComicOcrColors(tone, 64, 64).backgroundSpread).toBeGreaterThan(12);
    const gradient = rgbaOf(100, 10, (x) => (x < 8 ? [0, 0, 0] : [150 + x, 150 + x, 150 + x]));
    expect(estimateStudioComicOcrColors(gradient, 100, 10).backgroundSpread).toBeGreaterThan(12);
    const grain = rgbaOf(64, 64, (x, y) => (x < 10 ? [0, 0, 0] : [240 + ((x * 7 + y * 3) % 5), 240, 240]));
    const grainColors = estimateStudioComicOcrColors(grain, 64, 64);
    expect(grainColors.backgroundSpread).toBeLessThanOrEqual(12);
    expect(isStudioComicOcrTexturedBackground(grainColors)).toBe(false);
  });

  it("굵은 글자를 바짝 잘라 잉크가 절반을 넘어도 바깥 테두리가 바탕이면 어두운 쪽을 잉크로 본다", () => {
    // 60×24 영역의 60%가 검은 글리프(16×18 세 개)라 소수 쪽은 흰색(40%)이지만, 테두리는 대부분 흰 바탕이다.
    const inGlyph = (x: number, y: number) => y >= 3 && y < 21 && [4, 24, 44].some((left) => x >= left && x < left + 16);
    const rgba = rgbaOf(60, 24, (x, y) => (inGlyph(x, y) ? [0, 0, 0] : [255, 255, 255]));
    const colors = estimateStudioComicOcrColors(rgba, 60, 24);
    expect(colors).toMatchObject({ background: { r: 255, g: 255, b: 255 }, ink: { r: 0, g: 0, b: 0 }, backgroundSpread: 0 });
    // 잉크 주변 2px을 빼도 영역의 약 11%가 맑은 바탕으로 남아 평평하다고 본다.
    expect(isStudioComicOcrTexturedBackground(colors)).toBe(false);
  });

  it("한 가지 색만 있으면 잉크색을 배경과 대비되는 검정 또는 흰색으로 둔다", () => {
    expect(estimateStudioComicOcrColors(rgbaOf(4, 4, () => [200, 210, 220]), 4, 4)).toEqual({
      background: { r: 200, g: 210, b: 220 },
      ink: { r: 0, g: 0, b: 0 },
      backgroundSpread: 0,
      backgroundTexture: 0,
      backgroundSlope: 0,
    });
    expect(estimateStudioComicOcrColors(rgbaOf(4, 4, () => [20, 30, 40]), 4, 4).ink).toEqual({ r: 255, g: 255, b: 255 });
  });

  it("버퍼 길이나 크기가 맞지 않으면 RangeError", () => {
    expect(() => estimateStudioComicOcrColors(new Uint8ClampedArray(4), 1, 2)).toThrow(RangeError);
    expect(() => estimateStudioComicOcrColors(new Uint8ClampedArray(0), 0, 0)).toThrow(RangeError);
  });
});

describe("말풍선 바탕 평평함 판정(검토 재현)", () => {
  it("흰 바탕은 평평하다", () => {
    const colors = textRegion(() => WHITE);
    expect(colors).toMatchObject({ backgroundSpread: 0, backgroundTexture: 0, backgroundSlope: 0 });
    expect(isStudioComicOcrTexturedBackground(colors)).toBe(false);
  });

  it("편차가 0으로 나오는 옅은 점 스크린톤(6~64%)을 잔무늬로 잡아 질감으로 본다", () => {
    for (const [dot, pitch] of [[1, 4], [2, 5], [2, 4], [3, 5], [4, 5]] as const) {
      const colors = textRegion(dotTone(dot, pitch));
      expect(colors.backgroundSpread).toBe(0); // 예전 판정은 단색으로 지워 흰 사각형을 남겼다.
      expect(colors.backgroundTexture).toBe(105);
      expect(isStudioComicOcrTexturedBackground(colors)).toBe(true);
    }
    // 점이 옅은 회색(200)이어도 잡는다.
    expect(isStudioComicOcrTexturedBackground(textRegion(dotTone(2, 5, 200)))).toBe(true);
  });

  it("Otsu가 글자와 같은 쪽으로 묶는 어두운 점·빗금 톤은 잉크 주변이 영역을 덮어 잔무늬를 최대로 둔다", () => {
    const darkDots = textRegion(dotTone(2, 5, 60));
    const lineTone = textRegion((x, y): Rgb => ((x + y) % 4 === 0 ? [120, 120, 120] : WHITE));
    for (const colors of [darkDots, lineTone]) {
      expect(colors.backgroundSpread).toBe(0);
      expect(colors.backgroundTexture).toBe(255);
      expect(isStudioComicOcrTexturedBackground(colors)).toBe(true);
    }
  });

  it("영역에 걸친 ±10 단계 그라데이션은 기울기로 잡고, 4단계 이하의 아주 옅은 기울기와 종이 잡티는 평평하다", () => {
    const vertical = (range: number) =>
      textRegion((_x, y): Rgb => {
        const value = Math.round(255 - (range * y) / (REGION_HEIGHT - 1));
        return [value, value, Math.min(255, value + 8)];
      });
    const tenLevels = vertical(10);
    expect(tenLevels.backgroundSpread).toBeLessThanOrEqual(12);
    expect(tenLevels.backgroundSlope).toBeGreaterThan(4);
    expect(isStudioComicOcrTexturedBackground(tenLevels)).toBe(true);
    const horizontal = textRegion((x): Rgb => {
      const value = Math.round(255 - (10 * x) / (REGION_WIDTH - 1));
      return [value, value, value];
    });
    expect(horizontal.backgroundSlope).toBeGreaterThan(4);
    expect(isStudioComicOcrTexturedBackground(horizontal)).toBe(true);
    expect(isStudioComicOcrTexturedBackground(vertical(4))).toBe(false);
    const paper = textRegion((x, y): Rgb => {
      const value = 248 + ((x * 7 + y * 13) % 5);
      return [value, value, value];
    });
    expect(isStudioComicOcrTexturedBackground(paper)).toBe(false);
  });

  it("가운데가 흰 광택 말풍선(가장자리 215)은 잔무늬로 잡는다", () => {
    const glow = textRegion((x, y): Rgb => {
      const radius = Math.hypot((x - REGION_WIDTH / 2) / (REGION_WIDTH / 2), (y - REGION_HEIGHT / 2) / (REGION_HEIGHT / 2));
      const value = Math.round(255 - 40 * Math.min(1, radius));
      return [value, value, value];
    });
    expect(glow.backgroundSpread).toBeLessThanOrEqual(12);
    expect(glow.backgroundTexture).toBeGreaterThan(8);
    expect(isStudioComicOcrTexturedBackground(glow)).toBe(true);
  });

  it("잔무늬·기울기가 없는 예전 추정값은 편차 12 기준만 본다", () => {
    const base = { background: { r: 255, g: 255, b: 255 }, ink: { r: 0, g: 0, b: 0 } };
    expect(isStudioComicOcrTexturedBackground({ ...base, backgroundSpread: 12 })).toBe(false);
    expect(isStudioComicOcrTexturedBackground({ ...base, backgroundSpread: 12.5 })).toBe(true);
    expect(isStudioComicOcrTexturedBackground({ ...base, backgroundSpread: 0, backgroundTexture: 8, backgroundSlope: 4 })).toBe(false);
    expect(isStudioComicOcrTexturedBackground({ ...base, backgroundSpread: 0, backgroundTexture: 9 })).toBe(true);
    expect(isStudioComicOcrTexturedBackground({ ...base, backgroundSpread: 0, backgroundSlope: 5 })).toBe(true);
  });
});

describe("마스크 넓히기", () => {
  /** 비교용 직접 계산: 반지름 안(체비쇼프)에 1이 하나라도 있으면 1. */
  function bruteForce(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
    const out = new Uint8Array(mask.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        for (let dy = -radius; dy <= radius && out[y * width + x] === 0; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && yy < height && xx >= 0 && xx < width && mask[yy * width + xx] !== 0) {
              out[y * width + x] = 1;
              break;
            }
          }
        }
      }
    }
    return out;
  }

  it("체비쇼프 반지름만큼 넓히고 가장자리에서 잘리며, 직접 계산과 같다", () => {
    const mask = new Uint8Array(7 * 5);
    mask[2 * 7 + 3] = 1;
    expect([...dilateStudioComicOcrMask(mask, 7, 5, 1)]).toEqual([...bruteForce(mask, 7, 5, 1)]);
    expect(dilateStudioComicOcrMask(mask, 7, 5, 1).reduce((sum, value) => sum + value, 0)).toBe(9);
    expect(dilateStudioComicOcrMask(mask, 7, 5, 3).reduce((sum, value) => sum + value, 0)).toBe(35);
    // 반지름 0은 0이 아닌 값을 1로 옮긴 사본이다.
    expect([...dilateStudioComicOcrMask(Uint8Array.of(0, 255, 0, 7), 2, 2, 0)]).toEqual([0, 1, 0, 1]);
    let seed = 7;
    const random = new Uint8Array(23 * 17).map(() => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % 11 === 0 ? 1 : 0;
    });
    for (const radius of [1, 2, 4]) {
      expect([...dilateStudioComicOcrMask(random, 23, 17, radius)]).toEqual([...bruteForce(random, 23, 17, radius)]);
    }
  });

  it("크기·길이·반지름이 올바르지 않으면 RangeError", () => {
    expect(() => dilateStudioComicOcrMask(new Uint8Array(5), 2, 2, 1)).toThrow(RangeError);
    expect(() => dilateStudioComicOcrMask(new Uint8Array(0), 0, 0, 1)).toThrow(RangeError);
    expect(() => dilateStudioComicOcrMask(new Uint8Array(4), 2, 2, Number.NaN)).toThrow(RangeError);
  });
});
