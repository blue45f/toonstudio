import { describe, expect, it } from "vitest";

import { snapStudioAdvancedRulerStrokePoint } from "../workspace/advanced-ruler-snap";
import { curveArcThroughPoint, sampleThreePointArc, snapPointToThreePointArc } from "./studio-curve-arc-snap";
import type { StudioAuthoredCurveRuler } from "../workspace/advanced-ruler-document";

describe("snapPointToThreePointArc", () => {
  it("keeps a stroke on the arc that passes through the middle handle", () => {
    const snapped = snapPointToThreePointArc(
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 0 },
      { x: 1, y: 3 },
    );
    expect(snapped).toEqual({ x: 1, y: 1 });
    const below = snapPointToThreePointArc(
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 0 },
      { x: 1, y: -3 },
    );
    expect(below?.y).toBeGreaterThanOrEqual(0);
    const samples = sampleThreePointArc({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }, 8);
    expect(samples?.[0]?.x).toBeCloseTo(0, 5);
    expect(samples?.[0]?.y).toBeCloseTo(0, 5);
    expect(samples?.at(-1)?.x).toBeCloseTo(2, 5);
    expect(samples?.at(-1)?.y).toBeCloseTo(0, 5);
    expect(samples?.some((point) => point.y > 0.5)).toBe(true);
    expect(sampleThreePointArc({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeNull();
    expect(snapPointToThreePointArc(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 4 },
    )).toBeNull();
  });

  it("lets both control points move the middle of the arc", () => {
    const low = curveArcThroughPoint({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 });
    const high = curveArcThroughPoint({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 0 });
    expect(low).toEqual({ x: 1, y: 0.75 });
    expect(high.y).toBeGreaterThan(low.y);
    const ruler: StudioAuthoredCurveRuler = {
      id: "curve-arc",
      type: "curve",
      name: "호",
      enabled: true,
      visible: true,
      scope: { kind: "page", groupId: null },
      snapMode: "arc",
      fixedOffset: 0,
      p0: { x: 0, y: 0 },
      p1: { x: 1, y: 1 },
      p2: { x: 1, y: 1 },
      p3: { x: 2, y: 0 },
    };
    const snapped = snapStudioAdvancedRulerStrokePoint(null, ruler, { x: 0, y: 0 }, { x: 1, y: 3 });
    expect(snapped?.point.x).toBeCloseTo(1, 5);
    expect(snapped?.point.y).toBeCloseTo(0.75, 5);
  });
});
