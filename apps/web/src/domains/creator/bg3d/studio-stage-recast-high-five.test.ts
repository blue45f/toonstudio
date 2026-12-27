import { Euler, Vector3, type Object3D } from "three";
import { expect, it } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import { normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { planStagePairedPalms, stagePalmRig } from "./studio-stage-paired-palm";
import { planStageRecast } from "./studio-stage-recast";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { dressStageDrawing } from "./studio-stage-recast-anchor";
import { captureStageRecast, stageRecastPartner } from "./studio-stage-recast-target";

async function loadHero(name: "서연" | "도윤") {
  const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-" + (name === "서연" ? "female" : "male"));
  if (!entry) throw new Error("기본 배역을 찾지 못했습니다.");
  return { ...await loadStageMesh(entry.assetUrl), entry };
}

async function load(name: "sian" | "hyeon" | "eunha" | "서연" | "도윤") {
  const { root, entry } = name === "서연" || name === "도윤" ? await loadHero(name)
    : await loadStageActor(name, name === "eunha" ? "mobile" : "desktop");
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const record = { id: "loaded-" + entry.id, contentHash: `sha256:${entry.sha256}` as const, byteSize: entry.byteLength };
  const cached = { root, normalizationScale, record, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    joints: collectStudioBg3dThreeJoints(root) };
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0), cached, undefined,
    { classification: "character", ...(entry.kind === "vrm-character" ? { relaxedPose: true } : { poseId: "relaxed-stand" as const }),
      heightMeters: entry.defaultHeightMeters ?? undefined });
  const glb = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + entry.id, name: entry.id + ".glb", source: "local-library",
    byteSize: record.byteSize, hash: record.contentHash, mime: STUDIO_BG3D_GLB_MIME,
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!glb) throw new Error("배역 첨부를 만들지 못했습니다.");
  const file = withStudioGeneric3dWorkflowMetadata(glb, { classification: "character", sourceFormat: "glb" });
  return { model, cached, root, entry, file, id: record.id, contentHash: record.contentHash };
}

function handPoints(root: Object3D, model: BgCustomModelInstance, side: "left" | "right") {
  const rig = stagePalmRig(root);
  if (!rig) throw new Error("손의 스킨을 읽을 수 없습니다.");
  rig.apply(model.pose);
  const scale = new Vector3(...model.scale), rotation = new Euler(...model.rotation), position = new Vector3(...model.position);
  const wrist = rig.bone(side === "right" ? "RightHand" : "LeftHand").getWorldPosition(new Vector3());
  return rig.vertices[side].flatMap(index => {
    const point = rig.skin.getVertexPosition(index, new Vector3()).applyMatrix4(rig.skin.matrixWorld);
    if ((point.y - wrist.y) * scale.y < 0.02) return [];
    return [point.multiply(scale).applyEuler(rotation).add(position)];
  });
}

async function setup(start: "standing" | "drawing" | "switched" | "투샷" | "혼합" = "standing", reversed = false) {
  const [a, b, to] = await Promise.all([
    load(start === "투샷" ? reversed ? "도윤" : "서연" : "sian"),
    load(start === "투샷" ? reversed ? "서연" : "도윤" : start === "혼합" ? "서연" : "hyeon"), load("eunha"),
  ]);
  const free = stageHandRig(a.cached.joints, "left", true);
  if (!free) throw new Error("왼손을 찾지 못했습니다.");
  if (start === "drawing") {
    const source = await loadStageDrawing("lead", "calm");
    const dressed = dressStageDrawing(source.model, a.model, source.cached.root, a.root, source.drawing, a.file.hash, a.entry.labelKo);
    if (!dressed) throw new Error("인형에 시안 배역을 입히지 못했습니다.");
    a.model = dressed;
  } else if (start === "switched") {
    const initial = planStagePairedPalms([{ ...a, hand: "left" }, { ...b, hand: "right" }], [2, -1], 0.73);
    if (!initial) throw new Error("처음 맞댈 손을 찾지 못했습니다.");
    [a.model, b.model] = initial;
  } else if (!reversed) {
    const fingers = free.pose(STAGE_VICTORY_HAND);
    expect(fingers).toHaveLength(15);
    a.model = applyBgCustomModelPoseUpdate(a.model, { joints: fingers });
  }
  a.model.name = "우리 반 반장";
  const first = { ...a, hand: "right" } as const, second = { ...b, hand: "left" } as const;
  const pair = planStagePairedPalms(reversed ? [second, first] : [first, second], [2, -1], 0.73);
  if (!pair) throw new Error("하이파이브 자세를 만들지 못했습니다.");
  const customModels = reopenStageActors(reversed ? [pair[1], pair[0]] : pair, [a.entry, b.entry]);
  const [actor, partner] = customModels;
  const files = new Map([a, b].map(item => [item.id, item.file]));
  const attachments = new Map(files).set(to.id, to.file);
  const storageIds = new Map([...attachments].map(([id, file]) => [file.id, id]));
  const saved = adaptStudioBg3dRuntimeToDocument({ customModels, primitives: [], attachmentByStorageModelId: files });
  const current = { customModels, primitives: [], document: saved.document };
  const ctx = {
    selectedIdsRef: { current: new Set([actor.id]) }, selectedCustomModel: actor,
    physicsRuntimeSourceRef: { current }, attachmentByStorageModelIdRef: { current: files },
    modelRootCacheRef: { current: new Map([a, b, to].map(item => [studioBg3dModelCacheKey(item.id, "webgl"), item.cached])) },
    genericModelClassifications: new Map([a, b].map(item => [item.id, "character" as const])),
    beginStageImport: () => null,
  };
  const highFivePartner = stageRecastPartner(ctx, actor.id);
  if (!highFivePartner) throw new Error("하이파이브 상대를 찾지 못했습니다.");
  const request = { replaceActorId: actor.id, highFivePartner, entry: to.entry };
  const incoming = { ...to.model, modelId: to.id };
  const plan = () => {
    const target = captureStageRecast(ctx, request);
    if (!target) throw new Error("교체 대상이 없습니다.");
    return planStageRecast(ctx, target, [incoming], attachments, storageIds);
  };
  return { ctx, request, current, actor, partner, a, b, to, storageIds, plan };
}

