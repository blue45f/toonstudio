/**
 * 필터 갤러리 · 결정화(pixelate.crystallize) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(격자 모자이크 넷 바로 앞), 시드 결정성(무작위도 0 이면 시드와 무관), 작은 그림·양
 *   끝 값, 명세 범위로 읽기, context.scale.
 * - 영역: 출력이 같은 픽셀 묶음마다 그 색이 묶음이 덮은 입력의 알파 가중 평균, 알파는 평균 알파다(투명 픽셀의 숨은 RGB 는 새지
 *   않는다). 무작위도 0 이면 묶음이 칸 크기 정사각형(완전한 격자)이고, 무작위도를 올리면 사각형이 아닌 결정 모양이 된다.
 * - 타일링: 왼쪽 절반 빨강·오른쪽 절반 파랑 그림에서 켜면 왼쪽 가장자리에 양쪽 색이 섞인 칸이 생기고 그 색이 오른쪽 가장자리에도
 *   그대로 있다(가장자리를 넘는 칸이 하나). 끄면 가장자리 칸은 한쪽 색뿐이다. 무작위도 0 이면 칸이 그림을 정확히 나눈다.
 * - 슬라이더: 칸 크기·무작위도의 이웃한 두 칸이 언제나 다른 그림을 낸다(그림보다 작은 칸 범위).
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_CRYSTALLIZE_EFFECTS } from "./studio-filter-gallery-crystallize";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect, studioFilterGalleryStackCost } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type Rgba = readonly [number, number, number, number];

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_CRYSTALLIZE_EFFECTS[0]!;

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 0x5bd1, 0x27d4eb2d) ^ Math.imul(y + 0x1b87, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, color: (x: number, y: number) => Rgba): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

/** 노이즈 섞인 사진형 그림. garbage 를 주면 일부 픽셀을 투명(숨은 RGB = garbage)·반투명으로 만든다. */
function photo(width: number, height: number, garbage?: readonly [number, number, number]): StudioFilterGalleryImage {
  return paint(width, height, (x, y) => {
    const u = x / Math.max(1, width - 1), v = y / Math.max(1, height - 1), noise = (hash(x, y, 5) - 0.5) * 40;
    const rgb: Rgba = [30 + 190 * u + noise, 40 + 180 * v - noise, 255 * hash(x, y, 9), 255];
    if (!garbage) return rgb;
    const alpha = u < 0.1 || (x + 3 * y) % 11 === 0 ? 0 : v > 0.85 ? 128 : 60 + Math.floor(195 * hash(x, y, 13));
    return alpha === 0 ? [garbage[0], garbage[1], garbage[2], 0] : [rgb[0], rgb[1], rgb[2], alpha];
  });
}

const clone = (image: StudioFilterGalleryImage): StudioFilterGalleryImage =>
  ({ width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) });

const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function run(
  params: StudioFilterGalleryParams,
  input: StudioFilterGalleryImage,
  context: { seed: number; scale: number } = { seed: 7, scale: 1 },
): StudioFilterGalleryImage {
  const image = clone(input);
  effect.apply(image, params, context);
  return image;
}

const rgbaAt = (image: StudioFilterGalleryImage, index: number): string =>
  Array.from(image.data.subarray(index * 4, index * 4 + 4)).join(",");

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

function sameVisible(left: Uint8ClampedArray, right: Uint8ClampedArray): boolean {
  for (let offset = 0; offset < left.length; offset += 4) {
    if (left[offset + 3] !== right[offset + 3]) return false;
    if (left[offset + 3] === 0) continue;
    if (left[offset] !== right[offset] || left[offset + 1] !== right[offset + 1] || left[offset + 2] !== right[offset + 2]) return false;
  }
  return true;
}

