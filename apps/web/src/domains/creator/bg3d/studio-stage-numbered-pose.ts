import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import { aimStageArm, appendStageTurn, reachStageArm, stagePoseFrame } from "./studio-stage-portrait-pose";
import type { StageHumanoidBoneSlot, StageJointDescriptorLike, StudioStageActingPosePreset } from "./studio-stage-pose-presets";

type Side = "left" | "right";
type Slots = ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike>;
type Frame = NonNullable<ReturnType<typeof stagePoseFrame>>;
type Turns = Parameters<typeof appendStageTurn>[0];
type Arm = Parameters<typeof aimStageArm>[6];
type Leg = readonly [thigh: number, shin: number, outward: number, pitch: number, yaw: number];
type Contact = "lap" | "waist" | "crossed";
type Action = { left: Arm | Contact; right: Arm | Contact; legs: readonly [Leg, Leg] };

// 모델 정면은 +Z다. 위팔·아래팔·손끝·손바닥 순으로 향할 방향을 적는다.
// 다리는 허벅지와 정강이가 수직선에서 앞으로 기운 각, 바깥 벌림, 신발의 경사와 회전각이다.
const leftRest: Arm = [[39, -92, -7], [15, -95, 27], [16, -98, 13], [-95, -13, 28]];
const rightRest: Arm = [[-39, -92, -5], [-14, -96, 25], [-15, -97, 17], [95, -13, 28]];
const actions: Readonly<Record<string, Action>> = {
  "relaxed-stand": {
    left: leftRest, right: rightRest, legs: [[3, -3, 3, 0, -2], [2, -4, 3, 0, 2]],
  },
  "dialogue-explain": {
    left: leftRest,
    right: [[-42, -84, 35], [8, 50, 86], [12, 24, 96], [48, 85, -23]],
    legs: [[6, -1, 3, 0, -1], [1, -6, 4, 0, -1]],
  },
  "confident-crossed": {
    left: "crossed", right: "crossed", legs: [[5, -2, 6, 0, 1], [1, -5, 6, 0, -1]],
  },
  "contrapposto-idle": {
    left: leftRest, right: "waist", legs: [[4, -3, -2, 0, -3], [19, -12, 9, 10, -5]],
  },
  "chair-seated": {
    left: "lap", right: "lap", legs: [[85, 0, 4, 0, -4], [85, -2, 4, 0, 4]],
  },
  "walk-forward": {
    left: [[37, -80, -47], [15, -98, -10], [11, -99, -8], [-94, -9, 30]],
    right: [[-34, -92, 15], [15, -68, 72], [6, -82, 57], [98, -6, 14]],
    legs: [[21, 6, -2, -6, -6], [-12, -30, -2, 20, 5]],
  },
  "surprised-step-back": {
    left: [[57, -54, 62], [-19, 75, 64], [-8, 98, 19], [-23, -18, 95]],
    right: [[-54, -61, 57], [14, 62, 77], [1, 94, 32], [37, -29, 88]],
    legs: [[24, -7, 10, -2, 3], [-4, -32, 9, 9, -4]],
  },
  "dramatic-point": {
    left: [[38, -88, -29], [15, -97, 17], [17, -97, 17], [-96, -13, 23]],
    right: [[-8, -25, 96], [21, 21, 95], [22, 12, 97], [84, -54, -12]],
    legs: [[-1, -13, 7, 0, 1], [13, -4, 7, 0, -2]],
  },
};

function numberedRig(joints: readonly StageJointDescriptorLike[], slots: Slots) {
  if (slots.size !== 17 || new Set(joints.map(j => j.key)).size !== joints.length) return null;
  const named = new Map(joints.map(j => [j.name, j]));
  if (named.size !== joints.length) return null;
  function chain(...names: string[]) {
    return names.every((name, index) => named.has(name)
      && (!index || named.get(name)?.parentKey === named.get(names[index - 1])?.key));
  }
  if (!chain("Root", "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head")) return null;
  for (const side of ["Left", "Right"]) {
    if (!chain("Spine2", side + "Shoulder", side + "Arm", side + "ForeArm", side + "Hand")
      || !chain("Hips", side + "UpLeg", side + "Leg", side + "Foot", side + "ToeBase")) return null;
    for (let digit = 0; digit < 5; digit++) {
      const base = "HandLoRA_Bip01_" + side[0] + "_Finger" + digit;
      if (!chain(side + "Hand", base, base + "1", base + "2")) return null;
    }
  }
  const frames = new Map<string, Frame>();
  for (const joint of joints) {
    const frame = stagePoseFrame(joint);
    if (!joint.key || !frame || joint.restPosition?.length !== 3 || joint.restWorldRotation?.length !== 4
      || !Number.isFinite(frame.origin.lengthSq()) || !(frame.rotation.lengthSq() > 0)) return null;
    frames.set(joint.name, frame);
  }
  const slot = (key: StageHumanoidBoneSlot) => frames.get(slots.get(key)?.name ?? "");
  return { frames, slot };
}

