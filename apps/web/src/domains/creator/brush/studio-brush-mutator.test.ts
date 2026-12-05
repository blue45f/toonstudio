import { describe, expect, it } from "vitest";

import {
  DEFAULT_STUDIO_BRUSH_MUTATION_RANGES,
  normalizeStudioBrushMutationRanges,
  planStudioBrushMutation,
} from "./studio-brush-mutator";

const still = { sizeRatio: 0, rotationDeg: 0, hueDeg: 0 };

describe("studio brush mutator", () => {
  it("leaves a value alone when its range is zero", () => {
    const next = planStudioBrushMutation({
      strokeWidth: 16,
      tipAngle: 30,
      color: "#ff0000",
      ranges: still,
      random: () => 1,
    });
    expect(next).toEqual({ strokeWidth: 16, tipAngle: 30, color: "#ff0000" });
  });

  it("grows or shrinks the width inside the size range and clamps the ends", () => {
    expect(planStudioBrushMutation({
      strokeWidth: 10,
      tipAngle: 0,
      color: "#000000",
      ranges: { ...still, sizeRatio: 0.5 },
      random: () => 1,
    }).strokeWidth).toBe(15);
    expect(planStudioBrushMutation({
      strokeWidth: 80,
      tipAngle: 0,
      color: "#000000",
      ranges: { ...still, sizeRatio: 0.5 },
      random: () => 1,
    }).strokeWidth).toBe(80);
    expect(planStudioBrushMutation({
      strokeWidth: 1,
      tipAngle: 0,
      color: "#000000",
      ranges: { ...still, sizeRatio: 0.5 },
      random: () => 0,
    }).strokeWidth).toBe(1);
  });

  it("wraps the tip angle and shifts a saturated hue", () => {
    const turned = planStudioBrushMutation({
      strokeWidth: 8,
      tipAngle: 170,
      color: "#808080",
      ranges: { ...still, rotationDeg: 20 },
      random: () => 1,
    });
    expect(turned.tipAngle).toBe(-170);
    expect(turned.color).toBe("#808080");

    const tinted = planStudioBrushMutation({
      strokeWidth: 8,
      tipAngle: 0,
      color: "#ff0000",
      ranges: { ...still, hueDeg: 12 },
      random: () => 1,
    });
    expect(tinted.color).not.toBe("#ff0000");
    expect(tinted.color).toMatch(/^#[0-9a-f]{6}$/u);
  });

  it("keeps stored ranges inside their limits", () => {
    expect(normalizeStudioBrushMutationRanges({ sizeRatio: 4, rotationDeg: -3, hueDeg: 400 })).toEqual({
      sizeRatio: 0.5,
      rotationDeg: 0,
      hueDeg: 40,
    });
    expect(normalizeStudioBrushMutationRanges(undefined)).toEqual(DEFAULT_STUDIO_BRUSH_MUTATION_RANGES);
  });
});
