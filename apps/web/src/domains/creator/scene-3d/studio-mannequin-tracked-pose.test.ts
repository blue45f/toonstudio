import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { computeStudioMannequinJointFrames } from "./studio-mannequin-forward-kinematics";
import { solveMannequinHandTurn } from "./studio-mannequin-hand-tracking";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { normalizeStudioMannequinPose } from "./studio-mannequin-poses";
import { closestMannequinJointAngles } from "./studio-mannequin-tracked-pose";
import { smoothMannequinJointRotations, solvePoseToMannequinJoints } from "./studio-mannequin-webcam-tracking";

import type { StudioMannequinJointId, StudioMannequinVec3 } from "./studio-mannequin-model";
import type { MannequinJointRotations } from "./studio-mannequin-tracked-pose";
import type { PoseLandmark } from "../vrm/studio-vrm-pose-solver";

type Joints = Partial<MannequinJointRotations>;
type Side = "left" | "right";

const SIDES = [["left", 1], ["right", -1]] as const;
const SPEC = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
const degrees = (joints: Joints): Joints => Object.fromEntries(Object.entries(joints)
  .map(([joint, angles]) => [joint, angles.map((angle) => angle * Math.PI / 180)]));
const toDegrees = (radians: number) => radians * 180 / Math.PI;

/** 인형이 이 자세로 섰을 때 관절이 놓인 자리와 방향. */
function stand(joints: Joints) {
  const frames = computeStudioMannequinJointFrames(SPEC, normalizeStudioMannequinPose({ joints, pelvisOffset: [0, 0, 0] }));
  const frame = (joint: StudioMannequinJointId) => {
    const { position, rotation: r } = frames.get(joint)!;
    const matrix = new Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
    return { position: new Vector3(...position), turn: new Quaternion().setFromRotationMatrix(matrix) };
  };
  const between = (from: StudioMannequinJointId, to: StudioMannequinJointId) => frame(to).position.sub(frame(from).position).normalize();
  const limbs = (side: Side) => [
    between(`${side}UpperArm`, `${side}LowerArm`), between(`${side}LowerArm`, `${side}Hand`),
    between(`${side}UpperLeg`, `${side}LowerLeg`), between(`${side}LowerLeg`, `${side}Foot`),
  ];
  return { frame, limbs, hand: (side: Side) => frame(`${side}Hand`).turn };
}

const seen = ({ x, y, z }: Vector3): PoseLandmark => ({ x, y: -y, z: -z, visibility: 1 });

/** 그 자세로 선 사람을 몸 인식기가 읽었을 때의 월드 좌표. 인식기의 y는 아래로, z는 카메라에서 멀어질수록 커진다. */
function photographBody(joints: Joints): PoseLandmark[] {
  const { frame } = stand(joints);
  const points = Array.from({ length: 33 }, () => frame("head").position);
  for (const [side, out] of SIDES) {
    const at = (index: number, joint: StudioMannequinJointId, offset: StudioMannequinVec3 = [0, 0, 0]) => {
      const { position, turn } = frame(joint);
      points[index + (side === "left" ? 0 : 1)] = position.add(new Vector3(...offset).applyQuaternion(turn));
    };
    at(11, `${side}UpperArm`);
    at(13, `${side}LowerArm`);
    at(15, `${side}Hand`);
    at(17, `${side}Hand`, [-out * 0.04, -0.09, 0]);
    at(19, `${side}Hand`, [out * 0.04, -0.09, 0]);
    at(23, `${side}UpperLeg`);
    at(25, `${side}LowerLeg`);
    at(27, `${side}Foot`);
    at(29, `${side}Foot`, [0, -0.06, -0.05]);
    at(31, `${side}Foot`, [0, -0.06, 0.15]);
  }
  const hips = points[23]!.clone().add(points[24]!).divideScalar(2);
  return points.map((point) => seen(point.clone().sub(hips)));
}

