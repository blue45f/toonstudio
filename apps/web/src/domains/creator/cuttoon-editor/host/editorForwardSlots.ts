// Latest-render forward slots: lets earlier slices call functions declared in later slices.
// Each slot is reassigned during render by its declaring slice (same latest-ref pattern as the original host).
import type { StudioSavedBrush } from "../../brush/studio-brush-library";
import type { StudioPageCanvasSize, StudioPageMovePlanner } from "../../canvas/studio-page-canvas-size";
import type { StudioPixelSelectionActivationKind as PixelSelectionActivationKind } from "../../cuttoon-edit/studio-host-pixel-selection-helpers";
import type { StudioFilterDraft, StudioFilterKind } from "../../filter/studio-filter-menu";
import type { StudioLiveStrokeUnavailableReason } from "../../live/studio-live-stroke-render-backend";
import type {
  StudioHokusaiPinnedLiveStroke,
  StudioLivingInkPinnedStroke,
} from "../../project/page-editor-types";
import type { PageState } from "../../project/page-state";
import type { StudioEditablePageRasterContext } from "../../render/studio-raster-edit-preparation";
import type { StudioLivingInkMaterialControls } from "../../runtime-leaves/studio-living-ink-gpu-constants";
import type { BubbleVariant } from "../../studio-assets";
import type { StudioAlignMode } from "../../studio-cuttoon-editor/studio-align-selected";
import type { StudioCuttoonStagePointersApi } from "../../studio-cuttoon-editor/studio-cuttoon-stage-pointers-api";
import type { DrawEl, El, ImageEl } from "../../studio-element-model";
import type { CanvasImagePlacement } from "../../studio-image-placement";
import type { StudioLivingInkExecutionConfig } from "../../studio-living-ink-execution-protocol";
import type { StudioLivingInkSelectionMask } from "../../brush/studio-living-ink-stroke-operation";
import type { StudioProjectSnapshot } from "../../studio-project-snapshot";
import type { StudioPublishAiProvenance } from "../../studio-publish-preflight";
import type { SelectionAdjustPlan } from "../../studio-selection-tools";
import type { DrawMode, Tool } from "../../workspace/editor-tool-model";
import type { StudioPrimaryCanvasTool } from "../../workspace/primary-canvas-tool-transition";
import type { ChangeEvent, Dispatch, SetStateAction } from "react";