type Rig = NonNullable<ReturnType<typeof numberedRig>>;

function rotate(x: number, y: number, z: number) {
  const { degToRad } = MathUtils;
  return new Quaternion().setFromEuler(new Euler(degToRad(x), degToRad(y), degToRad(z)));
}

function torso(changes: Turns, rig: Rig, preset: StudioStageActingPosePreset) {
  let parent = new Quaternion(), hips = parent, chest = parent;
  const chestOffset = new Vector3();
  let previous: Frame | undefined;
  for (const slot of ["hips", "spine", "chest", "neck", "head"] as const) {
    const bone = rig.slot(slot);
    if (!bone) return null;
    if (previous && (slot === "spine" || slot === "chest")) {
      chestOffset.add(bone.origin.clone().sub(previous.origin).applyQuaternion(parent));
    }
    const degrees = preset.rotationsDeg[slot] ?? [0, 0, 0] as const;
    const next = parent.clone().multiply(rotate(...degrees));
    appendStageTurn(changes, bone, parent, next);
    if (slot === "hips") hips = next;
    if (slot === "chest") chest = next;
    previous = bone;
    parent = next;
  }
  return { hips, chest, chestOffset };
}

type Torso = NonNullable<ReturnType<typeof torso>>;

function restArm(
  kind: Contact, rig: Rig, body: Torso, side: Side, arm: Frame, elbow: Frame, wrist: Frame,
): Arm | null {
  const a = arm.origin.distanceTo(elbow.origin), b = elbow.origin.distanceTo(wrist.origin);
  if (Math.min(a, b) < 1e-5) return null;
  // 기준 자세에서 어깨보다 손목이 더 벌어진 만큼 겉옷과 허벅지의 여유를 둔다.
  const clearance = MathUtils.smoothstep(Math.abs(arm.origin.x - wrist.origin.x) / (a + b), 0.31, 0.4);
  if (kind === "crossed") {
    // 짧은 아래팔은 팔꿈치부터 안쪽으로 옮긴다. 왼손은 소매 위에, 오른손은 팔꿈치 아래에 닿는다.
    const inset = MathUtils.clamp(1 - b / a, 0, 0.16) * 80;
    return side === "left"
      ? [[4 - inset, -56 + 16 * clearance, 87 + 4 * clearance], [-94, 5 + 6 * clearance, 32], [-89, 1, -46], [49, 0, -87]]
      : [[-5 + inset, -69, 72], [88, -6 - 6 * clearance, 46], [91, 18, -37], [12, 95, -20]];
  }
  const hip = rig.slot("hips"), chest = rig.slot("chest");
  const thigh = rig.slot(`${side}UpperLeg`), knee = rig.slot(`${side}LowerLeg`);
  if (!hip || !chest || !thigh || !knee) return null;
  const shoulder = arm.origin.clone().sub(chest.origin).applyQuaternion(body.chest).add(body.chestOffset);
  const sign = side === "left" ? 1 : -1;
  const leg = thigh.origin.distanceTo(knee.origin);
  // 목표 손목은 골반 기준이다. 무릎 위에서는 소매 두께만큼 올리고 허리에서는 옷자락을 감싼다.
  const lap = kind === "lap";
  // 아래팔 길이에 맞춰 여유 있는 팔은 무릎 바깥으로 뻗고, 엄지 쪽을 살짝 들어 올린다.
  const reachRatio = lap ? MathUtils.smoothstep(b / a, 0.93, 1.13) : 0;
  const hand = lap
    ? thigh.origin.clone().sub(hip.origin).applyQuaternion(body.hips)
      .addScaledVector(new Vector3(
        sign * (0.05 + 0.1 * reachRatio),
        0.25 + 0.065 * clearance + 0.07 * reachRatio,
        0.4 + 0.03 * (clearance + reachRatio),
      ), leg)
    : new Vector3(-0.41 - 0.1 * clearance, 0.27, 0.15 + 0.05 * clearance).multiplyScalar(a + b);
  const pole = lap ? new Vector3(sign * (0.6 - 0.22 * clearance), -0.36, -1) : new Vector3(-1, -0.17, -0.46);
  const reach = reachStageArm(shoulder, hand, a, b, pole);
  if (!reach) return null;
  if (!lap) return [...reach, [43, -73, 53], [76, 1, -65]];
  return [
    ...reach,
    [-sign * (13 - 9 * clearance + 3 * reachRatio), 8 - 11 * clearance - 6 * reachRatio, 99],
    [-sign * (40 * clearance - 6), -99, -9],
  ];
}

