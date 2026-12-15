import { describe, expect, it } from "vitest";
import { snapResizeTransformBox } from "../selection/transform-interaction";

describe("snapResizeTransformBox (CSP 4.0 resize handle object snap)", () => {
  it("snaps active right and bottom resize edges to sibling alignment stops", () => {
    const oldBox = { x: 20, y: 20, width: 100, height: 80, rotation: 0 };
    const newBox = { x: 20, y: 20, width: 147, height: 118, rotation: 0 };
    const refs = [{ x: 170, y: 140, width: 80, height: 60 }]; // left=170, top=140
    const snapped = snapResizeTransformBox(oldBox, newBox, refs, {
      minimumSize: 4,
      snapThreshold: 6,
    });
    expect(snapped.x).toBe(20);
    expect(snapped.width).toBe(150); // right snapped to 170 (20 + 150)
    expect(snapped.height).toBe(120); // bottom snapped to 140 (20 + 120)
  });

  it("skips object snapping on rotated transform boxes while keeping minimum size clamp", () => {
    const oldBox = { x: 20, y: 20, width: 100, height: 80, rotation: 15 };
    const newBox = { x: 20, y: 20, width: 147, height: 118, rotation: 15 };
    const refs = [{ x: 170, y: 140, width: 80, height: 60 }];
    const snapped = snapResizeTransformBox(oldBox, newBox, refs, {
      minimumSize: 4,
      snapThreshold: 6,
    });
    expect(snapped.width).toBe(147);
    expect(snapped.height).toBe(118);
  });
});
