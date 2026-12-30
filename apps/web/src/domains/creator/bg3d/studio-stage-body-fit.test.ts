import { Box3, Group, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";
import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { parseStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { asset, bouquet, cup, inspect, phone, setup } from "./studio-stage-grip.test-fixture";
import { commitStageHandProp, planStageGripRelease } from "./studio-stage-hand-prop";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const long = { shoulderRatio: 1.12, torsoRatio: 1.02, armRatio: 1.06, legRatio: 1.14, headScale: 0.89 };
const compact = { shoulderRatio: 0.9, torsoRatio: 0.92, armRatio: 0.9, legRatio: 0.88, headScale: 1.28 };

function measure(root: Object3D, model: BgCustomModelInstance) {
  const standingHeight = new Box3().setFromObject(root, true).getSize(new Vector3()).y * model.scale[1];
  const copy = clone(root);
  const frame = new Group().add(copy);
  frame.scale.fromArray(model.scale);
  frame.position.fromArray(model.position);
  frame.rotation.set(...model.rotation);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
  frame.updateMatrixWorld(true);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("배역의 피부를 읽지 못했습니다.");
  return { standingHeight, sole: measureStageWebtoonSoleY(skin) };
}

it.each(["desktop", "mobile"] as const)("%s에서 두 손 소품·키·표정과 체형을 한 번에 기록하고 다시 연다", async profile => {
  const left = profile === "desktop" ? phone : bouquet;
  const { actor, prop, host, refs, request, original } = await setup(left, profile);
  const drink = await asset(cup, "drink");
  host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(drink.record.id, "webgl"), drink);
  const { root, record } = actor;
  prepareStageFaceOffsets(root, record.contentHash);
  actor.model.morph = { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.35 }] };
  const twin = { ...actor.model, id: "twin" };
  original.customModels.push(drink.model, twin);
  const first = measure(root, actor.model);
  expect(commitStageHandProp(host, request)).toBe(true);
  expect(commitStageHandProp(host, {
    ...request, hand: "right", assetId: cup, propId: drink.model.id, propModelId: drink.model.modelId,
  })).toBe(true);
  const previous = host.physicsRuntimeSourceRef.current;
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(previous));
  host.commitImmediateHistoryTransition.mockClear();
  host.replaceCanonicalDocumentState.mockClear();
  const change = { ...request, proportions: long, heightMeters: 1.86 };
  expect(commitStageBodyProportions(host, change)).toBe(true);
  const models = host.physicsRuntimeSourceRef.current.customModels;
  expect(models[3]).toBe(twin);
  expect(twin.bodyProportions).toBeUndefined();
  expect(models[0].bodyProportions).toEqual(long);
  expect(models[0].morph).toEqual(actor.model.morph);
  // 이미 같은 키와 비율인 요청은 오류나 추가 기록 없이 끝난다.
  expect(commitStageBodyProportions(host, change)).toBe(true);
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
  expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(previous.customModels);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(models);

  const items = [actor, prop, drink];
  const stored = adaptStudioBg3dRuntimeToDocument({
    baseDocument: original.document, customModels: models, primitives: [],
    attachmentByStorageModelId: new Map(items.map(item => [item.record.id, item.attachment])),
  });
  expect(stored.diagnostics).toEqual([]);
  const document = parseStudioBg3dSceneDocument(stored.serialized);
  if (!document) throw new Error("배역을 저장할 수 없어요.");
  const reopened = hydrateStudioBg3dDocumentToRuntime({
    document, storageModelIdByAttachmentId: new Map(items.map(item => [item.attachment.id, item.record.id])),
  });
  expect(reopened.diagnostics).toEqual([]);
  const [person, item, coffee] = reopened.customModels;
  const changed = stageBodyRig(root, record.contentHash, person.bodyProportions);
  if (!changed) throw new Error("체형을 다시 만들 수 없어요.");
  expect(changed).not.toBe(root);
  const result = measure(changed, person);
  expect(result.standingHeight).toBeCloseTo(1.86, 5);
  expect(result.sole).toBeCloseTo(first.sole, 5);
  expect(measure(root, actor.model)).toEqual(first);
  inspect(changed, person, item, "left", left);
  inspect(changed, person, coffee, "right", cup);
  for (const [held, source] of [[item, prop], [coffee, drink]] as const) {
    expect(held.scale[0] * person.scale[0] * source.normalizationScale).toBeCloseTo(1);
    expect(planStageGripRelease(host, held.id)?.[1].parentId).toBeNull();
  }
});

