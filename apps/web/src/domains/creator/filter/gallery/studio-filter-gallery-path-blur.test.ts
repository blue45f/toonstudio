/**
 * 필터 갤러리 · 경로 흐림(blur.path) 시험: 고른 벡터는 움직임 흐림과 같고, 길이·속도 0 은 그대로, 조절점 사이 길이 보간, 선분 기준
 * 방향, 앞으로·뒤로 꼬리, 투명 픽셀의 숨은 RGB, 미리보기 배율, 핀 쌍·등록 위치·작업량.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_PATH_BLUR_EFFECTS } from "./studio-filter-gallery-path-blur";
import { findStudioFilterGalleryEffect, STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_PATH_BLUR_EFFECTS[0]!;
const WIDTH = 64, HEIGHT = 48;

function paint(rgba: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) data.set(rgba(x, y), (y * WIDTH + x) * 4);
  return { width: WIDTH, height: HEIGHT, data };
}

function run(source: StudioFilterGalleryImage, params: StudioFilterGalleryParams, scale = 1): Uint8ClampedArray {
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, params, { seed: 1, scale });
  return image.data;
}

const at = (data: Uint8ClampedArray, x: number, y: number, channel = 0): number => data[(y * WIDTH + x) * 4 + channel]!;

/** 불투명 사진형: 기울기·체크 무늬·밝은 점. */
const PHOTO = paint((x, y) => {
  const check = ((x >> 2) + (y >> 2)) % 2 === 0 ? 40 : 0;
  return [(x * 4 + check) & 255, (y * 5 + check) & 255, (x * y + 90) & 255, 255];
});
/** 세로 줄무늬: 열마다 검정·흰색이 번갈아 온다. */
const STRIPES = paint((x) => (x % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));

