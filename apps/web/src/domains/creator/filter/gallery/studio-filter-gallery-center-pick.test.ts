/**
 * 미리보기 위 중심 옮기기 시험: 0~100% 중심 슬라이더 쌍(…centerX·…centerY, …positionX·…positionY)을 찾고, 누른 자리를
 * 그림 사각형 기준 %로 바꿔 슬라이더 눈금에 맞춘다.
 */
import { describe, expect, it } from "vitest";

import {
  nearestStudioFilterGalleryPickPair,
  studioFilterGalleryCenterFromPointer,
  studioFilterGalleryCenterParams,
  studioFilterGalleryPickPairs,
} from "./studio-filter-gallery-center-pick";
import { findStudioFilterGalleryEffect, STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

describe("studioFilterGalleryCenterParams", () => {
  it("방사 흐림·곡면·초신성·QR 코드의 중심 쌍을 찾는다", () => {
    expect(studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("blur.radial")!)?.x.key).toBe("centerX");
    const curved = studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("distort.curved-surface")!);
    expect(curved?.x.key.endsWith("centerX")).toBe(true);
    expect(curved?.y.key).toBe(curved?.x.key.replace(/centerX$/u, "centerY"));
    expect(studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("light.supernova")!)?.y.key).toBe("positionY");
    expect(studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("render.qr-code")!)?.x.key).toBe("centerX");
  });

  it("중심이 없는 효과와 X 만 있는 쌍은 null 이다", () => {
    expect(studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("color.value-invert")!)).toBeNull();
    expect(studioFilterGalleryCenterParams({
      params: [{ key: "centerX", label: "X", control: "slider", min: 0, max: 100, step: 1, default: 50 }],
    })).toBeNull();
    expect(studioFilterGalleryCenterParams({
      params: [
        { key: "centerX", label: "X", control: "slider", min: -50, max: 50, step: 1, default: 0 },
        { key: "centerY", label: "Y", control: "slider", min: -50, max: 50, step: 1, default: 0 },
      ],
    })).toBeNull();
  });

  it("찾은 쌍은 모두 같은 접두어의 0~100 슬라이더다", () => {
    const found = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => studioFilterGalleryCenterParams(effect)).filter(Boolean);
    expect(found.length).toBeGreaterThanOrEqual(8);
    for (const pair of found) {
      expect([pair!.x.min, pair!.x.max, pair!.y.min, pair!.y.max]).toEqual([0, 100, 0, 100]);
      expect(pair!.x.key.replace(/(center|position)X$/u, "")).toBe(pair!.y.key.replace(/(center|position)Y$/u, ""));
    }
  });
});

describe("studioFilterGalleryCenterFromPointer", () => {
  const center = studioFilterGalleryCenterParams(findStudioFilterGalleryEffect("blur.radial")!)!;
  const rect = { left: 100, top: 20, width: 200, height: 100 };

  it("그림 사각형 기준 %로 바꾸고 밖은 가장자리로 자른다", () => {
    expect(studioFilterGalleryCenterFromPointer(center, rect, 150, 95)).toEqual({ x: 25, y: 75 });
    expect(studioFilterGalleryCenterFromPointer(center, rect, 40, 500)).toEqual({ x: 0, y: 100 });
    expect(studioFilterGalleryCenterFromPointer(center, rect, 300.4, 20)).toEqual({ x: 100, y: 0 });
  });

  it("크기가 없는 사각형이나 유한하지 않은 자리는 null 이다", () => {
    expect(studioFilterGalleryCenterFromPointer(center, { ...rect, width: 0 }, 150, 95)).toBeNull();
    expect(studioFilterGalleryCenterFromPointer(center, rect, Number.NaN, 95)).toBeNull();
  });
});

describe("studioFilterGalleryPickPairs·nearestStudioFilterGalleryPickPair", () => {
  const field = findStudioFilterGalleryEffect("blur.field")!;
  const rect = { left: 0, top: 0, width: 200, height: 100 };

  it("필드 흐림은 쓰고 있는 핀 쌍만, 중심이 있는 효과는 중심 하나만 돌려준다", () => {
    expect(studioFilterGalleryPickPairs(field, { pins: "2" }).map((pair) => pair.x.key)).toEqual(["pin1X", "pin2X"]);
    expect(studioFilterGalleryPickPairs(field, { pins: "1" }).map((pair) => pair.x.key)).toEqual(["pin1X"]);
    expect(studioFilterGalleryPickPairs(field, { pins: "3" }).map((pair) => pair.y.key)).toEqual(["pin1Y", "pin2Y", "pin3Y"]);
    expect(studioFilterGalleryPickPairs(findStudioFilterGalleryEffect("blur.radial")!, {}).map((pair) => pair.x.key)).toEqual(["centerX"]);
    expect(studioFilterGalleryPickPairs(findStudioFilterGalleryEffect("color.value-invert")!, {})).toEqual([]);
  });

  it("누른 자리에서 그림 위 거리가 가장 가까운 핀을 고른다(값이 없으면 기본값 기준)", () => {
    const pairs = studioFilterGalleryPickPairs(field, { pins: "2" });
    // 기본 핀 1 (25%, 60%) → (50, 60) px, 핀 2 (75%, 40%) → (150, 40) px.
    expect(nearestStudioFilterGalleryPickPair(pairs, {}, rect, 140, 45)).toBe(1);
    expect(nearestStudioFilterGalleryPickPair(pairs, {}, rect, 60, 70)).toBe(0);
    expect(nearestStudioFilterGalleryPickPair(pairs, { pin2X: 10, pin2Y: 90 }, rect, 25, 88)).toBe(1);
    expect(nearestStudioFilterGalleryPickPair([], {}, rect, 25, 88)).toBe(-1);
    expect(nearestStudioFilterGalleryPickPair(pairs, {}, { ...rect, width: 0 }, 25, 88)).toBe(-1);
  });
});
