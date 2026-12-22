import { describe, expect, it } from "vitest";

import { createClipFillPainter, type ClipFillPainter } from "../chunked-sqlite-gradient-paint";

import type { ClipGradientStop, ClipLayerGradient } from "../chunked-sqlite-document-types";

type Rgba = readonly [number, number, number, number?];
type Shape = NonNullable<ClipLayerGradient["shape"]>;

const BLACK: Rgba = [0, 0, 0];
const WHITE: Rgba = [255, 255, 255];
const NOWHERE = { x: 0, y: 0 };
/** 곧은 곡선. 이 곡선을 저장한 스톱에서는 자리의 비율이 그대로 섞는 비율이 된다. */
const STRAIGHT = [{ x: 0, y: 0 }, { x: 1, y: 1 }] as const;

const stop = (position: number, [r, g, b, a = 255]: Rgba, curve: ClipGradientStop["curve"] = [], flags = curve.length > 0 ? 0x10 : 0): ClipGradientStop =>
  ({ color: { r, g, b, a }, flags, position, positionRaw: position * 32_768, curve });
const shape = (partial: Partial<Shape> = {}): Shape => ({
  kind: "linear", code: 0, repeat: "clamp", repeatCode: 0, antiAlias: true, ellipseWidth: 100, ellipseHeight: 100, rotation: 0, start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, ...partial,
});
const gradient = (stops: ClipLayerGradient["stops"], partial: Partial<ClipLayerGradient> = {}): ClipLayerGradient =>
  ({ version: 2, stops, blendMethod: 0, luminanceCorrection: 3, shape: shape(), solidFill: null, dither: true, ...partial });

/** 그라데이션에서 `position`(0~1)의 색. */
const colorAt = ({ colors }: ClipFillPainter, position: number): readonly number[] => {
  const index = Math.round(position * (colors.length / 4 - 1)) * 4;
  return [...colors.subarray(index, index + 4)];
};
/** 화소의 가운데에 놓이는 자리(0~1). 칠하지 않으면 null이다. */
const positionAt = ({ colors, indexAt }: ClipFillPainter, column: number, row = 0): number | null => {
  const index = indexAt(column + 0.5, row + 0.5);
  return index < 0 ? null : index / (colors.length / 4 - 1);
};
const mix = (first: Rgba, second: Rgba, position: number, blendMethod: number, luminanceCorrection = 3): readonly number[] =>
  colorAt(createClipFillPainter(gradient([stop(0, first), stop(1, second)], { blendMethod, luminanceCorrection }), NOWHERE), position);

