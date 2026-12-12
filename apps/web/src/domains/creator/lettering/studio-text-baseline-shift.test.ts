import { describe, expect, it } from "vitest";

import {
  studioTextBaselineShiftPx,
  studioTextDominantBaselineOffsetPx,
  studioTextIdeographicOffsetFromMetrics,
  studioTextRaisedPx,
} from "./studio-text-baseline-shift";

describe("studioTextBaselineShiftPx", () => {
  it("raises text for a positive shift and clamps the range", () => {
    expect(studioTextBaselineShiftPx(12)).toBe(12);
    expect(studioTextBaselineShiftPx(-8)).toBe(-8);
    expect(studioTextBaselineShiftPx(400)).toBe(80);
    expect(studioTextBaselineShiftPx(-400)).toBe(-80);
    expect(studioTextBaselineShiftPx(undefined)).toBe(0);
    expect(studioTextBaselineShiftPx(Number.NaN)).toBe(0);
  });

  it("raises central and hanging baselines by a fraction of the font size", () => {
    expect(studioTextDominantBaselineOffsetPx("alphabetic", 20)).toBe(0);
    expect(studioTextDominantBaselineOffsetPx(undefined, 20)).toBe(0);
    expect(studioTextDominantBaselineOffsetPx("central", 20)).toBeCloseTo(7, 5);
    expect(studioTextDominantBaselineOffsetPx("hanging", 20)).toBeCloseTo(16, 5);
    expect(studioTextDominantBaselineOffsetPx("ideographic", 20)).toBeCloseTo(-4, 5);
    expect(studioTextIdeographicOffsetFromMetrics(20, { alphabeticBaseline: 16, ideographicBaseline: 12 })).toBe(-4);
    expect(studioTextIdeographicOffsetFromMetrics(20, { alphabeticBaseline: 0, ideographicBaseline: 0 })).toBeCloseTo(-4, 5);
    expect(studioTextRaisedPx({ baselineShift: 4, dominantBaseline: "central", fontSize: 20 })).toBeCloseTo(11, 5);
  });
});
