import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import { insertStudioMannequinResult } from "./studio-mannequin-result-insertion";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";

import type { LayerCompBatchExportHost, LayerCompBatchExportJob } from "../layer/studio-layer-comp-batch-export";
import type { StudioCanvasViewportHandlers } from "../canvas/StudioCanvasViewport";
import { createStudioLayerCompHandlers } from "../layer/createStudioLayerCompHandlers";
import {
  captureStudioLayerCompLeaseRelease,
  captureStudioLayerCompSynchronization,
} from "../layer/studio-layer-comp-synchronization";
import { isInStudioLayerViews, layerViewsForBalloon, replaceStrokeWithBalloon } from "../lettering/studio-stroke-balloon-swap";
import { planStudioHokusaiNaturalMediaReplacement } from "../render/studio-hokusai-natural-media-replacement";
import { pressureCurveValueForPreset } from "../brush/brush";
import type { DrawMode, Tool } from "../workspace/editor-tool-model";
import { toggleStudioObjectLasso } from "../selection/studio-object-select-shape";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import { STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED } from "../brush/living-ink-brush-admission";
import type { PageState } from "../project/page-state";
import type { StudioCommentThread } from "../review/comments";
import { cycleStudioStabilizerStrength } from "../workspace/draw-prefs";
import { elBounds } from "../workspace/element-geometry";
import {
  enableStudioPixelArtMode,
  type StudioPixelArtModeState,
} from "../workspace/pixel-art-mode";
import { DEFAULT_STUDIO_SILK_GENERATIVE_SPEC, type StudioSilkGenerativeSpec } from "../workspace/silk-generative-spec";
import {
  normalizeStudioCommandBarPreferences,
  setStudioCommandBarVisible,
  updateStudioWorkspaceLiveLayout,
  type StudioWorkspaceState,
} from "../studio-workspaces";
import type { OnionSkinSettings } from "../timeline/frame-animation";
import type { StudioMainMenuSurfaceHandlerBundle } from "../studio-main-menu-surface-bindings";
import {
  projectStudioDocumentRectToClient,
  type StudioDocumentRectProjectionInput,
  type StudioSurfaceRect,
} from "../studio-oncanvas-command-surfaces";
import type { StudioQuickActionId } from "../studio-quick-actions";
import type { StudioWebtoonCanvasPresetId } from "../studio-webtoon-canvas-presets";
import { createStudioWhiteboardEphemeralSession } from "../studio-whiteboard-ephemeral";
import type { StudioSelectionAlignMode } from "../selection/StudioSelectionContextBar";
import type { StudioInspectorAsideHandlers } from "../StudioInspectorAside";
import type { StudioLazyPanelStackHandlers } from "../StudioLazyPanelStack";
import type { StudioOptionsBarsHandlers } from "../StudioOptionsBars";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

type StudioLayerCompDeps = Parameters<typeof createStudioLayerCompHandlers>[0];
type StudioLayerCompSyncInput = ReturnType<Parameters<typeof captureStudioLayerCompSynchronization>[0]>;
type StudioLayerCompLeaseInput = ReturnType<Parameters<typeof captureStudioLayerCompLeaseRelease>[0]>;