it.each([
  { start: "standing", reversed: false },
  { start: "standing", reversed: true },
  { start: "drawing", reversed: false },
  { start: "switched", reversed: false },
  { start: "투샷", reversed: false },
  { start: "투샷", reversed: true },
  { start: "혼합", reversed: false },
] as const)("저장한 첫 배역을 모바일 은하로 바꾸며 두 손을 맞추고 함께 되돌린다 · $start 둘째 자리 $reversed", async ({ start, reversed }) => {
  const { current, actor, partner, a, b, to, storageIds, plan } = await setup(start, reversed);
  const prior = createStudioBg3dHistorySnapshot(current);
  const raised = highFiveShoulder(a.cached.joints, actor.pose?.joints ?? []);
  expect(raised?.key).toBe(a.cached.joints.find(joint => joint.name.endsWith("RightShoulder"))?.key);
  expect(transferStageActorPose(actor.pose, a.root, to.root)).toBeNull();
  const result = plan();
  if (!result) throw new Error("하이파이브 교체 계획이 없습니다.");
  const [cast, other] = result.customModels;
  expect(cast).toMatchObject({ id: actor.id, modelId: to.id, name: actor.name });
  expect(other).toMatchObject({ id: partner.id, modelId: partner.modelId });
  expect(other.rotation[1]).toBeCloseTo(partner.rotation[1], 10);
  expect(result.document.camera).toEqual(current.document.camera);
  const reopened = hydrateStudioBg3dDocumentToRuntime({ document: result.document, storageModelIdByAttachmentId: storageIds });
  expect(reopened.diagnostics).toEqual([]);
  expect(reopened.customModels.map(item => item.pose)).toEqual([cast.pose, other.pose]);
  const free = stageHandRig(to.cached.joints, "left", true);
  if (!free) throw new Error("은하의 왼손이 없습니다.");
  if (!reversed && (start === "standing" || start === "투샷" || start === "혼합")) expect(readStageHand(free, cast.pose?.joints ?? []).values).toMatchObject(STAGE_VICTORY_HAND);
  if (start === "switched") {
    const direct = planStagePairedPalms([{ ...to, hand: "left" }, { ...b, hand: "right" }], [2, -1], 0.73);
    if (!direct) throw new Error("은하의 왼손 하이파이브가 필요합니다.");
    const fingers = (model: BgCustomModelInstance) => model.pose?.joints.filter(turn => free.keys.includes(turn.jointKey));
    expect(fingers(cast)).toHaveLength(15);
    expect(fingers(cast)).toEqual(fingers(direct[0]));
  }
  const left = handPoints(to.root, reopened.customModels[0], "right");
  const right = handPoints(b.root, reopened.customModels[1], "left");
  let closest = Infinity;
  for (const p of left) for (const q of right) closest = Math.min(closest, p.distanceToSquared(q));
  expect(Math.sqrt(closest)).toBeLessThan(0.01);
  const solved = planStagePairedPalms([
    { model: cast, root: to.root, hand: "right", contentHash: to.contentHash },
    { model: other, root: b.root, hand: "left", contentHash: b.contentHash },
  ], [2, -1], reversed ? 0.73 + Math.PI : 0.73);
  expect(solved?.map(item => item.pose)).toEqual([cast.pose, other.pose]);
  result.customModels.forEach((model, i) => model.position.forEach((value, j) =>
    expect(value).toBeCloseTo(solved?.[i].position[j] ?? NaN, 8)));
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, prior);
  commitStudioBg3dHistoryTransition(refs, { before: prior, after: createStudioBg3dHistorySnapshot({
    primitives: [], customModels: result.customModels, document: result.document,
  }), commandId: result.command.commandId });
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toEqual(prior);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(result.customModels);
  expect(current.customModels).toEqual(prior.customModels);
});

