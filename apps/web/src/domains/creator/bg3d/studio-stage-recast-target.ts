import type { Object3D } from "three";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { readDrawingFigure, type DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import type { StudioStageReplacement } from "./studio-bg3d-selected-model-replacement";
import { stageHeroActorForHash, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

interface HighFivePartner {
  readonly id: string;
  readonly modelId: string;
  readonly hash: string;
}

export type StageRecastRequest = StageSpawnSpec & { readonly highFivePartner?: HighFivePartner };

export interface StageRecast {
  /** 원고에는 쓰지 않는다. 두 사람을 함께 조정한다고 알린 요청에서만 상대역을 고정한다. */
  readonly highFivePartner?: HighFivePartner;
  readonly sourceHash: string;
  readonly targetHash: string;
  /** 다운로드 중 원본의 포즈와 신장이 바뀌지 않았는지 대조하는 임시 값이다. */
  readonly drawing?: DrawingFigure;
}

type Model = Pick<StudioBg3dModelRootCacheEntry, "root" | "normalizationScale" | "runtimeVariant"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash" | "byteSize">;
};
export interface StageRecastCache {
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, Model> };
  readonly materialBackend?: StudioBg3dMaterialBackend;
}

/** 웹툰 배역과 같은 관절을 가진 기본 인물만 원본으로 쓴다. 사용자 VRM과 보관용 판본은 제외한다. */
export function stageRecastActor(hash: string) {
  const actor = stageWebtoonActorForHash(hash);
  return actor ? webtoonStageModel(actor, "desktop") : stageHeroActorForHash(hash);
}

function matchesSourceSize(attachment: { readonly hash: string; readonly byteSize?: number }) {
  const entry = stageRecastActor(attachment.hash);
  return entry?.kind !== "vrm-character" || attachment.byteSize === entry.byteLength;
}

/** 가져오기 예산을 계산할 때도 최종 교체와 같은 원본과 재질 변형만 신뢰한다. */
export function readStageRecastRoot(ctx: Partial<StageRecastCache>, modelId: string, attachment: StudioBg3dModelAttachment) {
  const cache = ctx.modelRootCacheRef?.current;
  const model = cache && readStudioBg3dModelCacheEntry(cache, modelId, ctx.materialBackend);
  return model && matchesSourceSize(attachment) && model.record.contentHash === attachment.hash && model.record.byteSize === attachment.byteSize
    && (model.normalizationScale === undefined || model.normalizationScale === model.root.scale.y)
    ? model.root : undefined;
}

type Selection = Pick<StudioStageSpawnerHostLike,
  "selectedIdsRef" | "selectedIds" | "selectedCustomModel" | "selectedModelCacheEntry" | "getSelectedCustomModel"
  | "genericModelClassifications" | "attachmentByStorageModelIdRef" | "readyCloneIds" | "failedCloneIds">;

/** 복제본의 이름과 사용자 지정 분류만으로는 인형을 식별할 수 없다. 선택한 자리의 첨부와 캐시 원본을 대조한다. */
function selectedDrawingRoot(host: Selection, instanceId: string, hash: string) {
  const ids = host.selectedIdsRef?.current ?? host.selectedIds;
  const selected = host.selectedCustomModel;
  const live = host.getSelectedCustomModel ? host.getSelectedCustomModel() : selected;
  const modelId = selected?.modelId;
  const cached = host.selectedModelCacheEntry;
  if (!modelId || !cached || ids?.size !== 1 || !ids.has(instanceId)
    || selected?.id !== instanceId || selected.locked || selected.visible === false
    || live?.id !== instanceId || live.modelId !== modelId
    || live.locked || live.visible === false || live.parentId || live.linkedSourceId || live.handGrip
    || host.failedCloneIds?.has(instanceId) || host.readyCloneIds?.has(instanceId) === false
    || host.genericModelClassifications?.get(modelId) !== "character"
    || cached.root.parent || !Number.isSafeInteger(cached.record.byteSize) || cached.record.byteSize <= 0
    || cached.record.id !== modelId || cached.record.contentHash !== hash || !/^sha256:[a-f0-9]{64}$/u.test(hash)) return;
  const attachment = host.attachmentByStorageModelIdRef?.current.get(modelId);
  if (attachment?.hash === hash && cached.record.byteSize === attachment.byteSize) return cached.root;
}

