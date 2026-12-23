import { describe, expect, it } from "vitest";

import {
  STUDIO_VRM_FALLBACK_JOINT_LIMIT,
  STUDIO_VRM_JOINT_LIMITS,
  canonicalizeStudioVrmJointAngle,
  canonicalizeStudioVrmJointRotation,
  clampStudioVrmJointRotation,
  dampStudioVrmJointFold,
  dampStudioVrmJointRotation,
  getStudioVrmJointLimit,
  getStudioVrmJointSoftLimitDamping,
} from "./studio-vrm-joint-limits";
import { dampStudioVrmJointRotationForProfile } from "./studio-vrm-rig-profile";

import type { StudioVrmJointAxis, StudioVrmJointAxisLimit } from "./studio-vrm-joint-limits";

const AXES = ["x", "y", "z"] as const satisfies readonly StudioVrmJointAxis[];
const DEG = Math.PI / 180;

function expectMirroredAxis(
  left: StudioVrmJointAxisLimit,
  right: StudioVrmJointAxisLimit,
) {
  expect(right.hardMin).toBeCloseTo(-left.hardMax, 12);
  expect(right.softMin).toBeCloseTo(-left.softMax, 12);
  expect(right.softMax).toBeCloseTo(-left.softMin, 12);
  expect(right.hardMax).toBeCloseTo(-left.hardMin, 12);
}

