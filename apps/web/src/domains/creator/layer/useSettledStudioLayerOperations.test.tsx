// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { layerOperationsContext } from "./__fixtures__/layer-operations-context";
import { createLayerGroup } from "./layers";
import { setStudioActiveDrawingGroupId, getStudioActiveDrawingGroupId } from "./studio-active-layer-target-store";
import { createStudioLayerOperations } from "./studio-layer-operations";
import { mergeStudioPendingStrokeElements } from "../workspace/pending-stroke-durability";
import { useSettledStudioLayerOperations } from "./useSettledStudioLayerOperations";

import type { El } from "../studio-element-model";

const stroke = (id: string, groupId: string) => ({ id, type: "draw", groupId }) as unknown as El;

/** 레이어 1·2에 그림이 있고, 방금 1에 그은 획 n은 아직 확정되지 않았다. */
function setup() {
  const history: string[] = [];
  const pending: { current: { pageId: string; strokes: El[] } | null } = { current: { pageId: "page", strokes: [stroke("n", "1")] } };
  const setError = vi.fn();
  const hook = renderHook(() => {
    const [page, setPage] = useState({ elements: [stroke("a", "1"), stroke("b", "2")], groups: [createLayerGroup("1", "1"), createLayerGroup("2", "2")] });
    const write = (next: Partial<typeof page>) => { const merged = { ...page, ...next }; history.push(merged.elements.map(({ id }) => id).join(" ")); setPage(merged); };
    const operations = useSettledStudioLayerOperations(createStudioLayerOperations(layerOperationsContext({
      elements: page.elements, groups: page.groups, elementById: new Map(page.elements.map((el) => [el.id, el])), setError,
      commit: (elements, patch) => { write({ elements, ...(patch as object) }); return true; },
      updateActivePage: (patch) => write(patch as Partial<typeof page>),
    })), {
      elements: page.elements, activePageId: "page", pendingStrokeCommitsRef: pending,
      flushPendingStrokeCommitsRef: { current: () => {
        const batch = pending.current;
        pending.current = null;
        if (batch) write({ elements: mergeStudioPendingStrokeElements(page.elements, batch.strokes) });
        return true;
      } },
    });
    return { page, operations };
  });
  return { hook, history, pending, setError };
}

describe("긋자마자 레이어를 만지기", () => {
  it("획을 먼저 확정한 뒤 레이어를 만들어, 기록이 따로 남고 획이 자기 레이어에 있다", () => {
    const { hook, history } = setup();
    act(() => hook.result.current.operations.handleLayerNavigatorAction({ type: "create-group", seedIds: [], name: "새것", activateForDrawing: true }));
    expect(history).toEqual(["a n b", "a n b"]);
    expect(hook.result.current.page.groups).toHaveLength(3);
  });
  it("레이어를 통째로 옮기거나 지우면 방금 획도 함께 간다", () => {
    const moved = setup();
    act(() => moved.hook.result.current.operations.handleLayerNavigatorAction({ type: "drop-items", ids: ["a"], targetId: "b", side: "front", mode: "units" }));
    expect(moved.history).toEqual(["a n b", "b a n"]);
    const removed = setup();
    act(() => { removed.hook.result.current.operations.deleteLayerElements(["a"]); });
    expect(removed.history).toEqual(["a n b", "b"]);
  });
  it("그리기 대상만 고를 때는 확정을 앞당기지 않고, 잠긴 레이어는 이유를 알리고 대상을 그대로 둔다", () => {
    const { hook, history, pending, setError } = setup();
    setStudioActiveDrawingGroupId("1");
    act(() => hook.result.current.operations.handleLayerNavigatorAction({ type: "activate-group", groupId: "2" }));
    expect([history, pending.current?.strokes.length, getStudioActiveDrawingGroupId()]).toEqual([[], 1, "2"]);
    act(() => hook.result.current.operations.handleLayerNavigatorAction({ type: "set-group-flag", groupId: "1", flag: "locked", value: true }));
    act(() => hook.result.current.operations.handleLayerNavigatorAction({ type: "activate-group", groupId: "1" }));
    expect(getStudioActiveDrawingGroupId()).toBe("2");
    expect(setError).toHaveBeenLastCalledWith("잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요.");
    act(() => hook.result.current.operations.handleLayerNavigatorAction({ type: "activate-group", groupId: "2" }));
    expect(setError).toHaveBeenLastCalledWith(null);
  });
});
