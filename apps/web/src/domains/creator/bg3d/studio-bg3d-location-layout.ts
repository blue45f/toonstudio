import { Euler, Group, Raycaster, Vector3, type Object3D } from "three";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { computeStageCameraMatrixTransform } from "./studio-bg3d-camera-matrix";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { frameStudioBg3dPlacedEnvironmentCamera } from "./studio-bg3d-environment-camera";
import type { StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { nameNewStudioBg3dCustomModel, splitStudioBg3dInstanceNameStem } from "./studio-bg3d-instance-naming";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { copyStudioBg3dMetricInstanceScale, resolveStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { stageFloorAt, stageSupportRooms } from "./studio-stage-support-surface";
import { stageSettingHasClearance } from "./studio-stage-setting-clearance";
import type { LocationActorContact } from "./studio-bg3d-location-linked-actor";

type Model = BgCustomModelInstance;
type Source = Pick<StudioBg3dModelRootCacheEntry, "root" | "normalizationScale">;
type CastHost = Pick<StudioBg3dEditorHostBag, "readyCloneIds" | "failedCloneIds" | "modelLibrary">;
type Point = readonly [number, number, number];

function contactOffset(local: Point, scale: Point, rotation: Point) {
  return new Vector3(...local).multiply(new Vector3(...scale)).applyEuler(new Euler(...rotation));
}

/** 발을 잴 때 확인한 머리카락·손끝까지 내보내기 영역 안에 둔다. */
export function frameInitialLocationActor(
  actor: LocationActorContact, yaw: number, view: StudioBg3dCameraSettings,
  viewportAspect: number, exportAspectRatio?: number | null,
) {
  const { bounds, subject } = actor;
  const pose = computeStageCameraMatrixTransform({
    shotId: "full", angleId: "eye-level", orbitId: "front", lensId: "standard",
    subjectCenter: subject.feet.toArray(), subjectHeightMeters: bounds.max[1] - bounds.min[1], subjectYawRadians: yaw,
  });
  return fitStudioBg3dCameraToBounds({
    camera: { ...view, ...pose }, bounds, viewportAspect, exportAspectRatio, padding: 1.12,
  });
}

/** 첫 장소만 원고 구도 쪽으로 돌린다. 이미 놓인 방을 바꿀 때는 사용자가 돌린 각도를 유지한다. */
export function placeInitialStudioLocation(
  destination: StudioBg3dEnvironmentAsset, source: Source, view: StudioBg3dCameraSettings, actor: LocationActorContact,
) {
  const mark = getStageLocationMarks(destination.fileName)?.wide.solo;
  if (!mark) return;
  const scale = resolveStudioBg3dMetricInstanceScale("authored-metres", source);
  const { size } = measureStudioBg3dPlacementAsset(source.root);
  if (size.some((length, axis) => length * scale[axis] > 10_000)) return;
  const model = createBgCustomModelInstance(destination.id, 0, scale);
  const camera = destination.camera.position;
  const { feet } = actor.subject;
  const direction = view.projection === "orthographic"
    ? new Vector3(...view.position).sub(new Vector3(...view.target))
    : new Vector3(...view.position).sub(feet);
  const yaw = Math.atan2(direction.x, direction.z) - Math.atan2(camera[0] - mark[0], camera[2] - mark[2]);
  model.rotation[1] = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return nameNewStudioBg3dCustomModel(model, destination.name, { primitives: [], customModels: [] });
}

/** 모델 원점이 아닌 사용자가 놓은 바닥 중앙을 유지한다. 양쪽 경계는 루트 정규화가 이미 적용된 값이다. */
export function placeChangedStudioLocation(
  model: Model, from: Source, to: Source, destination: StudioBg3dEnvironmentAsset, previousNames: readonly string[],
  actors: readonly Model[],
) {
  const previous = measureStudioBg3dPlacementAsset(from.root);
  const next = measureStudioBg3dPlacementAsset(to.root);
  const ratio = (from.normalizationScale ?? from.root.scale.x) / (to.normalizationScale ?? to.root.scale.x);
  const [x, y, z] = model.scale;
  const scale = copyStudioBg3dMetricInstanceScale([x * ratio, y * ratio, z * ratio]);
  const point = new Vector3(...model.position).add(contactOffset(previous.localInsertionPoint, model.scale, model.rotation));
  const position = point.sub(contactOffset(next.localInsertionPoint, scale, model.rotation)).toArray();
  if (![...position, ...next.size.map((value, i) => value * scale[i])].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return;
  const previousStem = model.name && splitStudioBg3dInstanceNameStem(model.name).stem;
  const named = previousStem && !previousNames.includes(previousStem) ? model.name : undefined;
  return nameNewStudioBg3dCustomModel({
    ...model, name: named, modelId: destination.id, position, scale, rotation: [...model.rotation],
  }, destination.name, { primitives: [], customModels: actors });
}

function upright(model: Model) {
  return model.scale.every(value => Number.isFinite(value) && value > 0 && Math.abs(value - model.scale[0]) < 1e-5)
    && Math.abs(model.rotation[0]) < 1e-5 && Math.abs(model.rotation[2]) < 1e-5;
}

/** 캐시 원본은 렌더 트리 밖에 남긴다. 정점·재질을 공유하는 임시 계층에서 실제 원본 행렬과 발판만 읽는다. */
function destinationRoom(location: Model, root: Object3D) {
  const instance = new Group();
  instance.position.set(...location.position);
  instance.rotation.set(...location.rotation);
  instance.scale.set(...location.scale);
  const source = root.clone(true);
  instance.add(source);
  // 래퍼에 렌더러의 발판 기록이 없으므로 정규화된 루트를 넘겨 sourceToWorld에 그 배율도 포함한다.
  return stageSupportRooms({
    customModels: [location], primitiveObjectsRef: { current: new Map([[location.id, source]]) },
  })[0];
}

/** 원고 인물의 배치·카메라는 고정하고, 검수한 촬영 지점을 실제 양발 아래로 옮긴다. */
export function fitLocationToLinkedActor(
  location: Model, destination: StudioBg3dEnvironmentAsset, root: Object3D,
  camera: StudioBg3dCameraSettings, actor: LocationActorContact,
) {
  if (!upright(location)) return;
  const room = destinationRoom(location, root);
  const mark = getStageLocationMarks(destination.fileName)?.wide.solo;
  if (!room || room.asset.sha256 !== destination.sha256 || !mark) return;
  const target = new Vector3(...mark).applyMatrix4(room.sourceToWorld);
  const surface = stageFloorAt(room, target.x, target.z);
  if (surface === null || Math.abs(surface - target.y) > 0.12) return;
  const delta = actor.subject.feet.clone().sub(target.setY(surface + actor.clearance));
  for (const foot of actor.contacts) {
    const floor = stageFloorAt(room, foot.x - delta.x, foot.z - delta.z);
    if (floor === null || Math.abs(floor + delta.y + actor.clearance - foot.y) > 0.045) return;
  }
  const position = new Vector3(...location.position).add(delta).toArray();
  if (!position.every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return;
  const model = { ...location, position };
  if (!stageSettingHasClearance([actor.subject], camera, [{ model, root }])) return;
  return { camera, customModels: [model] };
}

export function planChangedStudioLocation(
  h: CastHost, models: readonly Model[], location: Model, destination: StudioBg3dEnvironmentAsset,
  root: Object3D, actorRoot: (actor: Model) => Object3D | undefined, view: StudioBg3dCameraSettings, cameraLocked: boolean,
) {
  const camera = cameraLocked ? view : frameStudioBg3dPlacedEnvironmentCamera(destination.camera, view, location, root);
  if (!camera) return;
  const next = models.map(model => model.id === location.id ? location : model);
  const actors = next.filter(model => model.id !== location.id);
  if (!actors.length) return { camera, customModels: next };
  if (actors.length > 2 || !next.every(upright)) return;
  const room = destinationRoom(location, root);
  const marks = getStageLocationMarks(destination.fileName)?.wide;
  if (!room || room.asset.sha256 !== destination.sha256 || !marks) return;
  const points = actors.length === 2 ? marks.duo : [marks.solo];
  if (!points) return;
  const feet = points.map(p => new Vector3(...p).applyMatrix4(room.sourceToWorld));
  if (feet.length === 2 && Math.hypot(feet[0].x - feet[1].x, feet[0].z - feet[1].z) < 0.58) return;
  const moves: StageFormation["models"][number][] = [];
  for (const [index, actor] of actors.entries()) {
    const source = actorRoot(actor);
    const { x, y, z } = feet[index];
    const floor = stageFloorAt(room, x, z);
    if (!source || floor === null || Math.abs(y - floor) > 0.12) return;
    const bounds = measureStudioBg3dPlacementAsset(source);
    const clearance = new Raycaster(new Vector3(x, floor, z), new Vector3(0, 1, 0), 0.01, bounds.size[1] * actor.scale[1]);
    if (clearance.intersectObjects(room.parts, false).length) return;
    const facing = feet[1 - index] ?? new Vector3(...camera.position);
    const rotationY = Math.atan2(facing.x - x, facing.z - z);
    const position = studioBg3dPositionAtContact([x, floor, z], bounds.localInsertionPoint, rotationY, actor.scale[0]);
    moves.push({
      id: actor.id, modelId: actor.modelId, before: { position: actor.position, rotationY: actor.rotation[1] },
      after: { position, rotationY },
    });
  }
  const customModels = planStageFormationModels(next, moves, "redo", h);
  return customModels && { camera, customModels };
}
