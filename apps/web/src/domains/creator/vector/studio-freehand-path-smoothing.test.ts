import { describe, expect, it } from "vitest";

import { smoothStudioFreehandPoints } from "./studio-freehand-path-smoothing";

/** 3px마다 점이 있는 동그라미. */
function circle(radius: number): number[] {
  const steps = Math.ceil((2 * Math.PI * radius) / 3);
  return Array.from({ length: steps + 1 }, (_, index) => [
    radius * Math.cos((2 * Math.PI * index) / steps), radius * Math.sin((2 * Math.PI * index) / steps),
  ]).flat();
}

describe("손으로 그은 획 다듬기", () => {
  it("촘촘한 점의 떨림을 없애고 강도가 셀수록 모서리를 더 둥글린다", () => {
    const corner = Array.from({ length: 81 }, (_, index) => (index <= 40 ? [index * 3, 0] : [120, (index - 40) * 3])).flat();
    const cornerMove = (strength: number) => {
      const smoothed = smoothStudioFreehandPoints(corner, strength);
      return Math.hypot(smoothed[80]! - 120, smoothed[81]!);
    };
    expect(cornerMove(0.2)).toBeGreaterThan(0.5);
    expect(cornerMove(0.4)).toBeGreaterThan(cornerMove(0.2) * 1.5);

    const shaken = Array.from({ length: 101 }, (_, index) => [index * 3, index % 2 ? 1 : -1]).flat();
    const smoothed = smoothStudioFreehandPoints(shaken, 0.4);
    for (let index = 10; index < 90; index += 1) expect(Math.abs(smoothed[index * 2 + 1]!)).toBeLessThan(0.05);
  });

  it.each([8, 40, 200])("반지름 %ipx 동그라미를 줄이지 않는다", (radius) => {
    const smoothed = smoothStudioFreehandPoints(circle(radius), 1);
    for (let at = 0; at < smoothed.length; at += 2) {
      expect(Math.hypot(smoothed[at]!, smoothed[at + 1]!) / radius).toBeGreaterThan(0.97);
      expect(Math.hypot(smoothed[at]!, smoothed[at + 1]!) / radius).toBeLessThan(1.03);
    }
  });

  it("점의 개수와 양 끝은 그대로 두고, 곧은 선은 옮기지 않는다", () => {
    const straight = Array.from({ length: 60 }, (_, index) => [index * 3, index * 2]).flat();
    const smoothed = smoothStudioFreehandPoints(straight, 1);
    expect(smoothed).toHaveLength(straight.length);
    smoothed.forEach((value, index) => expect(value).toBeCloseTo(straight[index]!, 6));
    const shaken = Array.from({ length: 60 }, (_, index) => [index * 3, index % 3]).flat();
    expect(smoothStudioFreehandPoints(shaken, 1).slice(0, 2)).toEqual(shaken.slice(0, 2));
    expect(smoothStudioFreehandPoints(shaken, 1).slice(-2)).toEqual(shaken.slice(-2));
  });

  it.each([
    ["강도가 없을 때", [0, 0, 5, 5, 10, 0], 0], ["강도가 숫자가 아닐 때", [0, 0, 5, 5, 10, 0], Number.NaN],
    ["점이 둘뿐일 때", [0, 0, 5, 5], 1], ["한자리에 찍힌 점일 때", [3, 3, 3, 3, 3, 3], 1], ["빈 획일 때", [], 1],
  ])("%s 받은 점을 그대로 돌려준다", (_name, points, strength) => {
    expect(smoothStudioFreehandPoints(points, strength)).toEqual(points);
  });
});
