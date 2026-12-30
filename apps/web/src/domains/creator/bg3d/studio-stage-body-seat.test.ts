import { Box3, Group, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER, DEFAULT_STUDIO_BG3D_MORPH_LAYER } from "./studio-bg3d-scene-document";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { stageCafeSeatStatus } from "./studio-stage-cafe-seating";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { asset, phone, setup } from "./studio-stage-grip.test-fixture";
import { commitStageHandProp } from "./studio-stage-hand-prop";
import { measureStageCafeFixture } from "./studio-stage-seat-fixtures";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const proportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio: 1.05, torsoRatio: 0.98, armRatio: 1.04 };

function frame(root: Object3D, model: BgCustomModelInstance) {
  const copy = clone(root);
  if (model.pose) createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  const group = new Group().add(copy);
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  group.updateMatrixWorld(true);
  return group;
}

function seat(root: Object3D, model: BgCustomModelInstance) {
  const support = measureStageSeatSupport(frame(root, model));
  if (!support) throw new Error("앉은 배역의 밑창과 좌판을 읽지 못했습니다.");
  return support;
}

async function seated(profile: "desktop" | "mobile", heightMeters = 1.7) {
  const { actor, host, original, request } = await setup(phone, profile);
  const stool = await asset(webtoonStageModel("linden-stool", profile), "stool");
  prepareStageFaceOffsets(actor.root, actor.record.contentHash);
  const joints = collectStudioBg3dThreeJoints(actor.root);
  const person = placeStudioBg3dImportedModel(actor.model, { ...actor, joints }, undefined, {
    classification: "character", poseId: "chair-seated", heightMeters, rotationYRadians: actor.model.rotation[1],
  });
  const before = seat(actor.root, person);
  const chair = placeStudioBg3dImportedModel(stool.model, { ...stool, joints: [] }, undefined, {
    classification: "prop", heightMeters: before.center[1] - before.floorY,
    position: [before.center[0], before.floorY, before.center[2]], rotationYRadians: before.rotationY,
  });
  const fixed = measureStageCafeFixture("linden-stool", frame(stool.root, chair));
  if (!fixed) throw new Error("스툴의 실제 높이를 읽지 못했습니다.");
  expect(stageCafeSeatStatus(before, fixed)).toBe("present");
  expect(before.floorY).toBeGreaterThan(0.3);
  original.customModels[0] = person;
  original.customModels.push(chair);
  host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(stool.record.id, "webgl"), stool);
  return { actor, person, host, request, before, fixed, joints };
}

it.each(["desktop", "mobile"] as const)("%s에서 빈 레이어와 꺼 둔 편집값을 지키며 같은 스툴에 앉은 체형을 바꾸고 복원한다", async profile => {
  const { actor, person, host, request, before, fixed, joints } = await seated(profile);
  const head = joints.find(joint => joint.name.endsWith("Head"));
  if (!head) throw new Error("머리 관절이 없습니다.");
  person.morph = profile === "desktop" ? DEFAULT_STUDIO_BG3D_MORPH_LAYER : {
    enabled: false, weight: 0.6, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.4 }],
  };
  person.constraints = profile === "desktop" ? DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER : {
    enabled: false, aims: [{ jointKey: head.key, axis: "+z", target: [1, 2, 3], weight: 0.7 }], twoBoneIks: [],
  };
  const [initial, phoneModel, stool] = structuredClone(host.physicsRuntimeSourceRef.current.customModels);
  for (const shape of [proportions, null]) {
    expect(commitStageBodyProportions(host, { ...request, proportions: shape })).toBe(true);
    const [next, item, chair] = host.physicsRuntimeSourceRef.current.customModels;
    expect([item, chair]).toEqual([phoneModel, stool]);
    expect(next.bodyProportions).toEqual(shape ?? undefined);
    expect(next.morph).toEqual(initial.morph);
    expect(next.constraints).toEqual(initial.constraints);
    const rig = stageBodyRig(actor.root, actor.record.contentHash, next.bodyProportions);
    if (!rig) throw new Error("체형을 반영한 골격을 읽지 못했습니다.");
    const after = seat(rig, next);
    expect(new Box3().setFromObject(rig, true).getSize(new Vector3()).y * next.scale[1]).toBeCloseTo(1.7, 5);
    expect(after.floorY).toBeCloseTo(before.floorY, 6);
    expect(after.center[0]).toBeCloseTo(before.center[0], 6);
    expect(after.center[2]).toBeCloseTo(before.center[2], 6);
    expect(Math.abs(after.center[1] - fixed.position[1] - fixed.heightMeters)).toBeLessThan(0.008);
    expect(stageCafeSeatStatus(after, fixed)).toBe("present");
  }
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
  expect(person).toEqual(initial);
  if (profile === "mobile") {
    const live = host.physicsRuntimeSourceRef.current;
    const [restored] = live.customModels;
    restored.constraints = { ...person.constraints, enabled: true };
    expect(commitStageBodyProportions(host, { ...request, proportions })).toBe(false);
    expect(host.physicsRuntimeSourceRef.current).toBe(live);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
  }
});

