import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { mixStudioVrmPosePlan } from "./studio-vrm-pose-mix";
import { planStudioVrmPoseReuse } from "./studio-vrm-pose-reuse";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyFingerRotations } from "./studio-vrm-poser-utils";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";

function fixture(bones: PoseBoneMap, incoming: PoseBoneMap, vrm = createAuthoringPoseVrm()) {
  const poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
  const before = { bones, poseTranslations, yOffset: 0 };
  const plan = planStudioVrmPoseReuse({
    id: "manual-pose", label: "손짓", bones: incoming, expressionWeights: {}, poseTranslations, yOffset: -0.4,
  }, "full", {
    currentBones: bones, currentFingerEdits: {},
    currentYOffset: 0, currentTranslations: poseTranslations,
    isBoneAvailable: name => Boolean(vrm.humanoid.getNormalizedBoneNode(name)),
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
