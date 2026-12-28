import { Euler, Quaternion } from "three";

import { getStudioHumanoidBoneDescriptor, isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { toStudioVrmAuthoredFingers } from "../../vrm/studio-vrm-rendered-fingers";

import type { VRM } from "@pixiv/three-vrm";
import { applyFingerRotations, type FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import { createRestingHand } from "../../vrm/studio-vrm-hand-poses";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

const rest = { ...createRestingHand("left"), ...createRestingHand("right") };

/** 호스트 저작 축을 문서의 정규화 관절로 옮긴다. 기본 손과 화면의 소품 그립은 문서에 고정하지 않는다. */
export function projectCharacterHostFingerBones(
  source: VRM | null | undefined, fingers: FingerRotationMap | undefined,
  manualHands: readonly ("left" | "right")[] = [],
): CharacterPoseDocumentV3["bones"] {
  if (!source?.humanoid?.normalizedRestPose || !fingers || !source.humanoid.getNormalizedBoneNode("hips")) return {};
  const bones: Record<string, readonly [number, number, number, number]> = {};
  const names = Object.keys(fingers).filter(isStudioHumanoidBoneName).filter(name =>
    getStudioHumanoidBoneDescriptor(name).region === "finger" && source.humanoid.getNormalizedBoneNode(name));
  const edited = new Set(names.filter(name => fingers[name]?.some((angle, i) =>
    Math.abs(angle - rest[name][i]) > 1e-6)).map(name => name.startsWith("left") ? "left" : "right"));
  // 손 카드에서 직접 고른 ‘기본’도 수치가 첫 자세와 같을 뿐 수동으로 선택한 손이다.
  for (const side of manualHands) edited.add(side);
  if (!edited.size) return bones;
  const rig = createStudioVrmPoseEvaluationRig(source);
  applyFingerRotations(rig, fingers);
  for (const name of names) {
    if (!edited.has(name.startsWith("left") ? "left" : "right")) continue;
    const node = rig.humanoid.getNormalizedBoneNode(name);
    if (node && fingers[name]) bones[name] = node.quaternion.clone().normalize().toArray();
  }
  return bones;
}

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
