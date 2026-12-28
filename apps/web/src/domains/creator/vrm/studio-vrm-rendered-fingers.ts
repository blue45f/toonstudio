import { POSER_FINGER_BONES } from "../studio-pose-presets";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { ZERO_ROTATION, resolveFingerAxes } from "./studio-vrm-poser-utils";

import type { FingerRotationMap, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { AutoGripFingerOverrides } from "./studio-vrm-prop-rig";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import type { Quaternion } from "three";

/*
 * 손가락 각도는 두 가지다. 저작값은 어느 모델에나 쓰는 약속된 방향이고, 적용할 때 모델 축에 맞춰 부호가 바뀐다.
 * 모델에서 읽은 값에는 그 부호가 이미 들어 있다. 이것을 저작값처럼 다시 적용하면 엄지가 반대로 꺾인다.
 */

interface FingerSnapshot {
  readonly vrm: VRM;
  readonly rigRevision: number;
  readonly fingers: ReadonlyMap<VRMHumanBoneName, { angles: Vec3; rotation: Quaternion }>;
}

/** 프리셋과 실행 취소는 화면 갱신 전에 이미 뼈대를 바꾼다. 직전에 그린 각도를 기준으로
 * 고정한 마디만 복원한 뒤, 새로 잠글 수 있는 마디까지 실제 회전을 기록한다. */
export function holdStudioVrmFingerRotations(
  vrm: VRM,
  previous: FingerSnapshot | null,
  next: FingerRotationMap,
  { rigRevision, webcamActive, locked, fixed, autoGrip, authored }: {
    rigRevision: number;
    webcamActive: boolean;
    locked?: readonly string[];
    fixed?: readonly string[];
    autoGrip?: AutoGripFingerOverrides;
    authored?: FingerRotationMap;
  },
): FingerSnapshot | null {
  if (webcamActive) return null;
  const prior = previous?.vrm === vrm && previous.rigRevision === rigRevision ? previous.fingers : null;
  const fingers = new Map<VRMHumanBoneName, { angles: Vec3; rotation: Quaternion }>();
  let changed = false;
  for (const name of POSER_FINGER_BONES) {
    const gripping = autoGrip?.[name]?.every(Number.isFinite);
    const angles = gripping ? authored?.[name] : next[name];
    if (!angles) continue;
    const before = prior?.get(name);
    const retained = before && (locked?.includes(name) || fixed?.includes(name))
      && before.angles.every((angle, i) => Math.abs(angle - angles[i]) < 1e-7) ? before : undefined;
    // 소품을 쥐는 동안에는 잠금을 화면에 적용하지 않는다. 원래 회전은 잠금과 저작값이 유지된 마디만 보관한다.
    if (gripping) {
      if (retained) fingers.set(name, retained);
      continue;
    }
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    if (!node) continue;
    if (retained) {
      if (!node.quaternion.equals(retained.rotation)) {
        node.quaternion.copy(retained.rotation);
        changed = true;
      }
      fingers.set(name, retained);
    } else {
      fingers.set(name, { angles: [...angles], rotation: node.quaternion.clone() });
    }
  }
  if (changed) {
    vrm.humanoid.update();
    vrm.scene.updateMatrixWorld(true);
  }
  return { vrm, rigRevision, fingers };
}

/** 모델에서 읽은 손가락을 보이던 그대로 돌려놓는다. */
export function applyStudioVrmRenderedFingers(vrm: VRM, bones: PoseBoneMap): void {
  for (const name of POSER_FINGER_BONES) {
    const rotation = bones[name]?.rotation;
    if (rotation) vrm.humanoid.getNormalizedBoneNode(name)?.rotation.set(rotation[0], rotation[1], rotation[2], "XYZ");
  }
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
}

/** 모델 축 회전을 저작값으로 되돌린다. 방향을 재려면 한 손의 손가락이 모두 있어야 한다. 모델의 자세는 그대로 둔다. */
export function toStudioVrmAuthoredFingers(vrm: VRM, rendered: FingerRotationMap): FingerRotationMap {
  const authored: FingerRotationMap = {};
  for (const side of ["left", "right"] as const) {
    const axes = resolveFingerAxes(vrm, rendered, side);
    for (const name of POSER_FINGER_BONES) {
      const rotation = name.startsWith(side) ? rendered[name] : undefined;
      if (rotation) authored[name] = axes.toAuthored(name, rotation);
    }
  }
  vrm.scene.updateMatrixWorld(true);
  return authored;
}

/** 편집하지 않은 손가락의 저작값. 엄지가 기준 자리에서 쉬지 않는 모델에서는 0이 아니다. */
export function restingStudioVrmAuthoredFinger(vrm: VRM, name: VRMHumanBoneName): Vec3 {
  return resolveFingerAxes(vrm, { [name]: ZERO_ROTATION }, name.startsWith("left") ? "left" : "right")
    .toAuthored(name, ZERO_ROTATION);
}

/** 지금 보이는 손가락을 저작값으로 읽는다. */
export function readStudioVrmAuthoredFingers(vrm: VRM): FingerRotationMap {
  const rendered: FingerRotationMap = {};
  for (const [name, bone] of Object.entries(bakeStudioVrmRuntimePose(vrm, POSER_FINGER_BONES)?.bones ?? {})) {
    if (bone?.rotation) rendered[name as keyof FingerRotationMap] = [...bone.rotation];
  }
  return toStudioVrmAuthoredFingers(vrm, rendered);
}
