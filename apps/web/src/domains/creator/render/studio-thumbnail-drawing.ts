/**
 * 목록용 썸네일의 획과 도형.
 *
 * 채운 면, 대칭 갈래, 도형의 꼭짓점과 화살촉은 캔버스와 같은 함수로 정한다. 굵기 변화, 붓 질감, 점선은 이 크기에서 보이지 않아 고른
 * 굵기의 선으로 그린다. 지우개는 지나간 자리만 만들고, 지우는 일은 `studio-thumbnail-erasure`가 맡는다.
 */
import { studioBrushSymmetryTransforms, transformStudioBrushSymmetryPoint } from "../brush/studio-brush-symmetry";
import {
  effectiveCornerRadius,
  lineArrowHeadGeoms,
  normalizeShapeParams,
  normalizeStrokeStyle,
  pathPointsToSvg,
  polygonPathPointsInBounds,
  starPathPoints,
} from "../brush/studio-stroke-shapes";

import { thumbFill } from "./studio-thumbnail-paint";
import { clampThumbStroke, downsamplePoints, flatPointsBounds, liftedStrokePath, pointsToSvg, sketchOutline } from "./studio-thumbnail-stroke";
import { round2 } from "./studio-thumbnail-transform";

import type { DrawEl } from "../studio-element-model";
import type { ThumbElement, ThumbNode } from "../studio-page-thumbs";

/** 획 하나에 쓰는 좌표 쌍의 수. 대칭 갈래가 많으면 모두 합쳐 `SYMMETRY_POINTS`쯤만 쓴다. */
const STROKE_POINTS = 24;
const SYMMETRY_POINTS = 96;
/** 채운 면의 둘레에 쓰는 좌표 쌍의 수. */
const OUTLINE_POINTS = 256;

function symmetricCopies(points: number[], symmetry: DrawEl["symmetry"]): number[][] {
  const transforms = studioBrushSymmetryTransforms(symmetry);
  if (transforms.length === 1) return [points];
  return transforms.map((transform) => {
    const copy: number[] = [];
    for (let index = 0; index + 1 < points.length; index += 2) copy.push(...transformStudioBrushSymmetryPoint(points[index]!, points[index + 1]!, transform));
    return copy;
  });
}

function pathOf(points: readonly number[], closing = ""): string {
  const corners: string[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) corners.push(`${round2(points[index]!)} ${round2(points[index + 1]!)}`);
  return `M ${corners.join(" L ")}${closing}`;
}

type Look = { readonly key: string; readonly stroke: string; readonly strokeWidth: number; readonly transform: null; readonly opacity: number };

function shapeNode(el: DrawEl, points: number[], look: Look): ThumbNode | null {
  const { x, y, w, h } = flatPointsBounds(points);
  const shape = normalizeShapeParams(el.shapeParams);
  const fill = el.fill ?? null;
  // 캔버스는 네모, 원, 별에만 그라데이션을 건다. 별은 별이 든 정사각형에 맞춘다.
  const side = Math.min(w, h);
  const graded = el.kind === "star" ? thumbFill(el.gradient, { x: x + (w - side) / 2, y: y + (h - side) / 2, width: side, height: side }, fill) : thumbFill(el.gradient, { x, y, width: w, height: h }, fill);
  switch (el.kind) {
    case "rect": return {
      kind: "rect", ...look, x, y, w: Math.max(0.1, w), h: Math.max(0.1, h), rx: effectiveCornerRadius(w, h, shape.cornerRadius), ...graded, fillOpacity: 1, dashed: false,
    };
    case "ellipse": return {
      kind: "ellipse", ...look, cx: round2(x + w / 2), cy: round2(y + h / 2), rx: Math.max(0.1, w / 2), ry: Math.max(0.1, h / 2), ...graded,
    };
    case "star": return { kind: "polygon", ...look, points: pathPointsToSvg(starPathPoints(x + w / 2, y + h / 2, side / 2, shape)), ...graded };
    case "triangle":
    case "polygon": return {
      kind: "polygon", ...look, points: pathPointsToSvg(polygonPathPointsInBounds(x, y, w, h, el.kind === "triangle" ? 3 : shape.polygonSides)), fill,
    };
    default: return null;
  }
}

