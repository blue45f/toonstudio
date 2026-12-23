// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioCanvasViewportInteraction } from "./studio-canvas-viewport-interaction";
import { beginStudioMarqueePress, isStudioMarqueeRelease, noteStudioMarqueeDrawn } from "./studio-marquee-press";

import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";
import type { StudioKonvaEventLike, StudioStageLike } from "./studio-stage-handle-types";
import type { DrawEl } from "../studio-element-model";

const stageOf = (): StudioStageLike => ({}) as StudioStageLike;
/** `elementId` 요소 위에서 난 이벤트. */
const eventOn = (stage: StudioStageLike | null, type: string, elementId = "backdrop") => ({
  type, evt: { button: 0 }, target: { getStage: () => stage, getParent: () => null, getAttr: () => elementId },
}) as unknown as StudioKonvaEventLike<MouseEvent | TouchEvent>;

afterEach(cleanup);

describe("선택 상자를 그린 누름", () => {
  it("그 무대에서 따라온 click과 tap만 가려낸다", () => {
    const stage = stageOf(), other = stageOf();
    noteStudioMarqueeDrawn(stage);
    expect(["click", "tap"].map((type) => isStudioMarqueeRelease(eventOn(stage, type)))).toEqual([true, true]);
    expect(["mousedown", "dblclick"].map((type) => isStudioMarqueeRelease(eventOn(stage, type)))).toEqual([false, false]);
    expect(isStudioMarqueeRelease(eventOn(other, "click"))).toBe(false);
    expect(isStudioMarqueeRelease(eventOn(null, "click"))).toBe(false);
  });

  it("다시 누르면 잊는다", () => {
    const stage = stageOf();
    noteStudioMarqueeDrawn(stage);
    beginStudioMarqueePress(stage);
    expect(isStudioMarqueeRelease(eventOn(stage, "click"))).toBe(false);
  });
});

describe("선택을 하나로 좁히는 놓기", () => {
  const box = (id: string, groupId?: string): DrawEl & { groupId?: string } => ({ id, type: "draw", kind: "rect", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 1, ...(groupId ? { groupId } : {}) });
  const elements = [box("backdrop", "folder"), box("a", "folder"), box("b")];

  it("여럿을 고른 채 한 폴더를 눌렀다 떼면 그 폴더만 남기고, 선택 상자로 막 고른 것은 그대로 둔다", () => {
    const setMarqueeIds = vi.fn(), setSelectedId = vi.fn(), stage = stageOf();
    const props = {
      activePage: { id: "page", bg: "#ffffff", bgGrad: null, canvasH: 100, elements }, pages: [], elements, elementById: new Map(elements.map((element) => [element.id, element])),
      groups: [{ id: "folder", name: "폴더" }], marqueeIds: ["backdrop", "a", "b"], selected: null, selectedId: null, activeGroupId: null, setMarqueeIds, setSelectedId,
      appSettings: { general: { brushCursorStyle: "auto" } }, collaborationLockMessage: () => "", tool: "select", zoom: 1,
      mainLayerRef: { current: null }, trRef: { current: null }, nodeRefsRef: { current: {} }, stableHandlers: {},
    } as unknown as StudioCanvasViewportProps;
    const { result } = renderHook(() => useStudioCanvasViewportInteraction(props));
    noteStudioMarqueeDrawn(stage);
    result.current.narrowCanvasSelectionOnRelease(eventOn(stage, "click"));
    expect(setMarqueeIds).not.toHaveBeenCalled();
    beginStudioMarqueePress(stage);
    result.current.narrowCanvasSelectionOnRelease(eventOn(stage, "click"));
    expect(setMarqueeIds).toHaveBeenCalledExactlyOnceWith(["backdrop", "a"]);
  });
});