interface Group {
  readonly key: string;
  readonly pixels: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 출력 RGBA 가 같은 픽셀끼리 묶는다(색이 같은 두 칸은 한 묶음이 되지만, 평균의 평균이라 아래 성질은 그대로 맞다). */
function groupByOutput(output: StudioFilterGalleryImage): Group[] {
  const groups = new Map<string, Group>();
  for (let y = 0; y < output.height; y += 1) {
    for (let x = 0; x < output.width; x += 1) {
      const index = y * output.width + x, key = rgbaAt(output, index);
      let group = groups.get(key);
      if (!group) {
        group = { key, pixels: [], minX: x, maxX: x, minY: y, maxY: y };
        groups.set(key, group);
      }
      group.pixels.push(index);
      group.minX = Math.min(group.minX, x); group.maxX = Math.max(group.maxX, x);
      group.minY = Math.min(group.minY, y); group.maxY = Math.max(group.maxY, y);
    }
  }
  return [...groups.values()];
}

const fill = (group: Group): number => group.pixels.length / ((group.maxX - group.minX + 1) * (group.maxY - group.minY + 1));

/** 묶음마다 출력 색이 덮은 입력의 알파 가중 평균(반올림 오차 안)이고 알파는 평균 알파인지. */
function expectRegionMeans(input: StudioFilterGalleryImage, output: StudioFilterGalleryImage): void {
  for (const group of groupByOutput(output)) {
    let alphaSum = 0;
    const color = [0, 0, 0];
    for (const index of group.pixels) {
      const alpha = input.data[index * 4 + 3]!;
      alphaSum += alpha;
      for (let channel = 0; channel < 3; channel += 1) color[channel] += input.data[index * 4 + channel]! * alpha;
    }
    const [r, g, b, a] = group.key.split(",").map(Number) as [number, number, number, number];
    expect(Math.abs(a - alphaSum / group.pixels.length)).toBeLessThanOrEqual(0.5001);
    if (alphaSum === 0) continue;
    expect(Math.abs(r - color[0]! / alphaSum)).toBeLessThanOrEqual(0.5001);
    expect(Math.abs(g - color[1]! / alphaSum)).toBeLessThanOrEqual(0.5001);
    expect(Math.abs(b - color[2]! / alphaSum)).toBeLessThanOrEqual(0.5001);
  }
}

/** 왼쪽 절반 빨강·오른쪽 절반 파랑(axis "x") 또는 위 초록·아래 노랑(axis "y"). */
function halves(width: number, height: number, axis: "x" | "y"): StudioFilterGalleryImage {
  return paint(width, height, (x, y) => (axis === "x"
    ? (x < width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255])
    : (y < height / 2 ? [0, 255, 0, 255] : [255, 255, 0, 255])));
}

/** 가장자리 줄(왼쪽·오른쪽 열 또는 위·아래 행)의 출력 색 집합. */
function edgeColors(image: StudioFilterGalleryImage, axis: "x" | "y", side: "start" | "end"): Set<string> {
  const colors = new Set<string>();
  const count = axis === "x" ? image.height : image.width;
  for (let k = 0; k < count; k += 1) {
    const x = axis === "x" ? (side === "start" ? 0 : image.width - 1) : k;
    const y = axis === "x" ? k : (side === "start" ? 0 : image.height - 1);
    colors.add(rgbaAt(image, y * image.width + x));
  }
  return colors;
}

describe("필터 갤러리 · 결정화 계약", () => {
  it("정해진 id·분류·참조를 갖고 매개변수 명세가 올바르다", () => {
    expect(effect.id).toBe("pixelate.crystallize");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("pixelate");
    expect(effect.label).toBe("결정화");
    expect(effect.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
    expect(effect.params.map((spec) => [spec.key, spec.control, spec.default])).toEqual([
      ["cellSize", "slider", 20],
      ["randomness", "slider", 75],
      ["tiling", "toggle", false],
    ]);
    const [cell, randomness] = effect.params;
    expect(cell).toMatchObject({ min: 2, max: 256, step: 1 });
    expect(randomness).toMatchObject({ min: 0, max: 100, step: 1 });
  });

  it("등록부의 픽셀화 분류에서 격자 모자이크 넷 바로 앞에 있고 스택 작업량에 선언 cost 를 쓴다", () => {
    const pixelate = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "pixelate").map((candidate) => candidate.id);
    expect(pixelate.slice(-5)).toEqual([
      "pixelate.crystallize", "pixelate.square", "pixelate.triangle", "pixelate.hexagon", "pixelate.color-dots",
    ]);
    expect(findStudioFilterGalleryEffect(effect.id)?.costFor).toBeUndefined();
    expect(studioFilterGalleryStackCost({ version: 1, seed: 1, entries: [{ id: effect.id, params: {} }] })).toBe(effect.cost);
  });

  it("같은 입력·시드에서 같은 바이트를 내고, 시드가 씨앗 배치를 바꾸며, 무작위도 0 이면 시드와 무관하다", () => {
    const input = photo(48, 36);
    const first = run(DEFAULTS, input).data;
    expect(run(DEFAULTS, input).data).toEqual(first);
    expect(sameBytes(run(DEFAULTS, input, { seed: 991, scale: 1 }).data, first)).toBe(false);
    const grid = { ...DEFAULTS, randomness: 0 };
    expect(run(grid, input, { seed: 991, scale: 1 }).data).toEqual(run(grid, input).data);
  });

  it("1×1·2×3·3×2 그림과 매개변수 양 끝에서 던지지 않는다", () => {
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const params of [
        DEFAULTS,
        { cellSize: 2, randomness: 0, tiling: false },
        { cellSize: 256, randomness: 100, tiling: true },
        { cellSize: 2, randomness: 100, tiling: true },
      ]) {
        expect(run(params, photo(width, height, [9, 9, 9])).data).toHaveLength(width * height * 4);
      }
    }
  });

  it("명세와 같은 최소·최대·기본값으로 매개변수를 읽는다", () => {
    const input = photo(40, 30, [255, 0, 255]);
    const baseline = run({}, input).data;
    expect(run(DEFAULTS, input).data).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control === "slider") {
        expect(run({ [spec.key]: spec.max + 1000 }, input).data).toEqual(run({ [spec.key]: spec.max }, input).data);
        expect(run({ [spec.key]: spec.min - 1000 }, input).data).toEqual(run({ [spec.key]: spec.min }, input).data);
        expect(run({ [spec.key]: Number.NaN }, input).data).toEqual(baseline);
      } else {
        expect(run({ [spec.key]: "켜짐" }, input).data).toEqual(baseline);
      }
    }
  });

  it("칸 크기는 문서 px 이라 context.scale 을 곱한다", () => {
    const input = photo(64, 48);
    expect(run({ ...DEFAULTS, cellSize: 7 }, input, { seed: 7, scale: 2 }).data).toEqual(run({ ...DEFAULTS, cellSize: 14 }, input).data);
    expect(run(DEFAULTS, input, { seed: 7, scale: Number.NaN }).data).toEqual(run(DEFAULTS, input).data);
  });
});

