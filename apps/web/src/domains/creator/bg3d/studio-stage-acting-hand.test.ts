import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { buildStageActingHandOverrides, stageActingHandChange } from "./studio-stage-acting-hand";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { applyStageActingPose, type StageCharacterPoseHost } from "./studio-stage-character-controls";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { STAGE_POINTING_HAND, STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

async function fixture(name: WebtoonStageActor, profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  const hash = "sha256:" + entry.sha256;
  prepareStageHandSurface(root, hash);
  const control = createStudioBg3dThreePoseController(root);
  const { joints } = control;
  const create = (poseId: string) => placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, joints }, undefined, { classification: "character", poseId });
  function act(actor: BgCustomModelInstance, poseId: string, options: StageCharacterPoseHost = {}) {
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === poseId);
    if (!preset) throw new Error("연기 포즈가 없습니다.");
    const states: BgCustomModelInstance[] = [];
    const changed = applyStageActingPose({
      selectedCustomModel: actor, customModels: [actor], selectedModelJoints: joints,
      modelLibrary: [{ id: actor.modelId, contentHash: hash }],
      updateCustomModelPose(id, update) {
        const next = planBgCustomModelPoseUpdate([actor], id, update);
        expect(next?.command?.commandId).toBe("studio.bg3d.model.pose");
        if (next) states.push(next.customModels[0]);
      },
      ...options,
    }, actor.id, preset, buildStagePoseJointOverrides(joints, preset));
    expect(states).toHaveLength(changed ? 1 : 0);
    return states[0] ?? actor;
  }
  return { root, entry, control, joints, create, act };
}

describe.each(["desktop", "mobile"] as const)("전신 지목 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 처음 배치와 빠른 포즈가 같고 다시 열어도 지목한 손만 돌아간다", async name => {
    const { root, entry, control, joints, create, act } = await fixture(name, profile);
    const original = create("relaxed-stand");
    const before = JSON.stringify(original);
    const point = act(original, "dramatic-point");
    expect(JSON.stringify(original)).toBe(before);
    const [saved] = reopenStageActors([point], [entry]);
    const right = stageHandRig(joints, "right");
    if (!right || !saved.pose) throw new Error("지목한 오른손이 없습니다.");
    const hand = (actor: BgCustomModelInstance) => readStageHand(right, actor.pose?.joints ?? []).values;
    expect(hand(saved)).toEqual(STAGE_POINTING_HAND);
    expect(hand(create("dramatic-point"))).toEqual(hand(saved));
    expect(buildStageActingHandOverrides(joints, "dramatic-point")).toHaveLength(30);
    expect(hand(act(saved, "relaxed-stand"))).toEqual(hand(original));
    const waist = act(saved, "contrapposto-idle");
    expect(hand(waist)).toEqual(STAGE_WAIST_HAND);
    expect(hand(act(waist, "dramatic-point"))).toEqual(STAGE_POINTING_HAND);

    control.applyFromRestPose(saved.pose);
    root.updateMatrixWorld(true);
    const world = (suffix: string) => {
      const bone = root.getObjectByName("mixamorigRight" + suffix) ?? root.getObjectByName("mixamorig:Right" + suffix);
      if (!bone) throw new Error("오른팔을 찾지 못했습니다. " + suffix);
      return bone.getWorldPosition(new Vector3());
    };
    const forward = world("Hand").sub(world("Arm")).normalize();
    const tip = world("HandIndex4");
    expect(tip.clone().sub(world("HandIndex1")).normalize().dot(forward)).toBeGreaterThan(0.94);
    for (const finger of ["Middle", "Ring"]) {
      expect(tip.clone().sub(world("Hand" + finger + "4")).dot(forward)).toBeGreaterThan(0.08);
    }
  });
});

it("손가락 수동 입력과 명시한 손 프리셋, 기본값으로 지운 손은 건드리지 않는다", async () => {
  const { joints, create, act } = await fixture("seoyun", "desktop");
  const original = create("relaxed-stand");
  const pointing = create("dramatic-point");
  const right = stageHandRig(joints, "right"), left = stageHandRig(joints, "left");
  if (!right || !left || !original.pose || !pointing.pose) throw new Error("지목과 서기, 양손이 필요합니다.");
  for (const [actor, poseId] of [[original, "dramatic-point"], [pointing, "walk-forward"]] as const) {
    if (!actor.pose) throw new Error("포즈가 없습니다.");
    const base = actor.pose.joints;
    for (const id of ["index-point", "closed-fist", "phone-hold"]) {
      const preset = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === id);
      if (!preset) throw new Error("손 프리셋이 없습니다.");
      const manual = right.pose(preset.spec).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      const kept = base.filter(item => !right.keys.includes(item.jointKey));
      expect(stageActingHandChange(joints, [...kept, ...manual], poseId)).toEqual([]);
      expect(stageActingHandChange(joints, kept, poseId)).toEqual([]);
      expect(stageActingHandChange(joints, base.map(item => item.jointKey === manual[0].jointKey ? manual[0] : item), poseId))
        .toEqual([]);
    }
  }
  expect(stageActingHandChange(joints, original.pose.joints, "dramatic-point", true)).toEqual([]);
  const head = joints.find(joint => joint.name.endsWith("Head"))?.key;
  const looked = pointing.pose.joints.filter(item => item.jointKey !== head);
  expect(stageActingHandChange(joints, looked, "relaxed-stand", true)).toHaveLength(15);
  const other = left.pose({ curl01: 0.5, spread01: 0.2, thumbOpposition01: 0.43 })
    .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  const adjusted = applyBgCustomModelPoseUpdate(original, {
    joints: [...original.pose.joints.filter(item => !left.keys.includes(item.jointKey)), ...other],
  });
  const changed = act(adjusted, "dramatic-point");
  expect(readStageHand(right, changed.pose?.joints ?? []).values).toEqual(STAGE_POINTING_HAND);
  expect(changed.pose?.joints.filter(item => left.keys.includes(item.jointKey)))
    .toEqual(adjusted.pose?.joints.filter(item => left.keys.includes(item.jointKey)));
  expect(act(original, "dramatic-point", { selectedIdsRef: { current: new Set(["other"]) } })).toBe(original);
  const locked = { ...original, locked: true };
  expect(act(locked, "dramatic-point")).toBe(locked);
  const external = act(original, "dramatic-point", { modelLibrary: [] });
  expect(readStageHand(right, external.pose?.joints ?? []).values).toEqual(readStageHand(right, original.pose.joints).values);
});
