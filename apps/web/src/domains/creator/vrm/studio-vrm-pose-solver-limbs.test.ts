import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { POSE_LM, solvePoseToVrmBones, type BoneEulerMap, type PoseLandmark } from "./studio-vrm-pose-solver";
import { WEBCAM_BODY_BONES } from "./StudioVrmPoserTypes";

type Side = "left" | "right";
const DEG = Math.PI / 180;
const options = { mirror: false, zDamp: 1, minVisibility: 0.5 } as const;

const turn = (x: number, y: number, z: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, "XYZ"));
const solved = (bones: BoneEulerMap, name: string) => {
  const euler = bones[name];
  if (!euler) throw new Error(`${name} 이 없다`);
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler, "XYZ"));
};
const toesOf = (foot: THREE.Quaternion) => new THREE.Vector3(0, 0, 1).applyQuaternion(foot);
/** 두 회전 사이의 각도(도) */
const apart = (a: THREE.Quaternion, b: THREE.Quaternion) => a.angleTo(b) / DEG;

interface Limbs {
  /** 위팔 회전과 팔꿈치를 굽힌 각도 */
  readonly arm?: Partial<Record<Side, readonly [upper: THREE.Quaternion, bend: number]>>;
  /** 허벅지 회전, 무릎을 굽힌 각도, 정강이에서 잰 발의 회전 */
  readonly leg?: Partial<Record<Side, readonly [thigh: THREE.Quaternion, bend: number, foot: THREE.Quaternion]>>;
}

/** 팔꿈치는 앞(+Z), 무릎은 뒤(-Z)로 접힌다. */
const elbow = (side: Side, bend: number) => turn(0, side === "left" ? -bend : bend, 0);
const knee = (bend: number) => turn(bend, 0, 0);

/** 관절 회전으로 놓은 몸의 랜드마크. 상체와 골반은 똑바로 서 있고, 주지 않은 팔다리는 보이지 않는다. */
function landmarksOf({ arm = {}, leg = {} }: Limbs): PoseLandmark[] {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (index: number, at: THREE.Vector3) => { points[index] = { x: at.x, y: -at.y, z: -at.z, visibility: 1 }; };
  const from = (origin: THREE.Vector3, world: THREE.Quaternion, x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyQuaternion(world).add(origin);
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    const shoulder = new THREE.Vector3(sign * 0.18, 0.45, 0);
    const hip = new THREE.Vector3(sign * 0.1, 0, 0);
    put(POSE_LM[`${side}Shoulder`], shoulder);
    put(POSE_LM[`${side}Hip`], hip);
    const armPose = arm[side];
    if (armPose) {
      const forearm = armPose[0].clone().multiply(elbow(side, armPose[1]));
      const elbowAt = from(shoulder, armPose[0], sign * 0.27, 0, 0);
      const wristAt = from(elbowAt, forearm, sign * 0.25, 0, 0);
      put(POSE_LM[`${side}Elbow`], elbowAt);
      put(POSE_LM[`${side}Wrist`], wristAt);
      put(POSE_LM[`${side}Index`], from(wristAt, forearm, sign * 0.08, 0, 0.03));
      put(POSE_LM[`${side}Pinky`], from(wristAt, forearm, sign * 0.08, 0, -0.03));
    }
    const legPose = leg[side];
    if (legPose) {
      const shin = legPose[0].clone().multiply(knee(legPose[1]));
      const foot = shin.clone().multiply(legPose[2]);
      const kneeAt = from(hip, legPose[0], 0, -0.42, 0);
      const ankleAt = from(kneeAt, shin, 0, -0.4, 0);
      put(POSE_LM[`${side}Knee`], kneeAt);
      put(POSE_LM[`${side}Ankle`], ankleAt);
      put(POSE_LM[`${side}Heel`], from(ankleAt, foot, 0, -0.06, -0.05));
      put(POSE_LM[`${side}FootIndex`], from(ankleAt, foot, 0, -0.06, 0.15));
    }
  }
  return points;
}

const STRAIGHT = turn(0, 0, 0);

