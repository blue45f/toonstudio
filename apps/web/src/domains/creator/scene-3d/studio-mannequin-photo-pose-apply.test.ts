import { describe, expect, it } from "vitest";

import { computeStudioMannequinJointFrames } from "./studio-mannequin-forward-kinematics";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import {
  createStudioMannequinPhotoPoseApplyPlan, hasSufficientStudioMannequinPhotoJoints, standStudioMannequinPhotoPose,
} from "./studio-mannequin-photo-pose-apply";
import { measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";

import type { PoseLandmark } from "./studio-mannequin-webcam-tracking";
import type { HandLandmark } from "../vrm/studio-vrm-hand-solver";
import type { StudioMannequinHandSide } from "./studio-mannequin-hand-tracking";
import type { StudioMannequinPose } from "./studio-mannequin-poses";

/** 합성 열린 손바닥(손가락 아래·손바닥 정면의 휴식 자세). */
function openPalm(side: StudioMannequinHandSide): HandLandmark[] {
  const sign = side === "left" ? 1 : -1;
  const points: Array<[number, number, number]> = [
    [0, 0, 0],
    [sign * 0.06, 0.02, -0.01],
    [sign * 0.09, 0.05, -0.02],
    [sign * 0.11, 0.08, -0.02],
    [sign * 0.13, 0.11, -0.02],
    [sign * 0.045, 0.1, 0],
    [sign * 0.045, 0.16, 0],
    [sign * 0.045, 0.21, 0],
    [sign * 0.045, 0.25, 0],
    [0, 0.11, 0],
    [0, 0.18, 0],
    [0, 0.24, 0],
    [0, 0.29, 0],
    [sign * -0.015, 0.1, 0],
    [sign * -0.015, 0.16, 0],
    [sign * -0.015, 0.2, 0],
    [sign * -0.015, 0.24, 0],
    [sign * -0.045, 0.09, 0],
    [sign * -0.045, 0.14, 0],
    [sign * -0.045, 0.18, 0],
    [sign * -0.045, 0.21, 0],
  ];
  return points.map(([x, y, z]) => ({ x, y, z }));
}

/** 손바닥이 화면 오른쪽을 향하도록 돌린 합성 손. */
function palmFacingRight(side: StudioMannequinHandSide): HandLandmark[] {
  return openPalm(side).map(({ x, y, z }) => ({ x: -z, y, z: x }));
}

/** 이 자세로 선 인형의 손바닥이 화면에서 바라보는 쪽. x는 오른쪽, z는 카메라 쪽이다. */
function palmOf(pose: StudioMannequinPose, side: StudioMannequinHandSide): number[] {
  const spec = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
  const { rotation } = computeStudioMannequinJointFrames(spec, pose).get(`${side}Hand`)!;
  return [rotation[2], rotation[5], rotation[8]];
}

function mediaPipeBody(): PoseLandmark[] {
  const landmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));
  Object.assign(landmarks[11]!, { x: 0.4, y: 0.25 });
  Object.assign(landmarks[12]!, { x: 0.6, y: 0.25 });
  Object.assign(landmarks[13]!, { x: 0.3, y: 0.45 });
  Object.assign(landmarks[14]!, { x: 0.7, y: 0.45 });
  Object.assign(landmarks[15]!, { x: 0.2, y: 0.65 });
  Object.assign(landmarks[16]!, { x: 0.8, y: 0.65 });
  Object.assign(landmarks[23]!, { x: 0.44, y: 0.55 });
  Object.assign(landmarks[24]!, { x: 0.56, y: 0.55 });
  Object.assign(landmarks[25]!, { x: 0.43, y: 0.75 });
  Object.assign(landmarks[26]!, { x: 0.57, y: 0.75 });
  Object.assign(landmarks[27]!, { x: 0.42, y: 0.95 });
  Object.assign(landmarks[28]!, { x: 0.58, y: 0.95 });
  Object.assign(landmarks[29]!, { x: 0.42, y: 0.98, z: 0.08 });
  Object.assign(landmarks[30]!, { x: 0.58, y: 0.98, z: 0.08 });
  return landmarks;
}

