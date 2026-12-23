/** 선택을 시계 방향으로 90° 돌리거나 가로로 기울인다. 캔버스의 회전 손잡이와 같은 계산을 쓴다. */

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { studioDrawShapeIsBoundsDerived, studioDrawSymmetryIsMirrored } from "../brush/studio-draw-object-transform";
import { elBounds } from "../workspace/element-geometry";
import { clampSkewDeg, skewDegToKonva } from "../workspace/skew";
import { planStudioSelectionTransformCommit } from "./selection-transform-commit";
import { rotateBoxOriginAboutCentre } from "./selection-transform-contract";

import type { El, FrameEl } from "../studio-element-model";

export type StudioSelectionTurnPlan =
  | { readonly kind: "changed"; readonly next: El[] }
  | { readonly kind: "refused"; readonly why: "kind" | "limit"; readonly reason: string };

interface Point { readonly x: number; readonly y: number }

const SHEAR_STEP_DEG = 15;
const say = (ko: string, en: string): string => translateBilingualPair("studio.selectionTransform", ko, en);
const cannotTurn = (): StudioSelectionTurnPlan => ({
  kind: "refused", why: "kind",
  reason: say("별·세모·다각형과 대칭으로 그린 선은 돌릴 수 없어요. 빼고 골라 주세요.", "Stars, triangles, polygons and mirrored strokes can't be turned. Leave them out of the selection."),
});