export interface EditorForwardSlots {
  hasPendingReleasedRetouch?: () => boolean;
  readActiveColorToolState?: () => {
    readonly tool: Tool;
    readonly drawMode: DrawMode;
    readonly advancedFillActive: boolean;
  };
  isStudioFilterPreparationBusy?: () => boolean;
  activateDrawToolWithProperties: (nextDrawMode?: DrawMode | undefined) => void;
  activatePixelSelectionToolFromInspector: (kind: PixelSelectionActivationKind, intent?: "gap-repair" | "launch") => void;
  activatePrimaryCanvasTool: (nextTool: "draw" | "select", nextDrawMode?: DrawMode | undefined, selectionWillReplaceToolSnapshot?: boolean, source?: "command" | "launch") => { changed: boolean; cancelledActiveStroke: boolean; next: StudioPrimaryCanvasTool; };
  addBubble: (variant: BubbleVariant, at?: { x: number; y: number; } | undefined, editImmediately?: boolean) => void;
  addEl: (el: El, below?: readonly El[]) => boolean;
  addRenderedImage: (src: string, width: number, height: number, aiProvenance?: StudioPublishAiProvenance | undefined, isAnimatedGif?: boolean, elementPatch?: (Partial<ImageEl> & { name?: string | undefined; }) | undefined, insertionPlacement?: CanvasImagePlacement | undefined) => boolean;
  addSticker: (emoji: string, at?: { x: number; y: number; } | undefined) => void;
  addText: (at?: { x: number; y: number; } | undefined, editImmediately?: boolean) => void;
  alignSelected: (mode: StudioAlignMode) => void;
  announceDrawingShortcut: (message: string) => void;
  applyPageMove: (plan: StudioPageMovePlanner) => { readonly leftTeamPins: number } | null;
  applyPixelSelectionAdjust: (plan: SelectionAdjustPlan) => Promise<void>;
  applySavedBrush: (saved: StudioSavedBrush) => void;
  applyStudioArtboardSize: (size: StudioPageCanvasSize, plan?: StudioPageMovePlanner) => boolean;
  applyStudioWorkspaceLaunchSurface: (workspaceId: string) => void;
  cancelAdvancedFillPreview: () => void;
  cancelCanvasGroupDrag: () => boolean;
  cancelRejectedSelectedGpuPendingStroke: (strokeId: string, reason?: string) => void;
  clearStudioHokusaiRetainedDraftPixels: (state: StudioHokusaiPinnedLiveStroke) => void;
  clearStudioLivingInkRetainedDraftPixels: (state: Pick<StudioLivingInkPinnedStroke, "strokeId">) => void;
  commit: (nextElements: El[], extraPatch?: Partial<Omit<PageState, "elements" | "id">> | undefined, targetPageId?: string | undefined, reportRejection?: import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter) => boolean;
  commitQuickMask: () => void;
  createEditableRasterCopyForInspector: (resumeToolId?: "clone-stamp" | "content-aware-fill" | "crop" | "dodge-burn" | "filter" | "frame-animation" | "heal" | "history-brush" | "layer-mask" | "liquify" | "magic-wand" | "paint-bucket" | "pixel-lasso" | "pixel-marquee" | "pixel-transform" | "puppet-warp" | "smudge" | "wet-mix" | undefined, options?: { readonly sourceIds?: readonly string[] | undefined; readonly layerName?: string | undefined; } | undefined) => Promise<void>;
  currentCanvasInsertionTarget: () => { key: string; center: { x: number; y: number; }; placement: CanvasImagePlacement; };
  currentStudioEditablePageRasterContext: (name: string, rasterRuntime: typeof import("../../render/studio-raster-edit-preparation"), purpose: "page-filter" | "pixel-selection", options?: { readonly sourceIds?: readonly string[] | undefined; } | undefined) => StudioEditablePageRasterContext;
  currentStudioProjectSnapshot: (options?: { readonly pendingStrokeCommits?: { readonly pageId: string; readonly strokes: readonly DrawEl[]; } | null | undefined; readonly recoveredMasterStroke?: DrawEl | null | undefined; }) => StudioProjectSnapshot;
  currentStudioTeamCommentOperationContext: () => { workId: string | null; generation: number; mounted: boolean; };
  deselectForEdit: () => void;
  disarmAllPixelTools: () => void;
  discardDrawingPointerSession: () => void;
  ensureOrPrepareRasterRetouchTarget: (toolId: "crop" | "dodge-burn" | "liquify" | "smudge" | "wet-mix", toolLabel: string) => ImageEl | null;
  ensurePixelToolTarget: (toolLabel: string) => ImageEl | null;
  enterQuickMask: () => void;
  executeQuickAction: (action: "add-bubble" | "advanced-fill" | "bring-front" | "delete" | "dodge-burn" | "duplicate" | "eraser" | "eyedropper" | "fit-width" | "pen" | "properties" | "quick-mask" | "redo" | "select" | "undo" | "wet-mix") => void;
  exitQuickMask: () => void;
  handleCopyToClipboard: () => Promise<void>;
  handleExportProject: () => Promise<void>;
  handleExportProjectArchive: () => Promise<void>;
  handleImportInterchangeArchive: (e: ChangeEvent<HTMLInputElement, Element>) => Promise<void>;
  handleImportPsd: (e: ChangeEvent<HTMLInputElement, Element>) => Promise<void>;
  handleSave: (status: "draft" | "published", options?: { preserveEditor?: boolean | undefined; } | undefined) => Promise<void>;
  hasActiveDrawingPointerSession: () => boolean;
  invalidateAdvancedFillWork: (message: string) => boolean;
  invalidatePendingRetainedRedo: () => void;
  invertSelectionForEdit: () => void;
  livingInkSelectionAvailable: () => boolean;
  livingInkSelectionSnapshot: (config: StudioLivingInkExecutionConfig) => StudioLivingInkSelectionMask | null;
  moveAdvancedFillToChosenLayer: () => void;
  moveLayer: (id: string, dir: "down" | "up") => void;
  openAutoActions: () => Promise<void>;
  openColorWheelAt: (clientX: number, clientY: number) => void;
  openPixelSelectionTransform: () => void;
  openSelectedLayerCrop: () => void;
  openSmartShapeEditor: () => void;
  openStudioCommentThreadInReview: (threadId: string) => void;
  openStudioFilter: (kind: StudioFilterKind, initialDraft?: StudioFilterDraft | undefined) => Promise<boolean>;
  openStudioObjectInsert: (request: { readonly openTarget: "bg3d-editor" | "bg3d-templates" | "vrm-poser"; readonly sourceId: string; }) => void;
  openStudioQuickActionsAtCanvasPointer: () => void;
  patchDialogueText: (pageId: string, elId: string, text: string) => boolean;
  patchEl: (id: string, patch: Partial<El>, reportRejection?: import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter) => boolean;
  patchStudioLivingInkMaterial: (patch: Partial<StudioLivingInkMaterialControls>) => void;
  preparePixelMarqueeRasterTarget: (kind: PixelSelectionActivationKind) => Promise<void>;
  prepareStudioSymmetryForBrush: (brushId: unknown) => void;
  queueDeferredStrokeCommit: (finished: DrawEl) => boolean;
  queueStudioBg3dMagicFilterMaskPublication: StudioCuttoonStagePointersApi["queueStudioBg3dMagicFilterMaskPublication"];
  queueStudioRasterDrawPromotion: StudioCuttoonStagePointersApi["queueStudioRasterDrawPromotion"];
  rejectActiveSelectedLiveSurface: (providerLabel: string, detail: string, strokeId?: string | null, reason?: StudioLiveStrokeUnavailableReason | undefined) => void;
  rejectElementSourceReplacement: (target: El, patch: Partial<El>) => boolean;
  releaseDrawingPointerSession: () => void;
  releaseStudioHokusaiLivePresentation: (state: StudioHokusaiPinnedLiveStroke) => void;
  releaseStudioLivingInkPresentation: (expectedToken?: string | undefined) => boolean;
  reorder: (dir: "back" | "backward" | "forward" | "front") => void;
  runQuickShapeTick: () => void;
  selectAllForEdit: () => void;
  setCheckpointPanelOpen: Dispatch<SetStateAction<boolean>>;
  setPressureCurve: Dispatch<SetStateAction<number>>;
  showLoadedStudioQuickAccessPalette: () => void;
  startEditText: (id: string) => Promise<void>;
  toggleAdvancedFill: () => void;
  toggleDodgeBurnTool: () => void;
  toggleLiquifyTool: () => void;
  togglePixelMarquee: (kind: "circle" | "rect") => void;
  toggleSmudgeTool: () => void;
  toggleWetMixTool: () => void;
  updateActivePage: (patch: Partial<Omit<PageState, "id">>) => void;
  yieldQuickStart: () => void;
}

