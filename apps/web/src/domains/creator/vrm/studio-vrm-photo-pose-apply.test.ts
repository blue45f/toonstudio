import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { studioVrmControlQuaternion } from "./studio-vrm-pose-bake";
import { POSE_LM, solvePoseToVrmBones, type PoseLandmark } from "./studio-vrm-pose-solver";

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

  it("사진 속 팔이 향한 쪽으로 위팔과 아래팔을 놓는다", () => {
    // MediaPipe 월드 좌표(y 아래, z는 카메라 쪽이 음수). 팔꿈치를 앞으로 들고 손을 몸 가운데로 모은 왼팔.
    const points: Readonly<Record<number, readonly [number, number, number]>> = {
      [POSE_LM.leftShoulder]: [0.18, -0.45, 0], [POSE_LM.rightShoulder]: [-0.18, -0.45, 0],
      [POSE_LM.leftHip]: [0.1, 0, 0], [POSE_LM.rightHip]: [-0.1, 0, 0],
      [POSE_LM.leftElbow]: [0.26, -0.2, -0.12], [POSE_LM.leftWrist]: [0.02, -0.24, -0.28],
    };
    const landmarks: PoseLandmark[] = Array.from({ length: 33 }, (_, index) => {
      const [x, y, z] = points[index] ?? [0, 0, 0];
      return { x, y, z, visibility: points[index] ? 1 : 0 };
    });
    const scannedBones = solvePoseToVrmBones(landmarks, { mirror: false, zDamp: 1, minVisibility: 0.5 });
    const { bones } = createStudioVrmPhotoPoseApplyPlan({
      currentBones: {}, currentFingerEdits: {}, scannedBones, isBoneAvailable: () => true,
    });
    const seen = (from: number, to: number) => new THREE.Vector3(
      points[to]![0] - points[from]![0], points[from]![1] - points[to]![1], points[from]![2] - points[to]![2],
    ).normalize();
    const upper = studioVrmControlQuaternion("leftUpperArm", bones.leftUpperArm!.rotation!);
    const lower = upper.clone().multiply(studioVrmControlQuaternion("leftLowerArm", bones.leftLowerArm!.rotation!));
    const along = (rotation: THREE.Quaternion) => new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
    expect(THREE.MathUtils.radToDeg(along(upper).angleTo(seen(POSE_LM.leftShoulder, POSE_LM.leftElbow)))).toBeLessThan(0.1);
    expect(THREE.MathUtils.radToDeg(along(lower).angleTo(seen(POSE_LM.leftElbow, POSE_LM.leftWrist)))).toBeLessThan(0.1);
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
