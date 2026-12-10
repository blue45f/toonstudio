/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
import { StudioBg3dObjectClipboardPreview } from "./StudioBg3dObjectClipboardPreview";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { StudioBg3dSmartPlacementPreview } from "./StudioBg3dSmartPlacementPreview";
import {
  resolveStudioBg3dMinimumOrbitDistance,
} from "./studio-bg3d-camera-application";
import { createStudioBg3dCameraMountUpdater } from "./studio-bg3d-camera-mount";
import { CaptureBridge } from "./StudioBg3dCaptureBridge";
import { StudioBg3dInferenceController } from "./StudioBg3dInferenceController";
import { StudioBg3dInferenceOverlay } from "./StudioBg3dInferenceOverlay";
import { StudioBg3dHdriEnvironment } from "./StudioBg3dHdriEnvironment";
import { StudioBg3dBackplate } from "./StudioBg3dBackplate";
import { StudioBg3dLocalLights } from "./StudioBg3dLocalLights";
import { StudioBg3dOutputScope } from "./StudioBg3dOutputScope";
import { StudioBg3dSectionPlanes } from "./StudioBg3dSectionPlanes";
import { StudioBg3dSectionPointer } from "./StudioBg3dSectionPointer";
import { StudioBg3dDollyZoomPointer } from "./StudioBg3dDollyZoomPointer";
import { StudioBg3dSectionGizmo } from "./StudioBg3dSectionGizmo";
import { StudioBg3dRenderEffects } from "./StudioBg3dRenderEffects";
import { StudioBg3dCaptureEnvironmentAuthority } from "./StudioBg3dCaptureEnvironmentAuthority";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import {
  isStudioBg3dHdriEnvironmentActive,
  resolveStudioBg3dEnvironmentSettings,
} from "./studio-bg3d-hdri-environment";
import { resolveStudioBg3dOrthographicPlanes } from "./studio-bg3d-orthographic-frustum";
import { hasStudioBg3dEntityTransformChanged } from "./studio-bg3d-multi-transform";
import { StudioBg3dAttachedTransformControls } from "./StudioBg3dAttachedTransformControls";
import { StudioBg3dSharedCharacterGizmoBridge } from "./StudioBg3dSharedCharacterGizmoBridge";
import { StudioBg3dWallCutawayController } from "./StudioBg3dWallCutawayController";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG } from "./studio-bg3d-wall-cutaway-runtime";

