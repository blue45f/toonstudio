/**
 * 사진·웹캠에서 읽은 자세를 데생 인형의 관절 각도로 옮긴다.
 *
 * 자세 계산은 팔을 옆으로 뻗고 쉬는 VRM을 기준으로 답을 낸다. 인형은 팔을 내리고 손바닥을 앞으로 보인 채 쉰다.
 * 몸통과 다리는 쉬는 자세가 같아 각도를 그대로 쓰지만, 팔에 그대로 넣으면 팔이 90° 어긋난다.
 */
import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import { getStudioMannequinJointLimit, isStudioMannequinJointId } from "./studio-mannequin-model";

import type { StudioMannequinJointId, StudioMannequinVec3 } from "./studio-mannequin-model";
import type { BoneEulerMap } from "../vrm/studio-vrm-pose-solver";

type Side = "left" | "right";
export type MannequinJointRotations = Record<StudioMannequinJointId, StudioMannequinVec3>;
type Joints = Readonly<Partial<MannequinJointRotations>>;
/** 화면에서 본 손의 회전. 손가락이 아래로, 손바닥이 카메라 쪽으로 놓인 손이 0이다. */
export type MannequinHandTurns = Readonly<Partial<Record<Side, Quaternion>>>;

const REST: StudioMannequinVec3 = [0, 0, 0];
const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
/** 쉬는 인형의 팔은 아래로 뻗는다. */
const DOWN = new Vector3(0, -1, 0);
const FULL_TURN = Math.PI * 2;
const UPPER_ARM_STEPS = 24;
/** 손바닥이 덜 돌아간 것보다 팔이 엉뚱한 곳을 가리키는 것이 눈에 띈다. 팔이 5° 벗어나면 손바닥 35°와 맞먹는다. */
const HAND_WEIGHT = 0.02;

const turnOf = (angles: StudioMannequinVec3 = REST) => new Quaternion().setFromEuler(new Euler(...angles, "XYZ"));
const turnAbout = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const pointing = (turn: Quaternion) => DOWN.clone().applyQuaternion(turn);

/** 범위를 벗어난 각도는 둘레에서 더 가까운 끝에 둔다. -175°는 -38°보다 178°에 가깝다. */
function nearestInRange(angle: number, [min, max]: readonly [number, number]): number {
  const wrap = (value: number) => Math.atan2(Math.sin(value), Math.cos(value));
  const turned = wrap(angle);
  if (turned >= min && turned <= max) return turned;
  return Math.abs(wrap(turned - min)) < Math.abs(wrap(turned - max)) ? min : max;
}

/** 관절 한계 안에서 이 회전에 가장 가까운 각도. 한 회전을 적는 XYZ 각도는 두 벌이라 둘 다 본다. */
export function closestMannequinJointAngles(joint: StudioMannequinJointId, turn: Quaternion): StudioMannequinVec3 {
  const { x, y, z } = new Euler().setFromQuaternion(turn, "XYZ");
  const limit = getStudioMannequinJointLimit(joint);
  const [first, second] = [[x, y, z], [x + Math.PI, Math.PI - y, z + Math.PI]].map(([a, b, c]): StudioMannequinVec3 =>
    [nearestInRange(a!, limit.x), nearestInRange(b!, limit.y), nearestInRange(c!, limit.z)]);
  return turnOf(first).angleTo(turn) <= turnOf(second).angleTo(turn) ? first! : second!;
}

/** 위팔을 정해 두고 팔꿈치, 아래팔 비틀림, 손목을 맞춘다. */
function bendArm(side: Side, upper: StudioMannequinVec3, forearm: Vector3, hand: Quaternion) {
  const limit = getStudioMannequinJointLimit(`${side}LowerArm`);
  const upperTurn = turnOf(upper);
  // 팔꿈치는 X축으로만 접힌다.
  const target = forearm.clone().applyQuaternion(upperTurn.clone().invert());
  const bend = nearestInRange(Math.atan2(-target.z, -target.y), limit.x);
  const lowerTurn = upperTurn.multiply(turnAbout(X, bend));
  // 손바닥은 아래팔이 한계까지 돌리고 나머지를 손목이 맡는다.
  const wrist = lowerTurn.clone().invert().multiply(hand);
  const twist = MathUtils.clamp(Math.atan2(Math.sin(2 * Math.atan2(wrist.y, wrist.w)), Math.cos(2 * Math.atan2(wrist.y, wrist.w))), ...limit.y);
  wrist.premultiply(turnAbout(Y, -twist));
  const handAngles = closestMannequinJointAngles(`${side}Hand`, wrist);
  return {
    upper,
    lower: [bend, twist, 0] as StudioMannequinVec3,
    hand: handAngles,
    forearmMiss: pointing(lowerTurn).angleTo(forearm),
    handMiss: turnOf(handAngles).angleTo(wrist),
  };
}