describe("createClipFillPainter: 색", () => {
  it("스톱 사이는 기본 S자 곡선으로 섞고, 저장된 곡선은 0x10이 켜진 스톱에서만 쓴다", () => {
    expect([0.25, 0.5, 0.75].map((position) => mix(BLACK, WHITE, position, 0)[0])).toEqual([45, 128, 210]);
    const shaded = (flags: number) => colorAt(createClipFillPainter(gradient([stop(0, BLACK, STRAIGHT, flags), stop(1, WHITE)]), NOWHERE), 0.25)[0];
    expect(shaded(0x10)).toBe(64);
    expect(shaded(0x1)).toBe(45);
    expect(colorAt(createClipFillPainter(gradient([stop(0, BLACK, [], 0x10), stop(1, WHITE)]), NOWHERE), 0.25)[0]).toBe(64);
  });

  it("곡선은 구간을 시작하는 스톱의 것이다", () => {
    const painter = createClipFillPainter(gradient([stop(0, BLACK, STRAIGHT), stop(0.5, WHITE), stop(1, BLACK, STRAIGHT)]), NOWHERE);
    expect(colorAt(painter, 0.125)[0]).toBe(64);
    expect(colorAt(painter, 0.625)[0]).toBe(210);
  });

  it("첫 스톱 앞과 마지막 스톱 뒤는 그 스톱의 색이고, 스톱이 하나면 전체가 그 색이다", () => {
    const painter = createClipFillPainter(gradient([stop(0.25, [10, 20, 30]), stop(0.75, [40, 50, 60])]), NOWHERE);
    expect([0, 0.2, 0.8, 1].map((position) => colorAt(painter, position))).toEqual([[10, 20, 30, 255], [10, 20, 30, 255], [40, 50, 60, 255], [40, 50, 60, 255]]);
    expect(colorAt(createClipFillPainter(gradient([stop(0.5, [1, 2, 3, 4])]), NOWHERE), 0)).toEqual([1, 2, 3, 4]);
    expect(colorAt(createClipFillPainter(gradient([]), NOWHERE), 0.5)).toEqual([0, 0, 0, 0]);
  });

  it("같은 자리의 두 스톱에서는 색이 끊어진다", () => {
    const painter = createClipFillPainter(gradient([stop(0, BLACK), stop(0.5, BLACK), stop(0.5, WHITE), stop(1, WHITE)]), NOWHERE);
    expect([0.49, 0.51].map((position) => colorAt(painter, position)[0])).toEqual([0, 255]);
  });

  it("투명한 스톱의 색은 쓰지 않고 불투명도만 섞는다", () => {
    const fade = createClipFillPainter(gradient([stop(0, [200, 10, 0], STRAIGHT), stop(0.5, [0, 0, 255, 0], STRAIGHT), stop(1, [0, 90, 0, 128])]), NOWHERE);
    expect(colorAt(fade, 0.25)).toEqual([200, 10, 0, 127]);
    expect(colorAt(fade, 0.75)).toEqual([0, 90, 0, 64]);
    expect(colorAt(createClipFillPainter(gradient([stop(0, [9, 9, 9, 0]), stop(1, [5, 5, 5, 0])]), NOWHERE), 0.5)[3]).toBe(0);
    const half = createClipFillPainter(gradient([stop(0, [100, 0, 0, 100], STRAIGHT), stop(1, [200, 0, 0, 200])]), NOWHERE);
    expect(colorAt(half, 0.5)).toEqual([150, 0, 0, 150]);
  });

  it("혼색 방법 2는 Oklab, 3은 선형 빛에서 섞는다", () => {
    // Oklab의 밝기 절반은 선형 빛 0.125, 선형 빛의 절반은 0.5다.
    expect(mix(BLACK, WHITE, 0.5, 2)).toEqual([99, 99, 99, 255]);
    expect(mix(BLACK, WHITE, 0.5, 3)).toEqual([188, 188, 188, 255]);
    // 널리 알려진 Oklab 혼합의 예: 빨강과 파랑의 가운데.
    expect(mix([255, 0, 0], [0, 0, 255], 0.5, 2)).toEqual([140, 83, 162, 255]);
  });

  it.each([[0, 13], [1, 27], [2, 41], [3, 55]])("지각적 혼색의 밝기 보정 %i는 검정에서 흰색으로 가는 가운데가 %i쯤이다(S1 V6b의 측정값)", (correction, measured) => {
    const [r, g, b] = mix(BLACK, WHITE, 0.496, 1, correction);
    expect(Math.abs(r! - measured)).toBeLessThanOrEqual(1);
    expect([g, b]).toEqual([r, r]);
  });

  it("지각적 혼색의 밝기 보정 4는 선형 빛을 최대 80nit의 PQ 곡선으로 편 값의 가운데다", () => {
    const pq = (light: number): number => {
      const lifted = (light * 0.008) ** 0.1593017578125;
      return ((0.8359375 + 18.875 * lifted) / (1 + 18.6875 * lifted)) ** 78.84375;
    };
    const middle = (pq(0) + pq(1)) / 2;
    let [low, high] = [0, 1];
    for (let step = 0; step < 60; step += 1) {
      const half = (low + high) / 2;
      if (pq(half) < middle) low = half;
      else high = half;
    }
    expect(mix(BLACK, WHITE, 0.5, 1, 4)[0]).toBe(Math.round(255 * (1.055 * low ** (1 / 2.4) - 0.055)));
  });

  it("지각적 혼색은 차례를 뒤집어도 같은 색을 내고, 빨강과 파랑의 가운데는 양 끝보다 어둡다", () => {
    const forward = mix([255, 0, 0], [0, 0, 255], 0.25, 1);
    const backward = mix([0, 0, 255], [255, 0, 0], 0.75, 1);
    forward.forEach((value, channel) => expect(Math.abs(value - backward[channel]!)).toBeLessThanOrEqual(1));
    const luminance = ([r, g, b]: readonly number[]): number => 0.2126 * (r! / 255) ** 2.2 + 0.7152 * (g! / 255) ** 2.2 + 0.0722 * (b! / 255) ** 2.2;
    expect(luminance(mix([255, 0, 0], [0, 0, 255], 0.5, 1, 0))).toBeLessThan(luminance([0, 0, 255]));
  });

  it.each([0, 1, 2, 3])("혼색 방법 %i에서 같은 색끼리 섞으면 그 색이다", (method) => {
    for (const color of [[0, 0, 0], [255, 255, 255], [10, 200, 30], [255, 0, 128], [7, 7, 7]] as const) {
      expect(mix(color, color, 0.3, method)).toEqual([...color, 255]);
    }
  });

  it("설정에 GradationData가 없으면 검정에서 흰색으로 지각적 혼색을 하고, GradationSetting이 없으면 위에서 아래로 100px이다", () => {
    const painter = createClipFillPainter(gradient(null, { blendMethod: null, luminanceCorrection: null, shape: null }), NOWHERE);
    expect(colorAt(painter, 0.5)).toEqual(mix(BLACK, WHITE, 0.5, 1, 3));
    expect(painter.line).toEqual({ start: { x: 0.5, y: 0.5 }, end: { x: 0.5, y: 100.5 } });
  });

  it("단색 채움은 스톱과 모양을 보지 않고 전체를 한 색으로 칠한다", () => {
    const painter = createClipFillPainter(gradient([stop(0, BLACK)], { solidFill: { r: 1, g: 2, b: 3 } }), NOWHERE);
    expect(painter).toMatchObject({ colors: Uint8Array.of(1, 2, 3, 255), detail: Number.POSITIVE_INFINITY, line: null });
    expect(painter.indexAt(-1e6, 1e6)).toBe(0);
  });
});

