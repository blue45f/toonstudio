import { afterEach, describe, expect, it, vi } from "vitest";

import { getStudioColoredLayers, setStudioColoredLayers } from "../layer/studio-layer-view-color";
import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { planStudioCutSplit, runStudioCutSplit, type StudioCutSplitHost, type StudioCutSplitRequest } from "./studio-cut-split";
import { applyStudioPageMove } from "./studio-page-canvas-size";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const cut = { id: "cut", name: "골목", type: "frame", x: 20, y: 20, width: 400, height: 400 } as El;
const art = { id: "art", type: "image", src: "/art.png", x: 20, y: 20, width: 400, height: 400, rotation: 0 } as El;
const page = (elements: El[] = [cut, art], extra: Partial<PageState> = {}): PageState => ({ id: "A", elements, bg: "#fff", bgGrad: null, canvasH: 1000, ...extra });
const across: StudioCutSplitRequest = { cutId: "cut", way: { kind: "ratio", orientation: "horizontal", percent: 50, gutter: 20 } };

/** 실제 커밋 기계에 이은 편집기. */
function editor(first: PageState, extra: Partial<StudioCutSplitHost> = {}) {
  const history = { current: [[first]] }, at = { current: 0 }, reportError = vi.fn<(message: string | null) => void>(), select = vi.fn<(id: string) => void>();
  const { commit } = createStudioDeferredStrokeCommitEngine({
    activePage: first, pages: [first], elements: first.elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "", bg3dDccSourceRef: { current: null }, masterEditMode: false, pageEditLocked: false,
    advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: () => true, coalesceKeyRef: { current: null }, currentPageIdRef: { current: "A" }, pagesHiRef: at, pagesHistoryRef: history,
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: () => true, onHistoryBranch: vi.fn(), recordStudioHistoryTransition: vi.fn(),
    recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(), setError: reportError, setSharedDocumentNotice: vi.fn(),
    drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
  } as unknown as StudioDeferredStrokeCommitEngineContext);
  const host: StudioCutSplitHost = {
    isCurrent: () => true, select, reportError,
    applyPageMove: (plan) => (applyStudioPageMove({
      plan, disabled: false, latestPage: () => history.current[at.current]![0]!, hasOtherPages: () => false, commit, notePlaces: vi.fn(), reportError,
    }) ? {} : null),
    ...extra,
  };
  return { history: history.current, reportError, select, split: (request: StudioCutSplitRequest = across) => runStudioCutSplit(request, host), pages: () => history.current };
}

afterEach(() => setStudioColoredLayers(new Set()));

describe("컷 나누기 명령", () => {
  it("나이프를 연 뒤 같은 번호의 다른 페이지나 바뀐 컷에 이전 미리보기를 쓰지 않는다", () => {
    if (cut.type !== "frame") throw new Error("frame fixture required");
    const request: StudioCutSplitRequest = {
      cutId: cut.id,
      fromSelection: { pageId: "A", frame: cut },
      way: { kind: "shapes", shapes: [
        { x: 20, y: 20, width: 400, height: 100 },
        { x: 20, y: 140, width: 400, height: 280 },
      ] },
    };
    for (const changed of [page([cut], { id: "B" }), page([{ ...cut, x: 100 }])]) {
      const target = editor(changed);
      expect(target.split(request)).toBe(false);
      expect(target.pages()).toHaveLength(1);
      expect(target.select).not.toHaveBeenCalled();
      expect(target.reportError).toHaveBeenCalledWith(expect.stringContaining("다시"));
    }
    const original = page();
    const current = editor(original);
    expect(current.split(request)).toBe(true);
    expect(current.pages()).toHaveLength(2);
    expect(current.pages()[0]?.[0]).toBe(original);
    expect(current.pages()[1]?.[0]?.elements.filter(({ type }) => type === "frame")).toHaveLength(2);
    expect(current.split(request)).toBe(false);
    expect(current.pages()).toHaveLength(2);
  });

  it("비율로 나누면 두 컷과 걸친 그림, 새 컷 폴더가 되돌리기 한 번에 들어간다", () => {
    const first = page(), { split, pages, select, reportError } = editor(first);
    expect(split()).toBe(true);
    expect(pages()).toHaveLength(2);
    const [next] = pages()[1]!;
    expect(next!.elements).toMatchObject([
      { id: "cut", name: "골목", y: 20, height: 190 }, { name: "골목", y: 230, height: 190 }, { id: "art", frameClipId: "cut" }, { type: "image", frameClipId: next!.elements[1]!.id },
    ]);
    expect(next!.groups?.map(({ name }) => name)).toEqual(["컷 폴더 · 골목", "컷 폴더 · 골목"]);
    expect(next).toMatchObject({ canvasH: 1000 });
    expect(pages()[0]![0]).toBe(first);
    expect(select).toHaveBeenCalledExactlyOnceWith("cut");
    expect(reportError).toHaveBeenLastCalledWith(null);
  });

  it("그은 선으로 나눈 두 모양은 먼저 읽는 쪽부터 놓고, 폴더는 만들지 않는다", () => {
    const [upper, lower] = [{ x: 20, y: 20, width: 400, height: 100 }, { x: 20, y: 140, width: 400, height: 280 }];
    let count = 0;
    const plan = planStudioCutSplit(page(), { cutId: "cut", way: { kind: "shapes", shapes: [lower, upper] } }, () => `new-${++count}`);
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.move.elements.filter(({ type }) => type === "frame")).toMatchObject([{ id: "cut", ...upper }, { id: "new-1", ...lower }]);
    expect(plan.move.records).not.toHaveProperty("groups");
  });

  it("파랗게 보기로 한 그림은 한 장 더 생긴 것도 파랗게 보인다", () => {
    setStudioColoredLayers(new Set(["art"]));
    const { split, pages } = editor(page());
    split();
    const copy = pages()[1]![0]!.elements.at(-1)!;
    expect(copy.id).not.toBe("art");
    expect([...getStudioColoredLayers()].toSorted()).toEqual(["art", copy.id].toSorted());
  });

  it.each([
    { name: "없는 컷", first: page([art]), request: across, says: "찾지 못했어요" },
    { name: "잠긴 컷", first: page([{ ...cut, locked: true } as El, art]), request: across, says: "잠긴 컷" },
    { name: "잠긴 폴더의 컷", first: page([{ ...cut, groupId: "g" } as El], { groups: [{ id: "g", name: "폴더", collapsed: false, hidden: false, locked: true }] }), request: across, says: "잠긴 컷" },
    { name: "간격을 빼면 너무 작아지는 컷", first: page([{ ...cut, height: 60 } as El]), request: across, says: "너무 작아져요" },
  ])("$name은 나누지 않고 까닭을 알린다", ({ first, request, says }) => {
    const { split, pages, reportError, select } = editor(first);
    expect(split(request)).toBe(false);
    expect(pages()).toHaveLength(1);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(says));
    expect(select).not.toHaveBeenCalled();
  });

  it("그리는 중이라 페이지를 바꿀 수 없으면 알리고, 불러오는 사이 원고가 바뀌었으면 아무것도 하지 않는다", () => {
    const busy = editor(page(), { applyPageMove: () => null });
    expect(busy.split()).toBe(false);
    expect(busy.reportError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("지금은 컷을 나눌 수 없어요"));
    const stale = editor(page(), { isCurrent: () => false });
    expect(stale.split()).toBe(false);
    expect(stale.pages()).toHaveLength(1);
    expect(stale.reportError).not.toHaveBeenCalled();
  });
});
