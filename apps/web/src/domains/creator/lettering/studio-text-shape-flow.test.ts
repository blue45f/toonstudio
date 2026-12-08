import { describe, expect, it } from "vitest";

import type { DrawEl, TextEl } from "../studio-element-model";
import { interiorSpansAtY, layoutTextInShape, readShapeFlowOutline, textWithShapeFlow } from "./studio-text-shape-flow";

function draw(partial: Pick<DrawEl, "id" | "kind" | "points">): DrawEl {
  return {
    id: partial.id,
    type: "draw",
    kind: partial.kind,
    points: partial.points,
    stroke: "#000",
    strokeWidth: 2,
  };
}

function text(partial: Partial<TextEl> & Pick<TextEl, "id" | "text">): TextEl {
  return {
    id: partial.id,
    type: "text",
    text: partial.text,
    x: 0,
    y: 0,
    width: 100,
    fontSize: 16,
    fill: "#111",
    rotation: 0,
    ...partial,
  };
}

describe("layoutTextInShape", () => {
  it("reads the full width of a rectangle and the widening of a triangle", () => {
    const rect = [0, 0, 100, 0, 100, 40, 0, 40, 0, 0];
    const rectSpan = interiorSpansAtY(rect, 20)[0];
    expect(rectSpan?.right - (rectSpan?.left ?? 0)).toBeCloseTo(100, 4);

    const triangle = [50, 0, 0, 80, 100, 80, 50, 0];
    const high = interiorSpansAtY(triangle, 10)[0];
    const low = interiorSpansAtY(triangle, 70)[0];
    expect((low?.right ?? 0) - (low?.left ?? 0)).toBeGreaterThan((high?.right ?? 0) - (high?.left ?? 0));

    const layout = layoutTextInShape("가".repeat(8), triangle, 16);
    expect(layout).not.toBeNull();
    const lines = layout?.lines ?? [];
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]?.text.length ?? 0).toBeLessThan(lines[lines.length - 1]?.text.length ?? 0);
    expect(lines[0]?.y ?? 0).toBeLessThan(lines[1]?.y ?? 0);
  });

  it("attaches a closed shape outline for painting and ignores an open stroke", () => {
    const rect = draw({ id: "box", kind: "rect", points: [10, 20, 110, 80] });
    const line = draw({ id: "stroke", kind: "line", points: [0, 0, 40, 0] });
    const source = text({ id: "caption", text: "가나", flowShapeId: "box" });
    const flowed = textWithShapeFlow(source, [rect, line]);
    expect(flowed).not.toBe(source);
    expect(readShapeFlowOutline(flowed as TextEl)?.length ?? 0).toBeGreaterThan(4);
    const open = text({ id: "caption", text: "가나", flowShapeId: "stroke" });
    expect(textWithShapeFlow(open, [line])).toBe(open);
  });
});
