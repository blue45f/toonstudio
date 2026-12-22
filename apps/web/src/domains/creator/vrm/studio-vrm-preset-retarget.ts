import { isStudioHumanoidBoneName, getStudioHumanoidBoneDescriptor } from "./humanoid-bones";
import { turnStudioVrmRotationAround } from "./studio-vrm-pose-bake";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/**
 * 프리셋의 회전은 앞을 +Z로 보고 적었다. 관절이 -Z를 앞으로 여기는 VRM 0.x 캐릭터에는 같은 동작이 되도록 옮겨 준다.
 * 팔다리의 `direction`은 화면 기준이라 그대로 두고, 손가락은 입힐 때 모델마다 굽는 쪽을 재므로 건드리지 않는다.
 * `appliedBones`를 주면 그 관절만 옮긴다. 잠겨서 남은 관절은 이미 모델 기준 값이다.
 */
export function retargetStudioVrmPresetPose(
  vrm: VRM | null | undefined,
  bones: PoseBoneMap,
  appliedBones?: readonly VRMHumanBoneName[],
): PoseBoneMap {
  if (!vrmBonesFaceBack(vrm)) return bones;
  const result = { ...bones };
  for (const [name, bone] of Object.entries(bones)) {
    if (!isStudioHumanoidBoneName(name) || !bone?.rotation || (appliedBones && !appliedBones.includes(name))) continue;
    if (getStudioHumanoidBoneDescriptor(name).region === "finger") continue;
    result[name] = { ...bone, rotation: turnStudioVrmRotationAround(bone.rotation) };
  }
  return result;
}
