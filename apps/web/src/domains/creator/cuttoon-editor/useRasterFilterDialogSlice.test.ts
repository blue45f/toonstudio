// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { applyInstalledStudioCreatorPackNow } from "../assets/marketplace-deep-link-auto-apply";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";
import { createEditorForwardSlots } from "./host/editorForwardSlots";
import {
  useRasterFilterDialogSlice,
  type RasterFilterDialogSliceDeps,
} from "./slices/useRasterFilterDialogSlice";

const mockFilterGetById = vi.fn();
const mockPrepareAndRender = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const mockIsPlanCurrent = vi.fn<(...args: unknown[]) => boolean>(() => true);
const mockMaterialize = vi.fn<(...args: unknown[]) => unknown>();

vi.mock("../filter/studio-filter-library-sqlite-repository", () => ({
  openProductFilterLibraryRepository: async () => ({
    repository: { getById: mockFilterGetById },
  }),
}));

vi.mock("../studio-page-lazy-ui", () => ({
  preloadStudioFilterDialog: vi.fn(),
}));

vi.mock("../render/studio-raster-edit-preparation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../render/studio-raster-edit-preparation")>();
  return {
    ...actual,
    prepareAndRenderStudioEditableRasterCopy: (...args: unknown[]) => mockPrepareAndRender(...args),
    isStudioEditableRasterCopyPlanCurrent: (...args: unknown[]) => mockIsPlanCurrent(...args),
    materializeStudioEditableRasterCopy: (...args: unknown[]) => mockMaterialize(...args),
  };
});

