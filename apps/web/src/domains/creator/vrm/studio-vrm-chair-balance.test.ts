/**
 * 의자에 앉은 자세에 넘어진다는 알림이 뜨지 않고, 의자 없이 넘어지는 자세에는 그대로 뜨는지 실제 캐릭터로 확인한다.
 * 장면은 의자를 모르므로 자세만으로 가린다. 프리셋을 고친 자세도 같아야 한다.
 */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { MathUtils } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveWebtoonPresetGroundSpec } from "../scene-3d/studio-webtoon-pose-mannequin-adapter";
import { ADVANCED_WEBTOON_POSES } from "../scene-3d/studio-3d-advanced-poses-library";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { planStudioVrmGroundBalance, sampleStudioVrmGroundBalance } from "./studio-vrm-ground-balance";
import { measureStudioVrmPoseBalance } from "./studio-vrm-pose-balance-sample";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { convertWebtoonPresetToVrmPoseBones, fitWebtoonPoseToStudioVrm } from "./studio-vrm-webtoon-preset-adapter";

const FALLS = new Set(["offSupport", "nearEdge", "footLifted", "airborne"]);
const aim = (sideX: number, y: number, z: number) => ({ direction: { sideX, y, z } });
const lean = (degrees: number, sideways = 0) => ({
  rotation: [MathUtils.degToRad(degrees), 0, MathUtils.degToRad(sideways)] as [number, number, number],
});

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터", (_version, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  const preset = (id: string, edited: PoseBoneMap = {}) => retargetStudioVrmPresetPose(vrm, { ...findPoseById(id)!.bones, ...edited });
  /** 자세를 바닥에 놓고, 자세를 받치지 못한다는 알림을 읽는다. 손이 몸에 묻힌다는 알림은 뺀다. */
  const falls = (bones: PoseBoneMap) => {
    applyPoserVisualState(vrm, { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }) });
    return measureStudioVrmPoseBalance(vrm).warnings.filter((warning) => FALLS.has(warning));
  };

  it("의자에 앉은 프리셋은 넘어진다고 하지 않는다", () => {
    for (const id of ["sit", "xp_chair_sit", "action-sit"]) {
      expect(falls(preset(id)), id).toEqual([]);
      expect(falls(retargetStudioVrmPresetPose(vrm, mirrorStudioVrmPoseBones(findPoseById(id)!.bones, "all"))), `${id}(반전)`).toEqual([]);
    }
    const seated = ADVANCED_WEBTOON_POSES.filter((pose) => resolveWebtoonPresetGroundSpec(pose).support === "seated");
    expect(seated.length).toBeGreaterThan(0);
    for (const pose of seated) expect(falls(fitWebtoonPoseToStudioVrm(vrm, pose, { bones: convertWebtoonPresetToVrmPoseBones(pose, vrm) })), pose.id).toEqual([]);
  });

  it.each<[string, PoseBoneMap]>([
    ["허리를 뒤로 기댄", { spine: lean(-30) }],
    ["앞으로 숙인", { spine: lean(40) }],
    ["옆으로 기운", { spine: lean(0, 30) }],
    ["한쪽 다리를 앞으로 뻗은", { leftUpperLeg: aim(0.08, -0.25, 0.97), leftLowerLeg: aim(0.02, -0.3, 0.95) }],
    ["다리를 꼰", { rightUpperLeg: aim(-0.25, 0.12, 0.96), rightLowerLeg: aim(-0.35, -0.75, 0.55) }],
    ["한쪽 발을 살짝 든", { leftUpperLeg: aim(0.08, -0.02, 1) }],
    ["무릎이 낮은 높은 의자", { leftUpperLeg: aim(0.08, -0.42, 0.9), rightUpperLeg: aim(0.08, -0.42, 0.9) }],
    ["몸을 돌려 앉은", { hips: { rotation: [0, MathUtils.degToRad(70), 0] } }],
  ])("%s 자세로 고쳐도 넘어진다고 하지 않는다", (_edit, edited) => {
    expect(falls(preset("xp_chair_sit", edited))).toEqual([]);
  });

  it("서거나 웅크려 넘어지는 자세에는 그대로 알린다", () => {
    // 뒤로 넘어짐, 한 발로 버틴 자세, 발보다 앞으로 쏠린 웅크림.
    for (const id of ["xp_fall_back", "xp_kick", "xp_balance", "action-crouch"]) expect(["offSupport", "nearEdge"], id).toContain(falls(preset(id))[0]);
    // 편 다리를 앞뒤로 비스듬히 뻗어 발이 몸에서 벗어난 자세.
    for (const z of [-0.6, 0.6]) {
      const leg = aim(0.06, -0.8, z);
      expect(falls(preset("default", { leftUpperLeg: leg, leftLowerLeg: leg, rightUpperLeg: leg, rightLowerLeg: leg })), `발 ${z}`).toEqual(["offSupport"]);
    }
  });

  it("「발 접지·균형 맞춤」도 의자에 앉은 상체를 밀지 않는다", () => {
    falls(preset("xp_chair_sit"));
    const plan = planStudioVrmGroundBalance(sampleStudioVrmGroundBalance(vrm)!, 0);
    expect(plan).toMatchObject({ balanced: true, correctionDistanceM: 0 });
  });
});
