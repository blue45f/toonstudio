import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BUBBLE_VARIANTS, type BubbleVariant } from "../studio-assets";
import { studioBubbleBody, type StudioBubbleBodySource } from "./studio-bubble-body";
import { bubbleInsertOutline, bubbleVariantPatch } from "./studio-bubble-insert-outline";
import { studioBubbleSpawnSize } from "./studio-bubble-spawn-size";
import { StudioBubbleVariantGlyph } from "./StudioBubbleVariantGlyph";

const special: BubbleVariant[] = ["explosive", "cloud-soft", "digital-code", "sparkle-magical", "comic-narrative"];

function source(variant: BubbleVariant): StudioBubbleBodySource {
  const { width, height } = studioBubbleSpawnSize(variant);
  return { id: "dialogue", variant, width, height, fill: "currentColor", customShapePoints: bubbleInsertOutline(variant, width, height) };
}

describe("말풍선 선택 그림과 실제 윤곽", () => {
  it("모든 그림의 실루엣·점선은 원고를 그리는 도형과 같고 크기나 색 없이도 구별된다", () => {
    const drawings = BUBBLE_VARIANTS.map(({ id }) => {
      const svg = renderToStaticMarkup(<StudioBubbleVariantGlyph variant={id} />);
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).not.toMatch(/Infinity|NaN/);
      for (const part of studioBubbleBody(source(id), "classic")) {
        if (part.shape === "path") expect(svg).toContain(` d="${part.data}"`);
        if (part.shape === "polygon") expect(svg).toContain(` points="${part.points.join(" ")}"`);
        if (part.shape === "ellipse") expect(svg).toContain(`rx="${part.radiusX}"`);
        if (part.shape === "rect") expect(svg).toContain(`rx="${part.radius}"`);
        if (part.dash) expect(svg).toContain("stroke-dasharray");
      }
      return svg.replace(/data-bubble-glyph="[^"]*"/u, "").replace(/viewBox="[^"]*"/u, "");
    });
    expect(new Set(drawings).size).toBe(BUBBLE_VARIANTS.length);
  });

  it.each(special)("%s 모양은 원고에 들어갈 때만 점을 만들고 예전 대사를 열어도 바꾸지 않는다", (id) => {
    const bubble = source(id);
    const points = bubble.customShapePoints!;
    expect(points.length).toBeGreaterThanOrEqual(6);
    expect(points.every((v, i) => v >= 0 && v <= (i % 2 === 0 ? bubble.width : bubble.height))).toBe(true);
    expect(studioBubbleBody({ ...bubble, customShapePoints: undefined }, "classic")[0]?.shape).toBe("path");
    expect(studioBubbleBody(bubble, "classic")[0]).toMatchObject({ shape: "polygon", points });
    expect(bubbleVariantPatch(source("speech"), id)).toEqual({ variant: id, customShapePoints: points });
    expect(bubbleVariantPatch(bubble, "thought")).toStrictEqual({ variant: "thought", customShapePoints: undefined });
    const scaled = { ...bubble, width: bubble.width * 1.25, customShapePoints: points.map((v, i) => i % 2 === 0 ? v * 1.25 : v) };
    expect(bubbleVariantPatch(scaled, "speech")).toStrictEqual({ variant: "speech", customShapePoints: undefined });
    const edited = { ...scaled, customShapePoints: scaled.customShapePoints.map((v, i) => i === 1 ? v + 0.5 : v) };
    expect(bubbleVariantPatch(edited, "shout")).toStrictEqual({ variant: "shout" });
    expect({ ...edited, ...bubbleVariantPatch(edited, "box") }.customShapePoints).toBe(edited.customShapePoints);
  });
});
