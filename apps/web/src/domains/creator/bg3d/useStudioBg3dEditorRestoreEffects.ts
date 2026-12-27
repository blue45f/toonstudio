"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import {
  clearStudioBg3dCommandHistory,
  resetStudioBg3dCommandHistory,
} from "./studio-bg3d-history-command-adapter";
import { scheduleStudioBg3dSceneHistoryCheckpoint } from "./studio-bg3d-scene-history-checkpoint";
import { createStudioBg3dInitialRestoreState } from "./studio-bg3d-initial-restore-state";
import { frameMarketCc0ModelSceneCameraIfDefault } from "./studio-bg3d-market-cc0-camera-framing";
import { recoverStudioBg3dRendererModels } from "./studio-bg3d-renderer-model-recovery";
import { createStudioBg3dReopenedSceneCheck } from "./studio-bg3d-reopened-scene";

const MODEL_RECOVERY_ERROR = "일부 3D 모델의 원본 또는 무결성을 확인하지 못했어요. 기존 PNG를 보존하기 위해 업데이트를 막았어요.";

export function useStudioBg3dEditorRestoreEffects(h: StudioBg3dEditorHostBag) {
  const {
    Canvas, useEffect, useLayoutEffect, useRef, parseBg3dSceneWithModelsFromDataUrl, canonicalSceneDocument,
    createStudioBg3dHistorySnapshot, resolveDeviceQuality, studioBg3dModalOperationCoordinator,
    createStudioBg3dModelAttachment, getStoredBg3dModel, resolveBg3dModelHash,
    totalStudioBg3dModelAttachmentBytes, admitAndCacheModel, attachmentMatchesRecord, bindModelAttachment,
    disposeModelCache, readGenericWorkflowMapsFromAttachments, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    planStudioBg3dDeletedAttachmentReconciliation, hydrateStudioBg3dDocumentToRuntime, open, initialDataUrl,
    initialScene, primitives, setPrimitives, setSelectedIds, isTransforming, isCapturing, setError,
    setPhysicsPhase, setPhysicsProgress, setPhysicsCurrentSeconds, setPhysicsError, canUndo, setCanUndo,
    canRedo, setCanRedo, isBatchRenderingShots, customModels, setCustomModels, modelRenderer, isRestoringScene,
    setIsRestoringScene, sceneRestoreAbortRef, setFailedCloneIds, setReadyCloneIds, sceneBaseDocument,
    setSceneBaseDocument, viewportApiRef, pendingInitialCameraRef, cameraLensGestureBeforeViewRef,
    viewportHostRef, modelRootCacheRef, modelLoadPendingRef, attachmentByStorageModelIdRef,
    storageModelIdByAttachmentIdRef, modalAssetSessionRef, captureInFlightRef, physicsPhaseRef,
    physicsAbortRef, physicsAnimationFrameRef, physicsGenerationRef, latestPhysicsSamplesRef,
    physicsSessionRef, physicsRuntimeSourceRef, isModalAssetSessionCurrent, historyRef, historyIndexRef,
    historyCommandTimelineRef, setGenericModelClassifications, setGenericModelSourceFormats, setRefTick,
    setSceneRecoveryError,
  } = readStudioBg3dEditorBindings(R, h);

  const commandHistoryRefs = {
    historyRef,
    historyIndexRef,
    historyCommandTimelineRef,
  };

  // 초기 복원이 실제 완료된 source만 renderer 재마운트에서 현재 편집 문서로 전환한다.
  const restoredSourceRef = useRef(createStudioBg3dInitialRestoreState());

  // Mark restoration busy before the newly created/replaced renderer can expose editable UI.
  useLayoutEffect(() => {
    if (!open || !modelRenderer) return;
    const session = modalAssetSessionRef.current;
    if (!session) return;

    // 모달 세션과 초기 장면이 그대로이고 초기 복원이 완료됐으면 renderer 교체는 **Canvas
    // remount** 다. 미완료 WebGPU 폴백은 원래 입력으로 복원을 재시도한다.
    // 여기서 초기 장면 복원을 다시 돌리면 히스토리를 비우고 모달을 열었던 시점의 장면으로
    // 되돌려, 아티스트가 그동안 편집한 내용을 조용히 날린다.
    //
    // renderer 에 실제로 묶여 있는 건 모델 캐시뿐이다: KTX2 는 backend 마다 지원 포맷이 달라
    // transcode 대상이 갈린다. 그래서 캐시만 **현재 문서** 기준으로 다시 만들고 장면 상태는
    // 건드리지 않는다. 인스턴스는 modelId 로 캐시를 조회하므로(StudioBg3dEditorSceneGraph),
    // 같은 키로 다시 채우면 장면 그래프가 다음 렌더에서 새 root 를 집어 간다.
    const attempt = restoredSourceRef.current.begin({ session, initialScene, initialDataUrl });
    const isRendererRemount = attempt.kind === "renderer-remount";

    if (isRendererRemount) {
      const rebuildController = new AbortController();
      sceneRestoreAbortRef.current?.abort("scene-restoration-superseded");
      sceneRestoreAbortRef.current = rebuildController;
      let rebuildCancelled = false;
      const isRebuildCurrent = () =>
        !rebuildCancelled
        && !rebuildController.signal.aborted
        && restoredSourceRef.current.isCurrent(attempt)
        && isModalAssetSessionCurrent(session);
      setIsRestoringScene(true);
      void (async () => {
        try {
          await studioBg3dModalOperationCoordinator.waitForSceneMutationLane();
          if (!isRebuildCurrent()) return;
          const live = physicsRuntimeSourceRef.current;
          const liveDocument = live?.document;
          if (!liveDocument) return;
          disposeModelCache(modelRootCacheRef.current);
          modelLoadPendingRef.current.clear();
          const quality = resolveDeviceQuality(liveDocument, viewportHostRef.current, "edit", h.recoveryQuality?.active === true);
          const result = await recoverStudioBg3dRendererModels({
            live, history: historyRef.current,
            attachments: attachmentByStorageModelIdRef.current,
            storageIds: storageModelIdByAttachmentIdRef.current,
            signal: rebuildController.signal,
            isCurrent: isRebuildCurrent,
            resolve: resolveBg3dModelHash,
            admit: (record, cumulativeUsedBytes) => admitAndCacheModel({
              record,
              document: liveDocument,
              quality,
              cumulativeUsedBytes,
              renderer: modelRenderer,
              cache: modelRootCacheRef.current,
              pending: modelLoadPendingRef.current,
              isActive: isRebuildCurrent,
              signal: rebuildController.signal,
            }),
          });
          if (!isRebuildCurrent() || result === "cancelled") return;
          setSceneRecoveryError(result === "incomplete" ? MODEL_RECOVERY_ERROR : null);
          setRefTick((tick: number) => tick + 1);
        } finally {
          if (isRebuildCurrent()) setIsRestoringScene(false);
          if (sceneRestoreAbortRef.current === rebuildController) {
            sceneRestoreAbortRef.current = null;
          }
        }
      })();
      return () => {
        rebuildCancelled = true;
        restoredSourceRef.current.cancel(attempt);
        rebuildController.abort("scene-restoration-cancelled");
        if (sceneRestoreAbortRef.current === rebuildController) {
          sceneRestoreAbortRef.current = null;
        }
      };
    }

    const restoreController = new AbortController();
    sceneRestoreAbortRef.current?.abort("scene-restoration-superseded");
    sceneRestoreAbortRef.current = restoreController;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled &&
      !restoreController.signal.aborted &&
      restoredSourceRef.current.isCurrent(attempt) &&
      isModalAssetSessionCurrent(session);
    setIsRestoringScene(true);
    setSceneRecoveryError(null);
    setError(null);
    setSelectedIds(new Set());
    physicsGenerationRef.current += 1;
    physicsAbortRef.current?.abort();
    physicsAbortRef.current = null;
    if (physicsAnimationFrameRef.current !== null) {
      cancelAnimationFrame(physicsAnimationFrameRef.current);
      physicsAnimationFrameRef.current = null;
    }
    physicsSessionRef.current = null;
    latestPhysicsSamplesRef.current = [];
    physicsPhaseRef.current = "idle";
    setPhysicsPhase("idle");
    setPhysicsProgress(0);
    setPhysicsCurrentSeconds(0);
    setPhysicsError(null);
    setFailedCloneIds(new Set());
    setReadyCloneIds(new Set());
    h.hasUnappliedUpdate = undefined;
    clearStudioBg3dCommandHistory(commandHistoryRefs);
    setCanUndo(false);
    setCanRedo(false);
    disposeModelCache(modelRootCacheRef.current);
    modelLoadPendingRef.current.clear();
    attachmentByStorageModelIdRef.current.clear();
    storageModelIdByAttachmentIdRef.current.clear();

    void (async () => {
      await studioBg3dModalOperationCoordinator.waitForSceneMutationLane();
      if (!isCurrent()) return;
      const canonicalInitial = canonicalSceneDocument(initialScene);
      if (initialScene && !canonicalInitial) {
        if (isCurrent()) {
          resetStudioBg3dCommandHistory(
            commandHistoryRefs,
            createStudioBg3dHistorySnapshot({
              primitives: [],
              customModels: [],
              document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
            }),
          );
          setPrimitives([]);
          setCustomModels([]);
          setSceneBaseDocument(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT);
          setSceneRecoveryError("3D 장면 원본이 손상되어 안전하게 복원할 수 없어요. 기존 PNG는 그대로 유지돼요.");
          setIsRestoringScene(false);
        }
        return;
      }

      if (canonicalInitial) {
        let restoredDocument = canonicalInitial;
        setSceneBaseDocument(restoredDocument);
        pendingInitialCameraRef.current = viewportApiRef.current?.applyView(restoredDocument.camera) === true
          ? null
          : restoredDocument.camera;

        const quality = resolveDeviceQuality(restoredDocument, viewportHostRef.current, "edit", h.recoveryQuality?.active === true);
        let cumulativeUsedBytes = 0;
        let recoveryFailed = false;
        const deletedAttachmentIds = new Set<string>();
        for (const attachment of restoredDocument.attachments) {
          if (!isCurrent()) return;
          try {
            const resolution = await resolveBg3dModelHash(attachment.hash, {
              signal: restoreController.signal,
              ...(attachment.source === "local-library" ? { source: "local-library" as const } : {}),
            });
            const record = resolution.record;
            if (!isCurrent()) return;
            if (!record) {
              if (resolution.deletionReceipt) {
                deletedAttachmentIds.add(attachment.id);
                continue;
              }
              throw new Error("attachment-missing");
            }
            if (!attachmentMatchesRecord(attachment, record)) throw new Error("attachment-mismatch");
            await admitAndCacheModel({
              record,
              document: restoredDocument,
              quality,
              cumulativeUsedBytes,
              renderer: modelRenderer,
              cache: modelRootCacheRef.current,
              pending: modelLoadPendingRef.current,
              isActive: isCurrent,
              signal: restoreController.signal,
            });
            if (!isCurrent()) return;
            if (!bindModelAttachment({
              attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
              storageModelIdByAttachmentId: storageModelIdByAttachmentIdRef.current,
            }, record, attachment)) {
              throw new Error("attachment-binding");
            }
            cumulativeUsedBytes += attachment.byteSize;
          } catch {
            recoveryFailed = true;
          }
        }
        if (!isCurrent()) return;
        if (deletedAttachmentIds.size > 0) {
          const reconciled = planStudioBg3dDeletedAttachmentReconciliation({
            document: restoredDocument,
            attachmentIds: deletedAttachmentIds,
          });
          if (reconciled.ok) {
            restoredDocument = reconciled.snapshot.document;
            setSceneBaseDocument(restoredDocument);
          } else {
            recoveryFailed = true;
          }
        }
        const hydrated = hydrateStudioBg3dDocumentToRuntime({
          document: restoredDocument,
          storageModelIdByAttachmentId: storageModelIdByAttachmentIdRef.current,
        });
        if (!isCurrent()) return;
        if (!recoveryFailed && hydrated.customModels.length === 1) {
          const onlyModel = hydrated.customModels[0]!;
          const cachedEntry = R.readStudioBg3dModelCacheEntry(
            modelRootCacheRef.current,
            onlyModel.modelId,
            h.engineRuntime?.plan?.backend,
          ) ?? [...modelRootCacheRef.current.values()].find(
            (entry) => entry.record.id === onlyModel.modelId,
          );
          const framing = viewportApiRef.current?.readFramingState() ?? null;
          const autoCamera = frameMarketCc0ModelSceneCameraIfDefault({
            document: restoredDocument,
            modelRoot: cachedEntry?.root,
            viewportAspect: framing?.viewportAspect,
            orthographicFrustumAtZoomOne: framing?.orthographicFrustumAtZoomOne,
          });
          if (autoCamera) {
            restoredDocument = { ...restoredDocument, camera: autoCamera };
            setSceneBaseDocument(restoredDocument);
            pendingInitialCameraRef.current = viewportApiRef.current?.applyView(autoCamera) === true
              ? null
              : autoCamera;
          }
        }
        resetStudioBg3dCommandHistory(
          commandHistoryRefs,
          createStudioBg3dHistorySnapshot({
            primitives: hydrated.primitives,
            customModels: hydrated.customModels,
            document: restoredDocument,
          }),
        );
        setPrimitives(hydrated.primitives);
        setCustomModels(hydrated.customModels);
        if (h.operation === "update") h.hasUnappliedUpdate = createStudioBg3dReopenedSceneCheck(h);
        const restoredWorkflow = readGenericWorkflowMapsFromAttachments(
          attachmentByStorageModelIdRef.current,
        );
        setGenericModelSourceFormats(restoredWorkflow.sourceFormats);
        setGenericModelClassifications(restoredWorkflow.classifications);
        const restoreFailed = recoveryFailed ||
          !hydrated.ok ||
          hydrated.diagnostics.length > 0 ||
          hydrated.omittedDiagnosticCount > 0 ||
          hydrated.counts.droppedCustomModels > 0;
        if (restoreFailed) {
          setSceneRecoveryError(MODEL_RECOVERY_ERROR);
        } else if (isCurrent()) restoredSourceRef.current.complete(attempt);
        setRefTick((n: number) => n + 1);
        setIsRestoringScene(false);
        return;
      }

      const parsed = parseBg3dSceneWithModelsFromDataUrl(initialDataUrl);
      const openingScene = h.openingScene ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
      setSceneBaseDocument(openingScene);
      pendingInitialCameraRef.current = viewportApiRef.current?.applyView(
        openingScene.camera,
      ) === true
        ? null
        : openingScene.camera;
      const nextPrimitives = parsed?.primitives ?? [];
      const nextModels = parsed?.customModels ?? [];
      resetStudioBg3dCommandHistory(
        commandHistoryRefs,
        createStudioBg3dHistorySnapshot({
          primitives: nextPrimitives,
          customModels: nextModels,
          document: openingScene,
        }),
      );
      setPrimitives(nextPrimitives);
      setCustomModels(nextModels);
      if (h.operation === "update") h.hasUnappliedUpdate = createStudioBg3dReopenedSceneCheck(h);

      let recoveryFailed = false;
      if (nextModels.length > 0) {
        const quality = resolveDeviceQuality(openingScene, viewportHostRef.current, "edit", h.recoveryQuality?.active === true);
        const uniqueStorageIds = [...new Set<string>(nextModels.map((model) => model.modelId))];
        for (const storageId of uniqueStorageIds) {
          if (!isCurrent()) return;
          try {
            const record = await getStoredBg3dModel(storageId);
            if (!isCurrent()) return;
            if (!record) throw new Error("missing-record");
            const attachment = await createStudioBg3dModelAttachment(record);
            if (!isCurrent()) return;
            await admitAndCacheModel({
              record,
              document: openingScene,
              quality,
              cumulativeUsedBytes: totalStudioBg3dModelAttachmentBytes(
                attachmentByStorageModelIdRef.current.values(),
              ),
              renderer: modelRenderer,
              cache: modelRootCacheRef.current,
              pending: modelLoadPendingRef.current,
              isActive: isCurrent,
              signal: restoreController.signal,
            });
            if (!isCurrent()) return;
            if (!bindModelAttachment({
              attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
              storageModelIdByAttachmentId: storageModelIdByAttachmentIdRef.current,
            }, record, attachment)) {
              throw new Error("attachment-binding");
            }
          } catch {
            recoveryFailed = true;
          }
        }
        if (isCurrent() && recoveryFailed) {
          setSceneRecoveryError("이전 3D 배경의 모델 원본을 모두 검증하지 못했어요. 기존 PNG를 보존하기 위해 업데이트를 막았어요.");
        }
      }
      if (!isCurrent()) return;
      if (!recoveryFailed) restoredSourceRef.current.complete(attempt);
      setRefTick((n: number) => n + 1);
      setIsRestoringScene(false);
    })().finally(() => {
      if (sceneRestoreAbortRef.current === restoreController) {
        sceneRestoreAbortRef.current = null;
      }
    });
    return () => {
      cancelled = true;
      restoredSourceRef.current.cancel(attempt);
      restoreController.abort("scene-restoration-cancelled");
      if (sceneRestoreAbortRef.current === restoreController) {
        sceneRestoreAbortRef.current = null;
      }
    };
  }, [open, initialDataUrl, initialScene, modelRenderer]);

  // 촬영의 임시 컷은 제외하고 편집이 멈춘 뒤 기존 문서 실행 취소를 기록한다.
  useEffect(() => {
    if (isRestoringScene || isBatchRenderingShots || isCapturing || isTransforming) return;
    return scheduleStudioBg3dSceneHistoryCheckpoint({
      refs: commandHistoryRefs, scene: { primitives, customModels, document: sceneBaseDocument },
      isBlocked: () => captureInFlightRef.current || Boolean(cameraLensGestureBeforeViewRef.current) || Boolean(h.ltGradeDocumentGestureRef?.current)
        || h.stageCharacterGesture?.current.customModels === customModels,
      readView: () => viewportApiRef.current?.readView() ?? null,
      onCommit: receipt => { setCanUndo(receipt.canUndo); setCanRedo(receipt.canRedo); },
    });
  }, [customModels, isBatchRenderingShots, isCapturing, isRestoringScene, isTransforming, primitives, sceneBaseDocument]);
}
