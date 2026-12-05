import { describe, expect, it } from "vitest";

import { addSelectionSubpath, rectSelectionPolygon, selectionBoundsNorm } from "../studio-selection-tools";
import { scaleSelectionAlongFrame } from "./studio-selection-frame-scale";

describe("scaleSelectionAlongFrame", () => {
  it("각도 0에서는 가로만 늘리고 세로는 유지한다", () => {
    const base = addSelectionSubpath(null, "add", rectSelectionPolygon({ x: 0.4, y: 0.45 }, { x: 0.6, y: 0.55 }))!;
    const scaled = scaleSelectionAlongFrame(base, 2, 1, 0, { aspect: 1 });
    const before = selectionBoundsNorm(base)!;
    const after = selectionBoundsNorm(scaled)!;
    expect(after.w).toBeCloseTo(before.w * 2, 4);
    expect(after.h).toBeCloseTo(before.h, 4);
  });

  it("90도 상자에서는 가로 배율이 화면의 세로로 간다", () => {
    const base = addSelectionSubpath(null, "add", rectSelectionPolygon({ x: 0.4, y: 0.45 }, { x: 0.6, y: 0.55 }))!;
    const scaled = scaleSelectionAlongFrame(base, 2, 1, 90, { aspect: 1 });
    const before = selectionBoundsNorm(base)!;
    const after = selectionBoundsNorm(scaled)!;
    expect(after.h).toBeGreaterThan(before.h * 1.5);
    expect(after.w).toBeLessThan(before.w * 1.2);
  });
});
