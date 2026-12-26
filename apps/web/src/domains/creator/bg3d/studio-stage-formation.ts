import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioShared3dCharacterSource, StudioShared3dCharacterStageTransform } from "../workspace/shared-3d-scene-bridge";
import { parseStudioShared3dCharacterStageTransform, studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

type Placement = StudioShared3dCharacterStageTransform;
type Direction = "undo" | "redo";

interface PlacementChange {
  readonly before: Placement;
  readonly after: Placement;
}

export interface LinkedPlacementChange extends PlacementChange {
  readonly elementId: string;
  readonly runtimeKey: string;
}

interface ModelPlacementChange extends PlacementChange {
  readonly id: string;
  readonly modelId: string;
}

/** 이력에는 바꾸는 좌표만 남긴다. 원고 인물의 포즈와 장면 모델의 다른 속성은 각자 보존한다. */
export interface StageFormation {
  readonly linked: readonly LinkedPlacementChange[];
  readonly models: readonly ModelPlacementChange[];
}

export interface StageFormationPatch {
  readonly nodeId: string;
  readonly sourceType: "customModel" | "sharedCharacter";
  readonly position: Placement["position"];
  readonly rotationY?: number;
}

type Availability = Pick<StudioStageSpawnerHostLike, "readyCloneIds" | "failedCloneIds" | "modelLibrary">;

function validPosition(position: Placement["position"]) {
  return Array.isArray(position) && position.length === 3
    && Number.isFinite(position[0]) && Number.isFinite(position[1]) && Number.isFinite(position[2]);
}

function samePlacement(a: Placement, b: Placement) {
  return a.rotationY === b.rotationY && a.position.every((value, axis) => value === b.position[axis]);
}

export function hasStageFormationChange(formation: StageFormation) {
  return formation.linked.some(({ before, after }) => !samePlacement(before, after))
    || formation.models.some(({ before, after }) => !samePlacement(before, after));
}

// 로컬 장면은 연결 인물의 ±10m 한계보다 넓다. 위치와 방향을 복사해 가변 호스트와 이력을 분리한다.
function modelPlacement(position: Placement["position"], rotationY: number): Placement | null {
  if (!validPosition(position) || !Number.isFinite(rotationY)) return null;
  const point: [number, number, number] = [...position];
  return Object.freeze({ position: Object.freeze(point), rotationY });
}

function uniqueIndex<T>(rows: readonly T[], idOf: (row: T) => string) {
  const index = new Map<string, T | null>();
  for (const row of rows) {
    const id = idOf(row);
    index.set(id, index.has(id) ? null : row);
  }
  return index;
}

/** 같은 장면의 원고·모델·장착 소품을 일괄 명령 하나로 전달한다. 축별 변경으로 나누지 않는다. */
export function commitStageFormationOnHost(
  host: StudioStageSpawnerHostLike,
  requested: readonly StageFormationPatch[],
  instances: NonNullable<StudioStageSpawnerHostLike["customModels"]>,
): boolean {
  if (!host.commitStageFormation || host.frozenCut || requested.length < 2) return false;
  const patches = host.withStageAccessories ? host.withStageAccessories(requested, instances) : requested;
  if (!patches) return false;
  // 좌표 계산에 사용한 모델 ID를 보낸다. 그사이 교체된 인물을 움직이지 않도록 저장 직전 정본과 비교한다.
  const modelsById = uniqueIndex(instances, model => model.id);
  const actorsById = uniqueIndex(host.sharedCharacters ?? [], actor => actor.elementId);
  const linked: LinkedPlacementChange[] = [];
  const models: ModelPlacementChange[] = [];
  for (const { sourceType, nodeId, position, rotationY } of patches) {
    if (!nodeId?.trim()) return false;
    if (sourceType === "sharedCharacter") {
      const actor = actorsById.get(nodeId);
      if (host.sharedStageUpdateBlockedReason || !actor || actor.locked || !actor.runtimeKey?.trim() || actor.compatibility?.previewOmissions.length
        || host.sharedCharacterCaptureElementIds?.includes(nodeId) === false
        || (host.sharedCharacterStatuses && host.sharedCharacterStatuses[actor.runtimeKey] !== "ready")) return false;
      const before = parseStudioShared3dCharacterStageTransform(actor.stageTransform);
      const after = parseStudioShared3dCharacterStageTransform({ position, rotationY: rotationY ?? before?.rotationY });
      if (!before || !after || actor.placementHash !== studioShared3dCharacterStageTransformHash(before)) return false;
      actorsById.delete(nodeId);
      linked.push(Object.freeze({ elementId: nodeId, runtimeKey: actor.runtimeKey, before, after }));
    } else {
      const instance = modelsById.get(nodeId);
      if (!instance?.modelId?.trim() || instance.visible === false || instance.locked || host.failedCloneIds?.has(nodeId)
        || host.readyCloneIds?.has(nodeId) === false) return false;
      const before = modelPlacement(instance.position ?? [0, 0, 0], instance.rotation?.[1] ?? 0);
      const after = before && modelPlacement(position, rotationY ?? before.rotationY);
      if (!before || !after) return false;
      modelsById.delete(nodeId);
      models.push(Object.freeze({ id: nodeId, modelId: instance.modelId, before, after }));
    }
  }
  return host.commitStageFormation(Object.freeze({ linked: Object.freeze(linked), models: Object.freeze(models) }));
}

/** 재실행도 최초 실행과 같이 before에서 after로 간다. 하나라도 바뀌었으면 아무 위치도 쓰지 않는다. */
export function planStageFormationModels(
  instances: readonly BgCustomModelInstance[],
  moves: StageFormation["models"],
  direction: Direction,
  availability: Availability,
): readonly BgCustomModelInstance[] | null {
  if (!moves.length) return instances;
  const byId = uniqueIndex(instances, model => model.id);
  const library = uniqueIndex(availability.modelLibrary ?? [], model => model.id);
  const replacements = new Map<string, BgCustomModelInstance>();
  for (const { id, modelId, before, after } of moves) {
    const model = byId.get(id);
    const row = library.get(modelId);
    if (!model || !modelId?.trim() || model.modelId !== modelId || model.locked || model.visible === false
      || row === null || row?.canUse === false || availability.failedCloneIds?.has(id) || availability.readyCloneIds?.has(id) === false
      || !validPosition(model.rotation) || !validPosition(model.position) || !validPosition(model.scale)) return null;
    const source = direction === "undo" ? after : before;
    const target = direction === "undo" ? before : after;
    if (!validPosition(source.position) || !samePlacement({ position: model.position, rotationY: model.rotation[1] }, source)
      || !validPosition(target.position) || !Number.isFinite(target.rotationY)) return null;
    byId.delete(id);
    if (samePlacement(source, target)) continue;
    replacements.set(id, {
      ...model, position: [...target.position], rotation: [model.rotation[0], target.rotationY, model.rotation[2]],
    });
  }
  return replacements.size ? instances.map(model => replacements.get(model.id) ?? model) : instances;
}

export function planStageFormationCharacters(
  characters: readonly StudioShared3dCharacterSource[],
  captureIds: readonly string[],
  moves: StageFormation["linked"],
  direction: Direction,
) {
  const byId = uniqueIndex(characters, actor => actor.elementId);
  const changes = new Map<string, Placement>();
  for (const { elementId, runtimeKey, before, after } of moves) {
    const actor = byId.get(elementId);
    if (!actor || !captureIds.includes(elementId) || actor.locked || actor.runtimeKey !== runtimeKey) return null;
    const source = parseStudioShared3dCharacterStageTransform(direction === "undo" ? after : before);
    const target = parseStudioShared3dCharacterStageTransform(direction === "undo" ? before : after);
    if (!source || !target || actor.placementHash !== studioShared3dCharacterStageTransformHash(source)) return null;
    byId.delete(elementId);
    if (!samePlacement(source, target)) changes.set(elementId, target);
  }
  return changes;
}
