"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { Studio3dAssetQualityPanel } from "../Studio3dAssetQualityPanel";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { useEffect as useReactEffect, useMemo, useState as useReactState } from "react";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { StudioBg3dSceneOutliner } from "./StudioBg3dSceneOutliner";
import { StudioBg3dImmersivePanel } from "./StudioBg3dImmersivePanel";
import { StudioBg3dLtPanel } from "./StudioBg3dLtPanel";
import { StudioBg3dMeasurementPanel } from "./StudioBg3dMeasurementPanel";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import { placeStageCatalogProp } from "./studio-stage-catalog-prop-placement";
import { createStudioBg3dPrimitiveEditHostPorts } from "./studio-bg3d-primitive-edit-host";
import { createStudioBg3dSceneGlbHostPorts } from "./studio-bg3d-scene-glb-host"; import { useStudioBg3dSceneSnapshotPorts } from "./studio-bg3d-scene-snapshot-host"; import { createStudioBg3dRenderEffectsPorts } from "./studio-bg3d-render-effects-ports";

export function StudioBg3dEditorSidebarExtras({ h }: { h: StudioBg3dEditorHostBag }) {
  const {
    Aperture, Camera, ChevronDown, CircleDashed, Copy, Globe, Hexagon, Loader2, Move, PencilLine, RotateCcw,
    Ruler, Save, ScanLine, Scissors, Trash2, SunMoon, SlidersVertical, ZoomIn, ZoomOut, Suspense,
    PRIMITIVE_DEFS, BG_SKY_PRESETS, getSkyPreset, normalizePanoramaRotationDegrees,
    StudioGeneric3dModelModePanel, LtRangeControl, LtToggleRow, PanoramaRotationNumberField, CAMERA_PRESETS,
    formatBg3dSunTime, ltTonePreviewStyle, CONTROL_BUTTON, cx, STUDIO_BG3D_LENS_MAX_FOCAL_MM,
    STUDIO_BG3D_LENS_MIN_FOCAL_MM, STUDIO_BG3D_LENS_PRESETS, studioBg3dFocalLengthToFovDegrees,
    STUDIO_BG3D_LT_BUILT_IN_PRESETS, STUDIO_BG3D_LT_PRESET_MAX_COUNT,
    STUDIO_BG3D_LT_PRESET_MAX_DESCRIPTION_LENGTH, STUDIO_BG3D_LT_PRESET_MAX_NAME_LENGTH, STUDIO_BG3D_MOOD_RIGS,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, STUDIO_BG3D_FOG_MIN_GAP, STUDIO_BG3D_FOG_PRESETS,
    STUDIO_BG3D_SECTION_AXES, STUDIO_BG3D_SECTION_AXIS_LABELS, STUDIO_BG3D_SECTION_OFFSET_LIMIT,
    STUDIO_BG3D_SHOT_BATCH_PASSES, STUDIO_BG3D_SHOT_BATCH_PASS_LABELS, STUDIO_BG3D_SUN_TIME_PRESETS,
    LT_EXPORT_HEIGHTS, LT_TONE_MODE_LABELS, LT_TONE_PATTERN_LABELS, LT_TONE_TYPE_LABELS, VIEW_EDITOR_SECTIONS,
    StudioBg3dPhysicsPanel,
    StudioBg3dSharedStagePanel, StudioBg3dViewPanel, open, sharedSceneSession, sharedStageResolution,
    sharedStageSessionScopeKey, sharedCharactersLinkedToOtherBackgroundCount, recoveryScope,
    onUseAsAiMethodReference, handleOpenPrecisionModeler, documentCanvasSize, primitives, selectedIds,
    setSelectedIds, lineArtPreview, setLineArtPreview, magicLayerEnabled, setMagicLayerEnabled, isCapturing,
    modelsPanelActivated, viewEditorSection, setViewEditorSection, physicsPhase, physicsDurationSeconds,
    setPhysicsDurationSeconds, physicsGroundEnabled, setPhysicsGroundEnabled, physicsProgress, physicsError,
    ltEditorSection, setLtEditorSection, ltUserPresetPayload, ltUserPresetNotice, ltDeleteConfirmId,
    setLtDeleteConfirmId, ltUserPresetName, setLtUserPresetName, ltUserPresetDescription,
    setLtUserPresetDescription, shotNameDraft, setShotNameDraft, shotBatchExcludedIds, setShotBatchExcludedIds,
    shotBatchPasses, setShotBatchPasses, shotBatchIncludeLayeredPsd, setShotBatchIncludeLayeredPsd,
    shotBatchIncludeContactSheet, setShotBatchIncludeContactSheet, shotBatchExportHeight,
    setShotBatchExportHeight, shotBatchProgress, shotBatchRecoverySummary, isBatchRenderingShots, sunRigConfig,
    sectionPlane, setSectionPlane, scaleGuideVisible, setScaleGuideVisible, measurementActive, customModels,
    modelLibrary, modelRenderer, isUploadingModel, modelImportProgress, modelImportAbortRef, deletingModelId,
    isRestoringScene, isSavingTemplate, applyingTemplateId, handleSaveSceneAsTemplate, sceneBaseDocument,
    canonicalRevision, savedShots, shotBatchSelectedIds, selectedShotBatchPasses, deviceSignals, skyPresetId,
    transparentInsert, viewportBoxSize, attachmentByStorageModelIdRef, physicsStartButtonRef, deviceQuality,
    hasCloneFailure, hasPendingClone, physicsInteractionLocked, insertBlocked, magicLayerSelectedPrimitive,
    magicLayerUnavailableReason, shotBatchBlockedReason, zoomCameraBy, applyCameraPreset,
    addCustomModelToScene, handlePanelTabChange, saveCurrentLtAsUserPreset, updateManagedLtUserPreset,
    renameManagedLtUserPreset, deleteManagedLtUserPreset, applyLtPreset, updateLtLineSettings,
    updateLtToneSettings, updateLtExportHeight, updateLtExportAspectRatio, updateBackgroundSettings,
    updateLightingSettings, finishLtDocumentGesture, updateRenderExposure, applyMoodRig, applySunRigConfig,
    finishCameraLensGesture, previewCameraLens, updateCameraLens, applyTwoPointPerspective, captureCurrentShot,
    applySavedShot, duplicateActiveShot, moveSavedShot, removeSavedShot, exportSavedShotsAsZip,
    updateBackgroundTransparency, handleUseAsAiMethodReference, selectedCustomModel,
    selectedGenericModelManifest, selectedGenericModelProxies, effectiveGenericModelProxyId,
    changeSelectedGenericModelClassification, changeGenericModelControlMode, selectGenericModelProxy,
    measurementDisabledReason, handleMeasurementLengthLockChange, physicsSelectionUnavailableReason,
    ltLineSettings, ltToneSettings, appliedLtPreset, appliedLtPresetId, appliedMoodRig, managedLtUserPreset,
    ltExportAspectRatio, ltCaptureSizePreview, ltCaptureAspectPresets, ltCaptureAspectPresetId, hideOnTab,
    handleStartPhysicsPreview, runBabylonDiagnostic, immersiveSceneActive, isMainOrtho, currentFocalLengthMm,
    sunLightState, selectedSky, panoramaRotation, fogNear, fogFar, fogSliderMax, webXrDisabledReason,
    startStudioBg3dWebXr, endStudioBg3dWebXr, commitSharedCharacterTransform, effectiveSelectedSharedCharacter,
    effectiveSelectedSharedCharacterElementId, includeSharedCharactersInCapture, selectSharedStageMutation,
    setSelectedSharedCharacterElementId, setSharedStageMaterializationKind, setSharedStageMutationKind,
    sharedCharacterCaptureElementIds, sharedCharacterGroundings, sharedCharacterStatuses, sharedCharacters,
    sharedStageMaterializationKind, sharedStageMutationKind, targetHasLinkedCharacters,
    targetHasSavedSharedScene, handleUploadModelFiles, handleDeleteModelFromLibrary, twoPointPerspectiveActive,
    ltUserPresetLibraryStatus, physicsGravityPreset, setPhysicsGravityPreset, LazyStudioBg3dAssetLibraryPanel,
    babylonDiagnosticState, engineRuntime, genericModelClassifications,
    genericModelControlMode, measurementDocument, measurementDraft, measurementInference,
    measurementLockedLengthMeters, modelLibraryStatus, setMeasurementDocument, webXrController,
    webXrSessionState, webXrSupport,
  } = readStudioBg3dEditorBindings(R, h);
  const sceneSnapshotPorts = useStudioBg3dSceneSnapshotPorts(h as unknown as import("./studio-bg3d-scene-snapshot-host").StudioBg3dSceneSnapshotHostBag);
  /* eslint-disable react-hooks/preserve-manual-memoization -- This extracted editor intentionally reads
   * the per-render mutable host bag. The memo dependency list is the explicit invalidation contract. */
  const professionalReadinessInput = useMemo(() => {
    const viewportWidth = viewportBoxSize?.width ?? documentCanvasSize?.width ?? 0;
    const viewportHeight = viewportBoxSize?.height ?? documentCanvasSize?.height ?? 0;
    const viewportAspectRatio = viewportWidth > 0 && viewportHeight > 0
      ? viewportWidth / viewportHeight
      : sceneBaseDocument.output.exportAspectRatio;
    const groundingReceipts = new Map(sharedCharacters.flatMap((character) => {
      const grounding = sharedCharacterGroundings[character.runtimeKey]
        ?? sharedCharacterGroundings[character.modelRuntimeKey];
      return grounding?.ok ? [[character.elementId, grounding.receipt] as const] : [];
    }));
    const runtimeFailure = engineRuntime.deviceLostMessage
      ? {
          kind: "webgpu-device-lost" as const,
          attempt: 1,
          recoverable: false,
        }
      : engineRuntime.plan.status === "failed"
        ? {
            kind: engineRuntime.plan.backend === "webgpu"
              ? "webgpu-initialization" as const
              : "webgl-context-lost" as const,
            attempt: 1,
            recoverable: false,
          }
        : undefined;
    return {
      authorityId: `bg3d:${sharedStageSessionScopeKey ?? "editor-session"}`,
      primitives,
      customModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: sceneBaseDocument,
      sharedSceneSession,
      viewportAspectRatio,
      revision: canonicalRevision,
      enginePlan: engineRuntime.plan,
      webGpuProbe: engineRuntime.probe,
      deviceSignals,
      maxTextureDimension2d: deviceSignals.deviceMemoryGb && deviceSignals.deviceMemoryGb >= 8
        ? 8192
        : 4096,
      float16Shaders: engineRuntime.probe.supported,
      groundingReceipts,
      babylonSpecialistAvailable: babylonDiagnosticState.status === "success",
      runtimeFailure,
    };
  }, [
    attachmentByStorageModelIdRef,
    babylonDiagnosticState.status,
    canonicalRevision,
    customModels,
    deviceSignals,
    documentCanvasSize?.height,
    documentCanvasSize?.width,
    engineRuntime.deviceLostMessage,
    engineRuntime.plan,
    engineRuntime.probe,
    primitives,
    sceneBaseDocument,
    sharedCharacterGroundings,
    sharedCharacters,
    sharedSceneSession,
    sharedStageSessionScopeKey,
    viewportBoxSize?.height,
    viewportBoxSize?.width,
  ]);
  /* eslint-enable react-hooks/preserve-manual-memoization */
  const [professionalRuntimeReadiness, setProfessionalRuntimeReadiness] = useReactState<
    import("./studio-bg3d-professional-runtime-readiness").StudioBg3dProfessionalRuntimeReadiness
  >();
  useReactEffect(() => {
    if (!open || viewEditorSection !== "prosuite") {
      setProfessionalRuntimeReadiness(undefined);
      return undefined;
    }
    let cancelled = false;
    setProfessionalRuntimeReadiness(undefined);
    void import("./studio-bg3d-professional-runtime-readiness").then((module) => {
      if (cancelled) return;
      const capabilities = module.deriveStudioBg3dProfessionalDeviceCapabilities({
        enginePlan: professionalReadinessInput.enginePlan,
        webGpuProbe: professionalReadinessInput.webGpuProbe,
        deviceSignals: professionalReadinessInput.deviceSignals,
        maxTextureDimension2d: professionalReadinessInput.maxTextureDimension2d,
        float16Shaders: professionalReadinessInput.float16Shaders,
      });
      const {
        enginePlan: _enginePlan,
        webGpuProbe: _webGpuProbe,
        deviceSignals: _deviceSignals,
        maxTextureDimension2d: _maxTextureDimension2d,
        float16Shaders: _float16Shaders,
        ...readinessInput
      } = professionalReadinessInput;
      const next = module.resolveStudioBg3dProfessionalRuntimeReadiness({
        ...readinessInput,
        capabilities,
      });
      if (!cancelled) setProfessionalRuntimeReadiness(next);
    }).catch(() => {
      if (!cancelled) setProfessionalRuntimeReadiness(undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [open, professionalReadinessInput, viewEditorSection]);
  return (
    <>
              <Studio3dAssetQualityPanel
                active={open} ownerCanvas={modelRenderer?.domElement ?? null}
                disabled={isCapturing || isRestoringScene || isUploadingModel || isSavingTemplate || Boolean(applyingTemplateId) || physicsInteractionLocked || hasPendingClone || hasCloneFailure}
                emptyScene={primitives.length === 0 && customModels.length === 0}
                deviceLostMessage={engineRuntime.deviceLostMessage ?? (engineRuntime.plan.status !== "available" ? engineRuntime.plan.notice : null)}
                onBeforeEnable={handleSaveSceneAsTemplate}
              />
              <section hidden={hideOnTab("layers")}>
                {sharedStageResolution ? (
                  <Suspense fallback={(
                    <StudioPanelLoading labelKey="studio.canvas.panelLoading.sharedSceneState" labelFallback="공유 3D 장면 상태를 불러오는 중이에요…" />
                  )}>
                    <StudioBg3dSharedStagePanel
                      resolution={sharedStageResolution}
                      characters={sharedCharacters}
                      statuses={sharedCharacterStatuses}
                      selectedElementId={effectiveSelectedSharedCharacterElementId}
                      selectedGrounding={effectiveSelectedSharedCharacter
                        ? sharedCharacterGroundings[effectiveSelectedSharedCharacter.runtimeKey]
                        : undefined}
                      captureElementCount={sharedCharacterCaptureElementIds.length}
                      charactersLinkedToOtherBackgroundCount={
                        sharedCharactersLinkedToOtherBackgroundCount
                      }
                      targetHasLinkedCharacters={targetHasLinkedCharacters}
                      targetHasSavedSharedScene={targetHasSavedSharedScene}
                      includeCharactersInCapture={includeSharedCharactersInCapture}
                      mutationKind={sharedStageMutationKind}
                      materializationKind={sharedStageMaterializationKind}
                      captureDisabled={isCapturing || isRestoringScene}
                      placementDisabled={
                        isCapturing || isRestoringScene || physicsInteractionLocked
                      }
                      onSelectMutation={selectSharedStageMutation}
                      onSetMutation={setSharedStageMutationKind}
                      onSetMaterialization={setSharedStageMaterializationKind}
                      onSelectCharacter={(elementId: string) => {
                        setSelectedSharedCharacterElementId(elementId);
                        setSelectedIds(new Set());
                      }}
                      onCommitCharacterTransform={commitSharedCharacterTransform}
                    />
                  </Suspense>
                ) : null}
                <div className={cx(
                  includeSharedCharactersInCapture && sharedCharacters.length > 0 && "mt-4",
                  "xl:hidden",
                )}>
                  <StudioBg3dSceneOutliner controller={h.outlinerController} variant="panel" />
                </div>
                <p className="hidden rounded-lg border border-line bg-raised/60 px-3 py-2.5 text-xs leading-relaxed text-fg-3 xl:block">
                  장면 계층은 왼쪽 패널에서 관리할 수 있어요. 선택한 객체의 상세 설정은 이 패널에서 이어서 편집하세요.
                </p>
              </section>
              <div inert={immersiveSceneActive || undefined}>
              <StudioBg3dViewPanel
                artworkCamera={{
                  scope: JSON.stringify([open, sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey, h.cutCopy?.source.bundleId, h.cutCopy?.frameId, h.modalAssetSessionRef?.current?.epoch]),
                  locked: Boolean(!open || h.frozenCut || h.cameraFrameLocked || h.placementActive || h.isTransforming),
                }}
                hidden={hideOnTab("view")}
                babylonDiagnosticState={babylonDiagnosticState}
                onRunBabylonDiagnostic={(backend: "webgl2" | "webgpu") => void runBabylonDiagnostic(backend)}
                enginePlan={engineRuntime.plan}
                enginePreference={engineRuntime.preference}
                engineInAppBrowser={engineRuntime.inApp}
                engineProbing={engineRuntime.phase === "probing"}
                engineDeviceLostMessage={engineRuntime.deviceLostMessage}
                engineDiagnostics={engineRuntime.diagnostics}
                engineFrameTimeStore={h.frameTimeStore}
                professionalReadiness={professionalRuntimeReadiness}
                inplaceTools={h.inplaceTools}
                onEnginePreferenceChange={engineRuntime.setPreference}
                onSetCaptureAspectRatio={updateLtExportAspectRatio} onEditShotAspect={h.editShotAspect} shotThumbnails={h.shotThumbnails} onSetSixPassLt={h.updateSixPassLt} sixPassLtUnavailableReason={h.sixPassLtUnavailableReason}
                onOpenPrecisionModeler={handleOpenPrecisionModeler} onSyncCameraTo2dPerspective={h.onSyncCameraTo2dPerspective}
                {...createStudioBg3dWorkbenchHostPorts(h)}
                {...createStudioBg3dPrimitiveEditHostPorts(h)} {...createStudioBg3dSceneGlbHostPorts(h)} sceneSnapshotPorts={sceneSnapshotPorts} renderEffects={createStudioBg3dRenderEffectsPorts(h)} sectionPorts={h.sectionAuthoring.ports} dollyZoom={h.dollyZoom} outputPreview={h.outputPreview}
                aiReferenceBusy={isCapturing} aiReferenceDisabled={insertBlocked || (primitives.length === 0 && customModels.length === 0)}
                {...(onUseAsAiMethodReference
                  ? { onUseCurrentFrameAsAiReference: () => void handleUseAsAiMethodReference() }
                  : {})}
                context={{
                  VIEW_EDITOR_SECTIONS: VIEW_EDITOR_SECTIONS as unknown as import("./StudioBg3dViewPanelContent").StudioBg3dViewPanelProps["context"]["VIEW_EDITOR_SECTIONS"],
                  viewEditorSection,
                  setViewEditorSection,
                  StudioBg3dPhysicsPanel,
                  physicsStartButtonRef,
                  selectedIds,
                  physicsDurationSeconds,
                  physicsGravityPreset,
                  physicsGroundEnabled,
                  physicsPhase,
                  physicsProgress,
                  physicsSelectionUnavailableReason,
                  physicsError,
                  setPhysicsDurationSeconds,
                  setPhysicsGravityPreset,
                  setPhysicsGroundEnabled,
                  handleStartPhysicsPreview,
                  Camera,
                  sceneBaseDocument,
                  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS,
                  shotNameDraft,
                  isCapturing,
                  isRestoringScene,
                  physicsInteractionLocked,
                  setShotNameDraft,
                  captureCurrentShot,
                  duplicateActiveShot,
                  Copy,
                  shotBatchSelectedIds,
                  savedShots,
                  setShotBatchExcludedIds,
                  shotBatchExportHeight,
                  setShotBatchExportHeight,
                  LT_EXPORT_HEIGHTS,
                  selectedShotBatchPasses,
                  STUDIO_BG3D_SHOT_BATCH_PASSES,
                  shotBatchPasses,
                  setShotBatchPasses,
                  STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
                  shotBatchIncludeLayeredPsd,
                  setShotBatchIncludeLayeredPsd,
                  shotBatchIncludeContactSheet,
                  setShotBatchIncludeContactSheet,
                  recoveryScope,
                  shotBatchBlockedReason,
                  exportSavedShotsAsZip,
                  isBatchRenderingShots,
                  Loader2,
                  Save,
                  shotBatchRecoverySummary,
                  shotBatchProgress,
                  shotBatchExcludedIds,
                  applySavedShot,
                  moveSavedShot,
                  removeSavedShot,
                  Trash2,
                  CAMERA_PRESETS,
                  applyCameraPreset,
                  zoomCameraBy,
                  ZoomIn,
                  ZoomOut,
                  Aperture,
                  isMainOrtho,
                  LtRangeControl,
                  STUDIO_BG3D_LENS_MIN_FOCAL_MM,
                  STUDIO_BG3D_LENS_MAX_FOCAL_MM,
                  currentFocalLengthMm,
                  updateCameraLens,
                  previewCameraLens,
                  finishCameraLensGesture,
                  studioBg3dFocalLengthToFovDegrees,
                  STUDIO_BG3D_LENS_PRESETS,
                  LtToggleRow,
                  twoPointPerspectiveActive,
                  applyTwoPointPerspective,
                  RotateCcw,
                  lineArtPreview,
                  setLineArtPreview,
                  transparentInsert,
                  updateBackgroundTransparency,
                  SunMoon,
                  STUDIO_BG3D_MOOD_RIGS,
                  appliedMoodRig,
                  applyMoodRig,
                  updateLightingSettings,
                  finishLtDocumentGesture,
                  updateRenderExposure,
                  sunLightState,
                  STUDIO_BG3D_SUN_TIME_PRESETS,
                  sunRigConfig,
                  applySunRigConfig, activeWebtoonAtmosphereId: h.activeWebtoonAtmosphereId, applyWebtoonAtmospherePreset: h.applyWebtoonAtmospherePreset,
                  formatBg3dSunTime,
                  Globe,
                  BG_SKY_PRESETS,
                  skyPresetId,
                  updateBackgroundSettings,
                  selectedSky,
                  panoramaRotation,
                  normalizePanoramaRotationDegrees,
                  PanoramaRotationNumberField,
                  CircleDashed,
                  STUDIO_BG3D_FOG_PRESETS,
                  getSkyPreset,
                  fogNear,
                  fogSliderMax,
                  STUDIO_BG3D_FOG_MIN_GAP,
                  fogFar,
                  Scissors,
                  sectionPlane,
                  setSectionPlane,
                  STUDIO_BG3D_SECTION_AXES,
                  STUDIO_BG3D_SECTION_AXIS_LABELS,
                  STUDIO_BG3D_SECTION_OFFSET_LIMIT,
                  scaleGuideVisible,
                  setScaleGuideVisible,
                  Ruler,
                }}
              />
              <section
                hidden={hideOnTab("view")}
                className="border-t border-line pt-4"
              >
                <StudioBg3dMeasurementPanel
                  document={measurementDocument}
                  draftMeasurement={measurementDraft}
                  inference={measurementInference}
                  lockedLengthMeters={measurementLockedLengthMeters}
                  disabled={Boolean(measurementDisabledReason) && !measurementActive}
                  onDocumentChange={setMeasurementDocument}
                  onLengthLockChange={handleMeasurementLengthLockChange}
                />
              </section>
              </div>
              <section
                hidden={hideOnTab("view")}
                className="border-t border-line pt-4"
              >
                <StudioBg3dImmersivePanel
                  support={webXrSupport}
                  sessionState={webXrSessionState}
                  onStart={startStudioBg3dWebXr}
                  onEnd={endStudioBg3dWebXr}
                  supportPending={webXrController === null && webXrSupport === null}
                  disabledReason={webXrDisabledReason}
                  savedShotCount={savedShots.length}
                />
              </section>

              <StudioBg3dLtPanel
                hidden={hideOnTab("lt")}
                context={{
                  ScanLine,
                  SlidersVertical,
                  magicLayerEnabled,
                  setMagicLayerEnabled,
                  magicLayerUnavailableReason,
                  magicLayerSelectionName: magicLayerSelectedPrimitive?.name
                    ?? (magicLayerSelectedPrimitive
                      ? PRIMITIVE_DEFS[magicLayerSelectedPrimitive.kind as R.BgPrimitiveKind].label
                      : null),
                  magicLayerBusy: isCapturing,
                  appliedLtPresetId,
                  applyLtPreset,
                  STUDIO_BG3D_LT_BUILT_IN_PRESETS,
                  ltUserPresetPayload,
                  appliedLtPreset,
                  Save,
                  STUDIO_BG3D_LT_PRESET_MAX_COUNT,
                  ltUserPresetLibraryStatus,
                  ChevronDown,
                  managedLtUserPreset,
                  STUDIO_BG3D_LT_PRESET_MAX_NAME_LENGTH,
                  ltUserPresetName,
                  setLtUserPresetName,
                  setLtDeleteConfirmId,
                  STUDIO_BG3D_LT_PRESET_MAX_DESCRIPTION_LENGTH,
                  ltUserPresetDescription,
                  setLtUserPresetDescription,
                  updateManagedLtUserPreset,
                  renameManagedLtUserPreset,
                  PencilLine,
                  ltDeleteConfirmId,
                  deleteManagedLtUserPreset,
                  Trash2,
                  saveCurrentLtAsUserPreset,
                  ltUserPresetNotice,
                  ltCaptureSizePreview,
                  sceneBaseDocument,
                  updateLtExportHeight,
                  LT_EXPORT_HEIGHTS,
                  ltExportAspectRatio,
                  ltCaptureAspectPresetId,
                  ltCaptureAspectPresets,
                  updateLtExportAspectRatio,
                  ltLineSettings, ltStylePreview: h.ltStylePreview ?? undefined,
                  LT_TONE_MODE_LABELS,
                  ltToneSettings,
                  LT_TONE_TYPE_LABELS,
                  lineArtPreview,
                  setLineArtPreview,
                  ltTonePreviewStyle,
                  ltEditorSection,
                  setLtEditorSection,
                  LtToggleRow,
                  updateLtLineSettings,
                  LtRangeControl,
                  updateLtToneSettings,
                  LT_TONE_PATTERN_LABELS,
                }}
              />

              <section hidden={hideOnTab("models")}>
                <div className="mb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                        <Hexagon size={15} className="text-accent" aria-hidden />
                        범용 3D 모델
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-fg-3">
                        GLB·glTF·OBJ/MTL 모델을 가져와 전체 변환, 리그 포즈, 애니메이션과 재질 상태를 확인해요.
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md border border-line bg-card px-2 py-1 text-xs font-bold text-fg-3">
                      VRM 별도
                    </span>
                  </div>
                  <p className="mt-2 border-l-2 border-accent/55 pl-2.5 text-xs leading-relaxed text-fg-3">
                    VRM 아바타의 humanoid, 표정, 이용 조건과 섞지 않고, 일반 모델의 실제 본, 스킨, 모프 구조만 사용해요.
                  </p>
                </div>

                {selectedGenericModelManifest ? (
                  <div className="mb-5 space-y-2">
                    <StudioGeneric3dModelModePanel
                      manifest={selectedGenericModelManifest}
                      proxies={selectedGenericModelProxies}
                      controlMode={genericModelControlMode}
                      selectedProxyId={effectiveGenericModelProxyId}
                      onClassificationChange={changeSelectedGenericModelClassification}
                      onControlModeChange={changeGenericModelControlMode}
                      onProxySelect={selectGenericModelProxy}
                    />
                    <button
                      type="button"
                      className={cx(
                        CONTROL_BUTTON,
                        "w-full border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                      )}
                      onClick={() => handlePanelTabChange("shapes")}
                    >
                      <Move size={14} aria-hidden />
                      선택 모델 세부 변환·리그 편집 열기
                    </button>
                  </div>
                ) : selectedCustomModel ? (
                  <div
                    role="status"
                    className="mb-5 flex items-center gap-2 rounded-xl border border-line bg-card/55 px-3 py-3 text-xs text-fg-2"
                  >
                    <Loader2 size={14} className="shrink-0 animate-spin motion-reduce:animate-none text-accent" aria-hidden />
                    선택 모델의 검증된 구조를 준비하는 중이에요.
                  </div>
                ) : (
                  <div className="mb-5 rounded-xl border border-dashed border-line bg-card/35 px-3 py-4 text-center">
                    <p className="text-xs font-bold text-fg-2">
                      {customModels.length > 0
                        ? "장면이나 레이어 탭에서 범용 3D 모델 하나를 선택하세요."
                        : "아래 라이브러리에서 범용 3D 파일을 가져오세요."}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-fg-3">
                      모델을 선택하면 리그, 스킨, 애니메이션, 모프, 기기 예산과 라이선스 상태를 한곳에서 확인할 수 있어요.
                    </p>
                  </div>
                )}

                {modelsPanelActivated ? (LazyStudioBg3dAssetLibraryPanel ? (
                  <Suspense
                    fallback={(
                      <StudioPanelLoading labelKey="studio.canvas.panelLoading.assetLibrary3d" labelFallback="3D 소재 라이브러리를 불러오는 중이에요." />
                    )}
                  >
                    <LazyStudioBg3dAssetLibraryPanel
                      entries={modelLibrary}
                      classificationByModelId={genericModelClassifications}
                      libraryStatus={modelLibraryStatus}
                      deletingModelId={deletingModelId}
                      isUploading={isUploadingModel}
                      importProgress={modelImportProgress}
                      isRestoringScene={isRestoringScene}
                      deviceProfileLabel={deviceQuality.profile === "mobile" ? "모바일" : "데스크톱"}
                      onPlaceCatalogProp={(importFiles, file, entry, signal) => placeStageCatalogProp(h, importFiles, file, entry, signal)}
                      onFileChange={handleUploadModelFiles} onImportFiles={h.importMarketplaceModelFiles} localBlendScopeKey={sharedStageSessionScopeKey}
                      onCancelImport={() => modelImportAbortRef.current?.abort()}
                      locationChange={h.locationChange}
                      onAdd={addCustomModelToScene} onPlaceWithRecipe={h.placeCustomModelWithRecipe}
                      onDelete={handleDeleteModelFromLibrary} onApplyWebtoonQuickLook={(look: import("./studio-bg3d-webtoon-asset-normalizer").WebtoonNprQuickLookPreset) => {
                        h.setLineArtPreview?.(true);
                        h.updateLtStyle({ line: look.linePatch, tone: look.tonePatch }, look.atmospherePresetId);
                      }}
                    />
                  </Suspense>
                ) : null) : null}
              </section>
    </>
  );
}
