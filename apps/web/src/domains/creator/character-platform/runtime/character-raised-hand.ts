import { Line3, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import { applyCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { createCharacterPoseEvaluationVrm } from "./character-pose-preset-document";

import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

type Side = "left" | "right";

function direction(vector: Vector3) {
  const length = vector.length();
  if (!Number.isFinite(length) || length < 1e-6) throw new Error("팔과 손바닥의 방향을 확인할 수 없어요.");
  return vector.divideScalar(length);
}

function frame(axis: Vector3, reference: Vector3) {
  const x = direction(axis.clone());
  const z = direction(x.clone().cross(reference));
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

function align(turn: Quaternion, from: Vector3, to: Vector3) {
  return new Quaternion().setFromUnitVectors(direction(from.clone().applyQuaternion(turn)), to).multiply(turn);
}

/** 모델의 어깨 폭과 손허리 관절을 기준으로 손바닥이 얼굴 옆에서 앞을 보도록 한 팔만 올린다. */
export function raisedHandBones(source: VRM, pose: CharacterPoseDocumentV3, side: Side) {
  const rig = createCharacterPoseEvaluationVrm(source, pose);
  const upper = `${side}UpperArm` as const;
  const lower = `${side}LowerArm` as const;
  const wrist = `${side}Hand` as const;
  // 직전 프레임이나 이미 올린 팔의 비틀림을 누적하지 않는다. 몸통과 손가락은 원고 값을 쓴다.
  const bones = { ...pose.bones };
  delete bones[upper];
  delete bones[lower];
  delete bones[wrist];
  applyCharacterPoseRuntimeV3(rig, { ...pose, bones });
  const joint = (name: VRMHumanBoneName) => {
    const node = rig.humanoid.getNormalizedBoneNode(name);
    if (!node?.parent) throw new Error("이 모델의 팔과 손가락 연결을 확인할 수 없어요.");
    return node;
  };
  const point = (name: VRMHumanBoneName) => joint(name).getWorldPosition(new Vector3());
  const shoulder = point(upper), elbow = point(lower), hand = point(wrist);
  const arm = elbow.clone().sub(shoulder), forearm = hand.clone().sub(elbow);
  const length = arm.length() + forearm.length();
  const middle = point(`${side}MiddleProximal`).sub(hand);
  const across = point(`${side}IndexProximal`).sub(point(`${side}LittleProximal`));
  const sign = side === "left" ? 1 : -1;
  const palm = direction(middle.clone().cross(across).multiplyScalar(sign));

  const up = new Vector3(0, 1, 0);
  const front = direction(point("leftUpperArm").sub(point("rightUpperArm")).cross(up));
  const out = up.clone().cross(front).multiplyScalar(sign);
  const aim = (x: number, y: number, z: number) => direction(out.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(front, z));
  // 머리가 크고 팔이 짧은 체형은 팔꿈치를 더 벌려 눈과 손끝이 포개지지 않게 한다.
  const eyeSpan = rig.humanoid.getNormalizedBoneNode("leftEye") && rig.humanoid.getNormalizedBoneNode("rightEye")
    ? point("leftEye").distanceTo(point("rightEye")) : 0;
  const wide = MathUtils.smoothstep(eyeSpan / length, 0.22, 0.55);
  const upperGoal = aim(0.66 + 0.29 * wide, -0.49 + 0.56 * wide, 0.61 - 0.29 * wide);
  const lowerGoal = aim(0.06 + 0.68 * wide, 0.97 - 0.08 * wide, 0.13);
  const upperTurn = frame(upperGoal, lowerGoal).multiply(frame(arm, across).invert());
  const handTurn = frame(aim(0.08 + 0.21 * wide, 1, 0.02), front).multiply(frame(middle, palm).invert());
  // 손목만 뒤집지 않도록 팔꿈치의 굽힘을 유지하며 아래팔에 회전을 나눈다.
  const lowerTurn = align(upperTurn, forearm, lowerGoal).slerp(align(handTurn, forearm, lowerGoal), 0.85);
  const restByJoint = new Map(([upper, lower, wrist] as const).map(name => [name, joint(name).getWorldQuaternion(new Quaternion())] as const));
  for (const [name, turn] of [[upper, upperTurn], [lower, lowerTurn], [wrist, handTurn]] as const) {
    const node = joint(name), rest = restByJoint.get(name);
    if (!node.parent || !rest) throw new Error("팔 관절의 기준 회전을 확인할 수 없어요.");
    node.quaternion.copy(node.parent.getWorldQuaternion(new Quaternion()).invert().multiply(turn).multiply(rest).normalize());
    bones[name] = node.quaternion.toArray();
  }

  const raised = point(wrist), bent = point(lower), head = point("head");
  const reach = point(`${side}MiddleProximal`).sub(raised);
  const other = point(side === "left" ? "rightHand" : "leftHand");
  const chain = [new Line3(shoulder, bent), new Line3(bent, raised), new Line3(raised, raised.clone().addScaledVector(reach, 2))];
  const closeTo = (p: Vector3) => chain.some(line => line.closestPointToPoint(p, true, new Vector3()).distanceTo(p) < length * 0.23);
  if (Math.abs(shoulder.distanceTo(bent) - arm.length()) > length * 0.005
    || Math.abs(bent.distanceTo(raised) - forearm.length()) > length * 0.005
    || raised.clone().sub(bent).angleTo(reach) > Math.PI / 5 || direction(reach).y < 0.85
    || raised.clone().sub(head).dot(out) < length * 0.32 || closeTo(head) || closeTo(other)) {
    throw new Error("이 자세에서는 다른 부위에 닿지 않게 손을 들기 어려워요.");
  }
  return bones;
}
