import { Group, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { expect, it } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import {
  collectStudioBg3dThreeJoints, collectStudioBg3dThreeMorphTargets,
  createStudioBg3dThreeMorphController, createStudioBg3dThreePoseController,
} from "./studio-background-3d-rig";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import {
  normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  STUDIO_BG3D_GLB_MIME, type StudioBg3dMorphLayer,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { STUDIO_STAGE_VRM_CHARACTER_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { measureStageBackrestSeat, planStageBackrestSeat, stageBackrestSupportsBody } from "./studio-stage-backrest-seat";
import { stageBodyRig } from "./studio-stage-body-rig";
import { stageCafeSeatStatus } from "./studio-stage-cafe-seating";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { planStagePairedPalms } from "./studio-stage-paired-palm";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { planStageRecast } from "./studio-stage-recast";
import { readStageHeroExpression, transferStageRecastExpression } from "./studio-stage-recast-expression";
import { captureStageRecast, stageRecastActor, stageRecastPartner } from "./studio-stage-recast-target";
import { findStageWebtoonSkin, measureStageSeatSupport } from "./studio-stage-seat-support";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Model = BgCustomModelInstance;
type Morph = StudioBg3dMorphLayer;
const heroes = STUDIO_STAGE_VRM_CHARACTER_CATALOG.filter(entry => stageRecastActor("sha256:" + entry.sha256)?.kind === "vrm-character");

function preset(root: Object3D, hash: string, name: string): Morph {
  const source = resolveStageFaceSupport(collectStudioBg3dThreeMorphTargets(root), hash);
  const item = source.presets.find(candidate => candidate.preset.id === name);
  if (!item) throw new Error("표정이 없습니다. " + name);
  return { enabled: true, weight: 0.63, targets: item.weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight })) };
}

function features(root: Object3D, facialWeights: Record<string, number>): Morph {
  return { enabled: false, weight: 0, targets: collectStudioBg3dThreeMorphTargets(root).flatMap(({ key, name }) =>
    name in facialWeights ? [{ targetKey: key, weightOffset: facialWeights[name] }] : []) };
}

it.each(heroes)("$labelKo 원본의 5개 얼굴 메시에서 읽은 표정과 지원하는 배역만 연결한다", async entry => {
  expect(heroes).toHaveLength(8);
  const { root } = await loadStageMesh(entry.assetUrl);
  const hash = "sha256:" + entry.sha256;
  const source = collectStudioBg3dThreeMorphTargets(root);
  expect(source).toHaveLength(45);
  const smile = preset(root, hash, "joy"), anger = preset(root, hash, "angry"), sad = preset(root, hash, "sorrow");
  const surprise = preset(root, hash, "surprised");
  const manual = features(root, { "facs:mouthSmile": 0.35, "facs:browDown": 0.72 });
  expect([smile, anger, sad, surprise, manual].map(morph => morph.targets.length)).toEqual([10, 11, 10, 14, 6]);
  expect(readStageHeroExpression(surprise, source)).toMatchObject({ kind: "blocked", reason: "surprised" });
  for (const name of WEBTOON_STAGE_CAST) {
    for (const profile of ["desktop", "mobile"] as const) {
      const target = "sha256:" + webtoonStageModel(name, profile).sha256;
      const hasBrows = stageFaceMeasurements(target)?.hasBrows;
      const transfer = (layer: Morph) => transferStageRecastExpression(layer, root, { sourceHash: hash, targetHash: target });
      expect(transfer(smile)).toEqual({
        enabled: true, weight: smile.weight, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.95 }],
      });
      const sorrow = transfer(sad);
      expect(sorrow?.targets).toContainEqual({ targetKey: "mesh-0:target-1", weightOffset: 1 });
      expect(sorrow?.targets).toHaveLength(hasBrows ? 2 : 1);
      const firm = transfer(anger);
      if (hasBrows) {
        expect(firm?.targets).toContainEqual({ targetKey: "mesh-0:target-3", weightOffset: 0.92 });
        expect(firm?.targets).toContainEqual({
          targetKey: "mesh-0:target-1", weightOffset: name === "sian" || name === "hajun" ? 0.32 : 0.55,
        });
      } else expect(firm).toBeNull();
      expect(transfer(manual)).toEqual(hasBrows ? {
        enabled: false, weight: 0, targets: [
          { targetKey: "mesh-0:target-0", weightOffset: 0.35 }, { targetKey: "mesh-0:target-3", weightOffset: 0.72 },
        ],
      } : null);
    }
  }
});

