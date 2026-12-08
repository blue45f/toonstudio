import { wrapTextInCircle, wrapTextInTriangle } from "./studio-text-ellipse-flow";
import { closedShapeOutlinePoints } from "../vector/studio-stroke-knife";
import type { El, TextEl } from "../studio-element-model";
import { glyphWidth } from "./studio-text-box-wrap";

const SHAPE_LABELS: Record<string, string> = {
  rect: "사각형",
  ellipse: "타원",
  triangle: "삼각형",
  polygon: "다각형",
  star: "별",
};

export interface ShapeFlowLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface ShapeFlowLayout {
  readonly originX: number;
  readonly originY: number;
  readonly lines: readonly ShapeFlowLine[];
}

interface InteriorSpan {
  readonly left: number;
  readonly right: number;
}

const paintOutlines = new WeakMap<object, readonly number[]>();

function outlineOf(element: El): readonly number[] | null {
  if (element.type !== "draw") return null;
  return closedShapeOutlinePoints(element.kind, element.points, {
    polygonSides: element.shapeParams?.polygonSides,
    starPoints: element.shapeParams?.starPoints,
    starInnerRatio: element.shapeParams?.starInnerRatio,
    cornerRadius: element.shapeParams?.cornerRadius,
  });
}

/** 닫힌 도형만 고른다. 선과 화살표는 글자가 들어갈 면이 없다. */
export function listTextFlowShapes(elements: readonly El[]): { id: string; label: string }[] {
  const shapes: { id: string; label: string }[] = [];
  const counts = new Map<string, number>();
  for (const element of elements) {
    const outline = outlineOf(element);
    if (!outline) continue;
    const kind = element.type === "draw" ? element.kind : undefined;
    const base = SHAPE_LABELS[kind ?? ""] ?? "도형";
    const next = (counts.get(base) ?? 0) + 1;
    counts.set(base, next);
    shapes.push({ id: element.id, label: `${base} ${next}` });
  }
  return shapes;
}

/** 그리기 직전에만 도형 테두리를 붙인다. 문서에는 도형 id만 남긴다. */
export function textWithShapeFlow<T extends El>(element: T, elements: readonly El[]): T {
  if (element.type !== "text" || !element.flowShapeId) return element;
  const shape = elements.find((candidate) => candidate.id === element.flowShapeId);
  const outline = shape ? outlineOf(shape) : null;
  if (!outline) return element;
  const painted = { ...element };
  paintOutlines.set(painted, outline);
  return painted;
}

export function readShapeFlowOutline(text: TextEl): readonly number[] | undefined {
  return paintOutlines.get(text);
}

/** 가로선이 다각형 안을 지나는 구간. 꼭짓점은 한 번만 센다. */
export function interiorSpansAtY(outline: readonly number[], y: number): InteriorSpan[] {
  const hits: number[] = [];
  const count = Math.floor(outline.length / 2);
  for (let index = 0; index < count - 1; index += 1) {
    const x0 = outline[index * 2] ?? 0;
    const y0 = outline[index * 2 + 1] ?? 0;
    const x1 = outline[(index + 1) * 2] ?? 0;
    const y1 = outline[(index + 1) * 2 + 1] ?? 0;
    if (y0 === y1) continue;
    const low = Math.min(y0, y1);
    const high = Math.max(y0, y1);
    if (y < low || y >= high) continue;
    const t = (y - y0) / (y1 - y0);
    hits.push(x0 + t * (x1 - x0));
  }
  hits.sort((left, right) => left - right);
  const spans: InteriorSpan[] = [];
  for (let index = 0; index + 1 < hits.length; index += 2) {
    const left = hits[index] ?? 0;
    const right = hits[index + 1] ?? 0;
    if (right - left > 0.5) spans.push({ left, right });
  }
  return spans;
}

function widestSpan(spans: readonly InteriorSpan[]): InteriorSpan | null {
  let best: InteriorSpan | null = null;
  for (const span of spans) {
    if (!best || span.right - span.left > best.right - best.left) best = span;
  }
  return best;
}

function outlineBounds(outline: readonly number[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const count = Math.floor(outline.length / 2);
  if (count < 3) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < count; index += 1) {
    const x = outline[index * 2] ?? 0;
    const y = outline[index * 2 + 1] ?? 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * 가로쓰기 글자를 닫힌 테두리 안에 흘린다.
 * 각 줄은 그 높이에서 가장 넓은 내부 구간에 두고, 구간이 글자보다 좁으면 다음 줄로 넘긴다.
 */
export function layoutTextInShape(
  text: string,
  outline: readonly number[],
  fontSize: number,
  letterSpacing = 0,
  lineHeight = 1,
): ShapeFlowLayout | null {
  const bounds = outlineBounds(outline);
  const lineHeightPx = fontSize * (Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1);
  if (!bounds || !text || !(fontSize > 0) || !(lineHeightPx > 0)) return null;
  const maxLines = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) / lineHeightPx));
  const lines: ShapeFlowLine[] = [];
  let lineIndex = 0;
  for (const paragraph of text.split("\n")) {
    const glyphs = Array.from(paragraph);
    let cursor = 0;
    while (cursor < glyphs.length && lineIndex < maxLines) {
      const y = bounds.minY + lineIndex * lineHeightPx;
      const span = widestSpan(interiorSpansAtY(outline, y + lineHeightPx * 0.5));
      const room = span ? span.right - span.left : 0;
      if (!span || room < 1) {
        lineIndex += 1;
        continue;
      }
      let width = 0;
      let taken = 0;
      while (cursor + taken < glyphs.length) {
        const next = glyphWidth(glyphs[cursor + taken] ?? "", fontSize, letterSpacing);
        if (taken > 0 && width + next > room) break;
        if (taken === 0 && next > room) break;
        width += next;
        taken += 1;
      }
      if (taken === 0) {
        lineIndex += 1;
        continue;
      }
      const lineText = glyphs.slice(cursor, cursor + taken).join("").trimEnd();
      cursor += taken;
      if (lineText) lines.push({ text: lineText, x: span.left, y, width: room });
      lineIndex += 1;
    }
    if (cursor < glyphs.length && lines.length > 0) {
      const last = lines[lines.length - 1]!;
      lines[lines.length - 1] = { ...last, text: `${last.text}${glyphs.slice(cursor).join("")}`.trim() };
    }
  }
  if (lines.length === 0) return null;
  return { originX: bounds.minX, originY: bounds.minY, lines };
}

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
