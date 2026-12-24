import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { studioPageToCrdtPage } from "../live/studio-crdt-page-payload";
import { createEmptyStudioCommentsDocument, type StudioCommentsDocument } from "../review/comments";
import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { containingPanel } from "../workspace/element-geometry";
import { applyStudioPageMove } from "./studio-page-canvas-size";
import { anchorStudioPageCrop, planStudioPageCrop, studioElementsLeavingPage, studioSelectionCrop } from "./studio-page-crop";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioPlacesMove } from "../studio-history-journal";

const image = (id: string, x: number, y: number, extra: Partial<El> = {}) =>
  ({ id, type: "image", src: `/${id}.png`, x, y, width: 100, height: 200, rotation: 0, ...extra }) as El;
const elements = [
  { id: "paper", type: "draw", kind: "rect", points: [0, 0, 720, 1000], stroke: "#fff8e7", strokeWidth: 0, fill: "#fff8e7" },
  { id: "cut", type: "frame", x: 100, y: 300, width: 400, height: 500, points: [0, 0, 400, 20, 400, 500, 0, 480] },
  image("ink", 150, 400, { maskSrc: "/mask.png" } as Partial<El>), image("corner", 10, 20, { hidden: true }),
  { id: "say", type: "bubble", variant: "speech", text: "여기!", x: 500, y: 100, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, tailAnchorPoint: { x: 200, y: 450 }, extraTailAnchorPoints: [{ x: 260, y: 460 }] },
  { id: "wings", type: "draw", points: [200, 500, 240, 560], stroke: "#111111", strokeWidth: 4, pressures: [0.3, 0.8], symmetry: { type: "vertical", centerX: 300, centerY: 550 } },
] as El[];
const page = (extra: Partial<PageState> = {}): PageState => ({ id: "A", elements, bg: "#ffffff", bgGrad: null, canvasH: 1000, ...extra });
const size = { width: 720, height: 1000 };
const byId = (list: readonly El[]) => Object.fromEntries(list.map((element) => [element.id, element])) as Record<string, El>;

