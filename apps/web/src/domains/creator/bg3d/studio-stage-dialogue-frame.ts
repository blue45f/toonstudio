import { Vector3 } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dViewportFramingState } from "./studio-bg3d-camera-application";
import { frameStudioBg3dEnvironmentTransform } from "./studio-bg3d-environment-camera";
import { getStudioBg3dEnvironmentAssetByHash, type StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dLiveSceneSnapshot } from "./studio-bg3d-scene-removal";
import type { StudioBg3dVec3 } from "./studio-bg3d-scene-document";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { stageBodyRig } from "./studio-stage-body-rig";
import { isStageDialogueActorHash } from "./studio-stage-dialogue-acting";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { stageWebtoonActorForHash, stageWorkshopActorForHash } from "./studio-stage-model-identity";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { stageFloorAt, stageLocationRooms, type SupportRoom } from "./studio-stage-support-surface";

interface Viewpoint {
  readonly position: StudioBg3dVec3;
  readonly near?: number;
}

// 세부 컷이 소품 쪽을 향하는 장소는 전체 구도의 발판에서 두 사람을 바라본다.
const WIDE_VIEWPOINTS = new Map<string, Viewpoint>([
  ["botanical_glasshouse.glb", { position: [3.2539, 1.8, 5.4099] }],
  ["botanical_illustration_room.glb", { position: [-1.2552, 1.732, 0.7428], near: 1.84 }],
  ["coastal_signal_station.glb", { position: [1.2786, 3.34, 0.2763] }],
  ["harbor_boat_repair_shed.glb", { position: [1.4716, 1.814, 3.3469] }],
  ["fantasy_ruin_courtyard.glb", { position: [3.5285, 1.78, 3.9608] }],
  ["urban_neon_alley.glb", { position: [-0.9, 1.46, 7.58] }],
]);

// 카운터·난간·기둥이 손과 표정을 가리지 않도록 두 사람 사이의 축에 가깝게 잡는다.
const DETAIL_VIEWPOINTS = new Map<string, Viewpoint>([
  ["kr_atelier_cafe_interior.glb", { position: [-2.66, 1.64, -0.23] }],
  ["hangang_riverside_pavilion.glb", { position: [0.6, 1.75, 1.99] }],
  ["rofan_imperial_palace_hall_balcony.glb", { position: [-6.65, 1.6, 4.8] }],
]);

function dialogueShot(asset: StudioBg3dEnvironmentAsset) {
  const marks = getStageLocationMarks(asset.fileName);
  if (!marks) return;
  const file = asset.fileName.replace(/-mobile\.glb$/u, ".glb");
  const wide = WIDE_VIEWPOINTS.get(file);
  if (wide && marks.wide.duo) return { lens: wide, points: marks.wide.duo };
  const lens: Viewpoint | undefined = DETAIL_VIEWPOINTS.get(file) ?? asset.detailCamera;
  if (lens && marks.detail?.duo) return { lens, points: marks.detail.duo };
}

type DialogueShot = NonNullable<ReturnType<typeof dialogueShot>>;

interface RequestHost {
  readonly attachmentByStorageModelIdRef: { readonly current: ReadonlyMap<string, { readonly hash: string }> };
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
}

type Cache = Pick<StudioBg3dModelRootCacheEntry, "root" | "runtimeVariant"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash">;
};

type FrameHost = RequestHost & Parameters<typeof planStageFormationModels>[3] & {
  readonly physicsRuntimeSourceRef: { readonly current: StudioBg3dLiveSceneSnapshot };
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, Cache> };
  readonly primitiveObjectsRef: { readonly current: ReadonlyMap<string, import("three").Object3D> };
  readonly readyCloneIds: ReadonlySet<string>;
  readonly failedCloneIds: ReadonlySet<string>;
};

function locationOf(model: BgCustomModelInstance, hash: string) {
  return {
    id: model.id, modelId: model.modelId, hash,
    position: [...model.position], rotation: [...model.rotation], scale: [...model.scale],
    ...(model.bodyProportions ? { bodyProportions: { ...model.bodyProportions } } : {}),
  };
}

export interface StageDialogueFrameRequest {
  readonly room: ReturnType<typeof locationOf>;
  readonly actors: readonly ReturnType<typeof locationOf>[];
}

function dialogueModelHash(h: RequestHost, model: BgCustomModelInstance) {
  if (model.parentId != null || model.linkedSourceId || model.visible === false || model.animation
    || model.handGrip || h.effectivelyVisibleLayerIds?.has(model.id) === false
    || model.constraints?.enabled && (model.constraints.aims.length || model.constraints.twoBoneIks.length)
    || model.scale.some(value => !Number.isFinite(value) || value <= 0 || Math.abs(value - model.scale[0]) > 1e-5)
    || Math.abs(model.rotation[0]) > 1e-5 || Math.abs(model.rotation[2]) > 1e-5) return;
  return h.attachmentByStorageModelIdRef?.current.get(model.modelId)?.hash;
}

export function supportsStageDialoguePair(h: RequestHost, model: BgCustomModelInstance) {
  const hash = dialogueModelHash(h, model);
  const room = hash && getStudioBg3dEnvironmentAssetByHash(hash);
  return Boolean(room && dialogueShot(room));
}

