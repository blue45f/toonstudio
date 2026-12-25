import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBg3dSixPassEditReason } from "./runtime/bg3d-six-pass/studio-bg3d-six-pass-edit-guard";
import { createBg3dBundleProjectFixture } from "../bg3d/studio-bg3d-bundle-project.test-fixture";
import { captureLayerComp } from "../layer/studio-layer-comps";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../live/studio-crdt-page-bridge";
import * as pagePayload from "../live/studio-crdt-page-payload";
import { assertStudioCrdtRestorableRemovals, publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { STUDIO_CRDT_PAGE_MAX_BYTES } from "../live/studio-crdt-scene-schema";
import { computeMagicResize, presetCanvasSize } from "../workspace/magic-resize";
import { withPageMeta } from "../studio-page-meta";
import { duplicateMirroredPage, duplicatePageState } from "../workspace/pages";
import { serializeStudioProjectFile } from "../project/project-file";
import { planStudioOfflineSceneTransition } from "../offline/branch-merge/studio-offline-branch-scene-bridge";
import { discardStudioRetainedStrokeRedo } from "../workspace/retained-stroke-history";
import { studioWebtoonCanvasMagicResizePresetForId } from "../studio-webtoon-canvas-presets";

import { createStudioCrdtTransitionPublisher } from "./runtime/createStudioCrdtTransitionPublisher";
import { createStudioDeferredStrokeCommitEngine } from "./studio-deferred-stroke-commit";

import type { StudioCrdtSceneGraphRuntime } from "../live/StudioLiveCollaborationProvider";
import type { DrawEl, El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioRetainedStrokeUndoneBatch } from "../workspace/retained-stroke-history";
import type { StudioCrdtTransitionPublisher } from "./runtime/createStudioCrdtTransitionPublisher";
import type { PendingStrokeCommitBatch, StudioDeferredStrokeCommitEngineContext } from "./studio-deferred-stroke-commit";

const stroke: DrawEl = {
  id: "undone", type: "draw", mode: "pen", kind: "freehand", brush: "pencil",
  points: [10, 10, 30, 30], stroke: "#000000", strokeWidth: 10,
};
const element: El = {
  id: "layer", type: "image", x: 0, y: 0, width: 20, height: 20,
  src: "data:image/png;base64,AA==", rotation: 0, opacity: 1,
};

function createEditor(page: PageState = {
  id: "A", elements: [element], bg: "#ffffff", bgGrad: null, canvasH: 1080,
}) {
  const undone = { current: { pageId: "A", strokes: [stroke], retryCount: 0, historyIndex: 0 } as StudioRetainedStrokeUndoneBatch | null };
  const discardPixels = vi.fn();
  const state = {
    activePage: page, pages: [page], elements: page.elements,
    editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
    collaborationAccessRef: { current: { locked: false } },
    collaborationLockMessage: () => "locked", bg3dDccSourceRef: { current: null },
    masterEditMode: false, pageEditLocked: false, advancedFillApplyingRef: { current: false },
    invalidateAdvancedFillWork: vi.fn(() => true), coalesceKeyRef: { current: null as string | null },
    currentPageIdRef: { current: "A" }, pagesHiRef: { current: 0 }, pagesHistoryRef: { current: [[page]] },
    studioCrdtDocumentRef: { current: null as StudioCrdtDocument | null },
    studioCrdtSceneRuntimeRef: { current: null as StudioCrdtSceneGraphRuntime | Pick<StudioCrdtSceneGraphRuntime, "admitNativePageMutation"> | null },
    publishStudioCrdtSceneTransition: vi.fn<StudioCrdtTransitionPublisher["publishSceneTransition"]>(() => true),
    onHistoryBranch: vi.fn(() => { discardStudioRetainedStrokeRedo(undone, discardPixels); }),
    recordStudioHistoryTransition: vi.fn(), recordStudioHistoryJournalPages: vi.fn(),
    noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(),
    setError: vi.fn(), setSharedDocumentNotice: vi.fn(),
    drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } },
    pendingStrokeCommitsRef: { current: null as PendingStrokeCommitBatch | null },
    flushPendingStrokeCommitsRef: { current: vi.fn(() => true) },
  };
  // Rendering/provider ports are intentionally absent: these page-history operations must not
  // depend on a mounted canvas or a GPU provider. All history and validation code is real.
  const engine = () => createStudioDeferredStrokeCommitEngine(state as unknown as StudioDeferredStrokeCommitEngineContext);
  return { state, engine, undone, discardPixels, page };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("플랫폼 규격의 정본 커밋과 실행 취소 발행", () => {
  it.each([false, true])("공유 삭제에서 복구할 수 없는 원본은 로컬 기록·래스터·오프라인 발행 전에 막는다 (offline=%s)", (offline) => {
    const unsupported = { id: "stuck", type: "text", text: "원본", x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0, name: "가".repeat(6_000) } satisfies El;
    const neighbor = { ...element, id: "neighbor" };
    const page = { id: "A", elements: [unsupported, neighbor], bg: "#ffffff", bgGrad: null, canvasH: 1080 } satisfies PageState;
    const editor = createEditor(page), document = new StudioCrdtDocument();
    const publish = vi.fn(publishStudioCrdtSceneGraphDiff), raster = vi.fn(), stage = vi.fn(() => ({ staged: true, operations: 1, unsupported: [] }));
    const runtime = { publish, assertRestorableRemovals: assertStudioCrdtRestorableRemovals, publishRasterHistoryTransition: raster,
      offlineBranch: { shouldStageSceneTransition: () => offline, stageSceneTransition: stage } } as unknown as StudioCrdtSceneGraphRuntime;
    const publisher = createStudioCrdtTransitionPublisher({actorId: "author", automaticRasterPublicationEnabled: true,
      getDocument: () => document, getRuntime: () => runtime, reportError: editor.state.setError, reportNotice: editor.state.setSharedDocumentNotice});
    editor.state.studioCrdtDocumentRef.current = document;
    editor.state.studioCrdtSceneRuntimeRef.current = runtime;
    editor.state.publishStudioCrdtSceneTransition.mockImplementation(publisher.publishSceneTransition);
    try {
      const before = document.encodeStateAsUpdate();
      expect(editor.engine().commit([{ ...neighbor, x: 5 }])).toBe(false);
      expect(editor.state.pagesHistoryRef.current).toEqual([[page]]);
      expect(editor.state.pagesHiRef.current).toBe(0);
      expect(editor.state.setError).toHaveBeenCalledWith(expect.stringContaining("삭제하지 않았어요"));
      expect(publish).not.toHaveBeenCalled(); expect(raster).not.toHaveBeenCalled(); expect(stage).not.toHaveBeenCalled();
      expect(document.encodeStateAsUpdate()).toEqual(before);
    } finally { document.destroy(); }
  });

  it("네이버와 카카오 규격을 각각 한 단계로 확정하고 직전 규격을 정본과 피어에 복원한다", () => {
    const editor = createEditor({ id: "A", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 });
    const document = new StudioCrdtDocument();
    const publish = vi.fn(publishStudioCrdtSceneGraphDiff);
    const runtime = {
      publish,
      reconcilePages: reconcileStudioCrdtSceneGraphPages,
    } as unknown as StudioCrdtSceneGraphRuntime;
    const publisher = createStudioCrdtTransitionPublisher({
      actorId: "author", automaticRasterPublicationEnabled: false,
      getDocument: () => document, getRuntime: () => runtime,
      reportError: editor.state.setError, reportNotice: editor.state.setSharedDocumentNotice,
    });
    editor.state.studioCrdtDocumentRef.current = document;
    editor.state.studioCrdtSceneRuntimeRef.current = runtime;
    editor.state.publishStudioCrdtSceneTransition.mockImplementation(publisher.publishSceneTransition);
    try {
      for (const [presetId, expectedHeight] of [["webtoon-naver", 8348], ["webtoon-kakao", 8000]] as const) {
        const currentPage = editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current][0];
        const size = presetCanvasSize(studioWebtoonCanvasMagicResizePresetForId(presetId), 720);
        const resized = computeMagicResize(currentPage.elements, { width: 720, height: currentPage.canvasH }, size);
        expect(editor.engine().commit(resized, { canvasH: size.height })).toBe(true);
        expect(editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current][0].canvasH).toBe(expectedHeight);
        expect(document.getPage("A")?.payload.props.canvasH).toBe(expectedHeight);
      }
      expect(editor.state.pagesHistoryRef.current.map((pages) => pages[0].canvasH)).toEqual([1080, 8348, 8000]);
      expect(editor.state.pagesHiRef.current).toBe(2);
      expect(editor.state.recordStudioHistoryTransition).toHaveBeenCalledTimes(2);
      const history = editor.state.pagesHistoryRef.current;
      expect(publisher.publishHistoryTransition(history[2], history[1])).toBe(true);
      expect(publish).toHaveBeenLastCalledWith(document, history[2], history[1], { registerNewDraws: false });
      expect(document.getPage("A")?.payload.props.canvasH).toBe(8348);
      const peer = new StudioCrdtDocument(document.encodeStateAsUpdate());
      try {
        expect(peer.getPage("A")?.payload.props.canvasH).toBe(8348);
        expect(peer.getPages().map(({ id }) => id)).toEqual(["A"]);
      } finally {
        peer.destroy();
      }
      expect(editor.state.setError).not.toHaveBeenCalled();
    } finally {
      document.destroy();
    }
  });
});

