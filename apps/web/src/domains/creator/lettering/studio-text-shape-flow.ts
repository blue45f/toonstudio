import { wrapTextInCircle, wrapTextInTriangle } from "./studio-text-ellipse-flow";
import type { TextEl } from "../studio-element-model";

type ShapeFlowInput = Pick<TextEl, "text" | "width" | "fontSize" | "letterSpacing" | "lineHeight"
  | "flowInsideCircle" | "flowInsideTriangle" | "flowEllipseHeight" | "align">;

/** Horizontal canvas and SVG share shape wrapping; ruby keeps its authored character indices. */
export function resolveStudioTextShapeFlow(el: ShapeFlowInput, hasRuby: boolean) {
  const wrap = !hasRuby && el.flowInsideTriangle === true ? wrapTextInTriangle
    : !hasRuby && el.flowInsideCircle === true ? wrapTextInCircle : null;
  return {
    inShape: wrap !== null,
    align: wrap ? "center" as const : (el.align ?? "left"),
    text: wrap ? wrap(el.text, el.width, el.fontSize, el.letterSpacing ?? 0,
      el.lineHeight ?? 1, el.flowEllipseHeight ?? el.width) : el.text,
  };
}
