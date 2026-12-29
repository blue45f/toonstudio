import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import type { SeatedArmFit } from "./studio-stage-arm-contact";
import { stagePalmBasis } from "./studio-stage-illustrated-hands";
import type { StageHumanoidBoneSlot, StageJointDescriptorLike, StudioStageActingPosePreset } from "./studio-stage-pose-presets";

type Side = "left" | "right";
type Point = readonly [number, number, number];
type Arm = readonly [upper: Point, lower: Point, finger: Point, palm: Point];
type Leg = readonly [thigh: Point, calf: Point, shoePitch: number, toeTurn: number];
type Stance = { left: Arm; right: Arm; legs?: readonly [Leg, Leg] };
type Frame = { readonly key: string; readonly rotation: Quaternion; readonly origin: Vector3 };
type Offset = { readonly jointKey: string; readonly rotation: [number, number, number, number] };
type Slots = ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike>;

// 좌표는 연기자가 바라보는 +Z 방향 기준이다. 팔꿈치와 손등의 방향을 별도로 정해
// 어깨 폭과 손바닥 각도가 다른 인물도 같은 대사와 표정을 연기하도록 한다.
const restLeft: Arm = [[26, -96, -6], [-10, -95, 29], [6, -98, 20], [-100, -6, 0]];
const restRight: Arm = [[-26, -96, -4], [10, -95, 29], [-6, -98, 20], [100, -6, 0]];
const stances: Readonly<Record<string, Stance>> = {
  "relaxed-stand": { left: restLeft, right: restRight },
  "dialogue-explain": {
    left: restLeft,
    right: [[-31, -90, 29], [5, 52, 85], [-5, 28, 96], [44, 87, -21]],
  },
  "confident-crossed": {
    left: [[12, -43, 90], [-94, 6, 33], [-97, 19, -14], [10, 3, -99]],
    right: [[-9, -61, 79], [95, -6, 31], [95, -14, -23], [16, 99, 4]],
  },
  "contrapposto-idle": {
    left: restLeft,
    right: [[-80, -59, -14], [56, -52, 65], [38, -80, 46], [82, 7, -57]],
    legs: [[[2, -99, 8], [-3, -99, -10], 0, 4], [[-13, -92, 38], [-14, -94, -28], 14, -17]],
  },
  "chair-seated": {
    left: [[31, -90, 28], [-31, -65, 69], [-32, -24, 91], [-11, -95, -29]],
    right: [[-31, -90, 28], [31, -65, 69], [32, -24, 91], [11, -95, -29]],
    legs: [[[7, -9, 99], [4, -100, -1], 0, 8], [[-7, -9, 99], [-4, -100, -7], 0, -8]],
  },
  "walk-forward": {
    left: [[29, -81, -52], [0, -98, -19], [12, -98, -17], [-98, -14, 14]],
    right: [[-28, -96, 8], [25, -66, 71], [5, -82, 57], [98, -8, -19]],
    // 앞꿈치를 덜 들고 뒷발의 경사를 낮춰 신발이 달라도 보폭을 유지한다.
    legs: [[[2, -92, 38], [2, -100, 4], -6, -4], [[-9, -98, -17], [2, -82, -58], 22, -8]],
  },
  "surprised-step-back": {
    // 손바닥을 세울 때 아래팔도 함께 들어 좌우 반전 후 손목이 옆으로 꺾이는 각도를 줄인다.
    left: [[37, -35, 86], [-16, 66, 73], [-3, 97, 23], [-20, -23, 95]],
    right: [[-32, -36, 88], [14, 57, 81], [-5, 95, 31], [39, -25, 89]],
    legs: [[[19, -91, 36], [5, -98, -20], -3, 12], [[-21, -98, -1], [-20, -84, -50], 14, -10]],
  },
  "dramatic-point": {
    left: [[31, -88, -37], [-2, -100, -1], [17, -97, 17], [-96, -13, 23]],
    right: [[-5, -28, 96], [5, 26, 96], [-3, 20, 98], [84, -51, 17]],
    legs: [[[17, -98, -4], [16, -95, -24], -3, 8], [[-16, -93, 33], [-5, -99, -11], 0, -8]],
  },
};

