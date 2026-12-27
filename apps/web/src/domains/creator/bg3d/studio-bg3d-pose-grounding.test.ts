import { expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import {
  applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput,
} from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { stageSoleLift } from "./studio-bg3d-pose-grounding";
import { DEFAULT_STUDIO_BG3D_POSE_LAYER, normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { modelNodeFromBg3dRuntime } from "./studio-bg3d-scene-runtime-nodes";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { stageBodyPosePatch } from "./studio-stage-character-controls";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

const actor: BgCustomModelInstance = {
  id: "mascot", modelId: "ts-vrm-hero-v1-chibi-mascot",
  position: [0.6, 0.42, -0.7], rotation: [0, 0.7, 0], scale: [0.53, 0.53, 0.53],
};

it("원고에는 유한한 양의 점프 높이만 기록하고 0인 경우 다른 포즈 필드의 검증을 그대로 유지한다", () => {
  const pose = { ...DEFAULT_STUDIO_BG3D_POSE_LAYER, soleLift: 0 };
  const saved = modelNodeFromBg3dRuntime({ ...actor, pose }, "actor-file");
  expect(saved.node?.kind === "model" && saved.node.pose).toStrictEqual(DEFAULT_STUDIO_BG3D_POSE_LAYER);
  expect(normalizeStudioBg3dPoseLayer({ ...pose, soleLift: 2 })?.soleLift).toBe(2);
  for (const soleLift of [NaN, Infinity, -0.1, 2.01, "0.4", null]) {
    expect(normalizeStudioBg3dPoseLayer({ ...pose, soleLift })).toBeNull();
  }
  for (const soleLift of [NaN, Infinity, -0.1, 2.01]) {
    const invalid = { ...pose, soleLift };
    expect(applyBgCustomModelPoseUpdate(actor, invalid)).toBe(actor);
    expect(modelNodeFromBg3dRuntime({ ...actor, pose: invalid }, "actor-file").node).toBeNull();
  }
  const extra = { ...pose, unexpected: true };
  expect(modelNodeFromBg3dRuntime({ ...actor, pose: extra }, "actor-file").diagnosticCode)
    .toBe("lossy-custom-model-normalization");
});

it("모델의 세로 배율과 포즈 강도만큼만 실제 높이를 읽는다", () => {
  const pose = { ...DEFAULT_STUDIO_BG3D_POSE_LAYER, soleLift: 0.4, weight: 0.5 };
  const scale = [2, 0.8, 4] as const;
  expect(stageSoleLift({ pose, scale })).toBeCloseTo(0.16);
  expect(stageSoleLift({ scale, pose: { ...pose, enabled: false } })).toBe(0);
  expect(stageSoleLift({ scale })).toBe(0);
});

it("마스코트 원고를 다시 열고 손·강도·하체를 다듬다가 전신 포즈를 바꾸면 원래 바닥으로 돌아온다", async () => {
  const entry = findStudioStageActorCatalogEntry(actor.modelId);
  if (!entry) throw new Error("마스코트 원본 누락");
  const { root } = await loadStageMesh(entry.assetUrl);
  root.scale.setScalar(1.7);
  root.updateMatrixWorld(true);
  const controller = createStudioBg3dThreePoseController(root);
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("마스코트 밑창 누락");
  const joint = (name: string) => {
    const match = controller.joints.find(item => item.name.replace(/^mixamorig:?/u, "") === name);
    if (!match) throw new Error(name);
    return { jointKey: match.key, rotation: [0.6, 0, 0, 0.8] as const };
  };
  const finger = joint("LeftHandIndex1"), arm = joint("LeftArm");
  const floor = actor.position[1] + actor.scale[1] * measureStageWebtoonSoleY(skin);
  const cache = new Map([entry.id, "loaded-" + entry.id].map(id => [
    studioBg3dModelCacheKey(id, "webgl"), { ...createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord(id)), root },
  ] as const));
  function edit(model: BgCustomModelInstance, update: CustomModelPoseUpdateInput) {
    const next = planBgCustomModelPoseUpdate([model], model.id, update, cache)?.customModels[0];
    if (!next) throw new Error("포즈 변경 누락");
    return next;
  }
  const jump = edit(actor, { soleLift: 0.4, joints: [arm] });
  const [opened] = reopenStageActors([jump], [entry]);
  expect(opened.position).toEqual(jump.position);
  expect(opened.position[1]).toBeCloseTo(actor.position[1] + 0.4 * actor.scale[1], 8);
  expect(planBgCustomModelPoseUpdate([opened], opened.id, null)).toBeNull();
  expect(planBgCustomModelPoseUpdate([opened], opened.id, null, cache, "webgpu")).toBeNull();
  const hands = edit(opened, current => ({ joints: [...current.joints, finger] }));
  expect(hands.pose?.soleLift).toBe(0.4);
  expect(hands.position).toEqual(opened.position);
  const half = edit(hands, current => ({ ...current, weight: 0.5 }));
  expect(half.position[1]).toBeCloseTo(actor.position[1] + 0.2 * actor.scale[1], 8);
  const off = edit(half, current => ({ ...current, enabled: false }));
  expect(off.position[1]).toBeCloseTo(actor.position[1], 8);
  expect(off.pose?.soleLift).toBe(0.4);
  const back = edit(off, current => ({ ...current, enabled: true, weight: 1 }));
  expect(back.position[1]).toBeCloseTo(jump.position[1], 8);
  const tilted = edit(back, current => ({ joints: [...current.joints, joint("Hips")] }));
  controller.applyFromRestPose(tilted.pose);
  root.updateMatrixWorld(true);
  const bottom = tilted.position[1] + tilted.scale[1] * measureStageWebtoonSoleY(skin);
  controller.restoreRestPose();
  root.updateMatrixWorld(true);
  expect(bottom).toBeCloseTo(floor + 0.4 * actor.scale[1], 6);
  const stand = stageBodyPosePatch(controller.joints, [arm]);
  const grounded = edit(tilted, stand);
  expect(grounded.pose?.joints.some(item => item.jointKey === finger.jointKey)).toBe(true);
  expect(planBgCustomModelPoseUpdate([grounded], grounded.id, stand, cache)).toBeNull();
  for (const model of [grounded, edit(tilted, { joints: [] }), edit(tilted, DEFAULT_STUDIO_BG3D_POSE_LAYER), edit(tilted, null)]) {
    expect(model.pose?.soleLift).toBeUndefined();
    expect(model.position[1]).toBeCloseTo(actor.position[1], 6);
    expect(model.position[0]).toBe(actor.position[0]);
    expect(model.position[2]).toBe(actor.position[2]);
  }
});
