import { describe, expect, it } from "vitest";

import { studioBrushGrainPatternTiler, type StudioBrushGrainPattern } from "./studio-brush-grain-pattern-tile";
import {
  STUDIO_BRUSH_GRAIN_PICTURE_LIMITS,
  STUDIO_BRUSH_GRAIN_TILE_CELLS,
  normalizeStudioBrushGrainTile,
  resolveStudioBrushGrainTileTexels,
} from "./studio-brush-grain-tile";

function pattern(width: number, height: number, tone: (x: number, y: number) => number): StudioBrushGrainPattern {
  return { width, height, luminance: Uint8Array.from({ length: width * height }, (_, index) => tone(index % width, Math.floor(index / width))) };
}

function random(column: number, row: number): number {
  const mixed = (Math.imul(column, 374_761_393) + Math.imul(row, 668_265_263)) | 0, hashed = Math.imul(mixed ^ (mixed >>> 13), 1_274_126_177);
  return ((hashed ^ (hashed >>> 16)) >>> 0) / 4_294_967_296;
}

/** 얼룩 하나가 `cell`px인 종이. */
function paper(cell: number): (x: number, y: number) => number {
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const u = (x + 0.5) / cell, v = (y + 0.5) / cell, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    return 40 + 180 * ((random(i, j) * (1 - a) + random(i + 1, j) * a) * (1 - b) + (random(i, j + 1) * (1 - a) + random(i + 1, j + 1) * a) * b);
  };
}

const average = (values: ArrayLike<number>) => Array.from(values).reduce((sum, value) => sum + value, 0) / values.length;

function spread(values: ArrayLike<number>): number {
  const mean = average(values);
  return Math.sqrt(average(Array.from(values, (value) => (value - mean) ** 2)));
}

function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const [meanA, meanB] = [average(a), average(b)];
  return average(Array.from(a, (value, index) => (value - meanA) * (b[index]! - meanB))) / spread(a) / spread(b);
}

/** 브러시가 실제로 그리는 타일과, 타일 한 장·텍셀 하나가 화면에서 차지하는 폭. */
function drawn(source: StudioBrushGrainPattern, pixelSize: number) {
  const { tile, scale } = studioBrushGrainPatternTiler(source)(pixelSize);
  expect(normalizeStudioBrushGrainTile(tile)).toEqual(tile);
  expect(scale).toBeGreaterThanOrEqual(0.25);
  const { width, height, texels } = resolveStudioBrushGrainTileTexels(tile), screenWidth = scale * STUDIO_BRUSH_GRAIN_TILE_CELLS;
  return { width, height, texels, screenWidth, texelSize: screenWidth / width };
}

