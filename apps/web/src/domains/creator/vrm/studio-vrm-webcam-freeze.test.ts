import { Euler, Quaternion } from "three";
import { describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { createStudioVrmActorFrameCache, stepStudioVrmActorFrame } from "./studio-vrm-actor-frame-step";
import { HEAD_BONE_SMOOTHER, VrmBoneSmoother } from "./studio-vrm-bone-smoother";
import { studioVrmControlQuaternion } from "./studio-vrm-pose-bake";
import { applyPoserVisualState, serializeFullVrmState } from "./studio-vrm-poser-utils";
import { queueStudioVrmWebcamFrame, type VrmTrackingData } from "./studio-vrm-webcam-frame";
import { planStudioVrmWebcamFreeze } from "./studio-vrm-webcam-freeze";
import { createStudioVrmWebcamHandPreview } from "./studio-vrm-webcam-hand-preview";
import { readVrmWebcamRest } from "./StudioVrmViewportUtils";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

const before = serializeFullVrmState({
  bones: { leftUpperArm: { rotation: [-0.2, 0.1, 0.3] }, head: { rotation: [0, 0.1, 0] } },
  fingerOverrides: { rightIndexProximal: [0, 0, 0.1] }, expressionWeights: { happy: 0.2 }, yOffset: 0.3,
});
const rotation = (vrm: VRM, name: VRMHumanBoneName) => {
  const node = vrm.humanoid.getNormalizedBoneNode(name);
  if (!node) throw new Error("합성 캐릭터에 관절이 없어요. " + name);
  return node.quaternion.clone();
};

const trackingTools = () => ({
  cache: createStudioVrmActorFrameCache(), boneSmoother: new VrmBoneSmoother(), headSmoother: new VrmBoneSmoother(HEAD_BONE_SMOOTHER),
});

/** 카메라 없이 같은 합성 뼈대에 관측과 그리기를 따로 진행한다. */
function actor(version: "0" | "1", tools = trackingTools()) {
  const vrm = createAuthoringPoseVrm(version);
  applyPoserVisualState(vrm, { bones: before.bones, fingerEdits: before.fingerOverrides });
  const options = {
    vrm, ...tools, webcamRest: readVrmWebcamRest(vrm), webcamActive: true,
    elapsedTime: 0, deltaSeconds: 1 / 60, idleAnimation: false, customBones: before.bones, expressionWeights: {},
    facesBack: vrmBonesFaceBack(vrm),
    previewHands: createStudioVrmWebcamHandPreview(vrm),
  };
  const draw = (trackingData: VrmTrackingData) => stepStudioVrmActorFrame({ ...options, trackingData });
  const floor = vi.fn(() => -0.4);
  const freeze = (frame: VrmTrackingData, locked: string[] = []) => planStudioVrmWebcamFreeze(before, frame, locked,
    name => Boolean(vrm.humanoid.getNormalizedBoneNode(name)), options.facesBack, floor, vrm.scene.uuid);
  return { vrm, draw, freeze, floor };
}

function observation(): VrmTrackingData {
  return {
    faceDetected: true, bodyDetected: true, expressions: { happy: 0.8 },
    bones: {
      hips: [0.4, 0.2, 0.1], spine: [0.2, 0.3, 0.4], head: [0.6, -0.4, 0.2],
      leftUpperArm: [-0.9, -0.4, 0.8], rightUpperArm: [0.4, 0.2, -0.5],
      leftHand: [0.3, 0.4, 0.1], rightHand: [-0.2, -0.4, 0.1], leftUpperLeg: [-0.8, 0.1, 0.2],
    },
    fingers: { leftIndexProximal: [0.1, 0.1, -0.8], rightIndexProximal: [0.1, 0.1, 0.7] },
  };
}

describe.each(["0", "1"] as const)("합성 VRM %s의 웹캠 자세 고정", version => {
  it("몸과 머리, 양쪽 손목과 손가락을 여러 번 그린 뒤 마지막으로 본 회전 그대로 다시 입힌다", () => {
    const { vrm, draw, freeze, floor } = actor(version);
    const still: VrmTrackingData = {
      faceDetected: true, bodyDetected: true, expressions: {},
      bones: { hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], leftUpperArm: [0, 0, 0], rightUpperArm: [0, 0, 0],
        leftHand: [0, 0, 0], rightHand: [0, 0, 0], leftUpperLeg: [0, 0, 0] },
      fingers: { leftIndexProximal: [0, 0, -0.1], rightIndexProximal: [0, 0, 0.1] },
    };
    draw(still);
    const frame = queueStudioVrmWebcamFrame(still, observation());
    frame.standing = true;
    draw(frame);
    const first = rotation(vrm, "head");
    draw(frame);
    expect(first.angleTo(rotation(vrm, "head"))).toBeGreaterThan(0.001);
    expect(frame.bones).toEqual(observation().bones);
    const sign = version === "0" ? -1 : 1;
    for (const name of ["head", "leftUpperArm", "rightHand", "leftUpperLeg"] as const) {
      const [x, y, z] = frame.bones[name];
      const raw = new Quaternion().setFromEuler(new Euler(sign * x, y, sign * z));
      expect(raw.angleTo(rotation(vrm, name)), name).toBeGreaterThan(0.001);
    }
    const after = freeze(frame);
    if (!after) throw new Error("고정한 자세가 없어요.");
    expect(floor).toHaveBeenCalledWith(after.bones, after.fingerOverrides);
    expect(after.yOffset).toBe(-0.4);
    expect(after.expressionWeights).toEqual({ happy: 0.8 });
    expect(after.fingerOverrides).not.toEqual(frame.fingers);
    const replay = createAuthoringPoseVrm(version);
    applyPoserVisualState(replay, { bones: after.bones, fingerEdits: after.fingerOverrides });
    for (const name of ["hips", "spine", "head", "leftUpperArm", "rightUpperArm", "leftHand", "rightHand",
      "leftUpperLeg", "leftIndexProximal", "rightIndexProximal"] as const) {
      expect(rotation(replay, name).angleTo(rotation(vrm, name)), name).toBeLessThan(1e-5);
    }
    expect(freeze(frame)).toEqual(after);
  });

  it("고정할 때 화면에 이미 반영한 정면 축을 두 번 반전하지 않고 미리보기 없는 입력은 한 번만 반전한다", () => {
    const { draw, freeze } = actor(version);
    const frame = observation();
    const raw = freeze(frame);
    draw(frame);
    const drawn = freeze(frame);
    const sign = version === "0" ? -1 : 1;
    const expected = new Quaternion().setFromEuler(new Euler(-0.9 * sign, -0.4, 0.8 * sign));
    for (const result of [raw, drawn]) {
      const angles = result?.bones.leftUpperArm?.rotation;
      if (!angles) throw new Error("고정한 왼팔이 없어요.");
      expect(studioVrmControlQuaternion("leftUpperArm", angles).angleTo(expected)).toBeLessThan(1e-5);
    }
  });
});