export function buildStudioLayerCompHandlers<Ticket>({
  pendingStrokeCommitsRef, flushPendingStrokeCommitsRef, pagesHistoryRef, pagesHiRef, pages,
  currentPageIdRef, editorMountedRef, masterEditModeRef, documentSaveInFlightRef,
  collaborationAccessRef, activeSurfaceReviewLockedRef, commit, setError,
  captureStudioMutationTicket, canApplyStudioMutation, studioCrdtDocumentRef,
  studioLiveRoomRef, studioCrdtSceneRuntimeRef, beginLiveResourceEditAsync,
  studioLiveMutationGenerationRef, studioLiveHeldResourcesRef, endLiveResourceEdit,
  batchExport,
}: {
  readonly pendingStrokeCommitsRef: MutableRefObject<unknown>;
  readonly flushPendingStrokeCommitsRef: MutableRefObject<() => boolean>;
  readonly pagesHistoryRef: MutableRefObject<PageState[][]>;
  readonly pagesHiRef: MutableRefObject<number>;
  readonly pages: PageState[];
  readonly currentPageIdRef: MutableRefObject<string>;
  readonly editorMountedRef: MutableRefObject<boolean>;
  readonly masterEditModeRef: MutableRefObject<boolean>;
  readonly documentSaveInFlightRef: MutableRefObject<boolean>;
  readonly collaborationAccessRef: MutableRefObject<{ locked: boolean }>;
  readonly activeSurfaceReviewLockedRef: MutableRefObject<boolean>;
  readonly commit: StudioLayerCompDeps["commit"];
  readonly setError: StudioLayerCompDeps["reportError"];
  readonly captureStudioMutationTicket: () => Ticket;
  readonly canApplyStudioMutation: (ticket: Ticket) => boolean;
  readonly studioCrdtDocumentRef: MutableRefObject<StudioLayerCompSyncInput["document"]>;
  readonly studioLiveRoomRef: MutableRefObject<StudioLayerCompSyncInput["room"]>;
  readonly studioCrdtSceneRuntimeRef: MutableRefObject<StudioLayerCompSyncInput["runtime"]>;
  readonly beginLiveResourceEditAsync: StudioLayerCompDeps["acquire"];
  readonly studioLiveMutationGenerationRef: MutableRefObject<StudioLayerCompLeaseInput["generation"]>;
  readonly studioLiveHeldResourcesRef: MutableRefObject<StudioLayerCompLeaseInput["resources"]>;
  readonly endLiveResourceEdit: Parameters<typeof captureStudioLayerCompLeaseRelease>[1];
  /** 저장한 보기를 한꺼번에 내보낼 때 쓰는 편집기의 나머지 기능. */
  readonly batchExport?: Omit<LayerCompBatchExportHost, "editorMountedRef" | "currentPageIdRef" | "pagesHistoryRef" | "pagesHiRef" | "documentSaveInFlightRef">;
}) {
  const baseHandlers = createStudioLayerCompHandlers<Ticket>({
    prepare: () => !pendingStrokeCommitsRef.current || flushPendingStrokeCommitsRef.current(),
    getPage: () => (pagesHistoryRef.current[pagesHiRef.current] ?? pages)
      .find((page) => page.id === currentPageIdRef.current) ?? null,
    canMutate: () => editorMountedRef.current
      && !masterEditModeRef.current
      && !documentSaveInFlightRef.current
      && !collaborationAccessRef.current.locked
      && !activeSurfaceReviewLockedRef.current,
    commit,
    reportError: setError,
    captureMutationTicket: captureStudioMutationTicket,
    canApplyMutation: canApplyStudioMutation,
    createSynchronizationBarrier: () => captureStudioLayerCompSynchronization(() => ({
      document: studioCrdtDocumentRef.current,
      room: studioLiveRoomRef.current,
      runtime: studioCrdtSceneRuntimeRef.current,
    })),
    acquire: beginLiveResourceEditAsync,
    captureLeaseRelease: () => captureStudioLayerCompLeaseRelease(() => ({
      document: studioCrdtDocumentRef.current,
      room: studioLiveRoomRef.current,
      pageId: currentPageIdRef.current,
      generation: studioLiveMutationGenerationRef.current,
      resources: studioLiveHeldResourcesRef.current,
    }), endLiveResourceEdit),
  });
  return {
    ...baseHandlers,
    onBatchExportLayerComps: async (jobs: readonly LayerCompBatchExportJob[]) => {
      if (!batchExport || !editorMountedRef.current || (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current())) return;
      const { exportStudioLayerComps } = await import("../layer/studio-layer-comp-batch-export");
      await exportStudioLayerComps(jobs, { ...batchExport, editorMountedRef, currentPageIdRef, pagesHistoryRef, pagesHiRef, documentSaveInFlightRef });
    },
  };
}

type InspectorInlineKeys =
  | "addProceduralArtisticBrushRaster"
  | "prepareNativeBrushDocumentConversion"
  | "applyBrushDefaultRestoreTransaction"
  | "changeDrawingPaletteLayout"
  | "setDrawingPaletteDragging"
  | "openBrushCatalog";

