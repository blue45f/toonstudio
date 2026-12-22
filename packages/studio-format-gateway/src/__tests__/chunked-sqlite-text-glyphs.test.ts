import { describe, expect, it } from "vitest";

import { placeClipTextImage, usesClipTextSkew } from "../chunked-sqlite-text-glyphs";

import type { ClipVectorObject } from "../chunked-sqlite-document-types";
import type { ClipTextGroup, ClipTextLayout } from "../chunked-sqlite-text-types";

const PLAIN_LAYOUT: ClipTextLayout = {
  rotationDegrees: 0,
  skewXDegrees: 0,
  skewYDegrees: 0,
  flipHorizontal: false,
  flipVertical: false,
  rendererVersion: 1000,
  alignmentOffset: false,
  modernLayout: false,
  background: false,
  alignmentMode: 0,
  vertical: false,
};

function group(overrides: Partial<ClipTextGroup> = {}): ClipTextGroup {
  return {
    text: "글",
    textTruncated: false,
    fontSizePt: 12,
    fontName: null,
    fontPostScriptName: null,
    bounds: { left: -40, top: -10, right: 41, bottom: 11 },
    balloonIndex: 0,
    renderedOffscreenId: 77,
    size: { width: 81, height: 21 },
    cornersCentipixels: null,
    records: [],
    layout: PLAIN_LAYOUT,
    format: null,
    imageOrigin: null,
    ...overrides,
  };
}

/** 말풍선 목록 객체. 필요한 칸(말풍선 플래그·외접 사각형)만 채운다. */
function shape(balloonFlags: number | null, left: number, top: number, right: number, bottom: number): ClipVectorObject {
  return { balloonFlags, bounds: { left, top, right, bottom } } as unknown as ClipVectorObject;
}

const BALLOON = 0x130;
const TAIL = 0x111;
const TAIL_LONG = 0x311;

