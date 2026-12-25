import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { lowestStudioVrmBodyPointsInPose, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { isStudioVrmLimbFree } from "./studio-vrm-limb-end";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

type Foot = "leftFoot" | "rightFoot";
interface Pose { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap }

const FEET: readonly Foot[] = ["leftFoot", "rightFoot"];
const UP = new Vector3(0, 1, 0);
/** 곧은 다리에서 이만큼(라디안)까지 기운 발은 평평하게 디디려는 발이다. 프리셋의 발은 8° 아래와 12° 위로 갈린다. */
const NEARLY_FLAT = MathUtils.degToRad(10);
/** 두 발목의 높이 차이가 다리 길이의 이만큼까지면 함께 딛고 선 발이다. 프리셋의 발은 1.5% 아래와 5.8% 위로 갈린다. */
const NEARLY_ON_FLOOR = 0.03;
/** 바닥을 딛는 발은 이만큼(m)까지 떠도 된다. */
const MAX_FLOAT = 0.015;

const nodeOf = (rig: VRM, bone: VRMHumanBoneName) => rig.humanoid.getNormalizedBoneNode(bone)!;
const facingOf = (rig: VRM, bone: VRMHumanBoneName) => nodeOf(rig, bone).getWorldQuaternion(new Quaternion());
/** 발바닥에 수직인 방향. 캐릭터가 T자로 설 때의 발바닥을 평평한 것으로 보므로 굽이 높거나 앞코가 들린 신발도 그대로 놓인다. */
const soleUpOf = (rig: VRM, foot: Foot) => UP.clone().applyQuaternion(facingOf(rig, foot));

/**
 * 자세가 바닥에 평평하게 디디려는 발. 지금 캐릭터에서 재면 다리가 휜 만큼 섞이므로, 두 다리가 곧고 길이가 같은 뼈대에
 * 입혀 자세만의 뜻을 읽는다. 뒤꿈치를 든 발과 차거나 꿇은 발은 크게 기울고, 내딛거나 든 발은 높다.
 */
function feetMeantFlat(vrm: VRM, pose: Pose): readonly Foot[] {
  const rig = createStudioVrmPoseEvaluationRig(vrm);
  for (const foot of FEET) {
    const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[foot];
    const { [upper]: hip, [lower]: knee, [end]: ankle } = rig.humanoid.normalizedRestPose;
    if (!hip?.position || !knee || !ankle) return [];
    hip.position = [Math.sign(hip.position[0]) * 0.1, 0, 0];
    knee.position = [0, -0.5, 0];
    ankle.position = [0, -0.5, 0];
  }
  applyPoserVisualState(rig, { ...pose, yOffset: 0 });
  const heights = FEET.map((foot) => nodeOf(rig, foot).getWorldPosition(new Vector3()).y);
  return FEET.filter((foot, index) => (
    soleUpOf(rig, foot).angleTo(UP) <= NEARLY_FLAT && heights[index]! - Math.min(...heights) <= NEARLY_ON_FLOOR
  ));
}

/**
 * 평평하게 디디려는 발의 발바닥을 바닥과 나란하게 돌린다. 발끝이 향한 쪽은 그대로다.
 *
 * 프리셋은 정강이가 놓일 방향을 적는데, 정강이뼈가 쉴 때 기운 정도는 캐릭터마다 0~21°로 다르다. 뼈를 같은 방향으로 돌리면
 * 그 차이만큼 발이 기울어 신발 모서리로 선다. 잠근 관절이 있는 다리의 발은 돌리지 않는다.
 */
export function levelStudioVrmSoles(
  vrm: VRM | null | undefined,
  pose: Pose,
  lockedBones: readonly string[] = [],
): { readonly bones: PoseBoneMap; readonly feet: readonly Foot[] } {
  // 메시가 없는 뼈대는 발바닥이 없다.
  if (!vrm?.scene || sampleStudioVrmBodySurface(vrm).size === 0) return { bones: pose.bones, feet: [] };
  const feet = feetMeantFlat(vrm, pose).filter((foot) => isStudioVrmLimbFree(foot, lockedBones));
  if (feet.length === 0) return { bones: pose.bones, feet };
  const rig = createStudioVrmPoseEvaluationRig(vrm);
  applyPoserVisualState(rig, { ...pose, yOffset: 0 });
  const bones = { ...pose.bones };
  for (const foot of feet) {
    const ankle = facingOf(rig, STUDIO_VRM_USER_IK_CHAINS[foot].lower).invert()
      .multiply(new Quaternion().setFromUnitVectors(soleUpOf(rig, foot), UP))
      .multiply(facingOf(rig, foot));
    const { x, y, z } = new Euler().setFromQuaternion(ankle, "XYZ");
    bones[foot] = { rotation: [x, y, z] };
  }
  return { bones, feet };
}

/**
 * 서거나 의자에 앉은 자세의 발바닥을 바닥에 평평하게 놓는다. 팔이 길어 손끝으로 버티거나 두 발의 높이가 달라
 * 딛는 발이 뜨면 그 손과 발을 옮긴다. 뒤꿈치를 든 쪽 다리는 자세의 모양이므로 옮기지 않는다.
 */
export function standStudioVrmOnSoles(
  vrm: VRM | null | undefined,
  pose: Pose,
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  const { bones, feet } = levelStudioVrmSoles(vrm, pose, lockedBones);
  if (!vrm || feet.length === 0) return bones;
  const rig = createStudioVrmPoseEvaluationRig(vrm);
  applyPoserVisualState(rig, { ...pose, bones, yOffset: 0 });
  const lowest = lowestStudioVrmBodyPointsInPose(vrm, rig);
  const floor = Math.min(...[...lowest.values()].map(({ y }) => y));
  if (feet.every((foot) => (lowest.get(foot)?.y ?? floor) - floor <= MAX_FLOAT)) return bones;
  const raised = FEET.filter((foot) => !feet.includes(foot));
  return restStudioVrmBodyOnFloor(vrm, { ...pose, bones }, [...lockedBones, ...raised], { ends: feet, standing: true });
}