async function load(entry: StudioStageActorCatalogEntry, poseId = "relaxed-stand") {
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  const record = { id: "stored-" + entry.id, contentHash: `sha256:${entry.sha256}` as const, byteSize: byteLength };
  prepareStageFaceOffsets(root, record.contentHash);
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const cached = { root, record, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    joints: collectStudioBg3dThreeJoints(root) };
  const classification: "prop" | "character" = entry.kind === "stage-prop" ? "prop" : "character";
  const base = createBgCustomModelInstance(record.id, 0);
  const model = classification === "prop" ? base : placeStudioBg3dImportedModel(base, cached, undefined, {
    classification, poseId, heightMeters: entry.defaultHeightMeters ?? undefined,
  });
  const file = normalizeStudioBg3dGlbAttachment({
    id: "file-" + entry.id, name: entry.id + ".glb", source: "local-library", mime: STUDIO_BG3D_GLB_MIME,
    hash: record.contentHash, byteSize: byteLength, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!file) throw new Error("배역의 첨부가 없습니다.");
  return { root, entry, model, cached, classification, contentHash: record.contentHash,
    file: withStudioGeneric3dWorkflowMetadata(file, { classification, sourceFormat: "glb" }) };
}

type Asset = Awaited<ReturnType<typeof load>>;

function setup(source: Asset, to: Asset, guest?: Asset) {
  const items = guest ? [source, guest] : [source];
  const customModels = items.map(({ model }) => model);
  const files = new Map(items.map(item => [item.model.modelId, item.file]));
  const attachments = new Map(files).set(to.model.modelId, to.file);
  const storage = new Map([...attachments].map(([id, file]) => [file.id, id]));
  const saved = adaptStudioBg3dRuntimeToDocument({ customModels, primitives: [], attachmentByStorageModelId: files });
  const current = { customModels, primitives: [], document: saved.document };
  const { id } = source.model;
  const ctx = {
    selectedIdsRef: { current: new Set([id]) }, selectedCustomModel: source.model,
    selectedModelCacheEntry: source.cached, attachmentByStorageModelIdRef: { current: files },
    storageModelIdByAttachmentIdRef: { current: storage }, physicsRuntimeSourceRef: { current },
    genericModelClassifications: new Map(items.map(item => [item.model.modelId, item.classification])),
    modelRootCacheRef: { current: new Map([...items, to].map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), item.cached])) },
    captureInFlightRef: { current: false }, sceneRestoreAbortRef: { current: null },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, beginStageImport: () => null,
  };
  const highFivePartner = guest?.classification === "character" ? stageRecastPartner(ctx, id) : undefined;
  if (guest?.classification === "character" && !highFivePartner) throw new Error("맞댄 상대가 없습니다.");
  const target = captureStageRecast(ctx, { entry: to.entry, replaceActorId: id, highFivePartner });
  if (!target) throw new Error("교체 대상을 확인할 수 없습니다.");
  const budget = () => stageImportScene(ctx, target, [{ classification: "character", poseId: "relaxed-stand" }]);
  const plan = () => planStageRecast(ctx, target, [to.model], attachments, storage);
  return { ctx, budget, plan, storage, current };
}

