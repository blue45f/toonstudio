import { isStudioHumanoidBoneName, getStudioHumanoidBoneDescriptor } from "./humanoid-bones";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { putStudioVrmHandsOnBody } from "./studio-vrm-hand-on-body";
import { restStudioVrmHands } from "./studio-vrm-hand-rest";
import { bringStudioVrmHandsTogether } from "./studio-vrm-hands-together";
import { turnStudioVrmRotationAround } from "./studio-vrm-pose-bake";
import { seatStudioVrmHands } from "./studio-vrm-seated-hands";
import { levelStudioVrmSoles, standStudioVrmOnSoles } from "./studio-vrm-sole-level";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { FingerRotationMap, PoseBoneMap, PosePreset } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

const isFinger = (bone: string) => isStudioHumanoidBoneName(bone) && getStudioHumanoidBoneDescriptor(bone).region === "finger";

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
    if (!isStudioHumanoidBoneName(name) || !bone?.rotation || isFinger(name) || (appliedBones && !appliedBones.includes(name))) continue;
    result[name] = { ...bone, rotation: turnStudioVrmRotationAround(bone.rotation) };
  }
  return result;
}

/** 몸 관절과 함께 적힌 손가락 회전. */
function fingersIn(bones: PoseBoneMap): FingerRotationMap {
  return Object.fromEntries(Object.entries(bones).flatMap(([bone, { rotation }]) => (rotation && isFinger(bone) ? [[bone, rotation]] : [])));
}

/**
 * 캐릭터 기준으로 옮긴 프리셋을 지금 캐릭터의 몸에 맞춘다. 두 손이 만나는 자세는 손을 모으고, 손을 얼굴 · 가슴 · 팔에 대는 자세는
 * 그 자리에 대고, 손을 몸에 얹는 자세는 살갗에 맞춘다. 바닥을 딛는 발은 발바닥을 평평하게 놓고, 몸을 바닥에 대는 자세는 바닥에 붙인다.
 * 좌우를 뒤집은 자세면 `mirrored`를 켠다. 잠근 관절은 그대로 둔다. 손가락을 따로 주지 않으면 `bones`에 적힌 것을 쓴다.
 */
export function fitStudioVrmPresetToBody(
  vrm: VRM | null | undefined,
  { clearanceM, bodyOnFloor, handsTogether, handsOnBody, handsRest, handsInLap }: Pick<PosePreset, "clearanceM" | "bodyOnFloor" | "handsTogether" | "handsOnBody" | "handsRest" | "handsInLap">,
  { bones: authored, fingerEdits = fingersIn(authored) }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  { lockedBones = [], mirrored = false }: { readonly lockedBones?: readonly string[]; readonly mirrored?: boolean } = {},
): PoseBoneMap {
  let bones = authored;
  if (handsTogether) {
    const [x, y, z] = handsTogether.apart;
    // 뒤집으면 두 손이 자리를 맞바꾼다. 옆으로 벌어진 만큼은 같고, 위아래와 앞뒤의 차이만 반대가 된다.
    const contact = mirrored ? { ...handsTogether, apart: [x, -y, -z] as const } : handsTogether;
    bones = bringStudioVrmHandsTogether(vrm, { bones, fingerEdits }, contact, lockedBones);
  }
  if (handsOnBody) {
    const contacts = mirrored ? handsOnBody.map(({ hand, spot, wrist: [x, y, z] }) => (
      { hand: hand === "leftHand" ? "rightHand" : "leftHand", spot, wrist: [-x, y, z] } as const
    )) : handsOnBody;
    bones = putStudioVrmHandsOnBody(vrm, { bones, fingerEdits }, contacts, lockedBones);
  }
  if (handsRest) {
    const rests = mirrored ? handsRest.map(({ hand, on }) => ({ hand: hand === "leftHand" ? "rightHand" : "leftHand", on } as const)) : handsRest;
    bones = restStudioVrmHands(vrm, { bones, fingerEdits }, rests, lockedBones);
  }
  if (handsInLap && !handsTogether && !handsOnBody && !handsRest) {
    bones = seatStudioVrmHands(vrm, bones, fingerEdits, lockedBones);
  }
  // 뛰거나 나는 자세의 발은 바닥을 딛지 않는다.
  if (clearanceM) return bones;
  return bodyOnFloor
    ? restStudioVrmBodyOnFloor(vrm, { bones: levelStudioVrmSoles(vrm, { bones, fingerEdits }, lockedBones).bones, fingerEdits }, lockedBones)
    : standStudioVrmOnSoles(vrm, { bones, fingerEdits }, lockedBones);
}
