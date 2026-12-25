import { Euler, Quaternion } from "three";
import { VRMUtils } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { EXTRA_POSE_PRESETS } from "../studio-pose-presets";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { mixStudioVrmPosePlan } from "./studio-vrm-pose-mix";
import { planStudioVrmPoseReuse } from "./studio-vrm-pose-reuse";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyFingerRotations, applyPoserVisualState, stripFingerBones } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

import type { StudioPoseScope } from "./humanoid-bones";
import type { PoseBoneMap } from "./studio-vrm-poser-utils";

function fixture(bones: PoseBoneMap, incoming: PoseBoneMap, vrm = createAuthoringPoseVrm()) {
  const poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
  const before = { bones, poseTranslations, yOffset: 0 };
  const plan = planStudioVrmPoseReuse({
    id: "manual-pose", label: "손짓", bones: incoming, expressionWeights: {}, poseTranslations, yOffset: -0.4,
  }, "full", {
    currentBones: bones, currentFingerEdits: {},
    currentYOffset: 0, currentTranslations: poseTranslations,
    modelFacesBack: false, isBoneAvailable: name => Boolean(vrm.humanoid.getNormalizedBoneNode(name)),
  });
  return { vrm, before, plan };
}

describe("내 포즈와 지금 자세를 섞기", () => {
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
