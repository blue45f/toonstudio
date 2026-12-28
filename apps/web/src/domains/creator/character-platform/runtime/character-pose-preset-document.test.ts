import { VRM, VRMHumanoid } from "@pixiv/three-vrm";
import { Bone, Group, Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../../studio-pose-presets";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../../vrm/studio-vrm-poser-utils";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { createAuthoringPoseVrm } from "./__fixtures__/character-authoring-vrm";
import { validateCharacterPoseDocumentV3 } from "../pose-document/character-pose";
import { planCharacterPoseAuthoringInput } from "./character-pose-authoring-input";
import { characterPosePresetHands, resolveCharacterPosePresetDocument } from "./character-pose-preset-document";

function fixture() {
  const scene = new Group();
  const add = (parent: Group | Bone, x: number, y: number, z = 0) => {
    const node = new Bone(); node.position.set(x, y, z); parent.add(node); return { node };
  };
  const hips = add(scene, 0, 1);
  const spine = add(hips.node, 0, 0.3);
  const head = add(spine.node, 0, 0.4);
  const leftUpperArm = add(spine.node, 0.2, 0.2);
  const leftLowerArm = add(leftUpperArm.node, 0.35, 0);
  const leftHand = add(leftLowerArm.node, 0.3, 0);
  const rightUpperArm = add(spine.node, -0.2, 0.2);
  const rightLowerArm = add(rightUpperArm.node, -0.35, 0);
  const rightHand = add(rightLowerArm.node, -0.3, 0);
  const leftUpperLeg = add(hips.node, 0.1, 0);
  const leftLowerLeg = add(leftUpperLeg.node, 0, -0.45);
  const leftFoot = add(leftLowerLeg.node, 0, -0.45);
  const rightUpperLeg = add(hips.node, -0.1, 0);
  const rightLowerLeg = add(rightUpperLeg.node, 0, -0.45);
  const rightFoot = add(rightLowerLeg.node, 0, -0.45);
  scene.updateMatrixWorld(true);
  const humanoid = new VRMHumanoid({ hips, spine, head, leftUpperArm, leftLowerArm, leftHand,
    rightUpperArm, rightLowerArm, rightHand, leftUpperLeg, leftLowerLeg, leftFoot, rightUpperLeg, rightLowerLeg, rightFoot });
  scene.add(humanoid.normalizedHumanBonesRoot);
  return new VRM({ scene, humanoid, meta: { metaVersion: "1", name: "테스트 뼈대", authors: ["fixture"], licenseUrl: "https://example.test/license" } });
}

describe("VRM 포즈 preset의 문서 선계산", () => {
  it.each([0, 0.65])("root 회전 %s의 방향 프리셋을 기존 실행기와 같이 계산하고 원본을 쓰지 않는다", (yaw) => {
    const source = fixture();
    source.scene.rotation.y = yaw;
    source.scene.scale.setScalar(1.2);
    const previous = captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 2 });
    const arm = source.humanoid.getNormalizedBoneNode("rightUpperArm");
    if (!arm) throw new Error("팔 fixture 없음");
    arm.rotation.set(0.1, 0.2, -0.1);
    const before = captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 2 });
    const calculated = resolveCharacterPosePresetDocument(source, "xp_punch", previous);
    expect(captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 2 })).toEqual(before);
    expect(calculated.bones.rightUpperArm).not.toEqual([0, 0, 0, 1]);
    expect(calculated.source).toBe("preset");
    expect(calculated.generationId).toBe(3);

    const expected = fixture();
    expected.scene.rotation.y = yaw;
    expected.scene.scale.setScalar(1.2);
    const preset = findPoseById("xp_punch");
    if (!preset) throw new Error("포즈 fixture 없음");
    expect(applyPoseToVrm(expected, preset.bones, 0)).toBe(true);
    const expectedPose = captureCharacterPoseRuntimeV3({ source: expected, poseId: "xp_punch", generationId: 3 });
    for (const [name, rotation] of Object.entries(expectedPose.bones)) {
      const actual = calculated.bones[name];
      expect(actual).toBeDefined();
      if (actual) expect(new Quaternion(...actual).angleTo(new Quaternion(...rotation))).toBeLessThan(1e-6);
    }
    expect(calculated.root).toEqual(expectedPose.root);
  });

  it.each([false, true])("VRM 0.x 캐릭터도 VRM 1.0과 같은 자세로 계산한다(좌우 반전 %s)", (mirror) => {
    const [now, old] = [createAuthoringPoseVrm("1"), createAuthoringPoseVrm("0")];
    const [nowBefore, oldBefore] = [now, old].map((source) => captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 0 }));
    const different = [...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].flatMap(({ id }) => {
      const expected = resolveCharacterPosePresetDocument(now, id, nowBefore, mirror).bones;
      const actual = resolveCharacterPosePresetDocument(old, id, oldBefore, mirror).bones;
      // 두 뼈대는 앞뒤만 반대라, 같은 동작이면 회전축의 X·Z 부호만 다르다.
      return Object.entries(expected).flatMap(([bone, [x, y, z, w]]) =>
        new Quaternion(-x, y, -z, w).angleTo(new Quaternion(...actual[bone])) > 0.001 ? [`${id} ${bone}`] : []);
    });
    expect(different).toEqual([]);
  });

  it.each(["1", "0"] as const)("몸을 돌려 둔 VRM %s 캐릭터에서도 앞을 볼 때와 같은 관절로 계산한다", (version) => {
    const source = createAuthoringPoseVrm(version);
    const presets = [...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
    const resolveAll = () => {
      const previous = captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 0 });
      return presets.map(({ id }) => resolveCharacterPosePresetDocument(source, id, previous).bones);
    };
    const facingFront = resolveAll();
    source.scene.rotation.y += 1.9;
    const turnedAround = resolveAll();
    const different = presets.flatMap(({ id }, index) => {
      const turned = turnedAround[index]!;
      return Object.entries(facingFront[index]!).flatMap(([bone, rotation]) =>
        new Quaternion(...rotation).angleTo(new Quaternion(...turned[bone]!)) > 0.001 ? [`${id} ${bone}`] : []);
    });
    expect(different).toEqual([]);
  });

  it("새 포즈마다 양손을 바꾸고 직접 고친 쪽은 다음 포즈에서도 유지한다", () => {
    const source = createAuthoringPoseVrm();
    const before = captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 1 });
    const thumb = resolveCharacterPosePresetDocument(source, "xp_thumbs_up", before);
    expect(thumb.presetHands).toEqual(["left", "right"]);
    expect(Object.isFrozen(thumb.presetHands)).toBe(true);
    const both = resolveCharacterPosePresetDocument(source, "xp_double_v", thumb);
    expect(both.bones.rightIndexIntermediate).toBeDefined();
    expect(both.bones.rightIndexIntermediate).not.toEqual(thumb.bones.rightIndexIntermediate);
    const manual = planCharacterPoseAuthoringInput({
      source, previous: both, kind: "manual", bones: {}, fingers: { leftIndexDistal: [0, 0, 0.38] },
    });
    expect(manual.presetHands).toEqual(["right"]);
    const heart = resolveCharacterPosePresetDocument(source, "xp_finger_heart", manual);
    expect(heart.bones.leftIndexDistal).toEqual(manual.bones.leftIndexDistal);
    expect(heart.bones.leftMiddleIntermediate).toEqual(manual.bones.leftMiddleIntermediate);
    expect(heart.bones.rightIndexIntermediate).not.toEqual(manual.bones.rightIndexIntermediate);
    const reflected = resolveCharacterPosePresetDocument(source, "xp_thumbs_up", before, true);
    expect(reflected.bones.leftIndexIntermediate).not.toEqual(thumb.bones.leftIndexIntermediate);
    expect(reflected.bones.rightIndexIntermediate).not.toEqual(thumb.bones.rightIndexIntermediate);
    expect(captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 1 })).toEqual(before);
  });

  it("컷에서 불러온 손·직접 고른 손 카드·잠긴 손가락을 자동 포즈로 덮지 않는다", () => {
    const source = createAuthoringPoseVrm();
    const previous = captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 2 });
    const pose = resolveCharacterPosePresetDocument(source, "xp_double_v", previous, false, {
      cutFingers: { rightIndexDistal: [0, 0, 0.4] },
    });
    expect(pose.presetHands).toEqual(["left"]);
    expect(pose.bones.rightIndexDistal).toBeUndefined();
    expect(pose.bones.leftIndexDistal).toBeDefined();
    const saved = resolveCharacterPosePresetDocument(source, "xp_thumbs_up", pose, true, {
      selectedHands: ["right"], lockedBones: ["leftIndexProximal"],
    });
    expect(saved.bones.rightIndexDistal).toBeUndefined();
    expect(saved.bones.leftIndexProximal).toEqual(pose.bones.leftIndexProximal);
    const free = resolveCharacterPosePresetDocument(source, "xp_thumbs_up", saved, true);
    expect(free.bones.leftIndexProximal).not.toEqual(pose.bones.leftIndexProximal);
    expect(free.bones.rightIndexDistal).toBeDefined();
  });

  it("한 관절을 직접 고친 손도 다시 연결할 수 있고 잠금·소품·컷 전용 값·손가락 없는 모델은 보호한다", () => {
    const source = createAuthoringPoseVrm();
    const before = captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 1 });
    const manual = planCharacterPoseAuthoringInput({
      source, previous: before, kind: "manual", bones: {}, fingers: { leftIndexIntermediate: [0, 0, 0.57] },
    });
    const context = { cutFingers: { rightIndexDistal: [0, 0, 0.48] }, matchHands: ["left", "right"] } as const;
    expect(characterPosePresetHands(source, manual, context).manualHands).toEqual([{ side: "left", blocked: false }]);
    const automatic = resolveCharacterPosePresetDocument(source, "xp_double_v", manual, false, context);
    expect(automatic.presetHands).toEqual(["left"]);
    expect(automatic.bones.leftIndexIntermediate).not.toEqual(manual.bones.leftIndexIntermediate);
    expect(automatic.bones.rightIndexDistal).toBeUndefined();
    for (const guard of [{ lockedBones: ["leftIndexDistal"] }, { lockedBones: ["leftHand"] }, { heldHands: ["left"] }] as const) {
      const protectedPose = resolveCharacterPosePresetDocument(source, "xp_double_v", manual, false, { ...context, ...guard });
      expect(protectedPose.presetHands ?? []).toEqual([]);
      expect(protectedPose.bones.leftIndexIntermediate).toEqual(manual.bones.leftIndexIntermediate);
      expect(protectedPose.bones.leftMiddleIntermediate).toBeUndefined();
    }
    const unsupported = characterPosePresetHands(fixture(), manual, { ...context, selectedHands: ["left"] });
    expect(unsupported.manualHands).toEqual([]);
    expect(unsupported.presetHands).toEqual([]);
  });

  it("손목 위치가 고정된 채 팔 전체가 움직이는 프리셋을 적용하지 않는다", () => {
    const source = createAuthoringPoseVrm();
    const before = captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 1 });
    const fixedControllers = [{ id: "lock-hand", bone: "rightHand", lockPosition: true, lockRotation: false }];
    expect(() => resolveCharacterPosePresetDocument(source, "xp_double_v", { ...before, fixedControllers }))
      .toThrow("위치 고정");
    expect(captureCharacterPoseRuntimeV3({ source, poseId: "standing", generationId: 1 })).toEqual(before);
  });

  it("양손 자동 적용 기록을 검증하고 손으로 지정하지 않은 값은 거절한다", () => {
    const pose = captureCharacterPoseRuntimeV3({ source: fixture(), poseId: "standing", generationId: 1 });
    for (const presetHands of [["left", "left"], ["wrist"], "right", null]) {
      expect(() => validateCharacterPoseDocumentV3(Object.assign({}, pose, { presetHands }))).toThrow("손");
    }
  });

  it("부족한 런타임이나 존재하지 않는 프리셋은 성공 상태를 만들지 않는다", () => {
    const source = fixture();
    const previous = captureCharacterPoseRuntimeV3({ source, poseId: "pose:before", generationId: 0 });
    expect(() => resolveCharacterPosePresetDocument(null, "xp_punch", previous)).toThrow("정규화된 VRM");
    expect(() => resolveCharacterPosePresetDocument(source, "unknown:preset", previous)).toThrow("프리셋을 찾을 수 없어요");
  });
});