describe("accepted history branches consume retained stroke redo", () => {
  it.each(["elements", "coalesced", "pages"] as const)("consumes redo after a %s edit", (kind) => {
    const editor = createEditor();
    const changed = [{ ...element, opacity: 0.4 }];
    const engine = editor.engine();
    if (kind === "elements") expect(engine.commit(changed)).toBe(true);
    else if (kind === "coalesced") engine.commitCoalesced(changed, "opacity");
    else expect(engine.commitPages([{ ...editor.page, elements: changed }])).toBe(true);
    expect(editor.undone.current).toBeNull();
    expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith(["undone"]);
    expect(editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current]?.[0]?.elements[0]?.opacity).toBe(0.4);
  });

  it("also consumes redo when a coalesced edit replaces the current snapshot", () => {
    const editor = createEditor();
    editor.state.coalesceKeyRef.current = "opacity";
    editor.engine().commitCoalesced([{ ...element, opacity: 0.4 }], "opacity");
    expect(editor.state.pagesHistoryRef.current).toHaveLength(1);
    expect(editor.undone.current).toBeNull();
    expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith(["undone"]);
  });

  it.each(["save", "collaboration", "review", "publication"] as const)("preserves redo when %s rejects the edit", (gate) => {
    const editor = createEditor();
    if (gate === "save") editor.state.documentSaveInFlightRef.current = true;
    if (gate === "collaboration") editor.state.collaborationAccessRef.current.locked = true;
    if (gate === "review") editor.state.pageEditLocked = true;
    if (gate === "publication") editor.state.publishStudioCrdtSceneTransition.mockReturnValue(false);
    const before = editor.undone.current;
    const engine = editor.engine();
    expect(engine.commit([{ ...element, opacity: 0.4 }])).toBe(false);
    engine.commitCoalesced([{ ...element, opacity: 0.4 }], "opacity");
    expect(editor.undone.current).toBe(before);
    expect(editor.discardPixels).not.toHaveBeenCalled();
    expect(editor.state.onHistoryBranch).not.toHaveBeenCalled();
    expect(editor.state.pagesHistoryRef.current).toEqual([[editor.page]]);
  });
});

