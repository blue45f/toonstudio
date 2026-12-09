import { describe, expect, it } from "vitest";

import { layoutTextInShape } from "../lettering/studio-text-shape-flow";
import { closedShapeOutlinePoints } from "../vector/studio-stroke-knife";
import { exportPageToSvg, type SvgExportEl } from "./studio-svg-export";

function rect(id: string, points: number[], kind: "rect" | "line" = "rect"): SvgExportEl {
  return { id, type: "draw", kind, points, stroke: "#111111", strokeWidth: 2 };
}

function caption(flowShapeId: string, patch: Partial<Extract<SvgExportEl, { type: "text" }>> = {}): SvgExportEl {
  return {
    id: "caption",
    type: "text",
    text: "가나다라마바사아자차",
    x: 12,
    y: 34,
    width: 40,
    fontSize: 16,
    fill: "#222222",
    rotation: 0,
    align: "left",
    flowShapeId,
    ...patch,
  };
}

describe("svg closed-shape text", () => {
  it("exports the same lines as the shape layout, anchored at the shape", () => {
    const text = caption("box");
    const box = rect("box", [10, 20, 210, 140]);
    const outline = closedShapeOutlinePoints("rect", [10, 20, 210, 140]);
    const layout = outline && text.type === "text" ? layoutTextInShape(text.text, outline, text.fontSize) : null;
    const { svg } = exportPageToSvg({ width: 320, height: 240, elements: [box, text] });
    const lines = [...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1]);
    expect(layout).not.toBeNull();
    expect(lines).toEqual(layout?.lines.map((line) => line.text));
    expect(svg).toContain(`translate(${layout?.originX} ${layout?.originY})`);
    expect(svg).not.toContain("translate(12 34)");
  });

  it("keeps authored position when the target is an open stroke", () => {
    const { svg } = exportPageToSvg({
      width: 320,
      height: 240,
      elements: [rect("stroke", [0, 0, 80, 0], "line"), caption("stroke")],
    });
    expect(svg).toContain("translate(12 34)");
  });

  it("keeps triangle flow centered when no closed shape is chosen", () => {
    const { svg } = exportPageToSvg({
      width: 320,
      height: 240,
      elements: [caption("missing", { flowShapeId: undefined, flowInsideTriangle: true, text: "가나다라마바사아" })],
    });
    expect(svg).toContain('text-anchor="middle"');
    expect(svg).toContain("translate(12 34)");
  });
});
