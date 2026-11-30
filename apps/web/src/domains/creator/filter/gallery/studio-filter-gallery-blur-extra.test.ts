import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_BLUR_EXTRA_EFFECTS } from "./studio-filter-gallery-blur-extra";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = (id: string): StudioFilterGalleryEffectDef => STUDIO_FILTER_GALLERY_BLUR_EXTRA_EFFECTS.find((entry) => entry.id === id)!;
const defaults = (def: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(def.params.map((spec) => [spec.key, spec.default]));
const W = 64, H = 48;

function gradient(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set([x * 4, y * 5, 255 - x * 4, 255], (y * W + x) * 4);
  return { width: W, height: H, data };
}

function run(def: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams, source = gradient(), seed = 3): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  def.apply(image, params, { seed, scale: 1 });
  return image;
}

const pixel = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));

describe("gallery average", () => {
  const average = effect("blur.average");

  it("paints every covered pixel with the alpha-weighted mean and keeps alpha", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    // 왼쪽 절반은 불투명 빨강, 오른쪽 절반은 반투명 파랑, 맨 아래 줄은 숨은 RGB 가 초록인 완전 투명.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        data.set(y === H - 1 ? [0, 255, 0, 0] : x < W / 2 ? [255, 0, 0, 255] : [0, 0, 255, 85], (y * W + x) * 4);
      }
    }
    const result = run(average, defaults(average), { width: W, height: H, data });
    // 가중 평균: 빨강 가중 255, 파랑 가중 85 → R = 255·255/340, B = 255·85/340.
    expect(pixel(result, 3, 3)).toEqual([191, 0, 64, 255]);
    expect(pixel(result, W - 3, 3)).toEqual([191, 0, 64, 85]);
    expect(pixel(result, 3, H - 1)).toEqual([0, 255, 0, 0]);
  });

  it("mixes with the original by the mix amount", () => {
    const half = run(average, { mix: 50 });
    const full = run(average, { mix: 100 });
    const source = gradient();
    const left = pixel(half, 0, 0)[0]!;
    expect(left).toBeGreaterThan(Math.min(pixel(source, 0, 0)[0]!, pixel(full, 0, 0)[0]!) - 1);
    expect(left).toBeLessThan(Math.max(pixel(source, 0, 0)[0]!, pixel(full, 0, 0)[0]!) + 1);
    expect(run(average, { mix: 0 }).data).toEqual(source.data);
  });
});

describe("gallery frosted glass", () => {
  const frosted = effect("blur.frosted-glass");

  it("copies every output pixel from a source pixel within the radius", () => {
    const radius = 4;
    const result = run(frosted, { ...defaults(frosted), type: "normal", radius }, gradient());
    let moved = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const [red, green] = pixel(result, x, y);
        // 기울기 그림이라 R 은 x, G 는 y 를 정확히 알려 준다.
        const sx = red! / 4, sy = green! / 5;
        expect(Math.hypot(sx - x, sy - y)).toBeLessThanOrEqual(radius + 1);
        if (sx !== x || sy !== y) moved += 1;
      }
    }
    expect(moved).toBeGreaterThan(W * H * 0.5);
  });

  it("moving keeps rows for angle 0 and zooming leaves the center still", () => {
    const moving = run(frosted, { ...defaults(frosted), type: "moving", radius: 6, angle: 0 });
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) expect(pixel(moving, x, y)[1]).toBe(y * 5);
    const zooming = run(frosted, { ...defaults(frosted), type: "zooming", radius: 20 });
    expect(pixel(zooming, W / 2, H / 2)).toEqual(pixel(gradient(), W / 2, H / 2));
    // 가장자리는 가운데에서 바깥 방향(앞뒤)으로만 흩어진다: 오른쪽 가운데 행은 세로로 움직이지 않는다.
    for (let x = W / 2; x < W; x += 1) expect(pixel(zooming, x, H / 2)[1]).toBe((H / 2) * 5);
  });

  it("is reproducible for a seed", () => {
    const params = { ...defaults(frosted), radius: 5 };
    expect(run(frosted, params, gradient(), 9).data).toEqual(run(frosted, params, gradient(), 9).data);
    expect(run(frosted, params, gradient(), 9).data).not.toEqual(run(frosted, params, gradient(), 10).data);
  });
});