function frame(joint?: StageJointDescriptorLike): Frame | null {
  if (!joint?.restPosition?.every(Number.isFinite) || !joint.restWorldRotation?.every(Number.isFinite)) return null;
  const rotation = new Quaternion(...joint.restWorldRotation);
  if (rotation.lengthSq() < 1e-12) return null;
  return { key: joint.key, rotation: rotation.normalize(), origin: new Vector3(...joint.restPosition) };
}

function add(changes: Offset[], joint: Frame, parent: Quaternion, target: Quaternion) {
  const offset = joint.rotation.clone().invert().multiply(parent.clone().invert()).multiply(target)
    .multiply(joint.rotation).normalize();
  changes.push({ jointKey: joint.key, rotation: offset.toArray() });
}

function unit(point: Point) {
  return new Vector3(...point).normalize();
}

function rotation([x, y, z]: Point) {
  return new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z)));
}

function orientation(forward: Vector3, normal: Vector3) {
  const z = new Vector3().crossVectors(forward, normal);
  if (z.lengthSq() < 1e-8) return null;
  z.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(forward, z.clone().cross(forward), z));
}

// 손바닥을 돌릴 때 손목 한 곳에 비틀림을 몰지 않고 팔꿈치와 어깨로 분산한다.
function align(previous: Quaternion, from: Vector3, to: Vector3) {
  return new Quaternion().setFromUnitVectors(from.clone().applyQuaternion(previous), to).multiply(previous);
}

// 팔의 두 마디 길이를 유지하면서 무릎 안쪽에 손을 얹는다. 팔꿈치는 몸통 밖으로 접는다.
function seatedArm(
  slots: Slots, side: Side, hips: Quaternion, waist: Quaternion, chest: Quaternion,
  arm: Frame, elbow: Frame, wrist: Frame,
): Arm | null {
  const hip = frame(slots.get("hips"));
  const lower = frame(slots.get("spine"));
  const upper = frame(slots.get("chest"));
  const thigh = frame(slots.get(`${side}UpperLeg`));
  const knee = frame(slots.get(`${side}LowerLeg`));
  if (!hip || !lower || !upper || !thigh || !knee) return null;
  const shoulder = lower.origin.clone().sub(hip.origin).applyQuaternion(hips)
    .add(upper.origin.clone().sub(lower.origin).applyQuaternion(waist))
    .add(arm.origin.clone().sub(upper.origin).applyQuaternion(chest));
  const lap = thigh.origin.clone().sub(hip.origin).applyQuaternion(hips);
  const a = arm.origin.distanceTo(elbow.origin);
  const b = elbow.origin.distanceTo(wrist.origin);
  const length = thigh.origin.distanceTo(knee.origin);
  if (!(length > 0 && a > 0 && b > 0)) return null;
  const sign = side === "left" ? 1 : -1;
  // 의상 두께, 손등 높이, 무릎의 비탈은 양손이 서로 다르다.
  const [rise, pitch, roll] = slots.get(`${side}Hand`)?.lapContact ?? [0.265, -6, 0];
  const hand = lap.addScaledVector(new Vector3(sign * 0.095, rise, 0.38), length);
  const reach = reachArm(shoulder, hand, a, b, new Vector3(sign * 0.56, -0.48, -1));
  return reach ? [...reach, [-sign * 0.16, Math.tan(MathUtils.degToRad(pitch)), 1],
    [sign * Math.tan(MathUtils.degToRad(roll)), -1, 0]] : null;
}

function reachArm(
  shoulder: Vector3, hand: Vector3, a: number, b: number, axis: Vector3,
): readonly [Point, Point] | null {
  const reach = hand.clone().sub(shoulder);
  const d = MathUtils.clamp(reach.length(), Math.abs(a - b) + 1e-5, (a + b) * 0.985);
  if (!(d > 0)) return null;
  reach.normalize();
  axis.addScaledVector(reach, -axis.dot(reach)).normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const forearm = reach.clone().multiplyScalar(along)
    .addScaledVector(axis, Math.sqrt(Math.max(0, a * a - along * along)));
  const toWrist = reach.multiplyScalar(d).sub(forearm);
  return [forearm.toArray(), toWrist.toArray()];
}