function changeAndReopen(source: Asset, to: Asset, guest?: Asset) {
  const { current, budget, plan, storage } = setup(source, to, guest);
  const before = createStudioBg3dHistorySnapshot(current);
  expect(budget().customModels).toEqual(guest ? [guest.model] : []);
  const next = plan();
  if (!next) throw new Error("배역을 바꾸지 못했습니다.");
  if (guest?.classification === "prop") expect(next.customModels[1]).toEqual(guest.model);
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, before);
  const after = createStudioBg3dHistorySnapshot({ primitives: [], customModels: next.customModels, document: next.document });
  commitStudioBg3dHistoryTransition(refs, { before, after, commandId: next.command.commandId });
  expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toEqual(before);
  expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toEqual(after);
  expect(current.customModels).toEqual(before.customModels);
  const serialized = serializeStudioBg3dSceneDocument(next.document);
  const document = serialized && parseStudioBg3dSceneDocument(serialized);
  if (!document) throw new Error("저장한 장면을 다시 열 수 없습니다.");
  const result = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: storage });
  expect(result.diagnostics).toEqual([]);
  expect(result.customModels.map(model => model.morph)).toEqual(next.customModels.map(model => model.morph));
  expect(result.customModels.map(model => model.bodyProportions)).toEqual(current.customModels.map(model => model.bodyProportions));
  expect(result.customModels[0].id).toBe(source.model.id);
  expect(result.customModels[0].modelId).toBe(to.model.modelId);
  return result.customModels;
}

it("하이파이브의 첫 배역만 바꾸고 다른 배역의 고유한 놀람과 두 사람의 손을 보존한다", async () => {
  const [a, b, to] = await Promise.all([load(heroes[0]), load(heroes[1]), load(webtoonStageModel("sian", "mobile"))]);
  a.model.morph = preset(a.root, a.file.hash, "angry");
  b.model.morph = preset(b.root, b.file.hash, "surprised");
  const pair = planStagePairedPalms([{ ...a, hand: "right" }, { ...b, hand: "left" }], [2, -1], 0.73);
  if (!pair) throw new Error("기본 인물의 하이파이브를 만들 수 없습니다.");
  [a.model, b.model] = pair;
  const [cast, other] = changeAndReopen(a, to, b);
  expect(cast.morph).toEqual(preset(to.root, to.file.hash, "angry"));
  expect(other.morph).toEqual(preset(b.root, b.file.hash, "surprised"));
  const copy = clone(to.root);
  createStudioBg3dThreeMorphController(copy).applyFromRestWeights(cast.morph);
  expect(findStageWebtoonSkin(copy)?.body.morphTargetInfluences).toEqual([0, 0.32 * 0.63, 0, 0.92 * 0.63]);
  expect(findStageWebtoonSkin(to.root)?.body.morphTargetInfluences).toEqual([0, 0, 0, 0]);
  expect(cast.pose?.joints.length).toBeGreaterThan(15);
  expect(other.pose?.joints.length).toBeGreaterThan(15);
});

function posedFrame(actor: Model, root: Object3D) {
  const copy = clone(root);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(actor.pose);
  createStudioBg3dThreeMorphController(copy).applyFromRestWeights(actor.morph);
  const frame = new Group().add(copy);
  frame.position.set(...actor.position);
  frame.rotation.set(...actor.rotation);
  frame.scale.set(...actor.scale);
  frame.updateMatrixWorld(true);
  return frame;
}

function seat(actor: Model, root: Object3D) {
  const support = measureStageSeatSupport(posedFrame(actor, root));
  if (!support) throw new Error("좌판을 찾을 수 없습니다.");
  return support;
}

