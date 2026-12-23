import { describe, expect, it } from "vitest";
import type { ClipInk } from "./clip-ink";
import { createClipInkCutter, type ClipCoveredInk } from "./clip-ink-cover";
import { paintClipInk, type ClipPlane } from "./clip-plane";

const WIDTH = 200;
const HEIGHT = 120;
const grid = { step: 1, width: WIDTH, height: HEIGHT, density: 1 };
const planeOf = (value: (x: number, y: number) => number): ClipPlane => Uint8Array.from({ length: WIDTH * HEIGHT }, (_cell, index) => value(index % WIDTH, Math.floor(index / WIDTH)));

const cut = (ink: ClipInk, value: (x: number, y: number) => number, checks = 1e7): ClipCoveredInk | null => createClipInkCutter({ grid, plane: planeOf(value) }, { checks })(ink);

/** 남은 선이 보여야 할 곳을 얼마나 놓치고, 가려진 곳을 얼마나 침범하는지(원래 선의 넓이에 대한 비율). */
function misfit(ink: ClipInk, inks: readonly ClipInk[], value: (x: number, y: number) => number): { readonly missing: number; readonly beyond: number } {
  const whole = new Uint8Array(WIDTH * HEIGHT);
  const rest = new Uint8Array(WIDTH * HEIGHT);
  paintClipInk(whole, grid, ink, 1);
  for (const piece of inks) paintClipInk(rest, grid, piece, 1);
  const cover = planeOf(value);
  let [missing, beyond, area] = [0, 0, 0];
  for (let index = 0; index < whole.length; index += 1) {
    const shown = (whole[index]! * cover[index]!) / 255;
    area += whole[index]!;
    missing += Math.max(0, shown - rest[index]!);
    beyond += Math.max(0, rest[index]! - shown);
  }
  return { missing: missing / area, beyond: beyond / area };
}

const line = (radius: number): ClipInk => ({ x: [20, 180], y: [60, 60], radius: [radius, radius] });

