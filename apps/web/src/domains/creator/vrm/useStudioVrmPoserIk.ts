import * as THREE from "three";

/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import {
  solveStudioVrmFullBodyIk,
  type StudioVrmFullBodyIkResult,
} from "./studio-vrm-full-body-ik";
import {
  canCommitStudioVrmIkResult,
  studioVrmSceneLocalPointToWorld,
  studioVrmWorldPointToSceneLocal,
  upsertStudioVrmIkConstraint,
} from "./studio-vrm-ik-constraints";
import {
  bakeStudioVrmRuntimePose,
  restoreStudioVrmBakedPose,
} from "./studio-vrm-pose-bake";
import {
  cloneStudioVrmPoseTranslations,
} from "./studio-vrm-pose-translations";
import { studioVrmJointName } from "./studio-vrm-joint-i18n";
import { jointStatusText } from "./studio-vrm-joint-status-i18n";
import {
  applyStudioVrmRotationPose,
  categoryForStudioVrmJointHandle,
  extractStudioVrmFingerRotations,
} from "./studio-vrm-poser-helpers";
import {
  serializeFullVrmState,
  stripFingerBones,
} from "./studio-vrm-poser-utils";
import { readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";
import {
  commitStudioVrmFullStateHistoryTransaction,
} from "./studio-vrm-state-history";
import {
  solveStudioVrmUserIk,
  STUDIO_VRM_USER_IK_CHAINS,
  type StudioVrmUserIkResult,
} from "./studio-vrm-user-ik";
import {
  applyVrmActionSilhouettePreset,
  applyVrmLookAtPinToVrm,
  type VrmActionSilhouetteId,
  type VrmLookAtPin,
  type VrmLookAtPinSolution,
} from "./vrm-action-silhouette-presets";
import {
  buildVrmBodyCapsulesFromVrm,
  clampVrmPoseAnatomicalJoints,
  detectAndGuardGarmentCapsuleClipping,
  type VrmGarmentCapsuleGuardResult,
} from "./vrm-anatomy-garment-guard";
import {
  normalizeVrmSceneForwardAxis,
  resolveVrmForwardAxisFromVrm,
  vrmBonesFaceBack,
  type NormalizeVrmSceneForwardResult,
  type VrmForwardAxisResolution,
} from "./vrm-forward-axis-normalizer";
import type {
  StudioVrmIkEffectorBone,
  StudioVrmIkHandleControl,
  StudioVrmJointHandleBone,
  StudioVrmJointWorldPoint,
} from "./StudioVrmJointHandles";

import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";

import { reducedMotion } from "@/shared/hooks/use-in-view";
import type { StudioVrmPoserAfterRuntimeA } from "./StudioVrmPoserHost";

export function useStudioVrmPoserIk(h: StudioVrmPoserAfterRuntimeA) {
  const {
    status,
    vrm,
    setActivePoseId,
    customBones,
    setCustomBones,
    setCustomYOffset,
    poseTranslations,
    setPoseTranslations,
    ikConstraints,
    setIkConstraints,
    setActiveCategory,
    rigJointProfile,
    fullBodyIkEnabled,
    footPlantEnabled,
    rigFloorHeight,
    lockedPoseBones,
    setSelectedJointHandle,
    setSelectedIkPole,
    jointHandleInteracting,
    setJointHandleInteracting,
    setJointHandleSessionGeneration,
    setJointHandleStatus,
    fullStateHistoryRef,
    setCanUndo,
    setCanRedo,
    isCapturing,
    activeModelId,
    bodyScale,
    fingerEdits,
    setFingerEdits,
    idleAnimation,
    webcamActive,
    vrmRef,
    captureRef,
    manualPoseDetailsRef,
    jointIkTransactionRef,
    jointIkRevisionRef,
    persistentIkResolvedSignatureRef,
    setPersistentIkReconciling,
    handlePanelTabChange,
    currentPersistentIkSignature,
  } = h;
  function handleJointHandleSelect(bone: StudioVrmJointHandleBone) {
    setSelectedIkPole(null);
    setSelectedJointHandle(bone);
    const category = categoryForStudioVrmJointHandle(bone);
    if (category) setActiveCategory(category);
    handlePanelTabChange("pose");
    if (manualPoseDetailsRef.current) manualPoseDetailsRef.current.open = true;
    requestAnimationFrame(() => {
      document.getElementById(`vrm-manual-bone-${bone}`)?.scrollIntoView({
        block: "nearest",
        behavior: reducedMotion() ? "auto" : "smooth",
      });
    });
  }

  function handleJointHandlePoleSelect(effector: StudioVrmIkEffectorBone) {
    setSelectedJointHandle(effector);
    setSelectedIkPole(effector);
    setActiveCategory(categoryForStudioVrmJointHandle(effector) ?? "torso");
    handlePanelTabChange("pose");
    setJointHandleStatus(
      jointStatusText("poleSelected", { joint: studioVrmJointName(effector) }),
    );
  }

  function cancelJointIkTransaction(options: {
    forceInvalidate?: boolean;
    restoreBaseline?: boolean;
    remountHandles?: boolean;
    status?: string;
  } = {}) {
    const {
      forceInvalidate = false,
      restoreBaseline = true,
      remountHandles = true,
      status: nextStatus,
    } = options;
    const transaction = jointIkTransactionRef.current;
    if (!forceInvalidate && !transaction && !jointHandleInteracting) {
      if (nextStatus !== undefined) setJointHandleStatus(nextStatus);
      return;
    }
    jointIkRevisionRef.current += 1;
    jointIkTransactionRef.current = null;
    if (restoreBaseline && transaction?.vrm === vrmRef.current) {
      applyStudioVrmRotationPose(transaction.vrm, transaction.baseline, bodyScale);
    }
    setJointHandleInteracting(false);
    if (remountHandles) {
      // Child handles own pointer capture/drag refs. Remounting invalidates an in-flight pointer-up
      // after undo, model/config changes, or reset so it cannot recreate and commit stale preview.
      setJointHandleSessionGeneration((generation: number) => generation + 1);
    }
    if (nextStatus !== undefined) setJointHandleStatus(nextStatus);
  }

  function previewJointHandleIk(
    effector: StudioVrmIkEffectorBone,
    worldPosition: StudioVrmJointWorldPoint,
    options: {
      control?: StudioVrmIkHandleControl;
      poleWorld?: StudioVrmJointWorldPoint;
    } = {},
  ): StudioVrmUserIkResult | StudioVrmFullBodyIkResult | null {
    const currentVrm = vrmRef.current;
    const coordinateScene = captureRef.current.scene;
    if (!currentVrm || !coordinateScene || webcamActive || idleAnimation || isCapturing) {
      setJointHandleStatus(jointStatusText("handlesBusy"));
      return null;
    }
    const control = options.control ?? "target";
    const targetLocal = studioVrmWorldPointToSceneLocal(coordinateScene, worldPosition);
    const canonicalTarget = targetLocal
      ? studioVrmSceneLocalPointToWorld(coordinateScene, targetLocal)
      : null;
    const poleLocal = options.poleWorld
      ? studioVrmWorldPointToSceneLocal(coordinateScene, options.poleWorld)
      : null;
    const canonicalPole = poleLocal
      ? studioVrmSceneLocalPointToWorld(coordinateScene, poleLocal)
      : null;
    if (!canonicalTarget || (options.poleWorld && !canonicalPole)) {
      const activeTransaction = jointIkTransactionRef.current;
      if (activeTransaction?.vrm === currentVrm) {
        applyStudioVrmRotationPose(currentVrm, activeTransaction.baseline, bodyScale);
        activeTransaction.latest = null;
      }
      setJointHandleStatus(jointStatusText("ikOutOfScene"));
      return null;
    }
    const targetWorld = new THREE.Vector3(
      canonicalTarget[0],
      canonicalTarget[1],
      canonicalTarget[2],
    );
    const poleWorldOverride = canonicalPole
      ? new THREE.Vector3(canonicalPole[0], canonicalPole[1], canonicalPole[2])
      : undefined;
    const chain = STUDIO_VRM_USER_IK_CHAINS[effector];
    if ([chain.upper, chain.lower, chain.end].some((boneName) => lockedPoseBones.includes(boneName))) {
      setJointHandleStatus(jointStatusText("ikLimbLocked"));
      return null;
    }
    if (footPlantEnabled) {
      const plantedLegBones = (["leftFoot", "rightFoot"] as const).flatMap((plantedFoot) => {
        const plantedChain = STUDIO_VRM_USER_IK_CHAINS[plantedFoot];
        return [plantedChain.upper, plantedChain.lower, plantedChain.end];
      });
      if (plantedLegBones.some((boneName) => lockedPoseBones.includes(boneName))) {
        setJointHandleStatus(jointStatusText("ikPlantLocked"));
        return null;
      }
    }

    let transaction = jointIkTransactionRef.current;
    if (
      !transaction
      || transaction.vrm !== currentVrm
      || transaction.coordinateScene !== coordinateScene
      || transaction.effector !== effector
      || transaction.control !== control
      || transaction.revision !== jointIkRevisionRef.current
    ) {
      if (transaction) {
        applyStudioVrmRotationPose(transaction.vrm, transaction.baseline, bodyScale);
      }
      const baseline = bakeStudioVrmRuntimePose(currentVrm);
      if (!baseline) {
        setJointHandleStatus(jointStatusText("ikPoseUnreadable"));
        return null;
      }
      transaction = {
        vrm: currentVrm,
        coordinateScene,
        effector,
        control,
        revision: jointIkRevisionRef.current,
        authoritativeSignature: currentPersistentIkSignature(),
        baseline: {
          ...baseline,
          translations: cloneStudioVrmPoseTranslations(poseTranslations),
        },
        targetWorld: targetWorld.clone(),
        latest: null,
      };
      jointIkTransactionRef.current = transaction;
    } else {
      // 매 move를 직전 preview가 아닌 같은 시작 자세에서 다시 풀어 누적 오차와 관절 뒤집힘을 막는다.
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.targetWorld.copy(targetWorld);
    }

    const lockedTargets: Array<{
      effector: StudioVrmIkEffectorBone;
      targetWorld: THREE.Vector3;
      poleWorld?: THREE.Vector3;
    }> = [];
    const otherConstraints: StudioVrmIkConstraint[] = ikConstraints;
    for (const constraint of otherConstraints) {
      if (!constraint.enabled || !constraint.locked || constraint.effector === effector) continue;
      if (!(constraint.effector in STUDIO_VRM_USER_IK_CHAINS)) continue;
      const lockedChain = STUDIO_VRM_USER_IK_CHAINS[constraint.effector];
      if (
        [lockedChain.upper, lockedChain.lower, lockedChain.end]
          .some((boneName) => lockedPoseBones.includes(boneName))
      ) {
        applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
        transaction.latest = null;
        setJointHandleStatus(jointStatusText("ikPinLocked"));
        return null;
      }
      const target = studioVrmSceneLocalPointToWorld(coordinateScene, constraint.target);
      const pole = constraint.pole
        ? studioVrmSceneLocalPointToWorld(coordinateScene, constraint.pole)
        : null;
      if (!target || (constraint.pole && !pole)) {
        applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
        transaction.latest = null;
        setJointHandleStatus(jointStatusText("ikPinUnreadable"));
        return null;
      }
      lockedTargets.push({
        effector: constraint.effector,
        targetWorld: new THREE.Vector3(target[0], target[1], target[2]),
        poleWorld: pole ? new THREE.Vector3(pole[0], pole[1], pole[2]) : undefined,
      });
    }
    const result = fullBodyIkEnabled || footPlantEnabled || lockedTargets.length > 0
      ? solveStudioVrmFullBodyIk(currentVrm, {
          primary: {
            effector,
            targetWorld,
            // 손·발을 끌 때는 기준점을 주지 않는다. 팔꿈치·무릎이 나온 방향이 팔다리를 따라간다.
            poleWorld: poleWorldOverride,
            // 바닥에 붙인 발은 닿지 않는 곳으로 끌어도 떠서는 안 된다.
            mayStopShort: !(footPlantEnabled && chain.kind === "foot"),
          },
          baseTranslations: transaction.baseline.translations,
          jointProfile: rigJointProfile,
          fullBodyIk: fullBodyIkEnabled,
          footPlant: {
            enabled: footPlantEnabled,
            floorHeight: rigFloorHeight,
          },
          lockedTargets,
          dragging: true,
        })
      : solveStudioVrmUserIk(currentVrm, {
          effector,
          targetWorld,
          poleWorld: poleWorldOverride,
          jointProfile: rigJointProfile,
          fullBodyIk: false,
          footPlant: false,
          dragging: true,
        });
    if (!result) {
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.latest = null;
      setJointHandleStatus(jointStatusText("ikUnsolved"));
      return null;
    }
    if (!canCommitStudioVrmIkResult(result)) {
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.latest = null;
      setJointHandleStatus(jointStatusText("ikNotConverged"));
      return null;
    }

    // 어깨·팔꿈치·무릎 과신전 방지 해부학 클램프를 IK 프리뷰 결과에 즉시 적용한다(#027).
    // 손을 끌 때 IK가 움직이지 않은 무릎까지 펴지 않도록 시작 자세와 같은 관절은 그대로 둔다.
    const anatomicalGuard = clampVrmPoseAnatomicalJoints(result.bones, {
      clampAllHumanoidBones: false,
      untouchedBones: transaction.baseline.bones,
      solvedByIk: { modelFacesBack: vrmBonesFaceBack(currentVrm) },
    });
    const guardedResult = anatomicalGuard.wasClamped
      ? { ...result, bones: anatomicalGuard.bones, limited: true }
      : result;

    transaction.latest = guardedResult;
    transaction.poleWorld = poleWorldOverride ?? new THREE.Vector3(...guardedResult.poleWorld);
    applyStudioVrmRotationPose(currentVrm, {
      ...guardedResult,
      translations: "translations" in guardedResult
        ? guardedResult.translations
        : transaction.baseline.translations,
    }, bodyScale);
    // 닿지 않는 곳까지 끌었으면 손·발이 멈춘 자리를 고정점으로 남긴다. 끈 곳에 남기면 다른 손을 끌거나 자세를 다듬을 수 없다.
    currentVrm.humanoid.getNormalizedBoneNode(effector)?.getWorldPosition(transaction.targetWorld);
    setJointHandleStatus(
      "constraints" in guardedResult
        ? guardedResult.constraints.length > 1
          ? jointStatusText(STUDIO_VRM_USER_IK_CHAINS[effector].kind === "hand" ? "ikPreviewHandChains" : "ikPreviewFootChains", {
            count: guardedResult.constraints.length, iterations: guardedResult.iterations,
          })
          : jointStatusText("ikPreviewWholeBody")
        : guardedResult.clamped
        ? jointStatusText("ikPreviewOutOfReach")
        : anatomicalGuard.hyperextensionCount > 0
          ? jointStatusText("ikPreviewGuarded")
          : guardedResult.limited
            ? jointStatusText("ikPreviewLimited")
            : jointStatusText("ikPreview"),
    );
    return guardedResult;
  }

  function handleJointHandleIkCommit(
    effector: StudioVrmIkEffectorBone,
    worldPosition: StudioVrmJointWorldPoint,
    control: StudioVrmIkHandleControl = "target",
  ) {
    let transaction = jointIkTransactionRef.current;
    if (
      !transaction
      || transaction.effector !== effector
      || transaction.control !== control
      || !transaction.latest
    ) {
      if (control === "pole") {
        previewJointHandlePole(effector, worldPosition);
      } else {
        previewJointHandleIk(effector, worldPosition);
      }
      transaction = jointIkTransactionRef.current;
    }
    const result = transaction?.latest;
    const currentVrm = vrmRef.current;
    if (result && !canCommitStudioVrmIkResult(result)) {
      cancelJointIkTransaction({
        restoreBaseline: true,
        remountHandles: false,
        status: jointStatusText("ikNotConverged"),
      });
      return;
    }
    if (
      !result
      || !currentVrm
      || transaction?.vrm !== currentVrm
      || transaction.coordinateScene !== captureRef.current.scene
      || transaction.revision !== jointIkRevisionRef.current
    ) {
      cancelJointIkTransaction({ remountHandles: false });
      return;
    }

    // IK는 손가락을 움직이지 않는다. 화면에서 읽은 손가락을 저작값으로 저장하면 방향 보정이 두 번 걸린다.
    const nextBones = restoreStudioVrmBakedPose(result.bones, customBones);
    const nextTranslations = "translations" in result
      ? result.translations
      : transaction.baseline.translations;
    const targetLocal = studioVrmWorldPointToSceneLocal(transaction.coordinateScene, [
      transaction.targetWorld.x,
      transaction.targetWorld.y,
      transaction.targetWorld.z,
    ]);
    const poleLocal = transaction.poleWorld
      ? studioVrmWorldPointToSceneLocal(transaction.coordinateScene, transaction.poleWorld)
      : null;
    if (!targetLocal || (transaction.poleWorld && !poleLocal)) {
      cancelJointIkTransaction({ remountHandles: false });
      setJointHandleStatus(jointStatusText("ikUnsaved"));
      return;
    }
    const existingConstraint = ikConstraints.find((constraint: StudioVrmIkConstraint) => constraint.effector === effector);
    const nextConstraints = upsertStudioVrmIkConstraint(ikConstraints, {
      effector,
      enabled: true,
      locked: existingConstraint?.locked ?? true,
      target: targetLocal,
      pole: poleLocal,
    });
    if (!h.captureFullState) return false;
    const before = h.captureFullState();
    const after = serializeFullVrmState({
      ...before,
      poseId: "manual-ik",
      bones: nextBones,
      yOffset: result.yOffset,
      poseTranslations: nextTranslations,
      ikConstraints: nextConstraints,
    });
    persistentIkResolvedSignatureRef.current = currentPersistentIkSignature({
      bones: nextBones,
      yOffset: result.yOffset,
      translations: nextTranslations,
      constraints: nextConstraints,
    });
    setPersistentIkReconciling(false);
    const nextHistory = commitStudioVrmFullStateHistoryTransaction(
      fullStateHistoryRef.current,
      before,
      after,
      activeModelId,
    );
    fullStateHistoryRef.current = nextHistory;
    setCanUndo(nextHistory.index > 0);
    setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    jointIkRevisionRef.current += 1;
    jointIkTransactionRef.current = null;
    setActivePoseId("manual-ik");
    setCustomBones(nextBones);
    setCustomYOffset(result.yOffset);
    setPoseTranslations(cloneStudioVrmPoseTranslations(nextTranslations));
    setIkConstraints(nextConstraints);
    setSelectedJointHandle(effector);
    setSelectedIkPole(control === "pole" ? effector : null);
    setJointHandleInteracting(false);
    applyStudioVrmRotationPose(currentVrm, {
      ...result,
      translations: nextTranslations,
    }, bodyScale);
    setJointHandleStatus(
      [
        jointStatusText(control === "pole" ? "ikPoleApplied" : "ikTargetApplied", { joint: studioVrmJointName(effector) }),
        "constraints" in result && jointStatusText("ikChainsTogether", { count: result.constraints.length }),
        result.clamped ? jointStatusText("ikClamped") : result.limited && jointStatusText("ikLimited"),
      ].filter(Boolean).join(" · "),
    );
  }

  function previewJointHandlePole(
    effector: StudioVrmIkEffectorBone,
    poleWorld: StudioVrmJointWorldPoint,
  ): StudioVrmUserIkResult | StudioVrmFullBodyIkResult | null {
    const coordinateScene = captureRef.current.scene;
    const constraint = ikConstraints.find((candidate: StudioVrmIkConstraint) => (
      candidate.effector === effector && candidate.enabled
    ));
    const targetWorld = coordinateScene && constraint
      ? studioVrmSceneLocalPointToWorld(coordinateScene, constraint.target)
      : null;
    if (!targetWorld) {
      setJointHandleStatus(jointStatusText("poleWithoutTarget"));
      return null;
    }
    return previewJointHandleIk(effector, targetWorld, {
      control: "pole",
      poleWorld,
    });
  }

  function handleJointHandlePoleCommit(
    effector: StudioVrmIkEffectorBone,
    poleWorld: StudioVrmJointWorldPoint,
  ) {
    handleJointHandleIkCommit(effector, poleWorld, "pole");
  }

  function handleJointHandleIkRollback(effector: StudioVrmIkEffectorBone) {
    const transaction = jointIkTransactionRef.current;
    if (transaction?.effector === effector) {
      cancelJointIkTransaction({
        remountHandles: false,
        status: jointStatusText("ikCanceled"),
      });
    }
    setJointHandleInteracting(false);
  }

  function handleBakeCurrentPoseForManualEditing() {
    const currentVrm = vrmRef.current;
    if (!currentVrm || webcamActive || idleAnimation || isCapturing) return;
    const baked = bakeStudioVrmRuntimePose(currentVrm);
    if (!baked) {
      setJointHandleStatus(jointStatusText("syncFailed"));
      return;
    }
    setActivePoseId("manual-pose");
    setCustomBones(restoreStudioVrmBakedPose(baked.bones, customBones));
    setFingerEdits(readStudioVrmAuthoredFingers(currentVrm));
    setCustomYOffset(baked.yOffset);
    applyStudioVrmRotationPose(currentVrm, {
      ...baked,
      translations: poseTranslations,
    }, bodyScale);
    setJointHandleStatus(jointStatusText("synced"));
  }

  function applyActionSilhouettePreset(
    presetId: VrmActionSilhouetteId,
    lookAtPin?: VrmLookAtPin | null,
  ): boolean {
    const currentVrm = vrmRef.current;
    if (!currentVrm || webcamActive || idleAnimation || isCapturing) return false;
    const applied = applyVrmActionSilhouettePreset(currentVrm, presetId, { lookAtPin });
    if (!applied.applied || !applied.preset) return false;
    const baked = bakeStudioVrmRuntimePose(currentVrm);
    const nextBones = baked ? restoreStudioVrmBakedPose(baked.bones) : stripFingerBones(applied.preset.bones);
    const nextFingers = extractStudioVrmFingerRotations(applied.preset.bones, presetId);
    setActivePoseId(presetId);
    setCustomBones(nextBones);
    setFingerEdits(nextFingers);
    setCustomYOffset(currentVrm.scene.position.y);
    setJointHandleStatus(
      `${applied.preset.label} 액션 실루엣 프리셋 적용 완료${applied.lookAtSolution?.enabled ? " · 시선 핀 반영" : ""}`,
    );
    return true;
  }

  function applyLookAtPin(pin: VrmLookAtPin): VrmLookAtPinSolution | null {
    const currentVrm = vrmRef.current;
    if (!currentVrm || webcamActive || isCapturing) return null;
    const solution = applyVrmLookAtPinToVrm(currentVrm, pin);
    const baked = bakeStudioVrmRuntimePose(currentVrm);
    if (baked) {
      setCustomBones(restoreStudioVrmBakedPose(baked.bones, customBones));
    }
    setJointHandleStatus(
      solution.enabled
        ? solution.clamped
          ? "시선 핀 적용 완료 · 목, 머리, 안구 안전 가동 범위에서 제한됨"
          : "시선 핀 적용 완료 · 목, 머리, 안구가 목표 좌표를 향해요."
        : "시선 핀을 해제했어요.",
    );
    return solution;
  }

  function guardGarmentCapsuleClipping(
    garmentPositions: Float32Array,
    garmentId?: string,
  ): VrmGarmentCapsuleGuardResult | null {
    const currentVrm = vrmRef.current;
    if (!currentVrm) return null;
    const bodyCapsules = buildVrmBodyCapsulesFromVrm(currentVrm);
    const guarded = detectAndGuardGarmentCapsuleClipping(garmentPositions, bodyCapsules, {
      garmentId,
    });
    if (guarded.hasClipping && guarded.warnings[0]) {
      setJointHandleStatus(guarded.warnings[0].message);
    }
    return guarded;
  }

  function resolveActiveVrmForwardAxis(): VrmForwardAxisResolution {
    return resolveVrmForwardAxisFromVrm(vrmRef.current);
  }

  function normalizeActiveVrmForwardAxis(): NormalizeVrmSceneForwardResult | null {
    const currentVrm = vrmRef.current;
    if (!currentVrm) return null;
    return normalizeVrmSceneForwardAxis(currentVrm);
  }

  return Object.assign(h, {
    handleJointHandleSelect,
    handleJointHandlePoleSelect,
    cancelJointIkTransaction,
    previewJointHandleIk,
    handleJointHandleIkCommit,
    previewJointHandlePole,
    handleJointHandlePoleCommit,
    handleJointHandleIkRollback,
    handleBakeCurrentPoseForManualEditing,
    applyActionSilhouettePreset,
    applyLookAtPin,
    guardGarmentCapsuleClipping,
    resolveActiveVrmForwardAxis,
    normalizeActiveVrmForwardAxis,
  });
}
