/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { BgCustomModelInstance, BgPrimitive, BgPrimitiveKind, StudioBg3dCameraSettings, StudioBg3dHistorySnapshot, StudioBg3dProceduralInsertionPlan, StudioBg3dRoomSpec, StudioBg3dSceneDocument, StudioBg3dSceneRemovalSuccess } from "./studio-bg3d-editor-runtime-bindings";
import { commitGradeRoutedHistoryTransition, ensureStudio3dGradeHistory, stepUnifiedStudio3dHistory } from "./studio-bg3d-grade-history-bridge";
import { applyStudio3dCommand } from "./studio-bg3d-grade-plates";
import { captureStudio3dPlatesFromAdapter } from "./studio-bg3d-grade-plates-production";
import { assignUniqueNamesToDuplicatedBatch, nameNewStudioBg3dPrimitive } from "./studio-bg3d-instance-naming";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { resolveLinkedCloneRootId } from "./studio-bg3d-linked-clones";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import {
  allocateStudioBg3dTemplateInstanceNodeIds,
  collectStudioBg3dTemplateInstances,
  orderStudioBg3dHierarchySelectionRootsFirst,
  resolveStudioBg3dDuplicateHierarchyPatch,
  resolveStudioBg3dTemplateSourceByKey,
} from "./studio-bg3d-template-instance";
import { readStudioBg3dTemplateStaticModelWorldBounds } from "./studio-bg3d-template-organizer-bounds";
import { formatNumber } from "@toonstudio/core/format";
import { frozenStatus6Text } from "../status-i18n/studio-frozen6-status-i18n";
import { createStudioBg3dGeneratedPartsCommand } from "./studio-bg3d-generated-parts-command";
import {
  hasStudioBg3dTemplateContent, prepareStudioBg3dTemplateSave,
} from "./studio-bg3d-measurement-template";
import type { StudioBg3dRuntimeToDocumentResult } from "./studio-bg3d-scene-runtime";

