import { describe, expect, it } from "vitest";

import { joinClosedCutPieces, polylineCutParameter, polylineCutParameters } from "./studio-stroke-knife";
import { closedShapeOutlinePoints } from "./studio-closed-shape-outline";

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

  it("cuts shared interior vertices once while excluding whole-stroke endpoints", () => {
    const points = [0, 0, 5, 0, 10, 0];
    expect(polylineCutParameters(points, { x1: 5, y1: -2, x2: 5, y2: 2 })).toEqual([0.5]);
    expect(polylineCutParameters(points, { x1: 0, y1: -2, x2: 0, y2: 2 })).toEqual([]);
    expect(polylineCutParameters(points, { x1: 10, y1: -2, x2: 10, y2: 2 })).toEqual([]);
    expect(polylineCutParameters(points, { x1: 4.999, y1: -2, x2: 4.999, y2: 2 })[0]).toBeCloseTo(0.4999, 5);
  });

  it("unfolds a rectangle into a closed outline and joins the cut ends", () => {
    const outline = closedShapeOutlinePoints("rect", [0, 0, 40, 20], { cornerRadius: 0 });
    expect(outline).toEqual([0, 0, 40, 0, 40, 20, 0, 20, 0, 0]);
    const hits = polylineCutParameters(outline ?? [], { x1: -5, y1: 10, x2: 50, y2: 10 });
    expect(hits).toHaveLength(2);
    const joined = joinClosedCutPieces([
      { points: [0, 0, 10, 0] },
      { points: [20, 0, 30, 0] },
      { points: [40, 0, 0, 0] },
    ]);
    expect(joined).toHaveLength(2);
    expect(joined[0]?.points).toEqual([40, 0, 0, 0, 10, 0]);
  });

  it("follows the drawn corner radius instead of the sharp box", () => {
    const sharp = closedShapeOutlinePoints("rect", [0, 0, 40, 20], { cornerRadius: 0 }) ?? [];
    const rounded = closedShapeOutlinePoints("rect", [0, 0, 40, 20], { cornerRadius: 10 }) ?? [];
    const cornerCut = { x1: -2, y1: 4, x2: 4, y2: -2 };
    expect(polylineCutParameters(sharp, cornerCut)).toHaveLength(2);
    expect(polylineCutParameters(rounded, cornerCut)).toHaveLength(0);
    expect(rounded[0]).toBeCloseTo(10, 5);
    expect(rounded[1]).toBeCloseTo(0, 5);
    const across = polylineCutParameters(rounded, { x1: -5, y1: 2, x2: 50, y2: 2 });
    expect(across).toHaveLength(2);
  });

  it("closes a triangle and a default polygon", () => {
    expect(closedShapeOutlinePoints("triangle", [0, 0, 40, 30])?.length).toBe(8);
    expect(closedShapeOutlinePoints("polygon", [0, 0, 40, 30])?.length).toBe(14);
    expect(closedShapeOutlinePoints("star", [0, 0, 40, 40])?.length).toBe(22);
  });

  it("저장된 별과 다각형의 윤곽은 도형 렌더러와 같은 범위와 기본값을 쓴다", () => {
    const points = [10, 20, 110, 120];
    const star = closedShapeOutlinePoints("star", points, { starPoints: 99, starInnerRatio: 10 });
    expect(star).toEqual(closedShapeOutlinePoints("star", points, { starPoints: 12, starInnerRatio: 0.9 }));
    expect(star).toHaveLength(50);
    expect(closedShapeOutlinePoints("polygon", points, { polygonSides: 99 })).toHaveLength(26);
    expect(closedShapeOutlinePoints("star", points, { starPoints: Number.NaN })).toEqual(
      closedShapeOutlinePoints("star", points),
    );
    expect(closedShapeOutlinePoints("polygon", points, { polygonSides: Number.POSITIVE_INFINITY })).toEqual(
      closedShapeOutlinePoints("polygon", points),
    );
  });
});
