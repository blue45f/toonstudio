import { Euler, Quaternion } from "three";
import { VRMUtils } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { EXTRA_POSE_PRESETS } from "../studio-pose-presets";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { mixStudioVrmPosePlan } from "./studio-vrm-pose-mix";
import { captureStudioVrmReusablePose, planStudioVrmPoseReuse } from "./studio-vrm-pose-reuse";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyFingerRotations, applyPoserVisualState, stripFingerBones } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

import type { StudioPoseScope } from "./humanoid-bones";
import type { PoseBoneMap } from "./studio-vrm-poser-utils";

function fixture(bones: PoseBoneMap, incoming: PoseBoneMap, vrm = createAuthoringPoseVrm(), scope: StudioPoseScope = "full") {
  const poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
  const before = { bones, poseTranslations, yOffset: 0 };
  const plan = planStudioVrmPoseReuse({
    id: "manual-pose", label: "손짓", bones: incoming, expressionWeights: {}, poseTranslations, yOffset: -0.4,
  }, scope, {
    currentBones: bones, currentFingerEdits: {},
    currentYOffset: 0, currentTranslations: poseTranslations,
    modelFacesBack: false, isBoneAvailable: name => Boolean(vrm.humanoid.getNormalizedBoneNode(name)),
  });
  return { vrm, before, plan };
}