/**
 * 지우개가 지나간 자리를 검게 그린 노드. 목록은 얇은 선을 `minStroke`까지 두껍게 그리므로 지우개도 그만큼 넓혀야 지운 선이 남지 않는다.
 * 그보다 얇은 지우개는 이 크기에서 보이지 않아 뺀다. 자유곡선 지우개는 캔버스처럼 속을 채우지 않는다.
 */
export function thumbEraserNodes(el: ThumbElement, minStroke: number): ThumbNode[] {
  const isShape = el.kind !== undefined && el.kind !== "freehand" && Boolean(el.fill);
  if (!isShape && (el.strokeWidth ?? 1) < minStroke) return [];
  return thumbDrawNodes({
    ...el, mode: "pen", stroke: "#000000", strokeWidth: (el.strokeWidth ?? 1) + minStroke, fill: isShape ? "#000000" : undefined, ...{ gradient: undefined },
  }, 0);
}

export function thumbDrawNodes(el: ThumbElement, minStroke: number): ThumbNode[] {
  const authored = el as unknown as DrawEl;
  const points = Array.isArray(el.points) ? el.points : [];
  const kind = el.kind ?? "freehand";
  const stroke = el.stroke ?? "#111111";
  const look: Look = { key: el.id, stroke, strokeWidth: clampThumbStroke(el.strokeWidth ?? 1, minStroke), transform: null, opacity: el.opacity ?? 1 };
  const solid = { ...look, fill: stroke, stroke: null, strokeWidth: 0 };
  const copies = symmetricCopies(points, authored.symmetry);
  const each = (draw: (copy: number[], key: string) => ThumbNode | null): ThumbNode[] =>
    copies.flatMap((copy, index) => draw(copy, index === 0 ? el.id : `${el.id}-copy-${index}`) ?? []);

  if (points.length < 4) {
    if (kind !== "freehand" || points.length !== 2 || look.strokeWidth <= 0) return [];
    const radius = look.strokeWidth / 2;
    return each(([cx = NaN, cy = NaN], key) =>
      Number.isFinite(cx) && Number.isFinite(cy) ? { kind: "ellipse", ...solid, key, cx, cy, rx: radius, ry: radius } : null);
  }
  if (kind === "rect" || kind === "ellipse" || kind === "star" || kind === "triangle" || kind === "polygon") {
    return each((copy, key) => shapeNode(authored, copy, { ...look, key }));
  }
  const { fill } = authored;
  if (kind === "freehand" && fill && points.length >= 6) {
    return each((copy, key) => ({
      kind: "path", ...look, key, d: pathOf(sketchOutline(copy, OUTLINE_POINTS), " Z"), fill, dashed: false,
      ...(authored.fillRule === "evenodd" ? { fillRule: "evenodd" } : {}),
    }));
  }

  const isLifted = el.outlineStroke?.engine === "croquis-capsule-outline";
  const share = Math.max(6, Math.min(STROKE_POINTS, Math.floor(SYMMETRY_POINTS / copies.length)));
  const paths = copies.flatMap((copy) =>
    (isLifted ? liftedStrokePath(copy, el.pressures) : null) ?? (copies.length > 1 ? pathOf(downsamplePoints(copy, share)) : []));
  const line: ThumbNode = paths.length > 0
    ? { kind: "path", ...look, d: paths.join(" "), fill: null, dashed: false }
    : { kind: "polyline", ...look, points: pointsToSvg(downsamplePoints(points, STROKE_POINTS)) };
  if (kind !== "line" && kind !== "arrow") return [line];

  const style = normalizeStrokeStyle(authored.strokeStyle);
  const heads = copies.flatMap((copy) =>
    lineArrowHeadGeoms(copy, kind === "arrow" ? { ...style, arrowStart: "none", arrowEnd: "arrow" } : style, look.strokeWidth));
  return [line, ...heads.map((head, index): ThumbNode => {
    const key = `${el.id}-head-${index}`;
    return head.kind === "dot"
      ? { kind: "ellipse", ...solid, key, cx: head.cx, cy: head.cy, rx: head.r, ry: head.r }
      : { kind: "polygon", ...solid, key, points: pathPointsToSvg(head.points) };
  })];
}