export function attachStudioBg3dEditorSceneOpsHost(h: Record<string, any>) {
  const {
    THREE, OrbitControls, OrthographicCamera, PerspectiveCamera,
    TransformControls, View, Canvas, useThree,
    Aperture, Boxes, Camera, ChevronDown,
    CircleDashed, Copy, Crosshair, Eye,
    EyeOff, Globe, Hexagon, Home,
    Layers, LayoutTemplate, Loader2, LocateFixed,
    Lock, Magnet, Maximize2, Move,
    MoveDown, PencilLine, Redo2, RotateCcw,
    RotateCw, Ruler, Save, ScanLine,
    Scissors, Trash2, SunMoon, Undo2,
    Unlock, Upload, WandSparkles, X,
    ZoomIn, ZoomOut, Suspense, useEffect,
    useEffectEvent, useCallback, useLayoutEffect, useRef,
    useState, Fragment, lazy, createPortal,
    flushSync, createStudioBg3dAiMethodReferenceCapture, COMPOSITE_CATEGORIES, COMPOSITE_CATEGORY_LABELS,
    COMPOSITE_PRESETS, instantiateCompositePreset, cloneBgCustomModelInstances, createBgCustomModelInstance,
    duplicateBgCustomModelInstance, isStudioBg3dThreeTwoBoneIkChainSupported, measureBg3dObjectSize, parseBg3dSceneWithModelsFromDataUrl,
    StudioBg3dThreeOperationError, clonePrimitives, createPrimitive, duplicatePrimitive,
    PRIMITIVE_DEFS, BG_SCENE_TEMPLATES, instantiateSceneTemplate, BG_SKY_PRESETS,
    getSkyPreset, normalizePanoramaRotationDegrees, createStudioGeneric3dRightsFromAttachment, createStudioGeneric3dVerifiedManifest,
    createStudioGeneric3dPoseProxies, mergeStudioGeneric3dWorkflowMaps, normalizeStudioGeneric3dClassification, normalizeStudioGeneric3dSourceFormat,
    parseStudioGeneric3dWorkflowMetadata, createTwoBoneDefaultPoleTarget, createStudioShared3dCharacterShadowEntity, StudioGeneric3dModelModePanel,
    StudioToolHintTarget, useStudioBg3dSharedCharacterStatus, useStudioModalSheet, snapshotStudioBg3dLiveAnimationPlayback,
    STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION, STUDIO_BG3D_BEAUTY_RGBA8_PROFILE, STUDIO_BG3D_DEPTH_FLOAT32_PROFILE, STUDIO_BG3D_NORMAL_PROFILE,
    STUDIO_BG3D_STABLE_ID_PROFILE, normalizeStudioBg3dArtifactCaptureResultV2, copyStudioBg3dBundledEnvironmentLibraryEntries, isStudioBg3dViewportControlTarget,
    readStudioBg3dObjectWorldBounds, readStudioBg3dWorldSurfaceHit, fitStudioBg3dCameraToBounds, applyOrDeferStudioBg3dHistoryCamera,
    resolveStudioBg3dCameraGestureCommitView, createStudioBg3dCameraUpForDutchRoll, readStudioBg3dCameraDutchRollDegrees, resolveStudioBg3dCameraDistanceLimits,
    resolveStudioBg3dCameraNearClip, resolveStudioBg3dCameraUpVector, createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot,
    registerStudioBg3dCaptureExcludedObject, STUDIO_BG3D_CAPTURE_ASPECT_PRESETS, createStudioBg3dDocumentCaptureAspectPreset, matchStudioBg3dCaptureAspectPreset,
    normalizeStudioBg3dCaptureAspectRatio, resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings, applyStudioBg3dCaptureFrameViewOffset,
    BgAnimationPlayhead, LtRangeControl, LtToggleRow, PanoramaRotationNumberField,
    Vec3Field, StudioBg3dDestructiveMutationGuard, deriveStudioBg3dGlbValidationPolicy, resolveStudioBg3dDeviceQuality,
    acquireStudioBg3dCaptureAdapterAfterViewTransition, CAMERA_PRESETS, canonicalSceneDocument, captureStudioBg3dRaster,
    collectDeviceSignals, createStudioBg3dHistorySnapshot, createStudioBg3dShotId, degToRad,
    describeStudioBg3dPhysicsStatus, eulerDegreesToQuaternion, formatBg3dSunTime, generateLtUserPresetId,
    getStudioBg3dCaptureSourceSize, loadStudioBg3dThreeWebglCaptureRuntime, ltTonePreviewStyle, ltUserPresetFailureMessage,
    matchingLtPreset, quaternionToEulerDegrees, radToDeg, resolveDeviceQuality,
    SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE, studioBg3dHistoryDocumentAtView, studioBg3dMagicCaptureCompatibilityMessage, waitForStudioBg3dPaintFrame,
    createStudioBg3dModelImportActions, CONTROL_BUTTON, ICON_BUTTON, cx,
    canSetStudioBg3dParent, collectStudioBg3dEffectivelyVisibleEntityIds, resolveStudioBg3dHierarchy, planStudioBg3dImmersiveStage,
    studioBg3dImmersiveStageFailureMessage, resolveStudioBg3dInsertBackgroundFromDocument, resolveStudioBg3dInsertBackgroundMode, STUDIO_BG3D_LENS_MAX_FOCAL_MM,
    STUDIO_BG3D_LENS_MIN_FOCAL_MM, STUDIO_BG3D_LENS_PRESETS, computeStudioBg3dTwoPointPerspective, isStudioBg3dTwoPointPerspectiveActive,
    studioBg3dFocalLengthToFovDegrees, studioBg3dFovDegreesToFocalLength, resolveStudioBg3dLtCaptureSize, encodeStudioBg3dLtLayers,
    EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD, createStudioBg3dLtUserPreset, deleteStudioBg3dLtUserPreset, renameStudioBg3dLtUserPreset,
    upsertStudioBg3dLtUserPreset, getProductStudioBg3dLtPresetSqliteRepository, STUDIO_BG3D_LT_BUILT_IN_PRESETS, STUDIO_BG3D_LT_PRESET_MAX_COUNT,
    STUDIO_BG3D_LT_PRESET_MAX_DESCRIPTION_LENGTH, STUDIO_BG3D_LT_PRESET_MAX_NAME_LENGTH, applyStudioBg3dLtPreset,
    STUDIO_BG3D_LT_RENDER_MAX_PIXELS, renderStudioBg3dLtLayersInWorker, StudioBg3dLtRenderWorkerError, buildStudioBg3dMagicFilterMask,
    encodeStudioBg3dMagicMaskPngDataUrl, captureStudioBg3dMagicObjectIds, STUDIO_BG3D_MAGIC_OBJECT_ID_RUNTIME_CAPABILITIES, resolveStudioBg3dMagicSelection,
    STUDIO_BG3D_MEASUREMENT_MAX_REFERENCES, classifyStudioBg3dMeasurementInference, createStudioBg3dMeasurementDocument, formatStudioBg3dMeasurementLength,
    lockStudioBg3dMeasurementLength, measureStudioBg3dWorldPoints, resolveStudioBg3dMeasurementGuide, readStudioBg3dMeasurementPointFromThreeEvent,
    StudioBg3dStaleModalOperationError, studioBg3dModalOperationCoordinator, createStudioBg3dModelAttachment, getStoredBg3dModel,
    getStoredBg3dModelByHash, listBg3dModelLibraryEntries, resolveBg3dModelHash, assertStudioBg3dModelAttachmentAdmission,
    calculateStudioBg3dPlacedModelBytes, StudioBg3dModelPlacementAdmissionError, totalStudioBg3dModelAttachmentBytes, admitAndCacheModel,
    attachmentMatchesRecord, bindModelAttachment, disposeModelCache, readGenericWorkflowMapsFromAttachments,
    withStudioGeneric3dWorkflowMetadata, encodeStudioBg3dModelThumbnailPng, applyStudioBg3dMoodRig, resolveStudioBg3dAppliedMoodRig,
    STUDIO_BG3D_MOOD_RIGS, applyStudioBg3dSnapToTransform, DEFAULT_STUDIO_BG3D_SNAP_SETTINGS, filterStudioBg3dLayerItems,
    groundModelTransform, groundPrimitiveTransform, isBgObjectLocked, isBgObjectTransformBlocked,
    isBgObjectVisible, normalizeStudioBg3dSnapSettings, STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG, STUDIO_BG3D_TRANSLATE_STEP_OPTIONS,
    studioBg3dSnapSettingsSummary, deriveStudioBg3dVanishingPoints, applyStudioBg3dPhysicsTransforms, createStudioBg3dPhysicsWorld,
    STUDIO_BG3D_PHYSICS_MAX_DYNAMIC_BODIES, createStudioBg3dPhysicsSessionSourceToken, isStudioBg3dPhysicsSessionSourceCurrent, createStudioBg3dPhysicsThreeJob,
    measureStudioBg3dPhysicsModelLocalBounds, projectStudioBg3dPhysicsSamples, STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY, sampleStudioBg3dPhysicsTimeline,
    isStudioBg3dPhysicsTransientPhase, STUDIO_BG3D_PHYSICS_GRAVITY, planStudioBg3dModelPlacementRecipe, createStudioBg3dPlacementSession,
    transitionStudioBg3dPlacementSession, calculateStudioBg3dProceduralSceneUsage, getStudioBg3dProceduralStarterAsset, planStudioBg3dProceduralStarterInsertion,
    StudioBg3dPrimitiveGeometryPool, resolveStudioBg3dFrameLoop, resolveStudioBg3dReturnFocus, createStudioBg3dRigPoseBakeHistoryTransition,
    mutateStudioBg3dAimConstraint, mutateStudioBg3dPoseOverride, mutateStudioBg3dTwoBoneIkConstraint, resolveStudioBg3dRigSelection,
    clampStudioBg3dRoomSpec, getStudioBg3dRoomPreset, instantiateStudioBg3dRoomBuild, createStudioBg3dRuntimeSnapshot,
    DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER, DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, DEFAULT_STUDIO_BG3D_POSE_LAYER,
    DEFAULT_STUDIO_BG3D_MORPH_LAYER, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS, applyStudioBg3dShot, captureStudioBg3dShot,
    duplicateStudioBg3dShot, moveStudioBg3dShot, normalizeStudioBg3dSceneDocument, removeStudioBg3dShot,
    STUDIO_BG3D_FOG_MIN_GAP, STUDIO_BG3D_FOG_PRESETS, planStudioBg3dDeletedAttachmentReconciliation, planStudioBg3dSceneEntityRemoval,
    hydrateStudioBg3dDocumentToRuntime, tryAdaptStudioBg3dRuntimeToDocument, DEFAULT_STUDIO_BG3D_SECTION_PLANE_STATE, STUDIO_BG3D_SECTION_AXES,
    STUDIO_BG3D_SECTION_AXIS_LABELS, STUDIO_BG3D_SECTION_OFFSET_LIMIT, createStudioBg3dSemanticRenderPassPlan, collectStudioBg3dShadowSceneBounds,
    fitStudioBg3dDirectionalShadowFrustum, readStudioBg3dShadowGeometryLocalBounds, readStudioBg3dShadowModelLocalBounds, acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
    verifyStudioBg3dSharedCharacterCaptureAuthorityLease, createStudioBg3dLinkedCharacterCapture, createStudioBg3dSharedCharacterGroundSurfaceRevision, resolveStudioBg3dSharedStageMutationBlockedReason,
    createStudioBg3dShotBatchExportRunner, STUDIO_BG3D_SHOT_BATCH_PASSES, STUDIO_BG3D_SHOT_BATCH_PASS_LABELS, projectStudioBg3dShotVisibilityToRuntime,
    createStudioBg3dBabylonDiagnosticDocument, hasStudioBg3dBabylonDiagnosticBeautyVariation, hasStudioBg3dBabylonDiagnosticDepthVariation, hasStudioBg3dBabylonDiagnosticNormalVariation,
    hasStudioBg3dBabylonDiagnosticStableIds, studioBg3dBabylonDiagnosticErrorMessage, DEFAULT_STUDIO_BG3D_SUN_RIG_CONFIG, STUDIO_BG3D_SUN_TIME_PRESETS,
    applyStudioBg3dSunRig, resolveStudioBg3dSunLightState, buildStudioBg3dSurfacePresetOverride, STUDIO_BG3D_SURFACE_PRESETS,
    collectStudioBg3dSurfaceSelectionSubtreeIds, collectStudioBg3dSurfaceTargetPathIds, planStudioBg3dMultiSurfaceSnap, STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS,
    deleteBg3dTemplate, instantiateBg3dTemplateDocument, listBg3dTemplates, saveBg3dTemplate,
    calculateStudioBg3dThreeReparentTransform, calculateStudioBg3dThreeWorldMatrix, calculateStudioBg3dThreeWorldDeltaTransform, resolveStudioBg3dThreeCenterGroundLocalPosition,
    applyStudioBg3dThreeWebglRenderSettings, ADD_BUTTONS, BG_PANEL_TABS, BG3D_VIEWPORT_HINTS,
    DEFAULT_LT_USER_PRESET_DESCRIPTION, EMPTY_THREE_ANIMATION_CLIPS, EMPTY_THREE_JOINTS, EMPTY_THREE_MORPH_TARGETS,
    loadStudioBg3dBabylonSpecialistEntry, loadStudioBg3dModelThumbnailRuntime, LT_EXPORT_HEIGHTS, LT_TONE_MODE_LABELS,
    LT_TONE_PATTERN_LABELS, LT_TONE_TYPE_LABELS, SEMANTIC_MATERIAL_CONFIDENCE_LABELS, SEMANTIC_MATERIAL_SLOT_LABELS,
    STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS, TRANSFORM_MODES, VIEW_EDITOR_SECTIONS,
    VIEWPORT_BTN, StudioBg3dActionFooter, StudioBg3dDirectionalShadowLight, StudioBg3dImmersivePanel,
    StudioBg3dLtPanel, StudioBg3dMeasurementPanel, StudioBg3dMeasurementViewport, StudioBg3dPhysicsPanel,
    StudioBg3dPhysicsTransport, StudioBg3dPlacementPointerController, StudioBg3dRoomBuilderPanel, StudioBg3dSceneFog,
    BgAdaptiveDprController, BgCustomModelInstanceBatch, BgCustomModelMesh, BgGroundHelper,
    BgPlacementPreview, BgPrimitiveMesh, BgScaleGuide, BgSectionPlaneController,
    BgViewportController, SkyClearColorController, StudioBg3dThreeRenderSettingsController, StudioBg3dScenePanorama,
    StudioBg3dSceneTemplatePanel, StudioBg3dShapesPanel, StudioBg3dSharedCharacterSceneContent, StudioBg3dSharedCharacterStatusOverlay,
    StudioBg3dSharedStagePanel, StudioBg3dViewPanel, StudioBg3dImmersiveRenderBridge, StudioBg3dWebXrSessionBridge,
    StudioBg3dCaptureAdapter, StudioBg3dCaptureRequest, StudioBg3dImmersiveStagePlan, StudioBg3dImportProgress,
    StudioBg3dModelThumbnailCaptureController, StudioBg3dModelThumbnailThreeCaptureHandle, StudioBg3dPhysicsTimelineWorkerSession, StudioBg3dShotBatchPass,
    StudioBg3dShotBatchRecoveryScope, StudioBg3dShotBatchRecoverySession, StudioBg3dShotBatchRecoveryStore, StudioBackground3DInsertResult,
    StudioToolHintSpec, StudioWebXrMode, StudioWebXrSessionController, StudioWebXrSessionState,
    StudioWebXrSupportSnapshot, open, initialDataUrl, initialScene,
    seedSceneTemplateId, seedPrimitiveKind, onSeedObjectInsertConsumed, sharedSceneSession,
    sharedStageResolution, sharedStageSessionScopeKey, sharedCharactersLinkedToOtherBackgroundCount, operation,
    recoveryScope, validateRecoveryAccess, onWebXrCleanupPendingChange, onClose,
    onInsert, onUseAsAiMethodReference, documentCanvasSize, primitiveGeometryPool,
    adaptiveDprScale, setAdaptiveDprScale, sharedCharacterCaptureAuthorityDraft, sharedCharacterCaptureAuthorityPayloadKey,
    readSharedCharacterCaptureAuthorityDraft, sharedCharacterCaptureAuthorityPayloadKeyRef, sharedCharacterCaptureAuthorityRevisionRef, sharedCharacterCaptureStatusFenceRef,
    updateSharedCharacterStatusWithCaptureFence, acquireSharedCharacterCaptureAuthority, verifySharedCharacterCaptureAuthority, primitives,
    setPrimitives, selectedIds, setSelectedIds, transformMode,
    setTransformMode, lineArtPreview, setLineArtPreview, magicLayerEnabled,
    setMagicLayerEnabled, isTransforming, setIsTransforming, isQuadView,
    setIsQuadView, webXrBridgeGeneration, setWebXrBridgeGeneration, webXrCanvasGeneration,
    setWebXrCanvasGeneration, webXrSessionStateRef, webXrControllerRef, webXrRestoreCameraRef,
    webXrCleanupPromiseRef, webXrRendererRecreationPendingRef, webXrCloseRequestedRef, webXrOpenRef,
    webXrMountedRef, viewTopRef, viewFrontRef, viewRightRef,
    viewPerspRef, isCapturing, setIsCapturing, error,
    setError, activePanelTab, setActivePanelTab, modelsPanelActivated,
    setModelsPanelActivated, viewEditorSection, setViewEditorSection, babylonDiagnosticAbortRef,
    babylonDiagnosticGenerationRef, physicsPhase, setPhysicsPhase, physicsDurationSeconds,
    setPhysicsDurationSeconds, physicsGroundEnabled, setPhysicsGroundEnabled, physicsProgress,
    setPhysicsProgress, physicsCurrentSeconds, setPhysicsCurrentSeconds, physicsError,
    setPhysicsError, physicsPreviewRevision, setPhysicsPreviewRevision, ltEditorSection,
    setLtEditorSection, ltPresetPanelActivated, setLtPresetPanelActivated, ltUserPresetRepository,
    ltUserPresetHydrationGenerationRef, ltUserPresetMutationGenerationRef, ltUserPresetPayload, setLtUserPresetPayload,
    ltUserPresetNotice, setLtUserPresetNotice, ltPreferredPresetId, setLtPreferredPresetId,
    ltManagedUserPresetId, setLtManagedUserPresetId, ltDeleteConfirmId, setLtDeleteConfirmId,
    ltUserPresetName, setLtUserPresetName, ltUserPresetDescription, setLtUserPresetDescription,
    viewportHinted, setViewportHinted, canUndo, setCanUndo,
    canRedo, setCanRedo, shotNameDraft, setShotNameDraft,
    shotBatchExcludedIds, setShotBatchExcludedIds, shotBatchPasses, setShotBatchPasses,
    shotBatchIncludeLayeredPsd, setShotBatchIncludeLayeredPsd, shotBatchIncludeContactSheet, setShotBatchIncludeContactSheet,
    shotBatchExportHeight, setShotBatchExportHeight, shotBatchProgress, setShotBatchProgress,
    shotBatchRecoverySummary, setShotBatchRecoverySummary, isBatchRenderingShots, compositeCategory,
    setCompositeCategory, sceneTemplateCategory, setSceneTemplateCategory, roomBuilderSpec,
    setRoomBuilderSpec, sunRigConfig, setSunRigConfig, sectionPlane,
    setSectionPlane, scaleGuideVisible, setScaleGuideVisible, measurementActive,
    setMeasurementActive, measurementStatus, setMeasurementStatus, measurementActiveRef,
    snapSettings, setSnapSettings, surfaceSnapArmed, setSurfaceSnapArmed,
    surfaceSnapAlignNormal, setSurfaceSnapAlignNormal, surfaceSnapStatus, setSurfaceSnapStatus,
    layerQuery, setLayerQuery, customModels, setCustomModels,
    modelLibrary, setModelLibrary, placementSession, setPlacementSession,
    placementSessionRef, placementTokenSequenceRef, modelRenderer, setModelRenderer,
    modelRendererRef, isUploadingModel, setIsUploadingModel, modelImportProgress,
    setModelImportProgress, modelImportAbortRef, modelThumbnailCaptureAbortRef, modelThumbnailCaptureEpochRef,
    modelThumbnailGpuLeaseRef, modelAnimationTimeReadersRef, modelRigBakeReadersRef, ikEndJointSelection,
    setIkEndJointSelection, morphTargetSelection, setMorphTargetSelection, deletingModelId,
    setDeletingModelId, isRestoringScene, setIsRestoringScene, sceneRestoreAbortRef,
    templateLibrary, setTemplateLibrary, templateLibraryStatus, setTemplateLibraryStatus,
    setTemplateLibraryNotice, isSavingTemplate, setIsSavingTemplate, applyingTemplateId,
    setApplyingTemplateId,
    failedCloneIds, setFailedCloneIds, readyCloneIds, setReadyCloneIds,
    unbatchableModelIds, setUnbatchableModelIds, sceneBaseDocument, setSceneBaseDocument,
    savedShots, shotBatchSelectedIds, selectedShotBatchPasses, deviceSignals,
    setDeviceSignals, skyPresetId, insertBackgroundIntent, transparentInsert,
    captureRef, modalDialogRef, modalRootRef, viewportApiRef,
    pendingInitialCameraRef, cameraLensGestureBeforeViewRef, cameraLensGestureLatestViewRef, cameraLensGestureTimerRef,
    viewportHostRef, viewportBoxSize, setViewportBoxSize, primitiveObjectsRef,
    surfaceSnapArmedRef, dragInitialSelectedTransformsRef, dragInitialFirstTransformRef, panelScrollRef,
    modelRootCacheRef, modelLoadPendingRef, attachmentByStorageModelIdRef, storageModelIdByAttachmentIdRef,
    componentActiveRef, modalAssetSessionRef, captureInFlightRef, invalidateModelThumbnailCaptures,
    ltInsertAbortRef, aiMethodReferenceAbortRef, ltInsertSceneEpochRef, ltMagicSelectionEpochRef,
    ltMagicCaptureGenerationRef, ltInsertRestoreLineArtPreviewRef, destructiveMutationGuardRef, shotBatchAbortRef,
    shotBatchRecoveryRef, shotBatchRecoveryScopeRef, shotBatchRecoveryStoreRef, shotBatchAuthorizationEpochRef,
    physicsPhaseRef, physicsAbortRef, physicsAnimationFrameRef, physicsGenerationRef,
    physicsPlaybackStartedAtRef, physicsPlaybackOffsetRef, physicsLastUiUpdateRef, physicsLastFrameTimestampRef,
    latestPhysicsSamplesRef, physicsSessionRef, physicsWorkerSessionRef, physicsRuntimeSourceRef, replaceCanonicalDocumentState,
    physicsStartButtonRef, physicsTransportActionRef, shouldTransferPhysicsFocusRef, isModalAssetSessionCurrent,
    getModelThumbnailCaptureController, acquireModelThumbnailGpuLease, startModelThumbnailCaptureBatch, invalidateModalAssetSession,
    cancelSurfaceSnap, handleViewportReady, resetWebXrPresentationUi, finishWebXrControllerCleanup,
    disposeCurrentWebXrControllerGeneration, disposeWebXrControllerForOpenChange, handleWebXrControllerReady, handleWebXrSessionStateChange,
    historyRef, historyIndexRef, historyCommandTimelineRef, deviceQuality, hasCloneFailure,
    hasPendingClone, hasPendingSharedCharacter, hasUnavailableSharedCharacter, physicsInteractionLocked,
    insertBlocked, magicLayerSelectedPrimitive, magicLayerLensShift, magicLayerUnavailableReason,
    shotBatchBlockedReason, transitionPhysicsPhase, proceduralStarterDisabledReason, objectInsertSeedKeyRef,
    applyMultiSelectDelta, updateTransform, updateCustomModelTransform, updateCustomModelMaterial,
    updateCustomModelAnimation, updateCustomModelPose, updateCustomModelMorph, updateCustomModelConstraints,
    reparentSceneEntity, registerModelAnimationTime, registerModelRigBake, bakeCustomModelRigConstraints,
    finishModelAnimation, updateColor, applySurfacePreset, togglePrimitiveFlag,
    toggleCustomModelFlag, renameBgObject, groundSelectedEntity, placeSelectedModelRecipe,
    centerAndGroundSelectedEntity, commitCameraViewCommand, zoomCameraBy, applyCameraPreset,
    focusSelectedEntity, registerPrimitiveRef, ensureModelRootCached, publishPlacementSession,
    cancelCustomModelPlacement, moveCustomModelPlacement, rotateCustomModelPlacement, commitCustomModelPlacement,
    addCustomModelToScene, applyUserTemplate, handlePanelTabChange, reportLtUserPresetMutationFailure,
    persistLtUserPresetMutation, currentLtUserPresetDraft, saveCurrentLtAsUserPreset, updateManagedLtUserPreset,
    renameManagedLtUserPreset, deleteManagedLtUserPreset, applyLtPreset, updateLtLineSettings,
    updateLtToneSettings, updateLtExportHeight, updateLtExportAspectRatio, updateBackgroundSettings,
    updateLightingSettings, updateRenderExposure, applyMoodRig, applySunRigConfig,
    cameraLensInteractionLocked, commitCameraLensView, finishCameraLensGesture, previewCameraLens,
    updateCameraLens, applyTwoPointPerspective, resetTwoPointPerspective, readCurrentCanonicalSceneForShot,
    commitAppliedShot, captureCurrentShot, applySavedShot, duplicateActiveShot,
    moveSavedShot, removeSavedShot, exportSavedShotsAsZip, updateBackgroundTransparency,
    onCaptureUpdate, requestModalDismiss, requestUserClose, handleSaveToLibrary,
    handleUseAsAiMethodReference, handleInsert, firstSelectedId, selectedPrimitive,
    selectedCustomModel, selectedEntity, selectedModelCacheEntry, selectedSemanticMaterials,
    selectedSemanticAssignments, selectedCharacterPassPlan, selectedBackgroundPassPlan, selectedModelAnimations,
    selectedModelJoints, selectedGenericModelManifest, selectedGenericModelProxies, effectiveGenericModelProxyId,
    changeSelectedGenericModelClassification, changeGenericModelControlMode, selectGenericModelProxy, selectedJointByKey,
    selectedPoseRigSelection, selectedPoseJointKey, selectedPoseCanonicalKey, selectedPoseJoint,
    selectedHasEffectiveRigConstraint, selectedRigBakeDisabledReason, selectedAimConstraint, selectedIkProtectedJointKeys,
    selectedAimSuppressedByIk, selectedIkEndCandidates, savedIkEndJointKey, requestedIkEndJointKey,
    selectedIkEndJointKey, selectedIkRigSelection, selectedIkEndJoint, selectedIkMiddleJoint,
    selectedIkUpperJoint, selectedTwoBoneIkConstraint, selectedIkChainKeys, selectedIkHasOverlap,
    selectedIkLimitReached, selectedIkWorldMatrix, selectedIkSourceRoot, selectedIkTransformSupported,
    selectedPoseEulerDegrees, selectedModelMorphTargets, selectedMorphTargetCandidateKey, selectedMorphTargetKey,
    selectedMorphOverride, selectedAnimationClip, selectedAnimationDuration, commitSelectedPoseOverride,
    commitSelectedAimConstraint, commitSelectedTwoBoneIkConstraint, selectedIsLocked, selectedEntities,
    canGroundSelection, selectedPlaceableModels, snapSettingsSummary, sceneHierarchy,
    effectivelyVisibleLayerIds, surfaceSnapDisabledReason, measurementDisabledReason, focusSelectionDisabledReason,
    cancelMeasurement, measurementInferenceReferences, resolveMeasurementCandidate, updateMeasurementPreview,
    pickMeasurementPoint, handleMeasurementSurfacePreview, handleMeasurementLengthLockChange, toggleMeasurement,
    toggleSurfaceSnap, handleSurfaceSnapPick, physicsSelectionUnavailableReason, filteredLayerItems,
    ltLineSettings, ltToneSettings, hasFilledOutput, appliedLtPreset,
    appliedLtPresetId, appliedMoodRig, managedLtUserPreset, ltExportAspectRatio,
    ltCaptureSafeFrame, ltCaptureSizePreview, ltDocumentAspectPreset, ltCaptureAspectPresets,
    ltCaptureAspectPresetId, ltCaptureAspectLabel, hideOnTab, cancelPhysicsAnimationFrame,
    updatePhysicsProgress, restorePhysicsInitialPose, resetPhysicsPreview, failPhysicsPreview,
    physicsPlaybackFrame, startPhysicsPlayback, pausePhysicsPreview, resumePhysicsPreview,
    startPhysicsPreview, handleStartPhysicsPreview, bakePhysicsPreview, runBabylonDiagnostic,
    pausePhysicsWhenHidden, immersiveSceneActive, immersiveTransitionActive, effectiveIsQuadView,
    mainViewTrackRef, bg3dFrameLoop, isMainOrtho, currentFocalLengthMm,
    sunLightState, selectedSky, panoramaRotation, renderedSkyPresetId,
    fogNear, fogFar, fogSliderMax, selectSceneEntity,
    updateModelCloneStatuses, primitiveById, customModelById, batchCandidatesByModelId,
    batchedNodeIds, renderSceneEntity, sharedCharacterSceneContent, shadowSceneBounds,
    shadowMapSize, keyShadowFit, fillShadowFit, webXrDisabledReason,
    startStudioBg3dWebXr, endStudioBg3dWebXr, sceneContent, mainCameraNearClip,
    mainCameraUp, applyLensShift, mainCameraNode, immersiveCameraNode,
    mainScenePresentationNode, commonOrbitControls, commitSharedCharacterTransform, effectiveSelectedSharedCharacter,
    effectiveSelectedSharedCharacterElementId, includeSharedCharactersInCapture, mayApplyEmptySharedStageMutation, selectSharedStageMutation,
    setSelectedSharedCharacterElementId, setSharedStageMaterializationKind, setSharedStageMutationKind, sharedCharacterCaptureElementIds,
    sharedCharacterCaptureReadiness, sharedCharacterGroundings, sharedCharacterPreviewOmissionCount, sharedCharacterReadyCount,
    sharedCharacterRelationshipLabel, sharedCharacterStatuses, sharedCharacterUnavailableCount, sharedCharacters,
    sharedStageMaterializationKind, sharedStageMutationKind, shouldStartOnSharedStageLayerTab, targetHasLinkedCharacters,
    targetHasSavedSharedScene, updateSharedCharacterGrounding, updateSharedCharacterStatus, handleUploadModelFiles,
    handleDeleteModelFromLibrary, placementActive, twoPointPerspectiveActive, renderedPanoramaRotation,
    renderedBackgroundSettings, sharedCharacterGroundSurfaceRevision, staticModelBatches, mainCameraFarClip,
    mainCameraMaxOrbitDistance, quadViewHint, snapToggleHint, lineArtPreviewHint,
    surfaceSnapHint,
  } = { ...R, ...h } as typeof R & Record<string, any>;

  const generateId = () => "template-" + Math.random().toString(36).substring(2, 15);

  h.generateId = generateId;
  const handleSaveSceneAsTemplate = async (): Promise<boolean> => {
    if (
      applyingTemplateId !== null ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return false;
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return false;
    let adapted: StudioBg3dRuntimeToDocumentResult;
    try {
      const snapshot = physicsRuntimeSourceRef.current;
      if (!hasStudioBg3dTemplateContent(snapshot)) return false;
      adapted = prepareStudioBg3dTemplateSave({
        snapshot,
        camera: viewportApiRef.current?.readView() ?? snapshot.document.camera,
        attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      });
    } catch {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.losslessSourceUnavailable", "현재 장면을 손실 없는 템플릿 원본으로 만들 수 없어요. 문제가 있는 도형이나 모델을 확인해 주세요."));
      return false;
    }
    setIsSavingTemplate(true);
    try {
      const templateName = `내 소재 ${new Date().toLocaleDateString()}`;
      const entries = await saveBg3dTemplate({
        id: generateId(),
        name: templateName,
        createdAt: Date.now(),
        document: adapted.document,
      });
      if (!isModalAssetSessionCurrent(session)) return false;
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setTemplateLibrary(entries);
        setTemplateLibraryStatus("ready");
        setTemplateLibraryNotice(null);
        setError(null);
      });
      return true;
    } catch (err) {
      console.error(err);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.templateSaveFailed", "현재 장면 템플릿을 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요."));
      });
      return false;
    } finally {
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setIsSavingTemplate(false);
      });
    }
  };
  h.handleSaveSceneAsTemplate = handleSaveSceneAsTemplate;
  const handleDeleteTemplate = async (id: string) => {
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;
    try {
      const entries = await deleteBg3dTemplate(id);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setTemplateLibrary(entries);
        setTemplateLibraryStatus("ready");
        setTemplateLibraryNotice(null);
      });
    } catch (err) {
      console.error(err);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.templateDeleteFailed", "템플릿을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요."));
      });
    }
  };
  h.handleDeleteTemplate = handleDeleteTemplate;
  const commandHistoryRefs = {
    historyRef,
    historyIndexRef,
    historyCommandTimelineRef,
  };
  if (!h.gradeHistoryRef) {
    h.gradeHistoryRef = { current: null };
  }
  const gradeHistoryRef = h.gradeHistoryRef;
  function commitImmediateHistoryTransition(
    nextPrimitives: readonly BgPrimitive[],
    nextCustomModels: readonly BgCustomModelInstance[],
    nextDocument: StudioBg3dSceneDocument,
    beforeOverride?: StudioBg3dHistorySnapshot,
    options: {
      readonly preserveBeforeCamera?: boolean;
      readonly commandId?: string;
      readonly label?: string;
      readonly source?: "canvas" | "inspector" | "keyboard" | "menu" | "palette" | "system";
    } = {},
  ): void {
    if (!historyRef && !historyCommandTimelineRef) return;
    const liveView = viewportApiRef.current?.readView() ?? sceneBaseDocument.camera;
    const rawBefore = beforeOverride ?? createStudioBg3dHistorySnapshot({
      primitives,
      customModels,
      document: sceneBaseDocument,
    });
    const before: StudioBg3dHistorySnapshot = {
      ...rawBefore,
      document: options.preserveBeforeCamera
        ? rawBefore.document
        : studioBg3dHistoryDocumentAtView(rawBefore.document, liveView),
    };
    const commandChangesCamera = options.preserveBeforeCamera || JSON.stringify(nextDocument.camera) !==
      JSON.stringify(sceneBaseDocument.camera);
    const after = createStudioBg3dHistorySnapshot({
      primitives: nextPrimitives,
      customModels: nextCustomModels,
      document: commandChangesCamera
        ? nextDocument
        : studioBg3dHistoryDocumentAtView(nextDocument, liveView),
    });
    const receipt = commitStudioBg3dHistoryTransition(commandHistoryRefs, {
      before,
      after,
      commandId: options.commandId,
      label: options.label,
      source: options.source,
    });
    setCanUndo?.(receipt.canUndo);
    setCanRedo?.(receipt.canRedo);
  }
  h.commitImmediateHistoryTransition = commitImmediateHistoryTransition;
  const applyCommandHistoryStep = (direction: "undo" | "redo"): void => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return;
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, sceneBaseDocument);
    const unified = stepUnifiedStudio3dHistory(commandHistoryRefs, grade, direction);
    gradeHistoryRef.current = unified.grade;
    if (!unified.snapshot) return;
    const snap = unified.snapshot;
    const nextPrimitives = clonePrimitives(snap.primitives);
    const nextCustomModels = cloneBgCustomModelInstances(snap.customModels);
    replaceCanonicalDocumentState({
      primitives: nextPrimitives,
      customModels: nextCustomModels,
      document: snap.document,
    });
    applyOrDeferStudioBg3dHistoryCamera(
      viewportApiRef.current,
      pendingInitialCameraRef,
      snap.document.camera,
    );
    const timeline = historyCommandTimelineRef.current;
    setCanUndo(timeline?.canUndo ?? false);
    setCanRedo(timeline?.canRedo ?? false);
  };
  const doUndo = () => applyCommandHistoryStep("undo");
  h.doUndo = doUndo;
  const doRedo = () => applyCommandHistoryStep("redo");
  h.doRedo = doRedo;
  const canAdmitSceneNodes = (additionalNodeCount: number): boolean => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return false;
    const live = physicsRuntimeSourceRef.current;
    const nodeLimit = Math.min(
      STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
      live.document.budgets.complexity.maxNodes,
    );
    if (
      !Number.isSafeInteger(additionalNodeCount) || additionalNodeCount < 0 ||
      live.primitives.length + live.customModels.length > nodeLimit - additionalNodeCount
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.objectLimit", { limit: formatNumber(nodeLimit) }, `이 장면에는 오브젝트를 최대 ${formatNumber(nodeLimit)}개까지 둘 수 있어요. 장면을 나누거나 기존 오브젝트를 정리해 주세요.`));
      return false;
    }
    return true;
  };
  h.canAdmitSceneNodes = canAdmitSceneNodes;
  const addPrimitive = (kind: BgPrimitiveKind) => {
    if (!canAdmitSceneNodes(1)) return;
    const live = physicsRuntimeSourceRef.current;
    const next = nameNewStudioBg3dPrimitive(
      createPrimitive(kind, live.primitives.length),
      live,
      h.stableFallbackLabelByEntityId,
    );
    const nextPrimitives = [...live.primitives, next];
    const position = next.position ?? [0, 0, 0];
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, live.document ?? sceneBaseDocument);
    const command = {
      id: "place-prop" as const,
      propId: next.id,
      x: position[0] ?? 0,
      y: position[1] ?? 0,
      z: position[2] ?? 0,
    };
    const graded = applyStudio3dCommand(grade, command);
    const before = createStudioBg3dHistorySnapshot(live);
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    const after = createStudioBg3dHistorySnapshot({
      primitives: nextPrimitives,
      customModels: live.customModels,
      document: live.document ?? sceneBaseDocument,
    });
    const committed = commitGradeRoutedHistoryTransition({
      grade,
      refs: commandHistoryRefs,
      before,
      after,
      commandIds: ["place-prop"],
      label: "소품 배치",
      source: "palette",
    });
    gradeHistoryRef.current = {
      scene: graded.scene,
      past: committed.grade.past,
      future: committed.grade.future,
    };
    setCanUndo(committed.receipt.canUndo);
    setCanRedo(committed.receipt.canRedo);
    setSelectedIds(new Set([next.id]));
    void captureStudio3dPlatesFromAdapter(graded.scene, 48, 27, captureRef?.current?.adapter ?? null);
  };
  h.addPrimitive = addPrimitive;
  const addGeneratedParts = createStudioBg3dGeneratedPartsCommand({
    readRuntime: () => physicsRuntimeSourceRef.current,
    readView: () => viewportApiRef.current?.readView() ?? sceneBaseDocument.camera,
    canAdmitSceneNodes, replace: replaceCanonicalDocumentState, select: setSelectedIds,
    readAttachments: () => attachmentByStorageModelIdRef.current,
    onPersistenceRejected: () => setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.generatedPartsRejected", "저장 가능한 장면 용량이나 도형 정보의 범위를 초과해 배치하지 못했어요.")),
    commitHistory: commitImmediateHistoryTransition,
  });
  h.addGeneratedParts = addGeneratedParts;
  const runGeneratedBatchWithHistory = <T,>(label: string, run: () => T): T => {
    const before = (historyRef || historyCommandTimelineRef) ? createStudioBg3dHistorySnapshot?.(physicsRuntimeSourceRef.current) : undefined;
    const parts = run();
    if (parts && before) commitImmediateHistoryTransition(physicsRuntimeSourceRef.current.primitives, physicsRuntimeSourceRef.current.customModels, physicsRuntimeSourceRef.current.document, before, { commandId: "studio.bg3d.workbench.insert", label, source: "menu" });
    return parts;
  };
  // "숨긴 벽 되돌리기": 자동 단면이 숨긴 조각(id 목록)만 한 번의 상태 교체로 다시 보이게 한다.
  h.showSceneParts = (ids: readonly string[]) => replaceCanonicalDocumentState({ primitives: physicsRuntimeSourceRef.current.primitives.map((p: BgPrimitive) => (ids.includes(p.id) && p.visible === false ? { ...p, visible: true } : p)) });
  h.addComposite = (presetId: string) => {
    const preset = COMPOSITE_PRESETS.find((p: any) => p.id === presetId);
    if (preset) runGeneratedBatchWithHistory(preset.label ?? "복합 도형 배치", () => addGeneratedParts((count: number) => instantiateCompositePreset(preset, count)));
  };
  const addProceduralStarterAsset = (assetId: string): StudioBg3dProceduralInsertionPlan => {
    if (proceduralStarterDisabledReason) return { ok: false, reason: "invalid-budget" };
    const live = physicsRuntimeSourceRef.current;
    const currentUsage = calculateStudioBg3dProceduralSceneUsage(
      live.primitives,
      live.customModels,
      (modelId: string) => R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, modelId, h.engineRuntime?.plan?.backend)?.metrics ?? null,
    );
    if (!currentUsage) return { ok: false, reason: "invalid-budget" };
    const asset = getStudioBg3dProceduralStarterAsset(assetId);
    const policy = deriveStudioBg3dGlbValidationPolicy(live.document, deviceQuality);
    const limits = policy.budgets[policy.profile].complexity;
    const placementOrdinal = live.primitives.length + live.customModels.length;
    const column = placementOrdinal % 3;
    const row = Math.floor(placementOrdinal / 3) % 3;
    const plan = planStudioBg3dProceduralStarterInsertion({
      assetId,
      occupiedNodeIds: [
        ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
        ...live.customModels.map((model: BgCustomModelInstance) => model.id),
      ],
      currentUsage,
      limits,
      origin: asset ? [column * (asset.bounds.width + 0.75), 0, -row * (asset.bounds.depth + 0.75)] : [0, 0, 0],
    });
    if (!plan.ok) return plan;
    const before = createStudioBg3dHistorySnapshot(live);
    const nextPrimitives = [...live.primitives, ...plan.primitives];
    commitImmediateHistoryTransition(nextPrimitives, live.customModels, live.document, before, { commandId: "studio.bg3d.procedural.insert", label: asset?.label ?? "스타터 자산 배치", source: "menu" });
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    setSelectedIds(new Set([plan.primitives[0].id]));
    return plan;
  };
  h.addProceduralStarterAsset = addProceduralStarterAsset;
  const addSceneTemplate = (templateId: string) => {
    const template = BG_SCENE_TEMPLATES.find((t: any) => t.id === templateId);
    if (!template) return false;
    const live = physicsRuntimeSourceRef.current;
    const rawParts = instantiateSceneTemplate(template, live.primitives.length);
    if (rawParts.length === 0 || !canAdmitSceneNodes(rawParts.length)) return false;
    const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
      sourceKind: "catalog",
      sourceId: template.id,
      insertionOffset: live.primitives.length,
      nodeCount: rawParts.length,
      occupiedNodeIds: new Set<string>([
        ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
        ...live.customModels.map((model: BgCustomModelInstance) => model.id),
      ]),
      createSeed: () => generateId(),
    });
    if (!allocation) {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.bundleIdFailed", "템플릿을 한 묶음으로 추적할 안전한 식별자를 만들지 못해 장면을 변경하지 않았어요."));
      return false;
    }
    const parts = rawParts.map((part: BgPrimitive, index: number) => ({ ...part, id: allocation.nodeIds[index] }));
    const nextPrimitives = [...live.primitives, ...parts];
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    // 템플릿의 첫 번째 노드만 선택한다. 추가된 노드 전부를 선택하면 교실 템플릿처럼
    // 111개가 한 번에 선택돼 변환 핸들과 "선택 111개" 배지가 방 전체를 뒤덮는다.
    // 다른 삽입(절차 자산·모델 가져오기·레시피)도 삽입한 항목 하나만 선택하는 같은 규칙을 쓴다.
    setSelectedIds(new Set(allocation.nodeIds.slice(0, 1)));
    setError(null);
    return true;
  };
  h.addSceneTemplate = addSceneTemplate;
  const addRoomBuild = ({ autoCutaway = false } = {}) => runGeneratedBatchWithHistory("방 빌더 배치", () => addGeneratedParts((count: number, view: StudioBg3dCameraSettings) =>
    R.planStudioBg3dRoomBuild(roomBuilderSpec, count, undefined, { autoCutawayCamera: autoCutaway ? view : null }).primitives));
  h.addRoomBuild = addRoomBuild;
  const applyRoomBuilderPreset = (presetId: string) => {
    const preset = getStudioBg3dRoomPreset(presetId);
    if (preset) setRoomBuilderSpec(preset.spec);
  };
  h.applyRoomBuilderPreset = applyRoomBuilderPreset;
  const handleRoomBuilderSpecChange = (next: StudioBg3dRoomSpec) => {
    setRoomBuilderSpec(clampStudioBg3dRoomSpec(next));
  };
  h.handleRoomBuilderSpecChange = handleRoomBuilderSpecChange;
  const commitSceneEntityRemoval = (
    plan: StudioBg3dSceneRemovalSuccess,
    options: { readonly resetHistory?: boolean } = {},
  ): void => {
    const next = plan.snapshot;
    // This ref is the scene-mutation authority between an event and React's next render. Advance it
    // first so a queued add/template can never observe and resurrect the just-removed instances.
    replaceCanonicalDocumentState({
      primitives: next.primitives,
      customModels: next.customModels,
      document: next.document,
    });
    if (options.resetHistory) {
      // Deleting the backing IndexedDB bytes is intentionally irreversible. Retaining older
      // snapshots would let Undo resurrect an instance whose attachment and cache no longer exist.
      resetStudioBg3dCommandHistory(
        commandHistoryRefs,
        createStudioBg3dHistorySnapshot(next),
      );
      setCanUndo(false);
      setCanRedo(false);
    }
  };
  h.commitSceneEntityRemoval = commitSceneEntityRemoval;
  const removeSceneEntities = (ids: ReadonlySet<string>): boolean => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return false;
    if (ids.size === 0) return false;
    const live = physicsRuntimeSourceRef.current;
    const plan = planStudioBg3dSceneEntityRemoval({
      snapshot: live,
      entityIds: ids,
    });
    if (!plan.ok) {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.childTransformUnpreservable", "부모를 삭제해도 자식의 월드 변환을 보존할 수 없어 삭제를 취소했어요."));
      return false;
    }
    // Dual-write: offered remove-prop grade past/future + production adapter undo spine
    // (template organizer already committed history here; deleteSelected previously did not).
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, live.document ?? sceneBaseDocument);
    let graded = grade;
    for (const propId of ids) {
      graded = applyStudio3dCommand(graded, { id: "remove-prop", propId });
    }
    const before = createStudioBg3dHistorySnapshot(live);
    const after = createStudioBg3dHistorySnapshot(plan.snapshot);
    const committed = commitGradeRoutedHistoryTransition({
      grade,
      refs: commandHistoryRefs,
      before,
      after,
      commandIds: ["remove-prop"],
      label: "소품 제거",
      source: "keyboard",
    });
    gradeHistoryRef.current = {
      scene: graded.scene,
      past: committed.grade.past,
      future: committed.grade.future,
    };
    commitSceneEntityRemoval(plan);
    setCanUndo(committed.receipt.canUndo);
    setCanRedo(committed.receipt.canRedo);
    void captureStudio3dPlatesFromAdapter(graded.scene, 48, 27, captureRef?.current?.adapter ?? null);
    setError(null);
    return true;
  };
  h.removeSceneEntities = removeSceneEntities;
  const deleteSelected = () => {
    if (selectedIds.size === 0) return;
    if (!removeSceneEntities(selectedIds)) return;
    setSelectedIds(new Set());
    setIsTransforming(false);
  };
  h.deleteSelected = deleteSelected;
  const deleteSelectedCustomModel = () => {
    deleteSelected();
  };
  h.deleteSelectedCustomModel = deleteSelectedCustomModel;
  function deleteSelectedEntity() {
    deleteSelected();
  }
  h.deleteSelectedEntity = deleteSelectedEntity;
  const resolveTemplateInstanceSource = (instance: any): any => instance.sourceKind === "catalog"
    ? resolveStudioBg3dTemplateSourceByKey(instance.sourceKey, BG_SCENE_TEMPLATES)
    : resolveStudioBg3dTemplateSourceByKey(instance.sourceKey, templateLibrary);
  const templateSourceNodeCount = (instance: any, source: any) => instance.sourceKind === "catalog"
    ? source.placements.reduce((count: number, placement: any) => count + (placement.type === "primitive"
      ? 1
      : COMPOSITE_PRESETS.find((preset: any) => preset.id === placement.presetId)?.parts.length ?? 0), 0)
    : source.document.nodes.length;
  const templateInstanceMatchesCompleteSource = (instance: any, source: any) =>
    templateSourceNodeCount(instance, source) === instance.nodes.length &&
    instance.nodes.every((node: any, ordinal: number) => node.ordinal === ordinal);
  const duplicateSelectedImpl = (linked: boolean) => {
    if (selectedIds.size === 0) return;
    const live = physicsRuntimeSourceRef.current;
    const occupiedNodeIds = new Set<string>([
      ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
      ...live.customModels.map((model: BgCustomModelInstance) => model.id),
    ]);
    const taggedCloneIdBySourceId = new Map<string, string>();
    for (const instance of collectStudioBg3dTemplateInstances(
      live.primitives,
      live.customModels,
    )) {
      const source = resolveTemplateInstanceSource(instance);
      if (
        !source ||
        !templateInstanceMatchesCompleteSource(instance, source) ||
        !instance.nodes.every((node: any) => selectedIds.has(node.id))
      ) continue;
      const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
        sourceKind: instance.sourceKind,
        sourceId: source.id,
        insertionOffset: instance.insertionOffset,
        baselineOffset: [
          instance.baselineOffset[0] + 0.4,
          instance.baselineOffset[1],
          instance.baselineOffset[2] + 0.4,
        ],
        nodeCount: instance.nodes.length,
        occupiedNodeIds,
        createSeed: () => generateId(),
      });
      if (!allocation) {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.cloneBundleIdFailed", "템플릿 복제 묶음의 안전한 식별자를 만들지 못해 장면을 변경하지 않았어요."));
        return;
      }
      instance.nodes.forEach((node: any, ordinal: number) => {
        const cloneId = allocation.nodeIds[ordinal];
        if (cloneId) {
          taggedCloneIdBySourceId.set(node.id, cloneId);
          occupiedNodeIds.add(cloneId);
        }
      });
    }

    const primitivePairs: Array<{ source: BgPrimitive; clone: BgPrimitive }> = [];
    const modelPairs: Array<{ source: BgCustomModelInstance; clone: BgCustomModelInstance }> = [];

    for (const id of selectedIds) {
      const p = live.primitives.find((x: BgPrimitive) => x.id === id);
      if (p) {
        const clone = duplicatePrimitive(p);
        primitivePairs.push({ source: p, clone: {
          ...clone,
          id: taggedCloneIdBySourceId.get(p.id) ?? clone.id,
          // 연결 복제: 루트 원본에 링크한다. 일반 복제: 원본이 링크돼 있어도 독립 복사본으로 끊는다.
          linkedSourceId: linked ? (resolveLinkedCloneRootId(p) ?? undefined) : undefined,
        } });
      } else {
        const m = live.customModels.find((x: BgCustomModelInstance) => x.id === id);
        if (m) {
          const clone = duplicateBgCustomModelInstance(m);
          modelPairs.push({ source: m, clone: {
            ...clone,
            id: taggedCloneIdBySourceId.get(m.id) ?? clone.id,
            linkedSourceId: linked ? (resolveLinkedCloneRootId(m) ?? undefined) : undefined,
          } });
        }
      }
    }

    if (!canAdmitSceneNodes(primitivePairs.length + modelPairs.length)) return;
    const namedPairs = assignUniqueNamesToDuplicatedBatch({
      primitives: live.primitives, customModels: live.customModels, modelLibrary,
      fallbackLabelsByEntityId: h.stableFallbackLabelByEntityId, primitivePairs, modelPairs,
    });
    const cloneIdBySourceId = new Map<string, string>([
      ...namedPairs.primitivePairs.map(({ source, clone }): [string, string] => [source.id, clone.id]),
      ...namedPairs.modelPairs.map(({ source, clone }): [string, string] => [source.id, clone.id]),
    ]);
    const preserveSelectedHierarchy = <T extends BgPrimitive | BgCustomModelInstance>({ source, clone }: { source: T; clone: T }): T => ({
      ...clone, ...resolveStudioBg3dDuplicateHierarchyPatch({ source, clone, cloneIdBySourceId }),
    });
    const newPrimitives: BgPrimitive[] = namedPairs.primitivePairs.map(preserveSelectedHierarchy);
    const newModels: BgCustomModelInstance[] = namedPairs.modelPairs.map(preserveSelectedHierarchy);
    const nextPrimitives = [...live.primitives, ...newPrimitives];
    const nextCustomModels = [...live.customModels, ...newModels];
    commitImmediateHistoryTransition(nextPrimitives, nextCustomModels, live.document, createStudioBg3dHistorySnapshot(live), {
      commandId: linked ? "studio.bg3d.duplicate.linked" : "studio.bg3d.duplicate",
      label: linked ? "연결 복제" : "오브젝트 복제",
      source: "inspector",
    });
    replaceCanonicalDocumentState({
      ...(newPrimitives.length > 0 ? { primitives: nextPrimitives } : {}),
      ...(newModels.length > 0 ? { customModels: nextCustomModels } : {}),
    });
    const clonedEntities = [...newPrimitives, ...newModels];
    setSelectedIds(new Set(orderStudioBg3dHierarchySelectionRootsFirst(clonedEntities)));
    setError(null);
  };
  const duplicateSelected = () => duplicateSelectedImpl(false);
  h.duplicateSelected = duplicateSelected;
  const duplicateSelectedLinked = () => duplicateSelectedImpl(true);
  h.duplicateSelectedLinked = duplicateSelectedLinked;
  const duplicateSelectedCustomModel = () => {
    duplicateSelected();
  };
  h.duplicateSelectedCustomModel = duplicateSelectedCustomModel;

  const templateInstances = collectStudioBg3dTemplateInstances(primitives, customModels);
  const templateInstanceById = new Map(
    templateInstances.map((instance: any) => [instance.id, instance]),
  );
  const templateOrganizationBlockedReason = isCapturing || isBatchRenderingShots
    ? "3D 장면을 캡처하는 중에는 템플릿을 정리할 수 없어요."
    : isRestoringScene || isUploadingModel || applyingTemplateId !== null || isSavingTemplate
      ? "장면 또는 템플릿 작업이 끝난 뒤 정리해 주세요."
      : physicsInteractionLocked || isTransforming || placementActive
        ? "배치, 물리, 변형 작업을 마친 뒤 템플릿을 정리해 주세요."
        : null;

  const templateInstanceSummaries = templateInstances.map((instance: any, index: number) => {
    const source = resolveTemplateInstanceSource(instance);
    const lockedNodeCount = instance.nodes.filter((node: any) => node.locked).length;
    const completeNodeSet = source !== null &&
      templateInstanceMatchesCompleteSource(instance, source);
    return {
      id: instance.id,
      label: source?.label ?? source?.name ?? `템플릿 배치 ${index + 1}`,
      sourceKind: instance.sourceKind,
      nodeCount: instance.nodes.length,
      lockedNodeCount,
      selected: instance.nodes.length > 0 &&
        instance.nodes.every((node: any) => selectedIds.has(node.id)),
      resetAvailable: completeNodeSet &&
        !instance.hasDuplicateOrdinals && lockedNodeCount === 0,
      sourceAvailable: source !== null,
    };
  });

  const selectTemplateInstances = (instances: readonly any[]) => {
    if (instances.length === 0) return;
    setSelectedIds(new Set(instances.flatMap((instance: any) =>
      orderStudioBg3dHierarchySelectionRootsFirst(instance.nodes)
    )));
    setError(null);
  };
  const selectTemplateInstance = (instanceId: string) => {
    const instance = templateInstanceById.get(instanceId);
    if (instance) selectTemplateInstances([instance]);
  };
  const selectAllTemplateInstances = () => selectTemplateInstances(templateInstances);

  const runTemplateOrganizerCommand = (command: any, instanceId?: string) => {
    if (h.templateOrganizerActionPending) return;
    const targetInstanceIds = command.endsWith("-all")
      ? templateInstances.map((instance: any) => instance.id)
      : instanceId && templateInstanceById.has(instanceId)
        ? [instanceId]
        : [];
    if (targetInstanceIds.length === 0) return;
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;
    const request = Object.freeze({
      command,
      targetInstanceIds: Object.freeze([...targetInstanceIds]),
      membershipInstanceIds: Object.freeze(
        templateInstances.map((instance: any) => instance.id).sort(),
      ),
      session,
      sceneEpoch: ltInsertSceneEpochRef.current,
    });
    const requestStillOwnsCurrentScene = () =>
      modalAssetSessionRef.current === session &&
      isModalAssetSessionCurrent(session) &&
      ltInsertSceneEpochRef.current === request.sceneEpoch;
    h.templateOrganizerActionPending = true;
    void import("./studio-bg3d-template-organizer-runtime")
      .then(({ runStudioBg3dTemplateOrganizerCommand }) => {
        runStudioBg3dTemplateOrganizerCommand(h, request);
      })
      .catch(() => {
        if (requestStillOwnsCurrentScene()) {
          setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.organizerLoadFailed", "템플릿 정리 도구를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
        }
      })
      .finally(() => {
        h.templateOrganizerActionPending = false;
      });
  };
  const groundTemplateInstance = (instanceId: string) =>
    runTemplateOrganizerCommand("arrange-one", instanceId);
  const arrangeAllTemplateInstances = () => runTemplateOrganizerCommand("arrange-all");
  const resetTemplateInstance = (instanceId: string) =>
    runTemplateOrganizerCommand("reset-one", instanceId);
  const resetAllTemplateInstances = () => runTemplateOrganizerCommand("reset-all");
  const deleteTemplateInstance = (instanceId: string) =>
    runTemplateOrganizerCommand("delete-one", instanceId);
  const deleteAllTemplateInstances = () => runTemplateOrganizerCommand("delete-all");

  h.templateInstances = templateInstances;
  h.selectTemplateInstances = selectTemplateInstances;
  h.resolveTemplateInstanceSource = resolveTemplateInstanceSource;
  h.instantiateSceneTemplate = instantiateSceneTemplate;
  h.readStudioBg3dTemplateNodeWorldBounds = (nodeId: string) => {
    const renderedBounds = readStudioBg3dObjectWorldBounds(
      primitiveObjectsRef.current.get(nodeId),
    );
    if (renderedBounds) return renderedBounds;
    // Static GPU batches intentionally omit one Object3D per model. The verified cache root plus
    // the document transform still gives the organizer a deterministic world AABB, so grounding
    // and arrange-all do not depend on selection temporarily disabling batching.
    const model = physicsRuntimeSourceRef.current.customModels.find(
      (candidate: BgCustomModelInstance) => candidate.id === nodeId,
    );
    if (!model) return null;
    return readStudioBg3dTemplateStaticModelWorldBounds(
      R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend)?.root,
      model,
    );
  };
  h.createStudioBg3dHistorySnapshot = createStudioBg3dHistorySnapshot;
  h.planStudioBg3dSceneEntityRemoval = planStudioBg3dSceneEntityRemoval;
  h.templateInstanceSummaries = templateInstanceSummaries;
  h.templateOrganizationBlockedReason = templateOrganizationBlockedReason;
  h.selectTemplateInstance = selectTemplateInstance;
  h.selectAllTemplateInstances = selectAllTemplateInstances;
  h.groundTemplateInstance = groundTemplateInstance;
  h.arrangeAllTemplateInstances = arrangeAllTemplateInstances;
  h.resetTemplateInstance = resetTemplateInstance;
  h.resetAllTemplateInstances = resetAllTemplateInstances;
  h.deleteTemplateInstance = deleteTemplateInstance;
  h.deleteAllTemplateInstances = deleteAllTemplateInstances;

  // Refs shared across hosts and effects. Created here because every consumer binds after
  // scene-ops, mirroring the original monolith order: actions first, refs second.
  const selectedIdsRef = useRef(selectedIds);
  const undoRef = useRef(doUndo);
  const redoRef = useRef(doRedo);
  const deleteSelectedRef = useRef(deleteSelectedEntity);
  const addPrimitiveRef = useRef(addPrimitive);
  const addSceneTemplateRef = useRef(addSceneTemplate);
  h.selectedIdsRef = selectedIdsRef;
  h.undoRef = undoRef;
  h.redoRef = redoRef;
  h.deleteSelectedRef = deleteSelectedRef;
  h.addPrimitiveRef = addPrimitiveRef;
  h.addSceneTemplateRef = addSceneTemplateRef;
}
