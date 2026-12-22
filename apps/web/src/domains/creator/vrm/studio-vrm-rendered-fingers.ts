import { POSER_FINGER_BONES } from "../studio-pose-presets";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { resolveFingerAdductPolarity, resolveFingerCurlPolarity } from "./studio-vrm-poser-utils";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/*
 * 손가락 각도는 두 가지다. 저작값은 어느 모델에나 쓰는 약속된 방향이고, 적용할 때 모델 축에 맞춰 부호가 바뀐다.
 * 모델에서 읽은 값에는 그 부호가 이미 들어 있다. 이것을 저작값처럼 다시 적용하면 엄지가 반대로 꺾인다.
 */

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
  const held = POSER_FINGER_BONES.flatMap((name) => {
    const node = vrm.humanoid.getNormalizedBoneNode(name);
    return node ? [{ node, rotation: node.quaternion.clone() }] : [];
  });
  const authored: FingerRotationMap = {};
  for (const side of ["left", "right"] as const) {
    const curl = resolveFingerCurlPolarity(vrm, rendered, side);
    const adduct = resolveFingerAdductPolarity(vrm, rendered, side);
    for (const name of POSER_FINGER_BONES) {
      const rotation = name.startsWith(side) ? rendered[name] : undefined;
      if (rotation) authored[name] = [rotation[0], rotation[1] * (name.includes("Thumb") ? -adduct : adduct), rotation[2] * curl];
    }
  }
  // 방향을 처음 재는 동안에는 손가락이 움직인다.
  for (const { node, rotation } of held) node.quaternion.copy(rotation);
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  return authored;
}

/** 지금 보이는 손가락을 저작값으로 읽는다. */
export function readStudioVrmAuthoredFingers(vrm: VRM): FingerRotationMap {
  const rendered: FingerRotationMap = {};
  for (const [name, bone] of Object.entries(bakeStudioVrmRuntimePose(vrm, POSER_FINGER_BONES)?.bones ?? {})) {
    if (bone?.rotation) rendered[name as keyof FingerRotationMap] = [...bone.rotation];
  }
  return toStudioVrmAuthoredFingers(vrm, rendered);
}
