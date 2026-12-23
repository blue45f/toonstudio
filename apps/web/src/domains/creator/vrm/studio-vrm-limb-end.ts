import { keepStudioVrmLimbEndFacing } from "./studio-vrm-full-body-ik";
import { bakeStudioVrmRuntimePose, restoreStudioVrmBakedRotation } from "./studio-vrm-pose-bake";
import { solveStudioVrmUserIk, STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmUserIkEffector } from "./studio-vrm-user-ik";
import type { VRM } from "@pixiv/three-vrm";
import type { Vector3 } from "three";

/** 잠근 관절이 없어 옮길 수 있는 팔이나 다리인지. */
export function isStudioVrmLimbFree(effector: StudioVrmUserIkEffector, lockedBones: readonly string[]): boolean {
  const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[effector];
  return ![upper, lower, end].some((bone) => lockedBones.includes(bone));
}

/**
 * `rig`가 지금 취한 자세에서 손목 · 발목을 `target`(세계 좌표)으로 옮기는 관절 값. 손바닥과 발바닥이 향한 쪽은 그대로다.
 * 닿지 않으면 닿는 데까지 옮기고, 풀 수 없으면 빈 값을 준다. `rig`는 바꾸지 않는다.
 */
export function moveStudioVrmLimbEnd(rig: VRM, effector: StudioVrmUserIkEffector, target: Vector3): PoseBoneMap {
  const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[effector];
  const bakedPose = bakeStudioVrmRuntimePose(rig);
  const solved = bakedPose && solveStudioVrmUserIk(rig, { effector, targetWorld: target, bakedPose })?.bones;
  if (!solved) return {};
  const turned = { ...solved, [end]: { rotation: keepStudioVrmLimbEndFacing(bakedPose.bones, solved, effector) } };
  return Object.fromEntries([upper, lower, end].map((bone) => (
    [bone, { rotation: restoreStudioVrmBakedRotation(bone, turned[bone]!.rotation!) }]
  )));
}
