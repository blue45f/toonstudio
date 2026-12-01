/**
 * 필터 갤러리 · 필드 흐림(blur.field) 시험.
 *
 * Photopea 설명서의 공개 설명(흐림 값을 가진 점, 값이 다른 점을 여러 개 두면 그 사이가 이어서 바뀌는 흐림)을 기능으로 보고: 핀
 * 하나는 그림 전체를 고르게 흐리고, 흐림 0 핀 곁은 또렷하며 흐린 핀 쪽으로 갈수록 흐려지고, 핀 수 밖의 핀은 쓰지 않으며, 배율을
 * 따르고 투명 픽셀의 숨은 색이 번지지 않는지 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_FIELD_BLUR_EFFECTS } from "./studio-filter-gallery-field-blur";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_FIELD_BLUR_EFFECTS[0]!;
const DEFAULTS = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
const W = 120, H = 80;

/** cell px 칸의 흑백 바둑판(불투명). */
function checker(cell = 2): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const value = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0 ? 0 : 255;
      data.set([value, value, value, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

function run(params: StudioFilterGalleryParams = {}, source = checker(), scale = 1): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...DEFAULTS, ...params }, { seed: 1, scale });
  return image;
}

/** 정사각 영역의 밝기 표준편차(바둑판이 흐려질수록 0 에 가깝다). */
function contrast(image: StudioFilterGalleryImage, x0: number, y0: number, size: number): number {
  const values: number[] = [];
  for (let y = y0; y < y0 + size; y += 1) for (let x = x0; x < x0 + size; x += 1) values.push(image.data[(y * image.width + x) * 4]!);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

/** 가로 두 핀: 왼쪽(10%) 흐림 a, 오른쪽(90%) 흐림 b, 둘 다 세로 가운데. */
const LEFT_RIGHT = { pins: "2", pin1X: 10, pin1Y: 50, pin2X: 90, pin2Y: 50 } as const;

describe("필터 갤러리 · 필드 흐림 계약", () => {
  it("정해진 id·분류·매개변수를 갖고 아이리스 흐림 뒤, 움직임 흐림 앞에 온다", () => {
    expect(effect.id).toBe("blur.field");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("blur");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "pins", "pin1X", "pin1Y", "pin1Blur", "pin2X", "pin2Y", "pin2Blur", "pin3X", "pin3Y", "pin3Blur",
    ]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id);
    expect(ids.indexOf("blur.field")).toBe(ids.indexOf("blur.iris") + 1);
    expect(ids.indexOf("blur.motion")).toBe(ids.indexOf("blur.field") + 1);
  });
});

describe("필터 갤러리 · 필드 흐림 그림", () => {
  it("핀이 하나면 그림 전체가 같은 값으로 고르게 흐려지고, 그 흐림이 0 이면 그대로다", () => {
    const source = checker();
    expect(Array.from(run({ pins: "1", pin1Blur: 0 }).data)).toEqual(Array.from(source.data));
    // 핀 위치와 상관없이 같은 결과다(위치는 흐림 값이 하나뿐이면 뜻이 없다).
    const uniform = run({ pins: "1", pin1Blur: 6 });
    expect(Array.from(run({ pins: "1", pin1Blur: 6, pin1X: 90, pin1Y: 10 }).data)).toEqual(Array.from(uniform.data));
    const corner = contrast(uniform, 0, 0, 12), middle = contrast(uniform, 54, 34, 12), far = contrast(uniform, 108, 68, 12);
    expect(middle).toBeLessThan(15);
    expect(Math.abs(corner - middle)).toBeLessThan(15);
    expect(Math.abs(far - middle)).toBeLessThan(15);
  });

  it("흐림 0 핀 곁은 또렷하고 흐린 핀 쪽으로 갈수록 점점 더 흐려진다", () => {
    // 6px 칸이라 가운데(흐림 약 절반)도 무늬가 조금 남아 세 곳의 차이가 또렷하다.
    const source = checker(6);
    const result = run({ ...LEFT_RIGHT, pin1Blur: 0, pin2Blur: 12 }, source);
    // 흐림 0 핀 바로 위(12, 40)는 원본 그대로다.
    expect(result.data[(40 * W + 12) * 4]).toBe(source.data[(40 * W + 12) * 4]);
    const near = contrast(result, 8, 36, 8), middle = contrast(result, 56, 36, 8), far = contrast(result, 104, 36, 8);
    expect(near).toBeGreaterThan(100);
    expect(near).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(far);
    expect(far).toBeLessThan(15);
    // 두 핀을 맞바꾸면 흐림 방향도 바뀐다.
    const swapped = run({ ...LEFT_RIGHT, pin1Blur: 12, pin2Blur: 0 }, source);
    expect(contrast(swapped, 8, 36, 8)).toBeLessThan(15);
    expect(contrast(swapped, 104, 36, 8)).toBeGreaterThan(100);
  });

  it("핀 수 밖의 핀은 쓰지 않고, 핀 수를 늘리면 그 핀도 흐림을 정한다", () => {
    const two = run({ ...LEFT_RIGHT, pin1Blur: 0, pin2Blur: 0, pin3X: 50, pin3Y: 50, pin3Blur: 16 });
    expect(Array.from(two.data)).toEqual(Array.from(checker().data));
    const three = run({ ...LEFT_RIGHT, pins: "3", pin1Blur: 0, pin2Blur: 0, pin3X: 50, pin3Y: 50, pin3Blur: 16 }, checker(6));
    expect(contrast(three, 56, 36, 8)).toBeLessThan(40);
    expect(contrast(three, 8, 36, 8)).toBeGreaterThan(100);
    expect(contrast(three, 104, 36, 8)).toBeGreaterThan(100);
  });

  it("흐림은 문서 배율을 따른다(배율 2 의 흐림 8 은 배율 1 의 흐림 16 과 같다)", () => {
    const scaled = run({ ...LEFT_RIGHT, pin1Blur: 0, pin2Blur: 8 }, checker(), 2);
    const plain = run({ ...LEFT_RIGHT, pin1Blur: 0, pin2Blur: 16 }, checker(), 1);
    expect(Array.from(scaled.data)).toEqual(Array.from(plain.data));
  });

  it("투명한 픽셀의 숨은 색이 번지지 않는다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) data.set(x < 60 ? [255, 0, 0, 0] : [0, 0, 255, 255], (y * W + x) * 4);
    }
    const result = run({ pins: "1", pin1Blur: 20 }, { width: W, height: H, data });
    for (const x of [58, 60, 62, 70]) {
      const offset = (40 * W + x) * 4;
      if (result.data[offset + 3]! > 0) expect(result.data[offset]).toBeLessThan(3);
    }
    expect(result.data[(40 * W + 58) * 4 + 3]).toBeGreaterThan(0);
  });
});