describe("createClipFillPainter: 자리", () => {
  const TWO = [stop(0, BLACK), stop(1, WHITE)];
  const painterOf = (partial: Partial<Shape>, offset = NOWHERE): ClipFillPainter => createClipFillPainter(gradient(TWO, { shape: shape(partial) }), offset);

  it("직선은 시작점에서 끝점으로 가는 방향의 거리이고, 화소의 정수 좌표에서 잰다", () => {
    const painter = painterOf({ start: { x: 10, y: 20 }, end: { x: 110, y: 20 } }, { x: 5, y: -20 });
    expect(positionAt(painter, 15)).toBe(0);
    expect(positionAt(painter, 40)).toBeCloseTo(0.25, 3);
    expect(positionAt(painter, 40, 500)).toBeCloseTo(0.25, 3);
    expect(positionAt(painter, 115)).toBe(1);
    expect(painter.line).toEqual({ start: { x: 15.5, y: 0.5 }, end: { x: 115.5, y: 0.5 } });
    const slanted = painterOf({ end: { x: 30, y: 40 } });
    expect(positionAt(slanted, 40, -30)).toBe(0);
    expect(positionAt(slanted, 15, 20)).toBeCloseTo(0.5, 3);
  });

  it("시작점과 끝점이 같으면 한 줄 아래가 끝이고, 1px보다 짧은 직선은 그만큼 늘어난다", () => {
    const point = painterOf({ start: { x: 5, y: 5 }, end: { x: 5, y: 5 } });
    expect([4, 5, 6].map((row) => positionAt(point, 900, row))).toEqual([0, 0, 1]);
    expect(point.line).toEqual({ start: { x: 5.5, y: 5.5 }, end: { x: 5.5, y: 6.5 } });
    // 길이의 제곱으로 나누는 값이 1보다 작아지지 않으므로, 0.5px짜리는 2px에 걸쳐 끝난다.
    const short = painterOf({ end: { x: 0.5, y: 0 } });
    expect(positionAt(short, 1)).toBeCloseTo(0.5, 3);
    expect(short.line?.end).toEqual({ x: 2.5, y: 0.5 });
  });

  it("원은 폭의 절반이 반지름이고 높이와 회전을 보지 않는다", () => {
    const circle = painterOf({ kind: "circle", start: { x: 50, y: 50 }, ellipseWidth: 80, ellipseHeight: 10, rotation: 30 });
    expect(positionAt(circle, 50, 50)).toBe(0);
    for (const [column, row] of [[70, 50], [50, 70], [30, 50]] as const) expect(positionAt(circle, column, row)).toBeCloseTo(0.5, 3);
    expect(positionAt(circle, 90, 90)).toBe(1);
    expect(circle.line).toBeNull();
  });

  it("타원은 폭과 높이의 절반이 반지름이고 시계 방향으로 돈다. 반지름은 1px 이상이다", () => {
    const turned = painterOf({ kind: "ellipse", ellipseWidth: 80, ellipseHeight: 40, rotation: 90 });
    expect(positionAt(turned, 0, 20)).toBeCloseTo(0.5, 3);
    expect(positionAt(turned, 10, 0)).toBeCloseTo(0.5, 3);
    const slanted = painterOf({ kind: "ellipse", ellipseWidth: 80, ellipseHeight: 40, rotation: 45 });
    expect(positionAt(slanted, 14, 14)).toBeCloseTo((14 * Math.SQRT2) / 40, 3);
    expect(positionAt(slanted, -7, 7)).toBeCloseTo((7 * Math.SQRT2) / 20, 3);
    expect(positionAt(painterOf({ kind: "ellipse", ellipseWidth: 0, ellipseHeight: 0 }), 1)).toBe(1);
  });

  it.each([
    ["clamp", [0, 0.25, 1, 1, 1]],
    ["repeat", [0.75, 0.25, 0.25, 0.5, 0.25]],
    ["mirror", [0.25, 0.25, 0.75, 0.5, 0.25]],
    ["none", [null, 0.25, null, null, null]],
  ] as const)("끝 밖을 칠하는 법 %s", (repeat, expected) => {
    const painter = painterOf({ repeat, repeatCode: 9 });
    [-25, 25, 125, 150, 225].forEach((column, index) => {
      const wanted = expected[index]!;
      if (wanted === null) expect(positionAt(painter, column)).toBeNull();
      else expect(positionAt(painter, column)).toBeCloseTo(wanted, 3);
    });
    expect(painter.line === null).toBe(repeat !== "clamp");
  });
});