export function selectedStageDrawing(host: Selection | undefined, instanceId: string, hash: string) {
  const root = host && selectedDrawingRoot(host, instanceId, hash);
  return root ? readDrawingFigure(root) : null;
}

/** 후보는 웹툰 배역으로 고정한다. 등록된 배역 외에는 포즈가 검증된 데생 인형만 원본으로 받는다. */
export function readStageRecastNames({ sourceHash, targetHash, drawing }: StageRecast, root?: Object3D) {
  const before = stageRecastActor(sourceHash);
  const after = stageWebtoonActorForHash(targetHash);
  if (!after || stageWebtoonActorForHash(sourceHash) === after) return null;
  if (before && !drawing) return { before, after, drawing: null };
  return !before && drawing && root && jsonStructuresEqual(drawing, readDrawingFigure(root))
    ? { before: null, after, drawing } : null;
}

/** 상대 ID를 저장하지 않으므로 보이는 두 배역만 후보로 삼고 실제 접촉은 두 원본으로 다시 푼다. */
export function stageRecastPartner(host: Pick<StudioStageSpawnerHostLike,
  "physicsRuntimeSourceRef" | "customModels" | "attachmentByStorageModelIdRef" | "modelLibrary" | "sharedCharacters"
  | "genericModelClassifications" | "readyCloneIds" | "failedCloneIds" | "effectivelyVisibleLayerIds">,
  instanceId: string,
): HighFivePartner | undefined {
  const scene = host.physicsRuntimeSourceRef?.current;
  const models = scene?.customModels ?? host.customModels ?? [];
  const files = host.attachmentByStorageModelIdRef?.current;
  const actors = models.filter(model => {
    if (model.visible === false || host.effectivelyVisibleLayerIds?.has(model.id) === false) return false;
    const file = model.modelId && files?.get(model.modelId);
    return file && stageRecastActor(file.hash);
  });
  const ids = new Set(actors.map(actor => actor.id));
  if (actors.length !== 2 || ids.size !== 2 || !ids.has(instanceId) || host.sharedCharacters?.length
    || models.filter(model => ids.has(model.id)).length !== 2
    || [...models, ...(scene?.primitives ?? [])].some(item =>
      (item.parentId && ids.has(item.parentId)) || (item.linkedSourceId && ids.has(item.linkedSourceId)))) return;
  for (const actor of actors) {
    const pose = "pose" in actor && normalizeStudioBg3dPoseLayer(actor.pose);
    if (!pose || !pose.enabled || pose.weight !== 1 || pose.joints.length < 7
      || actor.locked || actor.parentId || actor.linkedSourceId || actor.handGrip
      || !actor.modelId || host.genericModelClassifications?.get(actor.modelId) !== "character"
      || host.readyCloneIds?.has(actor.id) === false || host.failedCloneIds?.has(actor.id)) return;
  }
  const partner = actors.find(actor => actor.id !== instanceId);
  const file = partner?.modelId && files?.get(partner.modelId);
  if (!partner?.modelId || !file || !matchesSourceSize(file) || host.modelLibrary?.some(row => row.id === partner.modelId
    && (row.canUse === false || row.contentHash && row.contentHash !== file.hash))) return;
  return { id: partner.id, modelId: partner.modelId, hash: file.hash };
}

export function stageRecastFailure(request: StageRecastRequest | undefined, bt: (ko: string, en: string) => string) {
  if (request?.highFivePartner) return bt(
    "두 사람의 하이파이브를 유지할 수 없어 교체하지 않았어요. 잠금을 확인하세요. 자세를 바꿔도 된다면 ‘대화 배치’에서 ‘하이파이브’를 다시 맞춘 뒤 교체하세요.",
    "Both characters are unchanged. Check their locks. If you can replace the current pose, apply High five again in Dialogue placement before changing the character.",
  );
  return bt("배역을 바꾸지 못했어요. 팔이나 손 자세가 맞지 않거나 소품·의자·잠금이 원인일 수 있어요. 자세를 바꿔도 된다면 ‘서기’로 다시 시도하세요.",
    "Character unchanged. Check the arm and hand poses, props, seating and locks. If you can change the pose, try Stand.");
}

