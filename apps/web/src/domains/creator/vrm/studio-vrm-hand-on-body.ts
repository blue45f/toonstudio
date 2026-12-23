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

import type { StudioVrmBodySpot } from "./studio-vrm-body-spots";
import type { FingerRotationMap, PoseBoneMap, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 턱을 괴거나 경례하듯 한 손을 몸의 한 자리에 대는 자세. */
export interface StudioVrmHandOnBody {
  readonly hand: "leftHand" | "rightHand";
  readonly spot: StudioVrmBodySpot;
  /** 그 자리에서 손목까지. 손목부터 가운뎃손가락 뿌리까지를 1로 보며, 캐릭터의 왼쪽 · 위 · 앞이 +다. */
  readonly wrist: Vec3;
}

/** 살갗이 이만큼(m) 안에 있으면 닿은 것으로 본다. */
const TOUCHING = 0.015;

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

/**
 * 한 손을 몸에 대는 자세를 지금 캐릭터에 맞춘다.
 *
 * 머리 크기 · 목 길이 · 팔 길이는 캐릭터마다 달라서 같은 각도로는 손이 얼굴 앞에 뜨거나 얼굴 속에 묻힌다. 몸의 겉면에서 그 자리를
 * 찾아 손목을 옮기고, 손바닥이 향한 쪽은 바꾸지 않는다. 그 팔을 잠갔거나 자리를 찾지 못하면 받은 자세를 그대로 돌려준다.
 */
export function putStudioVrmHandOnBody(
  vrm: VRM | null | undefined,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  { hand, spot, wrist }: StudioVrmHandOnBody,
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  if (!vrm?.scene || !isStudioVrmLimbFree(hand, lockedBones)) return bones;
  const rig = createStudioVrmFrontRig(vrm);
  applyPoserVisualState(rig, { bones, fingerEdits, yOffset: 0 });
  const place = findStudioVrmBodySpotInPose(vrm, rig, spot, hand);
  if (!place) return bones;
  const target = place.clone().addScaledVector(new Vector3(...wrist), studioVrmHandSize(rig, hand));
  if (rig.humanoid.getNormalizedBoneNode(hand)!.getWorldPosition(new Vector3()).distanceTo(target) < STUDIO_VRM_LIMB_IN_PLACE_M) return bones;

  const move = (out: number): PoseBoneMap => {
    const moved = { ...bones, ...moveStudioVrmLimbEnd(rig, hand, target) };
    applyPoserVisualState(rig, { bones: moved, fingerEdits, yOffset: 0 });
    // 손가락이 짧은 캐릭터는 손목을 맞춰도 손끝이 뜬다. 가장 가까운 살갗이 그 자리에 닿을 때까지 더 옮긴다.
    const skin = nearestSkin(vrm, rig, hand, place);
    const reach = skin && skin.distanceTo(place) > TOUCHING ? place.clone().sub(skin) : new Vector3();
    if (out === 0 && reach.lengthSq() === 0) return moved;
    return { ...bones, ...moveStudioVrmLimbEnd(rig, hand, target.clone().add(reach).add(new Vector3(0, 0, out))) };
  };
  // 귀에 댄 손은 머리카락이나 두건 속에 있어도 자연스럽고, 앞으로 내밀면 귀에서 멀어진다.
  if (spot === "ear") return move(0);
  const measure = () => studioVrmHandBuriedInPose(vrm, rig, hand, spot === "chest" ? STUDIO_VRM_TORSO : STUDIO_VRM_TRUNK);
  return keepStudioVrmHandsInView(rig, { bones, fingerEdits }, { measure, side: 1, pushOut: true }, move);
}