it("인형에서 옮긴 쇄골을 한쪽만 조절해도 양쪽 모두 원래대로 쓴다", async () => {
  const { a, b } = await setup("drawing");
  const keys = new Set(a.cached.joints.filter(joint => joint.name.endsWith("Shoulder")).map(joint => joint.key));
  const original = a.model.pose?.joints.filter(turn => keys.has(turn.jointKey));
  if (!original || original.length !== 2) throw new Error("인형의 양쪽 쇄골이 필요합니다.");
  const model = applyBgCustomModelPoseUpdate(a.model, { joints: original.map((turn, i) => i ? turn
    : { ...turn, rotationOffset: [0, Math.sin(0.01), 0, Math.cos(0.01)] }) });
  const solved = planStagePairedPalms([{ ...a, model, hand: "right" }, { ...b, hand: "left" }], [2, -1], 0.73);
  expect(solved?.[0].pose?.joints.filter(turn => keys.has(turn.jointKey))).toEqual(model.pose?.joints);
  expect(highFiveShoulder(a.cached.joints, solved?.[0].pose?.joints ?? [])).toBeNull();
});

it("맞댄 손가락·시선·팔·한 사람의 위치를 직접 편집하면 두 배역 모두 보존한다", async () => {
  const { a, b, actor, partner, current, plan } = await setup("switched");
  for (const [source, model, name] of [
    [a, actor, "RightHandIndex1"], [a, actor, "LeftHandIndex1"], [b, partner, "Head"], [a, actor, "LeftArm"],
  ] as const) {
    const key = source.cached.joints.find(joint => joint.name.endsWith(name))?.key;
    const pose = model.pose;
    if (!pose?.joints.some(joint => joint.jointKey === key)) throw new Error("편집할 관절이 없습니다.");
    model.pose = { ...pose, joints: pose.joints.map(joint => joint.jointKey !== key ? joint
      : { jointKey: joint.jointKey, rotationOffset: [0, Math.sin(0.17), 0, Math.cos(0.17)] }) };
    const prior = createStudioBg3dHistorySnapshot(current);
    expect(plan).toThrow("배역을 바꾸지 못했어요");
    expect(current.customModels).toEqual(prior.customModels);
    model.pose = pose;
  }
  partner.position[0] += 0.03;
  expect(plan).toThrow("배역을 바꾸지 못했어요");
});

it("두 쌍 중 보이는 한 쌍만 바꾸고 받는 동안 다른 쌍이 나타나면 중단한다", async () => {
  const { ctx, actor, partner, request, current, plan } = await setup();
  const hidden = [actor, partner].map((model, i) => ({ ...model, id: "hidden-" + i, visible: false }));
  current.customModels.push(...hidden);
  const saved = structuredClone(hidden);
  const target = captureStageRecast(ctx, request);
  expect(target?.isCurrent()).toBe(true);
  expect(plan()?.customModels.slice(2)).toEqual(saved);
  expect(hidden).toEqual(saved);
  hidden[0].visible = true;
  expect(target?.isCurrent()).toBe(false);
  expect(captureStageRecast(ctx, request)).toBeNull();
  const layers = new Set([actor.id, partner.id]);
  const nested = { ...ctx, effectivelyVisibleLayerIds: layers };
  const visible = captureStageRecast(nested, request);
  expect(visible?.isCurrent()).toBe(true);
  layers.delete(partner.id);
  expect(visible?.isCurrent()).toBe(false);
  expect(stageRecastPartner(nested, actor.id)).toBeUndefined();
  layers.add(partner.id);
  current.customModels.push({ ...partner, visible: false });
  expect(stageRecastPartner(nested, actor.id)).toBeUndefined();
});

it("다운로드 중 상대역이 편집되거나 숨겨지거나 교체되면 요청을 폐기한다", async () => {
  const { ctx, actor, partner, request, current } = await setup();
  const target = captureStageRecast(ctx, request);
  expect(target?.targets).toEqual([{ instanceId: actor.id, modelId: actor.modelId }]);
  expect(target?.isCurrent()).toBe(true);
  const files = ctx.attachmentByStorageModelIdRef.current;
  const previous = files.get(partner.modelId);
  if (!previous) throw new Error("상대역의 원본 첨부가 없습니다.");
  files.set(partner.modelId, { ...previous, id: "changed-id" });
  expect(target?.isCurrent()).toBe(false);
  files.set(partner.modelId, previous);
  const prop = createBgCustomModelInstance("phone", 2);
  current.customModels.push({ ...prop, parentId: partner.id, handGrip: { side: "right", before: [] } });
  expect(target?.isCurrent()).toBe(false);
  expect(captureStageRecast(ctx, request)).toBeNull();
  current.customModels.pop();
  partner.name = "새 이름";
  expect(target?.isCurrent()).toBe(false);
  partner.locked = true;
  expect(captureStageRecast(ctx, request)).toBeNull();
  partner.locked = false;
  partner.visible = false;
  expect(captureStageRecast(ctx, request)).toBeNull();
  partner.visible = true;
  current.customModels.push({ ...partner, id: "third" });
  expect(captureStageRecast(ctx, request)).toBeNull();
});
