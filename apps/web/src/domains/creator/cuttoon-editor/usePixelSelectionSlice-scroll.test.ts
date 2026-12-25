// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEditorForwardSlots } from "./host/editorForwardSlots";
import {
  usePixelSelectionSlice,
  type PixelSelectionSliceDeps,
} from "./slices/usePixelSelectionSlice";

const mockRunSceneTemplate = vi.fn();

vi.mock("../studio-page-lazy-ui", () => ({
  loadStudioComipoShipped: async () => ({
    runStudioPageAddSceneTemplate: mockRunSceneTemplate,
  }),
}));

vi.mock("../template/studio-template-layout-controller", () => ({
  useStudioTemplateLayout: () => ({
    regenerateTemplate: vi.fn(),
    applyTemplate: vi.fn(),
    applyPanelLayout: vi.fn(),
    applyCollage: vi.fn(),
    applyBgPreset: vi.fn(),
    applyStudioBackgroundFill: vi.fn(),
  }),
}));

function buildDeps(scrollTo: ReturnType<typeof vi.fn>) {
  const forwardSlots = createEditorForwardSlots();
  const deps = {
    editorNavigationCrdtSlice: {
      t: (_key: string, fallback?: string) => fallback ?? _key,
      setError: vi.fn(),
      captureStudioMutationTicket: vi.fn(),
      canApplyStudioMutation: vi.fn(() => true),
      collaborationAccessRef: { current: { locked: false } },
      editorMountedRef: { current: true },
      markStudioDocumentChanged: vi.fn(),
      pages: [],
      pagesHistoryRef: { current: [] },
      pagesHiRef: { current: 0 },
      comipoActionBusyRef: { current: false },
      currentPageIdRef: { current: "page-1" },
      setCurrentPageId: vi.fn(),
      masterEditMode: false,
      masterEditModeRef: { current: false },
      activePage: { id: "page-1", elements: [], canvasH: 1800 },
      activePageMutationLocked: false,
      activeSurfaceReviewLocked: false,
      pendingStrokeCommitsRef: { current: null },
      flushPendingStrokeCommitsRef: { current: () => true },
    },
    artboardMacroSlice: {
      elements: [],
      canvasH: 1800,
      canvasW: 720,
      groups: [],
      elementById: new Map(),
      activeElementsRef: { current: [] },
      activeSurfaceReviewLockedRef: { current: false },
      isLatestLayerContentMutationLocked: vi.fn(() => false),
      webtoonTheme: "light",
      setBg: vi.fn(),
      setBgGrad: vi.fn(),
      setCanvasH: vi.fn(),
      dialogueScript: "",
      setDialogueScript: vi.fn(),
      setActiveDialogueLocale: vi.fn(),
      translateTargetLocale: "en",
      translateGlossary: [],
      translateBusy: false,
      setTranslateBusy: vi.fn(),
      setTranslateProgress: vi.fn(),
      setTranslateError: vi.fn(),
      setTranslateDraft: vi.fn(),
      translateDraft: null,
      setPoserSeedPropId: vi.fn(),
      setPoserInitialDataUrl: vi.fn(),
      setPoserInitialElementId: vi.fn(),
      setPoserVrmOpen: vi.fn(),
      setBg3dOpen: vi.fn(),
    },
    workspacePanelsSlice: { setMenu: vi.fn() },
    workspacePersistenceSlice: {
      setClipStorageState: vi.fn(),
      clipsRef: { current: [] },
      clipMemoryModeRef: { current: false },
      clipHydrationGenerationRef: { current: 0 },
      clipMutationGenerationRef: { current: 0 },
      clipMutationTailRef: { current: Promise.resolve() },
      replaceSavedClips: vi.fn(),
      setCurrentTemplate: vi.fn(),
      panelGutter: 16,
      setContextMenu: vi.fn(),
      revokeStudioRasterHandoffRef: { current: vi.fn() },
      setTool: vi.fn(),
      setSelectedId: vi.fn(),
      setMarqueeIds: vi.fn(),
    },
    filterBrushStateSlice: {
      announceDrawingShortcut: vi.fn(),
      clipsRepositoryRef: { current: null },
      setPixelBusy: vi.fn(),
    },
    brushMenuAndSceneAdmissionSlice: {
      studioOptionalAssets: { emeresUnderlayOpacity: 0.35 },
      setBg3dSeedTemplateId: vi.fn(),
      setBg3dSeedPrimitiveKind: vi.fn(),
      setBg3dInitialDataUrl: vi.fn(),
      setBg3dInitialScene: vi.fn(),
      setBg3dInitialElementId: vi.fn(),
    },
    quickStartViewportSlice: {
      wrapRef: { current: { scrollTo, scrollTop: 0, clientHeight: 800 } },
      effScale: 1,
    },
    documentDropSlice: {
      nextAssetInsertionPlacement: vi.fn(),
      stageRef: { current: null },
    },
    fillSelectionStateSlice: {
      pixelSel: null,
      pixelSelRef: { current: null },
      pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
      pixelCombine: "replace",
      pixelBusy: false,
      pixelBrushRadius: 16,
      wandTolerance: 24,
      pixelWandRunIdRef: { current: 0 },
      pixelWandActiveRunIdRef: { current: null },
      quickSelectTolerance: 24,
      quickSelectRunIdRef: { current: 0 },
      quickSelectActiveRunIdRef: { current: null },
      quickSelectDragRef: { current: null },
      setColorRangeSamples: vi.fn(),
      colorRangeSamples: [],
      colorRangeFuzziness: 24,
      colorRangeRunIdRef: { current: 0 },
      colorRangeActiveRunIdRef: { current: null },
      colorRangeAbortRef: { current: null },
    },
    rasterRetouchGestureSlice: {
      activePixelSelectionElementId: vi.fn(),
      commitPixelSelectionState: vi.fn(),
      resetPixelSelectionHistoryState: vi.fn(),
    },
    canvasToolsAndExportSlice: {
      canvasEditingGestureIsOwned: vi.fn(() => false),
    },
    companionLayerSelectionSlice: {
      currentCanvasInsertionTarget: vi.fn(),
      selected: null,
    },
    assetGenerationSlice: {
      aiSettings: {},
      textAiTransport: {},
      pendingTextAiProviderContext: vi.fn(),
      beginTrackedStudioAiOperation: vi.fn(),
      settleTrackedTextAiOperation: vi.fn(),
    },
    pageCommitAndSharingSlice: {
      updateActivePage: vi.fn(),
      commit: vi.fn(() => true),
      commitPages: vi.fn(() => true),
    },
    elementMutationSlice: { patchEl: vi.fn(() => true) },
    layerAndSceneInsertionSlice: {
      readStageInDocumentView: vi.fn(),
      addEl: vi.fn(() => true),
    },
    authoringHistorySlice: {
      captureDeferredComipoAction: vi.fn(() => ({ id: "deferred-1" })),
      canApplyDeferredComipoAction: vi.fn(() => true),
      undo: vi.fn(),
    },
    canvasInsertionSlice: {
      studioInsertState: vi.fn(() => ({})),
      spawnCenter: vi.fn(() => ({ x: 360, y: 540 })),
    },
    forwardSlots,
  } as unknown as PixelSelectionSliceDeps;

  return renderHook(() => usePixelSelectionSlice(deps)).result.current;
}

