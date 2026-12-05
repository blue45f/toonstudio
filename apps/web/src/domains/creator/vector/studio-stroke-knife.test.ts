import { describe, expect, it } from "vitest";

import { polylineCutParameter, polylineCutParameters } from "./studio-stroke-knife";

describe("polylineCutParameter", () => {
  it("returns the fraction where a cut crosses the stroke", () => {
    const parameter = polylineCutParameter([0, 0, 10, 0], {
      x1: 4,
      y1: -2,
      x2: 4,
      y2: 2,
    });
    expect(parameter).toBeCloseTo(0.4, 5);
    expect(polylineCutParameters([0, -5, 0, 5, 10, 5, 10, -5], {
      x1: -1,
      y1: 0,
      x2: 11,
      y2: 0,
    })).toHaveLength(2);
    expect(polylineCutParameter([0, 0, 10, 0], {
      x1: 4,
      y1: 2,
      x2: 8,
      y2: 4,
    })).toBeNull();
  });
});
