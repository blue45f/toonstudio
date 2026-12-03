import { reorderLayerItem, reorderLayerSelection } from "../studio-layers";
import type { LayerItemReorderDirection } from "../studio-layers";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioLayerReorderEdgeItem {
  readonly id: string;
  readonly zIndex: number;
  readonly groupId?: string;
}

export interface StudioLayerReorderEdges {
  readonly top: boolean;
  readonly bottom: boolean;
  /** 한 개를 옮길 때 그룹 안에서만 움직이는지(그룹 자식). 안내 문구를 고르는 데 쓴다. */
  readonly scope: "group" | "all";
}

const COPY_SCOPE = "studioLayerReorderEdges";

/** 화면 목록(앞→뒤 또는 아무 순서)을 문서 순서(뒤→앞, 배열 끝이 맨 위)로 되돌린다. */
function backToFront<T extends StudioLayerReorderEdgeItem>(items: readonly T[]): T[] {
  return items
    .map((item, sourceIndex) => ({ item, sourceIndex }))
    .sort((left, right) => left.item.zIndex - right.item.zIndex || right.sourceIndex - left.sourceIndex)
    .map(({ item }) => item);
}

/**
 * 실제 이동 함수(`move-item` → reorderLayerItem, `reorder-items` → reorderLayerSelection)를 그대로 돌려
 * 순서가 바뀌는지 본다. 바뀌지 않으면 그 방향 끝이다. 그룹 블록을 건너는 경우·그룹 안 끝을 모두 맞게 판정한다.
 */
export function studioLayerReorderWouldMove(
  items: readonly StudioLayerReorderEdgeItem[],
  ids: readonly string[],
  direction: LayerItemReorderDirection,
  mode: "item" | "selection",
): boolean {
  const order = backToFront(items);
  if (ids.length === 0) return false;
  const next = mode === "item" ? reorderLayerItem(order, ids[0]!, direction) : reorderLayerSelection(order, ids, direction);
  return next !== order;
}

export function studioLayerReorderEdges(
  items: readonly StudioLayerReorderEdgeItem[],
  ids: readonly string[],
  mode: "item" | "selection",
): StudioLayerReorderEdges {
  const self = mode === "item" ? items.find((item) => item.id === ids[0]) : undefined;
  return {
    top: !studioLayerReorderWouldMove(items, ids, "forward", mode),
    bottom: !studioLayerReorderWouldMove(items, ids, "backward", mode),
    scope: self?.groupId !== undefined ? "group" : "all",
  };
}

/** 더 옮길 수 없을 때 이유. 버튼 툴팁과 낭독이 같은 말을 쓴다. */
export function studioLayerReorderEdgeMessage(scope: StudioLayerReorderEdges["scope"], direction: "up" | "down"): string {
  if (scope === "group") {
    return direction === "up"
      ? translateBilingualPair(COPY_SCOPE, "이미 그룹 맨 위예요", "Already at the top of the group")
      : translateBilingualPair(COPY_SCOPE, "이미 그룹 맨 아래예요", "Already at the bottom of the group");
  }
  return direction === "up"
    ? translateBilingualPair(COPY_SCOPE, "이미 맨 위예요", "Already at the top")
    : translateBilingualPair(COPY_SCOPE, "이미 맨 아래예요", "Already at the bottom");
}

/** 그 방향으로 옮겨지지 않으면 이유(낭독용), 옮겨지면 null. */
export function studioLayerReorderBlockedMessage(
  items: readonly StudioLayerReorderEdgeItem[],
  ids: readonly string[],
  direction: LayerItemReorderDirection,
  mode: "item" | "selection",
): string | null {
  if (studioLayerReorderWouldMove(items, ids, direction, mode)) return null;
  const self = mode === "item" ? items.find((item) => item.id === ids[0]) : undefined;
  return studioLayerReorderEdgeMessage(self?.groupId !== undefined ? "group" : "all", direction === "forward" || direction === "front" ? "up" : "down");
}