describe("createClipInkCutter", () => {
  it("고른 곳에 든 선은 그대로 두고, 값을 진하기로 준다", () => {
    const ink = line(4);
    expect(cut(ink, () => 255)).toEqual({ inks: [ink], opacity: 1 });
    expect(cut(ink, () => 255)?.inks[0]).toBe(ink);
    expect(cut(ink, () => 102)).toEqual({ inks: [ink], opacity: 0.4 });
    expect(cut(ink, () => 0)).toEqual({ inks: [], opacity: 0 });
    // 닿지 않는 곳에 가려진 데가 있어도 그대로다.
    expect(cut(ink, (_x, y) => (y < 20 ? 0 : 255))?.inks[0]).toBe(ink);
  });

  it("가려진 곳을 지나는 토막만 잘라 낸다", () => {
    const value = (x: number): number => (x >= 80 && x < 120 ? 0 : 255);
    const { inks, opacity } = cut(line(3), value)!;
    expect(inks).toHaveLength(2);
    expect(opacity).toBe(1);
    const { missing, beyond } = misfit(line(3), inks, value);
    expect(missing).toBeLessThan(0.02);
    expect(beyond).toBeLessThan(0.005);
    // 잘린 끝의 원은 경계를 넘지 않는다.
    expect(Math.max(...inks[0]!.x.map((x, index) => x + inks[0]!.radius[index]!))).toBeLessThan(80.6);
    expect(Math.min(...inks[1]!.x.map((x, index) => x - inks[1]!.radius[index]!))).toBeGreaterThan(119.4);
  });

  it.each<readonly [string, (y: number) => boolean, number]>([
    // 세로로 55~72가 남는다.
    ["위", (y) => y < 55, 63.5],
    // 세로로 48~65가 남는다.
    ["아래", (y) => y >= 65, 56.5],
  ])("%s쪽 옆이 가려진 굵은 선은 남은 폭만큼 가늘게 옮긴다", (_side, isHidden, middle) => {
    const value = (_x: number, y: number): number => (isHidden(y) ? 0 : 255);
    const { inks } = cut(line(12), value)!;
    expect(inks).toHaveLength(1);
    expect(inks[0]!.y[Math.floor(inks[0]!.y.length / 2)]).toBeCloseTo(middle, 0);
    expect(inks[0]!.radius[Math.floor(inks[0]!.y.length / 2)]).toBeCloseTo(8.5, 0);
    const { missing, beyond } = misfit(line(12), inks, value);
    expect(missing).toBeLessThan(0.03);
    expect(beyond).toBeLessThan(0.01);
  });

  it("가는 선을 반만 가려도, 가까운 곳의 값이 고르다고 보지 않는다", () => {
    for (const isShown of [(y: number) => y < 68, (y: number) => y >= 68]) {
      const { inks } = cut({ x: [20, 180], y: [68, 68], radius: [1.5, 1.5] }, (_x, y) => (isShown(y) ? 255 : 0))!;
      expect(inks).toHaveLength(1);
      expect(inks[0]!.radius[1]).toBeCloseTo(0.75, 1);
    }
  });

  it("왼쪽이나 위로 가는 선도 끝까지 보고 자른다", () => {
    const leftward = cut({ x: [180, 20], y: [60, 60], radius: [3, 3] }, (x) => (x < 100 ? 0 : 255))!;
    expect(Math.min(...leftward.inks.flatMap(({ x }) => x))).toBeCloseTo(100 + 3, -1);
    const upward = cut({ x: [60, 60], y: [110, 10], radius: [3, 3] }, (_x, y) => (y < 60 ? 0 : 255))!;
    expect(Math.min(...upward.inks.flatMap(({ y }) => y))).toBeCloseTo(60 + 3, -1);
    for (const { inks } of [leftward, upward]) expect(inks).toHaveLength(1);
  });

  it("비스듬한 경계와 구멍도 따라 자른다", () => {
    const slanted = (x: number, y: number): number => (x + y < 160 ? 255 : 0);
    const holed = (x: number, y: number): number => (Math.hypot(x - 100, y - 60) < 6 ? 0 : 255);
    for (const value of [slanted, holed]) {
      const { inks } = cut(line(10), value)!;
      const { missing, beyond } = misfit(line(10), inks, value);
      expect(missing).toBeLessThan(0.06);
      expect(beyond).toBeLessThan(0.02);
    }
    // 구멍을 지나는 동안 위아래 두 갈래가 된다.
    expect(cut(line(10), holed)!.inks.length).toBeGreaterThanOrEqual(3);
  });

  it("연한 모양에서는 가장 잘 보이는 값의 절반을 경계로 삼고, 남은 곳의 평균을 진하기로 준다", () => {
    const value = (x: number): number => (x < 100 ? 80 : 20);
    const { inks, opacity } = cut(line(3), value)!;
    expect(inks).toHaveLength(1);
    expect(Math.max(...inks[0]!.x)).toBeCloseTo(100, 0);
    expect(opacity).toBeCloseTo(80 / 255, 2);
  });

  it("점 하나는 경계에서 물러난 작은 점으로 남긴다", () => {
    const dot: ClipInk = { x: [60], y: [60], radius: [8] };
    const { inks } = cut(dot, (x) => (x < 64 ? 255 : 0))!;
    expect(inks).toHaveLength(1);
    // 52~64가 남는다.
    expect(inks[0]!.x[0]).toBeCloseTo(58, 0);
    expect(inks[0]!.radius[0]).toBeCloseTo(6, 0);
    expect(cut(dot, (x) => (x < 52 ? 255 : 0))!.inks).toEqual([]);
    // 경계가 가로로 놓이면 세로로 물러난다.
    const [below] = cut(dot, (_x, y) => (y < 64 ? 255 : 0))!.inks;
    expect([below!.x[0], Math.round(below!.y[0]!), Math.round(below!.radius[0]!)]).toEqual([60, 58, 6]);
  });

  it("계산 횟수가 모자라면 null을 준다", () => {
    const value = (x: number): number => (x < 100 ? 255 : 0);
    expect(cut(line(3), value, 10)).toBeNull();
    const budget = { checks: 1e6 };
    createClipInkCutter({ grid, plane: planeOf(value) }, budget)(line(3));
    expect(budget.checks).toBeLessThan(1e6);
  });
});
