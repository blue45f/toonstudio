/**
 * 데생 인형의 손·발을 끌 때 팔다리를 푼다.
 *
 * 팔꿈치·무릎은 접히는 축으로만 접고, 어깨·고관절은 끌기 시작한 자세를 새 방향으로 옮긴다. 그 각도가 관절 한계를 넘을 때
 * 축마다 자르면 손·발이 목표에서 벗어난다. 대신 손·발을 목표에 둔 채 팔꿈치·무릎만 돌려 한계 안으로 들인다.
 */
import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";

import { swingStudioLimbFromReachCenter } from "../vrm/studio-vrm-limb-bend";
import { applyStudioMannequinScapulohumeralRhythm, type StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import { clampStudioMannequinJointRotation, getStudioMannequinJointLimit } from "./studio-mannequin-model";
import { closestMannequinJointAngles } from "./studio-mannequin-tracked-pose";

import type { StudioMannequinChainSpec, StudioMannequinJointId, StudioMannequinVec3 } from "./studio-mannequin-model";
import type { StudioMannequinPose } from "./studio-mannequin-poses";

const REST: StudioMannequinVec3 = [0, 0, 0];
const BEND_AXIS = new Vector3(1, 0, 0);
const MIN_LENGTH_SQ = 1e-12;
const SAME_ROTATION = 1e-5;
const SWIVEL_STEP = MathUtils.degToRad(3);
const SWIVEL_STEPS = Math.round(Math.PI / SWIVEL_STEP);
/** 어깨가 팔을 따라 움직이면 팔을 다시 풀어야 한다. 마지막에는 언제나 팔을 풀어 손이 목표에 남는다. */
const SHOULDER_PASSES = 3;

type Joints = ReadonlyMap<StudioMannequinJointId, Object3D>;

export interface StudioMannequinLimbDragInput {
  readonly chain: Pick<StudioMannequinChainSpec, "id" | "rootJointId" | "midJointId" | "hingeSign">;
  /** 끌기 시작한 자세의 어깨·고관절과 팔꿈치·무릎 각도. */
  readonly upper: StudioMannequinVec3;
  readonly lower: StudioMannequinVec3;
  /** 어깨·고관절에서 본 팔꿈치·무릎의 자리와, 팔꿈치·무릎에서 본 손·발의 자리. */
  readonly middle: Vector3;
  readonly end: Vector3;
  /** 어깨·고관절에서 본 목표. 그 관절이 달린 쇄골·골반을 기준으로 한다. */
  readonly target: Vector3;
  readonly locks?: StudioMannequinJointLockMap;
}

export interface StudioMannequinLimbDragResult {
  readonly upper: StudioMannequinVec3;
  readonly lower: StudioMannequinVec3;
}

const turnOf = (angles: StudioMannequinVec3) => new Quaternion().setFromEuler(new Euler(...angles, "XYZ"));

export function solveStudioMannequinLimbDrag(input: StudioMannequinLimbDragInput): StudioMannequinLimbDragResult {
  const { chain, middle, target, locks = {} } = input;
  const [bendBefore, twist, tilt] = input.lower;
  const bendRange = getStudioMannequinJointLimit(chain.midJointId).x;
  /** 접지 않은 아래팔·정강이. 여기서 X축으로만 돌린다. */
  const straight = input.end.clone().applyQuaternion(turnOf([0, twist, tilt]));
  const endWith = (bend: number) => straight.clone().applyAxisAngle(BEND_AXIS, bend).add(middle);
  /** 어깨·고관절이 `upper`에 멈췄을 때 손·발을 목표에 가장 가까이 두는 각도와, 그래도 남는 거리. */
  const reachFrom = (upper: StudioMannequinVec3) => {
    const wanted = target.clone().applyQuaternion(turnOf(upper).invert());
    const { y, z } = wanted.clone().sub(middle);
    const bend = locks[chain.midJointId] ? bendBefore : MathUtils.clamp(
      Math.atan2(z * straight.y - y * straight.z, y * straight.y + z * straight.z), ...bendRange,
    );
    return { upper, bend, miss: endWith(bend).distanceTo(wanted) };
  };
  const result = (upper: StudioMannequinVec3, bend: number): StudioMannequinLimbDragResult => ({ upper, lower: [bend, twist, tilt] });
  if (locks[chain.rootJointId] || target.lengthSq() < MIN_LENGTH_SQ) return result(input.upper, reachFrom(input.upper).bend);

  // 손·발까지의 거리가 목표까지의 거리와 같아지는 각도. 닿지 않으면 다 펴거나 다 접는다.
  const [along, across] = [middle.y * straight.y + middle.z * straight.z, middle.z * straight.y - middle.y * straight.z];
  const wanted = (target.lengthSq() - middle.lengthSq() - straight.lengthSq()) / 2 - middle.x * straight.x;
  const bend = locks[chain.midJointId] ? bendBefore : MathUtils.clamp(
    Math.atan2(across, along) + chain.hingeSign * Math.acos(MathUtils.clamp(wanted / Math.hypot(along, across), -1, 1)),
    ...bendRange,
  );

  const upperBefore = turnOf(input.upper);
  const direction = target.clone().normalize();
  const swing = (toward: Vector3) => swingStudioLimbFromReachCenter(
    chain.id.endsWith("Arm") ? "hand" : "foot", chain.id.startsWith("left") ? 1 : -1, 1, toward,
  );
  const carried = swing(direction)
    .multiply(swing(endWith(bendBefore).applyQuaternion(upperBefore).normalize()).invert())
    .multiply(upperBefore);
  carried.premultiply(new Quaternion().setFromUnitVectors(endWith(bend).applyQuaternion(carried).normalize(), direction));

  /** 팔꿈치·무릎을 `angle`만큼 돌린 자세에서 한계 안에 드는 가장 가까운 각도. */
  const swivelled = (angle: number) => {
    const turn = new Quaternion().setFromAxisAngle(direction, angle).multiply(carried);
    const upper = closestMannequinJointAngles(chain.rootJointId, turn);
    return { upper, fits: turnOf(upper).angleTo(turn) < SAME_ROTATION };
  };
  const asIs = swivelled(0);
  if (asIs.fits) return result(asIs.upper, bend);
  for (let step = 1; step <= SWIVEL_STEPS; step += 1) {
    const side = [1, -1].find((sign) => swivelled(sign * step * SWIVEL_STEP).fits);
    if (side === undefined) continue;
    // 한계에 막 드는 자리를 찾는다. 3°씩 건너뛰면 끄는 동안 팔꿈치·무릎이 끊겨 보인다.
    let [outside, inside] = [side * (step - 1) * SWIVEL_STEP, side * step * SWIVEL_STEP];
    while (Math.abs(inside - outside) > SAME_ROTATION) {
      const half = (outside + inside) / 2;
      if (swivelled(half).fits) inside = half; else outside = half;
    }
    return result(swivelled(inside).upper, bend);
  }

  // 어느 쪽으로 돌려도 한계 밖이면 손·발이 목표에 가장 가까운 자세에서 멈춘다.
  let best = { angle: 0, ...reachFrom(asIs.upper) };
  const attempt = (angle: number) => {
    const next = reachFrom(swivelled(angle).upper);
    if (next.miss < best.miss - SAME_ROTATION) best = { angle, ...next };
  };
  for (let step = 1; step <= SWIVEL_STEPS; step += 1) for (const side of [1, -1]) attempt(side * step * SWIVEL_STEP);
  for (let step = SWIVEL_STEP / 2; step > SAME_ROTATION; step /= 2) {
    const { angle } = best;
    attempt(angle - step);
    attempt(angle + step);
  }
  return result(best.upper, best.bend);
}

/**
 * 화면의 관절을 돌려 손·발을 `targetWorld`로 옮긴다. 끌기 시작한 자세(`start`)와 목표만으로 정하므로 어느 길로 끌어도 같다.
 * `shoulderFollows`이면 팔을 든 만큼 쇄골이 따라 오르내린다. 끌지 않은 팔은 건드리지 않는다.
 */
export function dragStudioMannequinLimb({ joints, chain, start, targetWorld, locks, shoulderFollows }: {
  readonly joints: Joints;
  readonly chain: StudioMannequinChainSpec;
  readonly start: StudioMannequinPose;
  readonly targetWorld: Vector3;
  readonly locks: StudioMannequinJointLockMap;
  readonly shoulderFollows: boolean;
}): void {
  const upper = joints.get(chain.rootJointId);
  const middle = joints.get(chain.midJointId);
  const end = joints.get(chain.effectorJointId);
  const parent = upper?.parent;
  if (!upper || !middle || !end || !parent) return;
  const startUpper = start.joints[chain.rootJointId] ?? REST;
  const shoulderId = chain.id === "leftArm" ? "leftShoulder" : "rightShoulder";
  const shoulder = shoulderFollows && chain.id.endsWith("Arm") && !locks[shoulderId] ? joints.get(shoulderId) : undefined;
  const shoulderBefore = start.joints[shoulderId] ?? REST;
  const shoulderFor = (arm: StudioMannequinVec3) => applyStudioMannequinScapulohumeralRhythm(
    { joints: { [chain.rootJointId]: arm }, pelvisOffset: REST },
  ).joints[shoulderId] ?? REST;

  for (let pass = 1; ; pass += 1) {
    const solved = solveStudioMannequinLimbDrag({
      chain,
      upper: startUpper,
      lower: start.joints[chain.midJointId] ?? REST,
      // 원근 과장은 관절의 배율로 뼈 길이를 바꾼다.
      middle: middle.position.clone().multiply(upper.scale),
      end: end.position.clone().multiply(middle.scale).multiply(upper.scale),
      target: parent.worldToLocal(targetWorld.clone()).sub(upper.position),
      locks,
    });
    upper.rotation.set(...solved.upper);
    middle.rotation.set(...solved.lower);
    if (!shoulder || pass === SHOULDER_PASSES) return;
    const [from, to] = [shoulderFor(startUpper), shoulderFor(solved.upper)];
    shoulder.rotation.set(...clampStudioMannequinJointRotation(shoulderId, shoulderBefore.map((angle, axis) => angle + to[axis]! - from[axis]!)));
  }
}