type InspectorComputedKeys =
  | "replaceDrawWithHokusaiNaturalMedia"
  | "replaceStrokeWithBalloon"
  | "strokeLeftovers"
  | "stopTimeline";

export function buildStudioInspectorAsideRestHandlers({
  activePageId, layerComps, commentThreads, canPatchLayers, masterEditModeRef, collaborationDocumentLocked, activeSurfaceReviewLocked,
  elements, groups, commit, setSelectedId, announceDrawingShortcut, setTimelinePlaying, forwarded,
}: {
  readonly activePageId: string;
  readonly layerComps: PageState["layerComps"];
  readonly commentThreads: readonly StudioCommentThread[];
  /** 저장한 레이어 보기까지 바꿀 수 있는지. 맡은 범위에만 쓰는 참여자는 바꾸지 못한다. */
  readonly canPatchLayers: boolean;
  readonly masterEditModeRef: MutableRefObject<boolean>;
  readonly collaborationDocumentLocked: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly elements: El[];
  readonly groups: LayerGroup[];
  readonly commit: (next: El[], extra?: Pick<PageState, "layerComps">) => boolean;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly setTimelinePlaying: Dispatch<SetStateAction<boolean>>;
  readonly forwarded: Omit<StudioInspectorAsideHandlers, InspectorInlineKeys | InspectorComputedKeys>;
}): Omit<StudioInspectorAsideHandlers, InspectorInlineKeys> {
  return {
    ...forwarded,
    replaceDrawWithHokusaiNaturalMedia: (
      result, targetPageId, targetMasterEditMode,
    ) => {
      if (
        targetPageId !== activePageId
        || targetMasterEditMode !== masterEditModeRef.current
        || collaborationDocumentLocked
        || activeSurfaceReviewLocked
      ) {
        return false;
      }
      const plan = planStudioHokusaiNaturalMediaReplacement(elements, groups, result);
      if (!plan) return false;
      if (!commit(plan.nextElements)) return false;
      setSelectedId(plan.rasterId);
      announceDrawingShortcut("Hokusai 자연매체 변환 완료 · 원본 벡터는 숨김 보존");
      return true;
    },
    replaceStrokeWithBalloon: (stroke, balloon) => {
      // 마스터 편집은 실행 취소에 남지 않아 한 번에 되돌릴 수 없다.
      if (masterEditModeRef.current || collaborationDocumentLocked || activeSurfaceReviewLocked) return false;
      const next = replaceStrokeWithBalloon(elements, groups, stroke, balloon);
      const views = canPatchLayers ? layerViewsForBalloon(layerComps, stroke, balloon) : null;
      if (!next || !commit(next, views ? { layerComps: views } : undefined)) return false;
      setSelectedId(balloon.id);
      announceDrawingShortcut(translateBilingualPair(
        "studio.strokeToBalloon", "말풍선으로 바꿨어요 · «대사 편집»을 눌러 대사를 넣어 주세요", "Changed to a balloon · Press Edit dialogue to add text",
      ));
      return true;
    },
    strokeLeftovers: ({ id }) => [
      ...(commentThreads.some(({ resolved, anchor }) => !resolved && anchor.type === "element" && anchor.pageId === activePageId && anchor.elementId === id)
        ? ["comment" as const] : []),
      ...(!canPatchLayers && isInStudioLayerViews(layerComps, id) ? ["views" as const] : []),
    ],
    stopTimeline: () => {
      setTimelinePlaying(false);
      announceDrawingShortcut("타임라인을 멈췄어요");
    },
  };
}

type LazyPanelInlineKeys =
  | "setCurrentPageId"
  | "useBg3dFrameAsAiMethodReference"
  | "insertBg3dResult"
  | "insertVrmResult";