describe("내 포즈와 지금 자세를 섞기", () => {
  const hangingArm: PoseBoneMap = {
    leftUpperArm: { rotation: [0, 0, -1.2] }, leftLowerArm: { rotation: [0.01, -0.3, 0] },
  };
  const turnedWrist: PoseBoneMap = { leftHand: { rotation: [1.22, 0.15, -0.45] } };

  it("교복 인물을 옮기거나 돌려도 내려놓은 양손과 직접 정한 손목을 같은 각도에서 섞는다", async () => {
    const vrm = await loadBundledCharacter("toonstudio-hero-v1/academy-female.vrm");
    const resting: PoseBoneMap = {
      ...hangingArm, rightUpperArm: { rotation: [0, 0, 1.2] }, rightLowerArm: { rotation: [0.01, 0.3, 0] },
    };
    const manual: PoseBoneMap = { ...turnedWrist, rightHand: { rotation: [-0.53, 0.04, 0.2] } };
    const { before, plan } = fixture(resting, manual, vrm, "upper");
    const hands = (["leftHand", "rightHand"] as const).map(name => {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      const rotation = manual[name]?.rotation;
      if (!node || !rotation) throw new Error("손목과 지정한 회전이 필요해요.");
      return { node, to: new Quaternion().setFromEuler(new Euler(...rotation, "YXZ")) };
    });
    applyPoserVisualState(vrm, before);
    const start = hands.map(({ node }) => node.quaternion.clone());
    for (const [x, yaw] of [[-0.5, 0], [0.5, 0], [-1, Math.PI / 3], [1, -Math.PI / 4]] as const) {
      vrm.scene.rotation.y = yaw;
      const poseTranslations = { ...before.poseTranslations, root: [x, 0, 0] as const };
      for (const percent of [0, 50, 100]) {
        const mixed = mixStudioVrmPosePlan(vrm, { ...before, poseTranslations }, { ...plan, poseTranslations }, percent);
        applyPoserVisualState(vrm, mixed);
        expect(vrm.scene.position.x).toBe(x);
        expect(vrm.scene.rotation.y).toBeCloseTo(yaw);
        hands.forEach(({ node, to }, index) => {
          expect(node.quaternion.angleTo(start[index].clone().slerp(to, percent / 100))).toBeLessThan(1e-6);
        });
      }
    }
  });

  it("위팔과 아래팔을 모두 적용한 쪽의 자동 손목만 복원하고, 부분 적용과 잠금을 지킨다", () => {
    const poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
    const currentBones: PoseBoneMap = { ...turnedWrist, rightHand: { rotation: [0.3, 0.2, -0.1] } };
    const input = {
      currentBones, currentFingerEdits: {}, currentYOffset: 0, currentTranslations: poseTranslations,
      modelFacesBack: false, isBoneAvailable: () => true,
    };
    const saved = {
      id: "arm", label: "팔 내리기", bones: hangingArm, poseTranslations, yOffset: 0, expressionWeights: {},
      poseBasis: "canonical-positive-z-v1" as const,
    };
    for (const scope of ["full", "upper"] as const) {
      const plan = planStudioVrmPoseReuse(saved, scope, input);
      expect(plan.bones.leftHand).toBeUndefined();
      expect(plan.appliedBodyBones).toContain("leftHand");
      expect(plan.bones.rightHand).toEqual(currentBones.rightHand);
    }
    const locked = planStudioVrmPoseReuse(saved, "upper", { ...input, lockedBones: ["leftHand"] });
    expect(locked.skippedLocked).toEqual(["leftHand"]);
    const missing = planStudioVrmPoseReuse(saved, "full", { ...input, isBoneAvailable: name => name !== "leftHand" });
    expect(missing.skippedMissing).toEqual(["leftHand"]);
    for (const plan of [
      locked, missing,
      planStudioVrmPoseReuse(saved, "left-hand", input),
      planStudioVrmPoseReuse(saved, "full", { ...input, lockedBones: ["leftLowerArm"] }),
      planStudioVrmPoseReuse({ ...saved, bones: { leftUpperArm: hangingArm.leftUpperArm } }, "upper", input),
      planStudioVrmPoseReuse({ ...saved, poseBasis: undefined }, "full", input),
    ]) {
      expect(plan.bones.leftHand).toEqual(turnedWrist.leftHand);
      expect(plan.appliedBodyBones).not.toContain("leftHand");
    }
    expect(currentBones.leftHand).toEqual(turnedWrist.leftHand);
  });

  it.each([true, false])("자동 손목과 직접 돌린 손목 사이를 보이는 각도로 섞는다 (자동으로 시작 %s)", fromAuto => {
    const vrm = createAuthoringPoseVrm();
    const poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
    const manual = { ...hangingArm, ...turnedWrist };
    const before = { bones: fromAuto ? hangingArm : manual, poseTranslations, yOffset: 0 };
    const target = { bones: fromAuto ? manual : hangingArm, poseTranslations };
    const plan = planStudioVrmPoseReuse({
      id: "wrist", label: "손목", yOffset: 0, expressionWeights: {}, ...captureStudioVrmReusablePose(vrm, target),
    }, "upper", {
      currentBones: before.bones, currentFingerEdits: {}, currentYOffset: 0, currentTranslations: poseTranslations,
      modelFacesBack: false, isBoneAvailable: name => Boolean(vrm.humanoid.getNormalizedBoneNode(name)),
    });
    const wrist = vrm.humanoid.getNormalizedBoneNode("leftHand");
    if (!wrist) throw new Error("왼손목이 없어요.");
    applyPoserVisualState(vrm, target);
    const to = wrist.quaternion.clone();
    applyPoserVisualState(vrm, before);
    const from = wrist.quaternion.clone();
    expect((fromAuto ? from : to).angleTo(new Quaternion())).toBeGreaterThan(0.1);
    for (const percent of [1, 50, 99]) {
      const mixed = mixStudioVrmPosePlan(vrm, before, plan, percent);
      const rotation = mixed.bones.leftHand?.rotation;
      if (!rotation) throw new Error("섞은 손목 회전이 없어요.");
      const actual = new Quaternion().setFromEuler(new Euler(...rotation, "YXZ"));
      expect(actual.angleTo(from.clone().slerp(to, percent / 100))).toBeLessThan(1e-6);
      expect(wrist.quaternion.equals(from)).toBe(true);
    }
    applyPoserVisualState(vrm, mixStudioVrmPosePlan(vrm, before, plan, 100));
    expect(wrist.quaternion.angleTo(to)).toBeLessThan(1e-6);
  });

  it("회전 경계를 지나면 짧은 쪽으로 섞고, 다음 비율도 처음 자세에서 계산한다", () => {
    const { vrm, before, plan } = fixture(
      { head: { rotation: [0, 0, 3] } }, { head: { rotation: [0, 0, -3] } },
    );
    const original = structuredClone({ before, plan });
    expect(mixStudioVrmPosePlan(vrm, before, plan, 0)).toMatchObject({
      ...before, appliedBodyBones: [], appliedFingerBones: [],
    });
    mixStudioVrmPosePlan(vrm, before, plan, 10);
    const half = mixStudioVrmPosePlan(vrm, before, plan, 50);
    const angle = half.bones.head?.rotation?.[2];
    if (angle === undefined) throw new Error("머리 회전이 없어요.");
    expect(Math.abs(angle)).toBeCloseTo(Math.PI);
    expect(half.yOffset).toBeCloseTo(-0.2);
    expect(mixStudioVrmPosePlan(vrm, before, plan, 100)).toBe(plan);
    expect({ before, plan }).toEqual(original);
  });

  it("방향으로 지정한 팔을 그대로 두고 손목만 섞으면 손바닥 보정이 두 번 들어가지 않는다", () => {
    const { vrm, before, plan } = fixture({
      leftUpperArm: { direction: [0.2, -0.97, 0.1] }, leftLowerArm: { direction: [0.02, -0.99, 0.1] },
    }, turnedWrist);
    const wrist = vrm.humanoid.getNormalizedBoneNode("leftHand");
    if (!wrist) throw new Error("왼손목이 없어요.");
    for (const [endpoint, percent] of [[before, 1], [plan, 99]] as const) {
      applyPoserVisualState(vrm, endpoint);
      const expected = wrist.quaternion.clone();
      applyPoserVisualState(vrm, mixStudioVrmPosePlan(vrm, before, plan, percent));
      expect(wrist.quaternion.angleTo(expected)).toBeLessThan(0.02);
    }
  });

  it("방향으로 기록한 왼팔을 섞을 때 화면의 관절은 건드리지 않는다", () => {
    const { vrm, before, plan } = fixture(
      { leftUpperArm: { direction: { sideX: 1, y: 0 } } },
      { leftUpperArm: { direction: [0, -1, 0] } },
    );
    const arm = vrm.humanoid.getNormalizedBoneNode("leftUpperArm");
    if (!arm) throw new Error("왼팔이 없어요.");
    arm.rotation.set(0.21, -0.12, 0.34);
    const current = arm.quaternion.clone();
    const half = mixStudioVrmPosePlan(vrm, before, plan, 50);
    const rotation = half.bones.leftUpperArm?.rotation;
    if (!rotation) throw new Error("왼팔 회전이 없어요.");
    const expected = new Quaternion().setFromEuler(new Euler(0, 0, -Math.PI / 4));
    const result = new Quaternion().setFromEuler(new Euler(...rotation, "YXZ"));
    expect(result.angleTo(expected)).toBeLessThan(1e-6);
    expect(arm.quaternion.equals(current)).toBe(true);
    expect(vrm.scene.position.y).toBe(0);
  });

  it("손 모양을 고르지 않은 엄지는 보이던 자리에서 출발한다", async () => {
    // 아리시아의 엄지는 저작 기준에서 벗어난 자리에서 쉰다.
    const { vrm, before, plan } = fixture(
      {}, { leftThumbMetacarpal: { rotation: [0.5, 0, 0] } }, await loadBundledCharacter("AliciaSolid.vrm"),
    );
    const thumb = vrm.humanoid.getNormalizedBoneNode("leftThumbMetacarpal");
    if (!thumb) throw new Error("왼 엄지가 없어요.");
    const rest = thumb.quaternion.clone();
    applyFingerRotations(vrm, mixStudioVrmPosePlan(vrm, before, plan, 1).fingerEdits);
    expect(thumb.quaternion.angleTo(rest)).toBeLessThan(0.02);
  });
});

