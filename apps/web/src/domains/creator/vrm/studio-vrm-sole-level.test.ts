/**
 * 서는 자세를 고르면 다리가 휜 정도가 다른 캐릭터에서도 발바닥이 바닥에 평평하게 놓이는지 확인한다.
 * 프리셋의 각도만 입히면 정강이뼈가 쉴 때 기운 만큼 발이 기울어, 신발 모서리로 서거나 앞코가 바닥에 박힌다.
 */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { clampStudioVrmJointRotation } from "./studio-vrm-joint-limits";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { buildStudioVrmSpawnPose, findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, POSE_PRESETS, stripFingerBones, type PoseBoneMap, type PosePreset } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { levelStudioVrmSoles, standStudioVrmOnSoles } from "./studio-vrm-sole-level";
import { applyVrmActionSilhouettePreset, VRM_ACTION_SILHOUETTE_PRESETS } from "./vrm-action-silhouette-presets";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const PRESETS: readonly PosePreset[] = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS, ...VRM_ACTION_SILHOUETTE_PRESETS];
const FEET = ["leftFoot", "rightFoot"] as const;
type Foot = (typeof FEET)[number];
const UP = new Vector3(0, 1, 0);

/** 두 발바닥으로 서거나 앉는 자세. */
const BOTH_FLAT = [
  "default", "wave", "bow", "ni_weight_left", "ni_calm_front", "xp_idle_relax", "xp_hands_on_hips", "xp_chair_sit", "crouch", "xp_crouch",
];
/** 한 발은 평평하게 딛고 다른 발은 들거나 뒤꿈치를 세우거나 무릎을 꿇는 자세. */
const ONE_FLAT: readonly (readonly [string, Foot])[] = [
  ["heroic", "rightFoot"], ["xp_balance", "leftFoot"], ["action-run", "rightFoot"], ["shy2", "leftFoot"], ["defense", "leftFoot"], ["xp_propose_kneel", "leftFoot"],
];
/** 뒤꿈치를 들거나 차거나 꿇거나 눕거나 공중에 뜬 발. */
const NOT_FLAT: readonly (readonly [string, readonly Foot[]])[] = [
  ["xp_run", FEET], ["dance", FEET], ["fighting", FEET], ["xp_kick", ["rightFoot"]], ["shy2", ["rightFoot"]], ["defense", ["rightFoot"]],
  ["heroic", ["leftFoot"]], ["xp_balance", ["rightFoot"]], ["xp_kneel", FEET], ["xp_propose_kneel", ["rightFoot"]],
  ["xp_meditate", FEET], ["xp_lying_down", FEET], ["jump", FEET], ["xp_fly_pose", FEET],
];

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const authored = (id: string, mirror = false): PoseBoneMap => {
  const bones = stripFingerBones(findPoseById(id)!.bones);
  return retargetStudioVrmPresetPose(vrm, mirror ? mirrorStudioVrmPoseBones(bones, "all") : bones);
};
const show = (bones: PoseBoneMap) => { applyPoserVisualState(vrm, { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }) }); };
/** 앱이 입히는 길로 자세를 고른다. */
function choose(id: string, lockedBones: readonly string[] = [], mirrored = false): PoseBoneMap {
  const bones = fitStudioVrmPresetToBody(vrm, findPoseById(id)!, { bones: authored(id, mirrored) }, { lockedBones, mirrored });
  show(bones);
  return bones;
}
const facing = (foot: Foot) => vrm.humanoid.getNormalizedBoneNode(foot)!.getWorldQuaternion(new Quaternion());
/** T자로 설 때의 발바닥에서 기운 각도(°). */
const tilt = (foot: Foot) => MathUtils.radToDeg(UP.clone().applyQuaternion(facing(foot)).angleTo(UP));
const height = (foot: Foot) => lowestShownHeight(vrm, foot) * 100;