export function buildStudioLazyPanelStackRestHandlers<Ticket>({
  mannequinMutationTicketRef, canApplyStudioMutation, addRenderedImage, forwarded,
}: {
  readonly mannequinMutationTicketRef: MutableRefObject<Ticket | null>;
  readonly canApplyStudioMutation: (ticket: Ticket) => boolean;
  readonly addRenderedImage: (
    dataUrl: string,
    width: number,
    height: number,
    aiProvenance: StudioPublishAiProvenance | undefined,
    preferFrameBg: false,
    meta: { name: string },
  ) => boolean;
  readonly forwarded: Omit<StudioLazyPanelStackHandlers, LazyPanelInlineKeys | "insertMannequinResult">;
}): Omit<StudioLazyPanelStackHandlers, LazyPanelInlineKeys> {
  return {
    ...forwarded,
    insertMannequinResult: (result) => insertStudioMannequinResult({
      result, ticket: mannequinMutationTicketRef.current,
      canApply: canApplyStudioMutation, addRenderedImage,
    }),
  };
}

type OptionsBarsInlineKeys =
  | "assignBrushSlot"
  | "openBrushStudio"
  | "recallBrushSlot"
  | "setDrawMode"
  | "swapColors"
  | "toggleSelectedLock";

type OptionsBarsDirectKeys =
  | "toggleBrushDock"
  | "restoreDrawingLayout"
  | "undoDrawingLayoutRestore"
  | "transformSelection"
  | "deleteSelection"
  | "duplicateSelection"
  | "editSelectionText"
  | "selectBrushId"
  | "setBrushOpacity"
  | "setColor"
  | "setDrawShape"
  | "setLivingInkMode"
  | "setLivingInkScope"
  | "setPostCorrection"
  | "setSecondaryColor"
  | "setShapeFill"
  | "setStabilizerMode"
  | "setStampTuning"
  | "setStrokeWidth"
  | "setSymmetryType"
  | "applyLivingInkFix"
  | "applyLivingInkClear"
  | "patchLivingInkMaterial"
  | "toggleCanvasFlip"
  | "toggleFavoriteBrush"
  | "toggleEraseToIntersection";

export function buildStudioOptionsBarsRestHandlers<
  ProDrawPrefs extends { opacityLocked: boolean; sizeLocked: boolean },
>({
  setQuickAccessLaunchPoint, openStudioQuickAccessPalette, setStabilizer, announceDrawingShortcut,
  fitBubbleToText, activatePrimaryCanvasTool, reorder, restoreBrushDefaults,
  setLivingInkPhysicalBrushKey, currentLivingInkExplicitBrushKey, setPressureCurve,
  toggleDrawingBrushDock, commitProDrawPrefsMutation, quickShapeActive,
  setEyedropperActive, setQuickShapeActive, direct,
}: {
  readonly setQuickAccessLaunchPoint: Dispatch<SetStateAction<{ x: number; y: number } | null>>;
  readonly openStudioQuickAccessPalette: () => Promise<void>;
  readonly setStabilizer: Dispatch<SetStateAction<number>>;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly fitBubbleToText: () => Promise<void>;
  readonly activatePrimaryCanvasTool: (tool: "select" | "draw", drawMode?: DrawMode) => void;
  readonly reorder: StudioOptionsBarsHandlers["reorderSelection"];
  readonly restoreBrushDefaults: () => Promise<unknown>;
  readonly setLivingInkPhysicalBrushKey: Dispatch<SetStateAction<string | null>>;
  readonly currentLivingInkExplicitBrushKey: string | null;
  readonly setPressureCurve: (value: ReturnType<typeof pressureCurveValueForPreset>) => void;
  readonly toggleDrawingBrushDock: () => void;
  readonly commitProDrawPrefsMutation: (
    updater: (latest: ProDrawPrefs) => ProDrawPrefs,
  ) => { prefs: ProDrawPrefs };
  readonly quickShapeActive: boolean;
  readonly setEyedropperActive: Dispatch<SetStateAction<boolean>>;
  readonly setQuickShapeActive: Dispatch<SetStateAction<boolean>>;
  readonly direct: Pick<StudioOptionsBarsHandlers, OptionsBarsDirectKeys>;
}): Omit<StudioOptionsBarsHandlers, OptionsBarsInlineKeys> {
  return {
    ...direct,
    setStabilizer,
    openQuickAccess: (point) => {
      setQuickAccessLaunchPoint(point ?? null);
      void openStudioQuickAccessPalette();
    },
    cycleStabilizer: () => {
      setStabilizer((prev) => {
        const next = cycleStudioStabilizerStrength(prev);
        announceDrawingShortcut(`보정 ${next}`);
        return next;
      });
    },
    fitSelectionBubble: () => {
      void fitBubbleToText();
    },
    reorderSelection: (direction) => reorder(direction),
    restoreBrushDefaults: () => {
      void restoreBrushDefaults();
    },
    setLivingInkPhysicalModeEnabled: (enabled) => {
      setLivingInkPhysicalBrushKey(
        enabled && STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED
          ? currentLivingInkExplicitBrushKey
          : null,
      );
    },
    setPressureCurvePreset: (id) => setPressureCurve(pressureCurveValueForPreset(id)),
    toggleBrushCatalog: () => toggleDrawingBrushDock(),
    toggleOpacityLock: () => {
      const { prefs: next } = commitProDrawPrefsMutation(
        (latest) => ({ ...latest, opacityLocked: !latest.opacityLocked }),
      );
      announceDrawingShortcut(next.opacityLocked ? "불투명 잠금" : "불투명 잠금 해제");
    },
    toggleQuickShape: () => {
      const next = !quickShapeActive;
      if (next) {
        activatePrimaryCanvasTool("draw", "pen");
        setEyedropperActive(false);
        announceDrawingShortcut(translateBilingualPair("studio.shortcutNotice", "스마트 도형 켜짐 · 그려서 손을 떼면 다듬어요", "Smart shape on · Draw, then lift to clean it up"));
      } else {
        announceDrawingShortcut(translateBilingualPair("studio.shortcutNotice", "스마트 도형 꺼짐", "Smart shape off"));
      }
      setQuickShapeActive(next);
    },
    toggleSizeLock: () => {
      const { prefs: next } = commitProDrawPrefsMutation(
        (latest) => ({ ...latest, sizeLocked: !latest.sizeLocked }),
      );
      announceDrawingShortcut(next.sizeLocked
        ? translateBilingualPair("studio.shortcutNotice", "크기 잠금", "Size locked")
        : translateBilingualPair("studio.shortcutNotice", "크기 잠금 해제", "Size lock released"));
    },
  };
}

