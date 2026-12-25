// @vitest-environment jsdom

/** 적용하지 않은 채우기가 다음 색을 고르거나 다른 것을 골라도 사라지지 않는지 지킨다. */

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isStudioPickedElement, setStudioActiveDrawingGroupId } from "../layer/studio-active-layer-target-store";
import { useStudioAdvancedFill, type StudioAdvancedFillContext } from "./page-advanced-fill";

const preview = { targetId: "color", resultSrc: "data:image/png;base64,AA" } as unknown as StudioAdvancedFillContext["advancedFillPreview"];

function mount(start: Partial<StudioAdvancedFillContext> = {}) {
  const log: string[] = [];
  const ref = <T,>(current: T) => ({ current });
  const base: StudioAdvancedFillContext = {
    activePageId: "p1", selectedId: null, tool: "select", color: "#f97316",
    advancedFillActive: true, setAdvancedFillActive: vi.fn(),
    advancedFillBusy: false, setAdvancedFillBusy: vi.fn(),
    advancedFillPreview: preview, setAdvancedFillPreview: () => { log.push("미리보기 치움"); },
    setAdvancedFillVirtualTarget: vi.fn(), setAdvancedFillStatus: vi.fn(),
    settleAdvancedFill: (keepFilling) => { log.push(keepFilling ? "넣고 이어서 칠함" : "넣음"); },
    moveAdvancedFillToChosenLayer: () => { log.push("레이어로 옮김"); },
    advancedFillRunIdRef: ref(0), advancedFillAbortRef: ref(null), advancedFillTapGestureRef: ref(null), advancedFillTapPayloadRef: ref(null),
    advancedFillAutoArmTargetRef: ref(null), advancedFillTouchPanRef: ref(null), advancedFillColorRef: ref("#f97316"), advancedFillVirtualReferenceRef: ref(null),
    ...start,
  };
  const view = renderHook((ctx: StudioAdvancedFillContext) => { useStudioAdvancedFill(ctx); }, { initialProps: base });
  log.length = 0;
  let now = base;
  return { log, change: (next: Partial<StudioAdvancedFillContext>) => { now = { ...now, ...next }; view.rerender(now); } };
}

beforeEach(() => { setStudioActiveDrawingGroupId(null); });

describe("적용하지 않은 채우기", () => {
  it("다음 색을 고르면 앞의 색을 원고에 넣고 이어서 칠한다", () => {
    const { log, change } = mount();
    change({ color: "#2563eb" });
    expect(log).toEqual(["넣고 이어서 칠함"]);
  });

  it("계산하는 동안 다음 색을 고르면 계산을 멈추지 않고, 끝난 뒤에 넣는다", () => {
    const abort = new AbortController();
    const running: { current: AbortController | null } = { current: null };
    const { log, change } = mount({ advancedFillPreview: null, advancedFillAbortRef: running });
    running.current = abort;
    change({ advancedFillBusy: true });
    change({ color: "#2563eb" });
    expect(abort.signal.aborted).toBe(false);
    expect(log).toEqual([]);
    running.current = null;
    change({ advancedFillBusy: false, advancedFillPreview: preview });
    expect(log).toEqual(["넣고 이어서 칠함"]);
    change({ advancedFillPreview: null });
    expect(log).toHaveLength(1);
  });

  it("다른 것을 고르면 미리보기를 치우기 전에 원고에 넣는다", () => {
    const { log, change } = mount();
    change({ selectedId: "bubble" });
    expect(log).toEqual(["넣음", "미리보기 치움"]);
  });

  it("다른 레이어를 고르면 바로 채우기를 옮긴다", () => {
    const { log } = mount();
    act(() => { setStudioActiveDrawingGroupId("two"); });
    act(() => { setStudioActiveDrawingGroupId("two"); });
    expect(log).toEqual(["레이어로 옮김"]);
  });

  it("계산하는 동안 다른 레이어를 고르면 끝난 뒤에 한 번만 옮긴다. 색까지 골랐어도 옮기기가 먼저다", () => {
    for (const layerFirst of [true, false]) {
      setStudioActiveDrawingGroupId(null);
      const abort = new AbortController();
      const running: { current: AbortController | null } = { current: null };
      const { log, change } = mount({ advancedFillPreview: null, advancedFillAbortRef: running });
      running.current = abort;
      change({ advancedFillBusy: true });
      const pickLayer = () => { act(() => { setStudioActiveDrawingGroupId("two"); }); };
      if (layerFirst) pickLayer();
      change({ color: "#2563eb" });
      if (!layerFirst) pickLayer();
      expect(abort.signal.aborted).toBe(false);
      expect(log).toEqual([]);
      running.current = null;
      change({ advancedFillBusy: false, advancedFillPreview: preview });
      expect(log).toEqual(["레이어로 옮김"]);
    }
  });

  it("선택을 풀면서 새 레이어에 맞춘 채우기를 다시 켠다", () => {
    const setAdvancedFillActive = vi.fn();
    const setAdvancedFillVirtualTarget = vi.fn();
    const virtualTarget = { id: "fill-2" } as never;
    const armed: StudioAdvancedFillContext["advancedFillAutoArmTargetRef"] = { current: null };
    const { change } = mount({ selectedId: "color", setAdvancedFillActive, setAdvancedFillVirtualTarget, advancedFillAutoArmTargetRef: armed });
    armed.current = { targetId: null, status: "준비", virtualTarget };
    change({ selectedId: null });
    expect(setAdvancedFillActive).toHaveBeenLastCalledWith(true);
    expect(setAdvancedFillVirtualTarget).toHaveBeenLastCalledWith(virtualTarget);
    // 켜 달라고 적어 둔 것이 없으면 선택을 풀 때 채우기도 내려놓는다.
    change({ selectedId: "color" });
    change({ selectedId: null });
    expect(setAdvancedFillActive).toHaveBeenLastCalledWith(false);
  });

  it("작가가 고른 그림만 기억하고, 채우기가 고른 그림이나 레이어를 고르기 전의 그림은 잊는다", () => {
    const armed: StudioAdvancedFillContext["advancedFillAutoArmTargetRef"] = { current: null };
    const { change } = mount({ advancedFillAutoArmTargetRef: armed });
    change({ selectedId: "color" });
    expect(isStudioPickedElement("color")).toBe(true);
    act(() => { setStudioActiveDrawingGroupId("two"); });
    expect(isStudioPickedElement("color")).toBe(false);
    armed.current = { targetId: "color-2", status: "준비" };
    change({ selectedId: "color-2" });
    expect(isStudioPickedElement("color-2")).toBe(false);
  });

  it("도구만 바꾸면 «적용»과 «취소»를 기다린다", () => {
    const { log, change } = mount();
    change({ tool: "hand" });
    expect(log).toEqual([]);
  });
});