describe("페이지를 어느 쪽으로든 늘리거나 자르기", () => {
  it("기준점은 지금 그림이 붙어 있을 자리다. 반대쪽이 늘거나 잘린다", () => {
    expect(anchorStudioPageCrop(size, { width: 920, height: 1600 }, { x: 0, y: 0 })).toEqual({ width: 920, height: 1600, x: 0, y: 0 });
    expect(anchorStudioPageCrop(size, { width: 920, height: 1600 }, { x: 1, y: 1 })).toEqual({ width: 920, height: 1600, x: -200, y: -600 });
    expect(anchorStudioPageCrop(size, { width: 921, height: 800 }, { x: 0.5, y: 0.5 })).toEqual({ width: 921, height: 800, x: -100, y: 100 });
  });

  it("위와 왼쪽을 늘리면 모든 요소와 꼬리의 점, 획의 축이 함께 밀리고, 바탕 도형은 새 페이지를 덮는다", () => {
    const move = planStudioPageCrop(page(), { width: 920, height: 1600, x: -200, y: -600 });
    expect(move.size).toEqual({ width: 920, height: 1600 });
    expect(byId(move.elements)).toMatchObject({
      paper: { points: [0, 0, 920, 1600] }, cut: { x: 300, y: 900, width: 400, height: 500, points: [0, 0, 400, 20, 400, 500, 0, 480] },
      ink: { x: 350, y: 1000, maskSrc: "/mask.png" }, corner: { x: 210, y: 620, hidden: true },
      say: { x: 700, y: 700, tailAnchorPoint: { x: 400, y: 1050 }, extraTailAnchorPoints: [{ x: 460, y: 1060 }] },
      wings: { points: [400, 1100, 440, 1160], pressures: [0.3, 0.8], symmetry: { centerX: 500, centerY: 1150 } },
    });
  });

  it("고른 것의 보이는 칸에 맞춰 자른다. 돌린 그림도 보이는 자리로 재고, 고른 것이 없으면 없다", () => {
    expect(studioSelectionCrop(page(), ["cut"])).toEqual({ x: 100, y: 300, width: 400, height: 500 });
    expect(studioSelectionCrop(page(), ["cut", "say"])).toEqual({ x: 100, y: 100, width: 520, height: 700 });
    // 왼쪽 위를 축으로 90도 돌린 100×200 그림은 왼쪽으로 200, 아래로 100을 차지한다.
    expect(studioSelectionCrop(page({ elements: [image("turned", 500, 100, { rotation: 90 } as Partial<El>)] }), ["turned"])).toEqual({ x: 300, y: 100, width: 200, height: 100 });
    // 직접 그린 말풍선은 대사 칸 밖으로도 그려진다.
    const drawn = { ...elements.find(({ id }) => id === "say")!, id: "drawn", customShapePoints: [-20, 10, 120, 0, 130, 80, 40, 150] } as El;
    expect(studioSelectionCrop(page({ elements: [drawn] }), ["drawn"])).toEqual({ x: 480, y: 100, width: 150, height: 150 });
    expect(studioSelectionCrop(page(), [])).toBeNull();
  });

  it("페이지 밖으로 나간 것은 지우지 않고 남기며, 무엇이 나가는지 알려 준다. 다시 늘리면 그대로 돌아온다", () => {
    const crop = studioSelectionCrop(page(), ["cut"])!;
    expect(studioElementsLeavingPage(page(), crop).map(({ id }) => id)).toEqual(["corner", "say"]);
    const cropped = planStudioPageCrop(page(), crop);
    expect(cropped.elements.map(({ id }) => id)).toEqual(elements.map(({ id }) => id));
    expect(byId(cropped.elements)).toMatchObject({ cut: { x: 0, y: 0 }, corner: { x: -90, y: -280 }, say: { x: 400, y: -200 } });
    const again = planStudioPageCrop(page({ elements: cropped.elements, canvasW: 400, canvasH: 500 }), { ...size, x: -100, y: -300 });
    // 페이지가 컷만 해지면 바탕색이 컷 안으로 잘릴 뻔했다. 잘리지 않게 적어 둔 것만 다르다.
    expect(again.elements).toEqual(elements.map((element) => (element.id === "paper" ? { ...element, noClip: true } : element)));
  });

  it("페이지를 줄여 바탕색이 컷과 비슷한 크기가 돼도 컷 밖의 바탕색이 사라지지 않는다", () => {
    const cut = { id: "cut", type: "frame", x: 24, y: 100, width: 672, height: 600 } as El, paper = elements[0]!;
    const before = page({ elements: [paper, cut] });
    expect(containingPanel(paper, before.elements)).toBeNull();
    const { elements: after } = planStudioPageCrop(before, { width: 720, height: 800, x: 0, y: 0 });
    expect(after[0]).toMatchObject({ points: [0, 0, 720, 800], noClip: true });
    expect(after[1]).toEqual(cut);
  });

  it("자와 따라 그리기 그림, 안내선, 댓글 핀, 대칭 축도 함께 밀리고, 되돌리면 원래 값으로 돌아온다", () => {
    const assist = createDefaultStudioDrawingAssistDocument({ canvasWidth: 720, canvasHeight: 1000 });
    const drawingAssist = { ...assist, perspective: { ...assist.perspective, eyeLevelY: 400, points: [{ id: "a", x: -50, y: 400 }] } };
    const drawingPractice = { version: 1, view: { centerX: 360, centerY: 500 } } as unknown as PageState["drawingPractice"];
    const { records, places } = planStudioPageCrop(page({ drawingAssist, drawingPractice }), { width: 920, height: 1600, x: -200, y: -600 });
    expect(records.drawingAssist).toMatchObject({ perspective: { eyeLevelY: 1000, points: [{ x: 150, y: 1000 }] }, isometric: { originX: assist.isometric.originX + 200, originY: assist.isometric.originY + 600 } });
    expect(records.drawingPractice).toMatchObject({ view: { centerX: 560, centerY: 1100 } });
    const comments = { ...createEmptyStudioCommentsDocument(), threads: [{ id: "c", anchor: { type: "point", pageId: "A", x: 0.5, y: 0.5 } }] } as unknown as StudioCommentsDocument;
    const before = { guides: [{ id: "v", type: "v" as const, pos: 100 }, { id: "h", type: "h" as const, pos: 50 }], comments, symmetryCentre: { x: 360, y: 500 } };
    const { next, back } = places(before);
    expect(next.guides.map(({ pos }) => pos)).toEqual([300, 650]);
    expect(next.symmetryCentre).toEqual({ x: 560, y: 1100 });
    expect(next.comments.threads[0]!.anchor).toMatchObject({ x: 560 / 920, y: 1100 / 1600 });
    expect(back(next)).toEqual(before);
  });

  it("재단선도 그림과 함께 밀리고, 방향만 뜻하는 먼 소실점은 그대로 둔다", () => {
    const assist = createDefaultStudioDrawingAssistDocument({ canvasWidth: 720, canvasHeight: 1000 }), far = { id: "far", x: 1_732_050, y: -1_000_000 };
    const drawingAssist = { ...assist, perspective: { ...assist.perspective, eyeLevelY: null, points: [far, { id: "near", x: 400, y: 200 }] } };
    const printFrames = [{ trim: { x: 40, y: 60, width: 640, height: 900 }, bleed: 12, inner: null }];
    const { records } = planStudioPageCrop(page({ drawingAssist, printFrames }), { width: 400, height: 500, x: 100, y: 300 });
    expect(records.printFrames).toEqual([{ trim: { x: -60, y: -240, width: 640, height: 900 }, bleed: 12, inner: null }]);
    expect(records.drawingAssist!.perspective.points).toEqual([far, { id: "near", x: 300, y: -100 }]);
    const distantOnly = { ...assist, perspective: { ...assist.perspective, eyeLevelY: null, points: [far] } };
    expect(planStudioPageCrop(page({ drawingAssist: distantOnly }), { width: 400, height: 500, x: 0, y: 300 }).records.drawingAssist!.perspective.points).toEqual([far]);
  });

  it("옮긴 요소는 모두 공유 원고의 저장 규칙을 지킨다", () => {
    const { elements: moved, records, size: next } = planStudioPageCrop(page({ drawingAssist: createDefaultStudioDrawingAssistDocument({ canvasWidth: 720, canvasHeight: 1000 }) }), { width: 400, height: 500, x: 100, y: 300 });
    for (const element of moved) {
      expect(() => (element.type === "draw"
        ? studioDrawElementToCrdtStroke("A", element as Parameters<typeof studioDrawElementToCrdtStroke>[1])
        : studioElementToCrdtSceneElement("A", element as Parameters<typeof studioElementToCrdtSceneElement>[1]))).not.toThrow();
    }
    expect(studioPageToCrdtPage({ ...page(), elements: moved, canvasW: next.width, canvasH: next.height, ...records }).payload.props).toMatchObject({ canvasW: 400, canvasH: 500 });
  });

  it("한 번에 커밋되어 되돌리기 한 번으로 돌아오고, 크기의 한도를 넘거나 그대로면 단계를 만들지 않는다", () => {
    const first = page(), history = { current: [[first]] }, at = { current: 0 }, reportError = vi.fn(), notePlaces = vi.fn<(places: StudioPlacesMove) => void>();
    const { commit } = createStudioDeferredStrokeCommitEngine({
      activePage: first, pages: [first], elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
      collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "", bg3dDccSourceRef: { current: null }, masterEditMode: false, pageEditLocked: false,
      advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: () => true, coalesceKeyRef: { current: null }, currentPageIdRef: { current: "A" }, pagesHiRef: at, pagesHistoryRef: history,
      studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: () => true, onHistoryBranch: vi.fn(), recordStudioHistoryTransition: vi.fn(),
      recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(), setError: reportError, setSharedDocumentNotice: vi.fn(),
      drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
    } as unknown as StudioDeferredStrokeCommitEngineContext);
    const apply = (crop: Parameters<typeof planStudioPageCrop>[1]) => applyStudioPageMove({
      plan: (latest) => planStudioPageCrop(latest, crop), disabled: false, latestPage: () => history.current[at.current]![0]!, hasOtherPages: () => false, commit, notePlaces, reportError,
    });
    expect(apply({ width: 720, height: 30_001, x: 0, y: 0 })).toBe(false);
    expect(reportError).toHaveBeenCalledOnce();
    expect(apply({ ...size, x: 0, y: 0 })).toBe(true);
    expect(history.current).toHaveLength(1);
    expect(notePlaces).not.toHaveBeenCalled();
    expect(apply({ width: 400, height: 500, x: 100, y: 300 })).toBe(true);
    expect(history.current).toHaveLength(2);
    expect(history.current[1]![0]).toMatchObject({ canvasW: 400, canvasH: 500 });
    expect(notePlaces).toHaveBeenCalledOnce();
    expect(history.current[0]![0]).toBe(first);
  });
});
