// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { applyInstalledStudioCreatorPackNow } from "../../assets/marketplace-deep-link-auto-apply";
import type { StudioCreatorPackDefinition } from "../../workspace/creator-pack-catalog";
import { createEditorForwardSlots } from "../host/editorForwardSlots";
import { useRasterFilterDialogSlice, type RasterFilterDialogSliceDeps } from "./useRasterFilterDialogSlice";

const mockFilterGetById = vi.fn();

vi.mock("../../filter/studio-filter-library-sqlite-repository", () => ({
  openProductFilterLibraryRepository: async () => ({
    repository: { getById: mockFilterGetById },
  }),
}));

vi.mock("../../studio-page-lazy-ui", () => ({
  preloadStudioFilterDialog: vi.fn(),
}));

function buildDeps(overrides: {
  selected?: unknown;
  studioFilterPreparationBusy?: boolean;
  timelinePlaying?: boolean;
  prepareStudioDocumentReplacement?: () => boolean;
} = {}) {
  const forwardSlots = createEditorForwardSlots();
  const setError = vi.fn();
  const setStatusNotice = vi.fn();
  const announceDrawingShortcut = vi.fn();
  const openSelectedLayerAdjustments = vi.fn();
  const setStudioFilterSession = vi.fn();
  const setStudioFilterPreview = vi.fn();

  const deps = {
    editorNavigationCrdtSlice: {
      t: (_key: string, fallback?: string) => fallback ?? _key,
      setError,
      setStatusNotice,
      uiDensityMode: "simple",
      setStudioUiDensity: vi.fn(),
      collaborationDocumentLocked: false,
      collaborationAccessRef: { current: { locked: false } },
      sharedDocumentRef: { current: null },
      captureStudioMutationTicket: vi.fn(),
      canApplyStudioMutation: vi.fn(() => true),
      pagesHistoryRef: { current: [] },
      pagesHiRef: { current: 0 },
      pages: [],
      currentPageIdRef: { current: "page-1" },
      masterRenderElsRef: { current: [] },
      masterEditModeRef: { current: false },
      activePage: { id: "page-1", elements: [], canvasH: 1080 },
      activeSurfaceReviewLocked: false,
      collaborationLockMessage: () => "잠김",
    },
    artboardMacroSlice: {
      elements: [],
      canvasW: 720,
      groups: [],
      webtoonTheme: "light",
      openCharacterShaperFromMenu: vi.fn(),
      setMannequinPoserOpen: vi.fn(),
      timelinePlaying: overrides.timelinePlaying ?? false,
    },
    workspacePanelsSlice: {
      isMobile: false,
      setMobileSheet: vi.fn(),
      setQuickActionsOpen: vi.fn(),
      openInspectorRoute: vi.fn(),
      setMenu: vi.fn(),
      setExportMenuOpen: vi.fn(),
      setLeftPanelOpenWithOverride: vi.fn(),
    },
    workspacePersistenceSlice: {
      setTool: vi.fn(),
      setSelectedId: vi.fn(),
      setMarqueeIds: vi.fn(),
      marqueeIds: [],
    },
    filterBrushStateSlice: {
      studioFilterSessionIdRef: { current: 0 },
      setStudioFilterSession,
      setStudioFilterPreview,
      studioFilterPreparationBusy: overrides.studioFilterPreparationBusy ?? false,
      setStudioFilterPreparationBusy: vi.fn(),
      setStudioFilterApplying: vi.fn(),
      studioFilterPreparationRunIdRef: { current: 0 },
      studioFilterPreparationAbortRef: { current: null },
      studioFilterApplyBusyRef: { current: false },
      setTutorialHubOpen: vi.fn(),
      announceDrawingShortcut,
      localHiddenElementIds: new Set<string>(),
      localHiddenElementIdsRef: { current: new Set<string>() },
    },
    brushSymmetrySlice: {
      openBrushCatalogFromHelp: vi.fn(),
    },
    brushMenuAndSceneAdmissionSlice: {
      setQuickShapeActive: vi.fn(),
      setEyedropperActive: vi.fn(),
      eyedropperActive: false,
      openBackground3dFromMenu: vi.fn(),
    },
    sceneRecoveryTimelineSlice: {
      openFrameAnimationForSelected: vi.fn(),
      timelinePlayingRef: { current: overrides.timelinePlaying ?? false },
    },
    quickStartViewportSlice: {
      viewTransformSuppressedRef: { current: false },
    },
    inkSurfaceHandoffSlice: {
      prepareStudioDocumentReplacement: overrides.prepareStudioDocumentReplacement ?? vi.fn(() => false),
    },
    fillSelectionStateSlice: {
      pixelSel: null,
      pixelSelRef: { current: null },
      liquifyActive: false,
      setLiquifyActive: vi.fn(),
      smudgeActive: false,
      setSmudgeActive: vi.fn(),
    },
    rasterRetouchGestureSlice: {
      dodgeBurnActive: false,
      setDodgeBurnActive: vi.fn(),
      wetMixActive: false,
      setWetMixActive: vi.fn(),
      commitPixelSelectionState: vi.fn(),
    },
    canvasToolsAndExportSlice: {
      quickMaskActive: false,
      setColorWheelOpen: vi.fn(),
    },
    companionLayerSelectionSlice: {
      editMenuImageInputRef: { current: null },
      selected: overrides.selected ?? null,
    },
    commentAndPixelTargetSlice: {
      selectedImageMutationLocked: false,
    },
    elementMutationSlice: {
      disarmAllPixelTools: vi.fn(),
    },
    authoringHistorySlice: {
      removeSelected: vi.fn(),
      duplicateSelected: vi.fn(),
      reorder: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
    },
    canvasInsertionSlice: {
      fitCanvasToWidth: vi.fn(),
      addBubble: vi.fn(),
    },
    pixelRetouchSlice: {
      enterQuickMask: vi.fn(),
      commitQuickMask: vi.fn(),
    },
    layerMaskSlice: {
      toggleAdvancedFill: vi.fn(),
    },
    drawingSessionSlice: {
      activatePrimaryCanvasTool: vi.fn(),
      activateDrawToolWithProperties: vi.fn(),
    },
    documentAndLayerToolsSlice: {
      openSelectedLayerAdjustments,
    },
    forwardSlots,
  } as unknown as RasterFilterDialogSliceDeps;

  const { result } = renderHook(() => useRasterFilterDialogSlice(deps));
  const slice = result.current;
  return {
    slice,
    forwardSlots,
    setError,
    setStatusNotice,
    announceDrawingShortcut,
    openSelectedLayerAdjustments,
    setStudioFilterSession,
  };
}

