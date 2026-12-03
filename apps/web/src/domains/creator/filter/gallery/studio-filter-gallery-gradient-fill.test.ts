/**
 * 필터 갤러리 · 그라데이션 칠하기(render.gradient) 시험: 직선·원 위치, 바깥 처리 넷, 마디 불투명도, 투명 픽셀 보존,
 * 미리보기 끌기용 핀 쌍, 등록 위치와 실측 작업량.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS, studioGradientFillEdgePosition } from "./studio-filter-gallery-gradient-fill";
import { findStudioFilterGalleryEffect, STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS[0]!;

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set(rgba, offset);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): Uint8ClampedArray {
  effect.apply(image, params, { seed: 1, scale: 1 });
  return image.data;
}

const red = (data: Uint8ClampedArray, index: number): number => data[index * 4]!;

describe("render.gradient", () => {
  it("기본값은 20%→80% 직선으로 검정에서 흰색까지 이어 칠하고 양 끝 밖은 끝 색이다", () => {
    const data = run(solid(10, 1, [200, 100, 50, 255]), {});
    expect(red(data, 0)).toBe(0);
    expect(red(data, 9)).toBe(255);
    // 픽셀 5 의 가운데(5.5)는 (5.5 − 2) / 6 ≈ 0.583 이다.
    expect(red(data, 5)).toBe(Math.round(255 * (3.5 / 6)));
    for (let index = 1; index < 10; index += 1) expect(red(data, index)).toBeGreaterThanOrEqual(red(data, index - 1));
  });

  it("원은 시작점이 중심이고 끝점까지의 거리가 반지름이다", () => {
    const data = run(solid(11, 11, [0, 0, 0, 255]), { shape: "circle", pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 50 });
    const at = (x: number, y: number) => data[(y * 11 + x) * 4]!;
    expect(at(5, 5)).toBe(0);
    expect(at(5, 2)).toBe(at(2, 5));
    expect(at(0, 0)).toBe(255);
  });

  it("바깥 처리: 반복 안 함은 자르고, 반복은 톱니, 반전은 삼각파, 그리지 않음은 범위 밖을 비운다", () => {
    expect(studioGradientFillEdgePosition(1.25, "none")).toBe(1);
    expect(studioGradientFillEdgePosition(-0.5, "none")).toBe(0);
    expect(studioGradientFillEdgePosition(1.25, "repeat")).toBeCloseTo(0.25, 12);
    expect(studioGradientFillEdgePosition(-0.25, "repeat")).toBeCloseTo(0.75, 12);
    expect(studioGradientFillEdgePosition(1.25, "reverse")).toBeCloseTo(0.75, 12);
    expect(studioGradientFillEdgePosition(-0.25, "reverse")).toBeCloseTo(0.25, 12);
    expect(studioGradientFillEdgePosition(1.25, "skip")).toBeNull();
    expect(studioGradientFillEdgePosition(0.5, "skip")).toBe(0.5);
    const data = run(solid(10, 1, [200, 100, 50, 255]), { edge: "skip" });
    expect(Array.from(data.slice(0, 4))).toEqual([200, 100, 50, 255]);
  });

  it("마디 불투명도만큼 원본과 섞고, 투명 픽셀은 숨은 RGB 까지 그대로 둔다", () => {
    const data = run(solid(10, 1, [200, 100, 50, 255]), { opacity1: 0, opacity2: 0 });
    expect(Array.from(data.slice(0, 8))).toEqual([200, 100, 50, 255, 200, 100, 50, 255]);
    const half = run(solid(10, 1, [200, 200, 200, 255]), { opacity1: 50, opacity2: 50, color1: "#000000", color2: "#000000" });
    expect(red(half, 4)).toBe(100);
    const transparent = run(solid(4, 1, [12, 34, 56, 0]), {});
    expect(Array.from(transparent.slice(0, 4))).toEqual([12, 34, 56, 0]);
  });

  it("시작점·끝점은 미리보기에서 끌 수 있는 핀 쌍이다", () => {
    expect(studioFilterGalleryPickPairs(effect, {}).map((pair) => [pair.x.key, pair.y.key])).toEqual([
      ["pin1X", "pin1Y"], ["pin2X", "pin2Y"],
    ]);
  });

  it("등록부의 렌더 분류에서 QR 코드 뒤·파형 그라데이션 앞에 있고, 무거운 합성은 실측 배율을 낸다", () => {
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    const index = render.indexOf("render.gradient");
    expect(render.slice(index - 1, index + 2)).toEqual(["render.qr-code", "render.gradient", "render.wave-gradation"]);
    const registered = findStudioFilterGalleryEffect("render.gradient")!;
    expect(registered.costFor?.({})).toBe(effect.cost);
    expect(registered.costFor?.({ blend: "soft-light" })).toBeCloseTo(effect.cost * 1.51, 6);
    expect(registered.costFor?.({ blend: "overlay", shape: "circle", edge: "reverse" })).toBeCloseTo(effect.cost * 1.44 * 1.04 * 1.08, 6);
  });
});