type CanvasViewportInlineKeys =
  | "activateCanvasTool"
  | "addPage"
  | "reorderPage"
  | "closeViewToolWithFocus"
  | "beginCanvasSelectionResize"
  | "cancelCanvasSelectionResize"
  | "finalizeCanvasSelectionResize"
  | "commitCanvasSelectionResize"
  | "fitCanvasToViewport"
  | "fitCanvasToWidth"
  | "onWebGpuFrameInvalid"
  | "onWebGpuFrameRequest"
  | "onWebGpuFrameReady"
  | "onWebGpuDeviceLost"
  | "onWebGpuBackendChange"
  | "canSkiaDocumentPublishOverSettledInk"
  | "onSkiaDocumentAuthorityChange"
  | "onSkiaDocumentVisiblePresentation"
  | "setWebGpuCanvasHandle"
  | "setHokusaiLiveOverlaySurface"
  | "onHokusaiCanonicalImageReady"
  | "setLivingInkOverlaySurface"
  | "onLivingInkCanonicalImageReady"
  | "setElementNodeRef"
  | "isCanvasGroupDragActive"
  | "selectElementFromCanvas"
  | "commitTextTransformEnd";

export function buildStudioCanvasViewportRestHandlers<AppSettings>({
  appSettingsRef, persistAppSettings, reanchorStudioCommentPin, forwarded,
}: {
  readonly appSettingsRef: MutableRefObject<AppSettings>;
  readonly persistAppSettings: (next: AppSettings) => void;
  readonly reanchorStudioCommentPin: (
    payload: Parameters<StudioCanvasViewportHandlers["reanchorStudioCommentPin"]>[0],
  ) => Promise<unknown>;
  readonly forwarded: Omit<
    StudioCanvasViewportHandlers,
    CanvasViewportInlineKeys | "retryAppSettingsPersistence" | "reanchorStudioCommentPin"
  >;
}): Omit<StudioCanvasViewportHandlers, CanvasViewportInlineKeys> {
  return {
    ...forwarded,
    retryAppSettingsPersistence: () => {
      persistAppSettings(appSettingsRef.current);
    },
    reanchorStudioCommentPin: (payload) => {
      void reanchorStudioCommentPin(payload);
    },
  };
}

