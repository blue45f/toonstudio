import { Box3, Matrix4, Vector3, type Object3D } from "three";

import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import { STAGE_VISIBILITY_TRIANGLE_BUDGET } from "./studio-bg3d-dialogue-visibility";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import {
  readStudioStageSettingItems, type StudioStageReplacement, type StudioStageSettingItem,
} from "./studio-bg3d-selected-model-replacement";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StageSpawnSpec, StudioStageSpawnerHostLike as Host } from "./studio-stage-actor-spawner";
import { resolveStageCameraSubjects, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { measureStageBoundsInFrame } from "./studio-stage-model-bounds";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";

type Backdrop = typeof STAGE_BACKDROPS[number];
const backdrops = new Map<string, Backdrop>(STAGE_BACKDROPS.map(row => [row.asset.sha256, row] as const));

/** 잠기거나 숨겨진 배경도 개수에 포함한다. 여러 배경 중 편집 가능한 하나를 임의로 고르지 않는다. */
function currentBackdrop(h: Host, destinationHash?: string) {
  const models = h.physicsRuntimeSourceRef?.current?.customModels;
  if (!models?.length || !h.beginStageImport || h.open === false || h.isRestoringScene || h.frozenCut
    || h.sceneRecoveryError || h.physicsInteractionLocked || h.isTransforming || h.placementActive
    || h.placementSessionRef?.current.phase === "preview" || h.isCapturing || h.isBatchRenderingShots
    || h.immersiveSceneActive || h.sharedStageUpdateBlockedReason) return;
  const identify = createStageModelResolver(h);
  const known: { model: StudioStageModel; source: Backdrop }[] = [];
  for (const model of models) {
    if (!model.modelId) continue;
    const attachment = h.attachmentByStorageModelIdRef?.current.get(model.modelId);
    const hash = identify(model).contentHash;
    const source = backdrops.get(attachment?.hash ?? hash ?? "");
    if (!source) {
      // 첨부가 다른 파일로 바뀌었더라도 보관함에 남은 배경을 누락으로 보지 않는다.
      if (hash === null && h.modelLibrary?.some(row => row.id === model.modelId && row.contentHash
        && backdrops.has("sha256:" + row.contentHash.trim().toLowerCase().replace(/^sha256:/u, "")))) return;
      continue;
    }
    if (!attachment || attachment.hash !== source.asset.sha256 || hash !== attachment.hash || hash === destinationHash
      || attachment.byteSize !== source.asset.byteSize) return;
    known.push({ model, source });
  }
  const selected = h.selectedIdsRef?.current ?? h.selectedIds;
  const chosen = known.length === 1 ? known[0] : selected?.size === 1 ? known.find(item => selected.has(item.model.id)) : undefined;
  if (!chosen) return;
  const { model, source } = chosen;
  const { id, rotation, scale } = model;
  const group = h.primitiveObjectsRef?.current.get(id);
  const root = group && stageContactFootprint(group)?.root;
  if (!group || !root?.visible || model.handGrip || !h.readyCloneIds?.has(id) || h.failedCloneIds?.has(id)
    || h.effectivelyVisibleLayerIds?.has(id) === false || h.modelLibrary?.some(row => row.id === model.modelId && row.canUse === false)
    || rotation?.length !== 3 || !rotation.every(Number.isFinite) || Math.abs(rotation[0]) > 1e-5 || Math.abs(rotation[2]) > 1e-5
    || scale?.length !== 3 || !scale.every(value => Number.isFinite(value) && value > 0 && Math.abs(value - scale[0]) < 1e-5)
    || !stageModelTransformCurrent(model, group)) return;
  for (let node: Object3D | null = root; node; node = node.parent) if (!node.visible) return;
  const item = readStudioStageSettingItems(h).find(candidate => candidate.instanceId === id);
  if (!item) return;
  const sources = JSON.stringify(known.map(row => [row.model.id, row.model.modelId, row.source.asset.sha256]));
  return { item, source, root, group, known, sources, yaw: rotation[1] % (2 * Math.PI) };
}

/** 카드에는 원고의 별칭과 등록 원본만 넘긴다. 목록을 그리는 동안에는 정점을 읽지 않는다. */
export function readStageBackdropReplacement(h: Host): {
  readonly item: StudioStageSettingItem;
  readonly entry: StudioStageActorCatalogEntry;
  readonly alternatives: readonly Backdrop[];
} | undefined {
  const current = currentBackdrop(h);
  if (!current) return;
  const { item, source, group, known } = current;
  // 숨긴 배경도 교체 대상으로 다시 들일 수 없으므로 현재 장면의 원본을 모두 제외한다.
  const occupied = new Set(known.map(row => row.source.asset.sha256));
  return {
    entry: source.entry,
    alternatives: STAGE_BACKDROPS.filter(row => !occupied.has(row.asset.sha256)),
    item: {
      ...item, matches: (scene, model) => item.matches(scene, model)
        && h.attachmentByStorageModelIdRef?.current.get(item.modelId)?.hash === source.asset.sha256
        && h.primitiveObjectsRef?.current.get(item.instanceId) === group,
    },
  };
}

/** 실제 반영 직전에만 검사한다. 바닥 접촉은 허용하고, 자세를 잡은 인물과 다른 배경은 움직이지 않는다. */
function hasRoom(h: Host, id: string, frame: Matrix4, box: Box3) {
  const scene = h.physicsRuntimeSourceRef?.current;
  if (!scene?.customModels) return false;
  const interior = box.clone().expandByScalar(-0.001);
  const budget = { vertices: STAGE_VISIBILITY_TRIANGLE_BUDGET * 3 };
  const clear = (root: Object3D | undefined) => {
    const occupied = root && measureStageBoundsInFrame(root, frame, budget);
    return occupied && !occupied.intersectsBox(interior);
  };
  const others: readonly StudioStageModel[] = [...scene.customModels, ...(scene.primitives ?? [])];
  for (const other of others) {
    if (other.id === id || other.visible === false || h.effectivelyVisibleLayerIds?.has(other.id) === false) continue;
    const group = h.primitiveObjectsRef?.current.get(other.id);
    if (!group?.visible || h.failedCloneIds?.has(other.id)
      || (other.modelId && (h.readyCloneIds?.has(other.id) === false || !stageModelTransformCurrent(other, group)))
      || !clear(stageContactFootprint(group)?.root ?? group)) return false;
  }
  if (!h.sharedCharacters?.length) return true;
  const linked = resolveStageCameraSubjects(h, [], undefined, []).actors;
  return linked.length === h.sharedCharacters.length && linked.every(actor => clear(stageSubjectObject(h, actor)));
}

/** 기존 배경의 회전을 풀어 폭의 중앙, 바닥과 앞면을 고정한 뒤 새 깊이의 절반만큼 뒤로 물린다. */
export function captureStageBackdropReplacement(h: Host, models: readonly StageSpawnSpec[], original: StudioStageReplacement) {
  const request = models[0];
  if (models.length !== 1 || request?.replaceBackdrop !== true || request.replaceSetting?.length !== 1
    || request.fitSetting !== undefined || request.initialCamera || request.positionOffset || request.rotationYRadians !== undefined
    || request.gripTarget || request.additionalPlacements || request.mutualGaze || request.poseId || request.surfaceHeightMeters !== undefined
    || original.cast || original.targets.length !== 1) return;
  const next = STAGE_BACKDROPS.find(row => row.entry === request.entry);
  if (!next || next.entry.kind !== "stage-prop" || next.asset.sha256 !== "sha256:" + next.entry.sha256
    || next.asset.id !== next.entry.id || next.asset.byteSize !== next.entry.byteLength) return;
  const target = currentBackdrop(h, next.asset.sha256);
  if (!target || target.item.instanceId !== original.instanceId || target.item.modelId !== original.modelId) return;
  const { root, group, source, yaw } = target;
  const frame = new Matrix4().makeRotationY(-yaw);
  const previous = measureStageBoundsInFrame(root, frame);
  if (!previous) return;
  const size = previous.getSize(new Vector3());
  const ratio = size.y / source.asset.bounds[1];
  const tolerance = 0.002 * ratio;
  if (!(ratio > 0) || size.distanceTo(new Vector3(...source.asset.bounds).multiplyScalar(ratio)) > tolerance) return;
  const dimensions = new Vector3(...next.asset.bounds).multiplyScalar(ratio);
  const center = previous.getCenter(new Vector3()).setY(previous.min.y + dimensions.y / 2).setZ(previous.max.z - dimensions.z / 2);
  const expected = new Box3().setFromCenterAndSize(center, dimensions);
  const positionOffset = center.setY(previous.min.y).applyMatrix4(frame.clone().invert()).toArray();
  if (![...positionOffset, ...dimensions].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return;
  const transform = root.matrixWorld.clone();
  const selected = h.selectedIdsRef?.current ?? h.selectedIds;
  const linked = h.effectiveSelectedSharedCharacterElementId;
  const token = h.placementTokenSequenceRef?.current;
  const isCurrent = (snapshot?: object) => {
    if (!original.isCurrent(snapshot) || (h.selectedIdsRef?.current ?? h.selectedIds) !== selected
      || h.effectiveSelectedSharedCharacterElementId !== linked || h.placementTokenSequenceRef?.current !== token) return false;
    const live = currentBackdrop(h, next.asset.sha256);
    if (!live || live.root !== root || live.group !== group || live.sources !== target.sources
      || live.item.instanceId !== original.instanceId || live.source !== source) return false;
    root.updateWorldMatrix(true, false);
    return transform.equals(root.matrixWorld);
  };
  const replacement: StudioStageReplacement = {
    ...original, isCurrent,
    assertSettingFit(ctx, placements) {
      const reject = () => {
        throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
          "기존 배경을 유지했어요. 원본과 잠금 상태를 확인하고 다른 물체와 겹치지 않게 자리를 비워 주세요.");
      };
      const model = placements[0];
      if (placements.length !== 1 || !model || !isCurrent()) return reject();
      const cached = readStudioBg3dModelCacheEntry(ctx.modelRootCacheRef.current, model.modelId, ctx.materialBackend);
      if (!cached || cached.record.contentHash !== next.asset.sha256 || model.rotation[0] !== 0 || model.rotation[2] !== 0
        || !Number.isFinite(model.rotation[1]) || Math.abs(model.rotation[1] - yaw) > 1e-5
        || !model.scale.every(value => Number.isFinite(value) && value > 0)) return reject();
      const local = new Matrix4().makeScale(...model.scale).setPosition(new Vector3(...model.position).applyMatrix4(frame));
      const actual = measureStageBoundsInFrame(cached.root, local);
      if (!actual || actual.min.distanceTo(expected.min) > tolerance || actual.max.distanceTo(expected.max) > tolerance
        || !hasRoom(h, original.instanceId, frame, actual)) reject();
    },
  };
  const staged: readonly StageSpawnSpec[] = [{
    entry: next.entry, positionOffset, rotationYRadians: yaw, surfaceHeightMeters: dimensions.y,
  }];
  return { replacement, models: staged };
}