function poseArm(changes: Turns, rig: Rig, body: Torso, side: Side, goal: Arm | Contact) {
  const arm = rig.slot(`${side}UpperArm`), elbow = rig.slot(`${side}LowerArm`), wrist = rig.slot(`${side}Hand`);
  const digit = side === "left" ? "HandLoRA_Bip01_L_Finger" : "HandLoRA_Bip01_R_Finger";
  const index = rig.frames.get(digit + "1"), middle = rig.frames.get(digit + "2"), little = rig.frames.get(digit + "4");
  if (!arm || !elbow || !wrist || !index || !middle || !little) return false;
  const forward = middle.origin.clone().sub(wrist.origin).normalize();
  const palm = forward.clone().cross(index.origin.clone().sub(little.origin)).normalize();
  if (side === "right") palm.negate();
  const target = typeof goal === "string" ? restArm(goal, rig, body, side, arm, elbow, wrist) : goal;
  return target && aimStageArm(changes, arm, elbow, wrist, body.chest,
    { forward, palm }, target, goal === "lap" ? side : undefined);
}

function poseLeg(
  changes: Turns, rig: Rig, hips: Quaternion, side: Side, [thigh, shin, spread, pitch, yaw]: Leg, support?: number,
) {
  const pelvis = rig.slot("hips"), hip = rig.slot(`${side}UpperLeg`);
  const knee = rig.slot(`${side}LowerLeg`), ankle = rig.slot(`${side}Foot`);
  const toe = rig.frames.get(side === "left" ? "LeftToeBase" : "RightToeBase");
  if (!pelvis || !hip || !knee || !ankle || !toe) return null;
  const femur = knee.origin.clone().sub(hip.origin);
  const calf = ankle.origin.clone().sub(knee.origin);
  if (Math.min(femur.lengthSq(), calf.lengthSq()) < 1e-10) return null;
  const out = MathUtils.degToRad(side === "left" ? spread : -spread);
  const bend = (degrees: number) => {
    const angle = MathUtils.degToRad(degrees);
    return new Vector3(Math.sin(out), -Math.cos(out) * Math.cos(angle), Math.cos(out) * Math.sin(angle));
  };
  const shoe = rotate(pitch, yaw, 0);
  // 발끝 관절은 밑창보다 짧다. 앞꿈치로 설 때와 뒤꿈치로 설 때의 받침점을 각각 추정한다.
  const sole = toe.origin.clone().sub(ankle.origin);
  if (pitch > 0) sole.z += sole.length() * 0.25;
  else sole.set(0, sole.y, -sole.length() * 0.35);
  const rounding = pitch > 0 ? Math.abs(sole.y) * 0.06 : 0;
  const drop = Math.min(0, sole.clone().applyQuaternion(shoe).y - sole.y + rounding);
  const height = hip.origin.clone().sub(pelvis.origin).applyQuaternion(hips).y
    + bend(thigh).y * femur.length() + bend(shin).y * calf.length() + drop - (ankle.origin.y - pelvis.origin.y);
  let angle = shin;
  if (support !== undefined && pitch > 0) {
    // 뒷발만 바닥에 맞춘다. 허벅지와 발끝의 방향은 유지하고, 무릎은 최대 8도 안에서 조정한다.
    const cosine = Math.cos(MathUtils.degToRad(shin)) + (height - support) / (calf.length() * Math.cos(out));
    const desired = -MathUtils.radToDeg(Math.acos(MathUtils.clamp(cosine, -1, 1)));
    angle = MathUtils.clamp(desired, shin - 8, shin + 8);
  }
  const upper = new Quaternion().setFromUnitVectors(femur.normalize(), bend(thigh));
  const lower = new Quaternion().setFromUnitVectors(calf.normalize().applyQuaternion(upper), bend(angle)).multiply(upper);
  appendStageTurn(changes, hip, hips, upper);
  appendStageTurn(changes, knee, upper, lower);
  appendStageTurn(changes, ankle, lower, shoe);
  return height;
}

/** 번호형 손가락을 포함하는 53관절 뼈대의 기준 자세를 모델 좌표계에서 푼다. */
export function numberedPose(joints: readonly StageJointDescriptorLike[], slots: Slots, preset: StudioStageActingPosePreset) {
  if (joints.length !== 53 || !Object.hasOwn(actions, preset.id)) return null;
  const action = actions[preset.id];
  const rig = numberedRig(joints, slots);
  if (!rig) return null;
  const changes: Turns = [];
  const body = torso(changes, rig, preset);
  if (!body) return null;
  let support: number | undefined;
  for (const side of ["left", "right"] as const) {
    if (!poseArm(changes, rig, body, side, action[side])) return null;
    const height = poseLeg(changes, rig, body.hips, side, action.legs[side === "left" ? 0 : 1], support);
    if (height === null || !Number.isFinite(height)) return null;
    support = height;
  }
  return changes;
}