function armPose(
  changes: Offset[], slots: Slots, named: ReadonlyMap<string, StageJointDescriptorLike>,
  side: Side, hips: Quaternion, waist: Quaternion, chest: Quaternion, goals: Arm, seated: boolean,
) {
  const arm = frame(slots.get(`${side}UpperArm`));
  const elbow = frame(slots.get(`${side}LowerArm`));
  const wrist = frame(slots.get(`${side}Hand`));
  const basis = stagePalmBasis(named, side);
  if (!arm || !elbow || !wrist || !basis) return false;
  const target = seated ? seatedArm(slots, side, hips, waist, chest, arm, elbow, wrist) ?? goals : goals;
  return aimArm(changes, arm, elbow, wrist, chest, basis, target);
}

function aimArm(
  changes: Offset[], arm: Frame, elbow: Frame, wrist: Frame, chest: Quaternion,
  basis: { forward: Vector3; palm: Vector3 }, [upperGoal, lowerGoal, fingers, palm]: Arm,
  lapSide?: Side,
) {
  const upper = elbow.origin.clone().sub(arm.origin);
  const lower = wrist.origin.clone().sub(elbow.origin);
  if (Math.min(upper.lengthSq(), lower.lengthSq()) < 1e-10) return false;
  const original = orientation(basis.forward, basis.palm);
  const target = orientation(unit(fingers), unit(palm));
  if (!original || !target) return false;
  const hand = target.multiply(original.invert());
  const elbowRotation = align(hand, lower.normalize(), unit(lowerGoal));
  const simple = align(chest, upper.normalize(), unit(upperGoal));
  const twisted = align(elbowRotation, upper, unit(upperGoal));
  // 손바닥을 아래로 돌리면 두 해가 반 바퀴 가까이 벌어진다. 소매가 좌우로 뒤집히지 않게
  // 팔꿈치 바깥쪽을 기준으로 잡고 손목과 아래팔이 비틀림을 나눠 갖게 한다.
  if (lapSide) {
    const roll = MathUtils.degToRad(lapSide === "left" ? -57 : 57);
    simple.premultiply(new Quaternion().setFromAxisAngle(unit(upperGoal), roll));
  }
  const shoulder = simple.slerp(twisted, lapSide ? 0.12 : 0.42);
  if (lapSide) elbowRotation.slerp(align(shoulder, lower, unit(lowerGoal)), 0.13);
  add(changes, arm, chest, shoulder);
  add(changes, elbow, shoulder, elbowRotation);
  add(changes, wrist, elbowRotation, hand);
  return true;
}

// 인형 자세를 배역에 옮길 때도 같은 기준축과 팔 길이 계산을 사용한다.
export { frame as stagePoseFrame, add as appendStageTurn, aimArm as aimStageArm, reachArm as reachStageArm };

type Turn = { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] };

/** 완성된 기본 팔짱 자세에서 팔만 소매 쪽으로 옮긴다. 손목 각도와 손가락 자세는 유지한다. */
function restHandsOnSleeves(slots: Slots, turns: readonly Turn[]): readonly Turn[] {
  const left = slots.get("leftLowerArm"), right = slots.get("rightLowerArm");
  if (!left?.crossedSleeve || !right?.crossedSleeve) return turns;
  const arms = [left, right, slots.get("leftUpperArm"), slots.get("rightUpperArm")];
  return turns.map(turn => {
    const offset = arms.find(arm => arm?.key === turn.jointKey)?.crossedSleeve;
    if (!offset) return turn;
    const [x, z] = offset;
    const adjusted = new Quaternion(...turn.rotation).multiply(rotation([x, 0, z]));
    return { jointKey: turn.jointKey, rotation: adjusted.normalize().toArray() };
  });
}

function applyTurn(parent: Quaternion, bone: Frame, turns: readonly Turn[]) {
  const turn = turns.find(item => item.jointKey === bone.key);
  return turn && parent.multiply(bone.rotation).multiply(new Quaternion(...turn.rotation))
    .multiply(bone.rotation.clone().invert()).normalize();
}

