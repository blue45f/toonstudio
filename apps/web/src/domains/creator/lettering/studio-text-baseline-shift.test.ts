import { describe, expect, it } from "vitest";

import { studioTextBaselineShiftPx } from "./studio-text-baseline-shift";

describe("studioTextBaselineShiftPx", () => {
  it("raises text for a positive shift and clamps the range", () => {
    expect(studioTextBaselineShiftPx(12)).toBe(12);
    expect(studioTextBaselineShiftPx(-8)).toBe(-8);
    expect(studioTextBaselineShiftPx(400)).toBe(80);
    expect(studioTextBaselineShiftPx(-400)).toBe(-80);
    expect(studioTextBaselineShiftPx(undefined)).toBe(0);
    expect(studioTextBaselineShiftPx(Number.NaN)).toBe(0);
  });
});
