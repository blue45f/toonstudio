/**
 * `.clip` 채움 객체와 말풍선의 안쪽을 색칠한 도형으로 바꾼다.
 *
 * 무엇으로 칠하는지는 게이트웨이의 규칙(`clipVectorFillPaint`)을 따른다. 둘레는 곡선에서 거의 벗어나지 않게 나눈 꺾은선이고, 스스로 겹친 자리는 CSP처럼
 * 비운다(짝홀 규칙).
 */
import type { ClipFillStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-fill-style";
import type { ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { CLIP_FILL_COMPOSITE, clipVectorFillComposite, clipVectorFillPaint } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-paint";
import { clipVectorPolyline, isClipVectorPathFinite } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-path";
import type { DrawEl } from "../studio-element-model";
import { CLIP_PAGE_TOLERANCE, clipPagePath, simplifyClipInk, type ClipPagePlacement } from "./clip-ink";
import type { ClipVectorBudget } from "./clip-stroke-convert";

export interface ClipFillContext extends ClipPagePlacement {
  /** 문서에서 읽은 채움 설정. 읽지 않았으면 null이고, 보통 색칠로 본다. */
  readonly fillStyles: ReadonlyMap<number, ClipFillStyle> | null;
  readonly budget: ClipVectorBudget;
  /** 원본의 색을 화면에 보이는 색으로 바꿔 적는다. */
  readonly colorOf: (color: ClipRgb) => string;
}

export interface ClipFillShape {
  /** 둘레(페이지 px, x와 y가 번갈아 온다). 첫 점을 끝에서 되풀이하지 않는다. */
  readonly points: readonly number[];
  readonly color: string;
  /** 불투명도(0~1). 레이어의 불투명도는 들어 있지 않다. */
  readonly opacity: number;
}

const NOTE = {
  erase: "아래를 지우는 채움은 가져오지 못했어요.",
  broken: "좌표가 잘못된 도형은 가져오지 못했어요.",
  tooMany: "도형이 너무 많거나 복잡해 일부를 가져오지 못했어요.",
} as const;

/** 도형 하나에서 나누는 꼭짓점의 최대. */
const MAX_SHAPE_VERTICES = 262_144;

/**
 * 객체의 안쪽을 칠하는 도형. 칠하지 않는 객체면 null이다. `main`은 말풍선이면 `clipMainBalloons`가 정한 주 말풍선이고, 채움 객체면 자신이다. 칠해야
 * 하는데 옮기지 못했으면 `notes`에 이유를 더한다.
 */
export function clipFillShape(object: ClipVectorObject, main: ClipVectorObject, context: ClipFillContext, notes: Set<string>): ClipFillShape | null {
  const paint = clipVectorFillPaint(object, main);
  if (paint === null || !(paint.opacity > 0)) return null;
  const style = context.fillStyles?.get(paint.fillStyleId);
  // 설정을 찾지 못하면 CSP도 칠하지 않는다.
  if (context.fillStyles !== null && style === undefined) return null;
  if (style !== undefined && clipVectorFillComposite(object, style) === CLIP_FILL_COMPOSITE.erase) {
    notes.add(NOTE.erase);
    return null;
  }
  if (!isClipVectorPathFinite(object)) {
    notes.add(NOTE.broken);
    return null;
  }
  const path = clipVectorPolyline(object, CLIP_PAGE_TOLERANCE / context.scale, MAX_SHAPE_VERTICES);
  const outline = path === null ? null : simplifyClipInk(clipPagePath(path, context));
  if (outline === null || outline.x.length > context.budget.vertices) {
    notes.add(NOTE.tooMany);
    return null;
  }
  const last = outline.x.length - 1;
  const count = last > 0 && outline.x[0] === outline.x[last] && outline.y[0] === outline.y[last] ? last : last + 1;
  if (count < 3) return null;
  context.budget.vertices -= count;
  const points: number[] = [];
  for (let index = 0; index < count; index += 1) points.push(Math.round(outline.x[index]! * 100) / 100, Math.round(outline.y[index]! * 100) / 100);
  return { points, color: context.colorOf(paint.color), opacity: Math.min(1, paint.opacity) };
}

/** 색칠한 도형의 칸. 이미 곡선을 나눈 둘레라, 그릴 때 다시 다듬지 않게 표본 간격을 적는다. */
export function clipFillDrawFields(
  shape: ClipFillShape,
): Pick<DrawEl, "type" | "mode" | "points" | "stroke" | "strokeWidth" | "fill" | "fillRule" | "sampleSpacing"> {
  return {
    type: "draw",
    mode: "pen",
    points: [...shape.points],
    stroke: "transparent",
    strokeWidth: 1,
    fill: shape.color,
    fillRule: "evenodd",
    sampleSpacing: 1,
  };
}