export function bindStudioBg3dEditorSceneGraph(h: Record<string, any>) {
  const {
    THREE, OrbitControls, OrthographicCamera, PerspectiveCamera,
    View, Canvas, useThree,
    Aperture, Boxes, Camera, ChevronDown,
    CircleDashed, Copy, Crosshair, Eye,
    EyeOff, Globe, Hexagon, Home,
    Layers, LayoutTemplate, Loader2, LocateFixed,
    Lock, Magnet, Maximize2, Move,
    MoveDown, PencilLine, Redo2, RotateCcw,
    RotateCw, Ruler, Save, ScanLine,
    Scissors, Trash2, SunMoon, Undo2,
    Unlock, Upload, SlidersVertical, X,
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
    isSavingTemplate, setIsSavingTemplate, applyingTemplateId, setApplyingTemplateId,
    generateId, handleSaveSceneAsTemplate, handleDeleteTemplate, failedCloneIds,
    setFailedCloneIds, readyCloneIds, setReadyCloneIds, unbatchableModelIds,
    setUnbatchableModelIds, sceneBaseDocument, setSceneBaseDocument, savedShots,
    shotBatchSelectedIds, selectedShotBatchPasses, deviceSignals, setDeviceSignals,
    skyPresetId, insertBackgroundIntent, transparentInsert, captureRef,
    modalDialogRef, modalRootRef, viewportApiRef, pendingInitialCameraRef,
    cameraLensGestureBeforeViewRef, cameraLensGestureLatestViewRef, cameraLensGestureTimerRef, viewportHostRef,
    viewportBoxSize, setViewportBoxSize, primitiveObjectsRef, surfaceSnapArmedRef,
    dragInitialSelectedTransformsRef, dragInitialFirstTransformRef, panelScrollRef, modelRootCacheRef,
    modelLoadPendingRef, attachmentByStorageModelIdRef, storageModelIdByAttachmentIdRef, componentActiveRef,
    modalAssetSessionRef, captureInFlightRef, invalidateModelThumbnailCaptures, ltInsertAbortRef,
    aiMethodReferenceAbortRef, ltInsertSceneEpochRef, ltMagicSelectionEpochRef, ltMagicCaptureGenerationRef,
    ltInsertRestoreLineArtPreviewRef, destructiveMutationGuardRef, shotBatchAbortRef, shotBatchRecoveryRef,
    shotBatchRecoveryScopeRef, shotBatchRecoveryStoreRef, shotBatchAuthorizationEpochRef, physicsPhaseRef,
    physicsAbortRef, physicsAnimationFrameRef, physicsGenerationRef, physicsPlaybackStartedAtRef,
    physicsPlaybackOffsetRef, physicsLastUiUpdateRef, physicsLastFrameTimestampRef, latestPhysicsSamplesRef,
    physicsSessionRef, physicsWorkerSessionRef, physicsRuntimeSourceRef, physicsStartButtonRef,
    physicsTransportActionRef, shouldTransferPhysicsFocusRef, isModalAssetSessionCurrent, getModelThumbnailCaptureController,
    acquireModelThumbnailGpuLease, startModelThumbnailCaptureBatch, invalidateModalAssetSession, cancelSurfaceSnap,
    handleViewportReady, resetWebXrPresentationUi, finishWebXrControllerCleanup, disposeCurrentWebXrControllerGeneration,
    disposeWebXrControllerForOpenChange, handleWebXrControllerReady, handleWebXrSessionStateChange, historyRef,
    historyIndexRef, deviceQuality, hasCloneFailure, hasPendingClone,
    hasPendingSharedCharacter, hasUnavailableSharedCharacter, physicsInteractionLocked, insertBlocked,
    magicLayerSelectedPrimitive, magicLayerLensShift, magicLayerUnavailableReason, shotBatchBlockedReason,
    transitionPhysicsPhase, commitImmediateHistoryTransition, doUndo, doRedo,
    canAdmitSceneNodes, addPrimitive, addComposite, proceduralStarterDisabledReason,
    addProceduralStarterAsset, addSceneTemplate, addPrimitiveRef, addSceneTemplateRef,
    objectInsertSeedKeyRef, addRoomBuild, applyRoomBuilderPreset, handleRoomBuilderSpecChange,
    commitSceneEntityRemoval, removeSceneEntities, deleteSelected, deleteSelectedCustomModel,
    deleteSelectedEntity, duplicateSelected, duplicateSelectedCustomModel, applyMultiSelectDelta,
    updateTransform, updateCustomModelTransform, updateCustomModelMaterial, updateCustomModelAnimation,
    updateCustomModelPose, updateCustomModelMorph, updateCustomModelConstraints, reparentSceneEntity,
    registerModelAnimationTime, registerModelRigBake, bakeCustomModelRigConstraints, finishModelAnimation,
    updateColor, applySurfacePreset, togglePrimitiveFlag, toggleCustomModelFlag,
    renameBgObject, groundSelectedEntity, placeSelectedModelRecipe, centerAndGroundSelectedEntity,
    commitCameraViewCommand, zoomCameraBy, applyCameraPreset, focusSelectedEntity,
    registerPrimitiveRef, ensureModelRootCached, publishPlacementSession, cancelCustomModelPlacement,
    moveCustomModelPlacement, rotateCustomModelPlacement, commitCustomModelPlacement, addCustomModelToScene,
    applyUserTemplate, handlePanelTabChange, reportLtUserPresetMutationFailure, persistLtUserPresetMutation,
    currentLtUserPresetDraft, saveCurrentLtAsUserPreset, updateManagedLtUserPreset, renameManagedLtUserPreset,
    deleteManagedLtUserPreset, applyLtPreset, updateLtLineSettings, updateLtToneSettings,
    updateLtExportHeight, updateLtExportAspectRatio, updateBackgroundSettings, updateLightingSettings,
    updateRenderExposure, applyMoodRig, applySunRigConfig, cameraLensInteractionLocked,
    commitCameraLensView, finishCameraLensGesture, previewCameraLens, updateCameraLens,
    applyTwoPointPerspective, resetTwoPointPerspective, readCurrentCanonicalSceneForShot, commitAppliedShot,
    captureCurrentShot, applySavedShot, duplicateActiveShot, moveSavedShot,
    removeSavedShot, exportSavedShotsAsZip, updateBackgroundTransparency, selectedIdsRef,
    undoRef, redoRef, deleteSelectedRef, onCaptureUpdate,
    requestModalDismiss, requestUserClose, handleSaveToLibrary, handleUseAsAiMethodReference,
    handleInsert, firstSelectedId, selectedPrimitive, selectedCustomModel,
    selectedEntity, selectedModelCacheEntry, selectedSemanticMaterials, selectedSemanticAssignments,
    selectedCharacterPassPlan, selectedBackgroundPassPlan, selectedModelAnimations, selectedModelJoints,
    selectedGenericModelManifest, selectedGenericModelProxies, effectiveGenericModelProxyId, changeSelectedGenericModelClassification,
    changeGenericModelControlMode, selectGenericModelProxy, selectedJointByKey, selectedPoseRigSelection,
    selectedPoseJointKey, selectedPoseCanonicalKey, selectedPoseJoint, selectedHasEffectiveRigConstraint,
    selectedRigBakeDisabledReason, selectedAimConstraint, selectedIkProtectedJointKeys, selectedAimSuppressedByIk,
    selectedIkEndCandidates, savedIkEndJointKey, requestedIkEndJointKey, selectedIkEndJointKey,
    selectedIkRigSelection, selectedIkEndJoint, selectedIkMiddleJoint, selectedIkUpperJoint,
    selectedTwoBoneIkConstraint, selectedIkChainKeys, selectedIkHasOverlap, selectedIkLimitReached,
    selectedIkWorldMatrix, selectedIkSourceRoot, selectedIkTransformSupported, selectedPoseEulerDegrees,
    selectedModelMorphTargets, selectedMorphTargetCandidateKey, selectedMorphTargetKey, selectedMorphOverride,
    selectedAnimationClip, selectedAnimationDuration, commitSelectedPoseOverride, commitSelectedAimConstraint,
    commitSelectedTwoBoneIkConstraint, selectedIsLocked, selectedEntities, canGroundSelection,
    selectedPlaceableModels, snapSettingsSummary, sceneHierarchy, effectivelyVisibleLayerIds,
    surfaceSnapDisabledReason, measurementDisabledReason, focusSelectionDisabledReason, cancelMeasurement,
    measurementInferenceReferences, resolveMeasurementCandidate, updateMeasurementPreview, pickMeasurementPoint,
    handleMeasurementSurfacePreview, handleMeasurementLengthLockChange, toggleMeasurement, toggleSurfaceSnap,
    handleSurfaceSnapPick, physicsSelectionUnavailableReason, filteredLayerItems, ltLineSettings,
    ltToneSettings, hasFilledOutput, appliedLtPreset, appliedLtPresetId,
    appliedMoodRig, managedLtUserPreset, ltExportAspectRatio, ltCaptureSafeFrame,
    ltCaptureSizePreview, ltDocumentAspectPreset, ltCaptureAspectPresets, ltCaptureAspectPresetId,
    ltCaptureAspectLabel, hideOnTab, cancelPhysicsAnimationFrame, updatePhysicsProgress,
    restorePhysicsInitialPose, resetPhysicsPreview, failPhysicsPreview, physicsPlaybackFrame,
    startPhysicsPlayback, pausePhysicsPreview, resumePhysicsPreview, startPhysicsPreview,
    handleStartPhysicsPreview, bakePhysicsPreview, runBabylonDiagnostic, pausePhysicsWhenHidden,
    immersiveSceneActive, immersiveTransitionActive, effectiveIsQuadView, mainViewTrackRef,
    bg3dFrameLoop, isMainOrtho, currentFocalLengthMm, sunLightState,
    selectedSky, panoramaRotation, renderedSkyPresetId, fogNear,
    fogFar, fogSliderMax, selectSceneEntity, updateModelCloneStatuses,
    primitiveById, customModelById, batchCandidatesByModelId, batchedNodeIds,
    shadowSceneBounds, shadowMapSize, keyShadowFit, fillShadowFit,
    webXrDisabledReason, startStudioBg3dWebXr, endStudioBg3dWebXr, mainCameraNearClip,
    mainCameraUp, commitSharedCharacterTransform, effectiveSelectedSharedCharacter, effectiveSelectedSharedCharacterElementId,
    includeSharedCharactersInCapture, mayApplyEmptySharedStageMutation, selectSharedStageMutation, setSelectedSharedCharacterElementId,
    setSharedStageMaterializationKind, setSharedStageMutationKind, sharedCharacterCaptureElementIds, sharedCharacterCaptureReadiness,
    sharedCharacterGroundings, sharedCharacterPreviewOmissionCount, sharedCharacterReadyCount, sharedCharacterRelationshipLabel,
    sharedCharacterStatuses, sharedCharacterUnavailableCount, sharedCharacters, sharedStageMaterializationKind,
    sharedStageMutationKind, shouldStartOnSharedStageLayerTab, targetHasLinkedCharacters, targetHasSavedSharedScene,
    updateSharedCharacterGrounding, updateSharedCharacterStatus, handleUploadModelFiles, handleDeleteModelFromLibrary,
    placementActive, twoPointPerspectiveActive, renderedPanoramaRotation, renderedBackgroundSettings,
    sharedCharacterGroundSurfaceRevision, staticModelBatches, mainCameraFarClip, mainCameraMaxOrbitDistance,
    quadViewHint, snapToggleHint, lineArtPreviewHint, surfaceSnapHint,
    // 파일 분할 때 목록에서 빠져 ReferenceError 를 던지던 식별자들(런타임 값 위치) — 복구.
    captureBackgroundSnapshot, immersiveStagePlan, measurementDocument, measurementDraft, measurementStartWorld, placementPreviewAsset, transformSpace,
  } = { ...R, ...h, CaptureBridge } as typeof R & Record<string, any>;
  const renderSceneEntity = (id: string): React.ReactNode => {
    if (batchedNodeIds.has(id)) return null;
    const children = (sceneHierarchy.childrenByParent.get(id) ?? []).map(renderSceneEntity);
    const primitive = primitiveById.get(id);
    if (primitive) {
      return (
        <BgPrimitiveMesh
          key={id}
          prim={primitive}
          geometryPool={primitiveGeometryPool}
          lineArt={lineArtPreview}
          showEdges={!isCapturing}
          selected={selectedIds.has(id)}
          onSelect={selectSceneEntity}
          onSurfacePick={handleSurfaceSnapPick}
          onSurfacePreview={
            measurementActive ? handleMeasurementSurfacePreview : undefined
          }
          onPaintPointer={
            // 1단계(도형 표면 그리기) 호스트 핸들러가 있을 때만 연결한다 — 없으면 기존 동선 그대로.
            typeof h.handlePrimitiveTexturePaintPointer === "function"
              ? h.handlePrimitiveTexturePaintPointer
              : undefined
          }
          registerRef={registerPrimitiveRef}
        >
          {children}
        </BgPrimitiveMesh>
      );
    }
    const instance = customModelById.get(id);
    if (!instance) return null;
    return (
      <BgCustomModelMesh
        key={id}
        instance={instance}
        cachedRoot={R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, instance.modelId, h.engineRuntime?.plan?.backend)?.root}
        materialRendering={h.materialEditor?.rendering}
        animations={R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, instance.modelId, h.engineRuntime?.plan?.backend)?.animations ?? EMPTY_THREE_ANIMATION_CLIPS}
        selected={selectedIds.has(id)}
        capturing={isCapturing}
        lineArt={lineArtPreview}
        targetFps={deviceQuality.targetFps}
        lodBias={deviceQuality.lodBias}
        onSelect={selectSceneEntity}
        onSurfacePick={(entityId, event) => h.materialEditor?.pickSurface(entityId, event) || handleSurfaceSnapPick(entityId, event)}
        onComponentInteract={(entityId, object) => {
          const handled = Boolean(h.skpInteractions?.pick(entityId, object));
          if (handled) selectSceneEntity(entityId, false);
          return handled;
        }}
        onSurfacePreview={
          measurementActive ? handleMeasurementSurfacePreview : undefined
        }
        onPaintPointer={
          // 2단계(GLB 텍스처 페인트) 호스트 핸들러가 있을 때만 연결한다 — 없으면 기존 동선 그대로.
          typeof h.handleModelTexturePaintPointer === "function"
            ? h.handleModelTexturePaintPointer
            : undefined
        }
        registerRef={registerPrimitiveRef}
        registerAnimationTime={registerModelAnimationTime}
        registerRigBake={registerModelRigBake}
        onAnimationComplete={finishModelAnimation}
        onCloneStatus={updateModelCloneStatuses}
        missingTextureState={h.missingTextures?.overridesByInstanceId?.get?.(instance.id)}
      >
        {children}
      </BgCustomModelMesh>
    );
  };
  const sharedCharacterSceneContent = (
    <StudioBg3dSharedCharacterSceneContent
      characters={sharedCharacters}
      includeInCapture={includeSharedCharactersInCapture}
      groundingResults={sharedCharacterGroundings}
      surfaceRevision={sharedCharacterGroundSurfaceRevision}
      selectedElementId={effectiveSelectedSharedCharacterElementId}
      onSelect={(elementId: string) => {
        setSelectedSharedCharacterElementId(elementId);
        setSelectedIds(new Set());
        setActivePanelTab("layers");
      }}
      onStatus={updateSharedCharacterStatusWithCaptureFence}
      onGrounding={updateSharedCharacterGrounding}
    />
  );
  const renderedEnvironmentSettings = resolveStudioBg3dEnvironmentSettings(sceneBaseDocument.lighting);
  const hdriEnvironmentActive = isStudioBg3dHdriEnvironmentActive(renderedEnvironmentSettings);
  // 품질 프로파일 판정과 같은 기준: 모바일 프로파일이면 1k, 아니면 2k HDRI를 씁니다.
  const hdriFileTier = deviceQuality.profile === "mobile" ? "1k" : "2k";
  const renderedTransparentBackground =
    renderedBackgroundSettings.mode === "transparent"
    || (captureBackgroundSnapshot ? captureBackgroundSnapshot.transparent : transparentInsert);
  const clearViewportTransparent =
    immersiveStagePlan?.mode === "immersive-ar" || renderedTransparentBackground;
  const backplateActive = Boolean(renderedBackgroundSettings.backplate?.enabled && !clearViewportTransparent);
  const sceneContent = (
    <Fragment>
      {h.objectClipboard?.preview ? <StudioBg3dObjectClipboardPreview key={h.objectClipboard.preview.id} preview={h.objectClipboard.preview} geometryPool={primitiveGeometryPool} /> : null}
      <StudioBg3dThreeRenderSettingsController render={sceneBaseDocument.render} />
      <SkyClearColorController
        clearColor={clearViewportTransparent
          ? "#000000"
          : getSkyPreset(renderedSkyPresetId).clearColor}
        alpha={renderedTransparentBackground ? 0 : (immersiveStagePlan?.mode === "immersive-ar" ? 0 : 1)}
      />
      <StudioBg3dCaptureEnvironmentAuthority intent={createStudioBg3dCaptureEnvironmentIntent({ settings: renderedEnvironmentSettings, fileTier: hdriFileTier, skyPresetId: renderedSkyPresetId, panoramaRotationDegrees: renderedPanoramaRotation, immersiveAr: immersiveStagePlan?.mode === "immersive-ar", backplate: renderedBackgroundSettings.backplate, backplateColor: renderedBackgroundSettings.color, localLights: sceneBaseDocument.lighting.localLights, renderEffects: sceneBaseDocument.render.effects, objectScope: sceneBaseDocument.output.objectScope, sectionPlanes: sceneBaseDocument.render.sectionPlanes, ...(renderedTransparentBackground ? { transparentBackground: true } : {}) })}>
      {immersiveStagePlan?.mode !== "immersive-ar" ? (
        <Fragment>
          <StudioBg3dScenePanorama
            presetId={renderedSkyPresetId}
            rotationDegrees={renderedPanoramaRotation}
            environmentOwner={hdriEnvironmentActive ? "hdri" : "panorama"} backgroundOwner={backplateActive ? "backplate" : hdriEnvironmentActive && renderedEnvironmentSettings.useAsBackground ? "hdri" : "panorama"}
            transparentBackground={renderedTransparentBackground}
          />
          <StudioBg3dSceneFog background={renderedBackgroundSettings} />
        </Fragment>
      ) : null}
        <StudioBg3dHdriEnvironment
          settings={renderedEnvironmentSettings}
          fileTier={hdriFileTier} enabled={immersiveStagePlan?.mode !== "immersive-ar"}
          transparentBackground={renderedTransparentBackground || backplateActive}
        />
        <StudioBg3dBackplate settings={renderedBackgroundSettings.backplate} color={renderedBackgroundSettings.color} onError={setError} />
        <StudioBg3dOutputScope settings={sceneBaseDocument.output.objectScope} />
        <StudioBg3dLocalLights lights={sceneBaseDocument.lighting.localLights} shadows={deviceQuality.shadows && sceneBaseDocument.render.shadows} shadowMapSize={deviceQuality.shadowMapSize} onError={setError} />
        <StudioBg3dRenderEffects settings={sceneBaseDocument.render.effects} onError={setError} />
        <StudioBg3dSectionPlanes planes={h.sectionAuthoring.previewPlanes ?? sceneBaseDocument.render.sectionPlanes} transient={h.sectionAuthoring.ports.editor?.dragging} points={h.sectionAuthoring.points} onStatus={h.sectionAuthoring.onStatus} />
      </StudioBg3dCaptureEnvironmentAuthority>
      <ambientLight
        color={sceneBaseDocument.lighting.ambientColor}
        intensity={sceneBaseDocument.lighting.ambientIntensity}
      />
      <StudioBg3dDirectionalShadowLight
        fit={keyShadowFit}
        castShadow={
          immersiveStagePlan?.mode !== "immersive-ar"
          && deviceQuality.shadows
          && sceneBaseDocument.lighting.key.castsShadow
        }
        color={sceneBaseDocument.lighting.key.color}
        intensity={sceneBaseDocument.lighting.key.intensity}
        radius={1.5}
      />
      <StudioBg3dDirectionalShadowLight
        fit={fillShadowFit}
        castShadow={false}
        color={sceneBaseDocument.lighting.fill.color}
        intensity={sceneBaseDocument.lighting.fill.intensity}
        radius={1.25}
      />
      <BgGroundHelper visible={!immersiveSceneActive && !lineArtPreview && !isCapturing} />
      {!immersiveSceneActive && !effectiveIsQuadView && h.dollyZoom ? <StudioBg3dDollyZoomPointer dollyZoom={h.dollyZoom} objectsRef={primitiveObjectsRef} viewportRef={mainViewTrackRef} planes={sceneBaseDocument.render.sectionPlanes ?? []} /> : null}
      {!immersiveSceneActive ? <StudioBg3dSectionPointer active={Boolean(h.sectionAuthoring.ports.pick) && !effectiveIsQuadView} floor={h.sectionAuthoring.ports.pick?.mode === "three-points"} objectsRef={primitiveObjectsRef} viewportRef={mainViewTrackRef} planes={sceneBaseDocument.render.sectionPlanes ?? []} onPoint={h.sectionAuthoring.onPoint} onCancel={h.sectionAuthoring.cancelPick} /> : null}
      {h.sectionAuthoring.active && !h.sectionAuthoring.ports.pick && h.sectionAuthoring.selectedPlane && !isCapturing && !immersiveSceneActive && !effectiveIsQuadView ? (
        <StudioBg3dSectionGizmo plane={h.sectionAuthoring.selectedPlane} mode={h.sectionAuthoring.ports.editor.mode} transform={h.sectionAuthoring.transform} orbitRef={h.mainOrbitControlsRef}
          restoreOrbitAllowed={() => !h.cameraLensInteractionLocked() && !h.cameraNavigation?.state.restoring && !h.immersiveSceneActive && !h.placementActive && !h.measurementActive} />
      ) : null}
      {!immersiveSceneActive ? (
        <StudioBg3dWallCutawayController
          cutawayConfig={h.wallCutawayConfig ?? DEFAULT_BG3D_WALL_CUTAWAY_CONFIG}
          target={sceneBaseDocument.camera.target}
        />
      ) : null}
      <BgScaleGuide visible={!immersiveSceneActive && scaleGuideVisible && !isCapturing} />
      {!immersiveSceneActive ? (
        <StudioBg3dMeasurementViewport
          active={measurementActive && !effectiveIsQuadView}
          capturing={isCapturing}
          document={measurementDocument}
          draftMeasurement={measurementDraft}
          startWorld={measurementStartWorld}
          onPointPick={pickMeasurementPoint}
          onPointPreview={updateMeasurementPreview}
        />
      ) : null}
      {!immersiveSceneActive && h.inferenceService ? (
        <Fragment>
          {/* View 포털 안에서 실제 렌더 카메라로 포인터를 레이로 바꾼다. 사면 뷰는 카메라가 여럿이라 알리지 않는다. */}
          <StudioBg3dInferenceController
            service={h.inferenceService}
            active={Boolean(h.inferencePointerToolActive) && !effectiveIsQuadView}
            objectsRef={primitiveObjectsRef}
            {...(effectiveIsQuadView ? {} : { onCameraChange: h.handleInferenceCameraChange })}
          />
          <StudioBg3dInferenceOverlay service={h.inferenceService} capturing={isCapturing} />
        </Fragment>
      ) : null}
      {!immersiveSceneActive && placementSession.phase === "preview" && placementPreviewAsset ? (
        <BgPlacementPreview asset={placementPreviewAsset} preview={placementSession} />
      ) : null}
      {!immersiveSceneActive && h.selectedSmartPlacementPreview ? <StudioBg3dSmartPlacementPreview preview={h.selectedSmartPlacementPreview} /> : null}
      {staticModelBatches.map((batch: any) => (
        <BgCustomModelInstanceBatch
          key={`${batch.modelId}:${batch.key}`}
          batchKey={batch.key}
          sourceRoot={batch.sourceRoot}
          instances={batch.instances}
          onSelect={selectSceneEntity}
          onSurfacePick={handleSurfaceSnapPick}
          onSurfacePreview={
            measurementActive ? handleMeasurementSurfacePreview : undefined
          }
          onCloneStatus={updateModelCloneStatuses}
          onUnavailable={() => {
            setUnbatchableModelIds((current: Set<string>) => new Set(current).add(batch.modelId));
          }}
        />
      ))}
      {sceneHierarchy.roots.map(renderSceneEntity)}
      {!immersiveSceneActive &&
      !isCapturing &&
      !physicsInteractionLocked &&
      !surfaceSnapArmed &&
      !measurementActive &&
      !placementActive &&
              !h.sectionAuthoring.active && !h.dollyZoom?.active &&
      firstSelectedId &&
      !selectedIsLocked &&
      effectivelyVisibleLayerIds.has(firstSelectedId) &&
      primitiveObjectsRef.current.get(firstSelectedId) ? (
        <group ref={registerStudioBg3dCaptureExcludedObject}>
          {(() => {
            const gizmoAxes = R.resolveStudioBg3dGizmoAxes(snapSettings);
            const translationSnap =
              snapSettings.enabled && snapSettings.translateAxes !== "none" && snapSettings.translateStep > 0
                ? snapSettings.translateStep
                : null;
            const rotationSnap =
              snapSettings.enabled && snapSettings.rotateStepDegrees > 0
                ? (snapSettings.rotateStepDegrees * Math.PI) / 180
                : null;
            return (
              <StudioBg3dAttachedTransformControls
                object={primitiveObjectsRef.current.get(firstSelectedId)}
                mode={transformMode}
                space={transformSpace}
                showX={gizmoAxes.showX}
                showY={gizmoAxes.showY}
                showZ={gizmoAxes.showZ}
                translationSnap={translationSnap}
                rotationSnap={rotationSnap}
                onDraggingChanged={(dragging) => {
                  if (h.mainOrbitControlsRef?.current) {
                    h.mainOrbitControlsRef.current.enabled = !dragging && !immersiveSceneActive && !isCapturing && !placementActive && !measurementActive;
                  }
                  setIsTransforming(dragging);
                }}
                onMouseDown={() => {
                  if (h.mainOrbitControlsRef?.current) h.mainOrbitControlsRef.current.enabled = false;
                  setIsTransforming(true);
                  if (!h.gizmoDragBeforeHistoryRef) {
                    h.gizmoDragBeforeHistoryRef = { current: null };
                  }
                  h.gizmoDragBeforeHistoryRef.current = createStudioBg3dHistorySnapshot(
                    h.physicsRuntimeSourceRef.current,
                  );
                  if (!firstSelectedId) return;
                  const firstObj = primitiveObjectsRef.current.get(firstSelectedId);
                  if (firstObj) {
                    firstObj.updateWorldMatrix(true, false);
                    dragInitialFirstTransformRef.current = {
                      worldMatrix: firstObj.matrixWorld.clone(),
                    };
                    // 이동 모드: 끝점·중간점·중심·상자 면 스냅 세션을 연다 (Alt = 스냅 끄기).
                    if (transformMode === "translate") h.inferenceDrag?.begin(firstObj);
                  }
                  dragInitialSelectedTransformsRef.current.clear();
                  for (const id of selectedIds) {
                    const obj = primitiveObjectsRef.current.get(id);
                    if (obj) {
                      obj.updateWorldMatrix(true, false);
                      dragInitialSelectedTransformsRef.current.set(id, {
                        worldMatrix: obj.matrixWorld.clone(),
                      });
                    }
                  }
                }}
                onMouseUp={() => {
                  if (h.mainOrbitControlsRef?.current) {
                    h.mainOrbitControlsRef.current.enabled = !immersiveSceneActive && !isCapturing && !placementActive && !measurementActive;
                  }
                  setIsTransforming(false);
                  const dragEnd = h.inferenceDrag?.end();
                  // 기하 스냅으로 맞춘 위치를 눈금 증분 스냅이 다시 흩트리지 않게 한다.
                  if (snapSettings.enabled && !dragEnd?.lastSnapped) {
                    applyMultiSelectDelta(true);
                  }
                  const before = h.gizmoDragBeforeHistoryRef?.current ?? null;
                  if (h.gizmoDragBeforeHistoryRef) {
                    h.gizmoDragBeforeHistoryRef.current = null;
                  }
                  if (before) {
                    const live = h.physicsRuntimeSourceRef.current;
                    if (hasStudioBg3dEntityTransformChanged(before, live)) {
                      h.commitImmediateHistoryTransition?.(
                        live.primitives,
                        live.customModels,
                        live.document,
                        before,
                        {
                          commandId: "studio.bg3d.gizmo.transform",
                          label: "오브젝트 변형",
                          source: "canvas",
                        },
                      );
                    }
                  }
                  dragInitialFirstTransformRef.current = null;
                  dragInitialSelectedTransformsRef.current.clear();
                }}
                onBeforeDragCancel={() => {
                  h.inferenceDrag?.end();
                }}
                onDragCancel={() => {
                  setIsTransforming(false);
                  if (h.gizmoDragBeforeHistoryRef) {
                    h.gizmoDragBeforeHistoryRef.current = null;
                  }
                  dragInitialFirstTransformRef.current = null;
                  dragInitialSelectedTransformsRef.current.clear();
                }}
                onObjectChange={(event: any) => {
                  if (transformMode === "translate") h.inferenceDrag?.update(event?.target?.axis ?? null);
                  applyMultiSelectDelta(false);
                }}
              />
            );
          })()}
        </group>
      ) : !immersiveSceneActive &&
        !isCapturing &&
        !physicsInteractionLocked &&
        !surfaceSnapArmed &&
        !measurementActive &&
        !placementActive &&
                !h.sectionAuthoring.active && !h.dollyZoom?.active &&
        !firstSelectedId &&
        effectiveSelectedSharedCharacter ? (
        <StudioBg3dSharedCharacterGizmoBridge
          character={effectiveSelectedSharedCharacter}
          mode={transformMode}
          space={transformSpace}
          translationSnap={
            snapSettings.enabled && snapSettings.translateAxes !== "none" && snapSettings.translateStep > 0
              ? snapSettings.translateStep
              : null
          }
          rotationSnap={
            snapSettings.enabled && snapSettings.rotateStepDegrees > 0
              ? (snapSettings.rotateStepDegrees * Math.PI) / 180
              : null
          }
          disabled={sharedCharacterStatuses[effectiveSelectedSharedCharacter.runtimeKey] === "unavailable"}
          onDraggingChanged={(dragging) => {
            if (h.mainOrbitControlsRef?.current) {
              h.mainOrbitControlsRef.current.enabled = !dragging && !immersiveSceneActive && !isCapturing && !placementActive && !measurementActive;
            }
            setIsTransforming(dragging);
          }}
          onCommitTransform={commitSharedCharacterTransform}
        />
      ) : null}
    </Fragment>
  );
  const mainViewportSize = mainViewTrackRef.current?.getBoundingClientRect() ?? viewportBoxSize;
  const mainOrthographicHeight = sceneBaseDocument.camera.orthographicHeight;
  const mainOrthographicPlanes = mainOrthographicHeight !== undefined
    ? resolveStudioBg3dOrthographicPlanes(mainOrthographicHeight, mainViewportSize) : null;
  const applyLensShift = createStudioBg3dCameraMountUpdater(() => ({
    view: h.sceneBaseDocument.camera,
    viewport: h.mainViewTrackRef?.current?.getBoundingClientRect() ?? h.viewportBoxSize,
  }));
  const mainCameraNode = isMainOrtho ? (
    <OrthographicCamera
      makeDefault
      position={[...sceneBaseDocument.camera.position] as [number, number, number]}
      zoom={sceneBaseDocument.camera.zoom ?? 1}
      manual={mainOrthographicHeight !== undefined}
      {...(mainOrthographicPlanes ?? {})}
      near={mainCameraNearClip}
      far={mainCameraFarClip}
      onUpdate={applyLensShift}
    />
  ) : (
    <PerspectiveCamera
      makeDefault
      fov={sceneBaseDocument.camera.fovDegrees}
      position={[...sceneBaseDocument.camera.position] as [number, number, number]}
      zoom={sceneBaseDocument.camera.zoom ?? 1}
      near={mainCameraNearClip}
      far={mainCameraFarClip}
      onUpdate={applyLensShift}
    />
  );
  const immersiveCameraNode = immersiveStagePlan ? (
    <group
      key={`studio-bg3d-xr-camera-${immersiveStagePlan.mode}`}
      position={[...immersiveStagePlan.cameraRigTransform.position] as [number, number, number]}
      quaternion={[...immersiveStagePlan.cameraRigTransform.quaternion] as [number, number, number, number]}
      scale={immersiveStagePlan.cameraRigTransform.uniformScale}
    >
      <PerspectiveCamera
        makeDefault
        fov={sceneBaseDocument.camera.fovDegrees}
        position={[0, 0, 0]}
        near={immersiveStagePlan.mode === "immersive-ar" ? 0.01 : mainCameraNearClip}
        far={mainCameraFarClip}
      />
    </group>
  ) : null;
  const mainScenePresentationNode = (
    <group
      position={(immersiveStagePlan
        ? [...immersiveStagePlan.stageRootTransform.position]
        : [0, 0, 0]) as [number, number, number]}
      quaternion={(immersiveStagePlan
        ? [...immersiveStagePlan.stageRootTransform.quaternion]
        : [0, 0, 0, 1]) as [number, number, number, number]}
      scale={immersiveStagePlan?.stageRootTransform.uniformScale ?? 1}
    >
      <group
        position={(immersiveStagePlan ? [...immersiveStagePlan.contentOffset] : [0, 0, 0]) as [number, number, number]}
        userData={{ [STUDIO_BG3D_PHYSICS_PROJECTION_ROOT_USER_DATA_KEY]: true }}
      >
        {sceneContent}
        {sharedCharacterSceneContent}
      </group>
    </group>
  );
  if (!h.mainOrbitControlsRef) h.mainOrbitControlsRef = { current: null };
  const commonOrbitControls = (
    <OrbitControls
      ref={(instance: any) => {
        h.mainOrbitControlsRef.current = instance;
      }}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan
      // 표면 그리기 핸들러가 있는 동안 왼쪽 드래그는 붓질이다 — 회전만 멈추고 확대·이동(휠·오른쪽 드래그)은 그대로 둔다.
      enableRotate={typeof h.handlePrimitiveTexturePaintPointer !== "function" && typeof h.handleModelTexturePaintPointer !== "function"}
      enabled={
        !immersiveSceneActive
        && !isTransforming
        && !isCapturing && !h.cameraNavigation?.state.restoring && !h.dollyZoom?.active
        && !placementActive
        && !measurementActive
      }
              minDistance={resolveStudioBg3dMinimumOrbitDistance(mainCameraNearClip)}
      maxDistance={mainCameraMaxOrbitDistance}
    />
  );
  Object.assign(h, {
    renderSceneEntity, sharedCharacterSceneContent, sceneContent, applyLensShift,
    mainCameraNode, immersiveCameraNode, mainScenePresentationNode, commonOrbitControls,
  });
}