describe("offline page changes preserve the layer comp wire limit", () => {
  function pageAtWireLimit(): PageState {
    const elements = Array.from({ length: 20 }, (_, index) => ({ ...element, id: `e${index}` }));
    const comp = {
      ...captureLayerComp("표시", elements.map(({ id }) => ({ id, visible: true, opacity: 1 })), "comp", 1),
      notes: "",
    };
    const page: PageState = {
      id: "A", elements, bg: "#ffffff", bgGrad: null, canvasH: 1080, note: "x", layerComps: [comp],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(pagePayload.studioPageToCrdtPage(page).payload)).byteLength;
    comp.notes = "x".repeat(STUDIO_CRDT_PAGE_MAX_BYTES - bytes);
    expect(new TextEncoder().encode(JSON.stringify(pagePayload.studioPageToCrdtPage(page).payload)).byteLength)
      .toBe(STUDIO_CRDT_PAGE_MAX_BYTES);
    expect(() => serializeStudioProjectFile({ version: 2, pagesList: [page] })).not.toThrow();
    return page;
  }

  function expectRejectedStatePreserved(editor: ReturnType<typeof createEditor>, history: PageState[][]) {
    expect(editor.state.pagesHistoryRef.current).toBe(history);
    expect(editor.state.pagesHiRef.current).toBe(0);
    expect(editor.undone.current).not.toBeNull();
    expect(editor.discardPixels).not.toHaveBeenCalled();
    expect(editor.state.onHistoryBranch).not.toHaveBeenCalled();
    expect(editor.state.setPagesHistory).not.toHaveBeenCalled();
    expect(editor.state.recordStudioHistoryTransition).not.toHaveBeenCalled();
    expect(editor.state.publishStudioCrdtSceneTransition).not.toHaveBeenCalled();
    expect(editor.state.invalidateAdvancedFillWork).not.toHaveBeenCalled();
    expect(editor.state.setError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("레이어 보기 저장 용량"));
  }

  it.each(["duplicate", "mirror"] as const)("rejects %s when remapped UUIDs make the preset exceed its budget", (operation) => {
    const page = pageAtWireLimit();
    const editor = createEditor(page);
    const history = editor.state.pagesHistoryRef.current;
    const copy = operation === "duplicate"
      ? duplicatePageState(page, () => crypto.randomUUID())
      : duplicateMirroredPage(page, () => crypto.randomUUID(), 800);
    expect(copy.layerComps?.[0].layerStates[copy.elements[0].id]?.layerId).toBe(copy.elements[0].id);
    expect(() => pagePayload.studioPageToCrdtPage(copy)).toThrow(/8KiB/u);
    editor.state.pendingStrokeCommitsRef.current = { pageId: page.id, strokes: [stroke], retryCount: 0 };

    expect(editor.engine().commitPages([page, copy])).toBe(false);

    expectRejectedStatePreserved(editor, history);
    expect(editor.state.flushPendingStrokeCommitsRef.current).not.toHaveBeenCalled();
    expect(editor.state.pendingStrokeCommitsRef.current?.strokes).toEqual([stroke]);
  });

  it.each(["elements", "pages"] as const)("rejects a one-byte page note increase through %s before accepting history", (operation) => {
    const page = pageAtWireLimit();
    const editor = createEditor(page);
    const history = editor.state.pagesHistoryRef.current;
    editor.state.coalesceKeyRef.current = "existing-edit";
    const nextPages = withPageMeta([page], page.id, { note: "xy" });
    expect(() => pagePayload.studioPageToCrdtPage(nextPages[0])).toThrow(/8KiB/u);

    const accepted = operation === "elements"
      ? editor.engine().commit(page.elements, { note: "xy" })
      : editor.engine().commitPages(nextPages);

    expect(accepted).toBe(false);
    expectRejectedStatePreserved(editor, history);
    expect(editor.state.coalesceKeyRef.current).toBe("existing-edit");
    expect(page.note).toBe("x");
  });

  it.each(["elements", "pages"] as const)("accepts a valid correction or preset deletion through %s", (operation) => {
    for (const patch of [{ note: "x" }, { layerComps: [] }]) {
      const page = { ...pageAtWireLimit(), note: "xy" };
      const editor = createEditor(page);
      expect(() => pagePayload.studioPageToCrdtPage(page)).toThrow(/8KiB/u);

      const accepted = operation === "elements"
        ? editor.engine().commit(page.elements, patch)
        : editor.engine().commitPages([{ ...page, ...patch }]);

      expect(accepted).toBe(true);
      const acceptedPages = editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current];
      expect(() => serializeStudioProjectFile({ version: 2, pagesList: acceptedPages })).not.toThrow();
      expect(editor.undone.current).toBeNull();
      expect(editor.state.setError).not.toHaveBeenCalled();
    }
  });

  it.each(["elements", "coalesced", "pages"] as const)("does not serialize unchanged page metadata during a %s drawing edit", (operation) => {
    const page = pageAtWireLimit();
    const editor = createEditor(page);
    const serialize = vi.spyOn(pagePayload, "studioPageToCrdtPage");
    const nextElements = [...page.elements, stroke];

    if (operation === "elements") expect(editor.engine().commit(nextElements)).toBe(true);
    else if (operation === "coalesced") editor.engine().commitCoalesced(nextElements, "draw");
    else expect(editor.engine().commitPages([{ ...page, elements: nextElements }])).toBe(true);

    expect(serialize).not.toHaveBeenCalled();
    expect(editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current][0].elements).toContain(stroke);
    expect(editor.undone.current).toBeNull();
  });

  it("keeps the existing offline editing scope for pages without presets", () => {
    const editor = createEditor();
    expect(editor.engine().commit(editor.page.elements, { note: "x".repeat(9000) })).toBe(true);
    const current = editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current][0];
    expect(editor.engine().commitPages([{ ...current, note: `${current.note}x` }])).toBe(true);
    const accepted = editor.state.pagesHistoryRef.current[editor.state.pagesHiRef.current][0];
    expect(accepted.note).toHaveLength(9001);
    expect(accepted.layerComps).toBeUndefined();
    expect(editor.state.setError).not.toHaveBeenCalled();
  });
});