// 어깨에서 팔 전체를 돌린 뒤 손목만 반대로 돌려 팔꿈치 굽힘과 손등의 방향을 보존한다.
function swingArm(
  changes: Offset[], slots: Slots, turns: readonly Turn[], chest: Quaternion,
  side: Side, fit: number | SeatedArmFit,
) {
  if (typeof fit === "number") {
    if (!Number.isFinite(fit) || fit <= 0 || fit > 30) return;
  } else if (fit.length !== 5 || fit.every(value => value === 0)
    || fit.some(value => !Number.isFinite(value) || Math.abs(value) > 30)) return;
  const arm = frame(slots.get(`${side}UpperArm`));
  const elbow = frame(slots.get(`${side}LowerArm`));
  const wrist = frame(slots.get(`${side}Hand`));
  if (!arm || !elbow || !wrist) return;
  const upper = applyTurn(chest.clone(), arm, turns);
  const lower = upper && applyTurn(upper.clone(), elbow, turns);
  const hand = lower && applyTurn(lower.clone(), wrist, turns);
  if (!upper || !lower || !hand) return;
  // 팔은 손이 놓일 곳까지 옮기고 손목은 허벅지에 손바닥이 닿는 기울기로 따로 돌린다.
  const [shoulderX, shoulderZ, wristX, wristY, wristZ] = typeof fit === "number"
    ? [0, side === "left" ? fit : -fit, 0, 0, 0]
    : fit;
  const shoulder = rotation([shoulderX, 0, shoulderZ]);
  if (wristX || wristY || wristZ) hand.premultiply(rotation([wristX, wristY, wristZ]));
  add(changes, arm, chest, upper.premultiply(shoulder));
  add(changes, wrist, lower.premultiply(shoulder), hand);
}

/** 검수한 옷의 두께는 새 연기 자세를 만들 때 한 번만 반영한다. */
export function fitStageArms(
  joints: readonly StageJointDescriptorLike[], slots: Slots, poseId: string, turns: readonly Turn[],
): readonly Turn[] {
  if (poseId === "confident-crossed") return restHandsOnSleeves(slots, turns);
  if (poseId === "contrapposto-idle") return restHandAtWaist(joints, slots, turns);
  const fit = slots.get("hips")?.armClearance;
  if (!fit) return turns;
  const seated = poseId === "chair-seated";
  const pair = seated ? fit.lap : poseId === "relaxed-stand" ? fit.stand : undefined;
  const left = pair?.[0] ?? (poseId === "dialogue-explain" ? fit.dialogue : poseId === "dramatic-point" ? fit.point : 0);
  const right = pair?.[1] ?? 0;
  if (!left && !right) return turns;
  const chest = new Quaternion();
  for (const slot of ["hips", "spine", "chest"] as const) {
    const bone = frame(slots.get(slot));
    if (!bone) return turns;
    applyTurn(chest, bone, turns);
  }
  const changes: Offset[] = [];
  swingArm(changes, slots, turns, chest, "left", left);
  swingArm(changes, slots, turns, chest, "right", right);
  return turns.map(turn => changes.find(change => change.jointKey === turn.jointKey) ?? turn);
}

