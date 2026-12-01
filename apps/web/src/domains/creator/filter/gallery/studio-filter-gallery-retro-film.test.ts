/**
 * 필터 갤러리 · 레트로 필름(color.retro-film) 시험.
 *
 * - 명세 계약(id·분류·공개 참조·매개변수)과 결정성.
 * - 세피아: 회색이 따뜻한 단색(빨강 ≥ 초록 ≥ 파랑)이 된다. 빛샘: 대각선은 오른쪽 아래, 전체는 오른쪽이 가장 밝고 반대쪽은 거의 그대로다.
 * - 색수차: 초록은 그대로이고, 세기를 올리면 중심에서 먼 곳의 빨강·파랑이 갈라진다. 중심 픽셀은 그대로다.
 * - 노이즈: 0 이면 고른 그림이 고르게 남고, 올리면 입자가 생기며 같은 시드면 같은 입자다.
 * - 알파는 그대로이고 알파 0 픽셀은 건드리지 않는다. 세 프리셋은 서로 다른 톤을 낸다.
 */
import { describe, expect, it } from "vitest";

import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_RETRO_FILM_EFFECTS } from "./studio-filter-gallery-retro-film";

import type {
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParamValue,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

function effect(): StudioFilterGalleryEffectDef {
  const found = findStudioFilterGalleryEffect("color.retro-film");
  if (!found) throw new Error("효과 없음: color.retro-film");
  return found;
}

const defaults = (target: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) data.set(rgba, index * 4);
  return { width, height, data };
}