it.each(["original-3d-chair", "refined-v8-chair"] as const)("%s의 네 발을 고정한 채 배역을 바꾸고 다시 연다", async id => {
  const [source, to] = await Promise.all([
    load(webtoonStageModel("taeoh", "mobile"), "chair-seated"), load(webtoonStageModel("eunha", "desktop")),
  ]);
  const before = seat(source.model, source.root);
  const spec = planStageBackrestSeat(posedFrame(source.model, source.root), before, id);
  if (!spec) throw new Error("처음 앉은 인물에게 맞는 등받이 의자가 없습니다.");
  const chair = await load(spec.entry);
  chair.model = placeStudioBg3dImportedModel(chair.model, chair.cached, spec.entry.mount, {
    classification: "prop", heightMeters: spec.surfaceHeightMeters,
    position: spec.positionOffset, rotationYRadians: spec.rotationYRadians,
  });
  const { position, rotation, scale } = chair.model;
  const [cast, saved] = changeAndReopen(source, to, chair);
  expect(saved).toMatchObject({ position, scale });
  saved.rotation.forEach((angle, i) => expect(angle).toBeCloseTo(rotation[i], 12));
  const fixed = measureStageBackrestSeat(posedFrame(saved, chair.root), id);
  const body = posedFrame(cast, to.root);
  const after = measureStageSeatSupport(body);
  if (!fixed || !after) throw new Error("교체한 원고에 실제 좌판과 인물 접점이 없습니다.");
  expect(after.floorY).toBeCloseTo(before.floorY, 7);
  expect(after.rotationY).toBeCloseTo(fixed.rotationYRadians, 7);
  expect(stageCafeSeatStatus(after, fixed)).toBe("present");
  expect(stageBackrestSupportsBody(body, after, fixed)).toBe(true);
  expect([source.root.parent, to.root.parent, chair.root.parent]).toEqual([null, null, null]);

  const locked = { ...chair, model: { ...chair.model, locked: true } };
  expect(setup(source, to, locked).plan).toThrow(/배역/u);
  const [x, y, z] = position;
  const adjacent: Model = { ...locked.model, position: [x + 1.3, y, z] };
  const nearby = setup(source, to, { ...locked, model: adjacent }).plan();
  const alone = setup(source, to).plan();
  if (!nearby || !alone) throw new Error("옆자리 의자가 배역 교체를 막았습니다.");
  expect(nearby.customModels).toEqual([alone.customModels[0], adjacent]);
  const tilted: Model = { ...adjacent, position: [x + 3, y, z], rotation: [0.01, rotation[1], 0] };
  expect(setup(source, to, { ...chair, model: tilted }).plan()?.customModels).toEqual([alone.customModels[0], tilted]);
  expect(setup(source, to, { ...chair, model: { ...tilted, locked: false, position } }).plan).toThrow(/배역/u);
});

it("의자 캐시가 비어 있어도 서 있는 배역은 교체하고 앉은 배역은 그대로 둔다", async () => {
  const entry = findStageCatalogProp("original-3d-chair");
  if (!entry) throw new Error("등받이 의자가 없습니다.");
  const [standing, seated, to, chair] = await Promise.all([
    load(webtoonStageModel("taeoh", "mobile")), load(webtoonStageModel("taeoh", "mobile"), "chair-seated"),
    load(webtoonStageModel("eunha", "desktop")), load(entry),
  ]);
  chair.model.position = [3, 0, 0];
  const withoutChair = (actor: Asset) => {
    const { ctx, plan } = setup(actor, to, chair);
    expect(ctx.modelRootCacheRef.current.delete(studioBg3dModelCacheKey(chair.model.modelId, "webgl"))).toBe(true);
    return plan;
  };
  const replaceStanding = withoutChair(standing);
  expect(replaceStanding()?.customModels).toEqual([
    expect.objectContaining({ id: standing.model.id, modelId: to.model.modelId }), chair.model,
  ]);
  const before = structuredClone([seated.model, chair.model]);
  expect(withoutChair(seated)).toThrow(/배역/u);
  expect([seated.model, chair.model]).toEqual(before);
});

