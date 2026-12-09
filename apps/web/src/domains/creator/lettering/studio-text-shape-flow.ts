import { wrapTextInCircle, wrapTextInTriangle } from "./studio-text-ellipse-flow";
import { closedShapeOutlinePoints } from "../vector/studio-stroke-knife";
import type { VectorSurgeryCommitPatch } from "../vector/studio-vector-surgery-pointer-session";
import type { DrawEl, El, TextEl } from "../studio-element-model";
import { glyphWidth } from "./studio-text-box-wrap";

const SHAPE_LABELS: Record<string, string> = {
  rect: "사각형",
  ellipse: "타원",
  triangle: "삼각형",
  polygon: "다각형",
  star: "별",
  freehand: "닫힌 윤곽",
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

/** 경로 밀기(`offset`) 등으로 변환된 `freehand`라도 시작·끝 정점이 닫힌 다각형이면 내부 조판 윤곽으로 인정한다. */
function closedFreehandOutlinePoints(stroke: DrawEl): readonly number[] | null {
  if (stroke.kind !== undefined && stroke.kind !== "freehand") return null;
  const pts = stroke.points;
  const count = Math.floor(pts.length / 2);
  if (count < 4) return null;
  const x0 = pts[0] ?? 0;
  const y0 = pts[1] ?? 0;
  const xLast = pts[(count - 1) * 2] ?? 0;
  const yLast = pts[(count - 1) * 2 + 1] ?? 0;
  const closeThreshold = Math.max(2, (stroke.strokeWidth ?? 2) * 0.85);
  if (Math.hypot(xLast - x0, yLast - y0) > closeThreshold) return null;
  if (xLast === x0 && yLast === y0) return pts;
  return [...pts, x0, y0];
}

function outlineOf(element: El): readonly number[] | null {
  if (element.type !== "draw") return null;
  return (
    closedShapeOutlinePoints(element.kind, element.points, {
      polygonSides: element.shapeParams?.polygonSides,
      starPoints: element.shapeParams?.starPoints,
      starInnerRatio: element.shapeParams?.starInnerRatio,
      cornerRadius: element.shapeParams?.cornerRadius,
    }) ?? closedFreehandOutlinePoints(element)
  );
}

/** 닫힌 도형만 고른다. 선과 화살표는 글자가 들어갈 면이 없다. */
export function listTextFlowShapes(elements: readonly El[]): { id: string; label: string }[] {
  const shapes: { id: string; label: string }[] = [];
  const counts = new Map<string, number>();
  for (const element of elements) {
    const outline = outlineOf(element);
    if (!outline) continue;
    const kind = element.type === "draw" ? (element.kind ?? "freehand") : undefined;
    const base = SHAPE_LABELS[kind ?? ""] ?? "도형";
    const next = (counts.get(base) ?? 0) + 1;
    counts.set(base, next);
    shapes.push({ id: element.id, label: `${base} ${next}` });
  }
  return shapes;
}

/** 그리기·SVG 직렬화 직전에만 도형 테두리를 붙인다. 문서에는 도형 id만 남긴다. */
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

/**
 * 칼 분할(`knife`)이나 벡터 수술 커밋으로 닫힌 도형이 제거·열린 획으로 전환될 때,
 * 해당 도형을 참조하던 `TextEl.flowShapeId`가 `없는 도형` 고아 상태로 풀려 조판이 무너지지 않도록
 * 분할 직전 도형 줄바꿈과 시작 좌표를 텍스트 요소에 비파괴 고정(bake)하거나 대체 닫힌 조각으로 재결합한다.
 */
export function reconcileTextElementsAfterVectorSurgery(
  elements: readonly El[],
  patch: Pick<VectorSurgeryCommitPatch, "changed" | "stale" | "removedIds" | "beforeStrokes" | "addedStrokes">,
): El[] {
  if (!patch.changed || patch.stale || patch.removedIds.length === 0) {
    return elements.slice();
  }
  const removedSet = new Set(patch.removedIds);
  const beforeMap = new Map<string, DrawEl>(patch.beforeStrokes.map((s) => [s.id, s]));

  const findReplacementClosedId = (removedId: string): string | null => {
    let bestId: string | null = null;
    let bestArea = -1;
    for (const added of patch.addedStrokes) {
      if (!added.id.startsWith(`${removedId}:`)) continue;
      const outline = outlineOf(added);
      const b = outline ? outlineBounds(outline) : null;
      if (!b) continue;
      const area = (b.maxX - b.minX) * (b.maxY - b.minY);
      if (area > bestArea) {
        bestArea = area;
        bestId = added.id;
      }
    }
    return bestId;
  };

  return elements.map((el) => {
    if (el.type !== "text" || !el.flowShapeId || !removedSet.has(el.flowShapeId)) {
      return el;
    }
    const replacementId = findReplacementClosedId(el.flowShapeId);
    if (replacementId) {
      return { ...el, flowShapeId: replacementId };
    }
    const priorShape = beforeMap.get(el.flowShapeId);
    const priorOutline = priorShape ? outlineOf(priorShape) : null;
    const baked = priorOutline
      ? layoutTextInShape(el.text, priorOutline, el.fontSize, el.letterSpacing ?? 0, el.lineHeight ?? 1)
      : null;
    if (!baked) {
      return { ...el, flowShapeId: undefined };
    }
    const maxLineWidth = Math.max(
      el.fontSize,
      ...baked.lines.map((line) => Math.ceil(line.width)),
    );
    return {
      ...el,
      flowShapeId: undefined,
      wrapInBox: false,
      x: Math.round(baked.originX * 100) / 100,
      y: Math.round(baked.originY * 100) / 100,
      width: maxLineWidth,
      text: baked.lines.map((line) => line.text).join("\n"),
    };
  });
}

/**
 * 혼합 문서 요소 배열(`El[]`)에 벡터 수술 커밋 패치를 적용하면서
 * 도형 참조 텍스트(`TextEl.flowShapeId`)의 닫힌 윤곽 보존·재결합·비파괴 베이크까지 원자적으로 수행한다.
 */
export function applyVectorSurgeryCommitPatchToElements(
  elements: readonly El[],
  patch: VectorSurgeryCommitPatch,
): El[] {
  if (!patch.changed || patch.stale) {
    return elements.slice();
  }
  const removed = new Set(patch.removedIds);
  const replaced = new Map<string, DrawEl>(
    patch.afterStrokes
      .filter((stroke) => patch.replacedIds.includes(stroke.id))
      .map((stroke) => [stroke.id, stroke]),
  );
  const patched: El[] = [];
  let insertedAdded = false;
  for (const el of elements) {
    if (el.type === "draw" && removed.has(el.id)) {
      if (!insertedAdded && patch.addedStrokes.length > 0) {
        patched.push(...patch.addedStrokes);
        insertedAdded = true;
      }
      continue;
    }
    if (el.type === "draw" && replaced.has(el.id)) {
      patched.push(replaced.get(el.id)!);
      continue;
    }
    patched.push(el);
  }
  if (!insertedAdded && patch.addedStrokes.length > 0) {
    patched.push(...patch.addedStrokes);
  }
  return reconcileTextElementsAfterVectorSurgery(patched, patch);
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
