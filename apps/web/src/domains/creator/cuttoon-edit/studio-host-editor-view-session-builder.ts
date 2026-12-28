import type { MutableRefObject } from "react";
import { studioCanvasInputStatus } from "../canvas/studio-canvas-input-status";
import type { StudioLiquifyMode } from "../filter/liquify-contract";
import type { StudioLiquifySessionRefineMode } from "../liquify/studio-liquify-session-state";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";
import type { PoserCutRaster } from "../studio-cuttoon-editor/studio-poser-cut-handoff";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioRasterRetouchNormalizedPoint } from "../workspace/retouch-raster-gesture";
import { openStudioToolsCompanionForMenu } from "../workspace/tools-companion-runtime";

/** Props kept literally on <StudioCuttoonEditorView /> in Host (wired by source tests). */
export type StudioHostPinnedViewSessionKeys =
  | "workMode"
  | "setWorkMode"
  | "suggestedWorkMode"
  | "uiChromeExposure"
  | "uiAdvancedToolsExpanded"
  | "setUiAdvancedToolsExpanded"
  | "uiFirstScreenExposure"
  | "setPublishPreflightOpen"
  | "saveSyncStore"
  | "saveIntentScope"
  | "requestSaveFlush"
  | "cancelPaperVectorRefinement"
  | "collaborationLockMessage"
  | "commentsPanelMounted"
  | "draftCollaboration"
  | "elements"
  | "exportMenuRef"
  | "groups"
  | "inkMeshLivePreviewRuntime"
  | "masterEditMode"
  | "menuRef"
  | "mobileInspectorSnap"
  | "projectActionsRef"
  | "propsSheetRef"
  | "setCurrentPageId"
  | "setMobileInspectorSnap"
  | "studioLeftToolRailHandlers"
  | "studioToolBeltContentHandlers"
  | "validateRecoveryAccess"
  | "onRetrySourceHydration"
  | "drawingShortcutNoticeStore"
  | "remixId"
  | "offlineSceneNotice"
  | "dismissOfflineSceneNotice"
  | "drawingPracticeDocument"
  | "drawingPracticeSourceDataUrl"
  | "drawingPracticeSourceState"
  | "drawingPracticeCompareActive"
  | "setDrawingPracticeCompareActive"
  | "previewDrawingPracticeView"
  | "commitDrawingPracticeView"
  | "cancelDrawingPracticePreview"
  | "finishDrawingPractice"
  | "retryDrawingPractice"
  | "resetDrawingPracticePlacement"
  | "removeDrawingPractice"
  | "openDrawingPracticeReferencePanel"
  | "selected"
  | "activeSurfaceReviewLocked"
  | "studioLiveGesturePreviewAdapter"
  | "canvasH"
  | "canvasFlipH"
  | "canvasRotation"
  | "snapEnabled"
  | "gridSize"
  | "effScale"
  | "zoomHostRef"
  | "wrapRef"
  | "pageEditLocked"
  | "collaborationDocumentLocked"
  | "isMobile"
  | "canvasOnlyMode"
  | "mobileImmersive"
  | "presentationPanelsHidden"
  | "assets"
  | "assetsLoaded"
  | "assetsLoading"
  | "assetFavoriteState";

export type StudioHostComputedViewSessionKeys =
  | "cutWorkScope"
  | "cutTeamDocument"
  | "cutDocumentKey"
  | "canvasStartGuideReady"
  | "importWorkspaceReady"
  | "canvasInputStatus"
  | "poserCutInsertReady"
  | "insertPoserCut"
  | "gapRepairPenActive"
  | "onCorrectCurrentStroke"
  | "openReferenceCompanionWindow"
  | "refineLiquifyStroke"
  | "showQuickStart"
  | "studioLayerLiftGeneralSubjectAvailable"
  | "onScopedWriteLayer"
  | "scopedCanvasDrawingAvailable"
  | "scopedSavePendingConfirmation"
  | "dismissStudioMarketplaceCloudSyncRetry"
  | "studioStatusNotice";

export type StudioHostPassthroughViewSession = Omit<
  StudioCuttoonEditorViewSession,
  StudioHostPinnedViewSessionKeys | StudioHostComputedViewSessionKeys
>;