describe("deferred stroke collaboration echo history", () => {
  it("restores a one-stroke undo frontier when CRDT echo already reached the previous snapshot", () => {
    const echoedPage: PageState = {
      id: "A",
      elements: [element, stroke],
      bg: "#ffffff",
      bgGrad: null,
      canvasH: 1080,
    };
    const editor = createEditor(echoedPage);
    editor.state.pagesHistoryRef.current = [[echoedPage], [echoedPage]];
    editor.state.pagesHiRef.current = 1;

    editor.engine().expandDeferredStrokeCommitHistory({
      pageId: "A",
      strokes: [stroke],
      retryCount: 0,
    });

    const history = editor.state.pagesHistoryRef.current;
    expect(history).toHaveLength(2);
    expect(history[0]?.[0]?.elements.map(({ id }) => id)).toEqual(["layer"]);
    expect(history[1]?.[0]?.elements.map(({ id }) => id)).toEqual(["layer", "undone"]);
    expect(editor.state.pagesHiRef.current).toBe(1);
    expect(editor.state.setPagesHistory).toHaveBeenCalledOnce();
    expect(editor.state.recordStudioHistoryJournalPages).not.toHaveBeenCalled();
  });

  it("rebuilds per-stroke prefixes from a clean base after two echoed pending strokes", () => {
    const second: DrawEl = { ...stroke, id: "second", points: [40, 40, 70, 70] };
    const echoedPage: PageState = {
      id: "A",
      elements: [element, stroke, second],
      bg: "#ffffff",
      bgGrad: null,
      canvasH: 1080,
    };
    const editor = createEditor(echoedPage);
    editor.state.pagesHistoryRef.current = [[echoedPage], [echoedPage]];
    editor.state.pagesHiRef.current = 1;

    editor.engine().expandDeferredStrokeCommitHistory({
      pageId: "A",
      strokes: [stroke, second],
      retryCount: 0,
    });

    const history = editor.state.pagesHistoryRef.current;
    expect(history).toHaveLength(3);
    expect(history[0]?.[0]?.elements.map(({ id }) => id)).toEqual(["layer"]);
    expect(history[1]?.[0]?.elements.map(({ id }) => id)).toEqual(["layer", "undone"]);
    expect(history[2]?.[0]?.elements.map(({ id }) => id)).toEqual([
      "layer",
      "undone",
      "second",
    ]);
    expect(editor.state.pagesHiRef.current).toBe(2);
    expect(editor.state.recordStudioHistoryJournalPages).toHaveBeenCalledWith(1, 2);
  });
});