export function buildStudioMainMenuSurfaceActions({
  activatePixelSelectionToolFromInspector, tool, selectTool, setRightPanelOpenWithOverride,
  workspacePersistenceRef, persistStudioWorkspaceState, enterQuickMask, commitQuickMask,
  setTimelineOpen, openFrameAnimationForSelected, setOnionSkin, setAnimaticTimelineOpen,
  setCommentsOpen, setTeamPanelOpen, setPageReviewOpen, setCheckpointPanelOpen, setTimelapseOpen,
  setWriterRoomOpen, setStoryboardGridOpen, setScrollPreviewOpen, setContinuityOpen,
  setProductionBibleOpen, setWebtoonAssistantOpen, setAiSuperSuiteOpen,
  sendCurrentPageToCompareReview, setQuickStartOpen, setPublishPackageOpen,
  setPublishPreflightOpen, setAssetRightsAuditOpen, openAutoActions,
  openInspectorRoute, applyWebtoonCanvasPreset, setShowGrid, setShowWebtoonGuides,
  toggleEraseToIntersectionMode, setDialogueBatchOpen, setDialogueTranslateOpen,
  setPixelArtMode, insertStudioStickyNote, setSilkGenerativeSpec,
  changeStudioSymmetryType, openHybridDccWorkspace, announceDrawingShortcut,
  openCharacterShaperFromMenu, openBackground3dFromMenu,
}: {
  readonly activatePixelSelectionToolFromInspector: StudioMainMenuSurfaceHandlerBundle["activatePixelSelectionToolFromInspector"];
  readonly tool: Tool;
  readonly selectTool: () => void;
  readonly setRightPanelOpenWithOverride: (open: boolean) => void;
  readonly workspacePersistenceRef: MutableRefObject<{ readonly state: StudioWorkspaceState }>;
  readonly persistStudioWorkspaceState: (next: StudioWorkspaceState) => void;
  readonly enterQuickMask: () => void;
  readonly commitQuickMask: () => void;
  readonly setTimelineOpen: Dispatch<SetStateAction<boolean>>;
  readonly openFrameAnimationForSelected: () => void;
  readonly setOnionSkin: Dispatch<SetStateAction<OnionSkinSettings>>;
  readonly setAnimaticTimelineOpen: Dispatch<SetStateAction<boolean>>;
  readonly setCommentsOpen: Dispatch<SetStateAction<boolean>>;
  readonly setTeamPanelOpen: Dispatch<SetStateAction<boolean>>;
  readonly setPageReviewOpen: Dispatch<SetStateAction<boolean>>;
  readonly setCheckpointPanelOpen: (open: boolean) => void;
  readonly setTimelapseOpen: Dispatch<SetStateAction<boolean>>;
  readonly setWriterRoomOpen: Dispatch<SetStateAction<boolean>>;
  readonly setStoryboardGridOpen: Dispatch<SetStateAction<boolean>>;
  readonly setScrollPreviewOpen: Dispatch<SetStateAction<boolean>>;
  readonly setContinuityOpen: Dispatch<SetStateAction<boolean>>;
  readonly setProductionBibleOpen: Dispatch<SetStateAction<boolean>>;
  readonly setWebtoonAssistantOpen: Dispatch<SetStateAction<boolean>>;
  readonly setAiSuperSuiteOpen: (open: boolean) => void;
  readonly sendCurrentPageToCompareReview: () => Promise<void>;
  readonly setQuickStartOpen: (open: boolean) => void;
  readonly setPublishPackageOpen: Dispatch<SetStateAction<boolean>>;
  readonly setPublishPreflightOpen: Dispatch<SetStateAction<boolean>>;
  readonly setAssetRightsAuditOpen: Dispatch<SetStateAction<boolean>>;
  readonly openAutoActions: () => unknown;
  readonly openInspectorRoute: (route: { readonly primary: "document"; readonly document: "navigator" | "canvas" }) => void;
  readonly applyWebtoonCanvasPreset: (presetId: StudioWebtoonCanvasPresetId) => void;
  readonly setShowGrid: Dispatch<SetStateAction<boolean>>;
  readonly setShowWebtoonGuides: Dispatch<SetStateAction<boolean>>;
  readonly toggleEraseToIntersectionMode: () => void;
  readonly setDialogueBatchOpen: Dispatch<SetStateAction<boolean>>;
  readonly setDialogueTranslateOpen: (mode: "translate" | "qa") => void;
  readonly setPixelArtMode: Dispatch<SetStateAction<StudioPixelArtModeState>>;
  readonly insertStudioStickyNote: (color: "lemon") => void;
  readonly setSilkGenerativeSpec: Dispatch<SetStateAction<StudioSilkGenerativeSpec>>;
  readonly changeStudioSymmetryType: (type: "silk") => void;
  readonly openHybridDccWorkspace: (mode: "model" | "sculpt") => void;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly openCharacterShaperFromMenu: () => void;
  readonly openBackground3dFromMenu: () => void;
}): StudioMainMenuSurfaceHandlerBundle {
  return {
    activatePixelSelectionToolFromInspector,
    toggleObjectLasso: () => toggleStudioObjectLasso(tool === "select", selectTool),
    openLayerPanelForBorderEffect: () => setRightPanelOpenWithOverride(true),
    toggleStudioCommandBar: () => {
      const state = workspacePersistenceRef.current.state;
      const layout = state.liveLayout;
      const prefs = normalizeStudioCommandBarPreferences(layout.commandBar);
      persistStudioWorkspaceState(
        updateStudioWorkspaceLiveLayout(state, {
          ...layout,
          commandBar: setStudioCommandBarVisible(prefs, !prefs.visible),
        }),
      );
    },
    enterQuickMask,
    commitQuickMask,
    toggleAnimationTimeline: () => setTimelineOpen((open) => !open),
    openFrameAnimationForSelected,
    toggleOnionSkin: () => setOnionSkin((current) => ({ ...current, enabled: !current.enabled })),
    openAnimaticTimeline: () => setAnimaticTimelineOpen(true),
    openTeamPanel: () => { setCommentsOpen(false); setTeamPanelOpen(true); },
    toggleDocumentComments: () => { setTeamPanelOpen(false); setCommentsOpen((open) => !open); },
    openPageReview: () => setPageReviewOpen(true),
    openCheckpointPanel: () => setCheckpointPanelOpen(true),
    openTimelapse: () => setTimelapseOpen(true),
    openWriterRoom: () => setWriterRoomOpen(true),
    openStoryboardGrid: () => setStoryboardGridOpen(true),
    openScrollPreview: () => setScrollPreviewOpen(true),
    openContinuityCheck: () => setContinuityOpen(true),
    openProductionBible: () => setProductionBibleOpen(true),
    openWebtoonAssistant: () => setWebtoonAssistantOpen(true),
    openAiSuperSuite: () => setAiSuperSuiteOpen(true),
    sendCurrentPageToCompareReview,
    openQuickStart: () => setQuickStartOpen(true),
    openPublishPackage: () => setPublishPackageOpen(true),
    openPublishPreflight: () => setPublishPreflightOpen(true),
    openAssetRightsAudit: () => setAssetRightsAuditOpen(true),
    openAutoActions: () => void openAutoActions(),
    openCanvasNavigatorRoute: () => openInspectorRoute({ primary: "document", document: "navigator" }),
    openCanvasSettingsRoute: () => openInspectorRoute({ primary: "document", document: "canvas" }),
    applyWebtoonCanvasPreset,
    toggleCanvasGrid: () => setShowGrid((visible) => !visible),
    toggleWebtoonGuides: () => setShowWebtoonGuides((visible) => !visible),
    toggleEraseToIntersection: toggleEraseToIntersectionMode,
    openDialogueBatch: () => setDialogueBatchOpen(true),
    openDialogueTranslate: () => setDialogueTranslateOpen("translate"),
    openLocalizationQa: () => setDialogueTranslateOpen("qa"),
    togglePixelArtMode: () => {
      setPixelArtMode((current) =>
        current.enabled
          ? { ...current, enabled: false }
          : enableStudioPixelArtMode(current.palette?.id ?? "lospec-pico8"),
      );
    },
    insertDefaultStickyNote: () => insertStudioStickyNote("lemon"),
    enableSilkSymmetry: () => {
      setSilkGenerativeSpec((current) => ({
        ...DEFAULT_STUDIO_SILK_GENERATIVE_SPEC,
        arms: current.arms,
        mirror: true,
      }));
      changeStudioSymmetryType("silk");
    },
    openDccWorkbench: openHybridDccWorkspace,
    startEphemeralWhiteboard: () => {
      const session = createStudioWhiteboardEphemeralSession({ title: "빠른 화이트보드" });
      announceDrawingShortcut(`${session.title} · ${session.roomCode}`);
    },
    openCharacterShaperFromMenu,
    openBackground3dFromMenu,
  };
}