/** 허벅지에서 발목까지 77 · 78 · 102 · 68cm로, 다리 길이가 다르다. */
describe.each(["sample.vrm", "AliciaSolid.vrm", "Robert.vrm", "Rose.vrm"])("%s 캐릭터의 두 자세를 섞으면", (file) => {
  const posesOf = async () => {
    const vrm = await loadBundledCharacter(file);
    const place = (id: string) => {
      const preset = EXTRA_POSE_PRESETS.find((pose) => pose.id === id);
      if (!preset) throw new Error(`${id} 자세가 없습니다.`);
      const bones = retargetStudioVrmPresetPose(vrm, stripFingerBones(preset.bones));
      return { bones, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }, { clearanceM: preset.clearanceM }) };
    };
    /** `percent`만큼 섞은 자세를 입혔을 때 몸의 가장 낮은 곳(m)과 몸의 높이. */
    const mix = (from: ReturnType<typeof place>, to: ReturnType<typeof place>, percent: number, scope: StudioPoseScope = "full") => {
      const plan = planStudioVrmPoseReuse({ id: "saved", label: "저장", expressionWeights: {}, ...to }, scope, {
        currentBones: from.bones, currentFingerEdits: {}, currentYOffset: from.yOffset, currentTranslations: from.poseTranslations,
        modelFacesBack: false, isBoneAvailable: (name) => Boolean(vrm.humanoid.getNormalizedBoneNode(name)),
      });
      const mixed = mixStudioVrmPosePlan(vrm, from, plan, percent);
      applyPoserVisualState(vrm, mixed);
      return { lowest: lowestShownHeight(vrm), yOffset: mixed.yOffset };
    };
    return { vrm, place, mix };
  };

  it("둘 다 바닥에 닿은 자세면 중간도 바닥에 닿고, 뛰는 자세로 갈수록 그 비율만큼 뜬다", async () => {
    const { vrm, place, mix } = await posesOf();
    const standing = place("xp_wave_greeting");
    for (const id of ["xp_chair_sit", "xp_sit_floor", "xp_lying_down"]) {
      for (const percent of [0, 25, 50, 75, 100]) expect(mix(standing, place(id), percent).lowest, `${id} ${percent}%`).toBeCloseTo(0, 3);
    }
    const jump = place("xp_jump_pose");
    const top = mix(standing, jump, 100).lowest;
    expect(top).toBeGreaterThan(0.1);
    for (const percent of [25, 50, 75]) expect(mix(standing, jump, percent).lowest, `점프 ${percent}%`).toBeCloseTo(top * percent / 100, 3);
    VRMUtils.deepDispose(vrm.scene);
  });

  it("저장한 높이는 100%에서 그대로고, 한쪽 손만 섞으면 몸은 움직이지 않는다", async () => {
    const { vrm, place, mix } = await posesOf();
    const standing = place("xp_wave_greeting");
    const sitting = place("xp_sit_floor");
    const raised = { ...sitting, yOffset: sitting.yOffset + 0.2 };
    expect(mix(standing, raised, 100).yOffset).toBe(raised.yOffset);
    expect(mix(standing, raised, 50).lowest).toBeCloseTo(0.1, 3);
    expect(mix(sitting, standing, 50, "left-hand").yOffset).toBe(sitting.yOffset);
    VRMUtils.deepDispose(vrm.scene);
  });
});

