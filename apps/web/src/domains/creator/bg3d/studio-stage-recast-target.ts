import type { Object3D } from "three";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { readDrawingFigure, type DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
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

/** 가져오기 예산을 계산할 때도 최종 교체와 같은 원본과 재질 변형만 신뢰한다. */
export function readStageRecastRoot(ctx: Partial<StageRecastCache>, modelId: string, attachment: StudioBg3dModelAttachment) {
  const cache = ctx.modelRootCacheRef?.current;
  const model = cache && readStudioBg3dModelCacheEntry(cache, modelId, ctx.materialBackend);
  return model && model.record.contentHash === attachment.hash && model.record.byteSize === attachment.byteSize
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
  const before = stageWebtoonActorForHash(sourceHash);
  const after = stageWebtoonActorForHash(targetHash);
  if (!after || before === after) return null;
  if (before && !drawing) return { before, after, drawing: null };
  return !before && drawing && root && jsonStructuresEqual(drawing, readDrawingFigure(root))
    ? { before: null, after, drawing } : null;
}

export function captureStageRecast(host: StudioStageSpawnerHostLike, request: StageSpawnSpec): StudioStageReplacement | null {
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
  if (!attachment) return null;
  const source = stageWebtoonActorForHash(attachment.hash) ? undefined : selectedDrawingRoot(host, instanceId, attachment.hash);
  const drawing = source && readDrawingFigure(source);
  const cast = { sourceHash: attachment.hash, targetHash: "sha256:" + entry.sha256, ...(drawing && { drawing }) };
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
  const family = scene.customModels?.filter(item => item.id === instanceId || item.parentId === instanceId) ?? [];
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
      && JSON.stringify(scene.customModels?.filter(item => item.id === instanceId || item.parentId === instanceId)) === initial;
  };
  return isCurrent() ? { instanceId, modelId, cast, targets: [{ instanceId, modelId }], isCurrent } : null;
}
