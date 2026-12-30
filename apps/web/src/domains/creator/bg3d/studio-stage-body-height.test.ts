import { Box3, Group, SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it, vi } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import {
  applySelectedCharacterHeightMeters, measureStageActorHeight, type StudioStageSpawnerHostLike,
} from "./studio-stage-actor-spawner";
import { commitStageBodyProportions, type StageBodyFitRequest } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { phone, setup } from "./studio-stage-grip.test-fixture";
import { commitStageHandProp } from "./studio-stage-hand-prop";
import { forgetStageModelFootprint, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { measureStageSeatSupport } from "./studio-stage-seat-support";

const proportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio: 1.1, headScale: 1.08, armRatio: 1.03 };

it.each(["desktop", "mobile"] as const)("%s에서 앉은 키 대신 현재 체형의 신장을 표시하고 손에 소품을 든 뒤에도 발밑을 지킨다", async profile => {
  const { actor, prop, request, original, host } = await setup(phone, profile);
  const { root, record } = actor;
  const joints = collectStudioBg3dThreeJoints(root);
  original.customModels[0] = placeStudioBg3dImportedModel(actor.model, { ...actor, joints }, undefined, {
    classification: "character", poseId: "chair-seated", heightMeters: 1.7, rotationYRadians: 0.83,
  });
  expect(commitStageBodyProportions(host, { ...request, proportions })).toBe(true);
  const selected = () => host.physicsRuntimeSourceRef.current.customModels[0];
  const rig = stageBodyRig(root, record.contentHash, selected().bodyProportions);
  if (!rig) throw new Error("체형을 반영한 기준 골격을 찾지 못했습니다.");
  const rest = new Box3().setFromObject(rig, true).getSize(new Vector3()).y;
  const drawing = clone(rig), frame = new Group().add(drawing);
  const controller = createStudioBg3dThreePoseController(drawing);
  function render() {
    const actor = selected();
    frame.position.fromArray(actor.position);
    frame.scale.fromArray(actor.scale);
    frame.rotation.set(...actor.rotation);
    controller.applyFromRestPose(actor.pose);
    frame.updateMatrixWorld(true);
    const seat = measureStageSeatSupport(frame);
    if (!seat) throw new Error("앉은 배역의 밑창을 찾지 못했습니다.");
    return seat.floorY;
  }
  const floor = render();
  const bounds = new Box3().setFromObject(frame, true);
  expect(bounds.max.y - bounds.min.y).toBeLessThan(1.6);
  rememberStageModelFootprint(frame, bounds, drawing, record.contentHash);
  const commit = vi.fn((change: StageBodyFitRequest) => commitStageBodyProportions(host, change));
  const transform = vi.fn();
  const editor: StudioStageSpawnerHostLike = {
    getSelectedCustomModel: selected, getCustomModels: () => host.physicsRuntimeSourceRef.current.customModels,
    selectedModelCacheEntry: actor, primitiveObjectsRef: { current: new Map([[selected().id, frame]]) },
    attachmentByStorageModelIdRef: { current: new Map([[record.id, actor.attachment]]) },
    commitStageBodyProportions: commit, updateCustomModelTransform: transform,
  };
  const [x, , z] = selected().position;
  function checkHeight(height: number) {
    const measurement = measureStageActorHeight(editor, selected());
    expect(measurement?.height).toBeCloseTo(height, 6);
    expect(measurement?.baseY).toBeCloseTo(floor, 6);
    expect(rest * selected().scale[1]).toBeCloseTo(height, 6);
    expect([selected().position[0], selected().position[2]]).toEqual([x, z]);
  }
  try {
    checkHeight(1.7);
    // 다시 그리기 전의 연속 입력은 직전 원고의 배율로 계산하고 이미 측정한 스킨은 다시 읽지 않는다.
    const reads = vi.spyOn(SkinnedMesh.prototype, "getVertexPosition");
    try {
      for (const height of [1.74, 1.78]) {
        expect(applySelectedCharacterHeightMeters(editor, height)).toBe(true);
        checkHeight(height);
      }
      expect(reads).not.toHaveBeenCalled();
    } finally {
      reads.mockRestore();
    }
    expect(render()).toBeCloseTo(floor, 6);
    expect(commitStageHandProp(host, request)).toBe(true);
    expect(applySelectedCharacterHeightMeters(editor, 1.8)).toBe(true);
    checkHeight(1.8);
    expect(render()).toBeCloseTo(floor, 6);
    const held = host.physicsRuntimeSourceRef.current.customModels[1];
    expect(held.parentId).toBe(selected().id);
    expect(held.handGrip?.side).toBe("left");
    expect(held.scale[0] * selected().scale[0] * prop.normalizationScale).toBeCloseTo(1, 6);
    expect(commit).toHaveBeenCalledTimes(3);
    expect(commit).toHaveBeenLastCalledWith({ actorId: selected().id, actorModelId: record.id, proportions, heightMeters: 1.8 });
    expect(transform).not.toHaveBeenCalled();
  } finally {
    forgetStageModelFootprint(frame);
  }
});