describe("필터 갤러리 · 결정화 영역", () => {
  it.each([
    ["기본값", DEFAULTS],
    ["타일링", { ...DEFAULTS, tiling: true }],
    ["완전한 격자", { ...DEFAULTS, randomness: 0 }],
    ["작은 칸·최대 무작위", { cellSize: 5, randomness: 100, tiling: false }],
  ] as const)("%s: 출력이 같은 묶음의 색은 덮은 입력의 알파 가중 평균, 알파는 평균 알파다", (_name, params) => {
    const input = photo(70, 52, [0, 255, 0]);
    expectRegionMeans(input, run(params, input));
  });

  it("투명 픽셀의 숨은 RGB 를 보이는 결과에 섞지 않는다", () => {
    const green = photo(52, 40, [0, 255, 0]), magenta = photo(52, 40, [255, 0, 255]);
    for (const params of [DEFAULTS, { ...DEFAULTS, tiling: true }, { cellSize: 3, randomness: 40, tiling: false }]) {
      expect(sameVisible(run(params, green).data, run(params, magenta).data)).toBe(true);
    }
  });

  it("무작위도 0 이면 칸 크기 정사각형의 완전한 격자이고, 그림 중심이 칸 중심이다", () => {
    const input = photo(96, 72), output = run({ cellSize: 12, randomness: 0, tiling: false }, input);
    const interior = groupByOutput(output).filter((group) =>
      group.minX > 0 && group.minY > 0 && group.maxX < input.width - 1 && group.maxY < input.height - 1);
    expect(interior.length).toBeGreaterThan(20);
    for (const group of interior) {
      expect(fill(group)).toBe(1);
      expect([group.maxX - group.minX + 1, group.maxY - group.minY + 1]).toEqual([12, 12]);
      // 그림 중심(48, 36)이 칸 중심이라 칸 경계는 중심 ± 6 + 12k, 곧 12 로 나눈 나머지가 6 인 자리다.
      expect(group.minX % 12).toBe(6);
      expect(group.minY % 12).toBe(6);
    }
  });

  it("무작위도를 올리면 칸이 사각형이 아닌 결정 모양이 되고 칸 넓이 평균은 칸 크기 제곱 근처다", () => {
    const input = photo(120, 90), output = run({ cellSize: 15, randomness: 100, tiling: false }, input);
    const interior = groupByOutput(output).filter((group) =>
      group.minX > 0 && group.minY > 0 && group.maxX < input.width - 1 && group.maxY < input.height - 1);
    expect(interior.length).toBeGreaterThan(20);
    expect(interior.filter((group) => fill(group) < 0.9).length).toBeGreaterThan(interior.length / 2);
    const meanArea = interior.reduce((sum, group) => sum + group.pixels.length, 0) / interior.length;
    expect(meanArea).toBeGreaterThan(15 * 15 * 0.6);
    expect(meanArea).toBeLessThan(15 * 15 * 1.6);
  });
});

