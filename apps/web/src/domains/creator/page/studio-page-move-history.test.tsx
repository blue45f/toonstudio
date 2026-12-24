// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { applyStudioPageMove } from "../canvas/studio-page-canvas-size";
import { addStudioCommentThread, createEmptyStudioCommentsDocument, StudioCommentThreadSchema, type StudioCommentAnchor } from "../review/comments";
import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { useStudioPlacesFollower, useStudioUnifiedHistoryJournal } from "../studio-cuttoon-editor/runtime/useStudioUnifiedHistoryJournal";
import { noteStudioHistoryJournalPlaces, stepStudioHistoryJournal, type StudioOffPagePlaces } from "../studio-history-journal";
import { planStudioVerticalSpaceMove, type StudioVerticalSpaceRequest } from "./studio-shift-drawing";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const author = { displayName: "작가" };
const comments = (...anchors: StudioCommentAnchor[]) => anchors.reduce(
  (document, anchor, index) => addStudioCommentThread(document, { id: `c${index}`, anchor, author, body: "여기" }, new Date(`2026-01-0${index + 1}T00:00:00Z`)),
  createEmptyStudioCommentsDocument(),
);
const point = (y: number, pageId = "A"): StudioCommentAnchor => ({ type: "point", pageId, x: 0.5, y });

/** 실제 커밋 처리기와 저널에, 편집기와 같은 방법으로 페이지를 옮기는 명령을 붙인 원고. `others`는 옮기지 않는 다른 페이지다. */
function openManuscript(places: StudioOffPagePlaces, others: readonly string[] = []) {
  const elements = [
    { id: "cut", type: "frame", x: 0, y: 1200, width: 720, height: 400 },
    { id: "say", type: "bubble", variant: "speech", text: "여기!", x: 100, y: 300, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, tailAnchorPoint: { x: 160, y: 1300 } },
    { id: "line", type: "draw", points: [10, 1250, 20, 1300], stroke: "#111111", strokeWidth: 4 },
  ] as El[];
  const page: PageState = { id: "A", elements, bg: "#ffffff", bgGrad: null, canvasH: 2000 };
  const pagesHistoryRef = { current: [[page, ...others.map((id) => ({ ...page, id }))]] as PageState[][] }, pagesHiRef = { current: 0 };
  const setError = vi.fn();
  const { result } = renderHook(() => {
    const [now, setNow] = useState(places);
    const journal = useStudioUnifiedHistoryJournal();
    useStudioPlacesFollower(journal.followPlacesRef, now, setNow);
    return { now, setNow, journal };
  });
  const engine = createStudioDeferredStrokeCommitEngine({
    activePage: page, pages: [page], elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "locked", bg3dDccSourceRef: { current: null },
    masterEditMode: false, pageEditLocked: false, advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: () => true,
    coalesceKeyRef: { current: null }, currentPageIdRef: { current: "A" }, pagesHiRef, pagesHistoryRef,
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: () => true, onHistoryBranch: vi.fn(),
    recordStudioHistoryTransition: vi.fn(), recordStudioHistoryJournalPages: (...input: Parameters<typeof result.current.journal.recordStudioHistoryJournalPages>) => result.current.journal.recordStudioHistoryJournalPages(...input),
    noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(), setError, setSharedDocumentNotice: vi.fn(),
    drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } },
    pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
  } as unknown as StudioDeferredStrokeCommitEngineContext);
  const shown = () => pagesHistoryRef.current[pagesHiRef.current]!;
  const shift = (request: StudioVerticalSpaceRequest, disabled = false) => {
    let moved = false;
    act(() => {
      moved = applyStudioPageMove({
        plan: (latest) => planStudioVerticalSpaceMove(latest, request), disabled, latestPage: () => shown()[0]!, hasOtherPages: () => shown().length > 1, commit: engine.commit, reportError: setError,
        notePlaces: (move) => result.current.journal.commitStudioHistoryJournal(noteStudioHistoryJournalPlaces(result.current.journal.historyJournalRef.current, move)),
      });
    });
    return moved;
  };
  const step = (direction: "undo" | "redo") => act(() => {
    pagesHiRef.current += direction === "undo" ? -1 : 1;
    result.current.journal.commitStudioHistoryJournal(stepStudioHistoryJournal(result.current.journal.historyJournalRef.current, direction));
  });
  return { page, shown, shift, step, result, engine, setError, history: pagesHistoryRef };
}

const start: StudioOffPagePlaces = {
  guides: [{ id: "v", type: "v", pos: 300 }, { id: "low", type: "h", pos: 1200 }, { id: "high", type: "h", pos: 200 }],
  comments: comments(point(0.6), point(0.1), { type: "region", pageId: "A", x: 0.1, y: 0.4, width: 0.2, height: 0.3 }, { type: "page", pageId: "A" }, point(0.6, "B")),
  symmetryCentre: { x: 360, y: 1500 },
};

