import { isStudioHumanoidBoneName, getStudioHumanoidBoneDescriptor } from "./humanoid-bones";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { bringStudioVrmHandsTogether } from "./studio-vrm-hands-together";
import { turnStudioVrmRotationAround } from "./studio-vrm-pose-bake";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { FingerRotationMap, PoseBoneMap, PosePreset } from "./studio-vrm-poser-utils";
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

/**
 * 캐릭터 기준으로 옮긴 프리셋을 지금 캐릭터의 몸에 맞춘다. 두 손이 만나는 자세는 손을 모으고, 몸을 바닥에 대는 자세는 바닥에 붙인다.
 * 좌우를 뒤집은 자세면 `mirrored`를 켠다. 잠근 관절은 그대로 둔다.
 */
export function fitStudioVrmPresetToBody(
  vrm: VRM | null | undefined,
  { bodyOnFloor, handsTogether }: Pick<PosePreset, "bodyOnFloor" | "handsTogether">,
  pose: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  { lockedBones = [], mirrored = false }: { readonly lockedBones?: readonly string[]; readonly mirrored?: boolean } = {},
): PoseBoneMap {
  let { bones } = pose;
  if (handsTogether) {
    const [x, y, z] = handsTogether.apart;
    // 뒤집으면 두 손이 자리를 맞바꾼다. 옆으로 벌어진 만큼은 같고, 위아래와 앞뒤의 차이만 반대가 된다.
    bones = bringStudioVrmHandsTogether(vrm, pose, mirrored ? { ...handsTogether, apart: [x, -y, -z] } : handsTogether, lockedBones);
  }
  return bodyOnFloor ? restStudioVrmBodyOnFloor(vrm, { ...pose, bones }, lockedBones) : bones;
}
