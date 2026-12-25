"use no memo";
import "./studio-host-status-i18n";
import { translateNow } from "@/shared/lib/i18n";
import { StudioColorProofProvider } from "./color/StudioColorProofContext";
import { sanitizeBrushSnapshot } from "./brush/studio-brush-library";
import { Suspense, useEffect, useMemo } from "react";
import { StudioMarketplaceApplyProvider } from "./assets/StudioMarketplaceApplyContext";
import { StudioFormalSaveDialogMount as StudioFormalSaveDialog } from "./save-first/StudioFormalSaveDialogMount";
import { studioAiSuperSuiteModalLoader } from "./ai/studio-ai-super-suite-loader";
import { runStudioApplyOneLineDirectorBundle } from "./cuttoon-edit/studio-host-director-bundle-helpers";
import { StudioWebtoonAssistantModal } from "./assistant/StudioWebtoonAssistantModal";
import { StudioCanvasEyedropperProvider } from "./drawing/StudioCanvasEyedropperProvider";
import { StudioFilterDialogIntentContext } from "./filter/filter-dialog-intent";
import { preloadStudioFilterDialog } from "./studio-page-lazy-ui";
import { StudioDccWorkbenchRoute } from "./studio-router/StudioDccWorkbenchRoute";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { LegacyStudioEditorAdapterProps } from "./studio-legacy-editor-adapter";
import { bi } from "./cuttoon-editor/host/bi";
import { createEditorForwardSlots } from "./cuttoon-editor/host/editorForwardSlots";
import { useEditorNavigationCrdtSlice } from "./cuttoon-editor/slices/useEditorNavigationCrdtSlice";
import { useArtboardMacroSlice } from "./cuttoon-editor/slices/useArtboardMacroSlice";
import { useWorkspacePanelsSlice } from "./cuttoon-editor/slices/useWorkspacePanelsSlice";
import { useWorkspacePersistenceSlice } from "./cuttoon-editor/slices/useWorkspacePersistenceSlice";
import { useFilterBrushStateSlice } from "./cuttoon-editor/slices/useFilterBrushStateSlice";
import { useBrushSymmetrySlice } from "./cuttoon-editor/slices/useBrushSymmetrySlice";
import { useBrushMenuAndSceneAdmissionSlice } from "./cuttoon-editor/slices/useBrushMenuAndSceneAdmissionSlice";
import { useSceneRecoveryTimelineSlice } from "./cuttoon-editor/slices/useSceneRecoveryTimelineSlice";
import { useQuickStartViewportSlice } from "./cuttoon-editor/slices/useQuickStartViewportSlice";
import { useDocumentAutosaveSlice } from "./cuttoon-editor/slices/useDocumentAutosaveSlice";
import { useDocumentDropSlice } from "./cuttoon-editor/slices/useDocumentDropSlice";
import { useLiveInkOverlaySlice } from "./cuttoon-editor/slices/useLiveInkOverlaySlice";
import { useGpuStrokeFallbackSlice } from "./cuttoon-editor/slices/useGpuStrokeFallbackSlice";
import { useViewportGesturesSlice } from "./cuttoon-editor/slices/useViewportGesturesSlice";
import { useInkSurfaceHandoffSlice } from "./cuttoon-editor/slices/useInkSurfaceHandoffSlice";
import { useWebGpuRecoverySlice } from "./cuttoon-editor/slices/useWebGpuRecoverySlice";
import { useLiveDraftFlushSlice } from "./cuttoon-editor/slices/useLiveDraftFlushSlice";
import { useDeferredStrokeCommitSlice } from "./cuttoon-editor/slices/useDeferredStrokeCommitSlice";
import { useFillSelectionStateSlice } from "./cuttoon-editor/slices/useFillSelectionStateSlice";
import { useRasterRetouchGestureSlice } from "./cuttoon-editor/slices/useRasterRetouchGestureSlice";
import { exportAsStudioDraftChoice } from "./export/studio-draft-export";
import { useCanvasToolsAndExportSlice } from "./cuttoon-editor/slices/useCanvasToolsAndExportSlice";
import { useCompanionLayerSelectionSlice } from "./cuttoon-editor/slices/useCompanionLayerSelectionSlice";
import { useCommentAndPixelTargetSlice } from "./cuttoon-editor/slices/useCommentAndPixelTargetSlice";
import { useSourceHydrationSlice } from "./cuttoon-editor/slices/useSourceHydrationSlice";
import { useAssetGenerationSlice } from "./cuttoon-editor/slices/useAssetGenerationSlice";
import { usePageCommitAndSharingSlice } from "./cuttoon-editor/slices/usePageCommitAndSharingSlice";
import { useElementMutationSlice } from "./cuttoon-editor/slices/useElementMutationSlice";
import { useLayerAndSceneInsertionSlice } from "./cuttoon-editor/slices/useLayerAndSceneInsertionSlice";
import { useAuthoringHistorySlice } from "./cuttoon-editor/slices/useAuthoringHistorySlice";
import { useCanvasInsertionSlice } from "./cuttoon-editor/slices/useCanvasInsertionSlice";
import { useImageAiAndDialogueSlice } from "./cuttoon-editor/slices/useImageAiAndDialogueSlice";
import { usePixelSelectionSlice } from "./cuttoon-editor/slices/usePixelSelectionSlice";
import { usePixelRetouchSlice } from "./cuttoon-editor/slices/usePixelRetouchSlice";
import { useLayerMaskSlice } from "./cuttoon-editor/slices/useLayerMaskSlice";
import { useDrawingSessionSlice } from "./cuttoon-editor/slices/useDrawingSessionSlice";
import { useStageGestureSlice } from "./cuttoon-editor/slices/useStageGestureSlice";
import { useStagePointerBindingSlice } from "./cuttoon-editor/slices/useStagePointerBindingSlice";
import { useDocumentAndLayerToolsSlice } from "./cuttoon-editor/slices/useDocumentAndLayerToolsSlice";
import { useRasterFilterDialogSlice } from "./cuttoon-editor/slices/useRasterFilterDialogSlice";
import { useMainMenuSlice } from "./cuttoon-editor/slices/useMainMenuSlice";
import { useQuickActionsAndExportSlice } from "./cuttoon-editor/slices/useQuickActionsAndExportSlice";
import { useProjectRestoreSlice } from "./cuttoon-editor/slices/useProjectRestoreSlice";
import { useRasterHandoffSlice } from "./cuttoon-editor/slices/useRasterHandoffSlice";
import { useLayerCompSlice } from "./cuttoon-editor/slices/useLayerCompSlice";
import { usePanelHandlersSlice } from "./cuttoon-editor/slices/usePanelHandlersSlice";
import { useOptionsBarsSlice } from "./cuttoon-editor/slices/useOptionsBarsSlice";
import { useLiveOverlayRenderersSlice } from "./cuttoon-editor/slices/useLiveOverlayRenderersSlice";
import { useCanvasEditHandlesSlice } from "./cuttoon-editor/slices/useCanvasEditHandlesSlice";
import { useCanvasViewportHandlersSlice } from "./cuttoon-editor/slices/useCanvasViewportHandlersSlice";
import { useEditorSurfaceRenderSlice } from "./cuttoon-editor/slices/useEditorSurfaceRenderSlice";

