/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { lazy as createSidebarLazy, Suspense as SidebarSuspense, useState as useSidebarState } from "react";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { StudioMarketplaceModelImportMount } from "./StudioMarketplaceModelImportMount";
import { StudioBg3dSceneDirectorPanel } from "./StudioBg3dSceneDirectorPanel";

import type { StudioBg3dSceneGoal } from "./StudioBg3dSceneDirectorPanel";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { StudioBg3dTaskNavigation } from "./StudioBg3dTaskNavigation";
import { StudioBg3dEditorSidebarExtras } from "./StudioBg3dEditorSidebarExtras";
import { StudioBg3dGlbTexturePaintMount } from "./StudioBg3dGlbTexturePaintMount";
import { StudioBg3dMissingTexturePanel } from "./StudioBg3dMissingTexturePanel";
import { StudioBg3dSkpInteractionPanel } from "./StudioBg3dSkpInteractionPanel";
import { StudioBg3dSidebarOutputTools } from "./StudioBg3dSidebarOutputTools";
import { StudioBg3dDesktopWindowOpacity } from "./StudioBg3dDesktopWindowOpacity";
import { useStudioBg3dWebglContextState } from "./useStudioBg3dWebglContextState";
import { listOfferedStudio3dCommands } from "./studio-bg3d-grade-plates";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { bg3dPanelStatusText } from "../studio-bg3d-panel-status-i18n";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { hasStudioBg3dTemplateContent } from "./studio-bg3d-measurement-template";

const LazyVerifiedScenesPanel = createSidebarLazy(() =>
  import("./StudioBg3dVerifiedScenesPanel").then(module => ({ default: module.StudioBg3dVerifiedScenesPanel })),
);

const LazySidebarCharacterCompositePanel = createSidebarLazy(() =>
  import("./StudioBg3dCharacterCompositePanel").then((m) => ({
    default: m.StudioBg3dCharacterCompositePanel,
  })),
);
const LazySidebarModelingProDrawer = createSidebarLazy(() =>
  import("./StudioBg3dModelingProDrawer").then((m) => ({
    default: m.StudioBg3dModelingProDrawer,
  })),
);

