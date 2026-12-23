import { Vector3 } from "three";

import { sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { evaluateStudioVrmPoseBalance, type StudioVrmPoseBalanceReport } from "./studio-vrm-pose-balance";

import type { CharacterVector3 } from "../character-platform/pose/character-pose";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 균형 판정에 쓰는 본. 무게를 싣는 부위와 손이 몸에 닿았는지 볼 부위다. */
const POSE_BALANCE_BONES = [
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "rightShoulder",
  "leftUpperArm", "leftLowerArm", "leftHand",
  "rightUpperArm", "rightLowerArm", "rightHand",
  "leftUpperLeg", "leftLowerLeg", "leftFoot", "leftToes",
  "rightUpperLeg", "rightLowerLeg", "rightFoot", "rightToes",
] as const satisfies readonly VRMHumanBoneName[];

const world = new Vector3();

/** 화면에 보이는 자세에서 관절 자리와 몸 겉면을 읽어 접지와 균형을 판정한다. 자세는 바꾸지 않는다. */
export function measureStudioVrmPoseBalance(vrm: VRM, floorHeight = 0): StudioVrmPoseBalanceReport {
  vrm.scene.updateMatrixWorld(false);
  vrm.humanoid.normalizedHumanBonesRoot.updateMatrixWorld(false);
  const bones: Partial<Record<string, CharacterVector3>> = {};
  for (const name of POSE_BALANCE_BONES) {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) continue;
    if (!node.parent) node.updateWorldMatrix(false, false);
    node.getWorldPosition(world);
    bones[name] = [world.x, world.y, world.z];
  }
  return evaluateStudioVrmPoseBalance(bones, { groundY: floorHeight, surface: sampleStudioVrmBodySurface(vrm) });
}
