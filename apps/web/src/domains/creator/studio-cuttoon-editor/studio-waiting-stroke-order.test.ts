import { describe, expect, it, vi } from "vitest";

import { runStudioPickImageFile } from "../cuttoon-edit/studio-host-project-save-export-helpers";
import { acrossStudioStrokes, isStudioEditorMutationContinuationAllowed } from "../workspace/editor-scope";
import { clearPage } from "../workspace/pages";

import { commitStudioDeferredStrokeBatch, createStudioDeferredStrokeCommitEngine } from "./studio-deferred-stroke-commit";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";
import type { StudioEditorMutationState, StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { PendingStrokeCommitBatch, StudioDeferredStrokeCommitEngineContext } from "./studio-deferred-stroke-commit";

const ink = (id: string, patch: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", mode: "pen", kind: "freehand", brush: "pencil", points: [10, 10, 30, 30], stroke: "#000000", strokeWidth: 10, ...patch,
});
const picture = (id: string, patch: Partial<El> = {}): El => ({
  id, type: "image", x: 0, y: 0, width: 20, height: 20, src: "data:image/png;base64,AA==", rotation: 0, opacity: 1, ...patch,
} as El);
const pageOf = (id: string, elements: El[], patch: Partial<PageState> = {}): PageState => ({ id, elements, bg: "#ffffff", bgGrad: null, canvasH: 1080, ...patch });

/** 실제 커밋 처리기에, 실제와 같은 순서로 대기 획을 확정하는 자리를 붙인다. `render`를 부르기 전까지 편집은 옛 목록을 본다. */
function editor(pages: PageState[] = [pageOf("A", [picture("base")])]) {
  // 실제 설정자처럼 기록을 바꿀 때마다 문서 세대를 올린다.
  const mark = (): void => {
    state.collaborationAccessRef.current = { ...state.collaborationAccessRef.current, documentGeneration: state.collaborationAccessRef.current.documentGeneration + 1 };
  };
  const state = {
    activePage: pages[0]!, pages, elements: pages[0]!.elements,
    editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { authScopeKey: null, workId: null, locked: false, accessGeneration: 0, documentGeneration: 0 } as Omit<StudioEditorMutationState, "mounted" | "aborted"> }, collaborationLockMessage: () => "locked", bg3dDccSourceRef: { current: null },
    masterEditMode: false, pageEditLocked: false, advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: vi.fn(() => true),
    coalesceKeyRef: { current: null as string | null }, currentPageIdRef: { current: "A" }, pagesHiRef: { current: 0 }, pagesHistoryRef: { current: [pages] },
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: vi.fn(() => true),
    onHistoryBranch: vi.fn(), recordStudioHistoryTransition: vi.fn(), recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(),
    setPagesHistory: vi.fn(() => mark()), setPagesHi: vi.fn(() => mark()), setError: vi.fn(), setMaster: vi.fn(), setSharedDocumentNotice: vi.fn(),
    drawingRef: { current: null as DrawEl | null }, drawingPointerTransportRef: { current: { getSession: () => null } },
    pendingStrokeCommitsRef: { current: null as PendingStrokeCommitBatch | null },
    flushPendingStrokeCommitsRef: { current: () => true },
  };
  let engine = createStudioDeferredStrokeCommitEngine(state as unknown as StudioDeferredStrokeCommitEngineContext);
  const shown = () => state.pagesHistoryRef.current[state.pagesHiRef.current]!;
  const flush = vi.fn(() => {
    const batch = state.pendingStrokeCommitsRef.current;
    if (!batch || state.drawingRef.current) return true;
    state.pendingStrokeCommitsRef.current = null;
    const target = shown().find(({ id }) => id === batch.pageId)!;
    const committed = !state.masterEditMode && commitStudioDeferredStrokeBatch({
      baseElements: target.elements, baseGroups: target.groups, batch, commit: engine.commit, document: null, reportError: state.setError,
    });
    if (committed) engine.expandDeferredStrokeCommitHistory(batch);
    else state.pendingStrokeCommitsRef.current = batch;
    return committed;
  });
  state.flushPendingStrokeCommitsRef.current = flush;
  return {
    state, flush, shown, mark,
    ticket(): StudioEditorMutationTicket {
      const { authScopeKey, workId, accessGeneration, documentGeneration } = state.collaborationAccessRef.current;
      return { authScopeKey, workId, accessGeneration, documentGeneration };
    },
    allows: (ticket: StudioEditorMutationTicket) => !state.documentSaveInFlightRef.current
      && isStudioEditorMutationContinuationAllowed(ticket, { ...state.collaborationAccessRef.current, mounted: true, aborted: false }),
    engine: () => engine,
    draw(...strokes: DrawEl[]) {
      const waiting = state.pendingStrokeCommitsRef.current;
      state.pendingStrokeCommitsRef.current = { pageId: waiting?.pageId ?? "A", strokes: [...waiting?.strokes ?? [], ...strokes], retryCount: 0 };
    },
    render() {
      state.pages = shown();
      state.activePage = state.pages.find(({ id }) => id === "A")!;
      state.elements = state.activePage.elements;
      engine = createStudioDeferredStrokeCommitEngine(state as unknown as StudioDeferredStrokeCommitEngineContext);
    },
    steps: (pageId = "A") => state.pagesHistoryRef.current.map((snapshot) => snapshot.find(({ id }) => id === pageId)?.elements.map(({ id }) => id).join(" ") ?? "-"),
  };
}