export function captureStageRecast(host: StudioStageSpawnerHostLike, request: StageRecastRequest): StudioStageReplacement | null {
  const { replaceActorId: instanceId, entry } = request;
  const scene = host.physicsRuntimeSourceRef?.current;
  const original = scene?.customModels?.find(model => model.id === instanceId);
  const modelId = original?.modelId;
  if (!scene || !instanceId || !original || !modelId || original.locked || original.visible === false
    || original.parentId || original.linkedSourceId || original.handGrip
    || host.sceneRecoveryError || host.frozenCut || host.physicsInteractionLocked || host.placementActive || host.isTransforming || host.immersiveSceneActive
    || request.replaceInstanceId !== undefined || request.replaceSetting !== undefined || request.fitSetting !== undefined || request.initialCamera
    || request.gripTarget || request.additionalPlacements || request.positionOffset || request.footprintMeters
    || request.poseId !== undefined || request.rotationYRadians !== undefined || entry.kind !== "rigged-character"
    || !host.beginStageImport || host.sharedCharacters?.some(actor => actor.elementId === instanceId)
    || host.failedCloneIds?.has(instanceId) || host.readyCloneIds?.has(instanceId) === false
    || host.genericModelClassifications?.get(modelId) !== "character") return null;
  const attachment = host.attachmentByStorageModelIdRef?.current.get(modelId);
  if (!attachment || !matchesSourceSize(attachment)) return null;
  const source = stageRecastActor(attachment.hash) ? undefined : selectedDrawingRoot(host, instanceId, attachment.hash);
  const drawing = source && readDrawingFigure(source);
  const partner = request.highFivePartner && stageRecastPartner(host, instanceId);
  if (request.highFivePartner !== undefined && (source || !partner || !jsonStructuresEqual(partner, request.highFivePartner))) return null;
  const partnerFile = partner && host.attachmentByStorageModelIdRef?.current.get(partner.modelId);
  const cast = { sourceHash: attachment.hash, targetHash: "sha256:" + entry.sha256,
    ...(drawing && { drawing }), ...(partner && { highFivePartner: partner }) };
  const names = readStageRecastNames(cast, source);
  if (!names) return null;
  const registered = webtoonStageModel(names.after, "desktop");
  const target = entry.sha256 === registered.sha256 ? registered : webtoonStageModel(names.after, "mobile");
  if (entry.id !== target.id || entry.sha256 !== target.sha256 || entry.assetUrl !== target.assetUrl
    || entry.labelKo !== target.labelKo || entry.byteLength !== target.byteLength
    || entry.rightsLicenseTier !== target.rightsLicenseTier || entry.defaultHeightMeters !== target.defaultHeightMeters) return null;
  const sources = host.modelLibrary?.filter(row => row.id === modelId) ?? [];
  if (sources.length > 1 || sources.some(row => row.canUse === false || row.contentHash && row.contentHash !== cast.sourceHash)) return null;
  const initialSelection = host.selectedIdsRef?.current ?? host.selectedIds;
  const readFamily = () => scene.customModels?.filter(item =>
    item.id === instanceId || item.parentId === instanceId || item.id === partner?.id) ?? [];
  const family = readFamily();
  if (source && (family.length !== 1 || host.selectedCustomModel?.modelId !== modelId)) return null;
  const ids = family.map(item => item.id);
  const initial = JSON.stringify(family);
  const isCurrent = (snapshot?: object) => {
    const selection = host.selectedIdsRef?.current ?? host.selectedIds;
    return !host.sceneRecoveryError && (snapshot === undefined || snapshot === scene) && host.physicsRuntimeSourceRef?.current === scene
      && selection === initialSelection && selection?.size === 1 && selection.has(instanceId)
      && (!source || (selectedDrawingRoot(host, instanceId, cast.sourceHash) === source
        && jsonStructuresEqual(drawing, readDrawingFigure(source))))
      && host.canRecastStageFamily?.(ids) !== false
      && family.every(item => !host.failedCloneIds?.has(item.id) && host.readyCloneIds?.has(item.id) !== false)
      && host.attachmentByStorageModelIdRef?.current.get(modelId) === attachment && attachment.hash === cast.sourceHash
      && scene.customModels?.find(model => model.id === instanceId) === original
      && (!partner || (host.attachmentByStorageModelIdRef?.current.get(partner.modelId) === partnerFile
        && jsonStructuresEqual(partner, stageRecastPartner(host, instanceId))))
      && JSON.stringify(readFamily()) === initial;
  };
  return isCurrent() ? { instanceId, modelId, cast, targets: [{ instanceId, modelId }], isCurrent } : null;
}