describe("브러시 파일의 무늬를 질감 타일로 옮기기", () => {
  it.each([1, 2, 1.5])("한도 안의 무늬는 통째로, 1px마다 한 칸으로 옮긴다(화면에서 %f배)", (pixelSize) => {
    const source = pattern(128, 96, paper(9)), result = drawn(source, pixelSize);
    expect([result.width, result.height]).toEqual([128, 96]);
    expect(result.screenWidth).toBeCloseTo(128 * pixelSize, 9);
    expect(correlation(result.texels, source.luminance)).toBeGreaterThan(0.99);
  });

  it("파일에 적힌 밝기를 고르거나 펴지 않는다", () => {
    const { texels } = drawn(pattern(64, 64, (x) => (x % 16 < 8 ? 120 : 150)), 1);
    const [darkest, lightest] = [Math.min(...texels), Math.max(...texels)];
    expect(Math.abs(darkest - 120)).toBeLessThan(5);
    expect(Math.abs(lightest - 150)).toBeLessThan(5);
  });

  it.each([[0.5, 128], [0.4, 128], [0.25, 64], [0.1, 32]])("화면에서 %f배로 줄여 쓰는 256px 무늬는 화면 한 칸에 한 칸 이상인 %i칸으로 옮긴다", (pixelSize, cells) => {
    const { width, height, screenWidth, texelSize } = drawn(pattern(256, 256, paper(20)), pixelSize);
    expect([width, height]).toEqual([cells, cells]);
    expect(screenWidth).toBeCloseTo(256 * pixelSize, 9);
    expect(texelSize).toBeLessThanOrEqual(1);
  });

  it.each([[4, 4, 1], [3, 5, 1], [8, 8, 0.5], [2, 2, 0.05]])("타일로 적을 수 없을 만큼 작은 무늬(%i×%i, %f배)는 여러 장을 이어 적는다", (width, height, pixelSize) => {
    const { screenWidth } = drawn(pattern(width, height, (x, y) => ((x + y) % 2 ? 255 : 0)), pixelSize);
    const copies = screenWidth / (width * pixelSize);
    expect(copies).toBeCloseTo(Math.round(copies), 9);
    expect(screenWidth).toBeGreaterThanOrEqual(8);
  });

  it("이어 적은 무늬도 원래 무늬 그대로다", () => {
    const { width, height, texels } = drawn(pattern(4, 4, (x, y) => ((x >> 1) + (y >> 1)) % 2 ? 255 : 0), 1);
    expect(height).toBe(4);
    expect(correlation(texels, Array.from({ length: width * height }, (_, index) => ((((index % width) >> 1) + (Math.floor(index / width) >> 1)) % 2 ? 255 : 0)))).toBeGreaterThan(0.99);
  });

  it("한도보다 넓은 무늬도 얼룩이 크면 성긴 칸으로 통째로 옮긴다", () => {
    const { width, height, screenWidth } = drawn(pattern(700, 500, paper(40)), 1);
    expect(width * height).toBeLessThanOrEqual(STUDIO_BRUSH_GRAIN_PICTURE_LIMITS.texels);
    expect(width * height).toBeGreaterThan(0.95 * STUDIO_BRUSH_GRAIN_PICTURE_LIMITS.texels);
    expect(width / height).toBeCloseTo(700 / 500, 1);
    expect(screenWidth).toBe(700);
  });

  it("중간 그림 한도를 넘는 원본도 타일 크기를 제한하면서 문서상의 폭을 지킨다", () => {
    const source = pattern(1_536, 1_024, (x, y) => 128 + 60 * Math.sin(x / 150) * Math.cos(y / 120));
    const { width, height, screenWidth } = drawn(source, 1);
    expect(width * height).toBeLessThanOrEqual(STUDIO_BRUSH_GRAIN_PICTURE_LIMITS.texels);
    expect(width / height).toBeCloseTo(source.width / source.height, 1);
    expect(screenWidth).toBe(source.width);
  });

  it("큰 무늬의 고운 결은 거대한 중간 그림 없이 원래 크기로 잘라 낸다", () => {
    const checker = (x: number, y: number) => ((x + y) % 2 ? 220 : 40);
    const { texels, texelSize } = drawn(pattern(1_536, 1_024, checker), 1);
    expect(texelSize).toBe(1);
    // 기존 작은 원본 경로와 같은 1px 무늬를 같은 자리에 잘라 동일하게 적는다.
    expect(texels).toEqual(drawn(pattern(600, 600, checker), 1).texels);
  });

  it("거대한 주장 크기와 실제 텍셀 수가 맞지 않는 원본은 중간 그림을 만들기 전에 거절한다", () => {
    expect(() => studioBrushGrainPatternTiler({ width: 65_536, height: 65_536, luminance: new Uint8Array(4) })).toThrow(RangeError);
    expect(() => studioBrushGrainPatternTiler({ width: 10, height: 10, luminance: new Uint8Array(4) })).toThrow(RangeError);
  });

  it("한도보다 넓은 무늬의 고운 결은 뭉개지 않고, 가운데를 제 크기로 잘라 잇는다", () => {
    const source = pattern(600, 600, paper(2.5)), { width, height, texels, texelSize } = drawn(source, 1);
    expect(texelSize).toBe(1);
    expect(Math.min(width, height)).toBeGreaterThan(200);
    expect(spread(texels) / spread(source.luminance)).toBeGreaterThan(0.75);
    // 맞닿는 가장자리의 차이가 안쪽 이웃끼리의 차이와 비슷해야 이음매가 보이지 않는다.
    const step = (from: number, to: number) => average(Array.from({ length: height }, (_, y) => Math.abs(texels[y * width + from]! - texels[y * width + to]!)));
    const inner = average(Array.from({ length: width - 1 }, (_, x) => step(x, x + 1)));
    expect(step(width - 1, 0) / inner).toBeLessThan(1.3);
  });

  it("자를 정사각형이 들어가지 않는 띠 무늬는 결이 고와도 통째로 옮긴다", () => {
    const { screenWidth, width, height } = drawn(pattern(1_000, 300, paper(1.6)), 1);
    expect(screenWidth).toBe(1_000);
    expect(width / height).toBeCloseTo(1_000 / 300, 1);
  });

  it("여러 브러시가 같은 무늬를 비슷한 크기로 쓰면 타일을 한 번만 만든다", () => {
    const tilerOf = studioBrushGrainPatternTiler(pattern(256, 256, paper(12)));
    const small = tilerOf(0.3), larger = tilerOf(0.45);
    expect(larger.tile).toBe(small.tile);
    expect(larger.scale / small.scale).toBeCloseTo(1.5, 9);
    expect(tilerOf(1).tile).not.toBe(small.tile);
  });
});