describe("pose solver — 팔꿈치·무릎이 접히는 축과 발", () => {
  it.each([
    ["허리에 손", turn(25, -20, -65), 95],
    ["턱 괴기", turn(-10, -50, -45), 140],
    ["손바닥을 보이며 손들기", turn(-90, 0, 0), 80],
    ["팔을 내리고 앞으로 굽히기", turn(0, 0, -80), 90],
    ["가슴 앞으로 모으기", turn(35, -55, -20), 75],
  ] as const)("%s: 위팔과 팔꿈치를 있는 그대로 되돌린다", (_name, upper, bend) => {
    const right = new THREE.Quaternion(upper.x, -upper.y, -upper.z, upper.w);
    const bones = solvePoseToVrmBones(landmarksOf({ arm: { left: [upper, bend], right: [right, bend] } }), options);
    expect(apart(solved(bones, "leftUpperArm"), upper)).toBeLessThan(0.1);
    expect(apart(solved(bones, "rightUpperArm"), right)).toBeLessThan(0.1);
    // 팔꿈치는 한 축으로만 접히고, 아래팔을 비틀지 않은 손은 그대로 따라간다.
    expect(apart(solved(bones, "leftLowerArm"), elbow("left", bend))).toBeLessThan(0.1);
    expect(apart(solved(bones, "rightLowerArm"), elbow("right", bend))).toBeLessThan(0.1);
    expect(apart(solved(bones, "leftHand"), STRAIGHT)).toBeLessThan(0.1);
  });

  it.each([
    ["의자에 앉아 무릎을 벌린 다리", turn(-80, 25, 20), 85, turn(-5, 0, 0)],
    ["한쪽 무릎을 꿇은 다리", turn(-10, 15, 8), 100, turn(35, 0, 0)],
    ["앞으로 내디딘 다리", turn(-40, -20, 0), 50, turn(-10, 12, 0)],
  ] as const)("%s: 허벅지와 무릎, 발을 있는 그대로 되돌린다", (_name, thigh, bend, foot) => {
    const bones = solvePoseToVrmBones(landmarksOf({ leg: { left: [thigh, bend, foot] } }), options);
    expect(apart(solved(bones, "leftUpperLeg"), thigh)).toBeLessThan(0.1);
    expect(apart(solved(bones, "leftLowerLeg"), knee(bend))).toBeLessThan(0.1);
    // 발끝 방향 둘레로 구른 각도는 두 점으로 알 수 없으므로 발끝이 향하는 쪽만 본다.
    expect(toesOf(solved(bones, "leftFoot")).angleTo(toesOf(foot)) / DEG).toBeLessThan(0.1);
  });

  it("바닥을 딛고 선 발은 앞을 보고, 발끝을 벌리면 곧은 다리가 같이 돈다", () => {
    const standing = solvePoseToVrmBones(landmarksOf({ leg: { left: [STRAIGHT, 0, STRAIGHT] } }), options);
    expect(apart(solved(standing, "leftFoot"), STRAIGHT)).toBeLessThan(0.1);
    // 곧은 다리는 무릎이 보는 쪽을 접힌 쪽으로 알 수 없다. 발끝이 벌어진 만큼 허벅지가 돌고 발목은 비틀리지 않는다.
    const turnedOut = solvePoseToVrmBones(landmarksOf({ leg: { left: [turn(0, 35, 0), 0, STRAIGHT] } }), options);
    expect(apart(solved(turnedOut, "leftUpperLeg"), turn(0, 35, 0))).toBeLessThan(0.1);
    expect(apart(solved(turnedOut, "leftFoot"), STRAIGHT)).toBeLessThan(0.1);
  });

  it("무릎 뒤로 돌아간 발끝은 믿지 않는다", () => {
    // 뒷모습 사진에서 검출기는 발끝과 뒤꿈치를 거꾸로 내곤 한다.
    const reversed = turn(0, 180, 0);
    const straight = solvePoseToVrmBones(landmarksOf({ leg: { left: [STRAIGHT, 0, reversed] } }), options);
    expect(straight.leftFoot).toBeUndefined();
    expect(apart(solved(straight, "leftUpperLeg"), STRAIGHT)).toBeLessThan(0.1);
    const bent = solvePoseToVrmBones(landmarksOf({ leg: { left: [turn(-60, 20, 0), 70, reversed] } }), options);
    expect(bent.leftFoot).toBeUndefined();
    expect(apart(solved(bent, "leftUpperLeg"), turn(-60, 20, 0))).toBeLessThan(0.1);
  });

  it("뒤꿈치나 발끝이 보이지 않으면 발을 정하지 않는다", () => {
    for (const hidden of [POSE_LM.leftHeel, POSE_LM.leftFootIndex]) {
      const points = landmarksOf({ leg: { left: [turn(-30, 0, 0), 60, STRAIGHT] } });
      points[hidden]!.visibility = 0.1;
      const bones = solvePoseToVrmBones(points, options);
      expect(bones.leftFoot).toBeUndefined();
      expect(apart(solved(bones, "leftUpperLeg"), turn(-30, 0, 0))).toBeLessThan(0.1);
    }
  });

  it("무릎이 앞으로 꺾여 보여도 허벅지를 뒤로 돌리지 않는다", () => {
    const bones = solvePoseToVrmBones(landmarksOf({ leg: { left: [STRAIGHT, -40, STRAIGHT] } }), options);
    expect(apart(solved(bones, "leftUpperLeg"), STRAIGHT)).toBeLessThan(0.1);
  });

  it("거의 곧은 팔다리는 접힌 쪽이 흔들려도 따라 돌지 않고, 굽혀 가는 동안 튀지 않는다", () => {
    const upper = (bend: number, twist: number) => solved(solvePoseToVrmBones(landmarksOf({
      arm: { left: [turn(twist, 0, 0), bend] },
    }), options), "leftUpperArm");
    // 5° 굽은 팔에서 접힌 쪽이 반대로 뒤집혀도(깊이 잡음) 위팔은 5° 안쪽으로만 움직인다.
    expect(apart(upper(5, 90), upper(5, -90))).toBeLessThan(5 + 0.1);
    // 45° 넘게 굽히면 접힌 쪽이 위팔의 비틀림을 정한다.
    expect(apart(upper(45, 90), turn(90, 0, 0))).toBeLessThan(0.1);
    let previous = upper(0, 90);
    for (let bend = 1; bend <= 60; bend += 1) {
      const next = upper(bend, 90);
      expect({ bend, jump: apart(previous, next) < 6 }).toEqual({ bend, jump: true });
      previous = next;
    }
  });

  it("팔을 잰 기준인 어깨와 윗가슴은 쉬는 자세로 되돌리고, 보이지 않는 팔의 어깨는 정하지 않는다", () => {
    const bones = solvePoseToVrmBones(landmarksOf({ arm: { left: [turn(25, -20, -65), 95] } }), options);
    expect(apart(solved(bones, "leftShoulder"), STRAIGHT)).toBe(0);
    expect(apart(solved(bones, "upperChest"), STRAIGHT)).toBe(0);
    expect(bones.rightShoulder).toBeUndefined();
  });

  it("솔버가 움직이는 몸 관절은 모두 웹캠이 놓쳤을 때 돌아갈 자리를 갖는다", () => {
    const seen = solvePoseToVrmBones(landmarksOf({
      arm: { left: [turn(0, 0, -60), 60], right: [turn(0, 0, 60), 60] },
      leg: { left: [STRAIGHT, 20, STRAIGHT], right: [STRAIGHT, 20, STRAIGHT] },
    }), options);
    expect([...WEBCAM_BODY_BONES].sort()).toEqual(Object.keys(seen).sort());
  });

  it("왼쪽과 오른쪽을 거울처럼 다룬다", () => {
    const pose: Limbs = {
      arm: { left: [turn(25, -20, -65), 95], right: [turn(-60, 10, 30), 60] },
      leg: { left: [turn(-80, 25, 20), 85, turn(-5, 0, 0)], right: [turn(0, -30, 0), 5, turn(10, 0, 0)] },
    };
    const direct = landmarksOf(pose);
    // 거울에 비친 몸: x 를 뒤집고 왼쪽·오른쪽 이름을 바꾼다.
    const reflected = direct.map((point) => ({ ...point, x: -point.x }));
    for (const [name, index] of Object.entries(POSE_LM)) {
      if (!name.startsWith("left")) continue;
      const other = POSE_LM[`right${name.slice(4)}` as keyof typeof POSE_LM];
      [reflected[index], reflected[other]] = [reflected[other]!, reflected[index]!];
    }
    const inMirror = solvePoseToVrmBones(direct, { ...options, mirror: true });
    const asOther = solvePoseToVrmBones(reflected, options);
    expect(Object.keys(inMirror).sort()).toEqual(Object.keys(asOther).sort());
    for (const name of Object.keys(asOther)) {
      expect({ name, same: apart(solved(inMirror, name), solved(asOther, name)) < 0.01 }).toEqual({ name, same: true });
    }
  });
});