function filterPack(): StudioCreatorPackDefinition {
  return {
    metadata: { id: "pkg-filter", name: "야간 필터 팩" } as StudioCreatorPackDefinition["metadata"],
    resourceKind: "filter",
    entries: [{ id: "f1", name: "야간 듀오톤", kind: "filter" } as StudioCreatorPackDefinition["entries"][number]],
    runtimeDescriptor: { engines: ["canvas2d"], budget: { entries: 1 } },
  };
}

describe("useRasterFilterDialogSlice forwardSlots.openStudioFilter", () => {
  beforeEach(() => {
    mockFilterGetById.mockReset();
  });

  it("preserves boolean false through forwardSlots.openStudioFilter and prevents false applied status", async () => {
    const { forwardSlots, setError } = buildDeps({
      selected: { id: "img-1", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 100, height: 100, rotation: 0 },
      timelinePlaying: true,
    });

    const opened = await forwardSlots.openStudioFilter("duotone", {
      kind: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });
    expect(opened).toBe(false);
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("타임라인 재생을 멈춘 뒤"));

    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-filter:f1",
      name: "야간 듀오톤",
      engine: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });
    const applied = await applyInstalledStudioCreatorPackNow(filterPack(), {
      applySavedBrush: vi.fn(),
      applyColor: vi.fn(),
      openStudioFilter: (kind, draft) => forwardSlots.openStudioFilter(kind, draft),
    });
    expect(applied).toEqual({ status: "skipped", message: "" });
  });

  it("sets a clear Korean status notice and returns false when an adjustment layer is selected", async () => {
    const {
      forwardSlots,
      setError,
      setStatusNotice,
      announceDrawingShortcut,
      openSelectedLayerAdjustments,
    } = buildDeps({
      selected: {
        id: "adj-1",
        type: "image",
        src: "data:image/png;base64,AA==",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotation: 0,
        adjustmentLayer: { version: 1, stack: [] },
      },
    });

    const opened = await forwardSlots.openStudioFilter("duotone");
    expect(opened).toBe(false);
    expect(openSelectedLayerAdjustments).toHaveBeenCalledOnce();
    expect(setError).not.toHaveBeenCalled();
    expect(setStatusNotice).toHaveBeenCalledWith(
      "보정 레이어를 선택 중이라 보정 패널을 열었어요. 래스터 레이어를 선택하면 필터를 적용할 수 있어요.",
    );
    expect(announceDrawingShortcut).toHaveBeenCalledWith(
      "보정 레이어를 선택 중이라 보정 패널을 열었어요. 래스터 레이어를 선택하면 필터를 적용할 수 있어요.",
    );

    mockFilterGetById.mockResolvedValueOnce({
      id: "creator-pack:pkg-filter:f1",
      name: "야간 듀오톤",
      engine: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });
    const applied = await applyInstalledStudioCreatorPackNow(filterPack(), {
      applySavedBrush: vi.fn(),
      applyColor: vi.fn(),
      openStudioFilter: (kind, draft) => forwardSlots.openStudioFilter(kind, draft),
    });
    expect(applied).toEqual({ status: "skipped", message: "" });
  });

  it("returns true through forwardSlots.openStudioFilter when opening directly on an editable raster image", async () => {
    const { forwardSlots, setStudioFilterSession } = buildDeps({
      selected: { id: "img-2", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 100, height: 100, rotation: 0 },
      timelinePlaying: false,
    });

    const opened = await forwardSlots.openStudioFilter("duotone", {
      kind: "duotone",
      values: { shadow: "#172038", highlight: "#f4cf9a" },
    });
    expect(opened).toBe(true);
    expect(setStudioFilterSession).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "image",
        elementId: "img-2",
        kind: "duotone",
      }),
    );
  });
});