describe("획이 원고에 들어가기를 기다리는 동안 들어온 편집", () => {
  it("먼저 그은 획이 기록에서 앞서고 나중에 넣은 그림 아래에 놓인다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"), ink("two"));
    expect(engine().commit([...state.elements, picture("late")])).toBe(true);
    expect(steps()).toEqual(["base", "base one", "base one two", "base one two late"]);
    expect(state.pendingStrokeCommitsRef.current).toBeNull();
    expect(state.pagesHiRef.current).toBe(3);
  });

  it("맨 아래에 까는 배경은 획보다 아래에 그대로 둔다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"));
    engine().commit([picture("backdrop"), ...state.elements]);
    expect(steps()).toEqual(["base", "base one", "backdrop base one"]);
  });

  it("획 아래의 컷을 나누면 나눈 컷도 획 아래에 있어 획을 가리지 않는다", () => {
    const { engine, state, draw, steps } = editor([pageOf("A", [picture("cut"), picture("above")])]);
    draw(ink("one"), ink("two"));
    engine().commitPages(state.pages.map((page) => ({ ...page, elements: [picture("above"), picture("left"), picture("right")] })));
    expect(steps().at(-1)).toBe("above left right one two");
  });

  it("빈 페이지에 그은 획도 나중에 넣은 그림 아래에 놓인다", () => {
    const { engine, draw, steps } = editor([pageOf("A", [])]);
    draw(ink("one"));
    engine().commit([picture("late")]);
    expect(steps()).toEqual(["", "one", "one late"]);
  });

  it("같은 렌더에서 옛 목록으로 편집이 거듭 들어와도 획을 잃지 않는다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"));
    const stale = state.elements;
    engine().commitCoalesced([{ ...stale[0]!, x: 1 } as El], "nudge");
    engine().commitCoalesced([{ ...stale[0]!, x: 2 } as El], "nudge");
    engine().commit([...stale, picture("late")]);
    engine().commitPages([pageOf("A", [...stale, picture("last")])]);
    expect(steps()).toEqual(["base", "base one", "base one", "base one late", "base one last"]);
  });

  it("기다리던 획 뒤의 연속 편집은 페이지 높이와 획을 같이 보존하고 한 번에 되돌린다", () => {
    const { engine, state, draw, steps, shown } = editor();
    draw(ink("one"));
    const stale = state.elements;
    engine().commitCoalesced([{ ...stale[0]!, y: 100 } as El], "gap");
    engine().commitCoalesced([{ ...stale[0]!, y: 200 } as El], "gap", { canvasH: 1300 });
    expect(steps()).toEqual(["base", "base one", "base one"]);
    expect(state.pagesHistoryRef.current.map(([page]) => page?.canvasH)).toEqual([1080, 1080, 1300]);
    expect(shown()[0]?.elements[0]).toMatchObject({ id: "base", y: 200 });
    expect(shown()[0]?.elements[1]).toMatchObject({ id: "one" });
    expect(state.pagesHiRef.current).toBe(2);
    const before = state.pagesHistoryRef.current;
    engine().commitCoalesced(stale, "bad-height", { canvasH: 0 });
    expect(state.pagesHistoryRef.current).toBe(before);
    expect(state.setError).toHaveBeenCalled();
  });

  it("다음 렌더에서 획을 지운 편집은 획을 되살리지 않는다", () => {
    const { engine, state, draw, render, steps } = editor();
    draw(ink("one"));
    engine().commit([...state.elements, picture("late")]);
    render();
    engine().commit(state.elements.filter(({ id }) => id !== "one"));
    expect(steps().at(-1)).toBe("base late");
  });

  it("페이지 편집으로 얹은 그림도 획보다 위에 놓인다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"));
    engine().commitPages(state.pages.map((page) => ({ ...page, elements: [...page.elements, picture("late")] })));
    expect(steps()).toEqual(["base", "base one", "base one late"]);
  });

  it("다른 페이지를 비워도 지금 페이지에서 기다리던 획은 남는다", () => {
    const { engine, state, draw, steps } = editor([pageOf("A", [picture("base")]), pageOf("B", [picture("other")])]);
    draw(ink("one"));
    engine().commitPages(clearPage(state.pages, "B"), { pendingStrokePolicy: "drop" });
    expect(steps().at(-1)).toBe("base one");
    expect(steps("B").at(-1)).toBe("");
  });

  it("획이 있는 페이지를 비우면 획도 함께 비우고, 되돌리면 획까지 돌아온다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"));
    engine().commitPages(clearPage(state.pages, "A"), { pendingStrokePolicy: "drop" });
    expect(steps()).toEqual(["base", "base one", ""]);
  });

  it("레이어 안에 그은 획은 그 레이어에 남고, 첫 지우개 획이 만든 폴더도 지켜진다", () => {
    const layered = pageOf("A", [picture("low", { groupId: "L" }), picture("high")], { groups: [{ id: "L", name: "아래" }] });
    const { engine, state, draw, steps, shown } = editor([layered]);
    draw(ink("rub", { mode: "eraser", groupId: "L" }));
    engine().commit([...state.elements, picture("late", { groupId: "N" })], { groups: [...layered.groups!, { id: "N", name: "새 레이어" }] });
    expect(steps()).toEqual(["low high", "low rub high", "low rub high late"]);
    expect(shown()[0]!.groups!.map(({ id, compositePath }) => [id, compositePath?.length ?? 0])).toEqual([["L", 1], ["N", 0]]);
  });

  it("긋고 있는 동안에는 앞선 획을 미리 확정하지 않고, 잃지도 않는다", () => {
    const { engine, state, flush, draw, render, steps } = editor();
    draw(ink("one"));
    state.drawingRef.current = ink("moving");
    engine().commit([...state.elements, picture("late")]);
    expect(flush).not.toHaveBeenCalled();
    expect(state.pendingStrokeCommitsRef.current?.strokes.map(({ id }) => id)).toEqual(["one"]);
    state.drawingRef.current = null;
    render();
    flush();
    expect(steps().at(-1)).toBe("base late one");
  });

  it("획을 아직 확정할 수 없으면 편집은 받고 획은 계속 기다린다", () => {
    const { engine, state, draw, steps } = editor();
    draw(ink("one"));
    state.flushPendingStrokeCommitsRef.current = () => false;
    expect(engine().commit([...state.elements, picture("late")])).toBe(true);
    expect(steps()).toEqual(["base", "base late"]);
    expect(state.pendingStrokeCommitsRef.current?.strokes).toHaveLength(1);
  });

  it("마스터 편집은 페이지의 획을 건드리지 않는다", () => {
    const { engine, state, flush, draw, render } = editor();
    draw(ink("one"));
    state.masterEditMode = true;
    render();
    expect(engine().commit([...state.elements, picture("logo")])).toBe(true);
    expect(flush).not.toHaveBeenCalled();
    expect(state.pendingStrokeCommitsRef.current?.strokes).toHaveLength(1);
  });

  it("획과 편집이 어떻게 섞여도 한 일의 차례대로 쌓이고, 획이 없어지거나 겹치지 않는다", () => {
    let seed = 7;
    const roll = (sides: number) => { seed = (seed * 48271) % 2147483647; return seed % sides; };
    for (let round = 0; round < 60; round += 1) {
      const { engine, state, flush, draw, render, steps, shown } = editor();
      const done = ["base"];
      for (let turn = 0; turn < 14; turn += 1) {
        const id = `${round}-${turn}`;
        const action = roll(4);
        if (action === 0) { draw(ink(id)); done.push(id); continue; }
        if (action === 1) { flush(); render(); continue; }
        // 편집은 렌더된 목록에서 계산한다. 기다리는 획은 그 목록에 없다.
        const next = [...state.elements, picture(id)];
        if (action === 2) engine().commit(next);
        else engine().commitPages(state.pages.map((page) => ({ ...page, elements: next })));
        done.push(id);
        render();
      }
      flush();
      expect(shown()[0]!.elements.map(({ id }) => id)).toEqual(done);
      expect(steps()).toEqual(done.map((_, index) => done.slice(0, index + 1).join(" ")));
    }
  });
});