export interface StudioHostComputedViewSessionDeps {
  readonly passthrough: StudioHostPassthroughViewSession;
  readonly ownsSoleLocalDraft: () => boolean;
  readonly workId: string | null;
  readonly scopedWriteAuthority: NonNullable<StudioCuttoonEditorViewSession["scopedWriteRuntime"]>["authority"];
  readonly studioAuthUserId: string | null;
  readonly authorizedWorkAssetScopeId: string | null;
  readonly bg3dInitialElementId: string | null | undefined;
  readonly autosaveKey: string;
  readonly projectBackupUnavailableReason: string | null;
  readonly studioAuthReady: boolean;
  readonly saving: boolean;
  readonly documentReloadRequired: boolean;
  readonly sourceHydrationPending: boolean;
  readonly workHydrationFailed: boolean;
  readonly collaborationDocumentUnavailable: boolean;
  readonly initialRecoveryBlocked: boolean;
  readonly autosaveCheckFailed: boolean;
  readonly hasAutosave: boolean;
  readonly collaborationDocumentLocked: boolean;
  readonly collaborationOperationSyncPending: boolean;
  readonly pageEditLocked: boolean;
  readonly masterEditMode: boolean;
  readonly persistLeadershipAllowsDraw: boolean;
  readonly workHydrated: boolean;
  readonly autosaveChecked: boolean;
  readonly hardCanvasInteractionBlock: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly timelapseCapturing: boolean;
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly addRenderedImage: (
    src: string,
    width: number,
    height: number,
    provenance?: undefined,
    reuseRecentPlacement?: boolean,
    patch?: { readonly id?: string; readonly name?: string },
  ) => boolean;
  readonly gapPenTargetId: string | null;
  readonly selectedId: string | null;
  readonly pixelTool: StudioCuttoonEditorViewSession["pixelTool"];
  readonly openSmartShapeEditor: () => void;
  readonly ensureStudioToolsCompanionRuntime: Parameters<typeof openStudioToolsCompanionForMenu>[0]["ensureRuntime"];
  readonly companionRuntimeRef: Parameters<typeof openStudioToolsCompanionForMenu>[0]["runtimeRef"];
  readonly companionReferenceWindowRef: Parameters<typeof openStudioToolsCompanionForMenu>[0]["windowRef"];
  readonly announceDrawingShortcut: Parameters<typeof openStudioToolsCompanionForMenu>[0]["announce"];
  readonly translate: Parameters<typeof openStudioToolsCompanionForMenu>[0]["t"];
  readonly canRefineLiquify: boolean;
  readonly selected: StudioCuttoonEditorViewSession["selected"];
  readonly liquifyMode: StudioLiquifyMode;
  readonly applyLiquifyStroke: (
    elId: string,
    points: readonly StudioRasterRetouchNormalizedPoint[],
    mode: StudioLiquifyMode,
    refinement?: StudioLiquifySessionRefineMode,
  ) => Promise<void>;
  readonly showQuickStartFlag: boolean;
  readonly quickStartOpen: boolean;
  readonly uiBooleanPreferencesReady: boolean;
  readonly studioLayerLiftGeneralSubjectAvailable: boolean;
  readonly applyGroupSelectionState: (next: {
    readonly activeGroupId: string | null;
    readonly selectedId: string | null;
    readonly marqueeIds: string[];
  }) => void;
  readonly scopedCanvasDrawingAvailable: boolean;
  readonly scopedSavePendingConfirmation: boolean;
  readonly studioMarketplaceCloudSyncRetryControllerRef: MutableRefObject<AbortController | null>;
  readonly setStudioMarketplaceCloudSyncRetryPending: (pending: boolean) => void;
  readonly setStudioMarketplaceCloudSyncRetry: (
    value: StudioCuttoonEditorViewSession["studioMarketplaceCloudSyncRetry"],
  ) => void;
  readonly statusNotice: string | null;
  readonly linked3dReviewMessage?: string | null;
}