function changeOnStool(a: Asset, to: Asset, chair: Asset, heightMeters?: number) {
  const from = stageBodyRig(a.root, a.contentHash, a.model.bodyProportions);
  if (!from) throw new Error("앉을 배역의 체형을 읽지 못했습니다.");
  const cached = from === a.root ? a.cached : { ...a.cached, root: from, joints: collectStudioBg3dThreeJoints(from) };
  a.model = placeStudioBg3dImportedModel({ ...a.model, pose: undefined }, cached, undefined, {
    classification: "character", heightMeters, poseId: "chair-seated",
  });
  const before = seat(a.model, from);
  chair.model = placeStudioBg3dImportedModel(chair.model, chair.cached, undefined, {
    classification: "prop", heightMeters: before.center[1] - before.floorY,
    position: [before.center[0], before.floorY, before.center[2]], rotationYRadians: before.rotationY,
  });
  const [cast] = changeAndReopen(a, to, chair);
  const target = stageBodyRig(to.root, to.contentHash, cast.bodyProportions);
  if (!target) throw new Error("다시 연 배역의 체형을 읽지 못했습니다.");
  const after = seat(cast, target);
  expect(measureStudioBg3dPlacementAsset(target).size[1] * cast.scale[1])
    .toBeCloseTo(measureStudioBg3dPlacementAsset(from).size[1] * a.model.scale[1], 7);
  expect(after.floorY).toBeCloseTo(before.floorY, 7);
  expect(Math.abs(after.center[1] - before.center[1])).toBeLessThan(0.008);
  expect(after.center[0]).toBeCloseTo(before.center[0], 7);
  expect(after.center[2]).toBeCloseTo(before.center[2], 7);
  return cast;
}

it("수동 표정의 적용 여부와 강도를 유지하고 착석 뒤 배역을 다시 바꿔도 같은 의자에 앉는다", async () => {
  const [source, a, to, chair] = await Promise.all([
    load(heroes[0]), load(webtoonStageModel("sian", "desktop")), load(webtoonStageModel("eunha", "mobile")),
    load(webtoonStageModel("linden-stool", "mobile")),
  ]);
  source.model.morph = { ...features(source.root, { "facs:mouthFrown": 0.47, "facs:browInnerUp": 0.55 }), weight: 0.35 };
  const [first] = changeAndReopen(source, a);
  expect(first.morph).toEqual({ enabled: false, weight: 0.35, targets: [
    { targetKey: "mesh-0:target-1", weightOffset: 0.47 }, { targetKey: "mesh-0:target-2", weightOffset: 0.55 },
  ] });
  a.model = first;
  const cast = changeOnStool(a, to, chair, source.entry.defaultHeightMeters ?? undefined);
  expect(cast.morph).toEqual(first.morph);
});

it("체형을 조절한 시안에서 은하로 바꾸고 다시 열어도 신장·밑창·좌판을 유지한다", async () => {
  const [a, to, chair] = await Promise.all([
    load(webtoonStageModel("sian", "desktop")), load(webtoonStageModel("eunha", "mobile")),
    load(webtoonStageModel("linden-stool", "mobile")),
  ]);
  const shape = { headScale: 1.06, legRatio: 1.04, torsoRatio: 0.98, shoulderRatio: 1.03, armRatio: 1.04 };
  a.model.bodyProportions = shape;
  const cast = changeOnStool(a, to, chair, 1.7);
  expect(cast.bodyProportions).toEqual(shape);
  expect(to.model.bodyProportions).toBeUndefined();
  const { ctx, current, plan } = setup(a, to, chair);
  const before = createStudioBg3dHistorySnapshot(current);
  const broken = new Group();
  broken.scale.setScalar(to.cached.normalizationScale);
  ctx.modelRootCacheRef.current.set(studioBg3dModelCacheKey(to.model.modelId, "webgl"), { ...to.cached, root: broken });
  expect(plan).toThrow(/배역/u);
  expect(current.customModels).toEqual(before.customModels);
});

