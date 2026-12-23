/**
 * 데생 인형의 관절 회전을 VRM 1.0 관절 회전으로 옮긴다.
 *
 * 몸통과 다리는 두 규약이 같다. 팔은 쉬는 자세가 다르다. 인형은 팔을 내리고 손바닥을 앞으로 보이고, VRM은 팔을 옆으로 뻗고 손바닥을 바닥으로 향한다.
 * 그래서 숫자를 그대로 입히면 팔이 옆으로 90° 벌어진 채 남는다.
 */
import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import { studioVrmPoseControlOrder } from "./studio-vrm-pose-bake";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioMannequinJointId, StudioMannequinVec3 } from "../scene-3d/studio-mannequin-model";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
/** 손바닥을 돌릴 때 아래팔이 맡는 몫과 한계(라디안). 손목이 다 돌면 살이 꼬인다. */
const FOREARM_TWIST_SHARE = 0.5;
const FOREARM_TWIST_MAX = MathUtils.degToRad(60);

const turnAbout = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);

function writeRotation(bone: VRMHumanBoneName, turn: Quaternion): PoseBoneMap {
  const { x, y, z } = new Euler().setFromQuaternion(turn, studioVrmPoseControlOrder(bone));
  return { [bone]: { rotation: [x, y, z] } };
}

/** 적지 않은 팔 관절은 내린 팔이다. 손을 적지 않으면 손바닥이 몸을 보는 VRM의 쉬는 손으로 둔다. */
export function studioVrmPoseFromMannequin(
  joints: Readonly<Partial<Record<StudioMannequinJointId, StudioMannequinVec3>>>,
): PoseBoneMap {
  const bones: PoseBoneMap = {};
  for (const [joint, rotation] of Object.entries(joints) as [StudioMannequinJointId, StudioMannequinVec3][]) {
    if (!/Arm|Hand/u.test(joint)) bones[joint === "pelvis" ? "hips" : joint as VRMHumanBoneName] = { rotation };
  }
  for (const [side, out] of [["left", 1], ["right", -1]] as const) {
    const turnOf = (part: "UpperArm" | "LowerArm" | "Hand") => (
      new Quaternion().setFromEuler(new Euler(...(joints[`${side}${part}`] ?? [0, 0, 0]), "XYZ"))
    );
    const lowered = turnAbout(Z, -out * Math.PI / 2);
    const raised = lowered.clone().invert();
    const forearm = raised.clone().multiply(turnOf("LowerArm")).multiply(lowered);
    const hand = new Quaternion();
    if (joints[`${side}Hand`]) {
      hand.copy(raised).multiply(turnOf("Hand")).multiply(turnAbout(Y, out * Math.PI / 2)).multiply(lowered);
      const twist = 2 * Math.atan2(hand.x, hand.w);
      const shared = Math.atan2(Math.sin(twist), Math.cos(twist)) * FOREARM_TWIST_SHARE;
      const forearmTwist = turnAbout(X, MathUtils.clamp(shared, -FOREARM_TWIST_MAX, FOREARM_TWIST_MAX));
      forearm.multiply(forearmTwist);
      hand.premultiply(forearmTwist.invert());
    }
    Object.assign(
      bones,
      writeRotation(`${side}UpperArm`, turnOf("UpperArm").multiply(lowered)),
      writeRotation(`${side}LowerArm`, forearm),
      writeRotation(`${side}Hand`, hand),
    );
  }
  return bones;
}
