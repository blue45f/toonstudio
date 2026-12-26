import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { buildStageActingHandOverrides, stageActingHandChange } from "./studio-stage-acting-hand";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { applyStageActingPose, stageMirrorPosePatch, type StageCharacterPoseHost } from "./studio-stage-character-controls";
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
  function mirror(actor: BgCustomModelInstance, options: StageCharacterPoseHost = {}) {
    const plan = planBgCustomModelPoseUpdate([actor], actor.id, stageMirrorPosePatch(joints, {
      selectedCustomModel: actor, customModels: [actor], selectedModelJoints: joints,
      modelLibrary: [{ id: actor.modelId, contentHash: hash }], ...options,
    }));
    if (!plan) throw new Error("포즈를 반전할 수 없습니다.");
    expect(plan.command?.commandId).toBe("studio.bg3d.model.pose");
    return plan.customModels[0];
  }
  return { root, entry, control, joints, create, act, mirror };
}

describe.each(["desktop", "mobile"] as const)("전신 지목 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 처음 배치와 빠른 포즈가 같고 다시 열어도 지목한 손만 돌아간다", async name => {
    const { root, entry, control, joints, create, act, mirror } = await fixture(name, profile);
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
    const direct = act(original, "contrapposto-idle");
    expect(hand(direct)).toEqual(STAGE_WAIST_HAND);
    expect(hand(act(direct, "relaxed-stand"))).toEqual(hand(original));

    control.applyFromRestPose(saved.pose);
    root.updateMatrixWorld(true);
    const world = (suffix: string, side = "Right") => {
      const bone = root.getObjectByName("mixamorig" + side + suffix) ?? root.getObjectByName("mixamorig:" + side + suffix);
      if (!bone) throw new Error("팔을 찾지 못했습니다. " + side + suffix);
      return bone.getWorldPosition(new Vector3());
    };
    const forward = world("Hand").sub(world("Arm")).normalize();
    const tip = world("HandIndex4");
    expect(tip.clone().sub(world("HandIndex1")).normalize().dot(forward)).toBeGreaterThan(0.94);
    for (const finger of ["Middle", "Ring"]) {
      expect(tip.clone().sub(world("Hand" + finger + "4")).dot(forward)).toBeGreaterThan(0.08);
    }
    const left = stageHandRig(joints, "left");
    if (!left) throw new Error("왼손이 없습니다.");
    const other = (actor: BgCustomModelInstance) => readStageHand(left, actor.pose?.joints ?? []).values;
    const [mirrored] = reopenStageActors([mirror(point)], [entry]);
    expect(other(mirrored)).toEqual(STAGE_POINTING_HAND);
    expect(hand(mirrored)).toEqual(hand(original));
    control.applyFromRestPose(mirrored.pose);
    root.updateMatrixWorld(true);
    const direction = world("Hand", "Left").sub(world("Arm", "Left")).normalize();
    const index = world("HandIndex4", "Left");
    expect(index.clone().sub(world("HandIndex1", "Left")).normalize().dot(direction)).toBeGreaterThan(0.94);
    for (const finger of ["Middle", "Ring"]) {
      expect(index.clone().sub(world("Hand" + finger + "4", "Left")).dot(direction)).toBeGreaterThan(0.08);
    }
    const back = mirror(mirrored);
    if (!back.pose) throw new Error("반전한 자세가 없습니다.");
    expect(back.pose.joints.map(item => item.jointKey)).toEqual(saved.pose.joints.map(item => item.jointKey));
    for (const [i, joint] of back.pose.joints.entries()) {
      const restored = new Quaternion(...joint.rotationOffset).normalize();
      expect(restored.angleTo(new Quaternion(...saved.pose.joints[i].rotationOffset).normalize())).toBeLessThan(1e-6);
    }
    expect(other(act(mirrored, "relaxed-stand"))).toEqual(other(original));
    const again = act(mirrored, "dramatic-point");
    expect(other(again)).toEqual(other(original));
    expect(hand(again)).toEqual(STAGE_POINTING_HAND);
  });
});