describe("관측과 표시의 경계", () => {
  it("웹캠을 켠 채 정면 축이 다른 모델로 바꾸면 이전 몸·머리·손의 보간을 이어받지 않는다", () => {
    const tools = trackingTools();
    const first = actor("1", tools);
    const oldFrame = observation();
    oldFrame.fingers = { leftIndexProximal: [0, 0, -0.1] };
    first.draw(oldFrame);
    const second = actor("0", tools);
    const next = queueStudioVrmWebcamFrame(oldFrame, observation());
    expect(second.freeze(next)).toBeNull();
    second.draw(next);
    const fresh = actor("0");
    fresh.draw(observation());
    for (const name of ["hips", "leftUpperArm", "head", "leftIndexProximal"] as const) {
      expect(rotation(second.vrm, name).angleTo(rotation(fresh.vrm, name)), name).toBeLessThan(1e-5);
    }
  });

  it("보인 관절이 없으면 미검출 감쇠나 원시 관측, 직전 손을 저장하지 않는다", () => {
    const { draw, freeze, floor } = actor("0");
    const frame = observation();
    draw(frame);
    frame.faceDetected = false;
    frame.bones = { neck: [0.3, 0.2, 0.1] };
    frame.fingers = undefined;
    frame.standing = true;
    draw(frame);
    expect(frame.displayedBones).toEqual({});
    expect(frame.displayedFingers).toBeUndefined();
    expect(freeze(frame)).toBeNull();
    expect(floor).not.toHaveBeenCalled();
    frame.bones = { leftUpperLeg: [0.4, 0.1, 0.3] };
    expect(freeze(frame)).toBeNull();
    draw(frame);
    expect(freeze(frame, ["leftUpperLeg"])).toBeNull();
    expect(floor).not.toHaveBeenCalled();
  });

  it("새 관측이 여러 장 먼저 도착해도 마지막으로 그린 자세 중 여전히 보이고 잠기지 않은 것만 고정한다", () => {
    const { draw, freeze, floor } = actor("0");
    const initial = queueStudioVrmWebcamFrame(null, observation());
    expect(freeze(initial)).toBeNull();
    draw(initial);
    const shown = freeze(initial);
    const skipped = queueStudioVrmWebcamFrame(initial, observation());
    const next = queueStudioVrmWebcamFrame(skipped, {
      faceDetected: true, bodyDetected: true, expressions: { happy: 0.1 }, standing: true,
      bones: { head: [0.1, 0.2, 0.4], leftUpperArm: [0.2, 0.1, 0], leftUpperLeg: [0, 0, 0] },
      fingers: { leftIndexProximal: [0, 0, -0.1] },
    });
    expect(next.awaitingDisplay).toBe(skipped.awaitingDisplay);
    expect(next.awaitingDisplay).not.toHaveProperty("bones");
    const after = freeze(next, ["leftUpperArm", "leftUpperLeg"]);
    expect(after?.bones.head).toEqual(shown?.bones.head);
    expect(after?.bones.leftUpperArm).toEqual(before.bones.leftUpperArm);
    expect(after?.bones.spine).toBeUndefined();
    expect(after?.fingerOverrides).toEqual({
      ...before.fingerOverrides, leftIndexProximal: shown?.fingerOverrides?.leftIndexProximal,
    });
    expect(after?.expressionWeights).toEqual({ happy: 0.8 });
    expect(floor).not.toHaveBeenCalled();
    expect(actor("0").freeze(next)).toBeNull();
    draw(next);
    expect(next.awaitingDisplay).toBeUndefined();
    expect(freeze(next)?.bones.head).not.toEqual(shown?.bones.head);
    expect(freeze(next)?.expressionWeights).toEqual({ happy: 0.1 });
  });

  it("손만 남으면 몸·표정·높이는 유지하고 모든 관측이 끊기면 이전 표시가 있어도 고정하지 않는다", () => {
    const { draw, freeze } = actor("1");
    const initial = observation();
    draw(initial);
    const hands = queueStudioVrmWebcamFrame(initial, {
      bones: { head: [0, 0, 0] }, expressions: { happy: 0 }, fingers: initial.fingers,
    });
    const after = freeze(hands);
    expect(after).toMatchObject({ bones: before.bones, yOffset: before.yOffset,
      expressionWeights: before.expressionWeights, fingerOverrides: initial.displayedFingers });
    expect(freeze(queueStudioVrmWebcamFrame(hands, { bones: {}, expressions: {} }))).toBeNull();
  });
});
