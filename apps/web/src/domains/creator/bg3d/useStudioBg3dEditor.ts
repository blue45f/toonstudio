/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { studioBg3dSixPassUnavailableReason } from "./studio-bg3d-six-pass-availability";
import { useStudioBg3dInplaceTools } from "./useStudioBg3dInplaceTools";
import { useStudioBg3dModelMaterialLease } from "./useStudioBg3dModelMaterialLease";
import { useStudioBg3dInferenceHost } from "./useStudioBg3dInferenceHost";
import { useStudioBg3dGlbTexturePaintHost } from "./useStudioBg3dGlbTexturePaintHost";
import { useStudioBg3dMissingTextureHost } from "./studio-bg3d-missing-texture-host";
import { useStudioBg3dResourceRecoveryHost } from "./studio-bg3d-resource-recovery-host";
import { useStudioBg3dPrimitivePaintHost } from "./useStudioBg3dPrimitivePaintHost";
import { isStudioBg3dPhysicsTransientPhase } from "./studio-bg3d-physics-ui";
import { useStudioBg3dEditorState } from "./useStudioBg3dEditorState";
import { bindStudioBg3dEditorViewModel } from "./studio-bg3d-editor-view-model";
import { bindStudioBg3dEditorSelectionViewModel } from "./studio-bg3d-editor-selection-view-model";
import { bindStudioBg3dEditorLayoutViewModel } from "./studio-bg3d-editor-layout-view-model";
import { attachStudioBg3dEditorHosts } from "./studio-bg3d-editor-attach-hosts";
import { bindStudioBg3dEditorSceneGraph } from "./StudioBg3dEditorSceneGraph";
import { useStudioBg3dCatalogModelSeed } from "./useStudioBg3dCatalogModelSeed";
import { useStudioBg3dPendingCanvasDrop } from "./useStudioBg3dPendingCanvasDrop";
import { useStudioBg3dEditorEffects } from "./useStudioBg3dEditorEffects";
import { useStudioBg3dEditorRestoreEffects } from "./useStudioBg3dEditorRestoreEffects";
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
import { resolveStudioBg3dPropsWithUnappliedDraft } from "./studio-bg3d-draft-session";

import type { StudioBg3dOutlinerMutationAction } from "./studio-bg3d-outliner-mutation";

