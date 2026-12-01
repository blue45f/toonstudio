/**
 * 필터 갤러리 · 노멀 맵(map.normal-map) 시험.
 *
 * - 명세 계약과 결정성, 알파 그대로.
 * - 평평한 곳은 (128, 128, 255). 둥근 언덕의 오른쪽은 빨강 > 128, 왼쪽은 < 128 이다.
 * - Y 위(OpenGL)에서는 언덕 위쪽 초록 > 128, Y 아래(DirectX)는 그 반대이고 빨강·파랑은 두 방향이 같다.
 * - Z 축 크기가 클수록 법선이 평평해진다(파랑이 커지고 빨강이 128 에 가까워짐). 투명한 곳은 높이 0 이다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_NORMAL_MAP_EFFECTS } from "./studio-filter-gallery-normal-map";
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

function effect(): StudioFilterGalleryEffectDef {
  const found = findStudioFilterGalleryEffect("map.normal-map");
  if (!found) throw new Error("효과 없음: map.normal-map");
  return found;
}

/** 가운데가 가장 밝은 둥근 언덕(반지름 radius 밖은 검정). */
function hill(size: number, radius: number, alpha = 255): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - center, y - center);
      const level = d >= radius ? 0 : Math.round(255 * Math.cos((d / radius) * (Math.PI / 2)));
      data.set([level, level, level, alpha], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams = {}): StudioFilterGalleryImage {
  const target = effect();
  const merged: StudioFilterGalleryParams = Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));
  Object.assign(merged, params);
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  target.apply(copy, merged, { seed: 1, scale: 1 });
  return copy;
}

const pixel = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

describe("필터 갤러리 · 노멀 맵(CSP Normal map)", () => {
  it("매핑 분류에 공개 참조·Z 축 크기·Y 방향(기본 Y 위)으로 등록된다", () => {
    expect(STUDIO_FILTER_GALLERY_NORMAL_MAP_EFFECTS.map((entry) => entry.id)).toEqual(["map.normal-map"]);
    const target = effect();
    expect(target.category).toBe("map");
    expect(target.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
    expect(target.params.map((spec) => `${spec.key}:${String(spec.default)}`)).toEqual(["strength:20", "yOrientation:up"]);
  });

  it("평평한 곳은 (128, 128, 255) 이고 알파는 그대로다", () => {
    const flat = { width: 6, height: 5, data: new Uint8ClampedArray(6 * 5 * 4).fill(200) };
    const out = run(flat);
    for (let index = 0; index < 30; index += 1) expect(pixel(out, index % 6, Math.floor(index / 6))).toEqual([128, 128, 255, 200]);
  });

  it("언덕 오른쪽은 빨강이 크고 왼쪽은 작으며, Y 위/아래는 초록만 뒤집는다", () => {
    const size = 33, center = 16;
    const image = hill(size, 12);
    const up = run(image, { yOrientation: "up" });
    const down = run(image, { yOrientation: "down" });
    expect(pixel(up, center + 6, center)[0]).toBeGreaterThan(160);
    expect(pixel(up, center - 6, center)[0]).toBeLessThan(96);
    // 언덕 위쪽(이미지 y 가 작은 쪽)은 OpenGL 에서 위를 향한다.
    expect(pixel(up, center, center - 6)[1]).toBeGreaterThan(160);
    expect(pixel(down, center, center - 6)[1]).toBeLessThan(96);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const [ur, ug, ub] = pixel(up, x, y);
        const [dr, dg, db] = pixel(down, x, y);
        expect([dr, db]).toEqual([ur, ub]);
        expect(Math.abs(ug! + dg! - 255)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("Z 축 크기가 클수록 법선이 평평해지고, 투명한 곳은 높이 0 으로 본다", () => {
    const image = hill(33, 12);
    const steep = pixel(run(image, { strength: 5 }), 22, 16);
    const flat = pixel(run(image, { strength: 100 }), 22, 16);
    expect(flat[2]).toBeGreaterThan(steep[2]!);
    expect(Math.abs(flat[0]! - 128)).toBeLessThan(Math.abs(steep[0]! - 128));

    const transparent = hill(33, 12, 0);
    const out = run(transparent);
    for (let offset = 0; offset < out.data.length; offset += 4) {
      expect([out.data[offset], out.data[offset + 1], out.data[offset + 2], out.data[offset + 3]]).toEqual([128, 128, 255, 0]);
    }
  });
});