function buildDeps(overrides: {
  selected?: unknown;
  elements?: unknown[];
  activeElementsRef?: { current: unknown[] };
  pagesHistoryRef?: { current: unknown[][] };
  pagesHiRef?: { current: number };
  localHiddenElementIds?: Set<string>;
  localHiddenElementIdsRef?: { current: Set<string> };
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
  const initialElements = overrides.elements ?? [];
  const activeElementsRef = overrides.activeElementsRef ?? { current: initialElements };
  const localHidden = overrides.localHiddenElementIds ?? new Set<string>();
  const localHiddenRef = overrides.localHiddenElementIdsRef ?? { current: localHidden };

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
      captureStudioMutationTicket: vi.fn(() => ({ id: "ticket-1" })),
      canApplyStudioMutation: vi.fn(() => true),
      pagesHistoryRef: overrides.pagesHistoryRef ?? { current: [] },
      pagesHiRef: overrides.pagesHiRef ?? { current: 0 },
      pages: [],
      currentPageIdRef: { current: "page-1" },
      masterRenderElsRef: { current: [] },
      masterEditModeRef: { current: false },
      activePage: { id: "page-1", elements: initialElements, canvasH: 1080 },
      activeSurfaceReviewLocked: false,
      collaborationLockMessage: () => "잠김",
    },
    artboardMacroSlice: {
      elements: initialElements,
      activeElementsRef,
      activeGroupsRef: { current: [] },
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
      localHiddenElementIds: localHidden,
      localHiddenElementIdsRef: localHiddenRef,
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
    mockPrepareAndRender.mockReset();
    mockIsPlanCurrent.mockReset();
    mockIsPlanCurrent.mockReturnValue(true);
    mockMaterialize.mockReset();
    mockMaterialize.mockReturnValue({
      id: "raster-copy-1",
      type: "image",
      src: "data:image/png;base64,AA==",
      x: 0,
      y: 0,
      width: 720,
      height: 1080,
      rotation: 0,
    });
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

  it("P2-4: flushPending 이후 새로 커밋된 프레임 자식 획을 activeElementsRef/pagesHistoryRef에서 재계산해 누락하지 않는다", async () => {
    const frame = { id: "frame-1", type: "frame", x: 100, y: 100, width: 400, height: 300 };
    const flushedStroke = {
      id: "draw-flushed",
      type: "draw",
      points: [160, 160, 260, 240],
      stroke: "#111111",
      strokeWidth: 4,
      frameClipId: "frame-1",
    };
    const activeElementsRef = { current: [frame] as unknown[] };
    const pagesHistoryRef = { current: [[{ id: "page-1", elements: [frame], canvasH: 1080 }]] as unknown[][] };
    const pagesHiRef = { current: 0 };
    mockPrepareAndRender.mockResolvedValue({ ok: true, plan: { sourceIds: ["draw-flushed"] }, rendered: {} });

    const { forwardSlots, setStudioFilterSession } = buildDeps({
      selected: frame,
      elements: [frame],
      activeElementsRef,
      pagesHistoryRef,
      pagesHiRef,
      prepareStudioDocumentReplacement: () => {
        activeElementsRef.current = [frame, flushedStroke];
        pagesHistoryRef.current = [
          pagesHistoryRef.current[0]!,
          [{ id: "page-1", elements: [frame, flushedStroke], canvasH: 1080 }],
        ];
        pagesHiRef.current = 1;
        return true;
      },
    });

    const opened = await forwardSlots.openStudioFilter("duotone");
    expect(opened).toBe(true);
    expect(mockPrepareAndRender).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "필터 · 선택 컷 합성",
        sourceIds: ["draw-flushed"],
        includeBackground: false,
      }),
      expect.any(Function),
      expect.any(Function),
      expect.any(Object),
    );
    expect(setStudioFilterSession).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "page-composite",
        image: expect.objectContaining({
          frameClipId: "frame-1",
          filterPageComposite: false,
        }),
      }),
    );
  });

  it("P2-4: frame.bg가 있으면 frame.id를 자식과 함께 sourceIds에 포함하고 noClip으로 가시성을 보존한다", async () => {
    const frameWithBg = {
      id: "frame-bg",
      type: "frame",
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      bg: "data:image/png;base64,iVBORw0KGgo=",
    };
    const childDraw = {
      id: "draw-1",
      type: "draw",
      points: [140, 140, 220, 220],
      stroke: "#111111",
      strokeWidth: 4,
      frameClipId: "frame-bg",
    };
    const pagesHistoryRef = {
      current: [[{ id: "page-1", elements: [frameWithBg, childDraw], canvasH: 1080 }]],
    };
    mockPrepareAndRender.mockResolvedValue({ ok: true, plan: { sourceIds: ["frame-bg", "draw-1"] }, rendered: {} });

    const { forwardSlots, setStudioFilterSession } = buildDeps({
      selected: frameWithBg,
      elements: [frameWithBg, childDraw],
      pagesHistoryRef,
      prepareStudioDocumentReplacement: () => true,
    });

    const opened = await forwardSlots.openStudioFilter("duotone");
    expect(opened).toBe(true);
    expect(mockPrepareAndRender).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "필터 · 선택 컷 합성",
        sourceIds: ["frame-bg", "draw-1"],
      }),
      expect.any(Function),
      expect.any(Function),
      expect.any(Object),
    );
    const sessionArg = setStudioFilterSession.mock.calls.at(-1)?.[0] as { image: Record<string, unknown> };
    expect(sessionArg.image.noClip).toBe(true);
    expect(sessionArg.image).not.toHaveProperty("frameClipId");
  });

  it("P2-4: frame.bg도 없고 표시·잠금해제된 자식도 없는 빈 프레임은 전체 페이지 필터(sourceIds undefined)로 폴백한다", async () => {
    const emptyFrame = { id: "frame-empty", type: "frame", x: 100, y: 100, width: 400, height: 300 };
    const outsideDraw = {
      id: "draw-outside",
      type: "draw",
      points: [600, 600, 650, 650],
      stroke: "#111111",
      strokeWidth: 4,
    };
    const pagesHistoryRef = {
      current: [[{ id: "page-1", elements: [emptyFrame, outsideDraw], canvasH: 1080 }]],
    };
    mockPrepareAndRender.mockResolvedValue({ ok: true, plan: { sourceIds: ["frame-empty", "draw-outside"] }, rendered: {} });

    const { forwardSlots, setStudioFilterSession } = buildDeps({
      selected: emptyFrame,
      elements: [emptyFrame, outsideDraw],
      pagesHistoryRef,
      prepareStudioDocumentReplacement: () => true,
    });

    const opened = await forwardSlots.openStudioFilter("duotone");
    expect(opened).toBe(true);
    const rasterInput = mockPrepareAndRender.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(rasterInput.name).toBe("필터 · 현재 페이지 합성");
    expect(rasterInput.sourceIds).toBeUndefined();
    expect(setStudioFilterSession).toHaveBeenCalledWith(
      expect.objectContaining({
        image: expect.objectContaining({
          noClip: true,
          filterPageComposite: true,
        }),
      }),
    );
  });
});
