import { flushSync } from "react-dom";

import { useStudioStableHandlers } from "../workspace/stable-handlers";

import type { El } from "../studio-element-model";
import type { StudioLayerOperations } from "./studio-layer-operations";
import type { StudioLayerNavigatorAction } from "./StudioLayerNavigator";

type PendingStrokes = { readonly pageId: string; readonly strokes: readonly { readonly id: string; readonly groupId?: string }[] };

export interface StudioLayerSettleContext {
  readonly elements: readonly El[];
  readonly activePageId: string;
  readonly pendingStrokeCommitsRef: { readonly current: PendingStrokes | null };
  readonly flushPendingStrokeCommitsRef: { readonly current: () => boolean };
}

/** 원고를 바꾸지 않거나 드래그 표본마다 들어오는 동작은 획의 확정을 앞당기지 않는다. */
function keepsStrokesWaiting(action: StudioLayerNavigatorAction): boolean {
  return action.type === "activate-group" || (action.type === "set-items-opacity" && action.live === true);
}

/** 레이어를 통째로 고른 동작이면, 목록에 아직 없던 그 레이어의 방금 획도 함께 데려간다. */
export function withPendingStudioLayerStrokes(
  ids: readonly string[],
  elements: readonly { readonly id: string; readonly groupId?: string }[],
  strokes: PendingStrokes["strokes"],
): string[] {
  const requested = new Set(ids);
  const whole = new Set(elements.flatMap(({ id, groupId }) => (groupId && requested.has(id) ? [groupId] : [])));
  for (const { id, groupId } of elements) if (groupId && !requested.has(id)) whole.delete(groupId);
  for (const { id, groupId } of strokes) if (groupId && whole.has(groupId)) requested.add(id);
  return [...requested];
}

/**
 * 미뤄 둔 획을 먼저 원고에 확정하고 레이어 동작을 실행한다. 확정은 렌더까지 마쳐서, 동작이 획이 빠진
 * 옛 목록으로 원고를 덮어쓰지 않고 되돌리기도 획과 동작이 따로 돌아간다.
 */
export function useSettledStudioLayerOperations(
  operations: StudioLayerOperations,
  { elements, activePageId, pendingStrokeCommitsRef, flushPendingStrokeCommitsRef }: StudioLayerSettleContext,
): StudioLayerOperations {
  const latest = useStudioStableHandlers<StudioLayerOperations>(operations);

  function settle(): PendingStrokes["strokes"] | null {
    const pending = pendingStrokeCommitsRef.current;
    if (!pending || pending.strokes.length === 0) return null;
    const strokes = pending.pageId === activePageId ? [...pending.strokes] : [];
    flushSync(() => { flushPendingStrokeCommitsRef.current(); });
    return strokes;
  }
  function settled<Args extends unknown[], Result>(
    now: (...args: Args) => Result,
    afterSettle: (...args: Args) => Result,
  ): (...args: Args) => Result {
    return (...args) => (settle() ? afterSettle(...args) : now(...args));
  }

  return {
    ...operations,
    handleLayerNavigatorAction: (action) => {
      const strokes = keepsStrokesWaiting(action) ? null : settle();
      if (action.type === "settle-strokes") return;
      if (!strokes) return operations.handleLayerNavigatorAction(action);
      return latest.handleLayerNavigatorAction("ids" in action && action.type !== "set-items-opacity"
        ? { ...action, ids: withPendingStudioLayerStrokes(action.ids, elements, strokes) }
        : action);
    },
    deleteLayerElements: (ids, keepGroups) => {
      const strokes = settle();
      return strokes
        ? latest.deleteLayerElements(withPendingStudioLayerStrokes(ids, elements, strokes), keepGroups)
        : operations.deleteLayerElements(ids, keepGroups);
    },
    applyExtendedBlendMergeDown: settled(operations.applyExtendedBlendMergeDown, latest.applyExtendedBlendMergeDown),
    addLayerGroup: settled(operations.addLayerGroup, latest.addLayerGroup),
    groupSelectedElements: settled(operations.groupSelectedElements, latest.groupSelectedElements),
    ungroupSelectedElements: settled(operations.ungroupSelectedElements, latest.ungroupSelectedElements),
    toggleSelectedElementsLocked: settled(operations.toggleSelectedElementsLocked, latest.toggleSelectedElementsLocked),
    reorderSelectedElements: settled(operations.reorderSelectedElements, latest.reorderSelectedElements),
    deleteLayerGroup: settled(operations.deleteLayerGroup, latest.deleteLayerGroup),
    assignElementToGroup: settled(operations.assignElementToGroup, latest.assignElementToGroup),
  };
}
