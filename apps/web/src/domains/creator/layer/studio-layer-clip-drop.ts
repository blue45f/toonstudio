/** 레이어를 다른 레이어에 떨어뜨려 클리핑한다. 떨어질 자리의 판정은 `studio-layer-drag.ts`가 한다. */

import { isStudioElementClipped, studioClipPatch } from "./studio-clip-base";
import {
  groupItems,
  removeItemsFromGroups,
  reorderLayerSelectionToTarget,
  type LayerGroup,
  type LayerItemLike,
} from "./layers";

/**
 * 드래그한 레이어들을 대상 레이어 바로 위(FRONT 쪽)로 옮기고 클리핑으로 연결한다.
 * 그룹 경계를 보존하며, 변경 사항이 없으면 입력 배열 참조를 그대로 반환한다.
 */
export function applyStudioLayerClipDrop<
  T extends LayerItemLike & { clipBelow?: boolean },
>(
  elements: T[],
  groups: readonly LayerGroup[],
  ids: readonly string[],
  targetId: string,
  targetGroupId: string | null
): T[] {
  const byId = new Map(elements.map((item) => [item.id, item]));
  const target = byId.get(targetId);
  if (!target || target.type === "frame") return elements;

  const requestedIds = [...new Set(ids)].filter((id) => {
    if (id === targetId) return false;
    const item = byId.get(id);
    return item !== undefined && item.type !== "frame";
  });
  if (requestedIds.length === 0) return elements;

  let next = elements;
  const resolvedGroupId = targetGroupId ?? target.groupId ?? null;
  if (resolvedGroupId !== null) {
    if (!groups.some((group) => group.id === resolvedGroupId)) return elements;
    next = groupItems(next, requestedIds, resolvedGroupId);
    next = reorderLayerSelectionToTarget(next, requestedIds, targetId, "front", {
      kind: "siblings",
      groupId: resolvedGroupId,
    });
  } else {
    next = removeItemsFromGroups(next, requestedIds);
    next = reorderLayerSelectionToTarget(next, requestedIds, targetId, "front");
  }

  const clipIdSet = new Set(requestedIds);
  let flagChanged = false;
  const clipped = next.map((item) => {
    if (!clipIdSet.has(item.id) || isStudioElementClipped(item)) return item;
    flagChanged = true;
    return { ...item, ...studioClipPatch(item, true) };
  });

  const orderChanged =
    clipped.length !== elements.length ||
    clipped.some((item, index) => item !== elements[index]);
  return orderChanged || flagChanged ? clipped : elements;
}