export function StudioBg3dEditorSidebar({ h, experienceMode = "pro", onOpenPro = () => {} }: { h: Record<string, any>; experienceMode?: "simple" | "pro"; onOpenPro?: () => void }) {
  const t = useT();
  const bt = useBilingual("StudioBg3dEditorSidebar");
  const webglContextState = useStudioBg3dWebglContextState();
  const {
    THREE, OrbitControls, OrthographicCamera, PerspectiveCamera, TransformControls, View,
    Canvas, useThree, Aperture, Boxes, Camera, ChevronDown, CircleDashed, Copy, Crosshair, Eye,
    Link2,
    EyeOff, Globe, Hexagon, Home, Layers, LayoutTemplate, Loader2, LocateFixed, Lock, Magnet,
    Maximize2, Move, MoveDown, PencilLine, Redo2, RotateCcw, RotateCw, Ruler, Save, ScanLine,
    Scissors, Trash2, SunMoon, Undo2, Unlock, Upload, SlidersVertical, X, ZoomIn, ZoomOut,
    Suspense, useEffect, useEffectEvent, useCallback, useLayoutEffect, useRef, useState,
    Fragment, lazy, createPortal, flushSync, createStudioBg3dAiMethodReferenceCapture,
    COMPOSITE_CATEGORIES, COMPOSITE_CATEGORY_LABELS, COMPOSITE_PRESETS,
    instantiateCompositePreset, cloneBgCustomModelInstances, createBgCustomModelInstance,
    duplicateBgCustomModelInstance, isStudioBg3dThreeTwoBoneIkChainSupported,
    measureBg3dObjectSize, parseBg3dSceneWithModelsFromDataUrl, StudioBg3dThreeOperationError,
    clonePrimitives, createPrimitive, duplicatePrimitive, PRIMITIVE_DEFS,
    BG_SCENE_TEMPLATE_CATEGORIES, BG_SCENE_TEMPLATE_CATEGORY_LABELS, BG_SCENE_TEMPLATES,
    instantiateSceneTemplate, BG_SKY_PRESETS, getSkyPreset, normalizePanoramaRotationDegrees,
    createStudioGeneric3dRightsFromAttachment, createStudioGeneric3dVerifiedManifest,
    createStudioGeneric3dPoseProxies, mergeStudioGeneric3dWorkflowMaps,
    normalizeStudioGeneric3dClassification, normalizeStudioGeneric3dSourceFormat,
    parseStudioGeneric3dWorkflowMetadata, createTwoBoneDefaultPoleTarget,
    createStudioShared3dCharacterShadowEntity, StudioGeneric3dModelModePanel,
    StudioToolHintTarget, useStudioBg3dSharedCharacterStatus, useStudioModalSheet,
    snapshotStudioBg3dLiveAnimationPlayback, STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION,
    STUDIO_BG3D_BEAUTY_RGBA8_PROFILE, STUDIO_BG3D_DEPTH_FLOAT32_PROFILE,
    STUDIO_BG3D_NORMAL_PROFILE, STUDIO_BG3D_STABLE_ID_PROFILE,
    normalizeStudioBg3dArtifactCaptureResultV2, copyStudioBg3dBundledEnvironmentLibraryEntries,
    isStudioBg3dViewportControlTarget, readStudioBg3dObjectWorldBounds,
    readStudioBg3dWorldSurfaceHit, fitStudioBg3dCameraToBounds,
    applyOrDeferStudioBg3dHistoryCamera, resolveStudioBg3dCameraGestureCommitView,
    createStudioBg3dCameraUpForDutchRoll, readStudioBg3dCameraDutchRollDegrees,
    resolveStudioBg3dCameraDistanceLimits, resolveStudioBg3dCameraNearClip,
    resolveStudioBg3dCameraUpVector, createStudioBg3dCaptureBackgroundSnapshot,
    studioBg3dCaptureBackgroundRequestFromSnapshot, registerStudioBg3dCaptureExcludedObject,
    STUDIO_BG3D_CAPTURE_ASPECT_PRESETS, createStudioBg3dDocumentCaptureAspectPreset,
    matchStudioBg3dCaptureAspectPreset, normalizeStudioBg3dCaptureAspectRatio,
    resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings,
    applyStudioBg3dCaptureFrameViewOffset, BgAnimationPlayhead, LtRangeControl, LtToggleRow,
    PanoramaRotationNumberField, Vec3Field, StudioBg3dDestructiveMutationGuard,
    deriveStudioBg3dGlbValidationPolicy, resolveStudioBg3dDeviceQuality,
    acquireStudioBg3dCaptureAdapterAfterViewTransition, CAMERA_PRESETS, canonicalSceneDocument,
    captureStudioBg3dRaster, collectDeviceSignals, createStudioBg3dHistorySnapshot,
    createStudioBg3dShotId, degToRad, describeStudioBg3dPhysicsStatus, eulerDegreesToQuaternion,
    formatBg3dSunTime, generateLtUserPresetId, getStudioBg3dCaptureSourceSize,
    loadStudioBg3dThreeWebglCaptureRuntime, ltTonePreviewStyle, ltUserPresetFailureMessage,
    matchingLtPreset, quaternionToEulerDegrees, radToDeg, resolveDeviceQuality,
    SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE, studioBg3dHistoryDocumentAtView,
    studioBg3dMagicCaptureCompatibilityMessage, waitForStudioBg3dPaintFrame,
    createStudioBg3dModelImportActions, CONTROL_BUTTON, ICON_BUTTON, cx, canSetStudioBg3dParent,
    collectStudioBg3dEffectivelyVisibleEntityIds, resolveStudioBg3dHierarchy,
    planStudioBg3dImmersiveStage, studioBg3dImmersiveStageFailureMessage,
    resolveStudioBg3dInsertBackgroundFromDocument, resolveStudioBg3dInsertBackgroundMode,
    STUDIO_BG3D_LENS_MAX_FOCAL_MM, STUDIO_BG3D_LENS_MIN_FOCAL_MM, STUDIO_BG3D_LENS_PRESETS,
    computeStudioBg3dTwoPointPerspective, isStudioBg3dTwoPointPerspectiveActive,
    studioBg3dFocalLengthToFovDegrees, studioBg3dFovDegreesToFocalLength,
    resolveStudioBg3dLtCaptureSize, encodeStudioBg3dLtLayers,
    EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD, createStudioBg3dLtUserPreset,
    deleteStudioBg3dLtUserPreset, renameStudioBg3dLtUserPreset, upsertStudioBg3dLtUserPreset,
    getProductStudioBg3dLtPresetSqliteRepository, STUDIO_BG3D_LT_BUILT_IN_PRESETS,
    STUDIO_BG3D_LT_PRESET_MAX_COUNT, STUDIO_BG3D_LT_PRESET_MAX_DESCRIPTION_LENGTH,
    STUDIO_BG3D_LT_PRESET_MAX_NAME_LENGTH, applyStudioBg3dLtPreset,
    STUDIO_BG3D_LT_RENDER_MAX_PIXELS, renderStudioBg3dLtLayersInWorker,
    StudioBg3dLtRenderWorkerError, buildStudioBg3dMagicFilterMask,
    encodeStudioBg3dMagicMaskPngDataUrl, captureStudioBg3dMagicObjectIds,
    STUDIO_BG3D_MAGIC_OBJECT_ID_RUNTIME_CAPABILITIES, resolveStudioBg3dMagicSelection,
    STUDIO_BG3D_MEASUREMENT_MAX_REFERENCES, classifyStudioBg3dMeasurementInference,
    createStudioBg3dMeasurementDocument, formatStudioBg3dMeasurementLength,
    lockStudioBg3dMeasurementLength, measureStudioBg3dWorldPoints,
    resolveStudioBg3dMeasurementGuide, readStudioBg3dMeasurementPointFromThreeEvent,
    StudioBg3dStaleModalOperationError, studioBg3dModalOperationCoordinator,
    createStudioBg3dModelAttachment, getStoredBg3dModel, getStoredBg3dModelByHash,
    listBg3dModelLibraryEntries, resolveBg3dModelHash, assertStudioBg3dModelAttachmentAdmission,
    calculateStudioBg3dPlacedModelBytes, StudioBg3dModelPlacementAdmissionError,
    totalStudioBg3dModelAttachmentBytes, admitAndCacheModel, attachmentMatchesRecord,
    bindModelAttachment, disposeModelCache, readGenericWorkflowMapsFromAttachments,
    withStudioGeneric3dWorkflowMetadata, encodeStudioBg3dModelThumbnailPng,
    applyStudioBg3dMoodRig, resolveStudioBg3dAppliedMoodRig, STUDIO_BG3D_MOOD_RIGS,
    applyStudioBg3dSnapToTransform, DEFAULT_STUDIO_BG3D_SNAP_SETTINGS,
    filterStudioBg3dLayerItems, groundModelTransform, groundPrimitiveTransform,
    isBgObjectLocked, isBgObjectTransformBlocked, isBgObjectVisible,
    normalizeStudioBg3dSnapSettings, STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG,
    STUDIO_BG3D_TRANSLATE_STEP_OPTIONS, studioBg3dSnapSettingsSummary,
    deriveStudioBg3dVanishingPoints, applyStudioBg3dPhysicsTransforms,
    createStudioBg3dPhysicsWorld, STUDIO_BG3D_PHYSICS_MAX_DYNAMIC_BODIES,
    createStudioBg3dPhysicsSessionSourceToken, isStudioBg3dPhysicsSessionSourceCurrent,
    createStudioBg3dPhysicsThreeJob, measureStudioBg3dPhysicsModelLocalBounds,
    projectStudioBg3dPhysicsSamples, STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY,
    sampleStudioBg3dPhysicsTimeline, isStudioBg3dPhysicsTransientPhase,
    STUDIO_BG3D_PHYSICS_GRAVITY, planStudioBg3dModelPlacementRecipe,
    createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession,
    calculateStudioBg3dProceduralSceneUsage, getStudioBg3dProceduralStarterAsset,
    planStudioBg3dProceduralStarterInsertion, StudioBg3dPrimitiveGeometryPool,
    resolveStudioBg3dFrameLoop, resolveStudioBg3dReturnFocus,
    createStudioBg3dRigPoseBakeHistoryTransition, mutateStudioBg3dAimConstraint,
    mutateStudioBg3dPoseOverride, mutateStudioBg3dTwoBoneIkConstraint,
    resolveStudioBg3dRigSelection, clampStudioBg3dRoomSpec, getStudioBg3dRoomPreset,
    instantiateStudioBg3dRoomBuild, createStudioBg3dRuntimeSnapshot,
    DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER,
    DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, DEFAULT_STUDIO_BG3D_POSE_LAYER,
    DEFAULT_STUDIO_BG3D_MORPH_LAYER, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS,
    applyStudioBg3dShot, captureStudioBg3dShot, duplicateStudioBg3dShot, moveStudioBg3dShot,
    normalizeStudioBg3dSceneDocument, removeStudioBg3dShot, STUDIO_BG3D_FOG_MIN_GAP,
    STUDIO_BG3D_FOG_PRESETS, planStudioBg3dDeletedAttachmentReconciliation,
    planStudioBg3dSceneEntityRemoval, hydrateStudioBg3dDocumentToRuntime,
    tryAdaptStudioBg3dRuntimeToDocument, DEFAULT_STUDIO_BG3D_SECTION_PLANE_STATE,
    STUDIO_BG3D_SECTION_AXES, STUDIO_BG3D_SECTION_AXIS_LABELS, STUDIO_BG3D_SECTION_OFFSET_LIMIT,
    createStudioBg3dSemanticRenderPassPlan, collectStudioBg3dShadowSceneBounds,
    fitStudioBg3dDirectionalShadowFrustum, readStudioBg3dShadowGeometryLocalBounds,
    readStudioBg3dShadowModelLocalBounds, acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
    verifyStudioBg3dSharedCharacterCaptureAuthorityLease,
    createStudioBg3dLinkedCharacterCapture,
    createStudioBg3dSharedCharacterGroundSurfaceRevision,
    resolveStudioBg3dSharedStageMutationBlockedReason, createStudioBg3dShotBatchExportRunner,
    STUDIO_BG3D_SHOT_BATCH_PASSES, STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
    projectStudioBg3dShotVisibilityToRuntime, createStudioBg3dBabylonDiagnosticDocument,
    hasStudioBg3dBabylonDiagnosticBeautyVariation, hasStudioBg3dBabylonDiagnosticDepthVariation,
    hasStudioBg3dBabylonDiagnosticNormalVariation, hasStudioBg3dBabylonDiagnosticStableIds,
    studioBg3dBabylonDiagnosticErrorMessage, DEFAULT_STUDIO_BG3D_SUN_RIG_CONFIG,
    STUDIO_BG3D_SUN_TIME_PRESETS, applyStudioBg3dSunRig, resolveStudioBg3dSunLightState,
    buildStudioBg3dSurfacePresetOverride, STUDIO_BG3D_SURFACE_PRESETS,
    collectStudioBg3dSurfaceSelectionSubtreeIds, collectStudioBg3dSurfaceTargetPathIds,
    planStudioBg3dMultiSurfaceSnap, STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS,
    deleteBg3dTemplate, instantiateBg3dTemplateDocument, listBg3dTemplates, saveBg3dTemplate,
    calculateStudioBg3dThreeReparentTransform, calculateStudioBg3dThreeWorldMatrix,
    calculateStudioBg3dThreeWorldDeltaTransform,
    resolveStudioBg3dThreeCenterGroundLocalPosition, applyStudioBg3dThreeWebglRenderSettings,
    ADD_BUTTONS, BG_PANEL_TABS, BG3D_VIEWPORT_HINTS, DEFAULT_LT_USER_PRESET_DESCRIPTION,
    EMPTY_THREE_ANIMATION_CLIPS, EMPTY_THREE_JOINTS, EMPTY_THREE_MORPH_TARGETS,
    loadStudioBg3dBabylonSpecialistEntry, loadStudioBg3dModelThumbnailRuntime,
    LT_EXPORT_HEIGHTS, LT_TONE_MODE_LABELS, LT_TONE_PATTERN_LABELS, LT_TONE_TYPE_LABELS,
    SEMANTIC_MATERIAL_CONFIDENCE_LABELS, SEMANTIC_MATERIAL_SLOT_LABELS,
    STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS,
    TRANSFORM_MODES, VIEW_EDITOR_SECTIONS, VIEWPORT_BTN, StudioBg3dActionFooter,
    StudioBg3dDirectionalShadowLight, StudioBg3dImmersivePanel, StudioBg3dLtPanel,
    StudioBg3dMeasurementPanel, StudioBg3dMeasurementViewport, StudioBg3dPhysicsPanel,
    StudioBg3dPhysicsTransport, StudioBg3dPlacementPointerController,
    StudioBg3dRoomBuilderPanel, StudioBg3dWebtoonBackgroundPicker, StudioBg3dSceneFog, BgAdaptiveDprController,
    BgCustomModelInstanceBatch, BgCustomModelMesh, BgGroundHelper, BgPlacementPreview,
    BgPrimitiveMesh, BgScaleGuide, BgSectionPlaneController, BgViewportController,
    SkyClearColorController, StudioBg3dThreeRenderSettingsController, StudioBg3dScenePanorama,
    StudioBg3dSceneTemplatePanel, StudioBg3dUserTemplateLibraryPanel, StudioBg3dShapesPanel,
    StudioBg3dSharedCharacterSceneContent,
    StudioBg3dSharedCharacterStatusOverlay, StudioBg3dSharedStagePanel, StudioBg3dViewPanel,
    StudioBg3dImmersiveRenderBridge, StudioBg3dWebXrSessionBridge, StudioBg3dCaptureAdapter,
    StudioBg3dCaptureRequest, StudioBg3dImmersiveStagePlan, StudioBg3dImportProgress,
    StudioBg3dModelThumbnailCaptureController, StudioBg3dModelThumbnailThreeCaptureHandle,
    StudioBg3dPhysicsTimelineWorkerSession, StudioBg3dShotBatchPass,
    StudioBg3dShotBatchRecoveryScope, StudioBg3dShotBatchRecoverySession,
    StudioBg3dShotBatchRecoveryStore, StudioBackground3DInsertResult, StudioToolHintSpec,
    StudioWebXrMode, StudioWebXrSessionController, StudioWebXrSessionState,
    StudioWebXrSupportSnapshot, open, initialDataUrl, initialScene, seedSceneTemplateId,
    seedPrimitiveKind, onSeedObjectInsertConsumed, sharedSceneSession, sharedStageResolution,
    sharedStageSessionScopeKey, sharedCharactersLinkedToOtherBackgroundCount, operation,
    recoveryScope, validateRecoveryAccess, onWebXrCleanupPendingChange, onClose, onInsert,
    onUseAsAiMethodReference, documentCanvasSize, primitiveGeometryPool, adaptiveDprScale,
    setAdaptiveDprScale, sharedCharacterCaptureAuthorityDraft,
    sharedCharacterCaptureAuthorityPayloadKey, readSharedCharacterCaptureAuthorityDraft,
    sharedCharacterCaptureAuthorityPayloadKeyRef, sharedCharacterCaptureAuthorityRevisionRef,
    sharedCharacterCaptureStatusFenceRef, updateSharedCharacterStatusWithCaptureFence,
    acquireSharedCharacterCaptureAuthority, verifySharedCharacterCaptureAuthority, primitives,
    setPrimitives, selectedIds, setSelectedIds, transformMode, setTransformMode, lineArtPreview,
    setLineArtPreview, magicLayerEnabled, setMagicLayerEnabled, isTransforming,
    setIsTransforming, isQuadView, setIsQuadView, webXrBridgeGeneration,
    setWebXrBridgeGeneration, webXrCanvasGeneration, setWebXrCanvasGeneration,
    webXrSessionStateRef, webXrControllerRef, webXrRestoreCameraRef, webXrCleanupPromiseRef,
    webXrRendererRecreationPendingRef, webXrCloseRequestedRef, webXrOpenRef, webXrMountedRef,
    viewTopRef, viewFrontRef, viewRightRef, viewPerspRef, isCapturing, setIsCapturing, error,
    librarySaveNotice,
    setError, activePanelTab, setActivePanelTab, modelsPanelActivated, setModelsPanelActivated,
    viewEditorSection, setViewEditorSection, babylonDiagnosticAbortRef,
    babylonDiagnosticGenerationRef, physicsPhase, setPhysicsPhase, physicsDurationSeconds,
    setPhysicsDurationSeconds, physicsGroundEnabled, setPhysicsGroundEnabled, physicsProgress,
    setPhysicsProgress, physicsCurrentSeconds, setPhysicsCurrentSeconds, physicsError,
    setPhysicsError, physicsPreviewRevision, setPhysicsPreviewRevision, ltEditorSection,
    setLtEditorSection, ltPresetPanelActivated, setLtPresetPanelActivated,
    ltUserPresetRepository, ltUserPresetHydrationGenerationRef,
    ltUserPresetMutationGenerationRef, ltUserPresetPayload, setLtUserPresetPayload,
    ltUserPresetNotice, setLtUserPresetNotice, ltPreferredPresetId, setLtPreferredPresetId,
    ltManagedUserPresetId, setLtManagedUserPresetId, ltDeleteConfirmId, setLtDeleteConfirmId,
    ltUserPresetName, setLtUserPresetName, ltUserPresetDescription, setLtUserPresetDescription,
    viewportHinted, setViewportHinted, canUndo, setCanUndo, canRedo, setCanRedo, shotNameDraft,
    setShotNameDraft, shotBatchExcludedIds, setShotBatchExcludedIds, shotBatchPasses,
    setShotBatchPasses, shotBatchIncludeLayeredPsd, setShotBatchIncludeLayeredPsd,
    shotBatchIncludeContactSheet, setShotBatchIncludeContactSheet, shotBatchExportHeight,
    setShotBatchExportHeight, shotBatchProgress, setShotBatchProgress, shotBatchRecoverySummary,
    setShotBatchRecoverySummary, isBatchRenderingShots, compositeCategory, setCompositeCategory,
    sceneTemplateCategory, setSceneTemplateCategory, roomBuilderSpec, setRoomBuilderSpec,
    sunRigConfig, setSunRigConfig, sectionPlane, setSectionPlane, scaleGuideVisible,
    setScaleGuideVisible, measurementActive, setMeasurementActive, measurementStatus,
    setMeasurementStatus, measurementActiveRef, snapSettings, setSnapSettings, surfaceSnapArmed,
    setSurfaceSnapArmed, surfaceSnapAlignNormal, setSurfaceSnapAlignNormal, surfaceSnapStatus,
    setSurfaceSnapStatus, layerQuery, setLayerQuery, customModels, setCustomModels,
    modelLibrary, setModelLibrary, placementSession, setPlacementSession, placementSessionRef,
    placementTokenSequenceRef, modelRenderer, setModelRenderer, modelRendererRef,
    isUploadingModel, setIsUploadingModel, modelImportProgress, setModelImportProgress,
    modelImportAbortRef, modelThumbnailCaptureAbortRef, modelThumbnailCaptureEpochRef,
    modelThumbnailGpuLeaseRef, modelAnimationTimeReadersRef, modelRigBakeReadersRef,
    ikEndJointSelection, setIkEndJointSelection, morphTargetSelection, setMorphTargetSelection,
    deletingModelId, setDeletingModelId, isRestoringScene, setIsRestoringScene,
    sceneRestoreAbortRef, templateLibrary, setTemplateLibrary, templateLibraryStatus,
    setTemplateLibraryStatus, templateLibraryNotice, setTemplateLibraryNotice,
    templateLibraryLoadRevision, setTemplateLibraryLoadRevision, isSavingTemplate,
    setIsSavingTemplate, applyingTemplateId, setApplyingTemplateId, generateId,
    handleSaveSceneAsTemplate, handleDeleteTemplate,
    failedCloneIds, setFailedCloneIds, readyCloneIds, setReadyCloneIds, unbatchableModelIds,
    setUnbatchableModelIds, sceneBaseDocument, setSceneBaseDocument, savedShots,
    shotBatchSelectedIds, selectedShotBatchPasses, deviceSignals, setDeviceSignals, skyPresetId,
    insertBackgroundIntent, transparentInsert, captureRef, modalDialogRef, modalRootRef,
    viewportApiRef, pendingInitialCameraRef, cameraLensGestureBeforeViewRef,
    cameraLensGestureLatestViewRef, cameraLensGestureTimerRef, viewportHostRef, viewportBoxSize,
    setViewportBoxSize, primitiveObjectsRef, surfaceSnapArmedRef,
    dragInitialSelectedTransformsRef, dragInitialFirstTransformRef, panelScrollRef,
    modelRootCacheRef, modelLoadPendingRef, attachmentByStorageModelIdRef,
    storageModelIdByAttachmentIdRef, componentActiveRef, modalAssetSessionRef,
    captureInFlightRef, invalidateModelThumbnailCaptures, ltInsertAbortRef,
    aiMethodReferenceAbortRef, ltInsertSceneEpochRef, ltMagicSelectionEpochRef,
    ltMagicCaptureGenerationRef, ltInsertRestoreLineArtPreviewRef, destructiveMutationGuardRef,
    shotBatchAbortRef, shotBatchRecoveryRef, shotBatchRecoveryScopeRef,
    shotBatchRecoveryStoreRef, shotBatchAuthorizationEpochRef, physicsPhaseRef, physicsAbortRef,
    physicsAnimationFrameRef, physicsGenerationRef, physicsPlaybackStartedAtRef,
    physicsPlaybackOffsetRef, physicsLastUiUpdateRef, physicsLastFrameTimestampRef,
    latestPhysicsSamplesRef, physicsSessionRef, physicsWorkerSessionRef,
    physicsRuntimeSourceRef, physicsStartButtonRef, physicsTransportActionRef,
    shouldTransferPhysicsFocusRef, isModalAssetSessionCurrent,
    getModelThumbnailCaptureController, acquireModelThumbnailGpuLease,
    startModelThumbnailCaptureBatch, invalidateModalAssetSession, cancelSurfaceSnap,
    handleViewportReady, resetWebXrPresentationUi, finishWebXrControllerCleanup,
    disposeCurrentWebXrControllerGeneration, disposeWebXrControllerForOpenChange,
    handleWebXrControllerReady, handleWebXrSessionStateChange, historyRef, historyIndexRef,
    deviceQuality, hasCloneFailure, hasPendingClone, hasPendingSharedCharacter,
    hasUnavailableSharedCharacter, physicsInteractionLocked, insertBlocked,
    magicLayerSelectedPrimitive, magicLayerLensShift, magicLayerUnavailableReason,
    shotBatchBlockedReason, transitionPhysicsPhase, commitImmediateHistoryTransition, doUndo,
    doRedo, canAdmitSceneNodes, addPrimitive, addComposite, proceduralStarterDisabledReason,
    addProceduralStarterAsset, addSceneTemplate, addPrimitiveRef, addSceneTemplateRef,
    objectInsertSeedKeyRef, addRoomBuild, applyRoomBuilderPreset, handleRoomBuilderSpecChange,
    commitSceneEntityRemoval, removeSceneEntities, deleteSelected, deleteSelectedCustomModel,
    deleteSelectedEntity, duplicateSelected, duplicateSelectedLinked, duplicateSelectedCustomModel,
    applyMultiSelectDelta, updateTransform, updateCustomModelTransform,
    updateCustomModelMaterial, updateCustomModelAnimation, updateCustomModelPose,
    updateCustomModelMorph, updateCustomModelConstraints, reparentSceneEntity,
    registerModelAnimationTime, registerModelRigBake, bakeCustomModelRigConstraints,
    finishModelAnimation, updateColor, applySurfacePreset, togglePrimitiveFlag,
    toggleCustomModelFlag, renameBgObject, groundSelectedEntity, placeSelectedModelRecipe,
    centerAndGroundSelectedEntity, commitCameraViewCommand, zoomCameraBy, applyCameraPreset,
    focusSelectedEntity, registerPrimitiveRef, ensureModelRootCached, publishPlacementSession,
    cancelCustomModelPlacement, moveCustomModelPlacement, rotateCustomModelPlacement,
    commitCustomModelPlacement, addCustomModelToScene, applyUserTemplate, handlePanelTabChange,
    reportLtUserPresetMutationFailure, persistLtUserPresetMutation, currentLtUserPresetDraft,
    saveCurrentLtAsUserPreset, updateManagedLtUserPreset, renameManagedLtUserPreset,
    deleteManagedLtUserPreset, applyLtPreset, updateLtLineSettings, updateLtToneSettings,
    updateLtExportHeight, updateLtExportAspectRatio, updateBackgroundSettings,
    updateLightingSettings, updateRenderExposure, applyMoodRig, applySunRigConfig,
    cameraLensInteractionLocked, commitCameraLensView, finishCameraLensGesture,
    previewCameraLens, updateCameraLens, applyTwoPointPerspective, resetTwoPointPerspective,
    readCurrentCanonicalSceneForShot, commitAppliedShot, captureCurrentShot, applySavedShot,
    duplicateActiveShot, moveSavedShot, removeSavedShot, exportSavedShotsAsZip,
    updateBackgroundTransparency, selectedIdsRef, undoRef, redoRef, deleteSelectedRef,
    onCaptureUpdate, requestModalDismiss, requestUserClose, handleSaveToLibrary,
    handleUseAsAiMethodReference, handleInsert, firstSelectedId, selectedPrimitive,
    selectedCustomModel, selectedEntity, selectedModelCacheEntry, selectedSemanticMaterials,
    selectedSemanticAssignments, selectedCharacterPassPlan, selectedBackgroundPassPlan,
    selectedModelAnimations, selectedModelJoints, selectedGenericModelManifest,
    selectedGenericModelProxies, effectiveGenericModelProxyId,
    changeSelectedGenericModelClassification, changeGenericModelControlMode,
    selectGenericModelProxy, selectedJointByKey, selectedPoseRigSelection, selectedPoseJointKey,
    selectedPoseCanonicalKey, selectedPoseJoint, selectedHasEffectiveRigConstraint,
    selectedRigBakeDisabledReason, selectedAimConstraint, selectedIkProtectedJointKeys,
    selectedAimSuppressedByIk, selectedIkEndCandidates, savedIkEndJointKey,
    requestedIkEndJointKey, selectedIkEndJointKey, selectedIkRigSelection, selectedIkEndJoint,
    selectedIkMiddleJoint, selectedIkUpperJoint, selectedTwoBoneIkConstraint,
    selectedIkChainKeys, selectedIkHasOverlap, selectedIkLimitReached, selectedIkWorldMatrix,
    selectedIkSourceRoot, selectedIkTransformSupported, selectedPoseEulerDegrees,
    selectedModelMorphTargets, selectedMorphTargetCandidateKey, selectedMorphTargetKey,
    selectedMorphOverride, selectedAnimationClip, selectedAnimationDuration,
    commitSelectedPoseOverride, commitSelectedAimConstraint, commitSelectedTwoBoneIkConstraint,
    selectedIsLocked, selectedEntities, canGroundSelection, selectedPlaceableModels,
    snapSettingsSummary, sceneHierarchy, effectivelyVisibleLayerIds, surfaceSnapDisabledReason,
    measurementDisabledReason, focusSelectionDisabledReason, cancelMeasurement,
    measurementInferenceReferences, resolveMeasurementCandidate, updateMeasurementPreview,
    pickMeasurementPoint, handleMeasurementSurfacePreview, handleMeasurementLengthLockChange,
    toggleMeasurement, toggleSurfaceSnap, handleSurfaceSnapPick,
    physicsSelectionUnavailableReason, filteredLayerItems, ltLineSettings, ltToneSettings,
    hasFilledOutput, appliedLtPreset, appliedLtPresetId, appliedMoodRig, managedLtUserPreset,
    ltExportAspectRatio, ltCaptureSafeFrame, ltCaptureSizePreview, ltDocumentAspectPreset,
    ltCaptureAspectPresets, ltCaptureAspectPresetId, ltCaptureAspectLabel, hideOnTab,
    cancelPhysicsAnimationFrame, updatePhysicsProgress, restorePhysicsInitialPose,
    resetPhysicsPreview, failPhysicsPreview, physicsPlaybackFrame, startPhysicsPlayback,
    pausePhysicsPreview, resumePhysicsPreview, startPhysicsPreview, handleStartPhysicsPreview,
    bakePhysicsPreview, runBabylonDiagnostic, pausePhysicsWhenHidden, immersiveSceneActive,
    immersiveTransitionActive, effectiveIsQuadView, mainViewTrackRef, bg3dFrameLoop,
    isMainOrtho, currentFocalLengthMm, sunLightState, selectedSky, panoramaRotation,
    renderedSkyPresetId, fogNear, fogFar, fogSliderMax, selectSceneEntity,
    updateModelCloneStatuses, primitiveById, customModelById, batchCandidatesByModelId,
    batchedNodeIds, renderSceneEntity, sharedCharacterSceneContent, shadowSceneBounds,
    shadowMapSize, keyShadowFit, fillShadowFit, webXrDisabledReason, startStudioBg3dWebXr,
    endStudioBg3dWebXr, sceneContent, mainCameraNearClip, mainCameraUp, applyLensShift,
    mainCameraNode, immersiveCameraNode, mainScenePresentationNode, commonOrbitControls,
    commitSharedCharacterTransform, effectiveSelectedSharedCharacter,
    effectiveSelectedSharedCharacterElementId, includeSharedCharactersInCapture,
    mayApplyEmptySharedStageMutation, selectSharedStageMutation,
    setSelectedSharedCharacterElementId, setSharedStageMaterializationKind,
    setSharedStageMutationKind, sharedCharacterCaptureElementIds,
    sharedCharacterCaptureReadiness, sharedCharacterGroundings,
    sharedCharacterPreviewOmissionCount, sharedCharacterReadyCount,
    sharedCharacterRelationshipLabel, sharedCharacterStatuses, sharedCharacterUnavailableCount,
    sharedCharacters, sharedStageMaterializationKind, sharedStageMutationKind,
    shouldStartOnSharedStageLayerTab, targetHasLinkedCharacters, targetHasSavedSharedScene,
    updateSharedCharacterGrounding, updateSharedCharacterStatus, handleUploadModelFiles,
    handleDeleteModelFromLibrary, placementActive, twoPointPerspectiveActive,
    renderedPanoramaRotation, renderedBackgroundSettings, sharedCharacterGroundSurfaceRevision,
    staticModelBatches, mainCameraFarClip, mainCameraMaxOrbitDistance, quadViewHint,
    snapToggleHint, lineArtPreviewHint, surfaceSnapHint,
    // 파일 분할 때 목록에서 빠져 ReferenceError 를 던지던 식별자들(런타임 값 위치) — 복구.
    canPlaceSelectedModelRecipe, centerGroundSelectionDisabledReason, layerListItems, selectedAimConstraints, selectedIkDefaultPole, selectedIkDefaultTarget, selectedTwoBoneIkConstraints, setPoseJointSelection,
    sceneRecoveryError, sharedStageUpdateBlockedReason,
  } = { ...R, ...h } as typeof R & Record<string, any>;
  const simpleMode = experienceMode === "simple";
  // "자동 단면"(카메라 쪽 벽 숨김) 설정 — 문서에 저장하지 않는 입력 편의다. 원클릭 웹툰 배경은 기본 켜짐(켜면 숨긴 벽을
  // 안내하고 한 번에 되돌리는 버튼을 준다), 방 만들기는 기본 꺼짐(예전 "방 추가"와 같은 동작)이라 따로 둔다.
  const [webtoonAutoCutaway, setWebtoonAutoCutaway] = useState(true);
  const [roomPanelAutoCutaway, setRoomPanelAutoCutaway] = useState(false);
  const [sidebarModelingProOpen, setSidebarModelingProOpen] = useSidebarState(false);
  const [sidebarCompositeStageOpen, setSidebarCompositeStageOpen] = useSidebarState(false);
  // 템플릿 탭 보조 패널은 기본 접힘 — 씬 템플릿·방 만들기가 핵심이고, 검증 장면·내 템플릿은
  // 필요할 때 열어 쓴다. 닫힌 동안은 마운트하지 않아 지연 청크도 함께 미룬다.
  const [sidebarVerifiedScenesOpen, setSidebarVerifiedScenesOpen] = useSidebarState(false);
  const [sidebarUserTemplateLibraryOpen, setSidebarUserTemplateLibraryOpen] = useSidebarState(false);
  const simplePanelCopy: Record<string, { label: string; hint: string }> = {
    shapes: { label: "소품", hint: "가구와 물건, 기본 도형 놓기" },
    templates: { label: "배경", hint: "교실이나 거리, 카페 같은 장소 만들기" },
    layers: { label: "장면", hint: "장면 속 인물과 배경, 소품 관리" },
    view: { label: "구도", hint: "카메라 각도와 원근, 조명으로 장면 연출" },
    lt: { label: "웹툰", hint: "선화와 톤, 컬러 가이드로 작화 준비" },
    models: { label: "인물", hint: "캐릭터와 포즈, 3D 소재 놓기" },
  };
  const panelTabs = simpleMode
    ? BG_PANEL_TABS.map((tab: any) => ({ ...tab, ...simplePanelCopy[tab.id] }))
    : BG_PANEL_TABS;
  const activeSceneGoal: StudioBg3dSceneGoal | null = activePanelTab === "templates"
    ? "background"
    : activePanelTab === "view"
      ? "camera"
      : activePanelTab === "models"
        ? "character"
        : activePanelTab === "shapes"
          ? "props"
          : activePanelTab === "lt"
            ? "webtoon"
            : null;
  const selectSceneGoal = (goal: StudioBg3dSceneGoal) => {
    if (goal === "background") handlePanelTabChange("templates");
    else if (goal === "camera") { handlePanelTabChange("view"); setViewEditorSection("camera"); }
    else if (goal === "character") { handlePanelTabChange("models"); setModelsPanelActivated(true); }
    else if (goal === "props") handlePanelTabChange("shapes");
    else { handlePanelTabChange("lt"); setLtEditorSection("line"); setLineArtPreview(true); }
  };
  const offered3dCommands = listOfferedStudio3dCommands();
  return (
          <aside className="flex min-h-0 min-w-0 w-full flex-col border-t border-line bg-panel lg:border-l lg:border-t-0" data-offered-3d-commands={offered3dCommands.map((command) => command.id).join(" ")}>
            {simpleMode ? <details className="shrink-0 border-b border-line"><summary className="min-h-12 cursor-pointer px-4 py-3 text-xs font-medium break-keep text-fg-2">3D 작업 시작 안내</summary>
              <StudioBg3dSceneDirectorPanel
                activeGoal={activeSceneGoal}
                disabled={isCapturing || isRestoringScene || physicsInteractionLocked || immersiveSceneActive}
                lineArtPreview={lineArtPreview}
                savedShotCount={savedShots?.length ?? 0}
                sceneHasContent={primitives.length > 0 || customModels.length > 0 || sharedCharacterCaptureElementIds.length > 0}
                onSelectGoal={selectSceneGoal}
                onOpenPro={onOpenPro}
              />
            </details> : null}
            {!simpleMode || h.marketplaceModelId ? (
              <StudioMarketplaceModelImportMount
                modelId={h.marketplaceModelId ?? null}
                scopeKey={h.sharedStageSessionScopeKey}
                disabled={Boolean(h.isRestoringScene || h.isUploadingModel || h.physicsInteractionLocked || h.immersiveSceneActive || h.sceneRecoveryError)}
                onImport={h.importMarketplaceModelFiles}
              />
            ) : null}
            <StudioBg3dTaskNavigation tabs={panelTabs} active={activePanelTab} onSelect={handlePanelTabChange}
              blocked={physicsInteractionLocked || immersiveSceneActive} />

            <div
              ref={panelScrollRef}
              id="bg3d-panel-body"
              role="tabpanel"
              aria-labelledby={`bg3d-tab-${activePanelTab}`}
              inert={physicsInteractionLocked}
              className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5"
            >
              {open ? <StudioBg3dMissingTexturePanel ports={h.missingTextures} /> : null}
              {open && activePanelTab === "models" ? <StudioBg3dSkpInteractionPanel ports={h.skpInteractions} /> : null}
              {open ? <StudioBg3dDesktopWindowOpacity /> : null}
              {open ? (
                <StudioBg3dShapesPanel
                  hidden={hideOnTab("shapes")}
                  disabled={!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])}
                  context={{
                  Boxes,
                  ADD_BUTTONS,
                  addPrimitive,
                  PRIMITIVE_DEFS,
                  compositeCategory,
                  setCompositeCategory,
                  COMPOSITE_CATEGORIES,
                  COMPOSITE_CATEGORY_LABELS,
                  COMPOSITE_PRESETS,
                  addComposite,
                  addProceduralStarterAsset,
                  proceduralStarterDisabledReason,
                  snapSettings,
                  setSnapSettings,
                  normalizeStudioBg3dSnapSettings,
                  Magnet,
                  studioBg3dSnapSettingsSummary,
                  STUDIO_BG3D_TRANSLATE_STEP_OPTIONS,
                  STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG,
                  selectedPrimitive,
                  isBgObjectVisible,
                  togglePrimitiveFlag,
                  Eye,
                  EyeOff,
                  isBgObjectLocked,
                  Lock,
                  Unlock,
                  selectedIsLocked,
                  groundSelectedEntity,
                  MoveDown,
                  centerGroundSelectionDisabledReason,
                  centerAndGroundSelectedEntity,
                  LocateFixed,
                  focusSelectedEntity,
                  ScanLine,
                  duplicateSelected,
                  duplicateSelectedLinked,
                  Copy,
                  Link2,
                  deleteSelected,
                  Trash2,
                  reparentSceneEntity,
                  layerListItems,
                  canSetStudioBg3dParent,
                  Vec3Field,
                  updateTransform,
                  radToDeg,
                  degToRad,
                  updateColor,
                  applySurfacePreset,
                  surfacePresets: STUDIO_BG3D_SURFACE_PRESETS,
                  selectedCustomModel,
                  toggleCustomModelFlag,
                  canPlaceSelectedModelRecipe,
                  placeSelectedModelRecipe,
                  duplicateSelectedCustomModel,
                  deleteSelectedCustomModel,
                  updateCustomModelTransform,
                  updateCustomModelMaterial,
                  DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
                  selectedSemanticMaterials,
                  selectedCharacterPassPlan,
                  selectedBackgroundPassPlan,
                  selectedSemanticAssignments,
                  SEMANTIC_MATERIAL_SLOT_LABELS,
                  SEMANTIC_MATERIAL_CONFIDENCE_LABELS,
                  selectedModelJoints,
                  updateCustomModelConstraints,
                  DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER,
                  selectedAimConstraints,
                  selectedTwoBoneIkConstraints,
                  selectedPoseJointKey,
                  setPoseJointSelection,
                  selectedAimConstraint,
                  commitSelectedAimConstraint,
                  selectedAimSuppressedByIk,
                  selectedIkEndCandidates,
                  selectedIkEndJointKey,
                  setIkEndJointSelection,
                  selectedIkUpperJoint,
                  selectedIkMiddleJoint,
                  selectedIkEndJoint,
                  selectedTwoBoneIkConstraint,
                  selectedIkLimitReached,
                  selectedIkHasOverlap,
                  selectedIkTransformSupported,
                  commitSelectedTwoBoneIkConstraint,
                  selectedIkDefaultTarget,
                  selectedIkDefaultPole,
                  STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS,
                  selectedRigBakeDisabledReason,
                  bakeCustomModelRigConstraints,
                  selectedModelAnimations,
                  updateCustomModelAnimation,
                  DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK,
                  selectedAnimationClip,
                  BgAnimationPlayhead,
                  open,
                  activePanelTab,
                  selectedAnimationDuration,
                  modelAnimationTimeReadersRef,
                  updateCustomModelPose,
                  DEFAULT_STUDIO_BG3D_POSE_LAYER,
                  selectedPoseJoint,
                  commitSelectedPoseOverride,
                  selectedPoseEulerDegrees,
                  eulerDegreesToQuaternion,
                  selectedModelMorphTargets,
                  updateCustomModelMorph,
                  DEFAULT_STUDIO_BG3D_MORPH_LAYER,
                  selectedMorphTargetKey,
                  setMorphTargetSelection,
                  selectedMorphOverride,
                  }}
                />
              ) : null}

              {open && activePanelTab === "shapes" ? (
                <details
                  data-testid="bg3d-sidebar-modeling-pro-disclosure"
                  className="rounded-xl border border-line bg-card [word-break:keep-all]"
                  onToggle={(event) => setSidebarModelingProOpen(event.currentTarget.open)}
                >
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                    <span>Blender · SketchUp 고급 3D 모델링</span>
                    <span className="text-xs text-fg-3">압출, 스윕, 베벨, 대칭</span>
                  </summary>
                  {sidebarModelingProOpen ? (
                    <div className="border-t border-line p-2.5">
                      <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{bg3dPanelStatusText("studio.bg3dPanelStatus.editorSidebar.modelingLoading", "고급 모델링 도구를 불러오는 중이에요…")}</p>}>
                        <LazySidebarModelingProDrawer disabled={isCapturing || isRestoringScene || physicsInteractionLocked} />
                      </SidebarSuspense>
                    </div>
                  ) : null}
                </details>
              ) : null}

              <section hidden={hideOnTab("templates")}>
                {activePanelTab === "templates" ? (
                  <div className="mb-5 border-b border-line pb-4">
                    <Suspense fallback={(
                      <StudioPanelLoading label={t("studio.canvas.panelLoading.webtoonBackgroundTools", "웹툰 배경 도구를 불러오는 중이에요…")} />
                    )}>
                      <StudioBg3dWebtoonBackgroundPicker
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        autoCutaway={webtoonAutoCutaway}
                        onAutoCutawayChange={setWebtoonAutoCutaway}
                        onBuild={h.addGeneratedParts}
                        onShowParts={h.showSceneParts}
                        onFocusBuilt={focusSelectedEntity}
                      />
                    </Suspense>
                  </div>
                ) : null}
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold break-keep text-fg">
                  <LayoutTemplate size={15} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  씬 템플릿
                </h3>
                {activePanelTab === "templates" ? (
                  <Suspense fallback={(
                    <StudioPanelLoading label={t("studio.canvas.panelLoading.templateTools", "템플릿 도구를 불러오는 중이에요…")} />
                  )}>
                    <StudioBg3dSceneTemplatePanel
                      templates={BG_SCENE_TEMPLATES}
                      templateCategories={BG_SCENE_TEMPLATE_CATEGORIES}
                      templateCategoryLabels={BG_SCENE_TEMPLATE_CATEGORY_LABELS}
                      compositePresets={COMPOSITE_PRESETS}
                      activeCategory={sceneTemplateCategory}
                      onCategoryChange={setSceneTemplateCategory}
                      onAddTemplate={addSceneTemplate}
                      templateInstances={h.templateInstanceSummaries}
                      organizationDisabledReason={h.templateOrganizationBlockedReason}
                      onSelectTemplateInstance={h.selectTemplateInstance}
                      onSelectAllTemplateInstances={h.selectAllTemplateInstances}
                      onGroundTemplateInstance={h.groundTemplateInstance}
                      onArrangeAllTemplateInstances={h.arrangeAllTemplateInstances}
                      onResetTemplateInstance={h.resetTemplateInstance}
                      onResetAllTemplateInstances={h.resetAllTemplateInstances}
                      onDeleteTemplateInstance={h.deleteTemplateInstance}
                      onDeleteAllTemplateInstances={h.deleteAllTemplateInstances}
                    />
                    <details
                      data-testid="bg3d-sidebar-verified-scenes-disclosure"
                      className="mt-4 rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarVerifiedScenesOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>{t("studio.bg3d.verified.title", "검증 모델 장면")}</span>
                        <span className="text-xs text-fg-3">검증된 GLB 장면</span>
                      </summary>
                      {sidebarVerifiedScenesOpen ? (
                        <div className="border-t border-line p-2.5">
                          <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{bg3dPanelStatusText("studio.bg3dPanelStatus.editorSidebar.verifiedScenesLoading", "검증 장면을 불러오는 중이에요…")}</p>}>
                            <LazyVerifiedScenesPanel
                              disabled={isRestoringScene || isUploadingModel || isSavingTemplate || applyingTemplateId !== null}
                              onApply={entry => applyUserTemplate(entry, "verified-scene")}
                              onLinked={() => setModelsPanelActivated(false)}
                            />
                          </SidebarSuspense>
                        </div>
                      ) : null}
                    </details>
                    <details
                      data-testid="bg3d-sidebar-user-template-library-disclosure"
                      className="mt-4 rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarUserTemplateLibraryOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>{t("studio.bg3d.userTemplateLibrary.title", "내 템플릿")}</span>
                        <span className="text-xs text-fg-3">{templateLibrary.length}개</span>
                      </summary>
                      {sidebarUserTemplateLibraryOpen ? (
                        <div className="border-t border-line p-2.5">
                          <StudioBg3dUserTemplateLibraryPanel
                            entries={templateLibrary}
                            status={templateLibraryStatus}
                            notice={templateLibraryNotice}
                            isSaving={isSavingTemplate}
                            applyingTemplateId={applyingTemplateId}
                            saveDisabled={
                              isRestoringScene || isUploadingModel ||
                              !hasStudioBg3dTemplateContent({ primitives, customModels, document: sceneBaseDocument })
                            }
                            applyDisabled={isRestoringScene || isUploadingModel}
                            onSave={() => void handleSaveSceneAsTemplate()}
                            onApply={(entry: any) => void applyUserTemplate(entry)}
                            onDelete={(id: string) => void handleDeleteTemplate(id)}
                            onRetry={() => {
                              setTemplateLibraryLoadRevision((revision: number) => revision + 1);
                            }}
                          />
                        </div>
                      ) : null}
                    </details>
                  </Suspense>
                ) : null}

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold break-keep text-fg">
                      <Home size={15} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                      방 만들기
                    </h3>
                    <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-3">
                      파라메트릭
                    </span>
                  </div>
                  {activePanelTab === "templates" ? (
                    <Suspense fallback={(
                      <StudioPanelLoading label={t("studio.canvas.panelLoading.roomBuilderTools", "방 만들기 도구를 불러오는 중이에요…")} />
                    )}>
                      <StudioBg3dRoomBuilderPanel
                        spec={roomBuilderSpec}
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        onSpecChange={handleRoomBuilderSpecChange}
                        onApplyPreset={applyRoomBuilderPreset}
                        onInsert={() => addRoomBuild({ autoCutaway: roomPanelAutoCutaway })}
                        autoCutaway={roomPanelAutoCutaway}
                        onAutoCutawayChange={setRoomPanelAutoCutaway}
                        onShowParts={h.showSceneParts}
                      />
                    </Suspense>
                  ) : null}
                </div>

                {activePanelTab === "templates" ? (
                  <div className="mt-5 border-t border-line pt-4">
                    <details
                      data-testid="bg3d-sidebar-composite-stage-disclosure"
                      className="rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarCompositeStageOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>고밀도 웹툰 배경 · 캐릭터 실시간 합성</span>
                        <span className="text-xs text-fg-3">6종 세트 · VRM 동기화</span>
                      </summary>
                      {sidebarCompositeStageOpen ? (
                        <div className="border-t border-line p-2.5">
                          <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{bg3dPanelStatusText("studio.bg3dPanelStatus.editorSidebar.compositeLoading", "실시간 합성 스테이지를 불러오는 중이에요…")}</p>}>
                            <LazySidebarCharacterCompositePanel
                              disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                              activeAtmosphereId={h.activeWebtoonAtmosphereId ?? null}
                            />
                          </SidebarSuspense>
                        </div>
                      ) : null}
                    </details>
                  </div>
                ) : null}
              </section>

            <StudioBg3dEditorSidebarExtras h={h} />
            <StudioBg3dGlbTexturePaintMount h={h} />
            </div>
            {open ? <StudioBg3dSidebarOutputTools outputScope={h.outputScope} clipboard={h.objectClipboard} /> : null}
            <StudioBg3dActionFooter
              webglContextState={webglContextState}
              onChooseSixPass={(enabled) => h.updateSixPassLt(enabled ? DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS : null)}
              outputFormatLocked={operation === "update" && Boolean(h.initialScene?.output.sixPassLt)}
              sixPassUnavailableReason={h.sixPassLtUnavailableReason}
              frozenCut={h.frozenCut} sixPass={Boolean(h.sceneBaseDocument.output.sixPassLt)} teamCut={Boolean(h.cutWorkId && h.frozenCut)}
              sceneRecoveryError={sceneRecoveryError}
              hasCloneFailure={hasCloneFailure}
              isRestoringScene={(isRestoringScene || h.readinessState?.phase === "initializing") && h.engineRuntime?.plan?.status === "available"}
              hasPendingClone={hasPendingClone}
              hasPendingSharedCharacter={hasPendingSharedCharacter}
              hasFilledOutput={hasFilledOutput}
              onEnableFilledOutput={() => {
                updateLtToneSettings({ mode: "flat", type: "color", opacity: 1 });
                setLtEditorSection("tone");
              }}
              sharedStageUpdateBlockedReason={sharedStageUpdateBlockedReason}
              onOpenSharedStage={() => setActivePanelTab("layers")}
              error={error} outputUnavailableReason={placementActive || h.objectClipboard?.busy || h.objectClipboard?.preview
                ? bt("장면에서 배치를 확정하거나 배치 도구에서 취소한 뒤 계속하세요.", "Finish the placement in the scene or cancel it from the placement controls to continue.")
                : h.sixPassLtInsertUnavailableReason}
              saveNotice={librarySaveNotice}
              isCapturing={isCapturing}
              deletingModelInProgress={deletingModelId !== null}
              saveDisabled={
                (primitives.length === 0 && customModels.length === 0)
                || isCapturing
                || placementActive || h.objectClipboard?.busy || Boolean(h.objectClipboard?.preview)
                || insertBlocked
                || immersiveSceneActive
              }
              onClose={requestUserClose}
              onSave={handleSaveToLibrary}
              insertDisabled={(
                primitives.length === 0 &&
                customModels.length === 0 &&
                sharedCharacterCaptureElementIds.length === 0 &&
                !mayApplyEmptySharedStageMutation
              ) || isCapturing
                || placementActive || h.objectClipboard?.busy || Boolean(h.objectClipboard?.preview)
                || insertBlocked
                || immersiveSceneActive
                || sharedStageUpdateBlockedReason !== null || Boolean(h.sixPassLtInsertUnavailableReason)}
              onInsert={handleInsert}
              operation={operation}
              mutationKind={sharedStageMutationKind}
              materializationKind={sharedStageMaterializationKind}
              captureElementCount={sharedCharacterCaptureElementIds.length}
              toneOutputType={ltToneSettings.type}
              transparentInsert={transparentInsert}
              onTransparentInsertChange={updateBackgroundTransparency}
              simpleMode={simpleMode}
            />
          </aside>
  );
}
