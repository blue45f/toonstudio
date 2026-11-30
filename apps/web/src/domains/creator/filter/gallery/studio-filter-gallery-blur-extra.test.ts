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

describe("gallery lens bokeh", () => {
  const bokeh = effect("blur.lens-bokeh");
  const S = 81;

  /** 어두운 바탕(20) 가운데 5×5 흰 덩어리. */
  function blob(): StudioFilterGalleryImage {
    const data = new Uint8ClampedArray(S * S * 4);
    for (let index = 0; index < S * S; index += 1) data.set([20, 20, 20, 255], index * 4);
    for (let y = 38; y <= 42; y += 1) for (let x = 38; x <= 42; x += 1) data.set([255, 255, 255, 255], (y * S + x) * 4);
    return { width: S, height: S, data };
  }
  const red = (image: StudioFilterGalleryImage, x: number, y: number): number => image.data[(y * S + x) * 4]!;
  /** 가운데 줄·열에서 빛이 바탕(20)과 가운데 밝기의 중간보다 밝은 가장 먼 거리(반높이 폭 — 가장자리 흐림에 덜 흔들린다). */
  function reach(image: StudioFilterGalleryImage): { horizontal: number; vertical: number } {
    const half = 20 + (red(image, 40, 40) - 20) / 2;
    let horizontal = 0, vertical = 0;
    for (let d = 0; d <= 40; d += 1) {
      if (red(image, 40 + d, 40) > half || red(image, 40 - d, 40) > half) horizontal = d;
      if (red(image, 40, 40 + d) > half || red(image, 40, 40 - d) > half) vertical = d;
    }
    return { horizontal, vertical };
  }
  const total = (image: StudioFilterGalleryImage): number => {
    let sum = 0;
    for (let offset = 0; offset < image.data.length; offset += 4) sum += image.data[offset]!;
    return sum;
  };

  it("spreads highlights into brighter, wider bokeh as brightness rises", () => {
    const plain = run(bokeh, { ...defaults(bokeh), radius: 20, brightness: 0 }, blob());
    const bright = run(bokeh, { ...defaults(bokeh), radius: 20, brightness: 100 }, blob());
    expect(total(bright)).toBeGreaterThan(total(plain) * 1.3);
    expect(reach(bright).horizontal).toBeGreaterThan(reach(plain).horizontal);
  });

  /**
   * 축 방향(±8°)으로 거리 28~31px 띠의 평균 밝기(바탕 위 초과분). 반경 30 육각형은 꼭짓점 쪽으로 30, 변 쪽으로 약 26 까지라 이 띠가
   * 꼭짓점 쪽에서만 밝다. 여러 픽셀을 평균해 무작위 표본 결에 흔들리지 않는다.
   */
  function band(image: StudioFilterGalleryImage, axis: "x" | "y"): number {
    let sum = 0, n = 0;
    for (let y = 0; y < S; y += 1) {
      for (let x = 0; x < S; x += 1) {
        const dx = x - 40, dy = y - 40, distance = Math.hypot(dx, dy);
        if (distance < 28 || distance > 31) continue;
        const angle = Math.abs(Math.atan2(axis === "x" ? dy : dx, axis === "x" ? dx : dy));
        if (Math.min(angle, Math.PI - angle) > (8 * Math.PI) / 180) continue;
        sum += Math.max(0, red(image, x, y) - 20);
        n += 1;
      }
    }
    return sum / n;
  }

  it("orients polygon apertures with the direction (hexagon reaches farther toward its vertices)", () => {
    const params = { ...defaults(bokeh), radius: 30, brightness: 100, threshold: 50 };
    const circle = run(bokeh, { ...params, shape: "circle" }, blob());
    const ratio = band(circle, "x") / band(circle, "y");
    expect(ratio).toBeGreaterThan(0.75);
    expect(ratio).toBeLessThan(1.33);
    const flat = run(bokeh, { ...params, shape: "hexagon", direction: 0 }, blob());
    expect(band(flat, "x")).toBeGreaterThan(band(flat, "y") * 1.5);
    const turned = run(bokeh, { ...params, shape: "hexagon", direction: 30 }, blob());
    expect(band(turned, "y")).toBeGreaterThan(band(turned, "x") * 1.5);
  });

  it("is a plain aperture blur without highlights and keeps colors inside the source range", () => {
    const flat = { width: S, height: S, data: new Uint8ClampedArray(S * S * 4).fill(128) };
    expect(run(bokeh, defaults(bokeh), flat).data).toEqual(flat.data);
    const result = run(bokeh, { ...defaults(bokeh), radius: 12 }, blob());
    for (let offset = 0; offset < result.data.length; offset += 4) {
      expect(result.data[offset]!).toBeGreaterThanOrEqual(20);
      expect(result.data[offset]!).toBeLessThanOrEqual(255);
    }
  });

  it("spreads a shape's alpha over the radius on transparent backgrounds and is reproducible for a seed", () => {
    const data = new Uint8ClampedArray(S * S * 4);
    for (let y = 30; y < 50; y += 1) for (let x = 30; x < 50; x += 1) data.set([200, 60, 40, 255], (y * S + x) * 4);
    const shape = { width: S, height: S, data };
    const result = run(bokeh, { ...defaults(bokeh), radius: 8 }, shape);
    expect(result.data[(40 * S + 54) * 4 + 3]).toBeGreaterThan(0);
    expect(result.data[(40 * S + 62) * 4 + 3]).toBe(0);
    expect(run(bokeh, defaults(bokeh), shape, 4).data).toEqual(run(bokeh, defaults(bokeh), shape, 4).data);
  });
});
