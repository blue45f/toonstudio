import { describe, expect, it, vi } from "vitest";

import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { planSharedGutterSegments } from "../studio-frame-folder";
import { beginStudioGutterDrag, runStudioCommitVerticalGapDrag, runStudioPreviewSharedGutterDrag, runStudioPreviewVerticalGapDrag, type StudioGutterDragSession } from "./studio-host-element-layout-helpers";

import type { PageState } from "../project/page-state";
import type { El, FrameEl } from "../studio-element-model";

const cut = (id: string, y: number, height: number) => ({ id, type: "frame", x: 24, y, width: 672, height }) as FrameEl & El;
const page = (canvasH: number, elements: El[] = [cut("top", 24, 400), cut("low", 460, 500)]): PageState => ({ id: "A", elements, bg: "#fff", bgGrad: null, canvasH });

/** 실제 커밋 기계에 이은 간격 손잡이. */
function editor(first: PageState) {
  const history = { current: [[first]] }, at = { current: 0 };
  const { commitCoalesced } = createStudioDeferredStrokeCommitEngine({
    activePage: first, pages: [first], elements: first.elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "", bg3dDccSourceRef: { current: null }, masterEditMode: false, pageEditLocked: false,
    advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: () => true, coalesceKeyRef: { current: null }, currentPageIdRef: { current: "A" }, pagesHiRef: at, pagesHistoryRef: history,
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: () => true, onHistoryBranch: vi.fn(), recordStudioHistoryTransition: vi.fn(),
    recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(), setError: vi.fn(), setSharedDocumentNotice: vi.fn(),
    drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
  } as unknown as StudioDeferredStrokeCommitEngineContext);
  const now = () => history.current[at.current]![0]!, announce = vi.fn();
  const drag = (...deltas: number[]) => {
    const { elements, canvasH } = now(), [segment] = planSharedGutterSegments(elements.filter((element): element is FrameEl & El => element.type === "frame"));
    const sessionRef: { current: StudioGutterDragSession | null } = { current: beginStudioGutterDrag(elements, segment!, canvasH) };
    for (const delta of deltas) runStudioPreviewVerticalGapDrag(sessionRef.current, delta, commitCoalesced);
    runStudioCommitVerticalGapDrag({ sessionRef, delta: deltas.at(-1)!, commitCoalesced, announceDrawingShortcut: announce });
  };
  return { drag, now, said: () => announce.mock.calls.map(([message]) => String(message)), steps: () => history.current.map(([shown]) => ({ low: (shown!.elements[1] as FrameEl).y, canvasH: shown!.canvasH })) };
}

describe("컷 사이 간격 끌기의 되돌리기", () => {
  it("페이지가 모자라 늘어나도 끌기 한 번은 되돌리기 한 번이다", () => {
    const { drag, steps } = editor(page(1000));
    drag(40, 120, 300);
    expect(steps()).toEqual([{ low: 460, canvasH: 1000 }, { low: 760, canvasH: 1284 }]);
  });

  it("끌다가 되돌아오면 페이지를 늘리지 않고, 자리가 넉넉해도 늘리지 않는다", () => {
    const back = editor(page(1000));
    back.drag(300, 10);
    expect(back.steps()).toEqual([{ low: 460, canvasH: 1000 }, { low: 470, canvasH: 1000 }]);
    const roomy = editor(page(2000));
    roomy.drag(300);
    expect(roomy.steps().at(-1)).toEqual({ low: 760, canvasH: 2000 });
  });

  it("같은 간격을 두 번 끌면 되돌리기도 두 번이다", () => {
    const { drag, steps } = editor(page(2000));
    drag(50);
    drag(50);
    expect(steps()).toEqual([{ low: 460, canvasH: 2000 }, { low: 510, canvasH: 2000 }, { low: 560, canvasH: 2000 }]);
  });

  it("페이지가 늘어날 수 있는 높이까지만 벌어진다", () => {
    const { drag, now, said } = editor(page(29_900, [cut("top", 24, 400), cut("low", 460, 29_400)]));
    drag(500);
    expect(now()).toMatchObject({ canvasH: 30_000, elements: [{ y: 24 }, { y: 576, height: 29_400 }] });
    expect(said()).toEqual([expect.stringContaining("30,000px")]);
  });

  it("더 옮길 자리가 없으면 되돌릴 것도 남기지 않고 바꿨다고 하지 않는다", () => {
    const joined = editor(page(1000, [cut("top", 24, 400), cut("low", 424, 400)]));
    joined.drag(-30, -80);
    expect(joined.steps()).toHaveLength(1);
    expect(joined.said()).toEqual([]);
    // 옮겼다가 제자리로 돌아온 것은 이미 한 단계가 생겼으므로 제자리까지 되돌려 놓는다.
    const returned = editor(page(1000));
    returned.drag(120, 0);
    expect(returned.now().elements).toMatchObject([{ y: 24 }, { y: 460 }]);
    expect(returned.said()).toEqual([]);
  });

  it("두 컷 사이의 선은 컷이 더 줄어들 수 없으면 되돌릴 것을 남기지 않는다", () => {
    const [segment] = planSharedGutterSegments([cut("top", 24, 400), cut("low", 460, 500)]), commit = vi.fn();
    const session = beginStudioGutterDrag([cut("top", 24, 400), cut("low", 460, 24)], segment!, 1000);
    expect([runStudioPreviewSharedGutterDrag(session, 60, commit), commit.mock.calls.length]).toEqual([0, 0]);
    expect([runStudioPreviewSharedGutterDrag(session, -60, commit), commit.mock.calls.length]).toEqual([-60, 1]);
  });
});
