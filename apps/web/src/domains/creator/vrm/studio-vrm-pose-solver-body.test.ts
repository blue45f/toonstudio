import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { POSE_LM, solvePoseToVrmBones, type PoseLandmark } from "./studio-vrm-pose-solver";

type Mp = readonly [x: number, y: number, z: number];

/**
 * MediaPipe 월드 좌표(y 아래, z 는 카메라 쪽이 음수)로 그린 정면 T 포즈. 손바닥은 아래, 검지와 발끝이 앞(카메라 쪽),
 * 코끝은 귀보다 조금 아래·앞이다.
 */
const T_POSE: Readonly<Record<number, Mp>> = {
  [POSE_LM.nose]: [0, -0.58, -0.1],
  [POSE_LM.leftEar]: [0.07, -0.6, 0],
  [POSE_LM.rightEar]: [-0.07, -0.6, 0],
  [POSE_LM.leftShoulder]: [0.18, -0.45, 0],
  [POSE_LM.rightShoulder]: [-0.18, -0.45, 0],
  [POSE_LM.leftElbow]: [0.45, -0.45, 0],
  [POSE_LM.rightElbow]: [-0.45, -0.45, 0],
  [POSE_LM.leftWrist]: [0.7, -0.45, 0],
  [POSE_LM.rightWrist]: [-0.7, -0.45, 0],
  [POSE_LM.leftIndex]: [0.78, -0.45, -0.03],
  [POSE_LM.rightIndex]: [-0.78, -0.45, -0.03],
  [POSE_LM.leftPinky]: [0.78, -0.45, 0.03],
  [POSE_LM.rightPinky]: [-0.78, -0.45, 0.03],
  [POSE_LM.leftHip]: [0.1, 0, 0],
  [POSE_LM.rightHip]: [-0.1, 0, 0],
  [POSE_LM.leftKnee]: [0.1, 0.45, 0],
  [POSE_LM.rightKnee]: [-0.1, 0.45, 0],
  [POSE_LM.leftAnkle]: [0.1, 0.85, 0],
  [POSE_LM.rightAnkle]: [-0.1, 0.85, 0],
  [POSE_LM.leftHeel]: [0.1, 0.88, 0.05],
  [POSE_LM.rightHeel]: [-0.1, 0.88, 0.05],
  [POSE_LM.leftFootIndex]: [0.1, 0.88, -0.15],
  [POSE_LM.rightFootIndex]: [-0.1, 0.88, -0.15],
};

function landmarks(points: Readonly<Record<number, Mp>>, hidden: readonly number[] = []): PoseLandmark[] {
  return Array.from({ length: 33 }, (_, index) => {
    const point = points[index] ?? [0, 0, 0];
    return { x: point[0], y: point[1], z: point[2], visibility: hidden.includes(index) || !points[index] ? 0 : 1 };
  });
}

/** VRM +Y 둘레로 `angle` 만큼 돈 점(MediaPipe 좌표). `pivot` 의 x·z 를 축으로 삼는다. */
function yawed(point: Mp, angle: number, pivot: Mp = [0, 0, 0]): Mp {
  const vx = point[0] - pivot[0];
  const vz = -(point[2] - pivot[2]);
  const rx = vx * Math.cos(angle) + vz * Math.sin(angle);
  const rz = -vx * Math.sin(angle) + vz * Math.cos(angle);
  return [rx + pivot[0], point[1], -rz + pivot[2]];
}

function transform(ids: readonly number[], map: (point: Mp) => Mp, base = T_POSE): Record<number, Mp> {
  const next: Record<number, Mp> = { ...base };
  for (const id of ids) next[id] = map(base[id]!);
  return next;
}

const ALL = Object.keys(T_POSE).map(Number);
const UPPER = [POSE_LM.nose, POSE_LM.leftEar, POSE_LM.rightEar, POSE_LM.leftShoulder, POSE_LM.rightShoulder,
  POSE_LM.leftElbow, POSE_LM.rightElbow, POSE_LM.leftWrist, POSE_LM.rightWrist, POSE_LM.leftIndex, POSE_LM.rightIndex,
  POSE_LM.leftPinky, POSE_LM.rightPinky];