function pendingSlot(name: string): () => never {
  return () => {
    throw new Error(`StudioCuttoonEditor forward slot "${name}" was called before its slice rendered.`);
  };
}

export function createEditorForwardSlots(): EditorForwardSlots {
  return {
    activateDrawToolWithProperties: pendingSlot("activateDrawToolWithProperties"),
    activatePixelSelectionToolFromInspector: pendingSlot("activatePixelSelectionToolFromInspector"),
    activatePrimaryCanvasTool: pendingSlot("activatePrimaryCanvasTool"),
    addBubble: pendingSlot("addBubble"),
    addEl: pendingSlot("addEl"),
    addRenderedImage: pendingSlot("addRenderedImage"),
    addSticker: pendingSlot("addSticker"),
    addText: pendingSlot("addText"),
    alignSelected: pendingSlot("alignSelected"),
    announceDrawingShortcut: pendingSlot("announceDrawingShortcut"),
    applyPageMove: pendingSlot("applyPageMove"),
    applyPixelSelectionAdjust: pendingSlot("applyPixelSelectionAdjust"),
    applySavedBrush: pendingSlot("applySavedBrush"),
    applyStudioArtboardSize: pendingSlot("applyStudioArtboardSize"),
    applyStudioWorkspaceLaunchSurface: pendingSlot("applyStudioWorkspaceLaunchSurface"),
    cancelAdvancedFillPreview: pendingSlot("cancelAdvancedFillPreview"),
    cancelCanvasGroupDrag: pendingSlot("cancelCanvasGroupDrag"),
    cancelRejectedSelectedGpuPendingStroke: pendingSlot("cancelRejectedSelectedGpuPendingStroke"),
    clearStudioHokusaiRetainedDraftPixels: pendingSlot("clearStudioHokusaiRetainedDraftPixels"),
    clearStudioLivingInkRetainedDraftPixels: pendingSlot("clearStudioLivingInkRetainedDraftPixels"),
    commit: pendingSlot("commit"),
    commitQuickMask: pendingSlot("commitQuickMask"),
    createEditableRasterCopyForInspector: pendingSlot("createEditableRasterCopyForInspector"),
    currentCanvasInsertionTarget: pendingSlot("currentCanvasInsertionTarget"),
    currentStudioEditablePageRasterContext: pendingSlot("currentStudioEditablePageRasterContext"),
    currentStudioProjectSnapshot: pendingSlot("currentStudioProjectSnapshot"),
    currentStudioTeamCommentOperationContext: pendingSlot("currentStudioTeamCommentOperationContext"),
    deselectForEdit: pendingSlot("deselectForEdit"),
    disarmAllPixelTools: pendingSlot("disarmAllPixelTools"),
    discardDrawingPointerSession: pendingSlot("discardDrawingPointerSession"),
    ensureOrPrepareRasterRetouchTarget: pendingSlot("ensureOrPrepareRasterRetouchTarget"),
    ensurePixelToolTarget: pendingSlot("ensurePixelToolTarget"),
    enterQuickMask: pendingSlot("enterQuickMask"),
    executeQuickAction: pendingSlot("executeQuickAction"),
    exitQuickMask: pendingSlot("exitQuickMask"),
    handleCopyToClipboard: pendingSlot("handleCopyToClipboard"),
    handleExportProject: pendingSlot("handleExportProject"),
    handleExportProjectArchive: pendingSlot("handleExportProjectArchive"),
    handleImportInterchangeArchive: pendingSlot("handleImportInterchangeArchive"),
    handleImportPsd: pendingSlot("handleImportPsd"),
    handleSave: pendingSlot("handleSave"),
    hasActiveDrawingPointerSession: pendingSlot("hasActiveDrawingPointerSession"),
    invalidateAdvancedFillWork: pendingSlot("invalidateAdvancedFillWork"),
    invalidatePendingRetainedRedo: pendingSlot("invalidatePendingRetainedRedo"),
    invertSelectionForEdit: pendingSlot("invertSelectionForEdit"),
    livingInkSelectionAvailable: pendingSlot("livingInkSelectionAvailable"),
    livingInkSelectionSnapshot: pendingSlot("livingInkSelectionSnapshot"),
    moveAdvancedFillToChosenLayer: pendingSlot("moveAdvancedFillToChosenLayer"),
    moveLayer: pendingSlot("moveLayer"),
    openAutoActions: pendingSlot("openAutoActions"),
    openColorWheelAt: pendingSlot("openColorWheelAt"),
    openPixelSelectionTransform: pendingSlot("openPixelSelectionTransform"),
    openSelectedLayerCrop: pendingSlot("openSelectedLayerCrop"),
    openSmartShapeEditor: pendingSlot("openSmartShapeEditor"),
    openStudioCommentThreadInReview: pendingSlot("openStudioCommentThreadInReview"),
    openStudioFilter: pendingSlot("openStudioFilter"),
    openStudioObjectInsert: pendingSlot("openStudioObjectInsert"),
    openStudioQuickActionsAtCanvasPointer: pendingSlot("openStudioQuickActionsAtCanvasPointer"),
    patchDialogueText: pendingSlot("patchDialogueText"),
    patchEl: pendingSlot("patchEl"),
    patchStudioLivingInkMaterial: pendingSlot("patchStudioLivingInkMaterial"),
    preparePixelMarqueeRasterTarget: pendingSlot("preparePixelMarqueeRasterTarget"),
    prepareStudioSymmetryForBrush: pendingSlot("prepareStudioSymmetryForBrush"),
    queueDeferredStrokeCommit: pendingSlot("queueDeferredStrokeCommit"),
    queueStudioBg3dMagicFilterMaskPublication: pendingSlot("queueStudioBg3dMagicFilterMaskPublication"),
    queueStudioRasterDrawPromotion: pendingSlot("queueStudioRasterDrawPromotion"),
    rejectActiveSelectedLiveSurface: pendingSlot("rejectActiveSelectedLiveSurface"),
    rejectElementSourceReplacement: pendingSlot("rejectElementSourceReplacement"),
    releaseDrawingPointerSession: pendingSlot("releaseDrawingPointerSession"),
    releaseStudioHokusaiLivePresentation: pendingSlot("releaseStudioHokusaiLivePresentation"),
    releaseStudioLivingInkPresentation: pendingSlot("releaseStudioLivingInkPresentation"),
    reorder: pendingSlot("reorder"),
    runQuickShapeTick: pendingSlot("runQuickShapeTick"),
    selectAllForEdit: pendingSlot("selectAllForEdit"),
    setCheckpointPanelOpen: pendingSlot("setCheckpointPanelOpen"),
    setPressureCurve: pendingSlot("setPressureCurve"),
    showLoadedStudioQuickAccessPalette: pendingSlot("showLoadedStudioQuickAccessPalette"),
    startEditText: pendingSlot("startEditText"),
    toggleAdvancedFill: pendingSlot("toggleAdvancedFill"),
    toggleDodgeBurnTool: pendingSlot("toggleDodgeBurnTool"),
    toggleLiquifyTool: pendingSlot("toggleLiquifyTool"),
    togglePixelMarquee: pendingSlot("togglePixelMarquee"),
    toggleSmudgeTool: pendingSlot("toggleSmudgeTool"),
    toggleWetMixTool: pendingSlot("toggleWetMixTool"),
    updateActivePage: pendingSlot("updateActivePage"),
    yieldQuickStart: pendingSlot("yieldQuickStart"),
  };
}
