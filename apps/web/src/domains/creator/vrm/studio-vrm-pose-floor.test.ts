/**
 * 고른 자세를 실제 캐릭터의 몸으로 재서 바닥에 놓는지 확인한다.
 * 높이를 프리셋에 적어 두던 때는 무릎 꿇기가 35cm 묻히고 앉기가 19cm 떴다.
 */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { keepStudioVrmPoseClearance, movesStudioVrmLegs, studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { buildStudioVrmSpawnPose } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, POSE_PRESETS, serializeFullVrmState } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { VRM_ACTION_SILHOUETTE_PRESETS } from "./vrm-action-silhouette-presets";

const PRESETS = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS, ...VRM_ACTION_SILHOUETTE_PRESETS];
/** 두 발이 모두 땅에서 떨어진 순간을 그리는 자세. */
const IN_THE_AIR = [
  "jump", "flying", "xp_sprint", "xp_jump_joy", "xp_jump_pose", "xp_fly_pose", "action-jump", "action-fall",
];

/** 엉덩이 · 무릎 · 등이 바닥에 닿는 자세. 쪼그리기는 두 발로 버티므로 넣지 않는다. */
const BODY_ON_FLOOR = [
  "xp_sit_floor", "xp_sad_sit", "xp_meditate", "xp_kneel", "xp_kneel_pray", "xp_propose_kneel", "xp_lying_down",
];

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["머리와 발이 큰", "Teddy.vrm"]])("%s 캐릭터가 고른 자세", (_kind, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  it.each([0, 0.25])("바닥이 %sm일 때 몸의 가장 낮은 곳을 바닥에 놓고, 뛰는 자세만 적어 둔 만큼 띄운다", (floorHeight) => {
    const off = PRESETS.flatMap((preset) => {
      const bones = retargetStudioVrmPresetPose(vrm, preset.bones);
      const yOffset = studioVrmPoseHeightOnFloor(vrm, { bones }, { floorHeight, clearanceM: preset.clearanceM });
      applyPoserVisualState(vrm, { bones, yOffset });
      const gap = lowestShownHeight(vrm) - floorHeight - (preset.clearanceM ?? 0);
      return Math.abs(gap) > 0.001 ? [`${preset.id} ${(gap * 100).toFixed(1)}cm`] : [];
    });
    expect(off).toEqual([]);
  });

  it("처음 불러온 캐릭터도 바닥을 딛고 선다", () => {
    for (const id of ["a", "b", "c", "d"]) {
      const spawn = buildStudioVrmSpawnPose(vrm, id);
      applyPoserVisualState(vrm, { bones: spawn.bones, yOffset: spawn.yOffset, fingerEdits: spawn.fingerEdits });
      expect(lowestShownHeight(vrm), spawn.id).toBeCloseTo(0, 3);
    }
  });
});

it("땅에서 떨어진 자세에만 띄울 높이를 적는다", () => {
  expect(PRESETS.filter((preset) => preset.clearanceM !== undefined).map((preset) => preset.id).sort()).toEqual([...IN_THE_AIR].sort());
  for (const preset of PRESETS) {
    if (preset.clearanceM === undefined) continue;
    expect(preset.clearanceM, preset.id).toBeGreaterThanOrEqual(0.1);
    expect(preset.clearanceM, preset.id).toBeLessThanOrEqual(0.4);
  }
});

it("앉고 꿇고 눕는 자세에만 몸을 바닥에 댄다고 적는다", () => {
  expect(PRESETS.filter((preset) => "bodyOnFloor" in preset && preset.bodyOnFloor).map((preset) => preset.id).sort()).toEqual([...BODY_ON_FLOOR].sort());
});

it("몸을 잴 수 없으면 캐릭터가 선 자리를 바닥으로 본다", () => {
  expect(studioVrmPoseHeightOnFloor(null, { bones: {} })).toBe(0);
  expect(studioVrmPoseHeightOnFloor(null, { bones: {} }, { floorHeight: 0.1, clearanceM: 0.2 })).toBeCloseTo(0.3);
});

it("다리가 움직인 자세만 바닥에 새로 딛는다", () => {
  expect(movesStudioVrmLegs(["hips", "spine", "leftUpperArm", "leftLowerArm", "leftHand", "head"])).toBe(false);
  for (const bone of ["leftUpperLeg", "rightLowerLeg", "leftFoot", "rightToes"]) expect(movesStudioVrmLegs(["head", bone]), bone).toBe(true);
});

it("발을 고정한 자세를 다듬을 때는 높이를 옮기지 않는다", async () => {
  const vrm = await loadBundledCharacter("sample.vrm");
  const before = serializeFullVrmState({ bones: {}, yOffset: 0.1 });
  const bent = { leftUpperLeg: { rotation: [-1, 0, 0] }, rightUpperLeg: { rotation: [-1, 0, 0] } } as const;
  const pinned = (effector: "leftFoot" | "leftHand") => keepStudioVrmPoseClearance(vrm, before, serializeFullVrmState({
    ...before, bones: bent, ikConstraints: [{ effector, enabled: true, locked: true, target: [0, 0, 0], pole: null }],
  })).yOffset;
  expect(pinned("leftFoot")).toBe(0.1);
  expect(pinned("leftHand")).toBeLessThan(-0.05);
  VRMUtils.deepDispose(vrm.scene);
});