/** 그 손을 손 인식기가 읽었을 때의 월드 좌표. 손목과 손가락 뿌리만 쓰므로 나머지 점은 손목에 둔다. */
function photographHand(side: Side, turn: Quaternion) {
  const out = side === "left" ? 1 : -1;
  const points = Array.from({ length: 21 }, () => new Vector3());
  points[5]!.set(out * 0.035, -0.09, 0);
  points[9]!.set(0, -0.095, 0);
  points[17]!.set(-out * 0.035, -0.08, 0);
  return points.map((point) => seen(point.applyQuaternion(turn)));
}

/** 거울에 비친 자세. 인형의 왼팔은 사람의 오른팔을 따라간다. */
const reflectTurn = ({ x, y, z, w }: Quaternion) => new Quaternion(x, -y, -z, w);
const other = (side: Side): Side => (side === "left" ? "right" : "left");

const POSES: Record<string, Joints> = {
  "팔을 내림": {},
  "손바닥을 허벅지에 댐": { leftLowerArm: [0, -45, 0], rightLowerArm: [0, 45, 0], leftHand: [0, -30, 0], rightHand: [0, 30, 0] },
  "T 자세": { leftUpperArm: [0, 0, 90], rightUpperArm: [0, 0, -90] },
  "만세": { leftUpperArm: [0, 0, 165], rightUpperArm: [0, 0, -165] },
  "앞으로 나란히": {
    leftUpperArm: [-90, -45, 0], leftLowerArm: [0, -45, 0], leftHand: [20, 0, 0], rightUpperArm: [-90, 45, 0], rightLowerArm: [0, 45, 0],
  },
  "턱에 손": { leftUpperArm: [-40, 0, 10], leftLowerArm: [-125, -20, 0], rightUpperArm: [10, 0, -25], rightLowerArm: [-70, 0, 0] },
  "팔짱": { leftUpperArm: [-45, -30, 5], leftLowerArm: [-95, 0, 0], rightUpperArm: [-35, 35, -5], rightLowerArm: [-100, 0, 0] },
  "허리를 숙여 손을 뻗음": {
    spine: [25, 0, 8], chest: [12, 10, 0], leftUpperArm: [-60, 0, 10], leftLowerArm: [-20, 0, 0], rightUpperArm: [20, 0, -15], rightLowerArm: [-40, 0, 0],
  },
  "옆으로 돌아 의자에 앉음": {
    pelvis: [0, 60, 0], leftUpperLeg: [-85, 0, 8], rightUpperLeg: [-80, 0, -5], leftLowerLeg: [85, 0, 0], rightLowerLeg: [70, 0, 0],
    leftUpperArm: [-30, 0, 12], leftLowerArm: [-50, 0, 0],
  },
  "돌아서서 걸음": {
    pelvis: [0, 175, 0], leftUpperLeg: [-35, 0, 0], leftLowerLeg: [20, 0, 0], rightUpperLeg: [15, 0, 0], rightLowerLeg: [35, 0, 0],
    leftUpperArm: [30, 0, 8], rightUpperArm: [-30, 0, -8], rightLowerArm: [-30, 0, 0],
  },
};