/** 놓은 요소 안의 점이 원고에서 놓이는 곳. 요소는 (x, y)를 축으로 돌고 기울어 있다. */
function onPage(element: Exclude<El, { type: "draw" | "adjustment" }>, localX: number, localY: number): Point {
  const { rotation = 0, skewX = 0, skewY = 0 } = element as { rotation?: number; skewX?: number; skewY?: number };
  const x = localX + skewDegToKonva(skewX) * localY, y = localY + skewDegToKonva(skewY) * localX;
  const radians = (rotation * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  return { x: element.x + x * cos - y * sin, y: element.y + x * sin + y * cos };
}

/** 고른 요소가 원고에서 차지하는 칸. 이미 돌아간 요소도 보이는 자리로 잰다. */
function shownBox(targets: readonly El[]) {
  const xs: number[] = [], ys: number[] = [];
  for (const element of targets) {
    if (element.type === "adjustment") continue;
    const { x, y, w, h } = elBounds(element);
    const pad = element.type === "draw" ? Math.max(1, element.strokeWidth / 2 || 1) : 0;
    const corners = element.type === "draw"
      ? [{ x: x - pad, y: y - pad }, { x: x + w + pad, y: y + h + pad }]
      : [onPage(element, 0, 0), onPage(element, w, 0), onPage(element, w, h), onPage(element, 0, h)];
    for (const corner of corners) { xs.push(corner.x); ys.push(corner.y); }
  }
  if (xs.length === 0) return null;
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const turnClockwise = (point: Point, centre: Point): Point => ({ x: centre.x - (point.y - centre.y), y: centre.y + (point.x - centre.x) });

function mapPoints(points: readonly number[], map: (point: Point) => Point): number[] {
  const mapped: number[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const { x, y } = map({ x: points[index]!, y: points[index + 1]! });
    mapped.push(x, y);
  }
  return mapped;
}

/** 컷은 각도를 저장하지 않는다. 폭과 높이를 바꾸고 꼭짓점을 돌린다. */
function turnFrame(frame: FrameEl, centre: Point): FrameEl {
  const { x, y } = turnClockwise({ x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }, centre);
  const vertex = (point: Point): Point => ({ x: frame.height - point.y, y: point.x });
  return {
    ...frame,
    x: x - frame.height / 2, y: y - frame.width / 2, width: frame.height, height: frame.width,
    ...(frame.points ? { points: mapPoints(frame.points, vertex) } : {}),
    ...(frame.editableFrame
      ? { editableFrame: { ...frame.editableFrame, vertices: frame.editableFrame.vertices.map((point) => ({ ...point, ...vertex(point) })) } }
      : {}),
  };
}

export function planStudioSelectionQuarterTurn(elements: readonly El[], selectedIds: readonly string[]): StudioSelectionTurnPlan {
  const selected = new Set(selectedIds);
  const targets = elements.filter((element) => selected.has(element.id) && element.type !== "adjustment");
  const box = shownBox(targets);
  if (!box) return cannotTurn();
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const turned = new Map<string, El>();
  const rest: string[] = [];
  for (const element of targets) {
    if (element.type === "frame") turned.set(element.id, turnFrame(element, centre));
    // 네모와 타원은 두 꼭짓점으로 그린다. 90°는 꼭짓점만 돌려도 정확하다.
    else if (element.type === "draw" && (element.kind === "rect" || element.kind === "ellipse") && !studioDrawSymmetryIsMirrored(element.symmetry)) {
      turned.set(element.id, { ...element, points: mapPoints(element.points, (point) => turnClockwise(point, centre)) });
    } else rest.push(element.id);
  }
  if (rest.length > 0) {
    const plan = planStudioSelectionTransformCommit({
      elements: [...elements], selectedIds: rest, sourceBounds: box, targetBounds: rotateBoxOriginAboutCentre(box, 90), rotationDeg: 90, isLocked: () => false,
    });
    if (plan.kind === "unchanged") return cannotTurn();
    for (const element of plan.next) if (rest.includes(element.id)) turned.set(element.id, element);
  }
  return { kind: "changed", next: elements.map((element) => turned.get(element.id) ?? element) };
}

/** 가로로 15° 기울인다. 기울기를 저장할 수 있는 글자·효과음·그림과, 점으로 이루어진 선만 된다. */
export function planStudioSelectionShear(elements: readonly El[], selectedIds: readonly string[]): StudioSelectionTurnPlan {
  const selected = new Set(selectedIds);
  const targets = elements.filter((element) => selected.has(element.id));
  const box = shownBox(targets);
  const slants = (element: El) => (element.type === "draw"
    ? !studioDrawShapeIsBoundsDerived(element.kind) && !studioDrawSymmetryIsMirrored(element.symmetry)
    : element.type === "text" || element.type === "sticker" || element.type === "image");
  if (!box || !targets.every(slants)) {
    return { kind: "refused", why: "kind", reason: say("글자, 효과음, 그림, 선만 기울일 수 있어요.", "Only text, sound effects, images and strokes can be slanted.") };
  }
  const centreY = box.y + box.height / 2;
  const slope = skewDegToKonva(SHEAR_STEP_DEG);
  const slanted = new Map<string, El>();
  for (const element of targets) {
    if (element.type === "draw") {
      slanted.set(element.id, { ...element, points: mapPoints(element.points, ({ x, y }) => ({ x: x + slope * (y - centreY), y })) });
      continue;
    }
    if (element.type !== "text" && element.type !== "sticker" && element.type !== "image") continue;
    const skewX = clampSkewDeg((element.skewX ?? 0) + SHEAR_STEP_DEG);
    if (skewX === (element.skewX ?? 0)) {
      return { kind: "refused", why: "limit", reason: say("더 기울일 수 없어요 · 가로 기울임은 60°까지예요", "Can't slant any further · The limit is 60°") };
    }
    // 요소는 왼쪽 위를 축으로 기운다. 가운데가 제자리에 있게 되돌리고, 여러 개를 골랐으면 선택의 가운데를 기준으로 민다.
    const { w, h } = elBounds(element);
    const before = onPage(element, w / 2, h / 2), after = onPage({ ...element, skewX }, w / 2, h / 2);
    slanted.set(element.id, {
      ...element,
      x: element.x + before.x - after.x + slope * (before.y - centreY), y: element.y + before.y - after.y,
      skewX: skewX === 0 ? undefined : skewX,
    });
  }
  return { kind: "changed", next: elements.map((element) => slanted.get(element.id) ?? element) };
}
