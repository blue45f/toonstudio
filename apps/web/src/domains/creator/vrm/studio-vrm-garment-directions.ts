import { Quaternion, Vector3 } from "three";

import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "./studio-vrm-asset-runtime";
import { LIMB_BONE_ORDER, LIMB_CHILD_BONE } from "./studio-vrm-limb-aim";
import { studioVrmControlQuaternion } from "./studio-vrm-pose-bake";

import type { PoseBoneMap, Vec3 } from "./studio-vrm-pose-preset";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

type Limb = (typeof LIMB_BONE_ORDER)[number];
export interface StudioVrmGarmentPoseRig {
  readonly front: number;
  readonly axes: Partial<Record<Limb, Vec3>>;
  readonly torso: readonly VRMHumanBoneName[];
}

/** 실측할 때 정규화 뼈대의 기본 방향만 보관한다. 원본 메시의 부착 축은 모델마다 다르다. */
export function measureStudioVrmGarmentPoseRig(vrm: VRM): StudioVrmGarmentPoseRig | undefined {
  const rest = vrm.humanoid.normalizedRestPose;
  if (!rest) return undefined;
  const axes: StudioVrmGarmentPoseRig["axes"] = {};
  for (const name of LIMB_BONE_ORDER) {
    const next = LIMB_CHILD_BONE[name];
    const axis = rest[next]?.position;
    if (!rest[name] || !axis || !axis.every(Number.isFinite) || Math.hypot(...axis) < 1e-6) continue;
    axes[name] = new Vector3().fromArray(axis).normalize().toArray();
  }
  if (!Object.keys(axes).length) return undefined;
  const front: unknown = vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
  const torso = (["spine", "chest", "upperChest"] as const).filter((name) => rest[name]);
  return { front: typeof front === "number" && Number.isFinite(front) ? front : 0, axes, torso };
}

/** 프리셋의 시선 기준 방향과 원고에 기록한 관절 회전을 같은 정면에서 비교한다. */
export function studioVrmGarmentDirections(bones: PoseBoneMap, rig: StudioVrmGarmentPoseRig): PoseBoneMap {
  const result = { ...bones };
  const turn = (parent: Quaternion, name: VRMHumanBoneName) => {
    const local = bones[name]?.rotation;
    if (local?.every(Number.isFinite)) parent.multiply(studioVrmControlQuaternion(name, local));
    return parent;
  };
  const hips = turn(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rig.front), "hips");
  const chest = rig.torso.reduce(turn, hips.clone());
  const aim = (name: Limb, parent: Quaternion) => {
    const axis = rig.axes[name];
    if (!axis) return turn(parent, name);
    const target = bones[name]?.direction;
    const direction = new Vector3().fromArray(axis);
    if (target) {
      const next = "sideX" in target
        ? new Vector3(name.startsWith("left") ? target.sideX : -target.sideX, target.y, target.z ?? 0)
        : new Vector3(...target);
      if (!Number.isFinite(next.lengthSq()) || next.lengthSq() < 1e-6) return parent;
      // 팔꿈치와 무릎은 윗관절이 만든 회전도 함께 받는다.
      const local = next.normalize().applyQuaternion(parent.clone().invert());
      parent.multiply(new Quaternion().setFromUnitVectors(direction, local));
    } else {
      turn(parent, name);
    }
    result[name] = { direction: direction.applyQuaternion(parent).toArray() };
    return parent;
  };
  for (const side of ["left", "right"] as const) {
    const shoulder = turn(chest.clone(), `${side}Shoulder`);
    aim(`${side}LowerArm`, aim(`${side}UpperArm`, shoulder));
    aim(`${side}LowerLeg`, aim(`${side}UpperLeg`, hips.clone()));
  }
  return result;
}