describe("사진·웹캠 자세를 데생 인형에 입히기", () => {
  it.each(Object.keys(POSES))("%s: 팔다리와 손바닥이 사진과 같은 곳을 본다", (name) => {
    const photo = stand(degrees(POSES[name]!));
    const landmarks = photographBody(degrees(POSES[name]!));
    const copied = stand(solvePoseToMannequinJoints(landmarks, { mirrorMode: false, zDamp: 1 }));
    const mirrored = stand(solvePoseToMannequinJoints(landmarks, { mirrorMode: true, zDamp: 1 }));
    for (const [side] of SIDES) {
      photo.limbs(side).forEach((direction, limb) => {
        expect(toDegrees(copied.limbs(side)[limb]!.angleTo(direction)), `${side} ${limb}`).toBeLessThan(1);
        expect(toDegrees(mirrored.limbs(other(side))[limb]!.angleTo(direction.clone().setX(-direction.x))), `거울 ${side} ${limb}`).toBeLessThan(1);
      });
      expect(toDegrees(copied.hand(side).angleTo(photo.hand(side))), `${side} 손`).toBeLessThan(6);
      expect(toDegrees(mirrored.hand(other(side)).angleTo(reflectTurn(photo.hand(side)))), `거울 ${side} 손`).toBeLessThan(6);
    }
  });

  it("손 인식이 읽은 손바닥은 팔을 어떻게 들었든 화면에서 본 그대로다", () => {
    // 아래팔과 손목만으로는 100°밖에 못 돌린다. 나머지는 편 팔을 통째로 돌린다.
    const palmsBack: Joints = {
      leftUpperArm: [0, -90, 0], leftLowerArm: [0, -60, 0], leftHand: [0, -30, 0], rightUpperArm: [0, 90, 0], rightLowerArm: [0, 60, 0], rightHand: [0, 30, 0],
    };
    for (const joints of [...Object.values(POSES), palmsBack].map(degrees)) {
      const photo = stand(joints);
      const hands = Object.fromEntries(SIDES.map(([side]) => [side, solveMannequinHandTurn(photographHand(side, photo.hand(side)), side)!]));
      // 몸의 손목 점은 손바닥을 뒤집어 읽었다고 하자.
      const landmarks = photographBody(joints);
      for (const [pinky, index] of [[17, 19], [18, 20]] as const) [landmarks[pinky], landmarks[index]] = [landmarks[index]!, landmarks[pinky]!];
      const copied = stand(solvePoseToMannequinJoints(landmarks, { mirrorMode: false, zDamp: 1, hands }));
      for (const [side] of SIDES) {
        expect(toDegrees(copied.hand(side).angleTo(photo.hand(side)))).toBeLessThan(2);
        photo.limbs(side).forEach((direction, limb) => expect(toDegrees(copied.limbs(side)[limb]!.angleTo(direction))).toBeLessThan(1));
      }
    }
  });

  it("팔을 접은 채로는 돌릴 수 없는 손바닥을 읽어도 팔은 사진과 같은 곳을 가리킨다", () => {
    const joints = degrees(POSES["턱에 손"]!);
    const photo = stand(joints);
    const reversed = photo.hand("left").multiply(new Quaternion().setFromEuler(new Euler(0, Math.PI, 0)));
    const copied = stand(solvePoseToMannequinJoints(photographBody(joints), { mirrorMode: false, zDamp: 1, hands: { left: reversed } }));
    photo.limbs("left").forEach((direction, limb) => expect(toDegrees(copied.limbs("left")[limb]!.angleTo(direction)), `${limb}`).toBeLessThan(6));
  });

  it("손목이 가려지면 팔만 맞추고 손목 관절은 건드리지 않는다", () => {
    const joints = degrees(POSES["턱에 손"]!);
    const landmarks = photographBody(joints).map((point, index) => (index >= 17 && index <= 20 ? { ...point, visibility: 0 } : point));
    const solved = solvePoseToMannequinJoints(landmarks, { mirrorMode: false, zDamp: 1 });
    expect(solved).not.toHaveProperty("leftHand");
    expect(solved).not.toHaveProperty("rightHand");
    for (const [side] of SIDES) {
      stand(joints).limbs(side).forEach((direction, limb) => expect(toDegrees(stand(solved).limbs(side)[limb]!.angleTo(direction))).toBeLessThan(1));
    }
  });

  it("손만 보이면 팔은 그 자리에 두고, 여러 프레임을 거듭해도 팔이 밀리지 않는다", () => {
    const arm: Joints = { pelvis: [0, 40, 0], spine: [15, 0, 0], leftShoulder: [0, 0, 20], leftUpperArm: [-50, 10, 20], leftLowerArm: [-80, 0, 0] };
    const start = degrees(arm);
    const left = stand(degrees({ ...arm, leftLowerArm: [-80, 55, 0], leftHand: [10, 20, 0] })).hand("left");
    let current: Joints = start;
    for (let frame = 0; frame < 40; frame += 1) {
      const solved = solvePoseToMannequinJoints([], { mirrorMode: false, hands: { left }, current });
      expect(Object.keys(solved).sort()).toEqual(["leftHand", "leftLowerArm"]);
      current = smoothMannequinJointRotations(current, solved);
    }
    expect(current.leftUpperArm).toEqual(start.leftUpperArm);
    expect(toDegrees(stand(current).limbs("left")[1]!.angleTo(stand(start).limbs("left")[1]!))).toBeLessThan(0.1);
    expect(toDegrees(stand(current).hand("left").angleTo(left))).toBeLessThan(1);
  });

  it("인식기가 반대쪽 손으로 본 손은 너비의 깊이만 되돌린다", () => {
    const turn = new Quaternion().setFromEuler(new Euler(0.4, 0.9, -0.3));
    for (const [side] of SIDES) {
      const points = photographHand(side, turn);
      expect(toDegrees(solveMannequinHandTurn(points, side)!.angleTo(turn))).toBeLessThan(0.1);
      // 반대쪽 손이라고 본 인식기는 검지와 새끼의 앞뒤를 바꿔 놓는다.
      const middle = points[9]!;
      const mistaken = points.map((point, index) => (index === 5 || index === 17 ? { ...point, z: 2 * middle.z - point.z } : point));
      expect(toDegrees(solveMannequinHandTurn(mistaken, side, other(side))!.angleTo(turn))).toBeLessThan(12);
      expect(toDegrees(solveMannequinHandTurn(mistaken, side)!.angleTo(turn))).toBeGreaterThan(60);
    }
  });
});