/** 정확히 한 장소와 두 인물만 있어 이동 대상을 따로 고를 필요가 없을 때 제공한다. */
export function stageDialogueFrameRequest(
  h: RequestHost, models: readonly BgCustomModelInstance[],
): StageDialogueFrameRequest | undefined {
  if (models.length !== 3) return;
  const actors: ReturnType<typeof locationOf>[] = [];
  let room: ReturnType<typeof locationOf> | undefined;
  for (const model of models) {
    const hash = dialogueModelHash(h, model);
    if (!hash) return;
    if (isStageDialogueActorHash(hash) || stageWebtoonActorForHash(hash) || stageWorkshopActorForHash(hash)) {
      if (model.locked) return;
      actors.push(locationOf(model, hash));
    } else {
      const venue = getStudioBg3dEnvironmentAssetByHash(hash);
      if (room || !venue || !dialogueShot(venue)) return;
      room = locationOf(model, hash);
    }
  }
  return room && actors.length === 2 ? { room, actors } : undefined;
}

function dialogueCamera(
  room: SupportRoom, shot: DialogueShot, tallest: number, frame: StudioBg3dViewportFramingState, ratio?: number | null,
) {
  const v = frame.viewportAspect, out = ratio ?? v;
  if (!(v > 0 && out > 0 && Number.isFinite(v) && Number.isFinite(out))) return;
  const scale = new Vector3().setFromMatrixColumn(room.sourceToWorld, 1).length();
  // 장소 배율이 달라도 배우의 실제 정수리와 손짓이 대화 컷 안에 남도록 한다.
  const body = tallest / scale;
  if (!(body > 0 && Number.isFinite(body))) return;
  const { lens, points: [a, b] } = shot;
  const target = new Vector3(...a).lerp(new Vector3(...b), 0.5);
  target.y += body * 0.705;
  const width = Math.hypot(a[0] - b[0], a[2] - b[2]) + body * 0.35;
  // 프레임과 원고의 교집합에서 두 얼굴을 확보한다. 세로 컷에서는 가로 여백을 우선한다.
  const height = Math.max(body * 0.81 * Math.max(1, out / v), width / Math.min(v, out));
  const distance = new Vector3(...lens.position).distanceTo(target);
  const angle = 360 / Math.PI * Math.atan(height / (2 * distance));
  const next = frameStudioBg3dEnvironmentTransform(
    { position: lens.position, target: target.toArray(), fovDegrees: Math.min(76, angle) }, frame.view, room.sourceToWorld,
  );
  return next && { ...next, nearClip: (lens.near ?? 0.1) * scale };
}

/** 클릭 직전의 장면·점유 상태와 실제 발판까지 일치해야 구도와 위치를 함께 반영한다. */
export function planStageDialogueFrame(
  h: FrameHost,
  request: StageDialogueFrameRequest,
  frame: StudioBg3dViewportFramingState,
  backend?: StudioBg3dMaterialBackend | "webgl2",
) {
  const live = h.physicsRuntimeSourceRef.current;
  const current = stageDialogueFrameRequest(h, live.customModels);
  if (live.primitives.length || !current || JSON.stringify(current) !== JSON.stringify(request)) return;
  const ids = new Set(current.actors.map(actor => actor.id));
  if (ids.size !== 2 || stageLiveSelectionIssue(live, ids) || !h.readyCloneIds.has(current.room.id)
    || h.failedCloneIds.has(current.room.id)) return;
  const room = stageLocationRooms(h).find(r => r.id === current.room.id);
  const shot = room && dialogueShot(room.asset);
  if (!room || !shot) return;
  let tallest = 0;
  const feet = shot.points.map(p => new Vector3(...p).applyMatrix4(room.sourceToWorld));
  if (Math.hypot(feet[0].x - feet[1].x, feet[0].z - feet[1].z) < 0.58) return;
  const moves: StageFormation["models"][number][] = [];
  for (const [i, actor] of current.actors.entries()) {
    const model = live.customModels.find(node => node.id === actor.id);
    const cached = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, actor.modelId, backend);
    if (!model || !cached || cached.record.contentHash !== actor.hash) return;
    const here = feet[i], there = feet[1 - i];
    const y = stageFloorAt(room, here.x, here.z);
    if (y == null || Math.abs(y - here.y) > 0.12) return;
    const rotationY = Math.atan2(there.x - here.x, there.z - here.z);
    let offset: StudioBg3dVec3;
    try {
      const root = stageBodyRig(cached.root, actor.hash, model.bodyProportions);
      if (!root) return;
      const metric = measureStudioBg3dPlacementAsset(root);
      offset = metric.localInsertionPoint;
      tallest = Math.max(tallest, metric.size[1] * model.scale[1]);
    } catch {
      return;
    }
    const position = studioBg3dPositionAtContact([here.x, y, here.z], offset, rotationY, model.scale[0]);
    moves.push({
      id: model.id, modelId: model.modelId, before: { position: model.position, rotationY: model.rotation[1] },
      after: { position, rotationY },
    });
  }
  const view = dialogueCamera(room, shot, tallest, frame, live.document.output.exportAspectRatio);
  if (!view) return;
  const models = planStageFormationModels(live.customModels, moves, "redo", h);
  return models && h.physicsRuntimeSourceRef.current === live ? { live, models, view } : undefined;
}
