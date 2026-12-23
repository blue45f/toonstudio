// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { studioSliderEditKey } from "./studio-slider-edit-key";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const text = { id: "say", type: "text", text: "가나다", x: 0, y: 0, width: 200, fontSize: 40, fill: "#111111", rotation: 0 } satisfies El;

/** 실제 커밋 처리기에 슬라이더의 신호를 보낸다. */
function open() {
  const page: PageState = { id: "A", elements: [text, { ...text, id: "remote" }], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
  const state = {
    activePage: page, pages: [page], elements: page.elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "locked", bg3dDccSourceRef: { current: null },
    masterEditMode: false, pageEditLocked: false, advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: vi.fn(() => true),
    coalesceKeyRef: { current: null as string | null }, currentPageIdRef: { current: "A" }, pagesHiRef: { current: 0 }, pagesHistoryRef: { current: [[page]] as PageState[][] },
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: vi.fn(() => true), onHistoryBranch: vi.fn(),
    recordStudioHistoryTransition: vi.fn(), recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(),
    setError: vi.fn(), setSharedDocumentNotice: vi.fn(), drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } },
    pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: vi.fn(() => true) },
  };
  const engine = createStudioDeferredStrokeCommitEngine(state as unknown as StudioDeferredStrokeCommitEngineContext);
  document.body.innerHTML = '<input type="range" id="a"><input type="range" id="b"><button id="c"></button>';
  for (const control of document.body.children) {
    for (const name of ["input", "click"]) control.addEventListener(name, (event) => {
      if (event instanceof CustomEvent) engine.commit(state.pagesHistoryRef.current[state.pagesHiRef.current]![0]!.elements.map((element) => element.id === text.id ? { ...element, letterSpacing: event.detail as number } as El : element));
    });
  }
  const move = (id: string, value: number) => document.getElementById(id)!.dispatchEvent(new CustomEvent(id === "c" ? "click" : "input", { detail: value, bubbles: true }));
  const steps = () => state.pagesHistoryRef.current.map(([shown]) => (shown!.elements[0] as { letterSpacing?: number }).letterSpacing ?? 0);
  return { move, steps, state };
}

afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); });

describe("슬라이더와 되돌리기", () => {
  it("한 번 끈 것은 한 단계다", () => {
    const { move, steps, state } = open();
    for (const value of [1, 2, 3, 4, 5]) move("a", value);
    expect(steps()).toEqual([0, 5]);
    expect(state.pagesHiRef.current).toBe(1);
    expect(state.recordStudioHistoryJournalPages).toHaveBeenCalledOnce();
  });

  it("다른 슬라이더를 끌거나 쉬었다가 다시 끌면 따로 되돌린다", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { move, steps } = open();
    move("a", 1); move("a", 2); move("b", 7); move("b", 8);
    vi.advanceTimersByTime(1_500);
    move("b", 9); move("b", 10);
    expect(steps()).toEqual([0, 2, 8, 10]);
  });

  it("같은 슬라이더를 빠르게 놓고 다시 움직여도 한 번씩 되돌린다", () => {
    const { move, steps } = open();
    move("a", 1); move("a", 2);
    document.getElementById("a")!.dispatchEvent(new Event("pointerup"));
    move("a", 3); move("a", 4);
    expect(steps()).toEqual([0, 2, 4]);
  });

  it("같은 DOM 속성 패널에서 바뀐 페이지와 요소는 다른 키를 쓴다", () => {
    const input = document.createElement("input"); input.type = "range";
    const event = new Event("input"); Object.defineProperty(event, "target", { value: input });
    const other = { ...text, id: "other" };
    const a = studioSliderEditKey("A", [text, other], [{ ...text, letterSpacing: 1 }, other], event);
    const b = studioSliderEditKey("A", [text, other], [text, { ...other, letterSpacing: 1 }], event);
    const c = studioSliderEditKey("B", [text, other], [text, { ...other, letterSpacing: 2 }], event);
    expect(a).not.toBeNull(); expect(b).not.toBe(a); expect(c).not.toBe(b);
  });

  it("실시간 문서에서도 같은 local drag는 합치고 원격 재조정 세대는 새 단계로 보존한다", () => {
    const { move, steps, state } = open();
    Object.assign(state.studioCrdtDocumentRef, { current: {} });
    move("a", 1); move("a", 2);
    expect(steps()).toEqual([0, 2]);
    // Remote property reconciliation replaces the head with a different authoritative snapshot.
    const history = state.pagesHistoryRef.current;
    const remote = { ...history[1]![0]!, elements: history[1]![0]!.elements.map((el) => el.id === "remote" ? { ...el, fill: "#abcdef" } as El : el) };
    state.pagesHistoryRef.current = [history[0]!, [remote]];
    Object.assign(state.collaborationAccessRef.current, { documentGeneration: 1 });
    move("a", 3); move("a", 4);
    expect(steps()).toEqual([0, 2, 4]);
    expect(state.pagesHistoryRef.current[1]![0]!.elements[1]).toMatchObject({ fill: "#abcdef" });
    expect(state.pagesHistoryRef.current[2]![0]!.elements[1]).toMatchObject({ fill: "#abcdef" });
    expect(state.publishStudioCrdtSceneTransition).toHaveBeenCalledTimes(4);
    const calls = state.recordStudioHistoryTransition.mock.calls as unknown as [{ coalesceKey: string }][];
    expect(calls[0]![0].coalesceKey).toBe(calls[1]![0].coalesceKey);
    expect(calls[2]![0].coalesceKey).not.toBe(calls[1]![0].coalesceKey);
    expect(calls[2]![0].coalesceKey).toBe(calls[3]![0].coalesceKey);
  });

  it("단추를 눌러 바꾼 것은 누를 때마다 한 단계다", () => {
    const { move, steps } = open();
    for (const value of [1, 2, 3]) move("c", value);
    expect(steps()).toEqual([0, 1, 2, 3]);
  });

  it("되돌린 뒤에 이어서 끌어도 앞의 단계를 지우지 않는다", () => {
    const { move, steps, state } = open();
    move("a", 1); move("a", 2); move("c", 5);
    state.pagesHiRef.current = 1;
    move("a", 3);
    expect(steps()).toEqual([0, 2, 3]);
  });
});