it("preserves historical unmarked VRM 0.x saved joint and translation values on the same rig", () => {
  const current = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
  const saved = {
    id: "old", label: "old", yOffset: 0, expressionWeights: {},
    bones: { leftUpperLeg: { rotation: [0.7, 0.1, 0.2] as const } },
    poseTranslations: { ...current, hips: [0.1, 0, -0.2] as const },
  };
  const plan = planStudioVrmPoseReuse(saved, "full", {
    currentBones: {}, currentFingerEdits: {}, currentYOffset: 0, currentTranslations: current,
    modelFacesBack: true, isBoneAvailable: () => true,
  });
  expect(plan.bones.leftUpperLeg?.rotation).toEqual(saved.bones.leftUpperLeg.rotation);
  expect(plan.poseTranslations.hips).toEqual(saved.poseTranslations.hips);
  const portable = planStudioVrmPoseReuse({ ...saved, poseBasis: "canonical-positive-z-v1" }, "full", {
    currentBones: {}, currentFingerEdits: {}, currentYOffset: 0, currentTranslations: current,
    modelFacesBack: true, isBoneAvailable: () => true,
  });
  expect(portable.bones.leftUpperLeg?.rotation).toEqual([-0.7, 0.1, -0.2]);
  expect(portable.poseTranslations.hips).toEqual([-0.1, 0, 0.2]);
});
