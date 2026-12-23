import { Euler, Quaternion } from "three";

import { getStudioHumanoidBoneDescriptor, isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { toStudioVrmAuthoredFingers } from "../../vrm/studio-vrm-rendered-fingers";

import type { VRM } from "@pixiv/three-vrm";
import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

/** V3의 모델 축 회전을 기존 저장 형식의 저작 축으로 되돌린다. 실제 모델은 건드리지 않는다. */
export function projectCharacterFingerAuthoringEdits(
  source: VRM,
  pose: CharacterPoseDocumentV3,
  fallback: FingerRotationMap,
): FingerRotationMap {
  const normalized: FingerRotationMap = {};
  for (const [name, rotation] of Object.entries(pose.bones)) {
    if (!isStudioHumanoidBoneName(name) || getStudioHumanoidBoneDescriptor(name).region !== "finger") continue;
    const euler = new Euler().setFromQuaternion(new Quaternion(...rotation), "XYZ");
    normalized[name] = [euler.x, euler.y, euler.z];
  }
  if (!Object.keys(normalized).length) return fallback;
  return { ...fallback, ...toStudioVrmAuthoredFingers(createStudioVrmPoseEvaluationRig(source, pose.root), normalized) };
}
