/**
 * 필터 갤러리 · 색·선 아티스틱(artistic.color-and-lines) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(예술 효과 끝, 젖은 가장자리 앞), 작업량, 작은 그림·양 끝 값·모든 선택지, 명세 범위.
 * - 색만: 보이는 픽셀의 색이 색 수 이하, 알파와 알파 0 픽셀은 그대로, 양방향 필터가 색 경계를 지킨다(빨강·파랑 사이에 보라가 생기지
 *   않음), 색 흐림이 클수록 잡음이 고르게 된다.
 * - 선만: 흰 종이 위 선 색 사이에 있고, 세로 경계를 따라 선 굵기만큼 선이 생기며, 안티에일리어싱 0 이면 두 값뿐이다.
 * - 색과 선: 선 불투명도 0 이면 색만과 같다.
 * - 슬라이더: 이웃한 두 칸이 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_COLOR_AND_LINES_EFFECTS } from "./studio-filter-gallery-color-and-lines";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_COLOR_AND_LINES_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
const LINE = [0x1f, 0x1a, 0x17] as const;

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 0x5bd1, 0x27d4eb2d) ^ Math.imul(y + 0x1b87, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/** 사진형: 기울기·잡음·어두운 원·투명 테두리(숨은 RGB 쓰레기). */
const photo = (width: number, height: number): StudioFilterGalleryImage => paint(width, height, (x, y) => {
  if (x < 3) return [9, 250, 9, 0];
  const u = x / width, v = y / height, n = (hash(x, y, 3) - 0.5) * 40;
  if (Math.hypot(x - width * 0.6, y - height * 0.5) < height * 0.25) return [40 + n, 30 + n, 50, 255];
  return [60 + 170 * u + n, 80 + 140 * v - n, 200 - 120 * u, 255];
});

function run(params: StudioFilterGalleryParams, input: StudioFilterGalleryImage): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...DEFAULTS, ...params }, { seed: 7, scale: 1 });
  return image;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

function distinctColors(image: StudioFilterGalleryImage): number {
  const seen = new Set<number>();
  for (let offset = 0; offset < image.data.length; offset += 4) {
    if (image.data[offset + 3] === 0) continue;
    seen.add((image.data[offset]! << 16) | (image.data[offset + 1]! << 8) | image.data[offset + 2]!);
  }
  return seen.size;
}

describe("필터 갤러리 · 색·선 아티스틱 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 예술 효과 끝(젖은 가장자리 앞)에 들어간다", () => {
    expect(effect.id).toBe("artistic.color-and-lines");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("artistic");
    expect(effect.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "process", "lineWidth", "simplicity", "density", "lineOpacity", "antialias", "blending", "colorBlur", "colors", "lineColor",
    ]);
    const artistic = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "artistic").map((candidate) => candidate.id);
    expect(artistic.slice(-2)).toEqual(["artistic.color-and-lines", "artistic.wet-edge"]);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS) ?? registered.cost).toBe(effect.cost);
  });

  it("작은 그림·양 끝 값·모든 선택지에서 던지지 않고 명세 범위로 읽는다", () => {
    const input = photo(40, 30);
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        expect(run(params, paint(width, height, () => [120, 130, 140, 255])).data).toHaveLength(width * height * 4);
      }
    }
    for (const option of ["both", "color", "lines"]) expect(() => run({ process: option }, input)).not.toThrow();
    const baseline = run({}, input).data;
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(run({ [spec.key]: spec.max + 1000 }, input).data).toEqual(run({ [spec.key]: spec.max }, input).data);
      expect(run({ [spec.key]: spec.min - 1000 }, input).data).toEqual(run({ [spec.key]: spec.min }, input).data);
      expect(run({ [spec.key]: Number.NaN }, input).data).toEqual(baseline);
    }
  });
});

