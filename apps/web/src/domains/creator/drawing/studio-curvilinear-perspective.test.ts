import { describe, expect, it } from "vitest";

import { buildPerspectiveGridSegments, type PerspectiveGuide } from "./studio-perspective-guide";
import {
  circleThroughThreePoints,
  projectPointOntoCircle,
} from "./studio-curvilinear-perspective";

describe("curvilinear perspective", () => {
  it("puts a third point on the circle through two vanishing points", () => {
    const circle = circleThroughThreePoints({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 50 });
    expect(circle?.center.x).toBeCloseTo(50, 4);
    expect(circle?.center.y).toBeCloseTo(0, 4);
    expect(circle?.radius).toBeCloseTo(50, 4);
    const snapped = projectPointOntoCircle({ x: 50, y: 80 }, circle!);
    expect(snapped.x).toBeCloseTo(50, 4);
    expect(snapped.y).toBeCloseTo(50, 4);
    expect(circleThroughThreePoints({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 40, y: 0 })).toBeNull();
  });

  it("adds arcs through both vanishing points only when the family is on", () => {
    const guide: PerspectiveGuide = {
      kind: "two-point",
      horizonAngle: 0,
      left: { x: 20, y: 80 },
      right: { x: 280, y: 80 },
    };
    const canvas = { width: 320, height: 240 };
    const plain = buildPerspectiveGridSegments({ guide, canvas });
    const curved = buildPerspectiveGridSegments({
      guide: { ...guide, curveFamily: true },
      canvas,
    });
    expect(curved.length).toBeGreaterThan(plain.length);
    expect(curved.some((segment) => segment.family === "auxiliary")).toBe(true);
    expect(plain.some((segment) => segment.family === "auxiliary")).toBe(false);
  });
});
