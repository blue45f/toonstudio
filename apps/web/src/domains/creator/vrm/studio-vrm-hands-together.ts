import { Vector3 } from "three";

import { studioVrmHandCoverInPose } from "./studio-vrm-body-surface";
import { keepStudioVrmHandsInView } from "./studio-vrm-hands-in-view";
import { isStudioVrmLimbFree, moveStudioVrmLimbEnd, STUDIO_VRM_LIMB_IN_PLACE_M, studioVrmHandSize } from "./studio-vrm-limb-end";
import { createStudioVrmFrontRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { FingerRotationMap, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 두 손이 서로 만나는 자세. */
export interface StudioVrmHandsTogether {
  /** 오른손목에서 왼손목까지. 손목부터 가운뎃손가락 뿌리까지를 1로 보며, 캐릭터의 왼쪽 · 위 · 앞이 +다. */
  readonly apart: Vec3;
  /** 몸이 둥근 캐릭터의 모은 손이 얼굴이나 배에 가려질 때 내미는 쪽. 적지 않으면 가려지는 손은 모으지 않는다. */
  readonly clear?: "front" | "back";
}

const HANDS = ["leftHand", "rightHand"] as const;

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
  const rig = createStudioVrmFrontRig(vrm);
  applyPoserVisualState(rig, { bones, fingerEdits, yOffset: 0 });
  const [left, right] = HANDS.map((hand) => rig.humanoid.getNormalizedBoneNode(hand)!.getWorldPosition(new Vector3())) as [Vector3, Vector3];
  const size = (studioVrmHandSize(rig, "leftHand") + studioVrmHandSize(rig, "rightHand")) / 2;
  const missing = new Vector3(...apart).multiplyScalar(size).add(right).sub(left);
  if (missing.length() < STUDIO_VRM_LIMB_IN_PLACE_M) return bones;

  const side = clear === "back" ? -1 : 1;
  const forward = new Vector3();
  const hands = { measure: () => studioVrmHandCoverInPose(vrm, rig, side), pushes: clear ? 1 : 0, push: (out: number) => { forward.setZ(out); } };
  return keepStudioVrmHandsInView(rig, { bones, fingerEdits }, side, [hands], () => ({
    ...bones,
    ...moveStudioVrmLimbEnd(rig, "leftHand", left.clone().addScaledVector(missing, 0.5).add(forward)),
    ...moveStudioVrmLimbEnd(rig, "rightHand", right.clone().addScaledVector(missing, -0.5).add(forward)),
  }));
}
