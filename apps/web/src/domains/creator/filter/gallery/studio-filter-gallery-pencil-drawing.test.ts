/**
 * 필터 갤러리 · 연필화(sketch.pencil-drawing) 시험.
 *
 * - 명세 계약(CSP 설정 이름)과 결정성, 알파 그대로.
 * - 흰 종이는 그대로 희다. 윤곽선·해칭을 끄면 고른 그림은 고르게 씻긴 바탕만 남는다.
 * - 해칭: 거칠기 0 에서 각도 0 은 가로줄(세로로만 바뀜), 90° 는 세로줄이다. 굵기를 올리면 흑연이 늘고, 거칠기는 시드마다 다르다.
 * - 윤곽선: 검은 사각형 가장자리가 안쪽보다 어둡다. 회색조를 끄면 색이 남는다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PENCIL_DRAWING_EFFECTS } from "./studio-filter-gallery-pencil-drawing";
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";

import type {
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParamValue,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

function effect(): StudioFilterGalleryEffectDef {
  const found = findStudioFilterGalleryEffect("sketch.pencil-drawing");
  if (!found) throw new Error("효과 없음: sketch.pencil-drawing");
  return found;
}

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) data.set(rgba, index * 4);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: Partial<Record<string, StudioFilterGalleryParamValue>> = {}, seed = 3): StudioFilterGalleryImage {
  const target = effect();
  const merged: Record<string, StudioFilterGalleryParamValue> = Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));
  for (const [key, value] of Object.entries(params)) if (value !== undefined) merged[key] = value;
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  target.apply(copy, merged as StudioFilterGalleryParams, { seed, scale: 1 });
  return copy;
}

const red = (image: StudioFilterGalleryImage, x: number, y: number): number => image.data[(y * image.width + x) * 4]!;

describe("필터 갤러리 · 연필화(CSP Pencil drawing)", () => {
  it("스케치 분류에 CSP 설정 이름의 매개변수로 등록되고 스케치 끝 순서는 그대로다", () => {
    expect(STUDIO_FILTER_GALLERY_PENCIL_DRAWING_EFFECTS.map((entry) => entry.id)).toEqual(["sketch.pencil-drawing"]);
    const target = effect();
    expect(target.category).toBe("sketch");
    expect(target.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
    expect(target.params.map((spec) => spec.key)).toEqual(["outline", "hatching", "hatchSize", "roughness", "angle", "greyscale"]);
  });

  it("흰 종이는 그대로 희고, 알파는 바뀌지 않는다", () => {
    const white = solid(12, 9, [255, 255, 255, 140]);
    const out = run(white);
    for (let offset = 0; offset < out.data.length; offset += 4) {
      expect([out.data[offset], out.data[offset + 1], out.data[offset + 2], out.data[offset + 3]]).toEqual([255, 255, 255, 140]);
    }
  });

  it("윤곽선·해칭을 끄면 고른 그림은 고르게 씻긴 바탕만 남는다", () => {
    const out = run(solid(10, 10, [100, 100, 100, 255]), { outline: false, hatching: false });
    const values = new Set(Array.from(out.data).filter((_, index) => index % 4 === 0));
    expect([...values]).toEqual([Math.round(255 - (255 - 100) * 0.45)]);
  });

  it("거칠기 0 의 해칭은 각도 0 에서 가로줄, 90° 에서 세로줄이다", () => {
    const gray = solid(24, 24, [80, 80, 80, 255]);
    const rows = run(gray, { outline: false, roughness: 0, angle: 0 });
    const columns = run(gray, { outline: false, roughness: 0, angle: 90 });
    for (let y = 0; y < 24; y += 1) for (let x = 1; x < 24; x += 1) expect(red(rows, x, y)).toBe(red(rows, 0, y));
    for (let x = 0; x < 24; x += 1) for (let y = 1; y < 24; y += 1) expect(Math.abs(red(columns, x, y) - red(columns, x, 0))).toBeLessThanOrEqual(1);
    const rowValues = new Set(Array.from({ length: 24 }, (_, y) => red(rows, 0, y)));
    expect(rowValues.size).toBeGreaterThan(1);
  });

  it("굵기를 올리면 흑연이 늘고, 거칠기가 있으면 시드마다 해칭이 다르다", () => {
    const gray = solid(32, 32, [70, 70, 70, 255]);
    const mean = (image: StudioFilterGalleryImage) => {
      let sum = 0;
      for (let offset = 0; offset < image.data.length; offset += 4) sum += image.data[offset]!;
      return sum / (image.data.length / 4);
    };
    expect(mean(run(gray, { outline: false, roughness: 0, hatchSize: 6 }))).toBeLessThan(mean(run(gray, { outline: false, roughness: 0, hatchSize: 1 })));
    const first = run(gray, { outline: false, roughness: 80 }, 1);
    expect(Array.from(run(gray, { outline: false, roughness: 80 }, 1).data)).toEqual(Array.from(first.data));
    expect(Array.from(run(gray, { outline: false, roughness: 80 }, 2).data)).not.toEqual(Array.from(first.data));
  });

  it("윤곽선은 검은 사각형 가장자리를 안쪽보다 어둡게 그리고, 회색조를 끄면 색이 남는다", () => {
    const square = solid(30, 30, [255, 255, 255, 255]);
    for (let y = 10; y < 20; y += 1) for (let x = 10; x < 20; x += 1) square.data.set([0, 0, 0, 255], (y * 30 + x) * 4);
    const outlined = run(square, { hatching: false });
    expect(red(outlined, 10, 15)).toBeLessThan(red(outlined, 15, 15) - 40);
    expect(red(outlined, 3, 3)).toBe(255);

    const tinted = run(solid(8, 8, [220, 60, 60, 255]), { outline: false, hatching: false, greyscale: false });
    const pixel = Array.from(tinted.data.slice(0, 3));
    expect(pixel[0]).toBeGreaterThan(pixel[2]! + 40);
    const grey = run(solid(8, 8, [220, 60, 60, 255]), { outline: false, hatching: false });
    expect(grey.data[0]).toBe(grey.data[2]);
  });
});
