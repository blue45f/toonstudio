/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import {
  useEffect,
  useRef,
  type ChangeEvent,
} from "react";
import * as THREE from "three";

import { getWebtoonPosePresetById } from "../scene-3d/studio-3d-advanced-poses-library";
import {
  POSER_FINGER_BONES,
  type StudioExpressionPreset,
} from "../studio-pose-presets";

import { resolveStudioVrmFingerAuthority } from "./studio-vrm-auto-grip-authority";
import { parseAvatarForgeState } from "./studio-vrm-avatar-forge";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { applyStudioVrmCostumeState } from "./studio-vrm-costume-runtime";
import {
  createStudioVrmExpressionApplyPlan,
} from "./studio-vrm-expression-apply";
import {
  applyStudioVrmGroundBalanceTranslation,
  planStudioVrmGroundBalance,
  sampleStudioVrmGroundBalance,
} from "./studio-vrm-ground-balance";
import { groundBalanceStatusText } from "./studio-vrm-ground-balance-status-text";
import {
  cloneStudioVrmIkConstraints,
  mirrorStudioVrmIkConstraints,
  turnStudioVrmIkConstraints,
} from "./studio-vrm-ik-constraints";
import { jointRotationBlockedText } from "./studio-vrm-joint-rotation-status-text";
import {
  canonicalizeStudioVrmJointAngle,
  clampStudioVrmJointRotation,
} from "./studio-vrm-joint-limits";
import {
  buildStudioVrmPersistentIkSignature,
} from "./studio-vrm-persistent-ik-signature";
import {
  createStudioVrmPhotoPoseApplyPlan,
} from "./studio-vrm-photo-pose-apply";
import {
  settleVrmPhysics,
  countSpringBoneJoints,
} from "./studio-vrm-physics";
import { createStudioVrmPoseApplyPlan, type StudioVrmPoseApplyPlan } from "./studio-vrm-pose-apply";
import { skippedPoseBonesText } from "./studio-vrm-pose-skip-status-text";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import {
  STUDIO_VRM_DIRECT_EDIT_BONES,
  bakeStudioVrmRuntimePose,
  restoreStudioVrmBakedPose,
} from "./studio-vrm-pose-bake";
import { readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";
import {
  clampStudioVrmJointDegrees,
  mirrorStudioVrmFingerRotations,
  mirrorStudioVrmPoseBones,
  straightenStudioVrmUpperBody,
  type StudioVrmPoseMirrorScope,
} from "./studio-vrm-pose-editing";
import { keepStudioVrmPoseClearance, movesStudioVrmLegs, studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import {
  studioVrmaCutClearanceM,
  studioVrmaCutPoseId,
  type StudioVrmaMotionPoseResult,
} from "./studio-vrm-motion-clips";
import {
  naturalizeStudioVrmPose,
} from "./studio-vrm-pose-naturalization";
import {
  EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  cloneStudioVrmPoseTranslations,
  mirrorStudioVrmPoseTranslations,
} from "./studio-vrm-pose-translations";
import {
  BONE_CATEGORIES,
  type ExpressionAction,
} from "./studio-vrm-poser-catalogs";
import {
  resolveStudioVrmPresetFingers,
  findPose,
  findPoseById,
} from "./studio-vrm-poser-helpers";
import type { StudioVrmFingerName } from "./studio-vrm-finger-curl";
import { fitStudioVrmHandPresetEdits } from "./studio-vrm-hand-preset-contact";
import {
  createStudioVrmFingerCurlPose,
  createStudioVrmHandPose,
  mergeStudioVrmFingerCurl,
  type StudioVrmHandPoseType,
} from "./studio-vrm-hand-poses";
import {
  applyExpressionWeightsToVrm,
  d,
  getPoseBoneRotation,
  serializeFullVrmState,
  stripFingerBones,
  applyPoserVisualState,
  type BodyScale,
  type FingerRotationMap,
  type FullVrmState,
  type PoseBoneMap,
} from "./studio-vrm-poser-utils";
import {
  findStudioVrmLightingQuickPreset,
} from "./studio-vrm-poser-ux";
import {
  applyVrmTwoBoneGrip,
  createVrmTwoBoneGripState,
  releaseVrmTwoBoneGripState,
  type VrmTwoBoneGripState,
} from "./studio-vrm-prop-ik";
import {
  createAutoGripFingerOverrides,
} from "./studio-vrm-prop-rig";
import {
  propDefById,
} from "./studio-vrm-props";
import type {
  StudioVrmIkConstraint,
} from "./studio-vrm-scene-document";
import {
  commitStudioVrmFullStateHistoryTransaction,
} from "./studio-vrm-state-history";
import {
  STUDIO_VRM_USER_IK_CHAINS,
} from "./studio-vrm-user-ik";
import {
  mergeWardrobeCostumeVisibility,
} from "./studio-vrm-wardrobe";
import { studioVrmJointName } from "./studio-vrm-joint-i18n";
import { jointStatusText } from "./studio-vrm-joint-status-i18n";
import { convertWebtoonPresetToVrmPoseBones, fitWebtoonPoseToStudioVrm, webtoonPresetClearanceM } from "./studio-vrm-webtoon-preset-adapter";
import {
  listStudioVrmPhotoPoseLowConfidenceBones,
} from "./studio-vrm-photo-pose-confidence";
import { commitStudioVrmPoseCommand } from "./useStudioVrmPoserBroadcast";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";
import type {
  StudioVrmPhotoPoseApplyPayload,
} from "./StudioVrmPhotoPoseScanner";

import type {
  StudioVrmJointHandleBone,
  StudioVrmJointRotationDelta,
  StudioVrmJointRotationPhase,
} from "./StudioVrmJointHandles";
import type { StudioVrmPoserAfterInstall } from "./StudioVrmPoserHost";
import type {
  CustomPose,
  StudioVrmDirectJointRotationTransaction,
} from "./StudioVrmPoserTypes";
import type {
  VRM,
  VRMHumanBoneName,
} from "@pixiv/three-vrm";

export function useStudioVrmPoserPoseEdit(h: StudioVrmPoserAfterInstall) {
  const {
    dialogRef,
    status,
    vrm,
    isCapturing,
    webcamActive,
    idleAnimation,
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
    setActiveCategory,
    jointLimitsEnabled,
    rigJointProfile,
    fullBodyIkEnabled,
    footPlantEnabled,
    rigFloorHeight,
    lockedPoseBones,
    setLockedPoseBones,
    setSelectedViewportPoseBone,
    setSelectedJointHandle,
    setPhotoPoseLowConfidenceBones,
    viewportHandIkEnabled,
    setIsViewportHandIkDragging,
    setActiveExpressionId,
    expressionWeights,
    setExpressionWeights,
    recentPreferencesRuntime,
    bodyRotation,
    setBodyRotation,
    setJointHandleStatus,
    setTurntable,
    fullStateHistoryRef,
    setCanUndo,
    setCanRedo,
    activeModelId,
    bodyScale,
    fingerEdits,
    setFingerEdits,
    effectiveFingerEdits,
    setLighting,
    setLightingTone,
    savedPoses,
    preserveExpression,
    vrmPropItems,
    costumeState,
    costumeMeshes,
    wardrobeState,
    effectivePropRigMetrics,
    wardrobeAutoHide,
    physicsPreview,
    vrmRef, texturePaintRuntimeRef,
    directJointRotationTransactionRef,
    jointIkTransactionRef,
    persistentIkResolvedSignatureRef,
    pendingPersistentIkCommandRef,
    persistentIkReconciling,
    setPersistentIkReconciling,
    persistentIkCaptureIsReady,
    cancelJointIkTransaction,
    captureFullState,
    poseMaterialRuntimeDisabled,
    handleCustomPoseSelect,
  } = h;
  const directRotationTransactionRef = (directJointRotationTransactionRef ?? { current: null }) as {
    current: StudioVrmDirectJointRotationTransaction | null;
  };
  const viewportHandIkTransactionRef = useRef<{
    vrm: VRM;
    boneName: "leftHand" | "rightHand";
    side: "left" | "right";
    chain: readonly VRMHumanBoneName[];
    before: FullVrmState;
    baseline: NonNullable<ReturnType<typeof bakeStudioVrmRuntimePose>>;
    poseTranslations: FullVrmState["poseTranslations"];
    fingerEdits: FingerRotationMap;
    bodyScale: BodyScale;
    handWorldQuaternion: THREE.Quaternion;
    gripState: VrmTwoBoneGripState;
    applied: boolean;
  } | null>(null);

  function restoreViewportHandIkPreview(transaction: NonNullable<
    typeof viewportHandIkTransactionRef.current
  >): void {
    releaseVrmTwoBoneGripState(transaction.gripState);
    applyPoserVisualState(transaction.vrm, {
      bones: restoreStudioVrmBakedPose(transaction.baseline.bones, transaction.before.bones),
      yOffset: transaction.baseline.yOffset,
      poseTranslations: transaction.poseTranslations,
      fingerEdits: transaction.fingerEdits,
      bodyScale: transaction.bodyScale,
    });
  }

  useEffect(() => () => {
    const transaction = viewportHandIkTransactionRef.current;
    viewportHandIkTransactionRef.current = null;
    if (transaction) restoreViewportHandIkPreview(transaction);
  }, []);

  function isPoseBoneAvailable(bone: VRMHumanBoneName): boolean {
    const humanoid = vrmRef.current?.humanoid;
    return !humanoid || Boolean(humanoid.getNormalizedBoneNode(bone));
  }

  function handlePoseSelect(poseId: string) {
    const pose = findPose(poseId);
    const strippedBones = stripFingerBones(pose.bones);
    const hands = h.poseHandPolicyRef?.current;
    const poseFingers = resolveStudioVrmPresetFingers(vrmRef.current ?? vrm, pose, { lockedBones: lockedPoseBones, keptHands: hands?.keptHands });
    const nextTranslations = cloneStudioVrmPoseTranslations(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
    const before = captureFullState();
    const presetPlan = createStudioVrmPoseApplyPlan({
      currentBones: customBones,
      currentFingerEdits: fingerEdits,
      incomingBones: strippedBones,
      ...(Object.keys(poseFingers).length > 0 ? { incomingFingerEdits: poseFingers } : {}),
      lockedBones: lockedPoseBones,
      isBoneAvailable: isPoseBoneAvailable,
      clampRotation: jointLimitsEnabled
        ? (bone, axisIndex, radians) => d(clampStudioVrmJointDegrees(
            bone,
            axisIndex,
            THREE.MathUtils.radToDeg(radians),
          ))
        : undefined,
    });
    const plan = { ...presetPlan, bones: retargetStudioVrmPresetPose(vrmRef.current, presetPlan.bones, presetPlan.appliedBodyBones) };
    plan.bones = fitStudioVrmPresetToBody(vrmRef.current, pose, plan, { lockedBones: lockedPoseBones });
    const nextYOffset = studioVrmPoseHeightOnFloor(vrmRef.current, plan, { floorHeight: rigFloorHeight, clearanceM: pose.clearanceM });
    const after = serializeFullVrmState({
      ...before,
      poseId,
      bones: plan.bones,
      fingerOverrides: plan.fingerEdits,
      yOffset: nextYOffset,
      poseTranslations: nextTranslations,
      ...(preserveExpression
        ? {}
        : { expressionId: "neutral", expressionWeights: {} }),
    });
    hands?.recordPreset(plan.fingerEdits, plan.appliedFingerBones);
    commitStudioVrmPoseCommand(h, before, after, { releasesPins: true });
    setCustomYOffset(nextYOffset);
    setPoseTranslations(nextTranslations);
    if (!preserveExpression) {
      setExpressionWeights({});
      setActiveExpressionId("neutral");
    }
    // `saveStudioVrmRecentPoses` remains only as an explicit legacy import/test seam in the pure
    // UX module. The product path records this selection through SQLite/OPFS.
    recentPreferencesRuntime.rememberPose(poseId);
    if (vrmRef.current) {
      applyExpressionWeightsToVrm(
        vrmRef.current,
        preserveExpression ? expressionWeights : {},
      );
    }
    reportSkippedPoseBones(plan);
  }

  function reportSkippedPoseBones(plan: StudioVrmPoseApplyPlan): void {
    const message = skippedPoseBonesText(plan);
    if (message) setJointHandleStatus(message);
  }

  /** 데생 인형에서 옮긴 자세를 기존 프리셋과 같은 명령으로 VRM에 입힌다. 자세가 정하지 않는 관절은 기본 자세로 되돌린다. */
  function selectMannequinPose({ poseId, incomingBones, clearanceM, fit }: {
    readonly poseId: string;
    readonly incomingBones: PoseBoneMap;
    readonly clearanceM: number;
    readonly fit: (vrm: VRM, pose: { readonly bones: PoseBoneMap; readonly fingerEdits: FingerRotationMap }) => PoseBoneMap;
  }): void {
    const currentVrm = vrmRef.current ?? vrm;
    if (!currentVrm) return;
    const before = captureFullState();
    const plan = createStudioVrmPoseApplyPlan({
      currentBones: Object.fromEntries(
        Object.entries(customBones).filter(([bone]) => (lockedPoseBones as readonly string[]).includes(bone)),
      ),
      currentFingerEdits: fingerEdits,
      incomingBones,
      lockedBones: lockedPoseBones,
      isBoneAvailable: isPoseBoneAvailable,
    });
    const bones = fit(currentVrm, {
      bones: retargetStudioVrmPresetPose(currentVrm, plan.bones, plan.appliedBodyBones), fingerEdits,
    });
    const yOffset = studioVrmPoseHeightOnFloor(currentVrm, { bones, fingerEdits, poseTranslations: before.poseTranslations }, {
      floorHeight: rigFloorHeight, clearanceM,
    });
    commitStudioVrmPoseCommand(h, before, serializeFullVrmState({ ...before, poseId, bones, yOffset }), { releasesPins: true });
    setCustomYOffset(yOffset);
    reportSkippedPoseBones(plan);
  }

  function handleWebtoonPoseSelect(presetId: string): void {
    const preset = getWebtoonPosePresetById(presetId);
    if (!preset) return;
    selectMannequinPose({
      poseId: `webtoon-${preset.id}`,
      incomingBones: convertWebtoonPresetToVrmPoseBones(preset),
      clearanceM: webtoonPresetClearanceM(preset),
      fit: (currentVrm, pose) => fitWebtoonPoseToStudioVrm(currentVrm, preset, pose, lockedPoseBones),
    });
  }

  function handleMotionClipSelect({ clip, cutIndex, bones, clearanceM }: StudioVrmaMotionPoseResult): void {
    selectMannequinPose({
      poseId: studioVrmaCutPoseId(clip.id, cutIndex),
      incomingBones: bones,
      clearanceM,
      fit: (currentVrm, pose) => (
        clip.twoFooted && clearanceM === 0
          ? restStudioVrmBodyOnFloor(currentVrm, pose, lockedPoseBones, { standing: true })
          : pose.bones
      ),
    });
  }

  function handleResetActivePose(): void {
    if (activePoseId.startsWith("custom-")) {
      const savedPose = savedPoses.find((pose: CustomPose) => pose.id === activePoseId);
      if (savedPose) handleCustomPoseSelect(savedPose);
      return;
    }
    const preset = findPoseById(activePoseId);
    if (preset) handlePoseSelect(preset.id);
  }

  function rememberCharacterSelection(modelId: string) {
    recentPreferencesRuntime.rememberCharacter(modelId);
  }

  function handlePhotoPoseApply(payload: StudioVrmPhotoPoseApplyPayload) {
    const currentVrm = vrmRef.current;
    if (
      !currentVrm
      || poseMaterialRuntimeDisabled
      || pendingPersistentIkCommandRef.current
      || jointIkTransactionRef.current
    ) return false;
    if (payload.yOffset !== undefined && !Number.isFinite(payload.yOffset)) return false;

    const before = captureFullState();
    const plan = createStudioVrmPhotoPoseApplyPlan({
      currentBones: customBones,
      currentFingerEdits: fingerEdits,
      scannedBones: payload.bones,
      scannedFingerEdits: payload.fingerEdits,
      lockedBones: lockedPoseBones,
      isBoneAvailable: (bone) => Boolean(currentVrm.humanoid?.getNormalizedBoneNode(bone)),
      modelFacesBack: vrmBonesFaceBack(currentVrm),
      clampRotation: jointLimitsEnabled
        ? (bone, axisIndex, radians) => d(clampStudioVrmJointDegrees(
            bone,
            axisIndex,
            THREE.MathUtils.radToDeg(radians),
          ))
        : undefined,
    });
    if (plan.appliedBodyBones.length === 0 && plan.appliedFingerBones.length === 0) {
      setJointHandleStatus(jointStatusText("photoNoJoints"));
      return false;
    }

    const poseId = "photo-scan";
    const { poseTranslations } = before;
    const nextYOffset = payload.yOffset ?? studioVrmPoseHeightOnFloor(currentVrm, {
      bones: plan.bones, fingerEdits: plan.fingerEdits, poseTranslations,
    }, {
      floorHeight: movesStudioVrmLegs(plan.appliedBodyBones) ? rigFloorHeight : before.yOffset
        - studioVrmPoseHeightOnFloor(currentVrm, { bones: customBones, fingerEdits: effectiveFingerEdits, poseTranslations }),
    });
    const after = serializeFullVrmState({
      ...before,
      poseId,
      bones: plan.bones,
      fingerOverrides: plan.fingerEdits,
      yOffset: nextYOffset,
    });
    const candidateSignature = buildStudioVrmPersistentIkSignature({
      modelId: activeModelId,
      bones: plan.bones,
      fingerEdits: plan.fingerEdits,
      yOffset: after.yOffset,
      translations: after.poseTranslations,
      bodyRotation: after.bodyRotation,
      bodyScale: after.bodyScale ?? bodyScale,
      proportions: parseAvatarForgeState(after.avatarForge).proportions,
      constraints: after.ikConstraints,
      lockedPoseBones,
      jointProfile: rigJointProfile,
      fullBodyIk: fullBodyIkEnabled,
      footPlant: footPlantEnabled,
      floorHeight: rigFloorHeight,
    });
    if (
      after.ikConstraints.some((constraint) => constraint.enabled && constraint.locked)
      && persistentIkResolvedSignatureRef.current !== candidateSignature
    ) {
      pendingPersistentIkCommandRef.current = {
        before,
        candidateAfter: after,
        inputSignature: candidateSignature,
        historyGeneration: fullStateHistoryRef.current.generation,
        releasesPins: true,
      };
      setPersistentIkReconciling(true);
    } else {
      const nextHistory = commitStudioVrmFullStateHistoryTransaction(
        fullStateHistoryRef.current,
        before,
        after,
        activeModelId,
      );
      fullStateHistoryRef.current = nextHistory;
      setCanUndo(nextHistory.index > 0);
      setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    }

    setActivePoseId(poseId);
    setCustomBones(plan.bones);
    setFingerEdits(plan.fingerEdits);
    setCustomYOffset(nextYOffset);
    const nextEffectiveFingers = resolveStudioVrmFingerAuthority(
      plan.fingerEdits,
      createAutoGripFingerOverrides(
        vrmPropItems,
        propDefById,
        effectivePropRigMetrics,
      ),
    );
    applyPoserVisualState(currentVrm, {
      bones: plan.bones,
      yOffset: nextYOffset,
      poseTranslations,
      fingerEdits: nextEffectiveFingers,
      bodyScale,
    });
    const photoPoseLowConfidenceHighlightBones =
      listStudioVrmPhotoPoseLowConfidenceBones(payload.confidence);
    setJointHandleStatus(
      [
        payload.detectedHandSides.length > 0
          ? jointStatusText("photoAppliedWithFingers", {
            count: plan.appliedBodyBones.length, fingers: plan.appliedFingerBones.length,
          })
          : jointStatusText("photoApplied", { count: plan.appliedBodyBones.length }),
        photoPoseLowConfidenceHighlightBones.length > 0
          && jointStatusText("photoLowConfidence", { count: photoPoseLowConfidenceHighlightBones.length }),
      ].filter(Boolean).join(" "),
    );
    setPhotoPoseLowConfidenceBones(photoPoseLowConfidenceHighlightBones);
    return true;
  }

  function applyLightingQuickPreset(presetId: string) {
    const preset = findStudioVrmLightingQuickPreset(presetId);
    setLighting({
      intensity: preset.intensity,
      colorTemp: preset.colorTemp,
      directionDeg: preset.directionDeg,
    });
    if (preset.tone) setLightingTone(preset.tone);
  }

  // 포즈 좌우 반전 — 전체뿐 아니라 팔/다리만 교환해 포즈 믹서처럼 사용할 수 있다.
  // 회전은 lock-aware plan으로 잠긴 관절을 유지하고, 이동/IK 제약은 기존처럼 미러한다.
  function handleMirrorPose(scope: StudioVrmPoseMirrorScope = "all") {
    if (!vrm) return;
    const mirroredBones = mirrorStudioVrmPoseBones(customBones, scope);
    const mirroredFingers = mirrorStudioVrmFingerRotations(fingerEdits, scope);
    const mirroredTranslations = mirrorStudioVrmPoseTranslations(poseTranslations, scope);
    // 몸을 기준으로 좌우를 바꾼다. 돌아선 캐릭터를 화면 기준으로 뒤집으면 손이 닿지 않는 뒤쪽에 고정된다.
    const facingFront = turnStudioVrmIkConstraints(ikConstraints, -bodyRotation, poseTranslations.root);
    const mirroredConstraints = turnStudioVrmIkConstraints(
      mirrorStudioVrmIkConstraints(facingFront, scope), bodyRotation, mirroredTranslations.root,
    );
    const before = captureFullState();
    const plan = createStudioVrmPoseApplyPlan({
      currentBones: customBones,
      currentFingerEdits: fingerEdits,
      incomingBones: mirroredBones,
      incomingFingerEdits: mirroredFingers,
      lockedBones: lockedPoseBones,
      isBoneAvailable: isPoseBoneAvailable,
      clampRotation: jointLimitsEnabled
        ? (bone, axisIndex, radians) => d(clampStudioVrmJointDegrees(
            bone,
            axisIndex,
            THREE.MathUtils.radToDeg(radians),
          ))
        : undefined,
    });
    const after = keepStudioVrmPoseClearance(vrm, before, serializeFullVrmState({
      ...before,
      bones: plan.bones,
      fingerOverrides: plan.fingerEdits,
      poseTranslations: mirroredTranslations,
      ikConstraints: mirroredConstraints,
    }));
    commitStudioVrmPoseCommand(h, before, after);
    setCustomYOffset(after.yOffset);
    setPoseTranslations(mirroredTranslations);
    setIkConstraints(mirroredConstraints);
    if (plan.skippedLocked.length > 0) {
      setJointHandleStatus(
        jointStatusText("mirroredKeepingLocked", { count: plan.skippedLocked.length }),
      );
    }
  }

  function commitIkConstraintSettings(
    nextConstraints: readonly StudioVrmIkConstraint[],
    statusMessage: string,
  ) {
    cancelJointIkTransaction({ restoreBaseline: false });
    const before = captureFullState();
    const canonical = cloneStudioVrmIkConstraints(nextConstraints);
    const after = serializeFullVrmState({ ...before, ikConstraints: canonical });
    const candidateSignature = buildStudioVrmPersistentIkSignature({
      modelId: activeModelId,
      bones: before.bones,
      fingerEdits: before.fingerOverrides ?? {},
      yOffset: before.yOffset,
      translations: before.poseTranslations,
      bodyRotation: before.bodyRotation,
      bodyScale: before.bodyScale ?? bodyScale,
      proportions: parseAvatarForgeState(before.avatarForge).proportions,
      constraints: canonical,
      lockedPoseBones,
      jointProfile: rigJointProfile,
      fullBodyIk: fullBodyIkEnabled,
      footPlant: footPlantEnabled,
      floorHeight: rigFloorHeight,
    });
    if (
      canonical.some((constraint) => constraint.enabled && constraint.locked)
      && persistentIkResolvedSignatureRef.current !== candidateSignature
    ) {
      pendingPersistentIkCommandRef.current = {
        before,
        candidateAfter: after,
        inputSignature: candidateSignature,
        historyGeneration: fullStateHistoryRef.current.generation,
      };
      setPersistentIkReconciling(true);
    } else {
      const nextHistory = commitStudioVrmFullStateHistoryTransaction(
        fullStateHistoryRef.current,
        before,
        after,
        activeModelId,
      );
      fullStateHistoryRef.current = nextHistory;
      setCanUndo(nextHistory.index > 0);
      setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    }
    setIkConstraints(canonical);
    setJointHandleStatus(statusMessage);
  }

  function handleStraightenUpperBody() {
    if (!vrm) return;
    const straightenedBones = straightenStudioVrmUpperBody(customBones);
    const before = captureFullState();
    // 몸통을 0°로 되돌릴 뿐이라 한계를 넘을 일이 없다. 한계를 걸면 건드리지 않은 팔다리가 잘린다.
    const plan = createStudioVrmPoseApplyPlan({
      currentBones: customBones,
      currentFingerEdits: fingerEdits,
      incomingBones: straightenedBones,
      lockedBones: lockedPoseBones,
      isBoneAvailable: isPoseBoneAvailable,
    });
    const after = keepStudioVrmPoseClearance(vrm, before, serializeFullVrmState({
      ...before,
      bones: plan.bones,
      fingerOverrides: plan.fingerEdits,
    }));
    commitStudioVrmPoseCommand(h, before, after);
    setCustomYOffset(after.yOffset);
    if (plan.skippedLocked.length > 0) {
      setJointHandleStatus(
        jointStatusText("straightenedKeepingLocked", { count: plan.skippedLocked.length }),
      );
    }
  }

  function handleNaturalizePose() {
    const currentVrm = vrmRef.current ?? vrm;
    if (!currentVrm) return;
    if (isCapturing || webcamActive || idleAnimation) {
      setJointHandleStatus(
        jointStatusText("naturalizeBusy"),
      );
      return;
    }
    const directRotation = directRotationTransactionRef.current;
    if (directRotation) {
      restoreDirectJointRotationTransaction(
        directRotation,
        jointStatusText("naturalizeAfterRotation"),
      );
    }
    if (jointIkTransactionRef.current) {
      cancelJointIkTransaction({
        status: jointStatusText("naturalizeAfterIk"),
      });
    }

    const baked = bakeStudioVrmRuntimePose(currentVrm, STUDIO_VRM_DIRECT_EDIT_BONES);
    if (!baked) {
      setJointHandleStatus(jointStatusText("poseUnreadable"));
      return;
    }
    const naturalized = naturalizeStudioVrmPose({
      bones: restoreStudioVrmBakedPose(baked.bones, customBones),
      lockedBones: lockedPoseBones,
      modelFacesBack: vrmBonesFaceBack(currentVrm),
    });
    const invalidSummary = naturalized.skippedInvalid.length > 0
      && jointStatusText("unreadableSkipped", { count: naturalized.skippedInvalid.length });
    if (naturalized.changedBones.length === 0) {
      setJointHandleStatus([jointStatusText("naturalizeUnneeded"), invalidSummary].filter(Boolean).join(" "));
      return;
    }

    const before = captureFullState();
    const plan = createStudioVrmPoseApplyPlan({
      currentBones: customBones,
      currentFingerEdits: fingerEdits,
      incomingBones: naturalized.bones,
      lockedBones: lockedPoseBones,
      isBoneAvailable: (bone) => {
        const humanoid = currentVrm.humanoid;
        return Boolean(humanoid?.getNormalizedBoneNode(bone));
      },
    });
    const after = keepStudioVrmPoseClearance(currentVrm, before, serializeFullVrmState({
      ...before,
      poseId: "manual-pose",
      bones: plan.bones,
      fingerOverrides: plan.fingerEdits,
      yOffset: baked.yOffset,
    }));
    commitStudioVrmPoseCommand(h, before, after);
    setCustomYOffset(after.yOffset);

    setJointHandleStatus([
      jointStatusText("naturalized", { count: naturalized.changedBones.length }),
      plan.skippedLocked.length > 0 && jointStatusText("lockedKept", { count: plan.skippedLocked.length }),
      invalidSummary,
    ].filter(Boolean).join(" "));
  }

  function handleGroundAndBalancePose() {
    const currentVrm = vrmRef.current ?? vrm;
    if (!currentVrm) return;
    if (isCapturing || webcamActive || idleAnimation) {
      setJointHandleStatus(
        jointStatusText("balanceBusy"),
      );
      return;
    }
    const directRotation = directRotationTransactionRef.current;
    if (directRotation) {
      restoreDirectJointRotationTransaction(
        directRotation,
        jointStatusText("balanceAfterRotation"),
      );
    }
    if (jointIkTransactionRef.current) {
      cancelJointIkTransaction({
        status: jointStatusText("balanceAfterIk"),
      });
    }

    const sample = sampleStudioVrmGroundBalance(currentVrm);
    const balancePlan = sample
      ? planStudioVrmGroundBalance(sample, rigFloorHeight)
      : null;
    if (!balancePlan) {
      setJointHandleStatus(
        jointStatusText("balanceUnreadable"),
      );
      return;
    }

    const before = captureFullState();
    const balanceTranslation = applyStudioVrmGroundBalanceTranslation(
      currentVrm.scene,
      before.poseTranslations,
      balancePlan.correctionWorld,
    );
    if (!balanceTranslation) {
      setJointHandleStatus(jointStatusText("balanceUnsafe"));
      return;
    }

    const nextYOffset = THREE.MathUtils.clamp(
      before.yOffset + balancePlan.floorDeltaM,
      -10,
      10,
    );
    const floorAppliedM = nextYOffset - before.yOffset;
    const balanceAppliedM = Math.hypot(
      balanceTranslation.appliedWorld[0],
      balanceTranslation.appliedWorld[2],
    );
    const status = groundBalanceStatusText({
      floorM: floorAppliedM, balanceM: balanceAppliedM, limited: balanceTranslation.limited, balanced: balancePlan.balanced,
    });
    if (Math.abs(floorAppliedM) <= 1e-5 && balanceAppliedM <= 1e-5) {
      setJointHandleStatus(status);
      return;
    }

    const nextTranslations = cloneStudioVrmPoseTranslations(balanceTranslation.translations);
    const nextBones = stripFingerBones(before.bones);
    const nextFingerEdits = { ...(before.fingerOverrides ?? fingerEdits) };
    const nextBodyScale = { ...(before.bodyScale ?? bodyScale) };
    const after = serializeFullVrmState({
      ...before,
      poseId: "grounded-balanced-pose",
      bones: nextBones,
      yOffset: nextYOffset,
      poseTranslations: nextTranslations,
      fingerOverrides: nextFingerEdits,
      bodyScale: nextBodyScale,
    });
    commitStudioVrmPoseCommand(h, before, after);
    setCustomYOffset(nextYOffset);
    setPoseTranslations(nextTranslations);

    setJointHandleStatus(status);
  }

  function togglePoseBoneLock(boneName: VRMHumanBoneName) {
    const directRotation = directRotationTransactionRef.current;
    if (directRotation) {
      restoreDirectJointRotationTransaction(
        directRotation,
        jointStatusText("lockAfterRotation"),
      );
    }
    if (jointIkTransactionRef.current) {
      cancelJointIkTransaction({ status: jointStatusText("lockAfterIk") });
    }
    if (!lockedPoseBones.includes(boneName)) {
      const conflictsWithPin = ikConstraints.some((constraint: StudioVrmIkConstraint) => {
        if (!constraint.enabled || !constraint.locked) return false;
        const chain = STUDIO_VRM_USER_IK_CHAINS[constraint.effector];
        return [chain.upper, chain.lower, chain.end].includes(boneName);
      });
      if (conflictsWithPin) {
        setJointHandleStatus(jointStatusText("usedByPin"));
        return;
      }
    }
    setLockedPoseBones((current) =>
      current.includes(boneName)
        ? current.filter((candidate: string) => candidate !== boneName)
        : [...current, boneName]
    );
  }

  function selectViewportPoseBone(boneName: VRMHumanBoneName) {
    setSelectedViewportPoseBone(boneName);
    const category = BONE_CATEGORIES.find((candidate) => candidate.bones.includes(boneName));
    if (category) setActiveCategory(category.id);
    requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector(`[data-vrm-pose-bone="${boneName}"]`)
        ?.scrollIntoView({ block: "nearest" });
    });
  }

  function restoreDirectJointRotationTransaction(
    transaction: StudioVrmDirectJointRotationTransaction,
    statusMessage: string,
  ) {
    directRotationTransactionRef.current = null;
    setActivePoseId(transaction.originalPoseId);
    setCustomBones(transaction.before.bones);
    setCustomYOffset(transaction.before.yOffset);
    setPoseTranslations(cloneStudioVrmPoseTranslations(transaction.before.poseTranslations));
    setFingerEdits(transaction.before.fingerOverrides ?? {});
    if (vrmRef.current === transaction.vrm) {
      applyPoserVisualState(transaction.vrm, {
        bones: transaction.before.bones,
        yOffset: transaction.before.yOffset,
        poseTranslations: transaction.before.poseTranslations,
        fingerEdits: transaction.before.fingerOverrides ?? {},
        bodyScale: transaction.before.bodyScale ?? bodyScale,
      });
    }
    setJointHandleStatus(statusMessage);
  }

  function handleViewportJointRotationGesture(
    boneName: StudioVrmJointHandleBone,
    deltaDegrees: StudioVrmJointRotationDelta,
    phase: StudioVrmJointRotationPhase,
  ) {
    const currentVrm = vrmRef.current;
    if (phase === "cancel") {
      const transaction = directRotationTransactionRef.current;
      if (transaction?.bone === boneName) {
        restoreDirectJointRotationTransaction(
          transaction,
          jointStatusText("rotationCanceled", { joint: studioVrmJointName(boneName) }),
        );
      }
      return;
    }

    if (phase === "start") {
      const previous = directRotationTransactionRef.current;
      if (previous) {
        restoreDirectJointRotationTransaction(
          previous,
          jointStatusText("rotationSwitched"),
        );
      }
      if (!currentVrm) return;
      const blocked = jointRotationBlockedText({
        webcamActive, idleAnimation, isCapturing, persistentIkReconciling,
        movingLimb: Boolean(jointIkTransactionRef.current),
        pinsInPlace: typeof persistentIkCaptureIsReady !== "function" || persistentIkCaptureIsReady(),
      });
      if (blocked) {
        setJointHandleStatus(blocked);
        return;
      }
      if (lockedPoseBones.includes(boneName)) {
        setJointHandleStatus(jointStatusText("jointLocked", { joint: studioVrmJointName(boneName) }));
        return;
      }
      const node = currentVrm.humanoid?.getNormalizedBoneNode(boneName);
      if (!node) {
        setJointHandleStatus(jointStatusText("jointMissing"));
        return;
      }
      const conflictingPin = ikConstraints.find((constraint: StudioVrmIkConstraint) => {
        if (!constraint.enabled || !constraint.locked) return false;
        const chain = STUDIO_VRM_USER_IK_CHAINS[constraint.effector];
        return [chain.upper, chain.lower, chain.end].includes(boneName);
      });
      if (conflictingPin) {
        setJointHandleStatus(
          jointStatusText("usedByPin"),
        );
        return;
      }
      const baked = bakeStudioVrmRuntimePose(currentVrm, STUDIO_VRM_DIRECT_EDIT_BONES);
      if (!baked) {
        setJointHandleStatus(jointStatusText("rotationUnreadable"));
        return;
      }
      const baselineBones: PoseBoneMap = {
        ...customBones,
        ...restoreStudioVrmBakedPose(baked.bones, customBones),
      };
      const baselineRotation = getPoseBoneRotation(baselineBones[boneName]);
      const before = captureFullState();
      directRotationTransactionRef.current = {
        vrm: currentVrm,
        bone: boneName,
        before,
        originalPoseId: activePoseId,
        baselineBones,
        baselineRotation: [...baselineRotation],
        latestBones: baselineBones,
        latestRotation: [...baselineRotation],
        didPreview: false,
      };
      setSelectedJointHandle?.(boneName);
      setSelectedViewportPoseBone(boneName);
      const category = BONE_CATEGORIES.find((candidate) => candidate.bones.includes(boneName));
      if (category) setActiveCategory(category.id);
      setTurntable(false);
      setJointHandleStatus(
        jointStatusText("rotationStarted", { joint: studioVrmJointName(boneName) }),
      );
      return;
    }

    const transaction = directRotationTransactionRef.current;
    if (!transaction || transaction.bone !== boneName || transaction.vrm !== currentVrm) return;
    if (!deltaDegrees.every(Number.isFinite)) {
      restoreDirectJointRotationTransaction(transaction, jointStatusText("rotationInvalid"));
      return;
    }

    if (phase === "move") {
      const requestedRotation = transaction.baselineRotation.map((value, index) => (
        value + THREE.MathUtils.degToRad(deltaDegrees[index] ?? 0)
      )) as [number, number, number];
      const nextRotation = jointLimitsEnabled
        ? clampStudioVrmJointRotation(boneName, requestedRotation, {
            modelFacesBack: vrmBonesFaceBack(currentVrm),
            from: transaction.baselineRotation,
          })
        : requestedRotation;
      const nextBones: PoseBoneMap = {
        ...transaction.baselineBones,
        [boneName]: { rotation: [...nextRotation] },
      };
      transaction.latestBones = nextBones;
      transaction.latestRotation = [...nextRotation];
      transaction.didPreview = true;
      setActivePoseId("manual-pose");
      setCustomBones(nextBones);
      applyPoserVisualState(transaction.vrm, {
        bones: nextBones,
        yOffset: transaction.before.yOffset,
        poseTranslations: transaction.before.poseTranslations,
        fingerEdits: transaction.before.fingerOverrides ?? {},
        bodyScale: transaction.before.bodyScale ?? bodyScale,
      });
      // 180°를 넘기면 같은 방향이 -180°부터 이어지므로, 한계가 덜어 낸 각도는 한 바퀴를 뺀 차이로 잰다.
      const withheld = nextRotation.map((value, index) => (
        canonicalizeStudioVrmJointAngle(value - requestedRotation[index])
      ));
      const renderedDelta = withheld.map((value, index) => Math.round(
        (deltaDegrees[index] ?? 0) + THREE.MathUtils.radToDeg(value),
      ));
      const limited = withheld.some((value) => Math.abs(value) > 1e-5);
      setJointHandleStatus(
        jointStatusText(limited ? "rotatingLimited" : "rotating", {
          joint: studioVrmJointName(boneName), x: renderedDelta[0]!, y: renderedDelta[1]!, z: renderedDelta[2]!,
        }),
      );
      return;
    }

    if (phase !== "end") return;
    directRotationTransactionRef.current = null;
    if (!transaction.didPreview) return;
    const after = serializeFullVrmState({
      ...transaction.before,
      poseId: "manual-pose",
      bones: transaction.latestBones,
    });
    const candidateSignature = buildStudioVrmPersistentIkSignature({
      modelId: activeModelId,
      bones: transaction.latestBones,
      fingerEdits: after.fingerOverrides ?? {},
      yOffset: after.yOffset,
      translations: after.poseTranslations,
      bodyRotation: after.bodyRotation,
      bodyScale: after.bodyScale ?? bodyScale,
      proportions: parseAvatarForgeState(after.avatarForge).proportions,
      constraints: after.ikConstraints,
      lockedPoseBones,
      jointProfile: rigJointProfile,
      fullBodyIk: fullBodyIkEnabled,
      footPlant: footPlantEnabled,
      floorHeight: rigFloorHeight,
    });
    const needsPersistentIkReconcile = after.ikConstraints.some((constraint) => (
      constraint.enabled && constraint.locked
    )) && persistentIkResolvedSignatureRef.current !== candidateSignature;

    if (needsPersistentIkReconcile) {
      pendingPersistentIkCommandRef.current = {
        before: transaction.before,
        candidateAfter: after,
        inputSignature: candidateSignature,
        historyGeneration: fullStateHistoryRef.current.generation,
      };
      setPersistentIkReconciling(true);
    } else {
      const nextHistory = commitStudioVrmFullStateHistoryTransaction(
        fullStateHistoryRef.current,
        transaction.before,
        after,
        activeModelId,
      );
      fullStateHistoryRef.current = nextHistory;
      setCanUndo(nextHistory.index > 0);
      setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    }

    setActivePoseId("manual-pose");
    setCustomBones(transaction.latestBones);
    applyPoserVisualState(transaction.vrm, {
      bones: transaction.latestBones,
      yOffset: after.yOffset,
      poseTranslations: after.poseTranslations,
      fingerEdits: after.fingerOverrides ?? fingerEdits,
      bodyScale: after.bodyScale ?? bodyScale,
    });
    setJointHandleStatus(
      jointStatusText(needsPersistentIkReconcile ? "rotatedRepinning" : "rotated", { joint: studioVrmJointName(boneName) }),
    );
  }

  function handleViewportHandIkDrag(
    boneName: VRMHumanBoneName,
    target: readonly [number, number, number],
    phase: "start" | "move" | "end" | "cancel",
  ) {
    const activeTransaction = viewportHandIkTransactionRef.current;
    const cancelActiveTransaction = (message?: string) => {
      const transaction = viewportHandIkTransactionRef.current;
      viewportHandIkTransactionRef.current = null;
      setIsViewportHandIkDragging(false);
      if (transaction) restoreViewportHandIkPreview(transaction);
      if (message) setJointHandleStatus(message);
    };

    if (phase === "cancel") {
      if (!activeTransaction || activeTransaction.boneName === boneName) {
        cancelActiveTransaction(jointStatusText("handCanceled"));
      }
      return;
    }

    const currentVrm = vrmRef.current;
    const validBone = boneName === "leftHand" || boneName === "rightHand";
    const validTarget = target.every((value) => Number.isFinite(value) && Math.abs(value) <= 100);
    if (!currentVrm || !viewportHandIkEnabled || !validBone || !validTarget) {
      if (phase === "end" || activeTransaction) {
        cancelActiveTransaction(jointStatusText("handTargetInvalid"));
      }
      return;
    }

    const handBone = boneName as "leftHand" | "rightHand";
    const side = handBone === "leftHand" ? "left" : "right";
    const chain = [
      `${side}UpperArm`,
      `${side}LowerArm`,
      `${side}Hand`,
    ] as const satisfies readonly VRMHumanBoneName[];
    if (chain.some((chainBone) => lockedPoseBones.includes(chainBone))) {
      if (phase === "end" || activeTransaction) cancelActiveTransaction();
      setJointHandleStatus(jointStatusText("handLocked"));
      return;
    }

    let transaction = activeTransaction;
    if (phase === "start") {
      if (transaction) {
        restoreViewportHandIkPreview(transaction);
        viewportHandIkTransactionRef.current = null;
      }
      if (jointIkTransactionRef.current) {
        cancelJointIkTransaction({
          status: jointStatusText("handAfterIk"),
        });
      }
      const baseline = bakeStudioVrmRuntimePose(currentVrm, STUDIO_VRM_DIRECT_EDIT_BONES);
      const handNode = currentVrm.humanoid?.getNormalizedBoneNode(handBone);
      if (!baseline || !handNode) {
        setIsViewportHandIkDragging(false);
        setJointHandleStatus(jointStatusText("handStartUnreadable"));
        return;
      }
      currentVrm.scene.updateMatrixWorld(true);
      const handWorldQuaternion = handNode.getWorldQuaternion(new THREE.Quaternion()).normalize();
      if (![
        handWorldQuaternion.x,
        handWorldQuaternion.y,
        handWorldQuaternion.z,
        handWorldQuaternion.w,
      ].every(Number.isFinite)) {
        setIsViewportHandIkDragging(false);
        setJointHandleStatus(jointStatusText("handPalmUnreadable"));
        return;
      }
      const before = captureFullState();
      transaction = {
        vrm: currentVrm,
        boneName: handBone,
        side,
        chain,
        before,
        baseline,
        poseTranslations: cloneStudioVrmPoseTranslations(before.poseTranslations),
        fingerEdits: { ...(before.fingerOverrides ?? fingerEdits) },
        bodyScale: { ...(before.bodyScale ?? bodyScale) },
        handWorldQuaternion,
        gripState: createVrmTwoBoneGripState(),
        applied: false,
      };
      viewportHandIkTransactionRef.current = transaction;
      setIsViewportHandIkDragging(true);
      setTurntable(false);
    }

    if (
      !transaction
      || transaction.vrm !== currentVrm
      || transaction.boneName !== handBone
      || transaction.side !== side
    ) {
      if (phase === "end") cancelActiveTransaction();
      return;
    }

    const applied = applyVrmTwoBoneGrip(
      currentVrm,
      side,
      new THREE.Vector3(target[0], target[1], target[2]),
      1,
      undefined,
      {
        state: transaction.gripState,
        targetQuaternion: transaction.handWorldQuaternion,
      },
    );
    transaction.applied = transaction.applied || applied;
    if (phase !== "end") return;

    setIsViewportHandIkDragging(false);
    if (!transaction.applied || !applied) {
      cancelActiveTransaction(jointStatusText("handUnreachable"));
      return;
    }

    const baked = bakeStudioVrmRuntimePose(currentVrm, transaction.chain);
    if (!baked) {
      cancelActiveTransaction(jointStatusText("handResultUnreadable"));
      return;
    }

    const nextBones: PoseBoneMap = { ...transaction.before.bones };
    const solvedBones = restoreStudioVrmBakedPose(baked.bones, transaction.before.bones);
    const startBones = restoreStudioVrmBakedPose(transaction.baseline.bones, transaction.before.bones);
    const modelFacesBack = vrmBonesFaceBack(currentVrm);
    for (const chainBone of transaction.chain) {
      const rotation = solvedBones[chainBone]?.rotation;
      if (!rotation) {
        cancelActiveTransaction(jointStatusText("handArmIncomplete"));
        return;
      }
      nextBones[chainBone] = {
        rotation: jointLimitsEnabled
          ? clampStudioVrmJointRotation(chainBone, rotation, {
              modelFacesBack,
              from: startBones[chainBone]?.rotation,
            })
          : [...rotation] as [number, number, number],
      };
    }

    const after = serializeFullVrmState({
      ...transaction.before,
      poseId: "visual-hand-ik",
      bones: nextBones,
      yOffset: transaction.baseline.yOffset,
      poseTranslations: transaction.poseTranslations,
      fingerOverrides: transaction.fingerEdits,
      bodyScale: transaction.bodyScale,
    });
    const nextHistory = commitStudioVrmFullStateHistoryTransaction(
      fullStateHistoryRef.current,
      transaction.before,
      after,
      activeModelId,
    );
    viewportHandIkTransactionRef.current = null;
    fullStateHistoryRef.current = nextHistory;
    setCanUndo(nextHistory.index > 0);
    setCanRedo(nextHistory.index < nextHistory.entries.length - 1);
    setCustomBones(nextBones);
    setCustomYOffset(transaction.baseline.yOffset);
    setPoseTranslations(cloneStudioVrmPoseTranslations(transaction.poseTranslations));
    setFingerEdits(transaction.fingerEdits);
    setActivePoseId("visual-hand-ik");
    applyPoserVisualState(currentVrm, {
      bones: nextBones,
      yOffset: transaction.baseline.yOffset,
      poseTranslations: transaction.poseTranslations,
      fingerEdits: transaction.fingerEdits,
      bodyScale: transaction.bodyScale,
    });
    setJointHandleStatus(
      jointStatusText("handMoved"),
    );
  }

  function handleBoneRotationChange(boneName: string, axisIndex: number, degrees: number) {
    if (!vrm) return;
    const key = boneName as VRMHumanBoneName;
    if (lockedPoseBones.includes(key)) return;
    const safeDegrees = jointLimitsEnabled
      ? clampStudioVrmJointDegrees(key, axisIndex, degrees)
      : degrees;
    const radians = d(safeDegrees);
    setActivePoseId("manual-pose");
    setJointHandleStatus("");
    if (POSER_FINGER_BONES.includes(key)) {
      const shownRotation = fingerEdits[key] ? undefined : readStudioVrmAuthoredFingers(vrm)[key];
      const hands = h.poseHandPolicyRef?.current;
      setFingerEdits((prev: FingerRotationMap) => {
        const current = [...(prev[key] ?? shownRotation ?? [0, 0, 0])] as [number, number, number];
        current[axisIndex] = radians;
        const edited = { ...prev, [key]: jointLimitsEnabled ? clampStudioVrmJointRotation(key, current) : current };
        hands?.recordHand(prev, edited, key.startsWith("left") ? "left" : "right");
        return edited;
      });
      return;
    }
    const baked = bakeStudioVrmRuntimePose(vrm, STUDIO_VRM_DIRECT_EDIT_BONES);
    setCustomBones((prev: PoseBoneMap) => {
      const base = baked ? restoreStudioVrmBakedPose(baked.bones, prev) : prev;
      const from = getPoseBoneRotation(base[key]);
      const current = [...from] as [number, number, number];
      current[axisIndex] = radians;
      return {
        ...base,
        [key]: {
          rotation: jointLimitsEnabled
            ? clampStudioVrmJointRotation(key, current, { modelFacesBack: vrmBonesFaceBack(vrm), from })
            : current,
        },
      };
    });
  }

  function handleYOffsetChange(value: number) {
    setCustomYOffset(value);
    setJointHandleStatus("");
  }

  /** 자세는 그대로 두고 옮긴 몸만 되돌린다. 높이는 0이 아니라 지금 자세가 바닥에 닿는 곳이 제자리다. */
  function handleResetPoseTranslations() {
    const cleared = cloneStudioVrmPoseTranslations(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
    const shown = { bones: customBones, fingerEdits: effectiveFingerEdits };
    const yOffset = studioVrmPoseHeightOnFloor(vrmRef.current, shown, {
      floorHeight: rigFloorHeight,
      clearanceM: findPoseById(activePoseId)?.clearanceM
        ?? studioVrmaCutClearanceM(activePoseId)
        ?? webtoonPresetClearanceM({ id: activePoseId.replace(/^webtoon-/u, "") }),
    });
    setPoseTranslations(cleared);
    setCustomYOffset(yOffset);
    if (vrmRef.current) applyPoserVisualState(vrmRef.current, { ...shown, yOffset, poseTranslations: cleared, bodyScale });
  }

  function applyFingerPosePatch(side: "left" | "right", patch: FingerRotationMap, preset?: StudioVrmHandPoseType) {
    const humanoid = vrmRef.current?.humanoid;
    const applicable: FingerRotationMap = {};
    for (const [name, rotation] of Object.entries(patch)) {
      const bone = name as VRMHumanBoneName;
      if (!rotation || lockedPoseBones.includes(bone)) continue;
      if (humanoid && !humanoid.getNormalizedBoneNode(bone)) continue;
      applicable[bone] = jointLimitsEnabled
        ? clampStudioVrmJointRotation(bone, rotation)
        : rotation;
    }
    if (Object.keys(applicable).length === 0) return;
    const fitted = preset ? fitStudioVrmHandPresetEdits(vrmRef.current, side, preset, applicable) : applicable;
    const hands = h.poseHandPolicyRef?.current;
    setFingerEdits((prev: FingerRotationMap) => {
      const edited = { ...prev, ...(preset ? fitted : mergeStudioVrmFingerCurl(prev, applicable)) };
      hands?.recordHand(prev, edited, side);
      return edited;
    });
  }

  function updateFingerCurl(side: 'left' | 'right', curlDeg: number, finger?: StudioVrmFingerName) {
    applyFingerPosePatch(side, createStudioVrmFingerCurlPose(side, curlDeg, finger));
  }

  function applyHandPosePreset(side: 'left' | 'right', poseType: StudioVrmHandPoseType, source?: "card") {
    applyFingerPosePatch(side, createStudioVrmHandPose(side, poseType, source), poseType);
  }

  function handleExpressionSelect(action: ExpressionAction) {
    setActiveExpressionId(action.id);
    const newWeights: Record<string, number> = {};
    if (action.name) {
      newWeights[action.name] = 1.0;
    }
    setExpressionWeights(newWeights);
    if (vrmRef.current) {
      applyExpressionWeightsToVrm(vrmRef.current, newWeights);
    }
  }

  // 표정 프리셋(조합) 원클릭 적용 — VRM 표준 blendshape 가중치 믹스를 한 번에 입힌다.
  // 모델에 없는 표정 이름은 applyExpressionWeightsToVrm이 건너뛴다.
  function handleExpressionPresetSelect(preset: StudioExpressionPreset) {
    const expressionId = `preset:${preset.id}`;
    const before = captureFullState();
    const plan = createStudioVrmExpressionApplyPlan({
      current: expressionWeights,
      incoming: preset.weights,
    });
    const nextWeights = { ...plan.weights };
    const after = serializeFullVrmState({
      ...before,
      expressionId,
      expressionWeights: nextWeights,
    });
    const nextHistory = commitStudioVrmFullStateHistoryTransaction(
      fullStateHistoryRef.current,
      before,
      after,
      activeModelId,
    );
    fullStateHistoryRef.current = nextHistory;
    setCanUndo(nextHistory.index > 0);
    setCanRedo(nextHistory.index < nextHistory.entries.length - 1);

    setActiveExpressionId(expressionId);
    setExpressionWeights(nextWeights);
    if (vrmRef.current) {
      applyExpressionWeightsToVrm(vrmRef.current, nextWeights);
    }
  }

  function updateExpressionWeight(name: string, value: number) {
    setExpressionWeights((prev: Record<string, number>) => {
      const next = { ...prev, [name]: value };
      if (value <= 0) {
        delete next[name];
      }

      if (vrmRef.current) {
        applyExpressionWeightsToVrm(vrmRef.current, next);
      }

      const activeKeys = Object.entries(next).filter(([_, val]) => val > 0);
      if (activeKeys.length === 0) {
        setActiveExpressionId("neutral");
      } else if (activeKeys.length === 1 && activeKeys[0][1] === 1.0) {
        setActiveExpressionId(activeKeys[0][0]);
      } else {
        setActiveExpressionId("custom");
      }

      return next;
    });
  }

  function handleBodyRotationChange(event: ChangeEvent<HTMLInputElement>) {
    setBodyRotation(d(Number(event.currentTarget.value)));
  }

  // 미리보기를 끄면 흔들림을 즉시 정착시켜 정지 프레임으로 되돌린다.
  useEffect(() => {
    if (physicsPreview) return;
    const current = vrmRef.current;
    if (current && countSpringBoneJoints(current) > 0) {
      settleVrmPhysics(current);
    }
  }, [physicsPreview]);

  /* ── 의상 토글/리컬러 핸들러 ─────────────────────────────────────── */
  useEffect(() => {
    applyStudioVrmCostumeState(
      costumeMeshes,
      mergeWardrobeCostumeVisibility(costumeState, wardrobeState, costumeMeshes, wardrobeAutoHide),
    );
    texturePaintRuntimeRef.current?.refreshMaterialBindings();
  }, [costumeMeshes, costumeState, wardrobeAutoHide, wardrobeState]);

  const impl = h.__impl;
  if (impl) impl.rememberCharacterSelection = rememberCharacterSelection;
  return Object.assign(h, {
    handlePoseSelect,
    handleWebtoonPoseSelect,
    handleMotionClipSelect,
    handleResetActivePose,
    rememberCharacterSelection,
    handlePhotoPoseApply,
    applyLightingQuickPreset,
    handleMirrorPose,
    commitIkConstraintSettings,
    handleStraightenUpperBody,
    handleNaturalizePose,
    handleGroundAndBalancePose,
    togglePoseBoneLock,
    selectViewportPoseBone,
    handleViewportJointRotationGesture,
    handleViewportHandIkDrag,
    handleBoneRotationChange,
    handleYOffsetChange,
    handleResetPoseTranslations,
    updateFingerCurl,
    applyHandPosePreset,
    handleExpressionSelect,
    handleExpressionPresetSelect,
    updateExpressionWeight,
    handleBodyRotationChange,
  });
}