describe("그림을 읽는 사이에 획이 원고에 들어가는 경우", () => {
  type Editor = ReturnType<typeof editor>;

  /** 메뉴의 이미지…와 같은 처리기로 그림을 고르고, 읽기가 끝나기 전에 `meanwhile`을 벌인다. */
  async function pick(host: Editor, meanwhile: () => void) {
    const { state } = host;
    const read = Promise.withResolvers<{ src: string; width: number; height: number }>();
    const setSelectedId = vi.fn();
    const picking = runStudioPickImageFile({
      event: { target: { files: [new File(["x"], "boat.png")], value: "boat.png" } },
      activePage: state.activePage, canvasH: 1080, masterEditMode: false, selected: null,
      pagesHistoryRef: state.pagesHistoryRef, pagesHiRef: state.pagesHiRef, currentPageIdRef: state.currentPageIdRef,
      masterEditModeRef: { current: false }, activeElementsRef: { current: state.elements }, activeSurfaceReviewLockedRef: { current: false },
      captureStudioMutationTicket: host.ticket, canApplyStudioMutation: host.allows,
      nextAssetInsertionPlacement: () => ({ anchor: { x: 100, y: 100 }, bounds: { x: 0, y: 0, width: 720, height: 1080 } }),
      loadImageFile: () => read.promise, commit: host.engine().commit,
      setError: vi.fn(), setSelectedId, setTool: vi.fn(), addFailedMessage: "실패",
    } as unknown as Parameters<typeof runStudioPickImageFile>[0]);
    meanwhile();
    read.resolve({ src: "data:image/png;base64,AA==", width: 20, height: 20 });
    await picking;
    return setSelectedId.mock.calls[0]?.[0] as string | undefined;
  }

  it("기다리던 획이 먼저 들어가도 고른 그림은 획 위에 놓이고, 되돌리면 그림만 빠진다", async () => {
    const host = editor();
    host.draw(ink("one"), ink("two"));
    const id = await pick(host, () => { host.flush(); host.render(); });
    expect(id).toBeDefined();
    expect(host.steps()).toEqual(["base", "base one", "base one two", `base one two ${id}`]);
  });

  it("읽는 동안 새로 그은 획도 잃지 않고 그림을 넣는다", async () => {
    const host = editor();
    const id = await pick(host, () => {
      host.draw(ink("one")); host.flush(); host.render();
      host.engine().commit([...host.state.elements, ink("direct")]); host.render();
      host.draw(ink("waiting"));
    });
    expect(host.steps().at(-1)).toBe(`base one direct waiting ${id}`);
  });

  it.each<[string, (host: Editor) => void]>([
    ["다른 원고를 열면", (host) => { host.state.pagesHistoryRef.current = [[pageOf("A", [])]]; host.state.pagesHiRef.current = 0; host.mark(); }],
    ["페이지를 지우면", (host) => { host.engine().commitPages([pageOf("B", [])]); }],
    ["획 뒤에 다른 것을 고치면", (host) => { host.engine().commit([{ ...host.state.elements[0]!, x: 5 } as El, ink("one")]); }],
    ["권한이 바뀌면", (host) => { const access = host.state.collaborationAccessRef; access.current = { ...access.current, accessGeneration: 1 }; }],
    ["잠기면", (host) => { const access = host.state.collaborationAccessRef; access.current = { ...access.current, locked: true }; }],
    ["저장 중이면", (host) => { host.state.documentSaveInFlightRef.current = true; }],
  ])("획이 먼저 들어갔더라도 %s 읽던 그림을 넣지 않는다", async (_when, change) => {
    const host = editor();
    host.draw(ink("one"));
    const id = await pick(host, () => { host.flush(); host.render(); change(host); });
    expect(id).toBeUndefined();
  });

  it("획 추가와 동시에 레이어 잠금이나 이름을 바꾸면 오래된 비동기 작업을 허용하지 않는다", () => {
    const host = editor([pageOf("A", [picture("base", { groupId: "L" })], { groups: [{ id: "L", name: "before" }] })]);
    const ticket = acrossStudioStrokes(host.ticket());
    host.engine().commit([...host.state.elements, ink("one")], { groups: [{ id: "L", name: "after", locked: true }] });
    expect(host.allows(ticket)).toBe(false);
  });

  it("옛 렌더의 목록으로 넣는 소재도 그사이 들어간 획을 지우지 않는다", () => {
    const host = editor();
    const stale = host.state.elements;
    const { commit } = host.engine();
    const ticket = acrossStudioStrokes(host.ticket());
    host.draw(ink("one"), ink("two")); host.flush(); host.render();
    host.engine().commit([...host.state.elements, ink("direct")]); host.render();
    expect(host.allows(ticket)).toBe(true);
    commit([...stale, picture("late")]);
    expect(host.steps().at(-1)).toBe("base one two direct late");
  });

  it("페이지 전체를 읽어 계산하는 작업의 표는 획만 더해져도 낡은 것으로 본다", () => {
    const host = editor();
    const ticket = host.ticket();
    host.draw(ink("one")); host.flush();
    expect(host.allows(ticket)).toBe(false);
  });

  it.each(["저장 중", "검토 잠금"])("%s에는 거절될 편집이 획의 재시도 횟수를 닳게 하지 않는다", (reason) => {
    const { engine, state, flush, draw, render } = editor();
    draw(ink("one"));
    if (reason === "저장 중") state.documentSaveInFlightRef.current = true;
    else { state.pageEditLocked = true; render(); }
    expect(engine().commit([...state.elements, picture("late")])).toBe(false);
    expect(flush).not.toHaveBeenCalled();
    expect(state.pendingStrokeCommitsRef.current?.strokes).toHaveLength(1);
  });
});
