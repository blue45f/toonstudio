/**
 * 색 줄이기(color.quantize)가 팔레트에서 정말 가장 가까운 색으로 칠하는지 확인한다.
 *
 * 예전에는 15비트 색 칸의 첫 픽셀이 고른 색을 칸 전체에 썼다. 그래서 칸 안의 다른 색이 자기에게 더 가까운 팔레트 색을 잃었다
 * (사진형 그림의 16색에서 픽셀 약 7.6%). 이 시험은 같은 팔레트(medianCutPalette)로 전수 탐색한 결과와 픽셀마다 비교한다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_COLOR_EFFECTS, medianCutPalette } from "./studio-filter-gallery-color";

import type { StudioFilterGalleryImage } from "./studio-filter-gallery-types";

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 띠·잡음이 섞인 사진형 그림(불투명). */
function photo(width: number, height: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1), v = y / (height - 1), noise = (hash(x, y, 9) - 0.5) * 70;
      data.set([20 + 220 * u * v + noise, 30 + 200 * (1 - u) + noise, 60 + 160 * v - noise, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** 전수 탐색: 가중 거리(0.3·0.59·0.11)가 가장 작은 팔레트 색, 같으면 앞 색. */
function nearestColor(palette: Float32Array, red: number, green: number, blue: number): readonly [number, number, number] {
  let best = 0, bestDistance = Infinity;
  for (let entry = 0; entry < palette.length / 3; entry += 1) {
    const dr = palette[entry * 3]! - red, dg = palette[entry * 3 + 1]! - green, db = palette[entry * 3 + 2]! - blue;
    const distance = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
    if (distance < bestDistance) { bestDistance = distance; best = entry; }
  }
  return [palette[best * 3]!, palette[best * 3 + 1]!, palette[best * 3 + 2]!];
}

const quantize = STUDIO_FILTER_GALLERY_COLOR_EFFECTS.find((effect) => effect.id === "color.quantize")!;

describe("색 줄이기", () => {
  it.each([6, 16, 64, 200])("오차 확산 없이 %i색이면 모든 픽셀을 같은 팔레트의 가장 가까운 색으로 칠한다", (colors) => {
    const source = photo(160, 120);
    const palette = medianCutPalette({ ...source, data: new Uint8ClampedArray(source.data) }, colors);
    expect(palette).not.toBeNull();
    const output = { ...source, data: new Uint8ClampedArray(source.data) };
    quantize.apply(output, { colors, dither: false }, { seed: 1, scale: 1 });
    // 픽셀에 쓸 때와 같은 반올림(Uint8ClampedArray)으로 기대값을 만든다.
    const expected = new Uint8ClampedArray(3);
    let mismatched = 0;
    for (let offset = 0; offset < source.data.length; offset += 4) {
      expected.set(nearestColor(palette!, source.data[offset]!, source.data[offset + 1]!, source.data[offset + 2]!));
      if (output.data[offset] !== expected[0] || output.data[offset + 1] !== expected[1] || output.data[offset + 2] !== expected[2]) {
        mismatched += 1;
      }
    }
    expect(mismatched).toBe(0);
  });
});