describe("오프라인 변경을 유지하는 원자적 페이지 커밋", () => {
  it("오래된 정본 높이가 대기 중인 캔버스 규격과 연속 히스토리를 덮어쓰지 않는다", () => {
    const editor = createEditor({ id: "A", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 });
    let pendingHeight = 1080;
    const projectPages = vi.fn((canonical: PageState[]) => canonical.map((page) => ({ ...page, canvasH: pendingHeight })));
    const runtime = {
      reconcilePages: vi.fn((local: PageState[]) => ({ pages: local.map((page) => ({ ...page, canvasH: 1080 })) })),
      offlineBranch: { status: { pendingOperations: 1 }, projectPages },
    };
    Object.assign(editor.state, {
      studioCrdtDocumentRef: { current: {
        getStrokes: () => [], getSceneElements: () => [], getPages: () => [], getLayerGroups: () => [],
      } },
      studioCrdtSceneRuntimeRef: { current: runtime },
      publishStudioCrdtSceneTransition: vi.fn((_before: PageState[], next: PageState[]) => {
        pendingHeight = next[0].canvasH;
        return true;
      }),
    });
    const engine = editor.engine();
    expect(engine.commit([], { canvasH: 8348 })).toBe(true);
    expect(engine.commit([], { canvasH: 8000 })).toBe(true);
    expect(editor.state.pagesHistoryRef.current.map((pages) => pages[0].canvasH)).toEqual([1080, 8348, 8000]);
    expect(editor.state.pagesHiRef.current).toBe(2);
    expect(projectPages).toHaveBeenCalledTimes(2);
    expect(editor.state.setError).not.toHaveBeenCalled();
  });
});

