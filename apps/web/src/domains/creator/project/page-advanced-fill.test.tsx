// @vitest-environment jsdom

/** 적용하지 않은 채우기가 다음 색을 고르거나 다른 것을 골라도 사라지지 않는지 지킨다. */

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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
    advancedFillRunIdRef: ref(0), advancedFillAbortRef: ref(null), advancedFillTapGestureRef: ref(null), advancedFillTapPayloadRef: ref(null),
    advancedFillAutoArmTargetRef: ref(null), advancedFillTouchPanRef: ref(null), advancedFillColorRef: ref("#f97316"), advancedFillVirtualReferenceRef: ref(null),
    ...start,
  };
  const view = renderHook((ctx: StudioAdvancedFillContext) => { useStudioAdvancedFill(ctx); }, { initialProps: base });
  log.length = 0;
  let now = base;
  return { log, change: (next: Partial<StudioAdvancedFillContext>) => { now = { ...now, ...next }; view.rerender(now); } };
}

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

  it("도구만 바꾸면 «적용»과 «취소»를 기다린다", () => {
    const { log, change } = mount();
    change({ tool: "hand" });
    expect(log).toEqual([]);
  });
});
