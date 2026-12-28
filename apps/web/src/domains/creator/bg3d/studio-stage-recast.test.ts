import { createHash } from "node:crypto";
import { Box3, Euler, Group, Quaternion, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it, vi } from "vitest";

import { createStudioBg3dImplicitMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, collectStudioBg3dThreeMorphTargets, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import {
  normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { commitStudioBg3dModelImport, commitWithStageModelBindings } from "./studio-bg3d-stage-import";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { stageModelContentKey } from "./studio-stage-dialogue-pair";
import { appendStageDialogueSequence } from "./studio-stage-dialogue-sequence";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { planStageRecast } from "./studio-stage-recast";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { captureStageRecast, type StageRecastCache } from "./studio-stage-recast-target";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

function attachment(record: { id: string; contentHash: string; byteSize: number }) {
  const file = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + record.id, name: record.id + ".glb", source: "local-library",
    byteSize: record.byteSize, hash: record.contentHash, mime: STUDIO_BG3D_GLB_MIME,
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!file) throw new Error("인물의 첨부를 만들지 못했습니다.");
  return withStudioGeneric3dWorkflowMetadata(file, { classification: "character", sourceFormat: "glb" });
}

async function setup(
  id: DrawingFigure["id"], name: WebtoonStageActor, profile: "desktop" | "mobile", expression: DrawingFigure["expression"],
) {
  const { model, cached, selection, drawing, bytes } = await loadStageDrawing(id, expression);
  const { root, entry } = await loadStageActor(name, profile);
  const record = { id: entry.id, contentHash: `sha256:${entry.sha256}` as const, byteSize: entry.byteLength };
  prepareStageFaceOffsets(root, record.contentHash);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const replacement = { root, record, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
  const pristine = collectStudioBg3dThreeJoints(root);
  const incoming = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { ...replacement, joints: pristine }, undefined, { classification: "character", poseId: "relaxed-stand" });
  incoming.name = entry.labelKo + " 2";
  const original = attachment(cached.record), destination = attachment(record);
  const files = new Map([[model.modelId, original]]);
  const storage = new Map([[original.id, model.modelId]]);
  const attachments = new Map(files).set(record.id, destination);
  const storageIds = new Map(storage).set(destination.id, record.id);
  const cache: StageRecastCache["modelRootCacheRef"]["current"] = new Map([cached, replacement].map(item =>
    [studioBg3dModelCacheKey(item.record.id, "webgl"), item] as const));
  const twin: typeof model = { ...model, id: "same-source", name: "같은 원본", position: [1, 0, 1] };
  if (id === "partner") model.name = "창가의 친구";
  model.rotation = profile === "desktop" ? [0, 1.18, 0] : [-0.05, -0.64, 0.13];
  const [x, y, z] = model.scale;
  model.scale = [0.95 * x, 1.12 * y, 1.07 * z];
  const customModels = [twin, model];
  const saved = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels, attachmentByStorageModelId: files });
  const camera = { ...saved.document.camera, fovDegrees: 37 };
  const document = appendStageDialogueSequence({ ...saved.document, camera }, {
    cameras: [camera, camera, camera], firstOnLeft: false, labels: ["함께", "왼쪽", "오른쪽"],
    actorKeys: [stageModelContentKey(model.id, original.hash), stageModelContentKey(twin.id, original.hash)],
  });
  if (!document) throw new Error("원고의 대화 구도가 없습니다.");
  const current = { primitives: [], customModels, document };
  const ctx = {
    ...selection, selectedIdsRef: { current: selection.selectedIds }, physicsRuntimeSourceRef: { current },
    modelRootCacheRef: { current: cache }, attachmentByStorageModelIdRef: { current: files },
    storageModelIdByAttachmentIdRef: { current: storage }, captureInFlightRef: { current: false },
    sceneRestoreAbortRef: { current: null }, destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
    beginStageImport: () => null,
  };
  const request = { replaceActorId: model.id, entry };
  const target = captureStageRecast(ctx, request);
  if (!target) throw new Error("선택한 인형에 배역을 입힐 수 없습니다.");
  const budget = () => stageImportScene(ctx, target, [{ classification: "character", poseId: "relaxed-stand" }]);
  const plan = () => planStageRecast(ctx, target, [incoming], attachments, storageIds);
  return { ctx, request, target, current, model, twin, cached, drawing, bytes, incoming, root, pristine,
    record, original, destination, attachments, storageIds, budget, plan };
}