describe("placeClipTextImage: 글자 이미지의 자리(22차 개정, R1·R0)", () => {
  it("말풍선이 없으면 레코드 42의 왼쪽 위 + 레이어 오프셋이다", () => {
    expect(placeClipTextImage(group({ bounds: { left: 100, top: 200, right: 180, bottom: 220 } }), [], 7, -3)).toEqual({ placed: true, x: 107, y: 197, balloonMissing: false });
    // 말풍선 번호가 0이면 목록을 읽지 못했어도 자리를 정한다.
    expect(placeClipTextImage(group({ bounds: { left: 1, top: 2, right: 3, bottom: 4 }, balloonIndex: 0 }), null, 0, 0)).toEqual({ placed: true, x: 1, y: 2, balloonMissing: false });
    expect(placeClipTextImage(group({ bounds: { left: 1, top: 2, right: 3, bottom: 4 }, balloonIndex: null }), null, 0, 0)).toEqual({ placed: true, x: 1, y: 2, balloonMissing: false });
  });

  it("말풍선 번호가 있으면 그 말풍선 외접 사각형의 중심(내림)을 더한다(R0의 저장된 렌더 4개와 픽셀 단위로 같은 규칙)", () => {
    // 중심 ((3295 + 3710) >> 1, (4326 + 4756) >> 1) = (3502, 4541)
    const balloons = [shape(BALLOON, 3295, 4326, 3710, 4756), shape(TAIL, 3582, 4659, 3763, 4733)];
    expect(placeClipTextImage(group({ bounds: { left: -112, top: -35, right: 136, bottom: 30 }, balloonIndex: 1 }), balloons, -133, -51)).toEqual({ placed: true, x: 3257, y: 4455, balloonMissing: false });
    // 음수 중심도 산술 시프트처럼 내림이다: (-5 + 0) >> 1 = -3
    expect(placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 1, bottom: 1 }, balloonIndex: 1 }), [shape(BALLOON, -5, -7, 0, 0)], 0, 0)).toEqual({ placed: true, x: -3, y: -4, balloonMissing: false });
  });

  it("말풍선은 꼬리(플래그 0x1이 있는 객체)를 빼고 목록 순서로 센다", () => {
    // 꼬리인지는 0x1 비트만 본다(30차 개정). 다른 비트가 어떻든 0x1이 있으면 꼬리고 없으면 센다.
    const balloons = [shape(BALLOON, 0, 0, 10, 10), shape(TAIL, 100, 100, 200, 200), shape(TAIL_LONG, 300, 300, 400, 400), shape(0x1, 500, 500, 600, 600), shape(0xfffffffe, 20, 40, 30, 60), shape(null, 50, 50, 51, 51)];
    const at = (number: number) => placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 1, bottom: 1 }, balloonIndex: number }), balloons, 0, 0);
    expect(at(1)).toMatchObject({ x: 5, y: 5 });
    expect(at(2)).toMatchObject({ x: 25, y: 50 });
    // 말풍선 플래그가 없는 객체도 꼬리가 아니므로 센다.
    expect(at(3)).toMatchObject({ x: 50, y: 50 });
  });

  it("번호에 맞는 말풍선이 없으면 CSP처럼 중심 없이 놓고 balloonMissing을 세운다", () => {
    expect(placeClipTextImage(group({ bounds: { left: 9, top: 8, right: 10, bottom: 9 }, balloonIndex: 2 }), [shape(BALLOON, 0, 0, 10, 10), shape(TAIL, 0, 0, 4, 4)], 1, 1)).toEqual({ placed: true, x: 10, y: 9, balloonMissing: true });
    expect(placeClipTextImage(group({ bounds: { left: 9, top: 8, right: 10, bottom: 9 }, balloonIndex: 1 }), [], 0, 0)).toEqual({ placed: true, x: 9, y: 8, balloonMissing: true });
  });

  it("말풍선 목록을 다 읽지 못했으면 번호가 있는 묶음은 놓지 않는다", () => {
    expect(placeClipTextImage(group({ balloonIndex: 1 }), null, 0, 0)).toMatchObject({ placed: false, code: "clip-text-image-unplaced" });
  });

  it("그려 둔 이미지가 없거나 외접 사각형이 없으면 놓지 않는다", () => {
    expect(placeClipTextImage(group({ renderedOffscreenId: 0 }), [], 0, 0)).toMatchObject({ placed: false, code: "clip-text-image-absent" });
    expect(placeClipTextImage(group({ renderedOffscreenId: null }), [], 0, 0)).toMatchObject({ placed: false, code: "clip-text-image-absent" });
    expect(placeClipTextImage(group({ bounds: null }), [], 0, 0)).toMatchObject({ placed: false, code: "clip-text-image-unplaced" });
  });

  /** 레코드 42·63이 10x8이고 정렬 오프셋(레코드 53)이 켜진 묶음을 (0, 0)에 둘 때의 자리(24차 개정). */
  const framed = (layout: Partial<ClipTextLayout>, corners: ClipTextGroup["cornersCentipixels"]) =>
    placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 10, bottom: 8 }, size: { width: 10, height: 8 }, cornersCentipixels: corners, layout: { ...PLAIN_LAYOUT, alignmentOffset: true, ...layout } }), [], 0, 0);
  /** 레코드 64의 네 점(1/100 px): 왼쪽 위·오른쪽 위·오른쪽 아래·왼쪽 아래. */
  const points = (...values: readonly number[]) => [0, 2, 4, 6].map((at) => ({ x: values[at]!, y: values[at + 1]! }));
  /** 가로쓰기 글자 10x4. */
  const HORIZONTAL_10X4 = points(0, 0, 1000, 0, 1000, 400, 0, 400);
  /** 세로쓰기 글자 6x8(기준점이 오른쪽 위). */
  const VERTICAL_6X8 = points(-600, 0, 0, 0, 0, 800, -600, 800);

  it.each([
    [0, 0, 0],
    [1, 0, 2],
    [2, 0, 4],
    [3, 0, 0],
  ])("가로쓰기는 정렬 방식 %i이면 높이 여유(틀 8 − 글자 4)를 (%i, %i)만큼 옮긴다(24차 개정, R1)", (mode, x, y) => {
    expect(framed({ alignmentMode: mode }, HORIZONTAL_10X4)).toEqual({ placed: true, x, y, balloonMissing: false });
  });

  it.each([
    [0, 4, 0],
    [1, 2, 0],
    [2, 0, 0],
    [3, 0, 0],
  ])("세로쓰기는 정렬 방식 %i이면 폭 여유(틀 10 − 글자 6)를 (%i, %i)만큼 옮긴다(24차 개정, R1)", (mode, x, y) => {
    expect(framed({ alignmentMode: mode, vertical: true }, VERTICAL_6X8)).toEqual({ placed: true, x, y, balloonMissing: false });
  });

  it("정렬 오프셋은 칸마다 0.50000001 규칙으로 반올림하고, 글자가 틀보다 크면 음수다", () => {
    expect(framed({ alignmentMode: 1 }, points(0, 0, 1000, 0, 1000, 500, 0, 500))).toMatchObject({ x: 0, y: 2 });
    expect(framed({ alignmentMode: 1 }, points(0, 0, 1000, 0, 1000, 1100, 0, 1100))).toMatchObject({ x: 0, y: -2 });
    expect(framed({ alignmentMode: 2 }, points(0, 0, 1000, 0, 1000, 1100, 0, 1100))).toMatchObject({ x: 0, y: -3 });
  });

  it("레코드 64가 없으면 CSP처럼 글자 꼭짓점을 모두 (0, 0)으로 본다", () => {
    expect(framed({ alignmentMode: 2 }, null)).toMatchObject({ placed: true, x: 0, y: 8 });
    expect(framed({ alignmentMode: 0, vertical: true }, null)).toMatchObject({ placed: true, x: 10, y: 0 });
  });

  it("레코드 53이 1이 아니면 방식이 있어도 정렬 오프셋을 더하지 않는다", () => {
    expect(framed({ alignmentOffset: false, alignmentMode: 2 }, HORIZONTAL_10X4)).toMatchObject({ placed: true, x: 0, y: 0 });
  });

  it("돌린 묶음은 돌린 틀과 돌린 글자 꼭짓점의 변 벡터로 여유를 잰다", () => {
    // 90도: 변환만으로 (1, −1), 높이 여유 4가 돌린 축(−x)으로 가서 (−3, −1)
    expect(framed({ rotationDegrees: 90, alignmentMode: 2 }, points(900, -100, 900, 900, 500, 900, 500, -100))).toMatchObject({ placed: true, x: -3, y: -1 });
    // −12.9도, 방식 1: 변환만으로 (−1, −2), 여유의 절반 (0.45, 1.95)가 (0, 2)로 반올림돼 (−1, 0)
    expect(framed({ rotationDegrees: -12.9, alignmentMode: 1 }, points(-77, 122, 898, -102, 987, 288, 13, 512))).toMatchObject({ placed: true, x: -1, y: 0 });
  });

  /** 레코드 42·63이 10x4인 묶음을 (0, 0)에 둘 때의 자리. */
  const box = (layout: Partial<ClipTextLayout>, size: { readonly width: number; readonly height: number } | null = { width: 10, height: 4 }) =>
    placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 10, bottom: 4 }, size, layout: { ...PLAIN_LAYOUT, ...layout } }), [], 0, 0);

  it.each([
    ["변환 없음", {}, 0, 0],
    ["90도 회전(중심 (5, 2)로 돌린 틀의 왼쪽 위)", { rotationDegrees: 90 }, 3, -3],
    ["−90도 회전", { rotationDegrees: -90 }, 3, -3],
    ["180도 회전", { rotationDegrees: 180 }, 0, 0],
    ["좌우 뒤집기(캐시는 뒤집혀 그려져 있어 자리는 그대로)", { flipHorizontal: true }, 0, 0],
    ["상하 뒤집기", { flipVertical: true }, 0, 0],
    ["가로 기울기 45도(위 변이 왼쪽으로 2)", { skewXDegrees: 45 }, -2, 0],
    ["세로 기울기 45도", { skewYDegrees: 45 }, 0, -5],
  ])("%s → (%i, %i)만큼 옮긴다(23차 개정, R1)", (_label, layout: Partial<ClipTextLayout>, x, y) => {
    expect(box(layout)).toEqual({ placed: true, x, y, balloonMissing: false });
  });

  it("R0의 돌린 묶음과 같은 값: 72x26을 −12.9도 돌리면 (−2, −9), 130x39(캐시 130x42)를 −9.7도 돌리면 (−2, −11)", () => {
    expect(placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 72, bottom: 26 }, size: { width: 72, height: 26 }, layout: { ...PLAIN_LAYOUT, rotationDegrees: 1671 / 10 - 180 } }), [], 0, 0)).toMatchObject({ x: -2, y: -9 });
    expect(placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 130, bottom: 39 }, size: { width: 130, height: 42 }, layout: { ...PLAIN_LAYOUT, rotationDegrees: 1703 / 10 - 180 } }), [], 0, 0)).toMatchObject({ x: -2, y: -11 });
    // 회전 −0.3도와 가로 기울기 −27.3도: 틀 758x249, 캐시 758x273
    expect(placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 758, bottom: 249 }, size: { width: 758, height: 273 }, layout: { ...PLAIN_LAYOUT, rotationDegrees: 1797 / 10 - 180, skewXDegrees: 627 / 10 - 90 } }), [], 0, 0)).toMatchObject({ x: -76, y: -2 });
  });

  it("레코드 63이 없으면 캐시 외접을 비어 있는 것으로 보고 모서리만 옮긴다", () => {
    expect(box({ rotationDegrees: 90 }, null)).toMatchObject({ placed: true, x: 7, y: -3 });
  });

  it("캐시 외접이 비면(높이 0) CSP처럼 외접의 왼쪽 위를 0으로 본다", () => {
    expect(box({ flipHorizontal: true }, { width: 10, height: 0 })).toMatchObject({ placed: true, x: 10, y: 0 });
  });

  it("뒤집기는 틀 중심으로 뒤집어 캐시가 틀보다 크면 그 차이만큼 옮긴다", () => {
    expect(box({ flipHorizontal: true }, { width: 12, height: 4 })).toMatchObject({ placed: true, x: -2, y: 0 });
    expect(box({ flipVertical: true }, { width: 10, height: 6 })).toMatchObject({ placed: true, x: 0, y: -2 });
    expect(box({ flipHorizontal: true, rotationDegrees: 90 }, { width: 12, height: 4 })).toMatchObject({ placed: true, x: 2, y: -5 });
  });

  it("CSP처럼 기울인 뒤 돌린다", () => {
    expect(box({ rotationDegrees: 90, skewXDegrees: 45 })).toMatchObject({ placed: true, x: 3, y: -5 });
  });

  it("판이 1002보다 크고 레코드 66이 1이면 CSP처럼 기울기와 정렬 오프셋을 보지 않는다", () => {
    const modern = { ...PLAIN_LAYOUT, rendererVersion: 1003, modernLayout: true };
    expect([modern, { ...modern, rendererVersion: 1002 }, { ...modern, rendererVersion: null }, { ...modern, modernLayout: false }].map(usesClipTextSkew)).toEqual([false, true, true, true]);
    expect(box({ ...modern, skewXDegrees: 45, skewYDegrees: 45, alignmentOffset: true })).toMatchObject({ placed: true, x: 0, y: 0 });
    expect(box({ ...modern, rendererVersion: 1002, skewXDegrees: 45 })).toMatchObject({ placed: true, x: -2, y: 0 });
    expect(box({ ...modern, modernLayout: false, skewYDegrees: 45 })).toMatchObject({ placed: true, x: 0, y: -5 });
    // 회전은 판과 상관없이 쓴다.
    expect(box({ ...modern, rotationDegrees: 90 })).toMatchObject({ placed: true, x: 3, y: -3 });
    expect(framed({ rendererVersion: 1003, modernLayout: true, alignmentMode: 2 }, HORIZONTAL_10X4)).toMatchObject({ placed: true, x: 0, y: 0 });
    expect(framed({ rendererVersion: 1003, alignmentMode: 2 }, HORIZONTAL_10X4)).toMatchObject({ placed: true, x: 0, y: 4 });
    // 배경은 자리를 바꾸지 않는다(배경은 그리지 않는다).
    expect(placeClipTextImage(group({ layout: { ...PLAIN_LAYOUT, background: true } }), [], 0, 0)).toMatchObject({ placed: true });
    // 서식이 없으면(layout null) 변환이 없는 것으로 본다.
    expect(placeClipTextImage(group({ layout: null }), [], 0, 0)).toMatchObject({ placed: true });
  });

  it("자리가 32비트 좌표 범위를 벗어나면 놓지 않는다", () => {
    expect(placeClipTextImage(group({ bounds: { left: 2 ** 31 - 1, top: 0, right: 2 ** 31 - 1, bottom: 1 } }), [], 1, 0)).toMatchObject({ placed: false, code: "clip-text-image-unplaced" });
    expect(placeClipTextImage(group({ bounds: { left: 2 ** 31 - 2, top: 0, right: 2 ** 31 - 1, bottom: 1 } }), [], 1, 0)).toMatchObject({ placed: true, x: 2 ** 31 - 1 });
  });
});
