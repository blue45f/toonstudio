import { Quaternion, Vector3 } from "three";

import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "./studio-vrm-asset-runtime";
import { studioVrmHandCoverInPose } from "./studio-vrm-body-surface";
import { isStudioVrmLimbFree, moveStudioVrmLimbEnd } from "./studio-vrm-limb-end";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { FingerRotationMap, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 두 손이 서로 만나는 자세. */
export interface StudioVrmHandsTogether {
  /** 오른손목에서 왼손목까지. 손목부터 가운뎃손가락 뿌리까지를 1로 보며, 캐릭터의 왼쪽 · 위 · 앞이 +다. */
  readonly apart: Vec3;
  /** 몸이 둥근 캐릭터의 모은 손이 얼굴이나 배에 가려질 때 내미는 쪽. 적지 않으면 가려지는 손은 모으지 않는다. */
  readonly clear?: "front" | "back";
}

const HANDS = ["leftHand", "rightHand"] as const;
/** 이만큼(m) 안이면 이미 만난 것으로 본다. */
const TOUCHING = 0.002;
/** 손의 4분의 1까지는 소매나 옷깃에 가려도 손 모양이 읽힌다. */
const HIDDEN = 0.25;
/** 손가락 뼈가 없는 캐릭터의 손 크기를 아래팔 길이로 어림하는 비율. */
const HAND_PER_FOREARM = 0.35;

function placeOf(rig: VRM, bone: VRMHumanBoneName): Vector3 | null {
  return rig.humanoid.getNormalizedBoneNode(bone)?.getWorldPosition(new Vector3()) ?? null;
}

function handSize(rig: VRM, side: "left" | "right"): number {
  const wrist = placeOf(rig, `${side}Hand`)!;
  const knuckle = placeOf(rig, `${side}MiddleProximal`) ?? placeOf(rig, `${side}IndexProximal`);
  return knuckle ? wrist.distanceTo(knuckle) : wrist.distanceTo(placeOf(rig, `${side}LowerArm`)!) * HAND_PER_FOREARM;
}

/**
 * 두 손이 만나는 자세를 지금 캐릭터의 몸에 맞춘다.
 *
 * 어깨너비 · 팔 길이 · 손 크기는 캐릭터마다 달라서 같은 각도로는 손이 벌어지거나 서로 뚫고 지나간다. 두 손의 한가운데는 그대로 두고
 * 서로의 자리만 `apart`로 맞추며, 손바닥이 향한 쪽은 바꾸지 않는다. 한쪽 팔이라도 잠갔으면 그 손은 고른 자세와 다른 곳에 있으므로
 * 모으지 않는다.
 */
export function bringStudioVrmHandsTogether(
  vrm: VRM | null | undefined,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  { apart, clear }: StudioVrmHandsTogether,
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  if (!vrm?.scene || !HANDS.every((hand) => isStudioVrmLimbFree(hand, lockedBones))) return bones;
  // 몸을 돌려 둔 캐릭터도 앞(+Z)을 보고 선 채로 맞춘다.
  const front = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Number(vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] ?? 0));
  const rig = createStudioVrmPoseEvaluationRig(vrm, { position: [0, 0, 0], rotation: front.toArray() });
  const take = (next: PoseBoneMap) => { applyPoserVisualState(rig, { bones: next, fingerEdits, yOffset: 0 }); };
  take(bones);
  const [left, right] = HANDS.map((hand) => placeOf(rig, hand)!) as [Vector3, Vector3];
  const missing = new Vector3(...apart).multiplyScalar((handSize(rig, "left") + handSize(rig, "right")) / 2).add(right).sub(left);
  if (missing.length() < TOUCHING) return bones;

  const out = new Vector3();
  /** 두 손을 모아 `out`만큼 내민 자세. */
  const joined = (): PoseBoneMap => ({
    ...bones,
    ...moveStudioVrmLimbEnd(rig, "leftHand", left.clone().addScaledVector(missing, 0.5).add(out)),
    ...moveStudioVrmLimbEnd(rig, "rightHand", right.clone().addScaledVector(missing, -0.5).add(out)),
  });
  const side = clear === "back" ? -1 : 1;
  const before = studioVrmHandCoverInPose(vrm, rig, side).share;
  let result = joined();
  take(result);
  let cover = studioVrmHandCoverInPose(vrm, rig, side);
  if (cover.share > HIDDEN && clear) {
    out.z = side * cover.depth;
    result = joined();
    take(result);
    cover = studioVrmHandCoverInPose(vrm, rig, side);
  }
  // 팔이 짧아 몸을 돌아 나오지 못하면, 손이 몸속으로 사라지느니 적어 둔 자리에 벌어진 채 둔다.
  return cover.share > Math.max(HIDDEN, before + 0.1) ? bones : result;
}
