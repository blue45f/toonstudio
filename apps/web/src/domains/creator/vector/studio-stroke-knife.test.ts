import { describe, expect, it } from "vitest";

import { polylineCutParameter } from "./studio-stroke-knife";

describe("polylineCutParameter", () => {
  it("returns the fraction where a cut crosses the stroke", () => {
    const parameter = polylineCutParameter([0, 0, 10, 0], {
      x1: 4,
      y1: -2,
      x2: 4,
      y2: 2,
    });
    expect(parameter).toBeCloseTo(0.4, 5);
    expect(polylineCutParameter([0, 0, 10, 0], {
      x1: 4,
      y1: 2,
      x2: 8,
      y2: 4,
    })).toBeNull();
  });
});