it.each(["seoyun", "wonjae"] as const)("%s에서 자유 포즈와 발밑 높이를 지키며 비율만 바꾸고 복원한다", async name => {
  const { host, request } = await setup(phone, "mobile");
  const { current } = host.physicsRuntimeSourceRef;
  const item = await asset(webtoonStageModel(name, "mobile"), request.actorModelId);
  const { model, root, record } = item;
  model.id = request.actorId;
  model.position = [0.5, 0.34, 2.8];
  model.rotation = [0, -0.72, 0];
  const leg = createStudioBg3dThreePoseController(root).joints.find(joint => joint.name.endsWith("RightUpLeg"));
  if (!leg) throw new Error("허벅지 관절이 없어요.");
  model.pose = { enabled: true, weight: 0.84, joints: [{ jointKey: leg.key, rotationOffset: [Math.sin(0.2), 0, 0, Math.cos(0.2)] }] };
  current.customModels = [model];
  host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(record.id, "webgl"), item);
  const base = measure(root, model);
  for (const proportions of [compact, long, null]) {
    expect(commitStageBodyProportions(host, { ...request, proportions })).toBe(true);
    const next = host.physicsRuntimeSourceRef.current.customModels[0];
    const rig = stageBodyRig(root, record.contentHash, next.bodyProportions);
    if (!rig) throw new Error("바꾼 골격을 찾을 수 없어요.");
    const result = measure(rig, next);
    expect(result.sole).toBeCloseTo(base.sole, 6);
    expect(result.standingHeight).toBeCloseTo(base.standingHeight, 6);
    expect(next.position[0]).toBe(0.5);
    expect(next.position[2]).toBe(2.8);
    expect(next.pose?.weight).toBe(0.84);
    expect(next.pose?.joints[0].jointKey).toBe(leg.key);
    expect(next.bodyProportions).toEqual(proportions ?? undefined);
  }
});

it.each(["desktop", "mobile"] as const)("%s 서윤의 오른손에 휴대폰을 쥔 채 작은 체형으로 바꾸고 팔을 조절한다", async profile => {
  const { host, request } = await setup(phone, profile);
  const { current } = host.physicsRuntimeSourceRef;
  const item = await asset(webtoonStageModel("seoyun", profile), request.actorModelId);
  item.model.id = request.actorId;
  current.customModels[0] = item.model;
  host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(item.record.id, "webgl"), item);
  expect(commitStageHandProp(host, { ...request, hand: "right" })).toBe(true);
  const adjustments = [{ proportions: compact, heightMeters: 1.45 }, { proportions: { ...compact, armRatio: profile === "desktop" ? 1.12 : 1.01 } }];
  for (const step of adjustments) {
    expect(commitStageBodyProportions(host, { ...request, ...step })).toBe(true);
    const [actor, prop] = host.physicsRuntimeSourceRef.current.customModels;
    const rig = stageBodyRig(item.root, item.record.contentHash, actor.bodyProportions);
    if (!rig) throw new Error("서윤의 체형이 없습니다.");
    expect(measure(rig, actor).standingHeight).toBeCloseTo(1.45, 6);
    inspect(rig, actor, prop, "right", phone);
  }
});

it("잠근 손과 숨긴 소품·잘못된 키·다른 원본에는 변경 기록을 만들지 않는다", async () => {
  const { host, request } = await setup(phone, "mobile");
  expect(commitStageHandProp(host, request)).toBe(true);
  const { current } = host.physicsRuntimeSourceRef;
  const [actor, prop] = current.customModels;
  const change = { ...request, proportions: compact };
  host.commitImmediateHistoryTransition.mockClear();
  host.replaceCanonicalDocumentState.mockClear();
  for (const heightMeters of [NaN, 0, 0.99, 2.21, Infinity]) {
    expect(commitStageBodyProportions(host, { ...change, heightMeters })).toBe(false);
  }
  expect(commitStageBodyProportions(host, { ...change, actorModelId: request.propModelId })).toBe(false);
  expect(commitStageBodyProportions(host, { ...change, proportions: { ...DEFAULT_STAGE_BODY_PROPORTIONS, armRatio: 4 } })).toBe(false);
  expect(commitStageBodyProportions({ ...host, blocked: true }, change)).toBe(false);
  expect(commitStageBodyProportions({ ...host, effectivelyVisibleLayerIds: new Set([actor.id]) }, change)).toBe(false);
  for (const edits of [
    [actor, { ...prop, locked: true }], [actor, { ...prop, visible: false }],
    [{ ...actor, locked: true }, prop], [{ ...actor, linkedSourceId: "drawing" }, prop],
    [{ ...actor, scale: [1, 1.01, 1] as [number, number, number] }, prop],
  ]) {
    current.customModels = edits;
    expect(commitStageBodyProportions(host, change)).toBe(false);
    expect(current.customModels).toBe(edits);
  }
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
});