function textured(width: number, height: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set([(x * 37 + y * 11) % 256, (x * 13 + y * 41) % 256, (x * 7 + y * 23 + 60) % 256, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: Partial<StudioFilterGalleryParams>, seed = 7): StudioFilterGalleryImage {
  const target = effect();
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  const merged: Record<string, StudioFilterGalleryParamValue> = { ...defaults(target) };
  for (const [key, value] of Object.entries(params)) if (value !== undefined) merged[key] = value;
  target.apply(copy, merged, { seed, scale: 1 });
  return copy;
}

const pixel = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

const plain = { effect: "none", intensity: 0, noise: 0 } as const;

describe("필터 갤러리 · 레트로 필름(CSP Retro film)", () => {
  it("색 분류에 공개 참조와 CSP 설정 이름을 가진 매개변수로 등록된다", () => {
    expect(STUDIO_FILTER_GALLERY_RETRO_FILM_EFFECTS.map((entry) => entry.id)).toEqual(["color.retro-film"]);
    const target = effect();
    expect(target.category).toBe("color");
    expect(target.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
    expect(target.params.map((spec) => spec.key)).toEqual(["preset", "effect", "intensity", "noise", "centerX", "centerY"]);
    const effectSpec = target.params.find((spec) => spec.key === "effect");
    expect(effectSpec && effectSpec.control === "select" ? effectSpec.options.map((option) => option.value) : []).toEqual([
      "none", "sepia", "leak-slant", "leak-all", "sepia-leak-slant", "sepia-leak-all",
    ]);
  });

  it("같은 입력·시드면 같은 그림이고 알파는 그대로, 알파 0 픽셀은 건드리지 않는다", () => {
    const image = textured(24, 18);
    image.data[3] = 0;
    image.data[7] = 90;
    const first = run(image, {});
    expect(Array.from(run(image, {}).data)).toEqual(Array.from(first.data));
    for (let offset = 3; offset < image.data.length; offset += 4) expect(first.data[offset]).toBe(image.data[offset]);
    expect(pixel(first, 0, 0)).toEqual(pixel(image, 0, 0));
  });

  it("세피아는 회색을 따뜻한 단색(빨강 ≥ 초록 ≥ 파랑)으로 바꾼다", () => {
    const gray = solid(8, 8, [128, 128, 128, 255]);
    const [r, g, b] = pixel(run(gray, { ...plain, preset: "modern", effect: "sepia" }), 3, 3);
    expect(r).toBeGreaterThanOrEqual(g!);
    expect(g).toBeGreaterThanOrEqual(b!);
    expect(r! - b!).toBeGreaterThan(30);
    const [nr, , nb] = pixel(run(gray, { ...plain, preset: "modern" }), 3, 3);
    expect(Math.abs(nr! - nb!)).toBeLessThan(r! - b!);
  });

  it("빛샘(대각선)은 오른쪽 아래, 빛샘(전체)는 오른쪽 가장자리가 가장 밝고 반대쪽은 그대로다", () => {
    const gray = solid(40, 30, [90, 90, 90, 255]);
    const base = run(gray, plain);
    const slant = run(gray, { ...plain, effect: "leak-slant" });
    expect(pixel(slant, 39, 29)[0]! - pixel(base, 39, 29)[0]!).toBeGreaterThan(40);
    expect(pixel(slant, 0, 0)).toEqual(pixel(base, 0, 0));
    expect(pixel(slant, 39, 0)[0]!).toBeLessThan(pixel(slant, 39, 29)[0]!);

    const all = run(gray, { ...plain, effect: "leak-all" });
    expect(pixel(all, 39, 0)[0]! - pixel(base, 39, 0)[0]!).toBeGreaterThan(40);
    expect(pixel(all, 39, 0)).toEqual(pixel(all, 39, 29));
    expect(pixel(all, 0, 15)).toEqual(pixel(base, 0, 15));
    // 주황 빛이라 빨강이 파랑보다 더 오른다.
    const [r, , b] = pixel(all, 39, 10);
    expect(r).toBeGreaterThan(b!);
  });

  it("색수차는 초록을 두고 중심에서 먼 곳의 빨강·파랑만 갈라 놓으며, 중심 근처는 그대로다", () => {
    const width = 61, height = 61;
    const bars = solid(width, height, [0, 0, 0, 255]);
    for (let y = 0; y < height; y += 1) for (let x = 52; x < 56; x += 1) bars.data.set([255, 255, 255, 255], (y * width + x) * 4);
    const none = run(bars, { ...plain, intensity: 0 });
    const split = run(bars, { ...plain, intensity: 100 });
    for (let offset = 1; offset < none.data.length; offset += 4) expect(split.data[offset]).toBe(none.data[offset]);
    let maxRed = 0, maxBlue = 0;
    for (let x = 45; x < width; x += 1) {
      maxRed = Math.max(maxRed, Math.abs(pixel(split, x, 30)[0]! - pixel(none, x, 30)[0]!));
      maxBlue = Math.max(maxBlue, Math.abs(pixel(split, x, 30)[2]! - pixel(none, x, 30)[2]!));
    }
    expect(maxRed).toBeGreaterThan(20);
    expect(maxBlue).toBeGreaterThan(20);
    expect(pixel(split, 30, 30)).toEqual(pixel(none, 30, 30));
    // 중심을 옮기면 갈라지는 모양도 바뀐다.
    expect(Array.from(run(bars, { ...plain, intensity: 100, centerX: 0 }).data))
      .not.toEqual(Array.from(run(bars, { ...plain, intensity: 100, centerX: 100 }).data));
  });

  it("노이즈 0 이면 고른 그림이 고르게 남고, 올리면 입자가 생기며 시드마다 다르다", () => {
    const gray = solid(16, 16, [120, 120, 120, 255]);
    const flat = run(gray, plain);
    const values = new Set<number>();
    for (let offset = 0; offset < flat.data.length; offset += 4) values.add(flat.data[offset]!);
    expect(values.size).toBe(1);

    const noisy = run(gray, { ...plain, noise: 100 });
    const noisyValues = new Set<number>();
    for (let offset = 0; offset < noisy.data.length; offset += 4) noisyValues.add(noisy.data[offset]!);
    expect(noisyValues.size).toBeGreaterThan(20);
    expect(Array.from(run(gray, { ...plain, noise: 100 }, 8).data)).not.toEqual(Array.from(noisy.data));
  });

  it("세 프리셋은 서로 다른 톤을 낸다", () => {
    const image = textured(12, 12);
    const outputs = (["vintage", "modern", "warm"] as const).map((preset) => Array.from(run(image, { ...plain, preset }).data).join(","));
    expect(new Set(outputs).size).toBe(3);
  });
});
