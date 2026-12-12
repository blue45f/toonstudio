import { wrapTextInCircle, wrapTextInTriangle } from "./studio-text-ellipse-flow";
import { readDialogueRubySpans } from "./studio-dialogue-ruby-layout";
import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";
import { closedShapeOutlinePoints } from "../vector/studio-stroke-knife";
import type { VectorSurgeryCommitPatch } from "../vector/studio-vector-surgery-pointer-session";
import type { DrawEl, El, TextEl } from "../studio-element-model";
import { layoutTextInShape, outlineBounds } from "./studio-text-shape-layout";

export { interiorSpansAtY, layoutTextInShape, type ShapeFlowLayout, type ShapeFlowLine } from "./studio-text-shape-layout";

export interface TextFlowShapeOption {
  readonly id: string;
  readonly kind: NonNullable<DrawEl["kind"]>;
  readonly number: number;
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
  if (element.type !== "draw" || element.mode === "eraser") return null;
  return closedShapeOutlinePoints(element.kind, element.points, element.shapeParams) ?? closedFreehandOutlinePoints(element);
}

/** 닫힌 도형만 고른다. 선과 화살표는 글자가 들어갈 면이 없다. */
export function listTextFlowShapes(elements: readonly El[]): TextFlowShapeOption[] {
  const shapes: TextFlowShapeOption[] = [];
  const counts = new Map<TextFlowShapeOption["kind"], number>();
  for (const element of elements) {
    if (element.type !== "draw" || !outlineOf(element)) continue;
    const kind = element.kind ?? "freehand";
    const number = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, number);
    shapes.push({ id: element.id, kind, number });
  }
  return shapes;
}

export function getTextShapeFlowState(text: TextEl, flowShapes: readonly TextFlowShapeOption[]) {
  const unavailable = text.vertical === true || Boolean(readDialogueRubySpans(text.rubySpans))
    || Boolean(text.textPath && !isFlatTextPath(normalizeTextPath(text.textPath)));
  const hasShape = Boolean(text.flowShapeId);
  const missing = hasShape && !flowShapes.some((shape) => shape.id === text.flowShapeId);
  return { unavailable, missing, linked: hasShape && !missing && !unavailable };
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
    let bestArea = 0;
    let secondArea = 0;
    for (const added of patch.addedStrokes) {
      if (!added.id.startsWith(`${removedId}:`)) continue;
      const outline = outlineOf(added);
      const b = outline ? outlineBounds(outline) : null;
      if (!b) continue;
      const area = (b.maxX - b.minX) * (b.maxY - b.minY);
      if (area > bestArea) {
        secondArea = bestArea;
        bestArea = area;
        bestId = added.id;
      } else if (area > secondArea) {
        secondArea = area;
      }
    }
    // 대칭으로 자른 조각의 좌표 오차나 순서에 따라 대사 위치가 달라지지 않게 한다.
    return bestArea - secondArea > bestArea * 1e-9 ? bestId : null;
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
      ? layoutTextInShape(el.text, priorOutline, el.fontSize, el.letterSpacing ?? 0, el.lineHeight ?? 1, {
          fontFamily: el.font, fontStyle: el.fontStyle,
        })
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
      x: Math.round((baked.originX + (el.flowShiftX ?? 0)) * 100) / 100,
      y: Math.round((baked.originY + (el.flowShiftY ?? 0)) * 100) / 100,
      flowShiftX: undefined,
      flowShiftY: undefined,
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