it("옆에 스툴이 있어도 서 있는 배역의 빈 모프와 제약을 지키고 제자리에서 체형을 바꾼다", async () => {
  const { actor, host, request, joints } = await seated("mobile");
  const person = placeStudioBg3dImportedModel(actor.model, { ...actor, joints }, undefined, {
    classification: "character", poseId: "relaxed-stand", position: [4, 0.45, -1.4], rotationYRadians: 0.83,
  });
  person.morph = DEFAULT_STUDIO_BG3D_MORPH_LAYER;
  person.constraints = DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER;
  host.physicsRuntimeSourceRef.current.customModels[0] = person;
  const sole = (model: BgCustomModelInstance) => {
    const root = stageBodyRig(actor.root, actor.record.contentHash, model.bodyProportions);
    const skin = root && findStageWebtoonSkin(frame(root, model));
    if (!skin) throw new Error("서 있는 배역의 발을 읽지 못했습니다.");
    return measureStageWebtoonSoleY(skin);
  };
  const floor = sole(person);
  expect(commitStageBodyProportions(host, { ...request, proportions })).toBe(true);
  const [next] = host.physicsRuntimeSourceRef.current.customModels;
  expect(next).toMatchObject({ bodyProportions: proportions, morph: person.morph, constraints: person.constraints });
  expect(next.position[0]).toBe(person.position[0]);
  expect(next.position[2]).toBe(person.position[2]);
  expect(sole(next)).toBeCloseTo(floor, 6);
});

it("허용 범위 안의 키라도 좌판에 맞출 수 없으면 손에 쥔 휴대폰과 인물, 의자, 이력을 그대로 둔다", async () => {
  const { host, request, before } = await seated("desktop", 1.45);
  expect(commitStageHandProp(host, request)).toBe(true);
  const previous = host.physicsRuntimeSourceRef.current;
  const models = structuredClone(previous.customModels);
  expect(models[1].handGrip?.side).toBe("left");
  // 같은 몸을 2.15m로 키우면 두 발을 고정했을 때 좌판까지의 차이가 보정 한도 12cm를 넘는다.
  expect((before.center[1] - before.floorY) * (2.15 / 1.45 - 1)).toBeGreaterThan(0.12);
  host.commitImmediateHistoryTransition.mockClear();
  host.replaceCanonicalDocumentState.mockClear();
  expect(commitStageBodyProportions(host, { ...request, proportions: null, heightMeters: 2.15 })).toBe(false);
  expect(host.physicsRuntimeSourceRef.current).toBe(previous);
  expect(previous.customModels).toEqual(models);
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
});

it("의자가 복구 중이면 앉아 있는 배역을 임의의 키로 바꾸지 않는다", async () => {
  const { actor, host, request } = await seated("desktop");
  const scene = host.physicsRuntimeSourceRef.current;
  const chair = scene.customModels[2];
  const key = studioBg3dModelCacheKey(chair.modelId, "webgl");
  const entry = host.modelRootCacheRef.current.get(key);
  if (!entry) throw new Error("의자 원본이 없습니다.");
  const current = new Map([actor, entry].map(item => [item.record.id, item.attachment]));
  const context = { ...host, attachmentByStorageModelIdRef: { current } };
  host.modelRootCacheRef.current.delete(key);
  const change = { ...request, proportions: null, heightMeters: 2.1 };
  expect(commitStageBodyProportions(context, change)).toBe(false);
  expect(host.physicsRuntimeSourceRef.current).toBe(scene);
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
});