it.each([
  { id: "lead", profile: "desktop", actor: "seoyun", expression: "smile", preset: "joy" },
  { id: "partner", profile: "mobile", actor: "sian", expression: "calm", preset: "neutral" },
  { id: "lead", profile: "mobile", actor: "hajun", expression: "angry", preset: "angry" },
  { id: "lead", profile: "desktop", actor: "minjun", expression: "sad", preset: "sorrow" },
  { id: "lead", profile: "mobile", actor: "hyeon", expression: "angry", preset: "neutral" },
  { id: "lead", profile: "desktop", actor: "eunha", expression: "surprise", preset: "neutral" },
] as const)("$profile에서 $id 인형에 $actor 배역과 $preset 표정을 입히고 한 번에 되돌린다", async ({ profile, id, actor, expression, preset }) => {
  const { ctx, current, model, twin, cached, drawing, bytes, incoming, root, pristine, record,
    original, destination, attachments, storageIds, budget, plan } = await setup(id, actor, profile, expression);
  const prior = createStudioBg3dHistorySnapshot(current);
  const interim = budget();
  expect(interim.customModels).toEqual([twin]);
  const next = plan();
  if (!next) throw new Error("배역을 입힌 결과가 없습니다.");
  const [same, cast] = next.customModels;
  expect(same).toBe(twin);
  expect(cast).toMatchObject({ id: model.id, modelId: record.id, name: id === "lead" ? incoming.name : model.name });
  expect(cast.pose?.enabled).toBe(true);
  expect(cast.pose).not.toEqual(incoming.pose);
  const face = resolveStageFaceSupport(collectStudioBg3dThreeMorphTargets(root), record.contentHash);
  const active = face.presets.find(item => item.preset.id === preset);
  expect((cast.morph?.targets ?? []).map(({ targetKey, weightOffset }) => ({ key: targetKey, weight: weightOffset })))
    .toEqual(active?.weights);

  // 저장한 관절을 새 복제본에 적용해 가로·깊이 중심, 실제 밑창, 기본 키와 원래 방향을 검산한다.
  const frame = new Group(), copy = clone(root);
  frame.position.set(...cast.position);
  frame.rotation.set(...cast.rotation);
  frame.scale.set(...cast.scale);
  frame.add(copy);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(cast.pose);
  frame.updateMatrixWorld(true);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("배역의 밑창을 읽을 수 없습니다.");
  const initial = new Box3().setFromObject(root, true);
  const center = initial.getCenter(new Vector3()).setY(initial.min.y).applyMatrix4(frame.matrixWorld);
  const placement = new Vector3(...drawing.floor).multiply(cached.root.scale).multiply(new Vector3(...model.scale))
    .applyEuler(new Euler(...model.rotation)).add(new Vector3(...model.position));
  expect(center.x).toBeCloseTo(placement.x, 7);
  expect(center.z).toBeCloseTo(placement.z, 7);
  expect(measureStageWebtoonSoleY(skin)).toBeCloseTo(placement.y, 7);
  expect((initial.max.y - initial.min.y) * cast.scale[1]).toBeCloseTo(drawing.heightM * cached.root.scale.y * model.scale[1], 8);
  expect(cast.scale[0] / cast.scale[2]).toBeCloseTo(model.scale[0] / model.scale[2], 8);
  const turn = new Quaternion().setFromEuler(new Euler(...model.rotation))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), drawing.yawRad));
  expect(turn.angleTo(frame.quaternion)).toBeLessThan(1e-6);
  if (profile === "desktop") expect(cast.rotation[1]).toBeCloseTo(model.rotation[1] + drawing.yawRad, 8);

  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, prior);
  const commit = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>((primitives, customModels, document, before, options) => {
    if (!before) throw new Error("배역 적용 전 장면이 필요합니다.");
    commitStudioBg3dHistoryTransition(refs, {
      before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
    });
  });
  const setSelectedIds = vi.fn();
  commitWithStageModelBindings(ctx, attachments, storageIds, () => commitStudioBg3dModelImport({
    commitImmediateHistoryTransition: commit, replaceCanonicalDocumentState: vi.fn(), setSelectedIds, setRefTick: vi.fn(),
  }, interim, [incoming], undefined, current, undefined, next));
  expect(setSelectedIds).toHaveBeenCalledExactlyOnceWith(new Set([model.id]));
  expect(commit).toHaveBeenCalledOnce();
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toEqual(prior);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(next.customModels);
  expect(current.customModels).toEqual(prior.customModels);
  expect(collectStudioBg3dThreeJoints(root)).toEqual(pristine);
  expect("sha256:" + createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(original.hash);
  expect(ctx.attachmentByStorageModelIdRef.current.get(model.modelId)).toBe(original);
  expect(ctx.attachmentByStorageModelIdRef.current.get(cast.modelId)).toBe(destination);

  const serialized = serializeStudioBg3dSceneDocument(next.document);
  const reopened = serialized && parseStudioBg3dSceneDocument(serialized);
  if (!reopened) throw new Error("교체한 원고를 다시 열지 못했습니다.");
  expect(reopened.camera).toEqual(prior.document.camera);
  expect(reopened.output).toEqual(prior.document.output);
  expect(reopened.nodes).toHaveLength(2);
  expect(reopened.shots).toHaveLength(3);
  for (const shot of reopened.shots ?? []) {
    expect(shot.dialogue?.actorKeys).toEqual([stageModelContentKey(model.id, destination.hash), stageModelContentKey(twin.id, original.hash)]);
  }
  const restored = hydrateStudioBg3dDocumentToRuntime({ document: reopened, storageModelIdByAttachmentId: storageIds });
  expect(restored.diagnostics).toEqual([]);
  expect(restored.customModels[1].pose).toEqual(cast.pose);
  expect(restored.customModels[1].morph).toEqual(cast.morph);
});