describe("연결이 끊긴 동안 바꾼 페이지 설정", () => {
  it.each([["메모", { note: "여기서 숨을 고른다" }], ["색보정", { grade: { brightness: 1.2, contrast: 1, saturation: 1, hue: 0, sepia: 0, grayscale: 0, vignette: 0 } }]] as const)(
    "처음 넣은 %s을(를) 조용히 지우지 않고, 까닭을 알린 채 되돌리기 칸도 만들지 않는다", (_name, patch) => {
      const editor = createEditor(), document = new StudioCrdtDocument();
      const stageSceneTransition: NonNullable<StudioCrdtSceneGraphRuntime["offlineBranch"]>["stageSceneTransition"] = (before, after) => {
        const { mutations, unsupported } = planStudioOfflineSceneTransition(before, after);
        return { staged: mutations.length > 0 && unsupported.length === 0, operations: mutations.length, unsupported };
      };
      const runtime = { reconcilePages: reconcileStudioCrdtSceneGraphPages,
        offlineBranch: { status: { pendingOperations: 0 }, shouldStageSceneTransition: () => true, stageSceneTransition,
          canMirrorPendingStrokeTransition: () => false } } as unknown as StudioCrdtSceneGraphRuntime;
      const publisher = createStudioCrdtTransitionPublisher({ actorId: "author", automaticRasterPublicationEnabled: false,
        getDocument: () => document, getRuntime: () => runtime, reportError: editor.state.setError, reportNotice: editor.state.setSharedDocumentNotice });
      editor.state.studioCrdtDocumentRef.current = document;
      editor.state.studioCrdtSceneRuntimeRef.current = runtime;
      editor.state.publishStudioCrdtSceneTransition.mockImplementation(publisher.publishSceneTransition);
      try {
        document.upsertPage({ ...pagePayload.studioPageToCrdtPage(editor.page) });
        expect(editor.engine().commitPages([{ ...editor.page, ...patch }])).toBe(false);
        expect(editor.state.setError).toHaveBeenLastCalledWith(expect.stringContaining("연결"));
        expect(editor.state.pagesHistoryRef.current).toEqual([[editor.page]]);
      } finally {
        document.destroy();
      }
    });
});