/** 위팔을 제 길이 축 둘레로 돌려 가며, 두 마디의 방향과 손바닥이 가장 잘 맞는 팔을 찾는다. */
function fitArm(side: Side, upperArm: Vector3, forearm: Vector3, hand: Quaternion) {
  const straight = new Quaternion().setFromUnitVectors(DOWN, upperArm);
  const armAt = (turn: number) => {
    const upper = closestMannequinJointAngles(`${side}UpperArm`, straight.clone().multiply(turnAbout(Y, turn)));
    const arm = bendArm(side, upper, forearm, hand);
    const upperMiss = pointing(turnOf(upper)).angleTo(upperArm);
    return { ...arm, turn, miss: upperMiss ** 2 + arm.forearmMiss ** 2 + HAND_WEIGHT * arm.handMiss ** 2 };
  };
  let best = armAt(0);
  const tryTurn = (turn: number) => {
    const arm = armAt(turn);
    if (arm.miss < best.miss) best = arm;
  };
  for (let step = 1; step < UPPER_ARM_STEPS; step += 1) tryTurn(step * FULL_TURN / UPPER_ARM_STEPS);
  for (let step = FULL_TURN / UPPER_ARM_STEPS / 2; step > 0.001; step /= 2) {
    const { turn } = best;
    tryTurn(turn - step);
    tryTurn(turn + step);
  }
  return best;
}

/**
 * 자세 계산 결과(`bones`)와 손 인식이 읽은 손(`hands`)을 인형 관절로 옮긴다. 읽지 못한 관절은 적지 않는다.
 * 손만 보이면 `current` 의 팔은 그대로 두고 아래팔과 손목만 돌린다.
 */
export function mannequinJointsFromTracking(
  bones: BoneEulerMap,
  hands: MannequinHandTurns = {},
  current: Joints = {},
): Partial<MannequinJointRotations> {
  const joints: Partial<MannequinJointRotations> = {};
  for (const [bone, rotation] of Object.entries(bones)) {
    // 인형의 골반은 VRM의 hips다. 인형에 없는 관절은 버린다. 팔은 아래에서 다시 적는다.
    const joint = bone === "hips" ? "pelvis" : bone;
    if (isStudioMannequinJointId(joint)) joints[joint] = closestMannequinJointAngles(joint, turnOf(rotation));
  }
  for (const [side, out] of [["left", 1], ["right", -1]] as const) {
    const [upperArm, lowerArm, handJoint] = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`] as const;
    const seenHand = hands[side];
    const body = bones[upperArm] ? joints : { ...current, ...joints };
    const handInChest = seenHand && ["pelvis", "spine", "chest", `${side}Shoulder`]
      .reduce((turn, joint) => turn.multiply(turnOf(body[joint as StudioMannequinJointId])), new Quaternion())
      .invert().multiply(seenHand);
    if (bones[upperArm]) {
      const upperTurn = turnOf(bones[upperArm]);
      const lowerTurn = upperTurn.clone().multiply(turnOf(bones[lowerArm]));
      const reach = (turn: Quaternion) => new Vector3(out, 0, 0).applyQuaternion(turn);
      const arm = fitArm(side, reach(upperTurn), reach(lowerTurn), handInChest
        ?? lowerTurn.clone().multiply(turnOf(bones[handJoint])).multiply(turnAbout(Z, out * Math.PI / 2)).multiply(turnAbout(Y, -out * Math.PI / 2)));
      joints[upperArm] = arm.upper;
      joints[lowerArm] = arm.lower;
      if (seenHand || bones[handJoint]) joints[handJoint] = arm.hand;
    } else if (handInChest) {
      const upper = current[upperArm] ?? REST;
      const arm = bendArm(side, upper, pointing(turnOf(upper).multiply(turnOf(current[lowerArm]))), handInChest);
      joints[lowerArm] = arm.lower;
      joints[handJoint] = arm.hand;
    }
  }
  return joints;
}

/** 앞 자세에서 새 자세 쪽으로 `share` 만큼 돌린다. 각도 숫자끼리 섞으면 팔이 엉뚱한 곳을 지난다. */
export function blendMannequinJoints(previous: Joints, next: Joints, share: number): Partial<MannequinJointRotations> {
  const joints: Partial<MannequinJointRotations> = { ...previous };
  for (const [joint, rotation] of Object.entries(next) as [StudioMannequinJointId, StudioMannequinVec3][]) {
    joints[joint] = closestMannequinJointAngles(joint, turnOf(previous[joint]).slerp(turnOf(rotation), share));
  }
  return joints;
}
