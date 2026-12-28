import { Euler } from "three";

import { STUDIO_HUMANOID_BONE_NAMES, getStudioHumanoidBoneDescriptor } from "../../vrm/humanoid-bones";
import { createStudioVrmPhotoPoseApplyPlan } from "../../vrm/studio-vrm-photo-pose-apply";
import { fitStudioVrmHandPresetContact } from "../../vrm/studio-vrm-hand-preset-contact";
import type { StudioVrmHandPoseType } from "../../vrm/studio-vrm-hand-poses";
import { movesStudioVrmLegs } from "../../vrm/studio-vrm-pose-floor";
import { applyFingerRotations } from "../../vrm/studio-vrm-poser-utils";
import { vrmBonesFaceBack } from "../../vrm/vrm-forward-axis-normalizer";
import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { validateCharacterPoseDocumentV3 } from "../pose-document/character-pose";
import { assertCharacterPoseConstraintAdmission } from "./character-pose-constraint-admission";
import { lowestCharacterPoseHeight, placeCharacterPoseAtHeight } from "./character-pose-floor";
import { createCharacterPoseEvaluationVrm } from "./character-pose-preset-document";

import type { VRM } from "@pixiv/three-vrm";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";
import type { StudioVrmPhotoPoseApplyInput } from "../../vrm/studio-vrm-photo-pose-apply";

export interface CharacterPoseAuthoringInput {
  readonly source: VRM;
  readonly previous: CharacterPoseDocumentV3;
  readonly kind: "photo" | "manual";
  readonly bones: StudioVrmPhotoPoseApplyInput["scannedBones"];
  readonly fingers?: StudioVrmPhotoPoseApplyInput["scannedFingerEdits"];
  readonly lockedBones?: readonly string[];
  readonly handPreset?: StudioVrmHandPoseType;
  /** 벌림 한 축을 고칠 때 손 전체의 원래 굽힘 방향을 기준으로 모델 축을 판정한다. */
  readonly fingerSpreadBase?: StudioVrmPhotoPoseApplyInput["currentFingerEdits"];
  readonly clampRotation?: StudioVrmPhotoPoseApplyInput["clampRotation"];
  readonly yOffset?: number;
  readonly confidence?: number;
}

/** 기존 포즈·손 축 보정을 분리 뼈대에서 계산한다. 검증 전에는 실제 모델을 쓰지 않는다. */
export function planCharacterPoseAuthoringInput(input: CharacterPoseAuthoringInput): CharacterPoseDocumentV3 {
  if (input.yOffset !== undefined && !Number.isFinite(input.yOffset)) throw new Error("포즈 높이가 올바르지 않아요.");
  if (input.confidence !== undefined && (!Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1)) {
    throw new Error("포즈 신뢰도가 올바르지 않아요.");
  }
  const isolated = createCharacterPoseEvaluationVrm(input.source, input.previous);
  applyCharacterPoseRuntimeV3(isolated, input.previous);
  const fingers = STUDIO_HUMANOID_BONE_NAMES.filter((name) => getStudioHumanoidBoneDescriptor(name).region === "finger");
  for (const name of fingers) {
    if (name in input.previous.bones) continue;
    const original = input.source.humanoid.getNormalizedBoneNode(name);
    const target = isolated.humanoid.getNormalizedBoneNode(name);
    if (original && target) target.quaternion.copy(original.quaternion);
  }
  const beforeFingers = new Map(fingers.map((name) => [name, isolated.humanoid.getNormalizedBoneNode(name)?.quaternion.clone()]));
  const locked = [...new Set([...(input.lockedBones ?? []),
    ...input.previous.fixedControllers.filter((controller) => controller.lockRotation).map((controller) => controller.bone)])];
  const plan = createStudioVrmPhotoPoseApplyPlan({
    currentBones: {}, currentFingerEdits: {}, scannedBones: input.bones, scannedFingerEdits: input.fingers,
    lockedBones: locked, isBoneAvailable: (name) => Boolean(isolated.humanoid.getNormalizedBoneNode(name)),
    modelFacesBack: vrmBonesFaceBack(input.source),
    clampRotation: input.clampRotation,
  });
  if (!plan.appliedBodyBones.length && !plan.appliedFingerBones.length) {
    throw new Error("적용할 수 있는 잠금 해제 관절을 찾지 못했어요.");
  }
  for (const name of plan.appliedBodyBones) {
    const rotation = plan.bones[name]?.rotation;
    const target = isolated.humanoid.getNormalizedBoneNode(name);
    if (rotation && target) target.quaternion.setFromEuler(new Euler(...rotation, /Hand|Arm|Finger/u.test(name) ? "YXZ" : "XYZ"));
  }
  isolated.scene.updateMatrixWorld(true);
  applyFingerRotations(isolated, input.fingerSpreadBase
    ? { ...input.fingerSpreadBase, ...plan.fingerEdits } : plan.fingerEdits);
  for (const name of fingers) {
    if (plan.appliedFingerBones.includes(name)) continue;
    const before = beforeFingers.get(name);
    const target = isolated.humanoid.getNormalizedBoneNode(name);
    if (before && target) target.quaternion.copy(before);
  }
  if (input.handPreset && input.kind === "manual") {
    for (const side of ["left", "right"] as const) {
      fitStudioVrmHandPresetContact(isolated, side, input.handPreset, plan.fingerEdits, input.source);
    }
  }
  if (input.yOffset !== undefined) isolated.scene.position.y = input.yOffset;
  const captured = captureCharacterPoseRuntimeV3({ source: isolated,
    poseId: `${input.kind}:${input.previous.generationId + 1}`, generationId: input.previous.generationId + 1, includeFingers: true });
  const fingerOnly = input.kind === "manual" && !plan.appliedBodyBones.length;
  let bones = captured.bones;
  if (fingerOnly) {
    // Runtime fingers can come from idle animation or an equipped prop. Only edited joints
    // become authored overrides, preserving sparse poses and any locked or opposite fingers.
    const authored = { ...input.previous.bones };
    for (const name of plan.appliedFingerBones) {
      const rotation = captured.bones[name];
      if (rotation) authored[name] = rotation;
    }
    bones = authored;
  }
  const planned: CharacterPoseDocumentV3 = {
    ...input.previous, root: fingerOnly && input.yOffset === undefined ? input.previous.root : captured.root, bones,
    ...(input.previous.presetHands ? {
      presetHands: input.previous.presetHands.filter(side => !plan.appliedFingerBones.some(name => name.startsWith(side))),
    } : {}),
    poseId: captured.poseId, generationId: captured.generationId, source: input.kind,
    confidence: { ...input.previous.confidence, overall: input.confidence ?? input.previous.confidence.overall },
    sourceWarnings: [
      ...(plan.skippedLocked.length ? [`잠긴 관절 ${plan.skippedLocked.length}개는 유지했어요.`] : []),
      ...(plan.skippedMissing.length ? [`모델에 없는 관절 ${plan.skippedMissing.length}개는 적용하지 않았어요.`] : []),
      ...(plan.skippedInvalid.length ? [`유효하지 않은 관절 ${plan.skippedInvalid.length}개는 적용하지 않았어요.`] : []),
    ], solveReceipt: null,
  };
  const placed = input.kind === "photo" && input.yOffset === undefined
    ? placeCharacterPoseAtHeight(input.source, planned,
      movesStudioVrmLegs(plan.appliedBodyBones) ? 0 : lowestCharacterPoseHeight(input.source, input.previous))
    : planned;
  const result = validateCharacterPoseDocumentV3(placed);
  assertCharacterPoseConstraintAdmission(input.source, input.previous, result);
  return result;
}