/** 화면의 신발에서 뒤꿈치 · 앞코 · 안쪽 · 바깥쪽의 가장 낮은 점을 T자세에서 골라, 지금 자세의 높이(cm)를 잰다. */
function createSoleProbe(foot: Foot): () => number[] {
  const points = () => {
    lowestShownHeight(vrm);
    return sampleStudioVrmBodySurface(vrm).get(foot)!;
  };
  show({});
  const rest = points().map((point) => point.clone());
  const middle = (axis: "x" | "z") => (Math.min(...rest.map((point) => point[axis])) + Math.max(...rest.map((point) => point[axis]))) / 2;
  const [x, z] = [middle("x"), middle("z")];
  const corners = [(p: Vector3) => p.z < z, (p: Vector3) => p.z > z, (p: Vector3) => p.x < x, (p: Vector3) => p.x > x].map((belongs) => (
    rest.reduce((best, point, index) => (belongs(point) && (best < 0 || point.y < rest[best]!.y) ? index : best), -1)
  ));
  return () => {
    const now = points();
    return corners.map((index) => now[index]!.y * 100);
  };
}

describe.each([
  ["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["정강이가 8° 휜", "Rose.vrm"], ["정강이가 7° 휜", "Erika.vrm"], ["다리가 곧은", "toonstudio-hero-v1/romance-female.vrm"],
])("%s 캐릭터", (_kind, file) => {
  it("평평하게 디디려는 발은 바닥과 나란하고, 발목은 관절 한계 안에 있다", async () => {
    vrm = await loadBundledCharacter(file);
    const off: string[] = [];
    for (const [id, feet] of [...BOTH_FLAT.map((id) => [id, FEET] as const), ...ONE_FLAT.map(([id, foot]) => [id, [foot]] as const)]) {
      for (const mirrored of [false, true]) {
        const bones = choose(id, [], mirrored);
        for (const authoredFoot of feet) {
          const foot = mirrored ? FEET.find((other) => other !== authoredFoot)! : authoredFoot;
          if (tilt(foot) > 0.5) off.push(`${id} ${foot} ${tilt(foot).toFixed(1)}°`);
          const rotation = bones[foot]!.rotation!;
          const limited = clampStudioVrmJointRotation(foot, rotation, { modelFacesBack: vrmBonesFaceBack(vrm) });
          limited.forEach((angle, axis) => expect(angle, `${id} ${foot} ${axis}`).toBeCloseTo(rotation[axis]!, 6));
        }
      }
    }
    expect(off).toEqual([]);
  });

  it("두 발로 서면 신발의 뒤꿈치와 앞코, 안쪽과 바깥쪽이 T자로 설 때처럼 함께 바닥에 닿는다", async () => {
    vrm = await loadBundledCharacter(file);
    const probes = FEET.map(createSoleProbe);
    show({});
    const standing = probes.map((probe) => probe());
    const off: string[] = [];
    for (const id of BOTH_FLAT) {
      choose(id);
      FEET.forEach((foot, side) => {
        if (height(foot) > 1.5) off.push(`${id} ${foot} ${height(foot).toFixed(1)}cm`);
        const lift = probes[side]!().map((y, corner) => y - height(foot) - (standing[side]![corner]! - Math.min(...standing[side]!)));
        // 깊이 쪼그리면 발목 살이 눌려 뒤꿈치가 0.6cm까지 올라온다.
        if (Math.max(...lift) > 0.8) off.push(`${id} ${foot} ${lift.map((value) => value.toFixed(1)).join(" ")}`);
      });
    }
    expect(off).toEqual([]);
  });

  it("발만 돌리고 무릎과 골반은 적힌 그대로 두며, 발끝이 향한 쪽도 지킨다", async () => {
    vrm = await loadBundledCharacter(file);
    const toes = (foot: Foot) => new Vector3(0, 0, 1).applyQuaternion(facing(foot)).setY(0);
    for (const id of BOTH_FLAT) {
      const before = authored(id);
      show(before);
      const pointed = FEET.map(toes);
      const { bones } = levelStudioVrmSoles(vrm, { bones: before });
      show(bones);
      expect({ ...bones, leftFoot: null, rightFoot: null }, id).toEqual({ ...before, leftFoot: null, rightFoot: null });
      FEET.forEach((foot, side) => expect(MathUtils.radToDeg(toes(foot).angleTo(pointed[side]!)), `${id} ${foot}`).toBeLessThan(2));
    }
  });

  it("뒤꿈치를 들거나 차거나 꿇거나 눕거나 뜬 발은 적힌 대로 둔다", async () => {
    vrm = await loadBundledCharacter(file);
    for (const [id, feet] of NOT_FLAT) {
      show(authored(id));
      const before = feet.map(facing);
      choose(id);
      feet.forEach((foot, index) => expect(MathUtils.radToDeg(facing(foot).angleTo(before[index]!)), `${id} ${foot}`).toBeLessThan(0.5));
    }
  });
});

it("평평하게 디디는 발은 캐릭터가 아니라 자세가 정한다", async () => {
  const choices: string[][] = [];
  for (const file of ["sample.vrm", "AliciaSolid.vrm", "Rose.vrm", "Avatar_Orion.vrm"]) {
    vrm = await loadBundledCharacter(file);
    choices.push(PRESETS.map(({ id }) => `${id} ${levelStudioVrmSoles(vrm, { bones: authored(id) }).feet.join()}`));
    VRMUtils.deepDispose(vrm.scene);
  }
  for (const choice of choices) expect(choice).toEqual(choices[0]);
});

it("발이나 다리를 잠그면 그 발은 돌리지 않고 다른 발만 평평하게 놓는다", async () => {
  vrm = await loadBundledCharacter("Rose.vrm");
  for (const locked of ["leftFoot", "leftLowerLeg", "leftUpperLeg"]) {
    const bones = choose("wave", [locked]);
    for (const bone of ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const) expect(bones[bone], `${locked} ${bone}`).toEqual(authored("wave")[bone]);
    expect(tilt("rightFoot"), locked).toBeLessThan(0.5);
  }
});

it("손끝이 발보다 낮으면 손을 올려 두 발로 선다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  const down = { direction: [0, -1, 0] } as const;
  const bones: PoseBoneMap = {
    ...authored("crouch"), spine: { rotation: [0.9, 0, 0] }, leftUpperArm: down, leftLowerArm: down, rightUpperArm: down, rightLowerArm: down,
  };
  show(bones);
  expect(height("leftFoot"), "각도만 입히면 손끝으로 버틴다").toBeGreaterThan(5);
  show(standStudioVrmOnSoles(vrm, { bones }));
  for (const foot of FEET) {
    expect(height(foot), foot).toBeLessThan(1.5);
    expect(tilt(foot), foot).toBeLessThan(0.5);
  }
});

