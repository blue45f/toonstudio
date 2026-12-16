"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { createStudioBg3dSceneKeyboardHandler } from "./studio-bg3d-scene-keyboard";

export function useStudioBg3dEditorEffects(h: StudioBg3dEditorHostBag) {
  const {
    useEffect, resolveBg3dTemplateMigrationDataPreservedNote, resolveBg3dTemplateMigrationErrorByCode,
    useEffectEvent, useLayoutEffect, PRIMITIVE_DEFS, useStudioModalSheet,
    copyStudioBg3dBundledEnvironmentLibraryEntries, EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD,
    StudioBg3dStaleModalOperationError, studioBg3dModalOperationCoordinator, listBg3dModelLibraryEntries,
    disposeModelCache, isStudioBg3dPhysicsTransientPhase, createStudioBg3dPlacementSession,
    resolveStudioBg3dReturnFocus, loadBg3dTemplates, DEFAULT_LT_USER_PRESET_DESCRIPTION, open,
    seedSceneTemplateId, seedPrimitiveKind, onSeedObjectInsertConsumed, operation, recoveryScope,
    primitiveGeometryPool, setAdaptiveDprScale, sharedCharacterCaptureAuthorityDraft,
    sharedCharacterCaptureAuthorityPayloadKey, sharedCharacterCaptureAuthorityPayloadKeyRef,
    sharedCharacterCaptureAuthorityRevisionRef, sharedCharacterCaptureStatusFenceRef, primitives, selectedIds,
    setTransformMode, setLineArtPreview, magicLayerEnabled, isTransforming, isQuadView, webXrSessionStateRef,
    webXrControllerRef, webXrRestoreCameraRef, webXrCloseRequestedRef, webXrMountedRef, isCapturing,
    setIsCapturing, error, activePanelTab, modelsPanelActivated, babylonDiagnosticAbortRef, physicsPhase,
    ltPresetPanelActivated, ltUserPresetRepository, ltUserPresetHydrationGenerationRef,
    ltUserPresetMutationGenerationRef, ltUserPresetPayload, setLtUserPresetPayload, setLtUserPresetNotice,
    setLtPreferredPresetId, ltManagedUserPresetId, setLtManagedUserPresetId, setLtDeleteConfirmId,
    setLtUserPresetName, setLtUserPresetDescription, isBatchRenderingShots, setMeasurementActive,
    measurementActiveRef, customModels, setModelLibrary, setPlacementSession, placementSessionRef,
    setModelRenderer, modelRendererRef, isUploadingModel, modelImportAbortRef, modelThumbnailCaptureAbortRef,
    modelThumbnailCaptureEpochRef, modelThumbnailGpuLeaseRef, deletingModelId, isRestoringScene,
    setIsRestoringScene, setTemplateLibrary, setTemplateLibraryStatus, setTemplateLibraryNotice,
    templateLibraryLoadRevision, applyingTemplateId, sceneBaseDocument, modalDialogRef, modalRootRef,
    cameraLensGestureBeforeViewRef, cameraLensGestureLatestViewRef, cameraLensGestureTimerRef,
    surfaceSnapArmedRef, modelRootCacheRef, modelLoadPendingRef, attachmentByStorageModelIdRef,
    storageModelIdByAttachmentIdRef, componentActiveRef, modalAssetSessionRef, captureInFlightRef,
    invalidateModelThumbnailCaptures, ltInsertAbortRef, aiMethodReferenceAbortRef, ltInsertSceneEpochRef,
    ltMagicSelectionEpochRef, ltInsertRestoreLineArtPreviewRef, shotBatchAbortRef, shotBatchRecoveryRef,
    shotBatchRecoveryScopeRef, shotBatchRecoveryStoreRef, shotBatchAuthorizationEpochRef, physicsPhaseRef,
    physicsAbortRef, physicsAnimationFrameRef, physicsGenerationRef, latestPhysicsSamplesRef,
    physicsSessionRef, physicsWorkerSessionRef, physicsTransportActionRef, shouldTransferPhysicsFocusRef,
    isModalAssetSessionCurrent, cancelSurfaceSnap, disposeCurrentWebXrControllerGeneration,
    physicsInteractionLocked, doUndo, doRedo, addPrimitive, addSceneTemplate, deleteSelected,
    deleteSelectedEntity, requestModalDismiss, cancelMeasurement, appliedLtPreset, pausePhysicsPreview,
    sharedCharacterStatuses, selectedIdsRef, undoRef, redoRef, deleteSelectedRef, addPrimitiveRef,
    addSceneTemplateRef, modelThumbnailCaptureControllerRef, setCaptureBackgroundSnapshot,
    setImmersiveStagePlan, setLtUserPresetLibraryStatus, setMeasurementDraft, setMeasurementInference,
    setMeasurementStartWorld, setModelLibraryStatus, setPlacementPreviewAsset, setWebXrController,
    setWebXrRendererLifetimeRetained, setWebXrSessionState, setWebXrSupport,
    sharedCharacterCaptureAuthorityRef, webXrRendererLifetimeRetained,
  } = readStudioBg3dEditorBindings(R, h);

  selectedIdsRef.current = selectedIds;
  undoRef.current = doUndo;
  redoRef.current = doRedo;
  deleteSelectedRef.current = deleteSelectedEntity;
  addPrimitiveRef.current = addPrimitive;
  addSceneTemplateRef.current = addSceneTemplate;
  if (h.objectInsertSeedKeyRef == null) {
    h.objectInsertSeedKeyRef = { current: null };
  }
  const objectInsertSeedKeyRef = h.objectInsertSeedKeyRef;

  const readSharedCharacterCaptureAuthorityDraft = useEffectEvent(
    () => sharedCharacterCaptureAuthorityDraft,
  );

  useLayoutEffect(() => {
    sharedCharacterCaptureStatusFenceRef.current = sharedCharacterStatuses;
    if (
      sharedCharacterCaptureAuthorityRef.current
      && sharedCharacterCaptureAuthorityPayloadKeyRef.current
        === sharedCharacterCaptureAuthorityPayloadKey
    ) return;
    if (sharedCharacterCaptureAuthorityRevisionRef.current < 1) {
      sharedCharacterCaptureAuthorityRevisionRef.current = 1;
    } else if (sharedCharacterCaptureAuthorityRef.current) {
      sharedCharacterCaptureAuthorityRevisionRef.current += 1;
    }
    sharedCharacterCaptureAuthorityPayloadKeyRef.current =
      sharedCharacterCaptureAuthorityPayloadKey;
    const authorityDraft = readSharedCharacterCaptureAuthorityDraft();
    if (!authorityDraft) return;
    sharedCharacterCaptureAuthorityRef.current = {
      revision: sharedCharacterCaptureAuthorityRevisionRef.current,
      ...authorityDraft,
    };
  }, [
    sharedCharacterCaptureAuthorityPayloadKey,
    sharedCharacterStatuses,
  ]);

  useEffect(() => () => modelImportAbortRef.current?.abort(), []);

  useEffect(() => () => {
    modelThumbnailCaptureEpochRef.current += 1;
    modelThumbnailCaptureAbortRef.current?.abort();
    modelThumbnailCaptureAbortRef.current = null;
    modelThumbnailCaptureControllerRef.current?.dispose();
    modelThumbnailCaptureControllerRef.current = null;
  }, []);

  useEffect(() => () => shotBatchAbortRef.current?.abort(), []);

  useEffect(() => {
    if (!open && !webXrRendererLifetimeRetained) {
      primitiveGeometryPool.dispose();
      setAdaptiveDprScale(1);
      webXrControllerRef.current = null;
      webXrSessionStateRef.current = { status: "idle" };
      webXrRestoreCameraRef.current = null;
      setWebXrController(null);
      setWebXrSupport(null);
      setWebXrSessionState({ status: "idle" });
      setImmersiveStagePlan(null);
      measurementActiveRef.current = false;
      setMeasurementActive(false);
      setMeasurementStartWorld(null);
      setMeasurementDraft(null);
      setMeasurementInference(null);
      const idlePlacement = createStudioBg3dPlacementSession();
      placementSessionRef.current = idlePlacement;
      setPlacementSession(idlePlacement);
      setPlacementPreviewAsset(null);
      modelRendererRef.current = null;
      setModelRenderer(null);
    }
  }, [open, primitiveGeometryPool, webXrRendererLifetimeRetained]);

  useEffect(() => {
    if (!open) return;
    return () => {
      physicsGenerationRef.current += 1;
      physicsAbortRef.current?.abort();
      physicsAbortRef.current = null;
      if (physicsAnimationFrameRef.current !== null) {
        cancelAnimationFrame(physicsAnimationFrameRef.current);
        physicsAnimationFrameRef.current = null;
      }
      physicsSessionRef.current = null;
      physicsWorkerSessionRef.current?.dispose();
      physicsWorkerSessionRef.current = null;
      latestPhysicsSamplesRef.current = [];
      physicsPhaseRef.current = "idle";
    };
  }, [open]);

  useEffect(() => {
    primitiveGeometryPool.retain();
    return () => primitiveGeometryPool.releaseSoon();
  }, [primitiveGeometryPool]);

  useEffect(() => () => {
    if (cameraLensGestureTimerRef.current !== null) {
      clearTimeout(cameraLensGestureTimerRef.current);
      cameraLensGestureTimerRef.current = null;
    }
    cameraLensGestureBeforeViewRef.current = null;
    cameraLensGestureLatestViewRef.current = null;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const session = studioBg3dModalOperationCoordinator.beginSession();
    modalAssetSessionRef.current = session;
    setIsRestoringScene(true);
    return () => {
      invalidateModelThumbnailCaptures();
      ltInsertAbortRef.current?.abort();
      ltInsertAbortRef.current = null;
      aiMethodReferenceAbortRef.current?.abort();
      aiMethodReferenceAbortRef.current = null;
      if (modalAssetSessionRef.current === session) modalAssetSessionRef.current = null;
      studioBg3dModalOperationCoordinator.endSession(session);
    };
  }, [invalidateModelThumbnailCaptures, open]);

  useLayoutEffect(() => {
    ltInsertSceneEpochRef.current += 1;
    const controller = ltInsertAbortRef.current;
    controller?.abort();
    aiMethodReferenceAbortRef.current?.abort();
  }, [customModels, primitives, sceneBaseDocument]);

  useLayoutEffect(() => {
    ltMagicSelectionEpochRef.current += 1;
    if (magicLayerEnabled && captureInFlightRef.current) {
      ltInsertAbortRef.current?.abort();
    }
  }, [magicLayerEnabled, selectedIds]);

  useLayoutEffect(() => {
    if (!surfaceSnapArmedRef.current) return;
    cancelSurfaceSnap("장면이 변경되어 표면 붙이기 대상을 다시 선택해야 해요.");
  }, [customModels, primitives, sceneBaseDocument]);

  useLayoutEffect(() => {
    if (!surfaceSnapArmedRef.current) return;
    cancelSurfaceSnap("선택이 변경되어 표면 붙이기를 취소했어요.");
  }, [selectedIds]);

  useLayoutEffect(() => {
    if (!surfaceSnapArmedRef.current) return;
    if (
      !open || isQuadView || isCapturing || isBatchRenderingShots || isRestoringScene ||
      isTransforming || isUploadingModel || applyingTemplateId !== null || deletingModelId !== null ||
      isStudioBg3dPhysicsTransientPhase(physicsPhase)
    ) {
      cancelSurfaceSnap("다른 3D 작업이 시작되어 표면 붙이기를 취소했어요.");
    }
  }, [
    applyingTemplateId,
    deletingModelId,
    isBatchRenderingShots,
    isCapturing,
    isQuadView,
    isRestoringScene,
    isTransforming,
    isUploadingModel,
    open,
    physicsPhase,
  ]);

  useLayoutEffect(() => {
    if (open) return;
    invalidateModelThumbnailCaptures();
    ltInsertAbortRef.current?.abort();
    ltInsertAbortRef.current = null;
    aiMethodReferenceAbortRef.current?.abort();
    aiMethodReferenceAbortRef.current = null;
    if (!modelThumbnailGpuLeaseRef.current) captureInFlightRef.current = false;
    const restoreLineArtPreview = ltInsertRestoreLineArtPreviewRef.current;
    ltInsertRestoreLineArtPreviewRef.current = null;
    setCaptureBackgroundSnapshot(null);
    setIsCapturing(false);
    if (restoreLineArtPreview !== null) setLineArtPreview(restoreLineArtPreview);
  }, [invalidateModelThumbnailCaptures, open]);

  useLayoutEffect(() => {
    const previous = shotBatchRecoveryScopeRef.current?.scope ??
      shotBatchRecoveryRef.current?.plan.scope;
    if (!previous) return;
    if (!recoveryScope || previous.durability !== recoveryScope.durability ||
      previous.authUserId !== recoveryScope.authUserId || previous.workId !== recoveryScope.workId ||
      previous.pageId !== recoveryScope.pageId || previous.elementId !== recoveryScope.elementId) {
      shotBatchAuthorizationEpochRef.current += 1;
      shotBatchAbortRef.current?.abort();
    }
  }, [recoveryScope]);

  useEffect(() => () => {
    const store = shotBatchRecoveryStoreRef.current;
    const session = shotBatchRecoveryRef.current;
    if (store && session) void store.release(session);
  }, []);

  const disposeWebXrControllerForOpenChange = useEffectEvent(() => {
    disposeCurrentWebXrControllerGeneration();
  });

  useLayoutEffect(() => {
    if (open) {
      webXrCloseRequestedRef.current = false;
      setWebXrRendererLifetimeRetained(true);
      return;
    }
    webXrCloseRequestedRef.current = true;
    disposeWebXrControllerForOpenChange();
  }, [open]);

  useEffect(() => {
    webXrMountedRef.current = true;
    return () => {
      webXrMountedRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    modalRootRef.current = modalDialogRef.current?.ownerDocument.body ?? null;
  }, [open]);

  useStudioModalSheet({
    activeKey: open ? "studio-bg3d" : null,
    dialogRef: modalDialogRef,
    onDismiss: requestModalDismiss,
    resolveInitialFocus: (dialog: HTMLElement) =>
      dialog.querySelector<HTMLElement>("[data-bg3d-initial-focus='true']"),
    resolveReturnFocus: () => resolveStudioBg3dReturnFocus(modalDialogRef.current),
    rootRef: modalRootRef,
  });

  useLayoutEffect(() => {
    if (!shouldTransferPhysicsFocusRef.current) return;
    if (!physicsInteractionLocked) {
      shouldTransferPhysicsFocusRef.current = false;
      return;
    }
    const currentAction = physicsTransportActionRef.current;
    if (!currentAction || currentAction.disabled) return;
    shouldTransferPhysicsFocusRef.current = false;
    currentAction.focus({ preventScroll: true });
  }, [physicsInteractionLocked, physicsPhase]);

  useEffect(() => {
    // `componentActiveRef` fences every async editor operation, not only the model library.
    // Gating this lifecycle behind the Models tab leaves diagnostics, capture, physics, and
    // restore work permanently unable to publish while the dialog is otherwise fully active.
    if (!open) return;
    componentActiveRef.current = true;
    const cache = modelRootCacheRef.current;
    const pending = modelLoadPendingRef.current;
    const attachmentByStorageId = attachmentByStorageModelIdRef.current;
    const storageIdByAttachment = storageModelIdByAttachmentIdRef.current;
    return () => {
      componentActiveRef.current = false;
      babylonDiagnosticAbortRef.current?.abort();
      babylonDiagnosticAbortRef.current = null;
      pending.clear();
      disposeModelCache(cache);
      attachmentByStorageId.clear();
      storageIdByAttachment.clear();
    };
  }, [open, setTemplateLibrary, setTemplateLibraryStatus]);

  useEffect(() => {
    if (!open || !ltPresetPanelActivated) return;
    const hydrationGeneration = ltUserPresetHydrationGenerationRef.current + 1;
    ltUserPresetHydrationGenerationRef.current = hydrationGeneration;
    const mutationGeneration = ltUserPresetMutationGenerationRef.current;
    let active = true;
    setLtPreferredPresetId(null);
    setLtManagedUserPresetId(null);
    setLtDeleteConfirmId(null);
    setLtUserPresetName("");
    setLtUserPresetDescription(DEFAULT_LT_USER_PRESET_DESCRIPTION);
    setLtUserPresetPayload(EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD);
    setLtUserPresetLibraryStatus("idle");
    setLtUserPresetNotice(null);

    void ltUserPresetRepository.load().then((payload) => {
      if (
        !active ||
        ltUserPresetHydrationGenerationRef.current !== hydrationGeneration ||
        ltUserPresetMutationGenerationRef.current !== mutationGeneration
      ) {
        return;
      }
      setLtUserPresetPayload(payload);
      setLtUserPresetLibraryStatus("ready");
      setLtUserPresetNotice(null);
    }).catch((cause: unknown) => {
      if (!active || ltUserPresetHydrationGenerationRef.current !== hydrationGeneration) return;
      setLtUserPresetPayload(EMPTY_STUDIO_BG3D_LT_USER_PRESET_PAYLOAD);
      setLtUserPresetLibraryStatus("memory-only");
      setLtUserPresetNotice({
        tone: "error",
        message: `SQLite/OPFS에서 LT 프리셋을 불러오지 못했어요. 현재 탭 메모리 임시 · 새로고침 시 사라짐: ${cause instanceof Error ? cause.message : String(cause)}`,
      });
    });
    return () => {
      active = false;
      if (ltUserPresetHydrationGenerationRef.current === hydrationGeneration) {
        ltUserPresetHydrationGenerationRef.current += 1;
      }
    };
  }, [ltPresetPanelActivated, ltUserPresetRepository, open]);

  // 모델 라이브러리 목록은 모달이 열릴 때 한 번 읽어온다(VRM 포저의 listVrmLibraryEntries() 패턴과 동일).
  useEffect(() => {
    if (!open || !modelsPanelActivated) return;
    const session = modalAssetSessionRef.current;
    if (!session) return;
    setModelLibrary(copyStudioBg3dBundledEnvironmentLibraryEntries());
    setModelLibraryStatus("loading");
    studioBg3dModalOperationCoordinator.waitForSceneMutationLane()
      .then(() => {
        if (!isModalAssetSessionCurrent(session)) {
          throw new StudioBg3dStaleModalOperationError();
        }
        return listBg3dModelLibraryEntries();
      })
      .then((entries) => {
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setModelLibrary(entries);
          setModelLibraryStatus("ready");
        });
      })
      .catch(() => {
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setModelLibrary(copyStudioBg3dBundledEnvironmentLibraryEntries());
          setModelLibraryStatus("degraded");
        });
      });
  }, [modelsPanelActivated, open, setTemplateLibrary, setTemplateLibraryStatus]);

  useEffect(() => {
    if (!open || activePanelTab !== "templates") return;
    const session = modalAssetSessionRef.current;
    if (!session) return;
    let active = true;
    setTemplateLibraryStatus("loading");
    setTemplateLibraryNotice(null);
    loadBg3dTemplates()
      .then((result) => {
        if (!active) return;
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setTemplateLibrary([...result.entries]);
          setTemplateLibraryStatus("ready");
          setTemplateLibraryNotice(
            result.legacyMigration.status === "completed" &&
              result.legacyMigration.importedCount > 0
              ? {
                  tone: "success",
                  message: `기존 템플릿 ${result.legacyMigration.importedCount}개를 SQLite/OPFS로 안전하게 이전했어요.`,
                }
              : null,
          );
        });
      })
      .catch((cause: unknown) => {
        if (!active) return;
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          const migrationFailureMessage =
            cause && typeof cause === "object" && "code" in cause &&
            typeof cause.code === "string"
              ? resolveBg3dTemplateMigrationErrorByCode(cause.code)
              : null;
          setTemplateLibraryStatus("error");
          setTemplateLibraryNotice({
            tone: "error",
            message: migrationFailureMessage
              ? `${migrationFailureMessage} ${resolveBg3dTemplateMigrationDataPreservedNote()}`
              : "SQLite/OPFS 템플릿 저장소를 열지 못했어요. 브라우저 저장공간과 사이트 권한을 확인한 뒤 다시 시도해 주세요.",
          });
        });
      });
    return () => {
      active = false;
    };
  }, [
    activePanelTab,
    loadBg3dTemplates,
    open,
    setTemplateLibrary,
    setTemplateLibraryNotice,
    setTemplateLibraryStatus,
    templateLibraryLoadRevision,
  ]);

  useEffect(() => {
    if (!open) {
      objectInsertSeedKeyRef.current = null;
      return;
    }
    if (isRestoringScene) return;
    const templateId =
      typeof seedSceneTemplateId === "string" ? seedSceneTemplateId.trim() : "";
    const primitiveKind = seedPrimitiveKind ?? null;
    if (!templateId && !primitiveKind) return;
    const key = templateId ? `t:${templateId}` : `p:${primitiveKind}`;
    if (objectInsertSeedKeyRef.current === key) return;
    objectInsertSeedKeyRef.current = key;
    if (templateId) addSceneTemplateRef.current(templateId);
    else if (primitiveKind && primitiveKind in PRIMITIVE_DEFS) {
      addPrimitiveRef.current(primitiveKind);
    }
    onSeedObjectInsertConsumed?.();
  }, [open, isRestoringScene, seedSceneTemplateId, seedPrimitiveKind, onSeedObjectInsertConsumed]);

  useLayoutEffect(() => {
    selectedIdsRef.current = selectedIds;
    undoRef.current = doUndo;
    redoRef.current = doRedo;
    deleteSelectedRef.current = deleteSelectedEntity;
  });

  useEffect(() => {
    if (!open) return;
    const onKey = createStudioBg3dSceneKeyboardHandler({
      captureInFlightRef, webXrSessionStateRef, physicsPhaseRef, selectedIdsRef, measurementActiveRef,
      deleteSelected: () => deleteSelectedRef.current(),
      undo: () => undoRef.current(), redo: () => redoRef.current(),
      cancelMeasurement, setTransformMode,
    });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const pausePhysicsWhenHidden = useEffectEvent(() => pausePhysicsPreview());

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") pausePhysicsWhenHidden();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [open]);

  useEffect(() => {
    if (!open || ltManagedUserPresetId || !appliedLtPreset) return;
    const exactUserPreset = ltUserPresetPayload.presets.find(
      (preset) => preset.id === appliedLtPreset.id
    );
    if (!exactUserPreset) return;
    setLtManagedUserPresetId(exactUserPreset.id);
    setLtUserPresetName(exactUserPreset.name);
    setLtUserPresetDescription(exactUserPreset.description);
  }, [appliedLtPreset, ltManagedUserPresetId, ltUserPresetPayload, open]);
}
