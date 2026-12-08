// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorTypographySection } from "../StudioInspectorTypographySection";
import { StudioKonvaTextNode } from "../StudioKonvaTextNodes";
import { exportPageToSvg } from "../export/studio-svg-export";
import { wrapTextInTriangle } from "./studio-text-ellipse-flow";
import type { TextEl } from "../studio-element-model";

const captured = vi.hoisted(() => ({ texts: [] as Record<string, unknown>[] }));
vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { forwardRef } = await import("react");
  return {
    Group: ({ children }: { children?: import("react").ReactNode }) => children,
    Text: forwardRef<unknown, Record<string, unknown>>((props, ref) => { captured.texts.push({ ...props, ref }); return null; }),
    TextPath: () => null,
  };
});
const props = () => ({
  draggable: false, innerRef: vi.fn(), onSelect: vi.fn(), onEdit: vi.fn(), onPatch: vi.fn(),
  dragBoundFunc: (point: { x: number; y: number }) => point,
  onInteractionBegin: () => true, onInteractionEnd: vi.fn(), onCommitTransform: vi.fn(),
});
function element(patch: Partial<TextEl> = {}): TextEl {
  return { id: "shape-text", type: "text", text: "가나다라마바사아자차카타", x: 0, y: 0,
    width: 160, fontSize: 16, fill: "#111111", rotation: 0, align: "left", ...patch };
}
beforeEach(() => { captured.texts.length = 0; });
afterEach(cleanup);

describe("shape-flow text survives rendering and export", () => {
  it.each([
    { flowInsideTriangle: true },
    { flowInsideCircle: true },
    { flowInsideTriangle: true, flowInsideCircle: true },
  ])("exports the same centered lines as the canvas: %j", (shape) => {
    const el = element(shape);
    render(<StudioKonvaTextNode {...props()} el={el} />);
    const canvas = captured.texts.at(-1)!;
    const doc = new DOMParser().parseFromString(exportPageToSvg({
      width: 320, height: 320, elements: [el],
    }).svg, "image/svg+xml");
    const spans = Array.from(doc.querySelectorAll("tspan"));
    expect(spans.map((span) => span.textContent)).toEqual(String(canvas.text).split("\n"));
    expect(doc.querySelector("text")?.getAttribute("text-anchor")).toBe("middle");
    expect(canvas.align).toBe("center");
  });

  it.each([
    { rangeFormats: [{ start: 0, end: 1, fontSize: 48 }] },
    { glyphOffsets: [{ dx: 40, dy: 10 }] },
  ])("keeps old per-character formatting dormant while triangle flow is enabled: %j", (style) => {
    render(<StudioKonvaTextNode {...props()} el={element({
      text: "가", flowInsideTriangle: true, ...style,
    })} />);
    expect(captured.texts).toHaveLength(1);
    expect(captured.texts[0]).toMatchObject({ text: "가", x: 0, y: 0, width: 160, fontSize: 16, align: "center" });
  });

  it("continues the triangle width after an authored line break", () => {
    expect(wrapTextInTriangle("가\n나나나나나", 160, 16)).toBe("가\n나나\n나나나");
  });

  it("preserves word boundaries when the fixed shape runs out of lines", () => {
    expect(wrapTextInTriangle("go go go go", 48, 12, 0, 1, 24)).toBe("go go go go");
  });

  it("makes triangle height editable without first enabling circle flow", () => {
    const patchEl = vi.fn();
    render(<StudioInspectorTypographySection selected={element({ flowInsideTriangle: true })} patchEl={patchEl} />);
    fireEvent.click(screen.getByText("외형"));
    const height = screen.getByRole("slider", { name: "삼각형 높이" });
    fireEvent.change(height, { target: { value: "240" } });
    expect(patchEl).toHaveBeenLastCalledWith("shape-text", { flowEllipseHeight: 240 });
  });
});