describe("필터 갤러리 · 색·선 아티스틱 색", () => {
  it("색만은 보이는 픽셀의 색이 색 수 이하이고 알파·알파 0 픽셀은 그대로다", () => {
    const input = photo(64, 48);
    for (const colors of [2, 5, 12]) {
      const output = run({ process: "color", colors }, input);
      expect(distinctColors(output)).toBeLessThanOrEqual(colors);
      for (let offset = 0; offset < input.data.length; offset += 4) {
        expect(output.data[offset + 3]).toBe(input.data[offset + 3]);
        if (input.data[offset + 3] === 0) expect(Array.from(output.data.subarray(offset, offset + 3))).toEqual([9, 250, 9]);
      }
    }
  });

  it("양방향 필터가 빨강·파랑 경계를 지키고(보라가 생기지 않음), 색 흐림이 클수록 잡음이 고르게 된다", () => {
    const noisy = paint(60, 40, (x, y) => {
      const n = (hash(x, y, 9) - 0.5) * 50;
      return x < 30 ? [200 + n / 2, 40 + n, 40 - n / 2, 255] : [40 - n / 2, 50 + n, 200 + n / 2, 255];
    });
    const flat = run({ process: "color", colors: 48, colorBlur: 8, blending: 20 }, noisy);
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < 60; x += 1) {
        const offset = (y * 60 + x) * 4, red = flat.data[offset]!, blue = flat.data[offset + 2]!;
        if (x < 29) expect(red - blue, `${x},${y}`).toBeGreaterThan(100);
        if (x > 30) expect(blue - red, `${x},${y}`).toBeGreaterThan(100);
      }
    }
    const spread = (image: StudioFilterGalleryImage): number => {
      let sum = 0, count = 0;
      for (let y = 0; y < 40; y += 1) for (let x = 2; x < 26; x += 1) { sum += Math.abs(image.data[(y * 60 + x) * 4 + 1]! - image.data[(y * 60 + x + 1) * 4 + 1]!); count += 1; }
      return sum / count;
    };
    expect(spread(run({ process: "color", colors: 48, colorBlur: 10 }, noisy))).toBeLessThan(spread(run({ process: "color", colors: 48, colorBlur: 0 }, noisy)) / 2);
  });
});

describe("필터 갤러리 · 색·선 아티스틱 선", () => {
  const edge = paint(60, 40, (x) => (x < 30 ? [70, 70, 70, 255] : [250, 250, 250, 255]));

  it("선만은 흰 종이와 선 색 사이이고, 세로 경계를 따라 선 굵기만큼 긋고, 안티에일리어싱 0 이면 두 값뿐이다", () => {
    for (const lineWidth of [1, 3, 6]) {
      const output = run({ process: "lines", lineWidth, antialias: 0 }, edge);
      const values = new Set<number>();
      for (let y = 6; y < 34; y += 1) {
        let ink = 0;
        for (let x = 0; x < 60; x += 1) {
          const value = output.data[(y * 60 + x) * 4]!;
          values.add(value);
          if (value === LINE[0]) ink += 1;
        }
        expect(Math.abs(ink - lineWidth), `굵기 ${lineWidth} 행 ${y}`).toBeLessThanOrEqual(1);
      }
      expect([...values].every((value) => value === 255 || value === LINE[0])).toBe(true);
    }
    const soft = run({ process: "lines", antialias: 100 }, edge);
    for (let offset = 0; offset < soft.data.length; offset += 4) {
      const t = (255 - soft.data[offset]!) / (255 - LINE[0]);
      expect(Math.abs(soft.data[offset + 2]! - (255 + (LINE[2] - 255) * t))).toBeLessThanOrEqual(1.5);
    }
  });

  it("색과 선에서 선 불투명도 0 이면 색만과 같다", () => {
    const input = photo(48, 36);
    expect(run({ lineOpacity: 0 }, input).data).toEqual(run({ process: "color" }, input).data);
  });
});

describe("필터 갤러리 · 색·선 아티스틱 슬라이더", () => {
  it("선 굵기·선 밀도·선 불투명도·안티에일리어싱·선 단순함·색 섞기·색 흐림·색 수의 이웃한 두 칸이 다른 그림을 낸다", () => {
    const input = photo(72, 54);
    const ring = paint(64, 64, (x, y) => (Math.hypot(x + 0.5 - 32, y + 0.5 - 32) < 20 ? [60, 60, 60, 255] : [245, 245, 245, 255]));
    // 경계 세기가 이어지도록 진폭이 가로·세로로 함께 커지는 물결(밀도 문턱 사이마다 그 세기의 경계가 있다).
    const wave = paint(240, 160, (x, y) => {
      const value = 128 + (0.3 + x * 0.33 + y * 0.29) * Math.sin(y * 0.55 + x * 0.21);
      return [value, value, value, 255];
    });
    const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams, image: StudioFilterGalleryImage) => {
      let previous = run({ ...extra, [key]: low }, image).data;
      for (let value = low + 1; value <= high; value += 1) {
        const next = run({ ...extra, [key]: value }, image).data;
        expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep("lineWidth", 1, 10, { process: "lines" }, ring);
    // 밀도 80% 위(소벨 문턱 약 26 아래)는 8비트 그림에서 한두 단계 차 경계의 세기가 띄엄띄엄이라 이웃 칸이 같을 수 있다.
    sweep("density", 0, 80, { process: "lines", simplicity: 0 }, wave);
    sweep("lineOpacity", 0, 100, {}, ring);
    sweep("antialias", 0, 100, { process: "lines", lineWidth: 3 }, ring);
    sweep("simplicity", 0, 100, { process: "lines" }, ring);
    sweep("blending", 0, 100, { process: "color", colors: 48 }, input);
    sweep("colorBlur", 0, 20, { process: "color", colors: 48 }, input);
    sweep("colors", 2, 48, { process: "color" }, input);
  });
});
