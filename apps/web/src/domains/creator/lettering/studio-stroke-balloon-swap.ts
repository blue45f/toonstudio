/** 원고에서 획과 말풍선을 바꿔 끼운다. 편집기를 열 때 함께 받는 파일이라 모양 계산은 `studio-closed-stroke.ts`에 따로 둔다. */
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";

import { reconcileTextElementsAfterVectorSurgery } from "./studio-text-shape-flow";

import type { DrawEl, El } from "../studio-element-model";

export type StudioStrokeBalloon = Extract<El, { type: "bubble" }>;

/** 획이 있던 차례에 말풍선을 넣은 요소 목록. 그사이 획이 바뀌었거나 잠겼으면 null이다. */
export function replaceStrokeWithBalloon(
  elements: readonly El[], groups: LayerGroup[], stroke: DrawEl, balloon: StudioStrokeBalloon,
): El[] | null {
  const current = elements.find((element) => element.id === stroke.id);
  if (!current || current !== stroke || isEffectivelyLocked(current, groups)) return null;
  const next = elements.map((element) => (element === current ? balloon : element));
  // 이 획 안에 흘리던 글은 보이던 줄 그대로 남긴다.
  return reconcileTextElementsAfterVectorSurgery(next, {
    changed: true, stale: false, removedIds: [stroke.id], beforeStrokes: [stroke], addedStrokes: [],
  });
}
