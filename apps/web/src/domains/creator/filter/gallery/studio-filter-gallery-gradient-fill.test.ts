/**
 * 필터 갤러리 · 그라데이션 칠하기(render.gradient) 시험: 직선·원·타원 위치, 바깥 처리 넷, 마디 불투명도, 중간 마디, 투명 픽셀
 * 보존, 미리보기 끌기용 핀 쌍, 등록 위치와 실측 작업량.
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
const pixel = (data: Uint8ClampedArray, index: number): number[] => Array.from(data.slice(index * 4, index * 4 + 4));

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

  it("타원은 끈 방향이 긴 축이고 비율이 짧은 축이며, 비율 100% 는 원과 같다", () => {
    const pins = { pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 50 };
    const circle = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "circle" });
    const round = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "ellipse", aspect: 100 });
    expect(Array.from(round)).toEqual(Array.from(circle));
    const narrow = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "ellipse", aspect: 50 });
    const at = (data: Uint8ClampedArray, x: number, y: number) => data[(y * 11 + x) * 4]!;
    // 반지름 5.5 px: 끈 방향(가로)으로 3 px 은 원과 같고, 수직으로 3 px 은 짧은 축(2.75 px) 밖이라 끝 색이다.
    expect(at(narrow, 8, 5)).toBe(at(circle, 8, 5));
    expect(at(circle, 5, 2)).toBe(Math.round((255 * 3) / 5.5));
    expect(at(narrow, 5, 2)).toBe(255);
  });

  it("타원의 긴 축은 끈 방향을 따라 돈다", () => {
    const data = run(solid(11, 11, [0, 0, 0, 255]), { shape: "ellipse", aspect: 50, pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 100 });
    const at = (x: number, y: number) => data[(y * 11 + x) * 4]!;
    // 대각선 끈: (7, 7)은 긴 축 위 4/11, (7, 3)·(3, 7)은 짧은 축 위 8/11 이다(시작점에서 거리는 셋 다 같다).
    expect(at(7, 7)).toBe(Math.round((255 * 4) / 11));
    expect(at(7, 3)).toBe(Math.round((255 * 8) / 11));
    expect(at(3, 7)).toBe(at(7, 3));
  });

  it("중간 마디를 켜면 시작→중간→끝 세 색을 잇고, 끄면 중간 값은 쓰지 않는다", () => {
    // 10 px 폭에서 15% → 75% 는 1.5 → 7.5 px 이라 픽셀 i 의 t 는 (i − 1) / 6 이다.
    const pins = { pin1X: 15, pin2X: 75 };
    const data = run(solid(10, 1, [0, 0, 0, 255]), { ...pins, middle: true, color3: "#ff0000" });
    expect(pixel(data, 1)).toEqual([0, 0, 0, 255]);
    expect(pixel(data, 2)).toEqual([85, 0, 0, 255]);
    expect(pixel(data, 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(data, 6)).toEqual([255, 170, 170, 255]);
    expect(pixel(data, 7)).toEqual([255, 255, 255, 255]);
    const off = run(solid(10, 1, [0, 0, 0, 255]), { ...pins, middle: false, color3: "#ff0000", opacity3: 0 });
    expect(Array.from(off)).toEqual(Array.from(run(solid(10, 1, [0, 0, 0, 255]), pins)));
  });

  it("중간 위치를 옮기면 마디가 따라가고, 중간 불투명도 0 이면 그 자리는 원본이다", () => {
    // 10 px 폭에서 0% → 100% 면 픽셀 i 의 t 는 (i + 0.5) / 10 이다.
    const params = { pin1X: 0, pin2X: 100, middle: true, color3: "#ff0000" };
    expect(pixel(run(solid(10, 1, [0, 0, 0, 255]), { ...params, middlePosition: 25 }), 2)).toEqual([255, 0, 0, 255]);
    expect(pixel(run(solid(10, 1, [0, 0, 0, 255]), { ...params, middlePosition: 75 }), 7)).toEqual([255, 0, 0, 255]);
    const hidden = run(solid(10, 1, [10, 20, 30, 255]), { ...params, middlePosition: 25, opacity3: 0 });
    expect(pixel(hidden, 2)).toEqual([10, 20, 30, 255]);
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

  it("등록부의 렌더 분류에서 QR 코드·표 뒤·파형 그라데이션 앞에 있고, 무거운 합성은 실측 배율을 낸다", () => {
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    const index = render.indexOf("render.gradient");
    expect(render.slice(index - 2, index + 2)).toEqual(["render.qr-code", "render.table", "render.gradient", "render.wave-gradation"]);
    const registered = findStudioFilterGalleryEffect("render.gradient")!;
    expect(registered.costFor?.({})).toBe(effect.cost);
    expect(registered.costFor?.({ blend: "soft-light" })).toBeCloseTo(effect.cost * 1.51, 6);
    expect(registered.costFor?.({ blend: "overlay", shape: "circle", edge: "reverse" })).toBeCloseTo(effect.cost * 1.44 * 1.04 * 1.08, 6);
    expect(registered.costFor?.({ shape: "ellipse", middle: true })).toBeCloseTo(effect.cost * 1.04 * 1.05, 6);
  });
});
