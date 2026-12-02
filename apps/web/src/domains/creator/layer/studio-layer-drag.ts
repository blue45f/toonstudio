import {
  groupItems,
  removeItemsFromGroups,
  reorderLayerSelectionToTarget,
  type LayerGroup,
  type LayerItemLike,
  type LayerItemReorderDirection,
  type LayerSelectionDropSide,
} from "../studio-layers";

export interface StudioLayerDragItemLike {
  id: string;
  groupId?: string;
}

export type StudioLayerDragSourceGroup = string | null | "mixed";

/** 일반 레이어 행의 3존 드롭 구분: 상단 30%(앞), 중앙 40%(클리핑 연결), 하단 30%(뒤). */
export type StudioLayerItemDropZone = "before" | "clip-to-target" | "after";

export const STUDIO_LAYER_DROP_BEFORE_RATIO = 0.3;
export const STUDIO_LAYER_DROP_AFTER_RATIO = 0.7;

export type StudioLayerDragPayload =
  | {
      kind: "items";
      ids: readonly string[];
      sourceGroupId: StudioLayerDragSourceGroup;
      label: string;
    }
  | {
      kind: "group";
      ids: readonly string[];
      groupId: string;
      sourceGroupId: string;
      label: string;
    };

export type StudioLayerDropIntent =
  | {
      kind: "around";
      mode: "units" | "to-root";
      targetKey: string;
      targetId: string;
      side: LayerSelectionDropSide;
    }
  | {
      kind: "around";
      mode: "within-group" | "into-group";
      targetKey: string;
      targetId: string;
      side: LayerSelectionDropSide;
      groupId: string;
    }
  | {
      kind: "into-group";
      targetKey: string;
      groupId: string;
    }
  | {
      kind: "clip-to-target";
      targetKey: string;
      targetId: string;
      targetGroupId: string | null;
    };

export function studioLayerDragSourceGroup(
  items: readonly StudioLayerDragItemLike[],
  ids: readonly string[]
): StudioLayerDragSourceGroup {
  const requested = new Set(ids);
  let found = false;
  let common: string | null = null;
  for (const item of items) {
    if (!requested.has(item.id)) continue;
    const next = item.groupId ?? null;
    if (!found) {
      common = next;
      found = true;
      continue;
    }
    if (common !== next) return "mixed";
  }
  return common;
}

export function studioLayerDropSideFromPointer(
  clientY: number,
  top: number,
  height: number
): LayerSelectionDropSide {
  const safeHeight = Number.isFinite(height) ? Math.max(1, height) : 1;
  const safeTop = Number.isFinite(top) ? top : 0;
  const safeY = Number.isFinite(clientY) ? clientY : safeTop + safeHeight / 2;
  return safeY < safeTop + safeHeight / 2 ? "front" : "back";
}

/** 정규화된 행 내부 Y 위치(0..1)를 3존 드롭 구간(상단 30% · 중앙 40% · 하단 30%)으로 매핑한다. */
export function studioLayerDropZoneFromRelativeY(relativeY: number): StudioLayerItemDropZone {
  const safe = Number.isFinite(relativeY) ? Math.max(0, Math.min(1, relativeY)) : 0.5;
  if (safe < STUDIO_LAYER_DROP_BEFORE_RATIO) return "before";
  if (safe > STUDIO_LAYER_DROP_AFTER_RATIO) return "after";
  return "clip-to-target";
}

/** 포인터 Y 좌표와 대상 행 사각형으로부터 3존 드롭 구간을 계산한다. */
export function studioLayerDropZoneFromPointer(
  clientY: number,
  top: number,
  height: number
): StudioLayerItemDropZone {
  const safeHeight = Number.isFinite(height) ? Math.max(1, height) : 1;
  const safeTop = Number.isFinite(top) ? top : 0;
  const safeY = Number.isFinite(clientY) ? clientY : safeTop + safeHeight / 2;
  return studioLayerDropZoneFromRelativeY((safeY - safeTop) / safeHeight);
}

export function resolveStudioLayerItemDropIntent(input: {
  payload: StudioLayerDragPayload;
  targetKey: string;
  targetId: string;
  targetGroupId: string | null;
  side: LayerSelectionDropSide;
  /** 3존 드롭 구간(지정하거나 `relativeY`를 주면 중앙 40%에서 클리핑 슬롯을 활성화한다). */
  zone?: StudioLayerItemDropZone;
  relativeY?: number;
  /** 대상 레이어가 클리핑 기준이 될 수 있는지 여부(기본 true). */
  canClipToTarget?: boolean;
}): StudioLayerDropIntent | null {
  const { payload, targetKey, targetId, targetGroupId } = input;
  if (payload.ids.includes(targetId)) return null;

  const resolvedZone =
    input.zone ??
    (input.relativeY !== undefined ? studioLayerDropZoneFromRelativeY(input.relativeY) : null);

  if (
    resolvedZone === "clip-to-target" &&
    payload.kind === "items" &&
    input.canClipToTarget !== false
  ) {
    return {
      kind: "clip-to-target",
      targetKey,
      targetId,
      targetGroupId,
    };
  }

  const side: LayerSelectionDropSide =
    resolvedZone === "before"
      ? "front"
      : resolvedZone === "after"
        ? "back"
        : input.relativeY !== undefined
          ? input.relativeY < 0.5
            ? "front"
            : "back"
          : input.side;

  if (payload.kind === "group") {
    if (targetGroupId === payload.groupId) return null;
    return { kind: "around", mode: "units", targetKey, targetId, side };
  }

  if (payload.sourceGroupId === "mixed") {
    return { kind: "around", mode: "units", targetKey, targetId, side };
  }

  if (targetGroupId !== null) {
    return payload.sourceGroupId === targetGroupId
      ? {
          kind: "around",
          mode: "within-group",
          targetKey,
          targetId,
          side,
          groupId: targetGroupId,
        }
      : {
          kind: "around",
          mode: "into-group",
          targetKey,
          targetId,
          side,
          groupId: targetGroupId,
        };
  }

  return typeof payload.sourceGroupId === "string"
    ? { kind: "around", mode: "to-root", targetKey, targetId, side }
    : { kind: "around", mode: "units", targetKey, targetId, side };
}