const StudioAiSuperSuiteModal = lazyRetry(studioAiSuperSuiteModalLoader.load, "StudioAiSuperSuiteModal");
export function StudioCuttoonEditor({ remixId, studioRoute, renderEpisodeHandoff }: LegacyStudioEditorAdapterProps) {
  const props: LegacyStudioEditorAdapterProps = { remixId, studioRoute, renderEpisodeHandoff };
  // Fresh per render: closures created during this render resolve forward slots to this render's
  // functions, matching the hoisted function-declaration semantics of the original single component.
  const forwardSlots = createEditorForwardSlots();
  const editorNavigationCrdtSlice = useEditorNavigationCrdtSlice({ props, forwardSlots });
  const artboardMacroSlice = useArtboardMacroSlice({ props, editorNavigationCrdtSlice, forwardSlots });
  const workspacePanelsSlice = useWorkspacePanelsSlice({ props, editorNavigationCrdtSlice, artboardMacroSlice, forwardSlots });
  const workspacePersistenceSlice = useWorkspacePersistenceSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, forwardSlots
  });
  const filterBrushStateSlice = useFilterBrushStateSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, forwardSlots
  });
  const brushSymmetrySlice = useBrushSymmetrySlice({ editorNavigationCrdtSlice, workspacePanelsSlice, filterBrushStateSlice, forwardSlots });
  const brushMenuAndSceneAdmissionSlice = useBrushMenuAndSceneAdmissionSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice,
    forwardSlots
  });
  const sceneRecoveryTimelineSlice = useSceneRecoveryTimelineSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, brushMenuAndSceneAdmissionSlice, forwardSlots
  });
  const quickStartViewportSlice = useQuickStartViewportSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, forwardSlots
  });
  const documentAutosaveSlice = useDocumentAutosaveSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, quickStartViewportSlice, forwardSlots
  });
  const documentDropSlice = useDocumentDropSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    quickStartViewportSlice, documentAutosaveSlice, forwardSlots
  });
  const liveInkOverlaySlice = useLiveInkOverlaySlice({ editorNavigationCrdtSlice, filterBrushStateSlice, forwardSlots });
  const gpuStrokeFallbackSlice = useGpuStrokeFallbackSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, filterBrushStateSlice, documentDropSlice, liveInkOverlaySlice, forwardSlots
  });
  const viewportGesturesSlice = useViewportGesturesSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice, gpuStrokeFallbackSlice,
    forwardSlots
  });
  const inkSurfaceHandoffSlice = useInkSurfaceHandoffSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice,
    viewportGesturesSlice, forwardSlots
  });
  const webGpuRecoverySlice = useWebGpuRecoverySlice({
    editorNavigationCrdtSlice, workspacePersistenceSlice, brushSymmetrySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, forwardSlots
  });
  const liveDraftFlushSlice = useLiveDraftFlushSlice({
    editorNavigationCrdtSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice
  });
  const deferredStrokeCommitSlice = useDeferredStrokeCommitSlice({
    editorNavigationCrdtSlice, workspacePanelsSlice, workspacePersistenceSlice, brushSymmetrySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice,
    webGpuRecoverySlice, liveDraftFlushSlice, forwardSlots
  });
  const fillSelectionStateSlice = useFillSelectionStateSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, forwardSlots,
    setUnloadGuardArmed: deferredStrokeCommitSlice.setUnloadGuardArmed
  });
  const rasterRetouchGestureSlice = useRasterRetouchGestureSlice({ editorNavigationCrdtSlice, workspacePersistenceSlice, filterBrushStateSlice, fillSelectionStateSlice });
  const canvasToolsAndExportSlice = useCanvasToolsAndExportSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice,
    fillSelectionStateSlice, rasterRetouchGestureSlice, forwardSlots
  });
  const companionLayerSelectionSlice = useCompanionLayerSelectionSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, sceneRecoveryTimelineSlice,
    quickStartViewportSlice, documentDropSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, deferredStrokeCommitSlice,
    canvasToolsAndExportSlice, forwardSlots
  });
  const commentAndPixelTargetSlice = useCommentAndPixelTargetSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice,
    viewportGesturesSlice, fillSelectionStateSlice, companionLayerSelectionSlice, forwardSlots
  });
  const sourceHydrationSlice = useSourceHydrationSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    commentAndPixelTargetSlice, forwardSlots
  });
  const assetGenerationSlice = useAssetGenerationSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, quickStartViewportSlice, documentDropSlice, sourceHydrationSlice, forwardSlots
  });
  const pageCommitAndSharingSlice = usePageCommitAndSharingSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice,
    deferredStrokeCommitSlice, fillSelectionStateSlice, canvasToolsAndExportSlice, sourceHydrationSlice, assetGenerationSlice, forwardSlots
  });
  const elementMutationSlice = useElementMutationSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice, gpuStrokeFallbackSlice, viewportGesturesSlice,
    inkSurfaceHandoffSlice, webGpuRecoverySlice, deferredStrokeCommitSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    pageCommitAndSharingSlice, forwardSlots
  });
  const layerAndSceneInsertionSlice = useLayerAndSceneInsertionSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, deferredStrokeCommitSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    pageCommitAndSharingSlice, elementMutationSlice, forwardSlots
  });
  const authoringHistorySlice = useAuthoringHistorySlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice,
    documentDropSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, deferredStrokeCommitSlice,
    fillSelectionStateSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, sourceHydrationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice,
    forwardSlots
  });
  const canvasInsertionSlice = useCanvasInsertionSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice,
    companionLayerSelectionSlice, commentAndPixelTargetSlice, sourceHydrationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice,
    forwardSlots
  });
  const imageAiAndDialogueSlice = useImageAiAndDialogueSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice, companionLayerSelectionSlice,
    assetGenerationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, canvasInsertionSlice, forwardSlots
  });
  const pixelSelectionSlice = usePixelSelectionSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice, quickStartViewportSlice,
    documentDropSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, assetGenerationSlice, pageCommitAndSharingSlice,
    elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, canvasInsertionSlice, forwardSlots
  });
  const pixelRetouchSlice = usePixelRetouchSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, documentDropSlice, fillSelectionStateSlice, rasterRetouchGestureSlice,
    canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice, pageCommitAndSharingSlice, elementMutationSlice, forwardSlots
  });
  const layerMaskSlice = useLayerMaskSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, sceneRecoveryTimelineSlice, fillSelectionStateSlice,
    canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice, elementMutationSlice, forwardSlots
  });
  const drawingSessionSlice = useDrawingSessionSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, liveDraftFlushSlice,
    deferredStrokeCommitSlice, fillSelectionStateSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice, sourceHydrationSlice, pageCommitAndSharingSlice,
    elementMutationSlice, authoringHistorySlice, layerMaskSlice, forwardSlots
  });
  const stageGestureSlice = useStageGestureSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, quickStartViewportSlice, documentDropSlice,
    liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, liveDraftFlushSlice, deferredStrokeCommitSlice,
    fillSelectionStateSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, sourceHydrationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice,
    drawingSessionSlice, forwardSlots
  });
  const stagePointerBindingSlice = useStagePointerBindingSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice, quickStartViewportSlice,
    documentDropSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, liveDraftFlushSlice,
    deferredStrokeCommitSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice, sourceHydrationSlice,
    pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, pixelSelectionSlice, pixelRetouchSlice, layerMaskSlice,
    drawingSessionSlice, stageGestureSlice, forwardSlots
  });
  const documentAndLayerToolsSlice = useDocumentAndLayerToolsSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, liveInkOverlaySlice, inkSurfaceHandoffSlice, fillSelectionStateSlice, rasterRetouchGestureSlice,
    canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice,
    canvasInsertionSlice, pixelSelectionSlice, stagePointerBindingSlice, forwardSlots
  });
  const rasterFilterDialogSlice = useRasterFilterDialogSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, inkSurfaceHandoffSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    commentAndPixelTargetSlice, elementMutationSlice, authoringHistorySlice, canvasInsertionSlice, pixelRetouchSlice, layerMaskSlice, drawingSessionSlice,
    documentAndLayerToolsSlice, forwardSlots
  });
  const mainMenuSlice = useMainMenuSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice, sceneRecoveryTimelineSlice,
    quickStartViewportSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    commentAndPixelTargetSlice, sourceHydrationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, canvasInsertionSlice,
    pixelSelectionSlice, pixelRetouchSlice, layerMaskSlice, drawingSessionSlice, documentAndLayerToolsSlice, rasterFilterDialogSlice, forwardSlots
  });
  const quickActionsAndExportSlice = useQuickActionsAndExportSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushMenuAndSceneAdmissionSlice, sceneRecoveryTimelineSlice,
    quickStartViewportSlice, documentDropSlice, webGpuRecoverySlice, fillSelectionStateSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice,
    canvasInsertionSlice, layerMaskSlice, stagePointerBindingSlice, documentAndLayerToolsSlice, rasterFilterDialogSlice, mainMenuSlice, forwardSlots
  });
  const projectRestoreSlice = useProjectRestoreSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice,
    documentAutosaveSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, deferredStrokeCommitSlice, canvasToolsAndExportSlice, pageCommitAndSharingSlice, authoringHistorySlice,
    layerMaskSlice, drawingSessionSlice, quickActionsAndExportSlice, forwardSlots
  });
  const rasterHandoffSlice = useRasterHandoffSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice, sceneRecoveryTimelineSlice,
    quickStartViewportSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, webGpuRecoverySlice, canvasToolsAndExportSlice, commentAndPixelTargetSlice, sourceHydrationSlice
  });
  const layerCompSlice = useLayerCompSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, filterBrushStateSlice, canvasToolsAndExportSlice, pageCommitAndSharingSlice, canvasInsertionSlice, documentAndLayerToolsSlice
  });
  const panelHandlersSlice = usePanelHandlersSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice,
    companionLayerSelectionSlice, commentAndPixelTargetSlice, sourceHydrationSlice, assetGenerationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice,
    authoringHistorySlice, canvasInsertionSlice, imageAiAndDialogueSlice, pixelSelectionSlice, pixelRetouchSlice, layerMaskSlice, drawingSessionSlice,
    stagePointerBindingSlice, documentAndLayerToolsSlice, rasterFilterDialogSlice, mainMenuSlice, quickActionsAndExportSlice, projectRestoreSlice, layerCompSlice
  });
  const optionsBarsSlice = useOptionsBarsSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, brushMenuAndSceneAdmissionSlice,
    liveInkOverlaySlice, viewportGesturesSlice, inkSurfaceHandoffSlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice,
    pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, canvasInsertionSlice, pixelSelectionSlice, layerMaskSlice,
    drawingSessionSlice, stagePointerBindingSlice, rasterFilterDialogSlice, quickActionsAndExportSlice, panelHandlersSlice, forwardSlots
  });
  const liveOverlayRenderersSlice = useLiveOverlayRenderersSlice({ filterBrushStateSlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice });
  const canvasEditHandlesSlice = useCanvasEditHandlesSlice({ editorNavigationCrdtSlice, artboardMacroSlice, inkSurfaceHandoffSlice, canvasToolsAndExportSlice });
  const canvasViewportHandlersSlice = useCanvasViewportHandlersSlice({
    editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice, quickStartViewportSlice,
    documentDropSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice, inkSurfaceHandoffSlice, webGpuRecoverySlice, commentAndPixelTargetSlice,
    assetGenerationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, canvasInsertionSlice, pixelSelectionSlice,
    layerMaskSlice, drawingSessionSlice, stagePointerBindingSlice, documentAndLayerToolsSlice, rasterFilterDialogSlice, projectRestoreSlice, rasterHandoffSlice
  });
  const editorSurfaceRenderSlice = useEditorSurfaceRenderSlice({
    props, editorNavigationCrdtSlice, artboardMacroSlice, workspacePanelsSlice, workspacePersistenceSlice, filterBrushStateSlice, brushSymmetrySlice,
    brushMenuAndSceneAdmissionSlice, sceneRecoveryTimelineSlice, quickStartViewportSlice, documentDropSlice, liveInkOverlaySlice, gpuStrokeFallbackSlice, viewportGesturesSlice,
    inkSurfaceHandoffSlice, webGpuRecoverySlice, fillSelectionStateSlice, rasterRetouchGestureSlice, canvasToolsAndExportSlice, companionLayerSelectionSlice, commentAndPixelTargetSlice,
    sourceHydrationSlice, assetGenerationSlice, pageCommitAndSharingSlice, elementMutationSlice, layerAndSceneInsertionSlice, authoringHistorySlice, canvasInsertionSlice,
    imageAiAndDialogueSlice, pixelSelectionSlice, pixelRetouchSlice, drawingSessionSlice, documentAndLayerToolsSlice, rasterFilterDialogSlice, mainMenuSlice,
    quickActionsAndExportSlice, projectRestoreSlice, rasterHandoffSlice, panelHandlersSlice, optionsBarsSlice, liveOverlayRenderersSlice, canvasEditHandlesSlice,
    canvasViewportHandlersSlice
  });
  const {
    studioSaveLocale, setError, formalSaveOpen, setFormalSaveOpen, formalSaveBusy, formalSaveError,
    setFormalSaveError, formalSaveFirstSave, formalSaveProjectTitle, markStudioDocumentChanged,
    setStatusNotice, pagesHistoryRef, pagesHiRef, pages, currentPageId, currentPageIdRef, masterEditMode,
    master, activePage, webtoonAssistantDocumentAnalysis, activePageMutationLocked,
    collaborationDocumentLocked, activeSurfaceReviewLocked
  } = editorNavigationCrdtSlice;
  const {
    canvasH, canvasW, hybridDccRouteRequested, hybridDccRouteAccess, flushHybridDccWorkspacePersistence,
    closeHybridDccWorkspace
  } = artboardMacroSlice;
  const { projectBackupUnavailableReason, initialRecoveryBlocked, setTool, setSelectedId } = workspacePersistenceSlice;
  const { announceDrawingShortcut, applyToolOperationSnapshotRef, color, rememberColor, setColor } = filterBrushStateSlice;
  const { setMenu, openInspectorRoute, isMobile } = workspacePanelsSlice;
  const { openBackground3dFromMenu, setBg3dInitialScene } = brushMenuAndSceneAdmissionSlice;
  const { setSceneSimilarAnchorId } = pageCommitAndSharingSlice;
  const { openStudioFilter } = rasterFilterDialogSlice;
  const { selected } = companionLayerSelectionSlice;
  const { activatePrimaryCanvasTool, canvasEyedropper } = drawingSessionSlice;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onBrushMarketImport = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return;
      const raw = (event.detail as { snapshot?: unknown } | null)?.snapshot;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const record = raw as Record<string, unknown>;
      if (typeof record.brushId !== "string" || !record.brushDynamics || typeof record.brushDynamics !== "object") return;
      applyToolOperationSnapshotRef.current(sanitizeBrushSnapshot(record).snapshot);
    };
    window.addEventListener("toonspectrum:brush-studio-market-import", onBrushMarketImport);
    return () => { window.removeEventListener("toonspectrum:brush-studio-market-import", onBrushMarketImport); };
  }, [applyToolOperationSnapshotRef]);
  const marketplaceApplyValue = useMemo(() => ({
    applyInstalledPack: async (
      pack: import("./workspace/creator-pack-catalog").StudioCreatorPackDefinition,
      options?: import("./assets/marketplace-deep-link-auto-apply").StudioMarketplacePackApplyOptions,
    ) => {
      const { applyInstalledStudioCreatorPackNow } = await import("./assets/marketplace-deep-link-auto-apply");
      let redirectedToAdjustmentLayer = false;
      const result = await applyInstalledStudioCreatorPackNow(pack, {
        applySavedBrush: (saved) => {
          forwardSlots.applySavedBrush(saved);
          setMenu(null);
        },
        applyColor: (hex) => {
          setColor(hex);
          rememberColor(hex);
          activatePrimaryCanvasTool("draw", "pen");
          setMenu(null);
          openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
        },
        openStudioFilter: async (kind, draft) => {
          if (selected?.type === "image" && selected.adjustmentLayer) {
            redirectedToAdjustmentLayer = true;
            await openStudioFilter(kind, draft);
            setMenu(null);
            return true;
          }
          const opened = await openStudioFilter(kind, draft);
          if (opened) setMenu(null);
          return opened;
        },
      }, options);
      if (redirectedToAdjustmentLayer) {
        const message = bi("보정 레이어의 필터 관리 패널을 열었어요. 여기에서 효과를 추가하거나 편집하세요.", "Opened the adjustment layer's filter controls. Add or edit effects there.");
        setError(null);
        setStatusNotice(message);
        return { status: "applied" as const, message };
      }
      if (result.status === "applied") { setError(null); setStatusNotice(result.message); announceDrawingShortcut(result.message); return result; }
      if (result.status === "skipped") { return { status: "error" as const, message: translateNow("studio.hostStatus.marketplaceFilterPreviewFailed", "필터 미리보기를 열지 못했어요. 상단 오류 안내를 확인해 주세요.") }; }
      setError(result.message);
      return result;
    },
    openBundledPack: async (
      pack: import("./workspace/creator-pack-catalog").StudioCreatorPackDefinition,
      entryId?: string,
    ) => {
      const { openStudioMarketplaceCatalog } = await import("./assets/marketplace-catalog-open");
      let openedTemplate = false;
      const result = await openStudioMarketplaceCatalog(pack, {
        isCurrent: () => true,
        canMutate: () => !collaborationDocumentLocked && !activeSurfaceReviewLocked,
        openTemplate: (id) => { openedTemplate = true; setMenu("scene"); setSceneSimilarAnchorId(id); },
        openBackground3d: openBackground3dFromMenu,
        setInitialScene: setBg3dInitialScene,
      }, entryId);
      if (result.status === "opened") {
        if (!openedTemplate) setMenu(null);
        setError(null);
        setStatusNotice(result.message);
      } else {
        setError(result.message);
      }
      return result;
    },
    placeCc0ModelIn3d: async (
      instance: import("./assets/cc0-asset-delivery").StudioCc0SceneObjectInstance,
      asset: import("./assets/cc0-asset-delivery").StudioCc0Asset,
    ): Promise<boolean> => {
      setStatusNotice(translateNow("studio.hostStatus.marketplace3dModelOpening", { name: asset.name }, "“{name}” 3D 모델을 편집기에 불러오고 있어요…"));
      try {
        const { prepareStudioMarketplaceCc0ModelScene } = await import("./assets/marketplace-cc0-model");
        const scene = await prepareStudioMarketplaceCc0ModelScene(
          asset.id,
          { isCurrent: () => true },
          {
            id: asset.id,
            title: asset.name,
            glbUrl: instance.modelUrl,
            relativePath: asset.path,
            license: "CC0 1.0",
            author: asset.provider,
            bytes: asset.bytes,
            sha256: asset.sha256,
          },
        );
        openBackground3dFromMenu();
        setBg3dInitialScene(scene);
        setMenu(null);
        setError(null);
        setStatusNotice(translateNow("studio.hostStatus.marketplace3dModelOpened", { name: asset.name }, "“{name}” 3D 모델을 편집기에 열었어요. 구도를 맞춘 뒤 컷에 삽입하세요."));
        return true;
      } catch (caught: unknown) {
        setError(caught instanceof Error && caught.message.trim() ? caught.message : translateNow("studio.hostStatus.marketplace3dModelOpenFailed", "3D 모델을 열지 못했어요."));
        return false;
      }
    },
  }), [activatePrimaryCanvasTool, activeSurfaceReviewLocked, announceDrawingShortcut, collaborationDocumentLocked, forwardSlots, isMobile, openBackground3dFromMenu, openInspectorRoute, openStudioFilter, rememberColor, selected, setBg3dInitialScene, setColor, setError, setMenu, setSceneSimilarAnchorId, setStatusNotice]);
  const {
    webtoonAssistantOpen, setWebtoonAssistantOpen, aiSuperSuiteOpen, setAiSuperSuiteOpen
  } = sceneRecoveryTimelineSlice;
  const { title } = quickStartViewportSlice;
  const { setAiBgPrompt, setAiAssistTool } = assetGenerationSlice;
  const { commitPages } = pageCommitAndSharingSlice;
  const { commitInitializedPages } = layerAndSceneInsertionSlice;
  const { saveLocalStudioProjectFile, openLocalStudioPersonalDrive } = documentAndLayerToolsSlice;
  const { smartShapeDialog } = mainMenuSlice;
  const { rasterExportOrchestration, reviewCapture } = quickActionsAndExportSlice;
  const { editorSurface } = editorSurfaceRenderSlice;
  return (
    <StudioCanvasEyedropperProvider value={canvasEyedropper}>
    <StudioFilterDialogIntentContext value={preloadStudioFilterDialog}>
      <StudioColorProofProvider page={activePage} color={color} disabled={activePageMutationLocked || masterEditMode}
        getCurrentPage={() => (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find(page => page.id === currentPageIdRef.current)}
        capture={() => exportAsStudioDraftChoice((scope) => rasterExportOrchestration.handleCapturePagesForPreset("current", scope))}
        commitProfile={(source, colorProof) => {
          const latest = pagesHistoryRef.current[pagesHiRef.current] ?? pages;
          if (activePageMutationLocked || masterEditMode || currentPageIdRef.current !== source.id || latest.find(page => page.id === source.id) !== source || !markStudioDocumentChanged()) return false;
          return commitPages(latest.map(page => page === source ? { ...page, colorProof } : page));
        }}>
      <StudioDccWorkbenchRoute
        dccRouteAccess={hybridDccRouteAccess}
        dccRouteRequested={hybridDccRouteRequested}
        onCloseWorkbench={closeHybridDccWorkspace}
        onFlushWorkspacePersistence={flushHybridDccWorkspacePersistence}
      >
        <StudioMarketplaceApplyProvider value={marketplaceApplyValue}>
        {editorSurface}
        </StudioMarketplaceApplyProvider>
        {renderEpisodeHandoff?.({
          pages, writable: !activePageMutationLocked && !masterEditMode && master.elements.length === 0
            && !initialRecoveryBlocked && projectBackupUnavailableReason === null,
          apply: commitInitializedPages,
        })}
        {smartShapeDialog}
        {reviewCapture.dialog}
        <StudioFormalSaveDialog
          open={formalSaveOpen}
          locale={studioSaveLocale}
          projectTitle={formalSaveProjectTitle || title || (bi("제목 없는 프로젝트", "Untitled project"))}
          firstSave={formalSaveFirstSave}
          busy={formalSaveBusy}
          error={formalSaveError}
          onClose={() => {
            if (formalSaveBusy) return;
            setFormalSaveOpen(false);
            setFormalSaveError(null);
          }}
          onSaveFile={() => { void saveLocalStudioProjectFile(); }}
          onOpenPersonalDrive={openLocalStudioPersonalDrive}
        />
        <StudioWebtoonAssistantModal
          open={webtoonAssistantOpen}
          onClose={() => setWebtoonAssistantOpen(false)}
          canvasWidth={canvasW} canvasHeight={canvasH}
          protectedRegions={webtoonAssistantDocumentAnalysis.protectedRegions}
          panels={webtoonAssistantDocumentAnalysis.panels}
          pages={pages} currentPageId={currentPageId} onCommitPages={commitPages}
        />
        {aiSuperSuiteOpen !== null ? (
          <Suspense fallback={aiSuperSuiteOpen ? (
            <div className="fixed inset-0 z-[120] grid place-items-center bg-bg/80 p-4" role="status">
              <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm font-semibold text-fg shadow-xl">
                {bi("AI 웹툰 레시피 도구를 여는 중…", "Opening AI webtoon recipe tools…")}<button type="button" className="ml-3 min-h-11 rounded-lg border border-line px-3" onClick={() => setAiSuperSuiteOpen(false)}>{bi("열기 취소", "Cancel opening")}</button>
              </div>
            </div>
          ) : null}>
            <StudioAiSuperSuiteModal open={aiSuperSuiteOpen} onClose={() => setAiSuperSuiteOpen(false)}
              onApplyPrompt={(prompt) => { setAiBgPrompt(prompt); setAiAssistTool("background"); setAiSuperSuiteOpen(false); }}
              onApplyDirectorBundle={(view, session) => runStudioApplyOneLineDirectorBundle({
                view, session, canvasWidth: canvasW, pages, pagesHistoryRef, pagesHiRef, currentPageId, currentPageIdRef,
                activePageMutationLocked, masterEditMode, markStudioDocumentChanged, commitPages, setSelectedId, setTool,
                setStatusNotice, announceDrawingShortcut, setError, setAiSuperSuiteOpen,
              })}
            />
          </Suspense>
        ) : null}
      </StudioDccWorkbenchRoute>
      </StudioColorProofProvider>
    </StudioFilterDialogIntentContext>
    </StudioCanvasEyedropperProvider>
  );
}
