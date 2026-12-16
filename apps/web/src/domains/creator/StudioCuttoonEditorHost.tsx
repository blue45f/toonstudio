import { createStudioAuthoringSourceCommands } from "./lettering/studio-authoring-source-commands";
import { insertStudioEditableFrame, withStudioProceduralSvgSource, type StudioEditableFrameBuilder } from "./lettering/studio-authoring-insertion";
import type { StudioSmartEditorAsset } from "./lettering/studio-smart-editor-insertion";
import type { StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { useStudioMobileSheetTransition } from "./studio-cuttoon-editor/runtime/useStudioMobileSheetTransition";
import { enterStudioSelectionTransform } from "./selection/transform-entry";
import { preloadStudioAssetToolPopoverBody } from "./workspace/tool-belt-lazy-ui";
import "./studio-host-status-i18n";
import { hostErrorText } from "./status-i18n/studio-host-reason-i18n";
import { resolveStudioShortcutAnnouncement } from "./status-i18n/studio-producer-error-i18n-shortcut";
import { resolveStudioVectorFillPlanFailure, resolveStudioVectorReferenceErrorFromCause } from "./status-i18n/studio-producer-error-i18n-vector";
import { getActiveI18nLocale, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useUserAi, userAiLegacySettings } from "@/shared/ai/user-ai-store";
import { applyStudioTaskWorkspace, studioTaskWorkspaceId } from "./workspace/task-workspace";
import { readStudioLocalCanvasSeed, studioLocalCanvasSeedPage } from "./workspace/local-canvas-seed";
import { readStudioLaunchPrimaryTool } from "./workspace/launch-mode";
import { resolvePixelSelectionSceneTarget } from "./workspace/pixel-selection-scene-target";
import { selectStudioLiveStrokeMedia, studioHokusaiLiveStrokeSelected } from "./live/studio-live-stroke-media-selection";
import { useStudioMaterialBrushRequest } from "./brush/useStudioMaterialBrushRequest";
import { createStudioAutosaveSnapshotFence, studioEmptyAutosaveNeedsTombstone } from "./storage/autosave-snapshot-fence";
import { useStudioAdjustmentLayerCommands } from "./filter/useStudioAdjustmentLayerCommands";
import { StudioColorProofProvider } from "./color/StudioColorProofContext";
import { applyStudioBundleSourcePatch, createStudio2dCanvasImage, studioBundleFrameBackgroundPatch } from "./workspace/studio-2d-source-size";
import { useStudioSmartShapeEditing } from "./useStudioSmartShapeEditing";
import { useStudioRecentColors } from "./workspace/useStudioRecentColors";
import { readStudioColorHistoryScope, studioRecentColorOwnerScope, subscribeStudioColorHistoryScope } from "./color/studio-color-history-scope";
import { useWatchRemoteCanvasBridge } from "./studio-cuttoon-editor/use-watch-remote-canvas-bridge";
import { copyStudioSmartShapeSnapshot } from "./workspace/smart-shape-copy";
/** Editor host extracted from the /studio page entry.
 * StudioPage.tsx stays the route-facing re-export so the lazy Studio chunk
 * still starts at that path; this file owns remaining editor session logic.
 */
import { Command } from "lucide-react";
import {
  Suspense, startTransition, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState,
  useSyncExternalStore, type ChangeEvent, type ReactNode, type SetStateAction,
} from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  loadStudioAiRecentPrompts,
  pushStudioAiRecentPrompt,
  STUDIO_AI_RECENT_PROMPTS_KEY,
  type StudioAiAssistToolId,
  type StudioAiRecentPromptsState,
} from "./ai/studio-ai-assist-ux";
import { createColorizeCandidateSession, isStudioAiColorizeCandidateSessionReusable, selectColorizeCandidate } from "./ai/studio-ai-colorize-candidates";
import { createContextNote } from "./ai/studio-ai-context-note";
import { loadContextNote } from "./ai/studio-ai-context-note-storage";
import type { StudioAiColorizeWiring } from "./ai/studio-ai-colorize-wiring";
import { removeReferenceAttachment, type StudioAiReferenceAttachment } from "./ai/studio-ai-reference-attachments";
import {
  createInteractionSfxPlayer,
  type StudioInteractionSfxPlayer,
} from "./workspace/interaction-sfx-play";
import {
  DEFAULT_STUDIO_AI_IMAGE_SIZE, generateBackgroundImage, generateScenarioScenes, studioPersonalImageRoutes,
  isStudioTextAiConfigured, saveStudioAiSettings, studioTextAiTransportForOperation, translateDialogueBatch,
  type StudioAiImageSize, type StudioAiSettings, type StudioTextAiProvenance, type StudioTextAiTransport,
} from "./ai/studio-ai-client-lazy";
import {
  captureStudioAiGeneratedAssetProvenance,
  finalizeStudioAiGeneratedAssetProvenance,
} from "./ai/studio-ai-generated-asset-model";
import { buildStudioAiAssetImageRequest } from "./ai/studio-ai-asset-image-request";
import { resolveStudioAiImageReferences } from "./ai/studio-ai-image-reference-resolution";
import { hydrateStudioAiImageReferenceDocument } from "./ai/studio-ai-image-reference-roles";
import { normalizeStudioAiProvenanceDocument } from "./ai/studio-ai-provenance";
import {
  parseStudioAiRequestedSize,
  recordPendingStudioAiOperation,
  recoverInterruptedStudioAiOperations,
  settleStudioAiOperation,
  studioFreeImageAiProviderContext,
  studioImageAiProviderContext,
  studioTextAiProviderContext,
  type SettleStudioAiOperationOptions,
  type StudioAiObservableResult,
  type StudioAiPendingOperationInput,
} from "./ai/studio-ai-provenance-recorder";
import {
  createStudioScenarioImageGenerationExecutors,
  getStudioServerAiStatus,
  resolveActiveServerAiProviderLabel,
} from "./ai/studio-ai-client-lazy";
import type { StudioAiComicComposerHandoff } from "./ai/studio-ai-comic-composer-handoff";
import type { StudioBg3dRecoveryAccessGate } from "./bg3d/studio-bg3d-recovery-access-lease";
import { isStudioBrushAliasId, isStudioBrushEraserAliasId } from "./brush/studio-brush-alias-profile";
import {
  normalizeStudioBrushDynamicsSettings,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioBrushDynamicsPresetId,
} from "./brush/studio-brush-dynamics";
import type {
  DeletedBrushRecord,
  StudioBrushStampTuning,
  StudioBrushSnapshot,
  StudioSavedBrush,
} from "./brush/studio-brush-library";
import { planStudioDrawModeChange, planStudioStrokeWidthChange } from "./brush/studio-brush-mode-width";
import { projectStudioBrushR8GrainRenderElements } from "./brush/studio-brush-r8-grain-hydrator";
import {
  materializeStudioBrushCatalogSelection,
  preloadStudioBrushCatalogSelection,
  studioCoreBrushCatalogSelection,
  type StudioBrushCatalogSelection,
} from "./brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot, studioBrushSlotSelectionSnapshot } from "./brush/studio-brush-selection-snapshot";
import { assignStudioBrushSlot, rememberStudioBrushSlot, studioBrushSlotAt, type StudioBrushSlot } from "./brush/studio-brush-slots";
import { createNativeBrushDocumentEditorPreparer } from "./brush/studio-native-brush-editor-bridge";
import { resolveStudioStampBrushStyle } from "./brush/studio-brush-stamp-engine";
import { studioBrushSymmetryTransforms } from "./brush/studio-brush-symmetry";
import { findStudioBrushManagerLauncher, findStudioBrushMenuLauncher } from "./brush/studio-brush-menu-launcher";
import { useStudioBrushQuickSlots } from "./brush/useStudioBrushQuickSlots";
import {
  isDirectLiveDraftEl,
  isDirectLiveStampDraftEl,
  resolveStudioDraftPreviewActiveLane,
  resolveStudioLiveInkStrokeStyle,
  studioLiveBrushEffectiveDiameter,
  studioLiveBrushPressure,
} from "./brush/studio-draw-rendering";
import { isStudioCanvasInteractionBlocked } from "./canvas/studio-canvas-cursor";
import { setStudioGuideColor, STUDIO_GUIDE_COLOR_DEFAULT } from "./canvas/studio-guide-color";
import { studioViewportCenterClientPoint } from "./canvas/studio-keyboard-zoom";
import { setStudioRectGridAxis, STUDIO_RECT_GRID_AXIS_EVENT, studioRectGridAxisForDocument, type StudioRectGridAxis } from "./canvas/studio-rect-grid-axis";
import { studioCreationLinkParams } from "./creator-studio-links";
import type { StudioAppSettings } from "./studio-app-settings";
import { bindStudioSavedBg3dInsertion } from "./studio-cuttoon-editor/studio-saved-bg3d-insertion";
import { createStudioAssetLibraryMutations } from "./studio-cuttoon-editor/studio-asset-library-mutations";
import {
  discardStudioRetainedStrokeRedo, prepareStudioPendingStrokeCommitPage,
  restoreStudioRetainedStrokeCommitBatch, resumeStudioRetainedStrokeHistory,
  undoStudioRetainedStrokeHistory,
} from "./workspace/retained-stroke-history";
import { StudioPendingCatalogInput, type StudioBrushSelectionLifecycle } from "./brush/studio-pending-catalog-input";
import { bindStudioBg3dRenderedImage, studioBg3dInsertLoader } from "./studio-cuttoon-editor/runtime/loadStudioBg3dInsertRuntime";
import {
  bindStudioAdvancedFillRun,
  bindStudioLassoFillRun,
} from "./studio-cuttoon-editor/studio-cuttoon-advanced-fill-run";
import type { StudioLassoFillDragSession } from "./selection/lasso-fill-gesture";
import { bindStudioCuttoonStagePointers } from "./studio-cuttoon-editor/studio-cuttoon-stage-pointers";
import { triggerStudioUiMicroFoleyIfLoaded } from "./studio-cuttoon-editor/studio-foley-tool-gesture";
import { bindStudioDrawLiveSurfaces } from "./studio-cuttoon-editor/studio-live-surface-start";
import { isLayerMetadataPatch } from "./studio-cuttoon-editor/studio-layer-metadata-patch";
import {
  commitStudioDeferredStrokeBatch, createStudioDeferredStrokeCommitEngine,
} from "./studio-cuttoon-editor/studio-deferred-stroke-commit";
import { useStudioPixelToolSessions } from "./studio-cuttoon-editor/studio-pixel-tool-sessions";
import { createStudioCrdtTransitionPublisher } from "./studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher";
import { useStudioCrdtRuntime } from "./studio-cuttoon-editor/runtime/useStudioCrdtRuntime";
import { useStudioRetainedStrokeRealtimeHistory } from "./studio-cuttoon-editor/runtime/useStudioRetainedStrokeRealtimeHistory";
import { useStudioHydrationRuntime } from "./studio-cuttoon-editor/runtime/useStudioHydrationRuntime";
import { useStudioLiveSessionRuntime } from "./studio-cuttoon-editor/runtime/useStudioLiveSessionRuntime";
import {
  useStudioRasterPublicationRuntime,
} from "./studio-cuttoon-editor/runtime/useStudioRasterPublicationRuntime";
import {
  useStudioTournamentPersistenceBoot,
} from "./studio-cuttoon-editor/runtime/useStudioTournamentPersistenceBoot";
import {
  useStudioDocumentAccessRuntime,
} from "./studio-cuttoon-editor/runtime/useStudioDocumentAccessRuntime";
import {
  useStudioCommentDocumentsRuntime,
} from "./studio-cuttoon-editor/runtime/useStudioCommentDocumentsRuntime";
import {
  useStudioDocumentSidecarsRuntime,
} from "./studio-cuttoon-editor/runtime/useStudioDocumentSidecarsRuntime";
import { useStudioDocumentMutationSetter } from "./studio-cuttoon-editor/runtime/useStudioDocumentMutationSetter";
import { useStudioMenuPopoverDismiss } from "./studio-cuttoon-editor/runtime/useStudioMenuPopoverDismiss";
import { useStudioHistoryDurability } from "./studio-cuttoon-editor/runtime/useStudioHistoryDurability";
import { useStudioHistoryRetention } from "./studio-cuttoon-editor/runtime/useStudioHistoryRetention";
import { useStudioRejectedStrokeRecords } from "./workspace/use-studio-reliability-status";
import { useStudioPageHistorySnapshots } from "./studio-cuttoon-editor/runtime/useStudioPageHistorySnapshots";
import { useStudioUnifiedHistoryJournal } from "./studio-cuttoon-editor/runtime/useStudioUnifiedHistoryJournal";
import { useStudioDocumentScopedInitialToolSync } from "./studio-cuttoon-editor/studio-document-tool-isolation";
import { useStudioPreferencesRuntime } from "./studio-cuttoon-editor/runtime/useStudioPreferencesRuntime";
import { useStudioEpisodeStage } from "./studio-cuttoon-editor/runtime/useStudioEpisodeStage";
import {
  useStudioVectorOperationRuntime,
} from "./studio-cuttoon-editor/runtime/useStudioVectorOperationRuntime";
import {
  useStudioSharedDocumentRevalidation,
} from "./studio-cuttoon-editor/runtime/useStudioSharedDocumentRevalidation";
import { useStudioBg3dRoutedEntry } from "./studio-cuttoon-editor/runtime/useStudioBg3dRoutedEntry";
 import { useStudioPageClipboard } from "./project/page-clipboard-controller";
import { useStudioPageViewControls } from "./canvas/studio-page-view-controller";
import { studioPageSequenceOpenByDefault, useStudioPageManagement } from "./page/studio-page-management-controller";
import { useStudioVectorNodeBubbleEdit } from "./vector/studio-node-bubble-edit-controller";
import { useStudioCropPanelSplitTools } from "./canvas/studio-crop-panel-split-controller";
import { useStudioCheckpoints } from "./checkpoint/studio-checkpoints-controller";
import { useStudioTemplateLayout } from "./template/studio-template-layout-controller";
import { useStudioSelectionTransform } from "./selection/studio-selection-transform-controller";
import { useStudioQuickComic } from "./quick-comic-stamps/studio-quick-comic-controller";
import { StudioCuttoonEditorView } from "./studio-cuttoon-editor/StudioCuttoonEditorView";
import { createStudioScopedHistory, routeStudioCompanionHistory } from "./team-collab/studio-scoped-history";
import { canStartStudioScopedDrawing, type StudioScopedCanvasBoundary } from "./team-collab/studio-scoped-drawing-boundary";
import { useStudioScopedDraftSaveState } from "./team-collab/studio-scoped-draft-save";
import { applyStudioBg3dInsertResult, applyStudioVrmInsertResult } from "./contracts/studio-3d-insert-controller";
import {
  planStudioActiveStrokeUnmountRecovery,
  runStudioDrawingUnmountLifecycle,
  studioActiveStrokeRecoveryFingerprint,
  type StudioActiveStrokePointerType,
} from "./workspace/active-stroke-lifecycle";
import { resolveStudioActiveToolCommandId } from "./studio-active-tool-command";
import { resolveStudioAdvancedFillEntry } from "./fill/advanced-fill-entry";
import {
  DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS,
  type StudioAdvancedFillSettings,
} from "./fill/advanced-fill-settings";
import type { StudioAdvancedFillTapGesture } from "./studio-advanced-fill-tap";
import type {
  ColorDropGestureView,
  ColorDropSession,
} from "./studio-colordrop-gesture";
import type { StudioAdvancedRuler } from "./workspace/advanced-ruler-document";
import type { StudioAdvancedRulerSnapState } from "./workspace/advanced-ruler-snap";
import {
  hasTrack,
  normalizeAnimationTimelineDoc,
} from "./timeline/anim-tracks";
import {
  normalizeStudioAssetFavoriteState,
  type StudioAssetFavoriteId,
  type StudioAssetFavoriteState,
} from "./assets/asset-favorites";
import { studioTransferCanInsert, studioTransferHasFiles } from "./assets/asset-transfer";
import { clearStudioDropIndicator, handleStudioCanvasDragLeave, handleStudioCanvasDragOver } from "./canvas/studio-canvas-drop-feedback";
import type { StudioCanvasDropImportPlan } from "./canvas/studio-canvas-drop-import";
import {
  EFFECT_EMOJIS,
  filterAssetsByLabel,
  type BubbleVariant,
  type TemplateSpec,
} from "./studio-assets";
import {
  LEGACY_STUDIO_AUTOSAVE_KEY,
  studioLifecycleAutosaveSidecarKey,
  type StudioAutosavePayload,
  type StudioPendingStrokeDurabilityReason,
} from "./studio-autosave";
import { createStudioAutosaveBusyRetry } from "./storage/autosave-busy-retry";
import { studioAutosaveLeadershipAllowsLocalEdit } from "./storage/autosave-document-leader";
import { studioAutosaveDocumentBusy } from "./storage/autosave-opfs-error";
import { createStudioSaveSyncSignalStore } from "./workspace/save-sync-signals";
import { useStudioSaveSyncSignalWiring } from "./studio-cuttoon-editor/runtime/useStudioSaveSyncSignalWiring";
import { StudioFormalSaveDialogMount as StudioFormalSaveDialog } from "./save-first/StudioFormalSaveDialogMount";
import { studioReviewCaptureSaveNavigation } from "./review/capture/studio-review-capture-navigation";
import { useStudioReviewCaptureHost } from "./review/capture/useStudioReviewCaptureHost";
import { useStudioCommentEditorFocus } from "./review/handoff/use-studio-comment-editor-focus";
import { isStudioCommentAnchorValidInPages } from "./studio-cuttoon-editor/studio-comment-anchor-validity";
import { resolveStudioEditorExplicitSaveAction } from "./save-first/studio-editor-save-policy";
import type { StudioProjectPackageSaveTarget } from "./save-first/studio-project-package";
import { studioSaveProfileForProject } from "./save-first/studio-save-profile";
import { readStudioBg3dHistoryTarget, resolveStudioBg3dHistoryTarget, studioBg3dLayerEditSource } from "./studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import { BRAND_KIT_LOGO_MASTER_ID, placeBrandKitLogo, type BrandKit } from "./workspace/brand-kit";
import {
  BRUSH_PRESETS,
  resolveStudioBrushPresetDrawMode,
  resolveStudioBrushPresetOperation,
  type BrushPreset,
  type StudioToolOperation,
} from "./brush/brush";
import {
  bubbleShapePointHandles,
  computeBubbleShapeGeometry,
  hasCustomBubbleShape,
} from "./lettering/studio-bubble-custom-shape";
import { studioBubbleSpawnSize } from "./lettering/studio-bubble-spawn-size";
import {
  installStudioCanvasSpacePanInput,
  installStudioCanvasTouchInput,
  installStudioCanvasWheelInput,
} from "./canvas/studio-canvas-viewport-input";
import { recordStudioHotPathRender } from "./canvas/studio-canvas-shared-runtime";
import { resolveStudioCanvasPresetSize } from "./canvas/studio-canvas-size";
import { applyStudioPageCanvasSize, studioPageCanvasWidth, studioPageCanvasSizeError, type StudioPageCanvasSize } from "./canvas/studio-page-canvas-size";
import { studioPostCorrectionRunsDuringPointerContact, type StudioCausalPostCorrectionState } from "./workspace/causal-post-correction";
import {
  normalizeStudioCharacterBible,
  type StudioCharacterBible,
} from "./studio-character-bible";
import { svgToDataUrl } from "./contracts/character-model";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./workspace/chrome-ui";
import { deleteSavedClipInMemory, prepareStudioSavedClipElements, upsertSavedClipInMemory, type StudioClip } from "./workspace/clips";
import {
  COLOR_RANGE_FUZZINESS_DEFAULT,
  type ColorRangeSample,
} from "./studio-color-range";
import { clampWheelCenter } from "./color/color-wheel";
import {
  createStudioCommentThreadSessionState,
  projectStudioCommentThreadSession,
  reduceStudioCommentThreadSession,
  selectStudioCommentThreadSessionSourceThreads,
  type StudioCommentThreadSessionCloseReason,
} from "./review/comment-thread-session";
import {
  addStudioCommentThread,
  createEmptyStudioCommentsDocument,
  createStudioCommentMessageId,
  normalizeStudioCommentsDocument,
  STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH,
  studioCommentMutationReceiptOwnsDraft,
  type StudioCommentActor,
  type StudioCommentAnchor,
  type StudioCommentThread,
  type StudioCommentsDocument,
} from "./review/comments";
import {
  transitionStudioCommittedInkHandoffHead,
  type StudioCommittedInkAuthorityEvidence,
  type StudioCommittedInkSurfaceCounts,
  type StudioCommittedInkSurfaceHandoff,
  type StudioCommittedInkVisibleDrawReceipt,
} from "./workspace/committed-ink-handoff-coordinator";
import type { StudioCommittedInkRetainedRetryState } from "./workspace/committed-ink-release-retry";
import {
  appendStudioCommittedInkHandoff,
} from "./render/skia-committed-ink-bridge";
import { useStudioSkiaCommittedInkHostRuntime } from "./render/use-studio-skia-committed-ink-host-runtime";
import { createStudioCommunityAssetCredit } from "./workspace/community-asset-license";
import { type StudioContinuityIssue } from "./project/continuity";
import {
  commitPendingStrokeBatchForAdmission,
} from "./live/studio-live-ink-lane-admission";
import { useStudioCollaborationWiring } from "./live/studio-collaboration-wiring";
import { studioDrawElementToCrdtStroke } from "./live/studio-crdt-draw-bridge";
import { StudioCrdtLiveStrokePublisher } from "./live/studio-crdt-live-stroke-publisher";
import { readStudioCreatorWorkProject } from "./studio-creator-work-project";
import { initialCropRect } from "./selection/crop";
import { confirmStudioDestructiveAction } from "./workspace/destructive-action-preview";
import {
  settleStudioDestructiveCommit,
  studioClearLivingInkRequest,
} from "./workspace/destructive-command-catalog";
import {
  applyDialogueTextEdit,
  applyReplacePlanToPages,
  type DialogueReplacePlan,
} from "./lettering/studio-dialogue-batch";
import { formatDialogueSuggestionLine, type DialogueSuggestionCandidate } from "./lettering/studio-dialogue-suggest";
import {
  switchDialogueLocale,
  DIALOGUE_LOCALE_PRESETS,
  SOURCE_LOCALE,
  type DialogueTranslationCardContextMap,
} from "./lettering/studio-dialogue-translate";
import { studioAiSuperSuiteModalLoader } from "./ai/studio-ai-super-suite-loader";
import { runStudioApplyOneLineDirectorBundle } from "./cuttoon-edit/studio-host-director-bundle-helpers";
import { StudioWebtoonAssistantModal } from "./assistant/StudioWebtoonAssistantModal";
import { buildStudioWebtoonAssistantDocumentAnalysis } from "./assistant/studio-webtoon-assistant-document";
import {
  loadStudioPsdExportModule,
  loadStudioWillExportModule,
} from "./export/studio-document-export-loaders";
import { createLazyStudioInterchangeImportOrchestration } from "./runtime-leaves/studio-interchange-import-cancel";
import {
  DODGE_BURN_EXPOSURE_DEFAULT,
  DODGE_BURN_HARDNESS_DEFAULT,
  DODGE_BURN_RADIUS_DEFAULT,
  type DodgeBurnMode,
  type DodgeBurnRange,
  type DodgeBurnSpongeMode,
} from "./workspace/dodge-burn";
import { StudioDraftPreviewStore } from "./workspace/draft-preview-store";
import { createStudioAutoActionsController } from "./workspace/auto-actions-controller";
import {
  describeStudioCollaborationLock,
  labelStudioCollaborationRole,
} from "./live/collaboration-lock-copy";
import { createStudioDrawingAssistHandlers } from "./drawing/drawing-assist-handlers";
import { executeStudioCompanionToolCommand } from "./workspace/companion-tool-command-executor";
import { setStudioStrokeFocusActivity } from "./studio-stroke-focus-activity";
import { useStudioEditorHardwareCommandBridge } from "./hardware-command-bus/studio-editor-hardware-bridge";
import {
  markAllStudioTeamCommentThreadsRead,
  markStudioTeamCommentThreadRead,
  type StudioTeamCommentReadMarkingDeps,
} from "./workspace/team-comment-read-marking";
import {
  normalizeStudioDrawingAssistDocument,
  resolveStudioDrawingAssistPreviewDocument,
  type StudioDrawingAssistDocument,
} from "./brush/studio-drawing-assist-document";
import {
  createStudioDrawingPointerTransportController,
  requireStudioDrawingPointerTransport,
} from "./brush/studio-drawing-pointer-transport";
import { createStudioDrawingShortcutNoticeStore } from "./brush/studio-drawing-shortcut-notice-store";
import { isStudioPasteScopeCurrent, resolveStudioEditAvailability } from "./studio-edit-controls";
import {
  isStudioCuttoonSourceFormat,
  isStudioEditorAsyncScopeCurrent,
  type StudioEditorMutationTicket,
} from "./workspace/editor-scope";
import { containingPanel, elBounds } from "./workspace/element-geometry";
import { elementLabel } from "./workspace/element-label";
import type { ExportFormat } from "./export/studio-export";
import {
  collectStudioPublishPreflightProvenance,
} from "./runtime-leaves/studio-publish-preflight-input";
import { useStudioCanvasEyedropper } from "./drawing/useStudioCanvasEyedropper";
import { StudioCanvasEyedropperProvider } from "./drawing/StudioCanvasEyedropperProvider";
import { collectOverlappingStudioFillReferenceLayers, type StudioFillReferenceLayer } from "./fill/fill-reference";
import { canFilterMask, type FilterMaskPaintMode } from "./filter/studio-filter-mask";
import { useStudioRetouchMaskTools } from "./filter/studio-retouch-mask-tools-controller";
import {
  applyStudioInlineFilterMaskMutation,
  projectStudioFilterMaskSurfacesForRender,
  type StudioInlineFilterMaskMutationPatch,
} from "./filter/studio-filter-mask-surface-projection";
import type { FixedRateStrokeFilterState } from "./workspace/fixed-rate-stroke-filter";
import {
  type FixedRateStrokeFrameClockState,
  type FixedRateStrokeFramePump,
  type FixedRateStrokeSampleClockState,
} from "./workspace/fixed-rate-stroke-frame-pump";
import { DEFAULT_ONION_SKIN, type OnionSkinSettings } from "./timeline/frame-animation";
import { type SharedGutterSegment } from "./studio-frame-folder";
import {
  expandSelectionIdsToGroupUnits,
  selectionShapeForIds,
  type GroupSelectionState,
} from "./workspace/group-selection";
import type { StudioGroupUniformResizeBounds } from "./studio-group-uniform-resize";
import { planStudioSelectionTransformCommit } from "./selection/selection-transform-commit";
import { planHealCloneDabs } from "./workspace/heal-clone";
import {
  createStudioHistoryJournal,
  readStudioHistoryJournalRedoEntry,
  readStudioHistoryJournalUndoEntry,
  stepStudioHistoryJournal,
  studioHistoryJournalSidecarLabel,
} from "./studio-history-journal";
import { initialGpuLiveSourceJournalMatchesPlan } from "./canvas/studio-hokusai-gpu-plan-matchers";
import { StudioHokusaiLiveBrushProvider } from "./render/studio-hokusai-live-brush-runtime";
import { StudioHokusaiLiveOverlayRenderer } from "./render/studio-hokusai-live-brush-overlay";
import { useStudioHybridDccPersistence } from "./contracts/studio-hybrid-dcc-persistence";
import { uid } from "./workspace/studio-id";
import { bindSourceInsertion } from "./asset-workspace/studio-source-insertion";
import { createStudioTextAt, type StudioLetteringEditTarget } from "./lettering/studio-pending-text-insert";
import { canStoreStudioLocalVrmCut } from "./studio-cuttoon-editor/runtime/studio-local-vrm-cut-scope";
import {
  STUDIO_GPU_LIVE_INK_PROVIDER_LABEL,
  studioRejectedLiveSurfaceMessage,
  useStudioRejectedStrokeRecoveryHost,
} from "./workspace/rejected-stroke-recovery-host";
import { useStudioCharacterEditingSession } from "./studio-cuttoon-editor/runtime/useStudioCharacterEditingSession";
import { useStudio3dToolMutationTickets, useStudioCharacterLtInsert } from "./studio-cuttoon-editor/runtime/useStudio3dToolMutationTickets";
import {
  cascadeCanvasPlacementAnchor,
  createCanvasImageElement,
  type CanvasImagePlacement,
} from "./studio-image-placement";
import { type StudioInkMeshLivePreviewModule, type StudioInkMeshLivePreviewRuntime } from "./brush/studio-ink-mesh-live-preview-loader";
import {
  consumeStudioInsertDropTransfer,
  resolveStudioInsertTarget,
  STUDIO_ASSET_DRAG_MIME,
  STUDIO_INSERT_DRAG_MIME,
} from "./workspace/insert-drag-core";
import type { StudioRememberedPrimaryTool } from "./workspace/initial-primary-tool";
import { requestStudioInspectorFocus } from "./studio-inspector-focus";
import {
  navigateStudioInspector,
  type StudioInspectorLayout,
  type StudioInspectorRoute,
} from "./studio-inspector-layout";
import { openStudioInspectorRouteSurface } from "./inspector/studio-inspector-route-open";
import { resolveStudioInteractiveThreeDSurfaceAdmission } from "./workspace/interactive-3d-surface";
import { clampIsometricCellSize, setStudioGuideLattice, STUDIO_GUIDE_LATTICE_EVENT, studioGuideLatticeForDocument, type IsometricAxisRay, type StudioGuideLattice } from "./studio-isometric-grid";
import type { ImageFilterFields } from "./render/studio-konva-filter-fields";
import { studioKonvaRuntime as KonvaRuntime } from "./render/studio-konva-runtime";
import {
  createStudioLayerLiftSessionLazy,
  resolveStudioLayerLiftDisabledReason,
} from "./layer/studio-layer-lift-session-lazy";
import {
  bakeLayerMaskStroke,
  canLayerMask,
  createLayerMaskCanvas,
  type LayerMaskPaintMode,
} from "./layer/studio-layer-mask";
import { normalizeStudioLayerColor, normalizeStudioLayerRole, type StudioLayerNavigatorItem } from "./layer/studio-layer-navigator";
import { createStudioLayerOperations } from "./layer/studio-layer-operations";
import { EMPTY_STUDIO_LAYER_SOLO_STATE } from "./layer/studio-layer-solo";
import {
  isEffectivelyHidden,
  isEffectivelyLocked,
} from "./layer/layers";
import {
  acquireProductStudioUiPreferencesRepository,
  createStudioPixelEditCanvas,
  encodeStudioPixelEditResultPng,
  loadStudioCanvasImageFile,
  loadStudioPixelEditImage,
  studioHokusaiColor,
  studioHokusaiProductLivePreset,
  studioHokusaiStrokeSeed,
  studioLivingInkLinearColor,
  studioLivingInkSupportsElement,
  yieldStudioPixelEditMainThread,
} from "./studio-legacy-editor-runtime-helpers";
import {
  studioLinked3dPassDestructiveEditReason,
  studioLinked3dPassSourceReplacementReason,
} from "./workspace/linked-3d-raster-edit-policy";
import type { StudioLiquifyMode } from "./filter/liquify-contract";
import { type StudioLiquifyPointerSession } from "./filter/liquify-pointer";
import {
  StudioLiveDynamicBrushOverlayRenderer,
  studioLiveDynamicBrushOverlaySupportsElement,
} from "./live/studio-live-dynamic-brush-overlay";
import {
  StudioLiveRetainedMediaOverlayRenderer,
  studioLiveRetainedMediaOverlaySupportsElement,
} from "./live/studio-live-retained-media-overlay";
import * as studioOfflineHost from "./offline/branch-merge/studio-offline-host-integration";
import { StudioLiveGesturePreviewPublisher } from "./live/studio-live-gesture-preview-publisher";
import { decideStudioLiveInkBackend } from "./live/studio-live-ink-backend";
import {
  StudioLiveInkOverlayRenderer,
  StudioLiveInkPredictionRenderer,
  studioLiveInkFastOverlaySupportsStyle,
  type StudioLiveInkStrokeStyle,
} from "./live/studio-live-ink-overlay";
import { StudioLiveStampOverlayRenderer } from "./live/studio-live-stamp-overlay";
import {
  StudioLiveWetInkOverlayRenderer,
  studioLiveWetInkOverlaySupportsElement,
} from "./live/studio-live-wet-ink-overlay";
import {
  STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED,
  studioLivingInkExplicitBrushKey,
  studioLivingInkSupportsExplicitBrush,
} from "./brush/living-ink-brush-admission";
import {
  createStudioLivingInkCanonicalTransaction,
  studioLivingInkReceiptReplayToken,
  type StudioLivingInkCanonicalResult,
} from "./brush/living-ink-document";
import {
  DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS,
  type StudioLivingInkMaterialControls,
} from "./runtime-leaves/studio-living-ink-gpu-constants";
import {
  createDefaultLivingInkInputRoutingState,
  resolveLivingInkStrokeRoute,
  withPencilSeen,
  type StudioLivingInkInputRoutingState,
} from "./brush/living-ink-input-routing";
import { type StudioLivingInkOverlayPresentationReceipt } from "./brush/living-ink-overlay";
import {
  studioLivingInkEffectiveScope,
  studioLivingInkProductAdmissionBlocked,
  type StudioLivingInkAcceptedAuthority,
} from "./brush/living-ink-product-admission";
import {
  StudioLivingInkStudioCoordinator,
  type StudioLivingInkStrokeMode,
  type StudioLivingInkStudioState,
} from "./brush/living-ink-studio-coordinator";
import {
  createStudioMacroSession,
  recordStudioMacroCommand,
  removeStudioMacroCommand,
  startStudioMacroRecording,
  type StudioMacroSession,
} from "./studio-macro-recorder";
import {
  computeMagicResize,
  MAGIC_RESIZE_DEFAULT_STRATEGY,
  type MagicResizePreset,
  type MagicResizeStrategy,
} from "./workspace/magic-resize";
import { studioWebtoonCanvasMagicResizePresetForId } from "./studio-webtoon-canvas-presets";
import {
  flipNormalizedPoint,
  MAGIC_WAND_TOLERANCE_DEFAULT,
} from "./studio-magic-wand";
import {
  QUICK_SELECTION_TOLERANCE_DEFAULT,
} from "./studio-quick-selection";
import { bindStudioMainMenuEditorActions } from "./studio-main-menu-editor-bindings";
import { buildStudioMainMenuGroups } from "./studio-main-menu-groups";
import { studioBrushLabHref } from "./studio-main-menu-items-brush";
import { StudioFilterDialogIntentContext } from "./filter/filter-dialog-intent";
import { bindStudioMainMenuSurfaceActions, type StudioMainMenuSurfaceHandlerBundle } from "./studio-main-menu-surface-bindings";
import {
  normalizeDocumentMaster,
  withMasterElements,
  type DocumentMaster,
} from "./workspace/master-page";
import {
  EMPTY_STUDIO_MENU_SESSION,
  reduceStudioAppMenuOpenUpdate,
  reduceStudioMenuSession,
  resolveStudioToolbarGroup,
  type StudioMenuSessionState,
  type StudioWorkspaceLayoutSource,
} from "./studio-menu-session-model";
import { STUDIO_MOBILE_EDITING_DOCK_UI } from "./hardware/mobile-dock-presets-config";
import { useStudioMobileHistoryTouchGestures, type StudioMobileHistoryGestureActions } from "./hardware/mobile-history-touch-gesture-host";
import {
  saveStudioMobileImmersivePreference,
  shouldStartStudioMobileImmersive,
  studioMobileImmersiveSessionStorage,
} from "./studio-mobile-immersive";
import {
  beginStudioMarketplaceDeepLinkOperation,
  consumeStudioMarketplaceInstallLocation,
  createStudioMarketplaceDeepLinkLifecycleState,
  executeStudioMarketplaceDeepLinkOperation,
  isStudioMarketplaceDeepLinkOperationCurrent,
  releaseStudioMarketplaceDeepLinkLifecycleSoon,
  retainStudioMarketplaceDeepLinkLifecycle,
} from "./assets/marketplace-deep-link";
import type { StudioCreatorPackDefinition } from "./workspace/creator-pack-catalog";
import {
  decimateStrokeHandles,
  isNodeEditableKind,
  NODE_EDIT_DEFAULT_MAX_HANDLES,
  NODE_EDIT_DEFAULT_MIN_SPACING_PX,
  type NodeEditHandle,
} from "./workspace/node-edit";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { parseStudioObjectInsertDragPayload, resolveStudioObjectInsertOpenSeed, STUDIO_OBJECT_INSERT_DRAG_MIME } from "./studio-object-insert-drag";
import {
  clearStudioAutosaveDurableAuthority,
  clearStudioAutosaveRecord,
  persistStudioAutosaveDeletion,
  downloadStudioAutosaveBackup,
  guardStudioDocumentReplacement,
  requestStudioAutosaveClear,
  readStudioCompatibilityRecovery,
  restoreStudioAutosaveRecovery,
} from "./project/page-autosave-runtime";
import {
  buildStudioCommentThreadPopoverScreenProjection,
  buildStudioCommentViewDocument,
  buildStudioLegacyCommentThreadIdSet,
  buildStudioPointCommentScreenProjection,
  createStudioCommentPinReanchor,
  createStudioTeamCommentLiveRefreshRuntime,
} from "./project/page-comments-runtime";
import {
  BRUSH_DELETE_UNDO_MS,
  filterSfxPresets,
  hasStudioBg3dServerPersistedTarget,
  isStudioBg3dRecoveryScopeLocallyCurrent,
  studioBg3dRecoveryMemoryIdentity,
  studioPatchValuesEqual,
} from "./project/page-editor-runtime-contracts";
import {
  loadStudioBrushLibrarySqliteRepository,
  loadStudioLiquifyBrowserRuntime,
  loadStudioLiquifySessionCommitRuntime,
  loadStudioPixelEditBrushRuntime,
  readAllProductBrushes,
  type ProductBrushLibraryRepository,
} from "./project/page-editor-runtime-loaders";
import {
  EMPTY_STUDIO_GPU_STROKES,
  STUDIO_GPU_LIVE_OPERATION_ORDER_PREFIX,
  STUDIO_GPU_LIVE_SOURCE_JOURNAL_STYLE_KEY,
  type StudioHokusaiLiveOverlaySurfaceState,
  type StudioHokusaiPinnedLiveStroke,
  type StudioLiveStrokeBackendAuditSession,
  type StudioLivingInkCanonicalHandoff,
  type StudioLivingInkOverlaySurfaceState,
  type StudioLivingInkPinnedStroke,
  type StudioQuickAccessIntegrationModule,
} from "./project/page-editor-types";
import {
  EMPTY_EFFECT_EMOJIS,
  EMPTY_FX_LINE_PRESETS,
  EMPTY_LAYER_GROUPS,
  EMPTY_NODE_EDIT_HANDLES,
  EMPTY_STUDIO_OPTIONAL_ASSETS,
  EMPTY_STUDIO_SCENE_TEMPLATE_PACKS,
  EMPTY_STUDIO_SFX_PACKS,
  FX_LINE_PRESETS,
  type PendingBrushDelete,
  type PendingStudioWorkspaceSync,
} from "./project/page-editor-ui-contracts";
import {
  isDefaultPageGrade,
  normalizePageGrade,
  pageGradeToCssFilter,
  type PageGrade,
} from "./project/page-grade";
import {
  loadStudioCaptureReadinessRuntime,
  loadStudioComipoShipped,
  loadStudioTeamCommentClient,
  loadStudioWebtoonGuides,
  preloadStudioCommentsPanelSession,
  preloadStudioCommentThreadPopover,
  preloadStudioCaptureReadinessRuntime,
  preloadStudioFilterDialog,
  preloadStudioPointCommentComposer,
  preloadStudioReferencePanel,
  preloadStudioSavePayloadRuntime,
  preloadStudioTextEditOverlay,
  type StudioWebtoonGuidesModule,
} from "./studio-page-lazy-ui";
import { pageDisplayName } from "./studio-page-meta";
import { isPageReviewLocked, patchPageReviewState, type PageReviewState } from "./studio-page-review";
import { runStudioPageSavePipeline } from "./studio-page-save-pipeline";
import { clearStudioWorkMetadataValidationError } from "./project/work-metadata";
import {
  closedStudioLayerLiftUiState,
  type StudioLayerLiftUiState,
  isStudioAiReferenceCompatibleAsset,
  publishPackageCreditsFromPack,
  publishPackageSettingsFromPack,
  studioLinked3dCloudSaveRecoveryNotice,
  STUDIO_LAYER_LIFT_DEFAULT_REVIEW_OPTIONS,
  STUDIO_POINTER_PREDICTION_ENABLED,
  STUDIO_VISIBLE_LIVE_INK_PREFERENCE,
  STUDIO_VISIBLE_LIVE_INK_SELECTION_ENABLED,
  STUDIO_GPU_TERMINAL_RECEIPT_TIMEOUT_MS,
} from "./project/page-shell-runtime";
import { useStudioAdvancedFill } from "./project/page-advanced-fill";
import { useStudioCompanionRuntime } from "./studio-page-companion-runtime";
import { useStudioMenuAssetLoader } from "./project/page-menu-asset-loaders";
import { buildStudioShortcutHandler } from "./studio-page-shortcut-dispatcher";
import { createStudioPageVectorOps } from "./studio-page-vector-ops";
import {
  persistStudioPrimaryTool,
  useStudioInitialPrimaryTool,
  useStudioPageWorkspacePersistence,
  useStudioUiBooleanPreferenceHydration,
  useStudioWorkspacePanelOpenOverrides,
} from "./project/page-workspace-persistence";
import { studioExactResumeRequested, studioExactResumeSourceReady, studioExactResumeSummary } from "./workspace/exact-resume-context";
import { useStudioExactResumeContext } from "./workspace/useStudioExactResumeContext";
import { useStudioPerSurfaceSelectionContinuity } from "./studio-cuttoon-editor/useStudioPerSurfaceSelectionContinuity";
import {
  normalizeStudioPaperSurfaceSettings,
  setStudioDocumentPaperSurface,
} from "./brush/studio-paper-granulation-runtime";
import { studioPaperVectorDocumentIneligibilityReason } from "./brush/studio-paper-vector-document-adapter";
import {
  appendStudioPagesHistorySnapshot,
  createStudioLifecycleEmergencyAutosave,
} from "./workspace/pending-stroke-durability";
import type { PerspectiveRay, VanishingPoint } from "./studio-perspective-guide";
import type { StudioPerspectiveGuideState } from "./drawing/StudioRulersPanel";
import {
  buildPerspectiveGridSegments,
  perspectiveVanishingPoints,
} from "./drawing/studio-perspective-guide";
import type { PerspectivePenSnapSession } from "./drawing/studio-perspective-pen-snap";
import {
  admitStudioPixelArtStrokeColor,
  createStudioPixelArtMode,
  type StudioPixelArtModeState,
} from "./workspace/pixel-art-mode";
import { isStudioPixelPencilRenderMode } from "./workspace/pixel-pencil";
import {
  createPixelSelectionHistory,
  type PixelSelectionHistoryOperation,
} from "./workspace/pixel-selection-session-history";
import { canUseStudioPointerPredictionForSession } from "./canvas/studio-pointer-prediction-capability";
import { type StudioPredictedInkTailState } from "./workspace/predicted-ink-tail";
import { useStudioDocumentFontLoading } from "./studio-cuttoon-editor/runtime/useStudioDocumentFontLoading";
import { executeStudioPrimaryCanvasToolTransition } from "./workspace/primary-canvas-tool-transition";
import {
  applyBrushPresetWithLocks,
  rememberRecentBrushId,
  rememberStudioBrushLibraryView,
} from "./workspace/draw-prefs";
import { resetStudioAiProvenanceForRemix, type StudioProjectFile } from "./project/project-file";
import {
  buildStudioProjectFileSnapshot,
  resolveStudioDurableProjectPages,
  studioProjectSnapshotHasMeaningfulContent,
  type StudioProjectSnapshot,
} from "./studio-project-snapshot";
import {
  createEmptyStudioPublicationAnalyticsSnapshot,
  normalizeStudioPublicationAnalyticsDeferred,
} from "./workspace/publication-analytics-loader";
import { normalizeStudioPublishCompliance, validateStudioPublishCompliance } from "./publishing/publish-compliance";
import { DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS, normalizeStudioPublishPackageSettings, type StudioPublishPackageSettings } from "./publishing/release-package/settings";
import type { StudioPublishPackagePlan } from "./studio-publish-package";
import { normalizeStudioPublishPackSettings, validateStudioPublishPreflight } from "./studio-publish-preflight";
import type { StudioQuickActionId, StudioQuickActionsPreferences } from "./studio-quick-actions";
import {
  anchorQuickShapePointsForLiveDrag,
  classifyQuickShape,
  regularizeQuickShapePoints,
  trimQuickShapeDwellTail,
  QUICKSHAPE_LOCK_HOLD_MS,
  type QuickShapeKind,
} from "./workspace/quickshape";
import { resolveStudioSmartShapeBrushEffectAvailability } from "./workspace/smart-shape-brush-effect";
import {
  filterStudioRasterAssets,
  STUDIO_RASTER_ASSETS,
  type StudioRasterAsset,
} from "./render/studio-raster-assets";
import { buildStudioRasterAssetElements } from "./render/studio-raster-asset-elements";
import { verifyStudioRasterAssetBlob } from "./render/studio-raster-asset-integrity";
import {
  createStudioRasterHandoffBaseKey,
  studioRasterAuthorizedOperationIds,
  type StudioRasterHandoffCandidate,
} from "./render/studio-raster-handoff-authority";
import { expectStudioRasterImagePresentation } from "./render/studio-raster-image-presentation";
import { STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED } from "./render/studio-raster-publication-feature";
import {
  resolveStudioRasterHandoffProjection,
} from "./render/studio-raster-publication-projection";
import { thinStudioRasterRetouchPointsForApply } from "./render/studio-raster-retouch-stroke-sampling";
import { resolveStudioRasterToolResumePlan } from "./render/studio-raster-tool-resume-plan";
import { studioRasterVisibleDocumentRectFromViewport } from "./render/studio-raster-visible-rect";
import { type StudioRawPenInkPreviewEligibility, type StudioRawPenInkPreviewState } from "./workspace/raw-pen-ink-preview";
import { useStudioCanvasOnlyViewport } from "./studio-cuttoon-editor/runtime/useStudioCanvasOnlyViewport";
import { useStudioDrawingPracticeRuntime } from "./drawing/use-studio-drawing-practice-runtime";
import {
  createDefaultStudioReferenceBoardDocument,
  normalizeStudioReferenceBoardDocument,
} from "./studio-reference-board";
import {
  createEmptyStudioReleaseScheduleSnapshot,
  loadStudioReleaseScheduleRuntime,
  normalizeStudioReleaseScheduleDeferred,
} from "./workspace/release-schedule-loader";
import { studioSafeModeQuality } from "./studio-reliability-status-store";
import { announceStudioGpuDeviceLoss } from "./workspace/safe-mode-runtime";
import {
  type StudioPendingRasterRetouchGesture,
  type StudioRasterRetouchGestureTool,
  type StudioRasterRetouchNormalizedPoint,
} from "./workspace/retouch-raster-gesture";
import { useStudioDocumentLayout } from "./studio-router/studio-document-layout-context";
import { resolveStudioDccRouteAccess, useStudioDccWorkbenchNavigation } from "./studio-router/studio-dcc-workbench-navigation";
import { StudioDccWorkbenchRoute } from "./studio-router/StudioDccWorkbenchRoute";
import type { ScenarioPreviewItem } from "./workspace/scenario-layout";
import {
  STUDIO_SCROLL_VIEWPORT_ORIGIN,
  createStudioScrollViewportStore,
  type StudioScrollViewport,
  type StudioScrollViewportStore,
} from "./workspace/scroll-viewport-store";
import {
  applySelectionAdjustToCanvas, applySelectionContentTransformToCanvas, beginPolyLassoSession, beginSelectionDrag,
  buildSelectionMaskPlan, canvasPointToNormalized, commitSelectionDrag, emptyPixelSelection, extractSelectionToCanvas,
  isSelectionAdjustNoop, isSelectionContentTransformNoop, isSelectionUsable, normalizedPointToCanvas, planSelectionAdjust,
  rasterizeSelectionMask, selectAllPixels, selectionCombineModeForOperation, selectionOperationBase, selectionBoundsNorm,
  SELECTION_BRUSH_RADIUS_DEFAULT, toggleSelectionInvert, transformSelectionMarquee, updateSelectionDrag, type PixelSelection,
  type PixelSelectionAutoTargetResolution, type PolyLassoSession, type SelectionAdjustPlan, type SelectionContentTransform,
  type SelectionDragState, type SelectionFrame, type SelectionOperationMode, type SelectionToolKind, type SelPoint,
} from "./studio-selection-tools";
import {
  applySelectionFrameScaleToCanvas,
  scaleSelectionAlongFrame,
} from "./selection/studio-selection-frame-scale";
import { studioMagneticLassoFieldKey, type StudioMagneticLassoFieldState } from "./workspace/magnetic-lasso-authority";
import type {
  StudioServerAiProviderPreference,
  StudioServerAiStatus,
} from "./workspace/server-ai-client";
import {
  resolveStudioShared3dStageBundleIdForElement,
  type StudioShared3dStageDccSource,
} from "./workspace/shared-3d-stage-document";
import { verifyStudioSharedAssetContent } from "./workspace/shared-asset-content";
import { DEFAULT_STUDIO_SILK_GENERATIVE_SPEC, type StudioSilkGenerativeSpec } from "./workspace/silk-generative";
import { sameCategoryItems } from "./ai/similar-style";
import {
  EMPTY_FREEHAND_OBJECT_SNAP_LATCH,
  EMPTY_SMART_GUIDE_OVERLAY,
  smartGuideOverlaysEqual,
  type FreehandObjectSnapLatch,
  type SmartGuideOverlay,
} from "./workspace/smart-guides";
import { SMUDGE_RADIUS_DEFAULT, SMUDGE_STRENGTH_DEFAULT } from "./workspace/smudge";
import { useStudioGapRepairPen } from "./selection/use-studio-gap-repair-pen";
import { useStudioStableHandlers } from "./workspace/stable-handlers";
import {
  useStudioZoomGestureEngine,
  type StudioZoomGestureState,
  type StudioZoomGestureStep,
} from "./canvas/studio-zoom-gesture-engine";
import { readStudioStageInDocumentView } from "./canvas/studio-stage-document-view";
import {
  acquireStudioStagePointerFrameMapperCache,
  type StudioStagePointerFrameMapperCache,
} from "./canvas/studio-stage-pointer-coordinate";
import { createStudioStickyNoteElement } from "./workspace/sticky-note";
import {
  noteStudioSaveSucceeded,
  reportStudioAutosaveFailure,
  reportStudioSaveAuthorityDegraded,
} from "./runtime-leaves/studio-storage-recovery-runtime-lazy";
import type { StudioStrokeObjectSnapCache } from "./brush/studio-stroke-object-snap-cache";
import { StudioStrokePostprocessWorkerClient } from "./brush/studio-stroke-postprocess-worker-client";
import { DEFAULT_SHAPE_PARAMS } from "./brush/studio-stroke-shapes";
import type {
  StudioPointerVelocityState,
  StudioStabilizerMode,
  StudioStrokeStabilizerBridge,
  StudioStrokeStabilizerState,
} from "./brush/studio-stroke-stabilizer";
import {
  claimStudioStrokeSurfaceLifecycle,
  resolveStudioStrokeSurfaceRoute,
  type StudioStrokeSurfaceRoute,
} from "./brush/studio-stroke-surface-route";
import { mergeStudioTeamCommentMutationReceipt } from "./workspace/team-comment-frontier";
import { createStudioThinLineInkInputState } from "./workspace/thin-line-ink-input";
import { suppressNextStudioToolHintFocus } from "./inspector/tool-hint-focus-suppression";
import {
  isBrushSnapshotCompatibleWithOperation,
  rememberStudioToolOperationSnapshot, resolveRestoredToolOperationSnapshot,
} from "./workspace/tool-operation-memory";
import { openStudioToolsCompanionForMenu } from "./workspace/tools-companion-runtime";
import { hasStudioUnloadPromptWork, studioPendingStrokeFingerprint } from "./workspace/unsaved-work-guard";
import { useStudioUnloadGuard } from "./studio-cuttoon-editor/runtime/useStudioUnloadGuard";
import { useStudioToolOperationMemoryPersistence, useStudioToolOperationMemoryState } from "./studio-cuttoon-editor/runtime/useStudioToolOperationMemoryPersistence";
import { useStudioEditorUpdateSafety } from "./workspace/use-studio-editor-update-safety";
import { useStudioEditorStatusNotices } from "./studio-cuttoon-editor/use-studio-editor-status-notices";
import { STUDIO_ERASE_TO_INTERSECTION_LABEL } from "./drawing/vector-erase-to-intersection-apply";
import { currentStudioVectorReferenceBudgets, materializeStudioAdvancedFillVectorTarget, planStudioAdvancedFillVectorTarget, prepareStudioVectorReferenceExport, renderPreparedStudioVectorReference, renderStudioVectorReference, type StudioAdvancedFillVirtualTarget } from "./drawing/vector-fill-reference";
import {
  planStudioViewRotationTransition,
  projectStudioViewPointToDocument,
  stepStudioViewZoom,
  type StudioViewRotation,
  type StudioViewSnapshot,
} from "./studio-view-controls";
import { DEFAULT_WATERMARK, type WatermarkSettings } from "./publishing/watermark";
import {
  snapshotStudioWebGpuAuthority,
  type StudioWebGpuAuthorityFrame,
} from "./render/studio-webgpu-authority";
import {
  advanceStudioGpuLiveSourceJournal,
  createStudioGpuLiveSourceJournal,
  sameStudioGpuLiveSourceJournalIdentity,
  type StudioGpuLiveSourceJournalIdentity,
  type StudioGpuLiveSourceJournalState,
} from "./render/studio-webgpu-live-source-journal";
import {
  type StudioGpuPendingDrawAuthority,
  pruneStudioGpuPendingAuthority,
} from "./render/studio-webgpu-pending-authority";
import { createStudioLiveStrokeGpuAppend } from "./render/studio-live-stroke-gpu-append";
import { createStudioLiveStrokeGpuAudit } from "./render/studio-live-stroke-gpu-audit";
import type {
  StudioLiveStrokeGpuFailureReason,
  StudioLiveStrokeUnavailableReason,
} from "./live/studio-live-stroke-render-backend";
import { StudioGpuPinReceiptWatchdog } from "./render/studio-webgpu-pin-receipt-watchdog";
import { planStudioWebGpuViewportSurface } from "./render/studio-webgpu-viewport";
import {
  WET_MIX_HARDNESS_DEFAULT,
  WET_MIX_PICKUP_DEFAULT,
  WET_MIX_RADIUS_DEFAULT,
  WET_MIX_STRENGTH_DEFAULT,
  WET_MIX_WETNESS_DEFAULT,
} from "./brush/studio-wet-mix";
import type { StudioWillV1PageExportResult } from "./export/studio-will-v1-export-bridge";
import {
  studioWorkAssetDestructiveEditReason,
  studioWorkAssetDocumentSourceTransitionReason,
  studioWorkAssetSourceReplacementReason,
} from "./project/work-asset-edit-guard";
import {
  projectStudioWorkAssetPageForRender,
  resolveStudioWorkAssetReadableImageSource,
  type StudioWorkAssetRenderPlaceholder,
} from "./project/work-asset-render-projection";
import { resolveStudioWorkspaceCanvasDockInsets } from "./project/workspace-canvas-dock";
import { readStudioWorkspaceDeviceSignalsFromGlobals } from "./project/workspace-device-signals";
import { resolveStudioWorkspacePanelLayoutVisibility } from "./project/workspace-presentation-layout";
import { useStudioViewportPanelBounds, useStudioViewportPanelMemory } from "./studio-cuttoon-editor/runtime/useStudioViewportPanelMemory";
import type { StudioDrawingClarityBaseline } from "./studio-cuttoon-editor/StudioDrawingClarityPolicy";
import { broadcastStudioExclusiveSurfaceOpen, useStudioExclusiveSurfaceSync } from "./studio-cuttoon-editor/StudioDrawingClarityContext";
import {
  studioDocumentToolNavigation, studioWorkspaceDocumentIdentity,
  type Studio2dWorkspaceSurface,
} from "./project/workspace-route";
import {
  STUDIO_WORKSPACE_LEFT_PANEL_WIDTH, STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH, captureStudioWorkspaceDeviceLayout,
  createStudioWorkspaceDefaultState, normalizeStudioWorkspaceLayout, resolveStudioWorkspaceControlSide,
  resolveStudioWorkspaceDeviceKind, resolveStudioWorkspaceDeviceLayout, studioWorkspaceLaunchSurface, studioWorkspaceOwnerScope,
  type StudioMobileControlSide, type StudioWorkspaceDeviceKind, type StudioWorkspaceId, type StudioWorkspaceLayout,
  type StudioWorkspaceLoadResult,
} from "./studio-workspaces";
import type { StudioWriterRoomDocument, StudioWriterRoomStage } from "./studio-writer-room";
import { useStudioWriterRoomCanvasProjection } from "./writer-room/useStudioWriterRoomCanvasProjection";
import type {
  StudioCanvasViewportHandlers,
  StudioHokusaiLiveOverlaySurfaceBinding,
  StudioLivingInkOverlaySurfaceBinding,
} from "./canvas/StudioCanvasViewport";
import type { CvdMode } from "./color/StudioColorBlindPreview";
import type { StudioLazyPanelStackHandlers, StudioLazyPanelStackProps } from "./StudioLazyPanelStack";
import type {
  StudioOptionsBarsDrawModel,
  StudioOptionsBarsHandlers,
  StudioOptionsBarsSelectionModel,
} from "./StudioOptionsBars";
import type {
  FxPickerSection,
  StudioBgScene,
  StudioEmeresTemplate,
  StudioOptionalAssetPacks,
  StudioSceneTemplatePacks,
  StudioSfxPacks,
  StudioToolBeltContentHandlers,
} from "./StudioToolBeltContent";
import { useStudioModalSheet } from "./workspace/useStudioModalSheet";
import { useStudioProDrawPrefs } from "./workspace/useStudioProDrawPrefs";
import { useStudioProjectArchiveOrchestration } from "./project/useStudioProjectArchiveOrchestration";
import { studioProjectBackupUnavailableReason } from "./save-first/backup-readiness";
import { createStudioInitialRecoveryAdmission, guardStudioInitialRecoveryPointer } from "./save-first/initial-recovery";
import { useStudioSharedRecoveryVisit } from "./save-first/use-studio-shared-recovery-visit";
import { useStudioRasterExportOrchestration } from "./render/useStudioRasterExportOrchestration";
import { StudioPendingStrokeAdmissionQueue } from "./live/studio-pending-stroke-admission";
import { hasUnpersistedStudioPendingStrokeCheckpoints } from "./workspace/rejected-stroke-recovery";
import { requestStudioVrmProjectArchiveUseContext } from "./runtime-leaves/studio-vrm-archive-attestation-lazy-bridge";
import { useStudioLiveTransportAuth } from "./live/use-studio-live-transport-auth";
import { useStudioBrushBaselineController } from "./brush/useStudioBrushBaselineController";
import type { StudioBg3dSceneDocument } from "./bg3d/studio-bg3d-scene-document";
import type { StudioBg3dShotBatchRecoveryScope } from "./bg3d/studio-bg3d-shot-batch-plan";
import type {
  StudioBrushDefaultRestoreDirection,
  StudioBrushDefaultRestoreTransaction,
} from "./brush/studio-brush-default-restore";
import type { StudioBrushEngineProgramSet } from "./brush/studio-brush-engine-program-set";
import type { StudioDrawingPaletteLayout } from "./brush/studio-drawing-palettes";
import type { PaperGrainKind } from "./brush/studio-paper-texture";
import type { SvgExportResult } from "./export/studio-svg-export";
import type { StudioFilterDraft, StudioFilterKind, StudioFilterPreview } from "./filter/studio-filter-menu";
import type { StudioBlendPreview } from "./studio-blend-preview";
import type { StudioLayerLiftReviewOptions } from "./layer/StudioLayerLiftDialog";
import type {
  StudioDialogueImportApplyResult,
  StudioDialogueImportMatchMode,
  StudioDialogueInterchangeDocument,
} from "./lettering/studio-dialogue-interchange";
import type { StudioRasterOverlaySourceElement } from "./live/studio-crdt-raster-ui-bridge";
import type { StudioCommentPinClickPayload } from "./live/StudioLiveCanvasOverlay";
import type { StudioLivePressureStore } from "./live/StudioLiveInkHosts";
import type { StudioEditableRasterCopyPlan } from "./render/studio-raster-edit-preparation";
import type { StudioRasterServerAuthoritySnapshot } from "./render/studio-raster-server-authority";
import type { StudioRasterToolId } from "./render/studio-raster-tool-availability";
import type { StudioGpuBackend, StudioGpuFrameReceipt } from "./render/studio-webgpu-frame-contract";
import type {
  StudioGpuLiveStrokePlan,
  StudioGpuLiveStrokePlanner,
} from "./render/studio-webgpu-live-stroke-plan";
import type { StudioGpuStroke } from "./render/studio-webgpu-stroke";
import type { StudioBg3dAiMethodReferenceCapture } from "./scene-3d/studio-3d-ai-reference-handoff";
import type { AdvancedFillMaskLike } from "./fill/advanced-fill";
import type { StudioAdvancedFillPreview } from "./fill/advanced-fill-preview";
import type { StudioAsset } from "./assets/asset-library";
import type {
  StudioAutoActionExecutionProgress,
  StudioAutoActionPlan,
  StudioAutoActionScope,
  StudioAutoActionSet,
} from "./workspace/auto-actions";
import type { StudioPageInsertState } from "./workspace/quick-comic-shipped";
import type {
  PendingStudioInterchangeImport,
  StudioInterchangeImportChoice,
} from "./project/document-interchange-commit";
import type {
  DrawMode,
  DrawShapeKind,
  StudioMenu,
  Tool,
} from "./workspace/editor-tool-model";
import type {
  DrawEl,
  El,
  ImageEl,
} from "./studio-element-model";
import { studioLiquifySessionCanRefine, useStudioLiquifySessionStore } from "./cuttoon-edit/studio-host-liquify-session-store";
import type { StudioLiquifyCommitDeps } from "./cuttoon-edit/studio-host-liquify-session-helpers";
import type { StudioLiquifySessionRefineMode } from "./liquify/studio-liquify-session-state";
import type { StudioEmeresLibraryItem } from "./workspace/emeres-library";
import type { StudioExtendedBlendModeId } from "./studio-extended-blend";
import type { StudioTutorialTryAction } from "./workspace/feature-tutorials";
import type { StudioInkMlExportResult } from "./workspace/inkml-interchange";
import type { StudioIsometricPrimitiveSpec } from "./workspace/isometric-primitive-contract";
import type { StudioLivingInkExecutionConfig } from "./studio-living-ink-execution-protocol";
import type { StudioLivingInkSelectionMask } from "./studio-living-ink-field";
import type {
  StudioMainMenuSurfaceState,
  StudioPixelSelectionToolId,
} from "./workspace/main-menu-surface-contract";
import type { StudioMobileSheetSnap } from "./hardware/mobile-sheet-snap";
import type { MotionCutImage } from "./export/studio-motion-export";
import type { StudioBg3dRecoveryAccessSnapshot } from "./project/page-editor-runtime-contracts";
import type { PageState } from "./project/page-state";
import type { PaletteSuggestion } from "./color/palette-suggest";
import type { PanelLayoutPreset } from "./canvas/panel-layouts";
import type { PsdExportEl, PsdExportResult } from "./export/studio-psd-export";
import type { StudioPublicationAnalyticsDocument } from "./workspace/publication-analytics";
import type { StudioPublishAiProvenance, StudioPublishAiUsage, StudioPublishPreflightInput, StudioPublishProfile } from "./studio-publish-preflight";
import type { StudioQuickAccessCommandMeta, StudioQuickAccessState } from "./studio-quick-access";
import type { StudioQuickAccessCommandAvailability } from "./studio-quick-access-integration";
import { useStudioQuickAccessPersonalKitBridge } from "./workspace/use-studio-quick-access-personal-kit";
import type { StudioReleaseSchedule } from "./workspace/release-schedule";
import type { SceneTemplate } from "./workspace/scene-templates";
import type { SfxPreset } from "./studio-sfx-presets";
import type { StudioStockPhoto } from "./workspace/stock-image-client";
import type { StudioTeamCommentMutationPlan } from "./workspace/team-comment-mutation-plan";
import type { StudioToolbarGroupId } from "./inspector/toolbar-groups";
import type { StudioVelocityPressureState } from "./workspace/velocity-pressure-response";
import type { StudioWatermarkPreferenceRuntime, StudioWatermarkPreferenceSnapshot } from "./publishing/watermark-preferences-sqlite";
import type { PendingStudioWillV1Import } from "./workspace/will-v1-import-bridge";
import type { StudioWorkspacePersistenceRuntime } from "./project/workspace-sqlite-runtime";
import type { StudioAssetShareOptions, StudioAssetSortOrder, StudioAssetTab } from "./assets/StudioAssetMenuPanel";
import type { StudioInspectorAsideHandlers } from "./StudioInspectorAside";
import { createStudioDrawingWorkbenchRestoreActions } from "./drawing/drawing-workbench-restore";
import type { StudioLeftToolRailHandlers } from "./StudioLeftToolRail";
import type { StudioMenubarContentHandlers } from "./StudioMenubarContent";
import type { StudioBrushCatalogHandlers, StudioMobileEditingDockHandlers, StudioMobileSheet } from "./StudioMobileEditingDock";
import type { StudioPageListPaneHandlers } from "./StudioPageListPane";
import type { PublishContext } from "./publishing/StudioPublishContextBanner";
import type { StudioWebGpuCanvasHandle } from "./workspace/StudioWebGpuCanvas";
import type { CreatorAssetReportReason } from "@/shared/lib/creator-asset-contract";
import type { GeneratedAssetQuality, GeneratedAssetSize, SharedAssetCatalogItem, WorkDetail, WorkRevisionSummary } from "@/platform/creator-client";
import type Konva from "konva";
import { scheduleIdle } from "@/domains/auth/public/schedule-idle";
import { scheduleAutosaveDiscovery } from "./storage/autosave-opfs-bounded-race";
import { createStudioAutosaveDiscoveryFence, discoverStudioAutosaveRecovery, discoverStudioAutosaveRecoveryBounded, studioAutosaveRecoveryBlockedReason, StudioAutosaveDiscoverySupersededError, useStudioInitialRecoverySessionRevision } from "./save-first/autosave-discovery";
import { useIsMobile } from "@/shared/hooks/use-media-query";
import { useResizable } from "@/shared/hooks/use-resizable";
import { loadChunkWithReloadRecovery } from "@/shared/lib/chunk-load-recovery";
import { translateNow, useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { resolveAssetUrl } from "@/shared/catalog/catalog-static";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { loadStudioDocumentSource } from "./studio-cuttoon-editor/runtime/studio-document-source-session";
import { loadStudioWriterRoomRuntime } from "./studio-cuttoon-editor/runtime/loadStudioWriterRoomRuntime";
import { composeStudioEmergencyPendingFingerprint, createStudioAutosaveMonotonicGate, createStudioAutosaveSupersededError, isStudioAutosaveSupersededFailure } from "./studio-cuttoon-editor/runtime/studio-autosave-monotonic-gate";
import {
  afterInspectorCommit,
  mobileBarBtn,
  rememberedOperationForDrawMode,
} from "./workspace/cuttoon-editor-host-helpers";
import {
  applyStudioScenarioScenePatch,
  computeStudioBubbleOutlinePointInsert,
  computeStudioBubbleOutlinePointRemoval,
  computeStudioScenarioDraftRelayout,
  createStudioFocusLinesElement,
  createStudioSpeedLinesElement,
  deriveStudioDrawingAssistDocumentSnapshot,
  extractStudioMacroCommandsFromPatch,
  planStudioDiagonalSplitFrames,
  planStudioSplitFrameSelected,
} from "./cuttoon-edit/studio-host-canvas-element-helpers";
import {
  applyLocalStudioCommentMutationPlan,
  deriveStudioActiveCommentAnchor,
  deriveStudioCanvasCommentBounds,
  deriveStudioCanvasCommentPins,
  deriveStudioCommentAnchorOptions,
  deriveStudioCommentPinReanchorDisabledReason,
  deriveStudioCommentPinReanchorableIds,
  deriveStudioOpenCanvasCommentThreads,
  runChangeStudioCommentThreadResolution,
  runSubmitStudioCommentThreadReply,
  selectStudioCommentPinThreadFromDocument,
  type StudioCommentThreadPopoverTarget,
} from "./cuttoon-edit/studio-host-comment-projection-helpers";
import {
  createStudioPendingPixelSelectionRasterGesture,
  runStudioLiquifyLivePreviewPump,
  runStudioLiquifyPointerSessionFinish,
  runStudioPendingPixelSelectionRasterGestureFinish,
  runStudioPendingRasterRetouchGestureFinish,
  runStudioPixelSelectionPointerSessionFinish,
  type StudioLiquifyPreviewSource,
  type StudioPendingPixelSelectionRasterGesture,
  type StudioPixelDragSession,
  type StudioPixelSelectionStateUpdate,
} from "./cuttoon-edit/studio-host-liquify-and-selection-pointer-helpers";
import {
  deriveStudioMainMenuSurfaceState,
  deriveStudioMobileSelectionLocked,
  deriveStudioOptionsBarsSelectionModel,
  deriveStudioQuickAccessCommandAvailability,
  deriveStudioQuickActionsDisabledSet,
  deriveStudioRasterHandoffGates,
  deriveStudioSelectedLinked3dReview,
  deriveStudioSharedGutterSegments,
  resolveStudioMenuPixelSelectionTool,
} from "./cuttoon-edit/studio-host-options-and-menu-derivations";
import {
  buildStudioPublishPackagePlan,
  collectStudioPublishPackageCreditsText,
  deriveStudioContinuityIssues,
  deriveStudioContinuityScenes,
  deriveStudioProductionBibleAssetOptions,
  deriveStudioProductionInsightsResult,
  filterStudioBgSceneCatalogSections,
  filterStudioEmeresCatalogSections,
  hasStudioFxPickerResults,
} from "./cuttoon-edit/studio-host-publish-continuity-helpers";
import {
  runStudioApplyCropToSelectedImage,
  runStudioApplyPuppetWarpToSelectedImage,
  runStudioBakeHistoryBrushDragStroke,
  runStudioBubbleShapePointerDown,
  runStudioCreateLayerMaskFromSelection,
  runStudioVectorEraseToIntersectionAt,
} from "./cuttoon-edit/studio-host-raster-edit-and-shape-helpers";
import {
  projectStudioHostClientPointToDocument,
  resolveStudioHostCanvasInsertionTarget,
  resolveStudioHostVisibleCanvasPlacement,
  validateStudioSelectionResizeBegin,
  validateStudioSelectionResizeCommit,
  type StudioGroupResizeSession,
} from "./cuttoon-edit/studio-host-view-and-resize-helpers";
import {
  buildStudioComicNativeElements,
  buildStudioTextAiSettlementOptions,
  planStudioComicNativePageInsertion,
  resolveStudioAddReferenceAttachment,
  cancelStudioAiRequest,
  runStudioApplyAiAssistPresetPrompt,
  runStudioApplyDialogueSuggestion,
  runStudioWriterRoomAiDraft,
  type StudioAiDialogueLockedTarget,
} from "./cuttoon-edit/studio-host-ai-assist-helpers";
import type { StudioColorizeTarget, StudioImageAiSurface } from "./cuttoon-edit/studio-image-ai-executors";
import {
  applyStudioSnapEnabledVisible, applyStudioToolOperationSnapshot, deriveStudioOptionsBarsDrawModel,
  deriveStudioSelectedForInspector, hasStudioBg3dCurrentTarget, runStudioExecuteQuickAccessCommand,
  runStudioStartCanvasEditText,
} from "./cuttoon-edit/studio-host-draw-options-helpers";
import {
  buildStudioFxOverlayImageElement, buildStudioInsertState, computeStudioBubbleFitHeight, planStudioLayerItemsPatch,
  runStudioAddToneElement, runStudioCaptureAnimFrame, runStudioCaptureTimelineKeyframe, runStudioCommitVerticalGapDrag,
  runStudioImportDialogueInterchange, runStudioInsertEmeresUnderlay, runStudioMergeSelectedBubbles,
  runStudioPreviewSharedGutterDrag, runStudioPreviewVerticalGapDrag,
} from "./cuttoon-edit/studio-host-element-layout-helpers";
import {
  advanceStudioQuickShapePointerMove, collectStudioCommittedInkAuthorityEvidence, deriveStudioLivingInkSelectionSnapshot,
  deriveStudioRawPenInkPreviewEligibility, runStudioAppendCausalPostCorrection, runStudioArmRawPenInkPreview,
  runStudioEndPredictedInkTail, runStudioExitDirectLiveDraft, runStudioLivingInkOverlayPresented, runStudioPatchLivingInkMaterial,
  runStudioPreviewCausalPostCorrectionTail, runStudioQueueDeferredStrokePostprocess, runStudioRestoreCausalPostCorrectionTail,
  runStudioScheduleMarqueeRect, runStudioSealCausalPostCorrection, runStudioSetLivingInkOverlaySurface,
} from "./cuttoon-edit/studio-host-live-ink-helpers";
import {
  acquireStudioFixedRateStrokePump,
  countStudioEditableRasterTargets,
  resolveStudioCurrentMagneticLassoField,
  resolveStudioEnsurePixelToolTarget,
  runStudioAttachPendingRasterRetouchTarget,
  runStudioCommitPixelSelectionState,
  runStudioEnterQuickMask,
  runStudioJournalPendingRasterRetouchGesture,
  runStudioPreviewDrawingAssistDocument,
  runStudioQueuePendingRasterRetouchGesture,
  runStudioQuickSelectionStrokeStart,
  runStudioRefreshQuickMaskTint,
  runStudioSchedulePaintRetouchStrokePreview,
} from "./cuttoon-edit/studio-host-pixel-retouch-helpers";
import {
  buildStudioCurrentProjectSnapshot, deriveStudioWorkAssetRenderPlaceholders, projectStudioWorkAssetPreviewPage,
  runStudioJumpToHistoryIndex, runStudioOpenCommentThreadInReview, runStudioOpenCommentThreadPopover,
  runStudioSelectCommentSharedReplyThread, runStudioSelectElementFromCanvas, runStudioToggleCanvasWideMode,
  runStudioToggleLayerSolo, runStudioToggleLocalHidden,
} from "./cuttoon-edit/studio-host-workspace-helpers";
import {
  buildStudioMenuAssetLoaderEntries, runStudioAddDialogueBubbles,
  runStudioApplyTranslationDraft, runStudioDeleteSharedAsset, runStudioLoadCommunityAssetsEffect,
  runStudioLoadMoreSharedAssets, runStudioLoadSharedAssets, runStudioReportSharedAsset,
  runStudioRetryMarketplaceCloudSync, runStudioShareAsset,
} from "./cuttoon-edit/studio-host-assets-catalog-helpers";
import {
  buildStudioCompanionReviewProjectionInput, runStudioApplyCommentsPanelChange,
  runStudioApplyWriterRoomAiReview, runStudioApplyWriterRoomCanvasPlan,
  runStudioCloseCommentThreadPopover, runStudioCompanionControl,
  runStudioNavigateCommentPinCluster, runStudioOpenWorkMetadataStep,
  runStudioSelectCommentEditorTarget, runStudioTeamCommentsRefreshEffect,
} from "./cuttoon-edit/studio-host-comments-companion-helpers";
import {
  buildStudioAdvancedFillSelectionMask, runStudioColorRangeSample,
  runStudioDesignateHistoryBrushSource, runStudioInvertImageMask,
  runStudioMagicWandSelectOnTarget, runStudioMagneticLassoFieldEffect,
  runStudioScanQuickSelectionSession,
} from "./cuttoon-edit/studio-host-pixel-selection-helpers";
import {
  runStudioDodgeBurnStroke, runStudioSmudgeStroke, runStudioWetMixStroke,
} from "./cuttoon-edit/studio-host-pixel-stroke-helpers";
import {
  runStudioCaptureTimelapseStep, runStudioExportCurrentPageToInkMl,
  runStudioExportCurrentPageToSvg, runStudioExportCurrentPageToVectorPdf,
  runStudioOpenLocalFormalSave, runStudioPickImageFile, runStudioSaveElementAsEmeresLibraryItem,
  runStudioSaveLocalProjectFile, runStudioSendCurrentPageToCompareReview,
} from "./cuttoon-edit/studio-host-project-save-export-helpers";
import {
  runStudioLoadPublishContextEffect, runStudioLoadServerRevisionsEffect,
  runStudioOpenOwnerFxPanel, runStudioReloadServerRevisions,
} from "./cuttoon-edit/studio-host-server-revision-helpers";
import {
  bindStudioScrollViewportCommitRefs, runStudioEnterCanvasOnlyMode,
  runStudioServerAutosaveIdleEffect, runStudioToggleFullscreen,
} from "./cuttoon-edit/studio-host-viewport-lifecycle-helpers";
import {
  buildStudioMainMenuSurfaceActions, buildStudioOnCanvasSurfaceHandlers,
  runStudioCommitEditText, runStudioFilterPreflightEffect,
  runStudioHandleBrushPackImportFromMenu, runStudioOpenQuickAccessPalette,
} from "./cuttoon-edit/studio-host-workspace-surface-helpers";
import {
  runStudioContextNoteChange, runStudioOnGenerateAsset,
} from "./cuttoon-edit/studio-image-ai-intents";
import {
  runStudioInkMeshPreviewEffect, runStudioRasterOverlayUnmountCleanup,
  runStudioRasterServerAuthorityEffect, runStudioStartFixedRateStrokePump,
  runStudioWorkAssetHydrationReconcileEffect, runStudioWorkAssetObservationEffect,
} from "./cuttoon-edit/studio-host-asset-and-authority-helpers";
import {
  runStudioAddFrame, runStudioCommitDrawingAssistDocument,
  runStudioEcosystemSampleImportEffect, runStudioInsertClip,
} from "./cuttoon-edit/studio-host-content-insert-helpers";
import {
  buildStudioGpuLiveStrokePlan, resolveStudioLiveBrushPressureSamples,
  runStudioAppendAuthoritativePredictedInkState, runStudioAppendHokusaiAuthoritativeSuffix,
  runStudioAppendLivingInkAuthoritativeSuffix, runStudioArmTransientPenInkSurfaces,
  runStudioFailHokusaiLiveStroke, runStudioLivingInkUnmountCleanup,
  runStudioReplacePredictedInkTail, runStudioStartCausalPostCorrection,
  runStudioStartPredictedInkTail,
} from "./cuttoon-edit/studio-host-live-ink-and-gpu-helpers";
import { buildStudioHostEditorViewProps } from "./cuttoon-edit/studio-host-editor-view-session-builder";
import {
  createOrGetStudioPendingCatalogInput,
  deriveStudioRasterOverlayElements,
  deriveStudioWebGpuPreviewAuthorized,
  runAcquireStudioWatermarkPreferenceRuntime,
  runStudioCapturePendingCatalogInput,
  runStudioFailSelectedGpuLiveInk,
  runStudioLivingInkReopenLifecycleEffect,
  runStudioRestoreCatalogInputRecoveryEffect,
  runStudioWatermarkSubscriptionEffect,
  runStudioWebGpuBackendChange,
} from "./cuttoon-edit/studio-host-webgl-and-live-ink-lifecycle-helpers";
import {
  runRemoveStudioAssetFavorite,
  runStudioApplyPaperTintBackground,
  runStudioClearDrawingAssistPreviewEffect,
  runStudioCloseBuiltInBrushCatalog,
  runStudioDismissBrushManagerToDraw,
  runStudioDrawSheetFocusEffect,
  runStudioFilterSessionCleanupEffect,
  runStudioGuideColorListenerEffect,
  runStudioRotationScrollRestoreEffect,
  runStudioSetPaperGrainKind,
  runStudioWorkspacePersistEffect,
  runToggleStudioAssetFavorite,
  studioGuideColorDocumentValue,
} from "./cuttoon-edit/studio-host-workspace-layout-and-modal-helpers";
import {
  buildStudioTeamCommentReadMarkingDeps,
  findLocalStudioProjectForSave,
  runBuildStudioPublishPreflightInput,
  runDownloadStudioPublishPackageManifest,
  runDownloadStudioPublishPreflightReport,
  runExecuteLocalStudioCommentMutationPlan,
  runExecuteStudioPublishPackageExport,
  runExecuteSuggestColorPalette,
  runExecuteSuggestDialogueLines,
  runOpenLocalStudioPersonalDrive,
  runStudioImportScenarioProductionPlan,
  runStudioInsertAiCompositionNote,
  runStudioToggleCommentPinPlacement,
} from "./cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers";
import {
  buildStudioFilterMaskArchiveDependencies, computeStudioSpawnCenter, runStudioApplyPixelSelectionHistoryCommand,
  runStudioCancelPixelSelectionPointerSession, runStudioClearAdvancedFillTapGesture, runStudioClearPendingRasterRetouchGesture,
  runStudioClearPixelDragPreview, runStudioClearPolyLassoDraft, runStudioCommitQuickMask, runStudioExitQuickMask,
  runStudioInvalidateAdvancedFillWork, runStudioInvertQuickMask, runStudioPublishPixelSelectionHistory,
  runStudioReleasePixelSelectionPointerCapture, runStudioRemoveEmeresUnderlays, runStudioResetDocumentPreviews,
  runStudioSchedulePixelDragPreview, runStudioToggleSelectedFrameDiagonal,
} from "./cuttoon-edit/studio-host-catalog-and-pixel-session-helpers";
import {
  deriveStudioFilterTargetPresentation,
  runStudioClampTimelinePlayheadEffect,
  runStudioDeleteClip,
  runStudioLifecycleBaselineSyncEffect,
  runStudioMoveLayer,
  runStudioOpenQuickActionsAtCanvasPointer,
  runStudioShowAllLocallyHiddenLayers,
  runStudioTimelinePageResetEffect,
} from "./cuttoon-edit/studio-host-layer-and-canvas-sync-helpers";
import {
  resolveStudioPixelToolTargetAvailability, runStudioAdvancedFillColorDropCommit,
  runStudioCancelAdvancedFillColorDropPreview, runStudioClearMarqueePreview,
  runStudioClearPaintRetouchStrokePreview, runStudioDeselectForEdit,
  runStudioFinishPolyLassoSession,
  runStudioLiquifyGlobalEndEffect, runStudioPixelSelectionGlobalEndEffect,
  runStudioPreviewAdvancedFillColorDrop, runStudioQueuedRasterRetouchReplayEffect,
  runStudioRasterPrepUnmountCleanup, runStudioReleasePendingPixelGestureCapture,
  runStudioReleasePendingRetouchGestureCapture, runStudioSelectionOwnerResetEffect,
  runStudioToggleSelectedClippingMask,
} from "./cuttoon-edit/studio-host-pixel-and-retouch-helpers";
import {
  runStudioDrawingUnmountCleanup, runStudioResetTransientInkForHistoryTransitionRefs,
} from "./cuttoon-edit/studio-host-redo-and-history-helpers";
import {
  buildStudioBrushCatalogHandlers, buildStudioLeftToolRailHandlers,
  isStudioCanvasGestureOwned, runStudioLinked3dRecoveryNoticeCleanupEffect,
  runStudioQuickStartEarlyInteractionEffect, runStudioSyncSelectedPageIdsEffect,
} from "./cuttoon-edit/studio-host-surface-and-comment-helpers";
import {
  buildStudioCanvasViewportRestHandlers, buildStudioInspectorAsideRestHandlers,
  buildStudioLayerCompHandlers, buildStudioLazyPanelStackRestHandlers,
  buildStudioOptionsBarsRestHandlers,
} from "./cuttoon-edit/studio-host-surface-handlers";
import {
  runStudioBrushR8GrainHydratorEffect, runStudioFilterMaskSurfaceHydratorEffect,
  runStudioMobileInspectorReturnFocusEffect, runStudioOpenFrameAnimationForSelected,
  runStudioPendingBrushDeleteTimerEffect, runStudioQuickAccessScopeResetEffect,
  runStudioSavedBrushesHydrationEffect, runStudioSetGridAppSettingVisible,
  runStudioTimelapseRecordingEnd, runStudioTimelapseRecordingStart,
  runStudioTimelinePlaybackEffect, runStudioZoomLockedCancelEffect,
} from "./cuttoon-edit/studio-host-tool-memory-and-brush-helpers";
import {
  buildStudioWrapPanAndMinimapHandlers, runStudioCloseViewToolWithFocus,
  runStudioCompanionPanelCommand, runStudioMobileKeyboardInsetEffect,
  runStudioMutationScopeResetEffect,
  runStudioViewRestoreEffect,
} from "./cuttoon-edit/studio-host-ui-effects-and-resize-helpers";
import type { LegacyStudioEditorAdapterProps } from "./studio-legacy-editor-adapter";

const bi = <T,>(ko: T, en: T): T => translateBilingualValueForActiveLocale("StudioCuttoonEditorHost", ko, en);
const StudioAiSuperSuiteModal = lazyRetry(studioAiSuperSuiteModalLoader.load, "StudioAiSuperSuiteModal");
export function StudioCuttoonEditor({ remixId, studioRoute, renderEpisodeHandoff }: LegacyStudioEditorAdapterProps) {
  useBilingualI18nRevision();
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();
  const studioSaveLocale = getActiveI18nLocale();
  const [params] = useSearchParams();
  const tracePracticeRequested = params.get("practice") === "trace";
  const ecosystemSampleImportRef = useRef<string | null>(null);
  // Live-session identity (`?room=`, per-tab instant id) is owned by StudioDocumentLayout, one level
  // above this editor and inside the document runtime boundary. This page never parses that query.
  const {
    instantWorkId, liveInviteRoleParam, liveRoomParam: liveRoomQueryParam,
  } = useStudioDocumentLayout();
  const { data: session, ready: studioAuthReady } = useSession();
  const workId = studioRoute.workId;
  const [localCanvasSeed] = useState(() => readStudioLocalCanvasSeed(studioRoute));
  const linked3dCloudSaveRecoveryNotice = studioLinked3dCloudSaveRecoveryNotice(
    location.state,
    workId,
  );
  const linked3dCloudSaveRecoveryNoticeRef = useRef(linked3dCloudSaveRecoveryNotice);
  const [error, setError] = useState<string | null>(linked3dCloudSaveRecoveryNotice);
  const [formalSaveOpen, setFormalSaveOpen] = useState(false);
  const [formalSaveBusy, setFormalSaveBusy] = useState(false);
  const [formalSaveError, setFormalSaveError] = useState<string | null>(null);
  const [formalSaveFirstSave, setFormalSaveFirstSave] = useState(true);
  const [formalSaveProjectTitle, setFormalSaveProjectTitle] = useState("");
  const formalSaveInFlightRef = useRef(false);
  const formalSaveTargetRef = useRef<StudioProjectPackageSaveTarget | null>(null);
  const announceDrawingShortcutRef = useRef<(message: string) => void>(() => undefined);
  const creationLinks = studioCreationLinkParams({
    workId,
    titleId: params.get("titleId"),
    seriesId: params.get("seriesId"),
    challengeId: params.get("challengeId"),
  });
  const linkedTitleId = creationLinks.titleId;
  const linkedSeriesId = creationLinks.seriesId;
  const linkedChallengeId = creationLinks.challengeId;
  const studioAuthUserId = session?.user?.id ?? null;
  const studioHasAuthenticatedSession = Boolean(studioAuthUserId);
  useEffect(() => {
    formalSaveTargetRef.current = null;
  }, [studioRoute.projectId]);
  const normalizedLiveRoomQuery = liveRoomQueryParam?.trim() ?? "";
  const studioCollaborationTransportActive =
    studioHasAuthenticatedSession
    || Boolean(workId)
    || Boolean(liveInviteRoleParam)
    || (normalizedLiveRoomQuery.length > 0 && normalizedLiveRoomQuery !== instantWorkId);
  const studioLiveTransportFactory = useStudioLiveTransportAuth({
    authReady: studioAuthReady && studioCollaborationTransportActive,
    userId: studioAuthUserId,
  });
  const {
    cancelStudioLiveGesturePreviewRef, studioLiveCommentEventHandlerRef, studioLiveCommentRoomUnsubscribeRef,
    studioLiveGesturePreviewAdapter, studioLiveGesturePreviewLifecycleGenerationRef, studioLiveHeldResourcesRef,
    studioLiveMutationGenerationRef, studioLivePendingMutationRef, studioLiveRoomRef,
  } = useStudioLiveSessionRuntime();
  const {
    publishStudioCrdtSceneTransitionRef, setStudioCrdtAuthoritativeBarrierGeneration, setStudioCrdtDocument,
    setStudioCrdtReconciledDocument, studioCrdtAuthoritativeBarrierGeneration, studioCrdtAuthoritativeSaveBarrierRef,
    studioCrdtDocument, studioCrdtDocumentRef, studioCrdtReconciledDocument, studioCrdtSceneRuntimeRef,
  } = useStudioCrdtRuntime();
  const {
    studioFilterMaskPublicationClockRef, studioFilterMaskPublicationGenerationRef, studioRasterPublicationControllersRef,
    studioRasterPublicationTailRef,
  } = useStudioRasterPublicationRuntime();
  const {
    setStudioWorkAssetLimitExceeded, setStudioWorkAssetReferences, studioBrushR8GrainHydrationRevision,
    studioBrushR8GrainHydrator, studioFilterMaskHydrationRevision, studioFilterMaskSurfaceHydrator,
    studioWorkAssetAdmissionCoordinator, studioWorkAssetHydrationRevision, studioWorkAssetHydrator, studioWorkAssetLimitExceeded,
    studioWorkAssetReferences,
  } = useStudioHydrationRuntime();
  useStudioTournamentPersistenceBoot();
  const applyMirroredStudioSettings = useCallback((next: StudioAppSettings): void => {
    setShowGrid(next.grids.showPixelGrid);
    setShowRulers(next.grids.showCanvasRulers);
    setGridSize(next.grids.pixelGridSize);
    setShowAlignmentGuides(next.grids.showAlignmentGuides);
    setPressureCurve(next.other.pressureCurve);
    setSnapEnabled(next.grids.snapToPixelGrid);
  }, []);
  const closeStudioRightPanelForFocusMode = useCallback((): void => {
    setForceRightPanelOpen(false);
  }, []);
  // 회차 단계 제안 소스: URL 명시 맥락이 있을 때만 정본 도출을 지연 조달하고, 없으면 null(연결 전과 동일).
  const episodeStage = useStudioEpisodeStage(location.search, studioAuthUserId);
  const {
    appSettings, appSettingsInitialTab, appSettingsOpen, appSettingsPersistenceState, appSettingsRef, commitAppSettings,
    effectFavoriteState, isRailToolVisible, persistAppSettings, persistStudioUiBooleanPreference, railMoreOpen,
    rememberEffectRecent, setAppSettings, setAppSettingsInitialTab, setAppSettingsOpen, setAppSettingsPersistenceState,
    setRailMoreOpen, setStudioUiDensity, setStudioUiDensityFromCompanion, setUiAdvancedToolsExpanded, toggleEffectFavorite,
    uiBooleanPreferenceRevisionsRef, uiDensityMode, uiAdvancedToolsExpanded, uiFirstScreenExposure, dismissWorkModeSuggestion,
    setWorkMode, suggestedWorkMode, uiChromeExposure, workMode,
  } = useStudioPreferencesRuntime({
    episodeStage, launchSearch: location.search,
    taskWorkspace: studioRoute.documentWorkspace,
    applyMirroredSettings: applyMirroredStudioSettings,
    closeRightPanelForFocusMode: closeStudioRightPanelForFocusMode,
  });
  const [macroSession, setMacroSession] = useState<StudioMacroSession>(() => createStudioMacroSession());
  const [layerMergeBusy, setLayerMergeBusy] = useState(false);
  const [studioMarketplaceCloudSyncRetry, setStudioMarketplaceCloudSyncRetry] = useState<{
    readonly record: CreatorMarketplaceResourceRecord;
    readonly pack: StudioCreatorPackDefinition;
    readonly issue: string;
  } | null>(null);
  const [studioMarketplaceCloudSyncRetryPending, setStudioMarketplaceCloudSyncRetryPending] =
    useState(false);
  const studioMarketplaceCloudSyncRetryControllerRef = useRef<AbortController | null>(null);
  // 확장 블렌드(포토샵 전용 10모드) — 라이브 합성 불가(Konva 백드롭 미지원)라 "아래와 병합" bake 전용.
  // 엔진은 lazy 청크에 남기려고 기본값을 리터럴로 초기화한다(type-only import).
  const [extendedBlendMode, setExtendedBlendMode] = useState<StudioExtendedBlendModeId>("linear-dodge");
  const [extendedBlendOpacity, setExtendedBlendOpacity] = useState(1);
  // 텍스트류 요소의 Konva 변형 종료 커밋 — 스케일을 폰트 크기(옵션: 너비)로 환산해 patch 하고,
  // 예외와 무관하게 라이브 편집락을 해제한다. 캔버스 memo 자식은 React Compiler가 finally 구문을
  // 지원하지 않아 이 로직을 에디터 핸들러로 승격했다.
  function commitTextTransformEnd(
    elId: string,
    fontSize: number,
    e: Konva.KonvaEventObject<Event>,
    opts: { minFontSize: number; patchWidth?: boolean }
  ) {
    try {
      const node = e.target as Konva.Text;
      const fs = Math.max(opts.minFontSize, Math.round(fontSize * node.scaleX()));
      const patch: Partial<El> = opts.patchWidth
        ? { x: node.x(), y: node.y(), fontSize: fs, width: Math.max(40, node.width() * node.scaleX()), rotation: node.rotation() }
        : { x: node.x(), y: node.y(), fontSize: fs, rotation: node.rotation() };
      node.scaleX(1);
      node.scaleY(1);
      patchEl(elId, patch);
    } finally {
      endLiveResourceEdit();
    }
  }
  function canvasInteractionUnitIds(elementId: string): string[] {
    if (marqueeIds.length > 1 && marqueeIds.includes(elementId)) {
      return marqueeIds.filter((id) => elementById.has(id));
    }
    const expanded = expandSelectionIdsToGroupUnits(
      elements,
      groups,
      [elementId],
      activeGroupIdRef.current
    );
    return expanded.length > 0 ? expanded : [elementId];
  }
  // 인터랙션 효과음 재생기 (캔버스·호스트 전용 — DOM 클릭은 useClickSfx가 맡는다).
  const interactionSfxPlayerRef = useRef<StudioInteractionSfxPlayer | null>(null);
  if (interactionSfxPlayerRef.current === null) {
    interactionSfxPlayerRef.current = createInteractionSfxPlayer();
  }
  function nodeInteractionBegin(elementId: string): boolean {
    // Konva registers a draggable child's pending drag before the Stage pointerdown bubbles to
    // onStageDown.  Returning from the Stage handler therefore journals the pixel/retouch gesture
    // but does not, by itself, cancel the child's native drag.  Fail this drag-start synchronously
    // while a vector-only raster preparation owns the contact; resizableNodeProps calls stopDrag()
    // on false, keeping the source geometry and preparation mutation ticket intact for replay.
    if (
      groupResizeRef.current
      || pixelMarqueeRasterPreparationActivationRef.current
      || studioRasterRetouchPreparationRef.current
    ) {
      return false;
    }
    const unitIds = canvasInteractionUnitIds(elementId);
    const lockedMember = unitIds
      .map((id) => elementById.get(id))
      .find((element): element is El =>
        Boolean(element && isEffectivelyLocked(element, groups))
      );
    if (lockedMember) {
      setError(
        unitIds.length > 1
          ? "잠긴 멤버가 포함된 그룹이에요. 그룹 잠금을 해제한 뒤 전체를 이동하세요."
          : "잠긴 요소예요. 잠금을 해제한 뒤 이동하세요."
      );
      interactionSfxPlayerRef.current?.play("drop-invalid");
      return false;
    }
    const begun = beginLiveResourceEdit(unitIds);
    if (begun) interactionSfxPlayerRef.current?.play("drag-start");
    return begun;
  }
  function endCanvasNodeInteraction() {
    // 자식 onDragEnd가 Stage onDragEnd보다 먼저 버블된다. 그룹 preview가 살아 있는 동안에는
    // 전체 선택 lease를 유지하고, Stage가 원자 commit을 마친 뒤 한 번만 해제한다.
    if (groupDragRef.current) return;
    endLiveResourceEdit();
    interactionSfxPlayerRef.current?.play("drop");
  }
  function isCanvasGroupDragActive(elementId: string): boolean {
    return groupDragRef.current?.selectedIds.includes(elementId) === true;
  }
  function startMacroRecord() {
    // Timestamp is taken inside startStudioMacroRecording (default now) to keep this handler render-pure.
    setMacroSession(startStudioMacroRecording(createStudioMacroSession("녹음 매크로")));
    setAutoActionStatus("매크로 녹음을 시작했어요. 레이어와 레터링 조작이 기록돼요.");
    setAutoActionError(null);
  }
  async function stopMacroRecord() {
    const { runStudioStopMacroRecord } = await import("./cuttoon-edit/studio-host-async-actions");
    await runStudioStopMacroRecord({
      macroSession, setMacroSession, setAutoActionSet, setAutoActionPlan, setAutoActionStatus,
    });
  }
  function removeMacroCommand(index: number) {
    setMacroSession((session) => removeStudioMacroCommand(session, index));
  }
  function maybeRecordMacroFromPatch(patch: Partial<El>) {
    if (!macroSession.recording) return;
    for (const command of extractStudioMacroCommandsFromPatch(patch)) {
      setMacroSession((session) => recordStudioMacroCommand(session, command));
    }
  }
  const [saveSyncStore] = useState(() => createStudioSaveSyncSignalStore());
  const autosaveMonotonicGateRef = useRef(createStudioAutosaveMonotonicGate());
  const {
    advanceStudioRevisionProjectGeneration, authorizedWorkAssetScopeId, autosaveKey, canApplyStudioMutation,
    captureStudioMutationTicket, checkpointKey, collaborationAccessRef, collaborationDocumentLocked,
    collaborationDocumentUnavailable, collaborationOperationSyncPending, collaborationOperationSyncRequired,
    collaborationReadOnly, currentStudioDocumentScopeRef, documentReloadRequired, documentRevalidateAbortRef,
    draftCollaborationProvisionAbortRef, documentSaveInFlightRef, draftCollaboration, editorMountedRef, effectiveWorkId,
    expectsSharedDocument, isRealtimeTeamSession, joinedStudioLiveJam, lockStudioMutationsNow, loggedIn,
    markStudioDocumentChanged, ownerDetailAbortRef, previousMutationScopeRef, requestStudioDraftCollaborationShare,
    requiresStudioLiveServer, scenarioImageReferenceDocument, serverRevisionAbortRef, setDocumentReloadRequired,
    setDraftCollaboration, setScenarioImageReferenceDocument, setScenarioImageReferenceDocumentState, setSharedDocumentScope,
    setStudioLiveEditsDurablyProtected, setWorkHydrated, setWorkHydrationFailed, setWorkHydrationUnsupportedFormat,
    sharedDocument, sharedDocumentRef, sharedDocumentRestoreAbortRef, sharedDocumentSaveAbortRef, sourceHydrationPending,
    studioCrdtDocumentReady, studioCrdtOperationSyncReady, ensureStudioLayerLiftRuntime, studioLayerLiftAbortRef,
    studioLayerLiftCompositorRef, studioLayerLiftGeneralProviderRef, studioLayerLiftPreviewResourceRef,
    studioLayerLiftProviderRef, studioLayerLiftRegistryRef, studioLayerLiftRunIdRef, studioLiveJam, studioLiveParticipant,
    scopedWriteRuntime, studioProjectDocumentSessionRef, studioProjectDocumentSessionScopeKey,
    studioProjectDocumentSessionScopeRef, studioRevisionProjectGenerationRef, tryMarkStudioDocumentChangedQuietly,
    workAuthScopeKey, workHydrated, workHydrationFailed, workHydrationUnsupportedFormat,
  } = useStudioDocumentAccessRuntime({
    announce: (message) => announceDrawingShortcut(message),
    onAcceptedMutation: invalidatePendingRetainedRedo,
    onEditGeneration: (generation) => saveSyncStore.noteEditGeneration(generation),
    getProjectSnapshot: () => currentStudioProjectSnapshot(),
    instantWorkId,
    liveInviteRole: liveInviteRoleParam,
    liveRoomQueryParam,
    remixId,
    reportError: (message) => setError(message),
    sessionDisplayName: session?.user?.name ?? null,
    setStudioWorkAssetLimitExceeded,
    setStudioWorkAssetReferences,
    studioAuthUserId,
    studioCrdtDocument,
    studioCrdtDocumentRef,
    studioCrdtReconciledDocument,
    studioCrdtSceneRuntimeRef,
    studioWorkAssetHydrator,
    workId,
  });
  const { statusNotice, setStatusNotice, offlineSceneNotice } = useStudioEditorStatusNotices(autosaveKey, studioAuthUserId), scopedDraftSaveState = useStudioScopedDraftSaveState(scopedWriteRuntime.authority);
  const {
    pages, pagesHi, pagesHiRef, pagesHistory, pagesHistoryRef, setPagesHi, setPagesHiState, setPagesHistory, setPagesHistoryState,
  } = useStudioPageHistorySnapshots({
    initialCanvasHeight: localCanvasSeed?.canvasH,
    initialPageCount: localCanvasSeed?.pageCount,
    initialPage: localCanvasSeed
      ? (pageId, pageIndex) => studioLocalCanvasSeedPage(localCanvasSeed, pageId, pageIndex)
      : undefined,
    effectiveWorkId,
    markStudioDocumentChanged,
    workId,
  });
  const {
    commitStudioHistoryJournal, historyJournalRef, recordStudioHistoryJournalPages, resetStudioHistoryJournal,
    studioHistorySidecarRedoAvailable, studioHistorySidecarUndoAvailable,
  } = useStudioUnifiedHistoryJournal();
  const {
    noteStudioHistoryRetention, resetStudioHistoryRetention, studioHistoryRetention,
  } = useStudioHistoryRetention(studioCrdtDocumentRef);
  // 복구 보관 획 수 — 셸 진단 속성으로만 노출한다(획이 확정되지 못하고 복구로 빠진 경우의 관측점).
  const rejectedStrokeRecords = useStudioRejectedStrokeRecords();
  const [hasPendingOverlayCommit, setHasPendingOverlayCommit] = useState(false);
  const [hasUndonePendingOverlay, setHasUndonePendingOverlay] = useState(false);
  const studioHistoryCanUndo = pagesHi > 0
    || studioHistorySidecarUndoAvailable
    || hasPendingOverlayCommit;
  const studioHistoryCanRedo = pagesHi < pagesHistory.length - 1
    || studioHistorySidecarRedoAvailable
    || hasUndonePendingOverlay;
  const {
    pagesHistoryCommandJournalRef, pagesHistoryDurabilityStatus, rebaseStudioHistoryJournal, recordStudioHistoryTransition,
    recordStudioHistoryUndoRedo, retryStudioHistoryDurability,
  } = useStudioHistoryDurability();
  const comipoActionBusyRef = useRef(false);
  const [currentPageId, setCurrentPageIdState] = useState<string>(pages[0]?.id || "");
  const currentPageIdRef = useRef(currentPageId);
  currentPageIdRef.current = currentPageId;
  const setCurrentPageId = useCallback((next: Parameters<typeof setCurrentPageIdState>[0]): boolean => {
    const currentPage = currentPageIdRef.current;
    const nextPageId = typeof next === "function" ? next(currentPage) : next;
    if (nextPageId !== currentPage) {
      if (drawingRef.current || requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession()) {
        setError("현재 획을 마친 뒤 페이지를 전환할 수 있어요.");
        return false;
      }
      const pendingBatch = pendingStrokeCommitsRef.current;
      if (
        pendingBatch
        && pendingBatch.pageId !== nextPageId
        && !flushPendingStrokeCommitsRef.current()
      ) {
        setError(
          translateNow("studio.hostStatus.pageStrokeCommitFailed", "마지막 획을 원래 페이지에 확정하지 못해 페이지를 전환하지 않았어요. 잠금·동기화 상태를 확인한 뒤 다시 시도해 주세요.")
        );
        return false;
      }
    }
    currentPageIdRef.current = nextPageId;
    setCurrentPageIdState(nextPageId);
    return true;
  }, []);
  const {
    aiProvenance, animaticWorkspace, animaticPersistenceBusy, animaticPersistenceError, hydrateAnimaticWorkspace,
    commitAnimaticWorkspace, characterBible, hydrateStudioSidecarDocuments, hydrateStudioSidecarSource, master, masterEditMode,
    masterEditModeRef, masterPanelOpen, masterRenderEls, masterRenderElsRef, publicationAnalytics, referenceBoard,
    referenceBoardCommittedSnapshotRef, referenceBoardLatestRequestedRef, releaseSchedule, restoreStudioSidecarDocument,
    setAiProvenance, setAiProvenanceOperationState, setAiProvenanceState, setCharacterBible, setMaster, setMasterEditMode,
    setMasterPanelOpen, setMasterState, setPublicationAnalytics, setPublicationAnalyticsState, setReferenceBoard,
    setReferenceBoardState, setReleaseSchedule, setReleaseScheduleState, setWriterRoom, writerRoom,
  } = useStudioDocumentSidecarsRuntime({
    advanceStudioRevisionProjectGeneration,
    beforeRecordSidecar: () => {
      if (pendingStrokeCommitsRef.current) flushPendingStrokeCommitsRef.current();
    },
    onAcceptedMutation: invalidatePendingRetainedRedo,
    commitStudioHistoryJournal,
    historyJournalRef,
    markStudioDocumentChanged,
  });
  const {
    setStudioCommentInteractionNotice, setStudioComments, setStudioCommentsState, setStudioCommentSyncError,
    setStudioTeamCommentCapabilities, setStudioTeamCommentsState, setStudioTeamCommentsSyncing, setStudioTeamUnreadCommentIds,
    studioCommentInteractionNotice, studioComments, studioCommentSyncError, studioTeamCommentActivitySequenceRef,
    studioTeamCommentCapabilities, studioTeamCommentCapabilitiesRef, studioTeamCommentLiveRefreshFlightRef,
    studioTeamCommentLiveTargetSequenceRef, studioTeamCommentMutationFlightRef, studioTeamCommentOperationScopeRegistryRef,
    studioTeamCommentReadFlightRef, studioTeamCommentReadSequenceRef, studioTeamCommentReanchorFlightRef,
    studioTeamCommentReanchorQueueRef, studioTeamCommentRefreshSessionRef, studioTeamComments,
    studioTeamCommentsLoadGenerationRef, studioTeamCommentsScopeRef, studioTeamCommentsSyncing, studioTeamUnreadCommentIds,
    studioTeamUnreadCommentIdsRef,
  } = useStudioCommentDocumentsRuntime({ markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo });
  const activePageIndex = Math.max(0, pages.findIndex((p) => p.id === currentPageId));
  // useMemo: 폴백 리터럴이 렌더마다 새 객체가 되지 않도록(memo 자식 prop 안정성).
  const activePage = useMemo(
    () =>
      pages[activePageIndex] ||
      pages[0] || {
        id: currentPageId,
        elements: [],
        bg: "#ffffff",
        bgGrad: null,
        canvasH: 1080,
      },
    [pages, activePageIndex, currentPageId]
  );
  const webtoonAssistantDocumentAnalysis = useMemo(
    () => buildStudioWebtoonAssistantDocumentAnalysis(activePage.elements),
    [activePage.elements],
  );
  const {
    cancelPaperVectorRefinement, paperVectorRefinementAbortRef, paperVectorRefinementActiveRef, paperVectorRefinementBusy,
    paperVectorRefinementClientRef, paperVectorRefinementEngineEpochRef, paperVectorRefinementRequestSequenceRef,
    paperVectorRefinementRunIdRef, pathBooleanAbortRef, pathBooleanActiveRef, pathBooleanBusy, pathBooleanClientRef,
    pathBooleanRunIdRef, setPaperVectorRefinementBusy, setPathBooleanBusy,
  } = useStudioVectorOperationRuntime({
    activePageId: activePage.id,
    announceRef: announceDrawingShortcutRef,
    masterEditMode,
    pagesHistoryIndex: pagesHi,
  });
  const {
    begin: beginLiveResourceEdit, beginAsync: beginLiveResourceEditAsync, end: endLiveResourceEdit,
  } = studioOfflineHost.createStudioOfflineCapableResourceLeaseController({
    heldResourcesRef: studioLiveHeldResourcesRef,
    mutationGenerationRef: studioLiveMutationGenerationRef,
    pageId: activePage.id,
    pendingMutationRef: studioLivePendingMutationRef,
    reportError: setError,
    reportNotice: setStatusNotice,
    requiresSharedAuthority: workId !== null,
    roomRef: studioLiveRoomRef,
    runtimeRef: studioCrdtSceneRuntimeRef,
  });
  const {
    autosaveDocumentLeadership, autosaveDocumentLeaseRef, autosaveLeadershipGuardRef, autosaveOpfsSessionRef,
    autosaveSqliteStoreRef, handleStudioCrdtAuthoritativeSaveBarrierChange, handleStudioCrdtDocumentChange,
    handleStudioLiveEditSafetyChange, handleStudioLiveRoomChange,
  } = useStudioCollaborationWiring({
    authorizedWorkAssetScopeId,
    autosaveKey,
    cancelStudioLiveGesturePreviewRef,
    collaborationAccessRef,
    collaborationDocumentLocked,
    editorMountedRef,
    markStudioDocumentChanged,
    pages,
    pagesHiRef,
    pagesHistoryRef,
    publishStudioCrdtSceneTransitionRef,
    rebaseStudioHistoryJournal,
    setError,
    setPagesHistoryState,
    setStudioCrdtAuthoritativeBarrierGeneration,
    setStudioCrdtDocument,
    setStudioCrdtReconciledDocument,
    setStudioLiveEditsDurablyProtected,
    sharedDocument,
    studioAuthUserId,
    studioCrdtAuthoritativeSaveBarrierRef,
    studioCrdtDocument,
    studioCrdtDocumentRef,
    studioCrdtOperationSyncReady,
    studioCrdtSceneRuntimeRef,
    studioLiveCommentEventHandlerRef,
    studioLiveCommentRoomUnsubscribeRef,
    studioLiveGesturePreviewAdapter,
    studioLiveGesturePreviewLifecycleGenerationRef,
    studioLiveHeldResourcesRef,
    studioLiveMutationGenerationRef,
    studioLivePendingMutationRef,
    studioLiveRoomRef,
    studioWorkAssetAdmissionCoordinator,
  });
  useStudioSaveSyncSignalWiring({
    store: saveSyncStore,
    autosaveKey,
    leadership: autosaveDocumentLeadership,
    activePageId: activePage.id,
    activePageLabel: pageDisplayName(activePage, activePageIndex),
  });
  // 신규 캔버스(작업ID/리믹스 없음)에서는 페이지 리뷰 잠금이 편집 차단에 개입하지 않도록 스코프를 분리한다.
  const reviewBoundPage = workId !== null || remixId !== null;
  const pageEditLocked = reviewBoundPage && isPageReviewLocked(activePage.review);
  const persistLeadershipAllowsDraw = studioAutosaveLeadershipAllowsLocalEdit(
    autosaveDocumentLeadership,
  );
  const activePageMutationLocked =
    pageEditLocked ||
    collaborationDocumentLocked ||
    !persistLeadershipAllowsDraw;
  const activeSurfaceReviewLocked =
    collaborationDocumentLocked || (pageEditLocked && !masterEditMode);
  useLayoutEffect(() => runStudioWorkAssetObservationEffect({
    activePageId: activePage.id, pages, authorizedWorkAssetScopeId, studioCrdtDocument,
    studioWorkAssetHydrator, setStudioWorkAssetLimitExceeded, setStudioWorkAssetReferences,
  }), [
    activePage.id, pages, authorizedWorkAssetScopeId, setStudioWorkAssetLimitExceeded,
    setStudioWorkAssetReferences, studioCrdtDocument, studioWorkAssetHydrator,
  ]);
  useLayoutEffect(() => {
    const runtime = studioCrdtSceneRuntimeRef.current;
    if (!studioCrdtDocument || sourceHydrationPending || !runtime) return;
    return runtime.bindFrontierReconciliation({
      document: studioCrdtDocument,
      runtimeRef: studioCrdtSceneRuntimeRef,
      mountedRef: editorMountedRef,
      pagesHistoryRef, pagesHiRef,
      revisionRef: studioRevisionProjectGenerationRef,
      accessRef: collaborationAccessRef,
      hydrator: studioWorkAssetHydrator,
      workId: authorizedWorkAssetScopeId ?? null,
      reportError: setError,
      rebase: rebaseStudioHistoryJournal,
      setHistory: setPagesHistoryState,
      setReconciled: setStudioCrdtReconciledDocument,
    });
  }, [
    authorizedWorkAssetScopeId,
    collaborationAccessRef,
    editorMountedRef,
    pagesHiRef,
    pagesHistoryRef,
    rebaseStudioHistoryJournal,
    setPagesHistoryState,
    setStudioCrdtReconciledDocument,
    sourceHydrationPending,
    studioCrdtDocument,
    studioCrdtSceneRuntimeRef,
    studioRevisionProjectGenerationRef,
    studioWorkAssetHydrator,
  ]);
  useLayoutEffect(() => {
    runStudioWorkAssetHydrationReconcileEffect({
      studioCrdtDocument, sourceHydrationPending, studioWorkAssetHydrator,
      studioWorkAssetReferences, studioCrdtSceneRuntimeRef, pagesHistoryRef,
      pagesHiRef, rebaseStudioHistoryJournal, setPagesHistoryState,
    });
  }, [
    pagesHiRef, pagesHistoryRef, rebaseStudioHistoryJournal, setPagesHistoryState,
    sourceHydrationPending, studioCrdtDocument, studioCrdtSceneRuntimeRef,
    studioWorkAssetHydrator, studioWorkAssetHydrationRevision, studioWorkAssetReferences,
  ]);
  // useCallback: 렌더 중 호출되는 메시지 헬퍼 — memo 자식(메뉴바/툴벨트)의 prop 안정성 유지.
  const collaborationLockMessage = useCallback(
    () =>
      describeStudioCollaborationLock({
        collaborationOperationSyncPending,
        documentReloadRequired,
        sharedDocument,
        sourceHydrationPending,
        studioTeamCommentCapabilities,
        workHydrated,
        workHydrationFailed,
      }),
    [
      collaborationOperationSyncPending,
      documentReloadRequired,
      sharedDocument,
      sourceHydrationPending,
      studioTeamCommentCapabilities,
      workHydrated,
      workHydrationFailed,
    ],
  );
  function collaborationRoleLabel(): string {
    return labelStudioCollaborationRole(sharedDocument?.role);
  }
  function ensureSharedDocumentAvailableForExport(): boolean {
    if (!sourceHydrationPending && !collaborationDocumentUnavailable) return true;
    setError(
      sourceHydrationPending
        ? workHydrationFailed
          ? t("studio.hostStatus.exportOriginalOpenFailed", "원본 원고를 열지 못해 내보내기를 차단했어요. 다시 시도해 주세요.")
          : "원본 원고를 모두 불러온 뒤 내보낼 수 있어요."
        : workHydrated
        ? "공동 문서를 열지 못해 내보내기를 차단했어요. 다시 불러온 뒤 시도해 주세요."
        : "공동 문서를 불러온 뒤 내보낼 수 있어요."
    );
    return false;
  }
  // 마스터 편집 모드에서는 편집 대상(선택·레이어 패널·속성·commit)이 문서 마스터 요소로 바뀐다(studio-master-page 규약).
  const elements = masterEditMode ? master.elements : activePage.elements;
  useLayoutEffect(() => {
    runStudioBrushR8GrainHydratorEffect({
      studioBrushR8GrainHydrator, authorizedWorkAssetScopeId, pages, pagesHistory,
      pagesHi, extraElements: master.elements,
    });
  }, [authorizedWorkAssetScopeId, master.elements, pages, pagesHi, pagesHistory, studioBrushR8GrainHydrator]);
  // `StudioDrawNode` is intentionally memoized by element identity. Preserve that hot-path for
  // ordinary strokes while rotating only R8 draw references after verified hydration completes.
  const studioBrushR8GrainRenderElements = useMemo(
    () => projectStudioBrushR8GrainRenderElements(
      elements,
      studioBrushR8GrainHydrationRevision
    ),
    [elements, studioBrushR8GrainHydrationRevision]
  );
  const studioBrushR8GrainMasterRenderElements = useMemo(
    () => projectStudioBrushR8GrainRenderElements(
      masterRenderEls,
      studioBrushR8GrainHydrationRevision
    ),
    [masterRenderEls, studioBrushR8GrainHydrationRevision]
  );
  const bg = activePage.bg;
  const bgGrad = activePage.bgGrad;
  const canvasH = activePage.canvasH; const canvasW = studioPageCanvasWidth(activePage);
  const paperGrainKind: PaperGrainKind = normalizeStudioPaperSurfaceSettings(
    activePage.paperSurface,
  ).kind;
  // Keep the process-global paper granulation surface aligned with the active page sheet.
  useEffect(() => {
    setStudioDocumentPaperSurface(
      normalizeStudioPaperSurfaceSettings(activePage.paperSurface),
    );
  }, [activePage.id, activePage.paperSurface]);
  // StudioCuttoonEditor is intentionally compiler-opted-out. Keep the heavyweight canvas
  // projection identity-stable across unrelated editor commits so StudioCanvasViewport.memo can
  // actually bail out instead of repainting the full Konva stage.
  const studioWorkAssetRenderProjection = useMemo(
    () => projectStudioWorkAssetPageForRender<El>({
      pageId: activePage.id,
      elements: activePage.elements, groups: activePage.groups,
      references: studioWorkAssetReferences,
      hydrationRevision: studioWorkAssetHydrationRevision,
      resolveState: (reference) => studioWorkAssetHydrator.get(reference),
    }),
    [
      activePage.elements, activePage.groups,
      activePage.id,
      studioWorkAssetHydrationRevision,
      studioWorkAssetHydrator,
      studioWorkAssetReferences,
    ]
  );
  useLayoutEffect(() => {
    runStudioFilterMaskSurfaceHydratorEffect({
      studioFilterMaskSurfaceHydrator, authorizedWorkAssetScopeId, studioCrdtDocument,
      pages, master, activePageElements: activePage.elements,
    });
  }, [
    activePage.elements, authorizedWorkAssetScopeId, master, pages,
    studioCrdtDocument, studioFilterMaskSurfaceHydrator,
  ]);
  const studioFilterMaskRenderProjection = useMemo(
    () => projectStudioFilterMaskSurfacesForRender<El>({
      elements: studioWorkAssetRenderProjection.elements,
      hydrationRevision: studioFilterMaskHydrationRevision,
      resolveState: (surfaceId) => studioFilterMaskSurfaceHydrator.get(surfaceId),
    }),
    [
      studioFilterMaskHydrationRevision,
      studioFilterMaskSurfaceHydrator,
      studioWorkAssetRenderProjection.elements,
    ]
  );
  const studioCanvasWorkAssetRenderProjection = useMemo(
    () => studioFilterMaskRenderProjection.elements === studioWorkAssetRenderProjection.elements
        ? studioWorkAssetRenderProjection
        : {
            ...studioWorkAssetRenderProjection,
            elements: studioFilterMaskRenderProjection.elements,
          },
    [studioFilterMaskRenderProjection.elements, studioWorkAssetRenderProjection]
  );
  const studioFilterMaskMasterRenderElements = useMemo(
    () => projectStudioFilterMaskSurfacesForRender<El>({
      elements: studioBrushR8GrainMasterRenderElements,
      hydrationRevision: studioFilterMaskHydrationRevision,
      resolveState: (surfaceId) => studioFilterMaskSurfaceHydrator.get(surfaceId),
    }).elements,
    [
      studioBrushR8GrainMasterRenderElements,
      studioFilterMaskHydrationRevision,
      studioFilterMaskSurfaceHydrator,
    ]
  );
  // useCallback: 페이지 목록/패널 memo 자식에서 렌더 중 호출 — prop 안정성 유지.
  const composeWorkAssetPreviewPage = useCallback(
    (page: PageState): PageState => projectStudioWorkAssetPreviewPage({
      page, master, workAssetHydrationRevision: studioWorkAssetHydrationRevision,
      resolveWorkAssetState: (reference) => studioWorkAssetHydrator.get(reference),
      filterMaskHydrationRevision: studioFilterMaskHydrationRevision,
      resolveFilterMaskState: (surfaceId) => studioFilterMaskSurfaceHydrator.get(surfaceId),
    }),
    [master, studioFilterMaskHydrationRevision, studioFilterMaskSurfaceHydrator, studioWorkAssetHydrationRevision, studioWorkAssetHydrator],
  );
  const studioWorkAssetRenderPlaceholders: StudioWorkAssetRenderPlaceholder[] = useMemo(
    () => deriveStudioWorkAssetRenderPlaceholders(studioWorkAssetLimitExceeded, studioWorkAssetRenderProjection.placeholders),
    [studioWorkAssetLimitExceeded, studioWorkAssetRenderProjection.placeholders],
  );
  // 현재 페이지의 색보정(과거 저장본 안전 정규화) + 미리보기용 CSS filter 문자열.
  const pageGrade = useMemo(
    () => normalizePageGrade(activePage.grade),
    [activePage.grade]
  );
  const pageGradeCss = pageGradeToCssFilter(pageGrade);
  const pageGradeActive = !isDefaultPageGrade(pageGrade);
  // 레이어 그룹(폴더) — 과거 저장본 호환 위해 미설정 시 빈 배열.
  const groups = activePage.groups ?? EMPTY_LAYER_GROUPS;
  const animTimeline = useMemo(
    () => normalizeAnimationTimelineDoc(activePage.animTimeline),
    [activePage.animTimeline]
  );
  // 요소 수가 커져도 초안 rAF 리렌더마다 페이지 전체 Map 을 다시 만들지 않는다.
  const elementById = useMemo(() => {
    const map = new Map<string, El>();
    for (const element of elements) map.set(element.id, element);
    return map;
  }, [elements]);
  // 비동기 작업은 현재 원고와 잠금 경계를 다시 확인한다.
  const activeElementsRef = useRef(elements);
  activeElementsRef.current = elements;
  const activeGroupsRef = useRef(groups);
  activeGroupsRef.current = groups;
  const activeSurfaceReviewLockedRef = useRef(activeSurfaceReviewLocked);
  activeSurfaceReviewLockedRef.current = activeSurfaceReviewLocked; const scopedCanvasBoundaryRef = useRef<StudioScopedCanvasBoundary>({ pageId: activePage.id, locked: true });
  function isLatestLayerContentMutationLocked(id: string): boolean {
    if (activeSurfaceReviewLockedRef.current) return true;
    const current = activeElementsRef.current.find((element) => element.id === id);
    return !current || isEffectivelyLocked(current, activeGroupsRef.current);
  }
  const hi = pagesHi;
  const history = pagesHistory;
  // 연속 동작(방향키 미세이동 등)을 한 번의 실행취소로 합치기 위한 키.
  const coalesceKeyRef = useRef<string | null>(null);
  const [webtoonTheme, setWebtoonThemeState] = useState<"classic" | "soft" | "vivid">("soft");
  const setWebtoonTheme = useStudioDocumentMutationSetter(webtoonTheme, setWebtoonThemeState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  // 페이지 단위 백그라운드 및 크기 수정 헬퍼
  const setBg = (newBg: string | ((prev: string) => string)) => {
    const val = typeof newBg === "function" ? newBg(activePage.bg) : newBg;
    updateActivePage({ bg: val });
  };
  const setBgGrad = (newGrad: string[] | null | ((prev: string[] | null) => string[] | null)) => {
    const val = typeof newGrad === "function" ? newGrad(activePage.bgGrad) : newGrad;
    updateActivePage({ bgGrad: val });
  };
  const setCanvasH = (newH: number | ((prev: number) => number)) => {
    const raw = typeof newH === "function" ? newH(activePage.canvasH) : newH;
    return applyStudioArtboardSize({ width: canvasW, height: raw });
  };
  function applyStudioArtboardSize(size: StudioPageCanvasSize): boolean {
    return applyStudioPageCanvasSize({ page: activePage, size, disabled: masterEditMode || activePageMutationLocked || canvasEditingGestureIsOwned(), commit: (patch) => commit(elements, patch), reportError: setError });
  }
  const setPaperGrainKind = (kind: PaperGrainKind) => runStudioSetPaperGrainKind({
    kind, activePagePaperSurface: activePage.paperSurface, markStudioDocumentChanged,
    patchStudioLivingInkMaterial, updateActivePage,
  });
  const setPaperGrainVisible = (visible: boolean) => {
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ paperGrainVisible: visible });
  };
  const applyPaperTintBackground = () => runStudioApplyPaperTintBackground({
    paperGrainKind, markStudioDocumentChanged, updateActivePage,
  });
  function updateActivePage(patch: Partial<Omit<PageState, "id">>) {
    // 마스터 편집 모드의 요소 배열 쓰기(그룹 지정 등)가 페이지 요소를 덮어쓰는 사고를 차단한다(마스터는 그룹 미지원).
    if (masterEditMode && "elements" in patch) return;
    const nextPages = pages.map((p) => (p.id === activePage.id ? { ...p, ...patch } : p));
    commitPages(nextPages);
  }
  const applyGuideColorRef = useRef<(color: string) => void>(() => {});
  applyGuideColorRef.current = (color: string) => {
    if ((activePage.guideColor ?? STUDIO_GUIDE_COLOR_DEFAULT) === color) return;
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ guideColor: studioGuideColorDocumentValue(color) });
  };
  useEffect(() => runStudioGuideColorListenerEffect(applyGuideColorRef), []);
  useEffect(() => {
    setStudioGuideColor(activePage.guideColor);
  }, [activePage.id, activePage.guideColor]);
  const applyGuideLatticeRef = useRef<(lattice: StudioGuideLattice) => void>(() => {});
  applyGuideLatticeRef.current = (lattice: StudioGuideLattice) => {
    if ((activePage.guideLattice ?? "isometric") === lattice) return;
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ guideLattice: studioGuideLatticeForDocument(lattice) });
  };
  useEffect(() => {
    const onGuideLattice = (event: Event) => {
      const detail = (event as CustomEvent<StudioGuideLattice>).detail;
      if (detail === "hex" || detail === "isometric") applyGuideLatticeRef.current(detail);
    };
    window.addEventListener(STUDIO_GUIDE_LATTICE_EVENT, onGuideLattice);
    return () => window.removeEventListener(STUDIO_GUIDE_LATTICE_EVENT, onGuideLattice);
  }, []);
  useEffect(() => {
    setStudioGuideLattice(activePage.guideLattice ?? "isometric");
  }, [activePage.id, activePage.guideLattice]);
  const applyGuideAxisRef = useRef<(axis: StudioRectGridAxis) => void>(() => {});
  applyGuideAxisRef.current = (axis: StudioRectGridAxis) => {
    if ((activePage.guideAxis ?? "both") === axis) return;
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ guideAxis: studioRectGridAxisForDocument(axis) });
  };
  useEffect(() => {
    const onGuideAxis = (event: Event) => {
      const detail = (event as CustomEvent<StudioRectGridAxis>).detail;
      if (detail === "both" || detail === "horizontal" || detail === "vertical") applyGuideAxisRef.current(detail);
    };
    window.addEventListener(STUDIO_RECT_GRID_AXIS_EVENT, onGuideAxis);
    return () => window.removeEventListener(STUDIO_RECT_GRID_AXIS_EVENT, onGuideAxis);
  }, []);
  useEffect(() => {
    setStudioRectGridAxis(activePage.guideAxis ?? "both");
  }, [activePage.id, activePage.guideAxis]);
  // ── 페이지 색보정(그레이드) ──────────────────────────────────────────────
  // 그레이드 슬라이더는 연속 입력이라 저장 중 차단(fail-closed)을 쓰면 드래그가 끊긴다.
  // 대신 저장 중이 아닐 때 조용히 범프해 오토세이브 게이트가 이 커밋을 버리지 않게 한다.
  const patchPageGrade = (patch: Partial<PageGrade>) => {
    tryMarkStudioDocumentChangedQuietly();
    updateActivePage({ grade: normalizePageGrade({ ...pageGrade, ...patch }) });
  };
  const applyPageGrade = (grade: PageGrade) => {
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ grade: normalizePageGrade(grade) });
  };
  const resetPageGrade = () => {
    if (!markStudioDocumentChanged()) return;
    updateActivePage({ grade: undefined });
  };
  // 줌/팬 드래그 상태
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const isPanningRef = useRef(isPanning);
  isPanningRef.current = isPanning;
  const panStartRef = useRef({ scrollLeft: 0, scrollTop: 0, clientX: 0, clientY: 0 });
  // 색맹 시뮬레이션 미리보기 — Stage 에만 SVG feColorMatrix filter 로 라이브 근사(el 데이터 변경 없음).
  const [colorBlindPreview, setColorBlindPreview] = useState<CvdMode>("none");
  // Q 흑백 보기에서 빠져나갈 때 사용자가 보던 색각 미리보기로 복귀한다.
  const colorPreviewBeforeGrayscaleRef = useRef<CvdMode>("none");
  useEffect(() => {
    if (colorBlindPreview !== "grayscale") {
      colorPreviewBeforeGrayscaleRef.current = colorBlindPreview;
    }
  }, [colorBlindPreview]);
  // 그리드 스냅 상태
  const [snapEnabled, setSnapEnabled] = useState(() => appSettings.grids.snapToPixelGrid);
  const [showGrid, setShowGrid] = useState(() => appSettings.grids.showPixelGrid);
  const [gridSize, setGridSize] = useState(() => appSettings.grids.pixelGridSize);
  const [showRulers, setShowRulers] = useState(() => appSettings.grids.showCanvasRulers);
  const [showAlignmentGuides, setShowAlignmentGuides] = useState(
    () => appSettings.grids.showAlignmentGuides
  );
  function setCanvasRulersVisible(next: boolean) {
    runStudioSetGridAppSettingVisible({ field: "showCanvasRulers", next, setLocalVisible: setShowRulers, appSettingsRef, setAppSettings, persistAppSettings });
  }
  function setAlignmentGuidesVisible(next: boolean) {
    runStudioSetGridAppSettingVisible({ field: "showAlignmentGuides", next, setLocalVisible: setShowAlignmentGuides, appSettingsRef, setAppSettings, persistAppSettings });
  }
  function setSnapEnabledVisible(next: boolean | ((prev: boolean) => boolean)) {
    applyStudioSnapEnabledVisible({ next, appSettingsRef, setSnapEnabled, setAppSettings, persistAppSettings });
  }
  function toggleCanvasRulers() {
    const next = !appSettingsRef.current.grids.showCanvasRulers;
    setCanvasRulersVisible(next);
    announceDrawingShortcut(
      next ? "캔버스 px 눈금자 표시 (Alt+Cmd+R)" : "캔버스 px 눈금자 숨김"
    );
  }
  const studioCanvasRulerHandlers = useStudioStableHandlers({
    toggleCanvasRulers,
  });
  const [canvasGuides, setCanvasGuides] = useState<{ horizontal: number[]; vertical: number[] }>({ horizontal: [], vertical: [] });
  // 웹툰 표준폭 가이드(네이버 690·카카오 720…)·세이프영역 표시 토글.
  const [showWebtoonGuides, setShowWebtoonGuides] = useState(false);
  const [webtoonGuides, setWebtoonGuides] = useState<StudioWebtoonGuidesModule | null>(null);
  const ensureWebtoonGuidesLoaded = () => {
    if (webtoonGuides) return;
    void loadStudioWebtoonGuides()
      .then(setWebtoonGuides)
      .catch((err) => {
        console.error("Failed to load studio webtoon guides:", err);
      });
  };
  // 매직 리사이즈 — 선택한 재배치 전략(기본: 정규화 중심 유지). undo/redo 대상 아님(원근자
  // 소실점과 같은 이유로, 이건 "다음 클릭에 어떤 전략을 쓸지"를 고르는 도구 설정일 뿐 —
  // 실제 커밋 대상은 applyMagicResizePreset이 만드는 elements/canvasH 쪽이다).
  const [magicResizeStrategy, setMagicResizeStrategy] = useState<MagicResizeStrategy>(MAGIC_RESIZE_DEFAULT_STRATEGY);
  // 대사 일괄 입력(말풍선 메뉴) — 여러 줄 스크립트를 화자별 말풍선으로 한 번에.
  const [dialogueScript, setDialogueScript] = useState("");
  // 배치된 대사 일괄 편집 패널(코미포식) — 목록 인라인 수정·찾아바꾸기·클릭 선택.
  const [dialogueBatchOpen, setDialogueBatchOpen] = useState(false);
  // 대사 번역(BYOK) — studio-dialogue-translate.ts 통합 상태. false | "translate" | "qa"(현지화 QA) | "review"(대조 검수) | "ocr"(OCR 가져오기).
  const [dialogueTranslateOpen, setDialogueTranslateOpen] = useState<false | "translate" | "qa" | "review" | "ocr">(false);
  // 문서 전체에 지금 "표시 중"인 로케일 — SOURCE_LOCALE(원문)이 기본. switchDialogueLocale로만 바뀐다.
  const [activeDialogueLocale, setActiveDialogueLocale] = useState<string>(SOURCE_LOCALE);
  const [translateTargetLocale, setTranslateTargetLocale] = useState<string>(DIALOGUE_LOCALE_PRESETS[0].code);
  const [translateGlossary, setTranslateGlossary] = useState("");
  const [translateBusy, setTranslateBusy] = useState(false);
  const [translateProgress, setTranslateProgress] = useState<{ done: number; total: number } | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  // 생성된 번역 초안 — "적용" 누르기 전까지는 페이지에 반영되지 않는다(검토·개별 수정 가능).
  const [translateDraft, setTranslateDraft] = useState<Map<string, string> | null>(null);
  // 작업 내역(히스토리) 패널 — 단계 목록 클릭으로 특정 시점 점프(포토샵 히스토리식).
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  const [sceneSnapshotOpen, setSceneSnapshotOpen] = useState(false);
  const [animaticTimelineOpen, setAnimaticTimelineOpen] = useState(false);
  const [productionBibleOpen, setProductionBibleOpen] = useState(false);
  const hybridDccRouteRequested = studioRoute.surface === "dcc";
  const hybridDccRouteAccess = resolveStudioDccRouteAccess({
    collaborationOperationSyncPending,
    documentReloadRequired,
    expectsSharedDocument,
    liveRoom: joinedStudioLiveJam,
    liveRoomEditAuthorityReady: Boolean(
      isRealtimeTeamSession
      && studioLiveParticipant?.role === "editor"
      && studioCrdtOperationSyncReady
    ),
    remixId,
    sharedDocumentAccess: sharedDocument?.access ?? null,
    sharedDocumentCanView: Boolean(sharedDocument?.capabilities.view),
    sharedDocumentStatus: sharedDocument?.status ?? null,
    studioAuthReady,
    studioAuthUserId,
    workHydrated,
    workHydrationFailed,
    workHydrationUnsupportedFormat,
    workId,
  });
  const hybridDccOpen = hybridDccRouteRequested && hybridDccRouteAccess === "allowed";
  const {
    poserVrmOpen, setPoserVrmOpen, characterShaperOpen, setCharacterShaperOpen, poserInitialDataUrl, setPoserInitialDataUrl,
    poserInitialElementId, setPoserInitialElementId, poserSeedPropId, setPoserSeedPropId, openCharacterShaperFromMenu,
  } = useStudioCharacterEditingSession();
  const previousRoutedSurfaceRef = useRef(studioRoute.surface);
  useEffect(() => {
    const previousSurface = previousRoutedSurfaceRef.current;
    previousRoutedSurfaceRef.current = studioRoute.surface;
    if (studioRoute.surface === "brushes") {
      void STUDIO_MOBILE_EDITING_DOCK_UI.loadStudioBrushStudio();
    } else if (studioRoute.surface === "poser") {
      setBg3dOpen(false);
      setCharacterShaperOpen(false);
      setMannequinPoserOpen(false);
      setPoserVrmOpen(true);
    } else if (studioRoute.surface === "character") {
      setBg3dOpen(false);
      setPoserVrmOpen(false);
      setMannequinPoserOpen(false);
      setCharacterShaperOpen(true);
    } else if (studioRoute.surface === "animation") {
      setTimelinePlaying(false);
      setTimelineOpen(true);
    } else if (studioRoute.surface === "comic") {
      setStoryboardGridOpen(true);
    } else if (studioRoute.surface === "canvas") {
      if (previousSurface === "animation") setTimelineOpen(false);
      else if (previousSurface === "comic") setStoryboardGridOpen(false);
      else if (previousSurface === "bg3d") setBg3dOpen(false);
      else if (previousSurface === "poser") setPoserVrmOpen(false);
      else if (previousSurface === "character") setCharacterShaperOpen(false);
    }
  }, [studioRoute.surface, setCharacterShaperOpen, setPoserVrmOpen]);
  const hybridDccReturnFocusRef = useRef<HTMLElement | null>(null);
  const {
    flushHybridDccWorkspacePersistence, hybridDccPersistenceReceipt, hybridDccPersistenceStatus, hybridDccWorkspaceDocumentId,
    hybridDccWorkspaceScope, scheduleHybridDccWorkspacePersistence, scopedHybridDccWorkspace, setHybridDccWorkspaceState,
  } = useStudioHybridDccPersistence({
    autosaveKey,
    hybridDccOpen,
    liveRoomQueryParam,
    studioAuthReady,
    studioAuthUserId,
    workId,
  });
  const captureHybridDccReturnFocus = () => {
    if (typeof document === "undefined") return;
    const active = document.activeElement instanceof HTMLElement
      && document.activeElement !== document.body
      && document.activeElement !== document.documentElement
      ? document.activeElement
      : null;
    hybridDccReturnFocusRef.current = active ?? document.getElementById("main-content");
  };
  // 라우트/내비게이션 절반은 StudioDccWorkbenchRoute가 소유한다(문서 레이아웃 아래). 이 페이지는
  // 접근 판정과 편집기 UI 후크(announcer·포커스 복귀)만 주입하고 콜백을 그대로 아래로 넘긴다.
  const {
    closeHybridDccWorkspace, openHybridDccWorkspace, setHybridDccOpen, setHybridDccWorkbenchMode,
  } = useStudioDccWorkbenchNavigation({
    dccRouteAccess: hybridDccRouteAccess,
    dccRouteRequested: hybridDccRouteRequested,
    onAnnounce: announceDrawingShortcut,
    onBlockedNotice: setStatusNotice,
    onCaptureReturnFocus: captureHybridDccReturnFocus,
    onFlushWorkspacePersistence: flushHybridDccWorkspacePersistence,
    studioRoute,
  });
  const [assetRightsAuditOpen, setAssetRightsAuditOpen] = useState(false);
  const [autoActionsOpen, setAutoActionsOpen] = useState(false);
  const [autoActionSet, setAutoActionSet] = useState<StudioAutoActionSet | null>(null);
  const [autoActionScope, setAutoActionScope] = useState<StudioAutoActionScope>({ kind: "current" });
  const [autoActionSelectedPageIds, setAutoActionSelectedPageIds] = useState<string[]>([currentPageId]);
  const [autoActionPlan, setAutoActionPlan] = useState<StudioAutoActionPlan | null>(null);
  const [autoActionProgress, setAutoActionProgress] = useState<StudioAutoActionExecutionProgress | null>(null);
  const [autoActionBusy, setAutoActionBusy] = useState(false);
  const [autoActionError, setAutoActionError] = useState<string | null>(null);
  const [autoActionStatus, setAutoActionStatus] = useState<string | null>(null);
  const autoActionAbortRef = useRef<AbortController | null>(null);
  // 게시된 작품(workId 존재)을 스튜디오에서 다시 열었을 때 owner-only revision까지 보존한다.
  const [loadedWork, setLoadedWork] = useState<WorkDetail | null>(null);
  const displayLinkedTitleId = workId
    ? sharedDocument
      ? sharedDocument.document.titleId
      : loadedWork?.titleId ?? null
    : linkedTitleId;
  const publishContextSeriesId = workId
    ? sharedDocument
      ? sharedDocument.document.seriesId
      : loadedWork?.seriesId ?? null
    : linkedSeriesId;
  const publishContextChallengeId = workId
    ? sharedDocument
      ? sharedDocument.document.challengeId
      : loadedWork?.challengeId ?? null
    : linkedChallengeId;
  const serverCurrentRevision =
    sharedDocument?.role === "owner" ? sharedDocument.revision : loadedWork?.revision;
  const [characterBibleOpen, setCharacterBibleOpen] = useState(false);
  const [writerRoomOpen, setWriterRoomOpen] = useState(false);
  const [aiProvenanceOpen, setAiProvenanceOpen] = useState(false);
  const {
    writerRoomCanvasPlan, buildAndInsertWriterRoomPages,
  } = useStudioWriterRoomCanvasProjection({
    writerRoomOpen,
    writerRoom,
    characterBible,
    canvasWidth: canvasW,
  });
  const [pageReviewOpen, setPageReviewOpen] = useState(false);
  const [commentsOpen, setCommentsOpenState] = useState(false);
  const [commentsPanelMounted, setCommentsPanelMounted] = useState(false);
  const [studioCommentThreadSession, dispatchStudioCommentThreadSession] = useReducer(
    reduceStudioCommentThreadSession,
    undefined,
    createStudioCommentThreadSessionState
  );
  const studioCommentThreadSessionRef = useRef(studioCommentThreadSession);
  studioCommentThreadSessionRef.current = studioCommentThreadSession;
  const [studioCommentThreadPopoverTarget, setStudioCommentThreadPopoverTarget] =
    useState<StudioCommentThreadPopoverTarget | null>(null);
  const setCommentsOpen = useCallback((next: Parameters<typeof setCommentsOpenState>[0]) => {
    // Keep the lazy rail mounted after its first open so failed request ids and drafts survive a
    // close/reopen cycle. A direct `false` before first use still avoids loading the chunk.
    if (typeof next === "function" || next) setCommentsPanelMounted(true);
    if (next === false) {
      setStudioCommentThreadPopoverTarget(null);
      dispatchStudioCommentThreadSession({ type: "session.close", reason: "explicit" });
    }
    setCommentsOpenState(next);
  }, []);
  const [studioCommentFocusRequest, setStudioCommentFocusRequest] = useState<{
    threadId: string;
    requestId: number;
  } | null>(null);
  const studioCommentFocusRequestSequenceRef = useRef(0);
  function requestStudioCommentThreadFocus(threadId: string): void {
    setStudioCommentFocusRequest({
      threadId,
      requestId: ++studioCommentFocusRequestSequenceRef.current,
    });
  }
  const [studioCommentPinsHidden, setStudioCommentPinsHiddenState] = useState(false);
  const studioCommentPinsHiddenRef = useRef(studioCommentPinsHidden);
  studioCommentPinsHiddenRef.current = studioCommentPinsHidden;
  function setStudioCommentPinsHidden(next: SetStateAction<boolean>): void {
    const resolved = typeof next === "function"
      ? next(studioCommentPinsHiddenRef.current)
      : next;
    studioCommentPinsHiddenRef.current = resolved;
    setStudioCommentPinsHiddenState(resolved);
    persistStudioUiBooleanPreference("comment-pins-hidden", resolved);
  }
  const [sharedDocumentNotice, setSharedDocumentNotice] = useState<string | null>(null);
  const [teamPanelOpen, setTeamPanelOpen] = useState(false);
  const [followingStudioSessionId, setFollowingStudioSessionId] = useState<string | null>(null);
  const [productionInsightsOpen, setProductionInsightsOpen] = useState(false);
  const [publicationOperationsOpen, setPublicationOperationsOpen] = useState(false);
  const studioTeamCommentsWorkId =
    workHydrated && workId && studioAuthUserId
      ? workId
      : null;
  // Server-owned review comments never enter the persisted work document. The panel/overlay gets
  // a projection that keeps pre-server document comments as explicitly read-only archive rows.
  // 의도된 변경(2026-08, B-06): 투영 본문은 studio-page-comments-runtime.ts 로 추출 — memo 는
  // 원본 deps 그대로 유지한 채 순수 빌더에 위임한다.
  const studioCommentViewDocument = useMemo(
    () => buildStudioCommentViewDocument({
      studioComments,
      studioTeamComments,
      studioTeamCommentsWorkId,
    }),
    [studioComments, studioTeamComments, studioTeamCommentsWorkId]
  );
  const studioCommentViewDocumentRef = useRef(studioCommentViewDocument);
  studioCommentViewDocumentRef.current = studioCommentViewDocument;
  const studioLegacyCommentThreadIdSet = useMemo(
    () => buildStudioLegacyCommentThreadIdSet({
      studioCommentThreads: studioComments.threads,
      studioTeamCommentThreads: studioTeamComments.threads,
      studioTeamCommentsWorkId,
    }),
    [studioComments.threads, studioTeamComments.threads, studioTeamCommentsWorkId]
  );
  useEffect(() => runStudioTeamCommentsRefreshEffect({
    studioTeamCommentsWorkId, studioTeamCommentOperationScopeRegistryRef,
    studioTeamCommentMutationFlightRef, studioTeamCommentReadFlightRef,
    studioTeamCommentReanchorFlightRef, studioTeamCommentReanchorQueueRef,
    studioTeamCommentLiveTargetSequenceRef, studioTeamCommentLiveRefreshFlightRef,
    studioTeamCommentsLoadGenerationRef, studioTeamCommentRefreshSessionRef,
    studioTeamCommentsScopeRef, studioTeamCommentActivitySequenceRef,
    studioTeamCommentReadSequenceRef, setStudioTeamCommentsState,
    setStudioTeamUnreadCommentIds, setStudioTeamCommentCapabilities,
    setStudioCommentSyncError, setStudioTeamCommentsSyncing,
    projectFailedMessage: () => translateNow("studio.hostStatus.teamCommentsProjectFailed", "팀 댓글 전체 기록을 안전하게 투영하지 못했어요."),
    loadFailedMessage: () => translateNow("studio.hostStatus.teamCommentsLoadFailed", "팀 댓글을 불러오지 못했어요."),
  }), [
    setStudioCommentSyncError, setStudioTeamCommentCapabilities, setStudioTeamCommentsState,
    setStudioTeamCommentsSyncing, setStudioTeamUnreadCommentIds,
    studioTeamCommentActivitySequenceRef, studioTeamCommentLiveRefreshFlightRef,
    studioTeamCommentLiveTargetSequenceRef, studioTeamCommentMutationFlightRef,
    studioTeamCommentOperationScopeRegistryRef, studioTeamCommentReadFlightRef,
    studioTeamCommentReadSequenceRef, studioTeamCommentReanchorFlightRef,
    studioTeamCommentReanchorQueueRef, studioTeamCommentRefreshSessionRef,
    studioTeamCommentsLoadGenerationRef, studioTeamCommentsScopeRef, studioTeamCommentsWorkId,
  ]);
  useEffect(() => {
    if (commentsOpen) {
      studioTeamCommentRefreshSessionRef.current?.request("panel-open");
    }
  }, [commentsOpen, studioTeamCommentRefreshSessionRef]);
  // 의도된 변경(2026-08, B-06): 라이브 새로고침 큐 본문(refresh/queue)은
  // studio-page-comments-runtime.ts 로 추출 — 시퀀스 프론티어·세대 가드 계약은 그대로다.
  const {
    refreshStudioTeamComments, queueStudioTeamCommentLiveRefresh,
  } = createStudioTeamCommentLiveRefreshRuntime({
    currentStudioTeamCommentOperationContext,
    editorMountedRef,
    setStudioCommentSyncError,
    setStudioTeamCommentsState,
    setStudioTeamUnreadCommentIds,
    studioTeamCommentActivitySequenceRef,
    studioTeamCommentLiveRefreshFlightRef,
    studioTeamCommentLiveTargetSequenceRef,
    studioTeamCommentOperationScopeRegistryRef,
    studioTeamCommentReadSequenceRef,
    studioTeamCommentRefreshSessionRef,
    studioTeamCommentsLoadGenerationRef,
    studioTeamCommentsScopeRef,
  });
  studioLiveCommentEventHandlerRef.current = queueStudioTeamCommentLiveRefresh;
  useEffect(() => {
    if (!collaborationDocumentLocked) return;
    // 역할이 편집자에서 열람자로 바뀐 직후에도 이미 열린 로컬 편집 패널이 상태를 바꾸지 못하게 한다.
    setMasterEditMode(false);
    setMasterPanelOpen(false);
    setCharacterBibleOpen(false);
    setProductionBibleOpen(false);
    setWriterRoomOpen(false);
    setPublicationOperationsOpen(false);
    setPublishPreflightOpen(false);
    setPublishPackageOpen(false);
    setDialogueBatchOpen(false);
    setDialogueTranslateOpen(false);
  }, [collaborationDocumentLocked, setMasterEditMode, setMasterPanelOpen]);
  useEffect(() => {
    runStudioSyncSelectedPageIdsEffect({
      pages, currentPageId, autoActionScope, setAutoActionSelectedPageIds, setAutoActionScope,
    });
  }, [autoActionScope, currentPageId, pages]);
  useEffect(() => {
    setAutoActionPlan(null);
    setAutoActionProgress(null);
  }, [autoActionScope, autoActionSet, pages]);
  useEffect(() => {
    const abortRef = autoActionAbortRef;
    return () => abortRef.current?.abort();
  }, []);
  const taskWorkspaceId = studioTaskWorkspaceId(studioRoute.documentWorkspace, uiDensityMode);
  const currentWorkspaceOwnerScope = studioWorkspaceOwnerScope(studioAuthUserId);
  const [workspacePersistence, setWorkspacePersistence] = useState<StudioWorkspaceLoadResult>(() => ({
    state: applyStudioTaskWorkspace(createStudioWorkspaceDefaultState(studioAuthUserId), taskWorkspaceId),
    ownerScope: currentWorkspaceOwnerScope,
    source: "default",
    status: "session-only",
    failure: null,
  }));
  const workspaceRuntimeRef = useRef<StudioWorkspacePersistenceRuntime | null>(null);
  const workspaceHydrationGenerationRef = useRef(0);
  const workspaceDirtyRevisionRef = useRef(0);
  const [workspaceSyncNotice, setWorkspaceSyncNotice] = useState<string | null>(null);
  const [workspaceMenuEpoch, setWorkspaceMenuEpoch] = useState(0);
  const workspaceState = workspacePersistence.state;
  const [studioDrawingClarityBaseline, setStudioDrawingClarityBaseline] = useState<StudioDrawingClarityBaseline | null>(null);
  const [drawingLayoutRestorePoint, setDrawingLayoutRestorePoint] = useState<{
    ownerScope: string;
    layout: StudioWorkspaceLayout;
  } | null>(null);
  // 관측한 입력은 다음 배치 적용에만 쓴다. 그리다 다른 입력을 잡아도 현재 도크는 움직이지 않는다.
  // 화면을 역캡처할 기기축은 아래 적용 상태가 소유하며, 포인터 관측만으로 렌더를 예약하지 않는다.
  const workspaceDevicePointerTypeRef = useRef<string | null>(null);
  const [workspaceControlSide, setWorkspaceControlSide] = useState<StudioMobileControlSide>(() =>
    resolveStudioWorkspaceControlSide(
      workspaceState,
      workspaceState.liveLayout,
      resolveStudioWorkspaceDeviceKind(readStudioWorkspaceDeviceSignalsFromGlobals(null))
    )
  );
  function currentStudioWorkspaceDeviceKind(): StudioWorkspaceDeviceKind | null {
    return resolveStudioWorkspaceDeviceKind(
      readStudioWorkspaceDeviceSignalsFromGlobals(workspaceDevicePointerTypeRef.current)
    );
  }
  // 현재 화면에 실제 적용한 기기로 역캡처한다. 마지막 입력 기기를 쓰면 pen 도크가 mouse의
  // 저자 배치로 저장되거나, 아직 적용하지 않은 기기 override를 덮어쓸 수 있다.
  const [workspaceDeviceKind, setWorkspaceDeviceKind] =
    useState<StudioWorkspaceDeviceKind | null>(() =>
      resolveStudioWorkspaceDeviceKind(readStudioWorkspaceDeviceSignalsFromGlobals(null))
    );
  useEffect(() => {
    const recordPointerType = (event: PointerEvent) => {
      const pointerType = event.pointerType || null;
      if (workspaceDevicePointerTypeRef.current === pointerType) return;
      workspaceDevicePointerTypeRef.current = pointerType;
    };
    globalThis.addEventListener("pointerdown", recordPointerType, { passive: true, capture: true });
    return () =>
      globalThis.removeEventListener("pointerdown", recordPointerType, { capture: true });
  }, []);
  // Toggling the thumb-side preference is itself an application of handedness, so re-resolve here
  // too. A device override still wins: a left-handed pen-display grip is a deliberate per-device
  // choice, not something the owner-wide preference should silently undo.
  const workspaceMobileControlSide = workspaceState.mobileControlSide;
  const workspaceLiveLayout = workspaceState.liveLayout;
  const syncWorkspaceControlSide = useEffectEvent(() => {
    setWorkspaceControlSide(
      resolveStudioWorkspaceControlSide(
        workspaceState,
        workspaceLiveLayout,
        currentStudioWorkspaceDeviceKind()
      )
    );
  });
  useEffect(() => {
    syncWorkspaceControlSide();
  }, [workspaceMobileControlSide, workspaceLiveLayout]);
  // 첫 페인트도 기기 오버라이드를 거친다. applyStudioWorkspaceLayout은 전환·소유자 변경·외부 동기화
  // 에서만 도는데, 마운트는 그중 어느 것도 아니다. 이 시드가 없으면 데스크톱에서 저장한 배치가
  // 펜 디스플레이에서 그대로 한 번 그려졌다가 프리셋을 다시 고를 때에야 맞춰진다.
  //
  // 해석 원본은 liveLayout이다 — 접어둔 도크가 새로고침 뒤에도 그대로여야 하고, liveLayout은
  // captureStudioWorkspaceDeviceLayout 덕분에 저자형이라 기기 기하가 섞여 있지 않다.
  const [initialWorkspaceDeviceLayout] = useState(() =>
    resolveStudioWorkspaceDeviceLayout(workspaceState.liveLayout, workspaceDeviceKind)
  );
  // 캔버스 넓게 쓰기 — 좌측 페이지 목록·우측 속성 패널을 접어 캔버스 폭을 키운다(데스크톱).
  const canvasWidePanelRestoreRef = useRef({
    left: initialWorkspaceDeviceLayout.desktop.leftPanelOpen,
    right: initialWorkspaceDeviceLayout.desktop.rightPanelOpen,
  });
  const [leftPanelOpen, setLeftPanelOpen] = useState(
    initialWorkspaceDeviceLayout.desktop.leftPanelOpen
  );
  const [rightPanelOpen, setRightPanelOpen] = useState(
    initialWorkspaceDeviceLayout.desktop.rightPanelOpen
  );
  const [forceLeftPanelOpen, setForceLeftPanelOpen] = useState(false);
  const [forceRightPanelOpen, setForceRightPanelOpen] = useState(false);
  const [inspectorLayout, setInspectorLayout] = useState<StudioInspectorLayout>(() =>
    workspaceState.liveLayout.inspector
  );
  const [pendingSaveIntent, setPendingSaveIntent] = useState<"draft" | "published" | null>(null);
  const [drawingPaletteLayout, setDrawingPaletteLayout] =
    useState<StudioDrawingPaletteLayout>(
      () => workspaceState.liveLayout.drawingPalettes
    );
  // A focused artist may open one brush panel without changing their saved layout or mode.
  const [focusBrushDockOwner, setFocusBrushDockOwner] = useState<string | null>(null);
  const focusBrushDockOpen = uiDensityMode === "focus"
    && focusBrushDockOwner === currentWorkspaceOwnerScope;
  useEffect(() => {
    setFocusBrushDockOwner(null);
  }, [uiDensityMode, currentWorkspaceOwnerScope]);
  const [drawingPaletteDragging, setDrawingPaletteDragging] = useState(false);
  const drawingPaletteDraggingRef = useRef(false);
  const [drawingPaletteCancelEpoch, setDrawingPaletteCancelEpoch] = useState(0);
  const [pendingExternalWorkspaceSync, setPendingExternalWorkspaceSync] =
    useState<PendingStudioWorkspaceSync | null>(null);
  const pendingExternalWorkspaceSyncRef =
    useRef<PendingStudioWorkspaceSync | null>(null);
  const workspaceSyncBaseStateRef = useRef(workspacePersistence.state);
  const workspaceSyncSequenceRef = useRef(0);
  const [workspaceSyncRetryEpoch, setWorkspaceSyncRetryEpoch] = useState(0);
  // 모바일(<lg) 레이아웃: 양쪽 패널을 바텀시트로 띄워 캔버스를 화면 폭에 꽉 채운다.
  const isMobile = useIsMobile();
  const [mobileImmersiveEnabled, setMobileImmersiveEnabled] = useState(() =>
    shouldStartStudioMobileImmersive(studioMobileImmersiveSessionStorage())
  );
  const mobileImmersive = isMobile && mobileImmersiveEnabled;
  const [mobileKeyboardInset, setMobileKeyboardInset] = useState(0);
  useEffect(() => runStudioMobileKeyboardInsetEffect(isMobile, setMobileKeyboardInset), [isMobile]);
  // 모바일에서 열려 있는 바텀시트(페이지 / 속성 / 빠른 브러시 / 브러시 관리). null=캔버스 전체.
  const { mobileSheet, setMobileSheet, scheduleMobileSheet, cancelPendingMobileSheet } = useStudioMobileSheetTransition(
    JSON.stringify([isMobile, currentWorkspaceOwnerScope, workId, remixId, studioRoute.documentId, studioRoute.draftId, currentPageId])
  );
  // 속성 시트는 모바일에서 닫을 때 성능을 위해 언마운트한다. 높이 상태는 오케스트레이터가
  // 소유해야 다시 열어도 사용자가 마지막으로 고른 스냅 단계와 다음 제스처가 이어진다.
  const [mobileInspectorSnap, setMobileInspectorSnap] =
    useState<StudioMobileSheetSnap>("medium");
  function dismissActiveMobileSheet() {
    // 브러시 관리는 브러시 설정에서 한 단계 들어온 화면이므로 모든 닫기 경로가 설정으로
    // 돌아간다. 나머지 시트는 곧바로 캔버스로 복귀한다.
    if (mobileSheet === "brushes") {
      dismissBrushManagerToDraw();
      return;
    }
    setMobileSheet(null);
  }
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [quickActionsAnchor, setQuickActionsAnchor] = useState({ x: 180, y: 320 });
  const [quickActionsPreferences, setQuickActionsPreferences] = useState<StudioQuickActionsPreferences>(() =>
    workspaceState.liveLayout.quickActions
  );
  // CLIP STUDIO식 빠른 액세스는 방사형 퀵 메뉴와 목적이 다르다. 팔레트를 처음 열 때만
  // 모델·명령 카탈로그를 읽고, 사용자별 로컬 키에 명령 ID/보기 설정만 저장한다.
  const [quickAccessPaletteOpen, setQuickAccessPaletteOpen] = useState(false);
  const [quickAccessLaunchPoint, setQuickAccessLaunchPoint] = useState<{ x: number; y: number } | null>(null);
  const [quickAccessPaletteLoading, setQuickAccessPaletteLoading] = useState(false);
  const [quickAccessState, setQuickAccessState] =
    useState<StudioQuickAccessState | null>(null);
  const [quickAccessIntegration, setQuickAccessIntegration] =
    useState<StudioQuickAccessIntegrationModule | null>(null);
  const quickAccessIntegrationRef =
    useRef<StudioQuickAccessIntegrationModule | null>(null);
  const quickAccessRuntimeLoadRef =
    useRef<Promise<StudioQuickAccessIntegrationModule> | null>(null);
  const quickAccessLoadedOwnerScopeRef = useRef<string | null>(null);
  const quickAccessOwnerScopeRef = useRef(currentWorkspaceOwnerScope);
  const quickAccessLoadEpochRef = useRef(0);
  const quickAccessPersistenceWarningRef = useRef(false);
  quickAccessOwnerScopeRef.current = currentWorkspaceOwnerScope;
  quickAccessIntegrationRef.current = quickAccessIntegration;
  const {
    changeStudioQuickAccessState, resetStudioQuickAccessPersonalKit,
  } = useStudioQuickAccessPersonalKitBridge({
    userId: studioAuthReady ? studioAuthUserId : null,
    ownerScope: currentWorkspaceOwnerScope,
    state: quickAccessState,
    runtimeRef: quickAccessIntegrationRef,
    loadedOwnerScopeRef: quickAccessLoadedOwnerScopeRef,
    ownerScopeRef: quickAccessOwnerScopeRef,
    persistenceWarningRef: quickAccessPersistenceWarningRef,
    setPersistenceWarning: (next) => { quickAccessPersistenceWarningRef.current = next; },
    setState: setQuickAccessState,
    onStatus: announceDrawingShortcut,
  });
  function loadStudioQuickAccessIntegration(): Promise<StudioQuickAccessIntegrationModule> {
    if (!quickAccessRuntimeLoadRef.current) {
      quickAccessRuntimeLoadRef.current = import("./studio-quick-access-integration")
        .catch((error: unknown) => {
          quickAccessRuntimeLoadRef.current = null;
          throw error;
        });
    }
    return quickAccessRuntimeLoadRef.current;
  }
  function showLoadedStudioQuickAccessPalette(): void {
    setQuickActionsOpen(false);
    setMobileSheet(null);
    setMenu(null);
    setColorWheelOpen(false);
    setQuickAccessPaletteOpen(true);
  }
  async function openStudioQuickAccessPalette(): Promise<void> {
    await runStudioOpenQuickAccessPalette({
      currentWorkspaceOwnerScope, quickAccessIntegration, quickAccessState,
      quickAccessLoadedOwnerScopeRef, quickAccessLoadEpochRef, quickAccessOwnerScopeRef,
      quickAccessIntegrationRef, quickAccessPersistenceWarningRef,
      loadStudioQuickAccessIntegration, showLoadedStudioQuickAccessPalette,
      setQuickAccessPaletteLoading, setQuickAccessIntegration, setQuickAccessState,
      announceDrawingShortcut,
      loadFailedMessage: t("studio.hostStatus.quickAccessLoadFailed", "빠른 액세스를 불러오지 못했어요. 다시 시도해 주세요"),
    });
  }
  function toggleStudioQuickAccessPalette(): void {
    if (quickAccessPaletteOpen) {
      setQuickAccessPaletteOpen(false);
      return;
    }
    void openStudioQuickAccessPalette();
  }
  useEffect(() => {
    runStudioQuickAccessScopeResetEffect({
      quickAccessLoadedOwnerScopeRef, currentWorkspaceOwnerScope, quickAccessLoadEpochRef,
      quickAccessPersistenceWarningRef, setQuickAccessPaletteOpen, setQuickAccessPaletteLoading,
      setQuickAccessState, resetStudioQuickAccessPersonalKit,
    });
  }, [currentWorkspaceOwnerScope, resetStudioQuickAccessPersonalKit]);
  const pagesSheetRef = useRef<HTMLDivElement>(null);
  const propsSheetRef = useRef<HTMLElement>(null);
  const drawSheetRef = useRef<HTMLDivElement>(null);
  const brushManagerSheetRef = useRef<HTMLDivElement>(null);
  const colorVisionSheetRef = useRef<HTMLElement>(null);
  const brushManagerReturnFocusRef = useRef<HTMLElement>(null);
  const mobileBrushDockButtonRef = useRef<HTMLButtonElement>(null);
  const mobileInspectorSelectionReturnFocusRef = useRef(false);
  const mobileInspectorNoFallbackReturnFocusRef = useRef<HTMLButtonElement>(null);
  const previousModalMobileSheetForReturnFocusRef = useRef<StudioMobileSheet>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const studioRootRef = useRef<HTMLDivElement>(null);
  const previousMobileSheetRef = useRef<typeof mobileSheet>(null);
  const mobileSheetAutofocusTargetRef = useRef<"default" | "publish-title">("default");
  function dismissBrushManagerToDraw() {
    runStudioDismissBrushManagerToDraw({ setMobileSheet, drawSheetRef, brushManagerReturnFocusRef });
  }
  function openBrushManager(launcher: HTMLElement) {
    brushManagerReturnFocusRef.current = launcher;
    setMobileSheet("brushes");
  }
  function changeInspectorLayout(next: StudioInspectorLayout) {
    setInspectorLayout(next);
    // 탭마다 독립적인 짧은 작업면처럼 느껴지도록 이전 장문 패널의 스크롤 위치를 이어받지 않는다.
    globalThis.requestAnimationFrame?.(() => propsSheetRef.current?.scrollTo({ top: 0 }));
  }
  function selectInspectorRoute(route: StudioInspectorRoute) {
    setInspectorLayout((current) => navigateStudioInspector(current, route));
  }
  function openInspectorRoute(
    route: StudioInspectorRoute,
    mobileSheetTarget: StudioMobileSheet | null = isMobile ? "props" : null
  ) {
    openStudioInspectorRouteSurface({
      editor: studioRootRef.current, route, mobileSheetTarget, selectRoute: selectInspectorRoute,
      setRightPanelOpen: setRightPanelOpenWithOverride, scheduleMobileSheet,
      setSelectionReturnFocus: (value) => { mobileInspectorSelectionReturnFocusRef.current = value; },
    });
  }
  // 데스크톱으로 넘어가면 열린 바텀시트를 닫아 다시 모바일로 줄였을 때 시트가 떠 있지 않게 한다.
  useEffect(() => {
    if (!isMobile) {
      setMobileSheet(null);
      setQuickActionsOpen(false);
    }
  }, [isMobile, setMobileSheet]);
  const modalMobileSheet =
    isMobile && mobileSheet !== "draw" ? mobileSheet : null;
  const modalMobileSheetRef =
    modalMobileSheet === "pages"
      ? pagesSheetRef
      : modalMobileSheet === "brushes"
        ? brushManagerSheetRef
        : modalMobileSheet === "color-vision"
          ? colorVisionSheetRef
          : propsSheetRef;
  useStudioModalSheet({
    activeKey: modalMobileSheet,
    dialogRef: modalMobileSheetRef,
    fallbackReturnFocusRef:
      modalMobileSheet === "props" && mobileInspectorSelectionReturnFocusRef.current
        ? mobileInspectorNoFallbackReturnFocusRef
        : mobileBrushDockButtonRef,
    onDismiss: dismissActiveMobileSheet,
    resolveInitialFocus: (dialog) => {
      const preferredTarget =
        modalMobileSheet === "props" &&
        mobileSheetAutofocusTargetRef.current === "publish-title"
          ? titleInputRef.current
          : null;
      mobileSheetAutofocusTargetRef.current = "default";
      return preferredTarget ?? dialog.querySelector<HTMLElement>("[data-autofocus]");
    },
    resolveReturnFocus: () => {
      if (modalMobileSheet === "color-vision") {
        return studioRootRef.current?.querySelector<HTMLElement>(
          '[data-studio-color-vision-trigger="true"]'
        ) ?? null;
      }
      if (modalMobileSheet !== "brushes") return null;
      const rememberedLauncher = brushManagerReturnFocusRef.current;
      if (rememberedLauncher?.isConnected) return rememberedLauncher;
      return drawSheetRef.current?.querySelector<HTMLButtonElement>(
        '[data-studio-brush-manager-launcher="true"]'
      ) ?? findStudioBrushManagerLauncher(studioRootRef.current);
    },
    rootRef: studioRootRef,
  });
  useLayoutEffect(() => {
    runStudioMobileInspectorReturnFocusEffect({
      previousModalMobileSheetForReturnFocusRef, modalMobileSheet,
      mobileInspectorSelectionReturnFocusRef, isMobile, mobileSheet, studioRootRef,
      mobileWorkspaceToggleSelector: '[data-studio-mobile-workspace-toggle="true"]',
    });
  }, [isMobile, mobileSheet, modalMobileSheet]);
  // 브러시 설정은 캔버스를 보며 조절하는 비모달 시트다. 포커스 루프와 배경 inert는 적용하지
  // 않되, 열고 닫을 때만 진입점과 트리거를 보존해 키보드 사용자가 숨은 시트에 남지 않게 한다.
  useLayoutEffect(() => runStudioDrawSheetFocusEffect({
    isMobile, mobileSheet, previousMobileSheetRef, drawSheetRef, mobileBrushDockButtonRef,
  }), [isMobile, mobileSheet]);
  // 데스크톱: 캔버스와 도구 패널 너비를 드래그(또는 키보드)로 조절하는 스플리터.
  const viewportPanelBounds = useStudioViewportPanelBounds();
  const leftResize = useResizable({
    initial: initialWorkspaceDeviceLayout.desktop.leftPanelWidth,
    min: STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.minimum,
    max: viewportPanelBounds.maxLeftPanelWidth,
    edge: "right",
  });
  const rightResize = useResizable({
    initial: initialWorkspaceDeviceLayout.desktop.rightPanelWidth,
    min: STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum,
    max: viewportPanelBounds.maxRightPanelWidth,
    edge: "left",
  });
  const leftResizeSetWidthRef = useRef(leftResize.setWidth);
  const rightResizeSetWidthRef = useRef(rightResize.setWidth);
  leftResizeSetWidthRef.current = leftResize.setWidth;
  rightResizeSetWidthRef.current = rightResize.setWidth;
  const [pageGradePanelOpen, setPageGradePanelOpen] = useState(false);
  const [menuSession, setMenuSession] = useState<StudioMenuSessionState>(
    EMPTY_STUDIO_MENU_SESSION
  );
  const menuSessionRef = useRef(menuSession);
  menuSessionRef.current = menuSession;
  const menu = menuSession.toolMenu;
  const exportMenuOpen = menuSession.appMenu === "export";
  const projectActionsOpen = menuSession.appMenu === "project";
  function setMenu(update: SetStateAction<StudioMenu | null>): void {
    setMenuSession((current) => {
      const next = typeof update === "function" ? update(current.toolMenu) : update;
      return next === null
        ? reduceStudioMenuSession(current, { type: "tool-menu.close" })
        : reduceStudioMenuSession(current, { type: "tool-menu.open", menu: next });
    });
  }
  function setExportMenuOpen(update: SetStateAction<boolean>): void {
    setMenuSession((current) =>
      reduceStudioAppMenuOpenUpdate(current, "export", update)
    );
  }
  function setProjectActionsOpen(update: SetStateAction<boolean>): void {
    setMenuSession((current) =>
      reduceStudioAppMenuOpenUpdate(current, "project", update)
    );
  }
  function closeStudioMenusForWorkspace(source: StudioWorkspaceLayoutSource): void {
    setMenuSession((current) =>
      reduceStudioMenuSession(current, {
        type: "workspace.layout-applied",
        source,
      })
    );
  }
  // 모니터 전체화면(Fullscreen API) — 창작 스튜디오만 스크린 전체로.
  const [isFullscreen, setIsFullscreen] = useState(false);
  // 브라우저 창 최대화 — OS 전체화면이 아니라 브라우저 뷰포트(탭 유지)를 꽉 채운다.
  const [maximized, setMaximized] = useState(false);
  // 캔버스만 보기 — 브라우저 전체화면 권한 없이도 작업 제목·상단 툴바·양쪽 도크를 모두
  // 접어 펜 태블릿/큰 모니터에서 실제 드로잉 앱처럼 작업면을 쓴다. 원래 패널 배치는
  // 건드리지 않는 일시적 프레젠테이션 상태라 종료하면 사용자의 작업공간이 그대로 돌아온다.
  const [canvasOnlyMode, setCanvasOnlyMode] = useState(false);
  useStudioCanvasOnlyViewport({ isMobile, mobileImmersive, maximized, canvasOnlyMode, setMaximized, setCanvasOnlyMode });
  // 전체화면/브라우저 맞춤은 저장된 작업공간을 바꾸지 않는 일시적인 프레젠테이션 상태다.
  // 패널 열림 상태 자체를 덮어쓰면 ESC로 돌아왔을 때 사용자가 만든 레이아웃이 사라지고,
  // 작업공간이 뜻하지 않게 "수정됨"으로 표시되므로 렌더링 가시성만 별도로 계산한다.
  const panelLayout = resolveStudioWorkspacePanelLayoutVisibility({
    isMobile,
    isFullscreen,
    maximized,
    mobileImmersive,
    canvasOnlyMode,
    uiDensityMode,
    activeWorkspaceId: workspaceState.activeWorkspaceId,
    leftPanelOpen,
    rightPanelOpen,
    forceLeftPanelOpen,
    forceRightPanelOpen,
  });
  const {
    presentationPanelsHidden, densityShowsStatusRail, visibleLeftPanelOpen, visibleRightPanelOpen,
  } = panelLayout;
  const leftPanelOpenRef = useRef(leftPanelOpen);
  const rightPanelOpenRef = useRef(rightPanelOpen);
  const visibleLeftPanelOpenRef = useRef(visibleLeftPanelOpen);
  const visibleRightPanelOpenRef = useRef(visibleRightPanelOpen);
  const presentationPanelsHiddenRef = useRef(presentationPanelsHidden);
  leftPanelOpenRef.current = leftPanelOpen;
  rightPanelOpenRef.current = rightPanelOpen;
  visibleLeftPanelOpenRef.current = visibleLeftPanelOpen;
  visibleRightPanelOpenRef.current = visibleRightPanelOpen;
  presentationPanelsHiddenRef.current = presentationPanelsHidden;
  const { setLeftPanelOpenWithOverride, setRightPanelOpenWithOverride } =
    useStudioWorkspacePanelOpenOverrides({
      canvasWidePanelRestoreRef,
      leftPanelOpenRef,
      rightPanelOpenRef,
      setForceLeftPanelOpen,
      setForceRightPanelOpen,
      setLeftPanelOpen,
      setRightPanelOpen,
    });
  const toggleCanvasWideMode = useCallback(() => {
    runStudioToggleCanvasWideMode({
      presentationPanelsHiddenRef, leftPanelOpenRef, rightPanelOpenRef, visibleLeftPanelOpenRef,
      visibleRightPanelOpenRef, canvasWidePanelRestoreRef, setLeftPanelOpenWithOverride, setRightPanelOpenWithOverride,
    });
  }, [setLeftPanelOpenWithOverride, setRightPanelOpenWithOverride]);
  const { left: compactCanvasDockLeft, right: compactCanvasDockRight } =
    resolveStudioWorkspaceCanvasDockInsets({
      leftPanelWidth: leftResize.width,
      rightPanelWidth: rightResize.width,
      uiDensityMode,
      toolbarView: appSettings.toolbar.view,
      visibleLeftPanelOpen,
      visibleRightPanelOpen,
    });
  // useMemo: 렌더마다 새 정규화 객체가 메뉴바 memo 자식(작업공간 메뉴)을 재렌더시키지 않게.
  //
  // 화면 기하를 그대로 담지 않고 captureStudioWorkspaceDeviceLayout으로 되돌린다. 화면은 기기
  // 오버라이드가 적용된 모습이라, 그걸 liveLayout.desktop에 그대로 넣으면 폰에서 한 번 연 것만으로
  // 데스크톱 도크가 접힌 채 굳는다. 기기별 조정은 기기 슬롯에, 저자 기하는 desktop에 남긴다.
  // 이 덕분에 liveLayout은 항상 저자형(authored-form)이고, 자동 저장·dirty 비교·메뉴 저장이 모두
  // 같은 형태를 주고받는다.
  function changeDrawingPaletteDragging(next: boolean) {
    drawingPaletteDraggingRef.current = next;
    setDrawingPaletteDragging(next);
  }
  function cancelDrawingPaletteDrag() {
    if (!drawingPaletteDraggingRef.current) return;
    drawingPaletteDraggingRef.current = false;
    setDrawingPaletteDragging(false);
    setDrawingPaletteCancelEpoch((current) => current + 1);
  }
  const viewportPanelMemory = useStudioViewportPanelMemory({
    viewportWidth: viewportPanelBounds.viewportWidth, ownerScope: currentWorkspaceOwnerScope,
    initialDesktop: initialWorkspaceDeviceLayout.desktop, initialDrawingPalettes: workspaceState.liveLayout.drawingPalettes,
    leftPanelOpen, rightPanelOpen, leftPanelWidth: leftResize.width, rightPanelWidth: rightResize.width,
    leftDragging: leftResize.dragging, rightDragging: rightResize.dragging, drawingPaletteDragging, drawingPaletteLayout,
    setLeftPanelOpenWithOverride, setRightPanelOpenWithOverride, leftResizeSetWidthRef, rightResizeSetWidthRef,
    setDrawingPaletteLayout, cancelDrawingPaletteDrag,
  });
  const liveWorkspaceLayout = useMemo(
    () =>
      captureStudioWorkspaceDeviceLayout(
        workspaceState.liveLayout,
        normalizeStudioWorkspaceLayout(
          {
            inspector: inspectorLayout,
            desktop: viewportPanelMemory.authoredDesktop,
            drawingPalettes: viewportPanelMemory.authoredDrawingPalettes,
            quickActions: quickActionsPreferences,
          },
          workspaceState.liveLayout
        ),
        workspaceDeviceKind
      ),
    [workspaceDeviceKind, inspectorLayout, viewportPanelMemory.authoredDesktop, viewportPanelMemory.authoredDrawingPalettes, quickActionsPreferences, workspaceState.liveLayout]
  );
  const workspacePersistenceRef = useRef(workspacePersistence);
  const liveWorkspaceLayoutRef = useRef(liveWorkspaceLayout);
  workspacePersistenceRef.current = workspacePersistence;
  liveWorkspaceLayoutRef.current = liveWorkspaceLayout;
  function applyStudioWorkspaceLayout(
    layout: StudioWorkspaceLayout,
    workspaceId?: StudioWorkspaceId,
    source: StudioWorkspaceLayoutSource = "switch",
    clearSyncNotice = true,
  ) {
    cancelDrawingPaletteDrag();
    // Applying a profile is the one moment its device overrides are consulted. The authored profile
    // is left untouched; only what reaches the screen (and therefore the live layout) adapts, so an
    // artist who saved a workspace on a desktop still gets that workspace back on a desktop.
    const deviceKind = currentStudioWorkspaceDeviceKind();
    const presented = resolveStudioWorkspaceDeviceLayout(layout, deviceKind);
    setWorkspaceDeviceKind(deviceKind);
    const preserveSaveStep = (source === "owner-hydration" || source === "owner-scope-change") && pendingSaveIntent !== null;
    const preserveOpenInspector = preserveSaveStep || (source === "owner-hydration" && mobileSheet === "props");
    if (!preserveOpenInspector) setInspectorLayout(presented.inspector);
    setForceLeftPanelOpen(false);
    canvasWidePanelRestoreRef.current = { left: presented.desktop.leftPanelOpen, right: presented.desktop.rightPanelOpen };
    setLeftPanelOpenWithOverride(presented.desktop.leftPanelOpen);
    if (!preserveOpenInspector) setRightPanelOpenWithOverride(presented.desktop.rightPanelOpen);
    if ((source === "owner-scope-change" || source === "owner-hydration") && uiDensityMode === "focus") {
      setForceLeftPanelOpen(false);
      setForceRightPanelOpen(false);
    }
    leftResizeSetWidthRef.current(presented.desktop.leftPanelWidth);
    rightResizeSetWidthRef.current(presented.desktop.rightPanelWidth);
    setWorkspaceControlSide(
      resolveStudioWorkspaceControlSide(workspacePersistenceRef.current.state, layout, deviceKind)
    );
    setDrawingPaletteLayout(presented.drawingPalettes);
    viewportPanelMemory.onWorkspaceLayoutApplied(presented, source);
    setQuickActionsPreferences(presented.quickActions);
    if (!preserveSaveStep && source !== "owner-hydration") setMobileSheet(null);
    setQuickActionsOpen(false);
    closeStudioMenusForWorkspace(source);
    if (workspaceId && (studioRoute.surface === "canvas" || ["switch", "reload", "active-workspace-delete"].includes(source))) applyStudioWorkspaceLaunchSurface(workspaceId);
    if (clearSyncNotice) setWorkspaceSyncNotice(null);
    globalThis.requestAnimationFrame?.(() => propsSheetRef.current?.scrollTo({ top: 0 }));
  }
  const { persistStudioWorkspaceState } = useStudioPageWorkspacePersistence({
    taskWorkspaceId, applyStudioWorkspaceLayout, currentWorkspaceOwnerScope, drawingPaletteDragging, drawingPaletteDraggingRef, leftResize,
    liveWorkspaceLayout, liveWorkspaceLayoutRef, pendingExternalWorkspaceSync, pendingExternalWorkspaceSyncRef, rightResize,
    setPendingExternalWorkspaceSync, setWorkspaceMenuEpoch, setWorkspacePersistence, setStudioDrawingClarityBaseline, setWorkspaceSyncNotice,
    setWorkspaceSyncRetryEpoch, studioAuthUserId, workspaceDirtyRevisionRef, workspaceHydrationGenerationRef, workspacePersistenceRef,
    workspaceRuntimeRef, workspaceSyncBaseStateRef, workspaceSyncRetryEpoch, workspaceSyncSequenceRef,
  });
  const { restoreDrawingWorkbench, undoDrawingWorkbenchRestore } = createStudioDrawingWorkbenchRestoreActions({
    currentWorkspaceOwnerScope, workspacePersistenceRef, liveWorkspaceLayoutRef,
    drawingLayoutRestorePoint, setDrawingLayoutRestorePoint, uiDensityMode, setStudioUiDensity,
    persistStudioWorkspaceState, applyStudioWorkspaceLayout, announceDrawingShortcut,
  });
  const persistStudioWorkspaceStateFromEffect = useEffectEvent(
    persistStudioWorkspaceState,
  );
  // 프리셋은 보존하고 liveLayout만 저장한다. 패널 폭은 pointerup 최종값만 기록한다.
  const {
    ownerScope: workspacePersistenceOwnerScope, state: workspacePersistenceState, failure: workspacePersistenceFailure,
  } = workspacePersistence;
  useEffect(() => runStudioWorkspacePersistEffect({
    currentWorkspaceOwnerScope, workspaceRuntimeRef,
    workspacePersistence: {
      ownerScope: workspacePersistenceOwnerScope,
      state: workspacePersistenceState,
      failure: workspacePersistenceFailure,
    },
    studioDrawingClarityBaseline,
    studioRootRef, leftDragging: leftResize.dragging, rightDragging: rightResize.dragging,
    drawingPaletteDragging, pendingExternalWorkspaceSync, inspectorLayout,
    authoredDesktop: viewportPanelMemory.authoredDesktop, authoredDrawingPalettes: viewportPanelMemory.authoredDrawingPalettes,
    quickActionsPreferences, workspaceDeviceKind, persistState: persistStudioWorkspaceStateFromEffect,
  }), [
    currentWorkspaceOwnerScope, drawingPaletteDragging, viewportPanelMemory.authoredDrawingPalettes,
    inspectorLayout, viewportPanelMemory.authoredDesktop, leftResize.dragging,
    pendingExternalWorkspaceSync, quickActionsPreferences, rightResize.dragging,
    studioAuthUserId, studioDrawingClarityBaseline, workspaceDeviceKind, workspacePersistenceFailure,
    workspacePersistenceOwnerScope, workspacePersistenceState,
  ]);
  // 재사용 클립 보관함 — 선택 요소(그룹)를 저장해 다른 컷·회차에서 다시 꺼내 쓴다.
  const [clips, setClips] = useState<StudioClip[]>([]);
  const [, setClipStorageState] = useState<
    "idle" | "loading" | "sqlite" | "memory" | "unavailable"
  >("idle");
  const clipsRef = useRef<StudioClip[]>([]);
  const clipMemoryModeRef = useRef(false);
  const clipHydrationGenerationRef = useRef(0);
  const clipMutationGenerationRef = useRef(0);
  const clipMutationTailRef = useRef<Promise<void>>(Promise.resolve());
  function replaceSavedClips(next: StudioClip[]): void {
    clipsRef.current = next;
    setClips(next);
  }
  useEffect(() => {
    if (pageGradeActive) setPageGradePanelOpen(true);
  }, [pageGradeActive]);
  // 템플릿 및 여백 관리 상태
  const [currentTemplate, setCurrentTemplate] = useState<TemplateSpec | null>(null);
  const [panelGutter, setPanelGutterState] = useState(24);
  const setPanelGutter = useStudioDocumentMutationSetter(panelGutter, setPanelGutterState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [panelSplitRatio, setPanelSplitRatio] = useState(50);
  // 우클릭 컨텍스트 메뉴 상태
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    elId: string | null;
  }>({ visible: false, x: 0, y: 0, elId: null });
  // 미니맵 스크롤 정보 상태. 여기 있는 값은 **정착된** 뷰포트다 — 팬/스크롤 프레임마다
  // 갱신되는 살아 있는 좌표는 아래 scrollViewportStore 가 들고 있고, 프레임 정확도가 필요한
  // 구독자(룰러 바·미니맵 뷰포트 박스)만 그 스토어를 본다. 줌 제스처가 틱마다 setZoom 을
  // 부르지 않는 것과 같은 계약이다(핫패스 탈React).
  const [scrollPos, setScrollPos] = useState<StudioScrollViewport>(STUDIO_SCROLL_VIEWPORT_ORIGIN);
  const scrollPosRef = useRef(scrollPos);
  scrollPosRef.current = scrollPos;
  const scrollViewportStoreRef = useRef<StudioScrollViewportStore | null>(null);
  scrollViewportStoreRef.current ??= createStudioScrollViewportStore();
  const scrollViewportStore = scrollViewportStoreRef.current;
  /** React 에 아직 반영되지 않은 살아 있는 스크롤 좌표(정착 커밋 대기). */
  const pendingScrollCommitRef = useRef<StudioScrollViewport | null>(null);
  const scrollCommitSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushScrollViewportCommitRef = useRef<() => void>(() => {});
  const scrollRafRef = useRef<number | null>(null);
  const updateScrollPosRef = useRef<() => void>(() => {});
  const revokeStudioRasterHandoffRef = useRef<() => void>(() => {});
  // 핫패스 탈React 계약의 런타임 계측점. 의존성 배열이 없으므로 이 컴포넌트가 실제로
  // 다시 렌더된 커밋에서만 실행된다(bail-out 은 세지 않는다). 하네스가 싱크를 미리
  // 심어두지 않았다면 프로퍼티 조회 1회로 끝난다.
  useEffect(() => {
    recordStudioHotPathRender("studio:editor");
  });
  // 임시저장 복구 여부 상태
  const [hasAutosave, setHasAutosave] = useState(false);
  const [autosaveChecked, setAutosaveChecked] = useState(false);
  const [autosaveCheckedDocumentKey, setAutosaveCheckedDocumentKey] = useState<string | null>(null);
  const [autosaveCheckFailed, setAutosaveCheckFailed] = useState(false);
  const [autosaveRetryNonce, setAutosaveRetryNonce] = useState(0), lastAutosaveRetryNonceRef = useRef(0);
  const projectBackupSnapshot = { documentKey: autosaveKey, workHydrated, autosaveChecked, autosaveCheckedDocumentKey, autosaveCheckFailed, hasAutosave };
  const projectBackupUnavailableReason = studioProjectBackupUnavailableReason(projectBackupSnapshot);
  // 최초 로컬 초안과 프로젝트 원고를 보호하며 공동/원격 문서의 기존 권한은 유지한다.
  const initialRecoveryLocalDraft = (Boolean(studioRoute.draftId || (studioRoute.projectId && studioRoute.documentId)) || !(studioRoute.draftId || studioRoute.projectId || studioRoute.documentId)) && !workId && !remixId
    && !expectsSharedDocument && !joinedStudioLiveJam;
  const sharedRecoveryVisit = useStudioSharedRecoveryVisit(
    autosaveKey, studioAuthUserId, workId, sharedDocument?.revision, sharedDocument?.access === "edit",
  );
  const [initialRecoveryChecked, setInitialRecoveryChecked] = useState(false);
  const [initialRecoveryAdmission] = useState(() => createStudioInitialRecoveryAdmission(
    initialRecoveryLocalDraft ? autosaveKey : null,
  ));
  const initialRecoveryReady = !initialRecoveryLocalDraft
    || (initialRecoveryChecked && projectBackupUnavailableReason === null);
  const initialRecoveryBlocked = initialRecoveryAdmission.renderBlocked(autosaveKey, initialRecoveryReady);
  const initialRecoverySessionRevision = useStudioInitialRecoverySessionRevision({
    admission: initialRecoveryAdmission, key: autosaveKey, session: autosaveOpfsSessionRef, leadership: autosaveDocumentLeadership,
  });
  useLayoutEffect(() => {
    initialRecoveryAdmission.commit(autosaveKey, initialRecoveryReady);
  }, [initialRecoveryAdmission, autosaveKey, initialRecoveryReady]);
  const projectBackupReadinessRef = useRef(projectBackupSnapshot);
  useLayoutEffect(() => { projectBackupReadinessRef.current = projectBackupSnapshot; });
  // 동적 내보내기 준비가 끝날 때도 최신 복구 상태와 원래 문서 범위를 다시 확인한다.
  function ensureProjectBackupAvailable(): boolean {
    const reason = studioProjectBackupUnavailableReason(projectBackupReadinessRef.current, autosaveKey);
    if (reason) { setError(reason); return false; }
    return true;
  }
  const autosaveRecoveryCandidateRef = useRef<
    import("./storage/autosave-opfs-session").StudioAutosaveRecoveryCandidate | null
  >(null);
  const [autosaveRestoreBlockedReason, setAutosaveRestoreBlockedReason] = useState<
    "legacy-unversioned" | "work-mismatch" | "revision-mismatch" | null
  >(null);
  // A released opaque stroke can remain outside React history for 200ms while its exact pixels
  // stay on the live surface. Keep that authoritative batch reachable by autosave/pagehide code
  // declared earlier than the rendering pipeline so navigation can never drop the only vector copy.
  const pendingStrokeCommitsRef = useRef<{
    pageId: string;
    strokes: DrawEl[];
    timer: ReturnType<typeof setTimeout> | null;
    retryCount: number;
  } | null>(null);
  const pendingUndoneStrokeCommitsRef = useRef<{
    pageId: string;
    strokes: DrawEl[];
    retryCount: number;
    historyIndex: number;
  } | null>(null);
  const pendingStrokeRealtimeHistory = useStudioRetainedStrokeRealtimeHistory();
  const deferredStrokePostprocessClientRef = useRef<StudioStrokePostprocessWorkerClient | null>(null);
  const deferredStrokePostprocessControllersRef = useRef<Map<string, AbortController>>(new Map());
  useEffect(() => () => {
    for (const controller of deferredStrokePostprocessControllersRef.current.values()) {
      controller.abort();
    }
    deferredStrokePostprocessControllersRef.current.clear();
    deferredStrokePostprocessClientRef.current?.dispose();
    deferredStrokePostprocessClientRef.current = null;
  }, []);
  // Page pending batches cannot represent a document-master edit. Keep an interrupted master
  // pen/mouse mark in its own lifecycle slot so emergency recovery never moves it onto a page.
  const lifecycleMasterStrokeRecoveryRef = useRef<DrawEl | null>(null);
  const persistPendingStrokeEmergencyAutosaveRef = useRef<(
    reason: StudioPendingStrokeDurabilityReason,
    stablePagesOverride?: readonly PageState[],
  ) => void>(() => undefined);
  const recoverActiveStrokeOnUnmountRef = useRef<() => void>(() => undefined);
  // Monotonic generation of the latest browser/server durable snapshot. Pending strokes live
  // outside React history, so lifecycle persistence also checks the pending batch independently.
  const studioLifecycleDurableGenerationRef = useRef(0);
  const studioLifecycleDurablePendingFingerprintRef = useRef("");
  const studioLifecycleBaselineScopeRef = useRef<string | null>(null);
  const syncPendingStrokeSignal = () => saveSyncStore.notePendingFingerprint(studioPendingStrokeFingerprint(pendingStrokeCommitsRef.current));

  // hydration 전에는 기억된 도구도 문서 내용도 모른다 — 시작값은 `select`, 부팅 뒤
  // `useStudioInitialPrimaryTool` 이 한 번만 갈아탄다(ref 는 사용자가 먼저 고른 경우의 방어).
  const [tool, setTool] = useState<Tool>("select");
  const primaryToolActivatedRef = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [studioLayerLiftUi, setStudioLayerLiftUi] =
    useState<StudioLayerLiftUiState>(closedStudioLayerLiftUiState);
  const studioLayerLiftUiRef = useRef(studioLayerLiftUi);
  studioLayerLiftUiRef.current = studioLayerLiftUi;
  const [studioLayerLiftOptions, setStudioLayerLiftOptions] =
    useState<StudioLayerLiftReviewOptions>(
      STUDIO_LAYER_LIFT_DEFAULT_REVIEW_OPTIONS
    );
  // PPT식 드래그 다중선택 — 빈 영역에서 사각형을 끌어 겹치는 요소를 한꺼번에 선택.
  const [marqueeIds, setMarqueeIds] = useState<string[]>([]);
  // Konva 노드의 native mouse/pointer event는 메모된 Viewport를 거쳐 stable handler로
  // 전달된다. 연속 클릭·Shift 토글이 같은 브라우저 task에 들어오면 렌더 클로저보다 이
  // 권위 ref가 먼저 갱신되어야 PPT식 선택 단위가 직전 선택을 잃지 않는다.
  const selectedIdRef = useRef<string | null>(null);
  const marqueeIdsRef = useRef<string[]>([]);
  selectedIdRef.current = selectedId;
  marqueeIdsRef.current = marqueeIds;
  // 그룹 진입(PPT/Figma "그룹 안으로 들어가기") — 더블클릭으로 한 그룹의 내부 편집 모드에 들어가면
  // 그 그룹 자식만 개별 선택되고, Escape/빈 영역 클릭/다른 그룹 선택으로 빠져나온다. 진입 상태는
  // 이산적 클릭에서만 바뀌므로 상태로 두되, 이벤트 핸들러가 같은 렌더 안에서 최신값을 읽도록 ref로
  // 미러링한다(핫패스 규칙: 프레임당 갱신 아님).
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const activeGroupIdRef = useRef<string | null>(null);
  activeGroupIdRef.current = activeGroupId;
  // 마퀴 박스 프리뷰는 상시 마운트된 Konva Rect 를 임페러티브로 갱신한다 — 드래그 프레임마다
  // 페이지가 다시 렌더되지 않는다. 상태는 활성 여부(시작/종료 2회)만 승격한다.
  const [marqueeActive, setMarqueeActive] = useState(false);
  const marqueeRectNodeRef = useRef<Konva.Rect>(null);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  // 다중선택 그룹 이동 — 끄는 노드의 시작·직전 위치로 나머지 선택 노드에 이동량을 함께 적용.
  const groupDragRef = useRef<{
    id: string;
    x0: number;
    y0: number;
    lastX: number;
    lastY: number;
    selectedIds: string[];
    duplicate: boolean;
  } | null>(null);
  // draw 요소는 문서 좌표를 points에 보관하고 Konva wrapper x/y는 라이브 그룹 이동 preview에만
  // 사용한다. 성공 커밋 직후 새 elements가 렌더되기 전에는 wrapper를 먼저 0으로 돌리면 화면이
  // 한 프레임 되감기므로, 커밋한 draw ID와 이전 배열 참조를 보관했다가 다음 layout에서 수렴시킨다.
  const pendingCommittedGroupDrawResetRef = useRef<{
    drawIds: string[];
    sourceElements: El[];
    pageId: string;
    masterEditMode: boolean;
  } | null>(null);
  // 그룹/다중 선택 리사이즈는 child Transformer를 직접 건드리지 않는다. 시작 시점의 선택,
  // 문서 스코프, 요소 참조를 캡처하고 전용 proxy가 끝날 때 모두 그대로인 경우에만 affine
  // 결과를 한 번 커밋한다. 팀 동기화나 다른 입력이 중간에 요소를 바꾸면 전체를 fail-close한다.
  // Escape/포인터 취소는 lease를 직접 반납하지 않고 이 카운터로 proxy의 Konva 제스처를
  // 중단시킨다. renderer close/settle이 성공한 뒤 commit-port finalizer만 ref와 lease를 해제한다.
  const [canvasSelectionResizeCancelSignal, setCanvasSelectionResizeCancelSignal] = useState(0);
  const groupResizeRef = useRef<StudioGroupResizeSession | null>(null);
  // 단일 선택이 생기면 마퀴 다중선택은 해제(상호 배타).
  useEffect(() => {
    if (selectedId) {
      setMarqueeIds((current) => current.length === 0 ? current : []);
    }
  }, [selectedId]);
  // 작업면이 바뀌거나 요소가 제거되면 유효한 ID만 남기되, 다른 컷을 다녀온 뒤 같은 컷으로 복귀하면 직전 활성 레이어를 복원한다.
  useStudioPerSurfaceSelectionContinuity({
    documentScopeKey: autosaveKey,
    activePageId: activePage.id,
    masterEditMode,
    pagesHi,
    selectedId,
    marqueeIds,
    activeElementsRef,
    pendingStrokeCommitsRef,
    selectedIdRef,
    marqueeIdsRef,
    activeGroupIdRef,
    setSelectedId,
    setMarqueeIds,
    setActiveGroupId,
  });
  // Transformer pointer capture 중에 레이어 패널·단축키·원격 동기화가 선택 스코프를 바꾸면
  // transformEnd의 오래된 snapshot을 적용하지 않는다. proxy도 같은 변경으로 unmount/disable되지만
  // Page에서 lease를 먼저 닫아 브라우저 이벤트 순서와 무관하게 안전 경계를 보장한다.
  useEffect(() => {
    const session = groupResizeRef.current;
    if (!session || session.phase !== "active") return;
    const currentIds =
      marqueeIdsRef.current.length > 0
        ? marqueeIdsRef.current
        : selectedIdRef.current
          ? [selectedIdRef.current]
          : [];
    const currentIdSet = new Set(currentIds);
    const selectionStillMatches =
      currentIds.length === session.selectedIds.length &&
      currentIdSet.size === currentIds.length &&
      session.selectedIds.every((id) => currentIdSet.has(id));
    if (
      selectionStillMatches &&
      activePage.id === session.pageId &&
      masterEditMode === session.masterEditMode
    ) {
      return;
    }
    requestCanvasSelectionResizeCancel();
  }, [activePage.id, masterEditMode, marqueeIds, selectedId]);
  // The preview captures the entire composition used by clip/lift eligibility, not only selected
  // element identities. Any immutable document update can move/replace a panel or change stacking
  // while leaving the selected DrawEl untouched, so the whole gesture must fail closed on a new
  // elements snapshot. Inert on the hot path: transient frames never write document state.
  useLayoutEffect(() => {
    if (groupResizeRef.current?.phase !== "active") return;
    requestCanvasSelectionResizeCancel();
  }, [elements]);
  // 그룹 선택 상태 3종을 한 번에 적용하는 어댑터. ref를 동기로 갱신해 같은 렌더 안에서 연달아
  // 발생하는 포인터 이벤트(예: 더블클릭의 2연속 mousedown)도 최신 진입 상태를 읽게 한다.
  function applyGroupSelectionState(next: GroupSelectionState) {
    activeGroupIdRef.current = next.activeGroupId;
    selectedIdRef.current = next.selectedId;
    marqueeIdsRef.current = next.marqueeIds;
    setActiveGroupId(next.activeGroupId);
    setSelectedId(next.selectedId);
    setMarqueeIds(next.marqueeIds);
  }
  function currentCanvasSelectionIds(): string[] {
    if (marqueeIdsRef.current.length > 0) return [...marqueeIdsRef.current];
    return selectedIdRef.current ? [selectedIdRef.current] : [];
  }
  function clearCanvasSelection() {
    applyGroupSelectionState({
      selectedId: null,
      marqueeIds: [],
      activeGroupId: null,
    });
  }
  // 캔버스에서 요소를 클릭/더블클릭했을 때 "그룹 = 하나의 단위"로 선택을 확장한다(PPT/Figma 동작).
  // 순수 로직은 studio-group-selection 이 계산하고 여기서는 상태 적용만 한다.
  function selectElementFromCanvas(
    elementId: string,
    evt?: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
    forceGroupEnter = false,
  ) {
    runStudioSelectElementFromCanvas({
      elementId, evt, forceGroupEnter, elements, groups, selectedIdRef, marqueeIdsRef,
      activeGroupIdRef, applyGroupSelectionState, announceDrawingShortcut,
    });
  }
  /**
   * Active resize target IDs: multi-marquee first, else single selected object.
   * Single draw free-scale uses the same uniform-resize planner as groups (CSP-style).
   */
  function currentCanvasResizeSelectionIds(): string[] {
    const marquee = marqueeIdsRef.current;
    if (marquee.length > 0) return [...marquee];
    const single = selectedIdRef.current;
    return single ? [single] : [];
  }
  function beginCanvasSelectionResize(
    sourceBounds: StudioGroupUniformResizeBounds
  ): boolean {
    if (groupResizeRef.current || groupDragRef.current) return false;
    const selectedIds = currentCanvasResizeSelectionIds();
    const validation = validateStudioSelectionResizeBegin({
      selectedIds,
      currentElements: activeElementsRef.current,
      activeGroups: activeGroupsRef.current,
      sourceBounds,
      activeSurfaceReviewLocked: activeSurfaceReviewLockedRef.current,
    });
    if (!validation.ok) {
      setError(
        activeSurfaceReviewLockedRef.current
          ? collaborationAccessRef.current.locked
            ? collaborationLockMessage()
            : "이 작업면은 검토 잠금 상태예요. 잠금을 해제한 뒤 크기를 조절하세요."
          : t("studio.hostStatus.resizeUnavailable", "크기를 조절할 수 없어요. 선택과 잠금·숨김 상태를 확인하세요.")
      );
      return false;
    }
    if (!beginLiveResourceEdit(selectedIds, "transform")) return false;
    groupResizeRef.current = {
      phase: "active",
      selectedIds,
      sourceBounds: { ...sourceBounds },
      sourceElements: validation.sourceElements,
      sourceDocumentGeneration: studioRevisionProjectGenerationRef.current,
      pageId: currentPageIdRef.current,
      masterEditMode: masterEditModeRef.current,
      mutationTicket: captureStudioMutationTicket(),
    };
    setError(null);
    return true;
  }
  function requestCanvasSelectionResizeCancel() {
    const session = groupResizeRef.current;
    if (!session || session.phase !== "active") return;
    // Seal synchronously before queueing React state. Escape/pointercancel teardown may emit a
    // same-turn transformend before the proxy sees the new signal; that terminal event must find
    // this session non-committable. The renderer still owns the ref/writer lease until its
    // retryable close invokes cancelCanvasSelectionResize below.
    session.phase = "cancel-requested";
    setCanvasSelectionResizeCancelSignal((signal) => signal + 1);
  }
  /** Commit-port finalizer: renderer close/settle is the sole authority allowed to call this. */
  function cancelCanvasSelectionResize() {
    if (!groupResizeRef.current) return;
    groupResizeRef.current = null;
    endLiveResourceEdit();
  }
  function commitCanvasSelectionResize(
    targetBounds: StudioGroupUniformResizeBounds,
    rotationDeg = 0
  ): boolean {
    const session = groupResizeRef.current;
    if (!session || session.phase !== "active") return false;
    session.phase = "settling";
    const currentElements = activeElementsRef.current;
    if (!validateStudioSelectionResizeCommit({
      session,
      currentIds: currentCanvasResizeSelectionIds(),
      currentElements,
      targetBounds,
      rotationDeg,
      documentGeneration: studioRevisionProjectGenerationRef.current,
      currentPageId: currentPageIdRef.current,
      masterEditMode: masterEditModeRef.current,
      activeSurfaceReviewLocked: activeSurfaceReviewLockedRef.current,
      canApplyMutation: canApplyStudioMutation(session.mutationTicket),
    })) {
      setError("크기 조절 중 선택이나 문서가 바뀌어 안전하게 취소했어요.");
      return false;
    }
    const plan = planStudioSelectionTransformCommit({
      elements: currentElements,
      selectedIds: session.selectedIds,
      sourceBounds: session.sourceBounds,
      targetBounds,
      rotationDeg,
      isLocked: (element) => isEffectivelyLocked(element, activeGroupsRef.current),
    });
    if (plan.kind === "unchanged") {
      if (plan.refusal) setError(plan.refusal);
      return false;
    }
    const committed = commit(plan.next);
    if (committed) {
      setError(null);
      announceDrawingShortcut(plan.announcement);
    }
    return committed;
  }
  // 필터 클립보드 — "필터 복사"로 담아 다른 요소에 "붙여넣기"(웹툰 컷 간 룩 통일용).
  const [filterClipboard, setFilterClipboard] = useState<Partial<ImageFilterFields> | null>(null);
  // Magma식 상단 필터 메뉴 — 다이얼로그의 draft는 히스토리/CRDT 밖에서 캔버스에만 투영한다.
  // 선택 이미지는 patchEl 한 번, 벡터 페이지는 원본 보존 합성 ImageEl 한 개로 커밋한다. 취소는
  // preview만 비우므로 어느 경로도 빈 undo 항목이나 임시 레이어를 남기지 않는다.
  const studioFilterSessionIdRef = useRef(0);
  const [studioFilterSession, setStudioFilterSession] = useState<
    | {
        id: number;
        target: "image";
        elementId: string;
        kind: StudioFilterKind;
        initialDraft?: StudioFilterDraft;
        /** Dialog-open snapshot so async mask encoding cannot observe a different selection. */
        selection?: PixelSelection;
      }
    | {
        id: number;
        target: "page-composite";
        elementId: string;
        kind: StudioFilterKind;
        initialDraft?: StudioFilterDraft;
        image: ImageEl & El;
        plan: StudioEditableRasterCopyPlan;
        mutationTicket: StudioEditorMutationTicket;
        pageId: string;
        historyIndex: number;
      }
    | null
  >(null);
  const [studioFilterPreview, setStudioFilterPreview] = useState<StudioFilterPreview | null>(null);
  const [studioBlendPreview, setStudioBlendPreview] = useState<StudioBlendPreview | null>(null);
  const [studioFilterPreparationBusy, setStudioFilterPreparationBusy] = useState(false);
  const [studioFilterApplying, setStudioFilterApplying] = useState(false);
  const studioFilterPreparationRunIdRef = useRef(0);
  const studioFilterPreparationAbortRef = useRef<AbortController | null>(null);
  const pixelMarqueeRasterPreparationRunIdRef = useRef(0);
  const pixelMarqueeRasterPreparationAbortRef = useRef<AbortController | null>(null);
  type PixelSelectionActivationKind =
    | SelectionToolKind
    | "circle"
    | "wand"
    | "quick-select"
    | "color-range";
  type PendingPixelSelectionRasterGesture = StudioPendingPixelSelectionRasterGesture;
  const pendingPixelSelectionRasterGestureRef =
    useRef<PendingPixelSelectionRasterGesture | null>(null);
  const pixelMarqueeRasterPreparationActivationRef = useRef<{
    forceCircle: boolean;
    runId: number;
    tool: SelectionToolKind | "wand" | "quick-select";
  } | null>(null);
  const studioRasterRetouchPreparationRef = useRef<{
    runId: number;
    tool: StudioRasterRetouchGestureTool;
  } | null>(null);
  const pendingRasterRetouchGestureRef =
    useRef<StudioPendingRasterRetouchGesture | null>(null);
  const pendingRasterRetouchCaptureTargetRef = useRef<Element | null>(null);
  const pendingRasterRetouchTargetRef = useRef<{
    frame: SelectionFrame;
    id: string;
  } | null>(null);
  const queuedRasterRetouchReplayRef = useRef<{
    liquifyMode: StudioLiquifyMode;
    pageId: string;
    points: readonly StudioRasterRetouchNormalizedPoint[];
    targetId: string;
    tool: StudioRasterRetouchGestureTool;
  } | null>(null);
  const [rasterRetouchReplayEpoch, requestRasterRetouchReplay] = useReducer(
    (epoch: number) => epoch + 1,
    0,
  );
  const applyQueuedRasterRetouchReplayRef = useRef<(input: {
    liquifyMode: StudioLiquifyMode;
    points: readonly StudioRasterRetouchNormalizedPoint[];
    targetId: string;
    tool: StudioRasterRetouchGestureTool;
  }) => void>(() => undefined);
  const studioFilterApplyBusyRef = useRef(false);
  useEffect(() => runStudioRasterPrepUnmountCleanup({
    studioFilterPreparationRunIdRef, studioFilterPreparationAbortRef,
    pixelMarqueeRasterPreparationRunIdRef, pixelMarqueeRasterPreparationAbortRef,
    pixelMarqueeRasterPreparationActivationRef, setPixelBusy,
    studioRasterRetouchPreparationRef, pendingRasterRetouchGestureRef,
    pendingRasterRetouchTargetRef, queuedRasterRetouchReplayRef,
    pendingRasterRetouchCaptureTargetRef, pendingPixelSelectionRasterGestureRef,
  }), []);
  useEffect(() => {
    void rasterRetouchReplayEpoch;
    runStudioQueuedRasterRetouchReplayEffect({
      queuedRasterRetouchReplayRef, currentPageIdRef, activeElementsRef,
      setError, applyQueuedRasterRetouchReplayRef,
    });
  }, [rasterRetouchReplayEpoch]);
  const [lastStudioFilterDraft, setLastStudioFilterDraft] = useState<StudioFilterDraft | null>(null);
  const [editing, setEditing] = useState<(StudioLetteringEditTarget & { canInsert?: () => boolean }) | null>(null);
  useEffect(() => { setEditing(previous => previous?.pendingText ? null : previous); }, [activePage.id, autosaveKey, masterEditMode, studioAuthUserId]);
  const [pendingLetteringEdit, setPendingLetteringEdit] = useState<{
    elementId: string;
    pageId: string;
  } | null>(null);
  const lastLetteringInsertRef = useRef<
    { kind: "text" } | { kind: "bubble"; variant: BubbleVariant }
  >({ kind: "bubble", variant: "speech" });
  const startEditTextRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  useEffect(() => {
    startEditTextRef.current = startEditText;
  });
  useEffect(() => {
    if (!pendingLetteringEdit) return;
    if (pendingLetteringEdit.pageId !== activePage.id) {
      setPendingLetteringEdit(null);
      return;
    }
    const target = elementById.get(pendingLetteringEdit.elementId);
    if (!target) return;
    setPendingLetteringEdit(null);
    void startEditTextRef.current(target.id);
  }, [activePage.id, elementById, pendingLetteringEdit]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tutorialHubOpen, setTutorialHubOpen] = useState(false);
  const [tutorialInitialId, setTutorialInitialId] = useState<string | null>(null);
  function openFeatureTutorial(tutorialId?: string | null) {
    setTutorialInitialId(tutorialId ?? null);
    setTutorialHubOpen(true);
  }
  /** 튜토리얼 「따라 해보기」— 해당 도구/메뉴를 실제로 연다. */
  function handleTutorialTry(
    action: StudioTutorialTryAction,
    trigger: HTMLButtonElement,
  ) {
    setTutorialHubOpen(false);
    switch (action) {
      case "pen":
        activatePrimaryCanvasTool("draw", "pen");
        announceDrawingShortcut(t("studio.tutorialTry.pen"));
        break;
      case "smart-shape":
        activatePrimaryCanvasTool("draw", "pen");
        setQuickShapeActive(true);
        announceDrawingShortcut(t("studio.tutorialTry.smartShape"));
        break;
      case "bubble":
        setMenu("bubble");
        break;
      case "brush":
        openBrushCatalogFromHelp(trigger);
        announceDrawingShortcut(t("studio.tutorialTry.brush"));
        break;
      case "template":
        setMenu("template");
        break;
      case "layers":
        setLeftPanelOpenWithOverride(true);
        if (uiDensityMode === "focus") setStudioUiDensity("simple");
        announceDrawingShortcut(t("studio.tutorialTry.layers"));
        break;
      case "character":
      case "character-shaper":
        openCharacterShaperFromMenu();
        break;
      case "bg3d":
        openBackground3dFromMenu();
        break;
      case "ai-assist":
        setMenu("aiAssist");
        break;
      case "dialogue":
        setMenu("bubble");
        break;
      case "export":
        setExportMenuOpen(true);
        break;
      case "wet-mix":
        toggleWetMixTool();
        break;
      case "dodge-burn":
        toggleDodgeBurnTool();
        break;
      case "quick-mask":
        if (!quickMaskActive) enterQuickMask();
        break;
      case "mannequin":
        setMannequinPoserOpen(true);
        break;
      case "frame-anim":
        openFrameAnimationForSelected();
        break;
      default:
        break;
    }
  }
  const [drawingShortcutNoticeStore] = useState(createStudioDrawingShortcutNoticeStore);
  const drawingShortcutNotice = useSyncExternalStore(
    drawingShortcutNoticeStore.subscribe,
    drawingShortcutNoticeStore.getSnapshot,
    drawingShortcutNoticeStore.getSnapshot,
  );
  const drawingShortcutNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  function announceDrawingShortcut(message: string) {
    const publishedNotice = drawingShortcutNoticeStore.publish(message);
    if (!publishedNotice) return;
    if (drawingShortcutNoticeTimerRef.current) {
      globalThis.clearTimeout(drawingShortcutNoticeTimerRef.current);
    }
    const timer = globalThis.setTimeout(() => {
      drawingShortcutNoticeStore.clear(publishedNotice.id);
      if (drawingShortcutNoticeTimerRef.current === timer) {
        drawingShortcutNoticeTimerRef.current = null;
      }
    }, 1_400);
    drawingShortcutNoticeTimerRef.current = timer;
  }
  announceDrawingShortcutRef.current = announceDrawingShortcut;
  useEffect(() => () => {
    if (drawingShortcutNoticeTimerRef.current) {
      globalThis.clearTimeout(drawingShortcutNoticeTimerRef.current);
    }
  }, []);
  const toolOperationMemoryState = useStudioToolOperationMemoryState();
  const {
    initialToolOperationMemory, toolOperationMemoryRef, lastQueuedToolOperationMemoryRef, toolOperationMemoryTouchedRef,
  } = toolOperationMemoryState;
  const currentBrushSnapshotRef = useRef<StudioBrushSnapshot | null>(null);
  const applyToolOperationSnapshotRef = useRef<(snapshot: StudioBrushSnapshot) => void>(() => undefined);
  const [color, setColor] = useState(initialToolOperationMemory.paint.color);
  const inspectorColorSampleApplyRef = useRef<((color: string) => void) | null>(null);
  const [pixelArtMode, setPixelArtMode] = useState<StudioPixelArtModeState>(() => createStudioPixelArtMode());
  const [silkGenerativeSpec, setSilkGenerativeSpec] = useState<StudioSilkGenerativeSpec>(
    () => DEFAULT_STUDIO_SILK_GENERATIVE_SPEC,
  );

  // Pixel-art mode product admission (Piskel/Lospec): integer pencil + grid snap + palette lock.
  useEffect(() => {
    if (!pixelArtMode.enabled) return;
    if (pixelArtMode.gridSnap) setSnapEnabled(true);
    if (pixelArtMode.pixelPencil) {
      setTool("draw");
      setDrawMode("pixel");
    }
  }, [pixelArtMode.enabled, pixelArtMode.gridSnap, pixelArtMode.pixelPencil]);
  function applyStudioDrawingColor(next: string) {
    const applyInspectorSample = inspectorColorSampleApplyRef.current;
    inspectorColorSampleApplyRef.current = null;
    if (applyInspectorSample) applyInspectorSample(next);
    else setColor(admitStudioPixelArtStrokeColor(next, pixelArtMode));
  }
  function insertStudioStickyNote(presetId: import("./workspace/sticky-note").StudioStickyNotePresetId) {
    const note = createStudioStickyNoteElement({
      x: 80 + Math.random() * 40,
      y: 120 + Math.random() * 40,
      presetId,
      text: "아이디어",
    });
    // Sticky notes ride the TextEl pipeline; stickyNoteFill is presentation metadata for hosts.
    addEl(note);
  }
  /** Photoshop/CSP foreground-background pair — X swaps. */
  const [secondaryColor, setSecondaryColor] = useState("#ffffff");
  /** View-only horizontal flip for checking drawing balance (CSP). */
  const [canvasFlipH, setCanvasFlipH] = useState(false);
  /** 문서 데이터와 분리된 90° 단위 보기 회전. 내보내기에는 포함하지 않는다. */
  const [canvasRotation, setCanvasRotation] = useState<StudioViewRotation>(0);
  const pendingCanvasRotationScrollRef = useRef<ReturnType<typeof planStudioViewRotationTransition> | null>(null);
  const captureSuppressedViewRef = useRef<StudioViewSnapshot | null>(null);
  /** Magma식 보기 도구 HUD — 캔버스 편집 도구와 독립된 비파괴 뷰 컨트롤이다. */
  const [viewTool, setViewTool] = useState<"zoom" | "rotate" | null>(null);
  /** "나만 숨기기" — 이 클라이언트 화면에서만 숨긴다. 문서(CRDT)에는 반영되지 않아 다른 협업자에게는 그대로 보인다. */
  const [localHiddenElementIds, setLocalHiddenElementIds] = useState<ReadonlySet<string>>(() => new Set());
  const localHiddenElementIdsRef = useRef(localHiddenElementIds);
  localHiddenElementIdsRef.current = localHiddenElementIds;
  const [layerSoloState, setLayerSoloState] = useState(() => EMPTY_STUDIO_LAYER_SOLO_STATE);
  function toggleLocalHidden(id: string) {
    runStudioToggleLocalHidden({ id, layerSoloState, setLayerSoloState, setLocalHiddenElementIds });
  }
  function toggleLayerSolo(id: string) {
    runStudioToggleLayerSolo({
      id, elements, layerSoloState, localHiddenElementIds,
      setLayerSoloState, setLocalHiddenElementIds, announceDrawingShortcut,
    });
  }
  const colorHistoryScope = useSyncExternalStore(
    subscribeStudioColorHistoryScope,
    readStudioColorHistoryScope,
    readStudioColorHistoryScope,
  );
  const { recentColors, ensureRecentColorsLoaded, rememberColor, clearRecentColors } = useStudioRecentColors({
    ownerScope: studioRecentColorOwnerScope({
      workspaceScope: currentWorkspaceOwnerScope,
      scope: colorHistoryScope,
      workId,
    }),
    onPersistenceUnavailable: () => setAppSettingsPersistenceState("session-only"),
  });
  // 저장된 클립 복원 — 클립 메뉴를 열 때만 V12 SQLite repository를 로드해 초기 진입을 가볍게
  // 유지한다. 이전 브라우저 키는 LEGACY_DATA_MIGRATION=FALSE에 따라 자동으로 읽지 않는다.
  useEffect(() => {
    if (menu !== "clip") return;
    if (clipsLoadRef.current) return;
    const generation = ++clipHydrationGenerationRef.current;
    setClipStorageState("loading");
    clipsRepositoryRef.current ??= import("./workspace/saved-clip-sqlite-repository")
      .then(({ getProductStudioSavedClipSqliteRepository }) => getProductStudioSavedClipSqliteRepository());
    clipsLoadRef.current = clipsRepositoryRef.current
      .then((repository) => repository.list())
      .then((loaded) => {
        if (!editorMountedRef.current || generation !== clipHydrationGenerationRef.current || clipMemoryModeRef.current) {
          return;
        }
        replaceSavedClips(loaded);
        setClipStorageState("sqlite");
      })
      .catch((err) => {
        if (!editorMountedRef.current || generation !== clipHydrationGenerationRef.current) return;
        setClipStorageState("unavailable");
        setError(translateNow("studio.hostStatus.clipStorageOpenFailed", { detail: err instanceof Error ? err.message : String(err) }, "SQLite/OPFS 클립 보관함을 열지 못했어요. 기존 저장 키는 자동으로 읽지 않으며 현재 목록은 저장되지 않았어요: {detail}"));
        clipsLoadRef.current = null;
      });
    return () => {
      if (clipHydrationGenerationRef.current === generation) clipHydrationGenerationRef.current += 1;
      clipsLoadRef.current = null;
    };
  }, [editorMountedRef, menu]);
  // 전체화면 상태 동기화 — ESC 등으로 빠져나가도 토글 상태가 맞도록 이벤트로 추적.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => {
      const fs = document.fullscreenElement === studioRootRef.current;
      setIsFullscreen(fs);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  function toggleFullscreen() {
    runStudioToggleFullscreen({ studioRootRef, setCanvasOnlyMode, announceDrawingShortcut });
  }
  // 브라우저 창 최대화 토글 — 저장된 패널 상태는 보존하고 화면에서만 잠시 숨긴다.
  function toggleMaximize() {
    setCanvasOnlyMode(false);
    setMaximized((current) => !current);
  }
  function enterCanvasOnlyMode() {
    runStudioEnterCanvasOnlyMode({
      setIsFullscreen, setMaximized, setMenu, setMobileSheet, setQuickActionsOpen, setCanvasOnlyMode,
    });
  }
  function changeMobileImmersiveMode(enabled: boolean) {
    saveStudioMobileImmersivePreference(studioMobileImmersiveSessionStorage(), enabled);
    setMobileImmersiveEnabled(enabled);
    if (enabled) setMaximized(false);
  }
  // 최대화 상태에서 ESC로 빠져나오면 일시적으로 가렸던 패널이 저장된 레이아웃 그대로 돌아온다.
  useEffect(() => {
    if (!maximized || typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      // 열린 작업공간/내보내기 대화상자가 Escape를 소비했다면 브라우저 맞춤까지 함께
      // 닫지 않는다. 한 번의 키 입력은 사용자가 보고 있는 최상위 레이어만 닫아야 한다.
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        setMaximized(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized]);
  // 캔버스만 보기도 Esc 한 번으로만 종료한다. 모달 등이 이미 Escape를 소비한 경우에는
  // 그 최상위 레이어를 먼저 닫아 예상치 못한 모드 이탈을 막는다.
  useEffect(() => {
    if (!canvasOnlyMode || typeof window === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      setCanvasOnlyMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvasOnlyMode]);
  const [strokeWidth, setStrokeWidthState] = useState(
    initialToolOperationMemory.paint.strokeWidth,
  );
  const [drawMode, setDrawModeState] = useState<DrawMode>("pen");
  // Pixel pencil is intentionally fixed to one device-independent document pixel, but that
  // temporary constraint must never overwrite the artist's last raster/vector brush size.
  // Synchronous refs make rapid keyboard/menu transitions deterministic inside one React batch.
  const strokeWidthRef = useRef(strokeWidth);
  const drawModeRef = useRef<DrawMode>(drawMode);
  const lastNonPixelStrokeWidthRef = useRef(strokeWidth);
  const setStrokeWidth = (update: SetStateAction<number>) => {
    const current = strokeWidthRef.current;
    const requested = typeof update === "function" ? update(current) : update;
    const plan = planStudioStrokeWidthChange({
      drawMode: drawModeRef.current,
      strokeWidth: current,
      lastNonPixelStrokeWidth: lastNonPixelStrokeWidthRef.current,
    }, requested);
    strokeWidthRef.current = plan.strokeWidth;
    lastNonPixelStrokeWidthRef.current = plan.lastNonPixelStrokeWidth;
    setStrokeWidthState(plan.strokeWidth);
  };
  const setDrawMode = (update: SetStateAction<DrawMode>) => {
    const current = drawModeRef.current;
    const next = typeof update === "function" ? update(current) : update;
    const plan = planStudioDrawModeChange({ drawMode: current, strokeWidth: strokeWidthRef.current, lastNonPixelStrokeWidth: lastNonPixelStrokeWidthRef.current }, next);
    drawModeRef.current = plan.drawMode;
    strokeWidthRef.current = plan.strokeWidth;
    lastNonPixelStrokeWidthRef.current = plan.lastNonPixelStrokeWidth;
    setDrawModeState(plan.drawMode);
    setStrokeWidthState(plan.strokeWidth);
  };
  const restoreDrawMode = (next: DrawMode) => {
    const snapshot = resolveRestoredToolOperationSnapshot({ currentOperation: rememberedOperationForDrawMode(drawModeRef.current), nextOperation: rememberedOperationForDrawMode(next), currentSnapshot: currentBrushSnapshotRef.current, memory: toolOperationMemoryRef.current });
    if (snapshot) { currentBrushSnapshotRef.current = snapshot; applyToolOperationSnapshotRef.current(snapshot); }
    setDrawMode(next);
  };
  const [brushOpacity, setBrushOpacity] = useState(
    initialToolOperationMemory.paint.brushOpacity,
  );
  const [brush, setBrush] = useState<string>(initialToolOperationMemory.paint.brushId);
  useEffect(() => { if (brush === "ink-wash--dry-brush") void preloadStudioBrushCatalogSelection(brush); }, [brush]);
  const [activeCatalogBrush, setActiveCatalogBrush] = useState(() => ({
    id: initialToolOperationMemory.paint.sourcePresetId
      ?? initialToolOperationMemory.paint.brushId,
    name: initialToolOperationMemory.paint.sourcePresetName
      ?? BRUSH_PRESETS.find(
        (preset) => preset.id === initialToolOperationMemory.paint.brushId,
      )?.name
      ?? "펜",
    sourcePresetId: initialToolOperationMemory.paint.sourcePresetId,
    sourcePresetName: initialToolOperationMemory.paint.sourcePresetName,
  }));
  // 스탬프 브러시(잉크붓/정밀에어/그레인연필/물맛붓) 튜닝. 브러시 선택 경로에서 기본값을
  // 명시적으로 적용해, 저장 브러시를 불러온 직후 effect가 사용자 값을 덮어쓰지 않게 한다.
  const [stampTuning, setStampTuning] = useState<StudioBrushStampTuning | null>(
    initialToolOperationMemory.paint.stampTuning,
  );
  const { brushSlotsState, commitStudioBrushSlotsMutation } = useStudioBrushQuickSlots({
    announceRef: announceDrawingShortcutRef,
    editorMountedRef,
    ownerScope: studioAuthUserId,
    reportError: setError,
  });
  /** Procreate size/opacity lock + Ibis recent/favorites for built-in brushes. */
  const {
    proDrawPrefs, commitProDrawPrefsMutation, toggleProDrawFavorite,
  } = useStudioProDrawPrefs();
  const [brushCatalogSession, setBrushCatalogSession] = useState<{
    placement: import( "./brush/StudioBrushLibrarySheet").StudioBrushCatalogPlacement;
    trigger: HTMLButtonElement;
  } | null>(null);
  useStudioExclusiveSurfaceSync(historyPanelOpen, setBrushCatalogSession, setHistoryPanelOpen);
  useEffect(() => {
    if (brushCatalogSession !== null) broadcastStudioExclusiveSurfaceOpen("brush-catalog");
  }, [brushCatalogSession]);
  const [drawShape, setDrawShape] = useState<DrawShapeKind>("line");
  const [shapeFill, setShapeFill] = useState(false);
  /**
   * Live pen pressure for status HUD (Concepts/Krita meter) — 외부 스토어로 완전 격리.
   * 실획에서 필압은 프레임마다 변하므로 어떤 양자화로도 setState 를 걸면 StudioPage 전체가
   * 매 프레임 리렌더된다. 구독자는 HUD 미터 자식 컴포넌트 하나뿐이다.
   */
  const liveDrawPressureStoreRef = useRef<StudioLivePressureStore>(null as never);
  liveDrawPressureStoreRef.current ??= { value: null, listeners: new Set() };
  const liveDrawPressureRef = useRef<number | null>(null);
  const liveDrawPressureRafRef = useRef<number>(0);
  const scheduleLiveDrawPressure = (next: number | null) => {
    // 1/32 양자화: HUD 게이지가 구분 못 하는 미세 변화는 통지 자체를 만들지 않는다.
    const quantized = next === null ? null : Math.round(next * 32) / 32;
    if (liveDrawPressureRef.current === quantized && !liveDrawPressureRafRef.current) return;
    liveDrawPressureRef.current = quantized;
    if (liveDrawPressureRafRef.current) return;
    liveDrawPressureRafRef.current = requestAnimationFrame(() => {
      liveDrawPressureRafRef.current = 0;
      const store = liveDrawPressureStoreRef.current;
      if (store.value === liveDrawPressureRef.current) return;
      store.value = liveDrawPressureRef.current;
      for (const listener of store.listeners) listener();
    });
  };
  const [stabilizer, setStabilizer] = useState<number>(
    initialToolOperationMemory.paint.stabilizer
  );
  const [stabilizerMode, setStabilizerMode] = useState<StudioStabilizerMode>(
    initialToolOperationMemory.paint.stabilizerMode
  );
  const [postCorrection, setPostCorrection] = useState<number>(
    initialToolOperationMemory.paint.postCorrection
  );
  const [preserveCorners, setPreserveCorners] = useState<boolean>(
    initialToolOperationMemory.paint.preserveCorners
  );
  const [pressureCurve, setPressureCurve] = useState<number>(
    initialToolOperationMemory.paint.pressureCurve
  );
  const [pressureMinSize, setPressureMinSize] = useState<number>(
    initialToolOperationMemory.paint.pressureMinSize
  );
  const [useVelocityPressure, setUseVelocityPressure] = useState<boolean>(
    initialToolOperationMemory.paint.useVelocityPressure
  );
  const [velocitySensitivity, setVelocitySensitivity] = useState<number>(
    initialToolOperationMemory.paint.velocitySensitivity,
  );
  const [tiltEnabled, setTiltEnabled] = useState<boolean>(
    initialToolOperationMemory.paint.tiltEnabled,
  );
  const [tipAngle, setTipAngle] = useState<number>(
    initialToolOperationMemory.paint.tipAngle,
  );
  const [tipRoundness, setTipRoundness] = useState<number>(
    initialToolOperationMemory.paint.tipRoundness,
  );
  /**
   * 사용자가 브러시 스튜디오에서 고른 엔진 조합. null 이면 브러시 id 의 기본 조합이 쓰인다 —
   * 출하 프리셋이 바이트 단위로 같은 플랜을 유지하는 경로가 바로 이 null 이다.
   */
  const [brushEnginePrograms, setBrushEnginePrograms] =
    useState<StudioBrushEngineProgramSet | null>(null);
  const [brushDynamics, setBrushDynamics] = useState<NormalizedStudioBrushDynamicsSettings>(() =>
    normalizeStudioBrushDynamicsSettings(initialToolOperationMemory.paint.brushDynamics)
  );
  // 데스크톱 관리 패널과 모바일 퀵 선반은 같은 SQLite/OPFS authority를 소비한다. 배열은
  // 화면 projection일 뿐이며 모든 mutation은 아래 product repository를 먼저 commit한다.
  const [savedBrushes, setSavedBrushes] = useState<StudioSavedBrush[]>([]);
  const brushProjectionGenerationRef = useRef(0);
  const commitSavedBrushProjection = useCallback((
    update: SetStateAction<StudioSavedBrush[]>,
  ) => {
    brushProjectionGenerationRef.current += 1;
    setSavedBrushes(update);
  }, []);
  const productBrushRepository = useCallback(
    () => loadStudioBrushLibrarySqliteRepository().then(
      ({ openProductBrushLibraryRepository }) =>
        openProductBrushLibraryRepository(),
    ),
    [],
  );
  const refreshSavedBrushesFromRepository = useCallback(async (
    product?: ProductBrushLibraryRepository,
  ) => {
    const generation = brushProjectionGenerationRef.current + 1;
    brushProjectionGenerationRef.current = generation;
    const authority = product ?? await productBrushRepository();
    const next = await readAllProductBrushes(authority);
    if (brushProjectionGenerationRef.current === generation) {
      setSavedBrushes(next);
    }
    return next;
  }, [productBrushRepository]);
  // 그리기 ▸ 브러시 가져오기 전용 입력. 라이브러리 패널의 컨트롤과 같은 매퍼를 쓰되,
  // 메뉴에서 곧바로 파일 선택기를 열 수 있도록 StudioPage가 입력을 소유한다.
  const brushPackImportInputRef = useRef<HTMLInputElement>(null);
  const [brushPackImporting, setBrushPackImporting] = useState(false);
  const [pendingBrushDeletes, setPendingBrushDeletes] = useState<PendingBrushDelete[]>([]);
  const [pausedBrushDeleteId, setPausedBrushDeleteId] = useState<string | null>(null);
  const brushUndoToastRef = useRef<HTMLDivElement>(null);
  const brushUndoButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => runStudioSavedBrushesHydrationEffect({
    brushProjectionGenerationRef, productBrushRepository, setSavedBrushes, setError,
    openFailedMessage: t("studio.hostStatus.brushLibraryOpenFailed", "브러시 라이브러리를 열지 못했어요. 저장소 권한과 여유 공간을 확인해주세요."),
  }), [productBrushRepository, t]);
  useEffect(() => runStudioPendingBrushDeleteTimerEffect({
    pendingBrushDeletes, pausedBrushDeleteId, setPendingBrushDeletes,
  }), [pausedBrushDeleteId, pendingBrushDeletes]);

  function queueBrushDelete(deleted: DeletedBrushRecord) {
    const pending: PendingBrushDelete = {
      id: crypto.randomUUID(),
      deleted,
      expiresAt: Date.now() + BRUSH_DELETE_UNDO_MS,
    };
    setPendingBrushDeletes((current) => [...current, pending]);
    globalThis.requestAnimationFrame?.(() => brushUndoButtonRef.current?.focus({ preventScroll: true }));
  }

  async function undoBrushDelete(pending: PendingBrushDelete) {
    const { runStudioUndoBrushDelete } = await import("./cuttoon-edit/studio-host-async-actions");
    await runStudioUndoBrushDelete({
      pending, productBrushRepository, refreshSavedBrushesFromRepository,
      setPendingBrushDeletes, setPausedBrushDeleteId, announceDrawingShortcut,
      failureMessage: t("studio.hostStatus.brushDeleteRestoreFailed", "브러시 삭제를 복구하지 못했어요. 저장소 권한과 여유 공간을 확인해주세요."),
    });
  }

  const currentBrushSnapshot: StudioBrushSnapshot = {
    brushId: brush,
    ...(activeCatalogBrush.sourcePresetId
      ? {
          sourcePresetId: activeCatalogBrush.sourcePresetId,
          sourcePresetName: activeCatalogBrush.sourcePresetName ?? activeCatalogBrush.name,
        }
      : {}),
    strokeWidth,
    brushOpacity,
    color,
    stabilizer,
    stabilizerMode,
    postCorrection,
    preserveCorners,
    pressureCurve,
    pressureMinSize,
    useVelocityPressure,
    velocitySensitivity,
    tiltEnabled,
    tipAngle,
    tipRoundness,
    brushDynamics,
    stampTuning,
    enginePrograms: brushEnginePrograms,
  };
  currentBrushSnapshotRef.current = currentBrushSnapshot;
  const activeToolOperation: StudioToolOperation | null = drawMode === "pen"
    ? "paint"
    : drawMode === "eraser"
      ? "erase"
      : null;
  const currentBrushSnapshotPersistenceSignal = JSON.stringify(currentBrushSnapshot);
  if (activeToolOperation && isBrushSnapshotCompatibleWithOperation(activeToolOperation, currentBrushSnapshot)) {
    toolOperationMemoryRef.current = {
      ...toolOperationMemoryRef.current,
      [activeToolOperation]: currentBrushSnapshot,
    };
  }
  // CLIP STUDIO처럼 속성을 수정해도 선택한 사용자 브러시의 정체성은 유지한다.
  // 비동기 기준선 선택·검사·복원 경쟁은 전용 컨트롤러가 소유하고, 이 편집기는 실제
  // 브러시 상태에 트랜잭션을 적용하는 어댑터만 남긴다.
  const brushBaselineController = useStudioBrushBaselineController({
    currentSnapshot: currentBrushSnapshot,
    savedBrushes,
    fallbackSourceName: activeCatalogBrush.name,
    preserveStrokeWidth: proDrawPrefs.sizeLocked,
    preserveBrushOpacity: proDrawPrefs.opacityLocked,
    materializeCatalogSelection: materializeStudioBrushCatalogSelection,
    applyRestoreTransaction: applyBrushDefaultRestoreTransaction,
    announce: announceDrawingShortcut,
  });
  const activeSavedBrushId = brushBaselineController.activeSavedBrushId;

  function applyToolOperationSnapshot(snapshot: StudioBrushSnapshot) {
    applyStudioToolOperationSnapshot({
      snapshot, selectCatalog: (id) => brushBaselineController.selectCatalog(id), setBrush, setActiveCatalogBrush,
      setStrokeWidth, setBrushOpacity, setColor, setStabilizer, setStabilizerMode, setPostCorrection, setPreserveCorners,
      setPressureCurve, setPressureMinSize, setUseVelocityPressure, setVelocitySensitivity, setTiltEnabled,
      setTipAngle, setTipRoundness, setBrushDynamics, setBrushEnginePrograms, setStampTuning,
    });
  }
  applyToolOperationSnapshotRef.current = applyToolOperationSnapshot;
  const { toolOperationMemoryPersistenceDirty, queueToolOperationMemorySaveRef } = useStudioToolOperationMemoryPersistence({
    ...toolOperationMemoryState, activeToolOperation, currentBrushSnapshotPersistenceSignal,
    drawModeRef, currentBrushSnapshotRef, applyToolOperationSnapshotRef,
    announcePersistenceError: (code) => {
      announceDrawingShortcut(
        code === "corrupt"
          ? "저장된 펜·지우개 설정 일부가 손상되어 안전한 기본값으로 복구했어요."
          : t("studio.hostStatus.penEraserSettingsSaveFailed", "펜·지우개 설정을 로컬 SQLite에 저장하지 못했어요. 변경 사항을 유지하고 다시 시도할게요."),
      );
    },
  });

  useStudioMaterialBrushRequest(location.search, applySavedBrush, announceDrawingShortcut);

  function applySavedBrush(saved: StudioSavedBrush) {
    // A saved paint→paint selection is explicit too. SQLite hydration can finish before
    // React renders the state updates below, so publish the selected snapshot immediately.
    toolOperationMemoryTouchedRef.current = true;
    currentBrushSnapshotRef.current = saved;
    brushBaselineController.select({ kind: "saved", brush: saved });
    activatePrimaryCanvasTool(
      "draw",
      resolveStudioBrushPresetDrawMode(saved.brushId),
      true,
    );
    prepareStudioSymmetryForBrush(saved.brushId);
    setBrush(saved.brushId);
    setActiveCatalogBrush({
      id: saved.sourcePresetId ?? saved.brushId,
      name: saved.sourcePresetName
        ?? BRUSH_PRESETS.find((preset) => preset.id === saved.brushId)?.name
        ?? saved.name,
      sourcePresetId: saved.sourcePresetId,
      sourcePresetName: saved.sourcePresetName,
    });
    setStampTuning(saved.stampTuning);
    setStrokeWidth(saved.strokeWidth);
    setBrushOpacity(saved.brushOpacity);
    setColor(saved.color);
    setStabilizer(saved.stabilizer);
    setStabilizerMode(saved.stabilizerMode);
    setPostCorrection(saved.postCorrection);
    setPreserveCorners(saved.preserveCorners);
    setPressureCurve(saved.pressureCurve);
    setPressureMinSize(saved.pressureMinSize);
    setUseVelocityPressure(saved.useVelocityPressure);
    setVelocitySensitivity(saved.velocitySensitivity);
    setTiltEnabled(saved.tiltEnabled);
    setTipAngle(saved.tipAngle);
    setTipRoundness(saved.tipRoundness);
    setBrushDynamics(normalizeStudioBrushDynamicsSettings(saved.brushDynamics));
    setBrushEnginePrograms(saved.enginePrograms ?? null);
    const usedAt = Date.now();
    void productBrushRepository()
      .then(async (product) => {
        const stored = await product.repository.getById(saved.id);
        if (!stored) {
          await refreshSavedBrushesFromRepository(product);
          brushBaselineController.invalidate();
          announceDrawingShortcut("브러시는 적용했지만 다른 탭에서 삭제되어 저장 목록을 새로 맞췄어요.");
          return;
        }
        await product.repository.put({ ...stored, lastUsedAt: usedAt });
        await refreshSavedBrushesFromRepository(product);
      })
      .catch(() => {
        announceDrawingShortcut(t("studio.hostStatus.brushUsageRecordFailed", "브러시는 적용했지만 SQLite 사용 기록을 남기지 못했어요."));
      });
  }

  function applyStudioBrushCatalogSelection(selection: StudioBrushCatalogSelection) {
    // Catalogue identity remains separate from the canonical renderer id. Extended packs carry a
    // complete dynamics snapshot, so saved strokes replay without loading the optional catalogue.
    const applied = applyBrushPresetWithLocks({
      id: selection.runtimeBrushId,
      defaultWidth: selection.defaultWidth,
      defaultOpacity: selection.defaultOpacity,
      ...(selection.operation === "paint" && selection.defaultColor
        ? { defaultColor: selection.defaultColor }
        : {}),
    }, proDrawPrefs, {
      strokeWidth,
      brushOpacity,
      color,
    }, { operation: selection.operation });
    const snapshot = studioBrushCatalogSelectionSnapshot(currentBrushSnapshot, selection, applied);
    toolOperationMemoryTouchedRef.current = true;
    currentBrushSnapshotRef.current = snapshot;
    brushBaselineController.select({ kind: "catalog", selection });
    activatePrimaryCanvasTool(
      "draw",
      selection.operation === "erase" ? "eraser" : "pen",
      true,
    );
    toolOperationMemoryRef.current = rememberStudioToolOperationSnapshot(
      toolOperationMemoryRef.current, selection.operation, snapshot,
    );
    prepareStudioSymmetryForBrush(applied.brushId);
    setBrushEnginePrograms(snapshot.enginePrograms ?? null);
    setBrush(applied.brushId);
    const extendedSource = selection.catalogId !== selection.runtimeBrushId;
    setActiveCatalogBrush({
      id: selection.catalogId,
      name: selection.catalogName,
      sourcePresetId: extendedSource ? selection.catalogId : undefined,
      sourcePresetName: extendedSource ? selection.catalogName : undefined,
    });
    setStampTuning(snapshot.stampTuning);
    setStrokeWidth(applied.strokeWidth);
    setBrushOpacity(applied.brushOpacity);
    if (applied.color !== color) setColor(applied.color);
    setBrushDynamics(snapshot.brushDynamics);
    commitProDrawPrefsMutation(
      (latest) => rememberRecentBrushId(latest, selection.catalogId)
    );
    commitStudioBrushSlotsMutation(
      (prev) => rememberStudioBrushSlot(prev, {
        brushId: applied.brushId,
        ...(extendedSource
          ? {
              sourcePresetId: selection.catalogId,
              sourcePresetName: selection.catalogName,
            }
          : {}),
        ...(selection.brushDynamics
          ? { brushDynamics: normalizeStudioBrushDynamicsSettings(selection.brushDynamics) }
          : {}),
        enginePrograms: snapshot.enginePrograms,
        strokeWidth: applied.strokeWidth,
        brushOpacity: applied.brushOpacity,
        color: snapshot.color,
        stabilizer: snapshot.stabilizer,
      }),
      {
        failureMessage: t("studio.hostStatus.brushRecentSlotSaveFailed", "최근 브러시 슬롯을 SQLite에 저장하지 못했어요."),
      },
    );
  }

  function applyBuiltInBrushPreset(preset: BrushPreset) {
    applyStudioBrushCatalogSelection(studioCoreBrushCatalogSelection(preset));
  }

  function applyBrushDefaultRestoreTransaction(
    transaction: StudioBrushDefaultRestoreTransaction,
    direction: StudioBrushDefaultRestoreDirection,
  ) {
    const values = direction === "undo" ? transaction.before : transaction.after;
    if (!proDrawPrefs.sizeLocked) setStrokeWidth(values.strokeWidth);
    if (!proDrawPrefs.opacityLocked) setBrushOpacity(values.brushOpacity);
    setBrushDynamics(values.brushDynamics);
    setBrushEnginePrograms(values.enginePrograms ?? null);
    setStampTuning(values.stampTuning);
    setStabilizer(values.stabilizer);
    setStabilizerMode(values.stabilizerMode);
    setPostCorrection(values.postCorrection);
    setPreserveCorners(values.preserveCorners);
    setPressureCurve(values.pressureCurve);
    setPressureMinSize(values.pressureMinSize);
    setUseVelocityPressure(values.useVelocityPressure);
    setVelocitySensitivity(values.velocitySensitivity);
    setTiltEnabled(values.tiltEnabled);
    setTipAngle(values.tipAngle);
    setTipRoundness(values.tipRoundness);
    announceDrawingShortcut(
      direction === "undo"
        ? "브러시 기본값 복원을 되돌렸어요."
        : `${transaction.changes.length}개 브러시 설정을 기본값으로 복원했어요.`,
    );
  }

  function toggleBuiltInBrushFavorite(brushId: string) {
    toggleProDrawFavorite(brushId, announceDrawingShortcut);
  }

  /**
   * The catalogue reports its tab/search/density once, as it closes. Persisting is best-effort:
   * failing to remember where the artist was browsing must never surface as an error, so unlike
   * favorites this deliberately does not announce its durability outcome.
   */
  function rememberBuiltInBrushCatalogView(
    view: import( "./brush/StudioBrushLibrarySheet").StudioBrushCatalogRestoredView,
    lane: "paint" | "erase" = drawMode === "eraser" ? "erase" : "paint",
    ownerScope?: string,
  ) {
    if (ownerScope && ownerScope !== currentWorkspaceOwnerScope) return;
    commitProDrawPrefsMutation((latest) =>
      rememberStudioBrushLibraryView(latest, lane, view));
  }

  function toggleBuiltInBrushCatalog(
    placement: import( "./brush/StudioBrushLibrarySheet").StudioBrushCatalogPlacement,
    trigger: HTMLButtonElement
  ) {
    setBrushCatalogSession((current) =>
      current?.placement === placement ? null : { placement, trigger }
    );
  }

  function openBrushCatalogFromHelp(trigger: HTMLButtonElement) {
    activatePrimaryCanvasTool("draw", "pen");
    if (isMobile) {
      setMobileSheet("draw");
      toggleBuiltInBrushCatalog("mobile-sheet", trigger);
      return;
    }
    toggleBuiltInBrushCatalog("desktop-dock", trigger);
  }

  function resolveBrushMenuLauncher(): HTMLButtonElement | null {
    return findStudioBrushMenuLauncher(studioRootRef.current);
  }

  /** 그리기 ▸ 브러시 프리셋 목록 — §15.3 Brush ▸ Preset Browser. */
  function openBrushPresetBrowserFromMenu() {
    activatePrimaryCanvasTool("draw", "pen");
    openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
    afterInspectorCommit(() => {
      const launcher = resolveBrushMenuLauncher();
      if (!launcher) {
        announceDrawingShortcut(t("studio.hostStatus.brushListOpenFailed", "브러시 목록을 열지 못했어요. 오른쪽 패널의 ‘브러시 목록’을 눌러 주세요."));
        return;
      }
      openBrushCatalogFromHelp(launcher);
    });
  }

  function bg3dHistoryScope() {
    return JSON.stringify([studioAuthUserId, studioWorkspaceDocumentIdentity(studioRoute), params.get("version"),
      liveRoomQueryParam ?? (workId || remixId ? null : instantWorkId)]);
  }
  const bg3dHistoryTarget = readStudioBg3dHistoryTarget(location.state);
  function navigateStudio2dSurface(
    surface: Studio2dWorkspaceSurface,
    options?: { readonly force?: boolean; readonly replace?: boolean },
  ) {
    if (studioRoute.surface === surface && options?.force !== true) return;
    const next = studioDocumentToolNavigation(studioRoute, surface, location);
    if (next.back) { navigate(-1); return; }
    const guard = window.history.state;
    const catalogEntry = next.state && guard?.__studioMobileBackDepth === 1 && guard.__studioMobileBackLayer === "modal:catalog";
    navigate(next.href, { replace: options?.replace === true || next.switchTool || Boolean(catalogEntry),
      state: surface === "bg3d" && bg3dInitialElementId
        ? { ...next.state, studioBg3dEditTarget: { scope: bg3dHistoryScope(), pageId: currentPageId, layerId: bg3dInitialElementId } } : next.state });
  }

  /** 그리기 ▸ 브러시 스튜디오 — §15.3 Brush ▸ Brush Studio/Brush DNA. */
  function openBrushStudioFromMenu() {
    navigateStudio2dSurface("brushes");
    void STUDIO_MOBILE_EDITING_DOCK_UI.loadStudioBrushStudio();
    activatePrimaryCanvasTool("draw", "pen");
    openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
    // The section is collapsed by default; the bus opens and reveals it.
    requestStudioInspectorFocus("tool.brush-studio");
  }

  /** 그리기 ▸ 자연 매체 · 안료 — §15.3 Brush ▸ Natural Media/Pigment. */
  function openNaturalMediaBrushesFromMenu() {
    activatePrimaryCanvasTool("draw", "pen");
    openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
    requestStudioInspectorFocus("tool.brush-engines");
  }

  /** 그리기 ▸ 내 브러시 — 저장 라이브러리(가져오기 버튼 포함). */
  function openBrushLibraryFromMenu() {
    activatePrimaryCanvasTool("draw", "pen");
    if (isMobile) {
      const launcher = findStudioBrushManagerLauncher(studioRootRef.current);
      if (launcher) {
        openBrushManager(launcher);
        return;
      }
    }
    openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
    requestStudioInspectorFocus("brush.saved-library");
  }

  /**
   * 그리기 ▸ 브러시 가져오기 — §15.3 Brush ▸ Import SUT/ABR/MYB/KPP.
   *
   * Clicked synchronously inside the menu's own activation so the picker keeps
   * the user gesture, exactly like the PSD and project-archive rows.
   */
  function requestBrushPackImportFromMenu() {
    const input = brushPackImportInputRef.current;
    if (!input) {
      setError(t("studio.hostStatus.brushImportInputNotReady", "브러시 가져오기 입력을 아직 준비하지 못했어요. 잠시 후 다시 시도해 주세요."));
      return;
    }
    input.click();
  }

  /**
   * Menu-side import. Registers only what the mapper can actually draw and reads
   * the parsers' unmapped/warning ledger out loud — the panel's control does the
   * same, so neither entry point can quietly become the lenient one.
   */
  async function handleBrushPackImportFromMenu(event: ChangeEvent<HTMLInputElement>) {
    await runStudioHandleBrushPackImportFromMenu({
      event, openBrushLibraryFromMenu, announceDrawingShortcut, setError,
      setBrushPackImporting, productBrushRepository, refreshSavedBrushesFromRepository,
      loadBrushPackImporter: async () => await import("./brush/studio-brush-pack-import"),
      messages: {
        formatUnknown: t("studio.hostStatus.brushFileFormatUnknown", "브러시 파일 형식을 알아보지 못했어요. .abr, .myb, .kpp, .sut, .sutg, .brushset, .bundle, .json 파일을 선택해 주세요."),
        abrRedirect: t("studio.hostStatus.abrImportRedirect", "ABR 브러시 팩은 ‘내 브러시’의 가져오기에서 변환해요."),
        jsonRedirect: t("studio.hostStatus.brushJsonImportRedirect", "브러시 설정(.json)은 ‘내 브러시’의 가져오기에서 불러와요."),
        noNewItems: t("studio.hostStatus.brushNoNewItems", "브러시 파일에 새로 저장할 항목이 없어요."),
        importFailed: t("studio.hostStatus.brushPresetImportFailed", "브러시 프리셋 파일을 가져오지 못했어요."),
      },
    });
  }

  function closeBuiltInBrushCatalog(
    reason: import( "./brush/StudioBrushLibrarySheet").StudioBrushCatalogCloseReason
  ) {
    runStudioCloseBuiltInBrushCatalog({
      reason, returnTarget: brushCatalogSession?.trigger,
      clearBrushCatalogSession: () => setBrushCatalogSession(null),
      suppressNextToolHintFocus: suppressNextStudioToolHintFocus,
    });
  }

  useEffect(() => {
    if (!brushCatalogSession) return;
    const brushCatalogModeAvailable = drawMode === "pen"
      || (
        drawMode === "eraser"
        && resolveStudioBrushPresetOperation(brush) === "erase"
      );
    const wrongSurface = !brushCatalogModeAvailable || (
      brushCatalogSession.placement === "mobile-sheet"
        ? !isMobile || mobileSheet !== "draw"
        : isMobile || tool !== "draw"
    );
    if (wrongSurface) setBrushCatalogSession(null);
  }, [brush, brushCatalogSession, drawMode, isMobile, mobileSheet, tool]);

  function applyBrushSlot(slot: StudioBrushSlot) {
    const snapshot = studioBrushSlotSelectionSnapshot(currentBrushSnapshot, slot);
    toolOperationMemoryTouchedRef.current = true;
    currentBrushSnapshotRef.current = snapshot;
    brushBaselineController.selectCatalog(slot.sourcePresetId ?? slot.brushId);
    const preset = BRUSH_PRESETS.find((p) => p.id === slot.brushId);
    setBrush(snapshot.brushId);
    setStampTuning(snapshot.stampTuning);
    setBrushDynamics(snapshot.brushDynamics);
    setBrushEnginePrograms(snapshot.enginePrograms ?? null);
    setActiveCatalogBrush({
      id: slot.sourcePresetId ?? slot.brushId,
      name: slot.sourcePresetName
        ?? preset?.name
        ?? slot.brushId,
      sourcePresetId: slot.sourcePresetId,
      sourcePresetName: slot.sourcePresetName,
    });
    setStrokeWidth(snapshot.strokeWidth);
    setBrushOpacity(snapshot.brushOpacity);
    if (snapshot.color !== color) setColor(snapshot.color);
    if (snapshot.stabilizer !== stabilizer) setStabilizer(snapshot.stabilizer);
    activatePrimaryCanvasTool(
      "draw",
      resolveStudioBrushPresetDrawMode(slot.brushId),
      true,
    );
    toolOperationMemoryRef.current = rememberStudioToolOperationSnapshot(
      toolOperationMemoryRef.current, resolveStudioBrushPresetOperation(slot.brushId), snapshot,
    );
    prepareStudioSymmetryForBrush(slot.brushId);
  }

  function applyDynamicsPreset(
    id: StudioBrushDynamicsPresetId,
    settings: NormalizedStudioBrushDynamicsSettings
  ) {
    const preset = BRUSH_PRESETS.find((candidate) => candidate.id === id);
    if (preset) applyBuiltInBrushPreset(preset);
    setBrushDynamics(normalizeStudioBrushDynamicsSettings(settings));
  }
  const drawingShortcutStateRef = useRef({ tool, drawMode, strokeWidth, brushOpacity, brushEnginePrograms });
  drawingShortcutStateRef.current = { tool, drawMode, strokeWidth, brushOpacity, brushEnginePrograms };
  const [symmetryType, setSymmetryType] = useState<"none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval">("none");
  const [symmetryCenterX, setSymmetryCenterX] = useState<number>(() => canvasW / 2);
  const [symmetryCenterY, setSymmetryCenterY] = useState<number>(540);
  const [symmetryRadialCount, setSymmetryRadialCount] = useState<number>(6);
  function prepareStudioSymmetryForBrush(brushId: unknown) {
    if (isStudioBrushEraserAliasId(brushId) && symmetryType !== "none") {
      setSymmetryType("none");
      announceDrawingShortcut("떡지우개의 저농도 지우기를 유지하려고 대칭을 껐어요.");
      return;
    }
    // The sketchpad Mirror brush used to flip the page's symmetry toggle here. It no longer needs
    // to: that brush declares its own symmetry (studio-brush-intrinsic-symmetry) and the stroke
    // records it at pointer-down, so every renderer fans it without touching a setting the artist
    // owns — which also means it no longer leaks onto the next brush they pick, and a saved file
    // can finally reproduce it.
  }
  function changeStudioSymmetryType(
    next: "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval",
  ) {
    if (
      next !== "none"
      && drawMode === "eraser"
      && isStudioBrushEraserAliasId(brush)
    ) {
      announceDrawingShortcut(t("studio.hostStatus.eraserSymmetryUnavailable", "떡지우개는 저농도 합성을 위해 대칭을 함께 사용할 수 없어요."));
      return;
    }
    setSymmetryType(next);
  }
  useEffect(() => {
    if (symmetryType === "silk" && symmetryRadialCount < 6) setSymmetryRadialCount(8);
  }, [symmetryType, symmetryRadialCount]);

  const defaultedDrawingAssistDocument = useMemo(() => {
    const normalized = normalizeStudioDrawingAssistDocument(activePage.drawingAssist, {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
    });
    return activePage.drawingAssist === undefined && appSettings.grids.showIsometricOnDraw
      ? {
          ...normalized,
          isometric: { ...normalized.isometric, active: true },
        }
      : normalized;
  }, [activePage.drawingAssist, appSettings.grids.showIsometricOnDraw, canvasH, canvasW]);
  const [drawingAssistPreview, setDrawingAssistPreview] = useState<{
    pageId: string;
    source: StudioDrawingAssistDocument | undefined;
    document: StudioDrawingAssistDocument;
  } | null>(null);
  const drawingAssistPreviewRef = useRef(drawingAssistPreview);
  drawingAssistPreviewRef.current = drawingAssistPreview;
  const drawingAssistDocument = useMemo(
    () => resolveStudioDrawingAssistPreviewDocument({
      preview: drawingAssistPreview,
      pageId: activePage.id,
      source: activePage.drawingAssist,
      fallback: defaultedDrawingAssistDocument,
      viewport: { canvasWidth: canvasW, canvasHeight: canvasH },
    }),
    [
      activePage.drawingAssist,
      activePage.id,
      canvasH, canvasW,
      defaultedDrawingAssistDocument,
      drawingAssistPreview,
    ]
  );
  const advancedRulers = drawingAssistDocument.advanced;
  useEffect(() => {
    setDrawingAssistPreview(null);
  }, [activePage.id, activePage.drawingAssist]);
  const perspectiveRulerActive = drawingAssistDocument.perspective.active;
  const [quickShapeActive, setQuickShapeActive] = useState(false); // 기본 꺼짐
  const vanishingPoints = drawingAssistDocument.perspective.points;
  const perspectiveEyeLevelY = drawingAssistDocument.perspective.eyeLevelY;
  const perspectiveLockHorizon = drawingAssistDocument.perspective.lockHorizon;
  // drawing 레인 원근 가이드(StudioRulersPanel 1/2/3점 투시 토글) 상태. 패널 콜백
  // (onDrawingPerspectiveGuideChange)이 채우기 전에는 null 이고, 꺼진 동안에는
  // 오버레이 세그먼트가 비고 펜 스냅 세션도 열리지 않아 기존 동작과 동일하다.
  const [drawingPerspectiveGuide, setDrawingPerspectiveGuide] = useState<StudioPerspectiveGuideState | null>(null);
  useEffect(() => {
    const onBg3dPerspectiveSync = (event: Event) => {
      const detail = (event as CustomEvent<{ readonly guideState?: StudioPerspectiveGuideState }>).detail;
      if (detail?.guideState) { setDrawingPerspectiveGuide(detail.guideState); announceDrawingShortcutRef.current("3D 카메라 구도를 2D 투시 자에 반영했어요."); }
    };
    window.addEventListener("toonstudio:bg3d-perspective-sync", onBg3dPerspectiveSync);
    return () => window.removeEventListener("toonstudio:bg3d-perspective-sync", onBg3dPerspectiveSync);
  }, []);
  const drawingPerspectiveGuideSegments =
    drawingPerspectiveGuide?.enabled
      ? buildPerspectiveGridSegments({
          guide: drawingPerspectiveGuide.guide,
          canvas: { width: canvasW, height: canvasH },
        })
      : [];
  const drawingPerspectiveGuideVanishingPoints =
    drawingPerspectiveGuide?.enabled
      ? perspectiveVanishingPoints(drawingPerspectiveGuide.guide)
      : [];
  const isometricGridActive = drawingAssistDocument.isometric.active;
  const isometricAngleDeg = drawingAssistDocument.isometric.angleDeg;
  const isometricCellSize = drawingAssistDocument.isometric.cellSize;
  const isometricOriginX = drawingAssistDocument.isometric.originX;
  const isometricOriginY = drawingAssistDocument.isometric.originY;
  const [eyedropperActive, setEyedropperActive] = useState(false);
  /** CSP vector eraser: click freehand ink and erase between nearest intersections. */
  const [eraseToIntersection, setEraseToIntersection] = useState(false);
  /**
   * §15.3 Vector ▸ Vector Eraser. Named rather than inlined into the options-bar
   * handler bundle because the main menu needs the same door: the chip only
   * renders while the eraser is already armed, so the mode was unreachable from
   * anywhere else.
   */
  function toggleEraseToIntersectionMode() {
    const next = !eraseToIntersection;
    if (next) activatePrimaryCanvasTool("draw", "eraser");
    setEraseToIntersection(next);
    announceDrawingShortcut(
      next
        ? `${STUDIO_ERASE_TO_INTERSECTION_LABEL} 켜짐`
        : `${STUDIO_ERASE_TO_INTERSECTION_LABEL} 꺼짐`
    );
  }
  /** Auto-color canvas scribble: click/drag selected line art to drop color seeds. */
  const [autoColorScribbleCanvasArmed, setAutoColorScribbleCanvasArmed] = useState(false);
  const [autoColorCanvasSeedHit, setAutoColorCanvasSeedHit] = useState<{
    x: number;
    y: number;
    nonce: number;
  } | null>(null);
  const [autoColorCanvasSeedHits, setAutoColorCanvasSeedHits] = useState<
    readonly { x: number; y: number; nonce: number }[] | null
  >(null);
  const autoColorCanvasSeedNonceRef = useRef(0);
  const autoColorPlanImageSizeRef = useRef<{ width: number; height: number } | null>(null);
  const autoColorScribbleStrokeRef = useRef<{
    points: number[];
    lastDocX: number;
    lastDocY: number;
  } | null>(null);
  const [bubbleAnchorPickActive, setBubbleAnchorPickActive] = useState(false);
  const [studioOptionalAssets, setStudioOptionalAssets] = useState<StudioOptionalAssetPacks>(
    EMPTY_STUDIO_OPTIONAL_ASSETS
  );
  const [studioBgSceneAssetsLoaded, setStudioBgSceneAssetsLoaded] = useState(false);
  const [studioBgSceneAssetsLoading, setStudioBgSceneAssetsLoading] = useState(false);
  const [studioBgSceneAssetsError, setStudioBgSceneAssetsError] = useState<string | null>(null);
  const [studioStickerAssetsLoaded, setStudioStickerAssetsLoaded] = useState(false);
  const [studioStickerAssetsLoading, setStudioStickerAssetsLoading] = useState(false);
  const [studioStickerAssetsError, setStudioStickerAssetsError] = useState<string | null>(null);
  const [studioEmeresAssetsLoaded, setStudioEmeresAssetsLoaded] = useState(false);
  const [studioEmeresAssetsLoading, setStudioEmeresAssetsLoading] = useState(false);
  const [studioEmeresAssetsError, setStudioEmeresAssetsError] = useState<string | null>(null);
  const [panelLayoutPresets, setPanelLayoutPresets] = useState<PanelLayoutPreset[]>([]);
  const [panelLayoutsLoading, setPanelLayoutsLoading] = useState(false);
  const [panelLayoutsError, setPanelLayoutsError] = useState<string | null>(null);
  const [sceneTemplatePacks, setSceneTemplatePacks] = useState<StudioSceneTemplatePacks | null>(null);
  const [sceneTemplatesLoading, setSceneTemplatesLoading] = useState(false);
  const [sceneTemplatesError, setSceneTemplatesError] = useState<string | null>(null);
  const [sfxPacks, setSfxPacks] = useState<StudioSfxPacks | null>(null);
  const [sfxLoading, setSfxLoading] = useState(false);
  const [sfxError, setSfxError] = useState<string | null>(null);
  const [assets, setAssets] = useState<StudioAsset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [, setAssetStorageState] = useState<
    "idle" | "loading" | "sqlite-opfs" | "memory" | "unavailable"
  >("idle");
  const assetsRef = useRef<StudioAsset[]>([]);
  const assetMemoryModeRef = useRef(false);
  const assetHydrationGenerationRef = useRef(0);
  const assetMutationGenerationRef = useRef(0);
  const assetMutationTailRef = useRef<Promise<void>>(Promise.resolve());
  function replaceStudioAssets(next: StudioAsset[]): void {
    assetsRef.current = next;
    setAssets(next);
  }
  const scenarioImageReferenceAssets = useMemo(
    () => assets.filter(isStudioAiReferenceCompatibleAsset),
    [assets]
  );
  const scenarioImageReferenceAssetOptions = useMemo(
    () =>
      scenarioImageReferenceAssets.map((asset) => ({
        id: asset.id,
        name: asset.name,
        thumbnailUrl: asset.dataUrl,
        ...(asset.contentHash ? { sha256: asset.contentHash } : {}),
      })),
    [scenarioImageReferenceAssets]
  );
  const scenarioImageReferenceResolution = useMemo(
    () =>
      resolveStudioAiImageReferences(
        scenarioImageReferenceDocument,
        scenarioImageReferenceAssets
      ),
    [scenarioImageReferenceAssets, scenarioImageReferenceDocument]
  );
  const [builtinRasterBusyId, setBuiltinRasterBusyId] = useState<string | null>(null);
  const [assetFavoriteWorkspace, setAssetFavoriteWorkspace] = useState<{
    userId: string | null;
    state: StudioAssetFavoriteState;
  }>(() => ({
    userId: studioAuthUserId,
    state: normalizeStudioAssetFavoriteState(undefined),
  }));
  const assetFavoriteWorkspaceRef = useRef(assetFavoriteWorkspace);
  const assetFavoriteHydrationGenerationRef = useRef(0);
  const assetFavoriteUserRevisionRef = useRef(0);
  assetFavoriteWorkspaceRef.current = assetFavoriteWorkspace;
  const [assetFavoriteOnly, setAssetFavoriteOnly] = useState(false);
  const [rasterFavoriteOnly, setRasterFavoriteOnly] = useState(false);
  const assetFavoriteState =
    assetFavoriteWorkspace.userId === studioAuthUserId
      ? assetFavoriteWorkspace.state
      : normalizeStudioAssetFavoriteState(undefined);
  // 에셋 공유(커뮤니티): 탭·목록·로딩/에러·공유 진행 상태
  const [assetTab, setAssetTab] = useState<StudioAssetTab>("mine");
  const [shared, setShared] = useState<SharedAssetCatalogItem[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedLoadingMore, setSharedLoadingMore] = useState(false);
  const [sharedNextOffset, setSharedNextOffset] = useState<number | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const sharedAssetContentInFlightRef = useRef(new Set<string>());
  const [publishingId, setPublishingId] = useState<string | null>(null);
  // 3D 데생 인형(마네킹) — VRM과 달리 외부 모델 없이 파라메트릭 인형을 포즈해 캡처한다.
  const [mannequinPoserOpen, setMannequinPoserOpen] = useState(false);
  const [bg3dOpen, setBg3dOpen] = useState(false);
  const [bg3dMarketplaceModelId, setBg3dMarketplaceModelId] = useState<string | null>(null);
  function openBackground3dFromMenu() {
    setBg3dMarketplaceModelId(null);
    setBg3dSeedTemplateId(null);
    setBg3dSeedPrimitiveKind(null);
    setBg3dInitialDataUrl(undefined);
    setBg3dInitialScene(undefined);
    setBg3dInitialElementId(undefined);
    setBg3dOpen(true);
  }
  /** Elements 3D rail → BG3D one-shot seeds (cleared after consume). */
  const [bg3dSeedTemplateId, setBg3dSeedTemplateId] = useState<string | null>(null);
  const [bg3dSeedPrimitiveKind, setBg3dSeedPrimitiveKind] = useState<string | null>(null);
  // Route ownership is evaluated during render, before a layout effect can retire stale modal
  // state restored by browser Forward. Only these admitted booleans may reach a 3D renderer.
  const interactiveThreeDSurfaceAdmission = resolveStudioInteractiveThreeDSurfaceAdmission({
    bg3dOpen,
    characterShaperOpen,
    dccRouteRequested: hybridDccRouteRequested,
    mannequinPoserOpen,
    poserVrmOpen,
    routedSurface: studioRoute.surface,
  });
  const admittedBg3dOpen = interactiveThreeDSurfaceAdmission.bg3dOpen;
  const admittedCharacterShaperOpen = interactiveThreeDSurfaceAdmission.characterShaperOpen;
  const admittedMannequinPoserOpen = interactiveThreeDSurfaceAdmission.mannequinPoserOpen;
  const admittedPoserVrmOpen = interactiveThreeDSurfaceAdmission.poserVrmOpen;
  const bg3dDccSourceRef = useRef<StudioShared3dStageDccSource | null>(null);
  const bg3dDccShotMappingsRef = useRef<readonly {
    readonly sourceShotId: string;
    readonly sceneShotId: string;
  }[]>([]);
  const [bg3dInitialDataUrl, setBg3dInitialDataUrl] = useState<string | undefined>(undefined);
  const [bg3dInitialScene, setBg3dInitialScene] = useState<StudioBg3dSceneDocument | undefined>(
    undefined
  );
  const [bg3dInitialElementId, setBg3dInitialElementId] = useState<string | undefined>(undefined);
  useEffect(() => { if (studioRoute.surface === "bg3d") studioBg3dInsertLoader.preload(); }, [studioRoute.surface]);

  useEffect(() => {
    if (!bg3dOpen) {
      setBg3dMarketplaceModelId(null);
      bg3dDccSourceRef.current = null;
      bg3dDccShotMappingsRef.current = [];
      // Every close path (dialog, route Back, DCC admission, rail toggle) retires the edit target.
      // Otherwise a later fresh menu entry can reopen an unselected layer in update mode.
      setBg3dSeedTemplateId(null);
      setBg3dSeedPrimitiveKind(null);
      setBg3dInitialDataUrl(undefined);
      setBg3dInitialScene(undefined);
      setBg3dInitialElementId(undefined);
    } else studioBg3dInsertLoader.preload();
  }, [bg3dOpen]);
  const bg3dTargetBundleId = useMemo(
    () => masterEditMode
      ? null
      : resolveStudioShared3dStageBundleIdForElement(
          activePage.elements,
          bg3dInitialElementId,
        ),
    [activePage.elements, bg3dInitialElementId, masterEditMode],
  );
  const bg3dMemoryRecoveryPartitionRef = useRef(
    globalThis.crypto?.randomUUID?.() ?? `bg3d-memory-${uid()}`
  );
  const bg3dCurrentTargetExists = useMemo(
    () => hasStudioBg3dCurrentTarget({ bg3dInitialElementId, masterEditMode, currentPageId, activePageId: activePage.id, pages }),
    [activePage.id, bg3dInitialElementId, currentPageId, masterEditMode, pages],
  );
  const bg3dServerPersistedTargetExists = useMemo(
    () => hasStudioBg3dServerPersistedTarget(
      sharedDocument?.document ?? null,
      activePage.id,
      bg3dInitialElementId
    ),
    [activePage.id, bg3dInitialElementId, sharedDocument?.document]
  );
  const bg3dDurableRecoveryAllowed = Boolean(
    studioAuthUserId &&
    workId &&
    !remixId &&
    authorizedWorkAssetScopeId === workId &&
    workHydrated &&
    !workHydrationFailed &&
    !workHydrationUnsupportedFormat &&
    !documentReloadRequired &&
    sharedDocument?.workId === workId &&
    sharedDocument.status === "active" &&
    sharedDocument.capabilities.view &&
    bg3dInitialElementId &&
    bg3dCurrentTargetExists &&
    bg3dServerPersistedTargetExists
  );
  const bg3dBatchRecoveryScope = useMemo<StudioBg3dShotBatchRecoveryScope | null>(() => {
    if (!bg3dOpen) return null;
    if (
      bg3dDurableRecoveryAllowed &&
      sharedDocument?.revision !== undefined &&
      studioAuthUserId &&
      workId &&
      bg3dInitialElementId
    ) {
      return {
        durability: "durable",
        authUserId: studioAuthUserId,
        workId,
        pageId: activePage.id,
        elementId: bg3dInitialElementId,
      };
    }
    const memoryIdentity = studioBg3dRecoveryMemoryIdentity(bg3dMemoryRecoveryPartitionRef.current);
    return {
      durability: "memory",
      authUserId: memoryIdentity,
      workId: memoryIdentity,
      pageId: activePage.id,
      elementId: memoryIdentity,
    };
  }, [
    activePage.id, bg3dDurableRecoveryAllowed, bg3dInitialElementId,
    bg3dOpen, sharedDocument?.revision, studioAuthUserId, workId,
  ]);
  const bg3dRecoveryAccessSnapshotRef = useRef<StudioBg3dRecoveryAccessSnapshot>({
    open: bg3dOpen,
    authUserId: studioAuthUserId,
    hasAuthenticatedSession: studioHasAuthenticatedSession,
    workId,
    remixId,
    authorizedWorkId: authorizedWorkAssetScopeId,
    workHydrated,
    workHydrationFailed,
    workHydrationUnsupportedFormat,
    documentReloadRequired,
    sharedWorkId: sharedDocument?.workId ?? null,
    sharedDocumentStatus: sharedDocument?.status ?? null,
    sharedDocumentCanView: Boolean(sharedDocument?.capabilities.view),
    sharedDocumentRevision: sharedDocument?.revision ?? null,
    currentPageId,
    targetElementId: bg3dInitialElementId,
    currentTargetExists: bg3dCurrentTargetExists,
    serverPersistedTargetExists: bg3dServerPersistedTargetExists,
    memoryPartition: bg3dMemoryRecoveryPartitionRef.current,
    recoveryScope: bg3dBatchRecoveryScope,
  });
  const bg3dRecoveryAccessGateRef = useRef<StudioBg3dRecoveryAccessGate | null>(null);
  bg3dRecoveryAccessSnapshotRef.current = {
    open: bg3dOpen,
    authUserId: studioAuthUserId,
    hasAuthenticatedSession: studioHasAuthenticatedSession,
    workId,
    remixId,
    authorizedWorkId: authorizedWorkAssetScopeId,
    workHydrated,
    workHydrationFailed,
    workHydrationUnsupportedFormat,
    documentReloadRequired,
    sharedWorkId: sharedDocument?.workId ?? null,
    sharedDocumentStatus: sharedDocument?.status ?? null,
    sharedDocumentCanView: Boolean(sharedDocument?.capabilities.view),
    sharedDocumentRevision: sharedDocument?.revision ?? null,
    currentPageId,
    targetElementId: bg3dInitialElementId,
    currentTargetExists: bg3dCurrentTargetExists,
    serverPersistedTargetExists: bg3dServerPersistedTargetExists,
    memoryPartition: bg3dMemoryRecoveryPartitionRef.current,
    recoveryScope: bg3dBatchRecoveryScope,
  };
  const validateRecoveryAccess = useCallback(async (
    scope: StudioBg3dShotBatchRecoveryScope,
    signal: AbortSignal
  ): Promise<boolean> => {
    if (signal.aborted || !editorMountedRef.current) return false;
    const before = bg3dRecoveryAccessSnapshotRef.current;
    if (!isStudioBg3dRecoveryScopeLocallyCurrent(scope, before)) return false;
    if (scope.durability === "memory") return true;
    if (documentSaveInFlightRef.current) return false;
    const expectedRevision = before.sharedDocumentRevision;
    if (expectedRevision === null) return false;
    const projectGeneration = studioRevisionProjectGenerationRef.current;
    if (!bg3dRecoveryAccessGateRef.current) {
      const { StudioBg3dRecoveryAccessGate } = await import("./bg3d/studio-bg3d-recovery-access-lease");
      if (signal.aborted || !editorMountedRef.current) return false;
      bg3dRecoveryAccessGateRef.current ??= new StudioBg3dRecoveryAccessGate();
    }
    return bg3dRecoveryAccessGateRef.current.authorize({
      scope,
      revision: expectedRevision,
      projectGeneration,
      signal,
      isLocallyCurrent: () => {
        if (
          signal.aborted || !editorMountedRef.current || documentSaveInFlightRef.current ||
          studioRevisionProjectGenerationRef.current !== projectGeneration
        ) return false;
        const current = bg3dRecoveryAccessSnapshotRef.current;
        return isStudioBg3dRecoveryScopeLocallyCurrent(scope, current) &&
          current.sharedDocumentRevision === expectedRevision;
      },
      verify: async () => {
        const { getStudioSharedDocumentMeta } = await import("./workspace/shared-document-client");
        const fresh = await getStudioSharedDocumentMeta(scope.workId, signal);
        return fresh.workId === scope.workId &&
          fresh.status === "active" &&
          fresh.capabilities.view &&
          fresh.revision === expectedRevision;
      },
    });
  }, [documentSaveInFlightRef, editorMountedRef, studioRevisionProjectGenerationRef]);
  const { poserMutationTicketRef, poserMutationPageIdRef, bg3dMutationTicketRef, bg3dMutationPageIdRef, mannequinMutationTicketRef } =
    useStudio3dToolMutationTickets(captureStudioMutationTicket, currentPageIdRef, poserVrmOpen || characterShaperOpen, mannequinPoserOpen, bg3dOpen, { locked: collaborationDocumentLocked, route: hybridDccRouteAccess, namedWork: workId && !remixId ? { workId, actorId: studioAuthUserId, authReady: studioAuthReady } : undefined });

  // 즐겨찾기는 프로젝트 내용이 아니라 작가 작업공간 선호다. 계정별 SQLite/OPFS 행으로 분리하고,
  // 로그인 사용자가 바뀌는 한 렌더 동안 이전 계정의 별표가 보이거나 새 키에 기록되지 않게 owner와
  // 상태를 한 객체로 묶는다. 저장소가 막히면 현재 세션 상태만 유지하고 설정 경고를 노출한다.
  useEffect(() => {
    const generation = ++assetFavoriteHydrationGenerationRef.current;
    assetFavoriteUserRevisionRef.current = 0;
    const empty = {
      userId: studioAuthUserId,
      state: normalizeStudioAssetFavoriteState(undefined),
    };
    assetFavoriteWorkspaceRef.current = empty;
    setAssetFavoriteWorkspace(empty);
    setAssetFavoriteOnly(false);
    setRasterFavoriteOnly(false);
    void acquireProductStudioUiPreferencesRepository()
      .then((repository) => repository.loadAssetFavorites(studioAuthUserId))
      .then(async (loaded) => {
        if (
          generation !== assetFavoriteHydrationGenerationRef.current
          || assetFavoriteWorkspaceRef.current.userId !== studioAuthUserId
        ) return;
        if (assetFavoriteUserRevisionRef.current === 0) {
          const hydrated = { userId: studioAuthUserId, state: loaded };
          assetFavoriteWorkspaceRef.current = hydrated;
          setAssetFavoriteWorkspace(hydrated);
          return;
        }
        const repository = await acquireProductStudioUiPreferencesRepository();
        await repository.saveAssetFavorites(studioAuthUserId, assetFavoriteWorkspaceRef.current.state);
      })
      .catch(() => setAppSettingsPersistenceState("session-only"));
  }, [setAppSettingsPersistenceState, studioAuthUserId]);

  function toggleAssetFavorite(id: StudioAssetFavoriteId) {
    runToggleStudioAssetFavorite({
      studioAuthUserId, id, assetFavoriteUserRevisionRef, assetFavoriteWorkspaceRef,
      setAssetFavoriteWorkspace, setAppSettingsPersistenceState,
    });
  }

  function removeAssetFavorite(id: StudioAssetFavoriteId) {
    runRemoveStudioAssetFavorite({
      studioAuthUserId, id, assetFavoriteUserRevisionRef, assetFavoriteWorkspaceRef,
      setAssetFavoriteWorkspace, setAppSettingsPersistenceState,
    });
  }
  // WorkFxPanel requires rendered WorkDetail pages, so unpublished projects keep it hidden.
  const [fxPanelOpen, setFxPanelOpen] = useState(false);
  const [fxPanelLoading, setFxPanelLoading] = useState(false);
  const [referencePanelOpen, setReferencePanelOpen] = useState(() => tracePracticeRequested);
  const [timelapseOpen, setTimelapseOpen] = useState(false);
  const [storyboardGridOpen, setStoryboardGridOpen] = useState(false);
  const [scrollPreviewOpen, setScrollPreviewOpen] = useState(false);
  const [scrollPreviewDocumentEpoch, setScrollPreviewDocumentEpoch] = useState(0);
  const [readerPreviewOpen, setReaderPreviewOpen] = useState(false);
  const [continuityOpen, setContinuityOpen] = useState(false);
  const [webtoonAssistantOpen, setWebtoonAssistantOpen] = useState(false);
  const [aiSuperSuiteOpen, setAiSuperSuiteOpen] = useState<boolean | null>(null); // null defers first load.
  const continuityScenes = useMemo(
    () => deriveStudioContinuityScenes(continuityOpen || productionInsightsOpen, pages),
    [continuityOpen, productionInsightsOpen, pages]
  );
  const continuityIssues: StudioContinuityIssue[] = useMemo(
    () => deriveStudioContinuityIssues(continuityOpen || productionInsightsOpen, characterBible.characters, continuityScenes),
    [continuityOpen, productionInsightsOpen, characterBible.characters, continuityScenes]
  );
  const [timelapseCapturing, setTimelapseCapturing] = useState(false);
  const timelapseOriginalHiRef = useRef(0);
  const timelapseOriginalPageIdRef = useRef("");
  const timelapseOriginalMasterEditModeRef = useRef(false);
  // frameAnimTargetId는 selectedId와 별개로 추적한다(bg3dInitialElementId/poserInitialElementId와
  // 동일한 이유) — 패널이 열린 채로 캔버스의 다른 요소를 클릭해도 패널이 사라지지 않는다.
  const [frameAnimOpen, setFrameAnimOpen] = useState(false);
  const [frameAnimTargetId, setFrameAnimTargetId] = useState<string | null>(null);
  const [onionSkin, setOnionSkin] = useState<OnionSkinSettings>(DEFAULT_ONION_SKIN);
  const capturedElementIdsRef = useRef<Set<string>>(new Set());
  // 자식(레일/툴벨트)에서 capturedElementIdsRef(prop)를 직접 변이하지 않도록 프레임 애니메이션
  // 진입을 에디터 핸들러로 승격 — 두 도구 버튼이 같은 로직을 공유한다.
  function openFrameAnimationForSelected() {
    runStudioOpenFrameAnimationForSelected({
      ensurePixelToolTarget, patchEl, elements, capturedElementIdsRef,
      frameAnimTargetId, setFrameAnimTargetId, setFrameAnimOpen,
    });
  }
  const frameAnimTarget = frameAnimTargetId ? elementById.get(frameAnimTargetId) : null;
  const frameAnimEl = frameAnimTarget && frameAnimTarget.type === "image" ? (frameAnimTarget as ImageEl) : null;
  // 대상 요소가 삭제되거나(다른 페이지 이동 포함, elementById가 활성 페이지 기준이라 자동 반영)
  // 사라지면 패널을 자동으로 닫는다.
  useEffect(() => {
    if (frameAnimOpen && frameAnimTargetId && !frameAnimTarget) {
      setFrameAnimOpen(false);
      setFrameAnimTargetId(null);
    }
  }, [frameAnimOpen, frameAnimTargetId, frameAnimTarget]);
  const [timelineOpen, setTimelineOpen] = useState(false);

  /**
   * A task workspace must open the production surface it promises, not merely rearrange generic
   * docks. This one-shot launch runs only on an explicit workspace apply/load; normal panel edits
   * never fight the artist by reopening a surface they closed.
   */
  function applyStudioWorkspaceLaunchSurface(workspaceId: StudioWorkspaceId) {
    switch (studioWorkspaceLaunchSurface(workspaceId)) {
      case "vector-design":
        activatePrimaryCanvasTool("draw", "shape");
        openInspectorRoute({ primary: "layers", image: "transform" });
        return;
      case "animation":
        setTimelinePlaying(false);
        setTimelineOpen(true);
        setOnionSkin((current) => ({ ...current, enabled: true }));
        return;
      case "pose-3d":
        setMannequinPoserOpen(true);
        return;
      case null:
        return;
    }
  }
  const initialWorkspaceLaunchId = useRef(workspaceState.activeWorkspaceId).current;
  const applyInitialStudioWorkspaceLaunch = useEffectEvent((workspaceId: StudioWorkspaceId) => {
    if (studioRoute.surface === "canvas") applyStudioWorkspaceLaunchSurface(workspaceId);
  });
  useEffect(() => {
    applyInitialStudioWorkspaceLaunch(initialWorkspaceLaunchId);
  }, [initialWorkspaceLaunchId]);
  /**
   * 라우트 소유 표면(타임라인·스토리보드·3D 배경·포저)의 열림/닫힘 전이를 URL 에 반영한다.
   * 타임라인·스토리보드 열림은 canvas 에서만 URL 을 올리지만, interactive 3D 표면은 다른
   * 라우트 위에서 요청돼도 새 3D 표면이 URL 소유권을 넘겨받는다. 닫힘 전이는 URL 이 해당
   * 표면을 주장하고 있을 때만 canvas 로 내려온다. 반대 방향(라우트→상태)은 위
   * studioRoute.surface 이펙트가 소유하므로 루프가 없다.
   */
  const upgradeRoutedSurface = useEffectEvent((surface: Studio2dWorkspaceSurface) => {
    const requestsInteractiveThreeD =
      surface === "bg3d" || surface === "poser" || surface === "character";
    // Timeline/comic keep the historical "upgrade only from canvas" behavior. Interactive 3D
    // is different: a newly requested renderer must become the URL owner even when another
    // routed surface is open, otherwise setOpen(true) can leave an invisible/stale 3D tool.
    if (studioRoute.surface === "canvas" || requestsInteractiveThreeD) {
      navigateStudio2dSurface(surface);
    }
  });
  const downgradeRoutedSurface = useEffectEvent((surface: Studio2dWorkspaceSurface) => {
    // 전환이나 늦은 닫기 이벤트로 새 3D 경로가 덮이지 않도록 최신 열림 상태를 읽는다.
    if ((surface === "character" && bg3dOpen) || (surface === "bg3d" && characterShaperOpen)) return;
    if (studioRoute.surface === surface || studioRoute.surface === "canvas") {
      navigateStudio2dSurface("canvas", { force: true, replace: true });
    }
  });
  const routedSurfacePanelSyncRef = useRef({
    animation: false,
    bg3d: false,
    character: false,
    comic: false,
    poser: false,
  });
  function useRoutedSurfacePanelSync(
    surface: "animation" | "bg3d" | "character" | "comic" | "poser",
    open: boolean,
  ): void {
    useBilingualI18nRevision();
    useEffect(() => {
      const was = routedSurfacePanelSyncRef.current[surface];
      routedSurfacePanelSyncRef.current[surface] = open;
      if (open && !was) upgradeRoutedSurface(surface);
      else if (!open && was) downgradeRoutedSurface(surface);
      // 전이(edge)에만 반응한다 — 초기 마운트의 false 는 닫힘이 아니다.
    }, [surface, open]);
  }
  useStudioBg3dRoutedEntry({
    routedSurface: studioRoute.surface,
    workHydrated, sourceHydrationPending, remoteSource: Boolean(workId || remixId),
    autosaveChecked, hasAutosave,
    wasOpen: () => routedSurfacePanelSyncRef.current.bg3d,
    resetColdSource: () => {
      setBg3dSeedTemplateId(null); setBg3dSeedPrimitiveKind(null);
      setBg3dInitialDataUrl(undefined); setBg3dInitialScene(undefined); setBg3dInitialElementId(undefined);
    },
    coldTargetSourceFailed: bg3dHistoryTarget !== undefined && workHydrationFailed,
    coldTargetPending: bg3dHistoryTarget !== undefined && (!studioAuthReady || (collaborationOperationSyncPending && !collaborationReadOnly && !collaborationDocumentUnavailable)),
    restoreColdTarget: () => {
      if (bg3dHistoryTarget === undefined) return true;
      const target = resolveStudioBg3dHistoryTarget(bg3dHistoryTarget, bg3dHistoryScope(), pages,
        masterEditMode || collaborationDocumentLocked || workHydrationFailed || !persistLeadershipAllowsDraw, reviewBoundPage);
      if (!target || !setCurrentPageId(target.pageId)) {
        setError(t("studio.hostError.bg3dReopenUnavailable", "3D 배경을 다시 열 수 없어요. 원고에서 레이어와 편집 권한을 확인해 주세요."));
        navigateStudio2dSurface("canvas", { replace: true });
        return false;
      }
      setSelectedId(target.layerId);
      setBg3dInitialElementId(target.layerId);
      setBg3dInitialScene(target.source.scene);
      setBg3dInitialDataUrl(target.source.legacyDataUrl);
      return true;
    },
    openEntry: () => {
      setPoserVrmOpen(false); setCharacterShaperOpen(false); setMannequinPoserOpen(false);
      setBg3dOpen(true);
    },
  });
  useRoutedSurfacePanelSync("animation", timelineOpen);
  useRoutedSurfacePanelSync("comic", storyboardGridOpen);
  useRoutedSurfacePanelSync("bg3d", bg3dOpen);
  useRoutedSurfacePanelSync("poser", poserVrmOpen);
  useRoutedSurfacePanelSync("character", characterShaperOpen);

  const normalizeMannequinRoute = useEffectEvent(() => {
    if (
      studioRoute.surface === "bg3d"
      || studioRoute.surface === "poser"
      || studioRoute.surface === "character"
    ) {
      // Mannequin is intentionally a route-less modal. Returning URL ownership to canvas lets
      // the old routed 3D surface retire before the mannequin becomes the sole renderer.
      navigateStudio2dSurface("canvas");
    }
  });
  useEffect(() => {
    if (mannequinPoserOpen) normalizeMannequinRoute();
  }, [mannequinPoserOpen]);
  const [pageSequenceOpen, setPageSequenceOpen] = useState(() => studioPageSequenceOpenByDefault(uiDensityMode));
  const [timelinePlayhead, setTimelinePlayhead] = useState(0);
  const [timelinePlaying, setTimelinePlaying] = useState(false);
  const timelinePlayingRef = useRef(timelinePlaying);
  timelinePlayingRef.current = timelinePlaying;
  const [timelineFocusedTrackId, setTimelineFocusedTrackId] = useState<string | null>(null);
  // 재생 중에만 의미 있는 ephemeral 미리보기 프레임 — 커밋되지 않는다(§3.10, 재생은 비파괴 미리보기).
  const [timelinePreviewFrame, setTimelinePreviewFrame] = useState(0);
  // 페이지 전환 시 재생헤드/재생상태 초기화 — frameAnimTarget 소멸 감시 이펙트와 같은 이유:
  // 다른 페이지의 타임라인 좌표를 계속 들고 있으면 혼란스럽다.
  useEffect(() => runStudioTimelinePageResetEffect({
    setTimelinePlayhead, setTimelinePlaying, setTimelineFocusedTrackId,
  }), [activePage.id]);
  useEffect(() => runStudioClampTimelinePlayheadEffect({
    frameCount: animTimeline.frameCount, setTimelinePlayhead,
  }), [animTimeline.frameCount]);
  // 패널을 닫아도(토글 버튼 재클릭·Escape 등 모든 닫기 경로 공통) 재생 중이던 상태가 rAF 루프와
  // 함께 백그라운드에 계속 남지 않도록 강제 정지한다 — 개별 onClose/토글 콜백마다 정지를 챙기면
  // 새 닫기 경로가 추가될 때 빠뜨리기 쉬우므로, "닫힘"이라는 단일 상태 변화 지점에서 일괄 처리한다.
  useEffect(() => {
    if (!timelineOpen) setTimelinePlaying(false);
  }, [timelineOpen]);
  // 재생 루프 — 커밋 없이 timelinePreviewFrame 만 rAF 로 갱신한다(undo 히스토리 오염 방지).
  // idx가 직전 틱과 같으면 setState를 스킵 — 프레임 슬롯이 넓거나(저-fps 애니메이션) 디스플레이
  // 주사율이 애니메이션 fps보다 훨씬 높을 때 매 rAF 틱마다 불필요하게 StudioPage 전체를 리렌더하는
  // 것을 막는다(idx가 안 바뀌면 timelineComposite/renderEl 결과도 안 바뀌므로 리렌더가 무의미하다).
  useEffect(() => runStudioTimelinePlaybackEffect({
    timelinePlaying, animTimeline, setTimelinePreviewFrame,
  }), [timelinePlaying, animTimeline]);
  const [quickStartDismissed, setQuickStartDismissed] = useState(false);
  const quickStartDismissedRef = useRef(quickStartDismissed);
  quickStartDismissedRef.current = quickStartDismissed;
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  // 첫 조작으로 코치가 비켜난 상태(세션 한정). 영구 dismiss 와 달리 접힌 "사용법"으로 다시 펼칠 수 있다.
  const [quickStartYielded, setQuickStartYielded] = useState(false);
  const yieldQuickStartFromEarlyInteraction = useEffectEvent(() => yieldQuickStart());
  useEffect(
    () => runStudioQuickStartEarlyInteractionEffect(quickStartDismissed, () => yieldQuickStartFromEarlyInteraction()),
    [quickStartDismissed],
  );
  const [quickComicOpen, setQuickComicOpen] = useState(false);
  useLayoutEffect(() => {
    if (!hybridDccRouteRequested) return;
    setBg3dOpen(false);
    setPoserVrmOpen(false);
    setCharacterShaperOpen(false);
    setMannequinPoserOpen(false);
    setQuickStartOpen(false);
    setQuickComicOpen(false);
  }, [hybridDccRouteRequested, setCharacterShaperOpen, setPoserVrmOpen]);
  const [mobileHintDismissed, setMobileHintDismissed] = useState(false);
  const mobileHintDismissedRef = useRef(mobileHintDismissed);
  mobileHintDismissedRef.current = mobileHintDismissed;
  const [aiNoticeAcknowledged, setAiNoticeAcknowledged] = useState(false);
  const aiNoticeAcknowledgedRef = useRef(aiNoticeAcknowledged);
  aiNoticeAcknowledgedRef.current = aiNoticeAcknowledged;
  const [uiBooleanPreferencesReady, setUiBooleanPreferencesReady] = useState(false);
  // 돌아온 사용자의 마지막 기본 도구. `null` 이면 "기억 없음" — 빈 문서는 그리기로 연다.
  const [rememberedPrimaryTool, setRememberedPrimaryTool] =
    useState<StudioRememberedPrimaryTool | null>(null);
  useStudioUiBooleanPreferenceHydration({
    aiNoticeAcknowledgedRef,
    mobileHintDismissedRef,
    quickStartDismissedRef,
    setAiNoticeAcknowledged,
    setAppSettingsPersistenceState,
    setMobileHintDismissed,
    setQuickStartDismissed,
    setRememberedPrimaryTool,
    setStudioCommentPinsHiddenState,
    setUiBooleanPreferencesReady,
    studioCommentPinsHiddenRef,
    uiBooleanPreferenceRevisionsRef,
  });

  const [title, setTitleState] = useState(localCanvasSeed?.title ?? "");
  const setTitle = useStudioDocumentMutationSetter(title, setTitleState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  // Browser tab: document name only (no marketing "창작 스튜디오" product copy).
  useEffect(() => {
    const label = title.trim() || "무제";
    document.title = `${label} · Studio`;
    return () => {
      // AppRouter restores route titles when leaving; no-op cleanup.
    };
  }, [title]);
  const [description, setDescriptionState] = useState("");
  const setDescription = useStudioDocumentMutationSetter(description, setDescriptionState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [tagsText, setTagsTextState] = useState("");
  const setTagsText = useStudioDocumentMutationSetter(tagsText, setTagsTextState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishPreflightOpen, setPublishPreflightOpen] = useState(false);
  const [publishPackageOpen, setPublishPackageOpen] = useState(false);
  const [publishProfile, setPublishProfileState] = useState<StudioPublishProfile>("generic");
  const setPublishProfile = useStudioDocumentMutationSetter(publishProfile, setPublishProfileState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishAiUsage, setPublishAiUsageState] = useState<StudioPublishAiUsage>("none");
  const setPublishAiUsage = useStudioDocumentMutationSetter(publishAiUsage, setPublishAiUsageState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishAiDisclosure, setPublishAiDisclosureState] = useState("");
  const setPublishAiDisclosure = useStudioDocumentMutationSetter(publishAiDisclosure, setPublishAiDisclosureState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishPackageSettings, setPublishPackageSettingsState] = useState<StudioPublishPackageSettings>(() => ({
    ...DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS,
    requestedThumbnailSlots: [...DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS.requestedThumbnailSlots],
  }));
  const setPublishPackageSettings = useStudioDocumentMutationSetter(publishPackageSettings, setPublishPackageSettingsState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishPackageCredits, setPublishPackageCreditsState] = useState("");
  const setPublishPackageCredits = useStudioDocumentMutationSetter(publishPackageCredits, setPublishPackageCreditsState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [publishPackageExportBusy, setPublishPackageExportBusy] = useState(false);
  const [publishPackageExportProgress, setPublishPackageExportProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [publishPackageExportStatus, setPublishPackageExportStatus] = useState<{
    tone: "info" | "good" | "bad";
    text: string;
  } | null>(null);
  const [publishCompliance, setPublishComplianceState] = useState(() => normalizeStudioPublishCompliance(undefined));
  const setPublishCompliance = useStudioDocumentMutationSetter(publishCompliance, setPublishComplianceState, {
    markStudioDocumentChanged, onAcceptedMutation: invalidatePendingRetainedRedo,
  });
  const [saving, setSaving] = useState(false);
  function clearWorkMetadataValidationError() {
    setError(clearStudioWorkMetadataValidationError);
  }
  useEffect(() => {
    runStudioLinked3dRecoveryNoticeCleanupEffect({
      linked3dCloudSaveRecoveryNotice, locationPathname: location.pathname,
      locationSearch: location.search, locationState: location.state, navigate,
    });
  }, [linked3dCloudSaveRecoveryNotice, location.pathname, location.search, location.state, navigate]);
  useEffect(() => runStudioClearDrawingAssistPreviewEffect({
    shouldClear: masterEditMode || activeSurfaceReviewLocked || saving || sourceHydrationPending || collaborationDocumentUnavailable,
    clearPreview: () => setDrawingAssistPreview(null),
  }), [
    activeSurfaceReviewLocked,
    collaborationDocumentUnavailable,
    masterEditMode,
    saving,
    sourceHydrationPending,
  ]);

  // 사전검사 조립은 export/studio-publish-package-export.ts 로 추출(B-04) — 여기는 페이지
  // 상태를 스냅샷으로 캡처해 넘기는 얇은 지점만 유지한다.
  function collectPublishPreflightProvenance(
    sourcePages: readonly PageState[] = pages
  ): StudioPublishAiProvenance[] {
    return collectStudioPublishPreflightProvenance(sourcePages);
  }

  function buildPublishPreflightInput(
    provenance: readonly StudioPublishAiProvenance[],
    sourcePages: readonly PageState[] = pages
  ): StudioPublishPreflightInput {
    return runBuildStudioPublishPreflightInput({
      title, tagsText, publishAiUsage, publishAiDisclosure,
      threads: studioCommentViewDocument.threads, provenance, sourcePages,
    });
  }

  const publishPreflightProvenance = publishPreflightOpen || publishPackageOpen ? collectPublishPreflightProvenance() : [];
  const publishPreflightResult = publishPreflightOpen || publishPackageOpen
    ? validateStudioPublishPreflight(buildPublishPreflightInput(publishPreflightProvenance), publishProfile)
    : null;
  const publishComplianceResult = validateStudioPublishCompliance(publishCompliance, publishProfile, {
    aiUsage: publishAiUsage,
  });
  const effectivePublishPackageSettings = normalizeStudioPublishPackageSettings({
    ...publishPackageSettings,
    destination: publishProfile,
    aiUsage: publishAiUsage,
    aiDisclosure: publishAiDisclosure,
  });
  function updatePublishPackageSettings(value: StudioPublishPackageSettings) {
    if (collaborationDocumentLocked) return;
    const normalized = normalizeStudioPublishPackageSettings(value);
    setPublishPackageSettings(normalized);
    setPublishProfile(normalized.destination);
    setPublishAiUsage(normalized.aiUsage);
    setPublishAiDisclosure(normalized.aiDisclosure);
    setSharedDocumentNotice(null);
  }
  // useCallback: 패널 스택 memo 자식에서 렌더 중 호출 — prop 안정성 유지.
  const currentPublishPackageCreditsText = useCallback(
    (): string => collectStudioPublishPackageCreditsText(publishPackageCredits, pages),
    [publishPackageCredits, pages]
  );
  const publishPackagePlan: StudioPublishPackagePlan | null = buildStudioPublishPackagePlan({
    open: publishPackageOpen,
    pages,
    canvasWidth: canvasW,
    currentPageId,
    title,
    episodeTitle: writerRoom.stages["episode-outline"].title || title,
    settings: effectivePublishPackageSettings,
    getCreditsText: currentPublishPackageCreditsText,
  });
  const productionInsightsResult = deriveStudioProductionInsightsResult({
    open: productionInsightsOpen,
    pages,
    publishProfile,
    continuityIssues,
    publishComplianceResult,
    commentThreads: studioCommentViewDocument.threads,
    buildPreflightInput: () => buildPublishPreflightInput(collectPublishPreflightProvenance()),
  });
  // PSD 레이어 가져오기 — studio-psd-import.ts 통합 상태(tri-tone 배너, StudioExportMenuPanel의
  // psdStatus/svgStatus/pdfStatus와 동일한 { tone, text } 관례).
  const [psdImportBusy, setPsdImportBusy] = useState(false);
  const [psdImportStatus, setPsdImportStatus] = useState<{ tone: "good" | "warn"; text: string } | null>(null);
  const [interchangeImportBusy, setInterchangeImportBusy] = useState(false);
  const [interchangeImportStatus, setInterchangeImportStatus] = useState<{
    tone: "good" | "warn" | "bad";
    text: string;
  } | null>(null);
  const [pendingInterchangeImport, setPendingInterchangeImport] =
    useState<PendingStudioInterchangeImport | PendingStudioWillV1Import | null>(null);
  const [interchangeImportChoice, setInterchangeImportChoice] =
    useState<StudioInterchangeImportChoice>("new-page");
  const [willImportChoice, setWillImportChoice] =
    useState<StudioInterchangeImportChoice | null>(null);
  const interchangeImportAbortRef = useRef<AbortController | null>(null);
  const documentImportEpochRef = useRef(0);
  const documentImportOperationRef = useRef<{
    readonly epoch: number;
    readonly kind: "archive-apply" | "archive-inspect" | "psd-inspect";
  } | null>(null);
  const [projectArchiveBusy, setProjectArchiveBusy] = useState(false);
  const [projectArchiveStatus, setProjectArchiveStatus] = useState<{
    tone: "good" | "warn" | "bad";
    text: string;
  } | null>(null);
  const [publishContext, setPublishContext] = useState<PublishContext>({});
  const sceneTemplates = sceneTemplatePacks ?? EMPTY_STUDIO_SCENE_TEMPLATE_PACKS;
  const studioSfx = sfxPacks ?? EMPTY_STUDIO_SFX_PACKS;
  const clipsLoadRef = useRef<Promise<void> | null>(null);
  const clipsRepositoryRef = useRef<Promise<
    import("./workspace/saved-clip-sqlite-repository").StudioSavedClipSqliteRepository
  > | null>(null);

  useStudioSharedDocumentRevalidation({
    currentDocumentScopeRef: currentStudioDocumentScopeRef,
    documentRevalidateAbortRef,
    editorMountedRef,
    lockMutations: lockStudioMutationsNow,
    reportError: setError,
    setSharedDocumentScope,
    sharedDocument,
    studioAuthUserId,
    studioTeamCanComment: studioTeamCommentCapabilities?.comment === true,
    workHydrated,
    workId,
  });

  // 표시용 스케일(컨테이너 폭에 맞춤).
  const wrapRef = useRef<HTMLDivElement>(null);
  const assetInsertSequenceRef = useRef<{
    key: string;
    count: number;
    lastAt: number;
  } | null>(null);
  const consumedInsertDropTransfersRef = useRef(new WeakSet<object>());
  const lastNonViewHudFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    function rememberViewToolOpener(event: FocusEvent) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest("[data-studio-view-tools-hud]")) return;
      lastNonViewHudFocusRef.current = target;
    }
    document.addEventListener("focusin", rememberViewToolOpener);
    return () => document.removeEventListener("focusin", rememberViewToolOpener);
  }, []);
  function closeViewToolWithFocus(options: { preferCanvas?: boolean } = {}) {
    runStudioCloseViewToolWithFocus({
      options, wrapRef, lastNonViewHudFocusRef, viewTool, setViewTool,
    });
  }
  const closeViewToolWithFocusRef = useRef(closeViewToolWithFocus);
  closeViewToolWithFocusRef.current = closeViewToolWithFocus;
  const [scale, setScale] = useState(1);
  const studioViewDocumentWidth = canvasRotation === 90 || canvasRotation === 270
    ? canvasH
    : canvasW;

  // 휠·핀치 줌 제스처 엔진 — canvas/studio-zoom-gesture-engine 훅으로 추출. 틱은 ref 와 CSS
  // transform 만 만지고 정착 시 한 번만 setZoom 하는 제로 렌더 핫패스 계약이 훅 안에 그대로 있다.
  // 제스처 refs 는 휠/핀치 핸들러와 제스처 소유권 검사가 안정 참조로 읽도록 페이지가 소유한다.
  const zoomLockedRef = useRef(false);
  const zoomRef = useRef(1);
  const zoomHostRef = useRef<HTMLDivElement | null>(null);
  const zoomGestureRef = useRef<StudioZoomGestureState | null>(null);
  const zoomSettleAnchorRef = useRef<{
    docX: number;
    docY: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const settleZoomGestureRef = useRef<() => void>(() => {});
  const stepZoomGestureRef = useRef<StudioZoomGestureStep>(() => {});
  const { zoom, setZoom, zoomLocked, setZoomLocked } = useStudioZoomGestureEngine({
    canvasH, canvasW,
    canvasFlipH,
    canvasRotation,
    studioViewDocumentWidth,
    wrapRef,
    updateScrollPosRef,
    zoomLockedRef,
    zoomRef,
    zoomHostRef,
    zoomGestureRef,
    zoomSettleAnchorRef,
    settleZoomGestureRef,
    stepZoomGestureRef,
  });
  zoomLockedRef.current = zoomLocked;
  const zoomFromKeyboard = useCallback((direction: 1 | -1) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) {
      setZoom((current) => stepStudioViewZoom(current, direction));
      return;
    }
    const center = studioViewportCenterClientPoint(rect);
    stepZoomGestureRef.current(
      (current) => stepStudioViewZoom(current, direction),
      center.clientX,
      center.clientY,
    );
  }, [setZoom]);
  // 핀치 줌 제스처가 최신 zoom을 stale 없이 읽도록 ref로 동기화.
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => runStudioZoomLockedCancelEffect({
    zoomLocked, zoomGestureRef, zoomHostRef,
  }), [zoomLocked]);
  // Magma식 현재 보기 저장 — 문서/히스토리와 분리된 이 탭 세션의 뷰포트 스냅샷이다.
  const [savedStudioView, setSavedStudioView] = useState<StudioViewSnapshot | null>(null);
  const viewTransformSuppressedRef = useRef(false);
  const touchViewPanActiveRef = useRef(false);
  const effScale = scale * zoom;
  // Grid/object/guide snapping has one authority in onStageDragMove, where the live visual bounds
  // are available. A second dragBound snap used to quantize the node origin first and then snap
  // its edges again in the same frame, which made the pointer feel detached from the object.
  const snapBoundFunc = (pos: { x: number; y: number }) => pos;

  // 미니맵용 스크롤 좌표 추적 리스너. scroll은 빈번하므로 rAF로 묶는다.
  //
  // 좌표는 항상 살아 있는 스토어로 먼저 나가고(React 작업 0), React 상태 커밋은
  // planStudioScrollViewportCommit 이 정한다: 스크롤 오프셋만 바뀐 프레임(=팬 핫패스)은
  // 정착 타이머로 미루고, 뷰포트 박스(리사이즈·패널 토글·줌 재배치)가 바뀌면 즉시 커밋한다.
  // 프레임 정확도가 필요한 UI는 전부 스토어를 구독하므로 미루는 동안에도 화면은 동일하다.
  useEffect(() => bindStudioScrollViewportCommitRefs({
    pendingScrollCommitRef, scrollCommitSettleTimerRef, flushScrollViewportCommitRef,
    updateScrollPosRef, scrollRafRef, wrapRef, scrollViewportStore, scrollPosRef, setScrollPos,
  }), [scrollViewportStore]);
  useEffect(() => () => {
    if (scrollCommitSettleTimerRef.current !== null) {
      globalThis.clearTimeout(scrollCommitSettleTimerRef.current);
      scrollCommitSettleTimerRef.current = null;
    }
  }, []);
  const updateScrollPos = () => updateScrollPosRef.current();

  useLayoutEffect(() => runStudioRotationScrollRestoreEffect({
    canvasRotation, pendingCanvasRotationScrollRef, wrapRef, updateScrollPosRef,
  }), [canvasRotation]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onScroll = () => {
      revokeStudioRasterHandoffRef.current();
      updateScrollPosRef.current();
    };
    const onResize = () => {
      revokeStudioRasterHandoffRef.current();
      updateScrollPosRef.current();
    };
    const onPointerDownCapture = () => flushScrollViewportCommitRef.current();
    wrap.addEventListener("pointerdown", onPointerDownCapture, { capture: true });
    wrap.addEventListener("scroll", onScroll, { passive: true });
    globalThis.addEventListener("resize", onResize);
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
    resizeObserver?.observe(wrap);
    const timer = globalThis.setTimeout(onResize, 150);
    return () => {
      wrap.removeEventListener("pointerdown", onPointerDownCapture, { capture: true });
      wrap.removeEventListener("scroll", onScroll);
      globalThis.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      globalThis.clearTimeout(timer);
      if (scrollRafRef.current !== null) {
        globalThis.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    updateScrollPosRef.current();
  }, [
    canvasH, canvasW,
    effScale,
    visibleLeftPanelOpen,
    visibleRightPanelOpen,
    canvasOnlyMode,
    isFullscreen,
    maximized,
    mobileImmersive,
  ]);

  useStudioExactResumeContext({
    projectId: studioRoute.projectId,
    documentId: studioRoute.documentId,
    workspace: studioRoute.documentWorkspace,
    focus: params.get("focus"),
    language: params.get("language") ?? studioSaveLocale,
    sourceVersion: params.get("version"),
    resumeRequested: studioExactResumeRequested(location.search),
    hydrated: studioExactResumeSourceReady({ sourceHydrated: workHydrated, sourceHydrationPending, remoteSource: Boolean(workId || remixId), localRecoveryReady: initialRecoveryChecked && projectBackupUnavailableReason === null, localDocumentLocked: collaborationDocumentLocked }),
    pages,
    currentPageId,
    setCurrentPageId,
    selectedId,
    marqueeIds,
    setSelectedId,
    setMarqueeIds,
    zoom,
    setZoom,
    scrollLeft: scrollPos.left,
    scrollTop: scrollPos.top,
    viewportRef: wrapRef,
    updateViewport: updateScrollPos,
    tool, primaryToolActivatedRef,
    setTool: (nextTool) => {
      primaryToolActivatedRef.current = true;
      setTool(nextTool);
    },
    drawMode,
    setDrawMode: restoreDrawMode,
    onRestored: (context) => {
      setStatusNotice(
        `${bi("최근 작업 위치를 복원했어요.", "Restored where you left off.")} ${studioExactResumeSummary(context, studioSaveLocale.startsWith("ko") ? "ko" : "en", pages.find((page) => page.id === context.pageId)?.name, { includeZoom: false })}`
      );
    },
  });

  // Hydration establishes the clean baseline for this document scope. Lifecycle persistence only
  // runs after a later local/CRDT generation (or when a deferred stroke still lives outside it).
  useEffect(() => runStudioLifecycleBaselineSyncEffect({
    workHydrated, studioAuthUserId, workId, remixId, autosaveKey,
    studioLifecycleBaselineScopeRef, autosaveMonotonicGateRef, studioLifecycleDurableGenerationRef,
    studioRevisionProjectGenerationRef, saveSyncNoteBaseline: (generation) => saveSyncStore.noteBaseline(generation),
    studioLifecycleDurablePendingFingerprintRef,
  }), [
    autosaveKey,
    remixId,
    saveSyncStore,
    studioAuthUserId,
    studioRevisionProjectGenerationRef,
    workHydrated,
    workId,
  ]);

  const { buildCurrentStudioProjectFileSnapshot } = useStudioStableHandlers<{
    buildCurrentStudioProjectFileSnapshot: (
      durablePages: PageState[],
      savedAt: string,
      recoveredMasterStroke?: DrawEl | null
    ) => StudioProjectSnapshot;
  }>({
    buildCurrentStudioProjectFileSnapshot: (
      durablePages,
      savedAt,
      recoveredMasterStroke = lifecycleMasterStrokeRecoveryRef.current
    ) => {
      const durableMaster = recoveredMasterStroke && !master.elements.some(
        (element) => element.id === recoveredMasterStroke.id
      )
        ? withMasterElements(master, [...master.elements, recoveredMasterStroke])
        : master;
      return buildStudioProjectFileSnapshot({
        savedAt,
        title,
        description,
        tagsText,
        linkedTitleId,
        linkedSeriesId,
        linkedChallengeId,
        pagesList: durablePages,
        master: durableMaster,
        characterBible,
        writerRoom,
        aiProvenance,
        comments: studioComments,
        releaseSchedule,
        publicationAnalytics,
        referenceBoard,
        aiImageReferences: scenarioImageReferenceDocument,
        currentPageId,
        webtoonTheme,
        panelGutter,
        publishPack: {
          profile: publishProfile,
          aiUsage: publishAiUsage,
          disclosure: publishAiDisclosure,
          compliance: publishCompliance,
          packageSettings: effectivePublishPackageSettings,
          packageCredits: publishPackageCredits,
        },
      });
    },
  });

  // 오토세이브 임시저장 리스너 (디바운스 1.5초)
  useEffect(() => {
    if (!workHydrated) return;
    // 공동 문서 응답 전과 열람 전용 역할에서는 서버 원고를 로컬 빈/부분 상태로도 덮어쓰지 않는다.
    if (collaborationDocumentLocked) return;
    if (!autosaveChecked) return;
    // 복구 배너가 떠 있는 동안(복구/비우기 결정 전)은 저장하지 않는다 — 가드가 없으면
    // 재진입 1.5초 뒤 빈 초기 상태가 직전 작업을 덮어써 "복구하기"가 빈 캔버스를 복원한다.
    if (hasAutosave) return;
    const initialWriteAllowed = initialRecoveryAdmission.captureWrite(autosaveKey);
    if (!initialWriteAllowed()) return;
    const pendingBatch = pendingStrokeCommitsRef.current;
    const durablePages = resolveStudioDurableProjectPages({
      pagesHistory: pagesHistoryRef.current,
      historyIndex: pagesHiRef.current,
      fallbackPages: pages,
      pendingStrokeCommits: pendingBatch
        ? { pageId: pendingBatch.pageId, strokes: pendingBatch.strokes }
        : null,
    }).pagesList as PageState[];
    // 새 빈 문서는 저장하지 않지만, 이미 임시저장된 작업을 Undo로 완전히 비운 경우에는
    // 이전 스냅샷을 남겨 두면 다음 실행에서 삭제한 획이 되살아난다. 복구 배너 결정 전은
    // 위의 hasAutosave 가 계속 보호하고, 여기서는 현재 편집 세대가 권위일 때만 tombstone 한다.
    const hasMeaningfulAutosaveContent = studioProjectSnapshotHasMeaningfulContent(
      buildCurrentStudioProjectFileSnapshot(durablePages, "content-check"),
      { canvasWidth: canvasW }
    );
    let hasExistingAutosaveAuthority = studioEmptyAutosaveNeedsTombstone({ generation: studioLifecycleDurableGenerationRef.current, pendingFingerprint: studioLifecycleDurablePendingFingerprintRef.current }, studioRevisionProjectGenerationRef.current);
    if (!hasMeaningfulAutosaveContent && !hasExistingAutosaveAuthority) {
      try {
        hasExistingAutosaveAuthority = globalThis.localStorage.getItem(autosaveKey) !== null;
      } catch {
        // OPFS 세대가 없고 브라우저 저장소도 확인할 수 없으면 새 빈 문서로 취급한다.
      }
    }
    if (!hasMeaningfulAutosaveContent && !hasExistingAutosaveAuthority) return;
    const scheduledGeneration = studioRevisionProjectGenerationRef.current;
    const scheduledPendingFingerprint = studioPendingStrokeFingerprint(pendingBatch);
    const scheduledAutosaveSession = autosaveOpfsSessionRef.current;
    const snapshotIsCurrent = createStudioAutosaveSnapshotFence({
      generation: scheduledGeneration,
      pendingFingerprint: scheduledPendingFingerprint,
      session: scheduledAutosaveSession,
    }, () => ({
      generation: studioRevisionProjectGenerationRef.current,
      pendingFingerprint: studioPendingStrokeFingerprint(pendingStrokeCommitsRef.current),
      session: autosaveOpfsSessionRef.current,
    }));
    const canPublishSnapshot = () => editorMountedRef.current
      && initialWriteAllowed()
      && !collaborationAccessRef.current.locked
      && snapshotIsCurrent();
    const busyRetry = createStudioAutosaveBusyRetry({
      isCurrent: () => editorMountedRef.current
        && !collaborationAccessRef.current.locked
        && autosaveOpfsSessionRef.current === scheduledAutosaveSession
        && autosaveDocumentLeaseRef.current?.role === "leader",
      // Re-enter the effect to read the newest history and pending strokes. Reusing the rejected
      // payload could overwrite edits made while a previous tab's persisted writer lease expires.
      requestRetry: () => setAutosaveRetryNonce((current) => current + 1),
    });
    if (
      typeof globalThis !== "undefined"
      && (globalThis as { __studioGroupsDebug?: boolean }).__studioGroupsDebug
    ) {
      console.log(
        `[as-probe] arm gen=${scheduledGeneration} durable=${studioLifecycleDurableGenerationRef.current} fpSame=${scheduledPendingFingerprint === studioLifecycleDurablePendingFingerprintRef.current}`,
      );
    }
    const isImmediateRetry = autosaveRetryNonce !== lastAutosaveRetryNonceRef.current && canPublishSnapshot();
    lastAutosaveRetryNonceRef.current = autosaveRetryNonce;
    const timer = setTimeout(() => {
      if (!canPublishSnapshot()) {
        // Capture fresh ref-backed history instead of assigning a newer timestamp to old ink.
        if (editorMountedRef.current && autosaveOpfsSessionRef.current === scheduledAutosaveSession) {
          setAutosaveRetryNonce((current) => current + 1);
        }
        return;
      }
      if (
        scheduledGeneration <= studioLifecycleDurableGenerationRef.current
        && scheduledPendingFingerprint === studioLifecycleDurablePendingFingerprintRef.current
        && (!isImmediateRetry || saveSyncStore.getSignals().lastFailureAtMs === null)
      ) {
        if (
          typeof globalThis !== "undefined"
          && (globalThis as { __studioGroupsDebug?: boolean }).__studioGroupsDebug
        ) {
          console.log(`[as-probe] skip gen=${scheduledGeneration} durable=${studioLifecycleDurableGenerationRef.current}`);
        }
        return;
      }
      if (!hasMeaningfulAutosaveContent) {
        const sessionPromise = autosaveOpfsSessionRef.current;
        const sqlitePromise = autosaveSqliteStoreRef.current;
        void (async () => {
          const [{ withStudioAutosaveDocumentLeadership }, session, acquiredSqlite] =
            await Promise.all([
              import("./storage/autosave-opfs-session"),
              sessionPromise ?? Promise.resolve(null),
              sqlitePromise ?? Promise.resolve(null),
            ]);
          // persist 경로를 우회하는 옆문 ①. follower 가 여기서 tombstone 을 쓰면 선행 탭이
          // 방금 저장한 문서를 "비었다"로 덮는다.
          const sqlite = withStudioAutosaveDocumentLeadership(
            acquiredSqlite,
            autosaveDocumentLeaseRef.current,
          );
          if (
            !canPublishSnapshot()
            || (
              sessionPromise !== null
              && autosaveOpfsSessionRef.current !== sessionPromise
            )
          ) return;
          const savedAt = new Date().toISOString();
          const attempted: Promise<unknown>[] = [];
          if (session) attempted.push(session.clear(savedAt));
          if (sqlite) attempted.push(sqlite.clear(autosaveKey, savedAt));
          const results = await Promise.allSettled(attempted);
          if (
            results.length === 0
            || results.every((result) => result.status === "rejected")
          ) {
            throw new AggregateError(
              results.map((result) =>
                result.status === "rejected" ? result.reason : null
              ),
              "Studio durable autosave tombstones failed",
            );
          }
          // 새 편집이 clear 도중 시작됐다면 그 편집의 기존 브라우저 복구 슬롯은 보존한다.
          // 뒤따르는 최신 세대 저장이 직렬 OPFS journal을 다시 채운다.
          if (!canPublishSnapshot()) return;
          globalThis.localStorage.removeItem(autosaveKey);
          globalThis.localStorage.removeItem(
            studioLifecycleAutosaveSidecarKey(autosaveKey)
          );
          if (!workId && !remixId) {
            globalThis.localStorage.removeItem(LEGACY_STUDIO_AUTOSAVE_KEY);
          }
          if (!canPublishSnapshot()) return;
          studioLifecycleDurableGenerationRef.current = Math.max(
            studioLifecycleDurableGenerationRef.current,
            scheduledGeneration
          );
          saveSyncStore.noteDurableGeneration(scheduledGeneration);
          studioLifecycleDurablePendingFingerprintRef.current =
            scheduledPendingFingerprint;
        })().catch((cause: unknown) => {
          if (studioAutosaveDocumentBusy(cause)) {
            busyRetry.schedule();
            return;
          }
          // Durable snapshot을 지우지 못했는데 local fallback만 지우면 다음 재진입에서 오래된
          // OPFS 내용이 복원된다. 두 권위를 그대로 보존하고 다음 편집/clear에서 재시도한다.
          reportStudioSaveAuthorityDegraded(cause);
          void reportStudioAutosaveFailure(cause);
          saveSyncStore.noteFailure(Date.now());
          if (import.meta.env.DEV) {
            console.warn("Studio empty autosave tombstone could not be written.", cause);
          }
        });
        return;
      }
      const snapshotSeq = autosaveMonotonicGateRef.current.issueSnapshotSeq(autosaveKey);
      const savedIdx = Math.max(0, pages.findIndex((p) => p.id === currentPageId)), savedPage = pages[savedIdx] ?? pages[0]!;
      const savedPageId = savedPage.id, savedPageLabel = pageDisplayName(savedPage, savedIdx);
      const payload: StudioAutosavePayload = {
        ...buildCurrentStudioProjectFileSnapshot(durablePages, new Date().toISOString()),
        ...(workId && sharedDocument ? { sourceWorkId: workId, sourceRevision: sharedDocument.revision } : {}),
      };
      const sessionPromise = autosaveOpfsSessionRef.current;
      const sqlitePromise = autosaveSqliteStoreRef.current;
      void import("./storage/autosave-opfs-session")
        .then(async ({ persistStudioAutosaveWithOpfsPrimary }) => {
          const [session, sqlite] = await Promise.all([
            sessionPromise ?? Promise.resolve(null),
            sqlitePromise ?? Promise.resolve(null),
          ]);
          saveSyncStore.noteDurability(session || sqlite ? "available" : "unavailable");
          if (!canPublishSnapshot()) return;
          const receipt = await persistStudioAutosaveWithOpfsPrimary({
            session,
            sqlite,
            storage: globalThis.localStorage,
            key: autosaveKey,
            payload,
            isCurrent: canPublishSnapshot,
            onDurableAuthorityDegraded: reportStudioSaveAuthorityDegraded,
          });
          if (
            typeof globalThis !== "undefined"
            && (globalThis as { __studioGroupsDebug?: boolean }).__studioGroupsDebug
          ) {
            console.log(`[as-probe] persisted authority=${receipt.authority} gen=${scheduledGeneration}`);
          }
          if (
            sessionPromise !== null
            && autosaveOpfsSessionRef.current !== sessionPromise
          ) return;
          if (!canPublishSnapshot()) return;
          if (!autosaveMonotonicGateRef.current.admitDurableReceipt(autosaveKey, snapshotSeq)) return;
          studioLifecycleDurableGenerationRef.current = Math.max(studioLifecycleDurableGenerationRef.current, scheduledGeneration);
          studioLifecycleDurablePendingFingerprintRef.current = scheduledPendingFingerprint;
          noteStudioSaveSucceeded(receipt.authority);
          saveSyncStore.noteDurableReceipt({
            savedAtMs: Date.parse(receipt.savedAt) || Date.now(),
            authority: receipt.authority,
            sequence: receipt.sequence,
            revision: receipt.revision,
            generation: scheduledGeneration,
            snapshotSeq,
            pendingFingerprint: scheduledPendingFingerprint,
            savedPageId,
            savedPageLabel,
          });
          // 대표 썸네일은 내구 저장 성공 뒤에만 갱신한다 — 실패해도 저장을 흔들지 않게 비동기로 흘려보낸다.
          void import("./project/project-thumbnail").then(({ syncStudioProjectThumbnailAfterSave }) => syncStudioProjectThumbnailAfterSave({
            storage: globalThis.localStorage, projectId: studioRoute.projectId, payload,
          })).catch(() => undefined);
        })
        .catch((cause: unknown) => {
          if (!canPublishSnapshot() || !autosaveMonotonicGateRef.current.isLatestIssued(autosaveKey, snapshotSeq) || isStudioAutosaveSupersededFailure(cause)) return;
          if (studioAutosaveDocumentBusy(cause)) {
            busyRetry.schedule();
            return;
          }
          // Keep the current in-memory generation dirty. Only an OPFS/SQLite receipt may advance
          // the durable generation; browser KV is compatibility/discard-only in the V12 product.
          // 무음 금지: 상태 레일에 도달시키고, 쿼터 압박이면 복구 저널 공간 회수까지 잇는다.
          void reportStudioAutosaveFailure(cause);
          saveSyncStore.noteFailure(Date.now());
          console.error("Auto-save failed:", cause);
        });
  }, isImmediateRetry ? 0 : 1500);
  return () => {
    clearTimeout(timer);
    busyRetry.dispose();
  };
  }, [canvasW,
    autosaveDocumentLeadership,
    autosaveDocumentLeaseRef,
    autosaveOpfsSessionRef,
    autosaveSqliteStoreRef,
    buildCurrentStudioProjectFileSnapshot,
    pages, pagesHistory,
    master,
    characterBible,
    writerRoom,
    aiProvenance,
    studioComments,
    releaseSchedule,
    publicationAnalytics,
    referenceBoard,
    scenarioImageReferenceDocument,
    title,
    description,
    tagsText,
    linkedTitleId,
    linkedSeriesId,
    linkedChallengeId,
    webtoonTheme,
    panelGutter,
    currentPageId,
    publishProfile,
    publishAiUsage,
    publishAiDisclosure,
    publishCompliance,
    publishPackageSettings,
    publishPackageCredits,
    autosaveKey,
    workHydrated,
    collaborationDocumentLocked,
    autosaveChecked,
    autosaveRetryNonce,
    initialRecoveryAdmission,
    initialRecoveryBlocked,
    collaborationAccessRef,
    editorMountedRef,
    hasAutosave,
    workId,
    studioRoute.projectId,
    remixId,
    sharedDocument,
    pagesHiRef,
    pagesHistoryRef,
    saveSyncStore,
    studioRevisionProjectGenerationRef,
  ]);

  // 서버 자동저장 — 위 로컬 임시저장(브라우저 저장소)과 별개로, 손을 놓은 지 45초가 지나면
  // 조용히 서버에도 임시저장해 기기를 바꾸거나 브라우저 데이터가 사라져도 작업이 남게 한다.
  // 아직 한 번도 저장하지 않은 새 문서(workId 없음)는 첫 저장에 제목 입력 등 게시 흐름이
  // 필요해 대상에서 뺀다. 실시간 공동 편집 문서(sharedDocument)는 CRDT 자체가 이미 계속
  // 서버에 반영하는 중이라 이 경로와 경합시키지 않는다.
  // handleSave는 렌더마다 새 함수라 deps에 그대로 넣으면 이 이펙트가 매 렌더 재실행되어
  // 45초 유휴 디바운스가 절대 채워지지 않는다 — ref에 최신 클로저만 담아 우회한다.
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  useEffect(() => runStudioServerAutosaveIdleEffect({
    workId, hasSharedDocument: Boolean(sharedDocument), loggedIn, collaborationDocumentLocked,
    workHydrated, title, pages, master, characterBible, documentSaveInFlightRef, drawingRef,
    drawingPointerTransportRef, handleSaveRef,
  }), [
    pages, master, characterBible, workId, sharedDocument, loggedIn,
    collaborationDocumentLocked, workHydrated, title, documentSaveInFlightRef,
  ]);

  // An unresolved recovery remains authoritative until the artist restores or clears it. New edits
  // made while the banner is open are written to the lifecycle sidecar on route/pagehide instead
  // of silently dismissing and overwriting that recovery.

  // 로드 시 임시저장 확인 리스너 — 최초 로컬 조회는 늦은 실제 결과를 기다린다.
  useEffect(() => {
    if (!workHydrated) return;
    autosaveRecoveryCandidateRef.current = null;
    setInitialRecoveryChecked(false);
    if (collaborationDocumentLocked) {
      setHasAutosave(false);
      setAutosaveRestoreBlockedReason(null);
      setAutosaveCheckFailed(false);
      setAutosaveCheckedDocumentKey(autosaveKey);
      setAutosaveChecked(true);
      return;
    }
    if (sharedRecoveryVisit?.resolved()) return;
    setAutosaveCheckFailed(false);
    setAutosaveCheckedDocumentKey(null);
    setAutosaveChecked(false);
    let cancelled = false;
    const controller = new AbortController();
    const sessionPromise = autosaveOpfsSessionRef.current;
    const sqlitePromise = autosaveSqliteStoreRef.current;
    const protectedInitialRead = initialRecoveryAdmission.blocked(autosaveKey);
    const failInitialRead = () => {
      setInitialRecoveryChecked(false);
      setAutosaveCheckFailed(true);
      setAutosaveCheckedDocumentKey(autosaveKey);
      setAutosaveChecked(true);
    };
    const runDiscovery = () => {
      const fence = createStudioAutosaveDiscoveryFence({
        key: autosaveKey, session: sessionPromise, sqlite: sqlitePromise, ticket: captureStudioMutationTicket(),
      }, () => ({
        key: projectBackupReadinessRef.current.documentKey, session: autosaveOpfsSessionRef.current, sqlite: autosaveSqliteStoreRef.current,
        access: { ...collaborationAccessRef.current, mounted: editorMountedRef.current, aborted: controller.signal.aborted },
        leaseDocumentKey: autosaveDocumentLeaseRef.current?.documentKey ?? null, saving: documentSaveInFlightRef.current,
        drawing: Boolean(drawingRef.current || requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession()),
        pendingStroke: Boolean(pendingStrokeCommitsRef.current),
      }));
      void (async () => {
        let saved: import("./storage/autosave-opfs-session").StudioAutosaveRecoveryCandidate | null;
        let recoveryCheckFailed: boolean;
        let confirmedEmpty = false;
        try {
          const input = { key: autosaveKey, storage: globalThis.localStorage, session: sessionPromise ?? Promise.resolve(null), sqlite: sqlitePromise ?? Promise.resolve(null) };
          const reconciliation = protectedInitialRead
            ? await discoverStudioAutosaveRecovery({ ...input, signal: controller.signal, isCurrent: fence.isCurrent, onDelayed: (phase) => {
              if (!fence.sameDocument()) return;
              failInitialRead();
              if (import.meta.env.DEV) console.warn("Studio initial autosave recovery is still pending.", { phase, documentKey: autosaveKey });
            } })
            : await discoverStudioAutosaveRecoveryBounded(input);
          saved = reconciliation.candidate;
          recoveryCheckFailed = reconciliation.authority === null || (protectedInitialRead && !saved && Boolean(reconciliation.emptyReadIncomplete));
          confirmedEmpty = !saved && !recoveryCheckFailed && !reconciliation.emptyReadIncomplete;
        } catch (cause) {
          if (cancelled || controller.signal.aborted) return;
          if (protectedInitialRead && (cause instanceof StudioAutosaveDiscoverySupersededError || !fence.isCurrent())) {
            if (fence.sameDocument()) failInitialRead();
            return;
          }
          saved = readStudioCompatibilityRecovery(autosaveKey);
          recoveryCheckFailed = saved === null;
          reportStudioSaveAuthorityDegraded(cause);
          if (import.meta.env.DEV) console.warn("Studio OPFS autosave reconciliation fell back.", cause);
        }
        if (cancelled) return;
        if (protectedInitialRead && !fence.isCurrent()) {
          if (fence.sameDocument()) failInitialRead();
          return;
        }
        setInitialRecoveryChecked(!recoveryCheckFailed);
        autosaveRecoveryCandidateRef.current = saved;
        if (confirmedEmpty) sharedRecoveryVisit?.resolve();
        const compatibilityOnly = saved?.authority === "browser-storage-compatibility";
        setAutosaveRestoreBlockedReason(studioAutosaveRecoveryBlockedReason(saved, workId, sharedDocument));
        if (compatibilityOnly) reportStudioSaveAuthorityDegraded(new Error(
          "OPFS와 SQLite 자동저장 원본을 읽지 못해 localStorage 호환 백업만 찾았어요. JSON 백업만 허용해요."
        ));
        setHasAutosave(Boolean(saved));
        setAutosaveCheckFailed(recoveryCheckFailed);
        setAutosaveCheckedDocumentKey(autosaveKey);
        setAutosaveChecked(true);
      })();
    };
    // 화면 종류는 최초 복구 조회의 우선순위만 결정한다. 같은 원고에서 도구를 오갈 때
    // 조회를 다시 시작하면 이전 자동저장본이 방금 편집한 내용을 덮어쓸 수 있다.
    const cancelIdle = scheduleAutosaveDiscovery(previousRoutedSurfaceRef.current === "bg3d", runDiscovery, scheduleIdle);
    return () => { cancelled = true; controller.abort(); cancelIdle(); };
  }, [
    autosaveKey, autosaveOpfsSessionRef, autosaveSqliteStoreRef, collaborationDocumentLocked,
    remixId, sharedDocument, sharedRecoveryVisit, workHydrated, workId,
    initialRecoveryAdmission, initialRecoverySessionRevision, captureStudioMutationTicket, projectBackupReadinessRef,
    collaborationAccessRef, editorMountedRef, autosaveDocumentLeaseRef, documentSaveInFlightRef,
  ]);

  function setRecoveryAvailable(available: boolean) {
    if (!available) sharedRecoveryVisit?.resolve();
    setHasAutosave(available);
  }

  // Autosave runtime owns these actions; wrappers preserve effect dependency tracking.
  function prepareStudioDocumentReplacement(
    label: string,
    options: { flushPending: boolean } = { flushPending: false }
  ): boolean {
    return guardStudioDocumentReplacement(
      {
        drawingRef,
        drawingPointerTransportRef,
        pendingStrokeCommitsRef,
        flushPendingStrokeCommitsRef,
        setError: (message) => setError(message),
      },
      label,
      options
    );
  }

  async function restoreAutosave() {
    await restoreStudioAutosaveRecovery({
      preserveCurrentDocument: () => saveNamedCheckpoint("이어서 그리기 전 자동 보관"),
      autosaveRecoveryCandidateRef,
      canApplyStudioMutation: (ticket) => canApplyStudioMutation(ticket),
      captureStudioMutationTicket: () => captureStudioMutationTicket(),
      collaborationDocumentLocked,
      collaborationLockMessage,
      drawingPointerTransportRef,
      drawingRef,
      hydrateStudioSidecarDocuments: (input) => hydrateStudioSidecarDocuments(input),
      pages,
      pagesHiRef,
      pagesHistoryCommandJournalRef,
      pagesHistoryRef,
      pendingStrokeCommitsRef,
      prepareStudioDocumentReplacement,
      resetAdvancedFillForDocumentReplacement: resetDocumentPreviews,
      resetStudioHistoryJournal: () => resetStudioHistoryJournal(),
      resetStudioHistoryRetention: () => resetStudioHistoryRetention(),
      setAiProvenance,
      setAutosaveRestoreBlockedReason,
      setCurrentPageId: (next) => setCurrentPageId(next),
      setDescription,
      setError: (message) => setError(message),
      setHasAutosave: setRecoveryAvailable,
      setMaster,
      setPagesHi,
      setPagesHistory,
      setPanelGutter,
      setPublicationAnalytics,
      setPublishAiDisclosure,
      setPublishAiUsage,
      setPublishCompliance,
      setPublishPackageCredits,
      setPublishPackageSettings,
      setPublishProfile,
      setReferenceBoard,
      setReleaseSchedule,
      setScenarioImageReferenceDocumentState,
      setStudioComments,
      setTagsText,
      setTitle,
      setWebtoonTheme,
      sharedDocument,
      workId,
    });
  }

  function clearAutosaveDurableAuthority() {
    clearStudioAutosaveDurableAuthority({
      autosaveKey,
      autosaveOpfsSessionRef,
      autosaveSqliteStoreRef,
    });
  }

  function clearAutosaveRecord(canClearAutosave: () => boolean) {
    return clearStudioAutosaveRecord({
      canClearAutosave,
      autosaveKey,
      autosaveRecoveryCandidateRef,
      clearAutosaveDurableAuthority: () => persistStudioAutosaveDeletion({
        autosaveKey, autosaveOpfsSessionRef, autosaveSqliteStoreRef,
      }),
      remixId,
      setAutosaveRestoreBlockedReason,
      setHasAutosave: setRecoveryAvailable,
      workId,
    });
  }

  /** Clear recovery through the shared confirmation and durable-authority transaction. */
  async function clearAutosave() {
    const ticket = captureStudioMutationTicket();
    await requestStudioAutosaveClear({
      canClearAutosave: () => canApplyStudioMutation(ticket),
      autosaveRecoveryCandidateRef,
      clearAutosaveRecord: () => clearAutosaveRecord(() => canApplyStudioMutation(ticket)),
    });
  }

  function downloadAutosaveBackup() {
    downloadStudioAutosaveBackup({
      autosaveRecoveryCandidateRef,
      setError: (message) => setError(message),
      title,
    });
  }

  // 화면 드래그 스크롤(Space + Drag · 핸드 툴) 및 미니맵 스크롤 핸들러
  const {
    onWrapMouseDown, onWrapMouseMove, onWrapMouseUp, onMinimapClick, onMinimapKeyDown,
  } = buildStudioWrapPanAndMinimapHandlers({
    isSpacePressed, tool, isPanning, setIsPanning, wrapRef, panStartRef,
    flushScrollViewportCommitRef, canvasH, canvasW, canvasFlipH, canvasRotation, effScale, updateScrollPos,
  });

  function projectStudioClientPointToDocument(clientX: number, clientY: number) {
    const host = zoomHostRef.current;
    if (!host) return null;
    return projectStudioHostClientPointToDocument({
      clientX, clientY, hostRect: host.getBoundingClientRect(), canvasWidth: canvasW, canvasHeight: canvasH, canvasFlipH, canvasRotation,
    });
  }

  function currentVisibleCanvasPlacement() {
    const host = zoomHostRef.current;
    const wrap = wrapRef.current;
    if (!host || !wrap) return null;
    return resolveStudioHostVisibleCanvasPlacement({
      canvasWidth: canvasW, canvasHeight: canvasH, canvasFlipH, canvasRotation,
      hostRect: host.getBoundingClientRect(), viewportRect: wrap.getBoundingClientRect(),
    });
  }

  function currentCanvasInsertionTarget(): {
    key: string;
    center: { x: number; y: number };
    placement: CanvasImagePlacement;
  } {
    return resolveStudioHostCanvasInsertionTarget({
      selected, canvasWidth: canvasW, canvasHeight: canvasH, activePageId: activePage.id, masterEditMode,
      getVisiblePlacement: currentVisibleCanvasPlacement,
    });
  }

  function nextAssetInsertionPlacement(): CanvasImagePlacement {
    const target = currentCanvasInsertionTarget();
    const now = Date.now();
    const previous = assetInsertSequenceRef.current;
    const count = previous && previous.key === target.key && now - previous.lastAt < 5_000
      ? previous.count + 1
      : 0;
    assetInsertSequenceRef.current = { key: target.key, count, lastAt: now };
    const bounds = target.placement.bounds;
    const step = bounds
      ? Math.max(10, Math.min(18, Math.min(bounds.width, bounds.height) / 18))
      : 18;
    return {
      ...target.placement,
      anchor: cascadeCanvasPlacementAnchor(target.center, count, step),
    };
  }

  async function loadCommunityAssetContent(asset: SharedAssetCatalogItem) {
    if (sharedAssetContentInFlightRef.current.has(asset.id)) {
      throw new Error(t("studio.hostStatus.assetOriginalAlreadyLoading", "이 소재 원본을 이미 불러오고 있어요."));
    }
    sharedAssetContentInFlightRef.current.add(asset.id);
    try {
      const { getSharedAssetContent } = await import("@/platform/creator-client");
      const content = await getSharedAssetContent(asset.id);
      return await verifyStudioSharedAssetContent(asset, content);
    } finally {
      sharedAssetContentInFlightRef.current.delete(asset.id);
    }
  }

  function recordCommunityAssetUse(assetId: string) {
    if (!studioAuthUserId) return;
    void import("@/platform/creator-client")
      .then(({ markSharedAssetUsed }) => markSharedAssetUsed(assetId))
      .catch(() => {
        // Usage analytics must never roll back a successful, locally persisted insertion.
      });
  }

  /** 캔버스에 놓은 작업·3D·VRM 파일은 지연 로드 경계를 지키며 알맞은 핸들러로 넘긴다. */
  const importDroppedStudioDocument = (plan: StudioCanvasDropImportPlan, runImport: typeof import("./canvas/studio-canvas-drop-import").runStudioCanvasDropImport) => runImport(
    plan,
    { psd: handleImportPsd, interchange: handleImportInterchangeArchive, brushPack: handleBrushPackImportFromMenu,
      scene3d: () => { setBg3dInitialDataUrl(undefined); setBg3dInitialScene(undefined); setBg3dInitialElementId(undefined); setBg3dOpen(true); },
      characterVrm: () => { setPoserInitialDataUrl(undefined); setPoserInitialElementId(undefined); setPoserVrmOpen(true); },
      motionVrma: () => { setPoserInitialDataUrl(undefined); setPoserInitialElementId(undefined); setPoserVrmOpen(true); } },
    { documentLocked: collaborationDocumentLocked, lockMessage: collaborationLockMessage, brushPackBusy: brushPackImporting, setError, setNotice: setStatusNotice,
      documentImportBusy: psdImportBusy || interchangeImportBusy || documentImportOperationRef.current !== null },
  );

  const onWrapDrop = async (e: React.DragEvent) => {
    clearStudioDropIndicator(e.currentTarget);
    const hasFiles = studioTransferHasFiles(e.dataTransfer);
    if (!studioTransferCanInsert(e.dataTransfer) && !hasFiles) return;
    e.preventDefault();
    if (
      !consumeStudioInsertDropTransfer(
        consumedInsertDropTransfersRef.current,
        e.dataTransfer
      )
    ) return;
    const mutationTicket = captureStudioMutationTicket();
    const wrap = wrapRef.current;
    if (!wrap) return;
    // 이벤트 풀링/await 후 무효화 대비 — 좌표·파일·데이터를 동기적으로 먼저 캡처.
    const cx = e.clientX;
    const cy = e.clientY;
    const droppedFiles = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    const assetData = e.dataTransfer.getData(STUDIO_ASSET_DRAG_MIME);
    const insertData = e.dataTransfer.getData(STUDIO_INSERT_DRAG_MIME);
    // Custom MIME must be read synchronously during the drop event (browser clears after).
    const objectInsertData = e.dataTransfer.getData(STUDIO_OBJECT_INSERT_DRAG_MIME);
    if (objectInsertData) {
      const objectPayload = parseStudioObjectInsertDragPayload(objectInsertData);
      if (objectPayload) {
        openStudioObjectInsert({ openTarget: objectPayload.openTarget, sourceId: objectPayload.sourceId });
        return;
      }
    }
    const dropStagePoint = () => {
      const rect = wrap.getBoundingClientRect();
      const pointer = projectStudioClientPointToDocument(cx, cy)
        ?? projectStudioViewPointToDocument({
          documentWidth: canvasW, documentHeight: canvasH, canvasFlipH, canvasRotation,
          x: (cx - rect.left + wrap.scrollLeft) / effScale, y: (cy - rect.top + wrap.scrollTop) / effScale,
        });
      return resolveStudioInsertTarget({ documentWidth: canvasW, documentHeight: canvasH, pointer }).anchor;
    };

    if (insertData) {
      const targetPageId = activePage.id, targetMasterEditMode = masterEditMode, insertDropPoint = dropStagePoint();
      const { parseStudioInsertDragPayload } = await import("./workspace/insert-drag");
      if (!isStudioPasteScopeCurrent({
        mutationAllowed: canApplyStudioMutation(mutationTicket), reviewLocked: activeSurfaceReviewLockedRef.current,
        targetPageId, currentPageId: currentPageIdRef.current, targetMasterEditMode, currentMasterEditMode: masterEditModeRef.current,
      })) return;
      const parsed = parseStudioInsertDragPayload(insertData);
      if (!parsed) return;
      if (parsed.kind === "bubble") addBubble(parsed.variant, insertDropPoint);
      else if (parsed.kind === "sticker") addSticker(parsed.emoji, insertDropPoint);
      else addText(insertDropPoint);
      return;
    }

    const placeAt = (
      src: string, width: number, height: number, isAnimatedGif = false,
      elementPatch?: Partial<ImageEl> & { name?: string }, fixedPoint?: { x: number; y: number },
    ) => {
      const { x, y } = fixedPoint ?? dropStagePoint();
      const placed = createCanvasImageElement({
        id: uid(), src, canvasWidth: canvasW, canvasHeight: canvasH, sourceWidth: width, sourceHeight: height,
        placement: { anchor: { x, y }, bounds: { x: 0, y: 0, width: canvasW, height: canvasH }, inset: 40 },
      });
      setError(null);
      return addEl({ ...placed, ...(isAnimatedGif ? { isAnimatedGif: true } : {}), ...elementPatch });
    };

    if (hasFiles && !assetData) {
      const targetPageId = activePage.id, targetMasterEditMode = masterEditMode, point = dropStagePoint();
      const isScopeCurrent = () => isStudioPasteScopeCurrent({ mutationAllowed: canApplyStudioMutation(mutationTicket), reviewLocked: activeSurfaceReviewLockedRef.current, targetPageId, currentPageId: currentPageIdRef.current, targetMasterEditMode, currentMasterEditMode: masterEditModeRef.current });
      const runtime = await import("./canvas/studio-canvas-drop-import").catch(() => null);
      if (!isScopeCurrent()) return;
      if (!runtime) {
        setError(t("studio.hostStatus.dropImportUnavailable", "파일 가져오기를 열지 못했어요. 다시 놓아 주세요."));
        return;
      }
      const plan = runtime.planStudioCanvasMultiFileDrop(droppedFiles);
      if (plan.primaryImport) {
        importDroppedStudioDocument({ kind: "import", ...plan.primaryImport }, runtime.runStudioCanvasDropImport);
      } else if (!plan.images.length) {
        setError(plan.errorMessage ?? runtime.studioCanvasDropUnsupportedMessage());
      } else {
        await runtime.placeStudioCanvasDroppedImages(plan.images, plan.rejected.length, point, {
          loadImage: (file) => loadStudioCanvasImageFile(file), isScopeCurrent,
          placeAt: ({ src, width, height, isAnimatedGif }, target) => placeAt(src, width, height, isAnimatedGif, undefined, target),
          setNotice: setStatusNotice, setError, fallbackErrorMessage: t("studio.hostStatus.imageAddFailed", "이미지를 추가하지 못했어요."),
        });
      }
      return;
    }

    // 2) 내부 에셋 패널에서 드래그한 경우.
    if (!assetData) return;
    try {
      const targetPageId = activePage.id, targetMasterEditMode = masterEditMode;
      const assetDropPoint = dropStagePoint();
      const { parseStudioAssetDragPayload } = await import("./workspace/shared-asset-drag");
      if (!isStudioPasteScopeCurrent({
        mutationAllowed: canApplyStudioMutation(mutationTicket), reviewLocked: activeSurfaceReviewLockedRef.current,
        targetPageId, currentPageId: currentPageIdRef.current, targetMasterEditMode, currentMasterEditMode: masterEditModeRef.current,
      })) return;
      const payload = parseStudioAssetDragPayload(assetData);
      if (!payload) return;
      if (payload.source === "community") {
        const asset = shared.find((candidate) => candidate.id === payload.assetId);
        if (!asset) {
          setError(t("studio.hostStatus.sharedAssetListChanged", "공유 소재 목록이 바뀌었어요. 목록을 새로고침한 뒤 다시 시도해 주세요."));
          return;
        }
        const communityAssetCredit = createStudioCommunityAssetCredit({
          assetId: asset.id, authorName: asset.author.name, license: asset.license, licenseLabel: asset.licenseLabel,
          licenseUrl: asset.licenseUrl, attributionText: asset.attributionText, containsAi: asset.containsAi,
        });
        if (!communityAssetCredit) {
          setError(t("studio.hostStatus.communityAssetLicenseUnverified", "사용권을 확인할 수 없는 커뮤니티 소재는 캔버스에 추가할 수 없어요."));
          return;
        }
        const content = await loadCommunityAssetContent(asset);
        if (!isStudioPasteScopeCurrent({
          mutationAllowed: canApplyStudioMutation(mutationTicket), reviewLocked: activeSurfaceReviewLockedRef.current,
          targetPageId, currentPageId: currentPageIdRef.current, targetMasterEditMode, currentMasterEditMode: masterEditModeRef.current,
        })) return;
        const inserted = placeAt(content.dataUrl, content.width, content.height, false, {
          name: asset.name, communityAssetCredit,
        }, assetDropPoint);
        if (inserted) recordCommunityAssetUse(asset.id);
        return;
      }
      if (payload.source === "local") placeAt(payload.src, payload.width, payload.height, false, undefined, assetDropPoint);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("studio.hostStatus.sharedAssetOriginalLoadFailed", "공유 소재 원본을 불러오지 못했어요."));
    }
  };

  // 우클릭 컨텍스트 메뉴 바깥 클릭시 닫기
  useEffect(() => {
    const handleCloseMenu = () => {
      if (contextMenu.visible) {
        setContextMenu((prev) => ({ ...prev, visible: false }));
      }
    };
    globalThis.addEventListener("click", handleCloseMenu);
    return () => globalThis.removeEventListener("click", handleCloseMenu);
  }, [contextMenu.visible]);

  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const nodeRefsRef = useRef<Record<string, Konva.Node | null>>({});
  // 캔버스 memo 자식은 prop 경유 ref-map 변이가 금지(React Compiler)라 노드 등록을 에디터로 승격.
  function setElementNodeRef(elId: string, node: Konva.Node | null) {
    nodeRefsRef.current[elId] = node;
  }
  useLayoutEffect(() => {
    const pending = pendingCommittedGroupDrawResetRef.current;
    if (!pending) return;
    if (
      activePage.id !== pending.pageId ||
      masterEditMode !== pending.masterEditMode
    ) {
      pendingCommittedGroupDrawResetRef.current = null;
      return;
    }
    if (elements === pending.sourceElements) return;
    pendingCommittedGroupDrawResetRef.current = null;
    const currentById = new Map(elements.map((element) => [element.id, element]));
    const dirtyLayers = new Set<Konva.Layer>();
    for (const id of pending.drawIds) {
      if (currentById.get(id)?.type !== "draw") continue;
      const node = nodeRefsRef.current[id];
      if (!node || (node.x() === 0 && node.y() === 0)) continue;
      node.position({ x: 0, y: 0 });
      const layer = node.getLayer();
      if (layer) dirtyLayers.add(layer);
    }
    for (const layer of dirtyLayers) layer.batchDraw();
  }, [activePage.id, elements, masterEditMode]);
  useLayoutEffect(
    () => () => {
      pendingCommittedGroupDrawResetRef.current = null;
    },
    []
  );
  const drawingRef = useRef<DrawEl | null>(null);
  const hokusaiLiveProviderRef = useRef<StudioHokusaiLiveBrushProvider>(null as never);
  hokusaiLiveProviderRef.current ??= new StudioHokusaiLiveBrushProvider();
  const hokusaiLiveOverlaySurfaceRef =
    useRef<StudioHokusaiLiveOverlaySurfaceState | null>(null);
  const hokusaiLiveStrokeRef = useRef<StudioHokusaiPinnedLiveStroke | null>(null);
  const hokusaiLiveOverlayVisibleRef = useRef(false);
  const hokusaiLiveFinalizingRef = useRef(false);

  function clearStudioHokusaiRetainedDraftPixels(
    state: StudioHokusaiPinnedLiveStroke,
  ): void {
    if (liveDraftVisualRef.current?.id === state.strokeId) {
      liveDraftVisualRef.current = null;
      liveDraftPendingRef.current = null;
      liveDraftDirectRef.current = false;
    }
    if (draftPreviewStoreRef.current.getSnapshot().active?.id === state.strokeId) {
      draftPreviewStoreRef.current.setActive(null);
      draftPreviewNormalLayerRef.current?.drawScene();
      draftPreviewDynamicLayerRef.current?.drawScene();
    }
    liveDraftLayerRef.current?.drawScene();
  }

  function failStudioHokusaiLiveStroke(state: StudioHokusaiPinnedLiveStroke, reason: string): void {
    runStudioFailHokusaiLiveStroke({
      state, releaseStudioHokusaiLivePresentation, hokusaiLiveOverlaySurfaceRef,
      hokusaiLiveOverlayVisibleRef, clearStudioHokusaiRetainedDraftPixels, setError,
      errorMessage: t("studio.hostStatus.hokusaiEngineLost", { reason }, "선택한 Hokusai 엔진을 유지하지 못해 이 획을 저장하지 않아요. 다른 렌더러로 자동 전환하지 않아요. {reason}"),
    });
  }

  function releaseStudioHokusaiLivePresentation(
    state: StudioHokusaiPinnedLiveStroke,
  ): void {
    if (hokusaiLiveStrokeRef.current !== state) return;
    hokusaiLiveOverlaySurfaceRef.current?.renderer.clear();
    clearStudioHokusaiRetainedDraftPixels(state);
    hokusaiLiveOverlayVisibleRef.current = false;
    hokusaiLiveStrokeRef.current = null;
    hokusaiLiveFinalizingRef.current = false;
    liveDraftLayerRef.current?.drawScene();
  }

  function onHokusaiCanonicalImageReady(
    elementId: string,
    pngHash: `sha256:${string}`,
  ): void {
    const state = hokusaiLiveStrokeRef.current;
    if (
      !state
      || !state.transactionCommitted
      || state.canonicalImageId !== elementId
      || state.canonicalPngHash !== pngHash
    ) return;
    // StudioKonvaImageNode has synchronously drawn this exact decoded PNG into the main layer.
    // Only that receipt may relinquish the live material canvas; a guessed rAF is not authority.
    releaseStudioHokusaiLivePresentation(state);
  }

  function discardStudioHokusaiLiveStroke(strokeId?: string | null): void {
    const state = hokusaiLiveStrokeRef.current;
    if (!state || (strokeId && state.strokeId !== strokeId)) return;
    state.abortController.abort();
    hokusaiLiveOverlaySurfaceRef.current?.renderer.clear();
    clearStudioHokusaiRetainedDraftPixels(state);
    hokusaiLiveOverlayVisibleRef.current = false;
    hokusaiLiveStrokeRef.current = null;
    hokusaiLiveFinalizingRef.current = false;
  }

  function setHokusaiLiveOverlaySurface(
    binding: StudioHokusaiLiveOverlaySurfaceBinding | null,
  ): void {
    const previous = hokusaiLiveOverlaySurfaceRef.current;
    if (previous?.binding.canvas === binding?.canvas
      && previous?.binding.surfaceKey === binding?.surfaceKey) return;
    previous?.renderer.dispose();
    hokusaiLiveOverlaySurfaceRef.current = binding
      ? {
          binding,
          renderer: new StudioHokusaiLiveOverlayRenderer(binding.canvas),
        }
      : null;
    const active = hokusaiLiveStrokeRef.current;
    if (active && !active.failed && active.surfaceKey !== binding?.surfaceKey) {
      if (active.transactionCommitted) {
        releaseStudioHokusaiLivePresentation(active);
        return;
      }
      failStudioHokusaiLiveStroke(
        active,
        "캔버스 보기 배율·스크롤 또는 표면 크기가 획 도중 바뀌었어요.",
      );
    }
  }

  function appendStudioHokusaiAuthoritativeSuffix(element: DrawEl, requestedStartSampleIndex: number): void {
    runStudioAppendHokusaiAuthoritativeSuffix({
      element, requestedStartSampleIndex, hokusaiLiveStrokeRef, failStudioHokusaiLiveStroke,
      fallbackErrorMessage: t("studio.hostStatus.authoritySampleSendFailed", "권위 샘플 전송에 실패했어요."),
    });
  }

  function beginStudioHokusaiLiveStroke(element: DrawEl): boolean {
    const surface = hokusaiLiveOverlaySurfaceRef.current;
    const color = studioHokusaiColor(element.stroke);
    if (
      !surface
      || hokusaiLiveFinalizingRef.current
      || hokusaiLiveStrokeRef.current
      || !studioHokusaiLiveStrokeSelected(element)
      || element.fill
      || (element.symmetry?.type ?? "none") !== "none"
      || quickShapeActive
      || postCorrection > 0
      || masterEditMode
      || canvasFlipH
      || canvasRotation !== 0
      || !color
    ) return false;
    // Hokusai finishes asynchronously. Start it only from a clean history boundary so its one
    // canonical transaction cannot overtake an older 200ms deferred stroke batch.
    if (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current()) return false;
    const route = hokusaiLiveProviderRef.current.admitStroke({
      brushId: element.brush ?? "pen",
      catalogId: element.brushCatalogId,
      documentWidth: canvasW,
      documentHeight: canvasH,
      firstX: element.points[0] ?? 0,
      firstY: element.points[1] ?? 0,
      radiusPixels: Math.max(0.5, studioLiveBrushEffectiveDiameter(element) / 2),
      color,
      opacity: Math.max(0.01, Math.min(1, element.opacity ?? 1)),
      seed: studioHokusaiStrokeSeed(element),
    });
    if (route.status !== "ready") return false;

    const abortController = new AbortController();
    const state: StudioHokusaiPinnedLiveStroke = {
      abortController,
      pageId: activePage.id,
      route,
      strokeId: element.id,
      surfaceKey: surface.binding.surfaceKey,
      beginPromise: null,
      session: null,
      queuedSamples: [],
      forwardedSampleCount: 0,
      lastAppendedSequence: 0,
      lastMaterialFrameSequence: 0,
      overlayPresented: false,
      failed: false,
      finishing: false,
      finalDrawing: null,
      canonicalImageId: null,
      canonicalPngHash: null,
      transactionCommitted: false,
    };
    hokusaiLiveStrokeRef.current = state;
    hokusaiLiveOverlayVisibleRef.current = false;
    state.beginPromise = hokusaiLiveProviderRef.current.beginStroke(route, {
      strokeId: element.id,
      signal: abortController.signal,
      onFrame: (frame) => {
        if (hokusaiLiveStrokeRef.current !== state || state.failed) return;
        const currentSurface = hokusaiLiveOverlaySurfaceRef.current;
        if (!currentSurface || currentSurface.binding.surfaceKey !== state.surfaceKey) {
          failStudioHokusaiLiveStroke(state, "라이브 표면의 좌표계가 바뀌었어요.");
          return;
        }
        const presented = currentSurface.renderer.present(
          frame,
          currentSurface.binding.projection,
        );
        if (presented.status !== "presented") {
          failStudioHokusaiLiveStroke(state, t("studio.hostStatus.textureFramePresentFailed", "질감 프레임을 캔버스에 표시하지 못했어요."));
          return;
        }
        if (frame.phase === "live") {
          state.lastMaterialFrameSequence = Math.max(
            state.lastMaterialFrameSequence,
            frame.sequence,
          );
        }
        if (!state.overlayPresented) {
          state.overlayPresented = true;
          hokusaiLiveOverlayVisibleRef.current = true;
          clearStudioHokusaiRetainedDraftPixels(state);
          // Input geometry was retained only as non-presented canonical data. This exact material
          // frame is the first event allowed to make the selected Hokusai operation visible.
        }
      },
    });
    void state.beginPromise.then((session) => {
      if (hokusaiLiveStrokeRef.current !== state || state.failed) {
        session.cancel("epoch-replaced");
        return;
      }
      state.session = session;
      if (state.queuedSamples.length > 0) {
        const queued = state.queuedSamples;
        state.queuedSamples = [];
        try {
          state.lastAppendedSequence = session.append(queued);
        } catch (cause) {
          failStudioHokusaiLiveStroke(
            state,
            cause instanceof Error ? cause.message : t("studio.hostStatus.initialSampleSendFailed", "초기 샘플 전송에 실패했어요."),
          );
        }
      }
    }).catch((cause) => {
      if (hokusaiLiveStrokeRef.current !== state || state.failed) return;
      failStudioHokusaiLiveStroke(
        state,
        cause instanceof Error ? cause.message : t("studio.hostStatus.naturalMediaWorkerStartFailed", "자연매체 Worker를 시작하지 못했어요."),
      );
    });
    appendStudioHokusaiAuthoritativeSuffix(element, 0);
    return true;
  }

  useEffect(() => {
    if (!studioHokusaiProductLivePreset(brush, activeCatalogBrush.id)) return;
    void hokusaiLiveProviderRef.current.prewarm().catch(() => undefined);
  }, [activeCatalogBrush.id, brush]);

  useEffect(() => () => {
    hokusaiLiveStrokeRef.current?.abortController.abort();
    hokusaiLiveStrokeRef.current = null;
    hokusaiLiveOverlayVisibleRef.current = false;
    hokusaiLiveOverlaySurfaceRef.current?.renderer.dispose();
    hokusaiLiveOverlaySurfaceRef.current = null;
    hokusaiLiveProviderRef.current.close();
  }, []);

  const [livingInkState, setLivingInkState] = useState<StudioLivingInkStudioState>("unavailable");
  const [livingInkStateMessage, setLivingInkStateMessage] = useState<string | undefined>();
  const [livingInkMode, setLivingInkMode] = useState<StudioLivingInkStrokeMode>("ink");
  const [livingInkPhysicalBrushKey, setLivingInkPhysicalBrushKey] = useState<string | null>(null);
  const currentLivingInkExplicitBrushKey = studioLivingInkExplicitBrushKey(
    brush,
    activeCatalogBrush.id,
  );
  const livingInkPhysicalModeEnabled = STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED
    && currentLivingInkExplicitBrushKey !== null
    && livingInkPhysicalBrushKey === currentLivingInkExplicitBrushKey;
  useEffect(() => {
    // Opt-in state belongs to one exact brush identity. Never resurrect it after a brush switch.
    setLivingInkPhysicalBrushKey(null);
  }, [currentLivingInkExplicitBrushKey]);
  const [livingInkScope, setLivingInkScope] = useState<"all" | "selection">("all");
  const [livingInkMaterial, setLivingInkMaterial] = useState<StudioLivingInkMaterialControls>(
    () => ({ ...DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS }),
  );
  const [livingInkBusy, setLivingInkBusy] = useState(false);
  const livingInkAdmissionReadinessRef = useRef({ state: livingInkState, busy: livingInkBusy });
  livingInkAdmissionReadinessRef.current = { state: livingInkState, busy: livingInkBusy };
  /** Dual-wield routing: once a pen has been seen, a finger draws water; barrel swaps ink/water. */
  const livingInkInputRoutingRef = useRef<StudioLivingInkInputRoutingState>(
    createDefaultLivingInkInputRoutingState("ink"),
  );
  const livingInkForceTouchRef = useRef<number | null>(null);
  function releaseLivingInkInputPointer(): void {
    livingInkInputRoutingRef.current = Object.freeze({
      ...livingInkInputRoutingRef.current,
      activePointerId: null,
    });
  }
  useEffect(() => {
    // Safari trackpad Force Touch → wash pressure. webkitForce is 1..~3.3; map to 0..1.
    const onForce = (event: Event) => {
      const force = (event as Event & { webkitForce?: number }).webkitForce;
      if (typeof force !== "number" || !Number.isFinite(force)) return;
      livingInkForceTouchRef.current = Math.min(1, Math.max(0, (force - 1) / 1.7));
    };
    globalThis.addEventListener("webkitmouseforcechanged", onForce as EventListener);
    return () => globalThis.removeEventListener("webkitmouseforcechanged", onForce as EventListener);
  }, []);
  const livingInkConfigRef = useRef<StudioLivingInkExecutionConfig | null>(null);
  const livingInkOverlaySurfaceRef = useRef<StudioLivingInkOverlaySurfaceState | null>(null);
  const livingInkStrokeRef = useRef<StudioLivingInkPinnedStroke | null>(null);
  const livingInkOverlayVisibleRef = useRef(false);
  const livingInkFinalizingRef = useRef(false);
  const livingInkCanonicalHandoffRef = useRef<StudioLivingInkCanonicalHandoff | null>(null);
  const livingInkCanonicalHandoffTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const livingInkAcceptedAuthorityRef = useRef<StudioLivingInkAcceptedAuthority | null>(null);
  const livingInkRejectedAuthorityRef = useRef<StudioLivingInkAcceptedAuthority | null>(null);
  const livingInkAuthorityVerificationEpochRef = useRef(0);
  const livingInkAuthorityVerificationAbortRef = useRef<AbortController | null>(null);
  const livingInkWaterNoopStrokeIdsRef = useRef<Set<string>>(new Set());
  const studioStrokeSurfaceRouteRef = useRef<StudioStrokeSurfaceRoute | null>(null);
  const studioStrokeSurfaceEpochRef = useRef(0);
  const livingInkCoordinatorRef = useRef<StudioLivingInkStudioCoordinator>(null as never);
  livingInkCoordinatorRef.current ??= new StudioLivingInkStudioCoordinator({
    onStateChange: (state, message) => {
      setLivingInkState(state);
      setLivingInkStateMessage(message);
    },
    onCapacityDiagnostic: (message) => setError(message),
  });

  function onStudioLivingInkOverlayPresented(
    state: StudioLivingInkPinnedStroke,
    receipt: StudioLivingInkOverlayPresentationReceipt,
  ): void {
    runStudioLivingInkOverlayPresented({
      state, receipt, activeStroke: livingInkStrokeRef.current,
      canvas: livingInkOverlaySurfaceRef.current?.binding.canvas,
      overlayVisibleRef: livingInkOverlayVisibleRef, clearRetainedDraftPixels: clearStudioLivingInkRetainedDraftPixels,
    });
  }

  function clearStudioLivingInkRetainedDraftPixels(
    state: Pick<StudioLivingInkPinnedStroke, "strokeId">,
  ): void {
    if (liveDraftVisualRef.current?.id === state.strokeId) {
      liveDraftVisualRef.current = null;
      liveDraftPendingRef.current = null;
      liveDraftDirectRef.current = false;
    }
    if (draftPreviewStoreRef.current.getSnapshot().active?.id === state.strokeId) {
      draftPreviewStoreRef.current.setActive(null);
      draftPreviewNormalLayerRef.current?.drawScene();
      draftPreviewDynamicLayerRef.current?.drawScene();
    }
    liveDraftLayerRef.current?.drawScene();
  }

  function failStudioLivingInkStroke(
    state: StudioLivingInkPinnedStroke,
    reason: string,
  ): void {
    if (state.failed || state.transactionCommitted) return;
    state.failed = true;
    livingInkOverlaySurfaceRef.current?.renderer.clear();
    livingInkOverlayVisibleRef.current = false;
    clearStudioLivingInkRetainedDraftPixels(state);
    void livingInkCoordinatorRef.current.cancelStroke(state.strokeId);
    setError(
      t("studio.hostStatus.livingInkEngineLost", { reason }, "선택한 Living Ink 엔진을 유지하지 못해 이 획을 저장하지 않아요. 다른 렌더러로 자동 전환하지 않아요. {reason}"),
    );
  }

  function discardStudioLivingInkStroke(strokeId?: string | null): void {
    if (strokeId) livingInkWaterNoopStrokeIdsRef.current.delete(strokeId);
    const state = livingInkStrokeRef.current;
    if (!state || (strokeId && state.strokeId !== strokeId)) return;
    const claim = claimStudioStrokeSurfaceLifecycle(state.route, {
      phase: "cancel",
      routeKey: state.route.routeKey,
      strokeId: state.strokeId,
      kind: "living-ink",
    });
    if (claim.status !== "owned") return;
    livingInkOverlaySurfaceRef.current?.renderer.clear();
    clearStudioLivingInkRetainedDraftPixels(state);
    livingInkOverlayVisibleRef.current = false;
    livingInkStrokeRef.current = null;
    releaseLivingInkInputPointer();
    livingInkFinalizingRef.current = false;
    studioStrokeSurfaceRouteRef.current = null;
    setLivingInkBusy(false);
    void livingInkCoordinatorRef.current.cancelStroke(state.strokeId);
  }

  function releaseStudioLivingInkPresentation(expectedToken?: string): boolean {
    const handoff = livingInkCanonicalHandoffRef.current;
    if (expectedToken && handoff?.token !== expectedToken) return false;
    if (
      handoff?.kind === "stroke"
      && handoff.strokeId
      && livingInkStrokeRef.current
      && livingInkStrokeRef.current.strokeId !== handoff.strokeId
    ) return false;
    if (livingInkCanonicalHandoffTimerRef.current !== null) {
      globalThis.clearTimeout(livingInkCanonicalHandoffTimerRef.current);
      livingInkCanonicalHandoffTimerRef.current = null;
    }
    const canvas = livingInkOverlaySurfaceRef.current?.binding.canvas;
    if (canvas) canvas.setAttribute("data-studio-living-ink-active", "false");
    livingInkOverlaySurfaceRef.current?.renderer.clear();
    livingInkOverlayVisibleRef.current = false;
    if (!handoff || handoff.kind === "stroke") {
      const state = livingInkStrokeRef.current;
      if (state) clearStudioLivingInkRetainedDraftPixels(state);
      livingInkStrokeRef.current = null;
      livingInkFinalizingRef.current = false;
      studioStrokeSurfaceRouteRef.current = null;
    }
    livingInkCanonicalHandoffRef.current = null;
    setLivingInkBusy(false);
    liveDraftLayerRef.current?.drawScene();
    return true;
  }

  function armStudioLivingInkCanonicalHandoffTimeout(): void {
    if (livingInkCanonicalHandoffTimerRef.current !== null) {
      globalThis.clearTimeout(livingInkCanonicalHandoffTimerRef.current);
    }
    const expected = livingInkCanonicalHandoffRef.current;
    livingInkCanonicalHandoffTimerRef.current = globalThis.setTimeout(() => {
      livingInkCanonicalHandoffTimerRef.current = null;
      if (!expected || livingInkCanonicalHandoffRef.current !== expected) return;
      const message = [
        t("studio.hostStatus.livingInkHashVerifyFailed", "수채 번짐 저장 PNG의 실제 바이트 해시와 메인 캔버스 표시 영수증을 확인하지 못했어요."),
        t("studio.hostStatus.livingInkSurfaceKept", "물리 표면은 화면에 그대로 보존되며 실행 취소 후 다시 시도할 수 있어요."),
      ].join(" ");
      setError(message);
      void livingInkCoordinatorRef.current.failClosed(message);
    }, 15_000);
  }

  function onLivingInkCanonicalImageReady(
    elementId: string,
    pngHash: `sha256:${string}`,
    routeKey: string,
  ): void {
    const handoff = livingInkCanonicalHandoffRef.current;
    if (
      !handoff
      || handoff.imageId !== elementId
      || handoff.pngHash !== pngHash
      || handoff.token !== `${routeKey}:canonical`
    ) return;
    const canvas = livingInkOverlaySurfaceRef.current?.binding.canvas;
    if (canvas) {
      canvas.setAttribute("data-studio-living-ink-canonical-handoff", "presented");
      canvas.setAttribute("data-studio-living-ink-canonical-png-sha256", pngHash);
    }
    releaseStudioLivingInkPresentation(handoff.token);
  }

  function setLivingInkOverlaySurface(binding: StudioLivingInkOverlaySurfaceBinding | null): void {
    runStudioSetLivingInkOverlaySurface({
      binding, surfaceRef: livingInkOverlaySurfaceRef, activeStroke: livingInkStrokeRef.current,
      canonicalHandoffToken: livingInkCanonicalHandoffRef.current?.token,
      releasePresentation: releaseStudioLivingInkPresentation, failStroke: failStudioLivingInkStroke,
    });
  }

  function livingInkSelectionSnapshot(config: StudioLivingInkExecutionConfig): StudioLivingInkSelectionMask | null {
    return deriveStudioLivingInkSelectionSnapshot({
      config, pixelSelection: pixelSelRef.current, elements: activeElementsRef.current,
      selectedId: selectedIdRef.current, currentPageId: currentPageIdRef.current,
    });
  }

  function beginStudioLivingInkStroke(element: DrawEl, pointerEvent: PointerEvent): boolean {
    const surface = livingInkOverlaySurfaceRef.current;
    const config = livingInkConfigRef.current;
    const color = studioLivingInkLinearColor(element.stroke);
    if (
      !surface
      || !config
      || livingInkAdmissionReadinessRef.current.state !== "ready"
      // Safe Mode 품질 저하 강제 지점 — 라이브 잉크만 멈추고 보통 획으로 계속 그린다.
      || studioSafeModeQuality().livingInkSuspended
      || studioLivingInkProductAdmissionBlocked({
        busy: livingInkAdmissionReadinessRef.current.busy,
        finalizing: livingInkFinalizingRef.current,
        hasActiveStroke: Boolean(livingInkStrokeRef.current),
        hasCanonicalHandoff: Boolean(livingInkCanonicalHandoffRef.current),
      })
      || !studioLivingInkSupportsElement(element, livingInkPhysicalModeEnabled)
      || quickShapeActive
      || postCorrection > 0
      || masterEditMode
      || canvasFlipH
      || canvasRotation !== 0
      || !color
    ) return false;
    if (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current()) return false;
    const fieldScale = config.fieldWidth / canvasW;
    const scope = studioLivingInkEffectiveScope(
      livingInkScope,
      livingInkSelectionAvailable(),
    );
    const selection = scope === "selection"
      ? livingInkSelectionSnapshot(config)
      : null;
    if (scope === "selection" && !selection) return false;
    // Dual-wield routing: pen draws ink, a finger after the pen has been seen draws water, and
    // the barrel button swaps momentarily — all without touching the toolbar.
    livingInkInputRoutingRef.current = withPencilSeen(
      {
        ...livingInkInputRoutingRef.current,
        uiMode: livingInkMode,
        activePointerId: livingInkStrokeRef.current
          ? livingInkInputRoutingRef.current.activePointerId
          : null,
      },
      pointerEvent.pointerType,
    );
    const route = resolveLivingInkStrokeRoute(livingInkInputRoutingRef.current, {
      pointerId: Math.max(0, pointerEvent.pointerId),
      pointerType: pointerEvent.pointerType,
      buttons: pointerEvent.buttons,
      pressure: pointerEvent.pressure,
      forceTouch: livingInkForceTouchRef.current,
    });
    // Palm rests and second contacts are rejected here rather than becoming stray strokes.
    if (!route.accept) return false;
    livingInkInputRoutingRef.current = Object.freeze({
      ...livingInkInputRoutingRef.current,
      activePointerId: Math.max(0, pointerEvent.pointerId),
      uiMode: livingInkMode,
    });
    // Keep the toolbar honest when the barrel or a second finger resolved a different tool.
    if (route.mode !== livingInkMode) setLivingInkMode(route.mode);
    return livingInkCoordinatorRef.current.admitStroke({
      pageId: activePage.id,
      strokeId: element.id,
      recipe: {
        mode: route.mode,
        tool: "pigment-water-brush",
        baseWidth: Math.max(0.5, studioLiveBrushEffectiveDiameter(element)),
        fieldScale,
        waterLoad: route.mode === "water" ? 0.9 : Math.max(0.1, livingInkMaterial.flow),
        pigmentLoad: route.mode === "water" ? 0 : Math.max(0.1, livingInkMaterial.brushPigmentLoad),
        color: Object.freeze([
          color[0],
          color[1],
          color[2],
          Math.max(0.01, Math.min(1, element.opacity ?? 1)),
        ]),
        pointerSource: route.pointerSource,
        selection,
      },
    });
  }

  function appendStudioLivingInkAuthoritativeSuffix(element: DrawEl, requestedStartSampleIndex: number): void {
    runStudioAppendLivingInkAuthoritativeSuffix({
      element, requestedStartSampleIndex, livingInkStrokeRef, livingInkConfigRef,
      livingInkCoordinatorRef, failStudioLivingInkStroke,
      fallbackErrorMessage: t("studio.hostStatus.authoritySampleSendFailed", "권위 샘플 전송에 실패했어요."),
    });
  }

  const livingInkCanonicalImage = elements.find((element): element is ImageEl =>
    element.type === "image"
    && element.livingInkReceipt?.pageId === activePage.id
  );
  const livingInkReplayToken = studioLivingInkReceiptReplayToken(
    livingInkCanonicalImage?.livingInkReceipt,
  );
  const livingInkCanonicalSrc = livingInkCanonicalImage?.src ?? "";
  useEffect(() => runStudioLivingInkReopenLifecycleEffect({
    activePageId: activePage.id, canvasWidth: canvasW, canvasHeight: canvasH,
    livingInkPhysicalModeEnabled, livingInkMaterial, livingInkReplayToken, activeElementsRef,
    currentPageIdRef, livingInkAuthorityVerificationEpochRef, livingInkAuthorityVerificationAbortRef,
    livingInkAcceptedAuthorityRef, livingInkRejectedAuthorityRef, livingInkConfigRef,
    livingInkCoordinatorRef, setLivingInkState, setLivingInkStateMessage, setError,
    fieldUnavailableMessage: translateNow("studio.hostStatus.livingInkFieldUnavailable", "수채 번짐 필드를 만들 수 없어요."),
    workerAcceptFailedMessage: translateNow("studio.hostStatus.livingInkWorkerAcceptFailed", "로컬 canonical 저장 뒤 Worker 상태 수락에 실패했어요. PNG는 보존하고 다시 열기 전까지 물리 편집을 비활성화해요."),
    gpuReopenVerifyFailedMessage: translateNow("studio.hostStatus.livingInkGpuReopenVerifyFailed", "저장된 수채 번짐 PNG는 그대로 보존했지만 GPU 상태 재열기 검증에 실패해 물·정착 편집을 비활성화했어요."),
    pngIntegrityFailedMessage: translateNow("studio.hostStatus.livingInkPngIntegrityFailed", "수채 번짐 저장 PNG 무결성을 확인하지 못했어요."),
  }), [
    activePage.id,
    canvasH, canvasW,
    livingInkCanonicalSrc,
    livingInkMaterial,
    livingInkPhysicalModeEnabled,
    livingInkReplayToken,
  ]);

  useEffect(() => runStudioLivingInkUnmountCleanup({
    livingInkOverlaySurfaceRef, livingInkStrokeRef, livingInkOverlayVisibleRef,
    livingInkAcceptedAuthorityRef, livingInkRejectedAuthorityRef,
    livingInkAuthorityVerificationEpochRef, livingInkAuthorityVerificationAbortRef,
    livingInkWaterNoopStrokeIdsRef, livingInkCanonicalHandoffTimerRef, livingInkCoordinatorRef,
  }), []);
  const drawingStabilizerRef = useRef<StudioStrokeStabilizerState | null>(null);
  /**
   * Mutable lazy-brush authority is isolated from the legacy pure state ref. Only real precision
   * samples commit to it; native prediction samples call preview() and cannot advance the leash.
   */
  const drawingPrecisionStabilizerBridgeRef =
    useRef<StudioStrokeStabilizerBridge | null>(null);
  const drawingFixedRateFilterRef = useRef<FixedRateStrokeFilterState | null>(null);
  const drawingInputSettingsRef = useRef<{
    version: 1;
    stabilizer: number;
    stabilizerMode: StudioStabilizerMode;
    postCorrection: number;
    preserveCorners: boolean;
    pressureCurve: number;
    pressureMinSize: number;
    useVelocityPressure: boolean;
    velocitySensitivity: number;
    coordinateScale: number;
    perspectiveActive: boolean;
    vanishingPoints: VanishingPoint[];
    isometricActive: boolean;
    isometricAngleDeg: number;
    advancedRuler: StudioAdvancedRuler | null;
  } | null>(null);
  const pendingStrokeAdmissionScopeRef = useRef({ documentKey: autosaveKey });
  pendingStrokeAdmissionScopeRef.current = { documentKey: autosaveKey };
  const pendingCatalogInputRef = useRef<StudioPendingCatalogInput | null>(null);
  const [catalogSelectionRevision, setCatalogSelectionRevision] = useState(0);
  const pendingCatalogInput = useCallback((): StudioPendingCatalogInput => createOrGetStudioPendingCatalogInput({
    pendingCatalogInputRef, announceDrawingShortcutRef,
    saveFailedMessage: () => translateNow("studio.hostStatus.brushInputRecoverySaveFailed", "브러시 원본 입력은 메모리에 보관했지만 기기 복구 저장을 마치지 못했어요."),
  }), []);
  const catalogInputOwnerScope = JSON.stringify([studioAuthUserId, autosaveKey, activePage.id, masterEditMode, collaborationDocumentLocked ? [scopedWriteRuntime.authority?.targetId, scopedWriteRuntime.authority?.grantId, scopedWriteRuntime.authority?.getEpoch(), collaborationAccessRef.current.accessGeneration] : null]);
  const catalogInputScope = `${catalogInputOwnerScope}:${collaborationAccessRef.current.documentGeneration}`;
  function capturePendingCatalogInput(pointer: PointerEvent, stage: Konva.Stage | null): boolean {
    return runStudioCapturePendingCatalogInput({
      pointer, stage, drawingRef, pendingCatalogInputRef, catalogInputScope, catalogInputOwnerScope, appSettingsRef,
    });
  }
  function reportCatalogSelectionLifecycle(event: StudioBrushSelectionLifecycle): void {
    pendingCatalogInput().selection(event, event.phase === "applied" ? currentBrushSnapshotRef.current ?? undefined : undefined, catalogInputScope);
    setCatalogSelectionRevision((revision) => revision + 1);
  }
  useEffect(() => () => {
    pendingCatalogInputRef.current?.dispose();
    pendingCatalogInputRef.current = null;
  }, []);
  useEffect(() => runStudioRestoreCatalogInputRecoveryEffect({
    catalogInputOwnerScope, catalogInputScope, autosaveKey, stageRef, pendingCatalogInput, announceDrawingShortcutRef,
    readFailedMessage: () => translateNow("studio.hostStatus.brushInputRecoveryReadFailed", "보관된 브러시 입력을 읽지 못했어요. 원본 저장은 유지돼요."),
  }), [catalogInputOwnerScope, catalogInputScope, autosaveKey, pendingCatalogInput]);
  const pendingStrokeAdmissionRef = useRef<StudioPendingStrokeAdmissionQueue | null>(null);
  const pendingStrokeAdmission = (): StudioPendingStrokeAdmissionQueue => {
    pendingStrokeAdmissionRef.current ??= new StudioPendingStrokeAdmissionQueue({
      currentScope: () => ({ ...pendingStrokeAdmissionScopeRef.current, pageId: currentPageIdRef.current, generation: collaborationAccessRef.current.documentGeneration, accessGeneration: collaborationAccessRef.current.accessGeneration }),
      activeStrokeId: () => drawingRef.current?.id ?? null,
    });
    return pendingStrokeAdmissionRef.current;
  };
  useEffect(() => () => {
    pendingStrokeAdmissionRef.current?.dispose();
    pendingStrokeAdmissionRef.current = null;
  }, []);
  /** Strength-zero Magma input: quantized coalesced samples with no fixed-clock latency. */
  const drawingImmediateCausalInputRef = useRef(false);
  const drawingThinLineInkInputRef = useRef<ReturnType<
    typeof createStudioThinLineInkInputState
  > | null>(null);
  /** One processed/coalesced batch may mutate its private draft clone before publishing once. */
  const drawingImmediateBatchMutationRef = useRef(false);
  const drawingFixedRatePumpRef = useRef<FixedRateStrokeFramePump | null>(null);
  const drawingFixedRatePumpClockRef = useRef<FixedRateStrokeFrameClockState | null>(null);
  const drawingFixedRateSampleClockRef = useRef<FixedRateStrokeSampleClockState | null>(null);
  const drawingFixedRatePumpFrameRef = useRef<(frameTimeStamp: number) => boolean>(() => false);
  /**
   * appendFixedRateStrokeSamples가 매 호출마다 points 등 배열 전체를 복제하면 긴 스트로크에서
   * O(n²)이 된다 — 한 번 복제한 뒤로는 "우리가 만든 그 배열"임을 이 ref로 확인해 계속 이어붙인다.
   * 바깥 DrawEl 객체(next)는 여전히 매 호출 새 참조라 scheduleDraft의 변경 감지는 그대로 동작한다.
   */
  const drawingFixedRateOwnedPointsRef = useRef<number[] | null>(null);
  const drawingLastAuthoritativePointerRef = useRef<PointerEvent | null>(null);
  /** Transient browser-clock origin. Only the derived gesture-relative channel enters DrawEl. */
  const drawingInkTimeOriginRef = useRef<number | null>(null);
  const drawingVelocityRef = useRef<StudioPointerVelocityState | null>(null);
  /**
   * Causal low-pass velocity→pressure authority. Unlike drawingVelocityRef (speed metadata), this
   * state owns only persisted line-width pressure and is restored after disposable predictions.
   */
  const drawingVelocityPressureRef = useRef<StudioVelocityPressureState | null>(null);
  // The imperative transport owns the single pointer session, DOM capture and safety listeners.
  // React retains only the drawing/CRDT/preview/commit coordinator behind its latest callback ports.
  const drawingPointerTransportRef = useRef<
    ReturnType<typeof createStudioDrawingPointerTransportController> | null
  >(null);
  if (drawingPointerTransportRef.current === null) {
    drawingPointerTransportRef.current = createStudioDrawingPointerTransportController();
  }
  const stagePointerFrameMapperCacheRef = useRef<StudioStagePointerFrameMapperCache | null>(null);
  /** beginStroke가 예약된 로컬 세션만 접미 샘플을 전송한다(포인터마다 전체 CRDT 획 조회 금지). */
  const drawingCrdtStrokeActiveRef = useRef(false);
  const drawingCrdtPublishErrorRef = useRef<(cause: unknown) => void>(() => undefined);
  drawingCrdtPublishErrorRef.current = (cause) => {
    drawingCrdtStrokeActiveRef.current = false;
    setError(
      cause instanceof Error
        ? `실시간 획 전송: ${cause.message}`
        : t("studio.hostStatus.liveStrokeTeamDocFailed", "실시간 획을 팀 문서에 추가하지 못했어요.")
    );
  };
  const drawingCrdtPublisherRef = useRef<StudioCrdtLiveStrokePublisher<DrawEl>>(null as never);
  drawingCrdtPublisherRef.current ??= new StudioCrdtLiveStrokePublisher<DrawEl>({
    scheduler: {
      requestFrame: (callback) => globalThis.requestAnimationFrame(callback),
      cancelFrame: (handle) => globalThis.cancelAnimationFrame(handle),
      // StudioPage only mounts in a browser, where setTimeout returns a numeric handle. The root
      // TypeScript program also includes Node globals, so keep that ambient overload out of this
      // browser-only scheduler boundary.
      setTimer: (callback) => globalThis.setTimeout(callback, 0) as unknown as number,
      clearTimer: (handle) => globalThis.clearTimeout(handle),
    },
    onError: (cause) => drawingCrdtPublishErrorRef.current(cause),
  });
  const drawingGesturePreviewPublisherRef = useRef<StudioLiveGesturePreviewPublisher>(null as never);
  drawingGesturePreviewPublisherRef.current ??= new StudioLiveGesturePreviewPublisher({
    publish: (payload) =>
      studioLiveRoomRef.current?.publishGesturePreview(payload) ?? false,
  });
  cancelStudioLiveGesturePreviewRef.current = () => {
    drawingGesturePreviewPublisherRef.current.cancel();
  };
  /** Predicted samples may simulate the drawing pipeline, but must never schedule durable ink. */
  const drawingPredictionPreviewRef = useRef(false);
  /** One prediction pass owns a private clone, so its samples can append without O(n²) copies. */
  const drawingPredictionBatchMutationRef = useRef(false);
  const drawingUnmountCleanupRef = useRef<() => void>(() => undefined);
  const perspectiveRayRef = useRef<PerspectiveRay | null>(null);
  const perspectiveGuideSnapRef = useRef<PerspectivePenSnapSession | null>(null);
  const isometricAxisRayRef = useRef<IsometricAxisRay | null>(null);
  const advancedRulerSnapRef = useRef<StudioAdvancedRulerSnapState | null>(null);
  /** Frozen element bboxes for the active stroke contact (object snap). */
  const strokeObjectSnapCacheRef = useRef<StudioStrokeObjectSnapCache | null>(null);
  /** Per-axis freehand object-snap latch for mid-sample stickiness (cleared with the stroke). */
  const freehandObjectSnapLatchRef = useRef<FreehandObjectSnapLatch>(EMPTY_FREEHAND_OBJECT_SNAP_LATCH);
  /** Shared-gutter co-edit session: plan always from pre-drag snapshot + cumulative delta. */
  const sharedGutterDragBaseRef = useRef<{
    elements: El[];
    segment: SharedGutterSegment;
  } | null>(null);
  /** Vertical-gap (CSP-style paneling) session: same snapshot + cumulative delta contract. */
  const verticalGapDragBaseRef = useRef<{
    elements: El[];
    segment: SharedGutterSegment;
  } | null>(null);
  const quickShapeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const quickShapeStillElapsedRef = useRef<number>(0);
  const quickShapeStillAnchorRef = useRef<{ x: number; y: number } | null>(null);
  // Live-hold recognition preserves the full bbox even when the closing pointer sits halfway along
  // an edge. Keep that pointer-to-corner offset so the first follow-up move resizes instead of
  // collapsing an ellipse/triangle/polygon to the pointer position.
  const quickShapeLivePointerOffsetRef = useRef({ x: 0, y: 0 });
  // Shape recognition follows the artist's pointer route, not the ink stabilizer output. The
  // latter deliberately rounds corners and can reduce a fast five-sided gesture to four apparent
  // turns even though the displayed freehand remains visually pentagonal.
  const quickShapeSourcePointsRef = useRef<number[]>([]);
  /** Coordinate length captured on the last still-anchor reset; excludes the subsequent jitter tail. */
  const quickShapeStableSourceLengthRef = useRef(0);
  const quickShapeConvertedRef = useRef<boolean>(false); // 이 스트로크가 QuickShape 로 변환됐는지
  const quickShapeLockedRef = useRef<boolean>(false); // 2단계(정비율 고정)를 이미 적용했는지
  // 라이브 QuickShape 전환은 도형 노드에 의미 없는 brush/pressure 채널을 제거한다. 전환 직전의
  // 완성 자유곡선을 한 번 보존해 릴리스 시 정규 도형 외곽을 실제 선택 브러시 엔진으로 재생한다.
  const quickShapeBrushEffectSourceRef = useRef<DrawEl | null>(null);
  // 브러시 커서 프리뷰(Konva 노드 직접 갱신 — hover 리렌더 방지).
  const brushCursorRef = useRef<Konva.Group>(null);
  // 안정화된 잉크 끝점→원시 포인터를 잇는 표시 전용 오버레이. 문서/히스토리/CRDT에는 없다.
  const strokeGuideRef = useRef<Konva.Line>(null);
  const strokeGuideMetricsNodeRef = useRef<Konva.Line | null>(null);
  const strokeGuideMetricsScaleRef = useRef(Number.NaN);
  // Active ink owns a high-frequency native stream. Coalesce its cursor surface to one latest
  // position per browser frame; non-drawing hover still draws synchronously for immediate feedback.
  const brushCursorDrawRafRef = useRef<number | null>(null);
  // 비다이렉트 초안(팬시 브러시·도형 드래그)은 격리 스토어로 흐른다(StudioDraftPreviewLayers).
  // 포인터 프레임이 이 30k 라인 컴포넌트를 다시 렌더하지 않는다 — 모든 브러시가 펜과 같은
  // 필기감을 갖는 구조적 토대. 스마트 도형 변환 라벨만 저빈도 상태로 승격한다(변환 시 1회).
  const draftPreviewStoreRef = useRef<StudioDraftPreviewStore>(null as never);
  draftPreviewStoreRef.current ??= new StudioDraftPreviewStore();
  const [liveDraftShapeKind, setLiveDraftShapeKind] = useState<DrawEl["kind"] | null>(null);
  const [webGpuAuthority, setWebGpuAuthority] = useState<StudioWebGpuAuthorityFrame | null>(null);
  // 라이브 잉크 파인닝: 스트로크 시작 시점의 백엔드로 렌더러를 한 번 결정한다(중도 교대 금지).
  const webGpuBackendRef = useRef<StudioGpuBackend | null>(null);
  const gpuLiveInkSessionDemotedRef = useRef(false);
  const gpuLiveStrokePlannerRef = useRef<StudioGpuLiveStrokePlanner | null>(null);
  const gpuLiveSourceJournalRef = useRef<StudioGpuLiveSourceJournalState | null>(null);
  const gpuLiveSourceJournalEpochRef = useRef(0);
  const gpuLiveSourceJournalFirstStrokeIndexRef = useRef(0);
  const gpuLiveOperationOrderSequenceRef = useRef(0);
  const gpuLiveOperationOrderKeyRef = useRef<string | null>(null);
  const webGpuCanvasHandleRef = useRef<StudioWebGpuCanvasHandle | null>(null);
  // Canonical DrawEl geometry remains retained for document commit, but it is never presented as
  // an automatic substitute for a WebGPU-selected physical stroke.
  const gpuCanvasShadowVisibleRef = useRef(false);
  // The visible surfaces remain imperative and timer-free here. This coordinator map is the
  // receipt authority only: deferred commits allow stroke B to begin while stroke A still awaits
  // its canonical main-layer draw, so one global coordinator would incorrectly overwrite A.
  const liveStrokeBackendAuditSessionsRef =
    useRef<Map<string, StudioLiveStrokeBackendAuditSession>>(null as never);
  liveStrokeBackendAuditSessionsRef.current ??= new Map();
  const liveStrokeBackendAuditActiveIdRef = useRef<string | null>(null);
  const liveStrokeBackendAuditGpuOwnersRef =
    useRef<Map<string, StudioLiveStrokeBackendAuditSession>>(null as never);
  liveStrokeBackendAuditGpuOwnersRef.current ??= new Map();
  // An imperative GPU adapter may synchronously publish its receipt before returning requestId.
  // Keep only a tiny bounded bridge; registration consumes it in the same pointer task.
  const liveStrokeBackendAuditEarlyGpuReceiptsRef =
    useRef<Map<string, {
      readonly strokeId: string;
      readonly receipt: StudioGpuFrameReceipt;
    }>>(null as never);
  liveStrokeBackendAuditEarlyGpuReceiptsRef.current ??= new Map();

  const { salvageRejectedStroke, checkpointPendingStroke, releasePendingStrokeCheckpoint } = useStudioRejectedStrokeRecoveryHost({
    activePageId: activePage.id,
    queueDeferredStrokeCommit,
    recoveryScope: { ownerId: studioAuthUserId, documentKey: autosaveKey, projectId: studioRoute.projectId, documentId: studioRoute.documentId },
    getDocumentGeneration: () => collaborationAccessRef.current.documentGeneration,
    hasRestoredStroke: (pageId, strokeId) => (
      (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find((page) => page.id === pageId)?.elements.some((element) => element.id === strokeId) === true
      || (pendingStrokeCommitsRef.current?.pageId === pageId && pendingStrokeCommitsRef.current.strokes.some((stroke) => stroke.id === strokeId))
    ),
  });
  function rejectActiveSelectedLiveSurface(
    providerLabel: string,
    detail: string,
    strokeId: string | null = drawingRef.current?.id ?? null,
    reason?: StudioLiveStrokeUnavailableReason,
  ): void {
    const salvaged = strokeId !== null && drawingRef.current?.id === strokeId
      && salvageRejectedStroke(drawingRef.current, providerLabel, detail).action === "salvage";
    setError(studioRejectedLiveSurfaceMessage(providerLabel, detail, salvaged, reason));
    if (!strokeId || drawingRef.current?.id !== strokeId) return;
    gpuLiveInkPinnedRef.current = false;
    liveDraftDirectRef.current = false;
    webGpuCanvasHandleRef.current?.setPinnedVisible(false);
    globalThis.queueMicrotask(() => {
      if (drawingRef.current?.id === strokeId) discardDrawingPointerSession();
    });
  }
  function onSelectedGpuLiveInkUnavailable(
    reason: StudioLiveStrokeUnavailableReason,
    strokeId: string,
  ): void {
    gpuLiveInkSessionDemotedRef.current = true;
    rejectActiveSelectedLiveSurface(
      "WebGPU 라이브 잉크",
      t("studio.hostStatus.gpuLiveInkUnavailable", { reason }, "선택한 엔진 상태: {reason}. 같은 획을 Canvas2D나 Konva로 이어 그리지 않아요."),
      strokeId,
      reason,
    );
    cancelRejectedSelectedGpuPendingStroke(strokeId, reason);
  }
  function failSelectedGpuLiveInk(reason: StudioLiveStrokeGpuFailureReason, strokeId: string): void {
    runStudioFailSelectedGpuLiveInk({ reason, strokeId, reportLiveStrokeGpuAuditFailure, onSelectedGpuLiveInkUnavailable });
  }
  // 캔버스 memo 자식은 prop 경유 ref 변이가 금지(React Compiler)라 GPU 캔버스 콜백을 승격.
  function setWebGpuCanvasHandle(handle: StudioWebGpuCanvasHandle | null) {
    webGpuCanvasHandleRef.current = handle;
    if (!handle) {
      reportAllLiveStrokeGpuAuditFailures("surface-lost");
      gpuLiveAcceptedRequestIdRef.current = null;
      gpuFinalReceiptStrokeRef.current = null;
      gpuFinalReceiptRequestIdRef.current = null;
      gpuFinalReceiptRequestIdsRef.current.clear();
      gpuFinalCrdtPublishedRequestIdsRef.current.clear();
      cancelGpuPinnedRequestWatchdog();
      gpuPinReceiptWatchdogRef.current = null;
      return;
    }
    handle.setPinnedPresentationVisible(false);
  }
  function onWebGpuBackendChange(backend: StudioGpuBackend) {
    runStudioWebGpuBackendChange({ backend, webGpuBackendRef, gpuLiveStrokePlannerRef });
  }
  function onWebGpuDeviceLost() {
    gpuLiveInkSessionDemotedRef.current = true;
    webGpuCanvasHandleRef.current?.setPinnedVisible(false);
    reportAllLiveStrokeGpuAuditFailures("device-lost");
    announceStudioGpuDeviceLoss("main-canvas-device-lost");
  }
  function onWebGpuFrameReady(receipt: StudioGpuFrameReceipt) {
    const auditReceipt = receiveLiveStrokeGpuAuditReceipt(receipt);
    if (auditReceipt.status !== "untracked") {
      // A synchronous pre-registration receipt is consumed when the imperative adapter returns
      // its request id. Rejected/stale receipts leave the selected provider unavailable.
      if (auditReceipt.status === "rejected") {
        reportLiveStrokeGpuAuditFailure(
          "frame-invalid",
          receipt.requestId,
          auditReceipt.strokeId
        );
        return;
      }
      if (auditReceipt.status !== "accepted") return;
      if (!auditReceipt.active) {
        // A late receipt for pointer-up stroke A must never fail over the currently drawing stroke
        // B merely because B owns the single active watchdog.
        applyLiveStrokeBackendPresentationEffects();
        persistAcceptedSelectedGpuFinalReceipt(
          auditReceipt.strokeId,
          receipt.requestId,
        );
        return;
      }
      const exactPinnedReceipt = gpuPinReceiptWatchdog().receipt(receipt.requestId);
      if (!exactPinnedReceipt) {
        // Two independent authorities must agree. Coordinator-only acceptance cannot authorize
        // this frame, and it cannot be reused for a later receipt.
        reportLiveStrokeGpuAuditFailure(
          "frame-invalid",
          receipt.requestId,
          auditReceipt.strokeId,
        );
        return;
      }
      applyLiveStrokeBackendPresentationEffects();
      persistAcceptedSelectedGpuFinalReceipt(
        auditReceipt.strokeId,
        receipt.requestId,
      );
      gpuLiveSourceJournalAppend.flushGpuLiveSourceJournalAfterReceipt(
        auditReceipt.strokeId,
        receipt.requestId,
      );
      return;
    }
    if (gpuLiveInkPinnedRef.current) {
      // The watchdog alone proves only requestId equality. Missing stroke/epoch ownership is a
      // fail-closed contract violation; no other renderer may present this operation.
      const activeAuditId = liveStrokeBackendAuditActiveIdRef.current;
      if (
        activeAuditId
        && liveStrokeBackendAuditSessionsRef.current.has(activeAuditId)
      ) {
        reportLiveStrokeGpuAuditFailure("surface-lost", undefined, activeAuditId);
      }
      return;
    }
    if (!webGpuViewportSurface) return;
    setWebGpuAuthority(snapshotStudioWebGpuAuthority({
      strokes: webGpuPreviewStrokes,
      committedElementIds: [],
      draftElementId: null,
      documentWidth: canvasW,
      documentHeight: canvasH,
      viewport: webGpuViewportSurface,
    }));
  }
  // 파인 가시성은 StudioWebGpuCanvas 임페러티브 핸들(setPinnedVisible)로만 흐른다 — 스트로크
  // 시작/종료가 30k 라인 부모를 다시 렌더하지 않는다. 펜 리프트 핸드오프(마지막 GPU 프레임을
  // 커밋 페인트까지 유지)도 아래 더블 rAF + 핸들 호출로 처리한다.
  const gpuLingerRafRef = useRef<number>(0);
  const gpuLiveInkPinnedRef = useRef(false);
  // 런타임 자가검증: 파인 직후 첫 GPU 프레임 영수증이 기한 안에 오지 않으면 선택 엔진을
  // unavailable 로 만들고 현재 획을 취소한다. 같은 획을 다른 렌더러에 자동 인계하지 않는다.
  const gpuLiveAcceptedRequestIdRef = useRef<string | null>(null);
  const gpuFinalReceiptStrokeRef = useRef<DrawEl | null>(null);
  const gpuFinalReceiptRequestIdRef = useRef<string | null>(null);
  // Pointer-up can outlive the active contact. Retain the exact terminal WebGPU request per
  // document stroke until that request is accepted or the operation is cancelled; a mutable
  // canvas-wide "last ready" value is not sufficient evidence for durable commit/autosave.
  const gpuFinalReceiptRequestIdsRef = useRef<Map<string, string>>(null as never);
  gpuFinalReceiptRequestIdsRef.current ??= new Map();
  // Pointer-up removes the selected stroke's scheduled live-CRDT suffix. Re-publish the exact
  // completed record only after the matching terminal GPU receipt; this map prevents a duplicate
  // frame callback from producing a second Yjs replacement transaction.
  const gpuFinalCrdtPublishedRequestIdsRef = useRef<Map<string, string>>(null as never);
  gpuFinalCrdtPublishedRequestIdsRef.current ??= new Map();
  const gpuPinReceiptWatchdogRef = useRef<StudioGpuPinReceiptWatchdog | null>(null);
  // 다이렉트 라이브 초안: 프리핸드 펜 계열은 스트로크 수명주기 전체(시작·프레임·종료)에서
  // React 를 거치지 않는다 — 초안 노드는 상시 마운트된 임페러티브 sceneFunc 이고, 시작은 ref
  // 무장, 커밋은 아래 지연 파이프라인이 유휴 시 한 번만 동기화한다. 30k 라인 컴포넌트 본문
  // 렌더(수백 ms)가 스트로크 시작/종료마다 끼어들던 것이 필기감 저하의 마지막 원인이었다.
  const liveDraftDirectRef = useRef(false);
  // Figma/Magma식 자유 위치 댓글: 한 상태 기계가 레일, 모바일 도크, 리뷰 패널과 compact
  // composer를 함께 소유한다. 작성 창이 열렸을 때 버튼만 비활성처럼 보이거나 리뷰 패널에서
  // 시작한 배치만 일회성으로 끝나는 이중 boolean/ref 상태를 만들지 않는다.
  const [commentPlacementPhase, setCommentPlacementPhaseState] = useState<
    "idle" | "placing" | "composing"
  >("idle");
  const commentPlacementPhaseRef = useRef(commentPlacementPhase);
  function setStudioCommentPlacementPhase(
    phase: "idle" | "placing" | "composing"
  ): void {
    commentPlacementPhaseRef.current = phase;
    setCommentPlacementPhaseState(phase);
  }
  const commentPinArmed = commentPlacementPhase === "placing";
  const commentPlacementActive = commentPlacementPhase !== "idle";
  function stopStudioCommentPlacementSession(): void {
    setStudioCommentPlacementPhase("idle");
  }
  const stopStudioCommentPlacementEffect = useEffectEvent(
    stopStudioCommentPlacementSession
  );
  useEffect(() => {
    if (viewTool !== null) {
      stopStudioCommentPlacementEffect();
    }
  }, [viewTool]);
  const canCreateStudioComment = workId
    ? studioTeamCommentCapabilities?.comment === true
    : !collaborationDocumentLocked;
  const hardCanvasInteractionBlock =
    saving
    || documentReloadRequired
    || sourceHydrationPending
    || workHydrationFailed
    || collaborationDocumentUnavailable
    || initialRecoveryBlocked;
  scopedCanvasBoundaryRef.current = { pageId: activePage.id, locked: masterEditMode || pageEditLocked || !persistLeadershipAllowsDraw || hardCanvasInteractionBlock || timelapseCapturing };
  const canvasInteractionBlocked = initialRecoveryBlocked || isStudioCanvasInteractionBlocked({
    activeSurfaceReviewLocked,
    commentPinArmed,
    canCreateStudioComment,
    saving,
    documentReloadRequired,
    sourceHydrationPending,
    workHydrationFailed,
    collaborationDocumentUnavailable,
  });
  function openStudioCommentInbox(options: { preserveThreadSession?: boolean } = {}) {
    preloadStudioCommentsPanelSession();
    setStudioCommentInteractionNotice(null);
    stopStudioCommentPlacementSession();
    setPointCommentComposer(null);
    setStudioCommentThreadPopoverTarget(null);
    if (!options.preserveThreadSession) {
      dispatchStudioCommentThreadSession({
        type: "session.open",
        surface: "review-panel",
        reason: "review-panel",
        threads: studioCommentViewDocumentRef.current.threads,
        unreadThreadIds: new Set(studioTeamUnreadCommentIdsRef.current),
      });
    }
    setTeamPanelOpen(false);
    setCommentsOpen(true);
  }
  function startStudioCommentPlacementSession(): void {
    setStudioCommentInteractionNotice(null);
    if (!canCreateStudioComment) {
      openStudioCommentInbox();
      announceDrawingShortcut(t("studio.hostStatus.commentPermissionInboxOpened", "댓글 작성 권한이 없어 검토함을 열었어요"));
      return;
    }
    preloadStudioPointCommentComposer();
    disarmAllPixelTools();
    setTeamPanelOpen(false);
    setCommentsOpen(false);
    setStudioCommentThreadPopoverTarget(null);
    dispatchStudioCommentThreadSession({ type: "session.close", reason: "tool-switch" });
    setPointCommentAnchor(null);
    setPointCommentComposer(null);
    setStudioCommentPlacementPhase("placing");
    announceDrawingShortcut("댓글 · 캔버스에서 핀 위치를 선택하세요");
  }
  function toggleStudioCommentPinPlacement(): void {
    runStudioToggleCommentPinPlacement({
      commentPlacementPhaseRef, setStudioCommentInteractionNotice, stopStudioCommentPlacementSession,
      setPointCommentComposer, setPointCommentAnchor, announceDrawingShortcut,
      restoreStudioCanvasViewportFocus, startStudioCommentPlacementSession,
    });
  }
  const [pointCommentAnchor, setPointCommentAnchor] = useState<
    { pageId: string; x: number; y: number } | null
  >(null);
  const [pointCommentComposer, setPointCommentComposer] = useState<{
    anchor: Extract<StudioCommentAnchor, { type: "point" }>;
    commentId: string;
    screenPoint: { x: number; y: number };
  } | null>(null);
  const pointCommentComposerRef = useRef(pointCommentComposer);
  pointCommentComposerRef.current = pointCommentComposer;
  // 의도된 변경(2026-08, B-06): 투영 본문은 studio-page-comments-runtime.ts 로 추출 — 렌더마다
  // 새 클로저를 만들어 넘기는 useStudioStableHandlers 계약은 그대로다.
  const studioPointCommentScreenProjectionHandlers = useStudioStableHandlers({
    getScreenPoint: buildStudioPointCommentScreenProjection({
      pointCommentComposerRef,
      zoomHostRef,
      canvasH,
      canvasFlipH,
      canvasRotation,
    }),
  });
  /**
   * On-canvas command surfaces (V5 §15 포인터 거리) — see
   * `studio-oncanvas-command-surfaces.ts`. Every command here routes through the
   * existing dispatchers (`executeQuickAction`, `reorder`, `alignSelected`,
   * `openColorWheelAt`, `setStrokeWidth`), so the HUD and the context bar add a
   * *surface*, never a second implementation.
   */
  const studioOnCanvasSurfaceHandlers = useStudioStableHandlers(buildStudioOnCanvasSurfaceHandlers({
    setStrokeWidth, setBrushOpacity, openColorWheelAt, drawMode, executeQuickAction,
    reorder: (d) => reorder(d), alignSelected: (m) => alignSelected(m), wrapRef, zoomHostRef, canvasH, currentCanvasSelectionIds,
    elementById, canvasFlipH, canvasRotation,
  }));
  /** Marquee wins when present; otherwise the single selection. */
  const currentCanvasSelectionCount = marqueeIds.length > 0
    ? marqueeIds.length
    : selectedId
      ? 1
      : 0;
  function restoreStudioCanvasViewportFocus(): void {
    globalThis.requestAnimationFrame(() => {
      wrapRef.current?.focus({ preventScroll: true });
    });
  }
  function cancelStudioPointCommentComposer(): void {
    stopStudioCommentPlacementSession();
    setPointCommentComposer(null);
    setPointCommentAnchor(null);
    announceDrawingShortcut("위치 댓글 작성 취소");
    restoreStudioCanvasViewportFocus();
  }
  useEffect(() => {
    if (
      pointCommentAnchor
      && (selectedId !== null || pointCommentAnchor.pageId !== currentPageId)
    ) {
      stopStudioCommentPlacementEffect();
      setPointCommentAnchor(null);
      setPointCommentComposer(null);
    }
  }, [currentPageId, pointCommentAnchor, selectedId]);
  const liveDraftVisualRef = useRef<DrawEl | null>(null);
  const liveDraftPendingRef = useRef<DrawEl | null>(null);
  const liveDraftRafRef = useRef<number | null>(null);
  /** 스탬프 v2는 별도 Canvas2D walker가 raw accepted-point 접미사만 누적한다. */
  const liveStampDraftDirectRef = useRef(false);
  const liveStampOverlayRendererRef = useRef<StudioLiveStampOverlayRenderer>(null as never);
  liveStampOverlayRendererRef.current ??= new StudioLiveStampOverlayRenderer();
  /** bounded-flow-v2 dynamic brushes keep stable pixels on a suffix-only Canvas surface. */
  const liveDynamicBrushDraftDirectRef = useRef(false);
  const liveDynamicBrushOverlayRendererRef =
    useRef<StudioLiveDynamicBrushOverlayRenderer>(null as never);
  liveDynamicBrushOverlayRendererRef.current ??= new StudioLiveDynamicBrushOverlayRenderer();
  const liveRetainedMediaDraftDirectRef = useRef(false);
  const liveRetainedMediaOverlayRendererRef =
    useRef<StudioLiveRetainedMediaOverlayRenderer>(null as never);
  liveRetainedMediaOverlayRendererRef.current ??= new StudioLiveRetainedMediaOverlayRenderer();
  /** causal watercolor/ink-wash uses an append-only sparse 4x physical field. */
  const liveWetInkDraftDirectRef = useRef(false);
  const liveWetInkOverlayRendererRef =
    useRef<StudioLiveWetInkOverlayRenderer>(null as never);
  liveWetInkOverlayRendererRef.current ??= new StudioLiveWetInkOverlayRenderer();
  useEffect(() => {
    // A physical field is page-local authority. Never replay an active/settled tile into a newly
    // selected page even when both pages currently share the same viewport dimensions.
    liveWetInkDraftDirectRef.current = false;
    liveWetInkOverlayRendererRef.current.clear();
  }, [currentPageId]);
  const liveDraftLayerRef = useRef<Konva.Layer>(null);
  const draftPreviewNormalLayerRef = useRef<Konva.Layer>(null);
  const draftPreviewDynamicLayerRef = useRef<Konva.Layer>(null);
  const mainLayerRef = useRef<Konva.Layer>(null);
  // 증분 라이브 잉크: 프레임마다 전체 획을 다시 그리지 않고 새 조각만 누적한다.
  const liveInkOverlayRendererRef = useRef<StudioLiveInkOverlayRenderer>(null as never);
  liveInkOverlayRendererRef.current ??= new StudioLiveInkOverlayRenderer();
  const liveInkPredictionRendererRef = useRef<StudioLiveInkPredictionRenderer>(null as never);
  liveInkPredictionRendererRef.current ??= new StudioLiveInkPredictionRenderer();
  // Drop cached just-encoded raster surfaces and clear live overlay bitmaps when leaving Studio
  // so multi-megapixel canvases cannot outlive the route.
  useEffect(() => runStudioRasterOverlayUnmountCleanup({
    liveDynamicBrushOverlayRendererRef, liveRetainedMediaOverlayRendererRef,
    liveStampOverlayRendererRef, liveWetInkOverlayRendererRef,
    liveInkOverlayRendererRef, liveInkPredictionRendererRef,
  }), []);
  // Google Ink owns only a replaceable predicted mesh tail. The already-selected live-ink/Konva
  // surface remains the sole authoritative paint owner; preview failure never changes providers.
  const inkMeshLivePreviewModuleRef = useRef<StudioInkMeshLivePreviewModule | null>(null);
  const inkMeshLivePreviewRuntimeRef = useRef<StudioInkMeshLivePreviewRuntime | null>(null);
  const [inkMeshLivePreviewRuntime, setInkMeshLivePreviewRuntime] =
    useState<StudioInkMeshLivePreviewRuntime | null>(null);
  useEffect(() => runStudioInkMeshPreviewEffect({
    inkMeshLivePreviewModuleRef, inkMeshLivePreviewRuntimeRef, setInkMeshLivePreviewRuntime,
  }), []);
  // The Canvas append path mutates one pressure array for the duration of a stroke. Cache the
  // alias-mapped prefix and extend only its new suffix, otherwise remapping the full history on
  // every pointer frame would reintroduce O(N²) work for long fineliner/marker strokes.
  const liveBrushPressureCacheRef = useRef<{
    readonly strokeId: string;
    readonly brush: DrawEl["brush"];
    readonly mode: DrawEl["mode"];
    readonly pressureModel: DrawEl["pressureModel"];
    readonly source: readonly number[] | undefined;
    sourceLength: number;
    pointCount: number;
    readonly mapped: number[];
  } | null>(null);
  const liveBrushPressureSamplesFor = (
    el: DrawEl,
    sourcePointCount = Math.floor(el.points.length / 2),
  ): number[] => resolveStudioLiveBrushPressureSamples(liveBrushPressureCacheRef, el, sourcePointCount);
  const predictedInkTailStateRef = useRef<StudioPredictedInkTailState | null>(null);
  const rawPenInkPreviewStateRef = useRef<StudioRawPenInkPreviewState | null>(null);
  const rawPenInkPreviewGenerationRef = useRef(0);
  const causalPostCorrectionStateRef = useRef<StudioCausalPostCorrectionState | null>(null);
  const liveInkOverlayClearGenRef = useRef(0);
  /** React 상태 예약이 아니라 실제 가시 픽셀 영수증 뒤에만 라이브 표면을 넘긴다. */
  const committedInkSurfaceHandoffsRef = useRef<StudioCommittedInkSurfaceHandoff[]>([]);
  /** Draw 실패 재시도는 StudioPage 전체 렌더가 아니라 bounded rAF coordinator로만 진행한다. */
  const committedInkSurfaceHandoffRafRef = useRef(0);
  const processCommittedInkSurfaceHandoffsRef = useRef<() => void>(() => undefined);
  const skiaCommittedInkRuntime = useStudioSkiaCommittedInkHostRuntime(
    committedInkSurfaceHandoffsRef,
    processCommittedInkSurfaceHandoffsRef,
  );
  const committedInkRetainedRetryRef = useRef<StudioCommittedInkRetainedRetryState | null>(null);
  const committedInkRetainedWarnedKeyRef = useRef<string | null>(null);
  // 재시도 예산 소진(반복 draw 실패)은 화면은 계속 정상 표시(fail-visible)되지만 표면 계정 정리가
  // 무기한 멎는다 — 다음 문서 편집이 revision을 올릴 때까지 진단 흔적이 전혀 없었다. 이 헤드에
  // 대해 한 번만 경고하고(무한 재렌더 스팸 방지), revision이 바뀌면(=예산 리셋) 다시 경고 가능.
  const committedInkHandoffStallWarnedKeyRef = useRef<string | null>(null);
  // ── 커밋 지연 파이프라인 ──────────────────────────────────────────────────
  // 펜을 뗀 획은 라이브 표면(증분 오버레이/GPU 파인 표면)에 잉크를 남긴 채 큐에 쌓고,
  // 마지막 획 후 짧은 유휴(또는 강제 플러시)에 한 번의 React 커밋으로 동기화한다.
  // 연속 스트로크가 커밋 렌더(수백 ms)에 절대 막히지 않는다 — 필기감의 구조적 핵심.
  const flushPendingStrokeCommitsRef = useRef<() => boolean>(() => true);
  const discardPendingStrokeCommitsRef = useRef<() => void>(() => {});
  // GPU 파인 획의 지연 표면 유지: 커밋 동기화 전까지 엔진에 함께 공급되는 확정 획들.
  // 새 획을 받는 pointerdown이 직전 획을 확정할 때만 활성화한다.
  // 이미 그리고 있는 획의 도중에는 커밋 렌더가 끼어들 수 없다.
  const strokeAdmissionCommitFlushRef = useRef(false);
  const pendingGpuStrokesRef = useRef<StudioGpuStroke[]>([]);
  // Symmetry can fan one DrawEl out to several GPU operations. Retain that exact grouping so a
  // delayed/missing final receipt cancels the selected-provider group without partial mirrors or
  // accidentally releasing a later authority prefix.
  const pendingGpuDrawAuthoritiesRef = useRef<StudioGpuPendingDrawAuthority[]>([]);
  // 라이브 스트로크 백엔드 감사(coordinator receipt authority)와 WebGPU 표면 프레임 콜백은
  // render/studio-live-stroke-gpu-audit 로 들어냈다. 팩토리는 훅이 아니라 react-compiler 경계
  // 밖이고 반환 클로저의 ref 변이는 추출 전 본문 그대로다. 배선 지점이 여기인 이유는
  // liveDraftLayerRef·pendingGpuStrokesRef·pendingGpuDrawAuthoritiesRef 가 이 줄에서야 선언되기
  // 때문이다 — 감사 멤버는 전부 포인터/콜백 런타임에서만 호출된다.
  const {
    applyLiveStrokeBackendPresentationEffects, armGpuPinnedRequestWatchdog, armLiveStrokeCanonicalCanvasAudit,
    beginGpuPinnedReceiptEpoch, beginLiveStrokeBackendAudit, cancelAllLiveStrokeBackendAudits, cancelGpuPinnedRequestWatchdog,
    cancelLiveStrokeBackendAudit, markActiveLiveStrokeBackendCancelled, finalizeLiveStrokeBackendAudit, gpuPinReceiptWatchdog,
    onWebGpuFrameInvalid, onWebGpuFrameRequest, prepareLiveStrokeGpuSubmission, receiveLiveStrokeCanonicalCanvasAudit,
    receiveLiveStrokeGpuAuditReceipt, registerLiveStrokeGpuRequest, reportAllLiveStrokeGpuAuditFailures,
    reportLiveStrokeGpuAuditFailure,
  } = createStudioLiveStrokeGpuAudit({
    gpuCanvasShadowVisibleRef,
    gpuLiveAcceptedRequestIdRef,
    gpuLiveInkPinnedRef,
    gpuPinReceiptWatchdogRef,
    liveDraftLayerRef,
    liveStrokeBackendAuditActiveIdRef,
    liveStrokeBackendAuditEarlyGpuReceiptsRef,
    liveStrokeBackendAuditGpuOwnersRef,
    liveStrokeBackendAuditSessionsRef,
    pendingGpuDrawAuthoritiesRef,
    pendingGpuStrokesRef,
    onSelectedEngineUnavailable: onSelectedGpuLiveInkUnavailable,
    setWebGpuAuthority,
    webGpuCanvasHandleRef,
  });

  function hasExactSelectedGpuFinalReceipt(strokeId: string): boolean {
    const finalRequestId = gpuFinalReceiptRequestIdsRef.current.get(strokeId);
    if (!finalRequestId) return false;
    const session = liveStrokeBackendAuditSessionsRef.current.get(strokeId);
    const snapshot = session?.coordinator.getSnapshot();
    return Boolean(
      snapshot
      && snapshot.phase !== "idle"
      && snapshot.pinnedBackend === "webgpu"
      && snapshot.unavailableReason === null
      && snapshot.gpuOverlayVisible
      && snapshot.acceptedGpuRequest?.requestId === finalRequestId
    );
  }

  function selectedGpuStrokeRequiresFinalReceipt(strokeId: string): boolean {
    if (gpuFinalReceiptRequestIdsRef.current.has(strokeId)) return true;
    if (
      pendingGpuDrawAuthoritiesRef.current.some((authority) => authority.element.id === strokeId)
    ) return true;
    const snapshot = liveStrokeBackendAuditSessionsRef.current
      .get(strokeId)
      ?.coordinator.getSnapshot();
    return Boolean(
      snapshot
      && snapshot.phase !== "idle"
      && snapshot.pinnedBackend === "webgpu"
    );
  }

  function persistAcceptedSelectedGpuFinalReceipt(strokeId: string, requestId: string): void {
    if (gpuFinalReceiptRequestIdsRef.current.get(strokeId) !== requestId) return;
    if (!hasExactSelectedGpuFinalReceipt(strokeId)) return;
    if (gpuFinalReceiptStrokeRef.current?.id === strokeId) {
      // 종료 영수증이 이 획의 것일 때만 watchdog을 해제한다.
      gpuPinReceiptWatchdog().receipt(requestId);
      applyLiveStrokeBackendPresentationEffects();
    }
    globalThis.queueMicrotask(() => {
      const pending = pendingStrokeCommitsRef.current;
      const stroke = pending?.strokes.find((candidate) => candidate.id === strokeId);
      if (!pending || !stroke || gpuFinalReceiptRequestIdsRef.current.get(strokeId) !== requestId) return;
      if (!hasExactSelectedGpuFinalReceipt(strokeId)) return;
      const firstPublication = gpuFinalCrdtPublishedRequestIdsRef.current.get(strokeId) !== requestId;
      if (firstPublication) {
        try {
          // pointerup이 취소한 live suffix까지 포함한 최종 기록을 정확한 GPU 영수증으로 확정한다.
          studioCrdtDocumentRef.current?.replaceStroke(studioDrawElementToCrdtStroke(pending.pageId, stroke));
          gpuFinalCrdtPublishedRequestIdsRef.current.set(strokeId, requestId);
        } catch (cause) {
          setError(
            cause instanceof Error
              ? `WebGPU 최종 획 동기화: ${cause.message}`
              : t("studio.hostStatus.webgpuStrokeSyncFailed", "WebGPU 최종 획을 협업 문서에 동기화하지 못했어요."),
          );
          cancelRejectedSelectedGpuPendingStroke(strokeId, "crdt-sync-failed");
          return;
        }
      }
      persistPendingStrokeEmergencyAutosaveRef.current("pointerup");
      if (!firstPublication || pending.strokes.length !== 1) return;
      const generation = collaborationAccessRef.current.documentGeneration;
      scheduleIdle(() => {
        if (!editorMountedRef.current || drawingRef.current || documentSaveInFlightRef.current) return;
        const access = collaborationAccessRef.current;
        if (access.locked || access.documentGeneration !== generation || currentPageIdRef.current !== pending.pageId) return;
        if (pendingStrokeCommitsRef.current !== pending || pending.strokes.length !== 1 || pending.strokes[0] !== stroke) return;
        if (deferredStrokePostprocessControllersRef.current.has(strokeId)) return;
        if (gpuFinalReceiptRequestIdsRef.current.get(strokeId) !== requestId || !hasExactSelectedGpuFinalReceipt(strokeId)) return;
        flushPendingStrokeCommitsRef.current();
      });
    });
  }

  function pendingBatchAwaitsSelectedGpuFinalReceipt(
    batch: { readonly strokes: readonly DrawEl[] } | null,
  ): boolean {
    return Boolean(batch?.strokes.some((stroke) => (
      selectedGpuStrokeRequiresFinalReceipt(stroke.id)
      && !hasExactSelectedGpuFinalReceipt(stroke.id)
    )));
  }

  /**
   * Removes an uncommitted selected-provider operation after timeout/device/surface failure.
   * The streamed CRDT draft and deferred vector are one transaction: retaining either would let a
   * later save resurrect geometry that never obtained its terminal WebGPU presentation receipt.
   */
  function cancelRejectedSelectedGpuPendingStroke(strokeId: string, reason = "provider-unavailable"): void {
    const batch = pendingStrokeCommitsRef.current;
    const rejected = batch?.strokes.find((stroke) => stroke.id === strokeId);
    if (!batch || !rejected) return;
    // Removed from the batch and CRDT draft as before; the geometry survives as a recovery record.
    salvageRejectedStroke(rejected, STUDIO_GPU_LIVE_INK_PROVIDER_LABEL, reason, batch.pageId);

    if (batch.timer) globalThis.clearTimeout(batch.timer);
    abortDeferredStrokePostprocess([strokeId]);
    const remainingStrokes = batch.strokes.filter((stroke) => stroke.id !== strokeId);
    if (remainingStrokes.length === 0) {
      pendingStrokeCommitsRef.current = null;
    } else {
      pendingStrokeCommitsRef.current = {
        ...batch,
        strokes: remainingStrokes,
        retryCount: 0,
        timer: globalThis.setTimeout(() => {
          flushPendingStrokeCommitsRef.current();
        }, DEFERRED_STROKE_COMMIT_RETRY_MS),
      };
    }
    syncPendingStrokeSignal();

    const prune = pruneStudioGpuPendingAuthority(
      pendingGpuDrawAuthoritiesRef.current,
      pendingGpuStrokesRef.current,
      strokeId,
    );
    if (prune.status === "pruned") {
      pendingGpuDrawAuthoritiesRef.current = [...prune.authorities];
      pendingGpuStrokesRef.current = [...prune.gpuStrokes];
    } else if (prune.status === "dropped-all") {
      // Corrupt grouping cannot authorize a partial survivor; the hidden queue goes as one unit.
      pendingGpuDrawAuthoritiesRef.current = [];
      pendingGpuStrokesRef.current = [];
    }

    webGpuCanvasHandleRef.current?.setPinnedPresentationVisible(false);
    webGpuCanvasHandleRef.current?.setPinnedVisible(false);
    gpuFinalReceiptRequestIdsRef.current.delete(strokeId);
    gpuFinalCrdtPublishedRequestIdsRef.current.delete(strokeId);
    if (gpuFinalReceiptStrokeRef.current?.id === strokeId) {
      gpuFinalReceiptStrokeRef.current = null;
      gpuFinalReceiptRequestIdRef.current = null;
      gpuLiveAcceptedRequestIdRef.current = null;
      cancelGpuPinnedRequestWatchdog();
    }
    cancelLiveStrokeBackendAudit(strokeId);
    drawingCrdtPublisherRef.current.cancel(strokeId);
    drawingGesturePreviewPublisherRef.current.cancel(strokeId);
    try {
      studioCrdtDocumentRef.current?.deleteStroke(strokeId);
    } catch {
      // A closing room may reject the tombstone write. Local pending authority is already removed,
      // and state-vector reconciliation will preserve the provider failure on reconnect.
    }
    companionRuntimeRef.current?.schedulePublish();
    setHasPendingOverlayCommit(remainingStrokes.length > 0);
  }
  const [studioRasterHandoffCandidate, setStudioRasterHandoffCandidate] =
    useState<StudioRasterHandoffCandidate | null>(null);
  const [studioRasterServerAuthority, setStudioRasterServerAuthority] =
    useState<StudioRasterServerAuthoritySnapshot>(() => Object.freeze([]));
  const studioRasterHandoffCandidateRef = useRef<StudioRasterHandoffCandidate | null>(null);
  studioRasterHandoffCandidateRef.current = studioRasterHandoffCandidate;

  revokeStudioRasterHandoffRef.current = () => {
    if (!studioRasterHandoffCandidateRef.current) return;
    flushSync(() => setStudioRasterHandoffCandidate(null));
  };
  useLayoutEffect(() => runStudioRasterServerAuthorityEffect({
    authorizedWorkAssetScopeId, studioAuthUserId, studioCrdtDocument,
    studioCrdtOperationSyncReady, collaborationDocumentLocked,
    collaborationAccessRef, studioCrdtAuthoritativeSaveBarrierRef,
    studioCrdtDocumentRef, setStudioRasterServerAuthority, setStudioRasterHandoffCandidate,
    scopeChangedMessage: () => hostErrorText("studio.hostError.rasterAuthorityScopeChanged", "래스터 서버 승인 범위가 변경됐어요."),
  }), [
    authorizedWorkAssetScopeId, collaborationDocumentLocked, studioAuthUserId,
    studioCrdtAuthoritativeBarrierGeneration, studioCrdtDocument, studioCrdtOperationSyncReady,
    collaborationAccessRef, studioCrdtAuthoritativeSaveBarrierRef, studioCrdtDocumentRef,
  ]);
  const draftRafRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<DrawEl | null>(null);
  const marqueeRafRef = useRef<number | null>(null);
  const pendingMarqueeRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  // 드래그 중 표시할 정렬 가이드(스테이지 좌표; 캔버스/패널 중심·가장자리에 스냅).
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  // 스냅 가이드 갱신 — 값이 같으면 같은 참조를 유지해 드래그 매 프레임마다 StudioPage 전체가
  // 리렌더되지 않게 한다(성능: 드래그 중 가이드는 대부분 그대로라 리렌더를 크게 줄인다).
  const applyGuides = (x: number[], y: number[]) => {
    setGuides((prev) =>
      prev.x.length === x.length &&
      prev.y.length === y.length &&
      prev.x.every((v, i) => v === x[i]) &&
      prev.y.every((v, i) => v === y[i])
        ? prev
        : { x, y }
    );
  };
  // 요소 간 스마트 가이드 오버레이(정렬 선분 + 균등 간격 배지) — 값이 같으면 참조를 유지해
  // 드래그 매 프레임 리렌더를 억제한다(applyGuides와 같은 패턴).
  const [smartGuides, setSmartGuides] = useState<SmartGuideOverlay>(EMPTY_SMART_GUIDE_OVERLAY);
  const applySmartGuides = (next: SmartGuideOverlay) => {
    setSmartGuides((prev) => (smartGuideOverlaysEqual(prev, next) ? prev : next));
  };
  const liveInkStyleFor = (el: DrawEl): StudioLiveInkStrokeStyle =>
    resolveStudioLiveInkStrokeStyle(el);
  const restoreCausalPostCorrectionTail = (el: DrawEl) => runStudioRestoreCausalPostCorrectionTail({
    el, state: causalPostCorrectionStateRef.current, predictionRenderer: liveInkPredictionRendererRef.current,
    style: liveInkStyleFor(el), pressures: liveBrushPressureSamplesFor(el),
  });
  const appendCausalPostCorrectionState = (el: DrawEl, startPointIndex: number) => runStudioAppendCausalPostCorrection({
    el, startPointIndex, stateRef: causalPostCorrectionStateRef, overlayRenderer: liveInkOverlayRendererRef.current,
    predictionRenderer: liveInkPredictionRendererRef.current, style: liveInkStyleFor(el), pressures: liveBrushPressureSamplesFor(el),
  });
  const previewCausalPostCorrectionTail = (el: DrawEl, authoritativePointCount: number) => runStudioPreviewCausalPostCorrectionTail({
    el, authoritativePointCount, state: causalPostCorrectionStateRef.current,
    predictionRenderer: liveInkPredictionRendererRef.current, style: liveInkStyleFor(el), pressures: liveBrushPressureSamplesFor(el),
  });
  const sealCausalPostCorrectionState = (el: DrawEl): DrawEl => runStudioSealCausalPostCorrection({
    el, stateRef: causalPostCorrectionStateRef, overlayRenderer: liveInkOverlayRendererRef.current,
    predictionRenderer: liveInkPredictionRendererRef.current, style: liveInkStyleFor(el), pressures: liveBrushPressureSamplesFor(el),
  });
  function currentRawPenInkPreviewEligibility(pointerEvent: PointerEvent, drawing: DrawEl): StudioRawPenInkPreviewEligibility {
    return deriveStudioRawPenInkPreviewEligibility({
      pointerEvent, drawing, tool, liveDraftDirect: liveDraftDirectRef.current, gpuActive: gpuLiveInkPinnedRef.current,
      stampActive: liveStampDraftDirectRef.current, fixedRateFilterActive: drawingFixedRateFilterRef.current !== null,
      immediateCausalInput: drawingImmediateCausalInputRef.current, stabilizerInstanceActive: drawingStabilizerRef.current !== null,
      postCorrectionActive: causalPostCorrectionStateRef.current !== null, settings: drawingInputSettingsRef.current,
    });
  }
  const startCausalPostCorrection = (el: DrawEl) => runStudioStartCausalPostCorrection({
    el, postCorrection, preserveCorners, predictedInkTailStateRef, rawPenInkPreviewStateRef,
    causalPostCorrectionStateRef, restoreCausalPostCorrectionTail,
  });
  const startPredictedInkTail = (el: DrawEl) => runStudioStartPredictedInkTail({
    el, causalPostCorrectionStateRef, predictedInkTailStateRef, liveInkPredictionRendererRef,
    liveBrushPressureSamplesFor, liveInkStyleFor,
  });
  const armRawPenInkPreview = (pointerEvent: PointerEvent, eligibility: StudioRawPenInkPreviewEligibility) =>
    runStudioArmRawPenInkPreview({
      pointerEvent, eligibility, authoritativeTail: predictedInkTailStateRef.current,
      rawStateRef: rawPenInkPreviewStateRef, generationRef: rawPenInkPreviewGenerationRef,
    });
  const armTransientPenInkSurfaces = (input: {
    pointerEvent: PointerEvent;
    drawing: DrawEl;
    causalPostCorrectionEligible: boolean;
    nativePredictionEligible: boolean;
  }) => runStudioArmTransientPenInkSurfaces({
    input, currentRawPenInkPreviewEligibility, startCausalPostCorrection,
    startPredictedInkTail, armRawPenInkPreview, causalPostCorrectionStateRef,
    predictedInkTailStateRef, rawPenInkPreviewStateRef, liveInkPredictionRendererRef,
  });
  const appendAuthoritativePredictedInkState = (el: DrawEl, startPointIndex: number) =>
    runStudioAppendAuthoritativePredictedInkState({
      el, startPointIndex, predictedInkTailStateRef, liveInkPredictionRendererRef,
      liveBrushPressureSamplesFor, liveInkStyleFor,
    });
  const replacePredictedInkTail = (el: DrawEl, authoritativePointCount: number) =>
    runStudioReplacePredictedInkTail({
      el, authoritativePointCount, predictedInkTailStateRef, liveInkPredictionRendererRef, liveInkStyleFor,
    });
  const endPredictedInkTail = () => runStudioEndPredictedInkTail({
    causalPostCorrectionStateRef, activeStroke: drawingRef.current ?? liveDraftVisualRef.current,
    rawStateRef: rawPenInkPreviewStateRef, predictedTailStateRef: predictedInkTailStateRef,
    predictionRenderer: liveInkPredictionRendererRef.current, resolveStyle: liveInkStyleFor,
  });
  const buildGpuLiveStrokePlan = (
    el: DrawEl,
    options: { sealEndpoint?: boolean; correctedEl?: DrawEl | null } = {},
  ): StudioGpuLiveStrokePlan | null => buildStudioGpuLiveStrokePlan({
    el, options, gpuLiveStrokePlannerRef, gpuLiveOperationOrderKeyRef,
  });
  function nextGpuLiveOperationOrderKey(): string {
    // Saturate instead of wrapping: equal terminal keys preserve stable insertion order, whereas
    // wrapping to 1 could move an astronomically late active stroke before its settled prefix.
    const nextSequence = Math.min(
      Number.MAX_SAFE_INTEGER,
      gpuLiveOperationOrderSequenceRef.current + 1,
    );
    gpuLiveOperationOrderSequenceRef.current = nextSequence;
    return `${STUDIO_GPU_LIVE_OPERATION_ORDER_PREFIX}${String(nextSequence).padStart(16, "0")}`;
  }
  function nextGpuLiveSourceJournalEpoch(): number {
    const nextEpoch = gpuLiveSourceJournalEpochRef.current >= Number.MAX_SAFE_INTEGER
      ? 1
      : gpuLiveSourceJournalEpochRef.current + 1;
    gpuLiveSourceJournalEpochRef.current = nextEpoch;
    return nextEpoch;
  }
  function gpuLiveSourceJournalIdentityFor(
    el: DrawEl,
    epoch: number,
    variations: StudioGpuLiveSourceJournalIdentity["variations"]
  ): StudioGpuLiveSourceJournalIdentity {
    return {
      epoch,
      strokeId: el.id,
      styleKey: STUDIO_GPU_LIVE_SOURCE_JOURNAL_STYLE_KEY,
      ...(el.pressureModel === undefined ? {} : { pressureModel: el.pressureModel }),
      brushAlias: isStudioBrushAliasId(el.brush) ? el.brush : null,
      mode: el.mode === "eraser" ? "eraser" : "pen",
      selectedDiameter: Math.max(1, el.strokeWidth),
      color: el.stroke,
      opacity: el.opacity ?? 1,
      composite: el.mode === "eraser" ? "erase" : "normal",
      orderKey: gpuLiveOperationOrderKeyRef.current ?? el.id,
      sampleSpacing: el.sampleSpacing ?? 0,
      variations,
    };
  }
  function activeGpuLiveSourceJournalMatchesPlan(
    el: DrawEl,
    plan: StudioGpuLiveStrokePlan,
    journal: StudioGpuLiveSourceJournalState
  ): boolean {
    const transforms = studioBrushSymmetryTransforms(el.symmetry);
    if (transforms.length !== plan.strokes.length) return false;
    const identity = gpuLiveSourceJournalIdentityFor(
      el,
      journal.identity.epoch,
      transforms.map((transform, index) => ({
        id: plan.strokes[index]!.id,
        transform,
      }))
    );
    return sameStudioGpuLiveSourceJournalIdentity(journal.identity, identity);
  }
  function beginGpuLiveSourceJournal(
    el: DrawEl,
    plan: StudioGpuLiveStrokePlan
  ): boolean {
    const handle = webGpuCanvasHandleRef.current;
    const transforms = studioBrushSymmetryTransforms(el.symmetry);
    if (transforms.length !== plan.strokes.length) return false;
    const identity = gpuLiveSourceJournalIdentityFor(
      el,
      nextGpuLiveSourceJournalEpoch(),
      transforms.map((transform, index) => ({
        id: plan.strokes[index]!.id,
        transform,
      }))
    );
    const emptyJournal = createStudioGpuLiveSourceJournal(identity);
    if (!handle || !emptyJournal) return false;
    const initial = advanceStudioGpuLiveSourceJournal(emptyJournal, {
      identity: emptyJournal.identity,
      points: el.points,
      pressures: el.pressures,
    });
    if (!initialGpuLiveSourceJournalMatchesPlan(initial, plan)) return false;

    gpuLiveSourceJournalRef.current = initial.state;
    gpuLiveSourceJournalFirstStrokeIndexRef.current = pendingGpuStrokesRef.current.length;
    const initialVariationStrokes = [...pendingGpuStrokesRef.current, ...plan.strokes];
    if (!prepareLiveStrokeGpuSubmission(el.id)) return false;
    const outcome = handle.replacePinnedJournalBaseline(initialVariationStrokes);
    if (outcome.status === "rejected") {
      onSelectedGpuLiveInkUnavailable("request-failed", el.id);
      return false;
    }
    if (!registerLiveStrokeGpuRequest(el.id, outcome.requestId)) {
      reportLiveStrokeGpuAuditFailure("surface-lost", undefined, el.id);
      return false;
    }
    gpuLiveAcceptedRequestIdRef.current = outcome.requestId;
    return true;
  }
  const gpuLiveSourceJournalAppend = createStudioLiveStrokeGpuAppend({
    gpuLiveSourceJournalRef,
    gpuLiveSourceJournalFirstStrokeIndexRef,
    liveDraftVisualRef,
    gpuLiveAcceptedRequestIdRef,
    gpuLiveInkPinnedRef,
    webGpuCanvasHandleRef,
    liveStrokeBackendAuditActiveIdRef,
    liveStrokeBackendAuditSessionsRef,
    gpuLiveSourceJournalIdentityFor,
    failSelectedGpuLiveInk,
    prepareLiveStrokeGpuSubmission,
    registerLiveStrokeGpuRequest,
    armGpuPinnedRequestWatchdog,
    applyLiveStrokeBackendPresentationEffects,
    gpuPinReceiptWatchdog,
  });
  function appendGpuLiveSourceJournalSuffix(el: DrawEl, sealEndpoint = false) {
    return gpuLiveSourceJournalAppend.appendGpuLiveSourceJournalSuffix(el, sealEndpoint);
  }
  const settleGpuLiveStroke = (source: DrawEl, finished: DrawEl): boolean => {
    if (appendGpuLiveSourceJournalSuffix(source, true) === "rejected") {
      // A failed terminal submission is not a durable DrawEl. The pointer-release caller cancels
      // its streamed CRDT draft and never publishes the geometry through a substitute renderer.
      return false;
    }
    const correctedEl = source.points === finished.points
      && source.pressures === finished.pressures
      ? null
      : finished;
    const settled = buildGpuLiveStrokePlan(source, {
      sealEndpoint: true,
      correctedEl,
    });
    if (!settled) {
      failSelectedGpuLiveInk("request-failed", finished.id);
      return false;
    }
    const nextPendingGpuStrokes = [...pendingGpuStrokesRef.current, ...settled.strokes];
    let finalRequestId = gpuLiveAcceptedRequestIdRef.current;
    if (correctedEl) {
      // Post-correction changes the exact terminal geometry. Replace the selected WebGPU baseline
      // while the pointer-down audit is still open and require a receipt for this new request; a
      // receipt for the pre-correction suffix cannot authorize commit of corrected coordinates.
      const handle = webGpuCanvasHandleRef.current;
      if (!handle || !prepareLiveStrokeGpuSubmission(finished.id)) {
        failSelectedGpuLiveInk("surface-lost", finished.id);
        return false;
      }
      const outcome = handle.replacePinnedJournalBaseline(nextPendingGpuStrokes);
      if (outcome.status === "rejected") {
        failSelectedGpuLiveInk("request-failed", finished.id);
        return false;
      }
      if (!registerLiveStrokeGpuRequest(finished.id, outcome.requestId)) {
        failSelectedGpuLiveInk("surface-lost", finished.id);
        return false;
      }
      gpuLiveAcceptedRequestIdRef.current = outcome.requestId;
      armGpuPinnedRequestWatchdog(outcome.requestId, STUDIO_GPU_TERMINAL_RECEIPT_TIMEOUT_MS);
      applyLiveStrokeBackendPresentationEffects();
      finalRequestId = outcome.requestId;
    }
    if (!finalRequestId) {
      failSelectedGpuLiveInk("surface-lost", finished.id);
      return false;
    }
    pendingGpuStrokesRef.current = nextPendingGpuStrokes;
    pendingGpuDrawAuthoritiesRef.current = [
      ...pendingGpuDrawAuthoritiesRef.current,
      { element: finished, gpuStrokeCount: settled.strokes.length },
    ];
    gpuLiveSourceJournalRef.current = null;
    gpuLiveSourceJournalFirstStrokeIndexRef.current = 0;
    // Keep the exact vector as canonical document evidence until clearDraftPreview observes the
    // final selected-provider receipt. A corrected result cannot reuse a pre-correction receipt.
    gpuFinalReceiptStrokeRef.current = finished;
    gpuFinalReceiptRequestIdRef.current = finalRequestId;
    gpuFinalReceiptRequestIdsRef.current.set(finished.id, finalRequestId);
    // Synchronous adapters can receipt inside replace/append before the final map entry exists.
    // Re-check the coordinator now so exact evidence is not mistaken for an async miss.
    persistAcceptedSelectedGpuFinalReceipt(finished.id, finalRequestId);
    return true;
  };
  const flushDirectLiveDraft = () => {
    const next = liveDraftPendingRef.current;
    if (!next) return;
    const livingInkStroke = livingInkStrokeRef.current;
    if (
      livingInkStroke
      && !livingInkStroke.failed
      && livingInkStroke.strokeId === next.id
    ) {
      // The selected physical provider owns every pixel for this operation. Keep `next` only in
      // the input/coordinator path; no pre-receipt Konva vector may stand in for a material frame.
      liveDraftVisualRef.current = null;
      return;
    }
    const hokusaiStroke = hokusaiLiveStrokeRef.current;
    if (
      hokusaiStroke
      && !hokusaiStroke.failed
      && hokusaiStroke.strokeId === next.id
    ) {
      // Hokusai may batch or lag samples, but its own receipted material canvas remains the only
      // visible authority. A retained tail is canonical input data, not a renderer substitute.
      liveDraftVisualRef.current = null;
      return;
    }
    if (liveWetInkDraftDirectRef.current) {
      const renderer = liveWetInkOverlayRendererRef.current;
      if (!studioLiveWetInkOverlaySupportsElement(next) || !renderer.isActive) {
        liveWetInkDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "습식 매체",
          t("studio.hostStatus.liveSurfaceLost", "활성 표면 또는 획 호환성이 사라졌어요. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      const outcome = renderer.appendFrom(next, {
        pageEpoch: currentPageId,
        hidden: next.hidden === true,
      });
      if (outcome.status === "unavailable" || outcome.status === "rejected") {
        liveWetInkDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "습식 매체",
          t("studio.hostStatus.liveSurfaceError", { reason: outcome.reason }, "선택 표면 오류: {reason}. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      liveDraftVisualRef.current = next;
      return;
    }
    if (liveDynamicBrushDraftDirectRef.current) {
      const renderer = liveDynamicBrushOverlayRendererRef.current;
      if (!studioLiveDynamicBrushOverlaySupportsElement(next) || !renderer.isActive) {
        liveDynamicBrushDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "동적 브러시",
          t("studio.hostStatus.liveSurfaceLost", "활성 표면 또는 획 호환성이 사라졌어요. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      const outcome = renderer.appendFrom(next);
      if (outcome.status === "unavailable" || outcome.status === "rejected") {
        liveDynamicBrushDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "동적 브러시",
          t("studio.hostStatus.liveSurfaceError", { reason: outcome.reason }, "선택 표면 오류: {reason}. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      liveDraftVisualRef.current = next;
      return;
    }
    if (liveRetainedMediaDraftDirectRef.current) {
      const renderer = liveRetainedMediaOverlayRendererRef.current;
      if (!studioLiveRetainedMediaOverlaySupportsElement(next) || !renderer.isActive) {
        liveRetainedMediaDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "리테인드 매체",
          t("studio.hostStatus.liveSurfaceLost", "활성 표면 또는 획 호환성이 사라졌어요. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      const outcome = renderer.appendFrom(next);
      if (outcome.status === "unavailable" || outcome.status === "rejected") {
        liveRetainedMediaDraftDirectRef.current = false;
        liveDraftDirectRef.current = false;
        renderer.resetActive();
        rejectActiveSelectedLiveSurface(
          "리테인드 매체",
          t("studio.hostStatus.liveSurfaceError", { reason: outcome.reason }, "선택 표면 오류: {reason}. 다른 렌더러로 전환하지 않아요."),
          next.id,
        );
        return;
      }
      liveDraftVisualRef.current = next;
      return;
    }
    if (liveStampDraftDirectRef.current) {
      if (!isDirectLiveStampDraftEl(next) || !liveStampOverlayRendererRef.current.isActive) {
        return;
      }
      liveDraftVisualRef.current = next;
      liveStampOverlayRendererRef.current.appendFrom(next.points, next.pressures);
      return;
    }
    if (!liveDraftDirectRef.current) return;
    // 증분 경로: 스태빌라이즈드 원본 점의 새 접미사만 표면에 누적한다 — 포인트당 O(1).
    // 후보정 획은 위 fixed-lag 모델이 확정 head만 별도로 append하므로 raw draft를 여기서
    // 중복 공급하지 않는다.
    const overlay = liveInkOverlayRendererRef.current;
    if (overlay.isActive && next.mode !== "eraser" && !next.fill) {
      liveDraftVisualRef.current = next;
      if (causalPostCorrectionStateRef.current) return;
      overlay.appendFrom(next.points, liveBrushPressureSamplesFor(next));
      return;
    }
    // retained GPU texture는 권위 샘플의 strict prefix만 받는다. 후보정은 펜을 놓은 뒤의
    // 명시적 문서 처리이며 라이브 중 이미 칠한 픽셀을 소급 수정하지 않는다.
    liveDraftVisualRef.current = next;
    if (gpuLiveInkPinnedRef.current) {
      // The selected GPU owns this operation exclusively. Failure cancels/rejects it; execution
      // never falls through to the Canvas2D/Konva draw below.
      appendGpuLiveSourceJournalSuffix(next);
      return;
    }
    (next.mode === "eraser" ? mainLayerRef.current : liveDraftLayerRef.current)?.batchDraw();
  };
  /**
   * pointerup은 마지막 하드웨어 샘플을 rAF보다 먼저 확정해야 한다. 예약 프레임을 그대로
   * 취소하면 라이브 표면에는 한 프레임 전 꼬리가 남고 200ms 뒤 커밋에서 선끝이 점프한다.
   */
  const flushDirectLiveDraftNow = (next: DrawEl | null) => {
    if (!next) return;
    if (pendingStrokeAdmissionRef.current?.has(next.id)) {
      pendingStrokeAdmissionRef.current.update(next);
      return;
    }
    const livingInkStroke = livingInkStrokeRef.current;
    const directLivingInk = liveDraftDirectRef.current
      && Boolean(
        livingInkStroke
        && !livingInkStroke.failed
        && livingInkStroke.strokeId === next.id,
      );
    const directInk = liveDraftDirectRef.current && isDirectLiveDraftEl(next);
    const directStamp = liveStampDraftDirectRef.current && isDirectLiveStampDraftEl(next);
    const directDynamic = liveDynamicBrushDraftDirectRef.current
      && studioLiveDynamicBrushOverlaySupportsElement(next);
    const directRetainedMedia = liveRetainedMediaDraftDirectRef.current
      && studioLiveRetainedMediaOverlaySupportsElement(next);
    const directWetInk = liveWetInkDraftDirectRef.current
      && studioLiveWetInkOverlaySupportsElement(next);
    if (
      !directLivingInk
      && !directInk
      && !directStamp
      && !directDynamic
      && !directRetainedMedia
      && !directWetInk
    ) return;
    liveDraftPendingRef.current = next;
    if (liveDraftRafRef.current !== null) {
      globalThis.cancelAnimationFrame(liveDraftRafRef.current);
      liveDraftRafRef.current = null;
    }
    flushDirectLiveDraft();
  };
  // 종료 경로가 같은 다이렉트 플래그를 동기적으로 반납하도록 한곳에서 초기화한다.
  function resetLiveDraftDirectFlags(): void {
    liveDraftDirectRef.current = false;
    liveStampDraftDirectRef.current = false;
    liveDynamicBrushDraftDirectRef.current = false;
    liveRetainedMediaDraftDirectRef.current = false;
    liveWetInkDraftDirectRef.current = false;
  }

  // quickshape 변환 등으로 다이렉트 대상에서 벗어나면 React 초안 경로로 복귀한다(1회 렌더).
  const exitDirectLiveDraft = () => runStudioExitDirectLiveDraft({
    admissionHasActive: Boolean(pendingStrokeAdmissionRef.current?.has(drawingRef.current?.id)),
    anyDirectFlagActive: liveDraftDirectRef.current || liveStampDraftDirectRef.current || liveDynamicBrushDraftDirectRef.current || liveRetainedMediaDraftDirectRef.current || liveWetInkDraftDirectRef.current,
    gpuPinned: gpuLiveInkPinnedRef.current, activeStrokeId: drawingRef.current?.id ?? "unknown-stroke",
    failSelectedGpuLiveInk, resetDirectFlags: resetLiveDraftDirectFlags,
    resetGpuSessionRefs: () => {
      gpuLiveSourceJournalRef.current = null; gpuLiveSourceJournalFirstStrokeIndexRef.current = 0;
      gpuLiveOperationOrderKeyRef.current = null; gpuLiveAcceptedRequestIdRef.current = null;
      gpuFinalReceiptStrokeRef.current = null; gpuFinalReceiptRequestIdRef.current = null;
    },
    cancelInkMeshPreview: () => inkMeshLivePreviewRuntimeRef.current?.cancel(), endPredictedInkTail,
    flushPendingStrokeCommits: () => flushPendingStrokeCommitsRef.current(),
    clearPendingDraftAndRaf: () => {
      liveDraftPendingRef.current = null; liveDraftVisualRef.current = null;
      if (liveDraftRafRef.current !== null) { globalThis.cancelAnimationFrame(liveDraftRafRef.current); liveDraftRafRef.current = null; }
    },
    cancelGpuWatchdog: cancelGpuPinnedRequestWatchdog, bumpOverlayClearGen: () => { liveInkOverlayClearGenRef.current += 1; },
    resetActiveOverlays: () => {
      liveInkOverlayRendererRef.current.resetActive(); liveStampOverlayRendererRef.current.resetActive();
      liveDynamicBrushOverlayRendererRef.current.resetActive(); liveRetainedMediaOverlayRendererRef.current.resetActive();
      liveWetInkOverlayRendererRef.current.resetActive();
    },
    batchDrawLayers: () => { liveDraftLayerRef.current?.batchDraw(); mainLayerRef.current?.batchDraw(); },
  });
  const scheduleDraft = (next: DrawEl | null) => {
    if (next && pendingStrokeAdmissionRef.current?.has(next.id)) {
      pendingStrokeAdmissionRef.current.update(next);
      return;
    }
    const livingInkStroke = livingInkStrokeRef.current;
    if (
      next
      && livingInkStroke
      && !livingInkStroke.failed
      && livingInkStroke.strokeId === next.id
    ) {
      // Predicted browser samples may also visit scheduleDraft. They stay inside the pinned Living
      // Ink route instead of falling through isDirectLiveDraftEl and tearing down the specialist
      // epoch merely because this brush is not a generic Canvas2D ink preset.
      liveDraftPendingRef.current = next;
      if (liveDraftRafRef.current === null) {
        liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
          liveDraftRafRef.current = null;
          flushDirectLiveDraft();
        });
      }
      return;
    }
    const hokusaiStroke = hokusaiLiveStrokeRef.current;
    if (
      next
      && hokusaiStroke
      && !hokusaiStroke.failed
      && hokusaiStroke.strokeId === next.id
    ) {
      // Hokusai owns this one stroke even after its first material frame switches the retained
      // vector layer off. Keep later pointer samples in the imperative lane so a subsequent rAF
      // cannot republish the same DrawEl through StudioDraftPreviewLayers and double the live ink.
      // The id guard deliberately does not suppress the next ordinary stroke while a canonical
      // image from the prior Hokusai transaction is still decoding.
      liveDraftPendingRef.current = next;
      if (liveDraftRafRef.current === null) {
        liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
          liveDraftRafRef.current = null;
          flushDirectLiveDraft();
        });
      }
      return;
    }
    if (next && liveWetInkDraftDirectRef.current) {
      if (studioLiveWetInkOverlaySupportsElement(next)) {
        liveDraftPendingRef.current = next;
        if (liveDraftRafRef.current === null) {
          liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
            liveDraftRafRef.current = null;
            flushDirectLiveDraft();
          });
        }
        return;
      }
      exitDirectLiveDraft();
    }
    if (next && liveDynamicBrushDraftDirectRef.current) {
      if (studioLiveDynamicBrushOverlaySupportsElement(next)) {
        liveDraftPendingRef.current = next;
        if (liveDraftRafRef.current === null) {
          liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
            liveDraftRafRef.current = null;
            flushDirectLiveDraft();
          });
        }
        return;
      }
      exitDirectLiveDraft();
    }
    if (next && liveRetainedMediaDraftDirectRef.current) {
      if (studioLiveRetainedMediaOverlaySupportsElement(next)) {
        liveDraftPendingRef.current = next;
        if (liveDraftRafRef.current === null) {
          liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
            liveDraftRafRef.current = null;
            flushDirectLiveDraft();
          });
        }
        return;
      }
      exitDirectLiveDraft();
    }
    if (next && liveStampDraftDirectRef.current) {
      if (isDirectLiveStampDraftEl(next)) {
        liveDraftPendingRef.current = next;
        if (liveDraftRafRef.current === null) {
          liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
            liveDraftRafRef.current = null;
            flushDirectLiveDraft();
          });
        }
        return;
      }
      exitDirectLiveDraft();
    }
    // 다이렉트 모드: 프리핸드 펜 계열은 React 상태를 거치지 않고 Konva/GPU 를 직접 갱신한다.
    if (next && liveDraftDirectRef.current) {
      if (isDirectLiveDraftEl(next)) {
        liveDraftPendingRef.current = next;
        if (liveDraftRafRef.current === null) {
          liveDraftRafRef.current = globalThis.requestAnimationFrame(() => {
            liveDraftRafRef.current = null;
            flushDirectLiveDraft();
          });
        }
        return;
      }
      exitDirectLiveDraft();
    }
    pendingDraftRef.current = next;
    if (draftRafRef.current !== null) return;
    draftRafRef.current = globalThis.requestAnimationFrame(() => {
      draftRafRef.current = null;
      const pending = pendingDraftRef.current;
      const interactiveFreehand = pending !== null
        && (pending.kind ?? "freehand") === "freehand";
      if (interactiveFreehand) {
        // react-konva normally requests a second animation frame after this rAF publishes the
        // isolated draft. Suppress only that synchronous auto-draw request, commit the tiny preview
        // subtree now, then paint its layer in the current browser frame. This removes one full
        // frame of latency from every retained G-pen/highlighter/material brush without letting
        // high-Hz pointer events render more than once per rAF.
        const autoDrawEnabled = KonvaRuntime.autoDrawEnabled;
        try {
          KonvaRuntime.autoDrawEnabled = false;
          flushSync(() => {
            draftPreviewStoreRef.current.setActive(pending);
          });
        } finally {
          KonvaRuntime.autoDrawEnabled = autoDrawEnabled;
        }
        const activeLane = resolveStudioDraftPreviewActiveLane(pending);
        if (activeLane === "dynamic") {
          draftPreviewDynamicLayerRef.current?.drawScene();
        } else if (activeLane === "normal") {
          draftPreviewNormalLayerRef.current?.drawScene();
        }
      } else {
        draftPreviewStoreRef.current.setActive(pending);
      }
      // 스마트 도형 변환 라벨: kind 가 실제로 바뀔 때만 상태가 바뀐다(프레임당 렌더 없음).
      const kind = pending && pending.kind && pending.kind !== "freehand" ? pending.kind : null;
      setLiveDraftShapeKind((prev) => (prev === kind ? prev : kind));
    });
  };
  const clearDraftPreview = (options?: { preserveInkForDeferredCommit?: boolean }) => {
    // 지연 커밋 경로: 잉크는 라이브 표면에 남긴다 — 커밋 동기화(flush)가 페인트 뒤에 정리한다.
    const preserveInk = options?.preserveInkForDeferredCommit === true;
    const finalGpuReceiptStroke = gpuFinalReceiptStrokeRef.current;
    const finalGpuRequestId = gpuFinalReceiptRequestIdRef.current;
    const finalGpuReceiptReady = finalGpuReceiptStroke !== null
      && finalGpuRequestId !== null
      && hasExactSelectedGpuFinalReceipt(finalGpuReceiptStroke.id);
    if (preserveInk && finalGpuReceiptStroke && !finalGpuReceiptReady) {
      // 마지막 append의 영수증을 기다리는 동안 같은 획에서 이미 확인한 픽셀은 유지한다.
      // 표면을 교체했거나 첫 영수증이 없는 경우의 표시 여부도 GPU가 판단한다.
      applyLiveStrokeBackendPresentationEffects();
    }
    const wasStampDirect = liveStampDraftDirectRef.current;
    const wasDynamicBrushDirect = liveDynamicBrushDraftDirectRef.current;
    const wasRetainedMediaDirect = liveRetainedMediaDraftDirectRef.current;
    const wasWetInkDirect = liveWetInkDraftDirectRef.current;
    const finalDynamicBrushStroke = wasDynamicBrushDirect
      ? liveDraftVisualRef.current
      : null;
    const finalRetainedMediaStroke = wasRetainedMediaDirect
      ? liveDraftVisualRef.current
      : null;
    const finalWetInkStroke = wasWetInkDirect
      ? liveDraftVisualRef.current
      : null;
    const finalStampStroke = wasStampDirect
      ? liveDraftVisualRef.current
      : null;
    const wasDirect =
      liveDraftDirectRef.current
      || wasStampDirect
      || wasDynamicBrushDirect
      || wasRetainedMediaDirect
      || wasWetInkDirect;
    const wasEraser = liveDraftVisualRef.current?.mode === "eraser";
    const finalEraserStroke = wasEraser ? liveDraftVisualRef.current : null;
    endPredictedInkTail();
    pendingDraftRef.current = null;
    if (draftRafRef.current !== null) {
      globalThis.cancelAnimationFrame(draftRafRef.current);
      draftRafRef.current = null;
    }
    liveDraftPendingRef.current = null;
    liveDraftVisualRef.current = null;
    if (liveDraftRafRef.current !== null) {
      globalThis.cancelAnimationFrame(liveDraftRafRef.current);
      liveDraftRafRef.current = null;
    }
    resetLiveDraftDirectFlags();
    gpuLiveSourceJournalRef.current = null;
    gpuLiveSourceJournalFirstStrokeIndexRef.current = 0;
    gpuLiveOperationOrderKeyRef.current = null;
    if (!preserveInk || finalGpuReceiptStroke === null) {
      if (finalGpuReceiptStroke) {
        gpuFinalReceiptRequestIdsRef.current.delete(finalGpuReceiptStroke.id);
        gpuFinalCrdtPublishedRequestIdsRef.current.delete(finalGpuReceiptStroke.id);
      }
      gpuLiveAcceptedRequestIdRef.current = null;
      gpuFinalReceiptStrokeRef.current = null;
      gpuFinalReceiptRequestIdRef.current = null;
      cancelGpuPinnedRequestWatchdog();
    } else if (finalGpuReceiptReady) {
      // The per-stroke request map remains until canonical commit; these singleton contact refs and
      // their timer are no longer needed after the exact final receipt has been accepted.
      gpuFinalReceiptStrokeRef.current = null;
      gpuFinalReceiptRequestIdRef.current = null;
      cancelGpuPinnedRequestWatchdog();
    }
    {
      const overlay = liveInkOverlayRendererRef.current;
      if (overlay.isActive) {
        // 성공한 커밋은 settled 로 승격해 실제 main-layer draw 영수증까지 유지한다. 취소된
        // active 획은 즉시 제거하되, 이전 커밋 영수증을 기다리는 settled 픽셀은 보존한다.
        if (preserveInk) overlay.end();
        else overlay.resetActive();
      }
    }
    // 스탬프는 pointerup에서 settled overlay를 draft FIFO로 원자 교체한다. 저투명 dab을
    // 두 표면에 동시에 남기면 농도가 두 배가 되므로, layout-draw 영수증 뒤에 overlay만 제거한다.
    if (wasStampDirect) {
      const renderer = liveStampOverlayRendererRef.current;
      if (preserveInk && finalStampStroke) {
        renderer.end();
        // Stamp dabs are translucent. The overlay must stay until the draft FIFO has a
        // layout-draw receipt, then leave in the same task so the two copies never composite.
        flushSync(() => {
          draftPreviewStoreRef.current.settle(finalStampStroke);
        });
        if (renderer.settledStrokeCount > 0) renderer.releaseSettledPrefix(1);
        else renderer.resetActive();
      } else {
        renderer.resetActive();
      }
    }
    if (wasDynamicBrushDirect) {
      const renderer = liveDynamicBrushOverlayRendererRef.current;
      if (preserveInk && finalDynamicBrushStroke) {
        // Pointer-up sealed the selected renderer before any canonical queue/commit. Preserve only
        // that settled receipt; an active/non-settled operation cannot be promoted here.
        if (renderer.isActive || !renderer.hasSettledStrokes) renderer.resetActive();
      } else {
        renderer.resetActive();
      }
    }
    if (wasRetainedMediaDirect) {
      const renderer = liveRetainedMediaOverlayRendererRef.current;
      if (preserveInk && finalRetainedMediaStroke) {
        // Overlay keeps the exact selected-provider pixels until the committed main-layer receipt.
        if (renderer.isActive || !renderer.hasSettledStrokes) renderer.resetActive();
      } else {
        renderer.resetActive();
      }
    }
    if (wasWetInkDirect) {
      const renderer = liveWetInkOverlayRendererRef.current;
      if (preserveInk && finalWetInkStroke) {
        if (!renderer.isActive && renderer.hasSettledStrokes) {
          // `settle` is reachable only after the selected wet renderer accepted pointer-up before
          // canonical queue/commit. Unavailable/rejected operations retain source until explicit
          // cancellation and never publish a hidden retained-renderer substitute here.
          flushSync(() => {
            draftPreviewStoreRef.current.settle(finalWetInkStroke);
          });
          renderer.releaseSettledPrefix(1);
        } else {
          renderer.resetActive();
        }
      } else {
        renderer.resetActive();
      }
    }
    if (gpuLiveInkPinnedRef.current) {
      gpuLiveInkPinnedRef.current = false;
      if (!preserveInk) {
        // Discard only the active selected-provider operation. Older post-pointerup data remains in
        // its original GPU/document queues; cancellation cannot migrate it to another renderer.
        if (gpuLingerRafRef.current) globalThis.cancelAnimationFrame(gpuLingerRafRef.current);
        gpuLingerRafRef.current = 0;
        markActiveLiveStrokeBackendCancelled();
        webGpuCanvasHandleRef.current?.setPinnedPresentationVisible(false);
      }
      // preserveInk: 파인 표면은 main-layer draw 영수증이 정리한다.
    }
    if (wasDirect && !preserveInk) {
      // 상시 마운트된 다이렉트 초안 레이어의 마지막 프레임 픽셀을 비운다(visualRef 가 null 이라
      // sceneFunc 은 아무것도 그리지 않는다). 이전에는 노드 언마운트(렌더)가 담당하던 정리.
      liveDraftLayerRef.current?.batchDraw();
      // 메인 레이어 전체 재래스터는 지우개 프리뷰 정리에만 필요하다 — 펜 계열까지 매번 돌리면
      // 문서가 커질수록 펜업마다 커밋 획 전부(스탬프 dab·수채 계획 포함)를 다시 그리게 된다.
    } else if (
      wasDirect
      && preserveInk
      && !wasEraser
      && liveInkOverlayRendererRef.current.hasSettledStrokes
    ) {
      // Overlay owns the fail-visible settled copy. Clear any leftover Konva direct-layer pixels so
      // they cannot composite for a frame when handoff releases the overlay.
      liveDraftLayerRef.current?.batchDraw();
    }
    if (wasEraser) {
      if (preserveInk && finalEraserStroke) {
        liveDraftVisualRef.current = finalEraserStroke;
        liveDraftDirectRef.current = true;
      } else {
        liveDraftVisualRef.current = null;
        liveDraftDirectRef.current = false;
      }
      liveDraftLayerRef.current?.batchDraw();
      mainLayerRef.current?.batchDraw();
    }
    // 비다이렉트 활성 초안 정리 — settled(커밋 대기 잉크)는 flush 의 표면 정리가 담당한다.
    draftPreviewStoreRef.current.setActive(null);
    setLiveDraftShapeKind(null);
  };
  /** 종료 영수증을 받은 단일 GPU 획은 유휴 틈에 먼저 확정한다. 나머지 배치는 이 타이머가 처리한다. */
  const DEFERRED_STROKE_COMMIT_IDLE_MS = 2_000;
  const DEFERRED_STROKE_COMMIT_RETRY_MS = 500;
  const DEFERRED_STROKE_COMMIT_MAX_RETRIES = 4;
  type PendingStrokeCommitBatch = {
    pageId: string;
    strokes: DrawEl[];
    retryCount: number;
  };
  function abortDeferredStrokePostprocess(strokeIds: readonly string[]): void {
    for (const strokeId of strokeIds) {
      const controller = deferredStrokePostprocessControllersRef.current.get(strokeId);
      if (!controller) continue;
      deferredStrokePostprocessControllersRef.current.delete(strokeId);
      controller.abort();
    }
  }
  function queueDeferredStrokePostprocess(finished: DrawEl, strength: number, preserveCornersForStroke: boolean): void {
    runStudioQueueDeferredStrokePostprocess({
      finished, strength, preserveCornersForStroke, activePageId: activePage.id,
      controllersRef: deferredStrokePostprocessControllersRef, clientRef: deferredStrokePostprocessClientRef,
      pendingStrokeCommitsRef,
    });
  }
  function takePendingStrokeCommits(): PendingStrokeCommitBatch | null {
    const batch = pendingStrokeCommitsRef.current;
    if (!batch) return null;
    // All callers, including immediate-stroke merge and undo/scope transitions, share this final
    // guard. An unreceipted selected WebGPU operation cannot be extracted into a commit payload.
    if (pendingBatchAwaitsSelectedGpuFinalReceipt(batch)) return null;
    pendingStrokeCommitsRef.current = null;
    syncPendingStrokeSignal();
    if (batch.timer) globalThis.clearTimeout(batch.timer);
    abortDeferredStrokePostprocess(batch.strokes.map((stroke) => stroke.id));
    return {
      pageId: batch.pageId,
      strokes: batch.strokes,
      retryCount: batch.retryCount,
    };
  }
  /** A rejected scene commit must keep both its vector payload and settled pixels recoverable. */
  function restorePendingStrokeCommits(batch: PendingStrokeCommitBatch): void {
    restoreStudioRetainedStrokeCommitBatch(pendingStrokeCommitsRef, batch, {
      flush: () => flushPendingStrokeCommitsRef.current(),
      retryDelayMs: DEFERRED_STROKE_COMMIT_RETRY_MS,
      maxRetries: DEFERRED_STROKE_COMMIT_MAX_RETRIES,
    });
    syncPendingStrokeSignal();
  }

  /**
   * 커밋 성공은 React 상태 예약일 뿐 실제 픽셀 영수증이 아니다. 현재 표면에서 아직 다른
   * handoff가 예약하지 않은 FIFO 접두부만 예약한다. 정확한 Skia 가시 영수증이 있으면 그
   * 표면으로 원자 인계하고, 미지원/실패 시에만 동기 mainLayer.draw() 영수증으로 복귀한다.
   */
  function queueCommittedStrokeSurfaceHandoff(pageId: string, strokeIds: readonly string[]) {
    const pending = committedInkSurfaceHandoffsRef.current;
    const next = appendStudioCommittedInkHandoff(pending, {
      pageId,
      strokeIds,
      overlaySettledCount:
        liveInkOverlayRendererRef.current.settledStrokeCount
        + liveRetainedMediaOverlayRendererRef.current.settledStrokeCount
        + liveDynamicBrushOverlayRendererRef.current.settledStrokeCount,
      draftSettledCount: draftPreviewStoreRef.current.settledCount,
      gpuSettledCount: pendingGpuStrokesRef.current.length,
      queuedRevision: studioRevisionProjectGenerationRef.current,
    });
    if (next === pending) return;
    committedInkSurfaceHandoffsRef.current = [...next];
    // The ref-only append can happen after React's last layout effect in the commit batch.
    scheduleCommittedInkSurfaceHandoffRetry();
  }
  function prepareStrokeCommitPage(): boolean {
    return prepareStudioPendingStrokeCommitPage(
      pendingStrokeCommitsRef, activePage.id, strokeAdmissionCommitFlushRef,
      () => flushPendingStrokeCommitsRef.current(),
    );
  }
  function queueDeferredStrokeCommit(finished: DrawEl): boolean {
    if (!prepareStrokeCommitPage()) return false;
    const batch =
      pendingStrokeCommitsRef.current
      ?? { pageId: activePage.id, strokes: [] as DrawEl[], timer: null, retryCount: 0 };
    pendingStrokeCommitsRef.current = batch;
    batch.strokes.push(finished);
    syncPendingStrokeSignal();
    // Pointer-down admission and cancelled/rejected gestures must leave Redo intact. This
    // completed, accepted stroke is the first point that actually starts a new edit branch.
    invalidatePendingRetainedRedo();
    batch.retryCount = 0;
    if (batch.timer) globalThis.clearTimeout(batch.timer);
    batch.timer = globalThis.setTimeout(function flushDeferredStrokeCommitWhenIdle() {
      const current = pendingStrokeCommitsRef.current;
      if (!current) return;
      if (drawingRef.current) {
        current.timer = globalThis.setTimeout(
          flushDeferredStrokeCommitWhenIdle,
          DEFERRED_STROKE_COMMIT_IDLE_MS,
        );
        return;
      }
      flushPendingStrokeCommitsRef.current();
    }, DEFERRED_STROKE_COMMIT_IDLE_MS);
    // This stroke is authoritative on the live surface but intentionally remains outside React
    // history until the idle flush. Arm the close guard in the same discrete input event, then begin the
    // durable SQLite/OPFS snapshot at the microtask checkpoint before a browser navigation task
    // can tear down this document and its Dedicated Worker.
    setUnloadGuardArmed(true);
    // 획·저장 권위는 위의 ref에 이미 반영됐다. 메뉴 갱신만 중단 가능한 우선순위로 예약한다.
    startTransition(() => {
      setHasPendingOverlayCommit(true);
      setHasUndonePendingOverlay(false);
    });
    globalThis.queueMicrotask(() => {
      const pending = pendingStrokeCommitsRef.current;
      if (!pending || !pending.strokes.some((stroke) => stroke.id === finished.id)) return;
      if (
        selectedGpuStrokeRequiresFinalReceipt(finished.id)
        && !hasExactSelectedGpuFinalReceipt(finished.id)
      ) return;
      persistPendingStrokeEmergencyAutosaveRef.current("pointerup");
    });
    return true;
  }
  function invalidatePendingRetainedRedo(): void {
    pendingStrokeRealtimeHistory.truncate(pagesHiRef.current);
    if (discardStudioRetainedStrokeRedo(
      pendingUndoneStrokeCommitsRef,
      (ids) => liveRetainedMediaOverlayRendererRef.current.discardHiddenSettledStrokes(ids),
    )) startTransition(() => setHasUndonePendingOverlay(false));
  }
  const scheduleMarqueeRect = (next: { x: number; y: number; w: number; h: number } | null) =>
    runStudioScheduleMarqueeRect({
      next, pendingRef: pendingMarqueeRectRef, rafRef: marqueeRafRef, rectNodeRef: marqueeRectNodeRef, setMarqueeActive,
    });
  const clearMarqueePreview = () => runStudioClearMarqueePreview({
    pendingMarqueeRectRef, marqueeRafRef, setMarqueeActive, marqueeRectNodeRef,
  });
  useLayoutEffect(() => {
    const mapperCacheLease = acquireStudioStagePointerFrameMapperCache(
      stagePointerFrameMapperCacheRef,
      {
        requestFrame: (callback) => globalThis.requestAnimationFrame(callback),
        cancelFrame: (handle) => globalThis.cancelAnimationFrame(handle),
      }
    );
    return () => {
      if (draftRafRef.current !== null) globalThis.cancelAnimationFrame(draftRafRef.current);
      const pendingMarqueeRaf = marqueeRafRef;
      if (pendingMarqueeRaf.current !== null) globalThis.cancelAnimationFrame(pendingMarqueeRaf.current);
      runStudioDrawingUnmountLifecycle({
        promoteActiveStroke: () => recoverActiveStrokeOnUnmountRef.current(),
        persistRecovery: () => {
          persistPendingStrokeEmergencyAutosaveRef.current("route-change");
        },
        cleanupDrawing: () => drawingUnmountCleanupRef.current(),
        disposePointerTransport: () => {
          mapperCacheLease.release();
          requireStudioDrawingPointerTransport(drawingPointerTransportRef).dispose();
        },
        clearPendingCommit: () => {
          const pendingBatch = pendingStrokeCommitsRef.current;
          if (pendingBatch?.timer) globalThis.clearTimeout(pendingBatch.timer);
          pendingStrokeCommitsRef.current = null;
          if (brushCursorDrawRafRef.current !== null) {
            globalThis.cancelAnimationFrame(brushCursorDrawRafRef.current);
            brushCursorDrawRafRef.current = null;
          }
        },
      });
    };
  }, []);
  useEffect(() => {
    const handlePageHide = () => {
      persistPendingStrokeEmergencyAutosaveRef.current("pagehide");
    };
    const handleVisibilityChange = () => {
      if (globalThis.document.visibilityState === "hidden") {
        persistPendingStrokeEmergencyAutosaveRef.current("visibility-hidden");
      }
    };
    globalThis.addEventListener("pagehide", handlePageHide);
    globalThis.document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      globalThis.removeEventListener("pagehide", handlePageHide);
      globalThis.document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);
  // 탭 종료 경고 — 미저장 편집이 남아 있을 때만 묻는다.
  //
  // 포인터업은 SQLite/OPFS 복구 스냅샷을 즉시 시작하지만, 완료 전에 탭이 닫히면 다른
  // 기기에서 방금 그린 획을 열 수 없다. 그 짧은 구간에만 브라우저의 이탈 확인을 사용한다.
  //
  // 리스너는 **미저장 편집이 처음 생긴 뒤에만** 붙인다. 열어만 보고 나가는 문서에서
  // beforeunload 를 등록해 bfcache 를 잃지 않기 위해서다. 한 번 붙은 뒤에도 판정은 매번
  // 새로 하므로, 저장이 끝난 문서는 아무것도 묻지 않고 조용히 닫힌다.
  const studioUnsavedWorkRef = useStudioStableHandlers<{
    hasUnsavedStudioWorkNow: () => boolean;
  }>({
    hasUnsavedStudioWorkNow: () =>
      (pendingStrokeAdmissionRef.current?.size ?? 0) > 0
      || hasUnpersistedStudioPendingStrokeCheckpoints()
      || hasStudioUnloadPromptWork({
        toolOperationMemoryDirty: toolOperationMemoryPersistenceDirty,
        hydrated: workHydrated,
        editGeneration: studioRevisionProjectGenerationRef.current,
        durableGeneration: studioLifecycleDurableGenerationRef.current,
        pendingStrokeFingerprint: studioPendingStrokeFingerprint(
          pendingStrokeCommitsRef.current
        ),
        durablePendingStrokeFingerprint:
          studioLifecycleDurablePendingFingerprintRef.current,
      }),
  });
  const setUnloadGuardArmed = useStudioUnloadGuard({
    target: globalThis, hasUnsavedWork: studioUnsavedWorkRef.hasUnsavedStudioWorkNow,
  });
  useStudioEditorUpdateSafety(`studio-editor:${autosaveKey}`, () => documentSaveInFlightRef.current, studioUnsavedWorkRef.hasUnsavedStudioWorkNow, collaborationOperationSyncPending, pendingExternalWorkspaceSync !== null);
  // ── 픽셀 선택 도구(포토샵식 마퀴/올가미) — studio-selection-tools 통합 상태 ──
  // 선택 영역·도구는 "이미지 요소 1개"에 귀속된다(요소가 바뀌면 아래 effect 가 해제).
  const [advancedFillActive, setAdvancedFillActive] = useState(false);
  const [advancedFillBusy, setAdvancedFillBusy] = useState(false);
  const [advancedFillSettings, setAdvancedFillSettingsState] =
    useState<StudioAdvancedFillSettings>(() => ({
      ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS,
    }));
  const advancedFillSettingsRef = useRef(advancedFillSettings);
  const advancedFillUserRevisionRef = useRef(0);
  advancedFillSettingsRef.current = advancedFillSettings;
  const [advancedFillPreview, setAdvancedFillPreview] = useState<StudioAdvancedFillPreview | null>(null);
  // `disarmAllPixelTools` 는 도구 전환 이벤트 중간에 불려 렌더 시점 state 가 낡아 있을 수 있다.
  // "미적용 미리보기가 있는가"는 그 함수가 미리보기를 버릴지 말지를 가르는 판단이라 최신값이어야 한다.
  const advancedFillPreviewRef = useRef(advancedFillPreview);
  advancedFillPreviewRef.current = advancedFillPreview;
  const [advancedFillVirtualTarget, setAdvancedFillVirtualTarget] =
    useState<StudioAdvancedFillVirtualTarget | null>(null);
  const [advancedFillStatus, setAdvancedFillStatus] = useState<string | null>(null);
  const advancedFillRunIdRef = useRef(0);
  const advancedFillAbortRef = useRef<AbortController | null>(null);
  const advancedFillApplyingRef = useRef(false);
  const advancedFillTapGestureRef = useRef<StudioAdvancedFillTapGesture | null>(null);
  const advancedFillColorDropRef = useRef<ColorDropSession | null>(null);
  const [advancedFillColorDropView, setAdvancedFillColorDropView] =
    useState<ColorDropGestureView | null>(null);
  // ColorDrop 드래그 실시간 미리보기 — 실행 중 여부, 마지막으로 미리본 허용 오차,
  // 실행 중 밀려 들어온 최신 요청(1건만 유지해 워커 왕복이 쌓이지 않게 한다).
  const advancedFillColorDropPreviewBusyRef = useRef(false);
  const advancedFillColorDropPreviewToleranceRef = useRef<number | null>(null);
  const advancedFillColorDropPreviewPendingRef = useRef<{
    payload: { position: { x: number; y: number }; frame: SelectionFrame };
    tolerance: number;
  } | null>(null);
  const advancedFillLassoDragRef = useRef<StudioLassoFillDragSession | null>(null);
  const advancedFillTapPayloadRef = useRef<{
    position: { x: number; y: number };
    frame: SelectionFrame;
  } | null>(null);
  const advancedFillAutoArmTargetRef = useRef<{
    targetId: string;
    status: string;
    virtualTarget?: StudioAdvancedFillVirtualTarget;
  } | null>(null);
  const advancedFillTouchPanRef = useRef<{
    pointerId: number;
    last: { x: number; y: number };
  } | null>(null);
  const advancedFillColorRef = useRef(color);
  const advancedFillVirtualReferenceRef = useRef<{
    fingerprint: string;
    dataUrl: string;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const revisionAtStart = advancedFillUserRevisionRef.current;
    void acquireProductStudioUiPreferencesRepository()
      .then(async (repository) => {
        const loaded = await repository.loadAdvancedFillSettings();
        if (cancelled) return;
        if (advancedFillUserRevisionRef.current === revisionAtStart) {
          advancedFillSettingsRef.current = loaded;
          setAdvancedFillSettingsState(loaded);
          return;
        }
        await repository.saveAdvancedFillSettings(advancedFillSettingsRef.current);
      })
      .catch(() => {
        if (!cancelled) setAppSettingsPersistenceState("session-only");
      });
    return () => {
      cancelled = true;
    };
  }, [setAppSettingsPersistenceState]);
  // 고급 채우기 무효화/정리 effect — studio-page-advanced-fill 훅으로 추출.
  // 상태·setter·ref 는 위에서 페이지가 소유하고(핫패스 제스처 소유권 검사와 명령 경로가 안정
  // 참조를 요구한다), 훅은 그 안정 참조로 동일한 effect 계약만 수행한다.
  useStudioAdvancedFill({
    activePageId: activePage.id,
    selectedId,
    tool,
    color,
    advancedFillActive,
    setAdvancedFillActive,
    advancedFillBusy,
    setAdvancedFillBusy,
    advancedFillPreview,
    setAdvancedFillPreview,
    setAdvancedFillVirtualTarget,
    setAdvancedFillStatus,
    advancedFillRunIdRef,
    advancedFillAbortRef,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillColorDropRef,
    advancedFillAutoArmTargetRef,
    advancedFillTouchPanRef,
    advancedFillColorRef,
    advancedFillVirtualReferenceRef,
  });
  const [pixelSel, setPixelSel] = useState<PixelSelection | null>(null);
  const pixelSelRef = useRef<PixelSelection | null>(null);
  pixelSelRef.current = pixelSel;
  const [pixelSelectionHistory, setPixelSelectionHistory] = useState(() =>
    createPixelSelectionHistory(null)
  );
  const pixelSelectionHistoryRef = useRef(pixelSelectionHistory);
  pixelSelectionHistoryRef.current = pixelSelectionHistory;
  const pixelSelectionDocumentHistoryOwnsLatestEditRef = useRef(false);
  const [pixelTool, setPixelTool] = useState<SelectionToolKind | "wand" | "quick-select" | null>(null);
  /** 원형 선택 — ellipse 도구를 정원으로 강제. */
  const [pixelForceCircle, setPixelForceCircle] = useState(false);
  /** 리퀴파이 푸시 브러시. */
  const [liquifyActive, setLiquifyActive] = useState(false);
  const [liquifyRadius, setLiquifyRadius] = useState(40);
  const [liquifyStrength, setLiquifyStrength] = useState(50);
  const [liquifyMode, setLiquifyMode] = useState<StudioLiquifyMode>("push");
  const [liquifyBusy, setLiquifyBusy] = useState(false);
  const liquifyAbortRef = useRef<AbortController | null>(null);
  const liquifySessionStore = useStudioLiquifySessionStore();
  const liquifyDragRef = useRef<StudioLiquifyPointerSession | null>(null);
  /** Live warp overlay (Konva.Image); updated outside React during drag. */
  const liquifyPreviewImageRef = useRef<Konva.Image>(null);
  const liquifyPreviewBusyRef = useRef(false);
  const liquifyPreviewPendingRef = useRef(false);
  const liquifyPreviewTokenRef = useRef(0);
  const liquifyPreviewSourceRef = useRef<StudioLiquifyPreviewSource | null>(null);
  const liquifyCaptureTargetRef = useRef<Element | null>(null);
  const liquifyHandledNativeEndEventsRef = useRef(new WeakSet<Event>());
  const liquifyPointerGlobalEndRef = useRef<(event: PointerEvent, cancelled: boolean) => boolean>(
    () => false
  );
  const releaseLiquifyPointerCapture = useCallback((session = liquifyDragRef.current) => {
    const target = liquifyCaptureTargetRef.current;
    liquifyCaptureTargetRef.current = null;
    if (!session || !target) return;
    try {
      if (target.hasPointerCapture(session.pointerId)) target.releasePointerCapture(session.pointerId);
    } catch {
      // Capture may already have been released by the browser after an outside pointerup.
    }
  }, []);
  const cancelLiquifyPointerSession = useCallback(() => {
    const session = liquifyDragRef.current;
    liquifyDragRef.current = null;
    releaseLiquifyPointerCapture(session);
    liquifyPreviewTokenRef.current += 1;
    liquifyPreviewPendingRef.current = false;
    const preview = liquifyPreviewImageRef.current;
    if (preview) {
      preview.visible(false);
      preview.image(undefined);
      preview.getLayer()?.batchDraw();
    }
  }, [releaseLiquifyPointerCapture]);
  useEffect(() => runStudioLiquifyGlobalEndEffect({
    liquifyPointerGlobalEndRef, liquifyHandledNativeEndEventsRef, cancelLiquifyPointerSession,
  }), [cancelLiquifyPointerSession]);
  const [pixelCombine, setPixelCombine] =
    useState<SelectionOperationMode>("replace");
  const [otherPixelBusy, setPixelBusy] = useState(false);
  const gapPen = useStudioGapRepairPen({ selectedId, currentPageId, masterEditMode, selectedIdRef, activeElementsRef, captureStudioMutationTicket,
    canApplyStudioMutation, isLatestLayerContentMutationLocked, patchEl, pixelSelectionDocumentHistoryOwnsLatestEditRef, setError, announceDrawingShortcut });
  const pixelBusy = otherPixelBusy || gapPen.busy;
  // 브러시 선택 반경(캔버스 표시 px) — 드래그 시작 시 요소 폭으로 나눠 정규화 반경으로 넘긴다.
  const [pixelBrushRadius, setPixelBrushRadius] = useState(SELECTION_BRUSH_RADIUS_DEFAULT);
  const [wandTolerance, setWandTolerance] = useState(MAGIC_WAND_TOLERANCE_DEFAULT);
  const pixelWandRunIdRef = useRef(0);
  const pixelWandActiveRunIdRef = useRef<number | null>(null);
  // 빠른 선택 브러시 — 허용 오차는 슬라이더 단위(0..60)로 보관하고 스캔 시 정규화해 넘긴다.
  const [quickSelectTolerance, setQuickSelectTolerance] = useState(QUICK_SELECTION_TOLERANCE_DEFAULT);
  const quickSelectRunIdRef = useRef(0);
  const quickSelectActiveRunIdRef = useRef<number | null>(null);
  type QuickSelectStrokeSession = {
    elId: string;
    frame: SelectionFrame;
    points: SelPoint[];
    radiusNorm: number;
    target: ImageEl & El;
    base: PixelSelection | null;
    combine: SelectionOperationMode;
    mutationTicket: StudioEditorMutationTicket;
    scanInFlight: boolean;
    scanQueued: boolean;
    finished: boolean;
  };
  const quickSelectDragRef = useRef<QuickSelectStrokeSession | null>(null);
  // 색상 범위 선택(포토샵 Select > Color Range) — 샘플은 다중, pick 무장 상태만 disarm 대상.
  const [colorRangePickActive, setColorRangePickActive] = useState(false);
  const [colorRangeSamples, setColorRangeSamples] = useState<ColorRangeSample[]>([]);
  const [colorRangeFuzziness, setColorRangeFuzziness] = useState(COLOR_RANGE_FUZZINESS_DEFAULT);
  const [colorRangePreviewEnabled, setColorRangePreviewEnabled] = useState(false);
  const colorRangeRunIdRef = useRef(0);
  const colorRangeActiveRunIdRef = useRef<number | null>(null);
  const colorRangeAbortRef = useRef<AbortController | null>(null);
  const [smudgeActive, setSmudgeActive] = useState(false);
  const [smudgeRadius, setSmudgeRadius] = useState(SMUDGE_RADIUS_DEFAULT);
  const [smudgeStrength, setSmudgeStrength] = useState(SMUDGE_STRENGTH_DEFAULT); // %
  const [smudgeBusy, setSmudgeBusy] = useState(false);
  const smudgeAbortRef = useRef<AbortController | null>(null);
  const smudgeDragRef = useRef<{
    elId: string;
    frame: SelectionFrame;
    points: SelPoint[];
    radiusNorm: number;
  } | null>(null);
  const smudgeCursorRef = useRef<Konva.Circle>(null);
  /** Shared live stroke trail for smudge / dodge-burn / wet-mix (ref-mutated, no React re-render). */
  const paintRetouchStrokeLineRef = useRef<Konva.Line>(null);
  const paintRetouchStrokeRafRef = useRef<number | null>(null);
  const pendingPaintRetouchStrokePreviewRef = useRef<{
    frame: SelectionFrame;
    radiusNorm: number;
    points: SelPoint[];
  } | null>(null);
  const schedulePaintRetouchStrokePreview = (session: { frame: SelectionFrame; radiusNorm: number; points: SelPoint[] }) =>
    runStudioSchedulePaintRetouchStrokePreview({
      session, pendingRef: pendingPaintRetouchStrokePreviewRef, rafRef: paintRetouchStrokeRafRef, lineRef: paintRetouchStrokeLineRef,
    });
  const clearPaintRetouchStrokePreview = () => runStudioClearPaintRetouchStrokePreview({
    pendingPaintRetouchStrokePreviewRef, paintRetouchStrokeRafRef, paintRetouchStrokeLineRef,
  });
  // 닷지/번/스펀지 브러시 — 스머지와 동일한 armed 픽셀 툴 패턴(설정값은 disarm 후에도 유지).
  const [dodgeBurnActive, setDodgeBurnActive] = useState(false);
  const [dodgeBurnMode, setDodgeBurnMode] = useState<DodgeBurnMode>("dodge");
  const [dodgeBurnRange, setDodgeBurnRange] = useState<DodgeBurnRange>("midtones");
  const [dodgeBurnSponge, setDodgeBurnSponge] = useState<DodgeBurnSpongeMode>("saturate");
  const [dodgeBurnRadius, setDodgeBurnRadius] = useState(DODGE_BURN_RADIUS_DEFAULT);
  const [dodgeBurnHardness, setDodgeBurnHardness] = useState(DODGE_BURN_HARDNESS_DEFAULT);
  const [dodgeBurnExposure, setDodgeBurnExposure] = useState(DODGE_BURN_EXPOSURE_DEFAULT); // %
  const [dodgeBurnBusy, setDodgeBurnBusy] = useState(false);
  const dodgeBurnAbortRef = useRef<AbortController | null>(null);
  const dodgeBurnDragRef = useRef<{
    elId: string;
    frame: SelectionFrame;
    points: SelPoint[];
    radiusNorm: number;
  } | null>(null);
  // 혼색 브러시(CSP 색혼합) — 바닥색을 묻혀가며 안료를 얹는 armed 픽셀 툴(설정값은 disarm 후 유지).
  const [wetMixActive, setWetMixActive] = useState(false);
  const [wetMixRadius, setWetMixRadius] = useState(WET_MIX_RADIUS_DEFAULT);
  const [wetMixStrength, setWetMixStrength] = useState(WET_MIX_STRENGTH_DEFAULT); // %
  const [wetMixWetness, setWetMixWetness] = useState(WET_MIX_WETNESS_DEFAULT); // %
  const [wetMixPickup, setWetMixPickup] = useState(WET_MIX_PICKUP_DEFAULT); // %
  const [wetMixHardness, setWetMixHardness] = useState(WET_MIX_HARDNESS_DEFAULT); // 0..1
  const [wetMixBusy, setWetMixBusy] = useState(false);
  const wetMixAbortRef = useRef<AbortController | null>(null);
  const wetMixDragRef = useRef<{
    elId: string;
    frame: SelectionFrame;
    points: SelPoint[];
    radiusNorm: number;
  } | null>(null);
  useEffect(() => () => {
    smudgeAbortRef.current?.abort();
    smudgeAbortRef.current = null;
    dodgeBurnAbortRef.current?.abort();
    dodgeBurnAbortRef.current = null;
    wetMixAbortRef.current?.abort();
    wetMixAbortRef.current = null;
    liquifyAbortRef.current?.abort();
    liquifyAbortRef.current = null;
  }, []);
  // 진행 중 드래그 — ref 가 원본(포인터 이벤트마다 갱신), 미리보기 상태는 RAF 로 합쳐 반영(마퀴와
  // 동일 패턴). frame 은 드래그 시작 시점 스냅샷 — 제스처 중 좌표 변환이 흔들리지 않는다.
  const pixelDragRef = useRef<StudioPixelDragSession | null>(null);
  // arm-anytime(2026-07-24) — 대상 이미지 없이 무장된 픽셀 선택 도구의 첫 제스처가 방금 자동
  // 획득한 이미지 id. 요소 전환 effect 가 이 값을 보고, 같은 포인터 제스처로 연 드래그/다각형
  // 초안/완드 스캔을 취소하지 않는다(advanced fill 의 auto-arm ref 재무장과 동일한 패턴).
  const pixelSelectionAutoTargetRef = useRef<string | null>(null);
  // 자석 올가미(2026-07-24) — 옵션 토글 + 대상 이미지의 다운스케일 휘도장(비동기 로드, ref 소유).
  const [pixelMagneticLasso, setPixelMagneticLasso] = useState(false);
  const pixelMagneticFieldStateRef = useRef<StudioMagneticLassoFieldState>({
    status: "disabled",
  });
  const pixelMagneticFieldRunIdRef = useRef(0);
  const pixelSelectionCaptureTargetRef = useRef<Element | null>(null);
  const pixelSelectionHandledNativeEndEventsRef = useRef(new WeakSet<Event>());
  const pixelSelectionPointerGlobalEndRef = useRef<
    (event: PointerEvent, cancelled: boolean) => boolean
  >(() => false);
  const pixelDragRafRef = useRef<number | null>(null);
  const pendingPixelDragRef = useRef<SelectionDragState | null>(null);
  const [pixelDragPreview, setPixelDragPreview] = useState<SelectionDragState | null>(null);
  // 다각형 올가미(클릭 꼭짓점) — 드래그 세션과 분리. ref 로 포인터 핸들러가 최신 세션을 읽고,
  // state 로 패널 상태 문구·오버레이를 갱신한다.
  const polyLassoSessionRef = useRef<PolyLassoSession | null>(null);
  const polyLassoOperationRef = useRef<SelectionOperationMode>("replace");
  const [polyLassoSession, setPolyLassoSession] = useState<PolyLassoSession | null>(null);
  const [polyLassoHover, setPolyLassoHover] = useState<SelPoint | null>(null);
  const clearPolyLassoDraft = () => runStudioClearPolyLassoDraft({
    polyLassoSessionRef, polyLassoOperationRef, setPolyLassoSession, setPolyLassoHover,
  });
  type PixelSelectionStateUpdate = StudioPixelSelectionStateUpdate;
  const selectedImageElementId = selectedId && activePage.elements.some(
    (element) => element.id === selectedId && element.type === "image"
  )
    ? selectedId
    : null;
  const activePixelSelectionElementId = () =>
    pixelSelectionAutoTargetRef.current ?? selectedImageElementId;
  const publishPixelSelectionHistory = (
    history: typeof pixelSelectionHistory,
    selection: PixelSelection | null
  ) => runStudioPublishPixelSelectionHistory({
    history, selection, pixelSelectionDocumentHistoryOwnsLatestEditRef,
    pixelSelectionHistoryRef, pixelSelRef, setPixelSelectionHistory, setPixelSel,
  });
  const commitPixelSelectionState = (
    update: PixelSelectionStateUpdate,
    operation: PixelSelectionHistoryOperation,
    coalesceKey?: string,
  ): boolean => runStudioCommitPixelSelectionState({
    update, operation, coalesceKey, ownerElementId: activePixelSelectionElementId(),
    historyRef: pixelSelectionHistoryRef, selectionRef: pixelSelRef, publishHistory: publishPixelSelectionHistory,
  });
  const resetPixelSelectionHistoryState = (
    ownerElementId: string | null,
    selection: PixelSelection | null
  ) => {
    publishPixelSelectionHistory(
      createPixelSelectionHistory(ownerElementId, selection, pixelSelectionHistoryRef.current.limits),
      selection
    );
  };
  const applyPixelSelectionHistoryCommand = (command: "undo" | "redo"): boolean =>
    runStudioApplyPixelSelectionHistoryCommand({
      command, ownerElementId: activePixelSelectionElementId(), pixelSelectionHistoryRef,
      publishPixelSelectionHistory, announceDrawingShortcut,
    });
  const schedulePixelDragPreview = (next: SelectionDragState | null) =>
    runStudioSchedulePixelDragPreview({ next, pendingPixelDragRef, pixelDragRafRef, setPixelDragPreview });
  const clearPixelDragPreview = () =>
    runStudioClearPixelDragPreview({ pendingPixelDragRef, pixelDragRafRef, setPixelDragPreview });
  const releasePixelSelectionPointerCapture = useCallback(
    (session = pixelDragRef.current) =>
      runStudioReleasePixelSelectionPointerCapture({ session, pixelSelectionCaptureTargetRef }),
    []
  );
  const releasePendingPixelSelectionRasterGesture = useCallback(
    (pending = pendingPixelSelectionRasterGestureRef.current) => runStudioReleasePendingPixelGestureCapture(pending),
    [],
  );
  const clearPendingPixelSelectionRasterGesture = useCallback((options?: {
    releaseCapture?: boolean;
  }) => {
    const pending = pendingPixelSelectionRasterGestureRef.current;
    pendingPixelSelectionRasterGestureRef.current = null;
    if (options?.releaseCapture !== false) {
      releasePendingPixelSelectionRasterGesture(pending);
    }
  }, [releasePendingPixelSelectionRasterGesture]);
  function releasePendingRasterRetouchGestureCapture(
    gesture = pendingRasterRetouchGestureRef.current,
  ): void {
    runStudioReleasePendingRetouchGestureCapture(gesture, pendingRasterRetouchCaptureTargetRef);
  }
  function clearPendingRasterRetouchGesture(): void {
    runStudioClearPendingRasterRetouchGesture({
      pendingRasterRetouchGestureRef, pendingRasterRetouchTargetRef,
      releasePendingRasterRetouchGestureCapture,
    });
  }
  function cancelStudioRasterPreparation(): boolean {
    const hadActivePreparation =
      studioFilterPreparationAbortRef.current !== null
      || studioRasterRetouchPreparationRef.current !== null
      || pendingRasterRetouchGestureRef.current !== null
      || pendingRasterRetouchCaptureTargetRef.current !== null
      || pendingRasterRetouchTargetRef.current !== null
      || queuedRasterRetouchReplayRef.current !== null;
    if (!hadActivePreparation) return false;

    // Invalidate authority before aborting: a runtime that resolves in the same task must fail the
    // run-id guards even if it cannot observe AbortSignal until after its current synchronous work.
    studioFilterPreparationRunIdRef.current += 1;
    studioFilterPreparationAbortRef.current?.abort();
    studioFilterPreparationAbortRef.current = null;
    studioRasterRetouchPreparationRef.current = null;
    queuedRasterRetouchReplayRef.current = null;
    clearPendingRasterRetouchGesture();
    setStudioFilterPreparationBusy(false);
    return true;
  }
  function queuePendingRasterRetouchGesture(
    gesture: StudioPendingRasterRetouchGesture,
    target: { frame: SelectionFrame; id: string },
  ): void {
    runStudioQueuePendingRasterRetouchGesture({
      gesture, target, pendingGestureRef: pendingRasterRetouchGestureRef, pendingTargetRef: pendingRasterRetouchTargetRef,
      queuedReplayRef: queuedRasterRetouchReplayRef, releaseCapture: releasePendingRasterRetouchGestureCapture,
      announceDrawingShortcut, requestReplay: requestRasterRetouchReplay,
    });
  }
  function attachPendingRasterRetouchTarget(runId: number, target: { frame: SelectionFrame; id: string }): void {
    runStudioAttachPendingRasterRetouchTarget({
      runId, target, pendingGestureRef: pendingRasterRetouchGestureRef, pendingTargetRef: pendingRasterRetouchTargetRef,
      clearPendingGesture: clearPendingRasterRetouchGesture, queuePendingGesture: queuePendingRasterRetouchGesture,
      announceDrawingShortcut,
    });
  }
  const cancelPixelSelectionPointerSession = useCallback(
    () => runStudioCancelPixelSelectionPointerSession({
      pixelDragRef, releasePixelSelectionPointerCapture, pendingPixelDragRef, pixelDragRafRef, setPixelDragPreview,
    }),
    [releasePixelSelectionPointerCapture],
  );
  useEffect(() => runStudioPixelSelectionGlobalEndEffect({
    pixelSelectionPointerGlobalEndRef, pixelSelectionHandledNativeEndEventsRef,
    pixelDragRef, releasePixelSelectionPointerCapture, pendingPixelDragRef, pixelDragRafRef,
  }), [releasePixelSelectionPointerCapture]);
  // 선택 요소가 바뀌면 픽셀 선택·진행 중 드래그·busy 를 해제한다(선택 영역은 이미지 1개 귀속).
  useEffect(() => {
    runStudioSelectionOwnerResetEffect({
      pixelSelectionAutoTargetRef, selectedImageElementId, cancelLiquifyPointerSession,
      cancelPixelSelectionPointerSession, clearPendingPixelSelectionRasterGesture,
      clearPolyLassoDraft, pixelSelectionDocumentHistoryOwnsLatestEditRef,
      pixelSelectionHistoryRef, pixelSelRef, setPixelSelectionHistory, setPixelSel,
      setPixelBusy, pixelWandRunIdRef, pixelWandActiveRunIdRef, quickSelectRunIdRef,
      quickSelectActiveRunIdRef, quickSelectDragRef, colorRangeRunIdRef,
      colorRangeAbortRef, colorRangeActiveRunIdRef, setColorRangeSamples,
    });
  }, [
    cancelLiquifyPointerSession, cancelPixelSelectionPointerSession,
    clearPendingPixelSelectionRasterGesture, selectedImageElementId,
  ]);
  // ── 이미지 크롭 도구 · 퍼펫 워프 · 패널 손그림 컷 상태 ──
  const {
    cropRect, setCropRect, cropAutoTargetRef, puppetWarpActive, setPuppetWarpActive, puppetWarpPins, setPuppetWarpPins,
    puppetWarpBusy, setPuppetWarpBusy, cropAspect, setCropAspect, cropBusy, setCropBusy, cropDragRef, scheduleCropRect,
    flushCropRect, panelSplitActive, setPanelSplitActive, panelSplitHint, setPanelSplitHint, panelSplitPreview,
    setPanelSplitPreview, panelSplitDragRef, panelSplitLastLineRef, schedulePanelSplitPreview, flushPanelSplitPreview,
  } = useStudioCropPanelSplitTools({
    selectedId,
  });
  // ── 벡터 노드 편집(자유선 점 이동·굵기) & 말풍선 커스텀 모양 ──
  const {
    nodeEditTool, setNodeEditTool, nodeEditDragRef, nodeEditRafRef, pendingNodeEditDraftRef, nodeEditDraft, setNodeEditDraft,
    scheduleNodeEditDraft, nodeSmoothStrength, setNodeSmoothStrength, nodeSmoothStrengthAtDragStartRef, bubbleShapeEditActive,
    setBubbleShapeEditActive, bubbleShapeSelectedPointIndex, setBubbleShapeSelectedPointIndex, bubbleShapeDragRef,
    bubbleShapeRafRef, pendingBubbleShapeDraftRef, bubbleShapeDraft, setBubbleShapeDraft, releaseBubbleShapePointerCapture,
    scheduleBubbleShapeDraft, resetBubbleShapeSession,
  } = useStudioVectorNodeBubbleEdit({
    selectedId,
  });
  // ── 복구/마스크 브러시 통합 상태 (heal/clone · history brush · layer/filter/quick mask) ──
  const {
    healCloneTool, setHealCloneTool, healCloneRadius, setHealCloneRadius, healCloneHardness, setHealCloneHardness,
    healCloneOpacity, setHealCloneOpacity, healCloneAligned, setHealCloneAligned, healCloneSourceAnchor, setHealCloneSourceAnchor,
    healCloneBusy, setHealCloneBusy, healCloneAbortRef, healCloneOffsetRef, clearHealCloneSource, healCloneDragRef,
    healClonePreviewLineRef, healCloneDragPreview, setHealCloneDragPreview, healCloneCursorRef, healCloneSourceCursorRef,
    scheduleHealCloneDragPreview, clearHealCloneDragPreview, historyBrushActive, setHistoryBrushActive, historyBrushRadius,
    setHistoryBrushRadius, historyBrushHardness, setHistoryBrushHardness, historyBrushOpacity, setHistoryBrushOpacity,
    historyBrushSourceIndex, setHistoryBrushSourceIndex, historyBrushSourceSrc, setHistoryBrushSourceSrc, historyBrushBusy,
    setHistoryBrushBusy, historyBrushDragRef, historyBrushDragPreview, scheduleHistoryBrushDragPreview,
    clearHistoryBrushDragPreview, historyBrushCursorRef, layerMaskPaintActive, setLayerMaskPaintActive, layerMaskPaintMode,
    setLayerMaskPaintMode, layerMaskRadius, setLayerMaskRadius, layerMaskHardness, setLayerMaskHardness, layerMaskStrength,
    setLayerMaskStrength, layerMaskBusy, setLayerMaskBusy, layerMaskDragRef, layerMaskDragPreview, scheduleLayerMaskDragPreview,
    clearLayerMaskDragPreview, layerMaskCursorRef, filterMaskPaintActive, setFilterMaskPaintActive, filterMaskPaintMode,
    setFilterMaskPaintMode, filterMaskRadius, setFilterMaskRadius, filterMaskHardness, setFilterMaskHardness, filterMaskStrength,
    setFilterMaskStrength, filterMaskBusy, setFilterMaskBusy, filterMaskDragRef, filterMaskDragPreview,
    scheduleFilterMaskDragPreview, clearFilterMaskDragPreview, filterMaskCursorRef, quickMaskActive, setQuickMaskActive,
    quickMaskBrushMode, setQuickMaskBrushMode, quickMaskRadius, setQuickMaskRadius, quickMaskHardness, setQuickMaskHardness,
    quickMaskOpacity, setQuickMaskOpacity, quickMaskTintColor, setQuickMaskTintColor, quickMaskTintOpacity,
    setQuickMaskTintOpacity, quickMaskSessionRef, quickMaskDragRef, quickMaskDragPreview, scheduleQuickMaskDragPreview,
    clearQuickMaskDragPreview, quickMaskTintCanvas, setQuickMaskTintCanvas,
  } = useStudioRetouchMaskTools({
    selectedId,
    pagesHistoryLength: pagesHistory.length,
  });
  // 색상 휠(롱프레스 팝업 원형 퀵픽) — 10번째 armed 상태. center 는 뷰포트 clientX/clientY
  // 기준(캔버스 정규화 좌표 아님 — StudioColorWheelOverlay 가 fixed 오버레이라서).
  const [colorWheelOpen, setColorWheelOpen] = useState(false);
  const [colorWheelCenter, setColorWheelCenter] = useState<{ x: number; y: number } | null>(null);
  // 롱프레스 판정용 — pointerdown 지점(취소 임계값 비교)과 대기 중인 타이머 id.
  const colorWheelPressRef = useRef<{ x: number; y: number } | null>(null);
  const colorWheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [userGuides, setUserGuides] = useState<{ id: string; type: "v" | "h"; pos: number }[]>([]);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const viewTransformSuppressed = isExporting || saving || timelapseCapturing;
  useLayoutEffect(() => {
    viewTransformSuppressedRef.current = viewTransformSuppressed;
  }, [viewTransformSuppressed]);
  const canvasEditingGestureIsOwned = useCallback(() => isStudioCanvasGestureOwned({
    drawingRef, drawingPointerTransportRef, isPanningRef, groupDragRef, marqueeStartRef,
    advancedFillTapGestureRef, liquifyDragRef, smudgeDragRef, dodgeBurnDragRef, wetMixDragRef,
    pixelDragRef, pendingPixelSelectionRasterGestureRef, cropDragRef, panelSplitDragRef,
    nodeEditDragRef, bubbleShapeDragRef, healCloneDragRef, historyBrushDragRef,
    layerMaskDragRef, quickMaskDragRef,
  }), [
    bubbleShapeDragRef, cropDragRef, healCloneDragRef, historyBrushDragRef,
    layerMaskDragRef, nodeEditDragRef, panelSplitDragRef, quickMaskDragRef,
  ]);
  const canvasPointerGestureIsOwned = useCallback(
    () => canvasEditingGestureIsOwned() || touchViewPanActiveRef.current,
    [canvasEditingGestureIsOwned],
  );
  // 휠 동작 — 설정된 줌/팬/브러시 크기 + Shift+휠 가로 이동 + 기존 ⌘휠 줌.
  useEffect(() => installStudioCanvasWheelInput({
    wrapRef,
    appSettingsRef,
    canvasPointerGestureIsOwned,
    viewTransformSuppressedRef,
    zoomLockedRef,
    stepZoomGestureRef,
    setStrokeWidth,
    currentBrushSnapshotRef,
  }), [appSettingsRef, canvasPointerGestureIsOwned]);

  // 모바일 핀치 줌 — 두 손가락 거리 변화를 zoom에 반영(한 손가락 스크롤=네이티브 패닝은 그대로).
  useEffect(() => installStudioCanvasTouchInput({
    wrapRef,
    appSettingsRef,
    canvasEditingGestureIsOwned,
    canvasPointerGestureIsOwned,
    touchViewPanActiveRef,
    viewTransformSuppressedRef,
    zoomGestureRef,
    zoomRef,
    zoomLockedRef,
    stepZoomGestureRef,
    settleZoomGestureRef,
    updateScrollPosRef,
  }), [appSettingsRef, canvasEditingGestureIsOwned, canvasPointerGestureIsOwned]);

  // Space 키 누름에 따른 화면 팬(Pan) 모드 활성화 리스너
  useEffect(() => installStudioCanvasSpacePanInput({
    editing,
    isSpacePressed,
    setIsSpacePressed,
    setIsPanning,
  }), [isSpacePressed, editing]);
  useEffect(() => {
    if (viewTransformSuppressed) {
      closeViewToolWithFocusRef.current({ preferCanvas: true });
    }
  }, [viewTransformSuppressed]);
  useLayoutEffect(() => {
    runStudioViewRestoreEffect({
      viewTransformSuppressed, captureSuppressedViewRef, wrapRef,
      activePageId: activePage.id, canvasH, canvasW, updateScrollPosRef,
    });
  }, [activePage.id, canvasH, canvasW, viewTransformSuppressed]);
  useLayoutEffect(() => {
    if (studioProjectDocumentSessionScopeRef.current === studioProjectDocumentSessionScopeKey) return;
    studioProjectDocumentSessionScopeRef.current = studioProjectDocumentSessionScopeKey;
    studioProjectDocumentSessionRef.current = null;
  }, [studioProjectDocumentSessionRef, studioProjectDocumentSessionScopeKey, studioProjectDocumentSessionScopeRef]);
  const mutationScopeKey = JSON.stringify([studioAuthUserId, workId]);
  useLayoutEffect(() => {
    runStudioMutationScopeResetEffect({
      previousMutationScopeRef, mutationScopeKey, sharedDocumentSaveAbortRef,
      sharedDocumentRestoreAbortRef, ownerDetailAbortRef, documentRevalidateAbortRef,
      serverRevisionAbortRef, serverRevisionRequestRef, documentSaveInFlightRef,
      setSaving, setIsExporting, setServerRevisionLoading, setFxPanelLoading,
    });
  }, [
    documentRevalidateAbortRef, documentSaveInFlightRef, mutationScopeKey, ownerDetailAbortRef,
    previousMutationScopeRef, serverRevisionAbortRef, sharedDocumentRestoreAbortRef, sharedDocumentSaveAbortRef,
  ]);
  // Export loops switch pages asynchronously. This marker is updated only after React has committed
  // the requested page and capture mode, so a slow phone cannot accidentally snapshot the previous
  // page merely because an arbitrary 120/180ms sleep elapsed.
  const captureCommitRef = useRef({
    pageId: activePage.id,
    historyIndex: pagesHi,
    page: activePage, master,
    exporting: false,
    timelapse: false,
    masterEditMode,
  });
  useEffect(() => {
    captureCommitRef.current = {
      pageId: activePage.id,
      historyIndex: pagesHi,
      page: activePage, master,
      exporting: isExporting,
      timelapse: timelapseCapturing,
      masterEditMode,
    };
  }, [activePage, isExporting, master, masterEditMode, pagesHi, timelapseCapturing]);
  // 스테이지를 문서 전체로 되돌릴 때 필요한 기하. 동반 창(navigator) 캡처처럼 의존성 없는
  // useCallback 안에서 캡처하는 경로가 현재 문서 크기·표시 배율을 읽어야 하므로 ref 로 보관한다.
  const stageDocumentGeometryRef = useRef({
    documentWidth: canvasW,
    documentHeight: canvasH,
    effectiveScale: effScale,
  });
  useEffect(() => {
    stageDocumentGeometryRef.current = {
      documentWidth: canvasW,
      documentHeight: canvasH,
      effectiveScale: effScale,
    };
  }, [canvasH, canvasW, effScale]);
  // 내보내기 옵션(배율·포맷·투명 배경) — 다운로드 버튼 옆 팝오버에서 조정.
  // 배율은 플랫폼 규격(폭 690·800·1440…)에 맞추면 소수가 될 수 있어 number로 둔다.
  const [exportScale, setExportScale] = useState<number>(2);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [exportTransparent, setExportTransparent] = useState(false);
  // 선택한 플랫폼 내보내기 규격(없으면 null = 자유 배율).
  const [exportPresetId, setExportPresetId] = useState<string | null>(null);
  // 내보내기 워터마크/서명 — SQLite/OPFS를 유일한 영속 authority로 사용한다. DB가 막혀도
  // 현재 탭 편집은 유지하되 아래 경고를 통해 새로고침 시 손실됨을 명시한다.
  const [watermarkPreferenceSnapshot, setWatermarkPreferenceSnapshot] =
    useState<StudioWatermarkPreferenceSnapshot>(() => ({
      authority: "sqlite-opfs",
      settings: { ...DEFAULT_WATERMARK },
      state: "hydrating",
      durable: false,
      message: null,
      cause: null,
    }));
  const watermarkPreferenceRuntimeRef = useRef<StudioWatermarkPreferenceRuntime | null>(null);
  const watermarkPreferenceRuntimePromiseRef = useRef<
    Promise<StudioWatermarkPreferenceRuntime> | null
  >(null);
  const watermarkPendingSettingsRef = useRef<WatermarkSettings>({ ...DEFAULT_WATERMARK });
  const watermarkPreferenceDirtyRef = useRef(false);
  // Watermark settings reach exactly one place — StudioExportMenuPanel — so nothing on the launch
  // screen depends on them, yet subscribing at mount pulled their SQLite runtime into the startup
  // graph. Wait for the first sign the artist needs them.
  const [watermarkPreferenceWanted, setWatermarkPreferenceWanted] = useState(false);
  const acquireWatermarkPreferenceRuntime = useCallback((): Promise<StudioWatermarkPreferenceRuntime> =>
    runAcquireStudioWatermarkPreferenceRuntime({
      setWatermarkPreferenceWanted, watermarkPreferenceRuntimeRef,
      watermarkPreferenceRuntimePromiseRef, watermarkPendingSettingsRef, watermarkPreferenceDirtyRef,
    }), []);
  const watermark = watermarkPreferenceSnapshot.settings;
  useEffect(() => {
    if (exportMenuOpen) setWatermarkPreferenceWanted(true);
  }, [exportMenuOpen]);
  useEffect(() => runStudioWatermarkSubscriptionEffect({
    watermarkPreferenceWanted, acquireWatermarkPreferenceRuntime,
    watermarkPendingSettingsRef, watermarkPreferenceDirtyRef, setWatermarkPreferenceSnapshot,
    formatWatermarkLoadFailedMessage: (detail) =>
      translateNow("studio.hostStatus.watermarkLoadFailed", { detail }, "워터마크 설정 저장소를 불러오지 못했어요. 현재 탭에서만 유지돼요: {detail}"),
  }), [acquireWatermarkPreferenceRuntime, watermarkPreferenceWanted]);
  const ensureWatermarkLoaded = async () => {
    try {
      const runtime = await acquireWatermarkPreferenceRuntime();
      return (await runtime.awaitReady()).settings;
    } catch {
      return watermarkPendingSettingsRef.current;
    }
  };
  const setWatermark = (next: WatermarkSettings) => {
    watermarkPreferenceDirtyRef.current = true;
    watermarkPendingSettingsRef.current = next;
    setWatermarkPreferenceSnapshot((current) => ({
      ...current,
      settings: next,
      state: current.state === "memory-only" ? "memory-only" : "saving",
      durable: false,
    }));
    const runtime = watermarkPreferenceRuntimeRef.current;
    if (runtime) runtime.update(next);
    else void acquireWatermarkPreferenceRuntime().catch(() => undefined);
  };
  const retryWatermarkPreferenceRuntime = () => {
    const runtime = watermarkPreferenceRuntimeRef.current;
    return runtime
      ? runtime.retry()
      : acquireWatermarkPreferenceRuntime().then((loaded) => loaded.retry());
  };
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const projectActionsRef = useRef<HTMLDivElement>(null);
  const editMenuImageInputRef = useRef<HTMLInputElement>(null);
  const projectImportInputRef = useRef<HTMLInputElement>(null);
  const projectArchiveImportInputRef = useRef<HTMLInputElement>(null);
  const interchangeImportInputRef = useRef<HTMLInputElement>(null);
  const psdImportInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    documentImportEpochRef.current += 1;
    documentImportOperationRef.current = null;
    interchangeImportAbortRef.current?.abort();
    interchangeImportAbortRef.current = null;
  }, []);

  useStudioMenuPopoverDismiss({
    open: exportMenuOpen, triggerRef: exportMenuRef,
    panelSelector: "[data-studio-export-menu-panel]",
    onDismiss: () => setExportMenuOpen(false),
  });
  useStudioMenuPopoverDismiss({
    open: projectActionsOpen, triggerRef: projectActionsRef,
    fallbackLauncher: () => {
      const editor = wrapRef.current?.closest('[data-studio-editor="true"]');
      return editor?.querySelector<HTMLElement>('[data-studio-drawing-project-tools="true"] [data-studio-main-menu-trigger="file"]')
        ?? editor?.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"]') ?? null;
    },
    panelSelector: "[data-studio-project-actions-menu]",
    onDismiss: () => setProjectActionsOpen(false),
  });

  // QuickShape 정지-감지 인터벌 — 언마운트 시(다른 페이지 이동 등) 타이머 잔존 방지.
  useEffect(() => {
    return () => {
      if (quickShapeTimerRef.current !== null) globalThis.clearInterval(quickShapeTimerRef.current);
    };
  }, []);

  // 멀티 디스플레이 도구 컴패니언 — 문서/undo 는 이 탭이 소유, 도구 의도만 BroadcastChannel.
  // 채널 수명주기·레퍼런스 캡처 런타임은 useStudioCompanionRuntime 이 소유한다(B-04 추출).
  // 페이지는 콜백 계약으로 편집기 소유 읽기를 공급하고, 투영 입력·핸들러는 아래에서 ref 대입만 한다.
  const {
    companionRuntimeRef, companionWindowRef, companionReferenceWindowRef, companionPendingTextTimerRef, companionUiRef,
    companionReviewProjectionInputRef, companionControlHandlerRef, companionHistoryHandlerRef, companionCommandHandlerRef,
    ensureStudioToolsCompanionRuntime, publishCompanionUiMirror,
  } = useStudioCompanionRuntime({
    ui: { tool, drawMode, menu, uiDensityMode, canvasOnlyMode, title },
    isCaptureBlocked: () => Boolean(
      drawingRef.current || drawingPointerTransportRef.current?.getSession()
    ),
    // 동반 창 내비게이터는 "문서 전체 축소판"이다 — 화면 거울이 아니다. 다른 캡처 경로와 같은
    // 초크 포인트를 지나 문서 전체 스테이지에서 읽는다(보기 전용 회전·반전도 함께 정규화된다).
    captureNavigatorCanvas: (maximumLongestEdge) => {
      const stage = stageRef.current;
      if (!stage) return null;
      const geometry = stageDocumentGeometryRef.current;
      return readStudioStageInDocumentView(stage, geometry, () => {
        const longestEdge = Math.max(1, stage.width(), stage.height());
        return stage.toCanvas({ pixelRatio: Math.min(1, maximumLongestEdge / longestEdge) });
      });
    },
    // 캡처 런타임 로딩 전 부트스트랩 투영 — 커밋된 레퍼런스 스냅샷만 한 번 읽는다.
    getReferenceProjection: (surfaceGeneration) => {
      const snapshot = referenceBoardCommittedSnapshotRef.current;
      return {
        generation: surfaceGeneration,
        revision: 1,
        referenceRevision: snapshot.revision,
        itemCount: snapshot.document.items.length,
        resolvedItemCount: 0,
        canPickColor: false,
      };
    },
    reference: {
      getSnapshot: () => {
        const snapshot = referenceBoardCommittedSnapshotRef.current;
        return {
          document: snapshot.document,
          revision: snapshot.revision,
          itemCount: snapshot.document.items.length,
        };
      },
    },
    applySampledReferenceColor: (nextColor) => {
      setColor(nextColor);
      rememberColor(nextColor);
    },
  });
  const companionProjectionRevisionRef = useRef(0);

  companionReviewProjectionInputRef.current = () => buildStudioCompanionReviewProjectionInput({
    companionProjectionRevisionRef, studioRevisionProjectGenerationRef, wrapRef, effScale,
    canvasH, selectedId, elementById, studioCommentViewDocument, activePage, activePageIndex,
    masterEditMode, collaborationDocumentLocked, canScopedUndo: scopedHistory.canUndo(),
    canScopedRedo: scopedHistory.canRedo(), studioHistoryCanUndo, studioHistoryCanRedo,
    drawingRef, hasActivePointerSession: Boolean(drawingPointerTransportRef.current?.getSession()),
    elements, pagesHistoryLength: pagesHistory.length, pagesHi, studioTeamUnreadCommentIds,
    brush, activeCatalogBrushName: activeCatalogBrush.name, strokeWidth, brushOpacity, color,
  });

  companionControlHandlerRef.current = (control) => runStudioCompanionControl({
    control, drawingRef, hasActivePointerSession: Boolean(drawingPointerTransportRef.current?.getSession()),
    wrapRef, activeElementsRef, studioCommentViewDocumentRef, companionHistoryHandlerRef, brush,
    setSelectedId, setTool, openStudioCommentThreadInReview, applyBuiltInBrushPreset,
    setStrokeWidth, setBrushOpacity, setColor, activatePrimaryCanvasTool,
  });

  const disarmAllPixelToolsRef = useRef<() => void>(() => undefined);
  // 컴패니언 명령 핸들러는 빈 deps 이펙트에 갇혀 있어 렌더마다 새로 만들어지는 전이 함수를
  // 직접 캡처하면 stale closure가 된다. 로컬 레일·툴벨트와 같은 정본 전이를 ref로 흘린다.
  const activatePrimaryCanvasToolRef = useRef<
    (tool: "select" | "draw", drawMode?: DrawMode) => void
  >(() => undefined);
  useEffect(() => {
    companionCommandHandlerRef.current = (command) => {
      const toolExecution = executeStudioCompanionToolCommand(command, {
        activatePrimaryCanvasTool: (tool, drawMode) => {
          activatePrimaryCanvasToolRef.current(tool, drawMode);
        },
      });
      if (toolExecution.handled) return;
      runStudioCompanionPanelCommand({
        command, setMenu, setTool, companionPendingTextTimerRef,
        setLeftPanelOpenWithOverride, companionUiRef, setStudioUiDensityFromCompanion,
        setCharacterShaperOpen, setBg3dOpen, setCanvasOnlyMode,
      });
    };
    return () => {
      companionCommandHandlerRef.current = () => undefined;
    };
  }, [
    companionCommandHandlerRef,
    companionPendingTextTimerRef,
    companionUiRef,
    setCharacterShaperOpen,
    setLeftPanelOpenWithOverride,
    setStudioUiDensityFromCompanion,
  ]);

  // 컴패니언에 현재 UI 상태 미러 (채널·미러 판정은 useStudioCompanionRuntime 이 소유).
  useEffect(() => {
    publishCompanionUiMirror({ tool, drawMode, menu });
  }, [
    publishCompanionUiMirror,
    tool,
    drawMode,
    menu,
    uiDensityMode,
    canvasOnlyMode,
    title,
    selectedId,
    pagesHi,
    pagesHistory,
    currentPageId,
    elements,
    studioCommentViewDocument,
    studioTeamUnreadCommentIds,
    brush,
    strokeWidth,
    brushOpacity,
    color,
    activeCatalogBrush,
    scrollPos,
    effScale,
    canvasH,
    masterEditMode,
    collaborationDocumentLocked,
    referenceBoard,
  ]);

  // 툴바 드롭다운 바깥 클릭 시 닫기.
  // 팝오버는 body 포털(data-studio-tool-popover) — 트리거 래퍼(menuRef)와 포털 둘 다 내부로 본다.
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) {
        setMenu(null);
        return;
      }
      if (menuRef.current?.contains(target)) return;
      if (target.closest("[data-studio-tool-popover]")) return;
      if (target.closest("[data-studio-main-menu], [data-studio-app-menubar]")) return;
      setMenu(null);
    };
    globalThis.addEventListener("pointerdown", handlePointerDown);
    return () => globalThis.removeEventListener("pointerdown", handlePointerDown);
  }, [menu]);

  const selected =
    selectedId === null
      ? null
      : elementById.get(selectedId)
        ?? (pendingStrokeCommitsRef.current?.pageId === activePage.id
          ? pendingStrokeCommitsRef.current.strokes.find((stroke) => stroke.id === selectedId)
          || null
          : null);
  const paperVectorRefinementUnavailableReason = (() => {
    if (selected?.type !== "draw") {
      return t("studio.hostReason.paperVectorSelectFreehand", "자유선 펜 획 하나를 선택하세요.");
    }
    if (elementById.get(selected.id) !== selected) {
      return t("studio.hostReason.paperVectorStrokeSaving", "획 저장이 끝난 뒤 경로를 정리할 수 있어요.");
    }
    if (activeSurfaceReviewLocked || (pageEditLocked && !masterEditMode)) {
      return t("studio.hostReason.paperVectorSurfaceLocked", "작업면 잠금을 해제한 뒤 경로를 정리하세요.");
    }
    if (isEffectivelyLocked(selected, groups)) {
      return t("studio.hostReason.paperVectorStrokeLocked", "선택한 획이나 상위 그룹의 잠금을 해제하세요.");
    }
    const reason = studioPaperVectorDocumentIneligibilityReason(selected);
    if (!reason) return null;
    if ((selected.kind ?? "freehand") !== "freehand") {
      return t("studio.hostReason.paperVectorFreehandOnly", "자유선 펜 획만 경로 정리를 지원해요.");
    }
    if ((selected.mode ?? "pen") !== "pen") {
      return t("studio.hostReason.paperVectorEraserUnsupported", "지우개 획은 경로 정리를 지원하지 않아요.");
    }
    if ((selected.symmetry?.type ?? "none") !== "none") {
      return t("studio.hostReason.paperVectorSymmetryPending", "대칭 브러시 결과를 먼저 확정한 뒤 경로를 정리하세요.");
    }
    return t("studio.hostReason.paperVectorTexturePreserved", "이 브러시는 질감·스탬프 의미를 보존하기 위해 경로 정리를 제한해요.");
  })();
  const selectedForInspector: El | null = useMemo(() => deriveStudioSelectedForInspector(selected), [selected]);

  const studioFilterDialogImage = studioFilterSession
    ? studioFilterSession.target === "page-composite"
      ? studioFilterSession.pageId === activePage.id &&
        studioFilterSession.historyIndex === pagesHi &&
        !masterEditMode
        ? studioFilterSession.image
        : null
      : (elementById.get(studioFilterSession.elementId) ?? null)
    : null;
  const studioFilterDialogImageEditReason =
    studioFilterSession?.target === "image" && studioFilterDialogImage?.type === "image"
      ? studioLinked3dPassDestructiveEditReason(studioFilterDialogImage)
        ?? studioWorkAssetDestructiveEditReason(studioFilterDialogImage)
      : null;
  const studioFilterSessionBusyReason = timelinePlaying
    ? t("studio.hostReason.filterTimelinePlaying", "타임라인 재생을 멈춘 뒤 필터를 적용하세요.")
    : timelapseCapturing
      ? t("studio.hostReason.filterTimelapseCapturing", "타임랩스 캡처가 끝난 뒤 필터를 적용하세요.")
      : saving
        ? t("studio.hostReason.filterSaving", "저장이 끝난 뒤 필터를 적용하세요.")
        : isExporting ? t("studio.hostReason.filterExporting", "내보내기가 끝난 뒤 필터를 적용하세요.") : null;
  const studioFilterDialogMutationLockReason = !studioFilterDialogImage ||
    studioFilterDialogImage.type !== "image"
    ? t("studio.hostReason.filterTargetMissing", "필터 대상이 현재 페이지에 없어요. 대화상자를 닫고 다시 선택해 주세요.")
    : activeSurfaceReviewLocked
      ? t("studio.hostReason.filterReviewLocked", "검토 잠금을 해제한 뒤 필터를 적용하세요.")
      : studioFilterSessionBusyReason ?? studioFilterDialogImageEditReason ??
        (studioFilterSession?.target === "image" && isEffectivelyLocked(studioFilterDialogImage, groups)
          ? t("studio.hostReason.filterLayerLocked", "이미지와 상위 그룹의 잠금을 해제한 뒤 필터를 적용하세요.")
          : null);
  const studioFilterDialogMutationLocked = studioFilterDialogMutationLockReason !== null;
  useEffect(() => runStudioFilterSessionCleanupEffect({
    studioFilterSession, studioFilterDialogImage, studioFilterSessionIdRef, studioFilterPreparationRunIdRef,
    studioFilterPreparationAbortRef, studioFilterApplyBusyRef, setStudioFilterPreparationBusy,
    setStudioFilterApplying, setStudioFilterSession, setStudioFilterPreview,
  }), [studioFilterDialogImage, studioFilterSession]);
  // Inspector surfaces historically call this the work-asset reason, but the same read-only
  // contract also protects canonical linked-3D line passes until a static edit copy is requested.
  const selectedWorkAssetDestructiveEditReason =
    studioLinked3dPassDestructiveEditReason(selected)
    ?? studioWorkAssetDestructiveEditReason(selected);
  const selectedContentLockedByGroup = selected !== null && isEffectivelyLocked(selected, groups);
  const selectedProjectedImageSource = selected?.type === "image"
    ? resolveStudioWorkAssetReadableImageSource(
      selected,
      (reference) => studioWorkAssetHydrator.get(reference)
    )
    : null;
  const studioLayerLiftDisabledReason = resolveStudioLayerLiftDisabledReason({
    elements,
    groups,
    selectedIds: selected?.type === "image" ? [selected.id] : [],
    workId,
    collaborationDocumentLocked,
    collaborationLockMessage,
    activeSurfaceReviewLocked,
    pageEditLocked,
    masterEditMode,
    timelinePlaying,
    timelapseCapturing,
    saving,
  });
  // 레이어 분리 세션(분석·보정·적용)은 layer/studio-layer-lift-session.ts 로 추출됐다. 팩토리는
  // 훅이 아니라 react-compiler 컴파일 경계 밖이며, 이 렌더의 값·ref·헬퍼를 그대로 주입해
  // 추출 전과 동일한 클로저를 만든다. `commit` 은 아래에서 늦게 선언되므로 thunk 로 넘긴다.
  const {
    applyStudioLayerLift, closeStudioLayerLift, correctStudioLayerLift, openStudioLayerLift, runStudioLayerLiftAnalysis,
  } = createStudioLayerLiftSessionLazy({
    activeElementsRef,
    activeGroupsRef,
    announceDrawingShortcut,
    applyGroupSelectionState,
    captureStudioMutationTicket,
    collaborationAccessRef,
    commit: (nextElements, extraPatch, targetPageId) =>
      commit(nextElements, extraPatch, targetPageId),
    currentCanvasSelectionIds,
    currentPageIdRef,
    editorMountedRef,
    masterEditModeRef,
    selectedIdRef,
    setError: (message) => setError(message),
    setStudioLayerLiftUi,
    ensureStudioLayerLiftRuntime,
    studioLayerLiftAbortRef,
    studioLayerLiftCompositorRef,
    studioLayerLiftDisabledReason,
    studioLayerLiftOptions,
    studioLayerLiftPreviewResourceRef,
    studioLayerLiftProviderRef,
    studioLayerLiftGeneralProviderRef,
    studioLayerLiftRegistryRef,
    studioLayerLiftRunIdRef,
    studioLayerLiftUiRef,
    studioWorkAssetHydrator,
  });
  // 요소 객체가 커밋을 넘어 reference-stable(불변 업데이트)인 점을 이용해 아이템 객체도
  // 요소별로 재사용한다 — 레이어 내비게이터 행 memo가 "새 획 1개 추가" 커밋에서 기존 행을
  // 전부 다시 그리지 않게 하는 열쇠(입력이 같으면 같은 참조를 돌려준다).
  const layerNavigatorItemCacheRef = useRef(
    new WeakMap<El, { zIndex: number; masterEditMode: boolean; animTimeline: typeof animTimeline; item: StudioLayerNavigatorItem }>()
  );
  const layerNavigatorItems: StudioLayerNavigatorItem[] = useMemo(() => {
    const cache = layerNavigatorItemCacheRef.current;
    return elements.map((element, zIndex) => {
      const cached = cache.get(element);
      if (
        cached &&
        cached.zIndex === zIndex &&
        cached.masterEditMode === masterEditMode &&
        cached.animTimeline === animTimeline
      ) {
        return cached.item;
      }
      const item: StudioLayerNavigatorItem = {
        id: element.id,
        type: element.type,
        semanticKind:
          element.type === "image" && (element.bg3dScene || element.vrmScene)
            ? "three-d"
            : undefined,
        label: element.name?.trim() || elementLabel(element),
        textContent:
          element.type === "text" || element.type === "bubble" || element.type === "sticker"
            ? element.text
            : element.type === "frame"
              ? element.storyBeat?.summary
              : undefined,
        zIndex,
        groupId: masterEditMode ? undefined : element.groupId,
        hidden: element.hidden,
        locked: element.locked,
        opacity: element.opacity,
        alphaLocked: element.alphaLocked,
        fillReference: element.type === "image" ? element.fillReference : undefined,
        masked: Boolean(element.maskSrc),
        maskEnabled: element.maskEnabled,
        aiGenerated:
          ((element.type === "image" || element.type === "frame") && Boolean(element.aiProvenance)) ||
          (element.type === "frame" && Boolean(element.storyBeat?.textAiProvenance)),
        clipBelow: element.clipBelow,
        animated:
          element.type === "image" &&
          (element.isAnimatedGif === true || (element.frames?.length ?? 0) > 1 || hasTrack(animTimeline, element.id)),
        role: normalizeStudioLayerRole(element.layerRole),
        color: normalizeStudioLayerColor(element.layerColor),
      };
      cache.set(element, { zIndex, masterEditMode, animTimeline, item });
      return item;
    });
  }, [elements, masterEditMode, animTimeline]);
  const selectedBubbleTailGeometry = selected?.type === "bubble"
    ? computeBubbleShapeGeometry({
        width: selected.width,
        height: selected.height,
        theme: webtoonTheme,
        tail: selected.tail,
        tailDirection: selected.tailDirection,
        tailXRatio: selected.tailXRatio,
        tailHeight: selected.tailHeight,
        tailBase: selected.tailBase,
        tailBend: selected.tailBend,
      })
    : null;
  // useMemo: 패널 스택 memo 자식 prop 안정성 — 댓글 액터/앵커/옵션은 입력이 바뀔 때만 재구성.
  const studioCommentActorName = session?.user?.name?.trim()
    .slice(0, STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH) || "로컬 작가";
  const studioCommentActor: StudioCommentActor = useMemo(
    () => ({
      ...(studioAuthUserId ? { id: studioAuthUserId } : {}),
      displayName: studioCommentActorName,
    }),
    [studioAuthUserId, studioCommentActorName]
  );
  function currentStudioTeamCommentOperationContext() {
    return {
      workId: studioTeamCommentsScopeRef.current,
      generation: studioTeamCommentsLoadGenerationRef.current,
      mounted: editorMountedRef.current,
    };
  }

  async function executeStudioTeamCommentMutationPlan(
    plan: StudioTeamCommentMutationPlan,
    expectedScope?: { workId: string; generation: number }
  ): Promise<boolean> {
    const { executeStudioTeamCommentMutation } = await loadChunkWithReloadRecovery(
      () => import("./workspace/team-comment-mutation-controller"),
      "StudioTeamCommentMutationController"
    );
    return executeStudioTeamCommentMutation({
      plan,
      ...(expectedScope ? { expectedScope } : {}),
      readScope: currentStudioTeamCommentOperationContext,
      readCapabilities: () => studioTeamCommentCapabilitiesRef.current,
      readDocument: () => studioCommentViewDocumentRef.current,
      legacyThreadIds: studioLegacyCommentThreadIdSet,
      flights: studioTeamCommentMutationFlightRef.current,
      operationRegistry: studioTeamCommentOperationScopeRegistryRef.current,
      activitySequence: studioTeamCommentActivitySequenceRef.current,
      readSequence: studioTeamCommentReadSequenceRef.current,
      mergeMutationReceipt: mergeStudioTeamCommentMutationReceipt,
      loadClient: loadStudioTeamCommentClient,
      updateDocument: setStudioTeamCommentsState,
      updateUnreadThreadIds: setStudioTeamUnreadCommentIds,
      setSyncError: setStudioCommentSyncError,
    });
  }

  function executeLocalStudioCommentMutationPlan(plan: StudioTeamCommentMutationPlan): boolean {
    return runExecuteLocalStudioCommentMutationPlan({
      plan, collaborationDocumentLocked, studioCommentViewDocumentRef, studioCommentActor,
      applyLocalMutationPlan: applyLocalStudioCommentMutationPlan, setStudioComments, setStudioCommentSyncError,
    });
  }

  async function executeStudioCommentMutationPlan(
    plan: StudioTeamCommentMutationPlan
  ): Promise<boolean> {
    return studioTeamCommentsWorkId
      ? executeStudioTeamCommentMutationPlan(plan, {
          workId: studioTeamCommentsWorkId,
          generation: studioTeamCommentsLoadGenerationRef.current,
        })
      : executeLocalStudioCommentMutationPlan(plan);
  }

  async function applyStudioCommentsPanelChange(
    value: StudioCommentsDocument
  ): Promise<boolean> {
    return runStudioApplyCommentsPanelChange({
      value, studioTeamCommentsWorkId, collaborationDocumentLocked,
      studioTeamCommentsLoadGenerationRef, studioTeamCommentsScopeRef, editorMountedRef,
      studioCommentViewDocumentRef, studioLegacyCommentThreadIdSet, setStudioComments,
      setStudioCommentSyncError, executeStudioTeamCommentMutationPlan,
      unsupportedChangeMessage: t("studio.hostStatus.teamCommentUnsupportedChange", "팀 댓글에서 아직 지원하지 않는 변경이에요. 새 댓글·답글·해결 상태만 동기화할 수 있어요."),
    });
  }

  async function submitStudioPointComment(body: string): Promise<boolean> {
    const composer = pointCommentComposer;
    if (!composer) return false;
    const nextDocument = addStudioCommentThread(studioCommentViewDocumentRef.current, {
      id: composer.commentId,
      anchor: composer.anchor,
      author: studioCommentActor,
      body,
    });
    const accepted = await applyStudioCommentsPanelChange(nextDocument);
    if (!accepted) return false;
    if (!studioCommentMutationReceiptOwnsDraft(
      pointCommentComposerRef.current?.commentId,
      composer.commentId
    )) return true;
    setPointCommentComposer(null);
    setPointCommentAnchor(null);
    const continuePlacement = commentPlacementPhaseRef.current === "composing"
      && canCreateStudioComment;
    setStudioCommentPlacementPhase(continuePlacement ? "placing" : "idle");
    announceDrawingShortcut(continuePlacement
      ? "위치 댓글을 등록했어요. 다음 위치를 선택하세요"
      : "위치 댓글을 등록했어요");
    restoreStudioCanvasViewportFocus();
    return true;
  }

  function studioTeamCommentReadMarkingDeps(): StudioTeamCommentReadMarkingDeps {
    return buildStudioTeamCommentReadMarkingDeps({
      scopeRef: studioTeamCommentsScopeRef, generationRef: studioTeamCommentsLoadGenerationRef,
      unreadThreadIdsRef: studioTeamUnreadCommentIdsRef, readFlights: studioTeamCommentReadFlightRef.current,
      operationRegistry: studioTeamCommentOperationScopeRegistryRef.current,
      activitySequence: studioTeamCommentActivitySequenceRef.current, readSequence: studioTeamCommentReadSequenceRef.current,
      currentOperationContext: currentStudioTeamCommentOperationContext,
      setUnreadThreadIds: setStudioTeamUnreadCommentIds, setSyncError: setStudioCommentSyncError,
    });
  }
  async function markStudioCommentThreadRead(threadId: string): Promise<boolean> {
    return markStudioTeamCommentThreadRead(studioTeamCommentReadMarkingDeps(), threadId);
  }
  async function markAllStudioCommentThreadsRead(): Promise<boolean> {
    return markAllStudioTeamCommentThreadsRead(studioTeamCommentReadMarkingDeps());
  }
  const openStudioCommentCount = studioCommentViewDocument.threads
    .filter((thread) => !thread.resolved).length;
  const studioTeamUnreadCommentIdSet = useMemo(
    () => new Set(studioTeamUnreadCommentIds),
    [studioTeamUnreadCommentIds]
  );
  // Figma식 자유 위치 핀이 잡혀 있으면 선택 기반 앵커보다 우선한다(현재 페이지에서만 유효).
  const activeCommentAnchor: StudioCommentAnchor = useMemo(
    () => deriveStudioActiveCommentAnchor({ masterEditMode, selected, activePageId: activePage.id, pointCommentAnchor }),
    [pointCommentAnchor, activePage.id, masterEditMode, selected]
  );
  const studioCommentAnchorOptions = useMemo(
    () => deriveStudioCommentAnchorOptions({ pages, masterEditMode, selected, pointCommentAnchor, activePage, activePageIndex }),
    [pages, masterEditMode, selected, pointCommentAnchor, activePage, activePageIndex]
  );

  const isStudioCommentAnchorValid = useCallback(
    (anchor: StudioCommentAnchor): boolean => isStudioCommentAnchorValidInPages(anchor, pages),
    [pages]
  );

  const { selectCommentEditorTarget, selectStudioCommentAnchor } = useStudioCommentEditorFocus({
    open: scrollPreviewOpen, documentEpoch: scrollPreviewDocumentEpoch, currentPageId,
    wrapRef, hostRef: zoomHostRef, canvasHeight: canvasH, canvasFlipH, canvasRotation,
    select: (target, current) => runStudioSelectCommentEditorTarget({
      target, current, currentStudioProjectSnapshot, currentPageIdRef, setCurrentPageId,
      setMasterEditMode, setPointCommentAnchor, applyGroupSelectionState, setTool, setError,
      pageNotFoundMessage: t("studio.hostStatus.commentPageNotFound", "댓글이 연결된 페이지를 현재 문서에서 찾을 수 없어요."),
      targetNotFoundMessage: t("studio.hostStatus.commentTargetNotFound", "댓글이 연결된 컷 또는 요소를 현재 문서에서 찾을 수 없어요."),
    }),
  });
  const studioOpenCanvasThreads = useMemo(
    () => deriveStudioOpenCanvasCommentThreads({
      studioCommentPinsHidden, studioTeamCommentsWorkId, teamCanView: studioTeamCommentCapabilities?.view,
      expectsSharedDocument, sharedCanView: sharedDocument?.capabilities.view,
      masterEditMode, threads: studioCommentViewDocument.threads, activePageId: activePage.id,
    }),
    [studioCommentPinsHidden, studioTeamCommentsWorkId, studioTeamCommentCapabilities?.view, expectsSharedDocument, sharedDocument?.capabilities.view, masterEditMode, studioCommentViewDocument.threads, activePage.id]
  );
  const studioCanvasCommentBounds = useMemo(
    () => deriveStudioCanvasCommentBounds(studioOpenCanvasThreads, activePage.elements),
    [studioOpenCanvasThreads, activePage.elements]
  );
  const studioCanvasCommentPins = useMemo(
    () => deriveStudioCanvasCommentPins({
      openThreads: studioOpenCanvasThreads, pageId: activePage.id, canvasWidth: canvasW, canvasHeight: canvasH,
      boundsByElementId: studioCanvasCommentBounds, unreadThreadIds: studioTeamUnreadCommentIdSet,
      anchorOptions: studioCommentAnchorOptions,
    }),
    [studioOpenCanvasThreads, activePage.id, canvasH, canvasW, studioCanvasCommentBounds, studioCommentAnchorOptions, studioTeamUnreadCommentIdSet]
  );
  const studioCommentPinReanchorableThreadIds = useMemo(
    () => deriveStudioCommentPinReanchorableIds({
      openThreads: studioOpenCanvasThreads, studioTeamCommentsWorkId, collaborationDocumentLocked,
      legacyThreadIds: studioLegacyCommentThreadIdSet, teamCanReanchor: studioTeamCommentCapabilities?.reanchor,
      authUserId: studioAuthUserId,
    }),
    [collaborationDocumentLocked, studioAuthUserId, studioLegacyCommentThreadIdSet, studioOpenCanvasThreads, studioTeamCommentCapabilities?.reanchor, studioTeamCommentsWorkId]
  );
  const studioCommentPinReanchorDisabledReason = deriveStudioCommentPinReanchorDisabledReason({
    studioTeamCommentsWorkId, capabilities: studioTeamCommentCapabilities, collaborationDocumentLocked, translate: t,
  });
  const studioCommentThreadSessionThreads = useMemo(
    () => selectStudioCommentThreadSessionSourceThreads(
      studioCommentThreadSession.surface,
      studioCommentThreadSession.selectedThreadId,
      studioCommentThreadSession.draft?.threadId ?? null,
      studioCommentViewDocument.threads
    ),
    [
      studioCommentThreadSession.surface,
      studioCommentThreadSession.selectedThreadId,
      studioCommentThreadSession.draft?.threadId,
      studioCommentViewDocument.threads,
    ]
  );
  const studioCommentThreadSessionView = projectStudioCommentThreadSession(
    studioCommentThreadSession,
    studioCommentThreadSessionThreads,
    studioTeamUnreadCommentIdSet
  );
  // 의도된 변경(2026-08, B-06): 팝오버 투영 본문도 studio-page-comments-runtime.ts 로 추출.
  const studioCommentThreadPopoverScreenProjectionHandlers = useStudioStableHandlers({
    getScreenPoint: buildStudioCommentThreadPopoverScreenProjection({
      studioCommentThreadSessionView,
      zoomHostRef,
      canvasH,
      canvasFlipH,
      canvasRotation,
    }),
  });
  useEffect(() => {
    dispatchStudioCommentThreadSession({
      type: "threads.reconcile",
      threads: studioCommentThreadSessionThreads,
      unreadThreadIds: studioTeamUnreadCommentIdSet,
    });
  }, [studioCommentThreadSessionThreads, studioTeamUnreadCommentIdSet]);
  useEffect(() => {
    if (studioCommentThreadSession.surface !== "pin-quick-reply") {
      setStudioCommentThreadPopoverTarget(null);
    }
  }, [studioCommentThreadSession.surface]);

  function selectStudioCommentPinThread(
    payload: StudioCommentPinClickPayload
  ): { selected: StudioCommentThread; cluster: StudioCommentThread[] } | null {
    return selectStudioCommentPinThreadFromDocument({
      payload,
      threads: studioCommentViewDocumentRef.current.threads,
      teamScopeWorkId: studioTeamCommentsScopeRef.current,
      legacyThreadIds: studioLegacyCommentThreadIdSet,
      unreadThreadIds: studioTeamUnreadCommentIdSet,
      currentDraft: studioCommentThreadSessionRef.current.draft,
    });
  }

  // 의도된 변경(2026-08, B-06): 핀 재앵커 본문은 화면 투영 핸들러들과 함께
  // studio-page-comments-runtime.ts 로 추출 — 옵티미스틱 적용·서버 확정/롤백·연속 이동 큐
  // 연쇄 계약은 그대로이고, StudioPage 는 렌더마다 같은 컨텍스트로 팩토리를 배선만 한다.
  const reanchorStudioCommentPin = createStudioCommentPinReanchor({
    announceDrawingShortcut,
    collaborationDocumentLocked,
    currentStudioTeamCommentOperationContext,
    editorMountedRef,
    refreshStudioTeamComments,
    setStudioCommentInteractionNotice,
    setStudioCommentSyncError,
    setStudioComments,
    setStudioTeamCommentsState,
    setStudioTeamUnreadCommentIds,
    studioAuthUserId,
    studioCommentViewDocumentRef,
    studioLegacyCommentThreadIdSet,
    studioTeamCommentActivitySequenceRef,
    studioTeamCommentCapabilities,
    studioTeamCommentOperationScopeRegistryRef,
    studioTeamCommentReadSequenceRef,
    studioTeamCommentReanchorFlightRef,
    studioTeamCommentReanchorQueueRef,
    studioTeamCommentsLoadGenerationRef,
    studioTeamCommentsScopeRef,
    studioTeamCommentsWorkId,
  });

  function openStudioCommentThreadPopover(payload: StudioCommentPinClickPayload): void {
    runStudioOpenCommentThreadPopover({
      payload, selection: selectStudioCommentPinThread(payload), sessionRef: studioCommentThreadSessionRef,
      documentRef: studioCommentViewDocumentRef, unreadThreadIds: studioTeamUnreadCommentIdSet,
      refreshComments: refreshStudioTeamComments, announceDrawingShortcut, setInteractionNotice: setStudioCommentInteractionNotice,
      preloadPopover: preloadStudioCommentThreadPopover, stopPlacementSession: stopStudioCommentPlacementSession,
      clearPointComposer: () => setPointCommentComposer(null),
      closeSidePanels: () => { setTeamPanelOpen(false); setCommentsOpen(false); },
      selectAnchor: selectStudioCommentAnchor, setPopoverTarget: setStudioCommentThreadPopoverTarget,
      dispatchSession: dispatchStudioCommentThreadSession, markRead: markStudioCommentThreadRead,
    });
  }

  function closeStudioCommentThreadPopover(
    reason: Exclude<StudioCommentThreadSessionCloseReason, "thread-disappeared">
  ): void {
    runStudioCloseCommentThreadPopover({
      reason, setStudioCommentThreadPopoverTarget, setStudioCommentInteractionNotice,
      dispatchStudioCommentThreadSession,
    });
  }

  function openStudioCommentThreadInReview(threadId: string): void {
    runStudioOpenCommentThreadInReview({
      threadId, documentRef: studioCommentViewDocumentRef, unreadThreadIds: studioTeamUnreadCommentIdSet,
      setPopoverTarget: setStudioCommentThreadPopoverTarget, setInteractionNotice: setStudioCommentInteractionNotice,
      dispatchSession: dispatchStudioCommentThreadSession, requestFocus: requestStudioCommentThreadFocus,
      openInbox: () => openStudioCommentInbox({ preserveThreadSession: true }), markRead: markStudioCommentThreadRead,
    });
  }

  function changeStudioCommentThreadReplyDraft(threadId: string, body: string): void {
    setStudioCommentInteractionNotice(null);
    dispatchStudioCommentThreadSession({ type: "draft.change", threadId, body });
  }

  async function submitStudioCommentThreadReply(threadId: string, body: string): Promise<boolean> {
    return runSubmitStudioCommentThreadReply({
      threadId, body, sessionRef: studioCommentThreadSessionRef, documentRef: studioCommentViewDocumentRef,
      actor: studioCommentActor, dispatch: dispatchStudioCommentThreadSession,
      executeMutationPlan: executeStudioCommentMutationPlan,
    });
  }

  async function changeStudioCommentThreadResolution(threadId: string, resolved: boolean): Promise<boolean> {
    return runChangeStudioCommentThreadResolution({
      threadId, resolved, sessionRef: studioCommentThreadSessionRef, dispatch: dispatchStudioCommentThreadSession,
      executeMutationPlan: executeStudioCommentMutationPlan, closePopover: closeStudioCommentThreadPopover,
    });
  }

  function navigateStudioCommentPinCluster(direction: -1 | 1): void {
    runStudioNavigateCommentPinCluster({
      direction, studioCommentThreadSessionView, studioCommentThreadSessionThreads,
      setStudioCommentInteractionNotice, dispatchStudioCommentThreadSession, markStudioCommentThreadRead,
    });
  }
  function selectStudioCommentSharedReplyThread(threadId: string): void {
    runStudioSelectCommentSharedReplyThread({
      threadId, sessionRef: studioCommentThreadSessionRef, documentRef: studioCommentViewDocumentRef,
      unreadThreadIds: studioTeamUnreadCommentIdSet, setInteractionNotice: setStudioCommentInteractionNotice,
      requestFocus: requestStudioCommentThreadFocus, dispatchSession: dispatchStudioCommentThreadSession,
      markRead: markStudioCommentThreadRead,
    });
  }
  const studioCommentSharedReplyHandlers = useStudioStableHandlers<Pick<
    NonNullable<StudioLazyPanelStackProps["studioCommentSharedReply"]>,
    "onThreadChange" | "onBodyChange" | "onDiscard" | "onSubmit"
  >>({
    onThreadChange: selectStudioCommentSharedReplyThread,
    onBodyChange: changeStudioCommentThreadReplyDraft,
    onDiscard: (threadId: string) => {
      dispatchStudioCommentThreadSession({
        type: "draft.discard",
        // A selected fallback row must never silently delete an orphaned draft owned by another
        // thread. Only the reply editor that owns the draft may explicitly discard it.
        threadId,
      });
    },
    onSubmit: ({ threadId, body }: { threadId: string; body: string }) =>
      submitStudioCommentThreadReply(threadId, body),
  });
  const studioCommentSharedReplyBody =
    studioCommentThreadSession.draft?.threadId === studioCommentThreadSession.selectedThreadId
      ? studioCommentThreadSession.draft.body
      : "";
  const studioCommentSharedReplyMutationId =
    studioCommentThreadSession.draft?.threadId === studioCommentThreadSession.selectedThreadId
      ? studioCommentThreadSession.draft.mutationId
      : null;
  const studioCommentSharedReplyController = useMemo<
    NonNullable<StudioLazyPanelStackProps["studioCommentSharedReply"]>
  >(() => ({
    threadId: studioCommentThreadSession.selectedThreadId,
    body: studioCommentSharedReplyBody,
    mutationId: studioCommentSharedReplyMutationId,
    submitting: studioCommentThreadSession.submittingMutationId !== null,
    ...studioCommentSharedReplyHandlers,
  }), [
    studioCommentSharedReplyBody,
    studioCommentSharedReplyHandlers,
    studioCommentSharedReplyMutationId,
    studioCommentThreadSession.selectedThreadId,
    studioCommentThreadSession.submittingMutationId,
  ]);
  const advancedFillRasterLayers: StudioFillReferenceLayer[] = elements
    .filter((element): element is ImageEl & El => element.type === "image")
    .map((element) => ({
      id: element.id,
      name: element.name || elementLabel(element),
      src: element.src,
      x: element.x,
      y: element.y,
      width: element.width,
      height: element.height,
      rotation: element.rotation,
      flipped: element.flipped,
      flippedY: element.flippedY,
      opacity: element.opacity,
      hidden: isEffectivelyHidden(element, groups),
      fillReference: element.fillReference,
    }));
  const advancedFillVisibleRasterCount = selected?.type === "image"
    ? collectOverlappingStudioFillReferenceLayers(
      advancedFillRasterLayers,
      selected.id,
      "all-visible",
    ).length
    : 0;
  const advancedFillReferenceLayerCount = selected?.type === "image"
    ? collectOverlappingStudioFillReferenceLayers(
      advancedFillRasterLayers,
      selected.id,
      "reference",
    ).length
    : 0;
  const advancedFillDocumentUnsupportedReason =
    collaborationDocumentLocked
      ? collaborationLockMessage()
      : masterEditMode
        ? t("studio.hostReason.fillMasterEditActive", "마스터 편집을 끝낸 뒤 페이지 래스터를 채울 수 있어요.")
      : pageEditLocked
        ? t("studio.hostReason.fillReviewLocked", "검토 잠금을 해제한 뒤 채울 수 있어요.")
        : null;
  function advancedFillTargetUnsupportedReason(target: El | null): string | null {
    if (advancedFillDocumentUnsupportedReason) return advancedFillDocumentUnsupportedReason;
    if (target?.type !== "image") return t("studio.hostReason.fillSelectRasterLayer", "래스터 이미지 레이어를 먼저 선택하세요.");
    const durableRasterReason = studioLinked3dPassDestructiveEditReason(target)
      ?? studioWorkAssetDestructiveEditReason(target);
    if (durableRasterReason) return durableRasterReason;
    if (isEffectivelyLocked(target, groups)) return t("studio.hostReason.fillLayerLocked", "잠긴 레이어는 채울 수 없어요.");
    if (isEffectivelyHidden(target, groups)) return t("studio.hostReason.fillLayerHidden", "숨긴 레이어를 표시한 뒤 채울 수 있어요.");
    if (target.isAnimatedGif || (target.frames?.length ?? 0) > 1) {
      return t("studio.hostReason.fillAnimatedLayer", "애니메이션 레이어는 현재 프레임을 정적 이미지로 만든 뒤 채울 수 있어요.");
    }
    if (timelinePlaying) return t("studio.hostReason.fillTimelinePlaying", "타임라인 재생을 멈춘 뒤 채울 수 있어요.");
    if (typeof advancedFillSettings.lassoFill === "string") return null;
    const referenceLayerCount = collectOverlappingStudioFillReferenceLayers(
      advancedFillRasterLayers,
      target.id,
      advancedFillSettings.referenceScope,
    ).length;
    if (
      advancedFillSettings.referenceScope === "reference"
      && referenceLayerCount === 0
      && !advancedFillHasVisibleVectorLineArt
    ) {
      return t("studio.hostReason.fillReferenceOtherRaster", "표시 중인 다른 래스터를 채우기 참조로 지정하거나 벡터 선화를 추가하세요.");
    }
    if (
      advancedFillSettings.referenceScope === "all-visible"
      && referenceLayerCount === 0
      && !advancedFillHasVisibleVectorLineArt
    ) {
      return t("studio.hostReason.fillReferenceCurrentLayerOnly", "대상과 겹치는 다른 표시 래스터나 벡터 선화가 없어 현재 레이어 참조를 사용해야 해요.");
    }
    return null;
  }
  const advancedFillHasVisibleVectorLineArt = elements.some(
    (element) => element.type === "draw" && !isEffectivelyHidden(element, groups),
  ) || (
    pendingStrokeCommitsRef.current?.pageId === activePage.id
      ? pendingStrokeCommitsRef.current.strokes.some((stroke) =>
        !isEffectivelyHidden(stroke, groups)
      )
      : false
  );
  const advancedFillEligibleRasterElements = elements.filter(
    (element): element is ImageEl & El =>
      element.type === "image" && advancedFillTargetUnsupportedReason(element) === null,
  );
  const selectedAdvancedFillRasterReason = selected?.type === "image"
    ? advancedFillTargetUnsupportedReason(selected)
    : null;
  const advancedFillUnsupportedReason = advancedFillVirtualTarget
    ? advancedFillDocumentUnsupportedReason
    : advancedFillDocumentUnsupportedReason
      ? advancedFillDocumentUnsupportedReason
      : selected?.type === "image" && selectedAdvancedFillRasterReason === null
        ? null
        : advancedFillEligibleRasterElements.length === 1
          ? null
          : advancedFillEligibleRasterElements.length > 1
            ? t("studio.hostReason.fillEligibleRastersCount", { count: advancedFillEligibleRasterElements.length }, "채울 수 있는 래스터가 {count}개예요. 레이어에서 하나를 선택하세요.")
            : advancedFillRasterLayers.length === 0
              ? null
            : advancedFillHasVisibleVectorLineArt
              ? null
              : selectedAdvancedFillRasterReason
                ?? t("studio.hostReason.fillNoRasterOrLineArt", "채울 래스터 이미지나 표시 중인 벡터 선화가 없어요.");
  const advancedFillRasterArmed =
    selected?.type === "image" && advancedFillTargetUnsupportedReason(selected) === null;
  const advancedFillVectorArmed =
    advancedFillVirtualTarget?.pageId === activePage.id && advancedFillDocumentUnsupportedReason === null;
  const advancedFillArmed =
    advancedFillActive && tool === "select" && (advancedFillRasterArmed || advancedFillVectorArmed);
const selectedContentMutationLocked = activeSurfaceReviewLocked || selectedContentLockedByGroup;
const selectedWorkAssetMutationLocked = selectedWorkAssetDestructiveEditReason !== null;
const selectedImageMutationLocked = selectedContentMutationLocked || selectedWorkAssetMutationLocked;
  // 픽셀 선택 도구가 실제로 무장된 상태(이미지 요소 선택 + 도구 on).
  // 무장 중엔 캔버스 드래그를 픽셀 선택으로 가로채므로 요소 드래그/클릭 선택 전환을 함께 잠근다.
const pixelToolArmed =
    pixelTool !== null && !pixelBusy && selected?.type === "image" && !selectedImageMutationLocked;
  // A vector-only page can be rasterizing immediately after the user chooses a pixel-selection
  // tool. Keep that tool gesture-armed while the Worker prepares the hidden-originals copy: the
  // first pointer contact is journaled below and replayed against the committed full-page image.
  const pixelToolRasterPreparationArmed =
    pixelTool !== null
    && pixelBusy
    && pixelMarqueeRasterPreparationAbortRef.current !== null
    && selected?.type !== "image"
    && !activeSurfaceReviewLocked;
  // arm-anytime(2026-07-24) — 대상 이미지 없이 무장된 픽셀 선택 도구. 첫 캔버스 제스처가
  // 포인터 아래 최상단의 편집 가능 이미지를 자동 획득한다(Photoshop/CSP 관례). 검토 잠금은
  // 표면 전체 잠금이라 여기서도 무장 불가. 비이미지 요소(잠김 포함)가 선택돼 있어도 무장된다.
  const pixelToolAutoTargetArmed =
    pixelTool !== null && !pixelBusy && selected?.type !== "image" && !activeSurfaceReviewLocked;
  // 캔버스 자식(커서/요소 드래그·클릭 선택 잠금)에는 두 무장 상태를 합쳐 넘긴다 — 자동 획득
  // 대기 중에도 crosshair 커서와 "제스처는 도구가 가져간다" 규약이 유지된다.
  const pixelToolGestureArmed =
    pixelToolArmed || pixelToolAutoTargetArmed || pixelToolRasterPreparationArmed;
  // arm-anytime(2026-07-24) — 포인터 아래 최상단의 편집 가능 이미지를 결정한다(순수 리졸버 위임).
  // 이미지 후보만 위→아래 z순서로 모아 넘긴다(숨김/잠금 판정은 그룹 상속까지 포함). 검토잠금
  // 표면에서는 후보를 비워 항상 none — 작업에셋 파괴잠금은 획득 후 커밋 단계에서 재차 가드된다.
  const acquirePixelSelectionAutoTarget = (pos: { x: number; y: number }): PixelSelectionAutoTargetResolution =>
    resolvePixelSelectionSceneTarget(elements, groups, pos, activeSurfaceReviewLocked);
  // 마칭앤츠 오버레이용 프레임/선택 — 이미지 요소가 아닐 땐 null(오버레이 미마운트).
  const pixelOverlayFrame: SelectionFrame | null = useMemo(
    () => selected?.type === "image"
      ? {
          x: selected.x,
          y: selected.y,
          width: selected.width,
          height: selected.height,
          rotation: selected.rotation,
        }
      : null,
    [selected]
  );
  const pixelOverlaySel = pixelSel && (pixelSel.subpaths.length > 0 || pixelSel.invert) ? pixelSel : null;
  // 자석 올가미(2026-07-24) — 올가미가 무장되고 옵션이 켜진 동안 대상 이미지의 휘도장을
  // 비동기 로드한다. 옵션을 켠 제스처는 이 provider만 소유하며 로딩/실패 시 일반 올가미로
  // 재실행하지 않는다. 옵션을 끈 다음 제스처만 명시적인 일반 올가미 작업이다.
  const magneticLassoFieldKey =
    pixelMagneticLasso
      && (pixelTool === "lasso" || pixelTool === "poly-lasso")
      && selected?.type === "image"
      && selectedImageElementId
      ? studioMagneticLassoFieldKey(
          selectedImageElementId,
          selected.src,
          Boolean(selected.flipped),
          Boolean(selected.flippedY),
        )
      : null;
  const magneticLassoFieldSrc = magneticLassoFieldKey && selected?.type === "image" ? selected.src : null;
  const magneticLassoFieldFlipX = selected?.type === "image" ? !!selected.flipped : false;
  const magneticLassoFieldFlipY = selected?.type === "image" ? !!selected.flippedY : false;
  useEffect(() => runStudioMagneticLassoFieldEffect({
    magneticLassoFieldKey, magneticLassoFieldSrc, selectedImageElementId,
    magneticLassoFieldFlipX, magneticLassoFieldFlipY, pixelMagneticFieldRunIdRef,
    pixelMagneticFieldStateRef,
    fieldLoadFailedMessage: () => translateNow("studio.hostStatus.magneticLassoFieldLoadFailed", "자석 올가미 휘도장을 불러오지 못했어요."),
  }), [
    magneticLassoFieldKey, magneticLassoFieldSrc, magneticLassoFieldFlipX,
    magneticLassoFieldFlipY, selectedImageElementId,
  ]);
  /** 현재 제스처의 exact provider를 시작 전에 결정한다. */
  const currentMagneticLassoField = (target: ImageEl) =>
    resolveStudioCurrentMagneticLassoField({ target, pixelMagneticLasso, pixelTool, fieldState: pixelMagneticFieldStateRef.current });
  // 크롭 모드 무장(이미지 요소 선택 + 크롭 rect 존재) — 무장 중엔 스테이지 드래그를 크롭 rect
  // 조작으로 가로채고, 요소 드래그/클릭 선택 전환을 함께 잠근다(픽셀 선택 도구와 동일 정책).
const cropArmed =
    cropRect !== null && selected?.type === "image" && !selectedImageMutationLocked;
  // 패널 손그림 컷 무장(패널 선택 + 도구 on, 잠긴 패널은 제외) — 크롭·픽셀 선택과 동일한 정책.
  const panelSplitArmed =
    panelSplitActive &&
    selected?.type === "frame" &&
    !isEffectivelyLocked(selected, groups);
  // 벡터 노드 편집 무장(자유선 요소 선택 + 도구 on) — crop/pixel-select 와 동일한 정책.
  const nodeEditArmed =
    nodeEditTool !== null &&
    selected?.type === "draw" &&
    isNodeEditableKind(selected.kind) &&
    !selectedContentMutationLocked;
  // Referentially stable so memoized panel/overlay children don't re-render on unrelated commits.
  const nodeEditHandles: NodeEditHandle[] = useMemo(
    () =>
      nodeEditArmed && selected?.type === "draw"
        ? decimateStrokeHandles(nodeEditDraft?.elId === selected.id ? nodeEditDraft.points : selected.points, {
            minSpacingPx: NODE_EDIT_DEFAULT_MIN_SPACING_PX / effScale,
            maxHandles: NODE_EDIT_DEFAULT_MAX_HANDLES,
          })
        : EMPTY_NODE_EDIT_HANDLES,
    [nodeEditArmed, selected, nodeEditDraft, effScale]
  );
  // 말풍선 커스텀 모양 점 편집 무장(bubble 선택 + customShapePoints 존재 + 편집 토글 on) — crop/
  // node-edit 과 동일한 정책. decimateStrokeHandles 대신 전부를 핸들로(폴리곤은 이미 성글다).
  const bubbleShapeArmed =
    bubbleShapeEditActive &&
    selected?.type === "bubble" &&
    hasCustomBubbleShape(selected.customShapePoints) &&
    !selectedContentMutationLocked;
  const bubbleShapeHandles: NodeEditHandle[] = useMemo(
    () =>
      bubbleShapeArmed && selected?.type === "bubble"
        ? bubbleShapePointHandles(
            bubbleShapeDraft?.elId === selected.id ? bubbleShapeDraft.points : (selected.customShapePoints ?? [])
          )
        : EMPTY_NODE_EDIT_HANDLES,
    [bubbleShapeArmed, selected, bubbleShapeDraft]
  );
  useEffect(() => {
    if (!bubbleShapeArmed) {
      resetBubbleShapeSession();
    }
  }, [bubbleShapeArmed, resetBubbleShapeSession]);
  function addBubbleShapePointFromInspector(): void {
    if (!bubbleShapeArmed || selected?.type !== "bubble" || selectedContentMutationLocked) return;
    const inserted = computeStudioBubbleOutlinePointInsert(selected.customShapePoints, bubbleShapeSelectedPointIndex);
    if (!inserted) return;
    patchEl(selected.id, { customShapePoints: inserted.points } as Partial<El>);
    setBubbleShapeSelectedPointIndex(inserted.pointIndex);
    announceDrawingShortcut(`말풍선 외곽선 점 추가 · ${inserted.points.length / 2}개`);
  }
  function removeBubbleShapePointFromInspector(): void {
    if (!bubbleShapeArmed || selected?.type !== "bubble" || selectedContentMutationLocked || bubbleShapeSelectedPointIndex === null) return;
    const removed = computeStudioBubbleOutlinePointRemoval(selected.customShapePoints, bubbleShapeSelectedPointIndex);
    if (removed.kind === "removed") {
      patchEl(selected.id, { customShapePoints: removed.points } as Partial<El>);
      setBubbleShapeSelectedPointIndex(removed.nextSelectedIndex);
      announceDrawingShortcut(`말풍선 외곽선 점 삭제 · ${removed.points.length / 2}개`);
      return;
    }
    if (removed.kind === "minimum-points") {
      announceDrawingShortcut(t("studio.hostStatus.bubbleMinPoints", "말풍선 외곽선에는 최소 3개의 점이 필요해요"));
    }
  }
const smudgeArmed =
    smudgeActive && !smudgeBusy && selected?.type === "image" && !selectedImageMutationLocked;
const dodgeBurnArmed =
    dodgeBurnActive && !dodgeBurnBusy && selected?.type === "image" && !selectedImageMutationLocked;
const wetMixArmed =
    wetMixActive && !wetMixBusy && selected?.type === "image" && !selectedImageMutationLocked;
const liquifyArmed =
    liquifyActive && !liquifyBusy && selected?.type === "image" && !selectedImageMutationLocked;
  useEffect(() => {
    if (!liquifyArmed) cancelLiquifyPointerSession();
  }, [cancelLiquifyPointerSession, liquifyArmed]);
const healCloneArmed =
    healCloneTool !== null && selected?.type === "image" && !selectedImageMutationLocked;
const layerMaskPaintArmed =
    layerMaskPaintActive && selected?.type === "image" && !selectedImageMutationLocked;
const filterMaskPaintArmed =
    filterMaskPaintActive && selected?.type === "image" && !selectedImageMutationLocked;
const quickMaskArmed =
    quickMaskActive && selected?.type === "image" && !selectedImageMutationLocked;
const historyBrushArmed =
    historyBrushActive && selected?.type === "image" && !selectedImageMutationLocked;
  // 퍼펫 워프 무장(이미지 요소 선택 + 모드 on) — crop과 동일한 정책(무장 중 다른 스테이지
  // 제스처·요소 드래그/선택 전환을 막는다).
const puppetWarpArmed =
    puppetWarpActive && selected?.type === "image" && !selectedImageMutationLocked;
  const contextMenuEl = contextMenu.elId ? (elementById.get(contextMenu.elId) ?? null) : null;
  const { linked3dRender, shared3dStage } = activePage;
  const resolveBg3dEditSource = useCallback((element: El | null) =>
    studioBg3dLayerEditSource(element, { linked3dRender, shared3dStage }, elements), [linked3dRender, shared3dStage, elements]);
  // Referentially stable so the memoized inspector child doesn't re-render on unrelated commits.
  const selectedBg3dEditSource = useMemo(
    () => resolveBg3dEditSource(selected),
    [selected, resolveBg3dEditSource]
  );
  const selectedLinked3dReview = useMemo(
    () => deriveStudioSelectedLinked3dReview({
      selected, elements, selectedBg3dEditSource, linked3dRender: activePage.linked3dRender,
    }),
    [activePage.linked3dRender, elements, selected, selectedBg3dEditSource]
  );
  const contextMenuBg3dEditSource = resolveBg3dEditSource(contextMenuEl);
  // Auto-coach only while the page is still idle. Late work/autosave hydration must not
  // cover the canvas after the artist already placed content or operated any Studio control
  // while the lazy coach/preferences were still loading. The eager interaction guard records
  // that intent through the normal dismissal/revision fence; an explicit File > Quick start
  // command still wins.
  // `tool !== "draw"` 는 빠졌다: 새 문서가 그리기로 열리는 이상 그 조건은 코치를 아예 못 보게
  // 만들고, 비모달 카드는 그리기와 공존한다(첫 pointerdown 에 스스로 비킨다).
  const showQuickStart = !canvasOnlyMode && !quickComicOpen && (
    quickStartOpen ||
    (uiBooleanPreferencesReady
      && projectBackupUnavailableReason === null
      && !quickStartDismissed
      && elements.length === 0
      && (quickStartYielded
        || (uiDensityMode !== "focus"
          && !menu)))
  );

  // 삭제된 요소의 노드 참조가 nodeRefs에 남지 않도록 정리(누수 방지).
  useEffect(() => {
    const ids = new Set(elements.map((e) => e.id));
    for (const id of Object.keys(nodeRefsRef.current)) {
      if (!ids.has(id)) delete nodeRefsRef.current[id];
    }
  }, [elements]);

  // 내보내기·게시 캡처가 시작되면 마스터 편집 모드를 자동 종료한다 — 캡처 화면은 항상
  // "페이지 요소 + 마스터 합성"이어야 하고, 마스터 편집 화면(고스트 포함)이 찍히면 안 된다.
  useEffect(() => {
    if (isExporting) setMasterEditMode(false);
  }, [isExporting, setMasterEditMode]);

  // Source hydration must not refetch when render-local sidecar editing commands change.
  const hydrateSourceSidecarsFromEffect = useEffectEvent(hydrateStudioSidecarSource);

  const [sourceHydrationAttempt, setSourceHydrationAttempt] = useState(0);
  const [workHydrationError, setWorkHydrationError] = useState<string | null>(null);
  const retrySourceHydration = useCallback(() => {
    setSourceHydrationAttempt((attempt) => attempt + 1);
  }, []);

  // 기존 작품 로드 또는 리믹스 대상 로드.
  useEffect(() => {
    // Route/server hydration establishes a different document authority than a downloaded JSON.
    // Clear before either the empty-draft or remote-document branch can become exportable.
    studioProjectDocumentSessionRef.current = null;
    const targetId = workId || remixId;
    setWorkHydrationError(null);
    if (!targetId) {
      setSharedDocumentScope(null);
      setLoadedWork(null);
      setWorkHydrationFailed(false);
      setWorkHydrationUnsupportedFormat(false);
      setWorkHydrated(true);
      setDocumentReloadRequired(false);
      return;
    }
    const resolvedTargetId = targetId;
    setWorkHydrated(false);
    setWorkHydrationFailed(false);
    setWorkHydrationUnsupportedFormat(false);
    setSharedDocumentScope(null);
    setLoadedWork(null);
    setError(linked3dCloudSaveRecoveryNoticeRef.current);
    setSharedDocumentNotice(null);
    // ready는 공개 UI 표시 시점이다. 문서 loader는 정본 세션 확인 결과를 별도로 기다린다.
    // pending identity로 private workId를 public getWork에 전달하지 않는다.
    if (!studioAuthReady) return;
    let alive = true;
    const controller = new AbortController();
    void loadStudioDocumentSource({
      workId, authScopeKey: workAuthScopeKey, signal: controller.signal, targetId: resolvedTargetId, remixId,
      isCurrent: () => alive && !controller.signal.aborted,
      unavailableMessage: translateNow("studio.hostStatus.workLoadFailed", "원고를 불러오지 못했어요."),
    })
      .then(async (source) => {
        if (!alive || controller.signal.aborted || !source) return;
        const { work: w, remixAuthorName, shared, detail } = source;
        if (!isStudioCuttoonSourceFormat(w.format)) {
          setWorkHydrationFailed(true);
          setWorkHydrationUnsupportedFormat(true);
          setError(translateNow("studio.hostStatus.uploadWorkEditorBlocked", "업로드형 작품은 컷툰 편집기로 열 수 없어요. 업로드 편집 화면에서 수정해 주세요."));
          return;
        }
        const doc = w.doc as {
          elements?: El[];
          bg?: string;
          bgGrad?: string[] | null;
          height?: number;
          webtoonTheme?: "classic" | "soft" | "vivid";
          pagesList?: PageState[];
          currentPageId?: string;
          panelGutter?: number;
          master?: unknown; // 문서 마스터(공통 요소) — studio-master-page 옵셔널 규약(과거 문서 미존재 허용).
          characterBible?: unknown;
          writerRoom?: unknown;
          aiProvenance?: unknown;
          comments?: unknown;
          releaseSchedule?: unknown;
          publicationAnalytics?: unknown;
          referenceBoard?: unknown;
          publishPack?: unknown;
        };
        const [normalizedReleaseSchedule, normalizedPublicationAnalytics, writerRoomRuntime] = await Promise.all([
          remixId ? Promise.resolve(createEmptyStudioReleaseScheduleSnapshot()) : normalizeStudioReleaseScheduleDeferred(doc?.releaseSchedule),
          remixId ? Promise.resolve(createEmptyStudioPublicationAnalyticsSnapshot()) : normalizeStudioPublicationAnalyticsDeferred(doc?.publicationAnalytics),
          loadStudioWriterRoomRuntime(),
        ]);
        // Optional sidecars settle before the single hydration mutation; route teardown invalidates every result before React state.
        if (!alive || controller.signal.aborted) return;
        const parsedProject = await readStudioCreatorWorkProject(w, resolvedTargetId, controller.signal);
        const hasLinked3dRender = parsedProject.pagesList.some((page) => page.linked3dRender !== undefined || page.bg3dLtBundles !== undefined);
        if (remixId && hasLinked3dRender) {
          setWorkHydrationFailed(true);
          setError(
            "연결형 3D 작품은 pass provenance를 새 리믹스에 원자 승계할 수 없어서 열지 않았어요.",
          );
          return;
        }
        const hydratedProject = hasLinked3dRender
          ? await import("./workspace/linked-3d-pass-cloud-project")
              .then(({ hydrateStudioLinked3dPassCloudProject }) =>
                hydrateStudioLinked3dPassCloudProject({
                  workId: resolvedTargetId,
                  project: parsedProject,
                  signal: controller.signal,
                  // The cloud bridge installs verified OPFS bytes and owner refs before it returns
                  // this exact canonical object. A route/auth teardown rejects the apply without
                  // exposing locator-only pages to React.
                  apply: (candidate) => alive && !controller.signal.aborted
                    ? candidate
                    : false,
                }))
          : parsedProject;
        if (!alive || controller.signal.aborted) return;
        // 서버 원고를 교체할 때 검수 핀 복귀와 비동기 편집의 이전 원고 참조를 만료한다.
        setScrollPreviewDocumentEpoch((epoch) => epoch + 1);
        const hydrationGeneration = collaborationAccessRef.current;
        studioRevisionProjectGenerationRef.current += 1;
        collaborationAccessRef.current = {
          ...hydrationGeneration,
          documentGeneration: hydrationGeneration.documentGeneration + 1,
        };
        if (shared && workAuthScopeKey && workId) {
          setSharedDocumentScope({ authScopeKey: workAuthScopeKey, workId, value: shared });
        }
        setLoadedWork(detail);
        // 리믹스는 새 작품으로 저장되는 별개 문서라 원본의 컷별 연출(fx) 설정을 승계하지 않는다.
        if (remixId) {
          setTitleState(w.title + " (리믹스)");
          setDescriptionState(
            `이 작품은 ${remixAuthorName} 작가님의 '${w.title}' 작품을 리믹스(이어서 편집)한 작품이에요.\n\n${w.description}`
          );
          const rawTags = w.tags ?? [];
          const combinedTags = rawTags.includes("리믹스") ? rawTags : [...rawTags, "리믹스"];
          setTagsTextState(combinedTags.join(", "));
        } else {
          setTitleState(w.title);
          setDescriptionState(w.description);
          setTagsTextState((w.tags ?? []).join(", "));
        }
        advancedFillRunIdRef.current += 1;
        advancedFillAbortRef.current?.abort();
        advancedFillAbortRef.current = null;
        advancedFillTapGestureRef.current = null;
        advancedFillTapPayloadRef.current = null;
        advancedFillTouchPanRef.current = null;
        setAdvancedFillActive(false);
        setAdvancedFillBusy(false);
        setAdvancedFillPreview(null);
        setAdvancedFillStatus(null);
        const hydratedPages = hydratedProject.pagesList as PageState[];
        pagesHistoryCommandJournalRef.current?.rebase({
          pages: hydratedPages,
          historyIndex: 0,
        });
        // 서버 프로젝트 로드는 히스토리를 통째로 갈아치운다 — 통합 저널도 처음부터 다시 시작한다.
        // 이웃 줄들과 같은 이유로 안정적인 raw setter/ref 만 쓴다(렌더마다 새로 만들어지는
        // 컴포넌트 함수를 부르면 이 effect 의 deps 가 매 렌더 무효화된다).
        const freshJournal = createStudioHistoryJournal<
          StudioCharacterBible,
          StudioWriterRoomDocument
        >();
        commitStudioHistoryJournal(freshJournal);
        resetStudioHistoryRetention();
        setPagesHistoryState([hydratedPages]);
        setPagesHiState(0);
        setCurrentPageId(
          hydratedProject.currentPageId &&
          hydratedPages.some((page) => page.id === hydratedProject.currentPageId)
            ? hydratedProject.currentPageId
            : hydratedPages[0].id
        );
        // 문서 마스터(공통 요소) — 과거 문서(master 미존재)는 빈 마스터로(하위호환). 리믹스도 마스터를 승계한다.
        setMasterState(normalizeDocumentMaster(doc?.master) as DocumentMaster<El>);
        // 로드는 문서 변경 게이트 밖에서 raw setter 로 수화한다(저널 항목도 남기지 않는다).
        // ref 까지 함께 옮겨야 같은 태스크의 첫 사이드카 편집이 낡은 `before` 를 기록하지 않는다.
        const hydratedCharacterBible = normalizeStudioCharacterBible(doc?.characterBible);
        const hydratedWriterRoom = remixId
          ? writerRoomRuntime.createEmptyStudioWriterRoomDocument()
          : writerRoomRuntime.normalizeStudioWriterRoomDocument(doc?.writerRoom);
        hydrateSourceSidecarsFromEffect({
          characterBible: hydratedCharacterBible,
          writerRoom: hydratedWriterRoom,
        });
        setAiProvenanceState(
          remixId
            ? resetStudioAiProvenanceForRemix()
            : recoverInterruptedStudioAiOperations(
                normalizeStudioAiProvenanceDocument(doc?.aiProvenance)
              )
        );
        setStudioCommentsState(
          remixId ? createEmptyStudioCommentsDocument() : normalizeStudioCommentsDocument(doc?.comments)
        );
        setReleaseScheduleState(
          remixId
            ? createEmptyStudioReleaseScheduleSnapshot()
            : normalizedReleaseSchedule
        );
        setPublicationAnalyticsState(normalizedPublicationAnalytics);
        const hydratedReferenceBoard = remixId
          ? createDefaultStudioReferenceBoardDocument()
          : normalizeStudioReferenceBoardDocument(hydratedProject.referenceBoard);
        referenceBoardLatestRequestedRef.current = hydratedReferenceBoard;
        setReferenceBoardState(hydratedReferenceBoard);
        if (doc?.webtoonTheme) setWebtoonThemeState(doc.webtoonTheme);
        if (doc?.panelGutter) setPanelGutterState(doc.panelGutter);
        const publishPack = normalizeStudioPublishPackSettings(doc?.publishPack);
        setPublishProfileState(publishPack.profile);
        setPublishAiUsageState(publishPack.aiUsage);
        setPublishAiDisclosureState(publishPack.disclosure);
        setPublishComplianceState(
          remixId ? normalizeStudioPublishCompliance(undefined) : publishPack.compliance
        );
        setPublishPackageSettingsState(publishPackageSettingsFromPack(doc?.publishPack));
        setPublishPackageCreditsState(
          remixId ? "" : publishPackageCreditsFromPack(doc?.publishPack)
        );
        setWorkHydrated(true);
      })
      .catch((e) => {
        if (!alive || controller.signal.aborted) return;
        setWorkHydrationFailed(true);
        const message = e instanceof Error ? e.message : translateNow("studio.hostStatus.workLoadFailed", "원고를 불러오지 못했어요.");
        setWorkHydrationError(message);
        setError(message);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [
    advancedFillAbortRef,
    advancedFillRunIdRef,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillTouchPanRef,
    collaborationAccessRef,
    commitStudioHistoryJournal,
    pagesHistoryCommandJournalRef,
    referenceBoardLatestRequestedRef,
    remixId,
    resetStudioHistoryRetention,
    setAiProvenanceState,
    setCurrentPageId,
    setDocumentReloadRequired,
    setMasterState,
    setPagesHiState,
    setPagesHistoryState,
    setPublicationAnalyticsState,
    setReferenceBoardState,
    setReleaseScheduleState,
    setSharedDocumentScope,
    setStudioCommentsState,
    setWorkHydrated,
    setWorkHydrationFailed,
    setWorkHydrationUnsupportedFormat,
    sourceHydrationAttempt,
    studioAuthReady,
    studioProjectDocumentSessionRef,
    studioRevisionProjectGenerationRef,
    workAuthScopeKey,
    workId,
  ]);

  // 시리즈·챌린지 딥링크로 들어온 경우 게시 맥락 배너를 채운다.
  useEffect(() => runStudioLoadPublishContextEffect({
    publishContextSeriesId, publishContextChallengeId, setPublishContext,
  }), [publishContextChallengeId, publishContextSeriesId]);

  useStudioMenuAssetLoader(buildStudioMenuAssetLoaderEntries({
    menu, panelLayoutPresetsLength: panelLayoutPresets.length,
    sceneTemplatePacksLoaded: Boolean(sceneTemplatePacks), sfxPacksLoaded: Boolean(sfxPacks),
    studioBgSceneAssetsLoaded, studioStickerAssetsLoaded, studioEmeresAssetsLoaded,
    setPanelLayoutsLoading, setPanelLayoutsError, setPanelLayoutPresets,
    setSceneTemplatesLoading, setSceneTemplatesError, setSceneTemplatePacks,
    setSfxLoading, setSfxError, setSfxPacks,
    setStudioBgSceneAssetsLoading, setStudioBgSceneAssetsError, setStudioBgSceneAssetsLoaded,
    setStudioStickerAssetsLoading, setStudioStickerAssetsError, setStudioStickerAssetsLoaded,
    setStudioEmeresAssetsLoading, setStudioEmeresAssetsError, setStudioEmeresAssetsLoaded,
    setStudioOptionalAssets,
    loadBgScenes: () => Promise.all([import("./studio-bg-scenes"), import("./workspace/bg-scenes-extra")]),
    loadStickerAssets: () => Promise.all([import("./workspace/fx-assets"), import("./workspace/creature-stickers"), import("./workspace/prop-stickers")]),
    errorMessages: {
      panelLayouts: t("studio.hostStatus.panelLayoutsLoadFailed", "컷 레이아웃을 불러오지 못했어요."),
      sceneTemplates: t("studio.hostStatus.sceneTemplatesLoadFailed", "장면 템플릿을 불러오지 못했어요."),
      sfxPresets: t("studio.hostStatus.sfxPresetsLoadFailed", "효과음 프리셋을 불러오지 못했어요."),
      bgScenes: t("studio.hostStatus.bgScenesLoadFailed", "배경 씬을 불러오지 못했어요."),
      stickerAssets: t("studio.hostStatus.stickerAssetsLoadFailed", "스티커 소재를 불러오지 못했어요."),
      emeresFrames: t("studio.hostStatus.emeresFramesLoadFailed", "이메레스 틀을 불러오지 못했어요."),
    },
  }));

  useStudioDocumentFontLoading({ elements, stageRef });

  // 커스텀 에셋 라이브러리 CRUD — 목록 하이드레이션(세대 펜싱), 큐잉된 저장/삭제/이름 변경,
  // 업로드·삭제 핸들러는 studio-cuttoon-editor/studio-asset-library-mutations.ts 로 추출됐다.
  // 팩토리는 훅이 아니라 react-compiler 컴파일 경계 밖이며, 이 렌더의 ref·setter 를 그대로 주입해
  // 추출 전과 동일한 클로저를 만든다. 네 개의 세대·꼬리 ref 는 값이 아니라 ref 로 넘어가 하이드레이션
  // 펜싱(assetHydrationGenerationRef)과 변이 직렬화(assetMutationTailRef) 계약이 그대로 유지된다.
  const {
    loadAssetsList, saveStudioAssetMutation, deleteStudioAssetMutation, renameStudioAssetMutation, onUploadAsset, onDeleteAsset,
  } = createStudioAssetLibraryMutations({
    assetHydrationGenerationRef,
    assetMemoryModeRef,
    assetMutationGenerationRef,
    assetMutationTailRef,
    assetsRef,
    editorMountedRef,
    removeAssetFavorite,
    replaceStudioAssets,
    setAssetStorageState,
    setAssetsLoaded,
    setAssetsLoading,
    setError,
  });

  const loadAssetsListFromEffect = useEffectEvent(loadAssetsList);

  useEffect(() => {
    if (menu === "asset") {
      void loadAssetsListFromEffect();
    }
  }, [menu]);

  // 에셋 라이브러리 고도화 상태 및 함수
  const [assetSearchQuery, setAssetSearchQuery] = useState("");
  const [assetSortOrder, setAssetSortOrder] = useState<StudioAssetSortOrder>("newest");
  const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
  const [renamingAssetName, setRenamingAssetName] = useState("");
  const [assetPrompt, setAssetPrompt] = useState("");
  const [assetPromptName, setAssetPromptName] = useState("");
  const [assetPromptSize, setAssetPromptSize] = useState<GeneratedAssetSize>("1024x1024");
  const [assetPromptQuality, setAssetPromptQuality] = useState<GeneratedAssetQuality>("medium");
  const [assetGenerating, setAssetGenerating] = useState(false);
  // 생성형 AI 최초 사용 고지 모달(정책 필수). 미확인 상태에서 '생성'을 누르면 먼저 띄운다.
  const [aiNoticeOpen, setAiNoticeOpen] = useState(false);
  // AI 어시스트(BYOK) — studio-ai-client.ts 통합 상태. aiSettings는 이 컴포넌트가 유일하게 소유하는
  // "단일 진실 공급원"이다 — 설정/배경/채색 패널 셋 다 이 값을 prop으로만 받는다. 각 패널이 마운트
  // 시점에 localStorage를 개별로 읽게 하면, 같은 "AI 어시스트" 팝오버 안에서 설정 패널에 방금 입력한
  // 키를 배경 생성 패널이 못 보는 stale-read 문제가 생긴다(둘 다 menu==="aiAssist"가 될 때 함께
  // 마운트되므로, prop 갱신만이 유일하게 신뢰할 수 있는 전파 경로다). BYOK 비밀은 탭 세션에만
  // 유지하고, 과거 localStorage 값은 한 번 읽은 뒤 즉시 제거한다.
  const unifiedAi = useUserAi();
  const aiSettings: StudioAiSettings = userAiLegacySettings(unifiedAi.configuration), personalImageRoute = studioPersonalImageRoutes(unifiedAi.configuration)[0], personalImageAi = personalImageRoute !== undefined, imageAiSettings: StudioAiSettings = personalImageRoute ?? aiSettings;
  const [serverAiStatus, setServerAiStatus] = useState<StudioServerAiStatus | null>(null);
  const [serverAiProvider, setServerAiProviderState] =
    useState<StudioServerAiProviderPreference>("auto");
  const serverAiProviderRef = useRef(serverAiProvider);
  const serverAiProviderUserRevisionRef = useRef(0);
  serverAiProviderRef.current = serverAiProvider;
  useEffect(() => {
    let cancelled = false;
    const revisionAtStart = serverAiProviderUserRevisionRef.current;
    void acquireProductStudioUiPreferencesRepository()
      .then(async (repository) => {
        const loaded = await repository.loadServerAiProvider();
        if (cancelled) return;
        if (serverAiProviderUserRevisionRef.current === revisionAtStart) {
          serverAiProviderRef.current = loaded;
          setServerAiProviderState(loaded);
          return;
        }
        await repository.saveServerAiProvider(serverAiProviderRef.current);
      })
      .catch(() => {
        if (!cancelled) setAppSettingsPersistenceState("session-only");
      });
    return () => {
      cancelled = true;
    };
  }, [setAppSettingsPersistenceState]);
  useEffect(() => {
    const controller = new AbortController();
    void getStudioServerAiStatus(controller.signal)
      .then(setServerAiStatus)
      .catch(() => setServerAiStatus(null));
    return () => controller.abort();
  }, []);
  const textAiTransport: StudioTextAiTransport = { mode: "server", provider: serverAiProvider };
  const textAiConfigured = isStudioTextAiConfigured(aiSettings, textAiTransport);
  const [writerRoomAiDirection, setWriterRoomAiDirection] = useState("");
  const [writerRoomAiBusy, setWriterRoomAiBusy] = useState(false);
  const [writerRoomAiError, setWriterRoomAiError] = useState<string | null>(null);
  const [writerRoomAiReview, setWriterRoomAiReview] = useState<{
    stage: StudioWriterRoomStage;
    rationale: string;
    draft: unknown;
    textProvenance: StudioTextAiProvenance;
  } | null>(null);
  const writerRoomAiAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => writerRoomAiAbortRef.current?.abort(), []);
  const configuredServerAiProviders = useMemo(
    () => (serverAiStatus?.providers ?? []).filter((provider) => provider.configured),
    [serverAiStatus]
  );
  const activeServerAiProviderLabel = resolveActiveServerAiProviderLabel(serverAiProvider, serverAiStatus);
  function updateServerAiProvider(next: StudioServerAiProviderPreference) {
    serverAiProviderUserRevisionRef.current += 1;
    serverAiProviderRef.current = next;
    setServerAiProviderState(next);
    void acquireProductStudioUiPreferencesRepository()
      .then((repository) => repository.saveServerAiProvider(next))
      .catch(() => setAppSettingsPersistenceState("session-only"));
  }
  function updateAiSettings(next: StudioAiSettings) {
    saveStudioAiSettings(undefined, next);
  }
  const aiOperationSequenceRef = useRef(0);
  function nextStudioAiOperationId(scope: string): string {
    aiOperationSequenceRef.current += 1;
    const entropy = globalThis.crypto?.randomUUID?.()
      ?? `session-${aiOperationSequenceRef.current.toString(36)}`;
    return `${scope}-${entropy}`.slice(0, 120);
  }
  function pendingTextAiProviderContext() {
    return studioTextAiProviderContext(aiSettings, textAiTransport, null);
  }
  function beginTrackedStudioAiOperation(
    scope: string,
    input: Omit<StudioAiPendingOperationInput, "id">
  ): string {
    const operationId = nextStudioAiOperationId(scope);
    if (collaborationAccessRef.current.locked || !editorMountedRef.current) return operationId;
    setAiProvenanceOperationState((current) =>
      recordPendingStudioAiOperation(current, { ...input, id: operationId })
    );
    return operationId;
  }
  function settleTrackedStudioAiOperation(
    operationId: string,
    result: StudioAiObservableResult,
    options: SettleStudioAiOperationOptions = {}
  ) {
    if (collaborationAccessRef.current.locked || !editorMountedRef.current) return;
    setAiProvenanceOperationState((current) =>
      settleStudioAiOperation(current, operationId, result, options)
    );
  }
  function settleTrackedTextAiOperation(
    operationId: string,
    result: StudioAiObservableResult,
    textProvenance?: StudioTextAiProvenance,
    aborted = false,
  ) {
    settleTrackedStudioAiOperation(operationId, result, buildStudioTextAiSettlementOptions(textProvenance, aborted));
  }
  async function requestWriterRoomAiDraft(stage: StudioWriterRoomStage) {
    await runStudioWriterRoomAiDraft({
      stage, collaborationLocked: collaborationAccessRef.current.locked, collaborationLockMessage, busy: writerRoomAiBusy,
      textAiConfigured, aiSettings, textAiTransport, writerRoom, characterBible, direction: writerRoomAiDirection,
      abortRef: writerRoomAiAbortRef, captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      pendingProvider: pendingTextAiProviderContext, beginTrackedOperation: beginTrackedStudioAiOperation,
      settleTextOperation: settleTrackedTextAiOperation, setBusy: setWriterRoomAiBusy, setError: setWriterRoomAiError,
      setReview: setWriterRoomAiReview,
    });
  }
  async function applyWriterRoomAiReview() {
    await runStudioApplyWriterRoomAiReview({
      writerRoomAiReview, collaborationDocumentLocked, writerRoomAiBusy,
      captureStudioMutationTicket, canApplyStudioMutation, setWriterRoomAiBusy,
      setWriterRoom, setSharedDocumentNotice, setWriterRoomAiReview, setWriterRoomAiError,
      toolsLoadFailedMessage: t("studio.hostStatus.writerRoomToolsLoadFailed", "작가실 적용 도구를 불러오지 못했어요. 다시 시도해 주세요."),
    });
  }
  function cancelWriterRoomAi() { writerRoomAiAbortRef.current?.abort(); }
  function applyWriterRoomCanvasPlan() {
    runStudioApplyWriterRoomCanvasPlan({
      writerRoomCanvasPlan, pages, activePageId: activePage.id, buildAndInsertWriterRoomPages,
      commitPages, setCurrentPageId, setSelectedId, setMarqueeIds, setMasterEditMode,
      setTool, setError, setWriterRoomOpen,
      connectionErrorMessage: t("studio.hostStatus.cutPlanConnectionError", "컷 플랜의 연결 오류를 먼저 해결한 뒤 새 페이지를 만들어 주세요."),
      safetyCheckFailedMessage: t("studio.hostStatus.cutPlanSafetyCheckFailed", "컷 플랜을 페이지로 만드는 중 안전 검증에 실패했어요. 컷 연결을 확인한 뒤 다시 시도해 주세요."),
    });
  }
  const [aiBgPrompt, setAiBgPrompt] = useState("");
  const [aiBgSize, setAiBgSize] = useState<StudioAiImageSize>(DEFAULT_STUDIO_AI_IMAGE_SIZE);
  const [aiBgBusy, setAiBgBusy] = useState(false);
  const [aiBgError, setAiBgError] = useState<string | null>(null);
  /** Tabbed AI assist hub — which tool card is open. */
  const [aiAssistTool, setAiAssistTool] = useState<StudioAiAssistToolId>("background");
  const [aiRecentPrompts, setAiRecentPrompts] = useState<StudioAiRecentPromptsState>(() =>
    loadStudioAiRecentPrompts(globalThis.sessionStorage)
  );
  useEffect(() => {
    // Prompt text is session-private. Do not migrate the former persistent key.
    try {
      globalThis.localStorage.removeItem(STUDIO_AI_RECENT_PROMPTS_KEY);
    } catch {
      // Storage denial must not block AI Assist.
    }
  }, []);
  /** Composition panel draft (lifted so hub presets can fill it). */
  const [aiCompositionDraft, setAiCompositionDraft] = useState("");
  const [aiColorizePrompt, setAiColorizePrompt] = useState("파스텔톤 웹툰 셀 채색, 부드러운 그림자와 하이라이트");
  const [aiColorizeBusy, setAiColorizeBusy] = useState(false);
  const [aiColorizeError, setAiColorizeError] = useState<string | null>(null);
  // 채색 후보·맥락 노트·참조 첨부 배선 상태. 후보는 모으는 동안 patchEl을
  // 하지 않고, 확정 시에만 단일 채색과 같은 적용 경로로 src를 교체한다.
  const [aiColorizeCandidateSession, setAiColorizeCandidateSession] = useState(() =>
    createColorizeCandidateSession(),
  );
  const [aiColorizeCandidateTarget, setAiColorizeCandidateTarget] = useState<StudioColorizeTarget | null>(null);
  const aiColorizeAbortRef = useRef<AbortController | null>(null);
  const aiColorizeCandidateProvenanceRef = useRef(
    new Map<string, ReturnType<typeof captureStudioAiGeneratedAssetProvenance>>(),
  );
  const [aiContextNote, setAiContextNote] = useState(() => {
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        return loadContextNote(globalThis.localStorage, workId ?? "local");
      }
    } catch {
      // 저장소 접근 실패는 빈 노트로 폴백한다.
    }
    return createContextNote(workId ?? "local");
  });
  const [aiReferenceAttachments, setAiReferenceAttachments] = useState<
    readonly StudioAiReferenceAttachment[]
  >([]);
  const [aiReferenceWarnings, setAiReferenceWarnings] = useState<readonly string[]>([]);
  // 캐릭터 일관성 생성(젠툰 벤치마크) — "기준 캐릭터"는 별도 상태로 들고 있지 않는다. 캔버스에서
  // 선택된 요소(selected)가 이미지 타입인지를 그 순간의 파생값으로만 판단한다(다른 요소를 선택하면
  // 자동으로 최신 기준 캐릭터로 바뀜 — 별도 "고정" 상태가 stale해질 여지를 원천 차단).
  const [aiCharacterPrompt, setAiCharacterPrompt] = useState("");
  const [aiCharacterBusy, setAiCharacterBusy] = useState(false);
  const [aiCharacterError, setAiCharacterError] = useState<string | null>(null);
  // 대사/나레이션 제안 — 결과가 텍스트라 AI 최초 사용 고지(runWithAiNotice) 대상이 아니다
  // (StudioAiCompositionPanel과 동일한 판단 근거). includeContext 기본값을 true로 둔 이유: 이미
  // 대사가 있는 페이지에서 이 기능을 쓰는 사람은 대개 "이어지는 톤"을 원할 확률이 높고, 대사가 아직
  // 없는 페이지에선 hasContext=false라 체크박스 자체가 안 보여 어차피 무해하다.
  const [aiDialogueSuggestSituation, setAiDialogueSuggestSituation] = useState("");
  const [aiDialogueSuggestIncludeContext, setAiDialogueSuggestIncludeContext] = useState(true);
  const [aiDialogueSuggestBusy, setAiDialogueSuggestBusy] = useState(false);
  const [aiDialogueSuggestError, setAiDialogueSuggestError] = useState<string | null>(null);
  const [aiDialogueSuggestCandidates, setAiDialogueSuggestCandidates] = useState<DialogueSuggestionCandidate[] | null>(
    null
  );
  const [aiDialogueSuggestLockedTarget, setAiDialogueSuggestLockedTarget] =
    useState<StudioAiDialogueLockedTarget | null>(null);
  const aiBgAbortRef = useRef<AbortController | null>(null);
  const aiCharacterAbortRef = useRef<AbortController | null>(null);
  const aiDialogueSuggestAbortRef = useRef<AbortController | null>(null);
  const aiPaletteSuggestAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    for (const ref of [aiBgAbortRef, aiColorizeAbortRef, aiCharacterAbortRef, aiDialogueSuggestAbortRef, aiPaletteSuggestAbortRef]) {
      ref.current?.abort();
      ref.current = null;
    }
  }, []);
  // 색상 팔레트 추천 — 결과가 색상 데이터(hex+용도 설명)라 대사/나레이션 제안과 동일한 이유로 AI 최초
  // 사용 고지(runWithAiNotice) 대상이 아니다. "저장"은 아래 saveSuggestedPaletteToLibrary에서
  // 패널과 동일한 V12 SQLite repository로 들어가며, 다음에 스타일 탭을 열 때 그 권위를 읽는다.
  const [aiPaletteSuggestMood, setAiPaletteSuggestMood] = useState("");
  const [aiPaletteSuggestBusy, setAiPaletteSuggestBusy] = useState(false);
  const [aiPaletteSuggestError, setAiPaletteSuggestError] = useState<string | null>(null);
  const [aiPaletteSuggestion, setAiPaletteSuggestion] = useState<PaletteSuggestion | null>(null);
  const [aiPaletteSuggestSavedMsg, setAiPaletteSuggestSavedMsg] = useState<string | null>(null);
  const aiPaletteSaveGenerationRef = useRef(0);
  // 시나리오 자동 생성(투닝/투툰/WeToon 벤치마크, docs/studio-competitor-features.md §4 로드맵) — 별도
  // 전체화면 모달(StudioScenarioAutoLayoutPanel)로 열린다. aiAssist 팝오버의 다른 AI 기능들과 달리
  // 여러 장면을 순차 생성해 시간이 걸리고 미리보기 그리드가 필요해 320px 팝오버에 넣지 않는다.
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [scenarioStoryText, setScenarioStoryText] = useState("");
  const [scenarioSceneCountHint, setScenarioSceneCountHint] = useState<number | undefined>(undefined);
  const [scenarioApplyTarget, setScenarioApplyTarget] = useState<"current-page" | "new-page">("current-page");
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioStageLabel, setScenarioStageLabel] = useState<string | null>(null);
  const [scenarioProgress, setScenarioProgress] = useState<{ done: number; total: number } | null>(null);
  const [scenarioError, setScenarioError] = useState<string | null>(null);
  // 장면 분할이 끝나면 채워진다. 이미지 생성은 검토 뒤 별도 단계라 items는 텍스트 초안만 가진 채로도
  // 유효하다. characterDescription은 이후 일괄/단일 이미지 생성 시 첫 기준 이미지를 만들 때 재사용한다.
  const [scenarioResult, setScenarioResult] = useState<{ comicContext?: StudioAiComicComposerHandoff["comicContext"];
    items: ScenarioPreviewItem[];
    nextCanvasH: number;
    characterDescription: string;
    textAiProvenance: StudioTextAiProvenance | null;
  } | null>(null);
  const [scenarioRegeneratingIndex, setScenarioRegeneratingIndex] = useState<number | null>(null);
  // 루프 경계의 협조적 취소 플래그 + 현재 네트워크 요청을 즉시 끊는 AbortController. 텍스트 장면 설계,
  // 일괄 이미지, 단일 재생성은 상호배타라 컨트롤러 하나만 소유하면 된다.
  const scenarioCancelRef = useRef(false);
  const scenarioAbortControllerRef = useRef<AbortController | null>(null);
  function beginScenarioRequest(): AbortController {
    scenarioAbortControllerRef.current?.abort();
    const controller = new AbortController();
    scenarioAbortControllerRef.current = controller;
    return controller;
  }
  function finishScenarioRequest(controller: AbortController): void {
    if (scenarioAbortControllerRef.current === controller) scenarioAbortControllerRef.current = null;
  }
  useEffect(() => () => scenarioAbortControllerRef.current?.abort(), []);
  useEffect(() => {
    if (scenarioOpen) void loadAssetsListFromEffect();
  }, [scenarioOpen]);
  // 생성형 AI 최초 사용 고지의 "확인 후 실행할 동작" — acknowledgeAiNotice가 확인 시 이 ref를
  // 실행한다. 기존엔 onGenerateAsset()만 하드코딩돼 있었는데, AI 배경 생성/자동 채색도 같은 고지를
  // 타야 해서 일반화한다.
  const aiNoticePendingActionRef = useRef<(() => void) | null>(null);
  // 생성형 AI 콘텐츠를 만드는 동작(이미지 생성/편집) 전부가 이 게이트를 통과한다 — 최초 1회만
  // 고지하고, 이후엔 SQLite/OPFS에 저장된 확인 상태로 바로 실행한다. 사용자가 고지 모달을 취소하면 아무 일도
  // 일어나지 않는다(pending ref가 조용히 버려짐 — busy 상태를 미리 세팅하지 않았으므로 "취소했는데
  // 계속 로딩 스피너가 도는" 문제가 없다).
  function runWithAiNotice(action: () => void) {
    if (collaborationAccessRef.current.locked || documentSaveInFlightRef.current) {
      setError(collaborationLockMessage());
      return;
    }
    if (!aiNoticeAcknowledgedRef.current) {
      aiNoticePendingActionRef.current = action;
      setAiNoticeOpen(true);
      return;
    }
    action();
  }

  async function handleRenameAsset(id: string) {
    if (!renamingAssetName.trim()) return;
    try {
      await renameStudioAssetMutation(id, renamingAssetName);
      setRenamingAssetId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("studio.hostStatus.assetRenameFailed", "소재 이름 변경 실패"));
    }
  }

  async function onGenerateAsset() {
    runStudioOnGenerateAsset({
      assetPrompt, assetGenerating, studioAuthUserId, aiSettings, setError,
      runWithAiNotice, executeGenerateAsset,
      freeImageAvailable: serverAiStatus?.images?.configured === true,
      apiKeyRequiredMessage: t("studio.hostStatus.apiKeyRequired", "설정에서 사용자 API 키를 등록한 뒤 다시 시도해 주세요."),
    });
  }
  async function executeGenerateAsset(prompt: string) {
    if (collaborationAccessRef.current.locked) return;
    // 개인 이미지 키가 있으면 그 키만 쓰고, 없으면 하루 장수가 정해진 서버 무료 이미지 AI만 쓴다(운영자 유료 경로 없음).
    const useFreeImage = !personalImageAi;
    if (useFreeImage && serverAiStatus?.images?.configured !== true) {
      setError(t("studio.hostStatus.apiKeyRequired", "설정에서 사용자 API 키를 등록한 뒤 다시 시도해 주세요."));
      return;
    }
    const mutationTicket = captureStudioMutationTicket();
    const insertionPlacement = nextAssetInsertionPlacement();
    const provider = useFreeImage
      ? studioFreeImageAiProviderContext(serverAiStatus?.images?.model)
      : studioImageAiProviderContext(imageAiSettings);
    const requestProvenance = captureStudioAiGeneratedAssetProvenance(provider, "generated");
    const { prompt: providerPrompt, size: aiImageSize } = buildStudioAiAssetImageRequest(
      prompt, assetPromptSize, assetPromptQuality,
    );
    setAssetGenerating(true);
    setError(null);
    let operationId: string | null = null;
    try {
      operationId = beginTrackedStudioAiOperation("asset-image", {
        kind: "image",
        task: "image-other",
        provider: provider.provider,
        model: provider.model,
        transport: provider.transport,
        promptVersion: 1,
        prompt: providerPrompt,
        target: { pageId: activePage.id },
        requestedSize: parseStudioAiRequestedSize(useFreeImage ? "1024x1024" : aiImageSize),
        references: [],
      });
      const result = useFreeImage
        ? await (await import("./ai/studio-ai-free-image")).generateFreeServerBackgroundImage(providerPrompt)
        : await generateBackgroundImage(imageAiSettings, providerPrompt, {
            size: aiImageSize,
          });
      if (!canApplyStudioMutation(mutationTicket)) return;
      settleTrackedStudioAiOperation(operationId, result);
      operationId = null;
      if (!result.ok) throw new Error(result.error);
      const generated = result.data;
      const generatedName = assetPromptName.trim()
        || prompt.split("\n")[0]?.trim().slice(0, 80)
        || "AI 소재";
      const saved = await saveStudioAssetMutation({
        name: generatedName,
        dataUrl: generated.dataUrl,
        width: generated.width,
        height: generated.height,
        kind: "ai",
      });
      if (!canApplyStudioMutation(mutationTicket)) return;
      const generatedProvenance = finalizeStudioAiGeneratedAssetProvenance(requestProvenance, {
        model: generated.model,
      });
      if (!addRenderedImage(
        saved.dataUrl,
        saved.width,
        saved.height,
        generatedProvenance,
        false,
        undefined,
        insertionPlacement
      )) {
        setError(t("studio.hostStatus.generatedAssetCanvasAddFailed", "생성한 소재는 라이브러리에 저장했지만 현재 캔버스에는 추가하지 못했어요. 편집 잠금과 동기화 상태를 확인한 뒤 다시 시도해 주세요."));
        return;
      }
      setAssetPrompt("");
      setAssetPromptName("");
      setMenu(null);
    } catch (err) {
      if (operationId) settleTrackedStudioAiOperation(operationId, { ok: false, code: "http_error" });
      setError(err instanceof Error ? err.message : t("studio.hostStatus.aiAssetGenerateFailed", "AI 소재 생성 실패"));
    } finally {
      setAssetGenerating(false);
    }
  }

  // 사용자가 최초 사용 고지를 확인하면 저장하고, 보류 중이던 동작(pending ref)을 이어서 실행한다.
  function acknowledgeAiNotice() {
    aiNoticeAcknowledgedRef.current = true;
    setAiNoticeAcknowledged(true);
    persistStudioUiBooleanPreference("ai-notice-acknowledged", true);
    setAiNoticeOpen(false);
    const action = aiNoticePendingActionRef.current;
    aiNoticePendingActionRef.current = null;
    action?.();
  }

  function cancelAiNotice() {
    aiNoticePendingActionRef.current = null;
    setAiNoticeOpen(false);
  }

  // 효과·배경 씬 피커 검색/카테고리 점프 상태 (React Compiler가 파생값을 자동 메모이즈)
  const [fxSearchQuery, setFxSearchQuery] = useState("");
  const [fxPickerSection, setFxPickerSection] = useState<FxPickerSection>("all");
  const [toneSearchQuery, setToneSearchQuery] = useState("");
  const [bgSceneSearchQuery, setBgSceneSearchQuery] = useState("");
  const [bgSceneGenreFilter, setBgSceneGenreFilter] = useState("all");

  const fxMenuOpen = menu === "sticker";
  const bgSceneMenuOpen = menu === "bgScene";
  const emeresMenuOpen = menu === "emeres";
  const fxQuery = fxMenuOpen ? fxSearchQuery.trim().toLowerCase() : "";
  // useCallback/useMemo: FX 피커 파생값 — 툴벨트 memo 자식의 prop 안정성 유지(검색/팩 변경 시에만 재계산).
  const fxSectionVisible = useCallback(
    (section: Exclude<FxPickerSection, "all">) => fxPickerSection === "all" || fxPickerSection === section,
    [fxPickerSection]
  );
  const fxSfxFiltered = useMemo(
    () => (fxMenuOpen ? filterSfxPresets(studioSfx.presets, fxSearchQuery) : EMPTY_STUDIO_SFX_PACKS.presets),
    [fxMenuOpen, studioSfx.presets, fxSearchQuery]
  );
  const fxRasterFiltered = useMemo(
    () => (fxMenuOpen ? filterStudioRasterAssets(STUDIO_RASTER_ASSETS, { query: fxSearchQuery }) : []),
    [fxMenuOpen, fxSearchQuery]
  );
  const fxEmojisFiltered = fxMenuOpen && !fxQuery ? EFFECT_EMOJIS : EMPTY_EFFECT_EMOJIS; // 이모지는 라벨이 없어 검색 중에는 제외
  const fxComicFiltered = useMemo(
    () =>
      fxMenuOpen
        ? filterAssetsByLabel(studioOptionalAssets.comicVectorStickers, fxSearchQuery)
        : EMPTY_STUDIO_OPTIONAL_ASSETS.comicVectorStickers,
    [fxMenuOpen, studioOptionalAssets.comicVectorStickers, fxSearchQuery]
  );
  const fxCreatureFiltered = useMemo(
    () =>
      fxMenuOpen
        ? filterAssetsByLabel(studioOptionalAssets.creatureStickers, fxSearchQuery)
        : EMPTY_STUDIO_OPTIONAL_ASSETS.creatureStickers,
    [fxMenuOpen, studioOptionalAssets.creatureStickers, fxSearchQuery]
  );
  const fxPropFiltered = useMemo(
    () =>
      fxMenuOpen
        ? filterAssetsByLabel(studioOptionalAssets.propStickers, fxSearchQuery)
        : EMPTY_STUDIO_OPTIONAL_ASSETS.propStickers,
    [fxMenuOpen, studioOptionalAssets.propStickers, fxSearchQuery]
  );
  const fxLinePresetsFiltered = useMemo(
    () => (fxMenuOpen ? filterAssetsByLabel(FX_LINE_PRESETS, fxSearchQuery) : EMPTY_FX_LINE_PRESETS),
    [fxMenuOpen, fxSearchQuery]
  );
  const fxOverlaysFiltered = useMemo(
    () =>
      fxMenuOpen
        ? filterAssetsByLabel(studioOptionalAssets.fxOverlays, fxSearchQuery)
        : EMPTY_STUDIO_OPTIONAL_ASSETS.fxOverlays,
    [fxMenuOpen, studioOptionalAssets.fxOverlays, fxSearchQuery]
  );
  const fxPickerHasResults = hasStudioFxPickerResults({
    fxMenuOpen, sectionVisible: fxSectionVisible, rasterCount: fxRasterFiltered.length,
    sfxCount: fxSfxFiltered.length, emojiCount: fxEmojisFiltered.length, comicCount: fxComicFiltered.length,
    creatureCount: fxCreatureFiltered.length, propCount: fxPropFiltered.length,
    linePresetCount: fxLinePresetsFiltered.length, overlayCount: fxOverlaysFiltered.length,
  });

  const bgSceneSectionsFiltered = useMemo(
    () => filterStudioBgSceneCatalogSections(
      bgSceneMenuOpen, bgSceneGenreFilter, studioOptionalAssets.bgSceneSections,
      studioOptionalAssets.bgSceneGenreGroups, bgSceneSearchQuery
    ),
    [bgSceneMenuOpen, bgSceneGenreFilter, studioOptionalAssets.bgSceneSections, studioOptionalAssets.bgSceneGenreGroups, bgSceneSearchQuery]
  );

  // 이메레스(스케치 밑그림) 피커 검색/카테고리 상태
  const [emeresSearchQuery, setEmeresSearchQuery] = useState("");
  const [emeresCategoryFilter, setEmeresCategoryFilter] = useState("all");
  const [emeresTab, setEmeresTab] = useState<"catalog" | "mine">("catalog");
  // 비슷한 스타일 더보기 — 지금 이 카드와 같은 category 항목들을 보여줄 때 그 "기준" 카드의 id.
  // null이면 스트립을 숨긴다. 카드별로 독립된 open/close가 아니라 피커당 슬롯 1개를 공유한다(한 번에
  // 하나만 보여준다 — 다른 카드에서 다시 누르면 그 카드 기준으로 갈아탄다).
  const [emeresSimilarAnchorId, setEmeresSimilarAnchorId] = useState<string | null>(null);
  const emeresSectionsFiltered = useMemo(
    () => filterStudioEmeresCatalogSections(emeresMenuOpen, studioOptionalAssets.emeresSections, emeresCategoryFilter, emeresSearchQuery),
    [emeresMenuOpen, studioOptionalAssets.emeresSections, emeresCategoryFilter, emeresSearchQuery]
  );

  // 비슷한 스타일 더보기 — emeresSections는 카테고리별로 이미 그룹돼 있어 평평한 배열로 한 번 풀어야
  // sameCategoryItems 제네릭 헬퍼(studio-similar-style.ts)에 그대로 넘길 수 있다.
  const emeresFlatCatalog = useMemo(
    () => studioOptionalAssets.emeresSections.flatMap((section) => section.templates),
    [studioOptionalAssets.emeresSections]
  );
  const emeresSimilarAnchor = emeresSimilarAnchorId
    ? (emeresFlatCatalog.find((t) => t.id === emeresSimilarAnchorId) ?? null)
    : null;
  const emeresSimilarSiblings = useMemo(
    () => (emeresSimilarAnchor ? sameCategoryItems(emeresFlatCatalog, emeresSimilarAnchor.id, 8) : []),
    [emeresSimilarAnchor, emeresFlatCatalog]
  );

  // 장면 템플릿 피커 — 이메레스와 동일한 패턴의 "비슷한 스타일" 앵커 state + 파생 값.
  const [sceneSimilarAnchorId, setSceneSimilarAnchorId] = useState<string | null>(null);
  const sceneSimilarAnchor = sceneSimilarAnchorId
    ? (sceneTemplates.templates.find((t) => t.id === sceneSimilarAnchorId) ?? null)
    : null;
  const sceneSimilarSiblings = useMemo(
    () => (sceneSimilarAnchor ? sameCategoryItems(sceneTemplates.templates, sceneSimilarAnchor.id, 8) : []),
    [sceneSimilarAnchor, sceneTemplates.templates]
  );

  // ── 커뮤니티 공유 에셋 ────────────────────────────────────────────────
  const loadSharedAssets = async () => runStudioLoadSharedAssets({
    assetSearchQuery, assetSortOrder, setSharedLoading, setSharedError, setShared, setSharedNextOffset,
    loadFailedMessage: t("studio.hostStatus.sharedAssetsLoadFailed", "공유 소재를 불러오지 못했어요."),
  });

  const loadMoreSharedAssets = async () => runStudioLoadMoreSharedAssets({
    sharedNextOffset, sharedLoadingMore, assetSearchQuery, assetSortOrder,
    setSharedLoadingMore, setSharedError, setShared, setSharedNextOffset,
    nextLoadFailedMessage: t("studio.hostStatus.sharedAssetsNextLoadFailed", "다음 공유 소재를 불러오지 못했어요."),
  });

  useEffect(() => runStudioLoadCommunityAssetsEffect({
    menu, assetTab, assetSearchQuery, assetSortOrder, setSharedLoading,
    setSharedError, setShared, setSharedNextOffset,
    loadFailedMessage: () => translateNow("studio.hostStatus.sharedAssetsLoadFailed", "공유 소재를 불러오지 못했어요."),
  }), [menu, assetTab, assetSearchQuery, assetSortOrder]);

  // 마켓 상세의 "스튜디오에서 불러오기" 딥링크(?assetMarket=community 또는 ?installMarketResource=...)
  // 자산 메뉴의 커뮤니티 탭을 열고, 전달된 리소스 ID가 있으면 백그라운드에서 SQLite 설치 및 캔버스 로드를 수행한다.
  const studioMarketplaceDeepLinkLifecycleRef = useRef(
    createStudioMarketplaceDeepLinkLifecycleState(),
  );
  useEffect(() => {
    const lifecycle = studioMarketplaceDeepLinkLifecycleRef.current;
    const lifecycleGeneration = retainStudioMarketplaceDeepLinkLifecycle(
      lifecycle,
    );
    return () => {
      releaseStudioMarketplaceDeepLinkLifecycleSoon(
        lifecycle,
        lifecycleGeneration,
      );
    };
  }, []);
  useEffect(() => () => {
    studioMarketplaceCloudSyncRetryControllerRef.current?.abort();
    studioMarketplaceCloudSyncRetryControllerRef.current = null;
  }, []);
  const retryStudioMarketplaceCloudSync = async () => runStudioRetryMarketplaceCloudSync({
    studioMarketplaceCloudSyncRetry, studioMarketplaceCloudSyncRetryPending,
    studioHasAuthenticatedSession, studioMarketplaceCloudSyncRetryControllerRef,
    setStudioMarketplaceCloudSyncRetryPending, setStudioMarketplaceCloudSyncRetry,
    setError, setStatusNotice,
    syncFailedMessage: t("studio.hostStatus.accountInstallSyncFailed", "계정 라이브러리 설치 확인을 동기화하지 못했어요."),
    formatSyncFailedDetail: (name, issue) =>
      t("studio.hostStatus.accountInstallSyncFailedDetail", { name, issue }, "{name} · 로컬 설치는 유지돼요. 계정 설치 확인 실패: {issue}"),
  });
  const openAssetMarketDeepLink = useEffectEvent(async () => {
    const installResourceId = params.get("installMarketResource");
    if (params.get("assetMarket") === "community" || installResourceId) {
      setMenu((current) => current ?? "asset");
      setAssetTab("community");
    }
    if (!installResourceId) return;
    studioMarketplaceCloudSyncRetryControllerRef.current?.abort();
    studioMarketplaceCloudSyncRetryControllerRef.current = null;
    setStudioMarketplaceCloudSyncRetryPending(false);
    setStudioMarketplaceCloudSyncRetry(null);
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = activePage.id;
    const targetMasterEditMode = masterEditMode;
    const operationGeneration = beginStudioMarketplaceDeepLinkOperation(
      studioMarketplaceDeepLinkLifecycleRef.current,
    );
    const isCurrentOperation = () => isStudioMarketplaceDeepLinkOperationCurrent(
      studioMarketplaceDeepLinkLifecycleRef.current,
      operationGeneration,
    );
    setError(null);
    setStatusNotice("마켓 리소스와 기기 저장소를 확인하고 있어요…");
    try {
      const outcome = await executeStudioMarketplaceDeepLinkOperation(
        installResourceId,
        {
          consumeInstallQuery: () => {
            const consumedLocation = consumeStudioMarketplaceInstallLocation(location);
            navigate(
              {
                pathname: consumedLocation.pathname,
                search: consumedLocation.search,
                hash: consumedLocation.hash,
              },
              { replace: true, state: consumedLocation.state },
            );
          },
          isCurrent: isCurrentOperation,
          reportProgress: (progress) => {
            if (isCurrentOperation()) setStatusNotice(progress.message);
          },
          loadDependencies: async () => {
            const [
              { getCreatorMarketplaceResource },
              {
                projectCreatorMarketplaceRecordToStudioPack,
                projectCreatorMarketplaceRecordToAssets,
              },
              { installStudioCreatorPackProduct },
              { browserStudioCreatorPackStorage },
              { openStudioMarketplaceCatalog },
              { createStudioMarketplaceImageRecord },
              { getProductStudioMarketplaceRuntimeCompatibility },
              { synchronizeStudioCommunityMarketplaceInstalledPack },
            ] = await Promise.all([
              import("@/platform/creator-marketplace-client"),
              import("./workspace/community-marketplace"),
              import("./workspace/creator-pack-product-runtime"),
              import("./studio-creator-pack-runtime"),
              import("./assets/marketplace-catalog-open"),
              import("./assets/marketplace-assets"),
              import("./assets/marketplace-runtime-compatibility"),
              import("./workspace/community-marketplace-cloud-sync"),
            ]);
            const storage = browserStudioCreatorPackStorage();
            const compatibilityContext =
              await getProductStudioMarketplaceRuntimeCompatibility();
            return {
              loadResource: getCreatorMarketplaceResource,
              projectPack: (record) =>
                projectCreatorMarketplaceRecordToStudioPack(
                  record,
                  compatibilityContext,
                ),
              installPack: (pack, guard) => installStudioCreatorPackProduct(pack, {
                storage,
                isInstallCurrent: guard.isCurrent,
              }),
              synchronizeInstalledPack: async (record, pack, guard) => {
                if (!studioHasAuthenticatedSession) {
                  return {
                    status: "skipped" as const,
                    message: "로그인하지 않아 계정 라이브러리에는 기록하지 않았어요.",
                  };
                }
                guard.assertCurrent();
                try {
                  const synchronized =
                    await synchronizeStudioCommunityMarketplaceInstalledPack(
                      record,
                      pack,
                    );
                  guard.assertCurrent();
                  setStudioMarketplaceCloudSyncRetry(null);
                  return {
                    status: "synchronized" as const,
                    message: synchronized.message,
                  };
                } catch (caught: unknown) {
                  guard.assertCurrent();
                  const issue = caught instanceof Error && caught.message.trim()
                    ? caught.message
                    : t("studio.hostStatus.accountInstallSyncFailed", "계정 라이브러리 설치 확인을 동기화하지 못했어요.");
                  setStudioMarketplaceCloudSyncRetry({ record, pack, issue });
                  throw caught;
                }
              },
              openBundledPackCatalog: (pack) => openStudioMarketplaceCatalog(pack, {
                isCurrent: isCurrentOperation,
                canMutate: () => isStudioPasteScopeCurrent({
                  mutationAllowed: canApplyStudioMutation(mutationTicket),
                  reviewLocked: activeSurfaceReviewLockedRef.current,
                  targetPageId, currentPageId: currentPageIdRef.current,
                  targetMasterEditMode, currentMasterEditMode: masterEditModeRef.current,
                }),
                openTemplate: (id) => { setMenu("scene"); setSceneSimilarAnchorId(id); },
                openBackground3d: openBackground3dFromMenu,
                setInitialScene: setBg3dInitialScene,
              }),
              projectAssets: (record) =>
                projectCreatorMarketplaceRecordToAssets(
                  record,
                  compatibilityContext,
                ),
              insertAsset: async (projectedAsset) => {
                const isInsertCurrent = () => isCurrentOperation() && isStudioPasteScopeCurrent({
                  mutationAllowed: canApplyStudioMutation(mutationTicket),
                  reviewLocked: activeSurfaceReviewLockedRef.current,
                  targetPageId,
                  currentPageId: currentPageIdRef.current,
                  targetMasterEditMode,
                  currentMasterEditMode: masterEditModeRef.current,
                });
                if (!isInsertCurrent()) return false;
                const asset = await createStudioMarketplaceImageRecord(projectedAsset);
                if (!isInsertCurrent()) return false;
                return addRenderedImage(asset.dataUrl, asset.width, asset.height);
              },
            };
          },
        },
      );

      if (!isCurrentOperation() || outcome.status === "stale") return;
      if (outcome.status === "success") {
        setError(null);
        setStatusNotice(outcome.message);
      } else {
        setStatusNotice(null);
        setError(outcome.message);
      }
    } catch (caught) {
      if (!isCurrentOperation()) return;
      setStatusNotice(null);
      setError(t("studio.hostStatus.marketInstallPrepareFailed", { detail: caught instanceof Error && caught.message ? `${caught.message} ` : "" }, "마켓 설치 도구를 준비하지 못했어요. {detail}마켓 상세에서 ‘Studio에서 불러오기’를 다시 눌러 주세요."));
    }
  });
  // 마운트 직후가 아니라 퀵스타트 코치와 같은 "부팅 완료" 게이트 뒤에서 연다 — 작업/자동저장
  // 하이드레이션과 인스턴트 룸 부트스트랩이 지나가며 메뉴 상태를 재설정해, 먼저 연 자산
  // 메뉴가 닫히고 커뮤니티 딥링크가 유실되는 경합이 실브라우저에서 관측됐다(2026-08-27).
  const assetMarketDeepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (!uiBooleanPreferencesReady || !workHydrated || !autosaveChecked) return;
    if (assetMarketDeepLinkHandledRef.current) return;
    assetMarketDeepLinkHandledRef.current = true;
    void openAssetMarketDeepLink();
  }, [uiBooleanPreferencesReady, workHydrated, autosaveChecked]);

  // 빈 문서는 그리기로 열린다(감사 §2.1). 기존 문서는 문서별 마지막 도구를 복원하고 새 문서는 이전 프로젝트 도구를 누출하지 않는다.
  const initialToolDecision = useStudioDocumentScopedInitialToolSync({
    projectId: studioRoute.projectId, documentId: studioRoute.documentId, focus: params.get("focus"),
    autosaveChecked, hasAutosave, hasElements: elements.length > 0, workHydrated,
    rememberedPrimaryTool, requestedPrimaryTool: readStudioLaunchPrimaryTool(location.search),
    primaryToolActivatedRef, setTool, setDrawMode: restoreDrawMode, activateRequestedTool: (next) => activatePrimaryCanvasTool(next, next === "draw" ? "pen" : undefined, false, "launch"),
  });
  useStudioInitialPrimaryTool({
    autosaveChecked, hasExistingContent: initialToolDecision.hasExistingContent, primaryToolActivatedRef,
    rememberedPrimaryTool: initialToolDecision.rememberedPrimaryTool, requestedPrimaryTool: initialToolDecision.requestedPrimaryTool,
    startDrawing: () => {
      activatePrimaryCanvasTool("draw", "pen", false, initialToolDecision.requestedPrimaryTool ? "launch" : "command");
      if (!isMobile && uiDensityMode !== "focus") openInspectorRoute({ primary: "properties" }, null);
    },
    uiBooleanPreferencesReady, workHydrated: workHydrated || workHydrationFailed || initialToolDecision.requestedPrimaryTool !== null,
  });

  // 내 로컬 에셋을 커뮤니티에 공유(로그인 필요)
  async function onShareAsset(asset: StudioAsset, options: StudioAssetShareOptions) {
    await runStudioShareAsset({
      asset, options, studioAuthUserId, setPublishingId, setAssetTab, loadSharedAssets, setError,
      shareFailedMessage: t("studio.hostStatus.assetShareFailed", "소재를 공유하지 못했어요."),
    });
  }

  // 카탈로그에는 bounded preview만 있다. 실제 삽입 의사가 생긴 뒤 권한 검사된 원본을 1회 가져온다.
  async function onUseSharedAsset(asset: SharedAssetCatalogItem) {
    const communityAssetCredit = createStudioCommunityAssetCredit({
      assetId: asset.id,
      authorName: asset.author.name,
      license: asset.license,
      licenseLabel: asset.licenseLabel,
      licenseUrl: asset.licenseUrl,
      attributionText: asset.attributionText,
      containsAi: asset.containsAi,
    });
    if (!communityAssetCredit) {
      setError(t("studio.hostStatus.communityAssetLicenseUnverified", "사용권을 확인할 수 없는 커뮤니티 소재는 캔버스에 추가할 수 없어요."));
      return;
    }
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = activePage.id;
    const targetMasterEditMode = masterEditMode;
    // 네트워크 대기 중 스크롤·줌·선택이 바뀌어도 사용자가 클릭한 순간의 작업 위치를 보존한다.
    const insertionPlacement = nextAssetInsertionPlacement();
    try {
      const content = await loadCommunityAssetContent(asset);
      if (!isStudioPasteScopeCurrent({
        mutationAllowed: canApplyStudioMutation(mutationTicket),
        reviewLocked: activeSurfaceReviewLockedRef.current,
        targetPageId,
        currentPageId: currentPageIdRef.current,
        targetMasterEditMode,
        currentMasterEditMode: masterEditModeRef.current,
      })) return;
      if (!addRenderedImage(content.dataUrl, content.width, content.height, undefined, false, {
        name: asset.name,
        communityAssetCredit,
      }, insertionPlacement)) return;
      recordCommunityAssetUse(asset.id);
      setMenu(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("studio.hostStatus.sharedAssetOriginalLoadFailed", "공유 소재 원본을 불러오지 못했어요."));
    }
  }

  async function onDeleteSharedAsset(id: string) {
    await runStudioDeleteSharedAsset({
      id, removeAssetFavorite, loadSharedAssets, setError,
      deleteFailedMessage: t("studio.hostStatus.sharedAssetDeleteFailed", "공유 소재를 삭제하지 못했어요."),
    });
  }

  async function onReportSharedAsset(
    asset: SharedAssetCatalogItem,
    reason: CreatorAssetReportReason,
    details: string
  ) {
    await runStudioReportSharedAsset({
      asset, reason, details, studioAuthUserId, announceDrawingShortcut, loadSharedAssets, setError,
      reportFailedMessage: t("studio.hostStatus.assetReportFailed", "소재를 신고하지 못했어요."),
    });
  }

  // 트랜스포머를 선택 노드(또는 마퀴 다중선택 노드들)에 부착.
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const lookup = new Map<string, El>();
    for (const element of elements) lookup.set(element.id, element);
    if (activeSurfaceReviewLocked || tool !== "select") {
      tr.nodes([]);
    } else if (marqueeIds.length > 0) {
      tr.nodes([]);
    } else {
      const selectedElement = selectedId ? lookup.get(selectedId) : undefined;
      const selLocked = selectedElement ? isEffectivelyLocked(selectedElement, groups) : false;
      const node =
        selectedId && !selLocked && selectedElement?.type !== "draw"
          ? nodeRefsRef.current[selectedId]
          : null;
      tr.nodes(node ? [node] : []);
    }
    tr.getLayer()?.batchDraw();
  }, [activeSurfaceReviewLocked, selectedId, marqueeIds, tool, elements, groups]);

  const { publishHistoryTransition: publishStudioCrdtHistoryTransition,
    publishSceneTransition: publishStudioCrdtSceneTransition } =
    createStudioCrdtTransitionPublisher({
    actorId: studioAuthUserId,
    automaticRasterPublicationEnabled: STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED,
    getDocument: () => studioCrdtDocumentRef.current,
    getRuntime: () => studioCrdtSceneRuntimeRef.current,
      reportError: setError, reportNotice: offlineSceneNotice.report, mutationOwner: collaborationAccessRef,
    });
  publishStudioCrdtSceneTransitionRef.current = publishStudioCrdtSceneTransition;

  // The commit engine owns synchronous history and canonical-surface handoff outside the compiler boundary.
  const {
    commit, commitCoalesced, commitPages, expandDeferredStrokeCommitHistory: expandDeferredStrokeCommitHistoryBase,
    releaseCommittedInkSurfaceCounts, scheduleCommittedInkRetainedRetry, scheduleCommittedInkSurfaceHandoffRetry,
  } = createStudioDeferredStrokeCommitEngine({
      activeGpuLiveSourceJournalMatchesPlan, activePage, advancedFillApplyingRef, applyLiveStrokeBackendPresentationEffects,
      armGpuPinnedRequestWatchdog, bg3dDccSourceRef, buildGpuLiveStrokePlan, coalesceKeyRef, collaborationAccessRef, collaborationLockMessage,
      committedInkRetainedRetryRef, committedInkRetainedWarnedKeyRef, committedInkSurfaceHandoffRafRef, committedInkSurfaceHandoffsRef,
      currentPageIdRef, documentSaveInFlightRef, draftPreviewStoreRef, drawingPointerTransportRef, drawingRef, editorMountedRef, elements,
      flushPendingStrokeCommitsRef, gpuLingerRafRef, gpuLiveAcceptedRequestIdRef, gpuLiveInkPinnedRef, gpuLiveSourceJournalFirstStrokeIndexRef,
      gpuLiveSourceJournalRef, invalidateAdvancedFillWork, liveDynamicBrushOverlayRendererRef, liveInkOverlayRendererRef,
      liveRetainedMediaOverlayRendererRef, masterEditMode, noteStudioHistoryRetention, onHistoryBranch: invalidatePendingRetainedRedo, pageEditLocked,
      pages, pagesHiRef, pagesHistoryRef, pendingGpuDrawAuthoritiesRef, pendingGpuStrokesRef, pendingStrokeCommitsRef,
      onSelectedGpuLiveInkUnavailable, prepareLiveStrokeGpuSubmission, processCommittedInkSurfaceHandoffsRef, publishStudioCrdtSceneTransition,
      recordStudioHistoryJournalPages, recordStudioHistoryTransition, registerLiveStrokeGpuRequest, setError, setMaster, setPagesHi, setPagesHistory,
      setSharedDocumentNotice, studioCrdtDocumentRef, studioCrdtSceneRuntimeRef, studioRevisionProjectGenerationRef, webGpuCanvasHandleRef,
    });
  const drawingPractice = useStudioDrawingPracticeRuntime({
    traceRequested: tracePracticeRequested, activePage, currentPageId, assets, assetsLoaded, assetsLoading, masterEditMode, activePageMutationLocked, canvasWidth: canvasW, readCurrentPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
    readCurrentPageId: () => currentPageIdRef.current, readAssets: () => assetsRef.current, replaceAssets: replaceStudioAssets, setAssetsLoaded, loadAssets: () => { void loadAssetsList(); }, markDocumentChanged: markStudioDocumentChanged, commitPages, setError,
    preloadReferencePanel: preloadStudioReferencePanel, setReferencePanelOpen, clearSelection: () => setSelectedId(null), activateDrawTool: () => setTool("draw"), announce: announceDrawingShortcut,
  });
  const expandDeferredStrokeCommitHistory = (batch: Parameters<typeof expandDeferredStrokeCommitHistoryBase>[0]): void => { expandDeferredStrokeCommitHistoryBase(batch); pendingStrokeRealtimeHistory.recordBatch(batch, pagesHiRef.current); };
  useEffect(() => runStudioEcosystemSampleImportEffect({
    params, ecosystemSampleImportRef, workId, remixId, workHydrated, autosaveChecked,
    hasAutosave, sourceHydrationPending, pagesLength: pages.length, elementsLength: elements.length,
    commitPages, setCurrentPageId, setTitle, setQuickStartOpen, setTutorialInitialId,
    setTutorialHubOpen, setError,
    loadFailedMessage: t("studio.hostStatus.sampleWorkLoadFailed", "예제 작품을 불러오지 못했어요."),
  }), [
    autosaveChecked, commitPages, elements.length, hasAutosave, pages.length, params, remixId,
    setCurrentPageId, setQuickStartOpen, setTitle, sourceHydrationPending, t, workHydrated, workId,
  ]);

  // 커밋 지연 파이프라인의 동기화/폐기 — 타이머·이벤트 핸들러가 stale 클로저 없이 최신
  // 상태(commit/pages/elements)로 실행되도록 렌더마다 ref 에 재바인딩한다(updateScrollPosRef 패턴).
  useEffect(() => {
    flushPendingStrokeCommitsRef.current = () => {
      if (drawingRef.current && !strokeAdmissionCommitFlushRef.current) {
        const current = pendingStrokeCommitsRef.current;
        if (current && !current.timer) {
          current.timer = globalThis.setTimeout(() => {
            flushPendingStrokeCommitsRef.current();
          }, DEFERRED_STROKE_COMMIT_IDLE_MS);
        }
        return true;
      }
      const pendingBeforeReceiptGate = pendingStrokeCommitsRef.current;
      if (pendingBatchAwaitsSelectedGpuFinalReceipt(pendingBeforeReceiptGate)) {
        // Manual save, page change, idle timer, and same-page merge all use this function. Retry
        // behind the 300ms provider watchdog, but never let one of those callers bypass the exact
        // terminal receipt and turn retained geometry into canonical document state.
        if (pendingBeforeReceiptGate?.timer) {
          globalThis.clearTimeout(pendingBeforeReceiptGate.timer);
        }
        if (pendingBeforeReceiptGate) {
          pendingBeforeReceiptGate.timer = globalThis.setTimeout(() => {
            flushPendingStrokeCommitsRef.current();
          }, DEFERRED_STROKE_COMMIT_RETRY_MS);
        }
        return false;
      }
      const batch = takePendingStrokeCommits();
      if (!batch || batch.strokes.length === 0) {
        setHasPendingOverlayCommit(false);
        return true;
      }
      setHasPendingOverlayCommit(false);
      const currentHistory = pagesHistoryRef.current;
      const currentIndex = Math.max(
        0,
        Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
      );
      const currentPages = currentHistory[currentIndex] ?? pages;
      const targetPage = currentPages.find((page) => page.id === batch.pageId);
      const previousGeneration = collaborationAccessRef.current.documentGeneration;
      let committed = false;
      let baseElements: El[] = [];
      if (targetPage && !masterEditMode) {
        baseElements = targetPage.elements;
        committed = commitStudioDeferredStrokeBatch({
          baseElements, batch, commit,
          document: studioCrdtDocumentRef.current, reportError: setError,
        });
      }
      if (!committed) {
        // Never drop the only authoritative copy merely because a save/lock/scope transition
        // rejected this particular attempt. Keep the settled surface visible and retry briefly;
        // after the bounded retries, the next stroke/scope flush can retry without a busy loop.
        restorePendingStrokeCommits(batch);
        return false;
      }
      for (const stroke of batch.strokes) {
        gpuFinalReceiptRequestIdsRef.current.delete(stroke.id);
        gpuFinalCrdtPublishedRequestIdsRef.current.delete(stroke.id);
      }
      // 한 번의 커밋(=한 번의 CRDT 발행·검증) 뒤, 그 스냅샷을 획 단위 undo 항목으로 펼친다.
      // Wrapper also records the streamed-stroke provenance used by offline Undo/Redo.
      expandDeferredStrokeCommitHistory(batch);
      pendingStrokeAdmissionRef.current?.noteCommittedPredecessors(batch.pageId, batch.strokes, previousGeneration);
      // 즉시 커밋 경로와 동일한 래스터 승격 — 배치의 각 획을 개별 작업으로 큐잉한다.
      const rasterWorkId = authorizedWorkAssetScopeId;
      const rasterDocument = studioCrdtDocumentRef.current;
      const rasterRuntime = studioCrdtSceneRuntimeRef.current;
      const rasterActorId = studioAuthUserId;
      if (
        STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED &&
        rasterWorkId && rasterDocument && rasterRuntime && rasterActorId &&
        studioCrdtOperationSyncReady
      ) {
        for (const strokeEl of batch.strokes) {
          if (containingPanel(strokeEl, baseElements)) continue;
          const plan = rasterRuntime.planRasterDrawPromotion({
            element: strokeEl,
            pageId: batch.pageId,
            documentWidth: canvasW,
            documentHeight: canvasH,
          });
          if (!plan) continue;
          queueStudioRasterDrawPromotion({
            plan,
            pageId: batch.pageId,
            layerId: (strokeEl as DrawEl & { groupId?: string }).groupId ?? "page-root",
            workId: rasterWorkId,
            actorId: rasterActorId,
            document: rasterDocument,
            runtime: rasterRuntime,
            accessGeneration: collaborationAccessRef.current.accessGeneration,
          });
        }
      }
      queueCommittedStrokeSurfaceHandoff(
        batch.pageId,
        batch.strokes.map((stroke) => stroke.id)
      );
      if (liveDraftVisualRef.current?.mode === "eraser") {
        liveDraftVisualRef.current = null;
        liveDraftDirectRef.current = false;
        mainLayerRef.current?.batchDraw();
      }
      return true;
    };
    discardPendingStrokeCommitsRef.current = () => {
      const batch = takePendingStrokeCommits();
      if (!batch) return;
      receiveLiveStrokeCanonicalCanvasAudit(
        batch.strokes.map((stroke) => stroke.id),
        "cancelled"
      );
      // 아직 히스토리 밖인 대기 획 폐기(펜 리프트 직후의 undo) — 표면에서 즉시 지운다.
      liveInkOverlayClearGenRef.current += 1;
      liveInkOverlayRendererRef.current.clear();
      liveRetainedMediaOverlayRendererRef.current.clear();
      liveDynamicBrushOverlayRendererRef.current.clear();
      liveWetInkOverlayRendererRef.current.clear();
      draftPreviewStoreRef.current.clearSettled();
      if (liveDraftVisualRef.current?.mode === "eraser") {
        liveDraftVisualRef.current = null;
        liveDraftDirectRef.current = false;
        mainLayerRef.current?.batchDraw();
      }
      pendingGpuStrokesRef.current = [];
      pendingGpuDrawAuthoritiesRef.current = [];
      gpuFinalReceiptRequestIdsRef.current.clear();
      gpuFinalCrdtPublishedRequestIdsRef.current.clear();
      if (!gpuLiveInkPinnedRef.current) {
        webGpuCanvasHandleRef.current?.setPinnedPresentationVisible(false);
        webGpuCanvasHandleRef.current?.syncPinnedStrokes(EMPTY_STUDIO_GPU_STROKES);
        webGpuCanvasHandleRef.current?.setPinnedVisible(false);
      }
    };
  });
  function committedInkAuthorityFor(handoff: StudioCommittedInkSurfaceHandoff): StudioCommittedInkAuthorityEvidence {
    return collectStudioCommittedInkAuthorityEvidence({
      handoff, revision: studioRevisionProjectGenerationRef.current, pages, activePageId: activePage.id,
      activeElements: elements, crdtDocument: studioCrdtDocumentRef.current,
    });
  }

  processCommittedInkSurfaceHandoffsRef.current = () => {
    let queue: readonly StudioCommittedInkSurfaceHandoff[] =
      committedInkSurfaceHandoffsRef.current;
    if (queue.length === 0 || !editorMountedRef.current) {
      committedInkRetainedRetryRef.current = null;
      skiaCommittedInkRuntime.clear();
      return;
    }

    let released: StudioCommittedInkSurfaceCounts = { overlay: 0, draft: 0, gpu: 0 };
    const completeGpuElementIds = new Set<string>();
    const canonicalDrawnStrokeIds = new Set<string>();
    const canonicalCancelledStrokeIds = new Set<string>();
    let retryVisibleDraw = false;
    while (queue.length > 0) {
      const handoff = queue[0]!;
      const authority = committedInkAuthorityFor(handoff);
      let transition = transitionStudioCommittedInkHandoffHead(queue, authority);
      if (!transition) break;

      if (transition.status === "wait" && transition.drawRequest) {
        const request = transition.drawRequest;
        const drawDecision = skiaCommittedInkRuntime.decide(request);
        if (drawDecision.status === "hold") {
          queue = transition.queue;
          break;
        }
        if (drawDecision.status === "wait") {
          skiaCommittedInkRuntime.defer(
            request.token,
            drawDecision.nextDeferAttempt,
          );
          queue = transition.queue;
          retryVisibleDraw = true;
          break;
        }

        skiaCommittedInkRuntime.settle(request.token);
        armLiveStrokeCanonicalCanvasAudit(request.strokeIds, request.token);
        let outcome: StudioCommittedInkVisibleDrawReceipt["outcome"] =
          drawDecision.status === "receipted" ? "drawn" : "failed";
        if (drawDecision.status === "fallback") {
          const mainLayer = mainLayerRef.current;
          if (mainLayer) {
            try {
              // Compatibility fallback keeps the original exact synchronous receipt boundary.
              mainLayer.draw();
              outcome = "drawn";
            } catch {
              outcome = "failed";
            }
          }
        }
        transition = transitionStudioCommittedInkHandoffHead(
          transition.queue,
          authority,
          { drawReceipt: { token: request.token, outcome } }
        );
        if (!transition) break;
        if (outcome === "failed") {
          receiveLiveStrokeCanonicalCanvasAudit(request.strokeIds, "failed");
        }
      }

      queue = transition.queue;
      if (transition.status === "wait") {
        retryVisibleDraw = transition.drawRequest !== null;
        if (transition.reason === "visible-draw-failed-visible") {
          const stallKey = `${transition.head.pageId}:${transition.head.strokeIds.join(",")}:${transition.head.drawAttemptRevision}`;
          if (committedInkHandoffStallWarnedKeyRef.current !== stallKey) {
            committedInkHandoffStallWarnedKeyRef.current = stallKey;
            console.warn(
              "[studio] committed-ink handoff stalled after repeated draw failures — settled ink stays visible, but surface-count release is paused until the next document edit bumps the scene revision.",
              { pageId: transition.head.pageId, strokeIds: transition.head.strokeIds, revision: transition.head.drawAttemptRevision }
            );
          }
        }
        break;
      }
      if (transition.status === "ready") {
        // Offscreen commits do not need a visible draw request; their canonical scene projection
        // is already sufficient to retire the retained stroke surface.
        for (const strokeId of transition.head.strokeIds) {
          canonicalDrawnStrokeIds.add(strokeId);
        }
      } else if (transition.status === "authoritative-discard") {
        for (const strokeId of transition.head.strokeIds) {
          canonicalCancelledStrokeIds.add(strokeId);
        }
      }
      released = {
        overlay: released.overlay + transition.accounting.released.overlay,
        draft: released.draft + transition.accounting.released.draft,
        gpu: released.gpu + transition.accounting.released.gpu,
      };
      for (const strokeId of transition.head.strokeIds) completeGpuElementIds.add(strokeId);
    }

    const releaseOutcome = releaseCommittedInkSurfaceCounts(released, completeGpuElementIds);
    // The canonical draw receipt is a presentation fact, independent of whether FIFO accounting
    // can be released in this pass. Retire the GPU capability now; a retained retry must never
    // keep compositing a translucent copy over the already-drawn main scene.
    receiveLiveStrokeCanonicalCanvasAudit(
      [...canonicalDrawnStrokeIds],
      "drawn"
    );
    if (releaseOutcome.status === "released") {
      committedInkRetainedRetryRef.current = null;
      // Whole-group normalization belongs to the completed handoff whose semantic DrawEl evidence
      // authorized it. A later handoff still reserves its own independent GPU operation prefix.
      committedInkSurfaceHandoffsRef.current = [...queue];
      receiveLiveStrokeCanonicalCanvasAudit(
        [...canonicalCancelledStrokeIds],
        "cancelled"
      );
    } else {
      // Keep the original FIFO arrays for a bounded retry, but suppress only the exact prefixes
      // whose canonical scene draw has already succeeded. Newer settled and active ink remains
      // visible on both preview surfaces.
      liveInkOverlayRendererRef.current.suppressSettledPrefix(released.overlay);
      draftPreviewStoreRef.current.suppressSettledPrefix(released.draft);
      scheduleCommittedInkRetainedRetry(
        released,
        completeGpuElementIds,
        releaseOutcome.reason
      );
      return;
    }
    if (retryVisibleDraw) scheduleCommittedInkSurfaceHandoffRetry();
  };

  useLayoutEffect(() => {
    processCommittedInkSurfaceHandoffsRef.current();
  });
  useEffect(() => () => {
    if (!committedInkSurfaceHandoffRafRef.current) return;
    globalThis.cancelAnimationFrame(committedInkSurfaceHandoffRafRef.current);
    committedInkSurfaceHandoffRafRef.current = 0;
  }, []);

  function patchPageReview(pageId: string, patch: Partial<Omit<PageReviewState, "updatedAt">>) {
    const nextPages = pages.map((page) =>
      page.id === pageId
        ? { ...page, review: patchPageReviewState(page.review, patch) }
        : page
    );
    if (commitPages(nextPages, { bypassReviewLock: true })) setError(null);
  }
  function patchEl(id: string, patch: Partial<El>): boolean {
    const target = elementById.get(id);
    if (!target) return false;
    // 다중선택 드래그는 Stage의 onStageDragEnd가 모든 unlocked 멤버를 한 스냅샷으로 커밋한다.
    // Konva 자식 노드의 onDragEnd도 먼저 버블되며 {x,y}를 patch하면 같은 제스처가 undo 두 칸이
    // 되는 데다, anchor만 먼저 저장된 중간 상태가 CRDT에 노출된다. 활성 anchor의 위치 전용 patch는
    // 성공으로 소비하고 최종 원자 커밋에 맡긴다. transform(width/height/rotation 포함)은 별도 동작.
    const activeGroupDrag = groupDragRef.current;
    const patchKeys = Object.keys(patch);
    if (
      activeGroupDrag?.id === id &&
      patchKeys.length > 0 &&
      patchKeys.every((key) => key === "x" || key === "y")
    ) {
      return true;
    }
    if (isEffectivelyLocked(target, groups) && !isLayerMetadataPatch(patch)) return false;
    if (rejectElementSourceReplacement(target, patch)) return false;
    // `filterMaskSurfaceId` names one immutable historical bitmap. Any patch that owns
    // `filterMaskSrc` is a new inline authority (paint/add/delete/invert/replace), so atomically
    // remove the durable reference in the same undo/CRDT transition. Keeping it would allow the
    // hydrator to project the old surface over the new PNG; assigning `undefined` is insufficient
    // because the portable archive deliberately detects own-properties fail-closed.
    const replacesInlineFilterMask =
      target.type === "image" && Object.hasOwn(patch, "filterMaskSrc");
    const changed = (
      replacesInlineFilterMask && Object.hasOwn(target, "filterMaskSurfaceId")
    ) || Object.entries(patch).some(([key, value]) =>
      !studioPatchValuesEqual((target as unknown as Record<string, unknown>)[key], value)
    );
    if (!changed) return true;
    const committed = commit(elements.map((e) => {
      if (e.id !== id) return e;
      return replacesInlineFilterMask && e.type === "image"
        ? applyStudioInlineFilterMaskMutation(
            e,
            patch as unknown as StudioInlineFilterMaskMutationPatch
          )
        : applyStudioBundleSourcePatch(e, patch);
    }));
    if (!committed) return false;
    maybeRecordMacroFromPatch(patch);
    return true;
  }
  // 내용 맞춤은 별도의 명시적 재배치 명령이며 대지 직접 편집은 원고 좌표를 유지한다.
  function applyMagicResizePreset(preset: MagicResizePreset): boolean {
    if (masterEditMode || activePageMutationLocked || canvasEditingGestureIsOwned()) return false;
    const from = { width: canvasW, height: canvasH };
    const to = resolveStudioCanvasPresetSize(preset, canvasW);
    const error = studioPageCanvasSizeError(to); if (error) { setError(error); return false; }
    if (to.width === canvasW && to.height === canvasH) return true;
    const nextElements = computeMagicResize(elements, from, to, magicResizeStrategy);
    return commit(nextElements as El[], { canvasW: to.width, canvasH: to.height });
  }
  // 캔버스 제스처를 가로채는 도구는 여기서 한 번에 해제한다. 새 도구는 이 경계를
  // 먼저 호출해야 하며, 미적용 advanced-fill preview는 의도적으로 보존한다.
  function disarmAllPixelTools() {
    gapPen.disarm(); cancelStudioRasterPreparation(); cancelLiquifyPointerSession();
    smudgeAbortRef.current?.abort(); smudgeAbortRef.current = null;
    dodgeBurnAbortRef.current?.abort(); dodgeBurnAbortRef.current = null;
    wetMixAbortRef.current?.abort(); wetMixAbortRef.current = null;
    liquifyAbortRef.current?.abort(); liquifyAbortRef.current = null;
    healCloneAbortRef.current?.abort(); healCloneAbortRef.current = null;
    setSmudgeBusy(false); setDodgeBurnBusy(false); setWetMixBusy(false);
    setLiquifyBusy(false); setHealCloneBusy(false);
    smudgeDragRef.current = null; dodgeBurnDragRef.current = null; wetMixDragRef.current = null;
    clearPaintRetouchStrokePreview(); cancelPixelSelectionPointerSession(); clearPendingPixelSelectionRasterGesture();
    pixelMarqueeRasterPreparationRunIdRef.current += 1; pixelMarqueeRasterPreparationAbortRef.current?.abort();
    pixelMarqueeRasterPreparationAbortRef.current = null;
    if (pixelWandActiveRunIdRef.current !== null) {
      pixelWandRunIdRef.current += 1;
      pixelWandActiveRunIdRef.current = null;
      setPixelBusy(false);
    }
    if (quickSelectActiveRunIdRef.current !== null) {
      quickSelectRunIdRef.current += 1;
      quickSelectActiveRunIdRef.current = null;
      setPixelBusy(false);
    }
    quickSelectDragRef.current = null;
    if (colorRangeActiveRunIdRef.current !== null) {
      colorRangeRunIdRef.current += 1;
      colorRangeAbortRef.current?.abort();
      colorRangeAbortRef.current = null;
      colorRangeActiveRunIdRef.current = null;
      setPixelBusy(false);
    }
    advancedFillRunIdRef.current += 1; advancedFillAbortRef.current?.abort(); advancedFillAbortRef.current = null;
    advancedFillTapGestureRef.current = null; advancedFillTapPayloadRef.current = null;
    advancedFillTouchPanRef.current = null;
    const hasUnappliedAdvancedFillPreview = advancedFillPreviewRef.current !== null;
    setAdvancedFillActive(false); setAdvancedFillBusy(false);
    if (!hasUnappliedAdvancedFillPreview) {
      setAdvancedFillVirtualTarget(null);
      advancedFillVirtualReferenceRef.current = null;
      setAdvancedFillStatus(null);
    } else {
      setAdvancedFillStatus("다른 도구로 전환했어요. 채우기 미리보기는 아직 적용하거나 취소할 수 있어요.");
    }
    advancedFillAutoArmTargetRef.current = null;
    setCropRect(null); setPixelTool(null); setPixelForceCircle(false); clearPolyLassoDraft();
    setPanelSplitActive(false); setNodeEditTool(null);
    setSmudgeActive(false); setDodgeBurnActive(false); setWetMixActive(false); setLiquifyActive(false);
    setHealCloneTool(null); healCloneDragRef.current = null; clearHealCloneDragPreview();
    inspectorColorSampleApplyRef.current = null;
    setEyedropperActive(false); setBubbleAnchorPickActive(false); setColorRangePickActive(false);
    setAutoColorScribbleCanvasArmed(false); setAutoColorCanvasSeedHit(null); setAutoColorCanvasSeedHits(null);
    autoColorScribbleStrokeRef.current = null;
    setQuickShapeActive(false); setColorWheelOpen(false);
    setLayerMaskPaintActive(false); setFilterMaskPaintActive(false);
    filterMaskDragRef.current = null; clearFilterMaskDragPreview();
    setQuickMaskActive(false); quickMaskSessionRef.current = null; quickMaskDragRef.current = null;
    clearQuickMaskDragPreview(); setQuickMaskTintCanvas(null);
    setHistoryBrushActive(false); setBubbleShapeEditActive(false); setPuppetWarpActive(false);
    setPuppetWarpPins((current) => current.length === 0 ? current : []);
    stopStudioCommentPlacementSession();
  }
  disarmAllPixelToolsRef.current = disarmAllPixelTools;

  function requestInspectorColorSample(applyColor: (color: string) => void): void {
    disarmAllPixelTools(); inspectorColorSampleApplyRef.current = applyColor;
    setEyedropperActive(true); announceDrawingShortcut("캔버스에서 적용할 색을 클릭하세요 · Esc로 취소");
  }

  /** 다각형 올가미 세션을 선택에 닫아 넣고 초안을 비운다. 점 <3 이면 폐기. */
  function finishPolyLassoSession() {
    runStudioFinishPolyLassoSession({
      polyLassoSessionRef, polyLassoOperationRef, clearPolyLassoDraft, commitPixelSelectionState,
    });
  }
  // pointerdown/pointermove 이벤트(마우스/터치 유니언)에서 뷰포트 기준 client 좌표를 뽑는다.
  // Stage 이벤트는 마우스/터치 둘 다 이 유니언 타입으로 온다.
  function getClientPointFromKonvaEvent(evt: MouseEvent | TouchEvent): { x: number; y: number } | null {
    if ("clientX" in evt) return { x: evt.clientX, y: evt.clientY };
    const touch = evt.touches[0] ?? evt.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }
  // 색상 휠 열기 — 롱프레스 타이머가 실제로 발화했을 때만 onStageDown 이 호출한다. 이 시점까지
  // 다른 제스처가 조금이라도 진행됐을 수 있으니(예: 마퀴 시작 좌표) 되돌린다.
  function openColorWheelAt(clientX: number, clientY: number) {
    disarmAllPixelTools();
    ensureRecentColorsLoaded();
    marqueeStartRef.current = null;
    clearMarqueePreview();
    const vw = typeof window === "undefined" ? clientX : window.innerWidth;
    const vh = typeof window === "undefined" ? clientY : window.innerHeight;
    setColorWheelCenter(clampWheelCenter(clientX, clientY, vw, vh));
    setColorWheelOpen(true);
  }
  function toggleBubbleAnchorPick() {
    if (
      selected?.type !== "bubble" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) {
      setError("말풍선 또는 상위 그룹의 잠금을 해제한 뒤 꼬리 대상을 지정해 주세요.");
      return;
    }
    const next = !bubbleAnchorPickActive;
    if (next) disarmAllPixelTools();
    setBubbleAnchorPickActive(next);
  }
  function detachBubbleAnchor() {
    if (!selected || selected.type !== "bubble") return;
    setBubbleAnchorPickActive(false);
    patchEl(selected.id, { tailAnchorId: undefined, tailAnchorPoint: undefined } as Partial<El>);
  }
  function currentStudioDrawingAssistDocument() {
    return deriveStudioDrawingAssistDocumentSnapshot({
      history: pagesHistoryRef.current,
      historyIndex: pagesHiRef.current,
      fallbackPages: pages,
      currentPageId: currentPageIdRef.current,
      showIsometricOnDraw: appSettingsRef.current.grids.showIsometricOnDraw,
      preview: drawingAssistPreviewRef.current,
    });
  }

  function previewStudioDrawingAssistDocument(
    update: (current: StudioDrawingAssistDocument) => StudioDrawingAssistDocument,
  ): void {
    runStudioPreviewDrawingAssistDocument({
      update, blocked: masterEditMode || activeSurfaceReviewLocked || saving || sourceHydrationPending || collaborationDocumentUnavailable,
      current: currentStudioDrawingAssistDocument(), setPreview: setDrawingAssistPreview,
    });
  }

  function commitStudioDrawingAssistDocument(
    update: (current: StudioDrawingAssistDocument) => StudioDrawingAssistDocument,
  ): boolean {
    return runStudioCommitDrawingAssistDocument({
      update, masterEditMode, currentStudioDrawingAssistDocument, setDrawingAssistPreview, commitPages,
    });
  }

  const {
    setPerspectiveRulerActive, addVanishingPointHandler, removeVanishingPointHandler, moveVanishingPointById,
    previewVanishingPointById, setPerspectiveEyeLevelY, previewPerspectiveEyeLevelY, setPerspectiveLockHorizon,
    alignPerspectiveToEyeLevel, toggleIsometricGridActive, setIsometricAngleDegClamped, previewIsometricAngleDegClamped,
    setIsometricCellSizeClamped, previewIsometricCellSizeClamped, previewIsometricOrigin, commitIsometricOrigin,
    cancelStudioDrawingAssistPreview, resetIsometricOrigin, addAdvancedRuler, duplicateAdvancedRuler, patchAdvancedRuler,
    previewAdvancedRuler, removeAdvancedRuler, selectAdvancedRuler, setActiveAdvancedRuler,
  } = createStudioDrawingAssistHandlers({
    canvasH,
    commitStudioDrawingAssistDocument,
    previewStudioDrawingAssistDocument,
    clearDrawingAssistPreview: () => setDrawingAssistPreview(null),
  });

  async function insertIsometricPrimitive(spec: StudioIsometricPrimitiveSpec): Promise<void> {
    const targetPageId = activePage.id;
    try {
      const {
        createStudioIsometricPrimitiveElements, planStudioIsometricPrimitive,
      } = await import("./workspace/isometric-solid");
      const plan = planStudioIsometricPrimitive({
        ...spec,
        originX: isometricOriginX,
        originY: isometricOriginY,
        angleDeg: isometricAngleDeg,
      });
      const ids = plan.faces.map(() => uid());
      const faces = createStudioIsometricPrimitiveElements(plan, {
        ids,
        baseColor: color,
        strokeWidth: Math.max(1, Math.min(8, strokeWidth)),
      });
      if (
        currentPageIdRef.current !== targetPageId
        || masterEditModeRef.current
        || activeSurfaceReviewLockedRef.current
      ) {
        setError("입체를 준비하는 동안 편집 페이지 또는 잠금 상태가 바뀌어 생성을 취소했어요.");
        return;
      }
      if (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current()) {
        setError("마지막 획을 원고에 확정하지 못해 아이소메트릭 입체를 추가하지 않았어요.");
        return;
      }
      const currentHistory = pagesHistoryRef.current;
      const currentHistoryIndex = Math.max(
        0,
        Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
      );
      const currentPages = currentHistory[currentHistoryIndex] ?? pages;
      const targetPage = currentPages.find((page) => page.id === targetPageId);
      if (!targetPage) {
        setError("입체를 추가할 페이지가 더 이상 존재하지 않아 생성을 취소했어요.");
        return;
      }
      // Rebase only the append onto the latest ref-backed page. The geometry module is lazy, so a
      // stroke, remote CRDT merge, or another primitive can commit while its first chunk loads.
      if (!commit([...targetPage.elements, ...faces], undefined, targetPageId)) return;
      setTool("select");
      setSelectedId(ids[ids.length - 1]!);
      setMarqueeIds(ids);
      const label = {
        box: "상자",
        cylinder: "원기둥",
        stairs: "계단",
        wedge: "쐐기",
      }[plan.kind];
      announceDrawingShortcut(`편집 가능한 아이소메트릭 ${label} ${faces.length}개 면을 만들었어요.`);
    } catch {
      setError(t("studio.hostStatus.isometricToolLoadFailed", "아이소메트릭 입체 도구를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
    }
  }

  function insertIsometricSolid(): void {
    const unit = clampIsometricCellSize(isometricCellSize);
    void insertIsometricPrimitive({
      kind: "box",
      width: unit * 3,
      depth: unit * 3,
      height: unit * 3,
    });
  }

  // patchEl과 동일하지만 commitCoalesced를 써서 연속 호출을 undo 1스텝으로 합친다(프레임 탐색 전용).
  function patchElCoalesced(id: string, patch: Partial<El>, key: string) {
    const target = elementById.get(id);
    if (target && isEffectivelyLocked(target, groups) && !isLayerMetadataPatch(patch)) return;
    commitCoalesced(elements.map((e) => (e.id === id ? ({ ...e, ...patch } as El) : e)), key);
  }

  function finishPatchElCoalescing(): void { coalesceKeyRef.current = null; }

  /**
   * 보기 전용 반전·회전은 캡처 픽셀에 굽지 않고, 스테이지 래스터는 언제나 **문서 전체**다.
   * 두 불변식과 복원 기하는 `studio-stage-document-view.ts` 가 단독으로 소유한다 — 여기서는
   * 현재 문서 크기·표시 배율만 넘긴다.
   */
  function readStageInDocumentView<T>(stage: Konva.Stage, read: () => T, capturePixelRatio = 1): T {
    return readStudioStageInDocumentView(
      stage,
      { documentWidth: canvasW, documentHeight: canvasH, effectiveScale: effScale, capturePixelRatio },
      read
    );
  }
  // 브랜드 킷 — 제목/본문 글꼴을 현재 선택된 텍스트/말풍선 요소에 적용.
  // selected가 없거나 text/bubble이 아니면 아무 것도 하지 않는다(패널의 canApplyFont로 사전 방지되지만 방어적으로 재확인).
  function applyBrandKitFont(font: string) {
    if (!selected || (selected.type !== "text" && selected.type !== "bubble")) return;
    patchEl(selected.id, { font } as Partial<El>);
  }
  // 브랜드 킷 — 로고를 문서 마스터에 적용(추가 또는 같은 자리 교체).
  // BRAND_KIT_LOGO_MASTER_ID 고정 id로 기존 브랜드 킷 로고 요소를 찾아 위치·크기를 그대로
  // 재사용하고(사용자가 마스터 편집 모드에서 옮겨둔 걸 존중), 없으면 placeBrandKitLogo로
  // 우하단에 새로 배치한다. locked/noClip은 여기서 설정하지 않는다 — composeMasterRenderElements가
  // 페이지 렌더 시에만 강제하며, 여기서 미리 잠그면 마스터 편집 모드에서 이 요소를 옮길 수 없게 된다.
  function applyBrandKitLogo(kit: BrandKit) {
    if (!kit.logo || collaborationDocumentLocked) return;
    const existing = master.elements.find((e) => e.id === BRAND_KIT_LOGO_MASTER_ID);
    const box =
      existing && existing.type === "image"
        ? { x: existing.x, y: existing.y, width: existing.width, height: existing.height, rotation: existing.rotation }
        : placeBrandKitLogo(canvasW, canvasH, kit.logo.width, kit.logo.height);
    const logoEl: El = { id: BRAND_KIT_LOGO_MASTER_ID, type: "image", src: kit.logo.dataUrl, ...box };
    setMaster(withMasterElements(master, [...master.elements.filter((e) => e.id !== BRAND_KIT_LOGO_MASTER_ID), logoEl]));
    setSharedDocumentNotice(null);
  }
  // 현재 캔버스 내용을 elId 이미지 요소의 새 프레임으로 캡처.
  async function captureAnimFrame(elId: string) {
    await runStudioCaptureAnimFrame({
      elId, element: elementById.get(elId), elements, stage: stageRef.current, effScale, capturedElementIdsRef,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation, setError,
      clearSelection: () => setSelectedId(null), readStageInDocumentView,
      revokeRasterHandoff: () => revokeStudioRasterHandoffRef.current(), allocateId: uid,
      markDocumentChanged: markStudioDocumentChanged, commit,
    });
  }
  async function captureTimelineKeyframe(trackId: string, frameIndex: number) {
    await runStudioCaptureTimelineKeyframe({
      trackId, frameIndex, element: elementById.get(trackId), stage: stageRef.current, effScale, animTimeline,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation, setError,
      clearSelection: () => setSelectedId(null), readStageInDocumentView,
      revokeRasterHandoff: () => revokeStudioRasterHandoffRef.current(), allocateId: uid,
      markDocumentChanged: markStudioDocumentChanged, updateActivePage,
    });
  }
  // 비교 검수로 보내기 — 캡처 시작 계정과 workId의 수신함에 넣고 회차 룸이 같은 소유자 원문만 소비한다.
  async function sendCurrentPageToCompareReview() {
    await runStudioSendCurrentPageToCompareReview({
      workId, studioAuthReady, studioAuthUserId,
      storage: typeof window !== "undefined" ? window.localStorage : null,
      stageRef, selectedId, activePage, activePageIndex, revokeStudioRasterHandoffRef,
      getAuthUserId, readStageInDocumentView, setSelectedId, announceDrawingShortcut, setError,
      tooLargeMessage: t("studio.hostStatus.reviewCanvasTooLarge", "캔버스가 너무 커서 비교 검수로 보내지 못했어요. 페이지를 나눠서 다시 시도하세요."),
      sendFailedMessage: t("studio.hostStatus.reviewSendFailed", "비교 검수로 보내지 못했어요. 브라우저 저장 공간을 확인하세요."),
    });
  }
  function addEl(el: El): boolean {
    if (!commit([...elements, el])) return false;
    setSelectedId(el.id);
    setTool("select");
    return true;
  }
  // ── 레이어 그룹(폴더) ── 그룹 생성/해제·잠금·정렬·그룹 삭제·요소 그룹 재배치와
  // 공유 3D 장면 병합 충돌 판정은 layer/studio-layer-operations 팩토리로 옮겼다.

  function selectLayersFromNavigator(ids: readonly string[]) {
    const validIds = [...new Set(ids)].filter((id) => elementById.has(id)).slice(0, 500);
    setTool("select");
    // 레이어 패널 선택은 명시적인 최상위 선택이다. 캔버스에서 다른 그룹 내부에 들어간
    // activeGroupId를 남기면 이후 클릭이 유령 그룹의 자식 선택 규칙을 계속 사용한다.
    applyGroupSelectionState({
      ...selectionShapeForIds(validIds),
      activeGroupId: null,
    });
  }
  function patchLayerItems(
    ids: readonly string[],
    resolvePatch: (element: El) => Partial<El>,
    options?: { readonly coalesceKey?: string },
  ) {
    const next = planStudioLayerItemsPatch(elements, ids, resolvePatch);
    if (!next) return;
    if (options?.coalesceKey) commitCoalesced(next, options.coalesceKey);
    else commit(next);
  }

  /**
   * Paper는 Worker 안에서 정리된 경로 suggestion만 계산한다. 선택 획·페이지·Undo frontier와
   * 잠금이 시작 시점과 정확히 같을 때에만 같은 ID의 DrawEl로 치환해 canonical commit 1회를
   * 수행한다. 취소·페이지 전환·원격 변경 뒤 도착한 결과는 문서 권위를 얻지 못한다.
   */
  const {
    applyPaperVectorRefinement, applyPathBooleanCombine, applyPathBooleanCombineSync,
  } = createStudioPageVectorOps({
    paperVectorRefinementUnavailableReason, selected, elementById, nodeSmoothStrength, pageEditLocked, masterEditMode, activePage, animTimeline,
    drawingRef, drawingPointerTransportRef, pendingStrokeCommitsRef, flushPendingStrokeCommitsRef, pathBooleanRunIdRef, pathBooleanActiveRef,
    pathBooleanAbortRef, pathBooleanClientRef, paperVectorRefinementRunIdRef, paperVectorRefinementActiveRef, paperVectorRefinementAbortRef,
    paperVectorRefinementRequestSequenceRef, paperVectorRefinementEngineEpochRef, paperVectorRefinementClientRef, currentPageIdRef,
    masterEditModeRef, activeElementsRef, activeGroupsRef, activeSurfaceReviewLockedRef, selectedIdRef, marqueeIdsRef, activeGroupIdRef,
    captureStudioMutationTicket, canApplyStudioMutation, currentCanvasSelectionIds, commit, applyGroupSelectionState, setError,
    setPaperVectorRefinementBusy, setPathBooleanBusy, setSelectedId, setMarqueeIds, announceDrawingShortcut,
  });

  /**
   * 레이어 병합·내비게이터 액션·명시적 삭제 명령과 레이어 그룹(폴더) 명령 —
   * layer/studio-layer-operations 팩토리로 추출.
   * 검토 잠금·마스터 편집·live 자원 잠금 게이트와 단일 undo 계약은 추출된 본문 안에 그대로 있다.
   * (commitLayerMergePlan·shared3dStageMergeConflictReason 은 팩토리 내부에서만 쓰여 페이지로
   * 되돌려받지 않는다.)
   */
  const {
    applyExtendedBlendMergeDown, handleLayerNavigatorAction, deleteLayerElements, addLayerGroup, groupSelectedElements,
    completeSelectedGroupId, ungroupSelectedElements, enterCompleteSelectedGroup, toggleSelectedElementsLocked,
    reorderSelectedElements, assignElementToGroup,
  } = createStudioLayerOperations({
    elements, groups, elementById, selected, selectedId, activePage, animTimeline, masterEditMode, pageEditLocked, activeSurfaceReviewLocked,
    layerMergeBusy, extendedBlendMode, extendedBlendOpacity, coalesceKeyRef, activeGroupIdRef, marqueeIdsRef, currentCanvasSelectionIds,
    beginLiveResourceEditAsync, endLiveResourceEdit, commit, updateActivePage, patchLayerItems, moveLayer, applyGroupSelectionState,
    markStudioDocumentChanged, setError, setLayerMergeBusy, setSelectedId, setMarqueeIds, setActiveGroupId, announceDrawingShortcut,
  });
  // ── 페이지 관련 명령 조작 (pure studio-pages로 위임 — 동일 동작 유지 + 고도화) ──────────────────────────────────────────────
  const {
    addPage, insertPageBefore, insertPageAfter, duplicatePage, duplicatePageMirrored, deletePage, deletePagesBulk, movePageUp,
    movePageDown, movePagesBulk, clearPageFor, applyGradeToAll, applyBgToAll, movePageToTop, movePageToBottom, reorderPage,
    pageDnd, commitInitializedPages,
  } = useStudioPageManagement({
    pages,
    pagesHistoryRef,
    pagesHiRef,
    activePage,
    currentPageId,
    setCurrentPageId,
    pendingStrokeCommitsRef,
    flushPendingStrokeCommitsRef,
    commitPages,
  });
  function addRenderedImage(
    src: string,
    width: number,
    height: number,
    aiProvenance?: StudioPublishAiProvenance,
    isAnimatedGif = false,
    elementPatch?: Partial<ImageEl> & { name?: string },
    insertionPlacement?: CanvasImagePlacement
  ): boolean {
    setError(null);
    const element = createCanvasImageElement({
      id: uid(),
      src,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      sourceWidth: width,
      sourceHeight: height,
      placement: insertionPlacement ?? nextAssetInsertionPlacement(),
    });
    return addEl({
      ...element,
      ...(aiProvenance ? { aiProvenance } : {}),
      ...(isAnimatedGif ? { isAnimatedGif: true } : {}),
      ...elementPatch,
    });
  }
  const cutScope = { namedDocument: Boolean(studioRoute.draftId || studioRoute.documentId), workId, remixId,
    shared: expectsSharedDocument, joined: joinedStudioLiveJam, draftStatus: draftCollaboration?.status };
  const cutScopeRef = useRef(cutScope); cutScopeRef.current = cutScope;
  const ownsSoleLocalDraft = () => canStoreStudioLocalVrmCut({ ...cutScopeRef.current, peerCount: studioLiveRoomRef.current?.getPeers().length ?? 0 });
  const savedBg3dInsertIntent = useRef(0);
  const insertSavedBg3dMaterial = bindStudioSavedBg3dInsertion({
    intent: savedBg3dInsertIntent, elements, captureMutationTicket: captureStudioMutationTicket,
    canApplyMutation: canApplyStudioMutation, readAssets: () => assetsRef.current,
    readScope: () => ({ menu: menuSessionRef.current, pageId: currentPageIdRef.current, master: masterEditModeRef.current,
      reviewLocked: activeSurfaceReviewLockedRef.current, elements: activeElementsRef.current,
      revision: pagesHistoryRef.current[pagesHiRef.current], selectedId: selectedIdRef.current,
      marqueeIds: marqueeIdsRef.current, groupId: activeGroupIdRef.current, ownsLocalDraft: ownsSoleLocalDraft() }),
    addImage: addRenderedImage, closeMenu: (target) => setMenuSession((current) =>
      current === target ? reduceStudioMenuSession(current, { type: "tool-menu.close" }) : current),
    reportReadFailure: () => setError(t("studio.hostStatus.materialFileReadFailed", "소재 파일을 읽지 못했어요.")),
  });
  const applyBg3dRenderedImage = bindStudioBg3dRenderedImage({
    setError, activeElementsRef,
    readCurrentPage: () => (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find(page => page.id === activePage.id), setStatusNotice,
    elementById, groups, patchEl, canvasH, addEl, isRealtimeTeamSession, scopedWriteRuntime, workId, canStoreLocalVrmCut: ownsSoleLocalDraft,
    cutDocumentKey: autosaveKey, elements, activePage, bg3dDccSourceRef, commit, setSelectedId, setTool, announceDrawingShortcut, masterEditMode,
    pageEditLocked, currentStudioDrawingAssistDocument, bg3dDccShotMappingsRef, bg3dMutationTicketRef, canApplyStudioMutation, currentPageIdRef,
    authorizedWorkAssetScopeId, studioAuthUserId, studioCrdtDocumentRef, studioCrdtSceneRuntimeRef, studioCrdtOperationSyncReady,
    collaborationDocumentLocked, studioFilterMaskPublicationClockRef, studioFilterMaskPublicationGenerationRef,
    queueStudioBg3dMagicFilterMaskPublication: (...args: Parameters<typeof queueStudioBg3dMagicFilterMaskPublication>) => queueStudioBg3dMagicFilterMaskPublication(...args),
    collaborationAccessRef, setDrawingAssistPreview,
  });
  async function addBuiltinRasterAsset(asset: StudioRasterAsset) {
    if (builtinRasterBusyId) return false;
    const mutationTicket = captureStudioMutationTicket();
    const targetFrame = selected?.type === "frame"
      ? {
          x: selected.x,
          y: selected.y,
          width: selected.width,
          height: selected.height,
        }
      : null;
    const insertionPlacement = targetFrame ? undefined : nextAssetInsertionPlacement();
    setBuiltinRasterBusyId(asset.id);
    setError(null);
    try {
      const response = await fetch(resolveAssetUrl(asset.src), { headers: { Accept: asset.mimeType } });
      if (!response.ok) throw new Error(t("studio.hostStatus.materialLoadFailedStatus", { status: response.status }, "소재 파일을 불러오지 못했어요. ({status})"));
      const blob = await response.blob();
      await verifyStudioRasterAssetBlob(asset, blob);
      const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(t("studio.hostStatus.materialFileReadFailed", "소재 파일을 읽지 못했어요.")));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
      if (!canApplyStudioMutation(mutationTicket)) return false;

      let element = createCanvasImageElement({
        id: uid(),
        src,
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        sourceWidth: asset.width,
        sourceHeight: asset.height,
        horizontalInset: 80,
        placement: insertionPlacement,
      });
      if (targetFrame) {
        const inset = Math.max(10, Math.min(targetFrame.width, targetFrame.height) * 0.04);
        const maxWidth = Math.max(1, targetFrame.width - inset * 2);
        const maxHeight = Math.max(1, targetFrame.height - inset * 2);
        const scale = Math.min(maxWidth / asset.width, maxHeight / asset.height, 1);
        const width = Math.round(asset.width * scale);
        const height = Math.round(asset.height * scale);
        element = {
          ...element,
          x: Math.round(targetFrame.x + (targetFrame.width - width) / 2),
          y:
            asset.defaultPlacement === "frame-bottom-center"
              ? Math.round(targetFrame.y + targetFrame.height - height - inset)
              : Math.round(targetFrame.y + (targetFrame.height - height) / 2),
          width,
          height,
        };
      }

      const additions = buildStudioRasterAssetElements(asset, element, uid);
      if (!commit([...activeElementsRef.current, ...additions])) return false;
      setSelectedId(additions.at(-1)?.id ?? element.id);
      setTool("select");
      setMenu(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("studio.hostStatus.materialCanvasAddFailed", "소재를 캔버스에 추가하지 못했어요."));
      return false;
    } finally {
      setBuiltinRasterBusyId(null);
    }
  }
  // 스톡 사진(Unsplash) 삽입 — addRenderedImage와 동일한 배치 정책(createCanvasImageElement로 캔버스
  // 중앙에 맞춰 배치)이되, 크레딧 메타데이터를 함께 얹는다는 점만 다르다. StudioStockImagePanel이 이미
  // (1) 데이터 URL로 인라인 변환하고 (2) download_location 트리거를 쐈으므로, 여기서는 캔버스 배치만
  // 신경 쓰면 된다.
  function insertStockImage(photo: StudioStockPhoto, dataUrl: string, width: number, height: number) {
    setError(null);
    const base = createCanvasImageElement({
      id: uid(),
      src: dataUrl,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      sourceWidth: width,
      sourceHeight: height,
      placement: nextAssetInsertionPlacement(),
    });
    addEl({ ...base, stockImageCredit: photo.credit });
  }
  function splitFrameSelected(orientation: "horizontal" | "vertical") {
    if (!selected || selected.type !== "frame") return;
    const planned = planStudioSplitFrameSelected({
      frame: selected, orientation, panelSplitRatio, panelGutter, elements, groups, allocateId: uid,
    });
    updateActivePage({ elements: planned.elements, groups: planned.groups });
    setSelectedId(planned.selectedId);
  }
  function addFocusLines() {
    addEl(createStudioFocusLinesElement(uid()));
  }
  function addSpeedLines() {
    addEl(createStudioSpeedLinesElement(uid()));
  }
  function yieldQuickStart() {
    // 첫 조작은 코치를 영구히 지우지 않는다 — 접힌 "사용법" 상태로 남겨 두고,
    // 영구 dismiss 는 패널의 ✕ 와 카드 안에서의 Esc 만 기록한다.
    setQuickStartOpen(false);
    setQuickStartYielded(true);
  }
  function dismissQuickStart() {
    setQuickStartOpen(false);
    setQuickStartYielded(false);
    if (quickStartDismissedRef.current) return;
    quickStartDismissedRef.current = true;
    setQuickStartDismissed(true);
    persistStudioUiBooleanPreference("quick-start-dismissed", true);
  }
  function openQuickComicWizard() {
    dismissQuickStart();
    setMenu(null);
    setQuickComicOpen(true);
  }
  function dismissMobileHint() {
    mobileHintDismissedRef.current = true;
    setMobileHintDismissed(true);
    persistStudioUiBooleanPreference("mobile-hint-dismissed", true);
  }
  // 캔버스 transient surface priority: autosave > drawing feedback > first-use coach.
  // Several independent floating notices used to cover the same mobile pixels at once.
  const showMobileHint =
    isMobile &&
    uiBooleanPreferencesReady &&
    !mobileHintDismissed &&
    workHydrated &&
    !showQuickStart &&
    !hasAutosave && elements.length === 0 &&
    drawingShortcutNotice === null;
  function openQuickStartMenu(nextMenu: Extract<StudioMenu, "template" | "char" | "bubble">) {
    setTool("select");
    setSelectedId(null);
    setMenu(nextMenu);
    dismissQuickStart();
  }
  function openWorkMetadataStep(status: "published" | "draft") {
    preloadStudioCaptureReadinessRuntime();
    preloadStudioSavePayloadRuntime();
    runStudioOpenWorkMetadataStep({
      status, isMobile, mobileSheetAutofocusTargetRef, propsSheetRef, titleInputRef,
      setPendingSaveIntent, setMenu, openInspectorRoute, dismissQuickStart,
    });
  }
  const {
    captureDeferredComipoAction, canApplyDeferredComipoAction, applyQuickComicInput, applySceneSnapshot, startFromExample,
  } = useStudioQuickComic({
    elements, pages, activePage, activePageIndex, collaborationDocumentLocked, collaborationLockMessage, pagesHistoryRef, pagesHiRef,
    comipoActionBusyRef, captureStudioMutationTicket, canApplyStudioMutation, setCanvasH, setBg, setBgGrad, setWebtoonTheme, setCurrentTemplate,
    setTool, setMenu, setSelectedId, setMarqueeIds, setQuickComicOpen, setSceneSnapshotOpen, dismissQuickStart, commit, commitPages, undo,
    announceDrawingShortcut, setError,
  });
  function removeSelected() {
    if (marqueeIds.length > 0) {
      deleteLayerElements(marqueeIds);
      return;
    }
    if (selectedId) deleteLayerElements([selectedId]);
  }
  // 말풍선 병합 — 겹친 말풍선 2~6개를 하나의 외곽선으로 합친다(studio-bubble-merge). 생존자
  // (z-순서 맨 뒤)에 병합 patch를 적용하고 나머지는 제거해 단일 undo로 커밋한다. theme는 문서
  // 전역 webtoonTheme(모든 말풍선이 이 값으로 렌더). polygon-clipping 로드가 비동기라 await 뒤
  // 커밋 티켓으로 세션 도중 변경을 방어한다(bake 계열과 동일 관례).
  const studioAuthoringCommands = createStudioAuthoringSourceCommands({
    getSnapshot: () => {
      const page = (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find((candidate) => candidate.id === currentPageIdRef.current);
      return { pageId: currentPageIdRef.current, elements: page?.elements ?? activeElementsRef.current, groups: page?.groups ?? [],
        selectedIds: marqueeIdsRef.current.length ? marqueeIdsRef.current : selectedIdRef.current ? [selectedIdRef.current] : [] };
    },
    captureTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
    canMutate: () => !masterEditModeRef.current && !collaborationAccessRef.current.locked && !activeSurfaceReviewLockedRef.current && !documentSaveInFlightRef.current,
    isDrawing: canvasEditingGestureIsOwned, commit, setError,
    select: (id) => { setSelectedId(id); setMarqueeIds([]); },
  });
  async function mergeSelectedBubbles() {
    if (elements.some((element) => marqueeIds.includes(element.id) && element.type === "image" && element.proceduralSvg)) {
      await studioAuthoringCommands.mergeSelected(); return;
    }
    await runStudioMergeSelectedBubbles({
      activeSurfaceReviewLocked, marqueeIds, elements, webtoonTheme,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      commit, setMarqueeIds, setSelectedId, setError,
    });
  }
  function moveLayer(id: string, dir: "up" | "down") {
    runStudioMoveLayer({ elements, id, dir, commit });
  }
  const {
    metaEditPageId, setMetaEditPageId, commitPageMeta, commitShotTag, copySelectedElements, cutSelectedElements,
    pasteStudioElementsFromClipboard, duplicateSelected,
  } = useStudioPageClipboard({
    activePage, pages, masterEditMode, activeSurfaceReviewLocked, activeSurfaceReviewLockedRef, collaborationDocumentLocked,
    collaborationLockMessage, elements, selectedId, marqueeIds, groups, animTimeline, canvasH, editing, timelapseCapturing, studioAuthUserId,
    workId, currentPageIdRef, masterEditModeRef, captureStudioMutationTicket, canApplyStudioMutation, deleteLayerElements, commit, commitPages,
    nextAssetInsertionPlacement, addRenderedImage, setMarqueeIds, setSelectedId, setTool, announceDrawingShortcut, setError,
  });
  const {
    nudgeSelected, alignSelected, flipSelected, rotateSelectedQuarter, shearSelected, applyFigmaSelectionLayoutPatch, reorder,
  } = useStudioSelectionTransform({
    elements, selectedId, selected, marqueeIds, groups, activeGroupIdRef, canvasH, completeSelectedGroupId, commit, commitCoalesced, patchEl,
    reorderSelectedElements, setError, announceDrawingShortcut,
  });
  // 마스터 편집 모드에서는 페이지 히스토리 이동을 잠근다 — 마스터 편집은 히스토리 미포함이라 화면과 어긋난다.
  /**
   * History transitions must never leave a pre-receipt live surface above the new canonical snapshot.
   * Undo/redo is a document-authority change, so rebuild the transient ink presentation from history
   * instead of waiting for an older surface handoff queue to discover the tombstone on a later frame.
   */
  function resetTransientInkPresentationForHistoryTransition(): void {
    runStudioResetTransientInkForHistoryTransitionRefs({
      liveInkOverlayClearGenRef, liveInkOverlayRendererRef, liveRetainedMediaOverlayRendererRef,
      liveDynamicBrushOverlayRendererRef, liveWetInkOverlayRendererRef, draftPreviewStoreRef,
      liveDraftPendingRef, liveDraftVisualRef, liveDraftDirectRef, pendingStrokeAdmissionRef,
      cancelAllLiveStrokeBackendAudits, gpuLiveSourceJournalRef, gpuLiveSourceJournalFirstStrokeIndexRef,
      gpuLiveOperationOrderKeyRef, pendingGpuStrokesRef, pendingGpuDrawAuthoritiesRef,
      gpuFinalReceiptRequestIdsRef, gpuFinalCrdtPublishedRequestIdsRef, gpuLiveInkPinnedRef,
      gpuLiveAcceptedRequestIdRef, gpuFinalReceiptStrokeRef, gpuFinalReceiptRequestIdRef,
      gpuPinReceiptWatchdogRef, cancelGpuPinnedRequestWatchdog, committedInkSurfaceHandoffsRef,
      committedInkRetainedRetryRef, clearSkiaCommittedInkRuntime: () => skiaCommittedInkRuntime.clear(),
      committedInkSurfaceHandoffRafRef, webGpuCanvasHandleRef, liveDraftLayerRef, mainLayerRef,
    });
  }

  const scopedHistory = createStudioScopedHistory({
    owner: collaborationAccessRef, getHistory: () => pagesHistoryRef.current, getIndex: () => pagesHiRef.current, getPending: () => pendingStrokeCommitsRef.current?.strokes ?? [],
    flushPending: () => pendingStrokeCommitsRef.current === null || flushPendingStrokeCommitsRef.current(), blocked: () => scopedCanvasBoundaryRef.current.locked || documentSaveInFlightRef.current || drawingRef.current !== null || hokusaiLiveFinalizingRef.current || livingInkFinalizingRef.current,
    entryKind: (direction) => (direction === "undo" ? readStudioHistoryJournalUndoEntry : readStudioHistoryJournalRedoEntry)(historyJournalRef.current)?.kind ?? null, publish: publishStudioCrdtHistoryTransition,
    reportError: setError, onApplied: (direction, next, index) => { resetTransientInkPresentationForHistoryTransition(); recordStudioHistoryUndoRedo(direction, [...next], index); commitStudioHistoryJournal(stepStudioHistoryJournal(historyJournalRef.current, direction)); pagesHiRef.current = index; setPagesHi(index); },
  });
  function undo() {
    if (masterEditMode) return; if (collaborationDocumentLocked) { scopedHistory.undo(); return; }
    const pendingLivingInkHandoff = livingInkCanonicalHandoffRef.current;
    if (pendingLivingInkHandoff) {
      releaseStudioLivingInkPresentation(pendingLivingInkHandoff.token);
    }
    const livingInkStroke = livingInkStrokeRef.current;
    if (livingInkStroke) {
      if (livingInkStroke.transactionCommitted) {
        releaseStudioLivingInkPresentation();
      } else {
        if (hasActiveDrawingPointerSession()) discardDrawingPointerSession();
        else discardStudioLivingInkStroke(livingInkStroke.strokeId);
        announceDrawingShortcut(t("studio.hostStatus.livingInkStrokeSaveCanceled", "저장 중이던 수채 번짐 획을 취소했어요"));
        return;
      }
    }
    const hokusaiStroke = hokusaiLiveStrokeRef.current;
    if (hokusaiStroke) {
      if (hokusaiStroke.transactionCommitted) {
        // The exact image is already the latest history entry. Release its temporary presentation
        // first, then let the ordinary history undo below remove source+PNG atomically.
        releaseStudioHokusaiLivePresentation(hokusaiStroke);
      } else {
        // Before the one-entry transaction exists, this live/finalizing stroke itself is the last
        // user action. Abort it instead of undoing an unrelated older history snapshot.
        if (hasActiveDrawingPointerSession()) discardDrawingPointerSession();
        else discardStudioHokusaiLiveStroke(hokusaiStroke.strokeId);
        announceDrawingShortcut(t("studio.hostStatus.naturalMediaStrokeSaveCanceled", "저장 중이던 자연매체 획을 취소했어요"));
        return;
      }
    }
    // Multiple pending strokes first enter per-stroke history, so Undo removes only the last one.
    // A single retained stroke keeps its exact pixels while its CRDT visibility is undone.
    // Retained overlay strokes stay out of Konva until idle flush. Flushing them on undo makes
    // redo restore the committed remesh, which can diverge from the still-visible overlay.
    const pendingRetained = pendingStrokeCommitsRef.current;
    if (
      pendingRetained
      && pendingRetained.strokes.length === 1
      && pendingRetained.strokes.every((stroke) => (
        studioLiveRetainedMediaOverlaySupportsElement(stroke)
      ))
    ) {
      undoStudioRetainedStrokeHistory({
        pending: pendingStrokeCommitsRef, undone: pendingUndoneStrokeCommitsRef,
        getPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
        getHistoryIndex: () => pagesHiRef.current,
        isBlocked: (batch) => documentSaveInFlightRef.current
          || pendingBatchAwaitsSelectedGpuFinalReceipt(batch),
        publish: publishStudioCrdtHistoryTransition,
        onUndone: (taken) => {
          const ids = taken.strokes.map((stroke) => stroke.id);
          abortDeferredStrokePostprocess(ids);
          liveRetainedMediaOverlayRendererRef.current.hideSettledPixels(ids);
          // The retained-stroke path intentionally lives outside page history, but the CRDT
          // publication can already have echoed the pending element into the current page before
          // Undo. Replace only the current snapshot with the authoritative pre-stroke projection
          // so Konva cannot keep a stale committed shape visible while the retained overlay is
          // hidden. This does not create a history entry; Redo restores the same current snapshot.
          const currentHistory = pagesHistoryRef.current;
          const currentIndex = pagesHiRef.current;
          const currentPages = currentHistory[currentIndex] ?? pages;
          const pendingIds = new Set(ids);
          const withoutPending = currentPages.map((page) => ({
            ...page,
            elements: page.elements.filter((element) => !pendingIds.has(element.id)),
          }));
          currentHistory[currentIndex] = withoutPending;
          pagesHistoryRef.current = currentHistory;
          setPagesHistoryState([...currentHistory]);
          // A retained stroke can already have crossed the live/committed surface boundary before
          // Undo reaches this callback. Rebuild every transient presentation now; otherwise the
          // hidden retained overlay can be replaced by a stale committed raster for one or more
          // frames until the normal history transition renderer catches up.
          resetTransientInkPresentationForHistoryTransition();
          mainLayerRef.current?.batchDraw();
          if (liveDraftVisualRef.current?.mode === "eraser") {
            liveDraftVisualRef.current = null;
            liveDraftDirectRef.current = false;
            mainLayerRef.current?.batchDraw();
          }
          markStudioDocumentChanged();
          syncPendingStrokeSignal();
          setAutosaveRetryNonce((current) => current + 1);
          setHasPendingOverlayCommit(false);
          setHasUndonePendingOverlay(true);
          triggerStudioUiMicroFoleyIfLoaded("undo");
        },
        persist: (stablePages) =>
          persistPendingStrokeEmergencyAutosaveRef.current("pointerup", stablePages),
      });
      return;
    }
    const pendingBeforeUndo = pendingStrokeCommitsRef.current;
    if (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current()) {
      // 잠금·저장 중이라 히스토리에 못 넣는 배치는 예전 계약대로 폐기가 유일한 되돌림이다.
      discardPendingStrokeCommitsRef.current();
      return;
    }
    // 통합 저널의 최신 항목이 사이드카면, 그 문서를 되돌리고 `pagesHi` 는 건드리지 않는다.
    // 예전에는 여기서 배리어가 "되돌릴 수 없다"고 알리기만 했다 — 이제 진짜로 되돌린다.
    const undoEntry = readStudioHistoryJournalUndoEntry(historyJournalRef.current);
    if (undoEntry?.kind === "sidecar") {
      if (!restoreStudioSidecarDocument(undoEntry, "undo")) return;
      commitStudioHistoryJournal(stepStudioHistoryJournal(historyJournalRef.current, "undo"));
      triggerStudioUiMicroFoleyIfLoaded("undo");
      announceDrawingShortcut(
        `${studioHistoryJournalSidecarLabel(undoEntry.target)} 편집을 실행 취소했어요`
      );
      return;
    }
    advancedFillRunIdRef.current += 1;
    advancedFillAbortRef.current?.abort();
    advancedFillAbortRef.current = null;
    setAdvancedFillBusy(false);
    setAdvancedFillPreview(null);
    setAdvancedFillStatus(null);
    // flush 는 pagesHistoryRef/pagesHiRef 를 **동기** 전진시키지만 이 렌더의 pagesHistory/pagesHi
    // 는 아직 옛 값이다. 방금 안착한 획을 그대로 지나치지 않도록 ref 에서 읽는다.
    const undoHistory = pagesHistoryRef.current;
    const undoIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, undoHistory.length - 1))
    );
    const undoBasePages = undoHistory[undoIndex] ?? pages;
    const nextIndex = Math.max(0, undoIndex - 1);
    const nextSnapshot = undoHistory[nextIndex];
    const offlineRealtimeStrokeIds = pendingStrokeRealtimeHistory.idsForUndo(
      pendingBeforeUndo, pendingStrokeCommitsRef.current, undoIndex,
    );
    if (nextSnapshot && !publishStudioCrdtHistoryTransition(
      undoBasePages,
      nextSnapshot,
      offlineRealtimeStrokeIds,
    )) return;
    if (nextIndex !== undoIndex && nextSnapshot) {
      resetTransientInkPresentationForHistoryTransition();
      recordStudioHistoryUndoRedo("undo", nextSnapshot, nextIndex);
    }
    // `setPagesHi` 는 저장 중이면 거절한다. 거절될 갱신으로 ref 를 앞세우면 렌더 없이
    // ref 와 상태가 어긋난 채 남으므로, 커밋 경로와 같은 게이트를 먼저 통과시킨다.
    if (documentSaveInFlightRef.current) {
      setError(t("studio.hostStatus.savingWorkLocked", "저장 중에는 원고를 변경할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요."));
      return;
    }
    pagesHiRef.current = nextIndex;
    // 스냅샷이 실제로 한 칸 움직였을 때만 저널 커서를 내린다 — 바닥에서 누른 ⌘Z 가 커서만
    // 앞세워 저널과 `pagesHi` 를 어긋나게 하면 안 된다.
    if (nextIndex !== undoIndex) {
      commitStudioHistoryJournal(stepStudioHistoryJournal(historyJournalRef.current, "undo"));
      triggerStudioUiMicroFoleyIfLoaded("undo");
    }
    setPagesHi(nextIndex);
  }
  function redo() {
    if (masterEditMode) return; if (collaborationDocumentLocked) { scopedHistory.redo(); return; }
    const pendingLivingInkHandoff = livingInkCanonicalHandoffRef.current;
    if (pendingLivingInkHandoff) {
      releaseStudioLivingInkPresentation(pendingLivingInkHandoff.token);
    }
    const livingInkStroke = livingInkStrokeRef.current;
    if (livingInkStroke && !livingInkStroke.transactionCommitted) {
      announceDrawingShortcut("수채 번짐 획을 저장한 뒤 다시 실행할 수 있어요");
      return;
    }
    if (livingInkStroke?.transactionCommitted) releaseStudioLivingInkPresentation();
    const hokusaiStroke = hokusaiLiveStrokeRef.current;
    if (hokusaiStroke && !hokusaiStroke.transactionCommitted) {
      announceDrawingShortcut("자연매체 획을 저장한 뒤 다시 실행할 수 있어요");
      return;
    }
    if (hokusaiStroke?.transactionCommitted) {
      releaseStudioHokusaiLivePresentation(hokusaiStroke);
    }
    const undoneRetained = pendingUndoneStrokeCommitsRef.current;
    if (undoneRetained && pagesHiRef.current === undoneRetained.historyIndex) {
      resumeStudioRetainedStrokeHistory({
        undone: pendingUndoneStrokeCommitsRef,
        pending: pendingStrokeCommitsRef,
        getHistoryIndex: () => pagesHiRef.current,
        getPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
        getActivePageId: () => currentPageIdRef.current,
        isBlocked: () => documentSaveInFlightRef.current || drawingRef.current !== null,
        flushPending: () => flushPendingStrokeCommitsRef.current(),
        publish: publishStudioCrdtHistoryTransition,
        onResumed: () => {
          // Redo of a retained stroke is also outside page-history navigation. If Undo had to
          // remove an already-echoed pending element from the current snapshot, restore that same
          // snapshot projection immediately instead of waiting for another CRDT round trip.
          const currentHistory = pagesHistoryRef.current;
          const currentIndex = pagesHiRef.current;
          const currentPages = currentHistory[currentIndex] ?? pages;
          const restored = currentPages.map((page) => {
            if (page.id !== undoneRetained.pageId) return page;
            const existing = new Set(page.elements.map((element) => element.id));
            return {
              ...page,
              elements: [
                ...page.elements,
                ...undoneRetained.strokes.filter((stroke) => !existing.has(stroke.id)),
              ],
            };
          });
          currentHistory[currentIndex] = restored;
          pagesHistoryRef.current = currentHistory;
          setPagesHistoryState([...currentHistory]);
          mainLayerRef.current?.batchDraw();
          setHasUndonePendingOverlay(false);
          setHasPendingOverlayCommit(true);
          syncPendingStrokeSignal();
          setUnloadGuardArmed(true);
          triggerStudioUiMicroFoleyIfLoaded("redo");
        },
        showOverlay: (ids) => liveRetainedMediaOverlayRendererRef.current.showSettledPixels(ids),
        showEraser: (stroke) => {
          liveDraftVisualRef.current = stroke;
          liveDraftDirectRef.current = true;
          mainLayerRef.current?.batchDraw();
        },
        persist: () => persistPendingStrokeEmergencyAutosaveRef.current("pointerup"),
        retryDelayMs: DEFERRED_STROKE_COMMIT_RETRY_MS,
        maxRetries: DEFERRED_STROKE_COMMIT_MAX_RETRIES,
      });
      return;
    }
    // 대기 획을 먼저 히스토리에 안착시킨다 — 이번 redo 입력은 동기화로 소비된다.
    if (pendingStrokeCommitsRef.current) {
      flushPendingStrokeCommitsRef.current();
      return;
    }
    // undo 와 거울: 다음 항목이 사이드카면 그 문서를 다시 적용하고 `pagesHi` 는 건드리지 않는다.
    const redoEntry = readStudioHistoryJournalRedoEntry(historyJournalRef.current);
    if (redoEntry?.kind === "sidecar") {
      if (!restoreStudioSidecarDocument(redoEntry, "redo")) return;
      commitStudioHistoryJournal(stepStudioHistoryJournal(historyJournalRef.current, "redo"));
      triggerStudioUiMicroFoleyIfLoaded("redo");
      announceDrawingShortcut(
        `${studioHistoryJournalSidecarLabel(redoEntry.target)} 편집을 다시 실행했어요`
      );
      return;
    }
    advancedFillRunIdRef.current += 1;
    advancedFillAbortRef.current?.abort();
    advancedFillAbortRef.current = null;
    setAdvancedFillBusy(false);
    setAdvancedFillPreview(null);
    setAdvancedFillStatus(null);
    const nextIndex = Math.min(pagesHistory.length - 1, pagesHi + 1);
    const nextSnapshot = pagesHistory[nextIndex];
    const offlineRealtimeStrokeIds = pendingStrokeRealtimeHistory.idsForRedo(
      pagesHi, nextIndex,
    );
    if (nextSnapshot && !publishStudioCrdtHistoryTransition(
      pages,
      nextSnapshot,
      offlineRealtimeStrokeIds,
    )) return;
    if (nextIndex !== pagesHi && nextSnapshot) {
      resetTransientInkPresentationForHistoryTransition();
      recordStudioHistoryUndoRedo("redo", nextSnapshot, nextIndex);
      commitStudioHistoryJournal(stepStudioHistoryJournal(historyJournalRef.current, "redo"));
      triggerStudioUiMicroFoleyIfLoaded("redo");
    }
    setPagesHi(nextIndex);
  };
  companionHistoryHandlerRef.current = (action) => {
    // 메뉴의 transition 완료 전에도 입력 명령은 최신 pending 권위를 읽는다.
    const canUndo = pagesHiRef.current > 0 || studioHistorySidecarUndoAvailable || Boolean(pendingStrokeCommitsRef.current?.strokes.length);
    const canRedo = pagesHiRef.current < pagesHistoryRef.current.length - 1 || studioHistorySidecarRedoAvailable || Boolean(pendingUndoneStrokeCommitsRef.current?.strokes.length);
    routeStudioCompanionHistory({ action, blocked: masterEditMode, canUndo: collaborationDocumentLocked ? scopedHistory.canUndo() : canUndo, canRedo: collaborationDocumentLocked ? scopedHistory.canRedo() : canRedo, undo, redo });
  };
  const {
    fitCanvasToViewport, fitCanvasToWidth, preserveStudioViewBeforeCapture, resetView, setActualPixelView,
    toggleHorizontalCanvasView, rotateCanvasView, resetCanvasViewRotation, toggleGrayscaleView, saveCurrentStudioView,
    restoreSavedStudioView, togglePerspectiveGuideView, zoomToSelection,
  } = useStudioPageViewControls({
    viewTransformSuppressed,
    viewTransformSuppressedRef,
    zoomLockedRef,
    wrapRef,
    isFullscreen,
    maximized,
    mobileImmersive,
    canvasOnlyMode,
    activePage,
    scale,
    setScale,
    zoom,
    setZoom,
    effScale,
    canvasH,
    canvasFlipH,
    setCanvasFlipH,
    canvasRotation,
    setCanvasRotation,
    pendingCanvasRotationScrollRef,
    captureSuppressedViewRef,
    savedStudioView,
    setSavedStudioView,
    colorPreviewBeforeGrayscaleRef,
    setColorBlindPreview,
    announceDrawingShortcut,
    currentStudioDrawingAssistDocument,
    commitStudioDrawingAssistDocument,
    setTool,
    elements,
    marqueeIds,
    selected,
    studioViewDocumentWidth,
    zoomGestureRef,
    zoomHostRef,
    zoomSettleAnchorRef,
  });
  function executeQuickAction(action: StudioQuickActionId) {
    setQuickActionsOpen(false);
    setMenu(null);
    setColorWheelOpen(false);
    // 화면 보기/패널 열기 외의 작업은 이전 armed 캔버스 제스처가 다음 탭을 가로채지 않게 종료한다.
    // 특히 복제·삭제·말풍선 추가도 도구 상태를 바꾸지 않아 예전 armed 상태가 남기 쉬웠다.
    // quick-mask/wet-mix/dodge-burn 토글은 자체적으로 disarm을 호출하므로 여기서 이중 해제하지 않는다
    // (여기서 먼저 disarm하면 "켜짐 상태"를 읽어 토글이 항상 켜기만 하게 된다).
    if (
      action !== "fit-width" && action !== "properties" && action !== "advanced-fill" &&
      action !== "quick-mask" && action !== "wet-mix" && action !== "dodge-burn"
    ) {
      disarmAllPixelTools();
    }

    if (action === "undo") undo();
    else if (action === "redo") redo();
    else if (action === "select") {
      activatePrimaryCanvasTool("select");
      setMobileSheet(null);
    } else if (action === "pen") {
      activateDrawToolWithProperties("pen");
      setMobileSheet(null);
    } else if (action === "eraser") {
      activateDrawToolWithProperties("eraser");
      setMobileSheet(null);
    } else if (action === "eyedropper") {
      // 키보드(I)·툴레일과 같은 토글 계약. Quick Deck/라디얼만 "항상 켜기"였던 탓에
      // 같은 명령이 진입점마다 다르게 동작했다. 위 disarm이 이미 이전 소유자를 해제한다.
      setEyedropperActive(!eyedropperActive);
      setMobileSheet(null);
    } else if (action === "properties") {
      openInspectorRoute({ primary: "properties" }, isMobile ? "props" : null);
    } else if (action === "duplicate") duplicateSelected();
    else if (action === "delete") removeSelected();
    else if (action === "bring-front") reorder("front");
    else if (action === "fit-width") fitCanvasToWidth();
    else if (action === "add-bubble") addBubble("speech");
    else if (action === "advanced-fill") toggleAdvancedFill();
    else if (action === "quick-mask") {
      if (quickMaskActive) commitQuickMask();
      else enterQuickMask();
    } else if (action === "wet-mix") toggleWetMixTool();
    else if (action === "dodge-burn") toggleDodgeBurnTool();
  }
  const mobileHistoryGestureRef = useRef<StudioMobileHistoryGestureActions>({
    undo, redo,
    toggleUi: () => undefined,
  });
  mobileHistoryGestureRef.current = {
    undo, redo,
    toggleUi: () => {
      if (canvasOnlyMode) setCanvasOnlyMode(false);
      else enterCanvasOnlyMode();
    },
  };
  useWatchRemoteCanvasBridge({ undo, save: () => { void handleSave("draft", { preserveEditor: true }); }, togglePalette: () => setColorWheelOpen((value) => !value), announce: announceDrawingShortcut });
  // 두/세 손가락 탭 제스처는 studio-mobile-history-touch-gesture-host.ts 로 추출됐다.
  // 호스트는 래퍼 노드와 위 동작 ref 만 넘긴다.
  useStudioMobileHistoryTouchGestures({
    surfaceRef: wrapRef,
    canvasPointerGestureIsOwned,
    appSettingsRef,
    gestureRef: mobileHistoryGestureRef,
  });
  const jumpToHistoryIndex = (index: number) => runStudioJumpToHistoryIndex({
    index, masterEditMode, collaborationDocumentLocked, advancedFillRunIdRef, advancedFillAbortRef,
    clearAdvancedFillState: () => { setAdvancedFillBusy(false); setAdvancedFillPreview(null); setAdvancedFillStatus(null); },
    pages, pagesHistory, pagesHi, publishCrdtHistoryTransition: publishStudioCrdtHistoryTransition,
    rebaseHistoryJournal: (snapshotPages, historyIndex) => pagesHistoryCommandJournalRef.current?.rebase({ pages: snapshotPages, historyIndex }),
    historyJournalRef, commitHistoryJournal: commitStudioHistoryJournal, setPagesHi,
  });

  function beginSharedGutterDrag(segment: SharedGutterSegment) {
    sharedGutterDragBaseRef.current = { elements: elements.map((el) => el), segment };
  }
  function previewSharedGutterDrag(_segment: SharedGutterSegment, delta: number) {
    runStudioPreviewSharedGutterDrag(sharedGutterDragBaseRef.current, delta, commitCoalesced);
  }
  function commitSharedGutterDrag(segment: SharedGutterSegment, delta: number) {
    previewSharedGutterDrag(segment, delta);
    const session = sharedGutterDragBaseRef.current;
    sharedGutterDragBaseRef.current = null;
    if (session && delta !== 0) announceDrawingShortcut("공유 거터 조정 · 양 프레임 · 자식 리플로우");
  }
  function beginVerticalGapDrag(segment: SharedGutterSegment) {
    verticalGapDragBaseRef.current = { elements: elements.map((el) => el), segment };
  }
  function previewVerticalGapDrag(_segment: SharedGutterSegment, delta: number) {
    runStudioPreviewVerticalGapDrag(verticalGapDragBaseRef.current, delta, commitCoalesced);
  }
  function commitVerticalGapDrag(segment: SharedGutterSegment, delta: number) {
    runStudioCommitVerticalGapDrag({
      sessionRef: verticalGapDragBaseRef, delta, preview: () => previewVerticalGapDrag(segment, delta),
      setCanvasH, announceDrawingShortcut,
    });
  }

  function showAllLocallyHiddenLayers() {
    runStudioShowAllLocallyHiddenLayers({
      layerSoloState, setLayerSoloState, setLocalHiddenElementIds, announceDrawingShortcut,
    });
  }

  // 키보드 단축키: Magma식 보기 키 + ⌘Z/⌘⇧Z 실행취소·다시실행 + 편집/그리기 키.
  // 최신 클로저를 ref로 흘려 리스너 재등록 없이(빈 deps) 항상 현재 상태를 참조.
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    // 의도된 변경(2026-08, B-06): keydown 디스패처 본문(~770줄)을 studio-page-shortcut-dispatcher.ts
    // 의 buildStudioShortcutHandler 로 추출했다. 컨텍스트는 렌더마다 한 번(그 렌더의 첫 keydown 때)
    // 조립되고, 단축키 id·우선순위·동작은 추출 전과 동일하다. deps 없는 이 이펙트가 렌더마다 새
    // 클로저를 대입하는 원본 shortcutRef 최신-클로저 계약도 그대로다.
    let handler: ((e: KeyboardEvent) => void) | null = null;
    shortcutRef.current = (e: KeyboardEvent) => {
      handler ??= buildStudioShortcutHandler({
      openSmartShapeEditor, activateDrawToolWithProperties, activatePixelSelectionToolFromInspector, activatePrimaryCanvasTool, activeCatalogBrush,
      activeGroupIdRef, activeSurfaceReviewLocked, activeSurfaceReviewLockedRef, addBubble, addLayerGroup, addText, advancedFillActive,
      advancedFillPreview, announceDrawingShortcut: (announcement) => announceDrawingShortcut(resolveStudioShortcutAnnouncement(announcement)),
      appSettingsRef, applyBrushSlot, applyGroupSelectionState, applyPixelSelectionAdjust, applyPixelSelectionHistoryCommand, brush, brushDynamics,
      brushEnginePrograms, brushOpacity, brushSlotsState, bubbleShapeArmed, bubbleShapeDragRef, bubbleShapeEditActive, bubbleShapeSelectedPointIndex,
      cancelAdvancedFillPreview, cancelCanvasGroupDrag, cancelCanvasSelectionResize: requestCanvasSelectionResizeCancel, cancelLiquifyPointerSession,
      cancelStudioPointCommentComposer, cancelStudioRasterPreparation, canvasOnlyMode, clearFilterMaskDragPreview, clearHealCloneDragPreview,
      clearHistoryBrushDragPreview, clearLayerMaskDragPreview, clearPaintRetouchStrokePreview, clearPolyLassoDraft, closeViewToolWithFocus,
      collaborationDocumentLocked, scopedDraftSaveAvailable: scopedDraftSaveState.available, collaborationLockMessage, color, commentPinArmed,
      commitPixelSelectionState, commitProDrawPrefsMutation, commitQuickMask, commitStudioBrushSlotsMutation, copySelectedElements, cropRect,
      cutSelectedElements, deselectForEdit, disarmAllPixelTools, discardDrawingPointerSession, dismissActiveMobileSheet, dodgeBurnActive,
      dodgeBurnDragRef, drawingShortcutStateRef, duplicateSelected, editing, elements, enterCanvasOnlyMode, enterCompleteSelectedGroup,
      enterQuickMask, exitQuickMask, eyedropperActive, filterMaskDragRef, filterMaskPaintActive, finishPolyLassoSession, fitCanvasToWidth,
      flipSelected, groupResizeRef, groupSelectedElements, groups, handleSave, hasActiveDrawingPointerSession, healCloneAbortRef, healCloneDragRef,
      healCloneTool, historyBrushActive, historyBrushDragRef, invertSelectionForEdit, lastLetteringInsertRef, layerMaskDragRef, layerMaskPaintActive,
      liquifyActive, marqueeIds, marqueeIdsRef, menu, menuRef, mobileSheet, nodeEditTool, nudgeSelected, openPixelSelectionTransform,
      openStudioQuickActionsAtCanvasPointer, openSelectedLayerCrop, openStudioFilter, panelSplitActive, pasteStudioElementsFromClipboard, patchEl,
      pixelBusy, pixelSel, pixelSelectionDocumentHistoryOwnsLatestEditRef, pixelSelectionHistoryRef, pixelTool, pointCommentComposer,
      polyLassoSessionRef, puppetWarpActive, quickMaskActive, redo, releaseBubbleShapePointerCapture, removeSelected, reorder, resetView,
      restoreSavedStudioView, saveCurrentStudioView, saving, secondaryColor, stabilizer, selectAllForEdit, selected, selectedId, selectedIdRef,
      selectedImageMutationLocked, setActualPixelView, setBrushOpacity, setBubbleShapeEditActive, setBubbleShapeSelectedPointIndex, setCanvasOnlyMode,
      setColor, setCropRect, setDodgeBurnActive, setEyedropperActive, setFilterMaskPaintActive, setHealCloneBusy, setHealCloneTool,
      setHistoryBrushActive, setLayerMaskPaintActive, setLiquifyActive, setMarqueeIds, setMenu, setNodeEditTool, setPanelSplitActive,
      setPanelSplitHint, setPixelTool, setPuppetWarpActive, setPuppetWarpPins, setSecondaryColor, setSelectedId, setShortcutsOpen, setSmudgeActive,
      setStabilizer, setStrokeWidth, setStudioCommentPinsHidden, setViewTool, setWetMixActive, setZoom, zoomFromKeyboard, shortcutsOpen, smudgeActive,
      smudgeDragRef, startEditText, stopStudioCommentPlacementSession, strokeWidth, timelapseCapturing, toggleAdvancedFill, toggleCanvasRulers,
      toggleDodgeBurnTool, toggleFullscreen, toggleGrayscaleView, toggleHorizontalCanvasView, toggleLiquifyTool, togglePerspectiveGuideView,
      togglePixelMarquee, toggleSmudgeTool, toggleStudioCommentPinPlacement, toggleStudioQuickAccessPalette, toggleWetMixTool, undo,
      ungroupSelectedElements, viewTool, viewTransformSuppressed, wetMixActive, wetMixDragRef, zoomToSelection,
    });
      handler(e);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e);
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, []);

  function studioInsertState(): StudioPageInsertState {
    return { ...buildStudioInsertState({ elements, canvasH, selected, viewCenter: currentCanvasInsertionTarget().center }), canvasW };
  }
  // 새 요소를 놓을 중심: 선택 컷 → 현재 보이는 캔버스 → 문서 중앙 순서.
  function spawnCenter(
    footprint?: { width: number; height: number; margin?: number },
    at?: { x: number; y: number }
  ): [number, number] {
    return computeStudioSpawnCenter({
      elements, canvasW, canvasH, selected, viewCenter: currentCanvasInsertionTarget().center, footprint, at,
    });
  }
  function addText(at?: { x: number; y: number }, editImmediately = false) {
    const [cx, cy] = spawnCenter({ width: 220, height: 48, margin: 8 }, at);
    const element = createStudioTextAt(uid(), cx, cy, color);
    lastLetteringInsertRef.current = { kind: "text" };
    if (editImmediately && ownsSoleLocalDraft()) {
      const ticket = captureStudioMutationTicket(), pageId = activePage.id, masterMode = masterEditMode;
      if (!canApplyStudioMutation(ticket)) { setError(t("studio.hostStatus.newTextAuthorityPending", "원고와 편집 권한을 확인한 뒤 글자를 추가해 주세요.")); return; }
      preloadStudioTextEditOverlay();
      setEditing({ id: element.id, pendingText: element, canInsert: () => canApplyStudioMutation(ticket)
        && currentPageIdRef.current === pageId && masterEditModeRef.current === masterMode && ownsSoleLocalDraft() });
      return;
    }
    if (addEl(element) && editImmediately) {
      setPendingLetteringEdit({ elementId: element.id, pageId: activePage.id });
    }
  }
  // 멀티 디스플레이 컴패니언 "텍스트" 명령 — 채널 핸들러와 삽입 로직을 느슨히 결합.
  useEffect(() => {
    const onCompanionAddText = () => {
      addText();
    };
    window.addEventListener("studio-companion-add-text", onCompanionAddText);
    return () => window.removeEventListener("studio-companion-add-text", onCompanionAddText);
  });
  // 워치 BLE · WebHID 왼손 리모컨 · QR 모바일 리모컨 실캔버스 커맨드 버스 직결.
  useStudioEditorHardwareCommandBridge({
    setStrokeWidth, setZoom, rotateCanvasView, setBrushOpacity, selected, activeElementsRef, patchEl,
    companionHistoryHandlerRef, setEyedropperActive, disarmAllPixelTools, announceShortcut: announceDrawingShortcut,
    activatePrimaryCanvasTool: (nextTool, nextMode) => activatePrimaryCanvasToolRef.current(nextTool, nextMode),
    hasActiveStroke: () => drawingRef.current !== null || Boolean(drawingPointerTransportRef.current?.getSession()),
  });
  function addBubble(
    variant: BubbleVariant,
    at?: { x: number; y: number },
    editImmediately = false
  ) {
    setMenu(null);
    let fill = "#ffffff";
    let textFill = "#111111";
    let text = "대사를 입력";
    const { width, height } = studioBubbleSpawnSize(variant);

    if (variant === "double") {
      text = "긴 대사를\n이어 입력";
    } else if (variant === "shout") {
      fill = "#fff6d6";
      text = "!!";
    } else if (variant === "scared") {
      fill = "#f5f3ff";
    } else if (variant === "box") {
      text = "내레이션";
    } else if (variant === "system") {
      fill = "#0a0f24";
      textFill = "#38bdf8";
      text = "[ SYSTEM ]\n상태가 업데이트 되었습니다.";
    } else if (variant === "angry") {
      fill = "#1f0305";
      textFill = "#ef4444";
      text = "크아아악!!";
    } else if (variant === "phone") {
      fill = "#fee500";
      textFill = "#1c1c1c";
    } else if (variant === "heart") {
      fill = "#fff1f2";
      textFill = "#e11d48";
      text = "두근..🩷";
    }

    const [cx, cy] = spawnCenter({ width, height, margin: 8 }, at);
    const element: El = {
      id: uid(),
      type: "bubble",
      variant,
      text,
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
      fill,
      textFill,
      rotation: 0,
    };
    lastLetteringInsertRef.current = { kind: "bubble", variant };
    if (addEl(element) && editImmediately) {
      setPendingLetteringEdit({ elementId: element.id, pageId: activePage.id });
    }
  }
  function addSticker(emoji: string, at?: { x: number; y: number }) {
    setMenu(null);
    const [cx, cy] = spawnCenter({ width: 80, height: 80, margin: 8 }, at);
    if (addEl({ id: uid(), type: "sticker", text: emoji, x: cx - 40, y: cy - 40, fontSize: 96, rotation: 0 })) {
      triggerStudioUiMicroFoleyIfLoaded("stamp");
    }
  }
  // 효과음 프리셋 삽입 — studio-sfx-presets의 무드별 스타일(색·외곽선·그라디언트·기울기)을
  // 그대로 적용한다. 위치만 중앙으로 잡고 나머지 시각 필드는 createSfxTextConfig가 채운다.
  async function addSfxPreset(preset: SfxPreset) {
    setMenu(null);
    const mutationTicket = captureStudioMutationTicket();
    const { createSfxTextConfig } = await import("./studio-sfx-presets");
    const [cx, cy] = spawnCenter({ width: 220, height: 100, margin: 8 });
    if (!canApplyStudioMutation(mutationTicket)) return;
    addEl({ id: uid(), type: "text", ...createSfxTextConfig(preset, cx - 110, cy - 50) });
  }
  function addBgScene(bg: StudioBgScene): boolean {
    // 토스 WebView(교차 출처)에서 root-relative /assets 가 404 → resolveAssetUrl 로 배포 오리진에 절대화.
    // svgToDataUrl 결과(data: URL)나 웹(동일 출처)에선 무변경(no-op).
    const src = resolveAssetUrl(bg.imgSrc || svgToDataUrl(bg.svg || ""));
    if (selected?.type === "frame") {
      if (!patchEl(selected.id, studioBundleFrameBackgroundPatch(bg, src))) return false;
      setMenu(null);
      setTool("select");
      return true;
    }
    // 패널이 있으면 한 번 클릭으로 모든 패널에 배경을 깔아 바로 웹툰 느낌(쉽게). 개별 변경은 패널 선택 후.
    const frames = elements.filter((e) => e.type === "frame");
    if (frames.length > 0) {
      if (!commit(elements.map((e) => (e.type === "frame" ? { ...e, ...studioBundleFrameBackgroundPatch(bg, src) } : e)))) return false;
      setMenu(null);
      setTool("select");
      return true;
    }
    const el = createStudio2dCanvasImage(bg, {
      id: uid(),
      src,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
    });
    if (!commit([el, ...elements])) return false;
    setMenu(null);
    setSelectedId(el.id);
    setTool("select");
    return true;
  }

  function rejectElementSourceReplacement(target: El, patch: Partial<El>): boolean {
    const reason = studioWorkAssetSourceReplacementReason(target, patch as Record<string, unknown>)
      || studioLinked3dPassSourceReplacementReason(target, patch as Record<string, unknown>);
    if (!reason) return false;
    setError(reason);
    return true;
  }

  const aiImagePatchElRef = useRef({ pageId: activePage.id, patchEl });
  aiImagePatchElRef.current = { pageId: activePage.id, patchEl };
  const imageAiSurface: StudioImageAiSurface = { kind: masterEditMode ? "master" : "page", pageId: activePage.id };
  const imageAiSurfaceAccess = {
    masterEditModeRef, patchImageElOnPage,
    readCurrentPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
    readCurrentMasterElements: () => activeElementsRef.current,
    patchMasterImageEl: (...args: Parameters<typeof patchEl>) => aiImagePatchElRef.current.patchEl(...args),
  };
  function patchImageElOnPage(
    pageId: string,
    elId: string,
    patch: { src: string; aiProvenance?: StudioPublishAiProvenance },
  ): boolean {
    if (masterEditModeRef.current) return false;
    if (pageId === currentPageIdRef.current && pageId === aiImagePatchElRef.current.pageId) {
      return aiImagePatchElRef.current.patchEl(elId, patch);
    }
    const latestPages = pagesHistoryRef.current[pagesHiRef.current] ?? pages;
    const targetPage = latestPages.find((page) => page.id === pageId);
    const target = targetPage?.elements.find((el) => el.id === elId);
    if (!targetPage || !target || target.type !== "image") return false;
    if (isEffectivelyLocked(target, targetPage.groups ?? [])) return false;
    if (rejectElementSourceReplacement(target, patch)) return false;
    return commitPages(
      latestPages.map((page) =>
        page.id === pageId
          ? {
              ...page,
              elements: page.elements.map((el) => (el.id === elId ? ({ ...el, ...patch } as El) : el)),
            }
          : page,
      ),
    );
  }

  async function runImageAiRequest(
    kind: "background" | "colorize" | "character",
    ticket: StudioEditorMutationTicket,
    execute: (
      executors: ReturnType<typeof import("./cuttoon-edit/studio-image-ai-executors").createStudioImageAiExecutors>,
      ticket: StudioEditorMutationTicket,
      controller: AbortController,
    ) => Promise<void>,
  ) {
    const [abortRef, setBusy, setFailure] = kind === "background" ? [aiBgAbortRef, setAiBgBusy, setAiBgError] as const
      : kind === "colorize" ? [aiColorizeAbortRef, setAiColorizeBusy, setAiColorizeError] as const
      : [aiCharacterAbortRef, setAiCharacterBusy, setAiCharacterError] as const;
    if (collaborationAccessRef.current.locked || abortRef.current) return;
    if (!canApplyStudioMutation(ticket) || masterEditModeRef.current !== (imageAiSurface.kind === "master")) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setFailure(null);
    try {
      const engine = await import("./cuttoon-edit/studio-image-ai-executors");
      if (controller.signal.aborted || !canApplyStudioMutation(ticket)) return;
      await execute(engine.createStudioImageAiExecutors({
        ...imageAiSurfaceAccess, requestSurface: imageAiSurface,
        currentPageIdRef, selected, elements, canvasH, aiSettings: imageAiSettings, t,
        freeImageModel: serverAiStatus?.images?.configured ? serverAiStatus.images.model : null, freeImageReferences: serverAiStatus?.images?.configured && serverAiStatus.images.references?.configured ? serverAiStatus.images.references : null, personalImageConfigured: personalImageAi,
        canApplyStudioMutation: (request) => abortRef.current === controller && canApplyStudioMutation(request),
        beginTrackedStudioAiOperation, settleTrackedStudioAiOperation,
        addRenderedImage, patchEl, commitPages, commit, setSelectedId, setTool,
        setFailure, setMenu,
      }), ticket, controller);
    } catch {
      if (abortRef.current === controller && !controller.signal.aborted && canApplyStudioMutation(ticket)) {
        setFailure(bi("AI 이미지 요청을 완료하지 못했어요. 다시 시도해 주세요.", "The AI image request could not finish. Try again."));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (editorMountedRef.current) setBusy(false);
      }
    }
  }
  function onCancelAiBackground() { cancelStudioAiRequest(aiBgAbortRef, setAiBgBusy); }
  // AI 이미지 생성 도구는 고지 승인을 거친 뒤 실행한다.
  function onGenerateAiBackground() {
    const prompt = aiBgPrompt.trim();
    if (!prompt || aiBgBusy || (!personalImageAi && serverAiStatus?.images?.configured !== true)) return;
    setAiRecentPrompts(pushStudioAiRecentPrompt(globalThis.sessionStorage, "background", prompt));
    const ticket = captureStudioMutationTicket();
    runWithAiNotice(() => void runImageAiRequest("background", ticket, (engine, ticket, controller) =>
      engine.executeAiBackgroundGenerate(prompt, aiBgSize, ticket, controller),
    ));
  }

  function applyAiAssistPresetPrompt(tool: StudioAiAssistToolId, prompt: string) {
    runStudioApplyAiAssistPresetPrompt({
      tool, prompt, activeTool: aiAssistTool, setActiveTool: setAiAssistTool, setBgPrompt: setAiBgPrompt,
      setCharacterPrompt: setAiCharacterPrompt, setDialogueSituation: setAiDialogueSuggestSituation,
      setPaletteMood: setAiPaletteSuggestMood, setCompositionDraft: setAiCompositionDraft,
    });
  }

  function requestColorize(collectCandidate: boolean) {
    if (!selected || selected.type !== "image" || aiColorizeBusy || (!personalImageAi && !(serverAiStatus?.images?.configured && serverAiStatus.images.references?.configured))) return;
    const basePrompt = aiColorizePrompt.trim();
    if (!basePrompt) return;
    const target: StudioColorizeTarget = {
      surface: imageAiSurface, elementId: selected.id, src: selected.src, ticket: captureStudioMutationTicket(),
    };
    const previous = aiColorizeCandidateTarget;
    const candidateOutput = collectCandidate ? {
      session: isStudioAiColorizeCandidateSessionReusable(previous, target) ? aiColorizeCandidateSession : createColorizeCandidateSession(),
      provenanceById: aiColorizeCandidateProvenanceRef.current,
      setSession: setAiColorizeCandidateSession, setTarget: setAiColorizeCandidateTarget,
    } : undefined;
    runWithAiNotice(() => void runImageAiRequest("colorize", target.ticket, (engine, _ticket, controller) => {
      const prompt = engine.composeColorizeContextPrompt({ basePrompt, note: aiContextNote });
      const referenceResult = engine.buildReferenceColorizeRequest({ prompt, attachments: aiReferenceAttachments });
      setAiReferenceWarnings(referenceResult.ok ? referenceResult.request.warnings : []);
      return engine.executeAiColorize(target, prompt, controller, candidateOutput);
    }));
  }
  function onColorizeSelected() { requestColorize(false); }
  function onCancelColorize() { cancelStudioAiRequest(aiColorizeAbortRef, setAiColorizeBusy); }
  function onSelectColorizeCandidate(candidateId: string) {
    const result = selectColorizeCandidate(aiColorizeCandidateSession, candidateId);
    if (result.ok) setAiColorizeCandidateSession(result.session);
  }
  async function onApplyColorizeCandidate() {
    const target = aiColorizeCandidateTarget;
    if (!target || !canApplyStudioMutation(target.ticket)) return;
    const engine = await import("./cuttoon-edit/studio-image-ai-executors");
    const appliedTarget = engine.applyStudioImageAiCandidate(target, imageAiSurfaceAccess, {
      candidateSession: aiColorizeCandidateSession, candidateProvenanceRef: aiColorizeCandidateProvenanceRef,
      setError: setAiColorizeError, canApplyMutation: canApplyStudioMutation, captureMutationTicket: captureStudioMutationTicket,
    });
    if (appliedTarget) setAiColorizeCandidateTarget((current) => current === target ? appliedTarget : current);
  }
  function onClearColorizeCandidates() {
    setAiColorizeCandidateSession(createColorizeCandidateSession());
    setAiColorizeCandidateTarget(null);
  }
  function onContextNoteChange(
    patch: Partial<
      Pick<
        typeof aiContextNote,
        "characterRules" | "palette" | "backgroundRules" | "prohibitions"
      >
    >,
  ) {
    runStudioContextNoteChange({ aiContextNote, patch, setAiContextNote });
  }
  function onAddReferenceAttachment(input: { readonly kind: "image" | "text"; readonly label: string; readonly ref: string }): string | null {
    const resolved = resolveStudioAddReferenceAttachment(aiReferenceAttachments, input);
    if (!resolved.ok) return resolved.error;
    setAiReferenceAttachments(resolved.attachments);
    return null;
  }
  function onRemoveReferenceAttachment(attachmentId: string) {
    setAiReferenceAttachments(removeReferenceAttachment(aiReferenceAttachments, attachmentId));
  }
  const aiColorizeExtras: StudioAiColorizeWiring = {
    candidateSession: aiColorizeCandidateSession,
    candidateTargetId: aiColorizeCandidateTarget?.elementId ?? null,
    candidateSessionReusable: selected?.type === "image" && isStudioAiColorizeCandidateSessionReusable(aiColorizeCandidateTarget, { surface: imageAiSurface, elementId: selected.id, src: selected.src, ticket: captureStudioMutationTicket() }),
    onCollectCandidate: () => requestColorize(true),
    onSelectCandidate: onSelectColorizeCandidate,
    onApplyCandidate: onApplyColorizeCandidate,
    onClearCandidates: onClearColorizeCandidates,
    contextNote: aiContextNote,
    onContextNoteChange,
    referenceAttachments: aiReferenceAttachments,
    referenceWarnings: aiReferenceWarnings,
    onAddReferenceAttachment,
    onRemoveReferenceAttachment,
  };

  function onCancelAiCharacter() { cancelStudioAiRequest(aiCharacterAbortRef, setAiCharacterBusy); }
  function onGenerateAiCharacter() {
    if (!selected || selected.type !== "image" || aiCharacterBusy || (!personalImageAi && !(serverAiStatus?.images?.configured && serverAiStatus.images.references?.configured))) return;
    const prompt = aiCharacterPrompt.trim();
    if (!prompt) return;
    const reference = {
      elementId: selected.id,
      src: selected.src,
      width: selected.width,
      height: selected.height,
    };
    const ticket = captureStudioMutationTicket();
    runWithAiNotice(() => void runImageAiRequest("character", ticket, (engine, ticket, controller) =>
      engine.executeAiCharacterConsistency(reference, prompt, ticket, controller),
    ));
  }

  // ── 시나리오 자동 생성 ──────────────────────────────────────────────────────
  // 텍스트 장면 구성과 비용형 이미지 생성을 분리한다. 먼저 Z.ai/DeepSeek/BYOK 텍스트 모델로 편집 가능한
  // 장면 초안을 만들고, 사용자가 프롬프트·대사를 검토한 뒤 필요한 이미지만 생성한다. 전체 재생성 없이
  // 장면 하나만 고치고 다시 그릴 수 있어 AI-first 경쟁 제품의 review loop를 안전하게 근사한다.
  async function executeGenerateScenario() {
    const { runStudioExecuteGenerateScenario } = await import("./cuttoon-edit/studio-host-async-actions");
    await runStudioExecuteGenerateScenario({
      collaborationAccessRef, scenarioAbortControllerRef, captureStudioMutationTicket,
      masterEditMode, scenarioStoryText, textConfigured: textAiConfigured, scenarioBusy, scenarioCancelRef, beginScenarioRequest,
      finishScenarioRequest, setScenarioBusy, setScenarioError, setScenarioProgress,
      setScenarioStageLabel, characterBible, pendingTextAiProviderContext,
      beginTrackedStudioAiOperation, settleTrackedTextAiOperation, scenarioSceneCountHint,
      activePageId: activePage.id, canApplyStudioMutation, scenarioApplyTarget, elements, canvasH,
      setScenarioResult, comicContext: scenarioResult?.comicContext,
      requestScenarioScenes: (storyText, characterContext, signal, operationId, dialogueLanguage) =>
        generateScenarioScenes(aiSettings, storyText, {
          sceneCountHint: scenarioSceneCountHint, characterContext, signal, dialogueLanguage, strictReview: Boolean(scenarioResult?.comicContext),
        }, studioTextAiTransportForOperation(textAiTransport, operationId)),
      messages: {
        generating: t("studio.hostStatus.scenarioGenerating", "장면 구성 생성 중…"),
        empty: t("studio.hostStatus.scenarioEmpty", "생성된 장면이 없어요. 스토리를 조금 더 자세히 입력해보세요."),
      },
    });
  }

  function onImportScenarioProductionPlan(handoff: StudioAiComicComposerHandoff) {
    runStudioImportScenarioProductionPlan({
      handoff, collaborationLocked: collaborationAccessRef.current.locked,
      scenarioBusy, scenarioRegeneratingIndex, scenarioApplyTarget, elements, canvasH,
      setScenarioApplyTarget, setScenarioStoryText, setScenarioSceneCountHint,
      setScenarioImageReferenceDocument, setScenarioError, setScenarioProgress,
      setScenarioStageLabel, setScenarioResult,
    });
  }

  function relayoutScenarioDrafts(
    items: ScenarioPreviewItem[],
    target: "current-page" | "new-page" = scenarioApplyTarget
  ) {
    return computeStudioScenarioDraftRelayout({ items, target, elements, canvasHeight: canvasH });
  }

  function onScenarioApplyTargetChange(target: "current-page" | "new-page") {
    if (scenarioBusy || scenarioRegeneratingIndex !== null) return;
    setScenarioApplyTarget(target);
    setScenarioResult((previous) =>
      previous ? { ...previous, ...relayoutScenarioDrafts(previous.items, target) } : previous
    );
  }

  function onChangeScenarioScene(index: number, patch: Partial<ScenarioPreviewItem>) {
    if (scenarioBusy || scenarioRegeneratingIndex !== null) return;
    setScenarioResult((previous) => {
      if (!previous || !previous.items[index]) return previous;
      return { ...previous, ...relayoutScenarioDrafts(applyStudioScenarioScenePatch(previous.items, index, patch)) };
    });
  }

  function onRemoveScenarioScene(index: number) {
    if (scenarioBusy || scenarioRegeneratingIndex !== null) return;
    setScenarioResult((previous) => {
      if (!previous || previous.items.length <= 1 || !previous.items[index]) return previous;
      const items = previous.items.filter((_, itemIndex) => itemIndex !== index);
      return { ...previous, ...relayoutScenarioDrafts(items) };
    });
  }

  const {
    executeGenerateScenarioImages, executeRegenerateScenarioImage,
  } = createStudioScenarioImageGenerationExecutors({
    collaborationAccessRef,
    scenarioAbortControllerRef,
    scenarioCancelRef,
    scenarioResult,
    scenarioBusy,
    scenarioRegeneratingIndex,
    aiSettings: imageAiSettings, personalImageConfigured: personalImageAi,
    freeImageModel: serverAiStatus?.images?.configured ? serverAiStatus.images.model : null,
    freeImageReferences: serverAiStatus?.images?.configured && serverAiStatus.images.references?.configured
      ? serverAiStatus.images.references
      : null,
    scenarioImageReferenceDocument,
    scenarioImageReferenceResolution,
    assetsLoaded,
    assetsLoading,
    characterBible,
    activePage,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    beginScenarioRequest,
    finishScenarioRequest,
    beginTrackedStudioAiOperation,
    settleTrackedStudioAiOperation,
    setScenarioBusy,
    setScenarioError,
    setScenarioStageLabel,
    setScenarioProgress,
    setScenarioResult,
    setScenarioRegeneratingIndex,
  });

  // 번호 원고 가져오기와 일반 이야기의 텍스트 AI 구성은 이미지 생성과 분리한다.
  function onGenerateScenario() {
    if (masterEditMode || scenarioBusy || scenarioRegeneratingIndex !== null) return;
    if (!scenarioStoryText.trim()) return;
    void executeGenerateScenario();
  }
  function onGenerateScenarioImages(...args: Parameters<typeof executeGenerateScenarioImages>) {
    if (!personalImageAi && serverAiStatus?.images?.configured !== true) return;
    runWithAiNotice(() => void executeGenerateScenarioImages(...args));
  }
  function onRegenerateScenarioImage(index: number) {
    if (!personalImageAi && serverAiStatus?.images?.configured !== true) return;
    runWithAiNotice(() => void executeRegenerateScenarioImage(index));
  }
  // 진행 중인 네트워크 요청을 즉시 중단하고, 이미 생성된 장면까지는 preview에 그대로 남긴다.
  function onCancelScenario() {
    scenarioCancelRef.current = true;
    scenarioAbortControllerRef.current?.abort();
    setScenarioStageLabel("취소 중…");
  }
  // preview를 캔버스에 커밋 — 프레임(이미지 성공 시 bg 포함)과 말풍선을 전부 한 번에 commit해
  // undo 1회로 되돌릴 수 있게 한다(addSceneTemplate/addDialogueBubbles와 동일 관례).
  function onApplyScenarioPreview(): boolean {
    if (!scenarioResult || scenarioBusy || scenarioRegeneratingIndex !== null) return false;
    if (scenarioApplyTarget === "current-page" && pageEditLocked) {
      setScenarioError("이 페이지는 검토 잠금 상태예요. 새 페이지에 적용하거나 잠금을 해제해 주세요.");
      return false;
    }
    const layoutForApply =
      scenarioApplyTarget === "current-page"
        ? relayoutScenarioDrafts(scenarioResult.items, "current-page")
        : { items: scenarioResult.items, nextCanvasH: scenarioResult.nextCanvasH };
    if (layoutForApply.items.length === 0) return false;
    if (scenarioApplyTarget === "new-page") {
      let planned: ReturnType<typeof planStudioComicNativePageInsertion>;
      try {
        planned = planStudioComicNativePageInsertion({ pages, afterPageId: activePage.id,
          items: layoutForApply.items, nextCanvasH: layoutForApply.nextCanvasH, allocateId: uid,
          textAiProvenance: scenarioResult.textAiProvenance });
      } catch (cause) { setScenarioError(cause instanceof Error ? cause.message : t("studio.hostStatus.scenarioNewPagePrepareFailed", "새 원고 페이지를 준비하지 못했어요.")); return false; }
      if (!commitPages(planned.pages)) {
        setScenarioError(t("studio.hostStatus.scenarioNewPageApplyFailed", "새 페이지에 시나리오를 적용하지 못했어요. 편집 잠금과 동기화 상태를 확인한 뒤 다시 시도해 주세요."));
        return false;
      }
      setCurrentPageId(planned.firstPageId);
    } else {
      const newEls = buildStudioComicNativeElements(layoutForApply.items, uid, scenarioResult.textAiProvenance);
      if (!commit([...elements, ...newEls], { canvasH: Math.max(canvasH, layoutForApply.nextCanvasH) })) {
        setScenarioError(t("studio.hostStatus.scenarioCurrentPageApplyFailed", "현재 페이지에 시나리오를 적용하지 못했어요. 편집 잠금과 동기화 상태를 확인한 뒤 다시 시도해 주세요."));
        return false;
      }
    }
    setScenarioResult(null);
    setScenarioStoryText("");
    setScenarioSceneCountHint(undefined);
    setScenarioProgress(null);
    setScenarioRegeneratingIndex(null);
    setScenarioOpen(false);
    setTool("select");
    return true;
  }
  function onDiscardScenarioPreview() {
    setScenarioResult(null);
    setScenarioError(null);
    setScenarioProgress(null);
    setScenarioRegeneratingIndex(null);
  }

  function insertAiCompositionNote(text: string, targetPageId?: string) {
    runStudioInsertAiCompositionNote({
      text, targetPageId, activePageId: activePage.id, pages, color, commitPages, spawnCenter, addEl,
    });
  }

  // 대사/나레이션 제안(BYOK) — 요청 시점의 컷·선택 말풍선과 원문을 고정해, 생성 중 또는 생성 뒤
  // 다른 컷으로 이동해도 적용 대상이 바뀌지 않도록 보호한다.
  async function executeSuggestDialogueLines(localOnly = false) {
    await runExecuteSuggestDialogueLines({
      pages, activePage, selected, setLockedTarget: setAiDialogueSuggestLockedTarget,
      rest: {
        collaborationLocked: collaborationAccessRef.current.locked, situationText: aiDialogueSuggestSituation,
        busy: aiDialogueSuggestBusy, includeContext: aiDialogueSuggestIncludeContext, localOnly,
        aiSettings, textAiTransport, abortRef: aiDialogueSuggestAbortRef,
        captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
        pendingProvider: pendingTextAiProviderContext, beginTrackedOperation: beginTrackedStudioAiOperation,
        settleTextOperation: settleTrackedTextAiOperation, setBusy: setAiDialogueSuggestBusy,
        setError: setAiDialogueSuggestError, setCandidates: setAiDialogueSuggestCandidates,
      },
    });
  }
  function cancelSuggestDialogueLines() {
    aiDialogueSuggestAbortRef.current?.abort();
    aiDialogueSuggestAbortRef.current = null;
    setAiDialogueSuggestBusy(false);
  }
  // 후보를 "대사 한 번에" 스크립트(말풍선 탭의 dialogueScript)에 미니 문법 한 줄로 추가한다 — 이미
  // 입력해 둔 스크립트가 있으면 줄바꿈으로 이어붙인다(덮어쓰지 않음, 여러 후보를 골라 순서대로 쌓을
  // 수 있게). addDialogueBubbles()가 그대로 소비할 수 있는 형태라 새 삽입 경로를 만들지 않는다.
  function addDialogueSuggestionToScript(candidate: DialogueSuggestionCandidate) {
    const line = formatDialogueSuggestionLine(candidate);
    setDialogueScript((prev) => (prev.trim() ? `${prev}\n${line}` : line));
  }
  // 고정된 원본 말풍선·텍스트 요소에 후보를 바로 삽입한다 — A컷에서 생성 후 B컷으로 이동했더라도
  // B컷의 선택 요소를 덮어쓰지 않고 A컷의 고정 대상 말풍선에만 패치한다.
  function insertDialogueSuggestionToSelected(candidate: DialogueSuggestionCandidate) {
    const lockedTarget = aiDialogueSuggestLockedTarget;
    const applied = runStudioApplyDialogueSuggestion({
      pages, activePageId: activePage.id, selected, lockedTarget, text: candidate.text,
      patchDialogueText, setError: setAiDialogueSuggestError,
    });
    if (applied && lockedTarget) {
      setAiDialogueSuggestError(null);
      setAiDialogueSuggestLockedTarget({ ...lockedTarget, lastAppliedText: candidate.text });
    }
  }

  // 색상 팔레트 추천(BYOK) — studio-ai-client.suggestColorPalette 문서 참고. 결과가 색상 데이터라
  // 대사/나레이션 제안과 동일한 이유로 runWithAiNotice 게이트를 타지 않는다.
  async function executeSuggestColorPalette() {
    await runExecuteSuggestColorPalette({
      captureMutationTicket: captureStudioMutationTicket, editorMountedRef,
      rest: {
        collaborationLocked: collaborationAccessRef.current.locked, moodText: aiPaletteSuggestMood,
        busy: aiPaletteSuggestBusy, activePageId: activePage.id, aiSettings, textAiTransport,
        abortRef: aiPaletteSuggestAbortRef, pendingProvider: pendingTextAiProviderContext,
        beginTrackedOperation: beginTrackedStudioAiOperation, settleTextOperation: settleTrackedTextAiOperation,
        setBusy: setAiPaletteSuggestBusy, setError: setAiPaletteSuggestError,
        setSuggestion: setAiPaletteSuggestion, clearSavedMessage: () => setAiPaletteSuggestSavedMsg(null),
      },
    });
  }
  function onCancelSuggestColorPalette() { cancelStudioAiRequest(aiPaletteSuggestAbortRef, setAiPaletteSuggestBusy); }
  // 제안받은 팔레트도 패널과 동일한 V12 SQLite authority에 저장한다. 이전 브라우저 키는 읽지
  // 않으며, 내구성 쓰기가 실패하면 제안은 현재 패널 메모리에만 남고 저장 성공으로 표시하지 않는다.
  async function saveSuggestedPaletteToLibrary(suggestion: PaletteSuggestion): Promise<void> {
    const generation = ++aiPaletteSaveGenerationRef.current;
    try {
      // Palette codecs/storage are needed only for an explicit library save, not initial drawing.
      const [{ createPalette }, { getProductStudioPaletteSqliteRepository }] = await Promise.all([
        import("./color/palette-library"), import("./color/palette-sqlite-repository"),
      ]);
      if (!editorMountedRef.current || generation !== aiPaletteSaveGenerationRef.current) return;
      const palette = createPalette(suggestion.name, suggestion.colors.map((c) => c.hex));
      await getProductStudioPaletteSqliteRepository().save(palette);
      if (!editorMountedRef.current || generation !== aiPaletteSaveGenerationRef.current) return;
      setAiPaletteSuggestError(null);
      setAiPaletteSuggestSavedMsg(
        `"${palette.name}" 팔레트로 저장했어요 (${palette.colors.length}색). "스타일" 탭에서 확인하세요.`
      );
    } catch (e) {
      if (!editorMountedRef.current || generation !== aiPaletteSaveGenerationRef.current) return;
      setAiPaletteSuggestSavedMsg(null);
      setAiPaletteSuggestError(t("studio.hostStatus.paletteSaveFailed", { detail: e instanceof Error ? e.message : String(e) }, "SQLite/OPFS 팔레트 저장에 실패했어요. 제안은 현재 탭 메모리에만 남고 라이브러리에는 저장되지 않았어요: {detail}"));
    }
  }

  function addFrame() {
    runStudioAddFrame({ elements, groups, canvasH, canvasW, updateActivePage, setSelectedId, setTool });
  }
  // 사선 2분할 컷 — 기울어진 분할선으로 두 패널을 깐다(역동적 만화 연출).
  function addDiagonalSplit() {
    const planned = planStudioDiagonalSplitFrames({ elements, groups, canvasHeight: canvasH, allocateId: uid });
    updateActivePage(planned);
    setTool("select");
  }
  // 선택한 사각형 프레임을 평행사변형(사선)으로 ↔ 사각형으로 토글.
  function toggleSelectedFrameDiagonal() {
    runStudioToggleSelectedFrameDiagonal({ selected, groups, patchEl });
  }
  // 선택 이미지를 들어있는 패널(없으면 캔버스)에 꽉 채운다(cover) — 드롭 후 수동 리사이즈 제거.
  async function fitSelectedToFrame() {
    const { runStudioFitSelectedToFrame } = await import("./cuttoon-edit/studio-host-async-actions");
    runStudioFitSelectedToFrame({
      selected, groups, elements, canvasH, captureStudioMutationTicket, canApplyStudioMutation, patchEl,
    });
  }
  async function fitBubbleToText() {
    const plan = computeStudioBubbleFitHeight({ selected, groups, webtoonTheme });
    if (!plan) return;
    const mutationTicket = captureStudioMutationTicket();
    if (!canApplyStudioMutation(mutationTicket)) return;
    patchEl(plan.id, { height: plan.height });
  }
  function addFxOverlay(svgMarkup: string, w: number, h: number) {
    setMenu(null);
    addEl(buildStudioFxOverlayImageElement({ id: uid(), svgMarkup, width: w, height: h, canvasH, placement: nextAssetInsertionPlacement() }));
  }
  async function addTone(svg: string) {
    await runStudioAddToneElement({
      svg, selected, canvasH, closeMenu: () => setMenu(null), captureMutationTicket: captureStudioMutationTicket,
      canApplyMutation: canApplyStudioMutation, allocateId: uid, nextPlacement: nextAssetInsertionPlacement, addEl,
    });
  }
  function insertEmeresUnderlay(src: string, sourceWidth: number, sourceHeight: number, emeresSourceId: string) {
    runStudioInsertEmeresUnderlay({
      src, sourceWidth, sourceHeight, emeresSourceId, opacity: studioOptionalAssets.emeresUnderlayOpacity,
      selected, elements, canvasH, closeMenu: () => setMenu(null), allocateId: uid,
      nextPlacement: nextAssetInsertionPlacement, commit, clearSelection: () => setSelectedId(null),
      activatePenTool: () => activatePrimaryCanvasTool("draw", "pen"),
    });
  }
  // 이메레스(툰스푼 스타일) — 스케치 밑그림을 반투명+잠금 레이어로 깔고 바로 펜 모드로 전환.
  // 패널이 선택돼 있으면 그 칸 안에 맞춰 넣고, 아니면 캔버스 중앙에 배치한다.
  function addEmeresTemplate(t: StudioEmeresTemplate) {
    insertEmeresUnderlay(svgToDataUrl(t.svg), t.width, t.height, t.id);
  }
  // 개인 보관함(studio-emeres-library) 항목을 캔버스에 삽입 — addEmeresTemplate과 배치 로직을
  // planStudioEmeresUnderlayElement로 공유한다. item.src는 이미 dataURL이라 svgToDataUrl 변환이
  // 없고, emeresSourceId에만 custom: 접두사가 붙는다.
  function addEmeresLibraryItem(item: StudioEmeresLibraryItem) {
    insertEmeresUnderlay(item.src, item.width, item.height, `custom:${item.id}`);
  }
  // 우클릭한 요소를 이메레스 개인 보관함에 저장 — captureAnimFrame의 stage.toDataURL + 회전 가드
  // 패턴을 재사용하되, 프레임에 합성하지 않고 독립 StudioEmeresLibraryItem으로 저장한다.
  async function saveElementAsEmeresLibraryItem(elId: string) {
    await runStudioSaveElementAsEmeresLibraryItem({
      elId, elementById, stageRef, effScale, revokeStudioRasterHandoffRef,
      readStageInDocumentView, setSelectedId,
      hideContextMenu: () => setContextMenu((prev) => ({ ...prev, visible: false })),
      saveEmeresItem: async (item) => {
        const { getProductStudioEmeresSqliteRepository } = await import("./workspace/emeres-sqlite-repository");
        await getProductStudioEmeresSqliteRepository().save(item);
      },
      setError,
      groupBlockedMessage: t("studio.hostStatus.emeresGroupBlocked", "그룹에 속한 요소는 이메레스로 저장할 수 없어요. 그룹을 해제한 뒤 다시 시도하세요."),
      saveFailedMessage: t("studio.hostStatus.emeresSaveFailed", "SQLite/OPFS 이메레스 보관함에 저장하지 못했어요."),
    });
  }
  const emeresUnderlayCount = elements.filter((e) => e.emeresSourceId != null).length;
  async function removeEmeresUnderlays() {
    await runStudioRemoveEmeresUnderlays({ emeresUnderlayCount, elements, commit, undo });
  }
  // 장면 구성과 생성 배경을 각각의 요소로 유지하고, 적용은 한 번의 문서 커밋으로 묶는다.
  async function addSceneTemplate(template: SceneTemplate) {
    if (comipoActionBusyRef.current) return false;
    const deferredAction = captureDeferredComipoAction();
    comipoActionBusyRef.current = true;
    try {
      if (template.id.startsWith("illustrated-")) {
        const { planStudioIllustrationTemplateInsertion } = await import("./catalog/studio-illustration-template-insertion");
        if (!canApplyDeferredComipoAction(deferredAction)) return false;
        const plan = planStudioIllustrationTemplateInsertion(template.id, activeElementsRef.current, canvasH, uid, resolveAssetUrl);
        if (!plan) throw new Error(t("studio.hostStatus.sceneTemplateNotFound", "장면 템플릿을 찾을 수 없어요."));
        if (masterEditMode && plan.canvasH > canvasH) {
          throw new Error(t("studio.hostStatus.sceneNeedsLongerCanvas", "이 장면은 더 긴 캔버스가 필요해요. 일반 페이지에 추가해 주세요."));
        }
        if (!commit(plan.elements, { canvasH: plan.canvasH })) return false;
        setSelectedId(plan.firstElementId); setTool("select"); setMenu(null);
        globalThis.requestAnimationFrame?.(() => {
          if (wrapRef.current) wrapRef.current.scrollTop = Math.max(0, plan.originY * effScale - 24);
        });
        return true;
      }
      const { runStudioPageAddSceneTemplate } = await loadStudioComipoShipped();
      if (!canApplyDeferredComipoAction(deferredAction)) return false;
      const result = runStudioPageAddSceneTemplate(studioInsertState(), template.id, uid);
      if (!result.ok) {
        setError(t("studio.hostStatus.sceneFitFailed", "장면을 이 컷에 맞출 수 없어요."));
        return false;
      }
      setMenu(null);
      if (!commit(result.elements as El[])) return false;
      setTool("select");
      return true;
    } catch (error) {
      console.error("Failed to load the Studio scene insertion engine:", error);
      if (canApplyDeferredComipoAction(deferredAction)) {
        setError(error instanceof Error ? error.message : t("studio.hostStatus.sceneInsertEngineLoadFailed", "장면 배치 엔진을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
      }
      return false;
    } finally {
      comipoActionBusyRef.current = false;
    }
  }
  // 대사 스크립트 일괄 삽입 — runStudioPageAddDialogueBubbles 단일 shipped 경로.
  async function addDialogueBubbles(targetFrameId?: string) {
    await runStudioAddDialogueBubbles({
      targetFrameId, dialogueScript, comipoActionBusyRef, captureDeferredComipoAction,
      canApplyDeferredComipoAction, studioInsertState, commit, setDialogueScript,
      setMenu, setTool, setError,
      placeFailedMessage: t("studio.hostStatus.dialoguePlaceFailed", "대사를 컷 안에 배치하지 못했어요. 대사 길이를 줄여 보세요."),
      engineLoadFailedMessage: t("studio.hostStatus.dialogueEngineLoadFailed", "대사 배치 엔진을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."),
    });
  }

  // 배치된 대사 일괄 편집 — 순수 헬퍼가 무변경이면 입력 배열을 그대로 돌려주므로 참조 비교로 빈 커밋을 막는다.
  function patchDialogueText(pageId: string, elId: string, text: string) {
    const next = applyDialogueTextEdit(pages, pageId, elId, text);
    return next === pages || commitPages(next as PageState[]);
  }
  // 찾아바꾸기 일괄 적용 — 여러 페이지를 한 번에 바꿔도 히스토리 1개(실행취소 1회).
  function applyDialogueReplacePlan(plan: DialogueReplacePlan) {
    const next = applyReplacePlanToPages(pages, plan);
    if (next !== pages) commitPages(next as PageState[]);
  }
  // CSV/JSON/Fountain/SRT/VTT 등 외부 대사를 기존 말풍선에만 연결한다. 코덱과 매칭 엔진은
  // 대사 패널을 실제로 열고 가져오기를 실행할 때만 동적 로드하며, 전체 반영은 히스토리 1회다.
  async function importDialogueInterchange(
    document: StudioDialogueInterchangeDocument,
    mode: StudioDialogueImportMatchMode,
  ): Promise<StudioDialogueImportApplyResult> {
    return runStudioImportDialogueInterchange({
      document, mode, pages, locked: collaborationAccessRef.current.locked,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation, commitPages,
    });
  }
  // 목록 클릭 → 캔버스 선택(다른 페이지면 전환). 마퀴 해제는 기존 selectedId 이펙트가 처리한다.
  function selectDialogueElement(pageId: string, elId: string) {
    if (pageId !== activePage.id) setCurrentPageId(pageId);
    setTool("select");
    setSelectedId(elId);
  }

  // 대사 번역(BYOK) — 생성(청크 순차 처리). 결과는 즉시 반영하지 않고 검토용 draft에만 모아둔다. 텍스트 결과라 AI
  // 최초 사용 고지(runWithAiNotice) 대상이 아니다(StudioAiCompositionPanel과 동일 판단 — 고지는 "생성형 AI 이미지"에
  // 한정). cardContexts는 패널이 인물 카드에서 만든 화자별 문맥(화자 지정 대사에만, own 키만 읽는다 — id가 "constructor" 여도 안전).
  async function executeGenerateTranslations(cardContexts?: DialogueTranslationCardContextMap, ocr?: import("./lettering/studio-dialogue-ocr-translate").StudioDialogueOcrTranslateRequest) {
    const { runStudioExecuteGenerateTranslations } = await import("./cuttoon-edit/studio-host-async-actions");
    await runStudioExecuteGenerateTranslations({
      cardContexts, ocr, collaborationAccessRef, captureStudioMutationTicket, canApplyStudioMutation,
      editorMountedRef, translateBusy, pages, setTranslateError,
      nothingToTranslateMessage: t("studio.hostStatus.translateNothingToTranslate", "번역할 말풍선·텍스트가 없어요."),
      setTranslateBusy, setTranslateProgress, pendingTextAiProviderContext,
      beginTrackedStudioAiOperation, settleTrackedTextAiOperation, translateTargetLocale,
      translateGlossary, setTranslateDraft,
      requestTranslateBatch: (translationItems, targetLanguage, operationId) =>
        translateDialogueBatch(
          aiSettings, translationItems, targetLanguage, translateGlossary,
          studioTextAiTransportForOperation(textAiTransport, operationId),
        ),
    });
  }

  // 검토 화면에서 개별 항목을 손으로 고칠 때(패널의 textarea onChange가 호출).
  function patchTranslateDraft(id: string, text: string) {
    setTranslateDraft((prev) => {
      if (!prev) return prev;
      const next = new Map(prev);
      next.set(id, text);
      return next;
    });
  }

  // "적용" — dialogueI18n 병합 + 활성 로케일 전환을 단일 히스토리 커밋(⌘Z 1회)으로 실행.
  function applyTranslationDraft() {
    runStudioApplyTranslationDraft({
      translateDraft, pages, translateTargetLocale, commitPages,
      setActiveDialogueLocale, setTranslateDraft,
    });
  }

  // 이미 번역된 로케일 사이를 재생성 없이 토글(로케일 칩). base(OCR 반영 등)는 함께 한 번에 커밋한다.
  function switchToDialogueLocale(locale: string, base: readonly PageState[] = pages): boolean {
    const next = switchDialogueLocale(base, locale), applied = next === pages || commitPages(next as PageState[]);
    if (applied) setActiveDialogueLocale(locale);
    return applied;
  }

  function commitSavedClipMutation(
    persisted: (
      repository: import("./workspace/saved-clip-sqlite-repository").StudioSavedClipSqliteRepository,
    ) => Promise<StudioClip[]>,
    memoryUpdate: (current: readonly StudioClip[]) => StudioClip[],
  ): Promise<"durable" | "memory" | "rejected"> {
    const run = async (): Promise<"durable" | "memory" | "rejected"> => {
      const generation = ++clipMutationGenerationRef.current;
      clipHydrationGenerationRef.current += 1;
      if (clipMemoryModeRef.current) {
        try {
          replaceSavedClips(memoryUpdate(clipsRef.current));
          setClipStorageState("memory");
          return "memory";
        } catch (cause) {
          if (editorMountedRef.current) {
            setError(cause instanceof Error ? cause.message : t("studio.hostStatus.clipChangeApplyFailed", "클립 변경을 적용하지 못했어요."));
          }
          return "rejected";
        }
      }
      try {
        const repositoryModule = await import("./workspace/saved-clip-sqlite-repository");
        clipsRepositoryRef.current ??= Promise.resolve(
          repositoryModule.getProductStudioSavedClipSqliteRepository(),
        );
        const next = await persisted(await clipsRepositoryRef.current);
        if (!editorMountedRef.current || generation !== clipMutationGenerationRef.current) {
          return "rejected";
        }
        clipHydrationGenerationRef.current += 1;
        replaceSavedClips(next);
        setClipStorageState("sqlite");
        return "durable";
      } catch (cause) {
        if (!editorMountedRef.current || generation !== clipMutationGenerationRef.current) {
          return "rejected";
        }
        const repositoryModule = await import("./workspace/saved-clip-sqlite-repository").catch(() => null);
        if (
          repositoryModule
          && cause instanceof repositoryModule.StudioSavedClipSqliteRepositoryError
          && cause.code !== "unavailable"
        ) {
          setError(`${cause.message} 기존 클립은 삭제되지 않았고 새 데이터도 잘라내지 않았어요.`);
          return "rejected";
        }
        try {
          replaceSavedClips(memoryUpdate(clipsRef.current));
        } catch (validationError) {
          setError(validationError instanceof Error
            ? validationError.message
            : t("studio.hostStatus.clipChangeApplyFailed", "클립 변경을 적용하지 못했어요."));
          return "rejected";
        }
        clipMemoryModeRef.current = true;
        setClipStorageState("memory");
        setError(t("studio.hostStatus.clipSaveFallback", { detail: cause instanceof Error ? cause.message : String(cause) }, "SQLite/OPFS 저장에 실패해 클립 변경을 현재 탭 메모리에만 유지해요. 새로고침하면 사라져요: {detail}"));
        return "memory";
      }
    };

    const result = clipMutationTailRef.current.then(run, run);
    clipMutationTailRef.current = result.then(() => undefined, () => undefined);
    return result;
  }

  // 요소 평행이동(draw는 points, 그 외는 x/y) — 클립 정규화·삽입용.
  function shiftEl(el: El, dx: number, dy: number): El {
    const shifted = el.type === "draw"
      ? ({ ...el, points: el.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) } as El)
      : ({ ...el, x: (el as { x: number }).x + dx, y: (el as { y: number }).y + dy } as El);
    return copyStudioSmartShapeSnapshot(el, shifted, { mapPoint: (x, y) => [x + dx, y + dy] });
  }
  // 선택 요소(그룹이면 그룹 전체)를 원점 기준으로 정규화해 재사용 클립으로 저장.
  async function saveSelectionAsClip() {
    if (!selected) return;
    const members = selected.groupId
      ? elements.filter((e) => e.groupId === selected.groupId)
      : [selected];
    const minX = Math.min(...members.map((m) => elBounds(m).x));
    const minY = Math.min(...members.map((m) => elBounds(m).y));
    const els = members.map((m) => shiftEl(m, -minX, -minY));
    const fallbackName =
      members.length > 1 ? "내 장면 클립" : selected.type === "bubble" ? "말풍선 클립" : "내 클립";
    const name = globalThis.prompt("클립 이름을 정해주세요", fallbackName)?.trim();
    if (!name) return;
    const clip: StudioClip = { id: uid(), name, createdAt: Date.now(), els };
    const preparedClip = () => ({ ...clip, els: prepareStudioSavedClipElements(clip.els) });
    await commitSavedClipMutation(
      (repository) => repository.save(preparedClip()),
      (current) => upsertSavedClipInMemory(current, preparedClip()),
    );
    if (editorMountedRef.current) setMenu("clip");
  }
  // 클립을 캔버스에 삽입 — 새 id·새 그룹으로 화면 중앙 부근에 배치.
  function insertClip(clip: StudioClip) {
    runStudioInsertClip({
      clip, setError, spawnCenter, shiftEl, masterEditMode, groups, elements,
      commit, setMenu, setTool,
    });
  }
  async function deleteClip(id: string) {
    await runStudioDeleteClip({ id, commitSavedClipMutation, deleteInMemory: deleteSavedClipInMemory });
  }
  const {
    regenerateTemplate, applyTemplate, applyPanelLayout, applyCollage, applyBgPreset, applyStudioBackgroundFill,
  } = useStudioTemplateLayout({
    elements, panelGutter, canvasH, dialogueScript, uid, setMenu, setCanvasH, setBg, setBgGrad, setCurrentTemplate, commit, undo, setSelectedId,
    setError, announceDrawingShortcut, comipoActionBusyRef, captureDeferredComipoAction, canApplyDeferredComipoAction, markStudioDocumentChanged,
  });

  function addCatalogElement(item: StudioSmartEditorAsset): boolean {
    const accepted = addEl(
      withStudioProceduralSvgSource(createCanvasImageElement({
        id: uid(),
        src: svgToDataUrl(item.svg),
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        sourceWidth: item.width,
        sourceHeight: item.height,
        horizontalInset: 100,
        placement: nextAssetInsertionPlacement(),
      }), item)
    );
    if (accepted) setMenu(null);
    return accepted;
  }

  function addEditableFrame(source: StudioEditableFrameSource, buildFrame: StudioEditableFrameBuilder): boolean {
    if (pendingStrokeCommitsRef.current && !flushPendingStrokeCommitsRef.current()) return false;
    const page = (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find((candidate) => candidate.id === currentPageIdRef.current);
    if (!page) return false;
    return insertStudioEditableFrame({ source, elements: page.elements, groups: page.groups ?? [], allocateId: uid,
      center: currentCanvasInsertionTarget().center, disabled: masterEditModeRef.current || activePageMutationLocked || canvasEditingGestureIsOwned(),
      commit, setError, select: (id) => { setSelectedId(id); setMarqueeIds([]); activatePrimaryCanvasTool("select"); setMenu(null); } }, buildFrame);
  }
  /** Elements 3D object rail / canvas drop → production BG3D or VRM with one-shot seed. */
  function openStudioObjectInsert(request: {
    readonly openTarget: "bg3d-editor" | "vrm-poser" | "bg3d-templates";
    readonly sourceId: string;
  }) {
    const seed = resolveStudioObjectInsertOpenSeed(request);
    setBg3dSeedTemplateId(seed.bg3dSeedTemplateId);
    setBg3dSeedPrimitiveKind(seed.bg3dSeedPrimitiveKind);
    setPoserSeedPropId(seed.poserSeedPropId);
    if (request.openTarget === "vrm-poser") {
      setPoserInitialDataUrl(undefined);
      setPoserInitialElementId(undefined);
      setPoserVrmOpen(true);
      return;
    }
    setBg3dInitialDataUrl(undefined);
    setBg3dInitialScene(undefined);
    setBg3dInitialElementId(undefined);
    setBg3dOpen(true);
  }

  function clearStudioObjectInsertSeeds() {
    setBg3dSeedTemplateId(null);
    setBg3dSeedPrimitiveKind(null);
    setPoserSeedPropId(null);
  }
  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    await runStudioPickImageFile({
      event: e, activePage, canvasH, masterEditMode, selected, pagesHistoryRef, pagesHiRef,
      currentPageIdRef, masterEditModeRef, activeElementsRef, activeSurfaceReviewLockedRef,
      captureStudioMutationTicket, canApplyStudioMutation, nextAssetInsertionPlacement,
      loadImageFile: (file) => loadStudioCanvasImageFile(file),
      commit, setError, setSelectedId, setTool,
      addFailedMessage: t("studio.hostStatus.imageAddFailedShort", "이미지 추가 실패"),
    });
  }

  // 매직완드 — 클릭 지점과 이어진(허용오차 이내) 영역을 윤곽 추적해 PixelSelection으로 변환한다.
  // studio-flood-fill의 BFS 스캔을 studio-magic-wand가 재사용하되 "칠하기" 대신 "선택"을 만든다.
  async function runMagicWandSelect(pos: { x: number; y: number }, frame: SelectionFrame) {
    if (pixelBusy || selected?.type !== "image") return;
    await runMagicWandSelectOnTarget(selected, pos, frame);
  }

  async function runMagicWandSelectOnTarget(
    target: ImageEl & El,
    pos: { x: number; y: number },
    frame: SelectionFrame,
  ) {
    await runStudioMagicWandSelectOnTarget({
      target, pos, frame, activeSurfaceReviewLockedRef, groups, wandTolerance, pixelCombine,
      pixelWandRunIdRef, pixelWandActiveRunIdRef, captureStudioMutationTicket,
      canApplyStudioMutation, activePixelSelectionElementId, commitPixelSelectionState,
      setPixelBusy, setError,
      pointNotFoundMessage: t("studio.hostStatus.selectionPointNotFound", "이 지점에서 선택할 영역을 찾지 못했어요."),
    });
  }

  // 빠른 선택 브러시 — 문지르는 궤적을 시드로 삼아 경계를 따라 선택을 성장시킨다.
  // 스트로크 시작 시점의 선택 스냅샷(base)을 기준으로 매 스캔을 다시 커밋하므로,
  // 문지를수록(시드가 늘수록) 선택이 자라는 라이브 성장이 되고, 기록은 coalesceKey로 합쳐진다.
  async function runQuickSelectionStroke(pos: { x: number; y: number }, frame: SelectionFrame) {
    if (pixelBusy || selected?.type !== "image") return;
    await runQuickSelectionStrokeStartOnTarget(selected, pos, frame);
  }

  async function runQuickSelectionStrokeStartOnTarget(
    target: ImageEl & El,
    pos: { x: number; y: number },
    frame: SelectionFrame,
    opts?: { immediate?: boolean },
  ) {
    await runStudioQuickSelectionStrokeStart({
      target, pos, frame, immediate: Boolean(opts?.immediate), reviewLocked: activeSurfaceReviewLockedRef.current,
      groups, pixelBrushRadius, currentSelection: pixelSelRef.current, pixelCombine, quickSelectDragRef,
      captureMutationTicket: captureStudioMutationTicket, setError, setPixelBusy,
      finishSession: finishQuickSelectionStroke, scanSession: scanQuickSelectionSession,
    });
  }

  async function scanQuickSelectionSession(session: QuickSelectStrokeSession) {
    await runStudioScanQuickSelectionSession({
      session, quickSelectTolerance, quickSelectRunIdRef, quickSelectActiveRunIdRef,
      quickSelectDragRef, canApplyStudioMutation, activePixelSelectionElementId,
      commitPixelSelectionState, setPixelBusy, setError, scanQuickSelectionSession,
      rubAreaNotFoundMessage: t("studio.hostStatus.selectionRubAreaNotFound", "문지른 자리에서 선택할 영역을 찾지 못했어요."),
    });
  }

  // 스테이지 move 핸들러가 궤적 점을 추가할 때마다 호출 — 스캔이 겹치지 않게 스로틀한다.
  function scheduleQuickSelectionStrokeScan(session: QuickSelectStrokeSession) {
    if (session.finished) return;
    void scanQuickSelectionSession(session);
  }

  // 스테이지 up 핸들러(또는 재생 경로)가 호출 — 최종 궤적으로 한 번 더 스캔해 확정한다.
  async function finishQuickSelectionStroke(session: QuickSelectStrokeSession) {
    session.finished = true;
    if (quickSelectDragRef.current === session) quickSelectDragRef.current = null;
    await scanQuickSelectionSession(session);
    if (quickSelectActiveRunIdRef.current === null) setPixelBusy(false);
  }

  // ── 색상 범위 선택(Select > Color Range) — 무장 pick 으로 샘플을 모으고, 이미지 전체를
  // redmean 유사도로 스캔해 매직완드와 같은 벡터 선택 파이프라인에 태운다. ──
  async function runColorRangeSample(p: { x: number; y: number }) {
    await runStudioColorRangeSample({
      selected, p, setColorRangeSamples, setError,
      colorPickFailedMessage: t("studio.hostStatus.colorPickFailed", "이 지점에서 색을 추출하지 못했어요."),
    });
  }

  async function runColorRangeApply(opts?: { fuzziness?: number; coalesceKey?: string }) {
    if (pixelBusy || selected?.type !== "image" || colorRangeSamples.length === 0) return;
    const target = selected;
    const mutationTicket = captureStudioMutationTicket();
    const currentSelectionSnapshot = pixelSelRef.current;
    const selectionSnapshot = selectionOperationBase(
      currentSelectionSnapshot,
      pixelCombine,
    );
    const combineMode = selectionCombineModeForOperation(pixelCombine);
    const aspect = target.width > 0 ? target.height / target.width : 1;
    colorRangeAbortRef.current?.abort();
    const controller = new AbortController();
    colorRangeAbortRef.current = controller;
    const runId = ++colorRangeRunIdRef.current;
    colorRangeActiveRunIdRef.current = runId;
    setPixelBusy(true);
    try {
      const { colorRangeSelectionFromImage } = await import("./color/color-range-browser");
      const result = await colorRangeSelectionFromImage(
        target.src,
        colorRangeSamples,
        opts?.fuzziness ?? colorRangeFuzziness,
        {
          flipX: target.flipped,
          flipY: target.flippedY,
          selection: selectionSnapshot,
          combineMode,
          aspect,
          signal: controller.signal,
        },
      );
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (runId !== colorRangeRunIdRef.current) return; // 그사이 요소가 바뀌었거나 새 스캔이 시작됨.
      // The Worker applied combine/intersect against this exact snapshot. Never overwrite a
      // selection edited through another input path while the asynchronous request was running.
      if (pixelSelRef.current !== currentSelectionSnapshot) return;
      commitPixelSelectionState(
        result.selection,
        "magic-wand",
        opts?.coalesceKey
      );
    } catch (err) {
      if (
        runId === colorRangeRunIdRef.current
        && (err as { name?: string } | null)?.name !== "AbortError"
      ) {
        setError(err instanceof Error ? err.message : t("studio.hostStatus.colorRangeSelectFailed", "색상 범위 선택에 실패했어요."));
      }
    } finally {
      if (colorRangeAbortRef.current === controller) {
        colorRangeAbortRef.current = null;
      }
      if (colorRangeActiveRunIdRef.current === runId) {
        colorRangeActiveRunIdRef.current = null;
      }
      if (runId === colorRangeRunIdRef.current) setPixelBusy(false);
    }
  }

  // ── 픽셀 선택 한정 조정 적용(밝기/색조/삭제) — 원본 픽셀에 굽는 파괴적 작업 ──
  // 원본 자연 해상도로 마스크를 래스터해 합성하고, 결과를 data URL 로 교체(patchEl)해
  // 일반 요소 편집과 같은 히스토리 1항목(⌘Z 복구 가능)으로 남긴다. 선택 영역은 유지되어
  // 같은 영역에 조정을 연달아 가할 수 있다(포토샵 대화상자와 동일).
  async function applyPixelSelectionAdjust(plan: SelectionAdjustPlan) {
    if (pixelBusy || isSelectionAdjustNoop(plan)) return;
    if (selected?.type !== "image" || !pixelSel || !isSelectionUsable(pixelSel)) return;
    const target = selected; // await 사이 선택 변경에 흔들리지 않게 스냅샷.
    const mutationTicket = captureStudioMutationTicket();
    if (activeSurfaceReviewLocked || isEffectivelyLocked(target, groups)) return;
    const sel = pixelSel;
    setPixelBusy(true);
    try {
      const { runStudioPixelEditBakePipeline } = await import("./workspace/pixel-edit-async");
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      // 페더는 캔버스 표시 px 기준 → 원본 px 환산 배율. 선택은 화면(반전 표시) 기준으로
      // 그려지므로 원본 픽셀 좌표로 되반전(flipX/flipY)해 마스크를 만든다.
      const maskPlan = buildSelectionMaskPlan(sel, w, h, {
        featherScale: target.width > 0 ? w / target.width : 1,
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (!maskPlan) return;
      // Full-frame mask + adjust + PNG used to run as one synchronous main-thread burst.
      // Yield between stages and encode via toBlob so UI can still paint/handle input.
      const src = await runStudioPixelEditBakePipeline({
        rasterize: () => rasterizeSelectionMask(maskPlan, createStudioPixelEditCanvas),
        apply: (mask) => applySelectionAdjustToCanvas(img, w, h, mask, plan, createStudioPixelEditCanvas),
        encode: (out) => encodeStudioPixelEditResultPng(out as HTMLCanvasElement),
        yieldControl: yieldStudioPixelEditMainThread,
      });
      if (!src) throw new Error(t("studio.hostStatus.adjustCanvasCreateFailed", "조정 캔버스를 만들지 못했어요."));
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      if (!patchEl(target.id, { src } as Partial<El>)) return;
      resetPixelSelectionHistoryState(target.id, sel);
      pixelSelectionDocumentHistoryOwnsLatestEditRef.current = true;
      setError(null);
    } catch (err) {
      console.error("Failed to apply pixel selection adjust:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.selectionAdjustFailed", "선택 영역 조정에 실패했어요."));
    } finally {
      setPixelBusy(false);
    }
  }

  // ── 선택 픽셀 → 새 레이어로 복사/오려내기(포토샵 ⌘J / ⇧⌘J 계열) ──
  // 추출은 원본 자연 해상도에서 해 페더의 부분 알파를 그대로 보존하고, 새 레이어는 원본 요소의
  // 표시 좌표계(회전·반전 포함)로 환산해 "있던 자리"에 그대로 놓는다. cut 은 원본에서 같은
  // 영역을 지운 결과와 새 레이어를 한 번의 commit 으로 묶어 ⌘Z 한 번에 되돌아가게 한다.
  async function extractPixelSelectionToLayer(mode: "copy" | "cut") {
    if (pixelBusy) return;
    if (selected?.type !== "image" || !pixelSel || !isSelectionUsable(pixelSel)) return;
    const target = selected;
    if (activeSurfaceReviewLocked || isEffectivelyLocked(target, groups)) return;
    const sel = pixelSel;
    const bounds = selectionBoundsNorm(sel);
    if (!bounds) return;
    const mutationTicket = captureStudioMutationTicket();
    setPixelBusy(true);
    try {
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const maskPlan = buildSelectionMaskPlan(sel, w, h, {
        featherScale: target.width > 0 ? w / target.width : 1,
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (!maskPlan) return;
      const mask = rasterizeSelectionMask(maskPlan, createStudioPixelEditCanvas);
      await yieldStudioPixelEditMainThread();
      const extracted =
        mask && extractSelectionToCanvas(img, w, h, mask, bounds, createStudioPixelEditCanvas);
      if (!extracted) throw new Error(t("studio.hostStatus.selectionExtractFailed", "선택 영역을 추출하지 못했어요."));
      await yieldStudioPixelEditMainThread();
      const src = await encodeStudioPixelEditResultPng(extracted.canvas as HTMLCanvasElement);
      // 원본 픽셀 박스 → 표시 정규화(반전 되돌림) → 페이지 좌표. 회전은 프레임이 흡수한다.
      const nx = target.flipped ? 1 - (extracted.cropX + extracted.cropWidth) / w : extracted.cropX / w;
      const ny = target.flippedY ? 1 - (extracted.cropY + extracted.cropHeight) / h : extracted.cropY / h;
      const corner = normalizedPointToCanvas({ x: nx, y: ny }, {
        x: target.x,
        y: target.y,
        width: target.width,
        height: target.height,
        rotation: target.rotation,
      });
      const scaleX = w > 0 ? target.width / w : 1;
      const scaleY = h > 0 ? target.height / h : 1;
      const layer: ImageEl = {
        id: uid(),
        type: "image",
        src,
        x: corner.x,
        y: corner.y,
        width: Math.max(1, extracted.cropWidth * scaleX),
        height: Math.max(1, extracted.cropHeight * scaleY),
        rotation: target.rotation,
        ...(target.flipped ? { flipped: true } : {}),
        ...(target.flippedY ? { flippedY: true } : {}),
      };
      let cutSrc: string | null = null;
      if (mode === "cut") {
        const cleared = applySelectionAdjustToCanvas(
          img,
          w,
          h,
          mask,
          planSelectionAdjust("delete"),
          createStudioPixelEditCanvas
        );
        if (!cleared) throw new Error(t("studio.hostStatus.selectionDeleteFromOriginalFailed", "원본에서 선택 영역을 지우지 못했어요."));
        await yieldStudioPixelEditMainThread();
        cutSrc = await encodeStudioPixelEditResultPng(cleared as HTMLCanvasElement);
      }
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (cutSrc !== null && isLatestLayerContentMutationLocked(target.id)) return;
      const base = cutSrc === null
        ? elements
        : elements.map((el) => (el.id === target.id ? ({ ...el, src: cutSrc } as El) : el));
      if (!commit([...base, layer])) return;
      setSelectedId(layer.id);
      setTool("select");
      setError(null);
    } catch (err) {
      console.error("Failed to extract pixel selection:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.selectionNewLayerFailed", "선택 영역을 새 레이어로 만들지 못했어요."));
    } finally {
      setPixelBusy(false);
    }
  }

  // ── 선택 변형 — 선택 안 픽셀을 이동/회전/스케일/반전하고 마퀴 기하도 동일 변환으로 맞춤.
  async function applyPixelSelectionContentTransform(transform: SelectionContentTransform) {
    if (pixelBusy || isSelectionContentTransformNoop(transform)) return;
    if (selected?.type !== "image" || !pixelSel || !isSelectionUsable(pixelSel)) return;
    const target = selected;
    const mutationTicket = captureStudioMutationTicket();
    if (activeSurfaceReviewLocked || isEffectivelyLocked(target, groups)) return;
    const sel = pixelSel;
    setPixelBusy(true);
    try {
      const { runStudioPixelEditBakePipeline } = await import("./workspace/pixel-edit-async");
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const featherScale = target.width > 0 ? w / target.width : 1;
      const maskPlan = buildSelectionMaskPlan(sel, w, h, {
        featherScale,
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (!maskPlan) return;
      const boundsN = selectionBoundsNorm(sel);
      const boundsPx = boundsN
        ? {
            x: boundsN.x * w,
            y: boundsN.y * h,
            w: boundsN.w * w,
            h: boundsN.h * h,
          }
        : undefined;
      const src = await runStudioPixelEditBakePipeline({
        rasterize: () => rasterizeSelectionMask(maskPlan, createStudioPixelEditCanvas),
        apply: (mask) => applySelectionContentTransformToCanvas(
          img,
          w,
          h,
          mask,
          transform,
          createStudioPixelEditCanvas,
          boundsPx,
        ),
        encode: (out) => encodeStudioPixelEditResultPng(out as HTMLCanvasElement),
        yieldControl: yieldStudioPixelEditMainThread,
      });
      if (!src) throw new Error(t("studio.hostStatus.transformCanvasCreateFailed", "변형 캔버스를 만들지 못했어요."));
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      // 협업 잠금/스냅샷 경합으로 커밋이 거절되면 마퀴만 먼저 움직여 픽셀과
      // 어긋나서는 안 된다. 픽셀과 마퀴는 한 성공 경로에서만 함께 전진한다.
      if (!patchEl(target.id, { src } as Partial<El>)) return;
      // 마퀴를 같은 변환으로 따라가게 한다(정규화 좌표 · 요소 종횡비).
      const aspect = target.width > 0 ? target.height / target.width : 1;
      const nextSel = transformSelectionMarquee(sel, {
        dxNorm: (transform.dxPx ?? 0) / Math.max(1, w),
        dyNorm: (transform.dyPx ?? 0) / Math.max(1, h),
        rotateDeg: transform.rotateDeg,
        scale: transform.scale,
        flipX: transform.flipX,
        flipY: transform.flipY,
        aspect,
      });
      if (nextSel) {
        // Pixel content and its marquee moved atomically. Rebase the ephemeral selection timeline
        // so the next ⌘Z reaches document history and restores the pixels, instead of reverting
        // only the marquee and leaving it misaligned with already-baked content.
        resetPixelSelectionHistoryState(target.id, nextSel);
        pixelSelectionDocumentHistoryOwnsLatestEditRef.current = true;
      }
      setError(null);
    } catch (err) {
      console.error("Failed to apply selection content transform:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.selectionTransformFailed", "선택 내용 변형에 실패했어요."));
    } finally {
      setPixelBusy(false);
    }
  }

  async function applySelectionFrameScale(scaleX: number, scaleY: number, angleDeg: number) {
    if (pixelBusy || (scaleX === 1 && scaleY === 1)) return;
    if (selected?.type !== "image" || !pixelSel || !isSelectionUsable(pixelSel)) return;
    const target = selected;
    const mutationTicket = captureStudioMutationTicket();
    if (activeSurfaceReviewLocked || isEffectivelyLocked(target, groups)) return;
    const sel = pixelSel;
    setPixelBusy(true);
    try {
      const { runStudioPixelEditBakePipeline } = await import("./workspace/pixel-edit-async");
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const featherScale = target.width > 0 ? w / target.width : 1;
      const maskPlan = buildSelectionMaskPlan(sel, w, h, {
        featherScale,
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (!maskPlan) return;
      const boundsN = selectionBoundsNorm(sel);
      const boundsPx = boundsN
        ? { x: boundsN.x * w, y: boundsN.y * h, w: boundsN.w * w, h: boundsN.h * h }
        : undefined;
      const src = await runStudioPixelEditBakePipeline({
        rasterize: () => rasterizeSelectionMask(maskPlan, createStudioPixelEditCanvas),
        apply: (mask) => applySelectionFrameScaleToCanvas(
          img, w, h, mask, scaleX, scaleY, angleDeg, createStudioPixelEditCanvas, boundsPx,
        ),
        encode: (out) => encodeStudioPixelEditResultPng(out as HTMLCanvasElement),
        yieldControl: yieldStudioPixelEditMainThread,
      });
      if (!src) return;
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      if (!patchEl(target.id, { src } as Partial<El>)) return;
      const aspect = target.width > 0 ? target.height / target.width : 1;
      const nextSel = scaleSelectionAlongFrame(sel, scaleX, scaleY, angleDeg, { aspect });
      if (nextSel) {
        resetPixelSelectionHistoryState(target.id, nextSel);
        pixelSelectionDocumentHistoryOwnsLatestEditRef.current = true;
      }
      setError(null);
    } catch (err) {
      console.error("Failed to scale selection along frame:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.selectionTransformFailed", "선택 내용 변형에 실패했어요."));
    } finally {
      setPixelBusy(false);
    }
  }

  // ── 콘텐츠 인식으로 채우기 — 선택 영역을 지우고 주변 텍스처 근사로 채워 원본 픽셀에 굽는다.
  // applyPixelSelectionAdjust와 동일한 구조(원본 자연 해상도로 마스크 래스터 → 합성 → data URL 교체)
  // 이되, studio-content-aware-fill.ts의 bakeContentAwareFillToCanvas를 호출한다. 선택 영역은
  // 유지된다(delete/adjust와 동일한 관례 — 같은 자리에 다시 조정을 가할 수 있게).
  async function applyContentAwareFill() {
    if (pixelBusy) return;
    if (selected?.type !== "image" || !pixelSel || !isSelectionUsable(pixelSel)) return;
    const target = selected; // await 사이 선택 변경에 흔들리지 않게 스냅샷.
    const mutationTicket = captureStudioMutationTicket();
    if (activeSurfaceReviewLocked || isEffectivelyLocked(target, groups)) return;
    const sel = pixelSel;
    setPixelBusy(true);
    try {
      const [{ bakeContentAwareFillToCanvasAsync }, img] = await Promise.all([
        import("./fill/content-aware-fill"),
        loadStudioPixelEditImage(target.src),
      ]);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const maskPlan = buildSelectionMaskPlan(sel, w, h, {
        featherScale: target.width > 0 ? w / target.width : 1,
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (!maskPlan) return;
      const mask = rasterizeSelectionMask(maskPlan, createStudioPixelEditCanvas);
      await yieldStudioPixelEditMainThread();
      // Cooperative tile yields keep large fills from monopolizing the main thread.
      const out = mask && await bakeContentAwareFillToCanvasAsync(
        img,
        mask,
        w,
        h,
        { yieldControl: yieldStudioPixelEditMainThread },
        createStudioPixelEditCanvas,
      );
      if (!out) throw new Error(t("studio.hostStatus.fillCanvasCreateFailed", "채우기 캔버스를 만들지 못했어요."));
      await yieldStudioPixelEditMainThread();
      const src = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      if (!patchEl(target.id, { src } as Partial<El>)) return;
      resetPixelSelectionHistoryState(target.id, sel);
      pixelSelectionDocumentHistoryOwnsLatestEditRef.current = true;
      setError(null);
    } catch (err) {
      console.error("Failed to apply content-aware fill:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.contentAwareFillFailed", "콘텐츠 인식 채우기에 실패했어요."));
    } finally {
      setPixelBusy(false);
    }
  }

  const liquifyCommitDeps = (): StudioLiquifyCommitDeps => ({
    busy: liquifyBusy, abortRef: liquifyAbortRef, elementsRef: activeElementsRef, surfaceReviewLocked: activeSurfaceReviewLocked,
    isLocked: (element) => isEffectivelyLocked(element, groups), captureMutationTicket: captureStudioMutationTicket,
    canApplyMutation: canApplyStudioMutation, isContentMutationLocked: isLatestLayerContentMutationLocked, setBusy: setLiquifyBusy,
    patchEl, expectStudioRasterImagePresentation, radius: liquifyRadius, strength: liquifyStrength,
    sessionStore: liquifySessionStore, pageId: () => currentPageIdRef.current,
    reportFailure: (err) => setError(err instanceof Error ? err.message : t("studio.hostStatus.liquifyApplyFailed", "리퀴파이 적용에 실패했어요.")),
  });
  const canRefineLiquify = !selectedImageMutationLocked
    && studioLiquifySessionCanRefine(liquifySessionStore.sessions, currentPageIdRef.current, selected);

  async function applyLiquifyStroke(
    elId: string,
    points: readonly StudioRasterRetouchNormalizedPoint[],
    strokeMode: StudioLiquifyMode = liquifyMode,
    refinement?: StudioLiquifySessionRefineMode,
  ) {
    const { runStudioLiquifyRefinementCommit, runStudioLiquifyStrokeCommit } = await loadStudioLiquifySessionCommitRuntime();
    if (refinement) await runStudioLiquifyRefinementCommit(liquifyCommitDeps(), elId, refinement);
    else await runStudioLiquifyStrokeCommit(liquifyCommitDeps(), elId, points, strokeMode);
  }

  function clearLiquifyLivePreview() {
    liquifyPreviewTokenRef.current += 1;
    liquifyPreviewPendingRef.current = false;
    const node = liquifyPreviewImageRef.current;
    if (node) {
      node.visible(false);
      node.image(undefined);
      node.getLayer()?.batchDraw();
    }
  }

  function scheduleLiquifyLivePreview() {
    liquifyPreviewPendingRef.current = true;
    if (liquifyPreviewBusyRef.current) return;
    void pumpLiquifyLivePreview();
  }

  async function pumpLiquifyLivePreview() {
    await runStudioLiquifyLivePreviewPump({
      liquifyPreviewBusyRef, liquifyPreviewPendingRef, liquifyDragRef, activeElementsRef,
      liquifyPreviewTokenRef, liquifyPreviewSourceRef, liquifyPreviewImageRef, liquifyRadius, liquifyStrength,
    });
  }

  function finishLiquifyPointerSession(
    pointerEvent: PointerEvent,
    cancelled: boolean,
    stage: Konva.Stage | null
  ): boolean {
    return runStudioLiquifyPointerSessionFinish({
      pointerEvent, cancelled, stage, liquifyDragRef, releaseCapture: releaseLiquifyPointerCapture,
      clearStrokePreview: clearPaintRetouchStrokePreview, clearLivePreview: clearLiquifyLivePreview,
      applyStroke: applyLiquifyStroke,
    });
  }
  liquifyPointerGlobalEndRef.current = (event, cancelled) =>
    finishLiquifyPointerSession(event, cancelled, stageRef.current);

  function finishPendingPixelSelectionRasterGesture(
    pointerEvent: PointerEvent,
    cancelled: boolean,
    stage = stageRef.current,
  ): boolean {
    return runStudioPendingPixelSelectionRasterGestureFinish({
      pointerEvent, cancelled, stage, pendingRef: pendingPixelSelectionRasterGestureRef,
      releaseGesture: releasePendingPixelSelectionRasterGesture,
    });
  }

  function finishPendingRasterRetouchGesture(
    pointerEvent: PointerEvent,
    cancelled: boolean,
    stage = stageRef.current,
  ): boolean {
    return runStudioPendingRasterRetouchGestureFinish({
      pointerEvent, cancelled, stage, pendingRef: pendingRasterRetouchGestureRef,
      targetRef: pendingRasterRetouchTargetRef, releaseCapture: releasePendingRasterRetouchGestureCapture,
      clearPending: clearPendingRasterRetouchGesture, queueGesture: queuePendingRasterRetouchGesture,
    });
  }

  function finishPixelSelectionPointerSession(
    pointerEvent: PointerEvent,
    cancelled: boolean,
    stage = stageRef.current,
  ): boolean {
    return runStudioPixelSelectionPointerSessionFinish({
      pointerEvent, cancelled, stage, pixelDragRef, pixelSelRef, setPixelSel,
      releaseCapture: releasePixelSelectionPointerCapture, clearPreview: clearPixelDragPreview,
      commitSelectionState: commitPixelSelectionState, finishBrushStroke: gapPen.finish,
    });
  }
  pixelSelectionPointerGlobalEndRef.current = (event, cancelled) =>
    finishPendingRasterRetouchGesture(event, cancelled)
    || finishPendingPixelSelectionRasterGesture(event, cancelled)
    || finishPixelSelectionPointerSession(event, cancelled);

  async function applySmudgeStroke(elId: string, points: readonly SelPoint[]) {
    await runStudioSmudgeStroke({
      elId, points, smudgeBusy, smudgeAbortRef, activeElementsRef, activeSurfaceReviewLocked,
      groups, smudgeRadius, smudgeStrength, captureStudioMutationTicket, canApplyStudioMutation,
      isLatestLayerContentMutationLocked,
      commitUpdatedSrc: (target, src) => {
        if (patchEl(target.id, { src } as Partial<El>)) {
          expectStudioRasterImagePresentation({ elementId: target.id, src });
        }
      },
      setSmudgeBusy, setError,
      applyFailedMessage: t("studio.hostStatus.smudgeApplyFailed", "문지르기를 적용하지 못했어요."),
    });
  }

  async function applyDodgeBurnStroke(elId: string, points: readonly SelPoint[]) {
    await runStudioDodgeBurnStroke({
      elId, points, dodgeBurnBusy, dodgeBurnAbortRef, activeElementsRef, activeSurfaceReviewLocked,
      groups, dodgeBurnRadius, dodgeBurnHardness, dodgeBurnExposure, dodgeBurnMode,
      dodgeBurnRange, dodgeBurnSponge, captureStudioMutationTicket, canApplyStudioMutation,
      isLatestLayerContentMutationLocked,
      loadSourceImage: ({ loadStudioRetouchSourceImage }, src, signal) => loadStudioRetouchSourceImage(src, signal),
      createCanvas: createStudioPixelEditCanvas,
      commitUpdatedSrc: (target, src) => {
        if (patchEl(target.id, { src } as Partial<El>)) {
          expectStudioRasterImagePresentation({ elementId: target.id, src });
        }
      },
      setDodgeBurnBusy, setError,
      canvasCreateFailedMessage: t("studio.hostStatus.canvasCreateFailed", "캔버스를 만들 수 없어요."),
      applyFailedMessage: t("studio.hostStatus.dodgeBurnApplyFailed", "닷지/번을 적용하지 못했어요."),
    });
  }

  // ── 퀵 마스크 세션 — 픽셀 선택 ↔ 편집 가능한 알파 래스터 전환(PS Q 모드). ──
  /** 틴트 캔버스 재생성 — 스트로크 커밋/반전/틴트 설정 변경 시에만(새 참조 교체가 곧 리렌더 신호). */
  function refreshQuickMaskTint(color = quickMaskTintColor, opacity = quickMaskTintOpacity) {
    runStudioRefreshQuickMaskTint({ session: quickMaskSessionRef.current, color, opacity, setTintCanvas: setQuickMaskTintCanvas });
  }
  function enterQuickMask() {
    runStudioEnterQuickMask({
      selected, selectedImageMutationLocked, currentSelection: pixelSelRef.current, quickMaskSessionRef,
      disarmAllPixelTools, setQuickMaskActive, refreshQuickMaskTint, announceDrawingShortcut,
    });
  }
  function exitQuickMask() {
    runStudioExitQuickMask({
      quickMaskSessionRef, quickMaskDragRef, clearQuickMaskDragPreview, setQuickMaskTintCanvas, setQuickMaskActive,
    });
  }
  /** "선택 영역으로 완료" — 마스크→네이티브 선택 치환(소프트 엣지는 페더로 보존) 후 종료. */
  function commitQuickMask() {
    runStudioCommitQuickMask({ quickMaskSessionRef, commitPixelSelectionState, exitQuickMask });
  }
  function invertQuickMask() {
    runStudioInvertQuickMask({ quickMaskSessionRef, refreshQuickMaskTint });
  }

  // 혼색 브러시 스트로크 적용 — 닷지/번과 동일한 오프스크린 캔버스 골격(스트로크 1회 = undo 1스텝).
  async function applyWetMixStroke(elId: string, points: readonly SelPoint[]) {
    await runStudioWetMixStroke({
      elId, points, wetMixBusy, wetMixAbortRef, activeElementsRef, activeSurfaceReviewLocked, groups,
      wetMixRadius, wetMixHardness, wetMixStrength, wetMixWetness, wetMixPickup, color,
      captureStudioMutationTicket, canApplyStudioMutation, isLatestLayerContentMutationLocked,
      loadSourceImage: ({ loadStudioRetouchSourceImage }, src, signal) => loadStudioRetouchSourceImage(src, signal),
      createCanvas: createStudioPixelEditCanvas,
      commitUpdatedSrc: (target, src) => {
        if (patchEl(target.id, { src } as Partial<El>)) {
          expectStudioRasterImagePresentation({ elementId: target.id, src });
        }
      },
      setWetMixBusy, setError,
      canvasCreateFailedMessage: t("studio.hostStatus.canvasCreateFailed", "캔버스를 만들 수 없어요."),
      applyFailedMessage: t("studio.hostStatus.wetMixApplyFailed", "혼색 브러시를 적용하지 못했어요."),
    });
  }

  applyQueuedRasterRetouchReplayRef.current = ({
    liquifyMode: replayLiquifyMode,
    points,
    targetId,
    tool: replayTool,
  }) => {
    const bakePoints = thinStudioRasterRetouchPointsForApply(points);
    if (replayTool === "smudge") void applySmudgeStroke(targetId, bakePoints);
    else if (replayTool === "dodge-burn") void applyDodgeBurnStroke(targetId, bakePoints);
    else if (replayTool === "wet-mix") void applyWetMixStroke(targetId, bakePoints);
    else void applyLiquifyStroke(targetId, points, replayLiquifyMode);
  };

  // ── 레이어 마스크 브러시 스트로크 굽기 — 스트로크 종료마다 자동 실행(붓처럼 즉시 반영).
  // heal-clone과 동일하게 target은 elementById에서 다시 읽는다(await 사이 selected가 바뀌어도
  // 정확한 요소에 적용된다). 기존 el.src는 절대 patchEl하지 않는다 — maskSrc만 바뀐다(비파괴).
  async function bakeLayerMaskPaintStroke(session: { elId: string; frame: SelectionFrame; points: SelPoint[] }) {
    const target = elementById.get(session.elId);
    if (
      !target ||
      target.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(target, groups)
    ) return;
    const mutationTicket = captureStudioMutationTicket();
    setLayerMaskBusy(true);
    try {
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const scale = target.width > 0 ? w / target.width : 1;
      const flipX = target.flipped ?? false;
      const flipY = target.flippedY ?? false;
      const pixelPoints = session.points.map((p) => {
        const unflipped = flipNormalizedPoint(p, flipX, flipY);
        return { x: unflipped.x * w, y: unflipped.y * h };
      });
      const radiusPx = Math.max(1, layerMaskRadius * scale);
      const existingMask = target.maskSrc ? await loadStudioPixelEditImage(target.maskSrc) : null;
      const out = bakeLayerMaskStroke(
        existingMask,
        w,
        h,
        { points: pixelPoints, radiusPx, hardness: layerMaskHardness, strength: layerMaskStrength, mode: layerMaskPaintMode },
        createStudioPixelEditCanvas
      );
      if (!out) throw new Error(t("studio.hostStatus.maskResultCreateFailed", "마스크 결과를 만들지 못했어요."));
      await yieldStudioPixelEditMainThread();
      const maskSrc = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      patchEl(target.id, { maskSrc, maskEnabled: true } as Partial<El>);
      setError(null);
    } catch (err) {
      console.error("Failed to bake layer mask stroke:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.maskApplyFailed", "마스크 적용에 실패했어요."));
    } finally {
      setLayerMaskBusy(false);
    }
  }
  // ── 레이어 마스크 즉시 실행(굽기) 액션 4개 — 전부 patchEl 1회로 히스토리 1건. ──
  function addLayerMask(fill: LayerMaskPaintMode) {
    if (
      selected?.type !== "image" ||
      !canLayerMask(selected) ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    const target = selected;
    const mutationTicket = captureStudioMutationTicket();
    void (async () => {
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const out = createLayerMaskCanvas(w, h, fill, createStudioPixelEditCanvas);
      if (!out) return;
      await yieldStudioPixelEditMainThread();
      const maskSrc = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      patchEl(target.id, { maskSrc, maskEnabled: true } as Partial<El>);
    })();
  }
  /**
   * 픽셀 선택 → 레이어 마스크(2026-07-24, CSP "선택 범위에서 마스크 만들기").
   * 선택 마스크와 레이어 마스크는 알파 규약이 같다(불투명 = 보임)라서 rasterizeSelectionMask 의
   * 결과를 그대로 maskSrc 로 쓸 수 있다 — 페더의 부분 알파도 그대로 부드러운 마스크 경계가 된다.
   * outside=true 면 선택 "바깥"만 남긴다(선택 밖 마스크).
   */
  function createLayerMaskFromSelection(outside: boolean) {
    runStudioCreateLayerMaskFromSelection({
      outside, selected, activeSurfaceReviewLocked, groups, pixelSel,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      isLatestLayerContentMutationLocked, patchEl, setError, translate: t,
    });
  }
  function deleteLayerMask() {
    if (
      selected?.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    patchEl(selected.id, { maskSrc: undefined, maskEnabled: undefined } as Partial<El>);
  }
  function toggleLayerMaskEnabled() {
    if (
      selected?.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    patchEl(selected.id, { maskEnabled: selected.maskEnabled === false } as Partial<El>);
  }
  function invertLayerMask() {
    runStudioInvertImageMask({
      kind: "layer", selected, activeSurfaceReviewLocked, groups,
      captureStudioMutationTicket, canApplyStudioMutation, isLatestLayerContentMutationLocked,
      loadSourceImage: (src) => loadStudioPixelEditImage(src),
      loadMaskImage: (src) => loadStudioPixelEditImage(src),
      createCanvas: createStudioPixelEditCanvas,
      patchEl,
    });
  }

  // ── 필터 마스크 브러시 스트로크 굽기 — bakeLayerMaskPaintStroke의 정확한 쌍둥이. 마스크
  // 인코딩이 동일하므로 studio-layer-mask의 bake 파이프라인을 그대로 재사용하고, el.filterMaskSrc만
  // 커밋한다(el.src·필터 파라미터는 절대 건드리지 않는다 — 비파괴). 이 마스크는 필터 체인의
  // "적용 범위"만 자른다(가시성은 레이어 마스크 담당).
  async function bakeFilterMaskPaintStroke(session: { elId: string; frame: SelectionFrame; points: SelPoint[] }) {
    const target = elementById.get(session.elId);
    if (
      !target ||
      target.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(target, groups)
    ) return;
    const mutationTicket = captureStudioMutationTicket();
    setFilterMaskBusy(true);
    try {
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const scale = target.width > 0 ? w / target.width : 1;
      const flipX = target.flipped ?? false;
      const flipY = target.flippedY ?? false;
      const pixelPoints = session.points.map((p) => {
        const unflipped = flipNormalizedPoint(p, flipX, flipY);
        return { x: unflipped.x * w, y: unflipped.y * h };
      });
      const radiusPx = Math.max(1, filterMaskRadius * scale);
      const existingMask = target.filterMaskSrc ? await loadStudioPixelEditImage(target.filterMaskSrc) : null;
      const out = bakeLayerMaskStroke(
        existingMask,
        w,
        h,
        { points: pixelPoints, radiusPx, hardness: filterMaskHardness, strength: filterMaskStrength, mode: filterMaskPaintMode },
        createStudioPixelEditCanvas
      );
      if (!out) throw new Error(t("studio.hostStatus.filterMaskResultCreateFailed", "필터 마스크 결과를 만들지 못했어요."));
      await yieldStudioPixelEditMainThread();
      const filterMaskSrc = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      patchEl(target.id, { filterMaskSrc, filterMaskEnabled: true } as Partial<El>);
      setError(null);
    } catch (err) {
      console.error("Failed to bake filter mask stroke:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.filterMaskApplyFailed", "필터 마스크 적용에 실패했어요."));
    } finally {
      setFilterMaskBusy(false);
    }
  }
  // ── 필터 마스크 즉시 실행(굽기) 액션 4개 — 전부 patchEl 1회로 히스토리 1건(addLayerMask 계열 미러). ──
  function addFilterMask(fill: FilterMaskPaintMode) {
    if (
      selected?.type !== "image" ||
      !canFilterMask(selected) ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    const target = selected;
    const mutationTicket = captureStudioMutationTicket();
    void (async () => {
      const img = await loadStudioPixelEditImage(target.src);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const out = createLayerMaskCanvas(w, h, fill, createStudioPixelEditCanvas);
      if (!out) return;
      await yieldStudioPixelEditMainThread();
      const filterMaskSrc = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      patchEl(target.id, { filterMaskSrc, filterMaskEnabled: true } as Partial<El>);
    })();
  }
  function deleteFilterMask() {
    if (
      selected?.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    patchEl(selected.id, { filterMaskSrc: undefined, filterMaskEnabled: undefined } as Partial<El>);
  }
  function toggleFilterMaskEnabled() {
    if (
      selected?.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(selected, groups)
    ) return;
    patchEl(selected.id, { filterMaskEnabled: selected.filterMaskEnabled === false } as Partial<El>);
  }
  function invertFilterMask() {
    runStudioInvertImageMask({
      kind: "filter", selected, activeSurfaceReviewLocked, groups,
      captureStudioMutationTicket, canApplyStudioMutation, isLatestLayerContentMutationLocked,
      loadSourceImage: (src) => loadStudioPixelEditImage(src),
      loadMaskImage: (src) => loadStudioPixelEditImage(src),
      createCanvas: createStudioPixelEditCanvas,
      patchEl,
    });
  }

  // ── 복구 브러시/도장 스트로크 굽기 — 스트로크 종료마다 자동 실행(별도 "적용" 버튼 없음, 붓처럼
  // 즉시 반영). 원본 자연 해상도로 dab 목록을 계산해 굽고, 비동기 PNG 인코딩 결과로 교체(patchEl)해
  // 히스토리 1건(⌘Z 1회)으로 남긴다. target은 elementById에서 다시 읽는다(session.elId 기준) —
  // await 사이 selected가 바뀌어도 정확한 요소에 적용된다.
  async function bakeHealCloneDragStroke(session: {
    elId: string;
    frame: SelectionFrame;
    offset: SelPoint;
    radiusNorm: number;
    points: SelPoint[];
  }) {
    const target = elementById.get(session.elId);
    if (
      !target ||
      target.type !== "image" ||
      activeSurfaceReviewLocked ||
      isEffectivelyLocked(target, groups)
    ) return;
    const mutationTicket = captureStudioMutationTicket();
    const mode = healCloneTool ?? "clone";
    const radius = healCloneRadius;
    const hardness = healCloneHardness;
    const opacity = healCloneOpacity;
    healCloneAbortRef.current?.abort();
    const controller = new AbortController();
    healCloneAbortRef.current = controller;
    setHealCloneBusy(true);
    try {
      const {
        bakeHealCloneStrokeToCanvas, encodeStudioRetouchCanvasPng, loadStudioRetouchSourceImage, studioRetouchSourceDimensions,
      } = await loadStudioPixelEditBrushRuntime();
      const img = await loadStudioRetouchSourceImage(target.src, controller.signal);
      const { width: w, height: h } = studioRetouchSourceDimensions(img);
      const dabs = planHealCloneDabs(session.points, session.offset, w, h, {
        flipX: target.flipped,
        flipY: target.flippedY,
      });
      if (dabs.length === 0) return;
      const radiusPxDevice = radius * (target.width > 0 ? w / target.width : 1);
      const out = await bakeHealCloneStrokeToCanvas(
        img,
        w,
        h,
        dabs,
        { radiusPx: radiusPxDevice, hardness, opacity },
        mode,
        createStudioPixelEditCanvas,
        { signal: controller.signal },
      );
      // A stroke whose source and destination footprints are both outside the raster is a valid
      // no-op. Do not turn pointer cancellation/out-of-bounds input into an error toast or history.
      if (!out) return;
      const src = await encodeStudioRetouchCanvasPng(out as HTMLCanvasElement, {
        signal: controller.signal,
      });
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (isLatestLayerContentMutationLocked(target.id)) return;
      if (src !== target.src && patchEl(target.id, { src } as Partial<El>)) {
        expectStudioRasterImagePresentation({ elementId: target.id, src });
      }
      setError(null);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
      console.error("Failed to bake heal/clone stroke:", err);
      setError(err instanceof Error ? err.message : t("studio.hostStatus.healBrushApplyFailed", "복구 브러시 적용에 실패했어요."));
    } finally {
      if (healCloneAbortRef.current === controller) {
        healCloneAbortRef.current = null;
        setHealCloneBusy(false);
      }
    }
  }

  // ── 히스토리 브러시 소스 지정 — 작업 내역 패널에서 행의 붓 아이콘을 누르면 호출된다. ──
  // resolveHistoryBrushSource 는 순수 함수라 아무것도 기억하지 않는다 — 이 함수가 결과를 즉시
  // 상태로 저장한다(heal-clone 의 Alt+클릭 핸들러가 오프셋을 1회 계산해 두는 것과 동일한 정신).
  function designateHistoryBrushSource(index: number) {
    runStudioDesignateHistoryBrushSource({
      index, masterEditMode, activeSurfaceReviewLocked, selected, groups,
      pagesHistory, activePageId: activePage.id, setHistoryBrushSourceIndex,
      setHistoryBrushSourceSrc, setError,
      sourceMissingMessage: t("studio.hostStatus.historyBrushSourceMissing", "이 시점엔 같은 레이어가 없어 히스토리 브러시 소스로 지정할 수 없어요."),
    });
  }

  // ── 히스토리 브러시 스트로크 굽기 — 스트로크 종료마다 자동 실행(heal-clone 과 동일하게 별도
  // "적용" 버튼 없음, 붓처럼 즉시 반영). historySource(지정해 둔 과거 이미지)와 currentSource(지금
  // 이미지) 둘 다 로드해야 한다는 점이 heal-clone(같은 이미지 하나만 로드)과 다르다. ──
  async function bakeHistoryBrushDragStroke(session: {
    elId: string;
    frame: SelectionFrame;
    radiusNorm: number;
    points: SelPoint[];
  }) {
    await runStudioBakeHistoryBrushDragStroke({
      session, target: elementById.get(session.elId), activeSurfaceReviewLocked, groups,
      historyBrushSourceSrc, historyBrushRadius, historyBrushHardness, historyBrushOpacity,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      isLatestLayerContentMutationLocked, setHistoryBrushBusy, patchEl, setError, translate: t,
    });
  }

  function createAdvancedFillSelectionMask(
    target: ImageEl & El,
    width: number,
    height: number,
  ): AdvancedFillMaskLike | undefined {
    return buildStudioAdvancedFillSelectionMask({
      pixelSel, target, width, height,
      createCanvas: createStudioPixelEditCanvas,
      maskCreateFailedMessage: t("studio.hostStatus.selectionAreaMaskCreateFailed", "선택 영역 마스크를 만들지 못했어요."),
      maskReadFailedMessage: t("studio.hostStatus.selectionAreaMaskReadFailed", "선택 영역 마스크를 읽지 못했어요."),
    });
  }

  function clearAdvancedFillTapGesture() {
    runStudioClearAdvancedFillTapGesture({
      advancedFillTapGestureRef, advancedFillColorDropRef, advancedFillColorDropPreviewPendingRef,
      advancedFillColorDropPreviewToleranceRef, setAdvancedFillColorDropView,
      advancedFillTapPayloadRef, advancedFillTouchPanRef,
    });
  }

  function resetDocumentPreviews() {
    runStudioResetDocumentPreviews({
      setScrollPreviewDocumentEpoch, advancedFillRunIdRef, advancedFillAbortRef, clearAdvancedFillTapGesture,
      setAdvancedFillActive, setAdvancedFillBusy, setAdvancedFillPreview, setAdvancedFillVirtualTarget,
      advancedFillVirtualReferenceRef, setAdvancedFillStatus,
    });
  }

  function invalidateAdvancedFillWork(message: string): boolean {
    return runStudioInvalidateAdvancedFillWork({
      message, clearAdvancedFillTapGesture, advancedFillAbortRef, advancedFillBusy, advancedFillPreview,
      advancedFillRunIdRef, setAdvancedFillBusy, setAdvancedFillPreview, setAdvancedFillStatus,
    });
  }

  function currentAdvancedFillVectorInput() {
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1)),
    );
    const currentPages = currentHistory[currentHistoryIndex] ?? pages;
    const currentPage = currentPages.find((page) => page.id === currentPageIdRef.current);
    const activeFillPendingBatch = pendingStrokeCommitsRef.current;
    const fillSourcePages = activeFillPendingBatch && activeFillPendingBatch.pageId === currentPageIdRef.current
      ? resolveStudioDurableProjectPages({
          pagesHistory: pagesHistoryRef.current,
          historyIndex: currentHistoryIndex,
          fallbackPages: currentPages,
          pendingStrokeCommits: activeFillPendingBatch,
        })
      : null;
    const fillSourcePage = fillSourcePages
      ? fillSourcePages.pagesList.find((page) => page.id === currentPageIdRef.current)
      : currentPage;
    const fillElements =
      fillSourcePage?.elements
      ?? currentPage?.elements
      ?? activeElementsRef.current;
    return {
      pageId: currentPage?.id ?? currentPageIdRef.current,
      width: studioPageCanvasWidth(fillSourcePage ?? currentPage ?? activePage),
      height: fillSourcePage?.canvasH ?? currentPage?.canvasH ?? canvasH,
      elements: fillElements,
      allowBlankPage: !fillElements.some((element) => element.type === "image"),
      groups: currentPage?.groups ?? activeGroupsRef.current,
      theme: webtoonTheme,
      name: "벡터 채색",
      budgets: currentStudioVectorReferenceBudgets(),
    };
  }

  function toggleAdvancedFill() {
    const hasPendingFillStrokes = pendingStrokeCommitsRef.current?.pageId === activePage.id;
    if (advancedFillActive) {
      const hadPendingCalculation = advancedFillBusy;
      const hasReusablePreview = advancedFillPreview !== null;
      advancedFillRunIdRef.current += 1;
      advancedFillAbortRef.current?.abort();
      advancedFillAbortRef.current = null;
      clearAdvancedFillTapGesture();
      setAdvancedFillActive(false);
      setAdvancedFillBusy(false);
      if (!hasReusablePreview) {
        setAdvancedFillVirtualTarget(null);
        advancedFillVirtualReferenceRef.current = null;
      }
      setAdvancedFillStatus(
        hadPendingCalculation
          ? hasReusablePreview
            ? "새 계산을 취소했어요. 이전 채우기 미리보기는 적용하거나 취소할 수 있어요."
            : "고급 채우기 계산을 취소했어요."
          : "고급 채우기 도구를 해제했어요.",
      );
      return;
    }
    if (advancedFillDocumentUnsupportedReason) {
      setAdvancedFillStatus(advancedFillDocumentUnsupportedReason);
      setError(advancedFillDocumentUnsupportedReason);
      return;
    }
    if (
      hasPendingFillStrokes
      && (advancedFillSettings.referenceScope !== "current" || typeof advancedFillSettings.lassoFill === "string")
      && !flushPendingStrokeCommitsRef.current()
    ) {
      const message = t("studio.hostStatus.lineArtCommitFailed", "마지막 선화를 문서에 확정하지 못했어요. 잠금·동기화 상태를 확인한 뒤 다시 시도해 주세요.");
      setAdvancedFillStatus(message);
      setError(message);
      return;
    }
    const rasterLayers = elements.filter(
      (element): element is ImageEl & El => element.type === "image",
    );
    const resolveEntry = () => resolveStudioAdvancedFillEntry({
      selectedRasterId: selected?.type === "image" ? selected.id : null,
      rasterLayers,
      getRasterUnsupportedReason: advancedFillTargetUnsupportedReason,
      vectorInput: currentAdvancedFillVectorInput(),
    });
    let entry = resolveEntry();
    if (entry.mode === "virtual-vector-fill" || entry.mode === "unavailable") {
      if (!flushPendingStrokeCommitsRef.current()) {
        const message = t("studio.hostStatus.lineArtCommitFailed", "마지막 선화를 문서에 확정하지 못했어요. 잠금·동기화 상태를 확인한 뒤 다시 시도해 주세요.");
        setAdvancedFillStatus(message);
        setError(message);
        return;
      }
      // Pending direct ink may have become the newest vector reference during the flush.
      if (!hasPendingFillStrokes) {
        entry = resolveEntry();
      }
    }
    if (entry.mode === "virtual-vector-fill" && typeof advancedFillSettings.lassoFill === "string") {
      setAdvancedFillStatus(t("studio.lassoEraser.selectRaster", "편집할 래스터 레이어를 선택하세요.")); return;
    }
    if (entry.mode === "virtual-vector-fill") {
      disarmAllPixelTools();
      setTool("select");
      setMarqueeIds([]);
      const shouldAutoSelectLatestDraw = selected?.type !== "image" && selected?.type !== "draw";
      const readyStatus = entry.target.sourceElementCount > 0
        ? t("studio.hostFillGuide.vectorReference", { count: entry.target.sourceElementCount }, "표시 중인 벡터 선화 {count}개를 참조해요. 닫힌 영역을 탭하세요. 적용 전까지 문서는 바뀌지 않아요.")
        : t("studio.hostFillGuide.emptyPage", "빈 페이지 전체를 채울 준비가 됐어요. 캔버스를 탭하면 가장 아래에 색 레이어를 만들고, 적용 전까지 문서는 바뀌지 않아요.");
      const openInspector = () => {
        if (shouldAutoSelectLatestDraw) {
          for (let i = activeElementsRef.current.length - 1; i >= 0; i -= 1) {
            const candidate = activeElementsRef.current[i];
            if (candidate.type === "draw" && !isEffectivelyHidden(candidate, groups)) {
              // selectedId changes invalidate fill work by default. Carry this virtual target
              // through that owner transition just like the existing auto-selected raster path,
              // otherwise the rail flashes active and immediately drops the first fill session.
              advancedFillAutoArmTargetRef.current = {
                targetId: candidate.id,
                status: readyStatus,
                virtualTarget: entry.target,
              };
              setSelectedId(candidate.id);
              break;
            }
          }
        }
        setAdvancedFillVirtualTarget(entry.target);
        advancedFillVirtualReferenceRef.current = null;
        setAdvancedFillActive(true);
        setAdvancedFillStatus(readyStatus);
        setMobileSheet(null);
        setError(null);
        selectInspectorRoute({ primary: "properties", image: "fill" });
      };
      if (shouldAutoSelectLatestDraw) {
        requestAnimationFrame(() => requestAnimationFrame(openInspector));
      } else {
        openInspector();
      }
      return;
    }
    if (entry.mode === "ambiguous-raster") {
      const message = `채울 수 있는 래스터가 ${entry.candidates.length}개예요. 레이어에서 하나를 선택한 뒤 채우기를 다시 누르세요.`;
      setAdvancedFillStatus(message);
      setError(message);
      return;
    }
    if (entry.mode === "unavailable") {
      const selectedReason = selected?.type === "image"
        ? entry.ineligibleRasters.find(({ raster }) => raster.id === selected.id)?.reason ?? null
        : null;
      const candidateReasons = [...new Set(
        entry.ineligibleRasters.map(({ reason }) => reason),
      )];
      const reason = selectedReason
        ?? (candidateReasons.length === 1 ? candidateReasons[0] : null)
        ?? resolveStudioVectorFillPlanFailure(entry.vectorFailure);
      // 단축키(G)로 들어온 경우 도구 행이 그대로라 "키를 먹었다"로 읽힌다. 사유 앞에 무엇이
      // 실패했는지 붙여, 키는 도착했고 채우기가 켜지지 못한 것임을 문장 자체로 알린다.
      const message = t("studio.hostStatus.fillToolEnableFailed", { reason }, "채우기 도구를 켜지 못했어요. {reason}");
      setAdvancedFillStatus(message);
      setError(message);
      announceDrawingShortcut(message);
      return;
    }
    const target = entry.target;
    const automaticallySelected = entry.mode === "auto-select-raster";
    disarmAllPixelTools();
    setAdvancedFillVirtualTarget(null);
    advancedFillVirtualReferenceRef.current = null;
    setTool("select");
    const readyStatus = typeof advancedFillSettings.lassoFill === "string"
      ? t("studio.lassoEraser.guide", "지울 영역을 둘러싸세요. 손을 떼면 적용되며 한 번에 되돌릴 수 있어요.")
      : advancedFillSettings.lassoFill ? t("studio.lassoEraser.fillGuide", "도구를 켜고 채울 영역을 둘러싸세요.")
      : automaticallySelected
      ? `‘${target.name || elementLabel(target)}’ 레이어를 선택하고 채우기를 준비했어요. 캔버스의 닫힌 영역을 탭하세요.`
      : t("studio.hostFillGuide.tapClosedArea", "캔버스의 닫힌 영역을 탭하세요. 적용 전까지는 문서가 바뀌지 않아요.");
    if (selected?.id !== target.id || marqueeIds.length > 0) {
      if (automaticallySelected) {
        advancedFillAutoArmTargetRef.current = { targetId: target.id, status: readyStatus };
      }
      setMarqueeIds([]);
      setSelectedId(target.id);
    }
    setAdvancedFillActive(true);
    setAdvancedFillStatus(readyStatus);
    selectInspectorRoute({ primary: "properties", image: "fill" });
    setMobileSheet(null);
    setError(null);
  }

  function updateAdvancedFillSettings(next: StudioAdvancedFillSettings) {
    const actionChanged = next.lassoFill !== advancedFillSettingsRef.current.lassoFill;
    advancedFillUserRevisionRef.current += 1;
    advancedFillSettingsRef.current = next;
    setAdvancedFillSettingsState(next);
    void acquireProductStudioUiPreferencesRepository()
      .then((repository) => repository.saveAdvancedFillSettings(next))
      .catch(() => setAppSettingsPersistenceState("session-only"));
    invalidateAdvancedFillWork(
      advancedFillBusy
        ? "설정이 바뀌어 진행 중인 계산과 이전 미리보기를 취소했어요. 캔버스를 다시 탭하세요."
        : "설정이 바뀌어 이전 채우기 미리보기를 취소했어요. 캔버스를 다시 탭하세요.",
    );
    if (actionChanged) setAdvancedFillStatus(null);
  }

  function cancelAdvancedFillPreview() {
    const cancelledBusy = advancedFillAbortRef.current !== null || advancedFillBusy;
    const clearDormantVectorTarget = advancedFillPreview?.virtualTarget !== undefined && !advancedFillActive;
    invalidateAdvancedFillWork(
      cancelledBusy
        ? "진행 중인 계산과 채우기 미리보기를 취소했어요."
        : "채우기 미리보기를 취소했어요.",
    );
    if (clearDormantVectorTarget) {
      setAdvancedFillVirtualTarget(null);
      advancedFillVirtualReferenceRef.current = null;
    }
  }

  function applyAdvancedFillPreview() {
    const preview = advancedFillPreview;
    if (!preview) return;
    if (preview.virtualTarget) {
      const vectorInput = currentAdvancedFillVectorInput();
      const currentPlan = planStudioAdvancedFillVectorTarget(vectorInput);
      if (
        pagesHiRef.current !== preview.historyIndex ||
        currentPageIdRef.current !== preview.virtualTarget.pageId ||
        !currentPlan.ok ||
        currentPlan.target.sourceFingerprint !== preview.virtualTarget.sourceFingerprint ||
        currentPlan.target.id !== preview.virtualTarget.id ||
        vectorInput.elements.some((element) => element.id === preview.virtualTarget?.id)
      ) {
        setAdvancedFillPreview(null);
        setAdvancedFillVirtualTarget(null);
        advancedFillVirtualReferenceRef.current = null;
        setAdvancedFillStatus("문서나 벡터 선화가 바뀌어서 오래된 채우기 미리보기를 취소했어요.");
        return;
      }
      if (advancedFillDocumentUnsupportedReason) {
        setAdvancedFillStatus(advancedFillDocumentUnsupportedReason);
        setError(advancedFillDocumentUnsupportedReason);
        return;
      }
      let materialized: El;
      try {
        materialized = {
          ...materializeStudioAdvancedFillVectorTarget(currentPlan.target, preview.resultSrc),
          noClip: true,
        };
      } catch (error) {
        const message = resolveStudioVectorReferenceErrorFromCause(error) ?? (error instanceof Error ? error.message : t("studio.hostStatus.vectorFillLayerCreateFailed", "벡터 채색 레이어를 만들지 못했어요."));
        setAdvancedFillStatus(message);
        setError(message);
        return;
      }
      const nextElements = [...vectorInput.elements];
      nextElements.splice(currentPlan.target.insertionIndex, 0, materialized);
      advancedFillApplyingRef.current = true;
      try {
        if (!commit(nextElements)) return;
      } finally {
        advancedFillApplyingRef.current = false;
      }
      setAdvancedFillPreview(null);
      setAdvancedFillVirtualTarget(null);
      advancedFillVirtualReferenceRef.current = null;
      setAdvancedFillActive(false);
      setAdvancedFillStatus("벡터 선화 아래에 채색 레이어를 추가했어요. 실행 취소 한 번으로 되돌릴 수 있어요.");
      setError(null);
      return;
    }
    const current = activeElementsRef.current.find((element) => element.id === preview.targetId);
    if (
      pagesHiRef.current !== preview.historyIndex ||
      !current ||
      current.type !== "image" ||
      current.src !== preview.originalSrc
    ) {
      setAdvancedFillPreview(null);
      setAdvancedFillStatus("문서나 대상 레이어가 바뀌어서 오래된 채우기 미리보기를 취소했어요.");
      return;
    }
    if (pageEditLocked || isEffectivelyLocked(current, groups)) {
      const message = pageEditLocked
        ? "검토 잠금을 해제한 뒤 채우기 미리보기를 적용하세요."
        : "레이어 잠금을 해제한 뒤 채우기 미리보기를 적용하세요.";
      setAdvancedFillStatus(message);
      setError(message);
      return;
    }
    advancedFillApplyingRef.current = true;
    try {
      patchEl(preview.targetId, { src: preview.resultSrc } as Partial<El>);
    } finally {
      advancedFillApplyingRef.current = false;
    }
    setAdvancedFillPreview(null);
    setAdvancedFillStatus("고급 채우기를 적용했어요. 실행 취소 한 번으로 되돌릴 수 있어요.");
    if (!advancedFillSettings.continuousFill) setAdvancedFillActive(false);
    setError(null);
  }

  const studioAdvancedFillRunHost = {
    advancedFillAbortRef, advancedFillBusy, advancedFillArmed, advancedFillRasterArmed,
    selected, advancedFillVirtualTarget, setAdvancedFillStatus,
    captureStudioMutationTicket, pagesHiRef,
    advancedFillPreview, advancedFillRunIdRef, setAdvancedFillBusy,
    currentAdvancedFillVectorInput, setAdvancedFillVirtualTarget, advancedFillVirtualReferenceRef,
    advancedFillSettings,
    advancedFillRasterLayers, color, commit, activeGroupsRef, localHiddenElementIdsRef,
    advancedFillApplyingRef, activeSurfaceReviewLockedRef, pendingStrokeCommitsRef, t,
    createAdvancedFillSelectionMask,
    canApplyStudioMutation,
    activeElementsRef,
    setError,
    setAdvancedFillPreview,
    setAdvancedFillActive,
  };
  const runAdvancedFillAt = bindStudioAdvancedFillRun(studioAdvancedFillRunHost);
  const runAdvancedFillLassoPath = bindStudioLassoFillRun(studioAdvancedFillRunHost);

  // ColorDrop 커밋 — 드래그로 확정된 허용 오차를 새 설정으로 기억(영속 저장 포함)하고
  // 그 값으로 즉시 실행한다. updateAdvancedFillSettings와 달리 진행 중 계산을 무효화하지
  // 않는다: 지금 실행할 채우기 자체가 그 계산이기 때문이다. 실행 가방은 바인딩 시점에
  // 값을 고정하므로, 이번 렌더의 가방에 새 설정만 덮어 다시 바인딩한다.
  function runAdvancedFillColorDropCommit(
    payload: { position: { x: number; y: number }; frame: SelectionFrame },
    tolerance: number,
  ) {
    return runStudioAdvancedFillColorDropCommit({
      payload, tolerance, advancedFillColorDropPreviewBusyRef,
      advancedFillColorDropPreviewPendingRef, advancedFillColorDropPreviewToleranceRef,
      advancedFillRunIdRef, advancedFillAbortRef, setAdvancedFillBusy,
      advancedFillSettingsRef, advancedFillUserRevisionRef, setAdvancedFillSettingsState,
      setAppSettingsPersistenceState, studioAdvancedFillRunHost,
    });
  }

  function previewAdvancedFillColorDrop(
    payload: { position: { x: number; y: number }; frame: SelectionFrame },
    tolerance: number,
  ) {
    runStudioPreviewAdvancedFillColorDrop({
      payload, tolerance, advancedFillColorDropPreviewToleranceRef,
      advancedFillColorDropPreviewBusyRef, advancedFillColorDropPreviewPendingRef,
      studioAdvancedFillRunHost, advancedFillSettingsRef, advancedFillColorDropRef,
      retryPreview: previewAdvancedFillColorDrop,
    });
  }

  function cancelAdvancedFillColorDropPreview() {
    runStudioCancelAdvancedFillColorDropPreview({
      advancedFillColorDropPreviewPendingRef, advancedFillColorDropPreviewBusyRef,
      advancedFillColorDropPreviewToleranceRef, advancedFillRunIdRef,
      advancedFillAbortRef, setAdvancedFillBusy, setAdvancedFillPreview, setAdvancedFillStatus,
    });
  }

  // ── 이미지 크롭 적용 — 원본 자연 해상도로 잘라 data URL 교체(파괴적, 히스토리 1건) ──
  // 크롭 후에도 화면상 위치가 유지되도록 src 와 요소 프레임(x/y/width/height)을 한 번의
  // patchEl 로 함께 갱신한다(⌘Z 1회로 원복). 반전(flipX/flipY)·회전 보정은 planCropApply 가 담당.
  async function applyCropToSelectedImage() {
    await runStudioApplyCropToSelectedImage({
      cropBusy, cropRect, selected, activeSurfaceReviewLocked, groups,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      isLatestLayerContentMutationLocked, setCropBusy, setCropRect, patchEl, setError, translate: t,
    });
  }
  async function applyPuppetWarpToSelectedImage() {
    await runStudioApplyPuppetWarpToSelectedImage({
      puppetWarpBusy, puppetWarpPins, selected, elements, marqueeIds, activeSurfaceReviewLocked, groups,
      captureMutationTicket: captureStudioMutationTicket, canApplyMutation: canApplyStudioMutation,
      isLatestLayerContentMutationLocked, setPuppetWarpBusy, setPuppetWarpActive, setPuppetWarpPins,
      patchEl, commit, setError, translate: t,
    });
  }

  const canvasEyedropper = useStudioCanvasEyedropper({
    readScope: () => ({ page: (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find(page => page.id === currentPageIdRef.current),
      master, selectedId: selectedIdRef.current, hiddenIds: localHiddenElementIdsRef.current,
      generation: studioRevisionProjectGenerationRef.current, scopeKey: mutationScopeKey, sourceWorkId: workId, masterEditMode, frameTheme: webtoonTheme,
      blocked: canvasInteractionBlocked || isExporting || timelapseCapturing, tool: tool + "." + drawMode, primaryColor: color, secondaryColor, inspectorTarget: inspectorColorSampleApplyRef.current }),
    active: eyedropperActive, setActive: setEyedropperActive, applyPrimary: applyStudioDrawingColor, applySecondary: setSecondaryColor,
    rememberColor, revokeRasterHandoff: () => revokeStudioRasterHandoffRef.current(),
  });
  // QuickShape — 손그림 스트로크가 잠시 멈추면(1단계) 완벽한 도형으로 자동 인식하고, 계속 멈춰
  // 있으면(2단계) 정비율(정사각형/정원 등)로 고정한다. setInterval 콜백은 스트로크 시작 시점의
  // tool/drawMode 클로저를 그대로 쓴다(짧은 제스처 도중 도구 전환은 드물어 v1에서는 감내).
  function startQuickShapeTracking(pos: { x: number; y: number }) {
    quickShapeConvertedRef.current = false;
    quickShapeLockedRef.current = false;
    quickShapeBrushEffectSourceRef.current = null;
    quickShapeStillAnchorRef.current = pos;
    quickShapeLivePointerOffsetRef.current = { x: 0, y: 0 };
    quickShapeSourcePointsRef.current = [pos.x, pos.y];
    quickShapeStableSourceLengthRef.current = 2;
    // onStageDown(포인터 이벤트 핸들러)에서만 호출되며 아래 타이머도 렌더가 끝난 뒤 시작한다.
    quickShapeStillElapsedRef.current = 0;
    if (quickShapeTimerRef.current !== null) globalThis.clearInterval(quickShapeTimerRef.current);
    quickShapeTimerRef.current = globalThis.setInterval(runQuickShapeTick, 80);
  }
  function stopQuickShapeTracking() {
    if (quickShapeTimerRef.current !== null) {
      globalThis.clearInterval(quickShapeTimerRef.current);
      quickShapeTimerRef.current = null;
    }
    quickShapeStillAnchorRef.current = null;
    quickShapeLivePointerOffsetRef.current = { x: 0, y: 0 };
    quickShapeSourcePointsRef.current = [];
    quickShapeStableSourceLengthRef.current = 0;
    quickShapeStillElapsedRef.current = 0;
    quickShapeConvertedRef.current = false;
    quickShapeLockedRef.current = false;
    quickShapeBrushEffectSourceRef.current = null;
  }
  /** Snapshot hold/lock state before clearing the timer — release promotion must see the same values. */
  function snapshotQuickShapeTracking() {
    return {
      anchor: quickShapeStillAnchorRef.current,
      sourcePoints: quickShapeSourcePointsRef.current.slice(),
      stableSourceLength: quickShapeStableSourceLengthRef.current,
      elapsed: quickShapeStillElapsedRef.current,
      locked: quickShapeLockedRef.current,
      converted: quickShapeConvertedRef.current,
      brushEffectMode: "selected-brush" as const,
      brushEffectSource: quickShapeBrushEffectSourceRef.current,
    };
  }
  function fixedRateStrokePump(): FixedRateStrokeFramePump {
    return acquireStudioFixedRateStrokePump({
      pumpRef: drawingFixedRatePumpRef, frameCallbackRef: drawingFixedRatePumpFrameRef,
      onErrorFallback: () => {
        drawingImmediateCausalInputRef.current = true; drawingThinLineInkInputRef.current = null;
        drawingFixedRateFilterRef.current = null; drawingStabilizerRef.current = null;
        drawingPrecisionStabilizerBridgeRef.current?.reset(); drawingPrecisionStabilizerBridgeRef.current = null;
        drawingFixedRatePumpClockRef.current = null; drawingFixedRateSampleClockRef.current = null;
      },
    });
  }

  function stopFixedRateStrokePump() {
    drawingFixedRatePumpRef.current?.stop();
    drawingFixedRatePumpClockRef.current = null;
  }

  function startFixedRateStrokePump(pointerEvent: PointerEvent, pointerDownFrameTimeStamp: number) {
    runStudioStartFixedRateStrokePump({
      pointerEvent, pointerDownFrameTimeStamp, stopFixedRateStrokePump,
      drawingFixedRateFilterRef, drawingFixedRateSampleClockRef,
      drawingFixedRatePumpClockRef, drawingLastAuthoritativePointerRef,
      startPump: () => fixedRateStrokePump().start(),
    });
  }

  function releaseDrawingPointerSession() {
    setStudioStrokeFocusActivity("canvas-stroke", false);
    stopFixedRateStrokePump();
    hideStrokeGuide();
    stagePointerFrameMapperCacheRef.current?.invalidate();
    requireStudioDrawingPointerTransport(drawingPointerTransportRef).release();
    drawingCrdtStrokeActiveRef.current = false;
    drawingPredictionPreviewRef.current = false;
    drawingStabilizerRef.current = null;
    drawingPrecisionStabilizerBridgeRef.current?.reset();
    drawingPrecisionStabilizerBridgeRef.current = null;
    drawingFixedRateFilterRef.current = null;
    drawingImmediateCausalInputRef.current = false;
    drawingThinLineInkInputRef.current = null;
    drawingImmediateBatchMutationRef.current = false;
    drawingFixedRateSampleClockRef.current = null;
    drawingLastAuthoritativePointerRef.current = null;
    drawingInkTimeOriginRef.current = null;
    drawingVelocityRef.current = null;
    drawingVelocityPressureRef.current = null;
    drawingInputSettingsRef.current = null;
  }
  function discardDrawingPointerSession() {
    const discardedId = drawingRef.current?.id;
    if (discardedId && pendingStrokeAdmissionRef.current?.has(discardedId)) {
      if (drawingRef.current) pendingStrokeAdmissionRef.current.update(drawingRef.current);
      pendingStrokeAdmissionRef.current.cancel(discardedId, t("studio.hostStatus.strokeRecoveryKept", "입력 준비 중 접촉이 중단되어 원본을 획 복구에 보관했어요."));
      drawingRef.current = null;
      releaseDrawingPointerSession();
      stopQuickShapeTracking();
      scheduleLiveDrawPressure(null);
      endLiveResourceEdit();
      return;
    }
    discardStudioLivingInkStroke(discardedId);
    discardStudioHokusaiLiveStroke(discardedId);
    inkMeshLivePreviewRuntimeRef.current?.cancel();
    if (discardedId) cancelLiveStrokeBackendAudit(discardedId);
    drawingCrdtPublisherRef.current.cancel(discardedId);
    drawingGesturePreviewPublisherRef.current.cancel(discardedId);
    if (discardedId) {
      try {
        studioCrdtDocumentRef.current?.deleteStroke(discardedId);
      } catch {
        // A room may close between pointercancel and cleanup; the unfinished local draft is still
        // discarded and state-vector sync will repair the durable document on reconnect.
      }
    }
    drawingRef.current = null;
    companionRuntimeRef.current?.schedulePublish();
    perspectiveRayRef.current = null;
    perspectiveGuideSnapRef.current = null;
    isometricAxisRayRef.current = null;
    advancedRulerSnapRef.current = null;
    strokeObjectSnapCacheRef.current = null;
    freehandObjectSnapLatchRef.current = EMPTY_FREEHAND_OBJECT_SNAP_LATCH;
    stopQuickShapeTracking();
    // 취소 정리는 표면을 즉시 지우므로, 커밋 대기 중 획을 먼저 동기화해 잉크 유실을 막는다.
    flushPendingStrokeCommitsRef.current();
    clearDraftPreview();
    scheduleLiveDrawPressure(null);
    releaseDrawingPointerSession();
    endLiveResourceEdit();
  }
  function hasActiveDrawingPointerSession() {
    return drawingRef.current !== null || requireStudioDrawingPointerTransport(
      drawingPointerTransportRef
    ).getSession() !== null;
  }
  function activatePrimaryCanvasTool(
    nextTool: "select" | "draw",
    nextDrawMode?: DrawMode,
    selectionWillReplaceToolSnapshot = false, source: "command" | "launch" = "command",
  ) {
    // 기본 도구 전이의 단일 정본이므로, "무엇을 마지막으로 썼는가"의 기록도 여기 한 곳이다.
    primaryToolActivatedRef.current = true;
    if (source === "command") persistStudioPrimaryTool(nextTool);
    const currentOperation = rememberedOperationForDrawMode(drawModeRef.current);
    const targetMode = nextTool === "draw"
      ? nextDrawMode ?? drawModeRef.current
      : null;
    const targetOperation = targetMode === null
      ? null
      : rememberedOperationForDrawMode(targetMode);
    if (currentOperation && currentOperation !== targetOperation) {
      toolOperationMemoryTouchedRef.current = true;
      toolOperationMemoryRef.current = rememberStudioToolOperationSnapshot(
        toolOperationMemoryRef.current,
        currentOperation,
        currentBrushSnapshot,
      );
      lastQueuedToolOperationMemoryRef.current = toolOperationMemoryRef.current;
      queueToolOperationMemorySaveRef.current(
        toolOperationMemoryRef.current,
      );
    }
    if (
      targetOperation
      && targetOperation !== currentOperation
      && !selectionWillReplaceToolSnapshot
    ) {
      applyToolOperationSnapshot(toolOperationMemoryRef.current[targetOperation]);
    }
    const next = nextTool === "draw"
      ? { tool: "draw" as const, drawMode: targetMode ?? drawModeRef.current }
      : { tool: "select" as const };
    const toolChanged = tool !== next.tool || (next.tool === "draw" && drawModeRef.current !== next.drawMode);
    if (source === "command" && toolChanged) {
      cancelPendingMobileSheet();
      triggerStudioUiMicroFoleyIfLoaded("tool-switch");
    }
    return executeStudioPrimaryCanvasToolTransition(
      {
        current: tool === "draw"
          ? { tool: "draw", drawMode: drawModeRef.current }
          : { tool },
        next,
        activeStroke: hasActiveDrawingPointerSession(),
      },
      {
        cancelActiveStroke: discardDrawingPointerSession,
        disarm: disarmAllPixelTools,
        setTool,
        setDrawMode,
      }
    );
  }
  activatePrimaryCanvasToolRef.current = activatePrimaryCanvasTool;
  /** CSP/PPT: surface properties after a draw tool pick (rail, shortcuts, companion). */
  function activateDrawToolWithProperties(nextDrawMode?: DrawMode) {
    if (showQuickStart) yieldQuickStart();
    activatePrimaryCanvasTool("draw", nextDrawMode);
    openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
  }
  function readActiveStrokeLifecycleRecovery() {
    const activeStroke = drawingRef.current;
    const activePageId = currentPageIdRef.current;
    const pointerSession = requireStudioDrawingPointerTransport(
      drawingPointerTransportRef
    ).getSession();
    const lastPointerType = drawingLastAuthoritativePointerRef.current?.pointerType;
    const pointerTypeCandidate = pointerSession?.pointerType ?? lastPointerType;
    const pointerType: StudioActiveStrokePointerType =
      pointerTypeCandidate === "pen"
      || pointerTypeCandidate === "mouse"
      || pointerTypeCandidate === "touch"
        ? pointerTypeCandidate
        : "unknown";
    const recoveringMaster = masterEditModeRef.current;
    const currentHistory = pagesHistoryRef.current;
    const currentIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
    );
    const currentPages = currentHistory[currentIndex] ?? pages;
    const stablePage = currentPages.find((page) => page.id === activePageId);
    const existing = pendingStrokeCommitsRef.current;
    const recovery = planStudioActiveStrokeUnmountRecovery({
      activeStroke,
      activePageId,
      pointerType,
      stableElementIds: new Set(
        (recoveringMaster ? master.elements : stablePage?.elements ?? []).map(
          (element) => element.id
        )
      ),
      pending: !recoveringMaster && existing
        ? { pageId: existing.pageId, strokes: existing.strokes }
        : null,
    });
    return { existing, recoveringMaster, recovery };
  }
  recoverActiveStrokeOnUnmountRef.current = () => {
    const { existing, recoveringMaster, recovery } = readActiveStrokeLifecycleRecovery();
    if (recovery.action !== "recover") return;

    if (recoveringMaster) {
      // Master edits live outside page history and scene CRDT. Preserve that exact scope in the
      // lifecycle snapshot instead of borrowing the active page's pending-stroke projection.
      lifecycleMasterStrokeRecoveryRef.current = recovery.pending.strokes.at(-1) ?? null;
      return;
    }

    // This is a local lifecycle-recovery projection, not a second scene/CRDT commit. The cleanup
    // below still cancels/deletes the unfinished streaming record; restoring the autosave later
    // performs one normal absent -> present transition with the original stable stroke id.
    if (existing?.timer) globalThis.clearTimeout(existing.timer);
    pendingStrokeCommitsRef.current = {
      pageId: recovery.pending.pageId,
      strokes: recovery.pending.strokes,
      timer: null,
      retryCount: existing?.retryCount ?? 0,
    };
  };
  // The mount-only effect above must not capture an old render's room/document. Keep its cleanup
  // entry current so a route/work-key remount deletes an in-progress CRDT draft before releasing
  // pointer capture and the collaboration lease. This path intentionally avoids React state work.
  drawingUnmountCleanupRef.current = () => {
    runStudioDrawingUnmountCleanup({
      drawingRef, discardStudioLivingInkStroke, discardStudioHokusaiLiveStroke,
      inkMeshLivePreviewRuntimeRef, cancelAllLiveStrokeBackendAudits,
      drawingCrdtPublisherRef, drawingGesturePreviewPublisherRef, studioCrdtDocumentRef,
      perspectiveRayRef, perspectiveGuideSnapRef, isometricAxisRayRef, advancedRulerSnapRef,
      stopQuickShapeTracking, releaseDrawingPointerSession, pendingDraftRef,
      liveDraftPendingRef, liveDraftVisualRef, liveDraftRafRef, cancelGpuPinnedRequestWatchdog,
      gpuLingerRafRef, resetLiveDraftDirectFlags, gpuLiveInkPinnedRef,
      gpuLiveSourceJournalRef, gpuLiveSourceJournalFirstStrokeIndexRef,
      gpuLiveOperationOrderKeyRef, gpuLiveAcceptedRequestIdRef,
      gpuFinalReceiptStrokeRef, gpuFinalReceiptRequestIdRef,
      gpuFinalReceiptRequestIdsRef, gpuFinalCrdtPublishedRequestIdsRef,
      liveInkOverlayRendererRef, liveStampOverlayRendererRef,
      liveDynamicBrushOverlayRendererRef, liveRetainedMediaOverlayRendererRef,
      liveWetInkOverlayRendererRef, endPredictedInkTail, liveDrawPressureRafRef,
      liveDrawPressureRef, liveDrawPressureStoreRef, endLiveResourceEdit,
    });
  };
  function noteQuickShapePointerMoved(pos: { x: number; y: number }) {
    advanceStudioQuickShapePointerMove({
      pos, effScale, stillAnchorRef: quickShapeStillAnchorRef, convertedRef: quickShapeConvertedRef,
      sourcePointsRef: quickShapeSourcePointsRef, stableSourceLengthRef: quickShapeStableSourceLengthRef,
      stillElapsedRef: quickShapeStillElapsedRef,
    });
  }
  // globalThis.setInterval 콜백으로만 등록된다(startQuickShapeTracking 참고).
  function runQuickShapeTick() {
    const current = drawingRef.current;
    const anchor = quickShapeStillAnchorRef.current;
    if (!current || !anchor || tool !== "draw" || drawMode !== "pen") {
      stopQuickShapeTracking();
      return;
    }
    // 실제 타이머가 발화한 간격만 누적한다. 배경 탭에서 타이머가 오래 멈춘 뒤 복귀했을 때
    // 한 번에 정비율 고정으로 점프하지 않고, 렌더 중 impure clock 호출도 만들지 않는다.
    quickShapeStillElapsedRef.current += 80;
    const elapsed = quickShapeStillElapsedRef.current;

    if (!quickShapeConvertedRef.current) {
      if ((current.kind ?? "freehand") !== "freehand") return; // 방어적
      const sourcePoints = quickShapeSourcePointsRef.current;
      const recognitionPoints = trimQuickShapeDwellTail(
        sourcePoints,
        quickShapeStableSourceLengthRef.current,
      );
      const match = classifyQuickShape(
        recognitionPoints.length >= 8 ? recognitionPoints : current.points,
        elapsed,
      );
      if (!match) return;
      // Product QuickShape requests the selected brush explicitly. If that exact effect cannot
      // promote the stroke, retain the authoritative freehand preview instead of showing a plain
      // geometric substitute that would later need to be undone at pointer-up.
      if (resolveStudioSmartShapeBrushEffectAvailability(current).status === "unavailable") return;
      const liveAnchor = anchorQuickShapePointsForLiveDrag(match.kind, match.points, anchor);
      let anchored = liveAnchor.points;
      quickShapeLivePointerOffsetRef.current = liveAnchor.pointerOffset;
      // This path runs once per recognized gesture, outside the pointer-move hot loop. Clone now:
      // `next` intentionally drops these channels and later source arrays may be batch-owned.
      quickShapeBrushEffectSourceRef.current = structuredClone(current);
      let next: DrawEl = {
        ...current,
        kind: match.kind,
        brush: undefined,
        brushCatalogId: undefined,
        brushCatalogName: undefined,
        pressures: undefined,
        inkInput: undefined,
        pressureModel: undefined,
        outlineStroke: undefined,
        materialPressureModel: undefined,
        materialMinimumDiameterRatio: undefined,
        sampleSpacing: undefined,
        tiltXs: undefined,
        tiltYs: undefined,
        twists: undefined,
        speeds: undefined,
        tangentialPressures: undefined,
        altitudeAngles: undefined,
        azimuthAngles: undefined,
        contactWidths: undefined,
        contactHeights: undefined,
        sampleTimeOffsets: undefined,
        brushDynamics: undefined,
        brushTip: undefined,
        stamp: undefined,
        stampPipeline: undefined,
        watercolorPipeline: undefined,
        paintModel: undefined,
        fill: undefined,
        points: anchored,
        shapeParams:
          match.polygonSides !== undefined
            ? { ...DEFAULT_SHAPE_PARAMS, polygonSides: match.polygonSides }
            : undefined,
      };
      quickShapeConvertedRef.current = true;
      if (elapsed >= QUICKSHAPE_LOCK_HOLD_MS) {
        anchored = regularizeQuickShapePoints(match.kind, anchored);
        next = { ...next, points: anchored };
        quickShapeLivePointerOffsetRef.current = {
          x: anchored[2] - anchor.x,
          y: anchored[3] - anchor.y,
        };
        quickShapeLockedRef.current = true;
      }
      drawingRef.current = next;
      // One v1 preview gesture cannot change immutable renderer kind in place. Cancel the
      // freehand preview; the final CRDT element remains authoritative for QuickShape promotion.
      drawingGesturePreviewPublisherRef.current.cancel(current.id);
      stopFixedRateStrokePump();
      drawingFixedRateFilterRef.current = null;
      scheduleDraft(next);
      return;
    }

    if (!quickShapeLockedRef.current && elapsed >= QUICKSHAPE_LOCK_HOLD_MS) {
      const kind = current.kind as QuickShapeKind;
      const locked = regularizeQuickShapePoints(kind, current.points as [number, number, number, number]);
      const next = { ...current, points: locked };
      drawingRef.current = next;
      quickShapeLivePointerOffsetRef.current = {
        x: locked[2] - anchor.x,
        y: locked[3] - anchor.y,
      };
      quickShapeLockedRef.current = true;
      scheduleDraft(next);
    }
  }

  function handleBubbleShapePointerDown(
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
    stagePointerEvent: PointerEvent,
  ): boolean {
    return runStudioBubbleShapePointerDown({
      event: e, stagePointerEvent, bubbleShapeArmed, selected, isSpacePressed, effScale,
      bubbleShapeHandles, bubbleShapeDragRef, patchEl, setBubbleShapeSelectedPointIndex,
      announceDrawingShortcut, translate: t,
    });
  }

  function handleStudioPointCommentStageDown(
    e: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
    stagePointerEvent: PointerEvent,
  ): boolean {
    // A non-modal comment draft deliberately leaves the outer viewport's wheel, pinch and
    // Space/hand-pan handlers available. The Stage itself remains mutation-fenced so an incidental
    // comparison click cannot draw, select or transform content behind the draft.
    if (pointCommentComposer) return true;
    if (!commentPinArmed) return false;
    // Figma식 자유 위치 댓글 핀: 무장 상태의 첫 캔버스 클릭이 point 앵커를 확정하고 소비된다.
    if (canvasInteractionBlocked) {
      stopStudioCommentPlacementSession();
      announceDrawingShortcut("댓글 핀을 배치할 수 없는 문서 상태예요");
      return true;
    }
    if (
      (typeof stagePointerEvent.button === "number" && stagePointerEvent.button !== 0)
      || stagePointerEvent.isPrimary === false
    ) return true;
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos && canvasH > 0) {
      const anchor = {
        type: "point" as const,
        pageId: activePage.id,
        x: Math.min(1, Math.max(0, pos.x / canvasW)),
        y: Math.min(1, Math.max(0, pos.y / canvasH)),
      };
      const clientPoint = getClientPointFromKonvaEvent(e.evt) ?? {
        x: globalThis.innerWidth / 2,
        y: globalThis.innerHeight / 2,
      };
      setPointCommentAnchor({ pageId: anchor.pageId, x: anchor.x, y: anchor.y });
      setStudioCommentPlacementPhase("composing");
      setPointCommentComposer({
        anchor,
        commentId: createStudioCommentMessageId("comment"),
        screenPoint: clientPoint,
      });
      setSelectedId(null);
      setCommentsOpen(false);
    } else {
      stopStudioCommentPlacementSession();
      announceDrawingShortcut("댓글 위치를 확인하지 못해서 배치를 끝냈어요");
    }
    return true;
  }

  function journalPendingPixelSelectionRasterGesture(input: {
    event: PointerEvent;
    position: { x: number; y: number };
    tool: SelectionToolKind | "wand" | "quick-select";
    forceCircle: boolean;
    captureFallback: Element | null;
  }): boolean {
    if (pendingPixelSelectionRasterGestureRef.current || pixelMarqueeRasterPreparationAbortRef.current === null) return false;
    const gesture = createStudioPendingPixelSelectionRasterGesture({
      ...input, runId: pixelMarqueeRasterPreparationRunIdRef.current,
      pixelCombine, currentSelection: pixelSelRef.current,
    });
    pendingPixelSelectionRasterGestureRef.current = gesture;
    try { gesture.captureTarget?.setPointerCapture(gesture.pointerId); } catch { /* pointerup fallback */ }
    announceDrawingShortcut("선택 대상을 준비하는 동안 첫 제스처를 안전하게 이어갈게요");
    return true;
  }

  function journalPendingRasterRetouchGesture(input: {
    captureFallback: Element | null;
    event: PointerEvent;
    position: { x: number; y: number };
  }): boolean {
    return runStudioJournalPendingRasterRetouchGesture({
      preparation: studioRasterRetouchPreparationRef.current, pendingGestureRef: pendingRasterRetouchGestureRef,
      captureTargetRef: pendingRasterRetouchCaptureTargetRef, liquifyMode, currentPageId: currentPageIdRef.current,
      position: input.position, event: input.event, captureFallback: input.captureFallback, announceDrawingShortcut,
    });
  }

  /** One-shot CSP erase-to-intersection. Returns true when the pointer event is consumed. */
  function applyVectorEraseToIntersectionAt(x: number, y: number): boolean {
    return runStudioVectorEraseToIntersectionAt({
      x, y, elements, groups, allocateId: uid, commit, setError, announceDrawingShortcut,
    });
  }

    const finishQueuedStudioDrawingPointerRef: {
  current: ReturnType<typeof bindStudioCuttoonStagePointers>["finishDrawingPointer"] | undefined;
} = { current: undefined };

type StudioFinishQueuedDrawingPointer = NonNullable<ReturnType<typeof bindStudioCuttoonStagePointers>["finishDrawingPointer"]>;

const beginStudioDrawLiveSurfaces = bindStudioDrawLiveSurfaces({
      STUDIO_POINTER_PREDICTION_ENABLED, STUDIO_VISIBLE_LIVE_INK_PREFERENCE, STUDIO_VISIBLE_LIVE_INK_SELECTION_ENABLED, activePage,
      announceDrawingShortcut, appendStudioLivingInkAuthoritativeSuffix, applyLiveStrokeBackendPresentationEffects, armTransientPenInkSurfaces,
      beginGpuLiveSourceJournal, beginGpuPinnedReceiptEpoch, beginLiveResourceEdit, beginLiveStrokeBackendAudit, buildGpuLiveStrokePlan,
      canUseStudioPointerPredictionForSession, cancelGpuPinnedRequestWatchdog, cancelLiveStrokeBackendAudit, checkpointPendingStroke,
      collaborationAccessRef, commitPendingStrokeBatchForAdmission, currentPageId, currentPageIdRef, decideStudioLiveInkBackend,
      beginStudioHokusaiLiveStroke, beginStudioLivingInkStroke, discardStudioHokusaiLiveStroke, discardStudioLivingInkStroke, draftPreviewStoreRef,
      drawingGesturePreviewPublisherRef, drawingInputSettingsRef, drawingPointerTransportRef, drawingRef, effScale, endLiveResourceEdit,
      finishQueuedStudioDrawingPointer: (...args: Parameters<StudioFinishQueuedDrawingPointer>) => finishQueuedStudioDrawingPointerRef.current?.(...args),
      flushDirectLiveDraft, flushDirectLiveDraftNow, flushPendingStrokeCommitsRef, gpuLingerRafRef, gpuLiveAcceptedRequestIdRef, gpuLiveInkPinnedRef,
      gpuLiveInkSessionDemotedRef, gpuLiveOperationOrderKeyRef, gpuLiveSourceJournalFirstStrokeIndexRef, gpuLiveSourceJournalRef,
      gpuLiveStrokePlannerRef, hokusaiLiveFinalizingRef, hokusaiLiveProviderRef, inkMeshLivePreviewRuntimeRef, isDirectLiveDraftEl,
      isStudioPixelPencilRenderMode, liveBrushPressureSamplesFor, liveDraftDirectRef, liveDraftLayerRef, liveDraftPendingRef, liveDraftRafRef,
      liveDraftVisualRef, liveDynamicBrushDraftDirectRef, liveDynamicBrushOverlayRendererRef, liveInkOverlayClearGenRef, liveInkOverlayRendererRef,
      liveInkStyleFor, liveRetainedMediaDraftDirectRef, liveRetainedMediaOverlayRendererRef, liveStampDraftDirectRef, liveStampOverlayRendererRef,
      liveWetInkDraftDirectRef, liveWetInkOverlayRendererRef, livingInkAdmissionReadinessRef, livingInkCoordinatorRef, livingInkFinalizingRef,
      livingInkMode, livingInkOverlaySurfaceRef, livingInkPhysicalModeEnabled, livingInkStrokeRef, livingInkWaterNoopStrokeIdsRef,
      nextGpuLiveOperationOrderKey, pendingGpuDrawAuthoritiesRef, pendingGpuStrokesRef, pendingStrokeAdmission, pendingStrokeAdmissionRef,
      pendingStrokeAdmissionScopeRef, pendingStrokeCommitsRef, postCorrection, releaseDrawingPointerSession, releasePendingStrokeCheckpoint,
      resolveStudioStampBrushStyle, resolveStudioStrokeSurfaceRoute, salvageRejectedStroke, scheduleLiveDrawPressure, selectStudioLiveStrokeMedia,
      setError, setLiveDraftShapeKind, setUnloadGuardArmed, stageRef, stopQuickShapeTracking, strokeAdmissionCommitFlushRef, studioCrdtDocumentRef,
      studioLiveBrushPressure, studioLiveInkFastOverlaySupportsStyle, studioLivingInkSupportsElement, studioPostCorrectionRunsDuringPointerContact,
      studioStrokeSurfaceEpochRef, studioStrokeSurfaceRouteRef, webGpuBackendRef, webGpuCanvasHandleRef,
    });
  // The extracted stage API is intentionally bridged through a ref so the live-surface adapter can
  // be bound before the stage pointer callbacks are initialized.
  const onStageDown = guardStudioInitialRecoveryPointer(
    () => initialRecoveryAdmission.blocked(autosaveKey),
    () => setError(t("studio.hostStatus.initialRecoveryPending", "저장된 그림을 확인한 뒤 그릴 수 있어요. 복구 안내에서 다시 이어 열거나, 확인에 실패했다면 새로고침해 주세요.")),
    (event: Parameters<typeof onReadyStageDown>[0]) => onReadyStageDown(event),
  );
  const {
    onStageDown: onReadyStageDown, onStageMove, onStagePointerCancel, onStageUp, onStageDragMove, onStageDragEnd,
    finishDrawingPointer: stageFinishDrawingPointer, hideStrokeGuide, hideBrushCursor, hideFilterMaskCursor, hideHealCloneCursors,
    hideHistoryBrushCursor, hideLayerMaskCursor, hideSmudgeCursor, cancelCanvasGroupDrag, queueStudioRasterDrawPromotion,
    queueStudioBg3dMagicFilterMaskPublication, studioPageElementsFromHistory, replayPendingCatalogGesture,
  } = bindStudioCuttoonStagePointers({
    capturePendingCatalogInput, scopedCanvasBoundaryRef, scopedDrawAllowed: () => canStartStudioScopedDrawing(collaborationAccessRef, scopedCanvasBoundaryRef, tool),
    activeCatalogBrush,
    activeGroupId,
    activeGroupIdRef,
    activeSurfaceReviewLockedRef,
    advancedFillAbortRef,
    advancedFillActive,
    advancedFillColorDropRef,
    advancedFillSettingsRef,
    setAdvancedFillColorDropView,
    runAdvancedFillColorDropCommit,
    previewAdvancedFillColorDrop,
    cancelAdvancedFillColorDropPreview,
    advancedFillColorDropPreviewBusyRef,
    advancedFillLassoDragRef,
    advancedFillLassoEnabled: advancedFillSettings.lassoFill,
    advancedFillTapGestureRef,
    advancedFillTapPayloadRef,
    advancedFillTouchPanRef,
    advancedFillVirtualTarget,
    advancedRulerSnapRef,
    announceDrawingShortcut,
    appSettingsRef,
    appendStudioHokusaiAuthoritativeSuffix,
    appendStudioLivingInkAuthoritativeSuffix,
    applyDodgeBurnStroke,
    applyGroupSelectionState,
    applySmudgeStroke,
    applyStudioDrawingColor,
    applyVectorEraseToIntersectionAt,
    applyWetMixStroke,
    armStudioLivingInkCanonicalHandoffTimeout,
    autoColorCanvasSeedNonceRef,
    autoColorPlanImageSizeRef,
    autoColorScribbleCanvasArmed,
    autoColorScribbleStrokeRef,
    bakeFilterMaskPaintStroke,
    bakeHealCloneDragStroke,
    bakeHistoryBrushDragStroke,
    bakeLayerMaskPaintStroke,
    beginLiveResourceEdit,
    beginStudioDrawLiveSurfaces,
    pendingStrokeAdmissionRef,
    brush,
    brushCursorDrawRafRef,
    brushCursorRef,
    brushDynamics,
    brushEnginePrograms,
    brushOpacity,
    bubbleAnchorPickActive,
    bubbleShapeDragRef,
    bubbleShapeRafRef,
    cancelCanvasSelectionResize: requestCanvasSelectionResizeCancel,
    canvasInteractionUnitIds,
    causalPostCorrectionStateRef,
    clearStudioHokusaiRetainedDraftPixels,
    clearStudioLivingInkRetainedDraftPixels,
    collaborationAccessRef,
    color,
    colorRangePickActive,
    colorWheelOpen,
    colorWheelPressRef,
    colorWheelTimerRef,
    commit,
    expandDeferredStrokeCommitHistory,
    companionRuntimeRef,
    cropAspect,
    cropDragRef,
    cropRect,
    currentPageIdRef,
    currentRawPenInkPreviewEligibility,
    disarmAllPixelTools,
    discardDrawingPointerSession,
    duplicateSelected,
    documentSaveInFlightRef,
    dodgeBurnActive,
    dodgeBurnDragRef,
    dodgeBurnRadius,
    draftPreviewStoreRef,
    drawMode,
    drawShape,
    drawingCrdtPublishErrorRef,
    drawingCrdtPublisherRef,
    drawingCrdtStrokeActiveRef,
    drawingFixedRateFilterRef,
    drawingFixedRateOwnedPointsRef,
    drawingFixedRatePumpClockRef,
    drawingFixedRatePumpFrameRef,
    drawingFixedRateSampleClockRef,
    drawingGesturePreviewPublisherRef,
    drawingImmediateBatchMutationRef,
    drawingImmediateCausalInputRef,
    drawingInkTimeOriginRef,
    drawingInputSettingsRef,
    drawingPracticeTargetGroupId: drawingPractice.targetGroupId,
    drawingLastAuthoritativePointerRef,
    drawingPointerTransportRef,
    drawingPrecisionStabilizerBridgeRef,
    drawingPredictionBatchMutationRef,
    drawingPredictionPreviewRef,
    drawingRef,
    drawingStabilizerRef,
    drawingThinLineInkInputRef,
    drawingVelocityPressureRef,
    drawingVelocityRef,
    editing,
    editorMountedRef,
    endLiveResourceEdit,
    eraseToIntersection,
    error,
    eyedropperActive,
    filterMaskCursorRef,
    filterMaskDragRef,
    filterMaskRadius,
    finalizeLiveStrokeBackendAudit,
    finishLiquifyPointerSession,
    finishPendingRasterRetouchGesture,
    finishPixelSelectionPointerSession,
    finishPolyLassoSession,
    flushPendingStrokeCommitsRef,
    freehandObjectSnapLatchRef,
    getClientPointFromKonvaEvent,
    gpuLiveInkPinnedRef,
    gpuLiveSourceJournalRef,
    gridSize,
    groupDragRef,
    groupResizeRef,
    guides,
    handleBubbleShapePointerDown,
    handleStudioPointCommentStageDown,
    healCloneAligned,
    healCloneBusy,
    healCloneCursorRef,
    healCloneDragRef,
    healCloneOffsetRef,
    healClonePreviewLineRef,
    healCloneRadius,
    healCloneSourceAnchor,
    healCloneSourceCursorRef,
    healCloneTool,
    historyBrushBusy,
    historyBrushCursorRef,
    historyBrushDragRef,
    historyBrushRadius,
    historyBrushSourceSrc,
    hokusaiLiveFinalizingRef,
    hokusaiLiveOverlaySurfaceRef,
    hokusaiLiveOverlayVisibleRef,
    hokusaiLiveStrokeRef,
    inkMeshLivePreviewModuleRef,
    inkMeshLivePreviewRuntimeRef,
    isExporting,
    isPanning,
    isSpacePressed,
    isometricAxisRayRef,
    journalPendingPixelSelectionRasterGesture,
    journalPendingRasterRetouchGesture,
    layerMaskCursorRef,
    layerMaskDragRef,
    layerMaskRadius,
    liquifyCaptureTargetRef,
    liquifyDragRef,
    liquifyHandledNativeEndEventsRef,
    liquifyMode,
    liquifyRadius,
    liveDraftDirectRef,
    liveDraftLayerRef,
    liveDraftPendingRef,
    liveDraftVisualRef,
    liveDynamicBrushDraftDirectRef,
    liveDynamicBrushOverlayRendererRef,
    liveRetainedMediaDraftDirectRef,
    liveRetainedMediaOverlayRendererRef,
    liveInkOverlayRendererRef,
    liveInkPredictionRendererRef,
    liveStampDraftDirectRef,
    liveStampOverlayRendererRef,
    liveWetInkDraftDirectRef,
    liveWetInkOverlayRendererRef,
    livingInkAcceptedAuthorityRef,
    livingInkCanonicalHandoffRef,
    livingInkConfigRef,
    livingInkCoordinatorRef,
    livingInkFinalizingRef,
    livingInkOverlaySurfaceRef,
    livingInkOverlayVisibleRef,
    livingInkRejectedAuthorityRef,
    livingInkStrokeRef,
    livingInkWaterNoopStrokeIdsRef,
    mainLayerRef,
    markStudioDocumentChanged,
    marqueeStartRef,
    master,
    masterEditMode,
    masterEditModeRef,
    nodeEditDraft,
    nodeEditDragRef,
    nodeEditRafRef,
    nodeEditTool,
    nodeRefsRef,
    nodeSmoothStrength,
    nodeSmoothStrengthAtDragStartRef,
    noteQuickShapePointerMoved,
    onStudioLivingInkOverlayPresented,
    openColorWheelAt,
    pagesHiRef,
    pagesHistoryRef,
    panelGutter,
    panelSplitActive,
    panelSplitDragRef,
    panelSplitLastLineRef,
    panelSplitPreview,
    patchEl,
    pendingBubbleShapeDraftRef,
    pendingCommittedGroupDrawResetRef,
    pendingGpuStrokesRef,
    pendingMarqueeRectRef,
    pendingNodeEditDraftRef,
    pendingPixelSelectionRasterGestureRef,
    pendingRasterRetouchGestureRef,
    pendingStrokeCommitsRef,
    persistImmediateStrokeEmergencyAutosave: () =>
      persistPendingStrokeEmergencyAutosaveRef.current("pointerup"),
    perspectiveRayRef,
    perspectiveGuideSnapRef,
    pickCanvasColorAt: canvasEyedropper.pick, gapRepairPenTargetId: gapPen.targetId,
    pixelBrushRadius,
    pixelCombine,
    pixelDragRef,
    pixelForceCircle,
    pixelMarqueeRasterPreparationAbortRef,
    pixelMarqueeRasterPreparationActivationRef,
    pixelSelRef,
    pixelSelectionAutoTargetRef,
    pixelSelectionCaptureTargetRef,
    pixelSelectionHandledNativeEndEventsRef,
    pixelTool,
    polyLassoOperationRef,
    polyLassoSessionRef,
    postCorrection,
    predictedInkTailStateRef,
    prepareStrokeCommitPage,
    preserveCorners,
    pressureCurve,
    pressureMinSize,
    publishStudioCrdtSceneTransitionRef,
    puppetWarpBusy,
    queueCommittedStrokeSurfaceHandoff,
    queueDeferredStrokeCommit,
    queueDeferredStrokePostprocess,
    quickMaskBrushMode,
    quickMaskDragRef,
    quickMaskHardness,
    quickMaskOpacity,
    quickMaskRadius,
    quickMaskSessionRef,
    quickShapeActive,
    quickShapeConvertedRef,
    quickShapeLivePointerOffsetRef,
    rawPenInkPreviewStateRef,
    rebaseStudioHistoryJournal,
    recentColors,
    refreshQuickMaskTint,
    releaseBubbleShapePointerCapture,
    releaseDrawingPointerSession,
    releaseLivingInkInputPointer,
    restorePendingStrokeCommits,
    runAdvancedFillAt,
    runAdvancedFillLassoPath,
    runColorRangeSample,
    runMagicWandSelect,
    runQuickSelectionStroke,
    quickSelectDragRef,
    scheduleQuickSelectionStrokeScan,
    finishQuickSelectionStroke,
    scheduleLiquifyLivePreview,
    session,
    setActiveGroupId,
    setAutoColorCanvasSeedHit,
    setAutoColorCanvasSeedHits,
    setBubbleAnchorPickActive,
    setBubbleShapeDraft,
    setBubbleShapeSelectedPointIndex,
    setError,
    setEyedropperActive,
    setHealCloneDragPreview,
    setHealCloneSourceAnchor,
    setLivingInkBusy,
    setLivingInkScope,
    setMarqueeIds,
    setNodeEditDraft,
    setNodeSmoothStrength,
    setPagesHistoryState,
    setPanelSplitHint,
    setPanelSplitPreview,
    setPixelSel,
    setPolyLassoHover,
    setPolyLassoSession,
    setPuppetWarpPins,
    setSelectedId,
    settleZoomGestureRef,
    shapeFill,
    shared,
    showAlignmentGuides,
    smudgeActive,
    smudgeCursorRef,
    smudgeDragRef,
    smudgeRadius,
    snapEnabled,
    snapshotQuickShapeTracking,
    stabilizer,
    stabilizerMode,
    stagePointerFrameMapperCacheRef,
    stageRef,
    stampTuning,
    startFixedRateStrokePump,
    startQuickShapeTracking,
    stopFixedRateStrokePump,
    stopQuickShapeTracking,
    strokeGuideMetricsNodeRef,
    strokeGuideMetricsScaleRef,
    strokeGuideRef,
    strokeObjectSnapCacheRef,
    strokeWidth,
    studioCrdtAuthoritativeSaveBarrierRef,
    studioCrdtDocumentRef,
    studioCrdtSceneRuntimeRef,
    studioFilterMaskPublicationGenerationRef,
    studioLiveRoomRef,
    studioRasterPublicationControllersRef,
    studioRasterPublicationTailRef,
    studioRasterRetouchPreparationRef,
    studioStrokeSurfaceRouteRef,
    symmetryCenterX,
    symmetryCenterY,
    symmetryRadialCount,
    symmetryType,
    takePendingStrokeCommits,
    tiltEnabled,
    tipAngle,
    tipRoundness,
    tool,
    useVelocityPressure,
    userGuides,
    velocitySensitivity,
    wetMixActive,
    wetMixDragRef,
    wetMixRadius,
    wrapRef,
    zoomGestureRef,
    acquirePixelSelectionAutoTarget,
    activePage,
    activeSurfaceReviewLocked,
    advancedFillArmed,
    appendAuthoritativePredictedInkState,
    appendCausalPostCorrectionState,
    applyGuides,
    applySmartGuides,
    authorizedWorkAssetScopeId,
    canvasH,
    canvasInteractionBlocked,
    clearDraftPreview,
    clearFilterMaskDragPreview,
    clearHealCloneDragPreview,
    clearHistoryBrushDragPreview,
    clearLayerMaskDragPreview,
    clearMarqueePreview,
    clearPaintRetouchStrokePreview,
    clearQuickMaskDragPreview,
    commentPinArmed,
    currentMagneticLassoField,
    DEFERRED_STROKE_COMMIT_IDLE_MS,
    dodgeBurnArmed,
    drawingAssistDocument,
    drawingPerspectiveGuide,
    effScale,
    elementById,
    elements,
    exitDirectLiveDraft,
    filterMaskPaintArmed,
    flushCropRect,
    flushDirectLiveDraftNow,
    flushPanelSplitPreview,
    flushScrollViewportCommitRef,
    groups,
    healCloneArmed,
    historyBrushArmed,
    isRealtimeTeamSession,
    isometricAngleDeg,
    isometricGridActive,
    layerMaskPaintArmed,
    liquifyArmed,
    liveBrushPressureSamplesFor,
    liveInkStyleFor,
    nodeEditArmed,
    nodeEditHandles,
    pages,
    panelSplitArmed,
    perspectiveRulerActive,
    pixelToolArmed,
    pixelToolGestureArmed,
    pixelToolRasterPreparationArmed,
    preparePixelMarqueeRasterTarget,
    previewCausalPostCorrectionTail,
    puppetWarpArmed,
    quickMaskArmed,
    replacePredictedInkTail,
    scheduleBubbleShapeDraft,
    scheduleCropRect,
    scheduleDraft,
    scheduleFilterMaskDragPreview,
    scheduleHealCloneDragPreview,
    scheduleHistoryBrushDragPreview,
    scheduleLayerMaskDragPreview,
    scheduleLiveDrawPressure,
    scheduleMarqueeRect,
    scheduleNodeEditDraft,
    schedulePaintRetouchStrokePreview,
    schedulePanelSplitPreview,
    schedulePixelDragPreview,
    scheduleQuickMaskDragPreview,
    salvageRejectedStroke,
    sealCausalPostCorrectionState,
    selected,
    settleGpuLiveStroke,
    smudgeArmed,
    studioAuthUserId,
    studioCrdtOperationSyncReady,
    updateScrollPos,
    vanishingPoints,
    wetMixArmed,
  });
  finishQueuedStudioDrawingPointerRef.current = stageFinishDrawingPointer;
  useEffect(() => {
    pendingCatalogInputRef.current?.replayReady(activeCatalogBrush.id, catalogInputScope, (gesture) => {
      if (initialRecoveryAdmission.blocked(autosaveKey)) return false;
      if ((canvasInteractionBlocked && !canStartStudioScopedDrawing(collaborationAccessRef, scopedCanvasBoundaryRef, tool)) || tool !== "draw") return false;
      return replayPendingCatalogGesture(gesture);
    });
  }, [activeCatalogBrush.id, catalogInputScope, catalogSelectionRevision, canvasInteractionBlocked, collaborationAccessRef, tool, replayPendingCatalogGesture, initialRecoveryAdmission, autosaveKey]);

  function startCanvasEditText(id: string) {
    runStudioStartCanvasEditText({
      id, element: elementById.get(id), elements, groups, activeGroupIdRef, applyGroupSelectionState,
      announceDrawingShortcut, startEditText: (targetId) => { void startEditText(targetId); },
    });
  }

  async function startEditText(id: string) {
    const el = elementById.get(id);
    if (!el || (el.type !== "text" && el.type !== "bubble" && el.type !== "sticker")) return;
    preloadStudioTextEditOverlay();
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = activePage.id;
    const targetMasterEditMode = masterEditMode;
    if (!(await beginLiveResourceEditAsync([id], "text-edit"))) return;
    if (
      !canApplyStudioMutation(mutationTicket) ||
      currentPageIdRef.current !== targetPageId ||
      masterEditModeRef.current !== targetMasterEditMode
    ) {
      endLiveResourceEdit();
      return;
    }
    setEditing({ id });
  }

  function commitEditText(finalValue: string) {
    return runStudioCommitEditText({
      finalValue, editing, elementById, webtoonTheme, addEl, patchEl, setEditing, endLiveResourceEdit,
      authorityChangedMessage: t("studio.hostStatus.newTextAuthorityChanged", "원고나 편집 권한이 바뀌어 글자를 추가할 수 없어요."),
      insertFailedMessage: t("studio.hostStatus.newTextInsertFailed", "지금은 원고에 글자를 추가할 수 없어요."),
    });
  }

  function cancelEditText() {
    setEditing(null);
    if (!editing?.pendingText) endLiveResourceEdit();
  }

  async function captureReadyStageForPage(page: PageState, onReady?: (page: PageState) => void): Promise<Konva.Stage> { const captureGeneration = studioRevisionProjectGenerationRef.current;
    if (!ensureSharedDocumentAvailableForExport()) {
      throw new Error(hostErrorText("studio.hostError.sharedDocRequiredCapture", "공동 문서를 불러온 뒤 캡처할 수 있어요."));
    }
    const { waitForStudioCaptureReady } = await loadStudioCaptureReadinessRuntime();
    return waitForStudioCaptureReady({
      pageId: page.id, workAssetHydrator: studioWorkAssetHydrator, getMaster: () => captureCommitRef.current.master, getDocumentGeneration: () => studioRevisionProjectGenerationRef.current, expectedDocumentGeneration: captureGeneration,
      getRenderedPageId: () => {
        const committed = captureCommitRef.current;
        return committed.exporting && !committed.masterEditMode ? committed.pageId : null;
      },
      getStage: () => stageRef.current,
      document: {
        drawingRef, drawingPointerTransportRef, pendingStrokeCommitsRef,
        flushPendingStrokes: () => flushSync(() => flushPendingStrokeCommitsRef.current()),
        pagesHistoryRef, pagesHiRef, captureCommitRef, master, onReady,
      },
    });
  }

  async function captureReadyStageForHistoryPage(page: PageState, historyIndex: number): Promise<Konva.Stage> {
    const { runStudioCaptureReadyStageForHistoryPage } = await import("./cuttoon-edit/studio-host-async-actions");
    return runStudioCaptureReadyStageForHistoryPage({
      page, historyIndex, studioRevisionProjectGenerationRef,
      ensureSharedDocumentAvailableForExport, studioWorkAssetHydrator,
      captureCommitRef, stageRef,
      sharedDocRequiredMessage: () => hostErrorText("studio.hostError.sharedDocRequiredTimelapse", "공동 문서를 불러온 뒤 타임랩스를 만들 수 있어요."),
    });
  }

  function localStudioProjectForSave() {
    return findLocalStudioProjectForSave({ projectId: studioRoute.projectId, documentId: studioRoute.documentId });
  }

  function openLocalStudioFormalSave(): boolean {
    return runStudioOpenLocalFormalSave({
      context: localStudioProjectForSave(),
      storage: typeof window !== "undefined" ? window.localStorage : null,
      setError, setFormalSaveProjectTitle, setFormalSaveFirstSave,
      setFormalSaveError, setFormalSaveOpen, bi,
    });
  }

  async function saveLocalStudioProjectFile(): Promise<void> {
    await runStudioSaveLocalProjectFile({
      context: localStudioProjectForSave(),
      storage: typeof window !== "undefined" ? window.localStorage : null,
      targetWindow: typeof window !== "undefined" ? window : undefined,
      studioAuthUserId, formalSaveInFlightRef, formalSaveTargetRef,
      pendingStrokeCommitsRef, flushPendingStrokeCommitsRef, currentStudioProjectSnapshot,
      setFormalSaveBusy, setFormalSaveError, setFormalSaveFirstSave, setFormalSaveOpen,
      announceDrawingShortcut, bi,
    });
  }

  function openLocalStudioPersonalDrive(): void {
    runOpenLocalStudioPersonalDrive({
      projectId: studioRoute.projectId, documentId: studioRoute.documentId,
      persistPendingStrokeEmergencyAutosave: (reason) => persistPendingStrokeEmergencyAutosaveRef.current(reason),
      setFormalSaveOpen, navigate,
    });
  }

  // 저장 파이프라인 본체는 studio-page-save-pipeline.ts 로 추출(2026-08, B-09). scoped-async
  // 가드(saveScopeStillCurrent·mutation ticket)·CRDT 승인 장벽·revision fencing 은 전부 함께
  // 이관됐고, 이 선언은 호출 시점 렌더 바인딩을 deps 로 흘리는 얇은 지점만 유지한다
  // (함수 선언 hoisting 으로 상단 handleSaveRef 배선이 그대로 동작한다).
  async function handleSave(status: "published" | "draft", options?: { preserveEditor?: boolean }) {
    const localProjectContext = localStudioProjectForSave();
    const explicitSaveAction = resolveStudioEditorExplicitSaveAction({
      status,
      projectId: studioRoute.projectId,
      documentId: studioRoute.documentId,
      workId,
      remixId,
      profile: localProjectContext
        ? studioSaveProfileForProject(window.localStorage, localProjectContext.project.id)
        : null,
    });
    if (explicitSaveAction === "save-local-file") {
      await saveLocalStudioProjectFile();
      return;
    }
    if (explicitSaveAction === "choose-destination") {
      openLocalStudioFormalSave();
      return;
    }
    await runStudioPageSavePipeline(status, {
      studioAuthUserId, workId, remixId, sourceProjectId: studioRoute.projectId, sourceDocumentId: studioRoute.documentId, loggedIn, autosaveKey,
      linkedTitleId, linkedSeriesId, linkedChallengeId, location,
      navigate: studioReviewCaptureSaveNavigation(navigate, workId, options?.preserveEditor),
      currentStudioDocumentScopeRef, editorMountedRef,
      captureStudioMutationTicket, canApplyStudioMutation,
      markStudioDocumentChanged, lockStudioMutationsNow, documentSaveInFlightRef,
      sharedDocument, setSharedDocumentScope, collaborationDocumentLocked, scopedWrite: { authority: scopedWriteRuntime.authority, getSnapshot: currentStudioProjectSnapshot, isDrawing: () => Boolean(drawingRef.current || hokusaiLiveFinalizingRef.current || livingInkFinalizingRef.current) },
      collaborationOperationSyncRequired, collaborationLockMessage,
      studioCrdtAuthoritativeSaveBarrierRef, studioCrdtSceneRuntimeRef,
      studioCrdtDocumentRef, sharedDocumentSaveAbortRef, ownerDetailAbortRef,
      setSharedDocumentNotice, setFxPanelOpen,
      pages, pagesHistoryRef, pagesHiRef, master, currentPageId, setCurrentPageId,
      masterEditMode, setMasterEditMode, pendingStrokeCommitsRef,
      flushPendingStrokeCommitsRef, publishProfile, publishAiUsage,
      publishAiDisclosure, publishCompliance, effectivePublishPackageSettings,
      publishPackageCredits, publishComplianceResult, collectPublishPreflightProvenance,
      buildPublishPreflightInput, setPageReviewOpen, setPublishPreflightOpen,
      openWorkMetadataStep, clearPendingSaveIntent: () => setPendingSaveIntent(null),
      captureReadyStageForPage, preserveStudioViewBeforeCapture, hideStrokeGuide,
      setIsExporting, setSelectedId, effScale, title, description, tagsText,
      characterBible, writerRoom, aiProvenance, scenarioImageReferenceDocument,
      studioComments, releaseSchedule, publicationAnalytics, referenceBoard,
      webtoonTheme, panelGutter, draftCollaboration, setDraftCollaboration,
      draftCollaborationProvisionAbortRef, loadedWork, setLoadedWork,
      clearAutosaveDurableAuthority, studioLifecycleDurableGenerationRef,
      studioRevisionProjectGenerationRef, studioLifecycleDurablePendingFingerprintRef,
      setSaving, setError,
    });
  }

  function continuePendingSaveIntent() {
    if (pendingSaveIntent === null) return;
    void handleSave(pendingSaveIntent);
  }

  // 터치 기기(작은 폰)에서는 도구 버튼을 키워 thumb 로 누르기 쉽게 한다(pointer-coarse: h-10).
  // 데스크톱(fine pointer)은 기존 컴팩트 h-9 유지 — 정밀 조작·공간 효율.
  // 시각 토큰은 studio-panel-ui / studio-chrome-ui 와 공유한다(경쟁사 수준의 일관 어포던스).
  // 툴바 그룹(배경/에셋/스타일/AI 연동) — 현재 열린 그룹은 `menu`가 그 그룹 멤버 중 하나일 때만
  // 존재한다(별도 open 상태 없음). null이면 그룹 팝오버뿐 아니라 개별 팝오버도 전부 닫힌 상태.
  const activeToolbarGroup: StudioToolbarGroupId | null = resolveStudioToolbarGroup(menu);
  const studioMenubarPageLabelsSnapshot = JSON.stringify(
    pages.map((page, index) => pageDisplayName(page, index))
  );
  const studioMenubarPageLabels = useMemo<string[]>(
    () => JSON.parse(studioMenubarPageLabelsSnapshot) as string[],
    [studioMenubarPageLabelsSnapshot]
  );
  const studioMenubarActivePageLabel = studioMenubarPageLabels[activePageIndex]
    ?? pageDisplayName(activePage, activePageIndex);

  // 커밋마다 메뉴 그룹 useMemo가 무효화되지 않도록 elements 읽기는 이벤트 시점 번들로 승격.
  function selectAllElements() {
    const ids = elements.map((el) => el.id);
    setTool("select");
    setEyedropperActive(false);
    // Cmd/Ctrl+A 직후 같은 입력 턴에서 그룹·정렬 같은 명령이 이어져도 ref 기반 명령 경계가
    // 이전 선택을 읽지 않게 한다. 개별 setter는 React 커밋 뒤에만 mirror ref가 갱신되지만,
    // 이 어댑터는 세 선택 권위(state + refs)를 한 번에 동기화한다.
    // 모양은 `selectionShapeForIds`에 맡긴다 — 요소가 하나뿐인 페이지에서 marquee 길이 1 은
    // 어느 변형 핸들 조건에도 걸리지 않는다(자세한 이유는 선택 가지치기 이펙트의 주석).
    applyGroupSelectionState({
      ...selectionShapeForIds(ids),
      activeGroupId: null,
    });
  }
  function selectAllForEdit() {
    if (selected?.type === "image" && (pixelTool || pixelSel)) {
      commitPixelSelectionState((current) => selectAllPixels(current), "select-all");
      clearPolyLassoDraft();
      announceDrawingShortcut("이미지 픽셀 모두 선택");
      return;
    }
    selectAllElements();
    announceDrawingShortcut("모든 레이어 선택");
  }
  function deselectForEdit() {
    runStudioDeselectForEdit({
      pixelTool, pixelSel, setPixelTool, commitPixelSelectionState, clearPolyLassoDraft,
      setSelectedId, setMarqueeIds, setEyedropperActive, announceDrawingShortcut,
    });
  }
  function invertSelectionForEdit() {
    if (selected?.type !== "image" || !isSelectionUsable(pixelSel)) return;
    commitPixelSelectionState(
      (current) => toggleSelectionInvert(current ?? emptyPixelSelection()),
      "invert"
    );
    announceDrawingShortcut("선택 반전");
  }
function clearSelectionForEdit() {
  if (selected?.type === "image" && isSelectionUsable(pixelSel)) {
      if (!pixelBusy && !selectedImageMutationLocked) {
        void applyPixelSelectionAdjust(planSelectionAdjust("delete"));
      }
      return;
    }
    removeSelected();
  }
  function openSelectedLayerCrop() {
    const target = ensureOrPrepareRasterRetouchTarget("crop", "레이어 자르기");
    if (!target) return;
    setTool("select");
    setEyedropperActive(false);
    disarmAllPixelTools();
    resetPixelSelectionHistoryState(target.id, null);
    setCropRect(initialCropRect());
    openInspectorRoute(
      { primary: "properties", image: "transform" },
      isMobile ? "props" : null
    );
    announceDrawingShortcut("레이어 자르기");
  }
  // §15.3 Layer ▸ Mask/Clipping, Filter ▸ Adjustment Layer. Three menu doors onto
  // surfaces the inspector already owns — same patch, same route, no second
  // implementation. The audit measured all three at 3+ actions because the only
  // path was 선택 → 속성 탭 → 스크롤 (`docs/rewrite/ux-audit-v5.md` §2.2).
  function toggleSelectedClippingMask() {
    runStudioToggleSelectedClippingMask({
      selected, setError, patchEl, announceDrawingShortcut,
      lockedMessage: t("studio.hostStatus.lockedLayerClippingBlocked", "잠긴 레이어는 클리핑을 바꿀 수 없어요. 잠금을 해제한 뒤 다시 시도하세요."),
    });
  }
  function openSelectedLayerAdjustments() {
    openInspectorRoute({ primary: "properties", image: "quick" });
    announceDrawingShortcut("레이어 보정: 레벨과 톤 커브가 여기 있어요");
  }
  function openSelectedLayerMask() {
    openInspectorRoute({ primary: "properties", image: "mask" });
    announceDrawingShortcut("레이어 마스크 편집");
  }
  function pixelSelectionToolForActivation(
    kind: PixelSelectionActivationKind,
  ): SelectionToolKind | "wand" | "quick-select" | null {
    if (kind === "color-range") return null;
    return kind === "circle" ? "ellipse" : kind;
  }
  function isPixelSelectionActivationActive(kind: PixelSelectionActivationKind): boolean {
    if (kind === "color-range") return colorRangePickActive;
    const requestedTool = pixelSelectionToolForActivation(kind);
    if (kind === "circle") return pixelTool === "ellipse" && pixelForceCircle;
    if (kind === "ellipse") return pixelTool === "ellipse" && !pixelForceCircle;
    return pixelTool === requestedTool && !pixelForceCircle;
  }

  function applyPixelSelectionActivation(kind: PixelSelectionActivationKind): void {
    setTool("select");
    setMenu(null);
    clearPolyLassoDraft();
    setPixelForceCircle(kind === "circle");
    if (kind === "color-range") {
      setPixelTool(null);
      setColorRangePickActive(true);
      return;
    }
    setColorRangePickActive(false);
    setPixelTool(pixelSelectionToolForActivation(kind));
  }

  async function preparePixelMarqueeRasterTarget(kind: PixelSelectionActivationKind) {
    disarmAllPixelTools();
    // Expose the requested tool immediately. While the Worker is busy, the Stage journals at most
    // one owner pointer so a quick first drag cannot fall through to element selection or vanish.
    applyPixelSelectionActivation(kind);
    if (!prepareStudioDocumentReplacement("픽셀 선택용 래스터 복사본을 준비", { flushPending: true })) {
      disarmAllPixelTools();
      return;
    }

    const mutationTicket = captureStudioMutationTicket();
    const historyIndex = pagesHiRef.current;
    const pageId = currentPageIdRef.current;
    const layerName = "픽셀 선택용 합성본";
    const runId = ++pixelMarqueeRasterPreparationRunIdRef.current;
    pixelMarqueeRasterPreparationAbortRef.current?.abort();
    const controller = new AbortController();
    pixelMarqueeRasterPreparationAbortRef.current = controller;
    const preparationTool = pixelSelectionToolForActivation(kind);
    pixelMarqueeRasterPreparationActivationRef.current = preparationTool
      ? {
          forceCircle: kind === "circle",
          runId,
          tool: preparationTool,
        }
      : null;
    setPixelBusy(true);
    setError(null);
    announceDrawingShortcut("벡터 원본을 보존하며 픽셀 선택 대상을 준비하고 있어요");

    try {
      const rasterRuntime = await import("./render/studio-raster-edit-preparation");
      const { resolveStudioRasterEditReason } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      if (
        runId !== pixelMarqueeRasterPreparationRunIdRef.current
        || controller.signal.aborted
      ) return;
      const initialContext = currentStudioEditablePageRasterContext(
        layerName,
        rasterRuntime,
        "pixel-selection",
      );
      if (initialContext.input.documentMutationBlockedReason) {
        throw new Error(initialContext.input.documentMutationBlockedReason);
      }
      const planned = rasterRuntime.planStudioEditableRasterCopy(initialContext.input);
      if (!planned.ok) throw new Error(resolveStudioRasterEditReason(planned.reason));
      const rendered = await rasterRuntime.renderStudioEditableRasterCopy(
        planned.plan,
        renderStudioVectorReference,
        { rasterExecutionBackend: "offscreen-worker", signal: controller.signal },
      );
      if (
        runId !== pixelMarqueeRasterPreparationRunIdRef.current
        || controller.signal.aborted
        || pagesHiRef.current !== historyIndex
        || currentPageIdRef.current !== pageId
        || !canApplyStudioMutation(mutationTicket)
      ) return;
      const latestContext = currentStudioEditablePageRasterContext(
        layerName,
        rasterRuntime,
        "pixel-selection",
      );
      const composite = {
        ...rasterRuntime.materializeStudioEditableRasterCopy({
          plan: planned.plan,
          rendered,
          newId: uid(),
        }),
        noClip: true,
      } satisfies ImageEl & El;
      const applied = rasterRuntime.applyStudioEditableRasterCopy({
        plan: planned.plan,
        current: latestContext.input,
        composite,
        destinationElements: latestContext.destinationElements,
      });
      if (!applied.ok) throw new Error(resolveStudioRasterEditReason(applied.reason));
      if (
        runId !== pixelMarqueeRasterPreparationRunIdRef.current
        || controller.signal.aborted
        || pagesHiRef.current !== historyIndex
        || currentPageIdRef.current !== pageId
        || !canApplyStudioMutation(mutationTicket)
      ) return;
      let rasterCopyCommitted = false;
      // The preparation promise can resolve between the tool-button click and the artist's first
      // pointerdown. Publish the composite before releasing this task so that Stage event closures
      // cannot still see/move the source vectors after the preparation ref has been retired.
      flushSync(() => {
        rasterCopyCommitted = commit(applied.elements, undefined, pageId);
      });
      if (!rasterCopyCommitted) return;
      pixelSelectionAutoTargetRef.current = composite.id;
      setMarqueeIds([]);
      setSelectedId(composite.id);
      applyPixelSelectionActivation(kind);
      resetPixelSelectionHistoryState(composite.id, null);

      const pending = pendingPixelSelectionRasterGestureRef.current;
      if (
        pending
        && pending.runId === runId
        && !pending.cancelled
        && kind !== "color-range"
      ) {
        const frame: SelectionFrame = {
          x: composite.x,
          y: composite.y,
          width: composite.width,
          height: composite.height,
          rotation: composite.rotation,
        };
        if (pending.tool === "wand") {
          clearPendingPixelSelectionRasterGesture();
          // Let the selectedId/page commit render before starting the image decode, while the
          // explicit target keeps this click independent from a stale React selection closure.
          globalThis.requestAnimationFrame(() => {
            void runMagicWandSelectOnTarget(
              composite,
              pending.current,
              frame,
            );
          });
        } else if (pending.tool === "quick-select") {
          clearPendingPixelSelectionRasterGesture();
          // 브러시 궤적은 재생할 수 없으니 탭 지점 한 곳을 시드로 즉시 확정한다.
          globalThis.requestAnimationFrame(() => {
            void runQuickSelectionStrokeStartOnTarget(
              composite,
              pending.current,
              frame,
              { immediate: true },
            );
          });
        } else if (pending.tool === "poly-lasso") {
          const first = canvasPointToNormalized(
            pending.start.x,
            pending.start.y,
            frame,
          );
          polyLassoOperationRef.current = pending.combine;
          const next = beginPolyLassoSession(
            selectionCombineModeForOperation(pending.combine),
            first,
          );
          polyLassoSessionRef.current = next;
          setPolyLassoSession(next);
          setPolyLassoHover(null);
          clearPendingPixelSelectionRasterGesture();
        } else {
          const radiusNorm = pixelBrushRadius / Math.max(1, composite.width);
          let drag = beginSelectionDrag(
            pending.tool,
            selectionCombineModeForOperation(pending.combine),
            canvasPointToNormalized(pending.start.x, pending.start.y, frame),
            radiusNorm,
            {
              forceCircle:
                pending.forceCircle
                || (pending.tool === "ellipse" && pending.shift),
            },
          );
          drag = updateSelectionDrag(
            drag,
            canvasPointToNormalized(pending.current.x, pending.current.y, frame),
            {
              shift: pending.shift,
              alt: pending.alt,
              aspect: frame.height / Math.max(1, frame.width),
              magneticField: null,
            },
          );
          if (pending.released) {
            const selection = commitSelectionDrag(
              selectionOperationBase(pixelSelRef.current, pending.combine),
              drag,
            );
            clearPendingPixelSelectionRasterGesture();
            commitPixelSelectionState(
              selection,
              pending.tool === "lasso"
                ? "free-lasso"
                : pending.tool === "brush"
                  ? "brush"
                  : "marquee",
            );
          } else {
            pendingPixelSelectionRasterGestureRef.current = null;
            pixelDragRef.current = {
              elId: composite.id,
              frame,
              drag,
              operation: pending.combine,
              pointerId: pending.pointerId,
              magneticField: null,
            };
            pixelSelectionCaptureTargetRef.current = pending.captureTarget;
            schedulePixelDragPreview(drag);
          }
        }
      } else {
        clearPendingPixelSelectionRasterGesture();
      }
      setError(null);
      announceDrawingShortcut(
        "원본은 숨겨 보존하고 편집용 래스터 복사본에서 픽셀 선택을 시작해요",
      );
    } catch (preparationError) {
      if (
        controller.signal.aborted
        || runId !== pixelMarqueeRasterPreparationRunIdRef.current
      ) return;
      clearPendingPixelSelectionRasterGesture();
      disarmAllPixelTools();
      const { resolveStudioRasterEditErrorFromCause } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      setError(preparationError instanceof Error
        ? (resolveStudioRasterEditErrorFromCause(preparationError) ?? preparationError.message) : t("studio.hostStatus.pixelSelectionRasterPrepareFailed", "픽셀 선택용 래스터 복사본을 준비하지 못했어요."));
    } finally {
      if (runId === pixelMarqueeRasterPreparationRunIdRef.current) {
        if (pixelMarqueeRasterPreparationActivationRef.current?.runId === runId) {
          pixelMarqueeRasterPreparationActivationRef.current = null;
        }
        const pending = pendingPixelSelectionRasterGestureRef.current;
        if (pending?.runId === runId) {
          // Epoch/page/collaboration rejection can return before the success replay block. Never
          // leave its captured pointer journal owning the canvas after preparation has stopped.
          clearPendingPixelSelectionRasterGesture();
        }
        pixelMarqueeRasterPreparationAbortRef.current = null;
        setPixelBusy(false);
      }
    }
  }
  function togglePixelMarquee(kind: "rect" | "circle") {
    activatePixelSelectionToolFromInspector(kind);
  }

  function activatePixelSelectionToolFromInspector(kind: PixelSelectionActivationKind, intent?: "gap-repair"): void {
    if (pixelBusy && pixelMarqueeRasterPreparationAbortRef.current === null) {
      announceDrawingShortcut("현재 픽셀 작업을 마친 뒤 선택 도구를 바꿀 수 있어요");
      return;
    }
    if (activeSurfaceReviewLocked) {
      setError("현재 작업면의 검토 잠금을 먼저 해제하세요.");
      return;
    }
    const wasActive = isPixelSelectionActivationActive(kind) && (intent === "gap-repair") === Boolean(gapPen.targetId);
    disarmAllPixelTools();
    setTool("select");
    setMenu(null);
    if (wasActive) return;
    if (selected?.type === "image" && selectedImageMutationLocked) {
      setError("선택한 이미지 레이어의 편집 잠금을 먼저 해제하거나 다른 이미지를 선택하세요.");
      return;
    }
    if (intent === "gap-repair" && !gapPen.arm()) return;
    const editableRasterCount = countStudioEditableRasterTargets(elements, groups);
    if (editableRasterCount === 0) {
      void preparePixelMarqueeRasterTarget(kind);
      return;
    }
    applyPixelSelectionActivation(kind);
  }
  function ensurePixelToolTarget(toolLabel: string): ImageEl | null {
    return resolveStudioEnsurePixelToolTarget({
      toolLabel, activeSurfaceReviewLocked, selected, selectedImageMutationLocked,
      elements, groups, setMarqueeIds, setSelectedId, setError,
    });
  }
  /** 픽셀 도구 버튼을 눌러볼 수 있는 상태인지(대상 자동 확보 가능 포함) — rail 비활성 판정용. */
  const {
    pixelToolTargetAvailable, rasterRetouchTargetAvailable,
  } = resolveStudioPixelToolTargetAvailability({
    activeSurfaceReviewLocked, studioFilterPreparationBusy, selected,
    selectedImageMutationLocked, elements, groups, localHiddenElementIds,
  });
  /**
   * 리터치 도구의 한 번 클릭 진입 경계.
   *
   * 1) 선택 이미지 → 그 레이어만 직접 편집
   * 2) 선택 선화·도형·텍스트 등 비이미지 → 해당 id만 래스터 복사 후 재개 (페이지 전체가 아님)
   * 3) 유일한 이미지 / 페이지 합성 폴백 → 기존 경로
   */
  function ensureOrPrepareRasterRetouchTarget(
    toolId: "crop" | "smudge" | "dodge-burn" | "wet-mix" | "liquify",
    toolLabel: string,
  ): ImageEl | null {
    // Start parsing the rare-action brush runtime at brush activation so the first pointerup does
    // not pay the dynamic-import cold start. Crop shares this raster-preparation seam but does not
    // consume either brush chunk, so leave its activation free of that unrelated work.
    if (toolId !== "crop") {
      void loadStudioPixelEditBrushRuntime().catch(() => undefined);
      if (toolId === "liquify") {
        void loadStudioLiquifyBrowserRuntime().catch(() => undefined);
      }
    }
    if (
      selected
      && selected.type !== "image"
      && !isEffectivelyHidden(selected, groups)
      && !isEffectivelyLocked(selected, groups)
      && !localHiddenElementIds.has(selected.id)
    ) {
      const layerLabel =
        selected.type === "draw"
          ? "선택 선화 편집 복사본"
          : selected.type === "text" || selected.type === "bubble"
            ? "선택 텍스트 편집 복사본"
            : "선택 레이어 편집 복사본";
      void createEditableRasterCopyForInspector(toolId, {
        sourceIds: [selected.id],
        layerName: layerLabel,
      });
      return null;
    }
    const directCandidates = elements.filter(
      (element): element is ImageEl =>
        element.type === "image"
        && !isEffectivelyHidden(element, groups)
        && !isEffectivelyLocked(element, groups)
        && !studioLinked3dPassDestructiveEditReason(element)
        && !studioWorkAssetDestructiveEditReason(element),
    );
    if (selected?.type === "image" || directCandidates.length === 1) {
      return ensurePixelToolTarget(toolLabel);
    }
    if (rasterRetouchTargetAvailable) {
      void createEditableRasterCopyForInspector(toolId);
      return null;
    }
    return ensurePixelToolTarget(toolLabel);
  }
  // 리터치 브러시(스머지·리퀴파이·닷지/번·혼색) 세션 토글 — studio-pixel-tool-sessions 로 추출.
  // busy 가드 → active 면 disarm 으로 종료 → 대상 확보 → disarm 후 무장 순서는 추출된 본문에 그대로 있다.
  const {
    toggleSmudgeTool, toggleLiquifyTool, toggleDodgeBurnTool, toggleWetMixTool,
  } = useStudioPixelToolSessions({
    smudgeBusy,
    smudgeActive,
    setSmudgeActive,
    liquifyBusy,
    liquifyActive,
    setLiquifyActive,
    dodgeBurnBusy,
    dodgeBurnActive,
    setDodgeBurnActive,
    wetMixBusy,
    wetMixActive,
    setWetMixActive,
    isMobile,
    disarmAllPixelTools,
    ensureOrPrepareRasterRetouchTarget,
    setTool,
    openInspectorRoute,
    announceDrawingShortcut,
  });
  function openPixelSelectionTransform() {
    const targets = marqueeIds.length ? elements.filter((element) => marqueeIds.includes(element.id)) : selected ? [selected] : [];
    enterStudioSelectionTransform({
      selected, selectedCount: targets.length, selectionComplete: !marqueeIds.length || targets.length === marqueeIds.length,
      selectionLocked: collaborationDocumentLocked || targets.some((element) => isEffectivelyLocked(element, groups)),
      activeSurfaceReviewLocked, selectedImageMutationLocked,
      pixelSelectionUsable: isSelectionUsable(pixelSel), isMobile,
      disarmAllPixelTools, setTool, setMenu, setError, announceDrawingShortcut, openInspectorRoute,
      preparePixelTarget: () => Boolean(ensurePixelToolTarget("내용 변형")),
      selectWholePixelLayer: () => commitPixelSelectionState((current) => selectAllPixels(current), "select-all"),
    });
  }
  function openImagePastePicker() {
    editMenuImageInputRef.current?.click();
  }
  function closeStudioFilterDialog() {
    studioFilterSessionIdRef.current += 1;
    studioFilterPreparationRunIdRef.current += 1;
    studioFilterPreparationAbortRef.current?.abort();
    studioFilterPreparationAbortRef.current = null;
    studioFilterApplyBusyRef.current = false;
    setStudioFilterPreparationBusy(false);
    setStudioFilterApplying(false);
    setStudioFilterSession(null);
    setStudioFilterPreview(null);
  }

  function currentStudioEditablePageRasterContext(
    name: string,
    rasterRuntime: typeof import("./render/studio-raster-edit-preparation"),
    purpose: "page-filter" | "pixel-selection",
    options?: { readonly sourceIds?: readonly string[] },
  ) {
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1)),
    );
    const currentPages = currentHistory[currentHistoryIndex] ?? pages;
    const targetPage = currentPages.find((page) => page.id === currentPageIdRef.current) ?? activePage;
    const context = rasterRuntime.createStudioEditablePageRasterContext({
      page: targetPage,
      canvasWidth: canvasW,
      masterElements: masterRenderElsRef.current,
      localHiddenElementIds: localHiddenElementIdsRef.current,
      theme: webtoonTheme,
      name,
      collaborationLockedReason: collaborationAccessRef.current.locked
        ? collaborationLockMessage()
        : null,
      sharedDocument: sharedDocumentRef.current !== null,
      masterEditMode: masterEditModeRef.current,
      reviewLocked: isPageReviewLocked(targetPage.review),
      timelinePlaying: timelinePlayingRef.current,
      viewTransformSuppressed: viewTransformSuppressedRef.current,
      purpose,
      budgets: currentStudioVectorReferenceBudgets(),
    });
    const sourceIds = options?.sourceIds?.filter((id) =>
      context.destinationElements.some((element) => element.id === id),
    );
    // Selected-layer copies omit page paper and hide only the chosen sources so crop/filter/
    // retouch stay on one layer instead of flattening the whole page.
    if (sourceIds && sourceIds.length > 0) {
      return {
        ...context,
        input: {
          ...context.input,
          sourceIds,
          includeBackground: false,
          sourceDisposition: "hide-originals" as const,
          sourceDispositionIds: sourceIds,
          ...(purpose === "page-filter" ? {
            insertionIndex: context.destinationElements.findLastIndex((element) => sourceIds.includes(element.id)) + 1,
          } : {}),
          name,
        },
      };
    }
    return context;
  }

  const studioSelectedFilterLayerId =
    selected && selected.type !== "image" && !isEffectivelyHidden(selected, groups)
    && !isEffectivelyLocked(selected, groups) && !localHiddenElementIds.has(selected.id)
      ? selected.id
      : undefined;

  function currentStudioFilterPageRasterContext(
    name: string,
    rasterRuntime: typeof import("./render/studio-raster-edit-preparation"),
    sourceId?: string,
  ) {
    return currentStudioEditablePageRasterContext(name, rasterRuntime, "page-filter",
      sourceId ? { sourceIds: [sourceId] } : undefined);
  }

  async function openStudioFilter(kind: StudioFilterKind, initialDraft?: StudioFilterDraft) {
    if (studioFilterPreparationBusy) {
      announceDrawingShortcut("현재 페이지 필터 미리보기를 준비하고 있어요");
      return;
    }
    if (selected?.type === "image" && selected.adjustmentLayer) {
      openSelectedLayerAdjustments();
      announceDrawingShortcut("보정 레이어의 필터 관리에서 효과를 추가하거나 편집하세요.");
      return;
    }
    // Keyboard commands can bypass menu intent; fetch the dialog alongside raster preparation.
    preloadStudioFilterDialog();
  const selectedAnimated = selected?.type === "image" &&
    (selected.isAnimatedGif || (selected.frames?.length ?? 0) > 1);
  const directImageTarget = selected?.type === "image" &&
    !selectedImageMutationLocked &&
    !isEffectivelyHidden(selected, groups) &&
    !selectedAnimated;
    if (directImageTarget) {
      if (timelinePlaying) {
        setError("타임라인 재생을 멈춘 뒤 선택 이미지에 필터를 적용해 주세요.");
        return;
      }
      // Selection replay publishes to the owner-scoped ref before React exposes the next render.
      // Capture that event-time authority so opening a filter from the menu on the same frame does
      // not silently degrade an inside/outside request into a whole-image-only dialog.
      const selectionAtOpen = pixelSelRef.current;
      setStudioFilterPreview(null);
      studioFilterSessionIdRef.current += 1;
      setStudioFilterSession({
        id: studioFilterSessionIdRef.current,
        target: "image",
        elementId: selected.id,
        kind,
        ...(initialDraft?.kind === kind ? { initialDraft } : {}),
        ...(selectionAtOpen && isSelectionUsable(selectionAtOpen)
          ? { selection: selectionAtOpen }
          : {}),
      });
      return;
    }
    disarmAllPixelTools();
    setTool("select");
    if (!prepareStudioDocumentReplacement("필터 미리보기를 준비", { flushPending: true })) return;

    const mutationTicket = captureStudioMutationTicket();
    const historyIndex = pagesHiRef.current;
    const pageId = currentPageIdRef.current;
    const layerScopedFilter = studioSelectedFilterLayerId !== undefined;
    const layerName = layerScopedFilter
      ? "필터 · 선택 레이어"
      : "필터 · 현재 페이지 합성";
    const runId = ++studioFilterPreparationRunIdRef.current;
    studioFilterPreparationAbortRef.current?.abort();
    const controller = new AbortController();
    studioFilterPreparationAbortRef.current = controller;
    setStudioFilterSession(null);
    setStudioFilterPreview(null);
    setStudioFilterPreparationBusy(true);
    setError(null);
    announceDrawingShortcut(
      layerScopedFilter
        ? "선택한 레이어만 필터 미리보기로 준비하고 있어요"
        : "선과 레이어를 필터 미리보기로 준비하고 있어요",
    );

    try {
      const rasterRuntime = await import("./render/studio-raster-edit-preparation");
      const { resolveStudioRasterEditReason } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      if (runId !== studioFilterPreparationRunIdRef.current || controller.signal.aborted) return;
      const initialContext = currentStudioFilterPageRasterContext(layerName, rasterRuntime, studioSelectedFilterLayerId);
      const planned = rasterRuntime.planStudioEditableRasterCopy(initialContext.input);
      if (!planned.ok) throw new Error(resolveStudioRasterEditReason(planned.reason));
      const rendered = await rasterRuntime.renderStudioEditableRasterCopy(
        planned.plan,
        renderStudioVectorReference,
        {
          rasterExecutionBackend: "offscreen-worker",
          signal: controller.signal,
        },
      );
      if (
        runId !== studioFilterPreparationRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex ||
        currentPageIdRef.current !== pageId ||
        !canApplyStudioMutation(mutationTicket)
      ) return;
      const latestContext = currentStudioFilterPageRasterContext(layerName, rasterRuntime, studioSelectedFilterLayerId);
      if (!rasterRuntime.isStudioEditableRasterCopyPlanCurrent(planned.plan, latestContext.input)) {
        throw new Error(t("studio.hostStatus.filterPreviewPageChanged", "필터 미리보기 준비 중 페이지가 바뀌었어요. 최신 화면에서 다시 시도해 주세요."));
      }
      const image = {
        ...rasterRuntime.materializeStudioEditableRasterCopy({
          plan: planned.plan,
          rendered,
          newId: uid(),
        }),
        ...(layerScopedFilter && selected?.groupId ? { groupId: selected.groupId } : {}),
        filterPageComposite: !layerScopedFilter,
        noClip: true,
      } satisfies ImageEl & El;
      studioFilterSessionIdRef.current += 1;
      setStudioFilterSession({
        id: studioFilterSessionIdRef.current,
        target: "page-composite",
        elementId: image.id,
        image,
        plan: planned.plan,
        mutationTicket,
        pageId,
        historyIndex,
        kind,
        ...(initialDraft?.kind === kind ? { initialDraft } : {}),
      });
      announceDrawingShortcut(
        layerScopedFilter
          ? "원본 레이어를 보존한 선택 레이어 필터 미리보기를 열었어요"
          : "원본을 보존한 페이지 필터 미리보기를 열었어요",
      );
    } catch (filterError) {
      if (controller.signal.aborted || runId !== studioFilterPreparationRunIdRef.current) return;
      const { resolveStudioRasterEditErrorFromCause } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      setError(filterError instanceof Error
        ? (resolveStudioRasterEditErrorFromCause(filterError) ?? filterError.message) : t("studio.hostStatus.filterPreviewPrepareFailed", "현재 페이지의 필터 미리보기를 준비하지 못했어요."));
    } finally {
      if (runId === studioFilterPreparationRunIdRef.current) {
        studioFilterPreparationAbortRef.current = null;
        setStudioFilterPreparationBusy(false);
      }
    }
  }

  async function createEditableRasterCopyForInspector(
    resumeToolId?: StudioRasterToolId,
    options?: {
      readonly sourceIds?: readonly string[];
      readonly layerName?: string;
    },
  ) {
    if (studioFilterPreparationBusy) {
      announceDrawingShortcut("편집용 래스터 복사본을 준비하고 있어요");
      return;
    }
    disarmAllPixelTools();
    setTool("select");
    if (!prepareStudioDocumentReplacement("편집용 래스터 복사본을 준비", { flushPending: true })) {
      return;
    }
    const resumePlan = resumeToolId
      ? resolveStudioRasterToolResumePlan(resumeToolId)
      : null;
    const layerScoped = Boolean(options?.sourceIds?.length);

    const mutationTicket = captureStudioMutationTicket();
    const historyIndex = pagesHiRef.current;
    const pageId = currentPageIdRef.current;
    const layerName = options?.layerName
      ?? (layerScoped ? "선택 레이어 편집 복사본" : "편집용 래스터 복사본");
    const runId = ++studioFilterPreparationRunIdRef.current;
    studioFilterPreparationAbortRef.current?.abort();
    const controller = new AbortController();
    studioFilterPreparationAbortRef.current = controller;
    studioRasterRetouchPreparationRef.current = resumePlan?.kind === "arm-retouch"
      ? { runId, tool: resumePlan.retouchTool }
      : null;
    setStudioFilterPreparationBusy(true);
    setError(null);
    announceDrawingShortcut(
      layerScoped
        ? "선택한 레이어만 원본 보존 래스터로 준비하고 있어요"
        : "원본을 보존하며 편집용 래스터 복사본을 준비하고 있어요",
    );

    try {
      const rasterRuntime = await import("./render/studio-raster-edit-preparation");
      const { resolveStudioRasterEditReason } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      if (runId !== studioFilterPreparationRunIdRef.current || controller.signal.aborted) return;
      const layerOptions = options?.sourceIds?.length
        ? { sourceIds: options.sourceIds }
        : undefined;
      const initialContext = currentStudioEditablePageRasterContext(
        layerName,
        rasterRuntime,
        "pixel-selection",
        layerOptions,
      );
      const planned = await rasterRuntime.prepareAndRenderStudioEditableRasterCopy(
        initialContext.input,
        prepareStudioVectorReferenceExport,
        renderPreparedStudioVectorReference,
        { rasterExecutionBackend: "offscreen-worker", signal: controller.signal },
      );
      if (!planned.ok) throw new Error(resolveStudioRasterEditReason(planned.reason));
      const rendered = planned.rendered;
      if (
        runId !== studioFilterPreparationRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex ||
        currentPageIdRef.current !== pageId ||
        !canApplyStudioMutation(mutationTicket)
      ) return;
      const latestContext = currentStudioEditablePageRasterContext(
        layerName,
        rasterRuntime,
        "pixel-selection",
        layerOptions,
      );
      const composite = {
        ...rasterRuntime.materializeStudioEditableRasterCopy({
          plan: planned.plan,
          rendered,
          newId: uid(),
        }),
        noClip: true,
      } satisfies ImageEl & El;
      const applied = rasterRuntime.applyStudioEditableRasterCopy({
        plan: planned.plan,
        current: latestContext.input,
        composite,
        destinationElements: latestContext.destinationElements,
      });
      if (!applied.ok) throw new Error(resolveStudioRasterEditReason(applied.reason));
      if (
        runId !== studioFilterPreparationRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex ||
        currentPageIdRef.current !== pageId ||
        !canApplyStudioMutation(mutationTicket)
      ) return;
      let rasterCopyCommitted = false;
      // Keep the prepared target, its selection authority and the resumed retouch arm in one
      // observable commit. Splitting them makes Konva draw the full Stage once for the document and
      // again for selection/tool state before the pending first gesture can be replayed.
      flushSync(() => {
        rasterCopyCommitted = commit(applied.elements, undefined, pageId);
        if (!rasterCopyCommitted) return;
        expectStudioRasterImagePresentation({ elementId: composite.id, src: composite.src });
        if (resumePlan?.kind === "activate-selection") {
          pixelSelectionAutoTargetRef.current = composite.id;
        } else if (resumePlan?.kind === "start-crop") {
          cropAutoTargetRef.current = composite.id;
        }
        resetPixelSelectionHistoryState(composite.id, null);
        setMarqueeIds((current) => current.length === 0 ? current : []);
        setSelectedId(composite.id);
        setPixelForceCircle(false);
        setPixelTool(null);
        setError(null);
        if (resumePlan?.kind === "arm-retouch") {
          if (resumePlan.retouchTool === "smudge") setSmudgeActive(true);
          else if (resumePlan.retouchTool === "dodge-burn") setDodgeBurnActive(true);
          else if (resumePlan.retouchTool === "wet-mix") setWetMixActive(true);
          else setLiquifyActive(true);
        }
      });
      if (!rasterCopyCommitted) return;
      if (resumePlan?.kind === "arm-retouch") {
        attachPendingRasterRetouchTarget(runId, {
          frame: {
            x: composite.x,
            y: composite.y,
            width: composite.width,
            height: composite.height,
            rotation: composite.rotation,
          },
          id: composite.id,
        });
      }
      const scopeLabel = layerScoped ? "선택 레이어 복사본" : "페이지 합성본";
      if (!resumePlan) {
        announceDrawingShortcut(
          layerScoped
            ? "선택 레이어 원본은 숨겨 보존하고 편집 복사본을 선택했어요"
            : "원본은 숨겨 보존하고 편집용 래스터 복사본을 선택했어요",
        );
        return;
      }
      switch (resumePlan.kind) {
        case "arm-retouch":
          openInspectorRoute(
            { primary: "properties", image: "retouch" },
            isMobile ? "props" : null,
          );
          announceDrawingShortcutRef.current(
            resumePlan.retouchTool === "smudge"
              ? `${scopeLabel}에서 혼합(스머지)을 시작해요`
              : resumePlan.retouchTool === "dodge-burn"
                ? `${scopeLabel}에서 닷지/번을 시작해요`
                : resumePlan.retouchTool === "wet-mix"
                  ? `${scopeLabel}에서 혼색 브러시를 시작해요`
                  : `${scopeLabel}에서 리퀴파이를 시작해요`,
          );
          return;
        case "start-crop":
          setCropRect(initialCropRect());
          openInspectorRoute(
            resumePlan.inspectorRoute,
            isMobile ? "props" : null,
          );
          announceDrawingShortcut(
            layerScoped
              ? "선택 레이어 자르기 경계를 조절하세요"
              : "페이지 합성본의 자르기 경계를 조절하세요",
          );
          return;
        case "activate-selection":
          applyPixelSelectionActivation(resumePlan.selectionTool);
          openInspectorRoute(
            { primary: "properties", image: "retouch" },
            isMobile ? "props" : null,
          );
          announceDrawingShortcut(`${scopeLabel}에서 픽셀 선택을 시작해요`);
          return;
        case "open-inspector":
          openInspectorRoute(
            resumePlan.inspectorRoute,
            isMobile ? "props" : null,
          );
          if (resumePlan.toolId === "heal") setHealCloneTool("heal");
          else if (resumePlan.toolId === "clone-stamp") setHealCloneTool("clone");
          else if (resumePlan.toolId === "history-brush") setHistoryPanelOpen(true);
          announceDrawingShortcut(
            resumePlan.nextRequirement === "make-pixel-selection"
              ? "페이지 합성본에서 먼저 편집할 픽셀 영역을 선택하세요"
              : resumePlan.nextRequirement === "pick-clone-source"
                ? "Alt(Option)+클릭으로 복구·복제 소스를 먼저 지정하세요"
                : resumePlan.nextRequirement === "pick-history-source"
                  ? "작업 내역에서 히스토리 브러시 소스를 선택하세요"
                  : resumePlan.nextRequirement === "move-puppet-pin"
                    ? "퍼펫 핀을 놓고 움직여 변형을 시작하세요"
                    : "마스크 패널에서 새 마스크 작업을 선택하세요",
          );
          return;
        case "no-automatic-resume":
          announceDrawingShortcut(
            "편집용 래스터 복사본을 준비했어요. 적용할 세부 작업을 선택하세요",
          );
          return;
      }
    } catch (preparationError) {
      if (controller.signal.aborted || runId !== studioFilterPreparationRunIdRef.current) return;
      if (pendingRasterRetouchGestureRef.current?.runId === runId) {
        clearPendingRasterRetouchGesture();
      }
      const { resolveStudioRasterEditErrorFromCause } = await import("./status-i18n/studio-producer-error-i18n-exports-raster");
      setError(preparationError instanceof Error
        ? (resolveStudioRasterEditErrorFromCause(preparationError) ?? preparationError.message) : t("studio.hostStatus.editRasterPrepareFailed", "편집용 래스터 복사본을 준비하지 못했어요."));
    } finally {
      if (runId === studioFilterPreparationRunIdRef.current) {
        studioFilterPreparationAbortRef.current = null;
        setStudioFilterPreparationBusy(false);
      }
      if (studioRasterRetouchPreparationRef.current?.runId === runId) {
        studioRasterRetouchPreparationRef.current = null;
      }
      if (
        pendingRasterRetouchGestureRef.current?.runId === runId
        && pendingRasterRetouchTargetRef.current === null
      ) {
        clearPendingRasterRetouchGesture();
      }
    }
  }
  // Menu wiring is declared before the rare-action hooks below. These tiny forwarding seams keep
  // the original hoisted command contract without pulling the full export/archive bodies back into
  // this interaction coordinator.
  function handleCopyToClipboard() {
    return rasterExportOrchestration.handleCopyToClipboard();
  }
  function handleExportProject() {
    return projectArchiveOrchestration.handleExportProject();
  }
  function handleExportProjectArchive() {
    return projectArchiveOrchestration.handleExportProjectArchive();
  }
  function handleImportProject(event: React.ChangeEvent<HTMLInputElement>) {
    return projectArchiveOrchestration.handleImportProject(event);
  }
  function handleImportProjectArchive(event: React.ChangeEvent<HTMLInputElement>) {
    return projectArchiveOrchestration.handleImportProjectArchive(event);
  }
  const createAdjustmentLayer = useStudioAdjustmentLayerCommands({
    getElements: () => (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find((page) => page.id === currentPageIdRef.current)?.elements ?? elements,
    prepare: () => !pendingStrokeCommitsRef.current || flushPendingStrokeCommitsRef.current(),
    width: canvasW, height: canvasH, commit, isDrawing: canvasEditingGestureIsOwned,
    canMutate: () => !masterEditMode && !collaborationAccessRef.current.locked && !activeSurfaceReviewLocked,
    select: (id) => { setSelectedId(id); setMarqueeIds([]); activatePrimaryCanvasTool("select"); },
    closeMenu: () => setMenu(null), setError,
  });
  const { openSmartShapeEditor, smartShapeDialog } = useStudioSmartShapeEditing({
    elements, selectedId, currentPageId: () => currentPageIdRef.current,
    isDrawing: canvasEditingGestureIsOwned,
    isLocked: (stroke) => collaborationAccessRef.current.locked || isEffectivelyLocked(stroke, groups) || activeSurfaceReviewLocked,
    captureTicket: captureStudioMutationTicket, canApply: canApplyStudioMutation, commit,
    select: (id) => { setSelectedId(id); setMarqueeIds([]); },
    closeMenu: () => setMenu(null), setError,
    onApplied: (stroke) => {
      // Correction confirmation and the first control-point gesture can occur back-to-back. Flush selection plus node-edit ownership before the dialog yields focus so that an immediate
      // pointerdown cannot fall through to the blank-canvas selection clearer.
      flushSync(() => {
        activatePrimaryCanvasTool("select");
        setNodeEditTool("move", stroke.id);
      });
      announceDrawingShortcut(stroke.smartShape ? "도형을 확정했어요. 캔버스의 점을 끌어 편집하세요." : "원래 자유선을 복원했어요.");
    },
  });
  // 메뉴 항목 onSelect 클로저가 참조하는 에디터 핸들러의 안정 번들 — 그룹 배열 useMemo가
  // 렌더마다 무효화되지 않게 하고, 이벤트 시점엔 항상 최신 클로저를 호출한다.
  const studioMainMenuActions = useStudioStableHandlers({
    createAdjustmentLayer, openSmartShapeEditor, activatePrimaryCanvasTool, addPage, addText, announceDrawingShortcut, clearSelectionForEdit,
    copySelectedElements, cutSelectedElements, deselectForEdit, disarmAllPixelTools, duplicateSelected, enterCanvasOnlyMode, fitCanvasToWidth,
    handleCopyToClipboard, handleExportProject, handleExportProjectArchive, handleSave, invertSelectionForEdit, openBrushLibraryFromMenu,
    openBrushPresetBrowserFromMenu, openBrushStudioFromMenu, openImagePastePicker, openNaturalMediaBrushesFromMenu, openPixelSelectionTransform,
    openSelectedLayerAdjustments, openSelectedLayerCrop, openSelectedLayerMask, openStudioFilter, openFeatureTutorial,
    pasteStudioElementsFromClipboard, requestBrushPackImportFromMenu, redo, reorder, removeSelected, restoreSavedStudioView, rotateCanvasView,
    resetCanvasViewRotation, saveCurrentStudioView, sendCurrentPageToCompareReview, selectAllForEdit, setActualPixelView, setColorBlindPreview,
    setStudioUiDensity, showAllLocallyHiddenLayers, toggleAdvancedFill, toggleCanvasRulers: studioCanvasRulerHandlers.toggleCanvasRulers,
    toggleFullscreen, toggleGrayscaleView, toggleHorizontalCanvasView, togglePerspectiveGuideView, toggleSelectedClippingMask,
    toggleStudioQuickAccessPalette, undo,
  });

  // 메뉴 그룹 표시용 원시값 — elements/history/selection 객체 대신 불리언만 deps 로 삼아
  // 정착 커밋·선택 변경마다 메뉴바 memo 자식이 재렌더되지 않게 한다.
  const menuDocumentEmpty = elements.length === 0;
  const menuHasElementSelection = Boolean(selected || marqueeIds.length > 0);
  const menuHasSingleElementSelection = Boolean(selectedId && marqueeIds.length === 0);
  const menuHasPixelSelection = isSelectionUsable(pixelSel);
  const menuHasPixelEditing = Boolean(pixelTool || pixelSel);
  const {
    undoDisabled: menuEditUndoDisabled, redoDisabled: menuEditRedoDisabled, cutDisabled: menuEditCutDisabled,
    copyDisabled: menuEditCopyDisabled, pasteDisabled: menuEditPasteDisabled, selectAllDisabled: menuEditSelectAllDisabled,
    deselectDisabled: menuEditDeselectDisabled, invertSelectionDisabled: menuEditInvertDisabled,
    clearSelectionDisabled: menuEditClearDisabled, duplicateDisabled: menuEditDuplicateDisabled,
    reorderDisabled: menuEditReorderDisabled, cropLayerDisabled: menuEditCropDisabled,
  } = resolveStudioEditAvailability({
    historyIndex: pagesHi, scopedHistoryAvailability: collaborationDocumentLocked ? { undo: scopedHistory.canUndo(), redo: scopedHistory.canRedo() } : undefined,
    historyLength: pagesHistory.length,
    pendingCommitAvailable: hasPendingOverlayCommit,
    pendingUndoneAvailable: hasUndonePendingOverlay,
    sidecarUndoAvailable: studioHistorySidecarUndoAvailable,
    sidecarRedoAvailable: studioHistorySidecarRedoAvailable,
    documentEmpty: menuDocumentEmpty,
    hasElementSelection: menuHasElementSelection,
    hasSingleElementSelection: menuHasSingleElementSelection,
    hasPixelSelection: menuHasPixelSelection,
    hasPixelEditing: menuHasPixelEditing,
    pixelBusy,
    selectedImage: selected?.type === "image",
    rasterRetouchTargetAvailable,
    interactionLocked: timelapseCapturing,
    mutationLocked: activeSurfaceReviewLocked || timelapseCapturing,
    selectedContentMutationLocked: selectedContentMutationLocked || timelapseCapturing,
    masterEditMode,
  });
  const {
    menuSelectedAnimatedImage, studioDirectImageFilterTarget, studioFilterTargetLabel,
  } = deriveStudioFilterTargetPresentation({
    selected, selectedImageMutationLocked, groups, studioSelectedFilterLayerId,
  });
  // 획이 멎은 뒤 실제 합성 계획으로 문서의 가용성을 확인한다.
  const studioFilterSharedPage = Boolean(sharedDocument);
  const [studioFilterDocumentPreflightReason, setStudioFilterDocumentPreflightReason] =
    useState<string | null>(null);
  const studioFilterPreflightContextRef =
    useRef<typeof currentStudioFilterPageRasterContext | null>(null);
  useEffect(() => {
    // 컨텍스트 빌더는 렌더마다 새로 만들어지는 함수다. 아래 사전점검 효과의 deps 에 넣으면
    // 렌더마다 점검이 다시 예약되므로, 최신 빌더만 여기 담아 두고 점검은 문서 변화에만
    // 반응하게 한다. 효과 실행 순서상 이 갱신이 항상 먼저 끝난다.
    studioFilterPreflightContextRef.current = currentStudioFilterPageRasterContext;
  });
  useEffect(() => runStudioFilterPreflightEffect({
    studioDirectImageFilterTarget, viewTransformSuppressed, timelinePlaying, drawingRef,
    studioFilterPreflightContextRef, studioSelectedFilterLayerId, setStudioFilterDocumentPreflightReason,
  }), [
    activePage.id, activePage.hideMaster, activeSurfaceReviewLocked, bg, bgGrad, canvasH,
    collaborationDocumentLocked, elements, groups, localHiddenElementIds, masterEditMode,
    masterRenderEls, studioDirectImageFilterTarget, studioSelectedFilterLayerId,
    studioFilterSharedPage, timelinePlaying, viewTransformSuppressed, webtoonTheme,
  ]);
  const studioFilterUnavailableReason = studioFilterSessionBusyReason ?? (
    activeSurfaceReviewLocked ? t("studio.hostReason.filterReviewLocked", "검토 잠금을 해제한 뒤 필터를 적용하세요.")
    : studioFilterSharedPage && !studioDirectImageFilterTarget
      ? t("studio.hostReason.filterSharedPageCompositePending", "공동 작업 문서의 페이지 합성 필터는 준비 중이에요. 지금은 이미지 레이어를 선택해 필터를 적용하세요.")
    : masterEditMode && selected?.type !== "image"
      ? t("studio.hostReason.filterMasterSelectImageLayer", "마스터 편집에서는 필터를 적용할 이미지 레이어를 선택하세요.")
    : masterEditMode && selectedImageMutationLocked
      ? t("studio.hostReason.filterLayerLocked", "이미지와 상위 그룹의 잠금을 해제한 뒤 필터를 적용하세요.")
    : masterEditMode && menuSelectedAnimatedImage
      ? t("studio.hostReason.filterAnimatedImage", "애니메이션 이미지는 정적 프레임으로 만든 뒤 필터를 적용하세요.")
    : masterEditMode && selected && isEffectivelyHidden(selected, groups)
      ? t("studio.hostReason.filterHiddenImageLayer", "숨긴 이미지 레이어를 다시 표시한 뒤 필터를 적용하세요.")
    : studioFilterDocumentPreflightReason
  );
  const menuFilterDisabled = studioFilterPreparationBusy || studioFilterUnavailableReason !== null;
  const menuSharedNonOwnerSave = Boolean(sharedDocument && sharedDocument.role !== "owner");
  const menuHasSavedView = savedStudioView?.pageId === activePage.id;
  const menuHasLocallyHiddenLayers = localHiddenElementIds.size > 0;
  // Layer ▸ Mask/Clipping + Filter ▸ Adjustment Layer gating. Booleans, not the
  // element, so the menubar memo below survives selection-object churn.
  const menuClippingMaskActive = selected?.type !== "frame" && selected?.clipBelow === true;
  const menuClippingMaskDisabled =
    !menuHasSingleElementSelection || !selected || selected.type === "frame";
  const menuImageLayerSelected = selected?.type === "image";
  // §15.3 Help ▸ Current Tool Help. 캔버스 포인터를 실제로 쥔 도구를 카탈로그 명령
  // 하나로 환원한다 — 무장된 보조 도구가 기억된 기본 도구를 이긴다.
  const menuActiveToolCommandId = resolveStudioActiveToolCommandId({
    tool,
    drawMode,
    commentPlacementActive,
    cropActive: cropArmed,
    liquifyArmed,
    dodgeBurnArmed,
    wetMixArmed,
    smudgeArmed,
    quickMaskArmed,
    eyedropperArmed: eyedropperActive,
    quickShapeActive,
    pixelSelectionTool: pixelToolArmed ? (pixelTool === "quick-select" ? "wand" : pixelTool) : null,
  });
  // §15.3 rows whose feature shipped behind a panel and whose only door was the
  // 프로젝트 센터 sheet, the mobile-only tool belt or an inspector tab. Bundled
  // here so the composition below stays a projection: `bindStudioMainMenu
  // SurfaceActions` is a name-for-name map, so the menu can only reach a surface
  // this page already opens somewhere else.
  const studioMainMenuSurfaceActions =
    useStudioStableHandlers<StudioMainMenuSurfaceHandlerBundle>(buildStudioMainMenuSurfaceActions({
      activatePixelSelectionToolFromInspector, setRightPanelOpenWithOverride, workspacePersistenceRef,
      persistStudioWorkspaceState, enterQuickMask, commitQuickMask, setTimelineOpen,
      openFrameAnimationForSelected, setOnionSkin, setAnimaticTimelineOpen, setCommentsOpen,
      setTeamPanelOpen, setPageReviewOpen, setCheckpointPanelOpen: (v) => setCheckpointPanelOpen(v), setWriterRoomOpen,
      setStoryboardGridOpen, setScrollPreviewOpen, setContinuityOpen, setProductionBibleOpen,
      setWebtoonAssistantOpen, setAiSuperSuiteOpen, sendCurrentPageToCompareReview, setQuickStartOpen,
      setPublishPackageOpen, setPublishPreflightOpen, setAssetRightsAuditOpen, openAutoActions: () => openAutoActions(),
      openInspectorRoute,
      applyWebtoonCanvasPreset: (presetId) => applyMagicResizePreset(studioWebtoonCanvasMagicResizePresetForId(presetId)),
      setShowGrid, setShowWebtoonGuides,
      toggleEraseToIntersectionMode, setDialogueBatchOpen, setDialogueTranslateOpen, setPixelArtMode,
      insertStudioStickyNote, setSilkGenerativeSpec, changeStudioSymmetryType, openHybridDccWorkspace,
      announceDrawingShortcut, openCharacterShaperFromMenu, openBackground3dFromMenu,
    }));
  // 무장된 픽셀 선택 도구를 메뉴가 읽는 단일 문자열로 환원한다. 원형 마퀴는
  // `ellipse` + forceCircle 조합이고 색 범위는 별도 플래그라, 라디오 체크 표시를
  // 항목마다 재계산하지 않도록 여기서 한 번만 정규화한다.
  const menuPixelSelectionTool: StudioPixelSelectionToolId | null = resolveStudioMenuPixelSelectionTool(
    colorRangePickActive, pixelTool, pixelForceCircle
  );
  const menuCommandBarVisible = workspacePersistence.state.liveLayout.commandBar?.visible !== false;
  const studioMainMenuSurfaceState = useMemo<StudioMainMenuSurfaceState>(
    () => deriveStudioMainMenuSurfaceState({
      pixelSelectionTool: menuPixelSelectionTool, quickMaskActive, animationTimelineOpen: timelineOpen,
      onionSkinEnabled: onionSkin.enabled, documentCommentsOpen: commentsOpen, canvasGridVisible: showGrid,
      webtoonGuidesVisible: showWebtoonGuides, vectorEraseToIntersection: eraseToIntersection,
      commandBarVisible: menuCommandBarVisible, masterEditMode, pixelArtEnabled: pixelArtMode.enabled,
    }),
    [commentsOpen, eraseToIntersection, masterEditMode, menuCommandBarVisible, menuPixelSelectionTool, onionSkin.enabled, pixelArtMode.enabled, quickMaskActive, showGrid, showWebtoonGuides, timelineOpen],
  );
  const studioMainMenuGroups = useMemo(
    () =>
      buildStudioMainMenuGroups({
        state: {
          ...studioMainMenuSurfaceState,
          sharedNonOwnerSave: menuSharedNonOwnerSave,
          saving,
          collaborationDocumentLocked, scopedDraftSaveAvailable: scopedDraftSaveState.available, scopedPendingSaveConfirmation: scopedDraftSaveState.pendingConfirmation,
          hasWorkId: Boolean(workId),
          projectArchiveBusy,
          projectBackupUnavailableReason,
          interchangeImportBusy: interchangeImportBusy || psdImportBusy,
          psdImportBusy: psdImportBusy || interchangeImportBusy,
          edit: {
            undoDisabled: menuEditUndoDisabled,
            redoDisabled: menuEditRedoDisabled,
            cutDisabled: menuEditCutDisabled,
            copyDisabled: menuEditCopyDisabled,
            pasteDisabled: menuEditPasteDisabled,
            selectAllDisabled: menuEditSelectAllDisabled,
            deselectDisabled: menuEditDeselectDisabled,
            invertSelectionDisabled: menuEditInvertDisabled,
            clearSelectionDisabled: menuEditClearDisabled,
            duplicateDisabled: menuEditDuplicateDisabled,
            reorderDisabled: menuEditReorderDisabled,
            cropLayerDisabled: menuEditCropDisabled,
          },
          filterDisabled: menuFilterDisabled,
          filterUnavailableReason: studioFilterUnavailableReason,
          viewTransformSuppressed,
          canvasFlipH,
          canvasRotation,
          fullscreen: isFullscreen,
          canvasRulersVisible: showRulers,
          colorVisionMode: colorBlindPreview,
          referencePanelOpen,
          pageSequenceOpen,
          hasSavedView: menuHasSavedView,
          perspectiveRulerActive,
          hasLocallyHiddenLayers: menuHasLocallyHiddenLayers,
          quickAccessPaletteOpen,
          quickAccessPaletteLoading,
          canvasWideMode: !visibleLeftPanelOpen && !visibleRightPanelOpen,
          leftPanelOpen,
          rightPanelOpen,
          visibleLeftPanelOpen,
          visibleRightPanelOpen,
          presentationPanelsHidden,
          lastFilterDraft: lastStudioFilterDraft,
          clippingMaskActive: menuClippingMaskActive,
          clippingMaskDisabled: menuClippingMaskDisabled,
          imageLayerSelected: menuImageLayerSelected,
          activeToolCommandId: menuActiveToolCommandId,
        },
        // Name-for-name delegation; it carries no browser state, so it lives in
        // the pure layer (`studio-main-menu-editor-bindings.ts`).
        editor: bindStudioMainMenuEditorActions(studioMainMenuActions),
        ui: {
          ...bindStudioMainMenuSurfaceActions(studioMainMenuSurfaceActions),
          openExportDownload: () => {
            setProjectActionsOpen(false);
            setExportMenuOpen(true);
          },
          requestProjectImport: () => {
            if (!projectImportInputRef.current) {
              setError(t("studio.hostStatus.projectImportInputNotReady", "프로젝트 가져오기 입력을 아직 준비하지 못했어요. 잠시 후 다시 시도해 주세요."));
              return;
            }
            projectImportInputRef.current.click();
          },
          requestInterchangeImport: () => {
            if (!interchangeImportInputRef.current) {
              setError(t("studio.hostStatus.oraImportInputNotReady", "ORA/CBZ/WILL 가져오기 입력을 아직 준비하지 못했어요. 잠시 후 다시 시도해 주세요."));
              return;
            }
            interchangeImportInputRef.current.click();
          },
          requestPsdImport: () => {
            if (!psdImportInputRef.current) {
              setError(t("studio.hostStatus.psdImportInputNotReady", "PSD 가져오기 입력을 아직 준비하지 못했어요. 잠시 후 다시 시도해 주세요."));
              return;
            }
            psdImportInputRef.current.click();
          },
          openProjectTools: () => {
            setExportMenuOpen(false);
            setProjectActionsOpen(true);
          },
          toggleHistoryPanel: () => setHistoryPanelOpen((current) => !current),
          openAppSettings: (tab) => {
            if (tab) setAppSettingsInitialTab(tab);
            setAppSettingsOpen(true);
          },
          openStudioMenu: setMenu,
          openAssetMenu: () => { preloadStudioAssetToolPopoverBody(); setMenu("asset"); },
          createAdjustmentLayer: studioMainMenuActions.createAdjustmentLayer,
          requestImageInsert: () => editMenuImageInputRef.current?.click(),
          openMannequinPoser: () => setMannequinPoserOpen(true),
          openReferencePanel: () => {
            preloadStudioReferencePanel();
            setReferencePanelOpen(true);
          },
          stepZoom: (direction) =>
            setZoom((current) => stepStudioViewZoom(current, direction)),
          toggleReferencePanel: () => {
            preloadStudioReferencePanel();
            setReferencePanelOpen((current) => !current);
          },
          togglePageSequence: () => setPageSequenceOpen((current) => !current),
          openProductionInsights: () => setProductionInsightsOpen(true),
          collapseSidePanels: () => {
            setLeftPanelOpenWithOverride(false);
            setRightPanelOpenWithOverride(false);
          },
          expandSidePanels: () => {
            setLeftPanelOpenWithOverride(true);
            setRightPanelOpenWithOverride(true);
          },
          toggleCanvasWideMode,
          openToolsCompanion: () => openStudioToolsCompanionForMenu({
            ensureRuntime: ensureStudioToolsCompanionRuntime,
            runtimeRef: companionRuntimeRef,
            windowRef: companionWindowRef,
            announce: studioMainMenuActions.announceDrawingShortcut,
            workId,
            t,
          }),
          toggleQuickAccessPalette: studioMainMenuActions.toggleStudioQuickAccessPalette,
          toggleLeftPanel: () => setLeftPanelOpenWithOverride((current) => !current),
          toggleRightPanel: () => setRightPanelOpenWithOverride((current) => !current),
          openShortcuts: () => setShortcutsOpen(true),
          selectDrawMode: (mode) => studioMainMenuActions.activatePrimaryCanvasTool("draw", mode),
          correctCurrentStroke: studioMainMenuActions.openSmartShapeEditor,
          enableSmartShape: () => {
            studioMainMenuActions.activatePrimaryCanvasTool("draw", "pen");
            setQuickShapeActive(true);
          },
          activateTransformTool: studioMainMenuActions.openPixelSelectionTransform,
          openImageAdjustments: studioMainMenuActions.openSelectedLayerAdjustments,
          openLayerMask: studioMainMenuActions.openSelectedLayerMask,
          openBrushPresetBrowser: studioMainMenuActions.openBrushPresetBrowserFromMenu,
          openBrushStudio: studioMainMenuActions.openBrushStudioFromMenu,
          openBrushLab: () => navigate(studioBrushLabHref(location.pathname)),
          openBrushLibrary: studioMainMenuActions.openBrushLibraryFromMenu,
          requestBrushPackImport: studioMainMenuActions.requestBrushPackImportFromMenu,
          openNaturalMediaBrushes: studioMainMenuActions.openNaturalMediaBrushesFromMenu,
        },
        t,
      }),
    [
      canvasFlipH,
      canvasRotation,
      collaborationDocumentLocked, scopedDraftSaveState.available, scopedDraftSaveState.pendingConfirmation,
      colorBlindPreview,
      companionRuntimeRef, companionWindowRef, ensureStudioToolsCompanionRuntime,
      isFullscreen,
      lastStudioFilterDraft,
      leftPanelOpen, location.pathname,
      presentationPanelsHidden,
      menuActiveToolCommandId,
      menuClippingMaskActive,
      menuClippingMaskDisabled,
      menuImageLayerSelected,
      menuEditClearDisabled,
      menuEditCopyDisabled,
      menuEditCropDisabled,
      menuEditCutDisabled,
      menuEditDeselectDisabled,
      menuEditDuplicateDisabled,
      menuEditInvertDisabled,
      menuEditPasteDisabled,
      menuEditRedoDisabled,
      menuEditReorderDisabled,
      menuEditSelectAllDisabled,
      menuEditUndoDisabled,
      menuFilterDisabled,
      studioFilterUnavailableReason,
      menuHasLocallyHiddenLayers,
      menuHasSavedView,
      menuSharedNonOwnerSave, navigate,
      pageSequenceOpen,
      perspectiveRulerActive,
      projectArchiveBusy,
      projectBackupUnavailableReason,
      interchangeImportBusy,
      psdImportBusy,
      quickAccessPaletteLoading,
      quickAccessPaletteOpen,
      referencePanelOpen,
      rightPanelOpen,
      visibleLeftPanelOpen,
      visibleRightPanelOpen,
      saving,
      setZoom,
      showRulers,
      studioMainMenuActions,
      viewTransformSuppressed,
      studioMainMenuSurfaceActions,
      studioMainMenuSurfaceState,
      setAppSettingsInitialTab,
      setAppSettingsOpen,
      setLeftPanelOpenWithOverride,
      setRightPanelOpenWithOverride,
      toggleCanvasWideMode,
      t,
      workId,
    ],
  );
  const quickActionsDisabledActions = useMemo(
    () => deriveStudioQuickActionsDisabledSet({
      hi, historyLength: history.length, masterEditMode, collaborationDocumentLocked,
      selected, marqueeIdsLength: marqueeIds.length, activePageMutationLocked, selectedImageMutationLocked,
    }),
    [hi, masterEditMode, collaborationDocumentLocked, history.length, selected, marqueeIds.length, activePageMutationLocked, selectedImageMutationLocked]
  );
  const quickAccessCommandAvailability: StudioQuickAccessCommandAvailability =
    deriveStudioQuickAccessCommandAvailability({
      disabledActions: quickActionsDisabledActions, saving, collaborationDocumentLocked,
      scopedDraftSaveAvailable: scopedDraftSaveState.available, advancedFillBusy,
      advancedFillUnsupportedReason, activePageMutationLocked, selected, pixelSel,
      pixelBusy, selectedImageMutationLocked, viewTransformSuppressed,
    });
  const quickAccessCatalog: readonly StudioQuickAccessCommandMeta[] =
    quickAccessIntegration?.buildStudioQuickAccessCommandCatalog(
      quickAccessCommandAvailability,
    ) ?? [];

  function executeStudioQuickAccessCommand(commandId: string): void {
    runStudioExecuteQuickAccessCommand({
      commandId, catalog: quickAccessCatalog, integration: quickAccessIntegration, announceDrawingShortcut,
      executeQuickAction, saveDraft: () => { void handleSave("draft"); },
      openSmartShapeEditor, openPixelSelectionTransform,
    });
  }
  const openStudioQuickActionsAt = useCallback((anchor: { x: number; y: number }): void => {
    setQuickActionsAnchor(anchor);
    setMobileSheet(null);
    setMenu(null);
    setColorWheelOpen(false);
    setQuickAccessPaletteOpen(false);
    setQuickActionsOpen(true);
  }, [setMobileSheet]);

  function openStudioQuickActionsAtCanvasPointer(): void {
    runStudioOpenQuickActionsAtCanvasPointer({ stage: stageRef.current, openAt: openStudioQuickActionsAt });
  }

  // 모바일 한 손 모드에서 엄지 메뉴 트리거 자체를 DOM 순서로 좌/우 끝에 옮긴다.
  // flex-row-reverse를 쓰지 않아 보이는 순서와 키보드/스위치 제어 순서가 항상 일치한다.
  // useMemo: 모바일 독 memo 자식 prop 안정성 — 클로저가 stable setter만 사용한다.
  const mobileQuickActionsButton: ReactNode = useMemo(() => (
    <button
      type="button"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        openStudioQuickActionsAt({
          // 트리거가 좌우 끝으로 이동해도 방사형 메뉴는 화면 중앙 기준으로 열어 모든 슬롯을 안전 영역에 둔다.
          x: globalThis.innerWidth / 2,
          y: rect.top + rect.height / 2,
        });
      }}
      aria-haspopup="menu"
      aria-expanded={quickActionsOpen}
      aria-label={workspaceControlSide === "left" ? bi("엄지 메뉴 · 왼쪽", "Thumb menu · Left") : bi("엄지 메뉴 · 오른쪽", "Thumb menu · Right")}
      className={mobileBarBtn(quickActionsOpen)}
    >
      <Command
        size={STUDIO_ICON_SIZE.nav}
        strokeWidth={STUDIO_ICON_STROKE}
        aria-hidden
        className={studioChromeIconClass({ tone: "default" })}
      />
      <span>{bi("엄지 메뉴", "Thumb menu")}</span>
    </button>
  ), [openStudioQuickActionsAt, quickActionsOpen, workspaceControlSide]);

  const rasterExportOrchestration = useStudioRasterExportOrchestration({
    activePage, pages, masterElements: master.elements, getMasterElements: () => captureCommitRef.current.master.elements,
    getDocumentGeneration: () => studioRevisionProjectGenerationRef.current,
    getImageExportScopeKey: () => JSON.stringify([autosaveKey, currentPageIdRef.current, collaborationAccessRef.current.accessGeneration, studioProjectDocumentSessionScopeRef.current]),
    currentPageId, masterEditMode, exportTransparent, exportFormat, exportScale, effectiveScale: effScale, pageGrade, title, sourceWorkId: workId,
    exportRevision: loadedWork?.revision ?? sharedDocument?.revision ?? studioRevisionProjectGenerationRef.current,
    ensureSharedDocumentAvailableForExport, ensureWatermarkLoaded, captureReadyStageForPage, preserveStudioViewBeforeCapture, setExportMenuOpen,
    setSelectedId, selectedId, setMasterEditMode, setIsExporting, setError, setCurrentPageId,
  });
  const {
    handleDownload, exportCurrentPageToRasterInterchange, exportCurrentPageImageAssets, handleDownloadAll,
    handleCapturePagesForPreset, handleCapturePagesForIndices, handleExportPresetSlices,
  } = rasterExportOrchestration;

  // 게시 패키지 조립·검증·ZIP 다운로드는 export/studio-publish-package-export.ts 로 추출(B-04).
  // 가드(공동 문서·busy·캡처 완결성·목적지 재검증) 순서는 추출 모듈이 그대로 소유한다.
  async function executePublishPackageExport() {
    await runExecuteStudioPublishPackageExport({
      title, tagsText, publishAiUsage, publishAiDisclosure,
      commentThreads: studioCommentViewDocument.threads, pages, currentPageId,
      episodeTitle: writerRoom.stages["episode-outline"].title || title,
      effectivePublishPackageSettings, publishPackagePlan, publishPackageExportBusy,
      publishCompliance, aiProvenance, ensureSharedDocumentAvailableForExport, ensureWatermarkLoaded,
      handleCapturePagesForPreset, currentPublishPackageCreditsText,
      setPublishPackageExportStatus, setPublishPackageExportProgress, setPublishPackageExportBusy,
      setPublishPackageOpen, setPublishPreflightOpen, setError,
    });
  }

  // 타임랩스 — pagesHi를 히스토리 인덱스로 스크러빙하며 각 단계를 캡처한다. 고정 sleep 대신
  // historyIndex까지 포함한 실제 React/Konva commit을 기다리고, 끝나면 원래 페이지·히스토리로 복구한다.
  async function captureTimelapseStep(historyIndex: number, targetWidth: number): Promise<MotionCutImage> {
    return runStudioCaptureTimelapseStep({
      historyIndex, targetWidth, pagesHistory, currentPageId, effScale,
      setPagesHi, setCurrentPageId, captureReadyStageForHistoryPage,
      pageNotFoundMessage: t("studio.hostStatus.timelapsePageNotFound", "타임랩스로 캡처할 페이지를 찾을 수 없어요."),
    });
  }

  function handleTimelapseRecordingStart() {
    runStudioTimelapseRecordingStart({
      invalidateAdvancedFillWork, clearAdvancedFillTapGesture, setAdvancedFillActive,
      timelapseOriginalHiRef, pagesHi, timelapseOriginalPageIdRef, currentPageId,
      timelapseOriginalMasterEditModeRef, masterEditMode, setMasterEditMode,
      preserveStudioViewBeforeCapture, setTimelapseCapturing,
    });
  }

  function handleTimelapseRecordingEnd() {
    runStudioTimelapseRecordingEnd({
      setPagesHi, timelapseOriginalHiRef, timelapseOriginalPageIdRef,
      setCurrentPageId, setMasterEditMode, timelapseOriginalMasterEditModeRef, setTimelapseCapturing,
    });
  }

  // 현재 페이지 → 벡터 SVG 직렬화(요소 데이터 필요라 여기서 조립). 다운로드·고지는 내보내기 패널이 담당.
  async function exportCurrentPageToSvg(): Promise<SvgExportResult> {
    return runStudioExportCurrentPageToSvg({
      ensureSharedDocumentAvailableForExport,
      sharedDocRequiredError: hostErrorText("studio.hostError.sharedDocRequiredSvg", "공동 문서를 불러온 뒤 SVG로 내보낼 수 있어요."),
      elements, canvasH, canvasW, bg, bgGrad, exportTransparent, groups, webtoonTheme,
    });
  }

  async function exportCurrentPageToVectorPdf(): Promise<import("./export/studio-vector-pdf-product").StudioVectorPdfExportResult> {
    return runStudioExportCurrentPageToVectorPdf({
      ensureSharedDocumentAvailableForExport,
      sharedDocRequiredError: hostErrorText("studio.hostError.sharedDocRequiredVectorPdf", "공동 문서를 불러온 뒤 벡터 PDF로 내보낼 수 있어요."),
      handleCapturePagesForPreset, activePage, title,
      captureCreateFailedMessage: t("studio.hostStatus.vectorPdfCaptureCreateFailed", "벡터 PDF용 현재 페이지 캡처를 만들지 못했어요."),
    });
  }

  async function exportCurrentPageToInkMl(): Promise<StudioInkMlExportResult> {
    return runStudioExportCurrentPageToInkMl({
      ensureSharedDocumentAvailableForExport,
      sharedDocRequiredError: hostErrorText("studio.hostError.sharedDocRequiredInkMl", "공동 문서를 불러온 뒤 InkML로 내보낼 수 있어요."),
      activePage,
    });
  }

  async function exportCurrentPageToWillV1(): Promise<StudioWillV1PageExportResult> {
    if (!ensureSharedDocumentAvailableForExport()) {
      throw new Error(hostErrorText("studio.hostError.sharedDocRequiredWill", "공동 문서를 불러온 뒤 WILL v1으로 내보낼 수 있어요."));
    }
    const pageGroups = activePage.groups ?? EMPTY_LAYER_GROUPS;
    const drawElements = activePage.elements.filter(
      (element): element is DrawEl =>
        element.type === "draw" && !isEffectivelyHidden(element, pageGroups),
    );
    const snapshot = { width: canvasW, height: canvasH, title, elements: drawElements };
    const { exportStudioPageToWillV1 } = await loadStudioWillExportModule();
    return exportStudioPageToWillV1(snapshot);
  }

  // 현재 페이지 → 요소별 레이어를 가진 PSD. exportPagePsd 는 숨김 요소를 스스로 거르지 않으므로
  // (숨긴 요소는 렌더 시점에 Konva 노드 자체가 없어 캡처가 불가능 — 모듈 JSDoc 계약) 여기서
  // isEffectivelyHidden 기준으로 미리 걸러 넘긴다.
  async function exportCurrentPageToPsd(): Promise<PsdExportResult> {
    if (!ensureSharedDocumentAvailableForExport()) {
      throw new Error(hostErrorText("studio.hostError.sharedDocRequiredPsd", "공동 문서를 불러온 뒤 PSD로 내보낼 수 있어요."));
    }
    const originalMasterEditMode = masterEditMode;
    setSelectedId(null);
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    hideStrokeGuide();
    setIsExporting(true);
    try {
      const { exportPagePsd } = await loadStudioPsdExportModule();
      let capturedPage = activePage;
      const stage = await captureReadyStageForPage(activePage, (page) => { capturedPage = page; });
      const pageGroups = capturedPage.groups ?? EMPTY_LAYER_GROUPS;
      const visible = capturedPage.elements.filter(
        (element) => !isEffectivelyHidden(element, pageGroups)
      );
      return await exportPagePsd(
        stage,
        visible as unknown as PsdExportEl[],
        studioPageCanvasWidth(capturedPage),
        capturedPage.canvasH,
        effScale,
        {
          scale: exportScale,
          background: { color: capturedPage.bg, gradient: capturedPage.bgGrad },
          pageGrade: capturedPage.grade,
          groups: pageGroups,
        }
      );
    } finally {
      setMasterEditMode(originalMasterEditMode);
      setIsExporting(false);
    }
  }

  // 사전검사 보고서·패키지 manifest 다운로드도 export/studio-publish-package-export.ts 소유(B-04).
  async function downloadPublishPreflightReport() {
    await runDownloadStudioPublishPreflightReport({
      title, publishProfile, pages, publishAiUsage, publishAiDisclosure, publishPreflightProvenance,
      commentThreads: studioCommentViewDocument.threads, plannedReleaseItems: releaseSchedule.items.length,
      importedAnalyticsRecords: publicationAnalytics.records.length, publishPreflightResult,
      publishComplianceResult, ensureSharedDocumentAvailableForExport,
    });
  }

  async function downloadPublishPackageManifest() {
    await runDownloadStudioPublishPackageManifest({
      title, publishPackagePlan, ensureSharedDocumentAvailableForExport,
    });
  }

  async function downloadAiPublicSummary(summary: unknown) {
    const { runStudioDownloadAiPublicSummary } = await import("./cuttoon-edit/studio-host-async-actions");
    await runStudioDownloadAiPublicSummary({ summary, title, ensureSharedDocumentAvailableForExport });
  }

  function currentStudioProjectSnapshot(options: {
    readonly pendingStrokeCommits?: { readonly pageId: string; readonly strokes: readonly DrawEl[] } | null;
    readonly recoveredMasterStroke?: DrawEl | null;
  } = {}): StudioProjectSnapshot {
    return buildStudioCurrentProjectSnapshot({
      pendingStrokeCommits: options.pendingStrokeCommits, recoveredMasterStroke: options.recoveredMasterStroke,
      defaultPendingStrokeCommits: pendingStrokeCommitsRef.current, pagesHistory: pagesHistoryRef.current,
      historyIndex: pagesHiRef.current, fallbackPages: pages,
      isPendingStrokeDurable: (stroke) => !selectedGpuStrokeRequiresFinalReceipt(stroke.id) || hasExactSelectedGpuFinalReceipt(stroke.id),
      buildSnapshot: buildCurrentStudioProjectFileSnapshot,
    });
  }

  const reviewCapture = useStudioReviewCaptureHost({
    studioAuthUserId, workId, captureStudioMutationTicket, canApplyStudioMutation, collaborationAccessRef,
    editorMountedRef, studioRevisionProjectGenerationRef, drawingRef, pendingStrokeCommitsRef, flushPendingStrokeCommitsRef,
    available: loggedIn && workHydrated && !sourceHydrationPending && !documentReloadRequired
      && !collaborationReadOnly && !workHydrationFailed && !workHydrationUnsupportedFormat,
    getSnapshot: currentStudioProjectSnapshot, canvasWidth: canvasW, scopedAvailable: loggedIn && workHydrated && !sourceHydrationPending && !documentReloadRequired && !workHydrationFailed && !workHydrationUnsupportedFormat,
    isDurableMask: (surfaceId) => (studioCrdtDocumentRef.current?.getRasterOperationLog(surfaceId) ?? null) !== null,
    save: (status) => handleSave(status, { preserveEditor: true }),
    captureAll: () => handleCapturePagesForPreset("all"),
    reviewHandoff: {
      search: location.search,
      getCurrentPageId: () => currentPageIdRef.current,
      hasActivePointer: () => Boolean(requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession()),
      select: selectCommentEditorTarget,
    },
  });

  // The empty-dependency page lifecycle listeners below call through this ref, so every render
  // supplies the latest document/scope snapshot without reinstalling global handlers. This is a
  // best-effort durable recovery request; normal editing still uses the debounced autosave.
  persistPendingStrokeEmergencyAutosaveRef.current = (reason, stablePagesOverride) => {
    const pendingBatch = pendingStrokeCommitsRef.current;
    const activeRecovery = readActiveStrokeLifecycleRecovery();
    const recoveredActiveStroke = activeRecovery.recovery.action === "recover"
      ? activeRecovery.recovery.pending.strokes.at(-1) ?? null
      : null;
    const effectivePendingBatch = recoveredActiveStroke && !activeRecovery.recoveringMaster
      ? activeRecovery.recovery.action === "recover"
        ? activeRecovery.recovery.pending
        : pendingBatch
      : pendingBatch;
    const receiptEligiblePendingStrokes = effectivePendingBatch?.strokes.filter((stroke) => (
      !selectedGpuStrokeRequiresFinalReceipt(stroke.id)
      || hasExactSelectedGpuFinalReceipt(stroke.id)
    )) ?? [];
    const durableEffectivePendingBatch = effectivePendingBatch
      && receiptEligiblePendingStrokes.length > 0
      ? { pageId: effectivePendingBatch.pageId, strokes: receiptEligiblePendingStrokes }
      : null;
    const recoveredActiveStrokeEligible = recoveredActiveStroke
      && (
        !selectedGpuStrokeRequiresFinalReceipt(recoveredActiveStroke.id)
        || hasExactSelectedGpuFinalReceipt(recoveredActiveStroke.id)
      )
      ? recoveredActiveStroke
      : null;
    const effectiveMasterStrokeCandidate =
      activeRecovery.recoveringMaster && recoveredActiveStrokeEligible
        ? recoveredActiveStrokeEligible
        : lifecycleMasterStrokeRecoveryRef.current;
    const effectiveMasterStroke = effectiveMasterStrokeCandidate
      && (
        !selectedGpuStrokeRequiresFinalReceipt(effectiveMasterStrokeCandidate.id)
        || hasExactSelectedGpuFinalReceipt(effectiveMasterStrokeCandidate.id)
      )
      ? effectiveMasterStrokeCandidate
      : null;
    const pendingFingerprint = composeStudioEmergencyPendingFingerprint({
      durablePendingBatch: durableEffectivePendingBatch,
      masterStrokeId: effectiveMasterStroke?.id ?? null,
      activePendingFingerprint: recoveredActiveStrokeEligible
        ? studioActiveStrokeRecoveryFingerprint(recoveredActiveStrokeEligible)
        : "",
    });
    const hasDirtyPendingState =
      pendingFingerprint !== studioLifecycleDurablePendingFingerprintRef.current;
    const hasDirtyStableState =
      studioRevisionProjectGenerationRef.current
      > studioLifecycleDurableGenerationRef.current;
    if (!hasDirtyPendingState && !hasDirtyStableState) return;
    // Initial contact admission is closed before a stroke exists. This gate permanently retires
    // after the first ready commit/navigation; it must not discard later accepted input.
    const initialWriteAllowed = initialRecoveryAdmission.captureWrite(autosaveKey);
    if (!initialWriteAllowed()) return;
    if (!workHydrated || collaborationDocumentLocked) return;
    if (autosaveDocumentLeaseRef.current?.role === "follower") return;
    // A shared route must carry the exact hydrated revision. Treating a not-yet-hydrated work as
    // local would create a recovery that can never pass shared compatibility checks.
    if (workId && !sharedDocument) return;
    try {
      const savedAt = new Date().toISOString();
      const snapshot = currentStudioProjectSnapshot({
        pendingStrokeCommits: durableEffectivePendingBatch,
        recoveredMasterStroke: effectiveMasterStroke,
      });
      const stablePages = stablePagesOverride
        ? [...stablePagesOverride] as PageState[]
        : resolveStudioDurableProjectPages({
            pagesHistory: pagesHistoryRef.current,
            historyIndex: pagesHiRef.current,
            fallbackPages: pages,
            pendingStrokeCommits: null,
          }).pagesList as PageState[];
      const basePayload: StudioAutosavePayload = {
        ...snapshot,
        savedAt,
        // The lifecycle builder projects the batch itself so its receipt can distinguish stable
        // state from still-deferred vector data. Read the latest ref-backed history, not the render.
        pagesList: stablePages,
        ...(workId && sharedDocument
          ? { sourceWorkId: workId, sourceRevision: sharedDocument.revision }
          : {}),
      };
      const emergency = createStudioLifecycleEmergencyAutosave({
        payload: basePayload,
        pending: durableEffectivePendingBatch
          ? {
              pageId: durableEffectivePendingBatch.pageId,
              strokes: durableEffectivePendingBatch.strokes,
            }
          : null,
        reason,
        savedAt,
        documentScope:
          workId && sharedDocument
            ? { kind: "shared", workId, revision: sharedDocument.revision }
            : { kind: "local" },
      });
      if (emergency.ok) {
        const snapshotSeq = autosaveMonotonicGateRef.current.issueSnapshotSeq(autosaveKey);
        const savedPageId = activePage.id, savedPageLabel = pageDisplayName(activePage, activePageIndex);
        const emergencyGeneration = studioRevisionProjectGenerationRef.current;
        const durableWrites: Promise<"opfs-journal" | "sqlite-fallback">[] = [];
        const sessionPromise = autosaveOpfsSessionRef.current;
        if (sessionPromise) {
          durableWrites.push(sessionPromise.then(async (session) => {
            if (!session) throw new Error("OPFS autosave authority is unavailable");
            if (!initialWriteAllowed()) throw new Error("Initial recovery write was not admitted");
            if (!autosaveMonotonicGateRef.current.admitOpfsDispatch(autosaveKey, snapshotSeq)) throw createStudioAutosaveSupersededError();
            const receipt = await session.write(emergency.payload);
            return receipt.authority;
          }));
        }
        const sqlitePromise = autosaveSqliteStoreRef.current;
        if (sqlitePromise) {
          durableWrites.push(sqlitePromise.then(async (acquiredSqlite) => {
            // persist 경로를 우회하는 옆문 ②. follower 탭의 pagehide 저장이 더 늦은 savedAt 으로 선행 탭 문서를 덮는 포크 방지.
            const applyLeadership = autosaveLeadershipGuardRef.current;
            const sqlite = applyLeadership ? applyLeadership(acquiredSqlite, autosaveDocumentLeaseRef.current) : acquiredSqlite;
            if (!sqlite) throw new Error("SQLite autosave authority is unavailable");
            if (!initialWriteAllowed()) throw new Error("Initial recovery write was not admitted");
            if (!autosaveMonotonicGateRef.current.admitSqliteDispatch(autosaveKey, snapshotSeq)) throw createStudioAutosaveSupersededError();
            await sqlite.write(autosaveKey, emergency.payload, { mode: "emergency" });
            return "sqlite-fallback" as const;
          }));
        }
        const durabilityAttempt = durableWrites.length > 0
          ? Promise.any(durableWrites)
          : Promise.reject(new Error("OPFS journal and SQLite autosave authorities are unavailable"));
        void durabilityAttempt
          .then((authority) => {
            if (!initialWriteAllowed() || !autosaveMonotonicGateRef.current.admitDurableReceipt(autosaveKey, snapshotSeq)) return;
            studioLifecycleDurableGenerationRef.current = Math.max(studioLifecycleDurableGenerationRef.current, emergencyGeneration);
            studioLifecycleDurablePendingFingerprintRef.current = pendingFingerprint;
            noteStudioSaveSucceeded(authority);
            saveSyncStore.noteDurableReceipt({
              savedAtMs: Date.parse(savedAt) || Date.now(),
              authority,
              sequence: null,
              revision: null,
              generation: emergencyGeneration,
              snapshotSeq,
              pendingFingerprint,
              savedPageId,
              savedPageLabel,
            });
          })
          .catch((cause: unknown) => {
            if (!initialWriteAllowed() || !autosaveMonotonicGateRef.current.isLatestIssued(autosaveKey, snapshotSeq) || isStudioAutosaveSupersededFailure(cause)) return;
            if (studioAutosaveDocumentBusy(cause) && autosaveDocumentLeaseRef.current?.role === "leader" && editorMountedRef.current) {
              setAutosaveRetryNonce((current) => current + 1);
            }
            if (studioAutosaveDocumentBusy(cause)) return;
            // The exact payload remains in the current tab's memory. Do not advance either durable
            // frontier until an OPFS/SQLite receipt exists, and make the loss of durability visible.
            reportStudioSaveAuthorityDegraded(cause);
            void reportStudioAutosaveFailure(cause);
            saveSyncStore.noteFailure(Date.now());
            console.error("Pending stroke emergency autosave failed:", cause);
          });
      }
    } catch (cause) {
      // pagehide/unmount must stay non-blocking. Keep a diagnostic for development without
      // throwing during browser teardown, where React cannot safely surface an error banner.
      console.error("Pending stroke emergency autosave failed:", cause);
    }
  };

  function applyStudioProjectSnapshotWithPreparedDocuments(
    projectData: StudioProjectFile,
    normalizeReleaseSchedule: (value: unknown) => StudioReleaseSchedule,
    normalizeWriterRoomDocument: (value: unknown) => StudioWriterRoomDocument,
    publicationAnalyticsDocument: StudioPublicationAnalyticsDocument,
  ): boolean {
    if (!editorMountedRef.current) return false;
    if (documentSaveInFlightRef.current) {
      setError(t("studio.hostStatus.savingProjectSwitchBlocked", "저장 중에는 프로젝트를 교체할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요."));
      return false;
    }
    if (collaborationAccessRef.current.locked) {
      setError(collaborationLockMessage());
      return false;
    }
    if (!prepareStudioDocumentReplacement("프로젝트를 교체")) return false;
    setSharedDocumentNotice(null);
    const restoredPages = projectData.pagesList as PageState[];
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
    );
    const currentPages = currentHistory[currentHistoryIndex] ?? pages;
    const workAssetReason = studioWorkAssetDocumentSourceTransitionReason(
      currentPages,
      restoredPages
    );
    if (workAssetReason) {
      setError(workAssetReason);
      return false;
    }
    // 정본 JSON을 가져오면 교체가 끝난 뒤 해당 파일의 메타데이터를 다시 연결한다.
    cancelPendingMobileSheet();
    studioProjectDocumentSessionRef.current = null;
    resetDocumentPreviews();
    // 히스토리에 새 페이지 상태를 추가해 JSON/복구 지점 복원도 ⌘Z 흐름과 충돌하지 않게 한다.
    const appended = appendStudioPagesHistorySnapshot(
      currentHistory,
      currentHistoryIndex,
      restoredPages
    );
    invalidatePendingRetainedRedo();
    recordStudioHistoryTransition({
      mutationKind: "project.replace",
      previousPages: currentPages,
      nextPages: restoredPages,
      previousHistoryIndex: currentHistoryIndex,
      nextHistoryIndex: appended.historyIndex,
    });
    pagesHistoryRef.current = appended.history;
    pagesHiRef.current = appended.historyIndex;
    recordStudioHistoryJournalPages(1, appended.historyIndex);
    noteStudioHistoryRetention(appended);
    setPagesHistory(appended.history);
    setPagesHi(appended.historyIndex);
    setCurrentPageId(
      restoredPages.some((page) => page.id === projectData.currentPageId)
        ? projectData.currentPageId!
        : restoredPages[0].id
    );
    setTitle(projectData.title);
    setDescription(projectData.description);
    setTagsText(projectData.tagsText);
    setWebtoonTheme(projectData.webtoonTheme);
    setPanelGutter(projectData.panelGutter);
    const publishPack = normalizeStudioPublishPackSettings(projectData.publishPack);
    setPublishProfile(publishPack.profile);
    setPublishAiUsage(publishPack.aiUsage);
    setPublishAiDisclosure(publishPack.disclosure);
    setPublishCompliance(publishPack.compliance);
    setPublishPackageSettings(publishPackageSettingsFromPack(projectData.publishPack));
    setPublishPackageCredits(publishPackageCreditsFromPack(projectData.publishPack));
    setMaster(normalizeDocumentMaster(projectData.master) as DocumentMaster<El>);
    hydrateStudioSidecarDocuments({
      characterBible: normalizeStudioCharacterBible(projectData.characterBible),
      writerRoom: normalizeWriterRoomDocument(projectData.writerRoom),
    });
    setAiProvenance(
      recoverInterruptedStudioAiOperations(
        normalizeStudioAiProvenanceDocument(projectData.aiProvenance)
      )
    );
    setStudioComments(normalizeStudioCommentsDocument(projectData.comments));
    setReleaseSchedule(normalizeReleaseSchedule(projectData.releaseSchedule));
    setPublicationAnalytics(publicationAnalyticsDocument);
    setReferenceBoard(normalizeStudioReferenceBoardDocument(projectData.referenceBoard));
    setScenarioImageReferenceDocumentState(
      hydrateStudioAiImageReferenceDocument(projectData.aiImageReferences),
    );
    return true;
  }

  async function applyStudioProjectSnapshot(projectData: StudioProjectFile): Promise<boolean> {
    const mutationTicket = captureStudioMutationTicket();
    const [
      { normalizeStudioReleaseSchedule },
      { normalizeStudioWriterRoomDocument },
      publicationAnalyticsDocument,
    ] = await Promise.all([
      loadStudioReleaseScheduleRuntime(),
      loadStudioWriterRoomRuntime(),
      normalizeStudioPublicationAnalyticsDeferred(projectData.publicationAnalytics),
    ]);
    if (!canApplyStudioMutation(mutationTicket)) return false;
    return applyStudioProjectSnapshotWithPreparedDocuments(
      projectData,
      normalizeStudioReleaseSchedule,
      normalizeStudioWriterRoomDocument,
      publicationAnalyticsDocument,
    );
  }

  const {
    checkpointPanelOpen, setCheckpointPanelOpen, checkpoints, checkpointError, saveNamedCheckpoint, createNamedCheckpoint,
    restoreNamedCheckpoint, removeNamedCheckpoint,
  } = useStudioCheckpoints({
    checkpointKey,
    pages,
    ensureSharedDocumentAvailableForExport,
    currentStudioProjectSnapshot,
    applyStudioProjectSnapshot,
    undo,
  });

  const [serverRevisions, setServerRevisions] = useState<WorkRevisionSummary[]>([]);
  const [serverRevisionLoading, setServerRevisionLoading] = useState(false);
  const [serverRevisionError, setServerRevisionError] = useState<string | null>(null);
  const serverRevisionRequestRef = useRef(0);
  useEffect(() => runStudioLoadServerRevisionsEffect({
    checkpointPanelOpen, workId, studioAuthUserId, serverCurrentRevision,
    sharedDocumentRole: sharedDocument?.role, loggedIn, serverRevisionRequestRef,
    currentStudioDocumentScopeRef, editorMountedRef, setServerRevisions,
    setServerRevisionError, setServerRevisionLoading,
    loadFailedMessage: () => translateNow("studio.hostStatus.serverRevisionsLoadFailed", "서버 버전 목록을 불러오지 못했어요."),
  }), [
    checkpointKey, checkpointPanelOpen, currentStudioDocumentScopeRef, editorMountedRef,
    loggedIn, serverCurrentRevision, sharedDocument?.role, studioAuthUserId, workId,
  ]);

  async function openOwnerFxPanel() {
    await runStudioOpenOwnerFxPanel({
      loadedWork, sharedDocument, workId, studioAuthUserId, fxPanelLoading, ownerDetailAbortRef,
      currentStudioDocumentScopeRef, editorMountedRef, setFxPanelOpen, setFxPanelLoading,
      setLoadedWork, setError,
      loadFailedMessage: t("studio.hostStatus.animationFxLoadFailed", "애니메이션 연출을 불러오지 못했어요."),
    });
  }

  async function reloadServerRevisions() {
    await runStudioReloadServerRevisions({
      workId, studioAuthUserId, serverCurrentRevision, sharedDocumentRole: sharedDocument?.role,
      loggedIn, serverRevisionRequestRef, serverRevisionAbortRef, currentStudioDocumentScopeRef,
      editorMountedRef, setServerRevisions, setServerRevisionError, setServerRevisionLoading,
      loadFailedMessage: t("studio.hostStatus.serverRevisionsLoadFailed", "서버 버전 목록을 불러오지 못했어요."),
    });
  }

  async function restoreServerRevision(
    revision: WorkRevisionSummary,
    comparedBaseRevision: number
  ): Promise<boolean> {
    const { restoreStudioServerRevision } = await loadChunkWithReloadRecovery(
      () => import("./workspace/server-revision-restore-controller"),
      "StudioServerRevisionRestoreController"
    );
    return restoreStudioServerRevision({
      revision,
      comparedBaseRevision,
      workId,
      studioAuthUserId,
      serverCurrentRevision,
      sharedDocumentRole: sharedDocument?.role ?? null,
      serverRevisionLoading,
      autosaveKey,
      documentSaveInFlightRef,
      studioRevisionProjectGenerationRef,
      sharedDocumentRestoreAbortRef,
      currentStudioDocumentScopeRef,
      editorMountedRef,
      isAsyncScopeCurrent: isStudioEditorAsyncScopeCurrent,
      isCuttoonSourceFormat: isStudioCuttoonSourceFormat,
      saveNamedCheckpoint,
      markStudioDocumentChanged,
      captureStudioMutationTicket,
      canApplyStudioMutation,
      lockStudioMutationsNow,
      applyStudioProjectSnapshot,
      reloadServerRevisions,
      setLoadedWork,
      setSharedDocumentScope,
      setDocumentReloadRequired,
      setServerRevisionLoading,
      setServerRevisionError,
      setHasAutosave,
      setAutosaveRestoreBlockedReason,
      setAutosaveChecked,
    });
  }

  const {
    openAutoActions, changeAutoActionScope, changeAutoActionSelectedPages, importAutoActionJson, exportAutoActionJson,
    planAutoAction, executeAutoAction, cancelAutoAction,
  } = createStudioAutoActionsController({
    autoActionSet,
    autoActionScope,
    autoActionPlan,
    autoActionBusy,
    pages,
    currentPageId,
    autoActionAbortRef,
    setAutoActionsOpen,
    setAutoActionError,
    setAutoActionStatus,
    setAutoActionSet,
    setAutoActionScope,
    setAutoActionSelectedPageIds,
    setAutoActionPlan,
    setAutoActionBusy,
    setAutoActionProgress,
    saveNamedCheckpoint,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    commitPages,
    setError,
  });

  // 스튜디오 프로젝트 내보내기 (.json). 새 파일은 버전·문서 식별자·revision을 명시한
  // canonical envelope이고, 불러오기는 과거 raw v1/v2 JSON도 계속 지원한다.
  const filterMaskSurfaceArchiveDependencies = buildStudioFilterMaskArchiveDependencies({
    workId, authorizedWorkAssetScopeId, studioCrdtDocument, studioCrdtDocumentReady,
  });
  const projectArchiveOrchestration = useStudioProjectArchiveOrchestration({
    workId, remixId, currentPageId, title, isMobile, projectArchiveBusy, sharedDocumentRevision: sharedDocument?.revision ?? null,
    projectDocumentSessionScopeKey: studioProjectDocumentSessionScopeKey, revisionProjectGenerationRef: studioRevisionProjectGenerationRef,
    projectDocumentSessionRef: studioProjectDocumentSessionRef, ensureSharedDocumentAvailableForExport, ensureProjectBackupAvailable,
    prepareDocumentForExport: async () => (await loadStudioCaptureReadinessRuntime()).flushStudioDocumentInkForExport({
      drawingRef, drawingPointerTransportRef, pendingStrokeCommitsRef,
      flushPendingStrokes: () => flushSync(() => flushPendingStrokeCommitsRef.current()),
    }),
    currentStudioProjectSnapshot, filterMaskSurfaceArchiveDependencies, loadStudioReleaseScheduleRuntime,
    normalizeStudioPublicationAnalyticsDeferred, captureStudioMutationTicket, canApplyStudioMutation, applyStudioProjectSnapshot,
    applyStudioProjectSnapshotWithPreparedDocuments, requestStudioVrmProjectArchiveUseContext, setProjectArchiveBusy, setProjectArchiveStatus,
    setError,
  });

  const {
    cancelInterchangeImport, handleImportInterchangeArchive, handleImportPsd, dismissPendingInterchangeImport,
    applyPendingInterchangeImport,
  } = createLazyStudioInterchangeImportOrchestration({
    interchangeImportBusy,
    psdImportBusy,
    pages,
    activePage,
    master,
    isMobile,
    collaborationDocumentLocked,
    activePageMutationLocked,
    pendingInterchangeImport,
    interchangeImportChoice,
    willImportChoice,
    documentImportEpochRef,
    documentImportOperationRef,
    interchangeImportAbortRef,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    commitPages,
    setCurrentPageId,
    setError,
    setInterchangeImportBusy,
    setInterchangeImportStatus,
    setPsdImportBusy,
    setPsdImportStatus,
    setPendingInterchangeImport,
    setInterchangeImportChoice,
    setWillImportChoice,
    setProjectActionsOpen,
  });

  const pendingBrushDelete = pendingBrushDeletes.length > 0
    ? pendingBrushDeletes[pendingBrushDeletes.length - 1]
    : null;
  // 비다이렉트 초안 렌더(팬시 브러시·도형 드래그·입자 브러시 격리)는
  // StudioDraftPreviewLayers 가 스토어 구독으로 담당한다. 기본 펜 후보정은 별도 fixed-lag
  // head/tail 표면이 처리하므로 이 컴포넌트 본문에는 프레임당 재계산이 남지 않는다.
  // G10b stroke-pinned live ink(다이렉트 모드): 렌더러 소유권은 onStageDown 에서 스트로크 시작에
  // 한 번 결정되고, 이후 포인터 프레임은 scheduleDraft → flushDirectLiveDraft 가 React 렌더 없이
  // Konva batchDraw / WebGPU suffix 임페러티브 피드로만 흐른다. 따라서 이 선언적 strokes
  // prop 은 항상 비어 있으며(영수증 권한 경로는 캡처/커밋 핸드오프 전용으로 유지), 파인 중
  // 가시성은 pinnedVisible 이 담당한다.
  const webGpuPreviewStrokes: readonly StudioGpuStroke[] = EMPTY_STUDIO_GPU_STROKES;
  // GPU/DOM raster surfaces are axis-aligned today. Quarter-turn views fail closed to the
  // authoritative Konva Stage until the GPU viewport contract can carry rotation explicitly.
  const webGpuViewportSurface = useMemo(
    () => canvasRotation === 0
      ? planStudioWebGpuViewportSurface({
          documentWidth: canvasW, documentHeight: canvasH, documentScale: effScale,
          scrollLeft: scrollPos.left, scrollTop: scrollPos.top, viewportWidth: scrollPos.width,
          viewportHeight: scrollPos.height, flipX: canvasFlipH,
        })
      : null,
    [
      canvasFlipH,
      canvasH, canvasW,
      canvasRotation,
      effScale,
      scrollPos.height,
      scrollPos.left,
      scrollPos.top,
      scrollPos.width,
    ]
  );
  const webGpuPreviewAuthorized = deriveStudioWebGpuPreviewAuthorized({
    viewport: webGpuViewportSurface, authority: webGpuAuthority, strokes: webGpuPreviewStrokes,
    canvasWidth: canvasW, canvasHeight: canvasH,
  });
  const studioRasterOverlayElements: readonly StudioRasterOverlaySourceElement[] = useMemo(
    () => deriveStudioRasterOverlayElements({ elements, groups, masterEditMode }),
    [elements, groups, masterEditMode],
  );
  // The first product slice was idle/select-only; the M2 slice also admits the hand (pan) tool,
  // whose only chrome is a CSS cursor on the canvas host and whose live pan is fail-closed by the
  // synchronous scroll revocation above. Konva interaction planes such as brush cursors, rulers
  // and node handles still live inside the Stage; every state that shows one keeps its veto until
  // those planes move to a shared top overlay contract above the raster surface.
  //
  // M2b post-processing slice: the page grade CSS filter chain and the colour-vision preview are
  // applied on the shared [data-studio-post-processing-scope] wrapper that contains both the Konva
  // Stage and the DOM raster surface — colocation pinned by the source contract in
  // studio-raster-handoff-authority.test.ts — so handed-off pixels receive exactly the filters the
  // vector presentation receives and neither input needs a veto anymore. The vignette is the one
  // non-filter grade component: it renders as an overlay sibling OUTSIDE that wrapper, and the
  // z-indexed raster surface only stays beneath it while the wrapper forms a stacking context
  // (i.e. while some CSS filter is active). A vignette therefore still fails closed here.
  const studioRasterHandoffArmedToolActive =
    advancedFillArmed || pixelToolArmed || cropArmed || panelSplitArmed ||
    nodeEditArmed || bubbleShapeArmed || smudgeArmed || dodgeBurnArmed || wetMixArmed || liquifyArmed || healCloneArmed ||
    layerMaskPaintArmed || filterMaskPaintArmed || quickMaskArmed || historyBrushArmed || puppetWarpArmed;
  const studioRasterHandoffGates = useMemo(
    () => deriveStudioRasterHandoffGates({
      isExporting, saving, timelapseCapturing, masterEditMode, selectedId, marqueeIdsLength: marqueeIds.length,
      editingActive: editing !== null, tool, canvasRotation, eyedropperActive, timelinePlaying, marqueeActive,
      userGuidesLength: userGuides.length, armedToolActive: studioRasterHandoffArmedToolActive,
      pageGradeVignette: pageGrade.vignette, elements, groups, localHiddenElementIds,
    }),
    [isExporting, saving, timelapseCapturing, masterEditMode, selectedId, marqueeIds.length, editing, tool, canvasRotation, eyedropperActive, timelinePlaying, marqueeActive, userGuides.length, studioRasterHandoffArmedToolActive, pageGrade.vignette, elements, groups, localHiddenElementIds]
  );
  const {
    visibleDocumentRect: studioRasterVisibleDocumentRect, handoffBaseKey: studioRasterHandoffBaseKey,
  } = resolveStudioRasterHandoffProjection({
    enabled: STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED,
    projectVisibleDocumentRect: () => studioRasterVisibleDocumentRectFromViewport({
      viewport: webGpuViewportSurface,
      documentWidth: canvasW,
      documentHeight: canvasH,
      documentScale: effScale,
    }),
    createHandoffBaseKey: () => createStudioRasterHandoffBaseKey({
      pageId: activePage.id,
      documentWidth: canvasW,
      documentHeight: canvasH,
      elements: studioRasterOverlayElements,
      gates: studioRasterHandoffGates,
      viewport: webGpuViewportSurface,
    }),
  });
  const studioRasterHandoffBlocked =
    !STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED ||
    !authorizedWorkAssetScopeId || !studioCrdtDocument ||
    sourceHydrationPending || collaborationDocumentUnavailable ||
    webGpuViewportSurface === null || studioRasterVisibleDocumentRect === null;
  const studioRasterSurfaceId = `raster:${activePage.id}:ink`;
  const studioRasterAuthorizedLogSha256 = studioRasterServerAuthority.find(
    ({ surfaceId }) => surfaceId === studioRasterSurfaceId
  )?.logSha256 ?? null;
  const studioRasterHiddenOperationIds = useMemo(
    () => studioRasterAuthorizedOperationIds({
      candidate: studioRasterHandoffCandidate,
      currentBaseKey: studioRasterHandoffBaseKey,
      authorizedRasterLogSha256: studioRasterAuthorizedLogSha256,
      blocked: studioRasterHandoffBlocked,
    }),
    [
      studioRasterAuthorizedLogSha256,
      studioRasterHandoffBaseKey,
      studioRasterHandoffBlocked,
      studioRasterHandoffCandidate,
    ]
  );
  const studioRasterAuthorizedAuthorityKey = studioRasterHiddenOperationIds.size > 0
    ? studioRasterHandoffCandidate?.authorityKey ?? null
    : null;

  const studioLayerCompHandlers = buildStudioLayerCompHandlers({
    pendingStrokeCommitsRef, flushPendingStrokeCommitsRef, pagesHistoryRef, pagesHiRef, pages,
    currentPageIdRef, editorMountedRef, masterEditModeRef, documentSaveInFlightRef,
    collaborationAccessRef, activeSurfaceReviewLockedRef, commit, setError,
    captureStudioMutationTicket, canApplyStudioMutation, studioCrdtDocumentRef, studioLiveRoomRef,
    studioCrdtSceneRuntimeRef, beginLiveResourceEditAsync, studioLiveMutationGenerationRef,
    studioLiveHeldResourcesRef, endLiveResourceEdit, setPagesHistoryState,
    getStageDataUrl: () => stageRef.current?.toDataURL({ pixelRatio: 1 / Math.max(effScale, 0.25) }) ?? null, announceDrawingShortcut,
  });
  const studioInspectorAsideHandlers = useStudioStableHandlers<StudioInspectorAsideHandlers>({
    ...buildStudioInspectorAsideRestHandlers({
      activePageId: activePage.id, masterEditModeRef, collaborationDocumentLocked,
      activeSurfaceReviewLocked, elements, groups, commit, setSelectedId,
      announceDrawingShortcut, setTimelinePlaying,
      forwarded: {
      ...studioLayerCompHandlers, applyStudioAuthoringSource: studioAuthoringCommands.applySource, activateCanvasTool: activatePrimaryCanvasTool,
      activatePixelSelectionToolFromInspector, applyBuiltInBrushPreset, addAdvancedRuler, duplicateAdvancedRuler, addBubbleShapePointFromInspector,
      addFilterMask, addLayerGroup, addLayerMask, createLayerMaskFromSelection, addVanishingPointHandler, alignPerspectiveToEyeLevel, alignSelected,
      zoomToSelection, flipSelected, rotateSelectedQuarter, shearSelected, applyFigmaSelectionLayoutPatch, announceDrawingShortcut, applyBgPreset,
      onBrushEngineProgramsChange: setBrushEnginePrograms, applyContentAwareFill, extractPixelSelectionToLayer, applyCropToSelectedImage,
      applyDynamicsPreset, applyMagicResizePreset, applyPageGrade, applyPixelSelectionAdjust, applyPixelSelectionContentTransform,
      applySelectionFrameScale, applyPuppetWarpToSelectedImage, applySavedBrush, assignElementToGroup, changeInspectorLayout, clearHealCloneSource,
      clearPolyLassoDraft, captureStudioMutationTicket, canApplyStudioMutation, commit, commitCoalesced, createEditableRasterCopyForInspector,
      deleteFilterMask, deleteLayerMask, detachBubbleAnchor, disarmAllPixelTools, duplicateSelected, ensureRecentColorsLoaded,
      ensureWebtoonGuidesLoaded, fitBubbleToText, fitSelectedToFrame, handleLayerNavigatorAction, invertFilterMask, invertLayerMask,
      insertIsometricPrimitive, insertIsometricSolid, patchAdvancedRuler, moveVanishingPointById, previewVanishingPointById, setPerspectiveEyeLevelY,
      previewPerspectiveEyeLevelY, setPerspectiveLockHorizon, previewIsometricOrigin, commitIsometricOrigin, onColorizeSelected, onCancelColorize,
      onMinimapClick, onMinimapKeyDown, openFeatureTutorial, openImagePastePicker, openStudioLayerLift, openStudioFilter, patchEl, patchElCoalesced,
      finishPatchElCoalescing, requestInspectorColorSample, patchPageGrade, queueBrushDelete, regenerateTemplate, rememberColor, clearRecentColors,
      rememberEffectRecent, removeSelected, removeAdvancedRuler, removeBubbleShapePointFromInspector, removeVanishingPointHandler, reorder,
      resetIsometricOrigin, resetPageGrade, selectLayersFromNavigator, selectAdvancedRuler, setActiveAdvancedRuler, setBg, setBgGrad, setCanvasH,
      setPaperGrainKind, setPaperGrainVisible, applyPaperTintBackground, setDescription, setIsometricAngleDegClamped, setIsometricCellSizeClamped,
      previewIsometricAngleDegClamped, previewIsometricCellSizeClamped, setPanelGutter, setTagsText, setTitle, setWebtoonTheme, splitFrameSelected,
      startEditText, toggleAdvancedFill, toggleLiquifyTool, toggleSmudgeTool, toggleDodgeBurnTool, toggleWetMixTool, toggleBubbleAnchorPick,
      toggleEffectFavorite, toggleFilterMaskEnabled, toggleIsometricGridActive, toggleLayerMaskEnabled, toggleLocalHidden, toggleLayerSolo,
      updateAdvancedFillSettings,
    },
    }),
    addProceduralArtisticBrushRaster: (src, width, height, name, targetPageId, targetMasterEditMode) => {
      if (
        targetPageId !== activePage.id
        || targetMasterEditMode !== masterEditModeRef.current
        || collaborationDocumentLocked
        || activeSurfaceReviewLocked
      ) return false;
      return addRenderedImage(src, width, height, undefined, false, { name });
    },
    prepareNativeBrushDocumentConversion: createNativeBrushDocumentEditorPreparer({
      captureStudioMutationTicket, canApplyStudioMutation, editorMountedRef,
      documentSaveInFlightRef, collaborationAccessRef, activeSurfaceReviewLockedRef,
      drawingRef, pendingStrokeCommitsRef, pagesHistoryRef, pagesHiRef,
      currentPageIdRef, masterEditModeRef, documentWidth: canvasW,
      commit, setSelectedId, announceDrawingShortcut,
    }),
    applyBrushDefaultRestoreTransaction,
    changeDrawingPaletteLayout: setDrawingPaletteLayout,
    setDrawingPaletteDragging: changeDrawingPaletteDragging,
    openBrushCatalog: (trigger) => {
      if (isMobile) {
        setMobileSheet("draw");
        studioBrushCatalogHandlers.toggle(
          "mobile-sheet",
          mobileBrushDockButtonRef.current ?? trigger
        );
        return;
      }
      studioBrushCatalogHandlers.toggle("desktop-dock", trigger);
    },
  });

  const studioLeftToolRailHandlers = useStudioStableHandlers<StudioLeftToolRailHandlers>(
    buildStudioLeftToolRailHandlers({
      activatePrimaryCanvasTool, primaryToolActivatedRef, setTool, fitCanvasToWidth,
      presentationPanelsHidden, visibleLeftPanelOpen, visibleRightPanelOpen, toggleCanvasWideMode,
      openFrameAnimationForSelected, openPixelSelectionTransform, openSelectedLayerCrop,
      bg3dOpen, setBg3dOpen, setBg3dSeedTemplateId, setBg3dSeedPrimitiveKind, setBg3dInitialScene,
      setBg3dInitialDataUrl, setBg3dInitialElementId, selectedId: selected?.id ?? null,
      selectedBg3dEditSource, addBubble, addText, announceDrawingShortcut, clearPolyLassoDraft,
      commitAppSettings, disarmAllPixelTools, activatePixelSelectionToolFromInspector, setMenu,
      onPickImage, showQuickStart, yieldQuickStart, openInspectorRoute, isMobile,
      toggleAdvancedFill, toggleDodgeBurnTool, toggleWetMixTool, toggleLiquifyTool,
      togglePixelMarquee, toggleSmudgeTool, toggleStudioCommentPinPlacement,
    }),
  );

  const studioToolBeltContentHandlers = useStudioStableHandlers<StudioToolBeltContentHandlers>({
    activatePrimaryCanvasTool, openFrameAnimationForSelected,
    addBgScene, addBubble, addBuiltinRasterAsset, addCatalogElement, addEditableFrame,
    openStudioObjectInsert, addDiagonalSplit, addDialogueBubbles, addDialogueSuggestionToScript,
    addEmeresLibraryItem, addEmeresTemplate, addFocusLines, addFrame, addFxOverlay,
    addRenderedImage, insertSavedBg3dMaterial, addSceneTemplate,
    addSfxPreset, addSpeedLines, addSticker, addText, addTone,
    announceDrawingShortcut, applyAiAssistPresetPrompt,
    beginSourceInsert: () => {
      const ticket = captureStudioMutationTicket();
      const pageId = activePage.id;
      const initialElements = activeElementsRef.current;
      return bindSourceInsertion({
        current: () => canApplyStudioMutation(ticket) && currentPageIdRef.current === pageId
          && masterEditModeRef.current === masterEditMode && activeElementsRef.current === initialElements,
        color, center: spawnCenter, add: addEl, image: addRenderedImage,
      });
    },
    applyBrandKitFont,
    applyBrandKitLogo,
    applyCollage,
    applyMagicResizePreset, applyStudioArtboardSize,
    applyPanelLayout,
    applyStudioBackgroundFill,
    applyTemplate,
    beginTrackedStudioAiOperation,
    cancelSuggestDialogueLines,
    deleteClip,
    disarmAllPixelTools,
    ensureRecentColorsLoaded,
    enterCanvasOnlyMode,
    executeSuggestColorPalette,
    executeSuggestDialogueLines,
    fitCanvasToWidth,
    insertAiCompositionNote,
    insertClip,
    insertDialogueSuggestionToSelected,
    insertStockImage,
    onDeleteAsset,
    onDeleteSharedAsset,
    onReportSharedAsset,
    onGenerateAiBackground, onCancelAiBackground,
    onGenerateAiCharacter, onCancelAiCharacter, onCancelSuggestColorPalette,
    onGenerateAsset,
    onPickImage,
    onShareAsset,
    onUploadAsset, onSavedLocalAsset: () => { void loadAssetsList(); },
    onUseSharedAsset,
    openFeatureTutorial,
    openInspectorRoute,
    pendingTextAiProviderContext,
    redo,
    rememberColor,
    removeEmeresUnderlays,
    resetView,
    saveSelectionAsClip,
    saveSuggestedPaletteToLibrary,
    setActualPixelView,
    setCanvasH,
    settleTrackedTextAiOperation,
    toggleAdvancedFill,
    toggleAssetFavorite,
    toggleFullscreen,
    toggleMaximize,
    toggleSelectedFrameDiagonal,
    undo,
    updateAiSettings,
    updateServerAiProvider,
    handleRenameAsset,
    loadSharedAssets,
    loadMoreSharedAssets,
  });

  const studioMenubarContentHandlers = useStudioStableHandlers<StudioMenubarContentHandlers>({
    applyStudioWorkspaceLayout, cancelInterchangeImport, changeMobileImmersiveMode, ensureWatermarkLoaded, handleCopyToClipboard, handleDownload,
    handleDownloadAll, handleExportProject, handleExportProjectArchive, handleImportProject, handleImportProjectArchive,
    handleImportInterchangeArchive, handleImportPsd, handleSave, setStudioUiDensity, openPinnedReviewCapture: reviewCapture.open, openAutoActions,
    openOwnerFxPanel, redo, persistStudioWorkspaceState, zoomToFit: fitCanvasToWidth, setWatermark, setUiAdvancedToolsExpanded,
    toggleHistoryPanel: () => setHistoryPanelOpen((open) => !open), undo, exportCurrentPageToPsd, exportCurrentPageToRasterInterchange,
    exportCurrentPageImageAssets, exportCurrentPageToInkMl, exportCurrentPageToWillV1, exportCurrentPageToSvg, exportCurrentPageToVectorPdf,
    handleCapturePagesForPreset, handleCapturePagesForIndices, handleExportPresetSlices,
    toggleAnimationTimeline: () => setTimelineOpen((open) => !open), openTimelapse: () => setTimelapseOpen(true),
    openStoryboardGrid: () => setStoryboardGridOpen(true), openScrollPreview: () => setScrollPreviewOpen(true),
    openReaderPreview: () => setReaderPreviewOpen(true), openContinuityCheck: () => setContinuityOpen(true),
    toggleDocumentComments: () => {
      setTeamPanelOpen(false);
      setCommentsOpen((open) => !open);
    },
    openPageReview: () => setPageReviewOpen(true), togglePageSequence: () => setPageSequenceOpen((current) => !current),
  });

  const insertCharacterLtLayers = useStudioCharacterLtInsert(() => ({
      openedPageId: poserMutationPageIdRef.current, currentPageId: currentPageIdRef.current,
      ticket: poserMutationTicketRef.current, admit: canApplyStudioMutation, locked: pageEditLocked || masterEditMode,
      canvas: () => ({ canvasWidth: canvasW, canvasHeight: canvasH, placement: nextAssetInsertionPlacement(), uid }),
      commit: (pair, pageId) => {
        if (!commit([...activeElementsRef.current, ...pair], undefined, pageId)) return false;
        setSelectedId(pair[1].id); setTool("select");
        announceDrawingShortcut("원고에 LT 톤과 선화를 추가했어요.");
        return true;
      },
  }));
  const studioLazyPanelStackHandlers = useStudioStableHandlers<StudioLazyPanelStackHandlers>({
    ...buildStudioLazyPanelStackRestHandlers({
      mannequinMutationTicketRef, canApplyStudioMutation, addRenderedImage,
      forwarded: {
      addPage, applyStudioCommentsPanelChange, markAllStudioCommentThreadsRead, markStudioCommentThreadRead, refreshStudioTeamComments,
      applyWriterRoomAiReview, applyWriterRoomCanvasPlan, cancelAutoAction, cancelWriterRoomAi, changeAutoActionScope, changeAutoActionSelectedPages,
      commitShotTag, createNamedCheckpoint, deletePage, disarmAllPixelTools, downloadAiPublicSummary, downloadPublishPackageManifest,
      downloadPublishPreflightReport, duplicatePage, executeAutoAction, executePublishPackageExport, executeQuickAction, exportAutoActionJson,
      handleTimelapseRecordingEnd, handleTimelapseRecordingStart, importAutoActionJson, insertCharacterLtLayers, onApplyScenarioPreview,
      onCancelScenario, onChangeScenarioScene, onDiscardScenarioPreview, onGenerateScenario, onGenerateScenarioImages, onImportScenarioProductionPlan,
      onRegenerateScenarioImage, onRemoveScenarioScene, onScenarioApplyTargetChange, patchPageReview, planAutoAction, rememberColor,
      removeNamedCheckpoint, restoreNamedCheckpoint, selectStudioCommentAnchor, setAiProvenance, setCharacterBible, setPublicationAnalytics,
      setReferenceBoard, setPublishAiDisclosure, setPublishAiUsage, setPublishCompliance, setPublishPackageCredits, setPublishProfile,
      setReleaseSchedule, setWriterRoom, startMacroRecord, stopMacroRecord, removeMacroCommand, startDrawingPractice: drawingPractice.start,
      updatePublishPackageSettings, captureTimelapseStep, currentStudioProjectSnapshot, reloadServerRevisions, requestWriterRoomAiDraft,
      requestStudioDraftCollaborationShare, restoreServerRevision,
    },
    }),
    setCurrentPageId,
    useBg3dFrameAsAiMethodReference: async (
      capture: StudioBg3dAiMethodReferenceCapture,
    ) => {
      const mutationTicket = bg3dMutationTicketRef.current;
      if (!mutationTicket || !canApplyStudioMutation(mutationTicket)) return false;
      try {
        if (!canApplyStudioMutation(mutationTicket)) return false;
        const saved = await saveStudioAssetMutation({
          name: capture.shotId ? "3D 저장 컷 · AI 구도 참조" : "3D 현재 샷 · AI 구도 참조",
          dataUrl: capture.dataUrl, width: capture.width, height: capture.height, kind: "bg3d-ai-method",
        });
        if (!canApplyStudioMutation(mutationTicket)) {
          await deleteStudioAssetMutation(saved.id).catch(() => undefined);
          return false;
        }
        const { applyStudioBg3dAiMethodReference } = await import("./scene-3d/studio-3d-ai-reference-application");
        const application = applyStudioBg3dAiMethodReference(scenarioImageReferenceDocument, saved, capture);
        if (!application.ok) {
          await deleteStudioAssetMutation(saved.id).catch(() => undefined);
          setError(t("studio.hostStatus.aiReferencePackFull", "구도·카메라 참조가 가득 찼어요. AI 이미지 참조 팩의 Method 항목 하나를 제거한 뒤 다시 시도해 주세요."));
          return false;
        }
        setAssetsLoaded(true);
        if (!setScenarioImageReferenceDocument(application.document)) {
          await deleteStudioAssetMutation(saved.id).catch(() => undefined);
          return false;
        }
        setScenarioError(null); setError(null);
        setBg3dOpen(false); setBg3dInitialDataUrl(undefined); setBg3dInitialScene(undefined); setBg3dInitialElementId(undefined);
        setScenarioOpen(true);
        announceDrawingShortcut(
          application.action === "replaced"
            ? "현재 3D 샷으로 AI 구도 참조를 교체했어요. 프롬프트를 검토한 뒤 생성하세요."
            : "현재 3D 샷을 AI 구도 참조에 추가했어요. 프롬프트를 검토한 뒤 생성하세요.",
        );
        return true;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("studio.hostStatus.shotSaveToReferenceFailed", "현재 3D 샷을 AI 구도 참조에 저장하지 못했어요."));
        return false;
      }
    },
    insertBg3dResult: (result) => {
      const editorPageId = bg3dMutationPageIdRef.current;
      if (!editorPageId || editorPageId !== currentPageIdRef.current) {
        setError(
          "3D 편집기를 연 페이지가 바뀌어 결과를 적용하지 않았어요. 적용할 페이지에서 3D 편집기를 다시 열어 주세요.",
        );
        return false;
      }
      return applyStudioBg3dInsertResult({
        result,
        mutationTicket: bg3dMutationTicketRef.current,
        admitMutation: canApplyStudioMutation,
        targetElementId: bg3dInitialElementId,
        applyRenderedImage: applyBg3dRenderedImage,
      });
    },
    insertVrmResult: (result) => applyStudioVrmInsertResult({
      result,
      mutationTicket: poserMutationPageIdRef.current === currentPageIdRef.current ? poserMutationTicketRef.current : null,
      admitMutation: canApplyStudioMutation,
      targetElementId: poserInitialElementId,
      resolveTarget: (elementId) => elementById.get(elementId),
      patchTarget: (elementId, patch) => patchEl(elementId, patch),
      appendImage: ({ src, width, height, elementPatch }) => addRenderedImage(
        src,
        width,
        height,
        undefined,
        false,
        elementPatch
      ),
    }),
  });

  const studioBrushCatalogHandlers = useStudioStableHandlers<StudioBrushCatalogHandlers>(
    buildStudioBrushCatalogHandlers({
      selectionLifecycle: reportCatalogSelectionLifecycle, close: closeBuiltInBrushCatalog,
      applyBuiltInBrushPreset, applyStudioBrushCatalogSelection, announceDrawingShortcut,
      brushLoadFailedMessage: t("studio.hostStatus.brushLoadFailedSelectAgain", "브러시를 불러오지 못했어요. 앱 브러시에서 다시 선택해 주세요."),
      toggle: toggleBuiltInBrushCatalog, toggleFavorite: toggleBuiltInBrushFavorite,
      rememberView: rememberBuiltInBrushCatalogView,
    }),
  );

  /**
   * 선택한 레터링을 캔버스 위 편집기로 여는 단일 구현. 데스크톱 선택 옵션 바와 모바일
   * 플로팅 빠른 작업 바가 같은 함수를 부른다 — 잠금·검수 잠금 판정이 갈리면 같은 라벨의
   * 버튼이 기기마다 다르게 동작한다(V5 §15 "명령 일관성 — 중복 구현 금지").
   */
  function editSelectedElementText() {
    if (
      selected &&
      (selected.type === "text" || selected.type === "bubble" || selected.type === "sticker") &&
      !activeSurfaceReviewLocked &&
      !isEffectivelyLocked(selected, groups)
    ) {
      void startEditText(selected.id);
    }
  }

  const studioMobileEditingDockHandlers = useStudioStableHandlers<StudioMobileEditingDockHandlers>({
    openSelectionTransform: openPixelSelectionTransform,
      activateCanvasTool: activatePrimaryCanvasTool,
      applyBuiltInBrushPreset,
      applyBrushDefaultRestoreTransaction,
      onBrushEngineProgramsChange: setBrushEnginePrograms,
      applyDynamicsPreset,
      applySavedBrush,
    dismissBrushManager: dismissBrushManagerToDraw,
    dismissMobileHint,
    duplicateSelected,
    editSelectionText: editSelectedElementText,
    fitCanvasToWidth,
    openBrushManager,
    openInspectorRoute,
    openStudioFilter,
    queueBrushDelete,
    redo,
    removeSelected,
    reorder,
    restoreBrushDefaults: () => {
      void brushBaselineController.restoreDefaults();
    },
    toggleAdvancedFill,
    // 모바일 상단 레인이 빠진 자리를 메우는 잠금. 데스크톱 선택 명령 레인과 같은 구현이라
    // 그룹 상속 잠금·다중 선택도 똑같이 처리된다.
    toggleSelectionLock: toggleSelectedElementsLocked,
    toggleStudioCommentPinPlacement,
      undo,
      handleDownload,
    });

  const studioPageListPaneHandlers = useStudioStableHandlers<StudioPageListPaneHandlers>({
    addPage,
    applyBgToAll,
    applyGradeToAll,
    clearPageFor,
    commitPageMeta,
    deletePage,
    deletePagesBulk,
    duplicatePage,
    duplicatePageMirrored,
    insertPageAfter,
    insertPageBefore,
    movePageDown,
    movePagesBulk,
    movePageToBottom,
    movePageToTop,
    movePageUp,
  });

  function livingInkSelectionAvailable(): boolean {
    const selectedElement = activeElementsRef.current.find(({ id }) => id === selectedIdRef.current);
    return Boolean(
      isSelectionUsable(pixelSelRef.current)
      && selectedElement?.type === "image"
      && selectedElement.livingInkReceipt?.pageId === currentPageIdRef.current
      && selectedElement.x === 0
      && selectedElement.y === 0,
    );
  }

  function patchStudioLivingInkMaterial(patch: Partial<StudioLivingInkMaterialControls>): void {
    runStudioPatchLivingInkMaterial({
      patch, activeElements: activeElementsRef.current, currentPageId: currentPageIdRef.current,
      setError, updateMaterial: setLivingInkMaterial,
    });
  }

  async function applyStudioLivingInkAction(kind: "clear" | "fix"): Promise<void> {
    if (
      livingInkState !== "ready"
      || studioLivingInkProductAdmissionBlocked({
        busy: livingInkBusy,
        finalizing: livingInkFinalizingRef.current,
        hasActiveStroke: Boolean(livingInkStrokeRef.current),
        hasCanonicalHandoff: Boolean(livingInkCanonicalHandoffRef.current),
      })
    ) return;
    const scope = studioLivingInkEffectiveScope(
      livingInkScope,
      livingInkSelectionAvailable(),
    );
    const livingInkClearRequest =
      kind === "clear" && scope === "all" ? studioClearLivingInkRequest() : null;
    if (livingInkClearRequest && !(await confirmStudioDestructiveAction(livingInkClearRequest))) {
      return;
    }
    if (
      kind === "fix"
      && !activeElementsRef.current.some((element) =>
        element.type === "image"
        && element.livingInkReceipt?.pageId === currentPageIdRef.current
      )
    ) {
      setError("먼저 수채 번짐 잉크나 물 획을 저장한 뒤 정착해 주세요.");
      return;
    }
    const surface = livingInkOverlaySurfaceRef.current;
    const config = livingInkConfigRef.current;
    if (!surface || !config) return;
    const selection = scope === "selection"
      ? livingInkSelectionSnapshot(config)
      : null;
    if (scope === "selection" && !selection) {
      setError(t("studio.hostStatus.livingInkNoPixelSelection", "현재 수채 번짐 레이어에 사용할 수 있는 픽셀 선택이 없어요."));
      return;
    }
    const routeKey = `studio-living-ink-action:${activePage.id}:${kind}:${uid()}`;
    let work: Awaited<ReturnType<StudioLivingInkStudioCoordinator["applyAction"]>> | null = null;
    let transactionCommitted = false;
    setLivingInkBusy(true);
    try {
      work = await livingInkCoordinatorRef.current.applyAction({
        routeKey,
        kind,
        scope,
        selection,
      });
      const presentation = await surface.renderer.presentCanonical(
        work.frame,
        routeKey,
        surface.binding.projection,
        (receipt) => {
          const canvas = surface.binding.canvas;
          canvas.setAttribute("data-studio-living-ink-active", "true");
          canvas.setAttribute("data-studio-living-ink-presentation", "presented");
          canvas.setAttribute("data-studio-living-ink-route-key", receipt.routeKey);
          canvas.setAttribute("data-studio-living-ink-display-sha256", receipt.displaySha256);
          canvas.setAttribute("data-studio-living-ink-presentation-revision", String(receipt.revision));
          livingInkOverlayVisibleRef.current = true;
          liveDraftLayerRef.current?.drawScene();
        },
      );
      const result: StudioLivingInkCanonicalResult = Object.freeze({
        src: presentation.src,
        pngSha256: presentation.pngSha256,
        routeKey,
        pageId: activePage.id,
        documentWidth: canvasW,
        documentHeight: canvasH,
        config,
        journal: work.journal,
        finalExecutionReceipt: work.frame.receipt,
      });
      const baseElements = studioPageElementsFromHistory(activePage.id);
      const existingImage = baseElements.find((element: El) =>
        element.type === "image" && element.livingInkReceipt?.pageId === activePage.id
      );
      const transaction = createStudioLivingInkCanonicalTransaction({
        elements: baseElements,
        canonicalImageId: existingImage?.id ?? uid(),
        result,
        mutationLocked:
          collaborationAccessRef.current.locked
          || activeSurfaceReviewLockedRef.current,
      });
      if (!transaction.ok) throw new Error(transaction.message);
      if (!commit([...transaction.transaction.nextElements], undefined, activePage.id)) {
        throw new Error(t("studio.hostLivingInk.lockedSaveFailed", { action: kind === "fix" ? t("studio.hostLivingInk.actionFix", "정착") : t("studio.hostLivingInk.actionClear", "지우기") }, "문서가 잠겨 Living Ink {action}를 저장하지 못했어요."));
      }
      transactionCommitted = true;
      if (livingInkClearRequest) {
        settleStudioDestructiveCommit(livingInkClearRequest, true, undo);
      }
      livingInkCanonicalHandoffRef.current = Object.freeze({
        token: `${routeKey}:canonical`,
        kind: "action",
        pageId: activePage.id,
        imageId: transaction.transaction.canonicalImageId,
        pngHash: presentation.pngSha256,
        strokeId: null,
      });
      armStudioLivingInkCanonicalHandoffTimeout();
      const committedCanonicalImage = transaction.transaction.nextElements.find(
        (element): element is ImageEl =>
          element.type === "image"
          && element.id === transaction.transaction.canonicalImageId,
      );
      const committedAuthority = committedCanonicalImage?.livingInkReceipt
        ? Object.freeze({
            pageId: activePage.id,
            replayToken: studioLivingInkReceiptReplayToken(committedCanonicalImage.livingInkReceipt),
            canonicalSrc: committedCanonicalImage.src,
          })
        : null;
      if (!livingInkCoordinatorRef.current.acceptAction(work)) {
        livingInkAcceptedAuthorityRef.current = null;
        livingInkRejectedAuthorityRef.current = committedAuthority;
        const actionLabel = kind === "fix" ? t("studio.hostLivingInk.actionFix", "정착") : t("studio.hostLivingInk.actionClear", "지우기");
        const message = t("studio.hostStatus.livingInkPngSavedStateFailed", { actionLabel }, "{actionLabel} PNG는 저장됐지만 물리 상태 고정에 실패해 재열기 전까지 편집을 비활성화해요.");
        setError(message);
        void livingInkCoordinatorRef.current.failClosed(message);
      } else {
        livingInkRejectedAuthorityRef.current = null;
        livingInkAcceptedAuthorityRef.current = committedAuthority;
      }
      setSelectedId(transaction.transaction.selectionId);
      announceDrawingShortcut(
        t("studio.hostLivingInk.announce", { scope: scope === "selection" ? t("studio.hostLivingInk.scopeSelection", "선택 영역") : t("studio.hostLivingInk.scopeAll", "전체"), action: kind === "fix" ? t("studio.hostLivingInk.actionFix", "정착") : t("studio.hostLivingInk.actionClear", "지우기") },
          "수채 번짐 · {scope} {action}"),
      );
    } catch (cause) {
      if (work && !transactionCommitted) {
        await livingInkCoordinatorRef.current.rollbackAction(work).catch(() => undefined);
      }
      if (!transactionCommitted) {
        surface.renderer.clear();
        livingInkOverlayVisibleRef.current = false;
      }
      setError(
        cause instanceof Error
          ? cause.message
          : t("studio.hostLivingInk.actionFailed", { action: kind === "fix" ? t("studio.hostLivingInk.actionFix", "정착") : t("studio.hostLivingInk.actionClear", "지우기") }, "수채 번짐 {action}를 완료하지 못했어요."),
      );
    } finally {
      // A committed action remains input-exclusive until StudioKonvaImageNode proves that the
      // exact PNG bytes are visible. The token-scoped image-ready callback releases this lock.
      if (!transactionCommitted) setLivingInkBusy(false);
    }
  }

  function applyStudioLivingInkFix(): void {
    void applyStudioLivingInkAction("fix");
  }

  function applyStudioLivingInkClear(): void {
    void applyStudioLivingInkAction("clear");
  }

  function toggleDrawingBrushDock() {
    setBrushCatalogSession(null);
    if (uiDensityMode === "focus") {
      setFocusBrushDockOwner((owner) => owner === currentWorkspaceOwnerScope ? null : currentWorkspaceOwnerScope);
      return;
    }
    setDrawingPaletteLayout((previous) => ({ ...previous, libraryDockOpen: !previous.libraryDockOpen }));
  }
  const studioOptionsBarsHandlers = useStudioStableHandlers<StudioOptionsBarsHandlers>({
    ...buildStudioOptionsBarsRestHandlers({
      setQuickAccessLaunchPoint, openStudioQuickAccessPalette, setStabilizer, announceDrawingShortcut,
      fitBubbleToText, activatePrimaryCanvasTool, reorder,
      restoreBrushDefaults: () => brushBaselineController.restoreDefaults(),
      setLivingInkPhysicalBrushKey, currentLivingInkExplicitBrushKey, setPressureCurve,
      toggleDrawingBrushDock, commitProDrawPrefsMutation, quickShapeActive,
      setEyedropperActive, setQuickShapeActive,
      direct: {
        toggleBrushDock: toggleDrawingBrushDock, restoreDrawingLayout: restoreDrawingWorkbench,
        undoDrawingLayoutRestore: undoDrawingWorkbenchRestore,
        transformSelection: openPixelSelectionTransform, deleteSelection: removeSelected,
        duplicateSelection: duplicateSelected, editSelectionText: editSelectedElementText,
        selectBrushId: studioBrushCatalogHandlers.selectBrushId, setBrushOpacity, setColor,
        setDrawShape, setLivingInkMode, setLivingInkScope, setPostCorrection, setSecondaryColor,
        setShapeFill, setStabilizerMode, setStampTuning, setStrokeWidth,
        setSymmetryType: changeStudioSymmetryType, applyLivingInkFix: applyStudioLivingInkFix,
        applyLivingInkClear: applyStudioLivingInkClear, patchLivingInkMaterial: patchStudioLivingInkMaterial,
        toggleCanvasFlip: toggleHorizontalCanvasView,
        toggleFavoriteBrush: studioBrushCatalogHandlers.toggleFavorite,
        toggleEraseToIntersection: toggleEraseToIntersectionMode,
      },
    }),
    assignBrushSlot: (index) => {
      commitStudioBrushSlotsMutation(
        (prev) => assignStudioBrushSlot(prev, index, {
          brushId: brush,
          ...(activeCatalogBrush.sourcePresetId || brushEnginePrograms?.material
            ? { sourcePresetId: activeCatalogBrush.sourcePresetId, sourcePresetName: activeCatalogBrush.sourcePresetName ?? activeCatalogBrush.name }
            : {}),
          brushDynamics, enginePrograms: brushEnginePrograms, strokeWidth, brushOpacity, color, stabilizer,
        }),
        {
          successMessage: `슬롯 ${index + 1}에 저장`,
          failureMessage: t("studio.hostStatus.slotSaveFailed", { slot: index + 1 }, "슬롯 {slot}을 SQLite에 저장하지 못했어요."),
        },
      );
    },
    openBrushStudio: () => {
      void STUDIO_MOBILE_EDITING_DOCK_UI.loadStudioBrushStudio();
      activatePrimaryCanvasTool("draw", drawMode === "eraser" ? "eraser" : "pen");
      openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
      requestStudioInspectorFocus("tool.brush-studio");
    },
    recallBrushSlot: (index) => {
      const slot = studioBrushSlotAt(brushSlotsState, index);
      if (slot) applyBrushSlot(slot);
    },
    setDrawMode: (mode) => {
      activateDrawToolWithProperties(mode);
      if (mode === "pen" && isStudioPixelPencilRenderMode(brush)) setBrush("pen");
    },
    swapColors: () => {
      setColor(secondaryColor);
      setSecondaryColor(color);
      announceDrawingShortcut("색 교체");
    },
    toggleSelectedLock: () => {
      if (!selected) return;
      patchEl(selected.id, { locked: !selected.locked });
    },
  });

  const livingInkPersistedLayer = elements.some((element) =>
    element.type === "image" && element.livingInkReceipt?.pageId === activePage.id
  );
  const livingInkSelectionReady = livingInkSelectionAvailable();
  const livingInkEffectiveScope = studioLivingInkEffectiveScope(
    livingInkScope,
    livingInkSelectionReady,
  );
  const livingInkBrushSupported = STUDIO_LIVING_INK_NEW_PHYSICAL_STROKES_ENABLED
    && studioLivingInkSupportsExplicitBrush(brush, activeCatalogBrush.id);
  const studioOptionsBarsDrawModel = useMemo<StudioOptionsBarsDrawModel>(
    () => deriveStudioOptionsBarsDrawModel({
      activeCatalogBrushId: activeCatalogBrush.id, activeCatalogBrushName: activeCatalogBrush.name, brush,
      brushCatalogPlacement: brushCatalogSession?.placement, currentWorkspaceOwnerScope,
      drawingLayoutRestoreOwnerScope: drawingLayoutRestorePoint?.ownerScope,
      libraryDockOpenPref: drawingPaletteLayout.libraryDockOpen, focusBrushDockOpen,
      brushDefaultRestore: {
        available: brushBaselineController.restoreState.available, loading: brushBaselineController.restoreState.loading,
        modifiedCount: brushBaselineController.restoreState.modifiedCount, sourceName: brushBaselineController.restoreState.sourceName,
        undoAvailable: brushBaselineController.restoreState.undoAvailable,
      },
      brushOpacity, materialBrush: Boolean(brushEnginePrograms?.material), brushSlots: brushSlotsState.slots,
      canvasFlipH, canvasOnlyMode, color, drawMode, drawShape, eraseToIntersection, livingInkBrushSupported,
      livingInkBusy, livingInkMaterial, livingInkMode, livingInkPhysicalModeEnabled, livingInkPersistedLayer,
      livingInkEffectiveScope, livingInkSelectionReady, livingInkState, livingInkStateMessage, postCorrection,
      pressureCurve, favoriteBrushIds: proDrawPrefs.favoriteBrushIds, opacityLocked: proDrawPrefs.opacityLocked,
      recentBrushIds: proDrawPrefs.recentBrushIds, sizeLocked: proDrawPrefs.sizeLocked, quickShapeActive,
      secondaryColor, shapeFill, stabilizer, stabilizerMode, stampTuning, strokeWidth, symmetryType,
      tool, uiDensityMode, compactCanvasDockLeft, compactCanvasDockRight,
    }),
    [
      activeCatalogBrush.id, activeCatalogBrush.name, brush, brushCatalogSession?.placement, currentWorkspaceOwnerScope,
      drawingLayoutRestorePoint, drawingPaletteLayout.libraryDockOpen, focusBrushDockOpen,
      brushBaselineController.restoreState.available, brushBaselineController.restoreState.loading,
      brushBaselineController.restoreState.modifiedCount, brushBaselineController.restoreState.sourceName,
      brushBaselineController.restoreState.undoAvailable, brushOpacity, brushEnginePrograms, brushSlotsState.slots,
      canvasFlipH, canvasOnlyMode, color, drawMode, drawShape, eraseToIntersection, livingInkBrushSupported,
      livingInkBusy, livingInkMaterial, livingInkMode, livingInkPhysicalModeEnabled, livingInkPersistedLayer,
      livingInkEffectiveScope, livingInkSelectionReady, livingInkState, livingInkStateMessage, postCorrection,
      pressureCurve, proDrawPrefs.favoriteBrushIds, proDrawPrefs.opacityLocked, proDrawPrefs.recentBrushIds,
      proDrawPrefs.sizeLocked, quickShapeActive, secondaryColor, shapeFill, stabilizer, stabilizerMode, stampTuning,
      strokeWidth, symmetryType, tool, uiDensityMode, compactCanvasDockLeft, compactCanvasDockRight,
    ],
  );

  const selectionOptionsSuppressed =
    advancedFillActive ||
    commentPinArmed ||
    cropRect !== null ||
    dodgeBurnActive ||
    eyedropperActive ||
    liquifyActive ||
    pixelTool !== null ||
    smudgeActive ||
    wetMixActive;
  // Desktop selection owns the top context band; handheld sessions retain their thumb dock.
  const selectOptionsStripArmed =
    tool === "select" && !canvasOnlyMode && !selectionOptionsSuppressed;
  const selectionLaneMounted = !isMobile;

  const studioOptionsBarsSelectionModel = useMemo<StudioOptionsBarsSelectionModel>(() => deriveStudioOptionsBarsSelectionModel({
      activeSurfaceReviewLocked, elements, groups, marqueeIds, selectionLaneMounted,
      selectOptionsStripArmed, selected, selectedId,
    }),
    [activeSurfaceReviewLocked, elements, groups, marqueeIds, selectionLaneMounted, selectOptionsStripArmed, selected, selectedId]
  );

  const mobileSelectionLocked = useMemo(
    () => deriveStudioMobileSelectionLocked({ elements, groups, marqueeIds, selectedId }),
    [elements, groups, marqueeIds, selectedId]
  );

  // 렌더 시점 ref 스냅샷 — RC 컴파일 자식(캔버스)은 렌더 중 ref 접근이 금지라, 비컴파일
  // 에디터에서 읽어 값으로 전달한다(어차피 렌더 시점 값만 화면에 반영되므로 의미 동일).
  const liveDrawPressureStore = liveDrawPressureStoreRef.current;
  const draftPreviewStore = draftPreviewStoreRef.current;
  const liveInkOverlayRenderer = liveInkOverlayRendererRef.current;
  const liveInkPredictionRenderer = liveInkPredictionRendererRef.current;
  const liveStampOverlayRenderer = liveStampOverlayRendererRef.current;
  const liveDynamicBrushOverlayRenderer = liveDynamicBrushOverlayRendererRef.current;
  const liveRetainedMediaOverlayRenderer = liveRetainedMediaOverlayRendererRef.current;
  const liveWetInkOverlayRenderer = liveWetInkOverlayRendererRef.current;
  const nodeEditActiveHandleIndex = nodeEditDragRef.current?.session.pointIndex ?? null;
  const bubbleShapeActiveHandleIndex =
    bubbleShapeDragRef.current?.session.pointIndex ?? bubbleShapeSelectedPointIndex;
  const sharedGutters = useMemo(
    () => deriveStudioSharedGutterSegments(elements, masterEditMode),
    [elements, masterEditMode]
  );
  const studioCanvasViewportHandlers = useStudioStableHandlers<StudioCanvasViewportHandlers>({
    activateCanvasTool: activatePrimaryCanvasTool,
    addPage,
    reorderPage,
    closeViewToolWithFocus,
    beginCanvasSelectionResize,
    cancelCanvasSelectionResize: requestCanvasSelectionResizeCancel,
    finalizeCanvasSelectionResize: cancelCanvasSelectionResize,
    commitCanvasSelectionResize,
    fitCanvasToViewport,
    fitCanvasToWidth,
    onWebGpuFrameInvalid,
    onWebGpuFrameRequest,
    onWebGpuFrameReady,
    onWebGpuDeviceLost,
    onWebGpuBackendChange,
    canSkiaDocumentPublishOverSettledInk: skiaCommittedInkRuntime.canPublishOverSettledInk,
    onSkiaDocumentAuthorityChange: skiaCommittedInkRuntime.onAuthorityChange,
    onSkiaDocumentVisiblePresentation:
    skiaCommittedInkRuntime.onVisiblePresentation,
    setWebGpuCanvasHandle,
    setHokusaiLiveOverlaySurface,
    onHokusaiCanonicalImageReady,
    setLivingInkOverlaySurface,
    onLivingInkCanonicalImageReady,
    setElementNodeRef,
    isCanvasGroupDragActive,
    selectElementFromCanvas,
    commitTextTransformEnd,
    ...buildStudioCanvasViewportRestHandlers({
      appSettingsRef, persistAppSettings, reanchorStudioCommentPin,
      forwarded: {
      acknowledgeAiNotice, alignSelected, zoomToSelection, flipSelected, applyAdvancedFillPreview, applyBuiltInBrushPreset, applyDialogueReplacePlan,
      importDialogueInterchange, applyTranslationDraft, cancelAdvancedFillPreview, cancelAiNotice, cancelEditText, captureAnimFrame,
      captureTimelineKeyframe, clearAdvancedFillTapGesture, clearAutosave, clearCanvasSelection, commitAppSettings, commitCoalesced, commitEditText,
      commitPages, commitDrawingPracticeView: drawingPractice.commitView, dismissQuickStart, yieldQuickStart, downloadAutosaveBackup,
      duplicateSelected, enterCanvasOnlyMode, executeGenerateTranslations, groupSelectedElements, ungroupSelectedElements,
      toggleSelectedElementsLocked, reorderSelectedElements, mergeSelectedBubbles, handleTutorialTry, openBrushCatalogFromHelp, hideBrushCursor,
      hideFilterMaskCursor, hideHealCloneCursors, hideHistoryBrushCursor, hideLayerMaskCursor, hideSmudgeCursor, jumpToHistoryIndex,
      moveVanishingPointById, previewVanishingPointById, setPerspectiveEyeLevelY, previewPerspectiveEyeLevelY, previewIsometricOrigin,
      commitIsometricOrigin, previewAdvancedRuler, patchAdvancedRuler, cancelStudioDrawingAssistPreview, onStageDown, onStageDragEnd, onStageDragMove,
      onStageMove, onStagePointerCancel, onStageUp, onWrapDragLeave: handleStudioCanvasDragLeave, onWrapDragOver: handleStudioCanvasDragOver,
      onWrapDrop, onWrapMouseDown, onWrapMouseMove, onWrapMouseUp, openFeatureTutorial, openQuickComicWizard, openQuickStartMenu, patchDialogueText,
      patchElCoalesced, patchTranslateDraft, removeSelected, restoreAutosave, resetView, rotateCanvasView, selectDialogueElement,
      openStudioCommentThreadPopover, stopStudioCommentPlacementSession, setMaster, setCurrentPageId,
      setRightPanelOpen: setRightPanelOpenWithOverride, setStudioUiDensity, setActualPixelView, startFromExample, switchToDialogueLocale,
      toggleAdvancedFill, toggleHorizontalCanvasView, updateActivePage, beginSharedGutterDrag, previewSharedGutterDrag, commitSharedGutterDrag,
      beginVerticalGapDrag, previewVerticalGapDrag, commitVerticalGapDrag, endLiveResourceEdit: endCanvasNodeInteraction, nodeInteractionBegin,
      patchEl, startEditText: startCanvasEditText, snapBoundFunc, designateHistoryBrushSource, setContextMenu, setError, setTool,
      setStudioRasterHandoffCandidate,
    },
    }),
  });

  const productionBibleAssetOptions = deriveStudioProductionBibleAssetOptions(productionBibleOpen, pages);

  // DCC 래퍼는 캔버스↔DCC 왕복에서 편집기 마운트를 유지한다.
  const editorViewProps = buildStudioHostEditorViewProps({
    passthrough: {
      activatePrimaryCanvasTool, activeCatalogBrush, activeCommentAnchor, activeDialogueLocale, activeGroupId, activePage, activePageIndex,
      activeSavedBrushId, activeServerAiProviderLabel, activeToolbarGroup, addBubble, addPage, addText, admittedBg3dOpen,
      admittedCharacterShaperOpen, admittedMannequinPoserOpen, admittedPoserVrmOpen, advancedFillActive, advancedFillArmed, advancedFillBusy,
      advancedFillPreview, advancedFillReferenceLayerCount, advancedFillSettings, advancedFillColorDropView, advancedFillStatus,
      advancedFillUnsupportedReason, advancedFillVisibleRasterCount, advancedRulers, aiAssistTool, aiBgBusy, aiBgError, aiBgPrompt, aiBgSize,
      aiCharacterBusy, aiCharacterError, aiCharacterPrompt, aiColorizeBusy, aiColorizeError, aiColorizePrompt, aiColorizeExtras, aiCompositionDraft,
      aiDialogueSuggestBusy, aiDialogueSuggestCandidates, aiDialogueSuggestError, aiDialogueSuggestIncludeContext, aiDialogueSuggestLockedTarget,
      aiDialogueSuggestSituation, aiNoticeOpen, aiPaletteSuggestBusy, aiPaletteSuggestError, aiPaletteSuggestMood, aiPaletteSuggestSavedMsg,
      aiPaletteSuggestion, aiProvenance, aiProvenanceOpen, aiRecentPrompts, aiSettings, animTimeline, animaticTimelineOpen, animaticWorkspace,
      animaticPersistenceBusy, animaticPersistenceError, hydrateAnimaticWorkspace, commitAnimaticWorkspace, handleCapturePagesForIndices,
      announceDrawingShortcut, appSettings, appSettingsInitialTab, appSettingsOpen, appSettingsPersistenceState, applyExtendedBlendMergeDown,
      applyPaperVectorRefinement, applyPathBooleanCombine, applyPathBooleanCombineSync, applyPendingInterchangeImport, applyPixelSelectionHistoryCommand,
      applyQuickComicInput, applySceneSnapshot, applyStudioBrushCatalogSelection, applyStudioLayerLift, assetFavoriteOnly,
      assetGenerating, assetPrompt, assetPromptName, assetPromptQuality, assetPromptSize, assetRightsAuditOpen, assetSearchQuery, assetSortOrder, assetTab,
      authorizedWorkAssetScopeId, autoActionBusy, autoActionError, autoActionPlan, autoActionProgress,
      autoActionScope, autoActionSelectedPageIds, autoActionSet, autoActionStatus, autoActionsOpen, autoColorCanvasSeedHit, autoColorCanvasSeedHits,
      autoColorPlanImageSizeRef, autoColorScribbleCanvasArmed, autosaveRestoreBlockedReason, bg3dBatchRecoveryScope, bg3dDccShotMappingsRef,
      bg3dDccSourceRef, bg3dInitialDataUrl, bg3dInitialElementId, bg3dInitialScene, bg3dOpen, characterShaperOpen, bg3dSeedPrimitiveKind,
      bg3dMarketplaceModelId, bg3dSeedTemplateId, bg3dTargetBundleId, bgGrad, bgSceneGenreFilter, bgSceneSearchQuery, bgSceneSectionsFiltered, brush,
      brushBaselineController, brushCatalogSession, brushCursorRef, brushDynamics, brushManagerSheetRef, brushOpacity, brushPackImportInputRef,
      brushPackImporting, brushUndoButtonRef, brushUndoToastRef, bubbleAnchorPickActive, bubbleShapeActiveHandleIndex, bubbleShapeArmed, bubbleShapeDraft,
      bubbleShapeEditActive, bubbleShapeHandles, bubbleShapeSelectedPointIndex, builtinRasterBusyId, canApplyStudioMutation,
      cancelStudioPointCommentComposer, canvasGuides, applyStudioArtboardSize, canvasInteractionBlocked,
      canvasSelectionResizeCancelSignal, captureStudioMutationTicket, changeStudioCommentThreadReplyDraft,
      changeStudioCommentThreadResolution, changeStudioQuickAccessState, changeStudioSymmetryType, characterBible, characterBibleOpen, checkpointError,
      checkpointPanelOpen, checkpoints, clearStudioObjectInsertSeeds, clips, closeStudioCommentThreadPopover, closeStudioFilterDialog,
      closeStudioLayerLift, closeViewToolWithFocus, collaborationDocumentUnavailable, collaborationOperationSyncPending,
      collaborationReadOnly, joinedStudioLiveJam, collaborationRoleLabel, color, colorBlindPreview, colorRangeFuzziness, colorRangePickActive,
      colorRangePreviewEnabled, colorRangeSamples, colorVisionSheetRef, colorWheelCenter, colorWheelOpen, commentPinArmed, commentPlacementActive,
      commentsOpen, commit, commitPixelSelectionState, commitQuickMask, commitSavedBrushProjection, completeSelectedGroupId, composeWorkAssetPreviewPage,
      configuredServerAiProviders, contextMenu, contextMenuBg3dEditSource, contextMenuEl, continuityIssues, continuityOpen, continuityScenes,
      correctStudioLayerLift, cropArmed, cropAspect, cropBusy, cropRect, currentBrushSnapshot, currentCanvasSelectionCount, currentPageId,
      currentPageIdRef, currentPublishPackageCreditsText, currentStudioFilterPageRasterContext, currentStudioWorkspaceDeviceKind,
      appliedWorkspaceDeviceKind: workspaceDeviceKind, currentTemplate, currentWorkspaceOwnerScope, description, dialogueBatchOpen, dialogueScript,
      dialogueTranslateOpen, dismissActiveMobileSheet, dismissPendingInterchangeImport, displayLinkedTitleId, document, dodgeBurnActive, dodgeBurnArmed,
      dodgeBurnBusy, dodgeBurnExposure, dodgeBurnHardness, dodgeBurnMode, dodgeBurnRadius, dodgeBurnRange, dodgeBurnSponge, draftPreviewDynamicLayerRef,
      draftPreviewNormalLayerRef, draftPreviewStore, drawMode, drawShape, drawSheetRef, drawingPaletteCancelEpoch, drawingPaletteLayout, drawingRef,
      drawingPerspectiveGuide, drawingPerspectiveGuideSegments, drawingPerspectiveGuideVanishingPoints,
      onDrawingPerspectiveGuideChange: setDrawingPerspectiveGuide, duplicateSelected, editMenuImageInputRef, editing, effectFavoriteState,
      effectivePublishPackageSettings, effectiveWorkId, elementById, emeresCategoryFilter, emeresFlatCatalog, emeresSearchQuery, emeresSectionsFiltered,
      emeresSimilarAnchor, emeresSimilarSiblings, emeresTab, emeresUnderlayCount, enterQuickMask, eraseToIntersection, error,
      executeStudioQuickAccessCommand, exitQuickMask, expectsSharedDocument, exportFormat, exportMenuOpen, exportPresetId, exportScale, exportTransparent,
      extendedBlendMode, extendedBlendOpacity, eyedropperActive, filterClipboard, filterMaskBusy, filterMaskCursorRef, filterMaskDragPreview,
      filterMaskHardness, filterMaskPaintActive, filterMaskPaintArmed, filterMaskPaintMode, filterMaskRadius, filterMaskStrength, followingStudioSessionId,
      frameAnimEl, frameAnimOpen, frameAnimTargetId, fxComicFiltered, fxCreatureFiltered, fxEmojisFiltered, fxLinePresetsFiltered, fxOverlaysFiltered,
      fxPanelLoading, fxPanelOpen, fxPickerHasResults, fxPickerSection, fxPropFiltered, fxQuery, fxRasterFiltered, fxSearchQuery, fxSectionVisible,
      fxSfxFiltered, gpuCanvasShadowVisibleRef, gpuLiveInkPinnedRef, guides, handleBrushPackImportFromMenu, handleImportInterchangeArchive,
      handleImportProject, handleImportProjectArchive, handleImportPsd, handleStudioCrdtAuthoritativeSaveBarrierChange, handleStudioCrdtDocumentChange,
      handleStudioLiveEditSafetyChange, handleStudioLiveRoomChange, hardCanvasInteractionBlock, hasAutosave, healCloneAligned, healCloneArmed,
      healCloneBusy, healCloneCursorRef, healCloneDragPreview, healCloneHardness, healCloneOpacity, healCloneRadius, healCloneSourceAnchor,
      healCloneSourceCursorRef, healCloneTool, history, historyBrushActive, historyBrushArmed, historyBrushBusy, historyBrushCursorRef,
      historyBrushDragPreview, historyBrushHardness, historyBrushOpacity, historyBrushRadius, historyBrushSourceIndex, historyBrushSourceSrc,
      historyPanelOpen, hybridDccOpen, hybridDccPersistenceStatus, hybridDccReturnFocusRef, hybridDccRouteAccess, hybridDccRouteRequested,
      hybridDccWorkspaceDocumentId, hybridDccWorkspaceScope, insertStudioStickyNote, inspectorLayout, interchangeImportBusy, interchangeImportChoice,
      interchangeImportInputRef, interchangeImportStatus, invertQuickMask, isExporting, isFullscreen, isLatestLayerContentMutationLocked,
      isPanning, isRailToolVisible, isSpacePressed, isStudioCommentAnchorValid, isometricAngleDeg, isometricCellSize, isometricGridActive,
      isometricOriginX, isometricOriginY, layerMaskBusy, layerMaskCursorRef, layerMaskDragPreview, layerMaskHardness, layerMaskPaintActive,
      layerMaskPaintArmed, layerMaskPaintMode, layerMaskRadius, layerMaskStrength, layerMergeBusy, layerNavigatorItems, layerSoloState, leftResize,
      liquifyActive, liquifyArmed, liquifyBusy, liquifyMode, liquifyPreviewImageRef, liquifyRadius, liquifyStrength, liveDraftDirectRef, liveDraftLayerRef,
      liveDraftShapeKind, liveDraftVisualRef, liveDrawPressureStore, liveDynamicBrushOverlayRenderer, liveRetainedMediaOverlayRenderer,
      liveInkOverlayRenderer, liveInkOverlayRendererRef, liveInkPredictionRenderer, liveStampOverlayRenderer, liveWetInkOverlayRenderer,
      liveWorkspaceLayout, livingInkOverlayVisibleRef, loadedWork, localHiddenElementIds, location, loggedIn, macroSession, magicResizeStrategy,
      mainLayerRef, mannequinPoserOpen, marqueeIds, marqueeIdsRef, marqueeRectNodeRef, master, masterPanelOpen, masterRenderEls, maximized, menu,
      menuFilterDisabled, metaEditPageId, mobileBrushDockButtonRef, mobileKeyboardInset, mobileQuickActionsButton, mobileSelectionLocked,
      mobileSheet, modalMobileSheet, name, navigate, navigateStudioCommentPinCluster, nodeEditActiveHandleIndex, nodeEditArmed, nodeEditDraft,
      nodeEditHandles, nodeEditTool, nodeRefsRef, nodeSmoothStrength, onPickImage, onionSkin, openHybridDccWorkspace, openStudioCommentCount,
      openStudioCommentInbox, openStudioCommentThreadInReview, pageDnd, pageGrade, pageGradeActive, pageGradeCss, pageGradePanelOpen,
      pageReviewOpen, pageSequenceOpen, pages, pagesHi, pagesHiRef, pagesHistoryRef, pagesHistory, pagesHistoryDurabilityStatus, pagesSheetRef,
      paintRetouchStrokeLineRef, panelGutter, panelLayoutPresets, panelLayoutsError, panelLayoutsLoading, panelSplitActive, panelSplitArmed,
      panelSplitHint, panelSplitPreview, panelSplitRatio, paperGrainKind, paperVectorRefinementBusy, paperVectorRefinementUnavailableReason, patchEl,
      pathBooleanBusy, pendingBrushDelete, pendingBrushDeletes, pendingInterchangeImport, perspectiveEyeLevelY, perspectiveLockHorizon,
      perspectiveRulerActive, pixelArtMode, pixelBrushRadius, pixelBusy, pixelCombine, pixelDragPreview, pixelForceCircle, pixelMagneticLasso,
      pixelOverlayFrame, pixelOverlaySel, pixelSel, pixelSelectionHistory, pixelTool, pixelToolArmed, pixelToolTargetAvailable, pointCommentComposer,
      polyLassoHover, polyLassoSession, poserInitialDataUrl, poserInitialElementId, poserSeedPropId, poserVrmOpen, postCorrection, preserveCorners,
      pressureCurve, pressureMinSize, productBrushRepository, productionBibleAssetOptions, productionBibleOpen, productionInsightsOpen,
      productionInsightsResult, projectActionsOpen, projectArchiveBusy, projectArchiveImportInputRef, projectArchiveStatus, projectImportInputRef,
      psdImportBusy, psdImportInputRef, psdImportStatus, publicationAnalytics, publicationOperationsOpen, publishAiDisclosure, publishAiUsage,
      publishCompliance, publishComplianceResult, publishContext, publishPackageExportBusy, publishPackageExportProgress, publishPackageExportStatus,
      publishPackageOpen, publishPackagePlan, publishPreflightOpen, publishPreflightResult, publishProfile, publishingId, puppetWarpActive,
      puppetWarpArmed, puppetWarpBusy, puppetWarpPins, quickAccessCatalog, quickAccessIntegration, quickAccessLaunchPoint, quickAccessPaletteOpen,
      quickAccessState, quickActionsAnchor, quickActionsDisabledActions, quickActionsOpen, quickActionsPreferences, quickComicOpen, quickMaskActive,
      quickMaskArmed, quickMaskBrushMode, quickMaskDragPreview, quickMaskHardness, quickMaskOpacity, quickMaskRadius, quickMaskTintCanvas,
      quickMaskTintColor, quickMaskTintOpacity, quickShapeActive, quickSelectTolerance, railMoreOpen, rasterFavoriteOnly, rasterRetouchTargetAvailable,
      recentColors, redo, referenceBoard, referencePanelOpen, refreshQuickMaskTint, rejectedStrokeCount: rejectedStrokeRecords.length, releaseSchedule,
      removeSelected, renamingAssetId, renamingAssetName, reorder, requiresStudioLiveServer, resetPixelSelectionHistoryState, retryStudioHistoryDurability,
      retryWatermarkPreferenceRuntime, rightResize, runColorRangeApply, runStudioLayerLiftAnalysis, saveElementAsEmeresLibraryItem, savedBrushes, saving,
      scale, scenarioApplyTarget, scenarioBusy, scenarioError, scenarioImageReferenceAssetOptions, scenarioImageReferenceDocument,
      scenarioImageReferenceResolution, scenarioOpen, scenarioProgress, scenarioRegeneratingIndex, scenarioResult, scenarioSceneCountHint,
      scenarioStageLabel, scenarioStoryText, sceneSimilarAnchor, sceneSimilarSiblings, sceneSnapshotOpen, sceneTemplates, sceneTemplatesError,
      sceneTemplatesLoading, scheduleHybridDccWorkspacePersistence, hybridDccPersistenceReceipt, scopedHybridDccWorkspace, scrollPos, scrollPreviewOpen,
      scrollPreviewDocumentEpoch, readerPreviewOpen, scrollViewportStore, selectedBg3dEditSource, selectedBubbleTailGeometry,
      selectedContentMutationLocked, selectedForInspector, selectedId, selectedIdRef, selectedImageMutationLocked, selectedProjectedImageSource,
      selectedWorkAssetDestructiveEditReason, serverAiProvider, serverAiStatus, serverCurrentRevision, serverRevisionError, serverRevisionLoading,
      serverRevisions, session, setAdvancedFillPreview, setAdvancedFillStatus, setAiAssistTool, setAiBgPrompt, setAiBgSize, setAiCharacterPrompt,
      setAiColorizePrompt, setAiCompositionDraft, setAiDialogueSuggestIncludeContext, setAiDialogueSuggestSituation, setAiPaletteSuggestMood,
      setAiProvenanceOpen, setAiRecentPrompts, setAlignmentGuidesVisible, setAnimaticTimelineOpen, setAppSettingsInitialTab, setAppSettingsOpen,
      setAssetFavoriteOnly, setAssetPrompt, setAssetPromptName, setAssetPromptQuality, setAssetPromptSize, setAssetRightsAuditOpen, setAssetSearchQuery,
      setAssetSortOrder, setAssetTab, setAutoActionsOpen, setAutoColorCanvasSeedHit, setAutoColorCanvasSeedHits, setAutoColorScribbleCanvasArmed,
      setBg3dInitialDataUrl, setBg3dInitialElementId, setBg3dInitialScene, setBg3dOpen, setBgSceneGenreFilter, setBgSceneSearchQuery, setBrushDynamics,
      setBrushOpacity, setBubbleShapeEditActive, setCanvasGuides, setCanvasOnlyMode, setCharacterBibleOpen, setCheckpointPanelOpen, setColor,
      setColorBlindPreview, setColorRangeFuzziness, setColorRangePickActive, setColorRangePreviewEnabled, setColorRangeSamples, setColorWheelOpen,
      setCommentsOpen, setContextMenu, setContinuityOpen, setCropAspect, setCropRect, setDialogueBatchOpen, setDialogueScript, setDialogueTranslateOpen,
      setDodgeBurnExposure, setDodgeBurnHardness, setDodgeBurnMode, setDodgeBurnRadius, setDodgeBurnRange, setDodgeBurnSponge, setDrawMode, setDrawShape,
      setEmeresCategoryFilter, setEmeresSearchQuery, setEmeresSimilarAnchorId, setEmeresTab, setEraseToIntersection, setError,
      setStudioStatusNotice: setStatusNotice, setExportFormat, setExportMenuOpen, setExportPresetId, setExportScale, setExportTransparent,
      setExtendedBlendMode, setExtendedBlendOpacity, setEyedropperActive, setFilterClipboard, setFilterMaskHardness, setFilterMaskPaintActive,
      setFilterMaskPaintMode, setFilterMaskRadius, setFilterMaskStrength, setFollowingStudioSessionId, setFrameAnimOpen, setFrameAnimTargetId,
      setFxPanelOpen, setFxPickerSection, setFxSearchQuery, setGridSize, setHealCloneAligned, setHealCloneHardness, setHealCloneOpacity,
      setHealCloneRadius, setHealCloneTool, setHistoryBrushActive, setHistoryBrushHardness, setHistoryBrushOpacity, setHistoryBrushRadius,
      setHistoryBrushSourceIndex, setHistoryBrushSourceSrc, setHistoryPanelOpen, setHybridDccOpen, setHybridDccWorkbenchMode, setHybridDccWorkspaceState,
      setInterchangeImportChoice, setLastStudioFilterDraft, setLayerMaskHardness, setLayerMaskPaintActive, setLayerMaskPaintMode, setLayerMaskRadius,
      setLayerMaskStrength, setLeftPanelOpen, setLeftPanelOpenWithOverride, setLiquifyMode, setLiquifyRadius, setLiquifyStrength, setLivingInkMode,
      setLivingInkScope, setLoadedWork, setMagicResizeStrategy, setMannequinPoserOpen, setMarqueeIds, setMasterEditMode, setMasterPanelOpen, setMenu,
      setMetaEditPageId, setMobileSheet, setNodeEditTool, setNodeSmoothStrength, setOnionSkin, setPageGradePanelOpen, setPageReviewOpen,
      setPageSequenceOpen, setPanelSplitActive, setPanelSplitHint, setPanelSplitRatio, setPausedBrushDeleteId, setPerspectiveRulerActive, setPixelArtMode,
      setPixelBrushRadius, setPixelCombine, setPixelForceCircle, setPixelMagneticLasso, setPixelTool, setPointCommentComposer, setPoserInitialDataUrl,
      setPoserInitialElementId, setCharacterShaperOpen, setPoserVrmOpen, setPostCorrection, setPreserveCorners, setPressureCurve, setPressureMinSize,
      setProductionBibleOpen, setProductionInsightsOpen, setProjectActionsOpen, setPublicationOperationsOpen, setPublishPackageOpen, setPuppetWarpActive,
      setPuppetWarpPins, setQuickAccessPaletteOpen, setQuickActionsOpen, setQuickActionsPreferences, setQuickComicOpen, setQuickMaskBrushMode,
      setQuickMaskHardness, setQuickMaskOpacity, setQuickMaskRadius, setQuickMaskTintColor, setQuickMaskTintOpacity, setQuickSelectTolerance,
      setQuickShapeActive, setQuickStartOpen, setRailMoreOpen, setRasterFavoriteOnly, setReferencePanelOpen, setRenamingAssetId, setRenamingAssetName,
      setRightPanelOpen, setRightPanelOpenWithOverride, setSavedBrushes, setScale, setScenarioImageReferenceDocument, setScenarioOpen,
      setScenarioSceneCountHint, setScenarioStoryText, setSceneSimilarAnchorId, setSceneSnapshotOpen, setScrollPreviewOpen, setReaderPreviewOpen,
      setSelectedId, setShapeFill, setSharedDocumentNotice, setSharedDocumentScope, setShortcutsOpen, setShowAlignmentGuides, setShowGrid,
      setShowWebtoonGuides, setSilkGenerativeSpec, setSmudgeRadius, setSmudgeStrength, setSnapEnabled, setSnapEnabledVisible, setStabilizer,
      setStabilizerMode, setStampTuning, setStoryboardGridOpen, setStrokeWidth, setStudioBlendPreview, setStudioCommentFocusRequest,
      setStudioCommentPinsHidden, setStudioFilterApplying, setStudioFilterPreview, setStudioFilterSession, setStudioLayerLiftOptions,
      setStudioRasterHandoffCandidate, setSymmetryCenterX, setSymmetryCenterY, setSymmetryRadialCount, setSymmetryType, setTeamPanelOpen, setTiltEnabled,
      setTimelapseOpen, setTimelineFocusedTrackId, setTimelineOpen, setTimelinePlayhead, setTimelinePlaying, setTipAngle, setTipRoundness,
      setToneSearchQuery, setTool, setTranslateDraft, setTranslateGlossary, setTranslateTargetLocale, setTutorialHubOpen, setUseVelocityPressure,
      setUserGuides, setVelocitySensitivity, setViewTool, setWandTolerance, setWetMixHardness, setWetMixPickup, setWetMixRadius, setWetMixStrength,
      setWetMixWetness, setWillImportChoice, setWriterRoomAiDirection, setWriterRoomAiReview, setWriterRoomOpen, setZoom, setZoomLocked, sfxError,
      sfxLoading, sfxPacks, shapeFill, shared, sharedDocument, sharedDocumentNotice, sharedError, sharedGutters, sharedLoading, sharedLoadingMore,
      sharedNextOffset, shortcutsOpen, showAlignmentGuides, showGrid, showMobileHint, showRulers, showWebtoonGuides, silkGenerativeSpec, smartGuides,
      smudgeActive, smudgeArmed, smudgeBusy, smudgeCursorRef, smudgeRadius, smudgeStrength, sourceHydrationPending, stabilizer,
      stabilizerMode, stageRef, stampTuning, startStudioCommentPlacementSession, storyboardGridOpen, strokeGuideRef, strokeWidth, studioAuthUserId,
      studioBgSceneAssetsError, studioBgSceneAssetsLoaded, studioBgSceneAssetsLoading, studioBlendPreview, studioBrushCatalogHandlers,
      studioBrushR8GrainRenderElements, studioCanvasCommentPins, studioCanvasViewportHandlers, studioCanvasWorkAssetRenderProjection, studioCommentActor,
      studioCommentAnchorOptions, studioCommentFocusRequest, studioCommentInteractionNotice, studioCommentPinReanchorDisabledReason,
      studioCommentPinReanchorableThreadIds, studioCommentPinsHidden, studioCommentSharedReplyController, studioCommentSyncError,
      studioCommentThreadPopoverScreenProjectionHandlers, studioCommentThreadPopoverTarget, studioCommentThreadSession, studioCommentThreadSessionView,
      studioCommentViewDocument, studioComments, studioCrdtDocument, studioCrdtOperationSyncReady, studioEmeresAssetsError, studioEmeresAssetsLoaded,
      studioEmeresAssetsLoading, studioFilterApplyBusyRef, studioFilterApplying, studioFilterDialogImage, studioFilterDialogMutationLockReason,
      studioFilterDialogMutationLocked, studioFilterMaskMasterRenderElements, studioFilterPreparationBusy, studioFilterPreview, studioFilterSession,
      studioFilterSessionIdRef, studioFilterTargetLabel, studioFilterUnavailableReason, studioHistoryRetention, studioHistorySidecarRedoAvailable,
      studioHistorySidecarUndoAvailable, studioInspectorAsideHandlers, studioLayerLiftDisabledReason, studioLayerLiftOptions, studioLayerLiftUi,
      studioLayerLiftUiRef, studioLazyPanelStackHandlers, studioLegacyCommentThreadIdSet, studioLiveJam, studioLiveParticipant, scopedWriteRuntime,
      studioLiveRoomRef, studioLiveTransportFactory, studioMainMenuGroups, studioMenubarActivePageLabel, studioMenubarContentHandlers,
      studioMenubarPageLabels, studioMobileEditingDockHandlers, studioOnCanvasSurfaceHandlers, studioOptionalAssets, studioOptionsBarsDrawModel,
      studioOptionsBarsHandlers, studioOptionsBarsSelectionModel, studioPageListPaneHandlers, studioPointCommentScreenProjectionHandlers,
      studioRasterAuthorizedAuthorityKey, studioRasterHandoffBlocked, studioRasterHandoffGates, studioRasterHiddenOperationIds,
      studioRasterOverlayElements, studioRevisionProjectGenerationRef, studioRootRef, studioSfx, studioMarketplaceCloudSyncRetry,
      studioMarketplaceCloudSyncRetryPending, retryStudioMarketplaceCloudSync, studioStickerAssetsError, studioStickerAssetsLoaded,
      studioStickerAssetsLoading, studioTeamCommentCapabilities, studioTeamCommentsSyncing, studioTeamCommentsWorkId, studioTeamUnreadCommentIdSet,
      studioWorkAssetRenderPlaceholders, studioWorkAssetRenderProjection, submitStudioCommentThreadReply, submitStudioPointComment, symmetryCenterX,
      symmetryCenterY, symmetryRadialCount, symmetryType, tagsText, teamPanelOpen, textAiConfigured, textAiTransport, tiltEnabled, timelapseCapturing,
      timelapseOpen, timelineFocusedTrackId, timelineOpen, timelinePlayhead, timelinePlaying, timelinePreviewFrame, tipAngle, tipRoundness, title,
      titleInputRef, pendingSaveIntent, onContinuePendingSave: continuePendingSaveIntent, onClearWorkMetadataError: clearWorkMetadataValidationError,
      toggleCanvasWideMode, toggleSelectedElementsLocked, toneSearchQuery, tool, trRef, translateBusy, translateDraft, translateError, translateGlossary,
      translateProgress, translateTargetLocale, tutorialHubOpen, tutorialInitialId, uiDensityMode, dismissWorkModeSuggestion, undo, undoBrushDelete,
      useVelocityPressure, userGuides, vanishingPoints, velocitySensitivity, viewTool, viewTransformSuppressed, wandTolerance, watermark,
      watermarkPreferenceSnapshot, webGpuPreviewAuthorized, webGpuPreviewStrokes, webGpuViewportSurface, webtoonGuides, webtoonTheme, wetMixActive,
      wetMixArmed, wetMixBusy, wetMixHardness, wetMixPickup, wetMixRadius, wetMixStrength, wetMixWetness, willImportChoice, workHydrated,
      workHydrationFailed, workHydrationError, workHydrationUnsupportedFormat, workId, workspaceControlSide, workspaceMenuEpoch, workspacePersistence,
      workspaceState, studioDrawingClarityBaseline, workspaceSyncNotice, writerRoom, writerRoomAiBusy, writerRoomAiDirection, writerRoomAiError,
      writerRoomAiReview, writerRoomCanvasPlan, writerRoomOpen, zoom, zoomLocked, autosaveDocumentLeadership, bg, densityShowsStatusRail, hi,
      menuEditRedoDisabled, menuEditUndoDisabled, proDrawPrefs, studioRasterHandoffBaseKey,
      studioRasterVisibleDocumentRect, studioRoute, visibleLeftPanelOpen, visibleRightPanelOpen,
    },
    ownsSoleLocalDraft, workId, scopedWriteAuthority: scopedWriteRuntime.authority, studioAuthUserId,
    authorizedWorkAssetScopeId, bg3dInitialElementId, autosaveKey, projectBackupUnavailableReason,
    studioAuthReady, saving, documentReloadRequired, sourceHydrationPending, workHydrationFailed,
    collaborationDocumentUnavailable, initialRecoveryBlocked, autosaveCheckFailed, hasAutosave,
    collaborationDocumentLocked, collaborationOperationSyncPending, pageEditLocked, masterEditMode,
    persistLeadershipAllowsDraw, workHydrated, autosaveChecked, hardCanvasInteractionBlock,
    activeSurfaceReviewLocked, timelapseCapturing, captureStudioMutationTicket, canApplyStudioMutation,
    addRenderedImage, gapPenTargetId: gapPen.targetId, selectedId, pixelTool, openSmartShapeEditor,
    ensureStudioToolsCompanionRuntime, companionRuntimeRef, companionReferenceWindowRef,
    announceDrawingShortcut, translate: t, canRefineLiquify, selected, liquifyMode, applyLiquifyStroke,
    showQuickStartFlag: showQuickStart, quickStartOpen,
    studioLayerLiftGeneralSubjectAvailable: studioLayerLiftGeneralProviderRef.current !== null || Boolean(ensureStudioLayerLiftRuntime),
    applyGroupSelectionState,
    scopedCanvasDrawingAvailable: canStartStudioScopedDrawing(collaborationAccessRef, scopedCanvasBoundaryRef, tool),
    scopedSavePendingConfirmation: scopedDraftSaveState.pendingConfirmation,
    studioMarketplaceCloudSyncRetryControllerRef, setStudioMarketplaceCloudSyncRetryPending,
    setStudioMarketplaceCloudSyncRetry, statusNotice, linked3dReviewMessage: selectedLinked3dReview?.message,
  });
  const editorSurface = (
    <StudioCuttoonEditorView
      {...editorViewProps}
      activeSurfaceReviewLocked={activeSurfaceReviewLocked}
      selected={selected}
      studioLiveGesturePreviewAdapter={studioLiveGesturePreviewAdapter}
      canvasH={canvasH}
      canvasFlipH={canvasFlipH}
      canvasRotation={canvasRotation}
      snapEnabled={snapEnabled}
      gridSize={gridSize}
      effScale={effScale}
      zoomHostRef={zoomHostRef}
      wrapRef={wrapRef}
      pageEditLocked={pageEditLocked}
      collaborationDocumentLocked={collaborationDocumentLocked}
      isMobile={isMobile}
      canvasOnlyMode={canvasOnlyMode}
      mobileImmersive={mobileImmersive}
      presentationPanelsHidden={presentationPanelsHidden}
      assets={assets}
      assetsLoaded={assetsLoaded}
      assetsLoading={assetsLoading}
      assetFavoriteState={assetFavoriteState}
      cancelPaperVectorRefinement={cancelPaperVectorRefinement}
      collaborationLockMessage={collaborationLockMessage}
      commentsPanelMounted={commentsPanelMounted}
      draftCollaboration={draftCollaboration}
      elements={elements}
      exportMenuRef={exportMenuRef}
      groups={groups}
      inkMeshLivePreviewRuntime={inkMeshLivePreviewRuntime}
      masterEditMode={masterEditMode}
      menuRef={menuRef}
      mobileInspectorSnap={mobileInspectorSnap}
      projectActionsRef={projectActionsRef}
      propsSheetRef={propsSheetRef}
      setCurrentPageId={setCurrentPageId}
      setMobileInspectorSnap={setMobileInspectorSnap}
      setPublishPreflightOpen={setPublishPreflightOpen}
      saveIntentScope={{ ownerId: studioAuthUserId, documentKey: autosaveKey }}
      {...offlineSceneNotice.viewProps}
      studioLeftToolRailHandlers={studioLeftToolRailHandlers}
      studioToolBeltContentHandlers={studioToolBeltContentHandlers}
      workMode={workMode}
      setWorkMode={setWorkMode}
      suggestedWorkMode={suggestedWorkMode}
      uiChromeExposure={uiChromeExposure}
      uiAdvancedToolsExpanded={uiAdvancedToolsExpanded}
      setUiAdvancedToolsExpanded={setUiAdvancedToolsExpanded}
      uiFirstScreenExposure={uiFirstScreenExposure}
      saveSyncStore={saveSyncStore}
      requestSaveFlush={() => { if (scopedDraftSaveState.pendingConfirmation || (collaborationDocumentLocked && scopedDraftSaveState.available)) void handleSave("draft", { preserveEditor: true }); else setAutosaveRetryNonce((current) => current + 1); }}
      validateRecoveryAccess={validateRecoveryAccess}
      onRetrySourceHydration={retrySourceHydration}
      drawingShortcutNoticeStore={drawingShortcutNoticeStore}
      {...drawingPractice.viewProps}
      remixId={remixId}
    />
  );

  return (
    <StudioCanvasEyedropperProvider value={canvasEyedropper}>
    <StudioFilterDialogIntentContext value={preloadStudioFilterDialog}>
      <StudioColorProofProvider page={activePage} color={color} disabled={activePageMutationLocked || masterEditMode}
        getCurrentPage={() => (pagesHistoryRef.current[pagesHiRef.current] ?? pages).find(page => page.id === currentPageIdRef.current)}
        capture={() => rasterExportOrchestration.handleCapturePagesForPreset("current")}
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
        {editorSurface}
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
            <div className="fixed inset-0 z-[120] grid place-items-center bg-bg/80 p-4 backdrop-blur-sm" role="status">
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
