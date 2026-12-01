/**
 * 필터 갤러리 · 아이리스 흐림(blur.iris) 시험.
 *
 * Photopea 설명서의 공개 설명(타원 가운데 흐림 0, 윤곽 쪽으로 정한 값까지 커짐)을 기능으로 보고: 선명한 안쪽은 원본 그대로이고
 * 타원 밖은 흐림 값만큼 고르게 흐려지며, 기울기·크기·배율이 제 뜻대로이고 투명 픽셀의 숨은 색이 번지지 않는지 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_IRIS_BLUR_EFFECTS } from "./studio-filter-gallery-iris-blur";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_IRIS_BLUR_EFFECTS[0]!;
const DEFAULTS = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
const W = 100, H = 100;

/** 2px 칸의 흑백 바둑판(불투명). */
function checker(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const value = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? 0 : 255;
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

describe("필터 갤러리 · 아이리스 흐림 계약", () => {
  it("정해진 id·분류·매개변수를 갖고 렌즈 흐림 뒤, 움직임 흐림 앞에 온다", () => {
    expect(effect.id).toBe("blur.iris");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("blur");
    expect(effect.params.map((spec) => spec.key)).toEqual(["centerX", "centerY", "radiusX", "radiusY", "angle", "sharp", "blur"]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id);
    expect(ids.indexOf("blur.iris")).toBe(ids.indexOf("blur.lens-bokeh") + 1);
    expect(ids.indexOf("blur.motion")).toBe(ids.indexOf("blur.iris") + 1);
  });
});

describe("필터 갤러리 · 아이리스 흐림 그림", () => {
  it("흐림 0 이면 그대로이고, 선명한 안쪽은 원본과 같으며 타원 밖은 고르게 흐려진다", () => {
    const source = checker();
    expect(Array.from(run({ blur: 0 }).data)).toEqual(Array.from(source.data));
    const result = run({ radiusX: 30, radiusY: 30, sharp: 50, blur: 12 });
    // 중심 반경 15 px 안(선명한 안쪽)은 원본 그대로다.
    for (let y = 44; y < 56; y += 1) {
      for (let x = 44; x < 56; x += 1) expect(result.data[(y * W + x) * 4]).toBe(source.data[(y * W + x) * 4]);
    }
    expect(contrast(result, 45, 45, 10)).toBeGreaterThan(100);
    // 모서리(타원 밖)는 거의 평평한 회색이 된다.
    expect(contrast(result, 0, 0, 10)).toBeLessThan(15);
    expect(contrast(result, 90, 90, 10)).toBeLessThan(15);
  });

  it("타원 안쪽에서 윤곽 쪽으로 갈수록 점점 더 흐려진다", () => {
    const result = run({ radiusX: 45, radiusY: 45, sharp: 0, blur: 10 });
    const near = contrast(result, 52, 45, 8), middle = contrast(result, 66, 45, 8), far = contrast(result, 82, 45, 8);
    expect(near).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(far);
  });

  it("가로로 긴 타원을 90° 돌리면 또렷한 쪽이 세로로 바뀐다", () => {
    const flat = run({ radiusX: 45, radiusY: 8, sharp: 60, blur: 12, angle: 0 });
    const turned = run({ radiusX: 45, radiusY: 8, sharp: 60, blur: 12, angle: 90 });
    expect(contrast(flat, 60, 46, 8)).toBeGreaterThan(100);
    expect(contrast(flat, 46, 70, 8)).toBeLessThan(40);
    expect(contrast(turned, 46, 60, 8)).toBeGreaterThan(100);
    expect(contrast(turned, 70, 46, 8)).toBeLessThan(40);
  });

  it("흐림은 문서 배율을 따른다", () => {
    const one = contrast(run({ radiusX: 10, radiusY: 10, sharp: 0, blur: 2 }, checker(), 1), 0, 0, 12);
    const two = contrast(run({ radiusX: 10, radiusY: 10, sharp: 0, blur: 2 }, checker(), 4), 0, 0, 12);
    expect(two).toBeLessThan(one * 0.5);
  });

  it("투명한 픽셀의 숨은 색이 번지지 않는다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) data.set(x < 50 ? [255, 0, 0, 0] : [0, 0, 255, 255], (y * W + x) * 4);
    }
    const result = run({ radiusX: 5, radiusY: 5, sharp: 0, blur: 20 }, { width: W, height: H, data });
    for (const x of [48, 50, 52, 60]) {
      const offset = (90 * W + x) * 4;
      if (result.data[offset + 3]! > 0) expect(result.data[offset]).toBeLessThan(3);
    }
    expect(result.data[(90 * W + 48) * 4 + 3]).toBeGreaterThan(0);
  });
});