export function resolveStudioLayerGroupDropIntent(input: {
  payload: StudioLayerDragPayload;
  targetKey: string;
  targetGroupId: string;
  targetId: string | null;
  relativeY: number;
}): StudioLayerDropIntent | null {
  const { payload, targetKey, targetGroupId, targetId } = input;
  const safeRelativeY = Number.isFinite(input.relativeY) ? input.relativeY : 0.5;
  const relativeY = Math.max(0, Math.min(1, safeRelativeY));
  if (payload.kind === "group" && payload.groupId === targetGroupId) return null;

  const centerDrop = relativeY >= 0.28 && relativeY <= 0.72;
  if (
    payload.kind === "items" &&
    payload.sourceGroupId !== "mixed" &&
    payload.sourceGroupId !== targetGroupId &&
    centerDrop
  ) {
    return { kind: "into-group", targetKey, groupId: targetGroupId };
  }
  if (!targetId) return null;

  const side: LayerSelectionDropSide = relativeY < 0.5 ? "front" : "back";
  if (payload.kind === "group") {
    return { kind: "around", mode: "units", targetKey, targetId, side };
  }
  if (payload.sourceGroupId === targetGroupId) return null;
  if (payload.sourceGroupId === "mixed") {
    return { kind: "around", mode: "units", targetKey, targetId, side };
  }
  return typeof payload.sourceGroupId === "string"
    ? { kind: "around", mode: "to-root", targetKey, targetId, side }
    : { kind: "around", mode: "units", targetKey, targetId, side };
}

export function studioLayerDropIntentEqual(
  left: StudioLayerDropIntent | null,
  right: StudioLayerDropIntent | null
): boolean {
  if (left === right) return true;
  if (!left || !right || left.kind !== right.kind) return false;
  if (left.kind === "into-group" && right.kind === "into-group") {
    return left.targetKey === right.targetKey && left.groupId === right.groupId;
  }
  if (left.kind === "clip-to-target" && right.kind === "clip-to-target") {
    return (
      left.targetKey === right.targetKey &&
      left.targetId === right.targetId &&
      left.targetGroupId === right.targetGroupId
    );
  }
  if (left.kind !== "around" || right.kind !== "around") return false;
  const leftGroupId = "groupId" in left ? left.groupId : null;
  const rightGroupId = "groupId" in right ? right.groupId : null;
  return (
    left.mode === right.mode &&
    left.targetKey === right.targetKey &&
    left.targetId === right.targetId &&
    left.side === right.side &&
    leftGroupId === rightGroupId
  );
}

export interface StudioLayerKeyboardEventLike {
  readonly key: string;
  readonly code?: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

/** 레이어 트리 키보드 순서 변경 단축키(`⌘]/[`, `Alt+↑/↓`, Shift 조합)를 판별한다. */
export function studioLayerOrderShortcutDirection(
  event: StudioLayerKeyboardEventLike
): LayerItemReorderDirection | null {
  const command = event.metaKey || event.ctrlKey;
  if (command && !event.altKey) {
    if (event.code === "BracketRight" || event.key === "]") {
      return event.shiftKey ? "front" : "forward";
    }
    if (event.code === "BracketLeft" || event.key === "[") {
      return event.shiftKey ? "back" : "backward";
    }
  }
  if (event.altKey && !command) {
    if (event.key === "ArrowUp") return event.shiftKey ? "front" : "forward";
    if (event.key === "ArrowDown") return event.shiftKey ? "back" : "backward";
  }
  return null;
}

export function studioLayerOrderDirectionLabel(direction: LayerItemReorderDirection): string {
  switch (direction) {
    case "front":
      return "맨 앞으로";
    case "back":
      return "맨 뒤로";
    case "forward":
      return "한 단계 앞으로";
    case "backward":
      return "한 단계 뒤로";
  }
}

/** 레이어 트리 키보드 클리핑 마스크 토글 단축키(`Ctrl/Cmd+Alt+G`)를 판별한다. */
export function isStudioLayerClipToggleShortcut(
  event: StudioLayerKeyboardEventLike
): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    event.altKey &&
    !event.shiftKey &&
    (event.code === "KeyG" || event.key.toLocaleLowerCase() === "g")
  );
}

/**
 * 드래그한 레이어들을 대상 레이어 바로 위(FRONT 쪽)로 옮기고 `clipBelow: true`로 연결한다.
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
    if (!clipIdSet.has(item.id) || item.clipBelow === true) return item;
    flagChanged = true;
    return { ...item, clipBelow: true };
  });

  const orderChanged =
    clipped.length !== elements.length ||
    clipped.some((item, index) => item !== elements[index]);
  return orderChanged || flagChanged ? clipped : elements;
}
