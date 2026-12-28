import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  resolveStudioVrmPaintRuntimeError,
  resolveStudioVrmPaintRuntimeGuidance,
} from "../status-i18n/studio-producer-error-i18n-vrm-paint";

/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import {
  serializeAvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { solveStudioVrmFullBodyIk } from "./studio-vrm-full-body-ik";
import {
  canCommitStudioVrmIkResult,
  releaseUnreachedStudioVrmIkConstraints,
} from "./studio-vrm-ik-constraints";
import {
  buildPersistentIkRollbackPayload,
  hasLockedBoneConflictWithIkConstraints,
  resolveLockedConstraintsToWorldTargets,
} from "./studio-vrm-persistent-ik-reconcile";
import { buildStudioVrmPersistentIkSignature } from "./studio-vrm-persistent-ik-signature";
import { pinOutOfReachText, pinReleasedText, pinRolledBackText } from "./studio-vrm-pin-status-text";
import { restoreStudioVrmBakedPose } from "./studio-vrm-pose-bake";
import { jointStatusText } from "./studio-vrm-joint-status-i18n";
import { cloneStudioVrmPoseTranslations } from "./studio-vrm-pose-translations";
import { applyStudioVrmRotationPose } from "./studio-vrm-poser-helpers";
import {
  applyExpressionWeightsToVrm,
  serializeFullVrmState,
  applyPoserVisualState,
  type FingerRotationMap,
  type FullVrmState,
} from "./studio-vrm-poser-utils";
import { projectStudioVrmPropArmLocks, studioVrmPropArmLocks, type StudioVrmPropArmLocks } from "./studio-vrm-prop-arm-locks";
import { serializeVrmProps } from "./studio-vrm-props";
import { resolveStudioVrmFrameLoop } from "./studio-vrm-render-policy";
import { useStudioVrmSurfacePaintStatusText } from "./studio-vrm-surface-paint-status-i18n";
import { serializeSceneProps } from "./studio-vrm-scene-props";
import {
  appendStudioVrmFullStateHistory,
  commitStudioVrmFullStateHistoryTransaction,
  resetStudioVrmFullStateHistory,
  stepStudioVrmFullStateHistory,
} from "./studio-vrm-state-history";
import { serializeWardrobe } from "./studio-vrm-wardrobe";
import {
  isStudioVrmTexturePaintBrushProductBlocked,
} from "./StudioVrmPoserTypes";
import {
  applyRotationToVrm,
} from "./StudioVrmViewportUtils";
import { useStudioVrmPinnedFacing } from "./useStudioVrmPinnedFacing";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { StudioVrmPoseHandPolicy } from "./studio-vrm-pose-apply";
import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import type { StudioVrmPoserAfterIk } from "./StudioVrmPoserHost";

export function useStudioVrmPoserRuntimeB(h: StudioVrmPoserAfterIk) {
  const {
    open,
    initialScene,
    texturePaintSceneIdentity,
    status,
    vrm,
    activePoseId,
    setActivePoseId,
    customBones,
    setCustomBones,
    customYOffset,
    setCustomYOffset,
    poseTranslations,
    setPoseTranslations,
    ikConstraints,
    setIkConstraints,
    rigJointProfile,
    fullBodyIkEnabled,
    footPlantEnabled,
    rigFloorHeight,
    lockedPoseBones,
    showPoseBoneOverlay,
    viewportHandIkEnabled,
    isViewportHandIkDragging,
    setIsViewportHandIkDragging,
    activeExpressionId,
    setActiveExpressionId,
    expressionWeights,
    setExpressionWeights,
    activePanelTab,
    activeCharacterSection,
    texturePaintSettings,
    texturePaintEyedropperActive,
    texturePaintRuntimeSceneIdentity,
    texturePaintSnapshot,
    texturePaintSurfaceToolSnapshot,
    texturePaintPersistenceStatus,
    texturePaintPersistenceError,
    texturePaintDevicePlan,
    bodyRotation,
    setBodyRotation,
    mannequinMode,
    jointHandleInteracting,
    setJointHandleInteracting,
    setJointHandleSessionGeneration,
    setJointHandleStatus,
    turntable,
    broadcastPreviewActive,
    viewportHinted,
    setViewportHinted,
    fullStateHistoryRef,
    isRestoringRef,
    canUndo,
    setCanUndo,
    canRedo,
    setCanRedo,
    isCapturing,
    isThumbnailCapturing,
    activeModelId,
    bodyScale,
    avatarForgeState,
    setAvatarForgeReferencePreview,
    avatarForgeReferencePreviewActive,
    fingerEdits,
    setFingerEdits,
    lighting,
    envVariant,
    transparentBackground,
    insertBackgroundColor,
    customColors,
    materialFx,
    isSharingPose,
    lightingTone,
    activeProps,
    propAttachments,
    vrmPropItems,
    costumeState,
    wardrobeState,
    wardrobeAutoHide,
    vrmPhysics,
    physicsPreview,
    idleAnimation,
    webcamActive,
    webcamLoading,
    vrmRef,
    captureVisualAuthorityRef,
    texturePaintSnapshotRef,
    texturePaintMutationBlockedRef,
    captureRef,
    jointIkTransactionRef,
    jointIkRevisionRef,
    persistentIkReconcileRevisionRef,
    persistentIkResolvedSignatureRef,
    pendingPersistentIkCommandRef,
    persistentIkReconciling,
    setPersistentIkReconciling,
    captureSceneGeneration,
    handleTexturePaintUndo,
    handleTexturePaintRedo,
    persistentIkCaptureIsReady,
    currentPersistentIkSignature,
    cancelJointIkTransaction,
  } = h;

  // 드래그 힌트는 모델이 준비되면 잠깐 보여 주고 일정 시간 뒤 자동으로 사라진다.
  useEffect(() => {
    if (!vrm || viewportHinted) return;
    const timer = setTimeout(() => setViewportHinted(true), 6000);
    return () => clearTimeout(timer);
  }, [vrm, viewportHinted]);

  // 캡처·공유·썸네일·웹캠 전환은 본 오버레이를 unmount한다. 네이티브 포인터 종료
  // fallback과 별개로 상위 Orbit 잠금도 즉시 해제해 어떤 전환 순서에서도 뷰포트가 남지 않는다.
  useEffect(() => {
    if (
      !vrm ||
      !showPoseBoneOverlay ||
      !viewportHandIkEnabled ||
      isCapturing ||
      isSharingPose ||
      isThumbnailCapturing ||
      webcamActive
    ) {
      setIsViewportHandIkDragging(false);
    }
  }, [
    isCapturing,
    isSharingPose,
    isThumbnailCapturing,
    showPoseBoneOverlay,
    viewportHandIkEnabled,
    vrm,
    webcamActive,
  ]);

  const poseHandPolicyRef = useRef<StudioVrmPoseHandPolicy | null>(null);
  const documentLockedBonesRef = useRef<readonly string[]>([]);
  const pendingFingerHistoryRef = useRef<FingerRotationMap | null>(null);
  // 현재 편집 상태를 직렬화 가능한 전체 스냅샷으로 캡처(undo 히스토리/공유와 동일 포맷).
  const captureFullState = useCallback(
    (): FullVrmState =>
      serializeFullVrmState({
        modelId: activeModelId,
        poseId: activePoseId,
        expressionId: activeExpressionId,
        bonesFaceBack: vrm ? vrmBonesFaceBack(vrm) : undefined,
        bones: customBones,
        yOffset: customYOffset,
        poseTranslations,
        ikConstraints,
        bodyRotation,
        expressionWeights,
        costume: costumeState,
        wardrobe: serializeWardrobe(wardrobeState, { autoHideOriginal: wardrobeAutoHide }),
        props: serializeVrmProps(vrmPropItems),
        sceneProps: serializeSceneProps(activeProps, propAttachments),
        physics: vrmPhysics,
        bodyScale,
        lighting,
        lightingTone,
        env: envVariant,
        fingerOverrides: fingerEdits,
        customColors,
        materialFx,
        avatarForge: serializeAvatarForgeState(avatarForgeState),
      }),
    [vrm, activeModelId, activePoseId, activeExpressionId, customBones, customYOffset, poseTranslations, ikConstraints, bodyRotation, expressionWeights, costumeState, wardrobeState, wardrobeAutoHide, vrmPropItems, activeProps, propAttachments, vrmPhysics, bodyScale, lighting, lightingTone, envVariant, fingerEdits, customColors, materialFx, avatarForgeState]
  );
  const [documentArmLocks, setDocumentArmLocks] = useState<StudioVrmPropArmLocks>(null);
  const armLocks = studioVrmPropArmLocks(lockedPoseBones, ikConstraints, documentArmLocks);
  const projectedVrmPropItems = useMemo(() => projectStudioVrmPropArmLocks(
    vrmPropItems, h.effectivePropRigMetrics, armLocks,
  ), [vrmPropItems, h.effectivePropRigMetrics, armLocks]);
  // 실행 취소와 썸네일의 원본 대조에는 저작 설정을 쓴다. PNG에는 화면과 같은 지지 설정만 기록한다.
  const captureRenderState = captureFullState();
  const projectedCaptureState = projectedVrmPropItems === vrmPropItems
    ? captureRenderState : { ...captureRenderState, props: serializeVrmProps(projectedVrmPropItems) };
  const captureVisualAuthorityIdentity = JSON.stringify({
    fullState: projectedCaptureState,
    lightingTone,
    mannequinMode,
    rigJointProfile,
    fullBodyIkEnabled,
    footPlantEnabled,
    rigFloorHeight,
    transparentBackground,
    insertBackgroundColor,
  });
  useLayoutEffect(() => {
    captureVisualAuthorityRef.current = Object.freeze({ identity: captureVisualAuthorityIdentity, fullState: projectedCaptureState });
  }, [projectedCaptureState, captureVisualAuthorityIdentity, captureVisualAuthorityRef]);

  // A pointer transaction owns the exact React-side pose/config it started from. Any preset,
  // restore, root/body edit, pin toggle, or lock change invalidates that ownership before a late
  // pointerup can overwrite the newer authoritative edit.
  useEffect(() => {
    const transaction = jointIkTransactionRef.current;
    if (!transaction) return;
    const signature = buildStudioVrmPersistentIkSignature({
      modelId: activeModelId,
      bones: customBones,
      fingerEdits,
      yOffset: customYOffset,
      translations: poseTranslations,
      bodyRotation,
      bodyScale,
      proportions: avatarForgeState.proportions,
      constraints: ikConstraints,
      lockedPoseBones,
      jointProfile: rigJointProfile,
      fullBodyIk: fullBodyIkEnabled,
      footPlant: footPlantEnabled,
      floorHeight: rigFloorHeight,
    });
    if (transaction.authoritativeSignature === signature) return;
    jointIkRevisionRef.current += 1;
    jointIkTransactionRef.current = null;
    if (transaction.vrm === vrmRef.current) {
      applyStudioVrmRotationPose(transaction.vrm, transaction.baseline, bodyScale);
    }
    setJointHandleInteracting(false);
    setJointHandleSessionGeneration((generation: number) => generation + 1);
    setJointHandleStatus(jointStatusText("ikYielded"));
  }, [
    activeModelId,
    avatarForgeState.proportions,
    bodyRotation,
    bodyScale,
    customBones,
    customYOffset,
    fingerEdits,
    footPlantEnabled,
    fullBodyIkEnabled,
    ikConstraints,
    lockedPoseBones,
    poseTranslations,
    rigFloorHeight,
    rigJointProfile,
  ]);

  useStudioVrmPinnedFacing(h);

  // Any authoritative FK/root/body edit must preserve enabled locked pins immediately. Waiting
  // until the next handle drag would leave the visible target and the actual effector divergent.
  useEffect(() => {
    const lockedConstraints: StudioVrmIkConstraint[] = ikConstraints.filter((constraint: StudioVrmIkConstraint) => (
      constraint.enabled && constraint.locked
    ));
    const inputSignature = currentPersistentIkSignature();
    const commitPendingCommand = (resolvedAfter: FullVrmState): void => {
      const pending = pendingPersistentIkCommandRef.current;
      if (
        !pending
        || pending.inputSignature !== inputSignature
        || pending.historyGeneration !== fullStateHistoryRef.current.generation
      ) return;
      pendingPersistentIkCommandRef.current = null;
      const nextHistory = commitStudioVrmFullStateHistoryTransaction(
        fullStateHistoryRef.current,
        pending.before,
        resolvedAfter,
        activeModelId,
      );
      fullStateHistoryRef.current = nextHistory;
      setCanUndo(nextHistory.index > 0);
      setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    };
    const rollbackPendingCommand = (message: string): void => {
      if (!vrm) {
        pendingPersistentIkCommandRef.current = null;
        setPersistentIkReconciling(false);
        setJointHandleStatus(message);
        return;
      }
      const pending = pendingPersistentIkCommandRef.current;
      if (!pending) {
        setPersistentIkReconciling(false);
        setJointHandleStatus(message);
        return;
      }
      pendingPersistentIkCommandRef.current = null;
      const rollback = buildPersistentIkRollbackPayload({
        before: pending.before,
        activeModelId,
        fallbackBodyScale: bodyScale,
        lockedPoseBones,
        rigJointProfile,
        fullBodyIkEnabled,
        footPlantEnabled,
        rigFloorHeight,
      });
      persistentIkResolvedSignatureRef.current = rollback.resolvedSignature;
      setPersistentIkReconciling(false);
      setActivePoseId(pending.before.poseId ?? "default");
      setCustomBones(rollback.bones);
      setFingerEdits(rollback.fingers);
      setCustomYOffset(pending.before.yOffset);
      setPoseTranslations(rollback.translations);
      setIkConstraints(rollback.constraints);
      setBodyRotation(pending.before.bodyRotation);
      applyPoserVisualState(vrm, {
        bones: rollback.bones,
        yOffset: pending.before.yOffset,
        poseTranslations: rollback.translations,
        fingerEdits: rollback.fingers,
        bodyScale: pending.before.bodyScale ?? bodyScale,
      });
      applyRotationToVrm(vrm, pending.before.bodyRotation);
      if (pending.before.expressionWeights !== pending.candidateAfter.expressionWeights) {
        setActiveExpressionId(pending.before.expressionId ?? "neutral");
        setExpressionWeights(pending.before.expressionWeights ?? {});
        applyExpressionWeightsToVrm(vrm, pending.before.expressionWeights ?? {});
      }
      const rolledBack = pinRolledBackText(message);
      setJointHandleStatus(rolledBack);
      // 상태 줄은 관절 핸들 카드에만 있다. 포즈 목록에서 누른 사람도 까닭을 보게 한다.
      h.notify?.(rolledBack);
    };
    if (
      pendingPersistentIkCommandRef.current
      && pendingPersistentIkCommandRef.current.inputSignature !== inputSignature
    ) {
      rollbackPendingCommand(jointStatusText("pinsInterrupted"));
      return;
    }
    if (
      !open
      || !vrm
      || lockedConstraints.length === 0
      || jointHandleInteracting
      || jointIkTransactionRef.current
      || webcamActive
      || idleAnimation
      || isCapturing
      || isSharingPose
      || isThumbnailCapturing
    ) {
      if (lockedConstraints.length === 0) {
        persistentIkResolvedSignatureRef.current = "";
        const pending = pendingPersistentIkCommandRef.current;
        if (pending) commitPendingCommand(pending.candidateAfter);
        setPersistentIkReconciling(false);
      }
      return;
    }
    if (persistentIkResolvedSignatureRef.current === inputSignature) {
      const pending = pendingPersistentIkCommandRef.current;
      if (pending?.inputSignature === inputSignature) {
        commitPendingCommand(pending.candidateAfter);
      }
      setPersistentIkReconciling(false);
      return;
    }

    const revision = persistentIkReconcileRevisionRef.current + 1;
    persistentIkReconcileRevisionRef.current = revision;
    setPersistentIkReconciling(true);
    const frame = requestAnimationFrame(() => {
      if (
        persistentIkReconcileRevisionRef.current !== revision
        || jointIkTransactionRef.current
        || vrmRef.current !== vrm
      ) {
        setPersistentIkReconciling(false);
        return;
      }
      const coordinateScene = captureRef.current.scene;
      if (!coordinateScene) {
        // CaptureBridge가 scene generation을 올리면 이 effect가 다시 실행된다. 그 전까지는
        // 미해결 포즈를 캡처하거나 history에 넣지 않는다.
        setPersistentIkReconciling(true);
        setJointHandleStatus(jointStatusText("pinsUnreadable"));
        return;
      }
      if (hasLockedBoneConflictWithIkConstraints(lockedConstraints, lockedPoseBones)) {
        rollbackPendingCommand(jointStatusText("pinsAgainstLock"));
        return;
      }

      applyPoserVisualState(vrm, {
        bones: customBones,
        yOffset: customYOffset,
        poseTranslations,
        fingerEdits,
        bodyScale,
      });
      applyRotationToVrm(vrm, bodyRotation);
      const worldConstraints = resolveLockedConstraintsToWorldTargets(
        coordinateScene,
        lockedConstraints,
      );
      if (!worldConstraints) {
        rollbackPendingCommand(jointStatusText("pinsUnresolved"));
        return;
      }
      const [primary, ...rest] = worldConstraints;
      if (!primary) {
        rollbackPendingCommand(jointStatusText("pinsMissing"));
        return;
      }
      const result = solveStudioVrmFullBodyIk(vrm, {
        primary,
        lockedTargets: rest,
        baseTranslations: poseTranslations,
        jointProfile: rigJointProfile,
        fullBodyIk: fullBodyIkEnabled,
        footPlant: { enabled: footPlantEnabled, floorHeight: rigFloorHeight },
      });
      if (!result || persistentIkReconcileRevisionRef.current !== revision) {
        rollbackPendingCommand(jointStatusText("pinsNotKept"));
        return;
      }
      if (!canCommitStudioVrmIkResult(result)) {
        const chosen = pendingPersistentIkCommandRef.current;
        if (!chosen?.releasesPins) {
          rollbackPendingCommand(pinOutOfReachText());
          return;
        }
        // 닿지 않는 고정점을 빼면 이 effect가 다시 돌아 남은 고정점을 맞추고 한 번에 기록한다.
        const kept = releaseUnreachedStudioVrmIkConstraints(ikConstraints, result);
        pendingPersistentIkCommandRef.current = {
          ...chosen,
          candidateAfter: { ...chosen.candidateAfter, ikConstraints: kept },
          inputSignature: currentPersistentIkSignature({ constraints: kept }),
        };
        setIkConstraints(kept);
        setJointHandleStatus(pinReleasedText());
        h.notify?.(pinReleasedText());
        return;
      }
      const nextBones = restoreStudioVrmBakedPose(result.bones, customBones);
      const nextTranslations = cloneStudioVrmPoseTranslations(result.translations);
      persistentIkResolvedSignatureRef.current = currentPersistentIkSignature({
        bones: nextBones, yOffset: result.yOffset, translations: nextTranslations,
      });
      const pending = pendingPersistentIkCommandRef.current;
      if (pending?.inputSignature === inputSignature) {
        commitPendingCommand(serializeFullVrmState({
          ...pending.candidateAfter,
          bones: nextBones,
          yOffset: result.yOffset,
          poseTranslations: nextTranslations,
        }));
      }
      setPersistentIkReconciling(false);
      setCustomBones(nextBones);
      setCustomYOffset(result.yOffset);
      setPoseTranslations(nextTranslations);
      applyStudioVrmRotationPose(vrm, result, bodyScale);
      setJointHandleStatus(jointStatusText("pinsRealigned", { count: lockedConstraints.length }));
    });
    return () => {
      persistentIkReconcileRevisionRef.current += 1;
      cancelAnimationFrame(frame);
    };
  }, [
    activeModelId,
    avatarForgeState.proportions,
    bodyRotation,
    bodyScale,
    captureSceneGeneration,
    customBones,
    customYOffset,
    fingerEdits,
    footPlantEnabled,
    fullBodyIkEnabled,
    idleAnimation,
    ikConstraints,
    isCapturing,
    isSharingPose,
    isThumbnailCapturing,
    jointHandleInteracting,
    lockedPoseBones,
    open,
    poseTranslations,
    rigFloorHeight,
    rigJointProfile,
    vrm,
    webcamActive,
  ]);

  const resetFullStateHistory = useCallback(() => {
    fullStateHistoryRef.current = resetStudioVrmFullStateHistory(fullStateHistoryRef.current);
    pendingFingerHistoryRef.current = null;
    isRestoringRef.current = false;
    setCanUndo(false);
    setCanRedo(false);
  }, []);

  const texturePaintModeSelected =
    activePanelTab === "character" && activeCharacterSection === "surface";
  const texturePaintSceneSyncRequired = Boolean(
    initialScene
    && texturePaintRuntimeSceneIdentity !== texturePaintSceneIdentity,
  );
  const texturePaintRestoreRequired =
    texturePaintSceneSyncRequired
    || (initialScene?.surfacePaint.textures.length ?? 0) > 0;
  const paintStatus = useStudioVrmSurfacePaintStatusText();
  // 캡처·관절 조절 중 잠깐 잠기는 도구가 원고의 채색 지원 정보와 개정 번호를 바꾸면 안 된다.
  const texturePaintModelBlocker = !vrm ? paintStatus("needsModel")
    : texturePaintSceneSyncRequired ? paintStatus("preparingScene")
    : texturePaintRestoreRequired && texturePaintPersistenceStatus === "idle" ? paintStatus("preparingSaved")
    : texturePaintPersistenceStatus === "restoring" ? paintStatus("restoringSaved")
    : texturePaintPersistenceStatus === "error" ? texturePaintPersistenceError || paintStatus("savedUnrestored")
    : "";
  const texturePaintDisabledReason = vrm && broadcastPreviewActive ? paintStatus("broadcastOpen")
    : texturePaintModelBlocker || (
      webcamActive || webcamLoading ? paintStatus("webcamOn")
      : idleAnimation || physicsPreview ? paintStatus("moving")
      : isCapturing || isSharingPose || isThumbnailCapturing ? paintStatus("capturing")
      : persistentIkReconciling || jointHandleInteracting || isViewportHandIkDragging ? paintStatus("posing")
      : mannequinMode ? paintStatus("dollView")
      : ""
    );
  const texturePaintInteractionEnabled =
    texturePaintModeSelected && texturePaintDisabledReason.length === 0;
  const texturePaintSampling = texturePaintSnapshot?.activeOperation === "sample";
  const texturePaintFilling = texturePaintSnapshot?.activeOperation === "fill";
  const texturePaintSurfaceStrokeActive = Boolean(
    texturePaintSurfaceToolSnapshot
    && ["collecting", "committing", "cancelling"].includes(
      texturePaintSurfaceToolSnapshot.status,
    ),
  );
  const texturePaintStrokeActive =
    texturePaintSurfaceStrokeActive
    || texturePaintSnapshot?.status === "loading"
    || texturePaintSnapshot?.status === "painting";
  const texturePaintTargetLabel = texturePaintSnapshot?.activeTarget
    ? `${texturePaintSnapshot.activeTarget.sourceName || "Base color"} · ${texturePaintSnapshot.activeTarget.width}×${texturePaintSnapshot.activeTarget.height}`
    : null;
  const texturePaintBudgetErrorStatus =
    texturePaintDevicePlan.tier === "constrained"
    && texturePaintSnapshot?.error?.code === "target-rgba-budget"
      ? paintStatus("deviceMemory")
      : texturePaintDevicePlan.tier === "constrained"
        && texturePaintSnapshot?.error?.code === "aggregate-rgba-budget"
        ? paintStatus("deviceMemoryNext")
        : "";
  const texturePaintBrushProductBlocked =
    isStudioVrmTexturePaintBrushProductBlocked(texturePaintSettings.tool);
  const texturePaintSurfaceStatus =
    texturePaintSettings.tool === "surface-brush"
    && texturePaintSurfaceToolSnapshot
    && texturePaintSurfaceToolSnapshot.status !== "ready"
      ? texturePaintSurfaceToolSnapshot.message
      : "";
  // 표시 지점 해석 (A4 D4 R14): 스냅샷은 {code, params}만 싣고 문구는 여기서만 만든다.
  const texturePaintErrorText = texturePaintSnapshot?.error
    ? resolveStudioVrmPaintRuntimeError(texturePaintSnapshot.error)
    : "";
  const texturePaintGuidanceText = texturePaintSnapshot?.guidance
    ? resolveStudioVrmPaintRuntimeGuidance(texturePaintSnapshot.guidance)
    : "";
  const texturePaintStatus = texturePaintDisabledReason
    || texturePaintBudgetErrorStatus
    || (texturePaintBrushProductBlocked ? paintStatus("brushScope") : "")
    || texturePaintSurfaceStatus
    || texturePaintErrorText
    || texturePaintGuidanceText
    || (texturePaintSnapshot?.status === "loading"
      ? texturePaintSampling
        ? paintStatus("readingColor")
        : texturePaintFilling
          ? paintStatus("filling")
        : paintStatus("preparingTexture")
      : texturePaintSnapshot?.status === "painting"
        ? paintStatus("finishing")
        : texturePaintEyedropperActive
          ? paintStatus("eyedropperReady")
        : texturePaintSnapshot?.activeTarget
          ? texturePaintSettings.tool === "surface-brush"
            ? paintStatus("brushReady")
            : paintStatus("fillReady")
          : paintStatus("pickSurface"));
  const viewportCanUndo =
    !broadcastPreviewActive
    && !texturePaintStrokeActive
    && (canUndo || (texturePaintModeSelected && (texturePaintSnapshot?.history.undoCount ?? 0) > 0));
  const viewportCanRedo =
    !broadcastPreviewActive
    && !texturePaintStrokeActive
    && (canRedo || (texturePaintModeSelected && (texturePaintSnapshot?.history.redoCount ?? 0) > 0));
  const viewportCameraInteractionLocked =
    isCapturing || isSharingPose || isThumbnailCapturing;

  const restoreHistoryStep = (direction: -1 | 1) => {
    if (pendingPersistentIkCommandRef.current || persistentIkReconciling) {
      setJointHandleStatus(jointStatusText("pinsBusy"));
      return;
    }
    setJointHandleStatus("");
    if (jointHandleInteracting || jointIkTransactionRef.current) {
      cancelJointIkTransaction({
        status: jointStatusText("historyAfterIk"),
      });
    }
    const currentVrm = vrmRef.current;
    if (!currentVrm) {
      resetFullStateHistory();
      return;
    }
    const history = fullStateHistoryRef.current;
    // 손가락을 끌자마자 되돌리면 아직 자동 기록 전이다. 마지막 값만 남겨 직전 자세로 돌아간다.
    const pendingFingers = pendingFingerHistoryRef.current === fingerEdits;
    if (pendingFingers && direction === 1) return;
    // 고정점을 맞추지 못한 자세도 자동 기록이 건너뛴다.
    const recorded = !pendingFingers && persistentIkCaptureIsReady()
      ? history
      : appendStudioVrmFullStateHistory(history, captureFullState(), history.generation, activeModelId);
    const transition = stepStudioVrmFullStateHistory(recorded, direction, activeModelId);
    const snap = transition.snapshot;
    if (!snap) {
      fullStateHistoryRef.current = transition.history;
      setCanUndo(transition.history.index > 0);
      setCanRedo(transition.history.index < transition.history.entries.length - 1);
      return;
    }
    h.dismissInfoNotice?.();
    isRestoringRef.current = true;
    const restored = h.commitFullStateRestore(snap, currentVrm, {
      trustPersistentIkPose: true,
    });
    if (!restored) {
      // The proportion transaction kept the previous viewport authoritative. Keep the history
      // cursor there too, and let the next real edit be recorded instead of consuming it as a
      // successful restore render.
      isRestoringRef.current = false;
      return;
    }
    fullStateHistoryRef.current = transition.history;
    setCanUndo(transition.history.index > 0);
    setCanRedo(transition.history.index < transition.history.entries.length - 1);
  };
  const doUndo = () => {
    if (avatarForgeReferencePreviewActive) {
      setAvatarForgeReferencePreview(null);
      return;
    }
    if (
      broadcastPreviewActive
      || texturePaintMutationBlockedRef.current
      || texturePaintSurfaceStrokeActive
      || typeof texturePaintSnapshotRef.current?.activePointerId === "number"
    ) return;
    if (
      texturePaintModeSelected
      && (texturePaintSnapshotRef.current?.history.undoCount ?? 0) > 0
    ) {
      handleTexturePaintUndo();
      return;
    }
    restoreHistoryStep(-1);
  };
  const doRedo = () => {
    if (avatarForgeReferencePreviewActive) {
      setAvatarForgeReferencePreview(null);
      return;
    }
    if (
      broadcastPreviewActive
      || texturePaintMutationBlockedRef.current
      || texturePaintSurfaceStrokeActive
      || typeof texturePaintSnapshotRef.current?.activePointerId === "number"
    ) return;
    if (
      texturePaintModeSelected
      && (texturePaintSnapshotRef.current?.history.redoCount ?? 0) > 0
    ) {
      handleTexturePaintRedo();
      return;
    }
    restoreHistoryStep(1);
  };

  const poseMaterialRuntimeDisabled =
    !vrm ||
    broadcastPreviewActive ||
    webcamActive ||
    webcamLoading ||
    idleAnimation ||
    isCapturing ||
    isSharingPose ||
    isThumbnailCapturing ||
    persistentIkReconciling ||
    jointHandleInteracting ||
    isViewportHandIkDragging;
  const vrmFrameLoop = resolveStudioVrmFrameLoop({
    webcamActive,
    idleAnimation,
    physicsPreview,
    turntable,
    viewportHandIkDragging: isViewportHandIkDragging,
    jointHandleInteracting,
    persistentIkReconciling,
    capturing: isCapturing,
    sharingPose: isSharingPose,
    thumbnailCapturing: isThumbnailCapturing,
  });

  return Object.assign(h, {
    poseHandPolicyRef,
    documentLockedBonesRef,
    armLocks, setDocumentArmLocks, projectedVrmPropItems,
    pendingFingerHistoryRef,
    captureFullState,
    captureRenderState,
    captureVisualAuthorityIdentity,
    resetFullStateHistory,
    texturePaintModeSelected,
    texturePaintSceneSyncRequired,
    texturePaintRestoreRequired,
    texturePaintModelReady: !texturePaintModelBlocker && !mannequinMode,
    texturePaintDisabledReason,
    texturePaintInteractionEnabled,
    texturePaintSampling,
    texturePaintFilling,
    texturePaintSurfaceStrokeActive,
    texturePaintStrokeActive,
    texturePaintTargetLabel,
    texturePaintBudgetErrorStatus,
    texturePaintBrushProductBlocked,
    texturePaintStatus,
    viewportCanUndo,
    viewportCanRedo,
    viewportCameraInteractionLocked,
    restoreHistoryStep,
    doUndo,
    doRedo,
    poseMaterialRuntimeDisabled,
    vrmFrameLoop,
  });
}