describe("createStudioMannequinPhotoPoseApplyPlan", () => {
  it("creates pose snapshot from joint eulers", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      joints: {
        leftUpperArm: [0.1, 0, 0.4],
        rightUpperArm: [0.1, 0, -0.4],
      },
    });

    expect(plan.appliedJoints).toEqual(["leftUpperArm", "rightUpperArm"]);
    expect(plan.skippedJoints).toEqual([]);
    expect(plan.pose.joints.leftUpperArm).toBeDefined();
    expect(plan.pose.joints.rightUpperArm).toBeDefined();
  });

  it("calculates arm pose from 2D landmarks", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      landmarks: {
        leftShoulder: { x: 0.4, y: 0.3 },
        leftElbow: { x: 0.6, y: 0.5 },
        leftWrist: { x: 0.7, y: 0.8 },
      },
    });

    expect(plan.appliedJoints).toContain("leftUpperArm");
    expect(plan.appliedJoints).toContain("leftLowerArm");
    expect(plan.pose.joints.leftUpperArm).toBeDefined();
  });

  it("routes validated MediaPipe world landmarks through the existing mannequin solver and preserves undetected edits", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose: {
        joints: { head: [0.1, 0.2, 0.3] },
        pelvisOffset: [0.2, 0, 0],
      },
      mediaPipeLandmarks: mediaPipeBody(),
      mirrorMode: false,
      minimumVisibility: 0.35,
    });

    expect(plan.appliedJoints.length).toBeGreaterThanOrEqual(6);
    expect(plan.pose.joints.leftUpperArm).toBeDefined();
    expect(plan.pose.joints.rightUpperLeg).toBeDefined();
    expect(plan.pose.joints.head?.[0]).toBeCloseTo(0.1);
    expect(plan.pose.joints.head?.[1]).toBeCloseTo(0.2);
    expect(plan.pose.joints.head?.[2]).toBeCloseTo(0.3);
    expect(plan.pose.pelvisOffset).toEqual([0.2, 0, 0]);
  });

  it("keeps the current legs when the scanner scope is upper body", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose: {
        joints: { leftUpperLeg: [0.3, 0, 0], rightUpperLeg: [-0.2, 0, 0] },
        pelvisOffset: [0, 0, 0],
      },
      mediaPipeLandmarks: mediaPipeBody(),
      mirrorMode: false,
      minimumVisibility: 0.35,
      jointScope: "upper",
    });

    expect(plan.appliedJoints).toContain("leftUpperArm");
    expect(plan.appliedJoints).not.toContain("leftUpperLeg");
    expect(plan.appliedJoints).not.toContain("rightUpperLeg");
    expect(plan.skippedJoints).toContain("leftUpperLeg");
    expect(plan.pose.joints.leftUpperLeg?.[0]).toBeCloseTo(0.3);
    expect(plan.pose.joints.rightUpperLeg?.[0]).toBeCloseTo(-0.2);
  });

  it("applies only arm joints when the scanner scope is arms", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose: {
        joints: { spine: [0.1, 0, 0], leftUpperLeg: [0.3, 0, 0] },
        pelvisOffset: [0, 0, 0],
      },
      mediaPipeLandmarks: mediaPipeBody(),
      mirrorMode: false,
      minimumVisibility: 0.35,
      jointScope: "arms",
    });

    expect(plan.appliedJoints.length).toBeGreaterThan(0);
    for (const jointId of plan.appliedJoints) {
      expect(jointId).toMatch(/Shoulder|UpperArm|LowerArm|Hand/);
    }
    expect(plan.pose.joints.spine?.[0]).toBeCloseTo(0.1);
    expect(plan.pose.joints.leftUpperLeg?.[0]).toBeCloseTo(0.3);
  });

  it("팔만 선택하면 양쪽 상완과 하완을 모두 요구하고 손목으로 누락된 팔을 대체하지 않는다", () => {
    const complete = createStudioMannequinPhotoPoseApplyPlan({ mediaPipeLandmarks: mediaPipeBody(), jointScope: "arms" });
    expect(complete.appliedJoints).toHaveLength(4);
    expect(hasSufficientStudioMannequinPhotoJoints(complete.appliedJoints, "arms", 6)).toBe(true);
    expect(hasSufficientStudioMannequinPhotoJoints(complete.appliedJoints, "upper", 6)).toBe(false);
    expect(hasSufficientStudioMannequinPhotoJoints(complete.appliedJoints, undefined, 6)).toBe(false);

    const missingArm = mediaPipeBody().map((point, index) => index === 13 ? { ...point, visibility: 0 } : point);
    const partial = createStudioMannequinPhotoPoseApplyPlan({
      mediaPipeLandmarks: missingArm,
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: palmFacingRight("left") },
        { side: "right", handedness: "Right", worldLandmarks: palmFacingRight("right") },
      ],
      jointScope: "arms",
    });
    expect(partial.appliedJoints).toHaveLength(4);
    expect(hasSufficientStudioMannequinPhotoJoints(partial.appliedJoints, "arms", 6)).toBe(false);
  });

  it("앞 포즈에서 올린 어깨는 팔과 함께 쉬는 자세로 되돌리되, 읽은 관절로 세지 않는다", () => {
    const currentPose = {
      joints: { leftShoulder: [0, 0, 0.3] as const, rightShoulder: [0, 0, -0.3] as const },
      pelvisOffset: [0, 0, 0] as const,
    };
    const plan = createStudioMannequinPhotoPoseApplyPlan({ currentPose, mediaPipeLandmarks: mediaPipeBody() });
    expect(plan.pose.joints.leftShoulder?.map(Math.abs) ?? [0, 0, 0]).toEqual([0, 0, 0]);
    expect(plan.pose.joints.rightShoulder?.map(Math.abs) ?? [0, 0, 0]).toEqual([0, 0, 0]);
    expect(plan.appliedJoints).not.toContain("leftShoulder");
    expect(plan.appliedJoints).not.toContain("rightShoulder");

    // 보이지 않는 팔은 어깨까지 그대로 둔다.
    const hidden = mediaPipeBody().map((point, index) => index === 13 ? { ...point, visibility: 0 } : point);
    const oneArm = createStudioMannequinPhotoPoseApplyPlan({ currentPose, mediaPipeLandmarks: hidden });
    expect(oneArm.pose.joints.leftShoulder?.[2]).toBeCloseTo(0.3);
  });

  it("fails closed for malformed MediaPipe landmark packets without replacing the current pose", () => {
    const currentPose = {
      joints: { head: [0.1, 0, 0] as const },
      pelvisOffset: [0, 0, 0] as const,
    };
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose,
      mediaPipeLandmarks: mediaPipeBody().slice(0, 32),
    });

    expect(plan.appliedJoints).toEqual([]);
    expect(plan.skippedJoints).toContain("mediaPipeLandmarks");
    expect(plan.pose.joints.head?.[0]).toBeCloseTo(0.1);
    expect(plan.pose.pelvisOffset).toEqual(currentPose.pelvisOffset);
  });

  it("손만 읽으면 팔은 그대로 두고 아래팔과 손목을 돌려 손바닥을 사진과 같은 쪽으로 향한다", () => {
    const leftUpperArm = [0, 0, 1] as const;
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose: { joints: { pelvis: [0, 0.6, 0], leftUpperArm }, pelvisOffset: [0, 0, 0] },
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: palmFacingRight("left") },
        { side: "right", handedness: "Right", worldLandmarks: palmFacingRight("right") },
      ],
      mirrorMode: false,
    });

    // 아래팔은 손을 맞추려고 돌린 것이라 사진에서 읽은 관절로 세지 않는다.
    expect(plan.appliedJoints).toEqual(["leftHand", "rightHand"]);
    expect(plan.skippedJoints).toEqual([]);
    expect(plan.pose.joints.leftUpperArm).toEqual(leftUpperArm);
    expect(plan.pose.joints.leftLowerArm).toBeDefined();
    for (const side of ["left", "right"] as const) expect(palmOf(plan.pose, side)[0]).toBeGreaterThan(0.999);
  });

  it("몸과 손을 함께 읽으면 팔을 벌리고 있어도 손바닥이 사진과 같은 쪽을 본다", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      mediaPipeLandmarks: mediaPipeBody(),
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: palmFacingRight("left") },
        { side: "right", handedness: "Right", worldLandmarks: palmFacingRight("right") },
      ],
      mirrorMode: false,
      minimumVisibility: 0.35,
    });

    expect(plan.appliedJoints).toEqual(expect.arrayContaining(["leftUpperArm", "leftLowerArm", "leftHand", "rightHand"]));
    for (const side of ["left", "right"] as const) expect(palmOf(plan.pose, side)[0]).toBeGreaterThan(0.99);
  });

  it("fails closed when both detections map to the same wrist side", () => {
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: openPalm("left") },
        { side: "left", handedness: "Left", worldLandmarks: openPalm("left") },
      ],
      mirrorMode: false,
    });

    expect(plan.appliedJoints).not.toContain("leftHand");
    expect(plan.skippedJoints).toContain("leftHand");
  });

  it("skips malformed hand detections without touching the current pose", () => {
    const currentPose = {
      joints: { leftHand: [0.2, 0, 0] as const },
      pelvisOffset: [0, 0, 0] as const,
    };
    const plan = createStudioMannequinPhotoPoseApplyPlan({
      currentPose,
      handDetections: [
        { side: "left", handedness: "Left", worldLandmarks: openPalm("left").slice(0, 10) },
      ],
      mirrorMode: false,
    });

    expect(plan.appliedJoints).toEqual([]);
    expect(plan.skippedJoints).toContain("leftHand");
    expect(plan.pose.joints.leftHand?.[0]).toBeCloseTo(0.2);
  });
});