it("배역의 신장 명령이 없거나 거부된 경우와 원본·부모·배율이 맞지 않는 경우에 일반 변환으로 우회하지 않는다", async () => {
  const { actor } = await setup(phone, "mobile");
  const { model, record } = actor;
  const group = new Group().add(clone(actor.root));
  const transform = vi.fn();
  const commit = vi.fn<(change: StageBodyFitRequest) => boolean>().mockReturnValue(false);
  const editor: StudioStageSpawnerHostLike = {
    selectedCustomModel: model, selectedModelCacheEntry: actor, updateCustomModelTransform: transform,
    primitiveObjectsRef: { current: new Map([[model.id, group]]) },
    attachmentByStorageModelIdRef: { current: new Map([[record.id, actor.attachment]]) },
  };
  expect(applySelectedCharacterHeightMeters(editor, 1.7)).toBe(false);
  const guarded = { ...editor, commitStageBodyProportions: commit };
  expect(applySelectedCharacterHeightMeters(guarded, 1.7)).toBe(false);
  expect(commit).toHaveBeenCalledExactlyOnceWith({ actorId: model.id, actorModelId: record.id, proportions: null, heightMeters: 1.7 });
  commit.mockClear();
  const wrong = { ...actor, record: { ...record, id: "another" } };
  expect(applySelectedCharacterHeightMeters({ ...guarded, selectedModelCacheEntry: wrong }, 1.7)).toBe(false);
  expect(applySelectedCharacterHeightMeters({ ...guarded, selectedModelCacheEntry: null }, 1.7)).toBe(false);
  expect(applySelectedCharacterHeightMeters({
    ...guarded, selectedModelCacheEntry: null, attachmentByStorageModelIdRef: undefined, modelLibrary: [record],
  }, 1.7)).toBe(false);
  for (const patch of [{ parentId: "group" }, { scale: [1, 1.2, 1] as const }, { locked: true }]) {
    expect(applySelectedCharacterHeightMeters({ ...guarded, selectedCustomModel: { ...model, ...patch } }, 1.7)).toBe(false);
  }
  const parent = new Group().add(group);
  parent.scale.set(1, 1.2, 1);
  expect(applySelectedCharacterHeightMeters(guarded, 1.7)).toBe(false);
  expect(commit).not.toHaveBeenCalled();
  expect(transform).not.toHaveBeenCalled();
  parent.scale.setScalar(1);
  commit.mockReturnValue(true);
  for (const [requested, target] of [[0.99, 1], [2.21, 2.2]] as const) {
    expect(applySelectedCharacterHeightMeters({ ...guarded, updateCustomModelTransform: undefined }, requested)).toBe(true);
    expect(commit).toHaveBeenLastCalledWith({ actorId: model.id, actorModelId: record.id, proportions: null, heightMeters: target });
  }
  expect(commit).toHaveBeenCalledTimes(2);
});