/** 짝다리 기본 자세에만 의상별 여유를 반영한다. 저장된 관절과 손 소품은 별도로 적용한다. */
function restHandAtWaist(
  joints: readonly StageJointDescriptorLike[], slots: Slots, turns: readonly Turn[],
): readonly Turn[] {
  const distance = slots.get("rightHand")?.waistContact;
  if (!distance || !Number.isFinite(distance) || distance < 0.25 || distance > 0.85) return turns;
  const hip = frame(slots.get("hips"));
  const waist = frame(slots.get("spine"));
  const torso = frame(slots.get("chest"));
  const arm = frame(slots.get("rightUpperArm"));
  const elbow = frame(slots.get("rightLowerArm"));
  const wrist = frame(slots.get("rightHand"));
  const finger = (name: string) => frame(joints.find(joint =>
    joint.name.replace(/^mixamorig:?/u, "") === "RightHand" + name + "1"));
  const index = finger("Index"), middle = finger("Middle"), little = finger("Pinky");
  if (!hip || !waist || !torso || !arm || !elbow || !wrist || !index || !middle || !little) return turns;

  // 두 리그의 로컬 축이 다르다. 몸통에 실제로 적용하는 회전을 따라 어깨 위치를 찾는다.
  const chest = new Quaternion();
  const shoulder = new Vector3();
  for (const [bone, child] of [[hip, waist], [waist, torso], [torso, arm]] as const) {
    applyTurn(chest, bone, turns);
    shoulder.add(child.origin.clone().sub(bone.origin).applyQuaternion(chest));
  }
  const forward = middle.origin.clone().sub(wrist.origin);
  const length = forward.length();
  const a = arm.origin.distanceTo(elbow.origin), b = elbow.origin.distanceTo(wrist.origin);
  if (Math.min(a, b, length) < 1e-5) return turns;
  const palm = forward.clone().cross(index.origin.clone().sub(little.origin)).normalize().negate();

  // 허리 앞쪽 경사에 손등을 맞춘다. 팔이 짧은 인물도 팔꿈치를 같은 방향으로 접는다.
  const angle = MathUtils.degToRad(48);
  const outward = new Vector3(-Math.sin(angle), 0, Math.cos(angle));
  const across = new Vector3(Math.cos(angle), 0, Math.sin(angle));
  const hand = across.clone().multiplyScalar(-0.8 * length).addScaledVector(outward, distance * (a + b));
  hand.y = MathUtils.clamp(arm.origin.y - hip.origin.y - (a + b) * 0.54, length * 0.9, length * 1.5);
  const reach = reachArm(shoulder, hand, a, b, new Vector3(-0.83, -0.24, -0.51));
  if (!reach) return turns;
  const slant = MathUtils.degToRad(42), pitch = MathUtils.degToRad(6);
  const tip = across.multiplyScalar(Math.sin(slant)).setY(-Math.cos(slant))
    .multiplyScalar(Math.cos(pitch)).addScaledVector(outward, -Math.sin(pitch));
  const normal = outward.negate().applyAxisAngle(tip, MathUtils.degToRad(1));
  const changes: Offset[] = [];
  if (!aimArm(changes, arm, elbow, wrist, chest, { forward: forward.normalize(), palm },
    [...reach, tip.toArray(), normal.toArray()])) return turns;
  swingArm(changes, slots, turns, chest, "left", slots.get("leftUpperArm")?.freeArmDegrees ?? 0);
  return turns.map(turn => changes.find(change => change.jointKey === turn.jointKey) ?? turn);
}

function legPose(changes: Offset[], slots: Slots, side: Side, hips: Quaternion, goals?: Leg) {
  const thigh = frame(slots.get(`${side}UpperLeg`));
  const knee = frame(slots.get(`${side}LowerLeg`));
  const ankle = frame(slots.get(`${side}Foot`));
  if (!thigh || !knee || !ankle) return false;
  const femur = knee.origin.clone().sub(thigh.origin);
  const calf = ankle.origin.clone().sub(knee.origin);
  if (Math.min(femur.lengthSq(), calf.lengthSq()) < 1e-10) return false;
  const leg = goals ? align(hips, femur.normalize(), unit(goals[0])) : new Quaternion();
  const shin = goals ? align(leg, calf.normalize(), unit(goals[1])) : leg;
  const foot = goals ? rotation([goals[2], goals[3], 0]) : leg;
  add(changes, thigh, hips, leg);
  add(changes, knee, leg, shin);
  add(changes, ankle, shin, foot);
  return true;
}

/** 자체 제작한 인물의 기본 자세가 A자와 T자 사이에서 달라져도 원고의 같은 포즈를 유지한다. */
export function portraitPose(
  joints: readonly StageJointDescriptorLike[], slots: Slots, preset: StudioStageActingPosePreset,
): readonly Offset[] | null {
  const stance = stances[preset.id];
  if (!stance || !joints.some(joint => joint.name === "TS_PortraitCrown")) return null;
  const named = new Map(joints.map(joint =>
    [joint.name.trim().toLowerCase().replace(/^mixamorig[:_.-]+/u, "mixamorig"), joint] as const));
  const changes: Offset[] = [];
  let parent = new Quaternion();
  let hips = parent;
  let waist = parent;
  let chest = parent;
  for (const slot of ["hips", "spine", "chest", "neck", "head"] as const) {
    const bone = frame(slots.get(slot));
    if (!bone) return null;
    const degrees = preset.rotationsDeg[slot] ?? [0, 0, 0];
    const next = parent.clone().multiply(rotation(degrees));
    add(changes, bone, parent, next);
    if (slot === "hips") hips = next;
    if (slot === "spine") waist = next;
    if (slot === "chest") chest = next;
    parent = next;
  }
  for (const side of ["left", "right"] as const) {
    if (!armPose(changes, slots, named, side, hips, waist, chest, stance[side], preset.id === "chair-seated")
      || !legPose(changes, slots, side, hips, stance.legs?.[side === "left" ? 0 : 1])) return null;
  }
  return changes;
}
