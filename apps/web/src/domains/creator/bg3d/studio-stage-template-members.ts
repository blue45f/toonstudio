import type { Object3D } from "three";

import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";
import type { StudioBg3dTemplateSources } from "./studio-bg3d-template-switch-plan";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { resolveStageSceneOffset } from "./studio-stage-scene-offset";
import {
  chooseWebtoonStageActor, inWebtoonScreenOrder, isWebtoonStageCast,
  planWebtoonStageScene, type StudioWebtoonScene,
} from "./studio-stage-webtoon-scenes";

const profiles = ["desktop", "mobile"] as const;

interface PropSource {
  readonly root: Object3D;
  readonly runtimeVariant: string;
  readonly record: { readonly id: string; readonly contentHash: string; readonly byteSize: number };
}

export interface StageTemplateMemberSources extends StudioBg3dTemplateSources {
  readonly deviceQuality?: { readonly profile: StudioBg3dDeviceProfile };
  readonly primitiveObjectsRef?: { readonly current: ReadonlyMap<string, Object3D> };
  readonly modelRootCacheRef?: { readonly current: ReadonlyMap<string, PropSource> };
  readonly materialBackend?: StudioBg3dMaterialBackend;
}

/** 사용자가 바꾼 배역까지 원래 구도에 다시 놓아 보고, 다른 장면이나 기기의 항목이 섞인 요청은 거절한다. */
function verifiedMembers(scene: StudioWebtoonScene, requested: readonly StageSpawnSpec[], profile: StudioBg3dDeviceProfile) {
  const withCast = requested.some(item => item.entry.kind !== "stage-prop");
  const original = planWebtoonStageScene(scene, profile, withCast);
  if (original.length !== requested.length) return;
  const seats = original.filter(item => item.entry.kind === "rigged-character");
  const people = inWebtoonScreenOrder(scene, seats).map(item =>
    stageWebtoonActorForHash("sha256:" + requested[original.indexOf(item)].entry.sha256));
  const cast = people.length === 1 && people[0] ? chooseWebtoonStageActor(null, 0, people[0])
    : isWebtoonStageCast(people) ? people : null;
  const expected = cast ? planWebtoonStageScene(scene, profile, withCast, cast) : original;
  const members = requested.map(({ replaceTemplateInstance: _id, ...item }) => item);
  if (JSON.stringify(members) === JSON.stringify(expected)) return expected;
}

/** 인스턴스 원점에는 GLB의 바닥 중심 보정이 들어 있다. 파일의 원래 크기와 중심으로 가져오기 위치를 복원한다. */
function atPlannedPosition(model: BgCustomModelInstance, member: StageSpawnSpec, source: PropSource) {
  const height = member.entry.furnitureHeightMeters;
  const yaw = member.rotationYRadians;
  if (!height || yaw === undefined || !member.positionOffset) return false;
  try {
    const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(source.root);
    const scale = height / size[1];
    const position = studioBg3dPositionAtContact(member.positionOffset, localInsertionPoint, yaw, scale);
    const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    return position.every((v, i) => close(model.position[i], v))
      && [0, yaw, 0].every((v, i) => close(model.rotation[i], v) && close(model.scale[i], scale));
  } catch {
    return false;
  }
}