export function useStudioBg3dEditor(props: Record<string, any>) {
  const {
    createStudioBg3dHistorySnapshot,
    createStudioBg3dModelImportActions,
    duplicateBgCustomModelInstance,
    duplicatePrimitive,
    planStudioBg3dSceneEntityRemoval,
  } = R;
  const draftSessionLatchRef = R.useRef<{
    openKey: string | null;
    resolution: ReturnType<typeof resolveStudioBg3dPropsWithUnappliedDraft>;
  }>({ openKey: null, resolution: resolveStudioBg3dPropsWithUnappliedDraft(props) });
  const currentDraftOpenKey = props.open
    ? `${String(props.sharedStageSessionScopeKey ?? "")}:${String(props.operation ?? "insert")}`
    : null;
  if (draftSessionLatchRef.current.openKey !== currentDraftOpenKey) {
    draftSessionLatchRef.current = {
      openKey: currentDraftOpenKey,
      resolution: props.open
        ? resolveStudioBg3dPropsWithUnappliedDraft(props)
        : { effectiveProps: props, unappliedDraftEligible: false, restoredDraft: null },
    };
  }
  const { unappliedDraftEligible, restoredDraft } = draftSessionLatchRef.current.resolution;
  const effectiveEditorProps = props.open && restoredDraft
    ? { ...props, initialScene: restoredDraft.document }
    : props;
  const h = useStudioBg3dEditorState(effectiveEditorProps);
  h.unappliedDraftEligible = unappliedDraftEligible;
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
  const actions = createStudioBg3dModelImportActions({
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
  h.marketplaceModelId = props.marketplaceModelId;
  h.inplaceTools = useStudioBg3dInplaceTools({
    live: h.physicsRuntimeSourceRef, selectedIds: h.selectedIds, session: h.modalAssetSessionRef.current,
    ready: h.open && !h.isRestoringScene && !h.physicsInteractionLocked && !h.isCapturing && !h.isBatchRenderingShots,
    renderer: h.modelRenderer, materialBackend, quality: h.deviceQuality, cache: h.modelRootCacheRef.current,
    attachments: h.attachmentByStorageModelIdRef.current, storageIds: h.storageModelIdByAttachmentIdRef.current,
    isSessionCurrent: h.isModalAssetSessionCurrent,
    isMaterialBackendCurrent: h.isMaterialBackendCurrent,
    isBlocked: () => h.captureInFlightRef.current || h.sceneRestoreAbortRef.current !== null || h.modelImportAbortRef.current !== null || h.destructiveMutationGuardRef.current.blocksClose || isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current) || h.placementSessionRef.current.phase === "preview",
    replace: h.replaceCanonicalDocumentState, commitHistory: h.commitImmediateHistoryTransition,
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
    cachedRoot: h.selectedCustomModel
      ? (R.readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, h.selectedCustomModel.modelId, materialBackend)?.root ?? null)
      : null,
  });
  h.glbTexturePaint = glbTexturePaint;
  h.handleModelTexturePaintPointer = glbTexturePaint.handleModelTexturePaintPointer;
  // 도형 표면 그리기(1단계) 호스트 — GLB 호스트와 같은 계약(핸들러는 그리기 모드이고 그릴 수 있을 때만 함수로 실린다).
  const primitiveTexturePaint = useStudioBg3dPrimitivePaintHost({
    primitive: h.selectedPrimitive ?? null,
    setPrimitives: h.setPrimitives,
    busy: h.isCapturing || h.isRestoringScene || h.physicsInteractionLocked || h.isBatchRenderingShots,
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
  h.resourceRecovery = useStudioBg3dResourceRecoveryHost(h);
  bindStudioBg3dEditorSceneGraph(h);

  const outlinerMutationDependencies = {
    duplicatePrimitive,
    duplicateModel: duplicateBgCustomModelInstance,
    planRemoval: planStudioBg3dSceneEntityRemoval,
  };

  // 계획을 기존 실행 취소·다시 실행 경로로 커밋한다. 아웃라이너 명령과 태그·컴포넌트·장면 정보 명령이 같은 꼬리를 쓴다.
  const commitOutlinerPlan = (live: any, plan: any) => {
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
    commitOutlinerPlan(live, plan);
    return { ok: true };
  };

  h.outlinerController = createStudioBg3dSceneOutlinerController({
    query: h.layerQuery,
    items: h.layerListItems,
    filteredItems: h.filteredLayerItems,
    hierarchy: h.sceneHierarchy,
    selectedIds: h.selectedIds,
    primitiveColors: new Map(h.primitives.map((primitive: any) => [primitive.id, primitive.color])),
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
    onRename: (item: any) => {
      let name: string | null;
      try {
        name = window.prompt("새 이름을 입력하세요", item.label);
      } catch {
        return;
      }
      if (name === null) return;
      applyOutlinerMutation({ type: "rename", item, name: name.trim() || item.label });
    },
    onToggleVisibility: (item: any) =>
      applyOutlinerMutation({ type: "toggle-visibility", item }),
    onToggleLock: (item: any) =>
      applyOutlinerMutation({ type: "toggle-lock", item }),
    onDuplicate: (item: any) => {
      if (!h.canAdmitSceneNodes(1)) return;
      applyOutlinerMutation({ type: "duplicate", item });
    },
    onRemove: (item: any) => applyOutlinerMutation({ type: "remove", item }),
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
  h.handleOpenPrecisionModeler = props.onOpenPrecisionModeler
    ? () => {
        const scene = h.readCurrentCanonicalScene?.("precision-modeler");
        if (!scene) return;
        try {
          props.onOpenPrecisionModeler(scene);
        } catch (error) {
          console.error(error);
          h.setError("정밀 3D 모델링으로 안전하게 전환하지 못했어요. 현재 3D 장면은 그대로 유지돼요.");
        }
      }
    : undefined;
  useStudioBg3dEditorEffects(h);
  useStudioBg3dEditorRestoreEffects(h);
  useStudioBg3dCatalogModelSeed({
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
  return h;
}
