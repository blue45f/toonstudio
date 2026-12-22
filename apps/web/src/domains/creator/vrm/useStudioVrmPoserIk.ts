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
import {
  BONE_LABELS,
  STUDIO_VRM_IK_NOT_CONVERGED_STATUS,
} from "./studio-vrm-poser-catalogs";
import {
  applyStudioVrmRotationPose,
  categoryForStudioVrmJointHandle,
  createStudioVrmIkPole,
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
      `${BONE_LABELS[effector] ?? effector} IK 폴 선택 · 팔꿈치·무릎이 향할 방향을 조절해요.`,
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
      setJointHandleStatus("실시간 추적·대기 애니메이션·캡처 중에는 관절 핸들을 편집할 수 없어요.");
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
      setJointHandleStatus("IK 목표 또는 폴 좌표가 장면 안전 범위를 벗어나 시작 자세로 되돌렸어요.");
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
      setJointHandleStatus("잠긴 관절이 포함된 손·발 체인은 IK로 움직일 수 없어요. 먼저 해당 관절의 잠금을 해제해 주세요.");
      return null;
    }
    if (footPlantEnabled) {
      const plantedLegBones = (["leftFoot", "rightFoot"] as const).flatMap((plantedFoot) => {
        const plantedChain = STUDIO_VRM_USER_IK_CHAINS[plantedFoot];
        return [plantedChain.upper, plantedChain.lower, plantedChain.end];
      });
      if (plantedLegBones.some((boneName) => lockedPoseBones.includes(boneName))) {
        setJointHandleStatus("양발 고정에 참여하는 다리에 잠긴 관절이 있어요. 다리 잠금을 해제하거나 양발 고정을 꺼 주세요.");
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
        setJointHandleStatus("이 캐릭터의 현재 관절 자세를 읽지 못했어요.");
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
        poleWorld: poleWorldOverride ?? (() => {
          const persistedPole = ikConstraints.find((constraint: StudioVrmIkConstraint) => (
            constraint.effector === effector && constraint.enabled
          ))?.pole;
          const worldPole = persistedPole
            ? studioVrmSceneLocalPointToWorld(coordinateScene, persistedPole)
            : null;
          return worldPole
            ? new THREE.Vector3(worldPole[0], worldPole[1], worldPole[2])
            : createStudioVrmIkPole(currentVrm, effector);
        })(),
        latest: null,
      };
      jointIkTransactionRef.current = transaction;
    } else {
      // 매 move를 직전 preview가 아닌 같은 시작 자세에서 다시 풀어 누적 오차와 관절 뒤집힘을 막는다.
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.targetWorld.copy(targetWorld);
      if (poleWorldOverride) transaction.poleWorld = poleWorldOverride;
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
        setJointHandleStatus("유지 중인 고정점 체인에 잠긴 관절이 있어요. 관절 잠금 또는 고정점 유지를 해제해 주세요.");
        return null;
      }
      const target = studioVrmSceneLocalPointToWorld(coordinateScene, constraint.target);
      const pole = constraint.pole
        ? studioVrmSceneLocalPointToWorld(coordinateScene, constraint.pole)
        : null;
      if (!target || (constraint.pole && !pole)) {
        applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
        transaction.latest = null;
        setJointHandleStatus("유지 중인 고정점의 장면 좌표를 해석하지 못해 IK 계산을 중단했어요.");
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
            poleWorld: transaction.poleWorld,
          },
          baseTranslations: transaction.baseline.translations,
          jointProfile: rigJointProfile,
          fullBodyIk: fullBodyIkEnabled,
          footPlant: {
            enabled: footPlantEnabled,
            floorHeight: rigFloorHeight,
          },
          lockedTargets,
        })
      : solveStudioVrmUserIk(currentVrm, {
          effector,
          targetWorld,
          poleWorld: transaction.poleWorld,
          jointProfile: rigJointProfile,
          fullBodyIk: false,
          footPlant: false,
        });
    if (!result) {
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.latest = null;
      setJointHandleStatus("선택한 손·발의 IK 체인을 계산하지 못했어요. 모델의 휴머노이드 본 구성을 확인해 주세요.");
      return null;
    }
    if (!canCommitStudioVrmIkResult(result)) {
      applyStudioVrmRotationPose(currentVrm, transaction.baseline, bodyScale);
      transaction.latest = null;
      setJointHandleStatus(STUDIO_VRM_IK_NOT_CONVERGED_STATUS);
      return null;
    }

    // 어깨·팔꿈치·무릎 과신전 방지 해부학 클램프를 IK 프리뷰 결과에 즉시 적용한다(#027).
    // 손을 끌 때 IK가 움직이지 않은 무릎까지 펴지 않도록 시작 자세와 같은 관절은 그대로 둔다.
    const anatomicalGuard = clampVrmPoseAnatomicalJoints(result.bones, {
      clampAllHumanoidBones: false,
      untouchedBones: transaction.baseline.bones,
    });
    const guardedResult = anatomicalGuard.wasClamped
      ? { ...result, bones: anatomicalGuard.bones, limited: true }
      : result;

    transaction.latest = guardedResult;
    applyStudioVrmRotationPose(currentVrm, {
      ...guardedResult,
      translations: "translations" in guardedResult
        ? guardedResult.translations
        : transaction.baseline.translations,
    }, bodyScale);
    setJointHandleStatus(
      "constraints" in guardedResult
        ? guardedResult.constraints.length > 1
          ? `다중 체인 ${guardedResult.constraints.length}개를 ${guardedResult.iterations}회 반복 계산 중 · 양발 고정과 활성 ${STUDIO_VRM_USER_IK_CHAINS[effector].kind === "hand" ? "손" : "발"} 목표를 함께 유지해요.`
          : "전신 이동과 활성 IK 체인을 함께 미리 보는 중이에요."
        : guardedResult.clamped
        ? "목표가 팔·다리 길이를 벗어나 도달 가능한 최대 위치에서 미리 보는 중이에요."
        : anatomicalGuard.hyperextensionCount > 0
          ? "어깨, 팔꿈치, 무릎 과신전을 방지해 해부학 안전 범위 안에서 미리 보는 중이에요."
          : guardedResult.limited
            ? "관절 보호 범위 안으로 부드럽게 제한해 미리 보는 중이에요."
            : "IK 자세 미리보기 · 놓으면 한 번만 포즈에 적용돼요.",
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
        status: STUDIO_VRM_IK_NOT_CONVERGED_STATUS,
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
    const persistedTargetWorld = "constraints" in result
      ? result.constraints.find(
          (constraint: { effector: StudioVrmIkEffectorBone; targetWorld: readonly [number, number, number] }) =>
            constraint.effector === effector,
        )?.targetWorld
      : ([
          transaction.targetWorld.x,
          transaction.targetWorld.y,
          transaction.targetWorld.z,
        ] as const);
    const targetLocal = persistedTargetWorld
      ? studioVrmWorldPointToSceneLocal(transaction.coordinateScene, persistedTargetWorld)
      : null;
    const poleLocal = transaction.poleWorld
      ? studioVrmWorldPointToSceneLocal(transaction.coordinateScene, transaction.poleWorld)
      : null;
    if (!targetLocal || (transaction.poleWorld && !poleLocal)) {
      cancelJointIkTransaction({ remountHandles: false });
      setJointHandleStatus("IK 목표를 장면 좌표로 저장하지 못했어요.");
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
      `${BONE_LABELS[effector] ?? effector} IK ${control === "pole" ? "폴 방향" : "목표"} 적용 완료${"constraints" in result ? ` · ${result.constraints.length}개 체인 동시 반영` : ""}${result.clamped ? " · 도달/이동 범위에서 제한됨" : result.limited ? " · 관절 범위에서 제한됨" : ""}`,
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
      setJointHandleStatus("활성 IK 목표를 찾지 못해 폴 방향을 이동할 수 없어요.");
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
        status: "IK 이동을 취소하고 시작 자세로 되돌렸어요.",
      });
    }
    setJointHandleInteracting(false);
  }

  function handleBakeCurrentPoseForManualEditing() {
    const currentVrm = vrmRef.current;
    if (!currentVrm || webcamActive || idleAnimation || isCapturing) return;
    const baked = bakeStudioVrmRuntimePose(currentVrm);
    if (!baked) {
      setJointHandleStatus("현재 자세를 관절 편집값으로 변환하지 못했어요.");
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
    setJointHandleStatus("현재 보이는 자세를 회전 기반 관절 편집값으로 동기화했어요.");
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
    setCustomYOffset(applied.preset.yOffset);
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
