import type { Object3D } from "three";

import { MAX_WORLD_COORDINATE, normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import type { StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import type { StudioBg3dModelNode, StudioBg3dVec3 } from "./studio-bg3d-scene-document";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";
import type { StudioBg3dTemplateSources } from "./studio-bg3d-template-switch-plan";
import { isStudioStageCastModel } from "./studio-stage-actor-catalog";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { hasStagePlacement } from "./studio-stage-dialogue-pair";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { captureStageImportLayout, projectStageFloorSize, resolveStageSceneOffset } from "./studio-stage-scene-offset";
import {
  chooseWebtoonStageActor, inWebtoonScreenOrder, isWebtoonStageCast,
  planWebtoonStageScene, type StudioWebtoonScene,
} from "./studio-stage-webtoon-scenes";

const profiles = ["desktop", "mobile"] as const;
type Member = ReturnType<typeof planWebtoonStageScene>[number];
type StageFrame = { readonly origin: StudioBg3dVec3; readonly yaw: number };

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

function finiteVector(value: StudioBg3dVec3) {
  return Array.isArray(value) && value.length === 3
    && Number.isFinite(value[0]) && Number.isFinite(value[1]) && Number.isFinite(value[2]);
}

function sameVector(a: StudioBg3dVec3, b: StudioBg3dVec3) {
  return finiteVector(a) && finiteVector(b) && a.every((value, i) => value === b[i]);
}

/** 정규화할 때 비정상 회전은 0으로 바뀌므로 원래 세 성분부터 검사한다. */
function sameRotation(a: StudioBg3dVec3, b: StudioBg3dVec3) {
  return finiteVector(a) && finiteVector(b) && sameVector(normalizedRotation(a), normalizedRotation(b));
}

/** 복제본이 물려받은 표시나 사용자가 움직인 소품을 자동 배치의 기준으로 삼지 않는다. */
export function matchesStagePlacement(model: BgCustomModelInstance | StudioBg3dModelNode, sceneId: string) {
  const mark = model.stagePlacement;
  const current = "transform" in model ? model.transform : model;
  return Boolean(mark && model.id.trim() && mark.ownerId === model.id && mark.sceneId === sceneId
    && sameVector(mark.position, current.position) && sameRotation(mark.rotation, current.rotation)
    && sameVector(mark.scale, current.scale));
}

/** GLB 원점에서 바닥 중심을 복원한 뒤, 장면 속 지정석을 빼면 당시 묶음의 이동과 회전만 남는다. */
function stageFrame(model: BgCustomModelInstance, member: Member, source: PropSource): StageFrame | undefined {
  const height = member.entry.furnitureHeightMeters;
  const [pitch, yaw, roll] = model.rotation;
  if (!height || pitch !== 0 || roll !== 0) return;
  try {
    const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(source.root);
    const scale = model.scale[0];
    if (scale <= 0 || !model.scale.every(v => v === scale) || Math.abs(scale * size[1] - height) > 1e-6) return;
    const contact = studioBg3dPositionAtContact(model.position, localInsertionPoint, yaw, -scale);
    const turn = normalizedRotation([0, yaw - member.rotationYRadians, 0])[1];
    return { origin: studioBg3dPositionAtContact(contact, member.positionOffset, turn, 1), yaw: turn };
  } catch {
    return;
  }
}

function placeMember(member: Member, frame: StageFrame): Member {
  return {
    ...member,
    positionOffset: studioBg3dPositionAtContact(frame.origin, member.positionOffset, frame.yaw, -1),
    rotationYRadians: member.rotationYRadians + frame.yaw,
  };
}

/** 인물 뒤에 비스듬히 놓았던 긴 건물은 월드 축으로 감싼 상자 대신 당시 배치 축에서 대조한다. */
function overlapsCast(live: StudioBg3dLiveSceneSnapshot, host: StageTemplateMemberSources, props: readonly Member[], frame: StageFrame) {
  const customModels = live.customModels.filter(model => model.visible !== false
    && isStudioStageCastModel(model, host.genericModelClassifications));
  const { primitiveObjectsRef, sharedCharacters } = host;
  if (!customModels.length && !sharedCharacters?.length) return false;
  if (customModels.some(model => {
    const group = primitiveObjectsRef?.current.get(model.id);
    return host.failedCloneIds?.has(model.id) || host.readyCloneIds?.has(model.id) === false
      || (group ? !stageModelTransformCurrent(model, group) : model.parentId);
  })) return true;
  const layout = captureStageImportLayout({ customModels, primitiveObjectsRef, sharedCharacters }, "set", undefined,
    () => "cast", { position: frame.origin, rotationYRadians: frame.yaw });
  if (!layout || layout.obstacles.length !== customModels.length + (sharedCharacters?.length ?? 0)) return true;
  return layout.obstacles.some(box => {
    const [x, , z] = studioBg3dPositionAtContact([0, 0, 0], [box.x, 0, box.z], -frame.yaw, -1);
    const actor = projectStageFloorSize(box.halfWidth * 2, box.halfDepth * 2, frame.yaw);
    return props.some(member => {
      const [px, , pz] = member.positionOffset;
      const prop = projectStageFloorSize(...member.footprintMeters, member.rotationYRadians);
      return Math.abs(x - px) < (actor.width + prop.width) / 2 && Math.abs(z - pz) < (actor.depth + prop.depth) / 2;
    });
  });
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
  const props = members.filter(item => item.entry.kind === "stage-prop");
  const sources = new Map(profiles.flatMap(device => planWebtoonStageScene(scene, device, false)
    .map(({ entry }) => ["sha256:" + entry.sha256, entry] as const)));
  const read = (current: StageTemplateMemberSources) => {
    if (profile !== current.deviceQuality?.profile || key !== JSON.stringify(requested)
      || current.sharedCharacters?.some(actor => !hasStagePlacement(actor))) return null;
    const nodes = new Map(live.document.nodes.map(node => [node.id, node]));
    const attachments = new Map(live.document.attachments.map(item => [item.id, item]));
    if (nodes.size !== live.document.nodes.length || attachments.size !== live.document.attachments.length) return null;
    const reused = new Map<string, BgCustomModelInstance>();
    const independent: BgCustomModelInstance[] = [];
    let frame: StageFrame | undefined;
    for (const model of live.customModels) {
      const { id, modelId } = model;
      const node = nodes.get(id);
      const saved = node?.kind === "model" ? attachments.get(node.attachmentId) : undefined;
      const file = current.attachmentByStorageModelIdRef?.current.get(modelId);
      const rows = current.modelLibrary?.filter(row => row.id === modelId) ?? [];
      const entry = file && sources.get(file.hash);
      const cache = current.modelRootCacheRef?.current;
      const cached = cache && readStudioBg3dModelCacheEntry(cache, modelId, current.materialBackend);
      if (!entry && !sources.has(saved?.hash ?? "") && !sources.has(cached?.record.contentHash ?? "")
        && !rows.some(row => sources.has(row.contentHash ?? ""))) {
        if ((model.stagePlacement?.sceneId === scene.id || node?.kind === "model" && node.stagePlacement?.sceneId === scene.id)
          && !isStudioStageCastModel(model, current.genericModelClassifications)) return null;
        continue;
      }
      const prop = props.find(item => item.entry.sha256 === entry?.sha256);
      if (!prop || !file || !entry || reused.has(entry.id) || !cached || file.source !== "local-library"
        || file.byteSize !== entry.byteLength || file.rights.licenseName !== entry.rightsLicenseTier
        || file.rights.status !== (entry.rightsLicenseTier === "CC0-1.0" ? "public-domain" : "licensed")
        || current.storageModelIdByAttachmentIdRef?.current.get(file.id) !== modelId
        || current.genericModelClassifications?.get(modelId) !== "prop"
        || parseStudioGeneric3dWorkflowMetadata(file)?.classification !== "prop"
        || cached.record.contentHash !== file.hash || cached.record.byteSize !== file.byteSize
        || rows.length > 1 || rows.some(row => !row.canUse || row.byteSize !== file.byteSize || row.contentHash && row.contentHash !== file.hash)
        || node && (node.kind !== "model" || node.attachmentId !== file.id || !saved
          || saved.hash !== file.hash || saved.byteSize !== file.byteSize || saved.source !== file.source
          || !sameVector(node.transform.position, model.position)
          || !sameVector(node.transform.scale, model.scale)
          || !sameRotation(node.transform.rotation, model.rotation))
        || model.visible === false || model.parentId || model.linkedSourceId || model.handGrip
        || model.billboard || model.animation || model.constraints || model.morph || model.pose || model.skpInteractions
        || current.failedCloneIds?.has(id) || current.readyCloneIds?.has(id) === false
        || current.sharedCharacters?.some(actor => actor.elementId === id)) return null;
      const group = current.primitiveObjectsRef?.current.get(id);
      if (group && !stageModelTransformCurrent(model, group)) return null;
      if (prop === members[0]) {
        // 같은 건물을 축소해 소품으로 둔 경우에는 실제 영역을 확인하고 독립된 채 남긴다.
        if (model.stagePlacement || node?.kind === "model" && node.stagePlacement
          || !readStudioBg3dObjectWorldBounds(group)) return null;
        independent.push(model);
        continue;
      }
      if (!matchesStagePlacement(model, scene.id)
        || node?.kind === "model" && !matchesStagePlacement(node, scene.id)) return null;
      const placement = stageFrame(model, prop, cached);
      if (!placement) return null;
      if (frame && (frame.origin.some((v, i) => Math.abs(v - placement.origin[i]) > 1e-6)
        || Math.abs(normalizedRotation([0, frame.yaw - placement.yaw, 0])[1]) > 1e-6)) return null;
      frame ??= placement;
      reused.set(entry.id, model);
    }
    if (frame && overlapsCast(live, current, props, frame)) return null;
    const imports = members.filter(item => !reused.has(item.entry.id)).map(item => frame ? placeMember(item, frame) : item);
    if (imports.some(item => !item.positionOffset.every(v => Number.isFinite(v) && Math.abs(v) <= MAX_WORLD_COORDINATE))) return null;
    if (independent.length && resolveStageSceneOffset({
      customModels: independent, primitiveObjectsRef: current.primitiveObjectsRef,
    }, imports).some(value => value !== 0)) return null;
    const incoming = imports.filter(item => item.entry.kind !== "stage-prop");
    if (incoming.length && resolveStageSceneOffset({
      customModels: live.customModels, primitiveObjectsRef: current.primitiveObjectsRef,
      sharedCharacters: current.sharedCharacters,
    }, incoming).some(value => value !== 0)) return null;
    return { imports, reused };
  };
  const captured = read(host);
  if (!captured) return null;
  const { imports, reused } = captured;
  const verified = JSON.stringify(imports);
  const stamp = () => JSON.stringify(live.customModels.map(item => [
    item.id, item.modelId, item.position, item.rotation, item.scale, item.locked, item.visible, item.stagePlacement,
  ]));
  const before = stamp();
  return {
    imports,
    isCurrent(current: StageTemplateMemberSources) {
      if (stamp() !== before || verified !== JSON.stringify(imports)) return false;
      const next = read(current);
      return Boolean(next && verified === JSON.stringify(next.imports) && next.reused.size === reused.size
        && [...reused].every(([id, model]) => next.reused.get(id) === model));
    },
  };
}