export function buildStudioHostEditorViewProps(
  deps: StudioHostComputedViewSessionDeps,
): Omit<StudioCuttoonEditorViewSession, StudioHostPinnedViewSessionKeys> {
  const { passthrough } = deps;
  return {
    ...passthrough,
    cutDocumentKey: deps.autosaveKey,
    cutTeamDocument: !deps.ownsSoleLocalDraft(),
    cutWorkScope: deps.workId
      ? {
          workId: deps.workId,
          authority: deps.scopedWriteAuthority,
          actorId: deps.studioAuthUserId ?? null,
          authorized: Boolean(deps.studioAuthUserId && deps.authorizedWorkAssetScopeId === deps.workId),
          anchorId: deps.bg3dInitialElementId ?? undefined,
        }
      : undefined,
    canvasStartGuideReady: deps.projectBackupUnavailableReason === null,
    importWorkspaceReady: deps.studioAuthReady,
    canvasInputStatus: studioCanvasInputStatus({
      saving: deps.saving,
      documentReloadRequired: deps.documentReloadRequired,
      sourceHydrationPending: deps.sourceHydrationPending,
      workHydrationFailed: deps.workHydrationFailed,
      collaborationDocumentUnavailable: deps.collaborationDocumentUnavailable,
      initialRecoveryBlocked: deps.initialRecoveryBlocked,
      autosaveCheckFailed: deps.autosaveCheckFailed,
      hasAutosave: deps.hasAutosave,
      collaborationDocumentLocked: deps.collaborationDocumentLocked,
      collaborationOperationSyncPending: deps.collaborationOperationSyncPending,
      reviewLocked: deps.pageEditLocked && !deps.masterEditMode,
      follower: !deps.persistLeadershipAllowsDraw,
    }),
    poserCutInsertReady:
      deps.studioAuthReady
      && deps.workHydrated
      && deps.autosaveChecked
      && !deps.autosaveCheckFailed
      && !deps.hasAutosave
      && !deps.hardCanvasInteractionBlock
      && !deps.activeSurfaceReviewLocked
      && deps.persistLeadershipAllowsDraw
      && !deps.timelapseCapturing
      && !deps.masterEditMode,
    insertPoserCut: (cut: PoserCutRaster, id: string) =>
      deps.canApplyStudioMutation(deps.captureStudioMutationTicket())
      && deps.addRenderedImage(
        cut.pngDataUrl,
        cut.displayWidth ?? cut.width,
        cut.displayHeight ?? cut.height,
        undefined,
        false,
        { id, name: "3D 데생 인형(마네킹)" },
      ),
    gapRepairPenActive: Boolean(
      deps.gapPenTargetId && deps.gapPenTargetId === deps.selectedId && deps.pixelTool === "brush",
    ),
    onCorrectCurrentStroke: deps.openSmartShapeEditor,
    openReferenceCompanionWindow: () =>
      openStudioToolsCompanionForMenu({
        surface: "reference",
        ensureRuntime: deps.ensureStudioToolsCompanionRuntime,
        runtimeRef: deps.companionRuntimeRef,
        windowRef: deps.companionReferenceWindowRef,
        announce: deps.announceDrawingShortcut,
        workId: deps.workId,
        t: deps.translate,
      }),
    refineLiquifyStroke:
      deps.canRefineLiquify && deps.selected
        ? (mode) => void deps.applyLiquifyStroke(deps.selected!.id, [], deps.liquifyMode, mode)
        : undefined,
    showQuickStart: deps.showQuickStartFlag
      ? (deps.quickStartOpen ? "requested" : "automatic")
      : false,
    uiBooleanPreferencesReady: deps.uiBooleanPreferencesReady,
    studioLayerLiftGeneralSubjectAvailable: deps.studioLayerLiftGeneralSubjectAvailable,
    onScopedWriteLayer: (layerId, frameId) =>
      deps.applyGroupSelectionState({ activeGroupId: layerId, selectedId: frameId, marqueeIds: [] }),
    scopedCanvasDrawingAvailable: deps.scopedCanvasDrawingAvailable,
    scopedSavePendingConfirmation: deps.scopedSavePendingConfirmation,
    dismissStudioMarketplaceCloudSyncRetry: () => {
      deps.studioMarketplaceCloudSyncRetryControllerRef.current?.abort();
      deps.studioMarketplaceCloudSyncRetryControllerRef.current = null;
      deps.setStudioMarketplaceCloudSyncRetryPending(false);
      deps.setStudioMarketplaceCloudSyncRetry(null);
    },
    studioStatusNotice: [deps.statusNotice, deps.linked3dReviewMessage].filter(Boolean).join(" · ") || null,
  };
}
