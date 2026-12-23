import { Triangle, Vector3 } from "three";

import { findStudioVrmBodySpotInPose } from "./studio-vrm-body-spots";
import {
  STUDIO_VRM_TORSO,
  STUDIO_VRM_TRUNK,
  studioVrmHandBuriedInPose,
  visitStudioVrmTrianglesInPose,
} from "./studio-vrm-body-surface";
import { keepStudioVrmHandsInView } from "./studio-vrm-hands-in-view";
import { isStudioVrmLimbFree, moveStudioVrmLimbEnd, STUDIO_VRM_LIMB_IN_PLACE_M, studioVrmHandSize } from "./studio-vrm-limb-end";
import { createStudioVrmFrontRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";

import type { StudioVrmBodySpot } from "./studio-vrm-body-spots";
import type { FingerRotationMap, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 턱을 괴거나 경례하거나 자기 팔을 감싸듯 한 손을 몸의 한 자리에 대는 것. */
export interface StudioVrmHandOnBody {
  readonly hand: "leftHand" | "rightHand";
  readonly spot: StudioVrmBodySpot;
  /** 그 자리에서 손목까지. 손목부터 가운뎃손가락 뿌리까지를 1로 보며, 캐릭터의 왼쪽 · 위 · 앞이 +다. */
  readonly wrist: Vec3;
}

/** 살갗이 이만큼(m) 안에 있으면 닿은 것으로 본다. */
const TOUCHING = 0.015;
/** 자기 팔을 감쌀 때 팔을 펴는 정도의 한계. 다 편 길이를 1로 본다. */
const BENT = 0.8;
/** 서로의 팔을 잡는 두 손을 번갈아 옮기는 횟수. */
const TURNS = 6;

const onArm = (spot: StudioVrmBodySpot) => spot === "upperArm" || spot === "elbow";
const otherHand = (hand: "leftHand" | "rightHand") => (hand === "leftHand" ? "rightHand" : "leftHand");

/** `place`에 가장 가까운 손의 살갗. 그려진 손이 없으면 null이다. */
function nearestSkin(vrm: VRM, rig: VRM, hand: "leftHand" | "rightHand", place: Vector3): Vector3 | null {
  const triangle = new Triangle();
  const point = new Vector3();
  let nearest: Vector3 | null = null;
  visitStudioVrmTrianglesInPose(vrm, rig, new Set([hand]), (a, b, c) => {
    triangle.set(a, b, c).closestPointToPoint(place, point);
    if (!nearest || point.distanceToSquared(place) < nearest.distanceToSquared(place)) nearest = point.clone();
  });
  return nearest;
}

/** `rig`가 지금 취한 자세에서 손을 댈 자리를 찾아, 그 손목이 갈 곳을 알려 준다. 자리가 없으면 null이다. */
function createHold(vrm: VRM, rig: VRM, { hand, spot, wrist }: StudioVrmHandOnBody) {
  const found = findStudioVrmBodySpotInPose(vrm, rig, spot, hand);
  if (!found) return null;
  const at = (bone: VRMHumanBoneName) => rig.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
  const { upper, lower } = STUDIO_VRM_USER_IK_CHAINS[hand];
  const armLength = at(upper).distanceTo(at(lower)) + at(lower).distanceTo(at(hand));
  // 겉면은 한 번만 재고, 팔에 있는 자리는 그 팔을 따라 움직이게 한다.
  const carrier = onArm(spot) ? rig.humanoid.getNormalizedBoneNode(STUDIO_VRM_USER_IK_CHAINS[otherHand(hand)].upper)! : rig.scene;
  const carried = carrier.worldToLocal(found.clone());
  /** 댈 자리. 팔이 굵으면 한 팔이 들릴수록 다른 손의 자리도 높아져 두 팔이 서로를 얼굴까지 밀어 올리므로, 처음보다 높아지지 않게 한다. */
  const place = () => {
    const now = carrier.localToWorld(carried.clone());
    return now.setY(Math.min(now.y, found.y));
  };
  /** 댈 자리에서 손목까지. */
  const toWrist = new Vector3(...wrist).multiplyScalar(studioVrmHandSize(rig, hand));
  const ahead = new Vector3();
  /** 손목이 갈 곳. 어깨가 넓어 반대쪽 팔이 멀면, 팔을 다 펴서 닿기보다 굽힌 채 갈 수 있는 데까지만 간다. 몸을 돌아 나와야 하면 다 편다. */
  const target = () => {
    const shoulder = at(upper);
    const reach = place().add(toWrist).add(ahead).sub(shoulder);
    return (onArm(spot) ? reach.clampLength(0, armLength * (ahead.z > 0 ? 1 : BENT)) : reach).add(shoulder);
  };
  return {
    hand, spot, place, toWrist, target,
    /** 갈 곳을 앞으로 `out`(m)만큼 더 내민다. */
    push: (out: number) => { ahead.setZ(out); },
    isAway: () => at(hand).distanceTo(target()) >= STUDIO_VRM_LIMB_IN_PLACE_M,
  };
}

/**
 * 손을 몸에 대는 자세를 지금 캐릭터에 맞춘다.
 *
 * 머리 크기 · 목 길이 · 팔 길이는 캐릭터마다 달라서 같은 각도로는 손이 얼굴 앞에 뜨거나 얼굴 속에 묻힌다. 몸의 겉면에서 그 자리를
 * 찾아 손목을 옮기고, 손바닥이 향한 쪽은 바꾸지 않는다. 자리를 찾지 못하면 받은 자세를 그대로 돌려준다. 잠근 팔은 고른 자세와 다른
 * 곳에 있으므로, 그 팔은 옮기지도 않고 반대쪽 손이 잡으러 가지도 않는다.
 */
export function putStudioVrmHandsOnBody(
  vrm: VRM | null | undefined,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  contacts: readonly StudioVrmHandOnBody[],
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  if (!vrm?.scene) return bones;
  const rig = createStudioVrmFrontRig(vrm);
  const show = (next: PoseBoneMap) => {
    applyPoserVisualState(rig, { bones: next, fingerEdits, yOffset: 0 });
    return next;
  };
  show(bones);
  const holds = contacts
    .filter(({ hand, spot }) => isStudioVrmLimbFree(hand, lockedBones) && (!onArm(spot) || isStudioVrmLimbFree(otherHand(hand), lockedBones)))
    .flatMap((contact) => createHold(vrm, rig, contact) ?? []);
  if (!holds.some(({ isAway }) => isAway())) return bones;

  /** 손목을 모두 제자리로 옮긴 자세. 서로의 팔을 잡는 두 손은 한쪽을 옮기면 다른 쪽이 갈 곳도 바뀌므로 번갈아 옮긴다. */
  const settle = () => {
    let moved = show(bones);
    for (let turn = 0; turn < (holds.length > 1 ? TURNS : 1); turn += 1) {
      const away = holds.filter(({ isAway }) => isAway());
      if (away.length === 0) break;
      for (const { hand, target } of away) moved = show({ ...moved, ...moveStudioVrmLimbEnd(rig, hand, target()) });
    }
    return moved;
  };
  settle();
  for (const { hand, place, toWrist } of holds) {
    // 손가락이 짧은 캐릭터는 손목을 맞춰도 손끝이 뜬다. 가장 가까운 살갗이 그 자리에 닿을 때까지 더 옮긴다.
    const skin = nearestSkin(vrm, rig, hand, place());
    if (skin && skin.distanceTo(place()) > TOUCHING) toWrist.add(place()).sub(skin);
  }
  // 귀에 댄 손은 머리카락이나 두건 속에 있어도 자연스럽고, 앞으로 내밀면 귀에서 멀어진다.
  const hands = holds.filter(({ spot }) => spot !== "ear").map(({ hand, spot, push }) => ({
    measure: () => studioVrmHandBuriedInPose(vrm, rig, hand, spot === "chest" || onArm(spot) ? STUDIO_VRM_TORSO : STUDIO_VRM_TRUNK),
    // 몸이 둥글면 반대쪽 팔로 가는 손이 몸을 뚫고 지난다. 앞으로 돌아 나올 때까지 거듭 내민다.
    pushes: onArm(spot) ? 4 : 1,
    push,
  }));
  return keepStudioVrmHandsInView(rig, { bones, fingerEdits }, 1, hands, settle);
}
