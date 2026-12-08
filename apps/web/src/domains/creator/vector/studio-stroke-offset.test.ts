import { describe, expect, it } from "vitest";

import { offsetStrokePoints, strokeOffsetDistance } from "./studio-stroke-offset";

describe("offsetStrokePoints", () => {
  it("moves a horizontal stroke along its left normal by a constant distance", () => {
    expect(offsetStrokePoints([0, 0, 40, 0], 10)).toEqual([0, 10, 40, 10]);
    expect(strokeOffsetDistance([0, 0, 40, 0], { x: 20, y: 0 }, { x: 20, y: 10 })).toBeCloseTo(10, 5);
  });

  it("keeps a right-angle corner at the same offset distance", () => {
    const moved = offsetStrokePoints([0, 0, 10, 0, 10, 10], 2);
    expect(moved[0]).toBeCloseTo(0, 5);
    expect(moved[1]).toBeCloseTo(2, 5);
    expect(moved[2]).toBeCloseTo(10 - Math.SQRT2, 4);
    expect(moved[3]).toBeCloseTo(Math.SQRT2, 4);
    expect(moved[4]).toBeCloseTo(8, 5);
    expect(moved[5]).toBeCloseTo(10, 5);
  });

  it("leaves a stroke unchanged when the drag stays on the stroke", () => {
    const points = [0, 0, 30, 0];
    expect(offsetStrokePoints(points, 0)).toEqual(points);
    expect(strokeOffsetDistance(points, { x: 10, y: 0 }, { x: 24, y: 0 })).toBeCloseTo(0, 5);
  });
});