describe("createClipFillPainter: 가장 촘촘한 곳", () => {
  const detailOf = (stops: readonly ClipGradientStop[], partial: Partial<Shape> = {}): number => createClipFillPainter(gradient(stops, { shape: shape(partial) }), NOWHERE).detail;

  it("가장 짧은 구간의 길이를 곡선의 기울기로 나눈다", () => {
    expect(detailOf([stop(0, BLACK, STRAIGHT), stop(1, WHITE)])).toBeCloseTo(100, 6);
    expect(detailOf([stop(0, BLACK, STRAIGHT), stop(0.75, WHITE, STRAIGHT), stop(1, BLACK)])).toBeCloseTo(25, 6);
    // 기본 S자 곡선은 가운데에서 1.6배 가파르다. 기울기는 곡선을 32칸으로 나눠 잰다.
    const curved = detailOf([stop(0, BLACK), stop(1, WHITE)]);
    expect(curved).toBeGreaterThanOrEqual(100 / 1.6);
    expect(curved).toBeLessThan(65);
    expect(detailOf([stop(0, BLACK, STRAIGHT), stop(1, WHITE)], { kind: "circle", ellipseWidth: 60 })).toBeCloseTo(30, 6);
    expect(detailOf([stop(0, BLACK, STRAIGHT), stop(1, WHITE)], { kind: "ellipse", ellipseWidth: 60, ellipseHeight: 20 })).toBeCloseTo(10, 6);
  });

  it("색이 끊어지는 곳이 있으면 0이고, 색이 하나뿐이면 무한대다", () => {
    expect(detailOf([stop(0.5, BLACK), stop(0.5, WHITE)])).toBe(0);
    expect(detailOf([stop(0, BLACK), stop(1, WHITE)], { repeat: "repeat" })).toBe(0);
    expect(detailOf([stop(0, BLACK), stop(1, WHITE)], { repeat: "none" })).toBe(0);
    expect(detailOf([stop(0, BLACK), stop(1, WHITE)], { repeat: "mirror" })).toBeGreaterThan(0);
    expect(detailOf([stop(0, BLACK, STRAIGHT), stop(0.5, WHITE, STRAIGHT), stop(1, BLACK)], { repeat: "repeat" })).toBeCloseTo(50, 6);
    expect(detailOf([stop(0, [5, 6, 7]), stop(1, [5, 6, 7])])).toBe(Number.POSITIVE_INFINITY);
    expect(detailOf([stop(0, [5, 6, 7, 0]), stop(1, [9, 9, 9, 0])])).toBe(Number.POSITIVE_INFINITY);
    expect(detailOf([stop(0, [5, 6, 7]), stop(1, [5, 6, 7, 254])])).toBeLessThan(100);
    expect(detailOf([])).toBe(Number.POSITIVE_INFINITY);
  });
});