describe("페이지의 내용을 옮긴 뒤 되돌리기", () => {
  it("요소, 꼬리의 점, 페이지 높이, 안내선, 댓글 핀, 대칭 축이 한 단계로 함께 움직이고 되돌리기 한 번에 모두 돌아온다", () => {
    const { page, shown, shift, step, result, history } = openManuscript(start);
    const before = result.current.now;
    expect(shift({ operation: "insertion", baseline: 1000, amount: 500 })).toBe(true);
    expect(history.current).toHaveLength(2);
    expect(shown()[0]).toMatchObject({ canvasH: 2500, elements: [{ y: 1700 }, { y: 300, tailAnchorPoint: { x: 160, y: 1800 } }, { points: [10, 1750, 20, 1800] }] });
    const { guides, comments: { threads }, symmetryCentre } = result.current.now;
    expect(guides.map(({ pos }) => pos)).toEqual([300, 1700, 200]);
    // 댓글의 자리는 페이지에 대한 비율이다. 1200px에 있던 핀은 2500px짜리 페이지의 1700px로 간다.
    expect(threads.map(({ anchor }) => ("y" in anchor && anchor.y !== undefined ? Math.round(anchor.y * 2500) : null))).toEqual([1700, 200, 800, null, 1500]);
    const region = threads[2]!.anchor as Extract<StudioCommentAnchor, { type: "region" }>;
    expect([region.x, region.width, region.height * 2500].map((value) => Number(value.toFixed(6)))).toEqual([0.1, 0.2, 1900 - 800]);
    for (const thread of threads) expect(StudioCommentThreadSchema.safeParse(thread).success).toBe(true);
    expect(symmetryCentre).toEqual({ x: 360, y: 2000 });

    step("undo");
    expect(shown()[0]).toBe(page);
    expect(result.current.now).toEqual(before);
    step("redo");
    expect(shown()[0]!.canvasH).toBe(2500);
    expect(result.current.now.guides[1]!.pos).toBe(1700);
    step("undo");
    expect(result.current.now).toEqual(before);
  });

  it("페이지가 여럿이면 모든 페이지가 함께 쓰는 안내선과 대칭 축은 두고, 이 페이지의 댓글 핀만 옮긴다", () => {
    const { shown, shift, step, result, history } = openManuscript(start, ["B"]);
    shift({ operation: "insertion", baseline: 1000, amount: 500 });
    expect(shown()[0]).toMatchObject({ canvasH: 2500, elements: [{ y: 1700 }, {}, {}] });
    expect(shown()[1]).toBe(history.current[0]![1]);
    expect(result.current.now.guides).toBe(start.guides);
    expect(result.current.now.symmetryCentre).toBe(start.symmetryCentre);
    expect(result.current.now.comments.threads.map(({ anchor }) => ("y" in anchor && anchor.y !== undefined ? Math.round(anchor.y * 2500) : null))).toEqual([1700, 200, 800, null, 1500]);
    // 그 사이에 다른 페이지에서 옮긴 안내선은 되돌려도 그대로다.
    const guides = [{ id: "v", type: "v" as const, pos: 40 }];
    act(() => { result.current.setNow({ ...result.current.now, guides, symmetryCentre: { x: 100, y: 100 } }); });
    step("undo");
    expect(result.current.now).toEqual({ guides, comments: start.comments, symmetryCentre: { x: 100, y: 100 } });
    step("redo");
    expect(result.current.now.guides).toBe(guides);
  });

  it("그 뒤에 그은 획을 먼저 되돌리는 동안에는 안내선과 댓글이 움직이지 않는다", () => {
    const { shown, shift, step, result, engine } = openManuscript(start);
    shift({ operation: "insertion", baseline: 1000, amount: 500 });
    const moved = result.current.now;
    act(() => { engine.commit([...shown()[0]!.elements, { id: "later", type: "draw", points: [1, 1, 2, 2], stroke: "#111111", strokeWidth: 4 } as El]); });
    step("undo");
    expect(result.current.now).toBe(moved);
    step("undo");
    expect(result.current.now.guides).toEqual(start.guides);
  });

  it("뺀 구간에 있던 안내선도 되돌리면 원래 자리로 가고, 그 사이에 옮기거나 새로 놓은 것은 놓인 자리를 따라 돌아온다", () => {
    const { shift, step, result } = openManuscript({ ...start, guides: [{ id: "inside", type: "h", pos: 700 }, { id: "low", type: "h", pos: 1200 }] });
    expect(shift({ operation: "deletion", baseline: 600, amount: 400 })).toBe(true);
    expect(result.current.now.guides.map(({ pos }) => pos)).toEqual([600, 800]);
    act(() => { result.current.setNow({ ...result.current.now, guides: [{ id: "inside", type: "h", pos: 600 }, { id: "low", type: "h", pos: 900 }, { id: "new", type: "h", pos: 1000 }] }); });
    step("undo");
    expect(result.current.now.guides.map(({ pos }) => pos)).toEqual([700, 1300, 1400]);
    expect(result.current.now.comments).toEqual(start.comments);
  });

  it("막혀 있거나 잠긴 원고에는 아무것도 남기지 않는다", () => {
    const { shown, shift, result, history, page } = openManuscript(start);
    expect(shift({ operation: "deletion", baseline: 1000, amount: 400 })).toBe(false);
    expect(shift({ operation: "insertion", baseline: 1000, amount: 400 }, true)).toBe(false);
    expect(history.current).toHaveLength(1);
    expect(shown()[0]).toBe(page);
    expect(result.current.now).toBe(start);
  });
});
