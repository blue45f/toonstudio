import { describe, expect, it } from "vitest";

import { placeClipTextImage } from "../chunked-sqlite-text-glyphs";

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
    imageOrigin: null,
    ...overrides,
  };
}

/** 말풍선 목록 객체. 필요한 칸(도형 종류·외접 사각형)만 채운다. */
function shape(shapeType: number | null, left: number, top: number, right: number, bottom: number): ClipVectorObject {
  return { shapeType, bounds: { left, top, right, bottom } } as unknown as ClipVectorObject;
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

  it("말풍선은 꼬리(0x111·0x311)를 빼고 목록 순서로 센다", () => {
    const balloons = [shape(BALLOON, 0, 0, 10, 10), shape(TAIL, 100, 100, 200, 200), shape(TAIL_LONG, 300, 300, 400, 400), shape(BALLOON, 20, 40, 30, 60), shape(null, 50, 50, 51, 51)];
    const at = (number: number) => placeClipTextImage(group({ bounds: { left: 0, top: 0, right: 1, bottom: 1 }, balloonIndex: number }), balloons, 0, 0);
    expect(at(1)).toMatchObject({ x: 5, y: 5 });
    expect(at(2)).toMatchObject({ x: 25, y: 50 });
    // 도형 종류가 없는 객체도 꼬리가 아니므로 센다(CSP의 기본 IsTailObject는 거짓이다).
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

  it.each([
    ["회전", { rotationDegrees: -12.9 }],
    ["가로 기울기", { skewXDegrees: -27.3 }],
    ["세로 기울기", { skewYDegrees: 1 }],
    ["좌우 뒤집기", { flipHorizontal: true }],
    ["상하 뒤집기", { flipVertical: true }],
    ["정렬 오프셋", { alignmentOffset: true }],
    ["새 판이어도 회전", { rendererVersion: 1003, modernLayout: true, rotationDegrees: 90 }],
  ])("%s이 있으면 놓지 않는다", (_label, layout: Partial<ClipTextLayout>) => {
    expect(placeClipTextImage(group({ layout: { ...PLAIN_LAYOUT, ...layout } }), [], 0, 0)).toMatchObject({ placed: false, code: "clip-text-image-transformed" });
  });

  it("판이 1002보다 크고 레코드 66이 1이면 CSP처럼 기울기와 정렬 오프셋을 보지 않는다", () => {
    const modern = { ...PLAIN_LAYOUT, rendererVersion: 1003, modernLayout: true };
    expect(placeClipTextImage(group({ layout: { ...modern, skewXDegrees: 10, skewYDegrees: -5, alignmentOffset: true } }), [], 0, 0)).toMatchObject({ placed: true });
    expect(placeClipTextImage(group({ layout: { ...modern, rendererVersion: 1002, skewXDegrees: 10 } }), [], 0, 0)).toMatchObject({ placed: false });
    expect(placeClipTextImage(group({ layout: { ...modern, rendererVersion: 1002, skewYDegrees: 10 } }), [], 0, 0)).toMatchObject({ placed: false });
    expect(placeClipTextImage(group({ layout: { ...modern, modernLayout: false, alignmentOffset: true } }), [], 0, 0)).toMatchObject({ placed: false });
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