/** 뒷모습으로 의자에 앉듯 무릎을 굽힌 사람. 좌표의 기준이 골반이라 몸이 얼마나 내려왔는지는 사진에 없다. */
function crouchingBody(): PoseLandmark[] {
  const landmarks = mediaPipeBody();
  for (const [side, x] of [[0, 0.42], [1, 0.58]] as const) {
    Object.assign(landmarks[25 + side]!, { x, y: 0.55, z: 0.2 });
    Object.assign(landmarks[27 + side]!, { x, y: 0.75, z: 0.2 });
    Object.assign(landmarks[29 + side]!, { x, y: 0.78, z: 0.15 });
    Object.assign(landmarks[31 + side]!, { x, y: 0.78, z: 0.3 });
  }
  return landmarks;
}

describe("standStudioMannequinPhotoPose", () => {
  const params = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
  const current: StudioMannequinPose = { joints: {}, pelvisOffset: [0.2, 0.05, 0.1] };
  const planOf = (extra: Parameters<typeof createStudioMannequinPhotoPoseApplyPlan>[0] = {}) =>
    createStudioMannequinPhotoPoseApplyPlan({ currentPose: current, mediaPipeLandmarks: crouchingBody(), mirrorMode: false, minimumVisibility: 0.35, ...extra });
  const lowest = (pose: StudioMannequinPose, body = params) => measureStudioMannequinBodyFloor(buildStudioMannequinSpec(body), pose).lowestY;

  it.each([["기본 체형", params], ["머리가 큰 120cm 체형", { ...params, heightCm: 120, headCount: 3 }]])("%s: 무릎을 굽힌 사진도 발이 바닥에 닿게 놓는다", (_, body) => {
    const plan = planOf();
    expect(lowest(plan.pose, body)).toBeGreaterThan(0.1);
    const stood = standStudioMannequinPhotoPose(plan, { current, params: body });
    expect(lowest(stood, body)).toBeCloseTo(0, 6);
    expect(stood.joints).toEqual(plan.pose.joints);
    expect([stood.pelvisOffset[0], stood.pelvisOffset[2]]).toEqual([0.2, 0.1]);
  });

  it("다리가 안 보이거나 상체·팔만 적용하면 높이를 그대로 둔다", () => {
    const legless = crouchingBody().map((point, index) => index >= 25 ? { ...point, visibility: 0 } : point);
    for (const plan of [planOf({ mediaPipeLandmarks: legless }), planOf({ jointScope: "upper" }), planOf({ jointScope: "arms" })]) {
      expect(plan.appliedJoints).toContain("leftUpperArm");
      expect(standStudioMannequinPhotoPose(plan, { current, params })).toBe(plan.pose);
    }
  });

  it("두 다리를 잠갔으면 높이를 그대로 두고, 한쪽만 잠갔으면 잠긴 다리까지 넣어 가장 낮은 곳을 바닥에 놓는다", () => {
    const plan = planOf();
    const left = { leftUpperLeg: true, leftLowerLeg: true, leftFoot: true };
    const both = { ...left, rightUpperLeg: true, rightLowerLeg: true, rightFoot: true };
    expect(standStudioMannequinPhotoPose(plan, { current, params, locks: both }).pelvisOffset).toEqual(current.pelvisOffset);
    const oneLeg = standStudioMannequinPhotoPose(plan, { current, params, locks: left });
    expect(oneLeg.joints.leftUpperLeg).toBeUndefined();
    expect(oneLeg.joints.rightUpperLeg).toEqual(plan.pose.joints.rightUpperLeg);
    expect(lowest(oneLeg)).toBeCloseTo(0, 6);
  });
});