const quat = (euler: readonly [number, number, number] | undefined) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(...(euler ?? [0, 0, 0]), "XYZ"));
const angle = (q: THREE.Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));
const yawOf = (q: THREE.Quaternion) => new THREE.Euler().setFromQuaternion(q, "YXZ").y;
const options = { mirror: false, zDamp: 1, minVisibility: 0.5 } as const;

describe("pose solver — pelvis, torso twist, wrists and head", () => {
  it("leaves a front-facing T pose at rest, the head and hands included", () => {
    const bones = solvePoseToVrmBones(landmarks(T_POSE), { ...options, head: true });
    for (const name of ["hips", "spine", "chest", "neck", "head", "leftHand", "rightHand", "leftLowerArm", "leftUpperLeg",
      "leftFoot", "rightFoot"]) {
      expect({ name, angle: angle(quat(bones[name])) < 0.02 }).toEqual({ name, angle: true });
    }
  });

  it("turns the pelvis with the body, so the limbs keep the same local pose", () => {
    const turn = (40 * Math.PI) / 180;
    // 무릎을 앞으로 내민 자세로 시험한다: 몸을 돌려도 무릎이 몸과 같이 돌아야 한다.
    const bent = { ...T_POSE, [POSE_LM.leftKnee]: [0.1, 0.45, -0.08] as Mp, [POSE_LM.rightKnee]: [-0.1, 0.45, -0.08] as Mp };
    const rest = solvePoseToVrmBones(landmarks(bent), options);
    const turned = solvePoseToVrmBones(landmarks(transform(ALL, (p) => yawed(p, turn), bent)), options);
    expect(yawOf(quat(turned.hips))).toBeCloseTo(turn, 3);
    expect(angle(quat(turned.spine))).toBeLessThan(1e-3);
    for (const name of ["leftUpperArm", "leftLowerArm", "leftHand", "rightUpperLeg", "rightLowerLeg", "rightFoot"]) {
      expect({ name, delta: angle(quat(turned[name]).invert().multiply(quat(rest[name]))) < 1e-3 })
        .toEqual({ name, delta: true });
    }
  });

  it("writes a body seen from behind as one turn instead of three half turns", () => {
    const behind = solvePoseToVrmBones(landmarks(transform(ALL, (p) => yawed(p, (176 * Math.PI) / 180))), options).hips!;
    expect(behind.map((value) => THREE.MathUtils.radToDeg(value)))
      .toEqual([0, expect.closeTo(176, 3), expect.closeTo(0, 3)]);
  });

  it("puts a shoulder twist over still hips into the spine and chest, damped", () => {
    const twist = (30 * Math.PI) / 180;
    const bones = solvePoseToVrmBones(landmarks(transform(UPPER, (p) => yawed(p, twist))), options);
    expect(angle(quat(bones.hips))).toBeLessThan(1e-3);
    const upper = quat(bones.spine).multiply(quat(bones.chest));
    expect(yawOf(upper)).toBeCloseTo(twist * 0.55, 3);
  });

  it("tilts the pelvis when one hip is higher", () => {
    const tilted = { ...T_POSE, [POSE_LM.leftHip]: [0.1, -0.05, 0] as Mp };
    const roll = new THREE.Euler().setFromQuaternion(quat(solvePoseToVrmBones(landmarks(tilted), options).hips), "XYZ").z;
    expect(roll).toBeCloseTo(Math.atan2(0.05, 0.2), 3);
  });

  it("turns the palm by splitting the twist between the forearm and the wrist", () => {
    // 손바닥이 앞을 보도록 검지를 위로(같은 팔 방향 둘레 90°).
    const palmForward = { ...T_POSE, [POSE_LM.leftIndex]: [0.78, -0.48, 0] as Mp, [POSE_LM.leftPinky]: [0.78, -0.42, 0] as Mp };
    const bones = solvePoseToVrmBones(landmarks(palmForward), options);
    const forearm = quat(bones.leftLowerArm);
    const hand = quat(bones.leftHand);
    expect(angle(forearm)).toBeCloseTo(Math.PI / 4, 3);
    expect(angle(hand)).toBeCloseTo(Math.PI / 4, 3);
    // 위팔·아래팔·손을 이어 붙인 손 프레임이 관측한 손바닥과 같다: 손가락 +X, 검지 쪽 +Y.
    const world = quat(bones.leftUpperArm).multiply(forearm).multiply(hand);
    expect(new THREE.Vector3(1, 0, 0).applyQuaternion(world).x).toBeCloseTo(1, 3);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(world).y).toBeCloseTo(1, 3);
  });

  it("bends the wrist with the hand alone and caps it", () => {
    // 손가락이 아래로 45° 꺾인 손목(손바닥 쪽 굽힘). 비틀림이 없으니 아래팔은 그대로다.
    const flexed = { ...T_POSE, [POSE_LM.leftIndex]: [0.757, -0.393, -0.03] as Mp, [POSE_LM.leftPinky]: [0.757, -0.393, 0.03] as Mp };
    const bones = solvePoseToVrmBones(landmarks(flexed), options);
    expect(angle(quat(bones.leftLowerArm))).toBeLessThan(1e-3);
    expect(angle(quat(bones.leftHand))).toBeCloseTo(Math.PI / 4, 2);
    const broken = { ...T_POSE, [POSE_LM.leftIndex]: [0.7, -0.37, -0.03] as Mp, [POSE_LM.leftPinky]: [0.7, -0.37, 0.03] as Mp };
    expect(angle(quat(solvePoseToVrmBones(landmarks(broken), options).leftHand))).toBeCloseTo((80 * Math.PI) / 180, 3);
  });

  it("turns the neck and head from the nose and ears only when asked", () => {
    const turn = (30 * Math.PI) / 180;
    const head = [POSE_LM.nose, POSE_LM.leftEar, POSE_LM.rightEar];
    const turned = landmarks(transform(head, (p) => yawed(p, turn, [0, -0.6, 0])));
    const bones = solvePoseToVrmBones(turned, { ...options, head: true });
    expect(yawOf(quat(bones.neck).multiply(quat(bones.head)))).toBeCloseTo(turn * 0.85, 3);
    const plain = solvePoseToVrmBones(turned, options);
    expect(plain.neck).toBeUndefined();
    expect(plain.head).toBeUndefined();
  });

  it("mirrors the pelvis turn and swaps the hands in mirror mode", () => {
    const turn = (25 * Math.PI) / 180;
    const pose = landmarks(transform(ALL, (p) => yawed(p, turn)));
    const direct = solvePoseToVrmBones(pose, options);
    const mirrored = solvePoseToVrmBones(pose, { ...options, mirror: true });
    expect(yawOf(quat(mirrored.hips))).toBeCloseTo(-yawOf(quat(direct.hips)), 6);
    expect(mirrored.rightHand).toEqual([direct.leftHand![0], -direct.leftHand![1], -direct.leftHand![2]]);
  });

  it("skips what the landmarks cannot define instead of guessing", () => {
    const noHands = solvePoseToVrmBones(landmarks(T_POSE, [POSE_LM.leftIndex, POSE_LM.leftPinky]), options);
    expect(noHands.leftHand).toBeUndefined();
    expect(noHands.leftLowerArm).toBeDefined();
    const collapsed = { ...T_POSE, [POSE_LM.leftHip]: [0, 0, 0] as Mp, [POSE_LM.rightHip]: [0, 0, 0] as Mp };
    expect(solvePoseToVrmBones(landmarks(collapsed), options).hips).toBeUndefined();
  });
});