it("다운로드 사이의 선택 변경, 변형·페인트, 손상된 첨부와 잘못된 관절을 발견하면 원본과 연결을 유지한다", async () => {
  const { ctx, current, model, cached, target, request, original, destination, attachments, storageIds, budget, plan, root, record } =
    await setup("lead", "seoyun", "mobile", "smile");
  const before = createStudioBg3dHistorySnapshot(current);
  const selected = ctx.selectedIdsRef.current;
  ctx.selectedIdsRef.current = new Set(selected);
  expect(target.isCurrent()).toBe(false);
  expect(budget).toThrow(/배역/u);
  ctx.selectedIdsRef.current = selected;
  const doc = current.document;
  const definition = createStudioBg3dImplicitMaterialDefinition({ attachmentHash: original.hash, materialKey: "material:0" });
  current.document = { ...doc, materialEditing: { version: 1, definitions: [definition] } };
  expect(budget).toThrow(/재질 편집/u);
  current.document = doc;
  model.pose = { enabled: true, weight: 1, joints: [] };
  const posed = captureStageRecast(ctx, request);
  if (!posed) throw new Error("인형 선택을 읽지 못했습니다.");
  expect(() => stageImportScene(ctx, posed, [{ classification: "character", poseId: "relaxed-stand" }])).toThrow(/배역/u);
  delete model.pose;
  const { root: source } = cached;
  const extras = source.children[0].userData;
  source.children[0].userData = {};
  expect(budget).toThrow(/배역/u);
  expect(plan).toThrow(/배역/u);
  source.children[0].userData = extras;
  attachments.set(record.id, { ...destination, byteSize: 1 });
  expect(plan).toThrow(/배역/u);
  attachments.set(record.id, destination);
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("배역을 읽지 못했습니다.");
  skin.body.skeleton.bones.pop();
  expect(plan).toThrow(/배역/u);
  expect(() => commitWithStageModelBindings(ctx, attachments, storageIds, () => { throw new Error("기록 실패"); })).toThrow("기록 실패");
  expect(ctx.attachmentByStorageModelIdRef.current).toEqual(new Map([[model.modelId, original]]));
  expect(ctx.storageModelIdByAttachmentIdRef.current).toEqual(new Map([[original.id, model.modelId]]));
  expect(current.customModels).toEqual(before.customModels);
  expect(current.document).toEqual(before.document);
});
