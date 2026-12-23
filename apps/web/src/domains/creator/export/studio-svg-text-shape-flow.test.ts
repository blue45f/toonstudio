import { describe, expect, it } from "vitest";

import { layoutTextInShape } from "../lettering/studio-text-shape-flow";
import { closedShapeOutlinePoints } from "../vector/studio-closed-shape-outline";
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

  it("윤곽선 순서가 없는 옛 글자와 일반 SVG 글자의 기본 출력을 유지한다", () => {
    const stroke = { stroke: "#112233", strokeWidth: 2 };
    const { svg } = exportPageToSvg({
      width: 320, height: 240,
      elements: [
        rect("box", [10, 20, 210, 140]),
        caption("box", { ...stroke, text: "연결" }),
        { ...caption("missing", { ...stroke, flowShapeId: undefined, text: "일반" }), id: "plain" },
      ],
    });
    const orders = [...svg.matchAll(/<text[^>]*paint-order="([^"]+)"/g)].map((match) => match[1]);
    expect(orders).toEqual(["stroke", "stroke"]);
  });

  it("저장된 별의 범위 밖 매개변수로도 도형과 글자를 같은 윤곽에 내보낸다", () => {
    const shapeParams = { starPoints: 12, starInnerRatio: 0.9, polygonSides: 6, cornerRadius: 0 };
    const shape: Extract<SvgExportEl, { type: "draw" }> = {
      id: "star", type: "draw", kind: "star", points: [10, 20, 210, 220], stroke: "#111111", strokeWidth: 1, shapeParams,
    };
    const text = caption(shape.id);
    const page = { width: 320, height: 240 };
    const normalized = exportPageToSvg({ ...page, elements: [shape, text] });
    const stored = exportPageToSvg({
      ...page, elements: [{ ...shape, shapeParams: { ...shapeParams, starPoints: 99, starInnerRatio: 10 } }, text],
    });
    expect(stored.svg).toBe(normalized.svg);
    expect(stored.svg).toContain("<tspan");
  });
});
