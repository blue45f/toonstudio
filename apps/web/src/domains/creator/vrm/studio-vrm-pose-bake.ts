import { STUDIO_VRM_HUMANOID_BONES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import * as THREE from "three";

import { STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";

import type { PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const QUATERNION_EPSILON = 1e-12;
/** 약 0.0006°. 각도 표기를 오가며 생기는 끝자리 차이만 같은 자세로 본다. */
const SAME_ROTATION_RADIANS = 1e-5;
const _bakeScratchMatrix = new THREE.Matrix4();
const _bakeScratchEuler = new THREE.Euler(0, 0, 0, "XYZ");
const _bakeScratchQuatA = new THREE.Quaternion();
const _bakeScratchQuatB = new THREE.Quaternion();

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
  _bakeScratchEuler.set(rotation[0], rotation[1], rotation[2], "XYZ");
  const matrix = _bakeScratchMatrix.makeRotationFromEuler(_bakeScratchEuler).elements;
  // Keep yaw and roll independent until the true YXZ singularity. Euler.reorder snaps them
  // together earlier, which would alter a near-vertical wrist every time the cut is reopened.
  const cosPitch = Math.hypot(matrix[1], matrix[5]);
  const pitch = Math.atan2(-matrix[9], cosPitch);
  if (cosPitch <= 1e-12) return [pitch, Math.atan2(-matrix[2], matrix[0]), 0];
  return [pitch, Math.atan2(matrix[8], matrix[10]), Math.atan2(matrix[1], matrix[5])];
}

/** 같은 회전을 조절 순서로 적는 두 가지 각도. 가운데 축이 90°를 넘는지만 다르다. */
function studioVrmControlRotations(bone: VRMHumanBoneName, quaternion: THREE.Quaternion): readonly Vec3[] {
  const order = studioVrmPoseControlOrder(bone);
  const { x, y, z } = new THREE.Euler().setFromQuaternion(quaternion, order);
  const [turnedX, turnedY] = order === "YXZ" ? [Math.PI - x, y + Math.PI] : [x + Math.PI, Math.PI - y];
  return [[x, y, z], [
    canonicalizeStudioVrmPoseAngle(turnedX),
    canonicalizeStudioVrmPoseAngle(turnedY),
    canonicalizeStudioVrmPoseAngle(z + Math.PI),
  ]];
}

/** 조절 각도 하나에 한계를 건다. `from`은 고치기 전 각도이고, 견줄 각도가 없으면 비어 있다. */
export type StudioVrmControlLimiter = (rotation: Vec3, from?: Vec3) => Vec3 | null;

export interface StudioVrmLimitedControl {
  readonly quaternion: THREE.Quaternion;
  /** `limit`이 돌려준 조절 각도. 한계에 걸리지 않았으면 `null`이다. */
  readonly cutTo: Vec3 | null;
}

/**
 * 조절 축마다 한계를 건다. 같은 자세를 적는 두 각도 가운데 한쪽만 한계를 넘기도 하므로 덜 잘리는 쪽을 쓴다.
 * 고치기 전 자세도 덜 잘리는 쪽으로만 읽는다. 다른 쪽은 모든 축이 한계 밖이라, 견주면 어디로 돌려도 걸리지 않는다.
 * `limit`이 값을 내지 못하면 `null`이다.
 */
export function limitStudioVrmControlQuaternion(
  bone: VRMHumanBoneName,
  requested: THREE.Quaternion,
  from: THREE.Quaternion,
  limit: StudioVrmControlLimiter,
): StudioVrmLimitedControl | null {
  const leastCut = (shown: THREE.Quaternion, startOf: (rotation: Vec3) => Vec3 | undefined) => {
    let least: { rotation: Vec3; cutTo: Vec3; quaternion: THREE.Quaternion; turn: number } | null = null;
    for (const rotation of studioVrmControlRotations(bone, shown)) {
      const cutTo = limit(rotation, startOf(rotation));
      if (!cutTo) return null;
      const quaternion = studioVrmControlQuaternion(bone, cutTo);
      const turn = isSameStudioVrmRotation(quaternion, shown) ? 0 : quaternion.angleTo(shown);
      if (!least || turn < least.turn) least = { rotation, cutTo, quaternion, turn };
    }
    return least;
  };
  const start = leastCut(from, () => undefined)?.rotation;
  if (!start) return null;
  const apart = (rotation: Vec3) => rotation.reduce(
    (sum, value, axis) => sum + Math.abs(canonicalizeStudioVrmPoseAngle(value - start[axis])),
    0,
  );
  const continued = Math.min(...studioVrmControlRotations(bone, requested).map(apart));
  const least = leastCut(requested, (rotation) => apart(rotation) === continued ? start : undefined);
  if (!least) return null;
  return least.turn === 0
    ? { quaternion: requested.clone(), cutTo: null }
    : { quaternion: least.quaternion, cutTo: least.cutTo };
}

/** 화면에서 읽은 XYZ 각도에 같은 한계를 건다. `rotation`도 XYZ다. 한계에 걸리지 않으면 `null`이다. */
export function limitStudioVrmBakedRotation(
  bone: VRMHumanBoneName,
  rotation: Vec3,
  from: Vec3,
  limit: StudioVrmControlLimiter,
): { readonly rotation: Vec3; readonly cutTo: Vec3 } | null {
  const shown = (value: Vec3) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...value, "XYZ"));
  const limited = limitStudioVrmControlQuaternion(bone, shown(rotation), shown(from), limit);
  if (!limited?.cutTo) return null;
  const { x, y, z } = new THREE.Euler().setFromQuaternion(limited.quaternion, "XYZ");
  return { rotation: [x, y, z], cutTo: limited.cutTo };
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
    let unchanged = false;
    if (kept) {
      _bakeScratchEuler.set(kept[0], kept[1], kept[2], studioVrmPoseControlOrder(name));
      _bakeScratchQuatA.setFromEuler(_bakeScratchEuler);
      _bakeScratchEuler.set(rotation[0], rotation[1], rotation[2], "XYZ");
      _bakeScratchQuatB.setFromEuler(_bakeScratchEuler);
      unchanged = isSameStudioVrmRotation(_bakeScratchQuatA, _bakeScratchQuatB);
    }
    controls[name] = { rotation: kept && unchanged ? [...kept] : restoreStudioVrmBakedRotation(name, rotation) };
  }
  return controls;
}

function finiteQuaternionInto(node: THREE.Object3D, target: THREE.Quaternion): THREE.Quaternion | null {
  const quaternion = node.quaternion;
  if (
    ![quaternion.x, quaternion.y, quaternion.z, quaternion.w].every(Number.isFinite)
    || quaternion.lengthSq() <= QUATERNION_EPSILON
  ) {
    return null;
  }
  return target.copy(quaternion).normalize();
}

/**
 * Converts the currently rendered normalized-bone quaternion into the rotation-only authored form.
 * This is the transaction boundary that prevents a direction-authored preset from snapping to zero
 * on its first slider, gizmo, or IK edit.
 */
export function bakeStudioVrmRuntimeBoneRotation(node: THREE.Object3D): Vec3 | null {
  const quaternion = finiteQuaternionInto(node, _bakeScratchQuatA);
  if (!quaternion) return null;
  const euler = _bakeScratchEuler.setFromQuaternion(quaternion, "XYZ");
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
