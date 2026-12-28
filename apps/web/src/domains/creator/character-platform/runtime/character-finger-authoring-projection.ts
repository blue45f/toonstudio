import { STUDIO_VRM_FINGER_BONES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { Euler, Quaternion } from "three";

import { getStudioHumanoidBoneDescriptor, isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { toStudioVrmAuthoredFingers } from "../../vrm/studio-vrm-rendered-fingers";

import type { VRM } from "@pixiv/three-vrm";
import { applyFingerRotations, type FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import { createRestingHand } from "../../vrm/studio-vrm-hand-poses";
import type { StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

const rest = { ...createRestingHand("left"), ...createRestingHand("right") };

/** 컷의 손가락 값은 유지하고 출처만 갱신한다. 출처 없는 기존 컷은 쉬는 손과 같아도 보호한다. */
export function withCharacterCutPresetHands(
  scene: StudioVrmSceneDocument, document: CharacterDocumentV3, fresh: boolean,
): StudioVrmSceneDocument {
  const { presetHands: _previous, ...cut } = scene;
  const fingers = scene.pose.fingerOverrides;
  const presetHands = (["left", "right"] as const).filter(side => {
    if (document.recipe.handPose[side]) return false;
    const names = STUDIO_VRM_FINGER_BONES.filter(name => name.startsWith(side));
    const captured = names.filter(name => fingers[name]);
    if (!captured.length) return false;
    if (document.pose.presetHands?.includes(side)) return true;
    // 새 모델의 초기 손은 호스트에만 있고 V3에는 아직 손가락 관절이 없다.
    return fresh && !names.some(name => document.pose.bones[name])
      && captured.every(name => fingers[name]?.every((angle, i) => Math.abs(angle - rest[name][i]) <= 1e-12));
  });
  return presetHands.length ? { ...cut, presetHands } : cut;
}

/** 호스트 저작 축을 문서의 정규화 관절로 옮긴다. 기본 손과 화면의 소품 그립은 문서에 고정하지 않는다. */
export function projectCharacterHostFingerBones(
  source: VRM | null | undefined, fingers: FingerRotationMap | undefined,
  { manualHands = [], presetHands }: {
    readonly manualHands?: readonly ("left" | "right")[];
    readonly presetHands?: CharacterPoseDocumentV3["presetHands"];
  } = {},
): CharacterPoseDocumentV3["bones"] {
  if (!source?.humanoid?.normalizedRestPose || !fingers || !source.humanoid.getNormalizedBoneNode("hips")) return {};
  const bones: Record<string, readonly [number, number, number, number]> = {};
  const names = STUDIO_VRM_FINGER_BONES.filter(name =>
    (fingers[name] || manualHands.includes(name.startsWith("left") ? "left" : "right"))
    && source.humanoid.getNormalizedBoneNode(name));
  // 컷에 표시된 손은 기본 모양도 복원해야 이후 미러와 한 관절 보정에서 나머지 손가락을 잃지 않는다.
  const edited = new Set(presetHands ?? names.filter(name => fingers[name]?.some((angle, i) =>
    Math.abs(angle - rest[name][i]) > 1e-6)).map(name => name.startsWith("left") ? "left" : "right"));
  // 손 카드에서 직접 고른 ‘기본’도 수치가 첫 자세와 같을 뿐 수동으로 선택한 손이다.
  for (const side of manualHands) edited.add(side);
  if (!edited.size) return bones;
  const rig = createStudioVrmPoseEvaluationRig(source);
  applyFingerRotations(rig, fingers);
  for (const name of names) {
    if (!edited.has(name.startsWith("left") ? "left" : "right")) continue;
    const node = rig.humanoid.getNormalizedBoneNode(name);
    // 수동 편집한 손에서 비운 마디는 모델의 기준 자세다. 생략하면 연결 컷의 굽힘이 다시 들어온다.
    if (node) bones[name] = fingers[name] ? node.quaternion.clone().normalize().toArray() : [0, 0, 0, 1];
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
