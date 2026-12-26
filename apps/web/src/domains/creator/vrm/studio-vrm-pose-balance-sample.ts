import { Vector3 } from "three";

import { sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { evaluateStudioVrmPoseBalance, type StudioVrmPoseBalanceReport } from "./studio-vrm-pose-balance";

import type { CharacterVector3 } from "../character-platform/pose/character-pose";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 균형 판정에 쓰는 본(22개). 무게를 싣는 부위와 손이 몸에 닿았는지 볼 부위다. */
export const POSE_BALANCE_BONES = [
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "rightShoulder",
  "leftUpperArm", "leftLowerArm", "leftHand",
  "rightUpperArm", "rightLowerArm", "rightHand",
  "leftUpperLeg", "leftLowerLeg", "leftFoot", "leftToes",
  "rightUpperLeg", "rightLowerLeg", "rightFoot", "rightToes",
] as const satisfies readonly VRMHumanBoneName[];

const world = new Vector3();

/** 22개 균형 판정 본과 루트(`vrm.scene`) 위치·회전·배율, 지면 높이의 변경 감지 체크섬. */
export function computeStudioVrmPoseBalanceChecksum(vrm: VRM, floorHeight = 0): number {
  let checksum = floorHeight * 31.37;
  const sp = vrm.scene.position;
  const sq = vrm.scene.quaternion;
  const ss = vrm.scene.scale;
  checksum = checksum * 1.000003
    + sp.x * 1.13 + sp.y * 3.17 + sp.z * 7.19
    + sq.x * 11.23 + sq.y * 13.29 + sq.z * 17.31 + sq.w * 19.37
    + ss.x * 23.41 + ss.y * 29.43 + ss.z * 37.47;
  for (let i = 0; i < POSE_BALANCE_BONES.length; i += 1) {
    const node = vrm.humanoid?.getNormalizedBoneNode(POSE_BALANCE_BONES[i]!);
    if (!node) continue;
    const p = node.position;
    const q = node.quaternion;
    checksum = checksum * 1.000003
      + (p.x + p.y * 3 + p.z * 7 + q.x * 11 + q.y * 13 + q.z * 17 + q.w * 19) * (i + 1);
  }
  return checksum;
}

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