it("처음 불러온 캐릭터와 액션 실루엣도 발바닥을 평평하게 딛고, 몸을 돌려 두어도 같다", async () => {
  vrm = await loadBundledCharacter("Rose.vrm");
  for (const seed of ["a", "b", "c", "d"]) {
    const spawn = buildStudioVrmSpawnPose(vrm, seed);
    applyPoserVisualState(vrm, spawn);
    for (const foot of FEET) expect(tilt(foot), `${spawn.id} ${foot}`).toBeLessThan(0.5);
  }
  applyVrmActionSilhouettePreset(vrm, "action-sit");
  for (const foot of FEET) expect(tilt(foot), `action-sit ${foot}`).toBeLessThan(0.5);
  vrm.scene.rotation.y += 2;
  choose("wave");
  for (const foot of FEET) expect(tilt(foot), `돌린 몸 ${foot}`).toBeLessThan(0.5);
});

it("잴 몸이 없으면 자세를 그대로 돌려준다", () => {
  vrm = createAuthoringPoseVrm("1");
  const bones: PoseBoneMap = { leftFoot: { rotation: [0.1, 0, 0] } };
  expect(standStudioVrmOnSoles(vrm, { bones })).toBe(bones);
  expect(standStudioVrmOnSoles(null, { bones })).toBe(bones);
});
