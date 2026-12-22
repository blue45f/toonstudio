import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { studioVrmControlQuaternion } from "./studio-vrm-pose-bake";
import { clampStudioVrmJointDegrees } from "./studio-vrm-pose-editing";
import { POSE_LM, solvePoseToVrmBones, type PoseLandmark } from "./studio-vrm-pose-solver";

/** 사진에서 본 관절 자리(m). MediaPipe 월드 좌표라 y는 아래, z는 카메라 쪽이 음수다. */
type Seen = Readonly<Record<number, readonly [x: number, y: number, z: number]>>;
const UPRIGHT: Seen = {
  [POSE_LM.leftShoulder]: [0.18, -0.45, 0], [POSE_LM.rightShoulder]: [-0.18, -0.45, 0],
  [POSE_LM.leftHip]: [0.1, 0, 0], [POSE_LM.rightHip]: [-0.1, 0, 0],
};

function applySeen(points: Seen, limits: boolean) {
  const landmarks: PoseLandmark[] = Array.from({ length: 33 }, (_, index) => {
    const [x, y, z] = points[index] ?? [0, 0, 0];
    return { x, y, z, visibility: points[index] ? 1 : 0 };
  });
  return createStudioVrmPhotoPoseApplyPlan({
    currentBones: {}, currentFingerEdits: {}, isBoneAvailable: () => true,
    scannedBones: solvePoseToVrmBones(landmarks, { mirror: false, zDamp: 1, minVisibility: 0.5 }),
    ...(limits ? { clampRotation: (bone, axis, radians) => THREE.MathUtils.degToRad(
      clampStudioVrmJointDegrees(bone, axis, THREE.MathUtils.radToDeg(radians))) } : {}),
  }).bones;
}

const LEFT_ARM = [POSE_LM.leftShoulder, POSE_LM.leftElbow, POSE_LM.leftWrist, "leftUpperArm", "leftLowerArm", [1, 0, 0]] as const;
const LEFT_LEG = [POSE_LM.leftHip, POSE_LM.leftKnee, POSE_LM.leftAnkle, "leftUpperLeg", "leftLowerLeg", [0, -1, 0]] as const;

/** 입힌 팔다리의 팔꿈치·손목(무릎·발목)이 사진 속 자리에서 떨어진 거리(cm). 똑바로 선 몸에서만 잰다. */
function missedBy(points: Seen, bones: ReturnType<typeof applySeen>, limb: typeof LEFT_ARM | typeof LEFT_LEG) {
  const [root, middle, tip, upperBone, lowerBone, rest] = limb;
  const [start, joint, end] = [root, middle, tip].map((index) => {
    const [x, y, z] = points[index]!;
    return new THREE.Vector3(x, -y, -z);
  }) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const upper = studioVrmControlQuaternion(upperBone, bones[upperBone]!.rotation!);
  const lower = upper.clone().multiply(studioVrmControlQuaternion(lowerBone, bones[lowerBone]!.rotation!));
  const placed = new THREE.Vector3(...rest).applyQuaternion(upper).multiplyScalar(start.distanceTo(joint)).add(start);
  const placedTip = new THREE.Vector3(...rest).applyQuaternion(lower).multiplyScalar(joint.distanceTo(end)).add(placed);
  return { middle: placed.distanceTo(joint) * 100, tip: placedTip.distanceTo(end) * 100 };
}