describe("관절 한계와 부드럽게 잇기", () => {
  it("한계를 넘은 각도는 둘레에서 가까운 끝에 둔다", () => {
    const [, , z] = closestMannequinJointAngles("leftUpperArm", new Quaternion().setFromEuler(new Euler(0, 0, -175 * Math.PI / 180)));
    expect(toDegrees(z)).toBeCloseTo(178, 3);
  });

  it("같은 회전을 적는 두 벌의 각도 가운데 한계 안에 드는 쪽을 고른다", () => {
    const angles = closestMannequinJointAngles("pelvis", new Quaternion().setFromEuler(new Euler(0.1, 2.6, -0.2)));
    [0.1, 2.6, -0.2].forEach((angle, axis) => expect(angles[axis]).toBeCloseTo(angle, 5));
  });

  it("앞 자세와 새 자세 사이의 가장 짧은 길로 돌린다", () => {
    const [from, to] = [degrees({ pelvis: [0, 170, 0] }), degrees({ pelvis: [0, -170, 0] })];
    expect(Math.abs(toDegrees(smoothMannequinJointRotations(from, to, 0.5).pelvis![1]))).toBeCloseTo(180, 3);

    const [low, high] = [degrees({ leftUpperArm: [-80, 40, 20] }), degrees({ leftUpperArm: [60, -30, 130] })];
    const turnOf = (joints: Joints) => new Quaternion().setFromEuler(new Euler(...joints.leftUpperArm!));
    const half = turnOf(smoothMannequinJointRotations(low, high, 0.5));
    expect(half.angleTo(turnOf(low))).toBeCloseTo(turnOf(high).angleTo(turnOf(low)) / 2, 3);
    expect(half.angleTo(turnOf(high))).toBeCloseTo(turnOf(high).angleTo(turnOf(low)) / 2, 3);
  });

  it("지금까지 쉬던 관절도 한 번에 뛰지 않고, 이번에 못 읽은 관절은 그대로 둔다", () => {
    const next = smoothMannequinJointRotations(degrees({ head: [10, 0, 0] }), degrees({ leftUpperArm: [0, 0, 80] }), 0.25);
    expect(toDegrees(next.leftUpperArm![2])).toBeCloseTo(20, 3);
    expect(next.head).toEqual(degrees({ head: [10, 0, 0] }).head);
  });
});