describe("필터 갤러리 · 결정화 타일링", () => {
  it.each(["x", "y"] as const)("%s 축: 켜면 가장자리를 넘는 칸이 양쪽 색을 섞어 맞은편 가장자리에도 같은 색으로 있다", (axis) => {
    // 칸 12px 이면 한 칸 영역은 씨앗에서 12√2 안이라, 가장자리에 닿은 칸이 그림 가운데(경계 42·60px)까지 가지 못한다.
    const input = halves(120, 84, axis);
    const tiled = run({ cellSize: 12, randomness: 100, tiling: true }, input);
    const start = edgeColors(tiled, axis, "start"), end = edgeColors(tiled, axis, "end");
    const pure = new Set([rgbaAt(input, 0), rgbaAt(input, input.width * input.height - 1)]);
    const mixedStart = [...start].filter((color) => !pure.has(color));
    expect(mixedStart.length).toBeGreaterThan(0);
    for (const color of mixedStart) expect(end.has(color)).toBe(true);

    const plain = run({ cellSize: 12, randomness: 100, tiling: false }, input);
    expect([...edgeColors(plain, axis, "start")]).toEqual([rgbaAt(input, 0)]);
    expect([...edgeColors(plain, axis, "end")]).toEqual([rgbaAt(input, input.width * input.height - 1)]);
  });

  it("무작위도 0 으로 켜면 칸 수를 반올림해 칸이 그림을 정확히 나눈다", () => {
    // 100 / 16 = 6.25 → 6 칸(한 칸 16.67px), 70 / 16 = 4.375 → 4 칸(17.5px). 픽셀 중심이 칸 경계와 같으면(17.5·52.5) 거리가 같아
    // 먼저 본 위쪽 씨앗이 이기므로 그 줄은 위 칸에 든다.
    const input = photo(100, 70), output = run({ cellSize: 16, randomness: 0, tiling: true }, input);
    const groups = groupByOutput(output);
    expect(groups).toHaveLength(24);
    for (const group of groups) expect(fill(group)).toBe(1);
    const lefts = [...new Set(groups.map((group) => group.minX))].sort((left, right) => left - right);
    const tops = [...new Set(groups.map((group) => group.minY))].sort((left, right) => left - right);
    expect(lefts).toEqual([0, 17, 33, 50, 67, 83]);
    expect(tops).toEqual([0, 18, 35, 53]);
  });
});

describe("필터 갤러리 · 결정화 슬라이더", () => {
  it("타일링을 켜면 칸 수가 정수라 칸 수가 같은 칸 크기는 같은 그림을 낸다", () => {
    // 96×72: 19px 과 20px 모두 가로 5칸(5.05·4.8 → 5)·세로 4칸(3.79·3.6 → 4).
    const input = photo(96, 72);
    expect(run({ ...DEFAULTS, tiling: true, cellSize: 20 }, input).data).toEqual(run({ ...DEFAULTS, tiling: true, cellSize: 19 }, input).data);
    expect(sameBytes(run({ ...DEFAULTS, tiling: true, cellSize: 21 }, input).data, run({ ...DEFAULTS, tiling: true, cellSize: 20 }, input).data)).toBe(false);
  });

  it("칸 크기 2~60px 과 무작위도 4~100% 의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    const input = photo(96, 72);
    let previous = run({ ...DEFAULTS, cellSize: 2 }, input).data;
    for (let cellSize = 3; cellSize <= 60; cellSize += 1) {
      const next = run({ ...DEFAULTS, cellSize }, input).data;
      expect(sameBytes(next, previous), `칸 크기 ${cellSize - 1}→${cellSize}`).toBe(false);
      previous = next;
    }
    // 무작위도는 씨앗이 약 0.5px 넘게 움직여야 경계가 픽셀 중심을 넘는다. 칸 20px 에서는 처음 4% 까지 완전한 격자와 같다.
    expect(run({ ...DEFAULTS, randomness: 4 }, input).data).toEqual(run({ ...DEFAULTS, randomness: 0 }, input).data);
    previous = run({ ...DEFAULTS, randomness: 4 }, input).data;
    for (let randomness = 5; randomness <= 100; randomness += 1) {
      const next = run({ ...DEFAULTS, randomness }, input).data;
      expect(sameBytes(next, previous), `무작위도 ${randomness - 1}→${randomness}`).toBe(false);
      previous = next;
    }
  });
});
