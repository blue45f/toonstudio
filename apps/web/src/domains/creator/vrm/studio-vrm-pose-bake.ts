import { STUDIO_VRM_HUMANOID_BONES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import * as THREE from "three";

import { STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";

import type { PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const QUATERNION_EPSILON = 1e-12;
/** 약 0.0006°. 각도 표기를 오가며 생기는 끝자리 차이만 같은 자세로 본다. */
const SAME_ROTATION_RADIANS = 1e-5;

/** The complete semantic VRM vocabulary, shared with portable pose materials. */
export const STUDIO_VRM_DIRECT_EDIT_BONES: readonly VRMHumanBoneName[] =
  STUDIO_HUMANOID_BONE_NAMES;

export interface StudioVrmRuntimePoseSource {
  humanoid?: {
    getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null;
  } | null;
  scene?: {
    position?: { y?: number };
  } | null;
}

export interface StudioVrmBakedRuntimePose {
  bones: PoseBoneMap;
  yOffset: number;
}

export function canonicalizeStudioVrmPoseAngle(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const normalized = ((value + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return Object.is(normalized, -0) ? 0 : normalized;
}

/** Control order used by the poser when applying a directly edited normalized bone. */
export function studioVrmPoseControlOrder(bone: VRMHumanBoneName): "YXZ" | "XYZ" {
  return /Hand|Arm|Finger/u.test(bone) ? "YXZ" : "XYZ";
}

/** An aimed upper/lower arm leaves wrist twist to the solver. A saved or manually posed wrist already sets it. */
export function canAutoOrientStudioVrmWrist(bones: PoseBoneMap | undefined, side: "left" | "right"): boolean {
  if (!bones?.[`${side}Hand`]?.rotation) return true;
  return Boolean(bones[`${side}UpperArm`]?.direction && bones[`${side}LowerArm`]?.direction);
}

/** 보이는 회전이 같은지 본다. 숫자가 달라도(190°와 −170°) 자세가 같으면 같다. */
export function isSameStudioVrmRotation(left: THREE.Quaternion, right: THREE.Quaternion): boolean {
  return left.angleTo(right) < SAME_ROTATION_RADIANS;
}

export function studioVrmControlQuaternion(bone: VRMHumanBoneName, rotation: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, studioVrmPoseControlOrder(bone)));
}

/** V6 stores baked XYZ radians even when the wrist/arm control uses YXZ. */
export function restoreStudioVrmBakedRotation(bone: VRMHumanBoneName, rotation: Vec3): Vec3 {
  if (studioVrmPoseControlOrder(bone) === "XYZ" || rotation[0] === 0 || rotation[1] === 0) return [...rotation];
  const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation, "XYZ")).elements;
  // Keep yaw and roll independent until the true YXZ singularity. Euler.reorder snaps them
  // together earlier, which would alter a near-vertical wrist every time the cut is reopened.
  const cosPitch = Math.hypot(matrix[1], matrix[5]);
  const pitch = Math.atan2(-matrix[9], cosPitch);
  if (cosPitch <= 1e-12) return [pitch, Math.atan2(-matrix[2], matrix[0]), 0];
  return [pitch, Math.atan2(matrix[8], matrix[10]), Math.atan2(matrix[1], matrix[5])];
}

/** 앞을 +Z로 본 각도와 -Z로 본 각도를 서로 바꾼다. 축을 도는 순서와 상관없이 성립하고, 두 번 바꾸면 처음 값이다. */
export function turnStudioVrmRotationAround([x, y, z]: Vec3): Vec3 {
  return [0 - x, y, 0 - z];
}

/**
 * 원고와 PNG에 저장했거나 모델에서 읽은 XYZ를 제어축으로 돌린다. 손가락은 별도 저작값이라 여기서 변환하지 않는다.
 * `authored`에 같은 자세를 뜻하는 회전이 있으면 그 숫자를 그대로 쓴다. 한 관절을 고칠 때 다른 슬라이더가 같은 자세의
 * 다른 각도로 건너뛰거나, 90°를 넘긴 팔이 뒤집히지 않는다.
 */
export function restoreStudioVrmBakedPose(bones: PoseBoneMap, authored: PoseBoneMap = {}): PoseBoneMap {
  const controls: PoseBoneMap = {};
  for (const name of STUDIO_VRM_HUMANOID_BONES) {
    const rotation = bones[name]?.rotation;
    if (!rotation) continue;
    const kept = authored[name]?.rotation;
    const unchanged = kept && isSameStudioVrmRotation(
      studioVrmControlQuaternion(name, kept), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, "XYZ")),
    );
    controls[name] = { rotation: kept && unchanged ? [...kept] : restoreStudioVrmBakedRotation(name, rotation) };
  }
  return controls;
}

function finiteQuaternion(node: THREE.Object3D): THREE.Quaternion | null {
  const quaternion = node.quaternion;
  if (
    ![quaternion.x, quaternion.y, quaternion.z, quaternion.w].every(Number.isFinite)
    || quaternion.lengthSq() <= QUATERNION_EPSILON
  ) {
    return null;
  }
  return quaternion.clone().normalize();
}

/**
 * Converts the currently rendered normalized-bone quaternion into the rotation-only authored form.
 * This is the transaction boundary that prevents a direction-authored preset from snapping to zero
 * on its first slider, gizmo, or IK edit.
 */
export function bakeStudioVrmRuntimeBoneRotation(node: THREE.Object3D): Vec3 | null {
  const quaternion = finiteQuaternion(node);
  if (!quaternion) return null;
  const euler = new THREE.Euler().setFromQuaternion(quaternion, "XYZ");
  const rotation = [
    canonicalizeStudioVrmPoseAngle(euler.x),
    canonicalizeStudioVrmPoseAngle(euler.y),
    canonicalizeStudioVrmPoseAngle(euler.z),
  ] as const;
  return rotation.every(Number.isFinite) ? rotation : null;
}

export function bakeStudioVrmRuntimePose(
  source: StudioVrmRuntimePoseSource,
  bones: readonly VRMHumanBoneName[] = STUDIO_VRM_DIRECT_EDIT_BONES
): StudioVrmBakedRuntimePose | null {
  const humanoid = source.humanoid;
  if (!humanoid) return null;
  const baked: PoseBoneMap = {};
  const seen = new Set<VRMHumanBoneName>();
  for (const boneName of bones) {
    if (seen.has(boneName)) continue;
    seen.add(boneName);
    const node = humanoid.getNormalizedBoneNode(boneName);
    if (!node) continue;
    const rotation = bakeStudioVrmRuntimeBoneRotation(node);
    if (rotation) baked[boneName] = { rotation };
  }
  const sceneY = source.scene?.position?.y;
  return {
    bones: baked,
    yOffset: typeof sceneY === "number" && Number.isFinite(sceneY) ? sceneY : 0,
  };
}
