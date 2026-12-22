import { Euler, Quaternion, Vector3 } from "three";

import { lowestStudioVrmBodyPointsInPose } from "./studio-vrm-body-surface";
import { keepStudioVrmLimbEndFacing } from "./studio-vrm-full-body-ik";
import { bakeStudioVrmRuntimePose, restoreStudioVrmBakedRotation } from "./studio-vrm-pose-bake";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { solveStudioVrmUserIk, STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmUserIkEffector } from "./studio-vrm-user-ik";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import type { Object3D } from "three";

/** 이만큼(m) 안이면 바닥에 닿은 것으로 본다. */
const TOUCHING = 0.002;
/** 한 곳을 옮기면 다른 부위의 높이도 조금 달라져 되풀이한다. */
const MAX_PASSES = 8;
/** 머리가 큰 캐릭터가 누울 때 목을 더 굽히는 한계(라디안). */
const MAX_NECK_BEND = 0.6;
const UP = new Vector3(0, 1, 0);
const END_EFFECTORS: readonly StudioVrmUserIkEffector[] = ["leftFoot", "rightFoot", "leftHand", "rightHand"];

/** 손·발을 위로 `by`(m)만큼 옮긴다. 손바닥과 발바닥이 향한 쪽은 그대로다. */
function raiseLimbEnd(rig: VRM, effector: StudioVrmUserIkEffector, by: number): PoseBoneMap {
  const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[effector];
  const target = rig.humanoid.getNormalizedBoneNode(end)?.getWorldPosition(new Vector3());
  const bakedPose = bakeStudioVrmRuntimePose(rig);
  if (!target || !bakedPose) return {};
  target.y += by;
  const solved = solveStudioVrmUserIk(rig, { effector, targetWorld: target, bakedPose })?.bones;
  if (!solved) return {};
  const turned = { ...solved, [end]: { rotation: keepStudioVrmLimbEndFacing(bakedPose.bones, solved, effector) } };
  return Object.fromEntries([upper, lower, end].map((bone) => (
    [bone, { rotation: restoreStudioVrmBakedRotation(bone, turned[bone]!.rotation!) }]
  )));
}

/** 머리의 가장 낮은 점 `lowest`가 `by`(m)만큼 올라오게 목을 굽힌다. `start`는 굽히기 전 목의 회전이다. */
function bendNeck(neck: Object3D, lowest: Vector3, by: number, start: Quaternion): PoseBoneMap {
  const lever = lowest.clone().sub(neck.getWorldPosition(new Vector3()));
  const turn = new Quaternion().setFromAxisAngle(
    lever.clone().cross(UP).normalize(),
    Math.atan2(by, Math.hypot(lever.x, lever.z)),
  );
  const bent = neck.parent!.getWorldQuaternion(new Quaternion()).invert()
    .multiply(turn).multiply(neck.getWorldQuaternion(new Quaternion()));
  const angle = start.angleTo(bent);
  if (angle > MAX_NECK_BEND) bent.slerpQuaternions(start, bent.clone(), MAX_NECK_BEND / angle);
  const { x, y, z } = new Euler().setFromQuaternion(bent, "XYZ");
  return { neck: { rotation: [x, y, z] } };
}

/**
 * 팔다리 끝을 옮길 때 함께 움직이는 부위. 팔이 긴 캐릭터는 손목이, 장화를 신은 캐릭터는 종아리가 먼저 바닥에 닿는다.
 * 종아리의 가장 낮은 점이 발목보다 무릎에 가까우면 바닥에 댄 무릎이므로 발과 나눈다.
 */
function partsOfEnd(rig: VRM, lowest: ReadonlyMap<VRMHumanBoneName, Vector3>, effector: StudioVrmUserIkEffector): VRMHumanBoneName[] {
  const { kind, lower, end } = STUDIO_VRM_USER_IK_CHAINS[effector];
  if (kind === "hand") return [end, lower];
  const shin = lowest.get(lower);
  const from = (bone: VRMHumanBoneName) => shin!.distanceTo(rig.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3()));
  return shin && from(end) < from(lower) ? [end, lower] : [end];
}

/**
 * 엉덩이 · 무릎 · 등을 바닥에 대는 자세를 지금 캐릭터의 몸에 맞춘다.
 *
 * 팔다리 길이와 머리 크기는 캐릭터마다 달라서 같은 각도로는 엉덩이와 두 발이 함께 바닥에 닿지 않고, 팔이 길면 손끝으로 선다.
 * 몸통과 다리가 놓인 가장 낮은 높이를 바닥으로 보고 두 발을 그 높이에 붙이며, 손과 머리는 그 아래로 내려가지 않게 한다.
 * 잠근 팔다리와 목은 옮기지 않으므로 몸통처럼 바닥을 정하는 쪽에 넣는다.
 */
export function restStudioVrmBodyOnFloor(
  vrm: VRM | null | undefined,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  if (!vrm?.scene) return bones;
  const rig = createStudioVrmPoseEvaluationRig(vrm);
  const freeEnds = END_EFFECTORS.filter((effector) => {
    const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[effector];
    return ![upper, lower, end].some((bone) => lockedBones.includes(bone));
  });
  const freeNeck = lockedBones.includes("neck") ? null : rig.humanoid.getNormalizedBoneNode("neck");
  const neckBefore = new Quaternion();
  let rested = bones;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    applyPoserVisualState(rig, { bones: rested, fingerEdits, yOffset: 0 });
    if (pass === 0 && freeNeck) neckBefore.copy(freeNeck.quaternion);
    const lowest = lowestStudioVrmBodyPointsInPose(vrm, rig);
    const heightOf = (parts: readonly VRMHumanBoneName[]) => Math.min(...parts.flatMap((part) => lowest.get(part)?.y ?? []));
    const ends = freeEnds.map((effector) => [effector, partsOfEnd(rig, lowest, effector)] as const);
    const fitted = new Set<VRMHumanBoneName>([...ends.flatMap(([, parts]) => parts), ...(freeNeck ? ["head"] as const : [])]);
    const floor = heightOf([...lowest.keys()].filter((part) => !fitted.has(part)));
    // 메시가 없는 뼈대는 잴 몸이 없다.
    if (!Number.isFinite(floor)) break;

    const moved: PoseBoneMap = {};
    for (const [effector, parts] of ends) {
      const sunk = floor - heightOf(parts);
      const isOff = STUDIO_VRM_USER_IK_CHAINS[effector].kind === "foot" ? Math.abs(sunk) >= TOUCHING : sunk >= TOUCHING;
      if (isOff && Number.isFinite(sunk)) Object.assign(moved, raiseLimbEnd(rig, effector, sunk));
    }
    const head = lowest.get("head");
    if (freeNeck && head && floor - head.y >= TOUCHING) Object.assign(moved, bendNeck(freeNeck, head, floor - head.y, neckBefore));
    if (Object.keys(moved).length === 0) break;
    rested = { ...rested, ...moved };
  }
  return rested;
}