export function buildStudioOnCanvasSurfaceHandlers({
  setStrokeWidth, setBrushOpacity, openColorWheelAt, drawMode, executeQuickAction, discardStroke,
  reorder, alignSelected, wrapRef, zoomHostRef, canvasW, canvasH, currentCanvasSelectionIds,
  elementById, canvasFlipH, canvasRotation,
}: {
  readonly setStrokeWidth: Dispatch<SetStateAction<number>>;
  readonly setBrushOpacity: Dispatch<SetStateAction<number>>;
  readonly openColorWheelAt: (clientX: number, clientY: number) => void;
  readonly drawMode: DrawMode;
  readonly executeQuickAction: (action: StudioQuickActionId) => void;
  readonly discardStroke: () => void;
  readonly reorder: (direction: "front" | "back" | "forward" | "backward") => void;
  readonly alignSelected: (mode: StudioSelectionAlignMode) => void;
  readonly wrapRef: MutableRefObject<HTMLDivElement | null>;
  readonly zoomHostRef: MutableRefObject<HTMLDivElement | null>;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly currentCanvasSelectionIds: () => readonly string[];
  readonly elementById: ReadonlyMap<string, El>;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: Parameters<typeof projectStudioDocumentRectToClient>[0]["canvasRotation"];
}) {
  return {
    onStrokeWidthChange: (next: number) => setStrokeWidth(next),
    onOpacityChange: (next: number) => setBrushOpacity(next),
    onOpenColorWheel: (clientX: number, clientY: number) => openColorWheelAt(clientX, clientY),
    onToggleEraser: () => executeQuickAction(drawMode === "eraser" ? "pen" : "eraser"),
    onQuickAction: (action: StudioQuickActionId) => executeQuickAction(action),
    onDiscardStroke: () => discardStroke(),
    onReorder: (direction: "front" | "back" | "forward" | "backward") => reorder(direction),
    onAlign: (mode: StudioSelectionAlignMode) => alignSelected(mode),
    getCanvasRect: (): StudioSurfaceRect | null => {
      const wrap = wrapRef.current;
      if (!wrap?.isConnected) return null;
      const rect = wrap.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : null;
    },
    getSelectionRect: (area?: StudioDocumentRectProjectionInput["rect"]): StudioSurfaceRect | null => {
      const host = zoomHostRef.current;
      if (!host?.isConnected || canvasH <= 0) return null;
      const ids = currentCanvasSelectionIds();
      if (ids.length === 0) return null;
      const rect = area ?? selectedElementBounds(ids, elementById);
      if (!rect) return null;
      const hostRect = host.getBoundingClientRect();
      if (!(hostRect.width > 0) || !(hostRect.height > 0)) return null;
      return projectStudioDocumentRectToClient({
        documentWidth: canvasW,
        documentHeight: canvasH,
        canvasFlipH,
        canvasRotation,
        rect,
        hostRect: { left: hostRect.left, top: hostRect.top, width: hostRect.width, height: hostRect.height },
      });
    },
  };
}

function selectedElementBounds(ids: readonly string[], elementById: ReadonlyMap<string, El>) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const element = elementById.get(id);
    if (!element) continue;
    const bounds = elBounds(element);
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.w);
    maxY = Math.max(maxY, bounds.y + bounds.h);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
