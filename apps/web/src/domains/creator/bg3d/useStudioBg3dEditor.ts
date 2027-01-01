"use no memo";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";
import { captureStudioBg3dOpeningCamera } from "./studio-bg3d-opening-camera";
import { blockStageHeldArtwork, conflictsWithHeldArtwork, isStageHeldArtwork, stageHeldArtworkNotice } from "./studio-stage-held-artwork-edit";
import { captureStageTemplateSwitch } from "./studio-bg3d-template-switch-plan";
import { trackAssistantStageImport } from "./studio-bg3d-assistant-host";
import { canDressIncomingStageCast, readUneditedStudioStageView, type StudioStageImportCameraContext, type StudioStageImportSession } from "./studio-bg3d-stage-import";
import { useStudioBg3dOutputScope } from "./useStudioBg3dOutputScope";
import { useStudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";
import { canUseStudioBg3dClipboardPointerTools } from "./studio-bg3d-object-clipboard-availability";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { studioBg3dSixPassUnavailableReason } from "./studio-bg3d-six-pass-availability";
import { useStudioBg3dInplaceTools } from "./useStudioBg3dInplaceTools";
import { useStudioBg3dModelMaterialLease } from "./useStudioBg3dModelMaterialLease";
import { useStudioBg3dInferenceHost } from "./useStudioBg3dInferenceHost";
import { useStudioBg3dGlbTexturePaintHost } from "./useStudioBg3dGlbTexturePaintHost";
import { useStudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";
import { useStudioBg3dSectionAuthoring } from "./useStudioBg3dSectionAuthoring";
import { useStudioBg3dSkpInteractions } from "./useStudioBg3dSkpInteractions";
import type { StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { useStudioBg3dModelFacingEditor } from "./useStudioBg3dModelFacingEditor";
import { useStudioBg3dMissingTextureHost } from "./studio-bg3d-missing-texture-host";
import { useStudioBg3dResourceRecoveryHost } from "./studio-bg3d-resource-recovery-host";
import { useStudioBg3dRecoveryQuality } from "./useStudioBg3dRecoveryQuality";
import { useStudioBg3dCameraFrameLock } from "./useStudioBg3dCameraFrameLock";
import { useStudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";
import { useStudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";
import { useStudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";
import { useStudioStageFramingPreviews } from "./useStudioStageFramingPreviews";
import { readStageFramingTrack } from "./studio-stage-framing-viewport";
import { isStudioBg3dAnimationAdvancing, stageCaptureDisplayHold } from "./studio-bg3d-render-policy";
import { useStudioBg3dOutputPreview } from "./useStudioBg3dOutputPreview";
import { useStudioBg3dSmartPlacement } from "./useStudioBg3dSmartPlacement";
import { useStudioBg3dPrimitivePaintHost } from "./useStudioBg3dPrimitivePaintHost";
import { isStudioBg3dPhysicsTransientPhase } from "./studio-bg3d-physics-ui";
import { useStudioBg3dEditorState } from "./useStudioBg3dEditorState";
import { bindStudioBg3dEditorViewModel } from "./studio-bg3d-editor-view-model";
import { bindStudioBg3dEditorSelectionViewModel } from "./studio-bg3d-editor-selection-view-model";
import { bindStudioBg3dEditorLayoutViewModel } from "./studio-bg3d-editor-layout-view-model";
import { attachStudioBg3dEditorHosts } from "./studio-bg3d-editor-attach-hosts";
import { bindStudioBg3dEditorSceneGraph } from "./StudioBg3dEditorSceneGraph";
import { useStudioBg3dCatalogModelSeed } from "./useStudioBg3dCatalogModelSeed";
import { captureStageCatalogPropCamera } from "./studio-stage-catalog-prop-placement";
import { useStudioBg3dPendingCanvasDrop } from "./useStudioBg3dPendingCanvasDrop";
import { useStudioBg3dEditorEffects } from "./useStudioBg3dEditorEffects";
import { useStudioBg3dEditorRestoreEffects } from "./useStudioBg3dEditorRestoreEffects";
import { useStudioBg3dOpeningCamera } from "./useStudioBg3dOpeningCamera";
import { useStudioBg3dViewportHostObservers } from "./useStudioBg3dViewportHost";
import { createStudioBg3dSceneOutlinerController } from "./studio-bg3d-scene-outliner-controller";
import {
  applyStudioBg3dOutlinerSelectionEffect,
  planStudioBg3dOutlinerMutation,
} from "./studio-bg3d-outliner-mutation";
import { createStudioBg3dOrganizationController } from "./studio-bg3d-organization-controller";
import {
  createStudioBg3dComponentId,
  planStudioBg3dOrganizationMutation,
} from "./studio-bg3d-organization-mutation";
import { buildStudioBg3dOrganizationView } from "./studio-bg3d-scene-organization";
import { collectStudioBg3dSkpSources } from "./studio-bg3d-skp-sidecar";
import { resolveStudioBg3dOpening, type StudioBg3dOpening } from "./studio-bg3d-opening";
import { scheduleStudioScene3dIdlePrewarm } from "../scene-3d/studio-scene3d-idle-prewarm";

import type { StudioBg3dOutlinerMutationAction } from "./studio-bg3d-outliner-mutation";

export function useStudioBg3dEditor(props: StudioBackground3DProps) {
  const {
    createStudioBg3dHistorySnapshot,
    createStudioBg3dModelImportActions,
    duplicateBgCustomModelInstance,
    duplicatePrimitive,
  } = R;
  const openingRef = R.useRef<StudioBg3dOpening | null>(null);
  const opening = resolveStudioBg3dOpening(props, openingRef.current);
  openingRef.current = opening;
  const currentDraftOpenKey = opening.openKey;
  const { unappliedDraftEligible, restoredDraft, effectiveProps } = opening.resolution;
  const effectiveEditorProps = props.open && restoredDraft
    ? { ...props, initialScene: opening.openingScene,
      ...(restoredDraft.cast ? { sharedSceneSession: effectiveProps.sharedSceneSession } : {}) }
    : props;
  const h = useStudioBg3dEditorState(effectiveEditorProps, opening);
  const resourceRecoveryHost = Object.assign(h, {
    recoveryQuality: useStudioBg3dRecoveryQuality(currentDraftOpenKey),
    ...useStudioBg3dCameraFrameLock(currentDraftOpenKey),
  });
  h.unappliedDraftOwnerKey = props.unappliedDraftOwnerKey;
  h.floorPropDraftId = props.floorPropDraftId;
  h.unappliedDraftEligible = unappliedDraftEligible;
  h.openedUnappliedDraft = restoredDraft;
  h.draftSourceSession = props.sharedSceneSession;
  const appliedDraftPreviewKeyRef = R.useRef<string | null>(null);
  R.useEffect(() => {
    if (!props.open) {
      appliedDraftPreviewKeyRef.current = null;
      return;
    }
    if (appliedDraftPreviewKeyRef.current === currentDraftOpenKey) return;
    appliedDraftPreviewKeyRef.current = currentDraftOpenKey;
    if (restoredDraft?.lineArtPreview) {
      h.setLineArtPreview(true);
    }
  }, [currentDraftOpenKey, h, props.open, restoredDraft]);
  h.sixPassLtUnavailableReason = studioBg3dSixPassUnavailableReason(props.sixPassLtUnavailableReason, Boolean(h.captureRef.current?.adapter?.sixPassProfile));
  h.sixPassLtInsertUnavailableReason = h.sceneBaseDocument.output.sixPassLt ? h.sixPassLtUnavailableReason : null;
  bindStudioBg3dEditorViewModel(h);
  const materialBackend = h.engineRuntime?.plan?.backend === "webgpu" ? "webgpu" : "webgl";
  h.materialBackend = materialBackend;
  h.isMaterialBackendCurrent = useStudioBg3dModelMaterialLease({ renderer: h.modelRenderer, rendererRef: h.modelRendererRef, materialBackend });
  bindStudioBg3dEditorSelectionViewModel(h);
  bindStudioBg3dEditorLayoutViewModel(h);
  attachStudioBg3dEditorHosts(h);
  const smartPlacement = useStudioBg3dSmartPlacement({
    open: Boolean(h.open), sessionKey: currentDraftOpenKey ?? "closed", selectedIds: h.selectedIds,
    selectionBlocked: () => Boolean(isStageHeldArtwork(h, h.selectedIds) || h.dollyZoom?.isActive() || h.objectClipboard?.isBusy() || h.captureInFlightRef.current || h.sceneRestoreAbortRef.current
      || h.modelImportAbortRef.current || h.destructiveMutationGuardRef.current.blocksClose || h.glbTexturePaint?.paintActive
      || h.primitiveTexturePaint?.paintActive || (h.materialEditor && h.materialEditor.mode !== "none")),
    blockedReason: h.isQuadView || h.immersiveSceneActive ? "스마트 배치는 단일 일반 뷰에서 사용할 수 있어요."
      : h.captureRef.current.adapter?.engineId !== "three" ? "실제 Three 뷰포트가 준비되면 스마트 배치할 수 있어요."
      : h.isCapturing || h.captureInFlightRef.current || h.isBatchRenderingShots || h.isRestoringScene || h.isUploadingModel || h.physicsInteractionLocked || h.isTransforming
        || h.applyingTemplateId !== null || h.deletingModelId !== null ? "현재 장면 작업이 끝난 뒤 배치해 주세요." : null,
    sessionRef: h.placementSessionRef, sourceRef: h.physicsRuntimeSourceRef, viewportRef: h.viewportHostRef, scopeRef: h.modalDialogRef,
    objectsRef: h.primitiveObjectsRef, canonicalRevision: h.canonicalRevision, readDocument: () => h.readCurrentCanonicalSceneForShot(),
    publishSession: h.publishPlacementSession,
    beforeBegin: () => { h.cancelSurfaceSnap(); if (h.measurementActiveRef.current) h.cancelMeasurement("스마트 배치로 전환했어요."); h.sectionAuthoring?.cancel(); },
    commit(before, after) {
      if (conflictsWithHeldArtwork(h, before, after)) { h.setError(stageHeldArtworkNotice()); return; }
      h.commitImmediateHistoryTransition(after.primitives, after.customModels, after.document, R.createStudioBg3dHistorySnapshot(before),
        { commandId: "studio.bg3d.smart-placement", label: "선택 객체 스마트 배치", source: "canvas" });
      h.replaceCanonicalDocumentState(after); h.setRefTick((revision: number) => revision + 1);
    },
    setError: h.setError,
  });
  h.smartPlacement = smartPlacement.controller; h.selectedSmartPlacementPreview = smartPlacement.preview;
  h.beginSelectedSmartPlacement = smartPlacement.beginSelection;
  h.smartPlacementDisabledReason = isStageHeldArtwork(h, h.selectedIds) ? stageHeldArtworkNotice() : smartPlacement.disabledReason;
  h.smartPlacementViewportLabel = smartPlacement.viewportLabel;
  h.placementPointerHandlers = { onMove: h.moveCustomModelPlacement, onCommit: h.commitCustomModelPlacement,
    onCancel: () => h.cancelCustomModelPlacement("3D 배치를 취소했어요."), onRotate: h.rotateCustomModelPlacement, onScale: h.scaleCustomModelPlacement,
    readPlacement: () => h.placementSessionRef.current.phase === "preview" ? h.placementSessionRef.current.placement : null,
    excludedNodeIds: smartPlacement.controller.excludedNodeIds };
  const stageDownloadRef = R.useRef<{
    controller: AbortController;
    readCamera: ReturnType<typeof captureStudioBg3dOpeningCamera>;
  } | null>(null);
  const stageCamera: StudioStageImportCameraContext = {
    canFrameEmptyStage: () => Boolean(stageDownloadRef.current?.readCamera?.(h)),
    readHistoryCamera: () => h.historyCommandTimelineRef.current?.readState().document.camera,
    readOpeningCamera: () => h.readOpeningCamera?.(),
    viewportApiRef: h.viewportApiRef,
    pendingInitialCameraRef: h.pendingInitialCameraRef,
    canDressIncomingCast: scene => canDressIncomingStageCast(h, scene),
    isFresh: () => h.operation === "insert" && !h.initialScene && !h.initialDataUrl && !h.cameraFrameLocked
      && !h.canUndo && !h.canRedo && canFrameIncomingCast(h),
  };
  // 일반 가져오기가 시작되기 전의 다운로드도 원고 교체·닫기·새 요청과 함께 취소한다.
  // 다운로드 도중에도 교체 직전에 보이는 복제본과 현재 조작 상태를 다시 확인한다.
  const recastHost = R.useRef(h);
  R.useLayoutEffect(() => { recastHost.current = h; });
  const stageForEdit = () => {
    const live = recastHost.current;
    return live.open && !live.isRestoringScene && !live.sceneRecoveryError && !live.frozenCut && !live.physicsInteractionLocked
      && !live.isTransforming && !live.immersiveSceneActive && !live.placementActive
      && live.placementSessionRef.current.phase !== "preview" && !live.isCapturing && !live.isBatchRenderingShots
      && !live.applyingTemplateId && !live.deletingModelId && !live.dollyZoom?.isActive() ? live : null;
  };
  h.captureStageTemplateSwitch = (id, models) => captureStageTemplateSwitch(stageForEdit, id, models);
  h.canRecastStageFamily = (ids: readonly string[]) => {
    const live = stageForEdit();
    return !!live && ids.every(id => !isStageHeldArtwork(live, id) && !live.failedCloneIds?.has(id) && live.readyCloneIds?.has(id) !== false
        && live.effectivelyVisibleLayerIds?.has(id) !== false);
  };
  R.useLayoutEffect(() => () => {
    stageDownloadRef.current?.controller.abort();
    stageDownloadRef.current = null;
  }, [currentDraftOpenKey, props.cutDocumentKey, props.cutWorkId, effectiveEditorProps.initialScene, props.initialDataUrl]);
  h.trackStageImport = insert => trackAssistantStageImport(stageDownloadRef, insert);
  h.beginStageImport = (): StudioStageImportSession | null => {
    const session = h.modalAssetSessionRef.current;
    if (!session || !h.open || h.isRestoringScene || !h.isModalAssetSessionCurrent(session)) return null;
    stageDownloadRef.current?.controller.abort();
    const controller = new AbortController();
    stageDownloadRef.current = { controller, readCamera: captureStudioBg3dOpeningCamera(h) };
    return {
      signal: controller.signal,
      isCurrent: () => !controller.signal.aborted && h.open && !h.isRestoringScene
        && h.modalAssetSessionRef.current === session && h.isModalAssetSessionCurrent(session),
      allowInitialCamera: Boolean(readUneditedStudioStageView(stageCamera, h.physicsRuntimeSourceRef.current)),
      allowInitialBackdrop: canDressIncomingStageCast(h, h.physicsRuntimeSourceRef.current),
    };
  };
  const actions = createStudioBg3dModelImportActions({
    stageCamera,
    primitiveObjectsRef: h.primitiveObjectsRef,
    isPropLayoutBlocked: () => h.cameraLensInteractionLocked() || h.cameraNavigation?.state.restoring === true,
    historyRef: h.historyRef,
    historyCommandTimelineRef: h.historyCommandTimelineRef,
    canRecastStageFamily: h.canRecastStageFamily,
    attachmentByStorageModelIdRef: h.attachmentByStorageModelIdRef,
    canAdmitSceneNodes: h.canAdmitSceneNodes,
    cancelCustomModelPlacement: h.cancelCustomModelPlacement,
    captureInFlightRef: h.captureInFlightRef,
    commitSceneEntityRemoval: h.commitSceneEntityRemoval,
    commitImmediateHistoryTransition: h.commitImmediateHistoryTransition,
    destructiveMutationGuardRef: h.destructiveMutationGuardRef,
    deviceQuality: h.deviceQuality,
    genericModelClassifications: h.genericModelClassifications,
    invalidateModelThumbnailCaptures: h.invalidateModelThumbnailCaptures,
    isModalAssetSessionCurrent: h.isModalAssetSessionCurrent,
    isRestoringScene: h.isRestoringScene,
    modalAssetSessionRef: h.modalAssetSessionRef,
    modelImportAbortRef: h.modelImportAbortRef,
    modelLoadPendingRef: h.modelLoadPendingRef,
    modelRenderer: h.modelRenderer,
    materialBackend,
    isMaterialBackendCurrent: h.isMaterialBackendCurrent,
    isSceneEditBlocked: () => Boolean(h.dollyZoom?.isActive()),
    modelRootCacheRef: h.modelRootCacheRef,
    physicsRuntimeSourceRef: h.physicsRuntimeSourceRef,
    replaceCanonicalDocumentState: h.replaceCanonicalDocumentState,
    placementSessionRef: h.placementSessionRef,
    sceneBaseDocument: h.sceneBaseDocument,
    sceneRestoreAbortRef: h.sceneRestoreAbortRef,
    setCustomModels: h.setCustomModels,
    setDeletingModelId: h.setDeletingModelId,
    setError: h.setError,
    setGenericModelClassifications: h.setGenericModelClassifications,
    setGenericModelSourceFormats: h.setGenericModelSourceFormats,
    setIsUploadingModel: h.setIsUploadingModel,
    setModelImportProgress: h.setModelImportProgress,
    setModelLibrary: h.setModelLibrary,
    setModelLibraryStatus: h.setModelLibraryStatus,
    setRefTick: h.setRefTick,
    setSelectedIds: h.setSelectedIds,
    setSurfaceSnapStatus: h.setSurfaceSnapStatus,
    startModelThumbnailCaptureBatch: h.startModelThumbnailCaptureBatch,
    storageModelIdByAttachmentIdRef: h.storageModelIdByAttachmentIdRef,
  });
  h.handleDeleteModelFromLibrary = actions.handleDeleteModelFromLibrary;
  h.handleUploadModelFiles = actions.handleUploadModelFiles;
  h.importMarketplaceModelFiles = actions.importModelFiles;
  const [frameHint, setFrameHint] = R.useState<import("./studio-stage-cast-placement").StageCastFrameHint | null>(null);
  const showingHint = Boolean(h.open && frameHint && h.selectedIds.size === 1 && h.selectedIds.has(frameHint.actorId));
  h.stageCastFrameHint = showingHint ? frameHint : null;
  h.setStageCastFrameHint = setFrameHint;
  R.useEffect(() => {
    if (frameHint && !showingHint) setFrameHint(null);
  }, [frameHint, showingHint]);
  h.marketplaceModelId = props.marketplaceModelId;
  h.inplaceTools = useStudioBg3dInplaceTools({
    live: h.physicsRuntimeSourceRef, selectedIds: h.selectedIds, session: h.modalAssetSessionRef.current,
    ready: h.open && !h.isRestoringScene && !h.physicsInteractionLocked && !h.isCapturing && !h.isBatchRenderingShots,
    renderer: h.modelRenderer, materialBackend, quality: h.deviceQuality, cache: h.modelRootCacheRef.current,
    attachments: h.attachmentByStorageModelIdRef.current, storageIds: h.storageModelIdByAttachmentIdRef.current,
    isSessionCurrent: h.isModalAssetSessionCurrent,
    isMaterialBackendCurrent: h.isMaterialBackendCurrent,
    isBlocked: () => Boolean(h.dollyZoom?.isActive()) || h.captureInFlightRef.current || h.sceneRestoreAbortRef.current !== null || h.modelImportAbortRef.current !== null || h.destructiveMutationGuardRef.current.blocksClose || isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current) || h.placementSessionRef.current.phase === "preview",
    replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
    genericModelSourceFormats: h.genericModelSourceFormats,
    genericModelClassifications: h.genericModelClassifications,
    setGenericModelSourceFormats: h.setGenericModelSourceFormats,
    setGenericModelClassifications: h.setGenericModelClassifications,
    async refreshLibrary(assertCurrent) {
      const entries = await R.listBg3dModelLibraryEntries(); assertCurrent();
      h.setModelLibrary(entries); h.setModelLibraryStatus("ready");
    },
    notify: () => h.setRefTick((value: number) => value + 1),
  });
  // SketchUp식 추론: 줄자 세션·장면 색인·기즈모 이동 스냅을 서비스 하나로 묶는다.
  const inference = useStudioBg3dInferenceHost(h as unknown as Parameters<typeof useStudioBg3dInferenceHost>[0]);
  h.inferenceService = inference.service;
  h.inferenceDrag = inference.drag;
  h.inferencePointerToolActive = inference.pointerToolActive;
  h.handleInferenceCameraChange = inference.onCameraChange;
  h.pickInferencePoint = inference.pickPoint;
  h.inferPlacementTarget = inference.inferPlacementTarget;
  // GLB 텍스처 페인트(D4) 호스트 — 핸들러는 그리기 모드+paintable일 때만 함수로 실린다.
  // SceneGraph가 이 값을 읽기 전에 할당해야 렌더 시점에 계약이 성립한다.
  const glbTexturePaint = useStudioBg3dGlbTexturePaintHost({
    instance: h.selectedCustomModel ?? null,
    setCustomModels: h.setCustomModels,
    isBlocked: () => Boolean(h.dollyZoom?.isActive() || h.sceneRestoreAbortRef.current || h.modelImportAbortRef.current) || h.cameraLensInteractionLocked() || h.destructiveMutationGuardRef.current.blocksClose || h.placementSessionRef.current.phase === "preview",
    cachedRoot: h.selectedCustomModel
      ? (R.readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, h.selectedCustomModel.modelId, materialBackend)?.root ?? null)
      : null,
  });
  h.glbTexturePaint = glbTexturePaint;
  h.handleModelTexturePaintPointer = glbTexturePaint.handleModelTexturePaintPointer;
  const materialSession = h.modalAssetSessionRef.current;
  const materialEditorContext: StudioBg3dMaterialEditorContext = {
    live: h.physicsRuntimeSourceRef, cache: h.modelRootCacheRef.current,
    attachments: h.attachmentByStorageModelIdRef.current, materialBackend,
    selectedIds: h.selectedIds, cacheRevision: h.refTick ?? 0, sessionKey: String(materialSession?.epoch ?? ""),
    ready: h.open && h.activePanelTab === "models" && !h.isRestoringScene && !h.isUploadingModel && !h.physicsInteractionLocked
      && !h.isCapturing && !h.isBatchRenderingShots && !h.measurementActive && !h.inferencePointerToolActive && !glbTexturePaint.paintActive,
    isCurrent: () => Boolean(materialSession && h.isModalAssetSessionCurrent(materialSession) && h.isMaterialBackendCurrent()),
    isBlocked: () => Boolean(h.dollyZoom?.isActive()) || h.captureInFlightRef.current || h.sceneRestoreAbortRef.current !== null || h.modelImportAbortRef.current !== null
      || h.destructiveMutationGuardRef.current.blocksClose || isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current) || h.placementSessionRef.current.phase === "preview",
    replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
    markPending: (ids) => h.updateModelCloneStatuses(ids, "pending"),
    selectEntity: (id) => { h.setSelectedIds(new Set([id])); h.setSelectedSharedCharacterElementId(null); },
  };
  h.materialEditor = useStudioBg3dMaterialEditor(materialEditorContext, {
    renderer: h.modelRenderer, quality: h.deviceQuality, cache: h.modelRootCacheRef.current,
    attachments: h.attachmentByStorageModelIdRef.current, storageIds: h.storageModelIdByAttachmentIdRef.current,
    notify: () => h.setRefTick((value: number) => value + 1),
    async refreshLibrary(assertCurrent) {
      const entries = await R.listBg3dModelLibraryEntries(); assertCurrent();
      h.setModelLibrary(entries); h.setModelLibraryStatus("ready");
    },
  });
  h.modelFacingEditor = useStudioBg3dModelFacingEditor(materialEditorContext);
  const skpInteractionBusy = !h.open || !h.modelRenderer || h.isRestoringScene || h.isUploadingModel || h.physicsInteractionLocked
    || h.isCapturing || h.isBatchRenderingShots || h.measurementActive || h.inferencePointerToolActive || glbTexturePaint.paintActive || h.materialEditor.mode !== "none";
  h.skpInteractions = useStudioBg3dSkpInteractions({
    live: h.physicsRuntimeSourceRef, attachments: h.attachmentByStorageModelIdRef, session: h.modalAssetSessionRef,
    models: h.customModels, selectedIds: h.selectedIds, busy: skpInteractionBusy,
    isAvailable: () => !h.dollyZoom?.isActive() && !skpInteractionBusy && Boolean(materialSession && h.isModalAssetSessionCurrent(materialSession) && h.isMaterialBackendCurrent())
      && !h.captureInFlightRef.current && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current
      && !h.destructiveMutationGuardRef.current.blocksClose && !isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current)
      && h.placementSessionRef.current.phase !== "preview",
    modelRoot: (model) => {
      const entry = R.readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, model.modelId, materialBackend);
      const attachment = h.attachmentByStorageModelIdRef.current.get(model.modelId);
      return entry && attachment && entry.record.contentHash === attachment.hash && entry.record.byteSize === attachment.byteSize ? entry.root : null;
    },
    replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
  });
  h.outputScope = useStudioBg3dOutputScope({
    live: h.physicsRuntimeSourceRef, attachments: h.attachmentByStorageModelIdRef, session: h.modalAssetSessionRef,
    selectedIds: h.selectedIds,
    isAvailable: () => h.open && !h.cameraLensInteractionLocked() && !h.captureInFlightRef.current
      && Boolean(materialSession && h.isModalAssetSessionCurrent(materialSession))
      && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current && !h.destructiveMutationGuardRef.current.blocksClose
      && !isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current) && h.placementSessionRef.current.phase !== "preview",
    replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
  });
  // 도형 표면 그리기(1단계) 호스트 — GLB 호스트와 같은 계약(핸들러는 그리기 모드이고 그릴 수 있을 때만 함수로 실린다).
  const primitiveTexturePaint = useStudioBg3dPrimitivePaintHost({
    primitive: h.selectedPrimitive ?? null,
    setPrimitives: h.setPrimitives,
    busy: h.isCapturing || h.isRestoringScene || h.physicsInteractionLocked || h.isBatchRenderingShots,
    isBlocked: () => Boolean(h.dollyZoom?.isActive() || h.sceneRestoreAbortRef.current || h.modelImportAbortRef.current) || h.cameraLensInteractionLocked() || h.destructiveMutationGuardRef.current.blocksClose || h.placementSessionRef.current.phase === "preview",
  });
  h.primitiveTexturePaint = primitiveTexturePaint;
  h.handlePrimitiveTexturePaintPointer = primitiveTexturePaint.handlePrimitiveTexturePaintPointer;
  h.missingTextures = useStudioBg3dMissingTextureHost({
    modalAssetSessionRef: h.modalAssetSessionRef,
    isModalAssetSessionCurrent: h.isModalAssetSessionCurrent,
    customModels: h.customModels,
    selectedIds: h.selectedIds,
    stableEntityLabels: new Map(
      (h.layerListItems ?? []).map((item: { id: string; label: string }) => [item.id, item.label]),
    ),
    modelRootCacheRef: h.modelRootCacheRef,
    materialBackend,
    isBlocked: () => Boolean(h.dollyZoom?.isActive() || h.sceneRestoreAbortRef.current || h.modelImportAbortRef.current) || h.cameraLensInteractionLocked() || h.destructiveMutationGuardRef.current.blocksClose || h.placementSessionRef.current.phase === "preview",
    busy:
      h.isCapturing ||
      h.isRestoringScene ||
      h.isUploadingModel ||
      h.physicsInteractionLocked ||
      h.isBatchRenderingShots,
    ensureModelRootCached: h.ensureModelRootCached,
    setSelectedIds: h.setSelectedIds,
    setSelectedSharedCharacterElementId: h.setSelectedSharedCharacterElementId,
    setRefTick: h.setRefTick,
  });
  h.resourceRecovery = useStudioBg3dResourceRecoveryHost(resourceRecoveryHost);
  h.sectionAuthoring = useStudioBg3dSectionAuthoring(h);
  h.objectClipboard = useStudioBg3dObjectClipboard({
    planRemoval: h.planStudioBg3dSceneEntityRemoval,
    open: Boolean(h.open), session: h.modalAssetSessionRef, live: h.physicsRuntimeSourceRef, selectedIds: h.selectedIds,
    attachments: h.attachmentByStorageModelIdRef, storageIds: h.storageModelIdByAttachmentIdRef,
    cache: h.modelRootCacheRef.current, pending: h.modelLoadPendingRef.current, renderer: h.modelRenderer, materialBackend,
    quality: h.deviceQuality, viewport: h.viewportHostRef, scope: h.modalDialogRef, smartPlacement: h.smartPlacement,
    isAvailable: (ownedPlacementId) => h.open && !isStageHeldArtwork(h, h.selectedIds) && !h.isTransforming && !h.physicsInteractionLocked && !h.isRestoringScene && !h.isUploadingModel && !h.isCapturing && !h.isBatchRenderingShots
      && !h.captureInFlightRef.current && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current
      && !h.destructiveMutationGuardRef.current.blocksClose && !isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current)
      && canUseStudioBg3dClipboardPointerTools({
        measurementActive: h.measurementActive, inferencePointerToolActive: h.inferencePointerToolActive,
        placementSessionRef: h.placementSessionRef,
      }, ownedPlacementId) && !h.immersiveSceneActive && !h.effectiveIsQuadView
      && Boolean(h.modelRenderer) && !h.sectionAuthoring?.active && !h.dollyZoom?.isActive()
      && !glbTexturePaint.paintActive && !primitiveTexturePaint.paintActive && h.materialEditor.mode === "none",
    isSessionCurrent: h.isModalAssetSessionCurrent, replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
    select: (ids) => { h.setSelectedIds(new Set(ids)); h.setSelectedSharedCharacterElementId(null); },
    notify: () => h.setRefTick((revision: number) => revision + 1),
  });
  const resumeCatalogPlacementRef = R.useRef<(() => void) | null>(null);
  h.dollyZoom = useStudioBg3dDollyZoom({
    open: Boolean(h.open), sessionKey: currentDraftOpenKey ?? "closed", revision: h.canonicalRevision, document: h.sceneBaseDocument,
    blocked: Boolean(h.cameraFrameLocked || h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked || h.isTransforming
      || h.placementActive || h.measurementActive || h.sectionAuthoring.active || h.objectClipboard.busy || h.objectClipboard.preview || h.missingTextures.busy
      || h.effectiveIsQuadView || h.immersiveSceneActive || h.isUploadingModel || glbTexturePaint.paintActive || primitiveTexturePaint.paintActive || h.materialEditor.mode !== "none"),
    sourceRef: h.physicsRuntimeSourceRef, sessionRef: h.modalAssetSessionRef, viewportRef: h.viewportApiRef, captureRef: h.captureRef,
    pendingCameraRef: h.pendingInitialCameraRef, onViewportReady: (api) => {
      if (api !== h.viewportApiRef.current) h.cameraNavigation?.controller.endPan(true);
      h.handleViewportReady(api);
      if (api) resumeCatalogPlacementRef.current?.();
    },
    isAvailable: () => !h.captureInFlightRef.current && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current
      && !h.destructiveMutationGuardRef.current.blocksClose && !h.cameraNavigation?.state.restoring && !h.missingTextures.isWorking()
      && !isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current) && h.isMaterialBackendCurrent(),
    prepare: () => { h.finishCameraLensGesture(); h.finishLtDocumentGesture(); },
    readCanonical: h.readCurrentCanonicalSceneForShot, commit: h.commitCameraLensView,
  });
  h.cameraNavigation = useStudioBg3dCameraNavigation({
    frameLocked: h.cameraFrameLocked,
    open: Boolean(h.open), sessionKey: currentDraftOpenKey ?? "closed", quadView: Boolean(h.effectiveIsQuadView), immersive: Boolean(h.immersiveSceneActive),
    isBlocked: () => Boolean(h.dollyZoom?.isActive() || h.sceneRestoreAbortRef.current || h.modelImportAbortRef.current
      || h.cameraLensGestureBeforeViewRef.current || h.destructiveMutationGuardRef.current.blocksClose
      || h.placementSessionRef.current.phase === "preview" || isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current)),
    busy: h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked || h.isTransforming || h.placementActive || h.measurementActive || h.sectionAuthoring.busy || h.objectClipboard.busy || Boolean(h.objectClipboard.preview) || h.dollyZoom.active,
    viewportRef: h.viewportApiRef, captureRef: h.captureRef, captureInFlightRef: h.captureInFlightRef, pendingCameraRef: h.pendingInitialCameraRef,
    scopeRef: h.modalDialogRef, viewportHostRef: h.viewportHostRef, document: h.sceneBaseDocument, setDocument: h.setSceneBaseDocument,
    sourceRef: h.physicsRuntimeSourceRef, revision: h.canonicalRevision, sessionRef: h.modalAssetSessionRef,
    commitPan: h.commitCameraLensView, finishLens: h.finishCameraLensGesture, setError: h.setError,
  });
  const thumbnailInput = {
    open: Boolean(h.open), sessionKey: currentDraftOpenKey ?? "closed", quadView: Boolean(h.effectiveIsQuadView), immersive: Boolean(h.immersiveSceneActive),
    busy: h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked || h.isTransforming || h.placementActive || h.measurementActive || h.isUploadingModel || h.sectionAuthoring.busy || h.objectClipboard.busy || Boolean(h.objectClipboard.preview) || h.dollyZoom.active,
    document: h.sceneBaseDocument, revision: h.canonicalRevision, sceneRef: h.physicsRuntimeSourceRef,
    viewportRef: h.viewportApiRef, captureRef: h.captureRef, sessionRef: h.modalAssetSessionRef,
    captureInFlightRef: h.captureInFlightRef, pendingCameraRef: h.pendingInitialCameraRef,
    lineArtPreview: h.lineArtPreview, captureBackground: h.captureBackgroundSnapshot, deviceSignals: h.deviceSignals, recoveryCeiling: Boolean(h.recoveryQuality?.active),
    isSessionCurrent: h.isModalAssetSessionCurrent, readCanonical: h.readCurrentCanonicalSceneForShot,
    replaceScene: h.replaceCanonicalDocumentState, acquireGpuLease: h.acquireModelThumbnailGpuLease,
    acquireCharacterAuthority: h.acquireSharedCharacterCaptureAuthority, verifyCharacterAuthority: h.verifySharedCharacterCaptureAuthority,
    setCapturing: h.setIsCapturing, setLineArtPreview: h.setLineArtPreview, setCaptureBackground: h.setCaptureBackgroundSnapshot,
  };
  h.shotThumbnails = useStudioBg3dShotThumbnails(thumbnailInput);
  h.framingPreviews = useStudioStageFramingPreviews({
    ...thumbnailInput,
    photos: {
      ...thumbnailInput,
      readTrack: () => readStageFramingTrack(h.mainViewTrackRef.current),
      ready: () => !h.insertBlocked && !h.isRestoringScene && !h.lineArtPreview && !h.isTransforming && !h.placementActive
        && !h.isUploadingModel && !h.cameraLensGestureBeforeViewRef.current && !h.ltGradeDocumentGestureRef?.current
        && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current && !h.destructiveMutationGuardRef.current.blocksClose
        && !h.cameraNavigation?.state.restoring && h.placementSessionRef.current.phase !== "preview" && !h.missingTextures.isWorking()
        && !h.sectionAuthoring.active && !glbTexturePaint.paintActive && !primitiveTexturePaint.paintActive
        && h.materialEditor.mode === "none" && h.isMaterialBackendCurrent(),
    },
  });
  // 현재 세션의 사진 촬영 소유권이 정해진 뒤 화면 렌더 주기를 결정한다.
  const displayHold = stageCaptureDisplayHold(h);
  h.bg3dFrameLoop = h.immersiveSceneActive ? "always" : R.resolveStudioBg3dFrameLoop({
    modelAnimationPlaying: h.customModels.some(model => isStudioBg3dAnimationAdvancing(model.animation)),
    physicsPlaying: h.physicsPhase === "running",
    transforming: h.isTransforming,
    capturing: h.isCapturing,
    insertingSingleView: !h.isQuadView && Boolean(h.ltInsertAbortRef?.current),
    batchRendering: h.isBatchRenderingShots,
    offscreenFraming: h.isBatchRenderingShots && displayHold !== null,
    framingPhoto: displayHold !== null && displayHold === h.framingPreviews.activePhotoSignal(),
  });
  h.outputPreview = useStudioBg3dOutputPreview({
    sceneReady: !h.insertBlocked,
    destinationAspectRatio: h.cutCopy?.previewAspectRatio,
    isBundledActor: id => h.sharedCharacters.some(actor => actor.elementId === id && actor.scene.model.source === "bundled"),
    recoveryCeiling: h.recoveryQuality?.active === true,
    open: Boolean(h.open), sessionKey: currentDraftOpenKey ?? "closed", quadView: Boolean(h.effectiveIsQuadView), immersive: Boolean(h.immersiveSceneActive),
    busy: h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked || h.isTransforming || h.placementActive
      || h.measurementActive || h.isUploadingModel || h.sectionAuthoring.active || h.objectClipboard.busy || Boolean(h.objectClipboard.preview)
      || h.dollyZoom.active || glbTexturePaint.paintActive || primitiveTexturePaint.paintActive || h.materialEditor.mode !== "none" || h.missingTextures.busy,
    document: h.sceneBaseDocument, revision: h.canonicalRevision, sceneRef: h.physicsRuntimeSourceRef,
    viewportRef: h.viewportApiRef, captureRef: h.captureRef, sessionRef: h.modalAssetSessionRef, captureInFlightRef: h.captureInFlightRef,
    lineArtPreview: h.lineArtPreview, captureBackground: h.captureBackgroundSnapshot, deviceSignals: h.deviceSignals,
    isSessionCurrent: h.isModalAssetSessionCurrent, readCanonical: h.readCurrentCanonicalSceneForShot, acquireGpuLease: h.acquireModelThumbnailGpuLease,
    acquireCharacterAuthority: h.acquireSharedCharacterCaptureAuthority, verifyCharacterAuthority: h.verifySharedCharacterCaptureAuthority,
    setCapturing: h.setIsCapturing, setLineArtPreview: h.setLineArtPreview, setCaptureBackground: h.setCaptureBackgroundSnapshot,
    isAvailable: () => !h.cameraLensInteractionLocked() && !h.cameraLensGestureBeforeViewRef.current && !h.ltGradeDocumentGestureRef?.current
      && !h.sceneRestoreAbortRef.current && !h.modelImportAbortRef.current && !h.destructiveMutationGuardRef.current.blocksClose
      && !h.cameraNavigation?.state.restoring && h.placementSessionRef.current.phase !== "preview" && !h.missingTextures.isWorking()
      && h.isMaterialBackendCurrent(),
  });
  // 주연 로딩 실패 재시도는 편집기나 원고 세션을 닫지 않고 공유 모델만 다시 마운트한다.
  const [castLeadGeneration, setCastLeadGeneration] = R.useState(0);
  h.castLeadGeneration = castLeadGeneration;
  h.retryCastLead = (runtimeKey: string) => {
    h.updateSharedCharacterStatus(runtimeKey, "loading");
    setCastLeadGeneration(revision => revision + 1);
  };
  bindStudioBg3dEditorSceneGraph(h);

  const outlinerMutationDependencies = {
    duplicatePrimitive,
    duplicateModel: duplicateBgCustomModelInstance,
    reparent: R.calculateStudioBg3dThreeReparentTransform,
    planRemoval: h.planStudioBg3dSceneEntityRemoval,
  };

  // 계획을 기존 실행 취소·다시 실행 경로로 커밋한다. 아웃라이너 명령과 태그·컴포넌트·장면 정보 명령이 같은 꼬리를 쓴다.
  const commitOutlinerPlan = (
    live: StudioBg3dCanonicalDocumentSnapshot,
    plan: Extract<ReturnType<typeof planStudioBg3dOutlinerMutation>, { ok: true }>,
  ) => {
    const before = createStudioBg3dHistorySnapshot(live);
    h.commitImmediateHistoryTransition(
      plan.snapshot.primitives,
      plan.snapshot.customModels,
      plan.snapshot.document,
      before,
      {
        commandId: plan.command.id,
        label: plan.command.label,
        source: plan.command.source,
      },
    );
    h.replaceCanonicalDocumentState({
      primitives: plan.snapshot.primitives,
      customModels: plan.snapshot.customModels,
      document: plan.snapshot.document,
    });
    h.setSelectedIds((current: Set<string>) =>
      applyStudioBg3dOutlinerSelectionEffect(current, plan.selection));
    h.setError(null);
  };

  const applyOutlinerMutation = (action: StudioBg3dOutlinerMutationAction) => {
    if (action.type !== "rename" && blockStageHeldArtwork(h, action.item.id)) return;
    const live = h.physicsRuntimeSourceRef.current;
    const plan = planStudioBg3dOutlinerMutation({
      snapshot: live,
      action,
      dependencies: outlinerMutationDependencies,
    });
    if (!plan.ok) {
      if (plan.reason === "remove-failed") {
        h.setError("부모를 삭제해도 자식의 월드 변환을 보존할 수 없어 삭제를 취소했어요.");
      }
      return;
    }
    commitOutlinerPlan(live, plan);
  };

  // 태그·컴포넌트·장면 정보: 캡처·복원·물리 중에는 시작하지 않고(`busy`), 그 밖에는 계획이 정한 결과를 화면에 돌려준다.
  const organizationBusy = () =>
    h.isCapturing || h.isBatchRenderingShots || h.isRestoringScene || h.physicsInteractionLocked;
  const applyOrganizationMutation: Parameters<typeof createStudioBg3dOrganizationController>[0]["apply"] = (action) => {
    if (organizationBusy()) return { ok: false, reason: "busy" };
    const live = h.physicsRuntimeSourceRef.current;
    const plan = planStudioBg3dOrganizationMutation({
      snapshot: live,
      action,
      dependencies: { createComponentId: createStudioBg3dComponentId },
    });
    if (!plan.ok) return { ok: false, reason: plan.reason };
    if (conflictsWithHeldArtwork(h, live, plan.snapshot)) {
      h.setError(stageHeldArtworkNotice());
      return { ok: false, reason: "busy" };
    }
    commitOutlinerPlan(live, plan);
    return { ok: true };
  };

  h.outlinerController = createStudioBg3dSceneOutlinerController({
    query: h.layerQuery,
    items: h.layerListItems,
    filteredItems: h.filteredLayerItems,
    hierarchy: h.sceneHierarchy,
    selectedIds: h.selectedIds,
    primitiveColors: new Map(h.primitives.map((primitive) => [primitive.id, primitive.color])),
    onQueryChange: h.setLayerQuery,
    onSelect: (id: string, mode: "replace" | "toggle") => {
      h.setSelectedSharedCharacterElementId?.(null);
      h.setSelectedIds((current: Set<string>) => {
        if (mode === "replace") return new Set([id]);
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    onRename: (item) => {
      let name: string | null;
      try {
        name = window.prompt("새 이름을 입력하세요", item.label);
      } catch {
        return;
      }
      if (name === null) return;
      applyOutlinerMutation({ type: "rename", item, name: name.trim() || item.label });
    },
    onToggleVisibility: (item) =>
      applyOutlinerMutation({ type: "toggle-visibility", item }),
    onToggleLock: (item) =>
      applyOutlinerMutation({ type: "toggle-lock", item }),
    onDuplicate: (item) => {
      if (!h.canAdmitSceneNodes(1)) return;
      applyOutlinerMutation({ type: "duplicate", item });
    },
    onRemove: (item) => applyOutlinerMutation({ type: "remove", item }),
    organization: createStudioBg3dOrganizationController({
      view: buildStudioBg3dOrganizationView({
        entities: [...h.primitives, ...h.customModels],
        document: h.sceneBaseDocument,
      }),
      skpSourceByEntityId: collectStudioBg3dSkpSources({
        customModels: h.customModels,
        attachmentByStorageModelId: h.attachmentByStorageModelIdRef.current,
      }),
      apply: applyOrganizationMutation,
      selectEntities: (ids: readonly string[]) => {
        h.setSelectedSharedCharacterElementId?.(null);
        h.setSelectedIds(new Set(ids));
      },
    }),
  });
  h.onSyncCameraTo2dPerspective = props.onSyncCameraTo2dPerspective;
  const onOpenPrecisionModeler = props.onOpenPrecisionModeler;
  h.handleOpenPrecisionModeler = onOpenPrecisionModeler
    ? () => {
        const scene = h.readCurrentCanonicalScene?.("precision-modeler");
        if (!scene) return;
        try {
          onOpenPrecisionModeler(scene);
        } catch (error) {
          console.error(error);
          h.setError("정밀 3D 모델링으로 안전하게 전환하지 못했어요. 현재 3D 장면은 그대로 유지돼요.");
        }
      }
    : undefined;
  useStudioBg3dEditorEffects(h);
  useStudioBg3dEditorRestoreEffects(h);
  useStudioBg3dOpeningCamera(h, props.marketplaceModelId ? null : currentDraftOpenKey, stageDownloadRef);
  useStudioBg3dCatalogModelSeed({
    stage: h,
    resumeCatalogPlacementRef,
    capturePropCamera: () => captureStageCatalogPropCamera(h),
    sourceId: props.seedModelSourceId,
    ready: Boolean(h.open && h.modelRenderer && !h.isRestoringScene),
    sessionKey: props.sharedStageSessionScopeKey,
    importModelFiles: actions.importModelFiles,
    placeBundledEnvironment: h.placeCustomModelWithRecipe,
    consume: props.onSeedObjectInsertConsumed,
    setError: h.setError,
  });
  useStudioBg3dPendingCanvasDrop({
    open: Boolean(h.open),
    ready: Boolean(h.open && h.modelRenderer && !h.isRestoringScene),
    importModelFiles: actions.importModelFiles,
    setError: h.setError,
  });
  // 정밀 편집 전환처럼 뷰포트 호스트가 다시 마운트돼도 박스 크기·기기 신호가 지금 호스트를 따라가게 한다.
  useStudioBg3dViewportHostObservers({
    open: h.open,
    viewportHostRef: h.viewportHostRef,
    setViewportBoxSize: h.setViewportBoxSize,
    setDeviceSignals: h.setDeviceSignals,
  });
  R.useEffect(() => scheduleStudioScene3dIdlePrewarm({ prewarmGpuPool: true }), []);
  return h;
}
