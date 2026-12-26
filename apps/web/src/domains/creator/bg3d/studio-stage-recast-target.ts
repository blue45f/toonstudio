import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import type { StudioStageReplacement } from "./studio-bg3d-selected-model-replacement";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

export interface StageRecast {
  readonly sourceHash: string;
  readonly targetHash: string;
}

type Model = Pick<StudioBg3dModelRootCacheEntry, "root" | "normalizationScale" | "runtimeVariant"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash" | "byteSize">;
};
export interface StageRecastCache {
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, Model> };
  readonly materialBackend?: StudioBg3dMaterialBackend;
}

/** 가져오기 예산을 계산할 때도 최종 교체와 같은 원본과 재질 변형만 신뢰한다. */
export function readStageRecastRoot(ctx: Partial<StageRecastCache>, modelId: string, attachment: StudioBg3dModelAttachment) {
  const cache = ctx.modelRootCacheRef?.current;
  const model = cache && readStudioBg3dModelCacheEntry(cache, modelId, ctx.materialBackend);
  return model && model.record.contentHash === attachment.hash && model.record.byteSize === attachment.byteSize
    ? model.root : undefined;
}

/** 같은 배역의 기기별 파일도 같은 인물이다. 파일명이나 분류만 맞는 외부 모델은 받지 않는다. */
export function readStageRecastNames({ sourceHash, targetHash }: StageRecast) {
  const before = stageWebtoonActorForHash(sourceHash);
  const after = stageWebtoonActorForHash(targetHash);
  return before && after && before !== after ? { before, after } : null;
}

export function captureStageRecast(host: StudioStageSpawnerHostLike, request: StageSpawnSpec): StudioStageReplacement | null {
  const { replaceActorId: instanceId, entry } = request;
  const scene = host.physicsRuntimeSourceRef?.current;
  const original = scene?.customModels?.find(model => model.id === instanceId);
  const modelId = original?.modelId;
  if (!scene || !instanceId || !original || !modelId || original.locked || original.visible === false
    || original.parentId || original.linkedSourceId || original.handGrip
    || host.sceneRecoveryError || host.frozenCut || host.physicsInteractionLocked || host.placementActive || host.isTransforming || host.immersiveSceneActive
    || request.replaceInstanceId !== undefined || request.replaceSetting !== undefined || request.initialCamera
    || request.gripTarget || request.additionalPlacements || request.positionOffset || request.footprintMeters
    || request.poseId !== undefined || request.rotationYRadians !== undefined || entry.kind !== "rigged-character"
    || !host.beginStageImport || host.sharedCharacters?.some(actor => actor.elementId === instanceId)
    || host.failedCloneIds?.has(instanceId) || host.readyCloneIds?.has(instanceId) === false
    || host.genericModelClassifications?.get(modelId) !== "character") return null;
  const attachment = host.attachmentByStorageModelIdRef?.current.get(modelId);
  if (!attachment) return null;
  const cast = { sourceHash: attachment.hash, targetHash: "sha256:" + entry.sha256 };
  const names = readStageRecastNames(cast);
  if (!names) return null;
  const registered = webtoonStageModel(names.after, "desktop");
  const target = entry.sha256 === registered.sha256 ? registered : webtoonStageModel(names.after, "mobile");
  if (entry.id !== target.id || entry.sha256 !== target.sha256 || entry.assetUrl !== target.assetUrl
    || entry.labelKo !== target.labelKo || entry.byteLength !== target.byteLength
    || entry.rightsLicenseTier !== target.rightsLicenseTier || entry.defaultHeightMeters !== target.defaultHeightMeters) return null;
  const sources = host.modelLibrary?.filter(row => row.id === modelId) ?? [];
  if (sources.length > 1 || sources.some(row => row.canUse === false || row.contentHash && row.contentHash !== cast.sourceHash)) return null;
  const initialSelection = host.selectedIdsRef?.current ?? host.selectedIds;
  const family = scene.customModels?.filter(item => item.id === instanceId || item.parentId === instanceId) ?? [];
  const ids = family.map(item => item.id);
  const initial = JSON.stringify(family);
  const isCurrent = (snapshot?: object) => {
    const selection = host.selectedIdsRef?.current ?? host.selectedIds;
    return !host.sceneRecoveryError && (snapshot === undefined || snapshot === scene) && host.physicsRuntimeSourceRef?.current === scene
      && selection === initialSelection && selection?.size === 1 && selection.has(instanceId)
      && host.canRecastStageFamily?.(ids) !== false
      && family.every(item => !host.failedCloneIds?.has(item.id) && host.readyCloneIds?.has(item.id) !== false)
      && host.attachmentByStorageModelIdRef?.current.get(modelId) === attachment && attachment.hash === cast.sourceHash
      && scene.customModels?.find(model => model.id === instanceId) === original
      && JSON.stringify(scene.customModels?.filter(item => item.id === instanceId || item.parentId === instanceId)) === initial;
  };
  return isCurrent() ? { instanceId, modelId, cast, targets: [{ instanceId, modelId }], isCurrent } : null;
}
