"use no memo";
import { studioBg3dCameraForSave } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { createStudioBg3dPerspectiveLockCommands } from "./studio-bg3d-perspective-lock-commands";
import { constrainStudioBg3dPerspectiveCameraForEdit } from "../contracts/studio-bg3d-camera-perspective-lock";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { appendStageDialogueSequence, type StageDialogueSequence } from "./studio-stage-dialogue-sequence";
import { applyStageShotActing } from "../contracts/studio-stage-shot-acting";
import { readCurrentStageActing, stageActingKeys } from "./studio-stage-framing-acting";
import { projectStageShotActors } from "./studio-bg3d-shot-runtime";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { createStageFramingExport, framingExportIssue } from "./studio-stage-framing-export";
import { readStageAutomaticAspect } from "./studio-stage-framing-viewport";
import { createStageShotFileExport, stageShotCastReady } from "./studio-stage-shot-file";
import type { StudioBg3dShotBatchExportRunContext } from "./studio-bg3d-shot-batch-export-run";
import { createStudioBg3dShotAspectCommand, studioBg3dFramingOutput } from "./studio-bg3d-shot-aspect-authoring";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dSceneDocument,
} from "./studio-bg3d-editor-runtime-bindings";

export function attachStudioBg3dEditorShotHost(h: StudioBg3dEditorHostBag) {
  const {
    applyOrDeferStudioBg3dHistoryCamera, resolveStudioBg3dCameraGestureCommitView, canonicalSceneDocument,
    createStudioBg3dHistorySnapshot, createStudioBg3dShotId, collectStudioBg3dEffectivelyVisibleEntityIds,
    resolveStudioBg3dInsertBackgroundMode, isStudioBg3dPhysicsTransientPhase,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, applyStudioBg3dShot, captureStudioBg3dShot, duplicateStudioBg3dShot,
    moveStudioBg3dShot, removeStudioBg3dShot, tryAdaptStudioBg3dRuntimeToDocument,
    createStudioBg3dShotBatchExportRunner, projectStudioBg3dShotVisibilityToRuntime, recoveryScope,
    validateRecoveryAccess, acquireSharedCharacterCaptureAuthority, verifySharedCharacterCaptureAuthority,
    primitives, setPrimitives, setSelectedIds, lineArtPreview, setLineArtPreview, isCapturing, setIsCapturing,
    setError, setViewportHinted, shotNameDraft, setShotNameDraft, shotBatchIncludeLayeredPsd,
    shotBatchIncludeContactSheet, shotBatchExportHeight, setShotBatchProgress, setShotBatchRecoverySummary,
    isBatchRenderingShots, customModels, setCustomModels, isRestoringScene, sceneBaseDocument,
    setSceneBaseDocument, shotBatchSelectedIds, selectedShotBatchPasses, deviceSignals, captureRef,
    viewportApiRef, pendingInitialCameraRef, cameraLensGestureBeforeViewRef, cameraLensGestureLatestViewRef,
    cameraLensGestureTimerRef, attachmentByStorageModelIdRef, componentActiveRef, modalAssetSessionRef,
    captureInFlightRef, shotBatchAbortRef, shotBatchRecoveryRef, shotBatchRecoveryScopeRef,
    shotBatchRecoveryStoreRef, shotBatchAuthorizationEpochRef, physicsPhaseRef, physicsRuntimeSourceRef,
    shotBatchBlockedReason, commitImmediateHistoryTransition, immersiveSceneActive,
    setCaptureBackgroundSnapshot,
  } = readStudioBg3dEditorBindings(R, h);

  function cameraLensInteractionLocked(): boolean {
    return (
      h.dollyZoom?.isActive() || captureInFlightRef.current ||
      isCapturing ||
      isBatchRenderingShots ||
      isRestoringScene ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    );
  }
  h.cameraLensInteractionLocked = cameraLensInteractionLocked;
  function commitCameraLensView(
    beforeView: StudioBg3dCameraSettings,
    nextDocument: StudioBg3dSceneDocument,
    beforeOutput = nextDocument.output,
  ): boolean {
    const beforeDocument = canonicalSceneDocument({
      ...nextDocument,
      output: beforeOutput,
      camera: beforeView,
    });
    if (!beforeDocument) {
      viewportApiRef.current?.applyView(beforeView);
      setError("카메라 렌즈 설정을 장면 원본에 안전하게 적용하지 못했어요.");
      return false;
    }
    if (beforeDocument.output.exportAspectRatio !== nextDocument.output.exportAspectRatio
      || JSON.stringify(beforeDocument.camera) !== JSON.stringify(nextDocument.camera)) {
      commitImmediateHistoryTransition(
        primitives,
        customModels,
        nextDocument,
        createStudioBg3dHistorySnapshot({
          primitives,
          customModels,
          document: beforeDocument,
        }),
        { preserveBeforeCamera: true },
      );
    }
    setSceneBaseDocument(nextDocument);
    applyOrDeferStudioBg3dHistoryCamera(
      viewportApiRef.current,
      pendingInitialCameraRef,
      nextDocument.camera,
    );
    setError(null);
    return true;
  }
  h.commitCameraLensView = commitCameraLensView;
  function finishCameraLensGesture(): void {
    const beforeView = cameraLensGestureBeforeViewRef.current;
    const latestView = cameraLensGestureLatestViewRef.current;
    if (cameraLensGestureTimerRef.current !== null) {
      clearTimeout(cameraLensGestureTimerRef.current);
      cameraLensGestureTimerRef.current = null;
    }
    cameraLensGestureBeforeViewRef.current = null;
    cameraLensGestureLatestViewRef.current = null;
    if (!beforeView) return;
    // The controlled slider has already produced a canonical view. Prefer that exact intent over a
    // renderer readback that can still be one React/R3F commit behind on pointerup or keyup.
    const liveView = resolveStudioBg3dCameraGestureCommitView(
      latestView,
      viewportApiRef.current,
      sceneBaseDocument.camera,
    );
    const nextDocument = canonicalSceneDocument({
      ...sceneBaseDocument,
      camera: liveView,
    });
    if (!nextDocument) {
      viewportApiRef.current?.applyView(beforeView);
      setError("카메라 제스처를 안전한 장면 상태로 확정하지 못해 이전 구도로 되돌렸어요.");
      return;
    }
    commitCameraLensView(beforeView, nextDocument);
  }
  h.finishCameraLensGesture = finishCameraLensGesture;
  function previewCameraLens(
    patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>,
  ): void {
    if (cameraLensInteractionLocked()) return;
    const liveView = viewportApiRef.current?.readView() ?? sceneBaseDocument.camera;
    cameraLensGestureBeforeViewRef.current ??= liveView;
    const nextDocument = canonicalSceneDocument({
      ...sceneBaseDocument,
      camera: constrainStudioBg3dPerspectiveCameraForEdit({ ...liveView, ...patch(liveView) }),
    });
    if (!nextDocument) {
      setError("카메라 렌즈 미리보기를 안전하게 적용하지 못했어요.");
      return;
    }
    cameraLensGestureLatestViewRef.current = nextDocument.camera;
    setSceneBaseDocument(nextDocument);
    applyOrDeferStudioBg3dHistoryCamera(
      viewportApiRef.current,
      pendingInitialCameraRef,
      nextDocument.camera,
    );
    if (cameraLensGestureTimerRef.current !== null) {
      clearTimeout(cameraLensGestureTimerRef.current);
    }
    // Pointer cancellation or a lost blur must not leave a preview outside history forever.
    cameraLensGestureTimerRef.current = setTimeout(finishCameraLensGesture, 800);
    setError(null);
  }
  h.previewCameraLens = previewCameraLens;
  function updateCameraLens(
    patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>,
    exportAspectRatio?: number | null,
  ): boolean {
    if (cameraLensInteractionLocked()) return false;
    const copy = h.cutCopy;
    const output = studioBg3dFramingOutput(sceneBaseDocument.output, exportAspectRatio);
    if (!output) return false;
    finishCameraLensGesture();
    const liveView = viewportApiRef.current?.readView() ?? sceneBaseDocument.camera;
    const nextDocument = canonicalSceneDocument({
      ...sceneBaseDocument,
      output: copy ? sceneBaseDocument.output : output,
      camera: constrainStudioBg3dPerspectiveCameraForEdit({ ...liveView, ...patch(liveView) }),
    });
    if (!nextDocument) {
      setError("카메라 렌즈 설정을 장면 원본에 안전하게 적용하지 못했어요.");
      return false;
    }
    if (!commitCameraLensView(liveView, nextDocument, sceneBaseDocument.output)) return false;
    if (copy && exportAspectRatio !== undefined && copy.previewAspectRatio !== exportAspectRatio) {
      h.setCutCopy({ ...copy, previewAspectRatio: exportAspectRatio });
    }
    return true;
  }
  h.updateCameraLens = updateCameraLens;
  const perspectiveLock = createStudioBg3dPerspectiveLockCommands({
    blocked: () => cameraLensInteractionLocked() || Boolean(h.immersiveSceneActive),
    finish: finishCameraLensGesture, read: () => viewportApiRef.current?.readView() ?? sceneBaseDocument.camera,
    update: updateCameraLens, report: setError,
  });
  h.applyTwoPointPerspective = perspectiveLock.apply;
  h.resetTwoPointPerspective = perspectiveLock.reset;
  function readCurrentCanonicalScene(
    purpose: "shot" | "precision-modeler" = "shot",
  ): StudioBg3dSceneDocument | null {
    if (
      h.dollyZoom?.isActive() || captureInFlightRef.current ||
      isCapturing ||
      isRestoringScene ||
      isBatchRenderingShots ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) {
      return null;
    }
    const currentView = studioBg3dCameraForSave(sceneBaseDocument.camera, viewportApiRef.current?.readView());
    const adaptation = tryAdaptStudioBg3dRuntimeToDocument({
      primitives,
      customModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: { ...sceneBaseDocument, camera: currentView },
    });
    if (!adaptation.ok) {
      setError(purpose === "precision-modeler"
        ? "현재 장면이 안전 예산을 초과해 정밀 3D 모델링을 시작하지 않았어요. 장면을 나누거나 일부 오브젝트를 정리해 주세요."
        : "현재 장면이 안전 예산을 초과해 컷 기록을 시작하지 않았어요. 장면을 나누거나 일부 오브젝트를 정리해 주세요.");
      return null;
    }
    const adapted = adaptation.value;
    if (
      adapted.diagnostics.length > 0 ||
      adapted.omittedDiagnosticCount > 0 ||
      adapted.counts.droppedPrimitives > 0 ||
      adapted.counts.droppedCustomModels > 0 ||
      adapted.counts.emittedPrimitives !== primitives.length ||
      adapted.counts.emittedCustomModels !== customModels.length
    ) {
      setError(purpose === "precision-modeler"
        ? "현재 장면을 손실 없이 보존할 수 없어 정밀 3D 모델링을 열지 않았어요. 문제가 있는 도형이나 모델을 확인해 주세요."
        : "컷에 현재 장면을 손실 없이 기록할 수 없어요. 문제가 있는 도형이나 모델을 확인해 주세요.");
      return null;
    }
    return adapted.document;
  }
  h.readCurrentCanonicalScene = readCurrentCanonicalScene;
  function readCurrentCanonicalSceneForShot(): StudioBg3dSceneDocument | null {
    return readCurrentCanonicalScene("shot");
  }
  h.readCurrentCanonicalSceneForShot = readCurrentCanonicalSceneForShot;
  h.editShotAspect = createStudioBg3dShotAspectCommand({
    readDocument: readCurrentCanonicalSceneForShot, readSelectedIds: () => shotBatchSelectedIds, setError,
    commit(before, after) {
      commitImmediateHistoryTransition(primitives, customModels, after,
        createStudioBg3dHistorySnapshot({ primitives, customModels, document: before }));
      setSceneBaseDocument(after);
    },
  });
  function commitAppliedShot(
    beforeDocument: StudioBg3dSceneDocument,
    appliedDocument: StudioBg3dSceneDocument,
    options: { readonly preserveEditingState?: boolean } = {},
  ): boolean {
    if (options.preserveEditingState && (
      JSON.stringify(beforeDocument.camera) !== JSON.stringify(appliedDocument.camera)
      || beforeDocument.activeShotId !== appliedDocument.activeShotId
      || JSON.stringify(beforeDocument.nodes) !== JSON.stringify(appliedDocument.nodes)
      || JSON.stringify(beforeDocument.meta) !== JSON.stringify(appliedDocument.meta)
    )) {
      setError("조명 설정과 함께 카메라나 객체가 바뀌어 현재 편집 상태를 보존할 수 없어요.");
      return false;
    }
    const acting = !options.preserveEditingState
      && appliedDocument.shots?.find(shot => shot.id === appliedDocument.activeShotId)?.acting;
    if (acting && (!canEditActing() || !readCurrentStageActing(h, beforeDocument, stageActingKeys(acting))
      || applyStageShotActing(appliedDocument, acting) !== appliedDocument)) {
      setError("저장한 두 배역의 원본과 표시·잠금 상태를 확인해 주세요. 현재 장면을 유지했어요.");
      return false;
    }
    const projected = projectStudioBg3dShotVisibilityToRuntime(
      primitives,
      customModels,
      appliedDocument,
      !options.preserveEditingState,
    );
    if (!projected) {
      setError("컷의 오브젝트 표시 상태를 현재 장면에 안전하게 적용하지 못했어요.");
      return false;
    }
    commitImmediateHistoryTransition(
      options.preserveEditingState ? primitives : projected.primitives,
      options.preserveEditingState ? customModels : projected.customModels,
      appliedDocument,
      createStudioBg3dHistorySnapshot({
        primitives,
        customModels,
        document: beforeDocument,
      }),
      options.preserveEditingState ? { preserveBeforeCamera: true } : undefined,
    );
    if (!options.preserveEditingState) {
      setPrimitives(projected.primitives);
      setCustomModels(projected.customModels);
    }
    setSceneBaseDocument(appliedDocument);
    if (!options.preserveEditingState) {
      if (viewportApiRef.current?.applyView(appliedDocument.camera) !== true) {
        // Projection changes replace the default R3F camera. The replacement controller consumes this
        // only after its own target-reset effect has completed.
        pendingInitialCameraRef.current = appliedDocument.camera;
      }
      setLineArtPreview(appliedDocument.output.line.enabled);
      setViewportHinted(true);
      const visibleIds = collectStudioBg3dEffectivelyVisibleEntityIds(appliedDocument.nodes);
      setSelectedIds((current: ReadonlySet<string>) => new Set([...current].filter((id) => visibleIds.has(id))));
    }
    setError(null);
    return true;
  }
  h.commitAppliedShot = commitAppliedShot;
  // 다른 컷의 미리보기 비율은 이번에 추가한 구도에만 기록한다. 원본과 기존 구도는 그대로 둔다.
  function withDestinationRatio(before: StudioBg3dSceneDocument, after: StudioBg3dSceneDocument | null) {
    const ratio = h.cutCopy?.previewAspectRatio;
    if (!after || ratio === undefined || ratio === (before.output.exportAspectRatio ?? null)) return after;
    if (!studioBg3dFramingOutput(before.output, ratio)) return null;
    const first = before.shots?.length ?? 0;
    return canonicalSceneDocument({
      ...after,
      shots: after.shots?.map((shot, index) => index < first ? shot
        : { ...shot, output: { ...shot.output, exportAspectRatio: ratio } }),
    });
  }
  function canEditActing() {
    const live = physicsRuntimeSourceRef.current;
    return isStudioBg3dSceneEditReady(h) && !h.frozenCut && !h.immersiveSceneActive && !h.immersiveTransitionActive
      && !cameraLensInteractionLocked() && !cameraLensGestureBeforeViewRef.current && !h.physicsInteractionLocked
      && !h.isTransforming && !h.placementActive && (h.placementSessionRef?.current ?? h.placementSession)?.phase !== "preview"
      && !h.actorDetailPreview
      && !h.isUploadingModel && !h.applyingTemplateId && !h.deletingModelId && h.stageCharacterGesture?.current !== live
      && !h.objectClipboard?.busy && !h.objectClipboard?.preview
      && live.revision === h.canonicalRevision && live.customModels === customModels && live.document === sceneBaseDocument;
  }
  function captureCurrentShot(scope: "scene" | "camera", keys?: readonly [string, string]) {
    if (cameraLensInteractionLocked() || h.immersiveSceneActive || (keys && !canEditActing())) return false;
    const currentDocument = readCurrentCanonicalSceneForShot();
    if (!currentDocument) return false;
    const acting = keys && readCurrentStageActing(h, currentDocument, keys);
    if (keys && !acting) return false;
    const shotCount = currentDocument.shots?.length ?? 0;
    if (shotCount >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS) {
      setError(`컷은 장면당 최대 ${STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS}개까지 저장할 수 있어요.`);
      return false;
    }
    const name = scope === "camera" ? `구도 ${shotCount + 1}` : shotNameDraft.trim() || `컷 ${shotCount + 1}`;
    let captured = withDestinationRatio(currentDocument, captureStudioBg3dShot(currentDocument, {
      id: createStudioBg3dShotId(currentDocument.shots),
      name,
    }, scope));
    if (captured && acting) {
      const id = captured.activeShotId;
      captured = canonicalSceneDocument({
        ...captured, shots: captured.shots?.map(shot => shot.id === id ? { ...shot, acting } : shot),
      });
      if (!captured?.shots?.find(shot => shot.id === id)?.acting || !canEditActing()) return false;
    }
    if (!captured) {
      setError("컷 이름 또는 장면 데이터가 저장 한도를 벗어나 현재 구도를 기록하지 못했어요.");
      return false;
    }
    commitImmediateHistoryTransition(
      primitives,
      customModels,
      captured,
      createStudioBg3dHistorySnapshot({
        primitives,
        customModels,
        document: currentDocument,
      }),
    );
    setSceneBaseDocument(captured);
    if (scope === "camera" && captured.activeShotId) h.framingPreviews?.request(captured.activeShotId);
    if (scope === "scene") setShotNameDraft("");
    setViewportHinted(true);
    setError(null);
    return true;
  }
  h.captureCurrentShot = () => captureCurrentShot("scene");
  h.captureCurrentFraming = () => captureCurrentShot("camera");
  h.saveActingFraming = keys => captureCurrentShot("camera", keys);
  h.saveDialogueSequence = (sequence: StageDialogueSequence) => {
    if (cameraLensInteractionLocked() || h.immersiveSceneActive || h.placementActive
      || h.placementSession?.phase === "preview" || cameraLensGestureBeforeViewRef.current) return false;
    const before = readCurrentCanonicalSceneForShot();
    if (!before) return false;
    const after = withDestinationRatio(before, appendStageDialogueSequence(before, sequence));
    if (!after) {
      setError("대화 구도를 저장하지 못했어요. 컷 목록과 장면 용량을 확인해 주세요.");
      return false;
    }
    commitImmediateHistoryTransition(primitives, customModels, after,
      createStudioBg3dHistorySnapshot({ primitives, customModels, document: before }), { preserveBeforeCamera: true });
    setSceneBaseDocument(after);
    setError(null);
    return true;
  };
  function applySavedShot(shotId: string) {
    const currentDocument = readCurrentCanonicalSceneForShot();
    if (!currentDocument) return;
    const applied = applyStudioBg3dShot(currentDocument, shotId);
    if (!applied) {
      setError("선택한 컷을 현재 장면에 안전하게 적용하지 못했어요.");
      return;
    }
    commitAppliedShot(currentDocument, applied);
  }
  h.applySavedShot = applySavedShot;
  h.recallActingFraming = shotId => {
    if (!canEditActing()) return false;
    const before = readCurrentCanonicalSceneForShot();
    const shot = before?.shots?.find(item => item.id === shotId);
    if (!before || !shot?.acting || !shot.camera || !readCurrentStageActing(h, before, stageActingKeys(shot.acting))) return false;
    const scene = applyStageShotActing(before, shot.acting);
    const ratio = shot.output?.exportAspectRatio;
    const output = studioBg3dFramingOutput(before.output, ratio);
    if (!scene || !output) return false;
    const copy = h.cutCopy;
    const after = canonicalSceneDocument({
      ...scene, output: copy ? before.output : output,
      camera: constrainStudioBg3dPerspectiveCameraForEdit({ ...before.camera, ...shot.camera }),
    });
    const models = after && projectStageShotActors(customModels, after, shot.acting);
    if (!after || !models || !canEditActing()) return false;
    // 두 사람과 카메라를 한 번에 되돌린다. 선택·조명·현재 편집 컷은 구도만 여는 동작과 같다.
    if (scene !== before || after.output.exportAspectRatio !== before.output.exportAspectRatio
      || JSON.stringify(before.camera) !== JSON.stringify(after.camera)) {
      commitImmediateHistoryTransition(primitives, models, after,
        createStudioBg3dHistorySnapshot({ primitives, customModels, document: before }), { preserveBeforeCamera: true });
      h.replaceCanonicalDocumentState({ customModels: models, document: after });
    }
    applyOrDeferStudioBg3dHistoryCamera(viewportApiRef.current, pendingInitialCameraRef, after.camera);
    if (copy && ratio !== undefined && copy.previewAspectRatio !== ratio) h.setCutCopy({ ...copy, previewAspectRatio: ratio });
    setError(null);
    return true;
  };
  function duplicateActiveShot() {
    const currentDocument = readCurrentCanonicalSceneForShot();
    if (!currentDocument) return;
    const source = currentDocument.shots?.find(
      (shot: NonNullable<StudioBg3dSceneDocument["shots"]>[number]) => shot.id === currentDocument.activeShotId,
    );
    if (!source) {
      setError("복제할 컷을 먼저 선택해 주세요.");
      return;
    }
    const duplicateId = createStudioBg3dShotId(currentDocument.shots);
    const duplicated = duplicateStudioBg3dShot(currentDocument, source.id, {
      id: duplicateId,
      name: `${source.name} 사본`.slice(0, 80).trim(),
    });
    const applied = duplicated ? applyStudioBg3dShot(duplicated, duplicateId) : null;
    if (!applied) {
      setError("컷 개수 또는 문서 저장 한도를 벗어나 복제하지 못했어요.");
      return;
    }
    commitAppliedShot(currentDocument, applied);
  }
  h.duplicateActiveShot = duplicateActiveShot;
  function moveSavedShot(shotId: string, targetIndex: number) {
    const currentDocument = readCurrentCanonicalSceneForShot();
    if (!currentDocument) return;
    const moved = moveStudioBg3dShot(currentDocument, shotId, targetIndex);
    if (!moved) {
      setError("컷 순서를 안전하게 변경하지 못했어요.");
      return;
    }
    commitImmediateHistoryTransition(
      primitives,
      customModels,
      moved,
      createStudioBg3dHistorySnapshot({
        primitives,
        customModels,
        document: currentDocument,
      }),
    );
    setSceneBaseDocument(moved);
    setError(null);
  }
  h.moveSavedShot = moveSavedShot;
  function removeSavedShot(shotId: string) {
    const currentDocument = readCurrentCanonicalSceneForShot();
    if (!currentDocument) return;
    const removed = removeStudioBg3dShot(currentDocument, shotId);
    if (!removed) {
      setError("선택한 컷을 안전하게 삭제하지 못했어요.");
      return;
    }
    commitImmediateHistoryTransition(
      primitives,
      customModels,
      removed,
      createStudioBg3dHistorySnapshot({
        primitives,
        customModels,
        document: currentDocument,
      }),
    );
    setSceneBaseDocument(removed);
    setError(null);
  }
  h.removeSavedShot = removeSavedShot;
  function updateBackgroundTransparency(transparent: boolean) {
    const modeResult = resolveStudioBg3dInsertBackgroundMode({ transparent });
    if (!modeResult.ok) {
      setError(modeResult.reason);
      return;
    }
    setSceneBaseDocument((current: StudioBg3dSceneDocument) => {
      const candidate: StudioBg3dSceneDocument = {
        ...current,
        background: {
          ...current.background,
          mode: current.background.mode === "color" ? "color" : modeResult.plan.documentBackgroundMode,
        },
        output: {
          ...current.output,
          transparentBackground: modeResult.plan.transparent,
        },
      };
      return canonicalSceneDocument(candidate) ?? current;
    });
    setError(null);
  }
  h.updateBackgroundTransparency = updateBackgroundTransparency;
  const batch: StudioBg3dShotBatchExportRunContext = {
    acquireSharedCharacterCaptureAuthority,
    captureInFlightRef,
    captureRef,
    componentActiveRef,
    physicsRuntimeSourceRef, modalAssetSessionRef,
    customModels,
    deviceSignals, recoveryCeiling: h.recoveryQuality?.active === true,
    lineArtPreview,
    pendingInitialCameraRef,
    primitives,
    readCurrentCanonicalSceneForShot,
    recoveryScope,
    sceneBaseDocument,
    selectedShotBatchPasses,
    setCaptureBackgroundSnapshot,
    setCustomModels,
    setError,
    setIsCapturing,
    setLineArtPreview,
    setPrimitives,
    setSceneBaseDocument,
    setShotBatchProgress,
    setShotBatchRecoverySummary,
    shotBatchAbortRef,
    shotBatchAuthorizationEpochRef,
    shotBatchBlockedReason,
    shotBatchExportHeight,
    shotBatchIncludeContactSheet,
    shotBatchIncludeLayeredPsd,
    shotBatchRecoveryRef,
    shotBatchRecoveryScopeRef,
    shotBatchRecoveryStoreRef,
    shotBatchSelectedIds,
    validateRecoveryAccess,
    verifySharedCharacterCaptureAuthority,
    viewportApiRef,
  };
  h.exportSavedShotsAsZip = createStudioBg3dShotBatchExportRunner(batch);
  h.framingExportIssue = framingExportIssue(batch);
  h.exportMarkedFramingAsZip = createStageFramingExport({
    ...batch, readStageAutomaticAspect: () => readStageAutomaticAspect(h.mainViewTrackRef.current),
  }, createStudioBg3dShotBatchExportRunner);
  const readFileScene = () => {
    const source = readCurrentCanonicalSceneForShot();
    if (!source) return null;
    const output = studioBg3dFramingOutput(source.output, h.cutCopy?.previewAspectRatio);
    if (!output) setError("고른 컷의 비율을 확인하고 다시 선택해 주세요.");
    return output && { ...source, output };
  };
  h.exportCurrentSceneFile = createStageShotFileExport({
    ...batch, readCurrentCanonicalSceneForShot: readFileScene,
    isBundledActor: id => h.sharedCharacters.some(actor => actor.elementId === id && actor.scene.model.source === "bundled"),
  },
    createStudioBg3dShotBatchExportRunner, h.operation,
    () => !h.open || h.insertBlocked || h.isTransforming || h.placementActive || h.immersiveSceneActive
      || h.immersiveTransitionActive || h.physicsInteractionLocked || cameraLensInteractionLocked()
      || Boolean(h.sharedStageUpdateBlockedReason || h.sixPassLtInsertUnavailableReason || h.objectClipboard?.busy
        || h.objectClipboard?.preview || h.shotBatchBlockedReason) || !stageShotCastReady(h));
}