it("수동 편집과 미지원 표정, 뒤늦게 바뀐 선택은 예산 산정과 교체에서 모두 막는다", async () => {
  const [a, to] = await Promise.all([load(heroes[0]), load(webtoonStageModel("hyeon", "mobile"))]);
  const smile = preset(a.root, a.file.hash, "joy");
  const [first, ...rest] = smile.targets;
  const mouth = features(a.root, { "facs:mouthSmile": 0.8 });
  for (const morph of [
    preset(a.root, a.file.hash, "angry"), preset(a.root, a.file.hash, "surprised"),
    { ...smile, targets: rest }, { ...smile, targets: [{ ...first, weightOffset: first.weightOffset + 0.001 }, ...rest] },
    { ...mouth, targets: mouth.targets.slice(1) }, { ...mouth, targets: [{ ...mouth.targets[0], weightOffset: 0.6 }, mouth.targets[1]] },
    features(a.root, { "facs:eyeBlinkRight": 0.1 }), features(a.root, { "facs:jawOpen": 0.7 }),
    features(a.root, { "facs:mouthSmile": 0.4, "facs:mouthFrown": 0.25 }), features(a.root, { "facs:tongueOut": 0.35 }),
    features(a.root, { "facs:browInnerUp": 0 }), features(a.root, { "facs:mouthFrown": -0.2 }),
  ]) {
    a.model.morph = morph;
    const { budget, plan } = setup(a, to);
    expect(budget).toThrow(/배역/u);
    expect(plan).toThrow(/배역/u);
    expect(a.model.morph).toBe(morph);
  }
  a.model.morph = { ...smile, enabled: false, weight: 0, targets: [...smile.targets].reverse() };
  expect(changeAndReopen(a, to)[0].morph).toEqual({ ...preset(to.root, to.file.hash, "joy"), enabled: false, weight: 0 });
  // 일반 배역의 체형 필드가 기본 인물에 잘못 붙었다면 수치가 모두 1이어도 승계하지 않는다.
  const unsupported = { ...a, model: { ...a.model, bodyProportions: DEFAULT_STAGE_BODY_PROPORTIONS } };
  expect(setup(unsupported, to).plan).toThrow(/배역/u);
  const { ctx, budget, plan } = setup(a, to);
  const selected = ctx.selectedIdsRef.current;
  ctx.selectedIdsRef.current = new Set(selected);
  expect(budget).toThrow(/배역/u);
  expect(plan).toThrow(/배역/u);
  ctx.selectedIdsRef.current = selected;
  a.model.morph = mouth;
  expect(budget).toThrow(/배역/u);
  expect(plan).toThrow(/배역/u);
});

it("정밀 편집에서 초기화한 빈 레이어를 두 번째 교체에서도 유지하고 다른 기기의 잘못된 캐시를 거절한다", async () => {
  const [source, a, b] = await Promise.all([
    load(heroes[1]), load(webtoonStageModel("sian", "mobile")), load(webtoonStageModel("seoyun", "desktop")),
  ]);
  const smile = preset(source.root, source.file.hash, "joy");
  const cast = { sourceHash: source.file.hash, targetHash: a.file.hash };
  expect(transferStageRecastExpression(smile, source.root, cast, b.root)).toBeNull();
  const desktop = "sha256:" + webtoonStageModel("sian", "desktop").sha256;
  expect(transferStageRecastExpression(smile, source.root, { ...cast, targetHash: desktop }, a.root)).toBeNull();
  expect(transferStageRecastExpression(smile, source.root, { ...cast, sourceHash: "unknown" }, a.root)).toBeNull();
  expect(transferStageRecastExpression(smile, source.root, cast, a.root)).toEqual(preset(a.root, a.file.hash, "joy"));
  source.model.morph = smile;
  const { ctx, budget, plan } = setup(source, a);
  expect(budget().customModels).toEqual([]);
  ctx.modelRootCacheRef.current.set(studioBg3dModelCacheKey(a.model.modelId, "webgl"), { ...b.cached, record: a.cached.record });
  expect(plan).toThrow(/배역/u);
  expect(source.model.morph).toBe(smile);
  source.model.morph = { enabled: false, weight: 0.27, targets: [] };
  [a.model] = changeAndReopen(source, a);
  expect(a.model.morph).toEqual(source.model.morph);
  expect(changeAndReopen(a, b)[0].morph).toEqual(source.model.morph);
});