describe("6패스 보존 페이지 제거의 원고 사전 거부", () => {
  it.each(["delete-page", "wipe-document"])("%s는 pending 획·history·피어를 건드리기 전에 구체 안내로 거부한다", async (operation) => {
    const fixture = await createBg3dBundleProjectFixture(), native: PageState = { ...fixture.project.pagesList[0], elements: [] };
    const editor = createEditor(native), before = editor.state.pagesHistoryRef.current;
    const ordinary = { ...native, id: "ordinary-page", bg3dLtBundles: undefined };
    editor.state.pendingStrokeCommitsRef.current = { pageId: native.id, strokes: [stroke], retryCount: 0 };
    const result = editor.engine().commitPages(operation === "delete-page" ? [ordinary] : []);
    expect(result).toBe(false); expect(editor.state.pagesHistoryRef.current).toBe(before);
    expect(editor.state.setError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("페이지의 전체 삭제는 아직 지원하지 않아요"));
    expect(editor.state.flushPendingStrokeCommitsRef.current).not.toHaveBeenCalled();
    expect(editor.state.setPagesHistory).not.toHaveBeenCalled(); expect(editor.state.setPagesHi).not.toHaveBeenCalled();
    expect(editor.state.recordStudioHistoryJournalPages).not.toHaveBeenCalled(); expect(editor.state.publishStudioCrdtSceneTransition).not.toHaveBeenCalled();
    expect(editor.state.pendingStrokeCommitsRef.current?.strokes).toEqual([stroke]);
  });
  it("일반 페이지 제거와 native 페이지의 레이어 비우기는 기존 원고 commit을 유지한다", async () => {
    const ordinary = createEditor(), extra = { ...ordinary.page, id: "ordinary-second" };
    ordinary.state.pagesHistoryRef.current = [[ordinary.page, extra]];
    expect(ordinary.engine().commitPages([ordinary.page])).toBe(true);
    expect(ordinary.state.pagesHistoryRef.current.at(-1)).toEqual([ordinary.page]);
    const fixture = await createBg3dBundleProjectFixture(), native = createEditor(fixture.project.pagesList[0]);
    native.state.studioCrdtSceneRuntimeRef.current = { admitNativePageMutation: studioBg3dSixPassEditReason };
    expect(native.engine().commitPages([{ ...native.page, elements: [], shared3dStage: undefined, linked3dRender: undefined }], { pendingStrokePolicy: "drop" })).toBe(true);
    expect(native.state.pagesHistoryRef.current.at(-1)?.[0].bg3dLtBundles).toEqual(native.page.bg3dLtBundles);
  });
});

describe("native 6패스 일반 편집의 실제 원고 사전 검사", () => {
  it.each(["commit", "coalesced", "pages"])("%s는 group 분리를 history·journal·피어 발행 전에 거부한다", async (operation) => {
    const fixture = await createBg3dBundleProjectFixture(), page: PageState = fixture.project.pagesList[0], editor = createEditor(page);
    editor.state.currentPageIdRef.current = page.id;
    editor.state.studioCrdtSceneRuntimeRef.current = { admitNativePageMutation: studioBg3dSixPassEditReason };
    const next = page.elements.map((element) => ({ ...element, groupId: "different-group" })), history = editor.state.pagesHistoryRef.current;
    if (operation === "commit") expect(editor.engine().commit(next)).toBe(false);
    else if (operation === "pages") expect(editor.engine().commitPages([{ ...page, elements: next }])).toBe(false);
    else editor.engine().commitCoalesced(next, "native-group-change");
    expect(editor.state.setError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("그룹·역할·픽셀"));
    expect(editor.state.pagesHistoryRef.current).toBe(history); expect(editor.state.setPagesHistory).not.toHaveBeenCalled();
    expect(editor.state.recordStudioHistoryJournalPages).not.toHaveBeenCalled(); expect(editor.state.publishStudioCrdtSceneTransition).not.toHaveBeenCalled();
    expect(editor.state.invalidateAdvancedFillWork).not.toHaveBeenCalled();
  });
  it("작가 표현 변경과 일부 native 레이어 삭제는 원래 commit을 유지한다", async () => {
    const fixture = await createBg3dBundleProjectFixture(), page: PageState = fixture.project.pagesList[0], editor = createEditor(page);
    editor.state.studioCrdtSceneRuntimeRef.current = { admitNativePageMutation: studioBg3dSixPassEditReason };
    const next = page.elements.slice(1).map((element) => ({ ...element, name: "작가 편집", opacity: .35, blendMode: "screen" as const, hidden: false }));
    expect(editor.engine().commit(next)).toBe(true);
    expect(editor.state.pagesHistoryRef.current.at(-1)?.[0].elements).toEqual(next);
  });
});

it("native runtime authority가 준비되지 않으면 원고 반영 전에 구체적인 준비 안내를 보낸다", async () => {
  const fixture = await createBg3dBundleProjectFixture(), editor = createEditor(fixture.project.pagesList[0]), before = editor.state.pagesHistoryRef.current;
  expect(editor.engine().commit(editor.page.elements)).toBe(false);
  expect(editor.state.pagesHistoryRef.current).toBe(before);
  expect(editor.state.setError).toHaveBeenLastCalledWith(expect.stringContaining("저장 검증 경로를 준비"));
  expect(editor.state.publishStudioCrdtSceneTransition).not.toHaveBeenCalled();
});