describe("VRM joint limits", () => {
  it("defines finite ordered radian limits with a neutral rest angle", () => {
    for (const [boneName, limit] of Object.entries(STUDIO_VRM_JOINT_LIMITS)) {
      for (const axisName of AXES) {
        const value = limit[axisName];
        expect(
          [value.hardMin, value.softMin, value.softMax, value.hardMax].every(Number.isFinite),
          `${boneName}.${axisName} should be finite`,
        ).toBe(true);
        expect(value.hardMin, `${boneName}.${axisName} hardMin`).toBeLessThanOrEqual(value.softMin);
        expect(value.softMin, `${boneName}.${axisName} softMin`).toBeLessThanOrEqual(0);
        expect(value.softMax, `${boneName}.${axisName} softMax`).toBeGreaterThanOrEqual(0);
        expect(value.softMax, `${boneName}.${axisName} softMax`).toBeLessThanOrEqual(value.hardMax);
        expect(Math.abs(value.hardMin)).toBeLessThanOrEqual(Math.PI);
        expect(Math.abs(value.hardMax)).toBeLessThanOrEqual(Math.PI);
      }
    }

    expect(getStudioVrmJointLimit("head").y.hardMax).toBeCloseTo(70 * Math.PI / 180, 12);
    expect(getStudioVrmJointLimit("leftLowerArm").z.hardMin).toBeCloseTo(-155 * Math.PI / 180, 12);
  });

  it("derives every right-side joint by the poser X/-Y/-Z mirror contract", () => {
    for (const [leftName, left] of Object.entries(STUDIO_VRM_JOINT_LIMITS)) {
      if (!leftName.startsWith("left")) continue;
      const rightName = `right${leftName.slice("left".length)}`;
      const right = getStudioVrmJointLimit(rightName);
      expect(right.x, `${leftName} x`).toEqual(left.x);
      expectMirroredAxis(left.y, right.y);
      expectMirroredAxis(left.z, right.z);
    }

    // The elbow flexion axis is intentionally asymmetric, making this more than a symmetric-data test.
    expect(getStudioVrmJointLimit("leftLowerArm").z.hardMin).toBeLessThan(-2);
    expect(getStudioVrmJointLimit("rightLowerArm").z.hardMax).toBeGreaterThan(2);
  });

  it("canonicalizes angles and malformed tuples without leaking NaN, infinity, or negative zero", () => {
    expect(canonicalizeStudioVrmJointAngle(Math.PI * 3)).toBeCloseTo(-Math.PI, 12);
    expect(canonicalizeStudioVrmJointAngle(-Math.PI * 4)).toBe(0);
    expect(canonicalizeStudioVrmJointAngle(Number.NaN)).toBe(0);
    expect(canonicalizeStudioVrmJointAngle(Number.POSITIVE_INFINITY)).toBe(0);
    expect(canonicalizeStudioVrmJointAngle("1")).toBe(0);
    expect(Object.is(canonicalizeStudioVrmJointAngle(-0), -0)).toBe(false);

    expect(canonicalizeStudioVrmJointRotation(null)).toEqual([0, 0, 0]);
    expect(canonicalizeStudioVrmJointRotation([0.25, Number.NaN, "0.5"])).toEqual([0.25, 0, 0]);
    expect(canonicalizeStudioVrmJointRotation([0.25])).toEqual([0.25, 0, 0]);
  });

  it("hard-clamps every axis at the exact joint boundary and does not mutate caller input", () => {
    const input = [2, -2, 2];
    const snapshot = [...input];
    const result = clampStudioVrmJointRotation("head", input);
    const limit = getStudioVrmJointLimit("head");

    expect(result[0]).toBeCloseTo(limit.x.hardMax, 12);
    expect(result[1]).toBeCloseTo(limit.y.hardMin, 12);
    expect(result[2]).toBeCloseTo(limit.z.hardMax, 12);
    expect(input).toEqual(snapshot);

    expect(clampStudioVrmJointRotation("head", [
      limit.x.hardMin,
      limit.y.hardMax,
      limit.z.hardMin,
    ])).toEqual([
      limit.x.hardMin,
      limit.y.hardMax,
      limit.z.hardMin,
    ]);
  });

  it("골반은 몸이 향하는 방향이라 눕거나 뒤로 돌아서도 자르지 않는다", () => {
    const degrees = (...values: number[]) => values.map((value) => value * Math.PI / 180);
    // 뒷모습은 저장된 회전을 읽는 길에 따라 두 가지로 적힌다. 어느 쪽도 바뀌면 안 된다.
    for (const facing of [degrees(-85, 0, 0), degrees(0, 176, 0), degrees(-180, 4, -180), degrees(0, 0, 90)]) {
      expect(clampStudioVrmJointRotation("hips", facing)).toEqual(facing);
    }
  });

  it("uses a safe generic range for unknown or malicious bone names", () => {
    expect(getStudioVrmJointLimit("tail")).toBe(STUDIO_VRM_FALLBACK_JOINT_LIMIT);
    expect(getStudioVrmJointLimit("__proto__")).toBe(STUDIO_VRM_FALLBACK_JOINT_LIMIT);
    expect(getStudioVrmJointLimit(null)).toBe(STUDIO_VRM_FALLBACK_JOINT_LIMIT);

    const result = clampStudioVrmJointRotation("futureExtensionBone", [2.8, -2.8, Number.NaN]);
    expect(result).toEqual([2.8, -2.8, 0]);
    expect(result.every(Number.isFinite)).toBe(true);
  });

  it("keeps rotations inside the soft range unchanged and reports unit damping", () => {
    const rotation = [0.1, -0.2, 0.15] as const;
    expect(getStudioVrmJointSoftLimitDamping("head", rotation)).toEqual([1, 1, 1]);
    expect(dampStudioVrmJointRotation("head", rotation)).toEqual(rotation);
  });

  it("progressively resists the soft-to-hard zone while remaining inside hard limits", () => {
    const limit = getStudioVrmJointLimit("leftLowerArm").z;
    const requested = limit.softMin + (limit.hardMin - limit.softMin) * 0.8;
    const lightlyDamped = dampStudioVrmJointRotation("leftLowerArm", [0, 0, requested], 0.25)[2];
    const stronglyDamped = dampStudioVrmJointRotation("leftLowerArm", [0, 0, requested], 1)[2];
    const factor = getStudioVrmJointSoftLimitDamping("leftLowerArm", [0, 0, requested], 1)[2];

    expect(factor).toBeGreaterThan(0);
    expect(factor).toBeLessThan(1);
    expect(lightlyDamped).toBeGreaterThan(requested);
    expect(lightlyDamped).toBeLessThan(limit.softMin);
    expect(stronglyDamped).toBeGreaterThan(lightlyDamped);
    expect(stronglyDamped).toBeLessThan(limit.softMin);

    expect(dampStudioVrmJointRotation("leftLowerArm", [0, 0, -Math.PI], 0)[2])
      .toBeCloseTo(limit.hardMin, 12);
    expect(dampStudioVrmJointRotation("leftLowerArm", [0, 0, -Math.PI], 1)[2])
      .toBeGreaterThan(limit.hardMin);
  });


  it("끌기 전에 이미 저항 구간에 들어가 있던 쪽만 끝 한계까지 막힘없이 움직인다", () => {
    const degrees = (value: number) => value * Math.PI / 180;
    // 허벅지는 -110°부터 저항하고 -140°에서 멈춘다. 반대쪽은 65°부터 저항한다.
    const thigh = (requested: number, from: number, dragging: boolean) => (
      dampStudioVrmJointRotation("leftUpperLeg", [degrees(requested), 0, 0], undefined, { from: [degrees(from), 0, 0], dragging })[0] / degrees(1)
    );
    expect(thigh(-135, -123, true)).toBeCloseTo(-135, 6);
    expect(thigh(-160, -123, true)).toBeCloseTo(-140, 6);
    expect(thigh(80, -123, true)).toBeCloseTo(thigh(80, -123, false), 6);
    expect(thigh(-135, -100, true)).toBeCloseTo(thigh(-135, -100, false), 6);
    expect(thigh(-135, -100, true)).toBeGreaterThan(-125);
    // 같은 목표를 되풀이해 푸는 고정점은 제자리에 머문다.
    expect(thigh(-135, -123, false)).toBeCloseTo(-123, 6);
    // 움직이는 범위가 좁은 체형도 같다.
    const senior = dampStudioVrmJointRotationForProfile("leftUpperLeg", [degrees(-135), 0, 0], "senior", { from: [degrees(-123), 0, 0], dragging: true });
    expect(senior![0]).toBeCloseTo(degrees(-135), 6);

    const knee = (requested: number, from: number, dragging: boolean) => (
      dampStudioVrmJointFold("foot", degrees(requested), degrees(from), undefined, 1, dragging) / degrees(1)
    );
    expect([knee(150, 135, true), knee(170, 135, true), knee(150, 135, false)].map(Math.round)).toEqual([150, 155, 141]);
    expect(knee(150, 100, true)).toBeCloseTo(knee(150, 100, false), 6);
  });

  it("produces mirrored soft damping and finite safe outputs for malformed parameters", () => {
    const leftInput = [0.4, 0.2, -2.5] as const;
    const rightInput = [leftInput[0], -leftInput[1], -leftInput[2]] as const;
    const left = dampStudioVrmJointRotation("leftLowerArm", leftInput, 0.7);
    const right = dampStudioVrmJointRotation("rightLowerArm", rightInput, 0.7);

    expect(right[0]).toBeCloseTo(left[0], 12);
    expect(right[1]).toBeCloseTo(-left[1], 12);
    expect(right[2]).toBeCloseTo(-left[2], 12);

    const malformed = dampStudioVrmJointRotation({}, [Number.NaN, Number.POSITIVE_INFINITY], Number.NaN);
    expect(malformed).toEqual([0, 0, 0]);
    expect(getStudioVrmJointSoftLimitDamping("head", [Number.NaN, null, undefined], "strong")
      .every((value) => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
  });

  it("관절이 -Z를 앞으로 보는 캐릭터에서는 X·Z 한계를 뒤집고 손가락은 그대로 둔다", () => {
    const facing = { modelFacesBack: true };
    // 무릎은 1.0에서 +X, 0.x에서 -X로 접힌다.
    expect(clampStudioVrmJointRotation("leftLowerLeg", [120 * DEG, 0, 0])[0]).toBeCloseTo(120 * DEG, 12);
    expect(clampStudioVrmJointRotation("leftLowerLeg", [120 * DEG, 0, 0], facing)[0]).toBeCloseTo(10 * DEG, 12);
    expect(clampStudioVrmJointRotation("leftLowerLeg", [-120 * DEG, 0, 0], facing)[0]).toBeCloseTo(-120 * DEG, 12);
    for (const [boneName, limit] of Object.entries(STUDIO_VRM_JOINT_LIMITS)) {
      const turned = getStudioVrmJointLimit(boneName, facing);
      if (/Thumb|Index|Middle|Ring|Little/u.test(boneName)) {
        expect(turned, boneName).toBe(limit);
        continue;
      }
      expectMirroredAxis(limit.x, turned.x);
      expect(turned.y, boneName).toEqual(limit.y);
      expectMirroredAxis(limit.z, turned.z);
    }
  });

  it("이미 한계를 넘어 있던 관절은 그 각도까지는 끌어당기지 않고, 더 넘어가지도 않는다", () => {
    const from = [0, 85 * DEG, 0] as const; // 머리 Y의 한계는 70°다.
    const turnedTo = (degrees: number) => clampStudioVrmJointRotation("head", [0, degrees * DEG, 0], { from })[1] / DEG;
    expect(turnedTo(85)).toBeCloseTo(85, 9);
    expect(turnedTo(100)).toBeCloseTo(85, 9);
    expect(turnedTo(78)).toBeCloseTo(78, 9);
    expect(turnedTo(40)).toBeCloseTo(40, 9);
    expect(turnedTo(-90)).toBeCloseTo(-70, 9);
    expect(clampStudioVrmJointRotation("head", [0, 85 * DEG, 0])[1]).toBeCloseTo(70 * DEG, 12);
    expect(dampStudioVrmJointRotation("head", [0, 85 * DEG, 0], 1, { from })[1]).toBeCloseTo(85 * DEG, 12);
  });

  it("한 바퀴를 넘겨 적힌 각도는 고치기 전 각도에서 이어진 값으로 읽는다", () => {
    // 왼 위팔 Z의 한계는 -175°다. -170°에서 15° 더 내린 -185°는 +175°로도 적힌다.
    const from = [0, 0, -170 * DEG] as const;
    const wrapped = [0, 0, 175 * DEG] as const;
    expect(clampStudioVrmJointRotation("leftUpperArm", wrapped, { from })[2]).toBeCloseTo(-175 * DEG, 12);
    expect(clampStudioVrmJointRotation("leftUpperArm", wrapped)[2]).toBeCloseTo(110 * DEG, 12);
  });

  it("손·발 목표를 따라 푼 각도는 덜 잘리는 쪽 한계에서 멈춘다", () => {
    // 왼 허벅지 X의 한계는 -140°(앞으로 들기)와 85°(뒤로 뻗기)다. 앞으로 190° 든 각도는 +170°로도 적힌다.
    const [from, kicked] = [[-2 * DEG, 0, 0], [170 * DEG, 0, 0]] as const;
    expect(dampStudioVrmJointRotation("leftUpperLeg", kicked, 0, { from })[0]).toBeCloseTo(-140 * DEG, 12);
    expect(dampStudioVrmJointRotation("leftUpperLeg", [150 * DEG, 0, 0], 0, { from })[0]).toBeCloseTo(85 * DEG, 12);
    expect(dampStudioVrmJointRotationForProfile("leftUpperLeg", kicked, "senior", { from })![0]).toBeLessThan(-90 * DEG);
    // 관절을 직접 돌릴 때는 고치기 전 각도에서 이어서 돈 쪽이다.
    expect(clampStudioVrmJointRotation("leftUpperLeg", kicked, { from: [10 * DEG, 0, 0] })[0]).toBeCloseTo(85 * DEG, 12);
  });

  it("팔꿈치·무릎은 접는 각도로 제한하고, 이미 더 접혀 있었으면 거기까지 둔다", () => {
    expect(dampStudioVrmJointFold("hand", 120 * DEG, 0)).toBeCloseTo(120 * DEG, 12);
    const deep = dampStudioVrmJointFold("hand", 170 * DEG, 0) / DEG;
    expect(deep).toBeGreaterThan(135);
    expect(deep).toBeLessThan(155);
    expect(dampStudioVrmJointFold("hand", 170 * DEG, 0, 0)).toBeCloseTo(155 * DEG, 12);
    expect(dampStudioVrmJointFold("foot", 170 * DEG, 160 * DEG)).toBeCloseTo(160 * DEG, 12);
    // 접는 범위가 좁은 체형은 일찍부터 뻑뻑해진다.
    expect(dampStudioVrmJointFold("foot", 120 * DEG, 0, 0.6, 0.56)).toBeLessThan(110 * DEG);
  });
});