/** 남아 있는 부속 소품은 변경하지 않는다. 다른 위치의 동명 파일이나 검증할 수 없는 원본을 대신 쓰지 않는다. */
export function captureStageTemplateMembers(
  live: StudioBg3dLiveSceneSnapshot, host: StageTemplateMemberSources,
  scene: StudioWebtoonScene, requested: readonly StageSpawnSpec[],
) {
  const profile = host.deviceQuality?.profile;
  const members = profiles.filter(item => !profile || item === profile)
    .map(item => verifiedMembers(scene, requested, item)).find(item => item !== undefined);
  if (!members) return null;
  const key = JSON.stringify(requested);
  const incoming = members.filter(item => item.entry.kind !== "stage-prop");
  const props = members.filter(item => item.entry.kind === "stage-prop");
  const sources = new Map(profiles.flatMap(device => planWebtoonStageScene(scene, device, false)
    .map(({ entry }) => ["sha256:" + entry.sha256, entry] as const)));
  const read = (current: StageTemplateMemberSources) => {
    if (profile !== current.deviceQuality?.profile || key !== JSON.stringify(requested)) return null;
    if (incoming.length && resolveStageSceneOffset({
      customModels: live.customModels, primitiveObjectsRef: current.primitiveObjectsRef,
      sharedCharacters: current.sharedCharacters,
    }, incoming).some(value => value !== 0)) return null;
    const nodes = new Map(live.document.nodes.map(node => [node.id, node]));
    const attachments = new Map(live.document.attachments.map(item => [item.id, item]));
    const reused = new Map<string, BgCustomModelInstance>();
    for (const model of live.customModels) {
      const { id, modelId } = model;
      const node = nodes.get(id);
      const saved = node?.kind === "model" ? attachments.get(node.attachmentId) : undefined;
      const file = current.attachmentByStorageModelIdRef?.current.get(modelId);
      const rows = current.modelLibrary?.filter(row => row.id === modelId) ?? [];
      const entry = file && sources.get(file.hash);
      if (!entry && !sources.has(saved?.hash ?? "") && !rows.some(row => sources.has(row.contentHash ?? ""))) continue;
      const prop = props.find(item => item.entry.id === entry?.id);
      const cache = current.modelRootCacheRef?.current;
      const cached = cache && readStudioBg3dModelCacheEntry(cache, modelId, current.materialBackend);
      // 배경 본체와 겹치거나 한 자리에 후보가 여럿이면 임의로 하나를 고르지 않는다.
      if (!prop || prop === members[0] || !file || !entry || reused.has(entry.id) || !cached || file.source !== "local-library"
        || file.byteSize !== entry.byteLength || file.rights.licenseName !== entry.rightsLicenseTier
        || file.rights.status !== (entry.rightsLicenseTier === "CC0-1.0" ? "public-domain" : "licensed")
        || current.storageModelIdByAttachmentIdRef?.current.get(file.id) !== modelId
        || current.genericModelClassifications?.get(modelId) !== "prop"
        || parseStudioGeneric3dWorkflowMetadata(file)?.classification !== "prop"
        || cached.record.contentHash !== file.hash || cached.record.byteSize !== file.byteSize
        || rows.length > 1 || rows.some(row => !row.canUse || row.byteSize !== file.byteSize || row.contentHash && row.contentHash !== file.hash)
        || node && (node.kind !== "model" || node.attachmentId !== file.id || !saved
          || saved.hash !== file.hash || saved.byteSize !== file.byteSize || saved.source !== file.source)
        || model.visible === false || model.parentId || model.linkedSourceId || model.handGrip
        || current.failedCloneIds?.has(id) || current.readyCloneIds?.has(id) === false
        || current.sharedCharacters?.some(actor => actor.elementId === id)
        || !atPlannedPosition(model, prop, cached)) return null;
      reused.set(entry.id, model);
    }
    return reused;
  };
  const reused = read(host);
  if (!reused) return null;
  const imports = members.filter(item => !reused.has(item.entry.id));
  const verified = JSON.stringify(imports);
  const stamp = () => JSON.stringify(live.customModels.map(item => [
    item.id, item.modelId, item.position, item.rotation, item.scale, item.locked, item.visible,
  ]));
  const before = stamp();
  return {
    imports,
    isCurrent(current: StageTemplateMemberSources) {
      if (stamp() !== before || verified !== JSON.stringify(imports)) return false;
      const next = read(current);
      return Boolean(next && next.size === reused.size && [...reused].every(([id, model]) => next.get(id) === model));
    },
  };
}