it.each(["desktop", "mobile"] as const)("%s 전신 초기화 후 다시 선택한 포즈의 양손 30마디를 원고에 남긴다", async profile => {
  const { entry, joints, create, act } = await fixture("sian", profile);
  const original = create("relaxed-stand");
  const reset = applyBgCustomModelPoseUpdate(original, { joints: [] });
  expect(reset.pose?.joints).toEqual([]);
  const left = stageHandRig(joints, "left"), right = stageHandRig(joints, "right");
  if (!left || !right || !original.pose) throw new Error("양손의 기본 자세가 필요합니다.");
  const keys = new Set([...left.keys, ...right.keys]);
  const fingers = (actor: BgCustomModelInstance) => actor.pose?.joints.filter(item => keys.has(item.jointKey));
  for (const pose of ["dramatic-point", "contrapposto-idle", "relaxed-stand"]) {
    const [saved] = reopenStageActors([act(reset, pose)], [entry]);
    expect(fingers(saved)).toHaveLength(30);
    expect(fingers(saved)).toEqual(fingers(create(pose)));
  }
  expect(fingers(act(reset, "dramatic-point", { modelLibrary: [] }))).toEqual([]);
  for (const side of ["left", "right"] as const) {
    const held = { id: "phone", parentId: reset.id, handGrip: { side } };
    expect(fingers(act(reset, "dramatic-point", { getCustomModels: () => [reset, held] }))).toEqual([]);
    const cleared = side === "left" ? left.keys : right.keys;
    const partial = applyBgCustomModelPoseUpdate(original, {
      joints: original.pose.joints.filter(item => !cleared.includes(item.jointKey)),
    });
    expect(fingers(act(partial, "dramatic-point"))?.filter(item => cleared.includes(item.jointKey))).toEqual([]);
  }
});

it("반전해도 직접 바꾼 손·팔, 소품을 잡기 전의 손, 검증하지 않은 모델의 손은 바꾸지 않는다", async () => {
  const { joints, create, mirror } = await fixture("seoyun", "mobile");
  const point = create("dramatic-point");
  const left = stageHandRig(joints, "left"), right = stageHandRig(joints, "right");
  if (!left || !right || !point.pose) throw new Error("두 손의 관절이 필요합니다.");
  const keys = new Set([...left.keys, ...right.keys]);
  const fingers = (actor: BgCustomModelInstance) => actor.pose?.joints.filter(item => keys.has(item.jointKey));
  for (const side of ["left", "right"] as const) {
    const prop = { id: "phone", parentId: point.id, handGrip: { side } };
    expect(fingers(mirror(point, { getCustomModels: () => [point, prop] }))).toEqual(fingers(point));
  }
  expect(fingers(mirror(point, { modelLibrary: [] }))).toEqual(fingers(point));
  const wrist = joints.find(joint => joint.name.endsWith("RightHand"));
  if (!wrist) throw new Error("오른쪽 손목이 없습니다.");
  for (const key of [wrist.key, left.keys[0], right.keys[2]]) {
    const custom = applyBgCustomModelPoseUpdate(point, { joints: point.pose.joints.map(item => item.jointKey === key
      ? { jointKey: key, rotation: [0.6, 0, 0, 0.8] } : item) });
    expect(fingers(mirror(custom))).toEqual(fingers(custom));
  }
  const cleared = applyBgCustomModelPoseUpdate(point, { joints: point.pose.joints.filter(item => !left.keys.includes(item.jointKey)) });
  expect(fingers(mirror(cleared))).toEqual(fingers(cleared));
});

it("손가락 수동 입력과 명시한 손 프리셋, 기본값으로 지운 손은 건드리지 않는다", async () => {
  const { joints, create, act } = await fixture("seoyun", "desktop");
  const original = create("relaxed-stand");
  const pointing = create("dramatic-point");
  const right = stageHandRig(joints, "right"), left = stageHandRig(joints, "left");
  if (!right || !left || !original.pose || !pointing.pose) throw new Error("지목과 서기, 양손이 필요합니다.");
  for (const [actor, poseId] of [
    [original, "dramatic-point"], [original, "contrapposto-idle"], [pointing, "walk-forward"],
  ] as const) {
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
  expect(stageActingHandChange(joints, original.pose.joints, "contrapposto-idle", true)).toEqual([]);
  const waist = create("contrapposto-idle");
  const wrist = joints.find(joint => joint.name.endsWith("RightHand"));
  if (!waist.pose || !wrist) throw new Error("허리에 얹은 오른손이 필요합니다.");
  const turned = waist.pose.joints.map(item => item.jointKey === wrist.key
    ? { ...item, rotationOffset: [0.6, 0, 0, 0.8] as const } : item);
  expect(stageActingHandChange(joints, turned, "dramatic-point")).toEqual([]);
  expect(stageActingHandChange(joints, turned, "walk-forward")).toEqual([]);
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