describe("studio VRM photo-pose authoritative apply plan", () => {
  it("merges body and detected fingers while preserving the undetected hand", () => {
    const currentBones = { chest: { rotation: [0.1, 0, 0] as const } };
    const currentFingerEdits = {
      leftIndexProximal: [0, 0, -0.1] as const,
      rightIndexProximal: [0, 0, 0.7] as const,
    };
    const plan = createStudioVrmPhotoPoseApplyPlan({
      currentBones,
      currentFingerEdits,
      scannedBones: { chest: [0.4, 0.2, 0] },
      scannedFingerEdits: { leftIndexProximal: [0, 0, -0.8] },
      isBoneAvailable: () => true,
    });

    expect(plan.bones.chest?.rotation).toEqual([0.4, 0.2, 0]);
    expect(plan.fingerEdits.leftIndexProximal).toEqual([0, 0, -0.8]);
    expect(plan.fingerEdits.rightIndexProximal).toEqual([0, 0, 0.7]);
    expect(plan.appliedBodyBones).toEqual(["chest"]);
    expect(plan.appliedFingerBones).toEqual(["leftIndexProximal"]);
    expect(currentBones.chest.rotation).toEqual([0.1, 0, 0]);
    expect(currentFingerEdits.leftIndexProximal).toEqual([0, 0, -0.1]);
  });

  it.each([
    ["손을 가슴 앞으로 모은 팔", LEFT_ARM, [0.26, -0.2, -0.12], [0.02, -0.24, -0.28]],
    ["허리에 손을 얹은 팔", LEFT_ARM, [0.41, -0.3, 0.08], [0.19, -0.1, -0.02]],
    ["팔짱 낀 팔", LEFT_ARM, [0.27, -0.2, -0.06], [0.05, -0.25, -0.17]],
    ["턱을 괸 팔", LEFT_ARM, [0.17, -0.26, -0.19], [0.05, -0.47, -0.13]],
    ["앞으로 곧게 뻗은 팔", LEFT_ARM, [0.2, -0.45, -0.27], [0.18, -0.46, -0.52]],
    ["의자에 앉아 벌린 다리", LEFT_LEG, [0.28, 0.06, -0.38], [0.24, 0.45, -0.33]],
    ["한쪽 무릎을 꿇은 다리", LEFT_LEG, [0.18, 0.4, -0.1], [0.12, 0.45, 0.29]],
  ] as const)("%s: 관절 한계를 켜도 꺼도 사진 속 자리에 놓는다", (_name, limb, middle, tip) => {
    const points: Seen = { ...UPRIGHT, [limb[1]]: middle, [limb[2]]: tip };
    for (const limits of [false, true]) {
      const missed = missedBy(points, applySeen(points, limits), limb);
      expect({ limits, middle: missed.middle < 0.5, tip: missed.tip < 0.5, missed }).toMatchObject({ limits, middle: true, tip: true });
    }
  });

  it("뒷모습 사진이면 관절 한계를 켜도 골반이 뒤로 돌아선다", () => {
    const turned = Object.fromEntries(Object.entries(UPRIGHT).map(([index, [x, y, z]]) => [index, [-x, y, -z + 0.01 * x]])) as unknown as Seen;
    const hips = studioVrmControlQuaternion("hips", applySeen(turned, true).hips!.rotation!);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(hips).z).toBeLessThan(-0.99);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(hips).y).toBeGreaterThan(0.99);
  });

  it("관절 한계는 저장할 제어축 각도에 적용한다", () => {
    const clampRotation = vi.fn((_bone: string, _axis: 0 | 1 | 2, radians: number) => radians);
    const scanned = [0.5, 0.6, 0.2] as const;
    const { bones, fingerEdits } = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {}, currentFingerEdits: {}, scannedBones: { leftHand: scanned, leftFoot: scanned },
      scannedFingerEdits: { leftIndexProximal: scanned }, isBoneAvailable: () => true, clampRotation,
    });
    expect(clampRotation.mock.calls.filter(([bone]) => bone === "leftHand").map(([, , radians]) => radians))
      .toEqual(bones.leftHand?.rotation);
    expect(studioVrmControlQuaternion("leftHand", bones.leftHand!.rotation!)
      .angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(...scanned, "XYZ")))).toBeLessThan(1e-6);
    expect(bones.leftHand?.rotation).not.toEqual(scanned);
    expect(bones.leftFoot?.rotation).toEqual(scanned);
    expect(fingerEdits.leftIndexProximal).toEqual(scanned);
  });

  it("관절이 -Z를 앞으로 여기는 캐릭터에는 한계를 건 뒤 몸 관절만 X·Z 부호를 바꿔 담는다", () => {
    const clampRotation = (_bone: string, axis: 0 | 1 | 2, radians: number) => axis === 0 ? Math.min(0.4, radians) : radians;
    const plan = createStudioVrmPhotoPoseApplyPlan({
      currentBones: { chest: { rotation: [0.1, 0.2, 0.3] } }, currentFingerEdits: {}, isBoneAvailable: () => true, modelFacesBack: true, clampRotation,
      scannedBones: { leftFoot: [0.9, 0.2, -0.3], head: [0, 0.5, 0] }, scannedFingerEdits: { leftIndexProximal: [0.1, 0.2, -0.3] },
    });
    expect(plan.bones).toEqual({ chest: { rotation: [0.1, 0.2, 0.3] }, leftFoot: { rotation: [-0.4, 0.2, 0.3] }, head: { rotation: [0, 0.5, 0] } });
    expect(plan.fingerEdits).toEqual({ leftIndexProximal: [0.1, 0.2, -0.3] });
  });

  it("preserves locked and target-missing body/finger bones", () => {
    const plan = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {
        head: { rotation: [0.1, 0.1, 0.1] },
        leftHand: { rotation: [0.2, 0.2, 0.2] },
      },
      currentFingerEdits: { leftThumbDistal: [0, 0, -0.2] },
      scannedBones: {
        head: [0.9, 0.9, 0.9],
        leftHand: [0.8, 0.8, 0.8],
      },
      scannedFingerEdits: { leftThumbDistal: [0, 0, -1] },
      lockedBones: ["head", "leftThumbDistal"],
      isBoneAvailable: (bone) => bone !== "leftHand",
    });

    expect(plan.bones.head?.rotation).toEqual([0.1, 0.1, 0.1]);
    expect(plan.bones.leftHand?.rotation).toEqual([0.2, 0.2, 0.2]);
    expect(plan.fingerEdits.leftThumbDistal).toEqual([0, 0, -0.2]);
    expect(plan.skippedLocked).toEqual(["head", "leftThumbDistal"]);
    expect(plan.skippedMissing).toEqual(["leftHand"]);
  });

  it("clamps each finite axis and rejects malformed, non-finite, unknown, and wrong-owner entries", () => {
    const clamp = vi.fn((_bone, _axis, radians: number) => Math.max(-0.5, Math.min(0.5, radians)));
    const plan = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {},
      currentFingerEdits: {},
      scannedBones: {
        head: [1, -1, 0.25],
        leftIndexProximal: [0, 0, -0.2],
        unknownBone: [0, 0, 0],
        chest: [Number.NaN, 0, 0],
      },
      scannedFingerEdits: {
        rightIndexProximal: [0, 0, 1],
        rightHand: [0, 0, 0],
      },
      isBoneAvailable: () => true,
      clampRotation: clamp,
    });

    expect(plan.bones.head?.rotation).toEqual([0.5, -0.5, 0.25]);
    expect(plan.fingerEdits.rightIndexProximal).toEqual([0, 0, 0.5]);
    expect(plan.skippedInvalid).toEqual([
      "leftIndexProximal",
      "unknownBone",
      "chest",
      "rightHand",
    ]);
    expect(clamp).toHaveBeenCalledTimes(6);
  });

  it("treats a throwing availability/clamp boundary as a skipped edit", () => {
    const missing = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {},
      currentFingerEdits: {},
      scannedBones: { head: [0.1, 0.2, 0.3] },
      isBoneAvailable: () => { throw new Error("runtime detached"); },
    });
    expect(missing.skippedMissing).toEqual(["head"]);

    const invalid = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {},
      currentFingerEdits: {},
      scannedBones: { head: [0.1, 0.2, 0.3] },
      isBoneAvailable: () => true,
      clampRotation: () => { throw new Error("bad profile"); },
    });
    expect(invalid.skippedInvalid).toEqual(["head"]);
  });
});