describe("blur.path", () => {
  it("두 조절점의 방향·길이가 같으면 같은 거리의 움직임 흐림(양쪽·고르게)과 같다", () => {
    const motion = findStudioFilterGalleryEffect("blur.motion")!;
    const expected = { ...PHOTO, data: PHOTO.data.slice() };
    motion.apply(expected, { distance: 20, angle: 0, direction: "both", mode: "box" }, { seed: 1, scale: 1 });
    const actual = run(PHOTO, { startLength: 20, endLength: 20 });
    let worst = 0;
    for (let index = 0; index < actual.length; index += 1) worst = Math.max(worst, Math.abs(actual[index]! - expected.data[index]!));
    expect(worst).toBeLessThanOrEqual(1);
  });

  it("길이·전체 속도가 0 이면 그림을 그대로 둔다", () => {
    expect(Array.from(run(PHOTO, { speed: 0 }))).toEqual(Array.from(PHOTO.data));
    expect(Array.from(run(PHOTO, { startLength: 0, endLength: 0 }))).toEqual(Array.from(PHOTO.data));
  });

  it("길이는 선분 위 위치를 따라 시작 조절점에서 끝 조절점까지 이어진다", () => {
    const data = run(STRIPES, { pin1X: 10, pin2X: 90, startLength: 0, endLength: 30 });
    // 시작점(6.4px) 왼쪽은 선분 밖이라 t = 0 이고 벡터가 0 이어서 줄무늬가 그대로다.
    for (let x = 0; x <= 5; x += 1) expect(at(data, x, 20)).toBe(at(STRIPES.data, x, 20));
    // 시작점 바로 뒤(t ≈ 0.05, 약 1.5px)는 덜 흐려 줄무늬가 남고, 끝 쪽(t ≈ 0.74, 약 22px)은 줄무늬를 평균해 회색이다.
    const near = Math.abs(at(data, 8, 20) - at(data, 9, 20));
    expect(near).toBeGreaterThan(30);
    expect(near).toBeLessThan(200);
    expect(Math.abs(at(data, 44, 20) - at(data, 45, 20))).toBeLessThan(24);
    expect(Math.abs(at(data, 44, 20) - 128)).toBeLessThan(16);
  });

  it("방향은 선분 방향을 0° 로 둔 각도다", () => {
    const vertical = { pin1X: 50, pin1Y: 0, pin2X: 50, pin2Y: 100, startLength: 20, endLength: 20 };
    // 세로 선분의 0° 는 세로로 흐려 세로 줄무늬가 그대로이고, 90° 는 가로로 흐려 회색이 된다.
    expect(Array.from(run(STRIPES, vertical))).toEqual(Array.from(STRIPES.data));
    const across = run(STRIPES, { ...vertical, startAngle: 90, endAngle: 90 });
    expect(Math.abs(at(across, 31, 24) - at(across, 32, 24))).toBeLessThan(24);
    // 가로 선분(기본값)에서 90° 는 세로로 흐린다.
    expect(Array.from(run(STRIPES, { startLength: 20, endLength: 20, startAngle: 90, endAngle: 90 }))).toEqual(Array.from(STRIPES.data));
  });

  it("앞으로는 밝은 점이 화살표 쪽으로, 뒤로는 반대쪽으로 꼬리를 끌고, 양쪽은 대칭이다", () => {
    const dot = paint((x, y) => (x === 32 && y === 24 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const params = { startLength: 10, endLength: 10 };
    const forward = run(dot, { ...params, direction: "forward" });
    expect(at(forward, 36, 24)).toBeGreaterThan(0);
    expect(at(forward, 28, 24)).toBe(0);
    const backward = run(dot, { ...params, direction: "backward" });
    expect(at(backward, 28, 24)).toBeGreaterThan(0);
    expect(at(backward, 36, 24)).toBe(0);
    const both = run(dot, params);
    expect(at(both, 29, 24)).toBe(at(both, 35, 24));
    expect(at(both, 29, 24)).toBeGreaterThan(0);
  });

  it("투명 픽셀의 숨은 RGB 는 섞이지 않고 알파만 번진다", () => {
    const half = paint((x) => (x < 32 ? [255, 0, 0, 255] : [0, 255, 0, 0]));
    const data = run(half, { startLength: 16, endLength: 16 });
    let partial = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3]! === 0) continue;
      expect(data[index + 1]).toBe(0);
      if (data[index + 3]! < 255) partial += 1;
    }
    expect(partial).toBeGreaterThan(0);
    expect(at(data, 63, 10, 3)).toBe(0);
  });

  it("미리보기 배율은 길이에 곱해져 같은 비율의 전체 속도와 같다", () => {
    expect(Array.from(run(PHOTO, {}, 0.5))).toEqual(Array.from(run(PHOTO, { speed: 50 })));
  });

  it("시작점·끝점은 미리보기에서 끌 수 있는 핀 쌍이고, 등록부에서 필드 흐림 뒤·움직임 흐림 앞에 있다", () => {
    expect(studioFilterGalleryPickPairs(effect, {}).map((pair) => [pair.x.key, pair.y.key])).toEqual([
      ["pin1X", "pin1Y"], ["pin2X", "pin2Y"],
    ]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id);
    expect(ids.indexOf("blur.path")).toBe(ids.indexOf("blur.field") + 1);
    expect(ids.indexOf("blur.motion")).toBe(ids.indexOf("blur.path") + 1);
  });

  it("작업량은 가장 긴 벡터의 표본 수를 따르고 가장 긴 설정도 작업량 한도 안이다", () => {
    const registered = findStudioFilterGalleryEffect("blur.path")!;
    expect(registered.costFor?.({})).toBe(effect.cost);
    expect(registered.costFor?.({ speed: 0 })).toBe(0.1);
    expect(registered.costFor?.({ startLength: 5, endLength: 5 })).toBeLessThan(effect.cost);
    const longest = registered.costFor?.({ startLength: 200, endLength: 200, speed: 200 }) ?? Number.POSITIVE_INFINITY;
    expect(longest).toBeGreaterThan(effect.cost);
    expect(longest).toBeLessThanOrEqual(24);
  });
});
