import * as THREE from "three";

import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "./studio-vrm-asset-runtime";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";

import type { DirectionTarget, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export const LIMB_BONE_ORDER = [
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
] as const satisfies readonly VRMHumanBoneName[];
type LimbBoneName = (typeof LIMB_BONE_ORDER)[number];

export const LIMB_CHILD_BONE: Record<LimbBoneName, VRMHumanBoneName> = {
  leftUpperArm: "leftLowerArm",
  rightUpperArm: "rightLowerArm",
  leftLowerArm: "leftHand",
  rightLowerArm: "rightHand",
  leftUpperLeg: "leftLowerLeg",
  rightUpperLeg: "rightLowerLeg",
  leftLowerLeg: "leftFoot",
  rightLowerLeg: "rightFoot",
};
const MIN_DIRECTION_LENGTH_SQ = 0.000001;
const UP = new THREE.Vector3(0, 1, 0);
const _poserScratch = STUDIO_VRM_MATH_SCRATCH_LANES.poserUtils;

export function normalizeDirection(direction: THREE.Vector3) {
  const lengthSq = direction.lengthSq();
  if (lengthSq < MIN_DIRECTION_LENGTH_SQ) return false;
  direction.multiplyScalar(1 / Math.sqrt(lengthSq));
  return true;
}

/**
 * 포즈의 팔다리 방향과 손목 보정은 앞(+Z)을 보고 선 캐릭터를 기준으로 적었다. 몸을 돌리거나 기울여 둔 캐릭터는 잠시 앞을 보게
 * 세워 풀고 되돌린다. 그래야 어느 쪽을 보고 있어도 같은 자세가 나온다. `rotation`과 `quaternion`은 건드리지 않고 행렬만
 * 바꾸므로 되돌린 뒤에 반올림 오차가 남지 않는다.
 */
export function solveStudioVrmFacingFront<T>(scene: THREE.Object3D, solve: () => T): T {
  const autoUpdate = scene.matrixAutoUpdate;
  const placed = autoUpdate ? null : scene.matrix.clone();
  const front: unknown = scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
  if (typeof front === "number") {
    scene.matrixAutoUpdate = false;
    scene.matrix.compose(scene.position, _poserScratch.quat[0]!.setFromAxisAngle(UP, front), scene.scale);
  }
  scene.updateMatrixWorld(true);
  try {
    return solve();
  } finally {
    scene.matrixAutoUpdate = autoUpdate;
    if (placed) scene.matrix.copy(placed);
    scene.updateMatrixWorld(true);
  }
}

function getBoneWorldDirection(bone: THREE.Object3D, child: THREE.Object3D, out: THREE.Vector3) {
  bone.getWorldPosition(_poserScratch.vec3[0]!);
  child.getWorldPosition(_poserScratch.vec3[1]!);
  out.subVectors(_poserScratch.vec3[1]!, _poserScratch.vec3[0]!);
  return normalizeDirection(out);
}

function isVec3Direction(target: DirectionTarget): target is Vec3 {
  return Array.isArray(target);
}

/** `sideX`는 몸 바깥쪽이 양수다. 뼈가 쉬는 방향으로 좌우를 가리면 아래로 늘어진 다리나 가슴 앞으로 모은 팔에서 뒤집힌다. */
function resolveTargetWorldDirection(target: DirectionTarget, boneName: LimbBoneName, out: THREE.Vector3) {
  if (isVec3Direction(target)) out.set(target[0], target[1], target[2]);
  else out.set(boneName.startsWith("left") ? target.sideX : -target.sideX, target.y, target.z ?? 0);
  return normalizeDirection(out);
}

export function aimBoneToWorldDirection(humanoid: VRM["humanoid"], boneName: LimbBoneName, target: DirectionTarget) {
  const bone = humanoid.getNormalizedBoneNode(boneName);
  const child = humanoid.getNormalizedBoneNode(LIMB_CHILD_BONE[boneName]);
  if (!bone || !child) return;

  const restParentDirection = _poserScratch.vec3[2]!;
  if (!getBoneWorldDirection(bone, child, restParentDirection)) return;

  const targetParentDirection = _poserScratch.vec3[3]!;
  if (!resolveTargetWorldDirection(target, boneName, targetParentDirection)) return;

  const parentInverseWorldQuaternion = _poserScratch.quat[0]!;
  if (bone.parent) {
    bone.parent.getWorldQuaternion(parentInverseWorldQuaternion).invert();
  } else {
    parentInverseWorldQuaternion.identity();
  }

  restParentDirection.applyQuaternion(parentInverseWorldQuaternion);
  targetParentDirection.applyQuaternion(parentInverseWorldQuaternion);
  if (!normalizeDirection(restParentDirection) || !normalizeDirection(targetParentDirection)) return;

  const aimQuaternion = _poserScratch.quat[1]!.setFromUnitVectors(restParentDirection, targetParentDirection);
  bone.quaternion.premultiply(aimQuaternion);
  bone.updateMatrixWorld(true);
}