describe("usePixelSelectionSlice addSceneTemplate scroll minY (P2-6)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockRunSceneTemplate.mockReset();
  });

  it("DrawEl의 홀수 인덱스 points에서 최소 Y를 추출하고 빈 DrawEl/좌표 없음 요소로 0이 섞이지 않는다", async () => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const scrollTo = vi.fn();
    mockRunSceneTemplate.mockReturnValueOnce({
      ok: true,
      canvasH: 1800,
      elements: [
        { id: "frame-1", type: "frame", x: 40, y: 1200, width: 640, height: 420 },
        { id: "draw-1", type: "draw", points: [100, 1280, 220, 1140], stroke: "#111", strokeWidth: 4 },
        { id: "draw-empty", type: "draw", points: [], stroke: "#111", strokeWidth: 2 },
      ],
    });

    const slice = buildDeps(scrollTo);
    const ok = await slice.addSceneTemplate({ id: "confession" } as never);
    expect(ok).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1140 - 24, behavior: "smooth" });
  });

  it("유효한 숫자 y가 하나도 없는 요소만 삽입되면 0으로 스크롤하지 않는다", async () => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const scrollTo = vi.fn();
    mockRunSceneTemplate.mockReturnValueOnce({
      ok: true,
      canvasH: 1800,
      elements: [
        { id: "draw-empty", type: "draw", points: [], stroke: "#111", strokeWidth: 2 },
      ],
    });

    const slice = buildDeps(scrollTo);
    const ok = await slice.addSceneTemplate({ id: "confession" } as never);
    expect(ok).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
