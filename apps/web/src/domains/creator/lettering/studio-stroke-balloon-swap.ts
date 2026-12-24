/** 원고에서 획과 말풍선을 바꿔 끼운다. 편집기를 열 때 함께 받는 파일이라 모양 계산은 `studio-closed-stroke.ts`에 따로 둔다. */
import { studioDrawPaintBounds } from "../brush/studio-draw-paint-bounds";
import { groupOfItem, isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { isStudioClippedElement, isStudioEraseStroke } from "../layer/studio-layer-erase-scope";
import { containingPanel, visibleElBounds } from "../workspace/element-geometry";

import { reconcileTextElementsAfterVectorSurgery } from "./studio-text-shape-flow";

import type { DrawEl, El } from "../studio-element-model";

export type StudioStrokeBalloon = Extract<El, { type: "bubble" }>;

/** 획 대신 넣을 말풍선의 자리. */
export interface StrokeBalloonPlace {
  /** 이 차례의 요소 바로 위에 놓는다. */
  readonly above: number;
  /** 위에 남은 지우개 획이 말풍선의 대사와 테두리까지 지우는지. */
  readonly isErased: boolean;
}

function paintedBox(element: El) {
  // 대칭으로 그린 획의 반대쪽은 점에 없다.
  if (element.type === "draw" && element.symmetry) {
    const { x, y, width, height } = studioDrawPaintBounds(element);
    return { left: x, top: y, right: x + width, bottom: y + height };
  }
  const { x, y, w, h } = visibleElBounds(element);
  const edge = element.type === "draw" ? element.strokeWidth / 2 : 0;
  return { left: x - edge, top: y - edge, right: x + w + edge, bottom: y + h + edge };
}

/**
 * 선을 그린 뒤에 쓴 지우개는 그 차례에 들어간 말풍선의 대사까지 지운다. 그래서 같은 레이어의 지우개 위로 올린다.
 * 그 사이에 그린 그림을 말풍선이 가리거나 클리핑이 달라지면 제자리에 둔다.
 */
export function strokeBalloonPlace(elements: readonly El[], groups: readonly LayerGroup[], stroke: DrawEl): StrokeBalloonPlace {
  const index = elements.indexOf(stroke);
  if (index < 0) return { above: index, isErased: false };
  const box = paintedBox(stroke);
  const isTouching = (element: El): boolean => {
    if (isEffectivelyHidden(element, groups)) return false;
    const other = paintedBox(element);
    return other.left < box.right && other.right > box.left && other.top < box.bottom && other.bottom > box.top;
  };
  const foldersOf = (element: El): readonly string[] => {
    const group = groupOfItem(element, groups);
    return (group && studioCompositePathOf(group)?.map(({ id }) => id)) ?? [];
  };
  // 한 장으로 합친 레이어의 지우개는 그 장에 먼저 그린 것만 지운다. 다른 레이어가 끼면 장도 나뉜다.
  const erasesStroke = (at: number): boolean => {
    const sheet = foldersOf(elements[at]!);
    return elements.slice(index, at).every((element) => { const path = foldersOf(element); return sheet.every((id, depth) => path[depth] === id); });
  };
  const erasers = elements.flatMap((element, at) => (at > index && isStudioEraseStroke(element) && isTouching(element) && erasesStroke(at) ? [at] : []));
  const last = erasers.at(-1);
  if (last === undefined) return { above: index, isErased: false };
  const canRise = erasers.every((at) => elements[at]!.groupId === stroke.groupId)
    && ![stroke, elements[index + 1], elements[last + 1]].some((element) => element && isStudioClippedElement(element))
    && !elements.slice(index + 1, last).some((element) => !isStudioEraseStroke(element) && isTouching(element));
  return canRise ? { above: last, isErased: false } : { above: index, isErased: true };
}

/** 획 대신 말풍선을 넣은 요소 목록. 그사이 획이 바뀌었거나 잠겼으면 null이다. */
export function replaceStrokeWithBalloon(
  elements: readonly El[], groups: LayerGroup[], stroke: DrawEl, balloon: StudioStrokeBalloon,
): El[] | null {
  const current = elements.find((element) => element.id === stroke.id);
  if (!current || current !== stroke || isEffectivelyLocked(current, groups)) return null;
  const { above } = strokeBalloonPlace(elements, groups, stroke);
  // 컷은 요소의 한가운데로 정하는데 말풍선은 대사 자리만 잰다. 컷 밖까지 보이던 꼬리가 말풍선이 되면서 잘리지 않게 한다.
  const isNewlyClipped = !containingPanel(stroke, elements) && containingPanel(balloon, elements) !== null;
  const placed = isNewlyClipped ? { ...balloon, noClip: true } : balloon;
  const next = elements.flatMap((element, at) => [...(element === current ? [] : [element]), ...(at === above ? [placed] : [])]);
  // 이 획 안에 흘리던 글은 보이던 줄 그대로 남긴다.
  return reconcileTextElementsAfterVectorSurgery(next, {
    changed: true, stale: false, removedIds: [stroke.id], beforeStrokes: [stroke], addedStrokes: [],
  });
}
