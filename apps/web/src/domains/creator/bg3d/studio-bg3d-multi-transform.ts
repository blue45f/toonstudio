import * as THREE from "three";

import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import {
  groundPrimitiveTransform,
  isBgObjectTransformBlocked,
  snapEulerRadians,
  snapVec3,
  type StudioBg3dSnapSettings,
} from "./studio-bg3d-object-ops";
import { hasStudioBg3dSelectedAncestor } from "./studio-bg3d-template-instance";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import {
  calculateStudioBg3dThreeWorldDeltaTransform,
  type StudioBg3dThreeLocalTransform,
} from "./studio-bg3d-three-hierarchy";

export type StudioBg3dGizmoTransformMode = "translate" | "rotate" | "scale";

/**
 * 다중 선택 기즈모 조작 시 현재 활성 변환 모드(이동·회전·크기)에 해당하는 축만 기준 오브젝트에 스냅한다.
 * 이동 중 기존 비격자 회전값이나 회전 중 기존 비격자 위치값이 스냅 격자로 뭉개지지 않게 지킨다.
 */
export function resolveStudioBg3dModeAwareDriverTransform(
  rawTransform: StudioBg3dThreeLocalTransform,
  mode: StudioBg3dGizmoTransformMode,
  snap: boolean,
  snapSettings: StudioBg3dSnapSettings,
): StudioBg3dThreeLocalTransform {
  const position: [number, number, number] = [...rawTransform.position];
  const rotation: [number, number, number] = [...rawTransform.rotation];
  // 쿼터니언을 오일러로 읽으면 같은 반 바퀴도 미세한 오차로 ±π가 된다.
  // 같은 기즈모 자세가 문서·숫자 입력·실행 취소에 서로 다른 회전으로 남지 않게 한다.
  if (mode === "rotate") {
    for (let axis = 0; axis < rotation.length; axis += 1) {
      if (Math.abs(Math.abs(rotation[axis]) - Math.PI) <= 1e-10) rotation[axis] = Math.PI;
    }
  }
  const scale: [number, number, number] = [...rawTransform.scale];
  if (!snap || !snapSettings.enabled) {
    return { position, rotation, scale };
  }
  if (mode === "translate") {
    return {
      position: snapVec3(position, snapSettings.translateStep, snapSettings.translateAxes),
      rotation,
      scale,
    };
  }
  if (mode === "rotate") {
    return {
      position,
      rotation: snapEulerRadians(rotation, snapSettings.rotateStepDegrees),
      scale,
    };
  }
  return { position, rotation, scale };
}

/**
 * 스냅 반영 후 기준 오브젝트의 실제 월드 행렬을 재구성한다.
 * 추종 오브젝트들이 스냅 전 기준 행렬이 아닌 스냅 후 기준 행렬과 동일한 강체 델타를 공유하도록 보장한다.
 */
export function composeStudioBg3dDriverWorldMatrix(
  driverLocal: StudioBg3dThreeLocalTransform,
  driverParentWorldMatrix?: THREE.Matrix4 | null,
): THREE.Matrix4 {
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(...driverLocal.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...driverLocal.rotation, "XYZ")),
    new THREE.Vector3(...driverLocal.scale),
  );
  return driverParentWorldMatrix ? driverParentWorldMatrix.clone().multiply(local) : local;
}

/**
 * 추종 오브젝트에 개별 격자 스냅을 중복 적용하지 않고, 기준 오브젝트의 강체 월드 델타만 그대로 전달해
 * 다중 선택된 오브젝트 사이의 상대 간격과 상대 회전을 보존한다.
 */
export function calculateStudioBg3dMultiSelectFollowerTransform(input: {
  readonly initialDriverWorldMatrix: THREE.Matrix4;
  readonly effectiveDriverWorldMatrix: THREE.Matrix4;
  readonly initialTargetWorldMatrix: THREE.Matrix4;
  readonly targetParentWorldMatrix?: THREE.Matrix4 | null;
}): StudioBg3dThreeLocalTransform | null {
  return calculateStudioBg3dThreeWorldDeltaTransform({
    initialDriverWorldMatrix: input.initialDriverWorldMatrix,
    currentDriverWorldMatrix: input.effectiveDriverWorldMatrix,
    initialTargetWorldMatrix: input.initialTargetWorldMatrix,
    targetParentWorldMatrix: input.targetParentWorldMatrix,
  });
}

function sameTuple3(
  left: readonly [number, number, number],
  right: readonly [number, number, number],
): boolean {
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}

/** 기즈모 드래그 시작 전후 장면 엔티티 변환 변경 여부를 판정한다. */
export function hasStudioBg3dEntityTransformChanged(
  before: {
    readonly primitives: readonly BgPrimitive[];
    readonly customModels: readonly BgCustomModelInstance[];
  },
  after: {
    readonly primitives: readonly BgPrimitive[];
    readonly customModels: readonly BgCustomModelInstance[];
  },
): boolean {
  if (
    before.primitives.length !== after.primitives.length ||
    before.customModels.length !== after.customModels.length
  ) {
    return true;
  }
  for (let index = 0; index < before.primitives.length; index += 1) {
    const prev = before.primitives[index];
    const next = after.primitives[index];
    if (
      !prev ||
      !next ||
      prev.id !== next.id ||
      !sameTuple3(prev.position, next.position) ||
      !sameTuple3(prev.rotation, next.rotation) ||
      !sameTuple3(prev.scale, next.scale)
    ) {
      return true;
    }
  }
  for (let index = 0; index < before.customModels.length; index += 1) {
    const prev = before.customModels[index];
    const next = after.customModels[index];
    if (
      !prev ||
      !next ||
      prev.id !== next.id ||
      !sameTuple3(prev.position, next.position) ||
      !sameTuple3(prev.rotation, next.rotation) ||
      !sameTuple3(prev.scale, next.scale)
    ) {
      return true;
    }
  }
  return false;
}

interface GroundTargetChecks {
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly isSupportModel?: (model: BgCustomModelInstance) => boolean;
}

/** 단면과 접지가 공유하는 X 키와 실제 명령의 대상 판정을 일치시킨다. */
export function studioBg3dGroundBlockReason(entity: BgPrimitive | BgCustomModelInstance, checks: GroundTargetChecks) {
  if (isBgObjectTransformBlocked(entity)) return "locked";
  if (entity.visible === false || checks.effectivelyVisibleLayerIds?.has(entity.id) === false) return "hidden";
  if (!("kind" in entity) && checks.isSupportModel?.(entity)) return "background";
  return null;
}

type Position = [number, number, number];
const GROUND_TOLERANCE = 1e-6;

interface GroundSelection extends GroundTargetChecks {
  readonly selectedIds: ReadonlySet<string>;
  readonly tabletopSupports?: ReadonlyMap<string, string>;
  readonly primitives: readonly BgPrimitive[];
  readonly customModels: readonly BgCustomModelInstance[];
  readonly readSceneObject: (id: string) => THREE.Object3D | undefined;
  readonly findSupportY?: (foot: Readonly<Position>, excludedIds: ReadonlySet<string>) => number | null;
}

/** 발밑의 월드 높이 차이를 부모 좌표계로 옮긴다. 회전·비균일 배율 때문에 로컬 Y만 바꾸면 수평으로 밀린다. */
function groundTarget(input: GroundSelection, entity: BgPrimitive | BgCustomModelInstance) {
  if (![...entity.position, ...entity.rotation, ...entity.scale].every(Number.isFinite)) return null;
  const object = input.readSceneObject(entity.id);
  let foot: Position;
  if (object) {
    object.updateWorldMatrix(true, true);
    if (entity.parentId && !object.parent) return null;
    const determinant = object.matrixWorld.determinant();
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) return null;
    // 점프를 끝낼 때는 자식 소품이나 치맛단 대신 지금 자세의 밑창을 지면에 맞춘다.
    const jump = !("kind" in entity) && entity.pose?.soleLift ? entity : null;
    if (jump && !stageModelTransformCurrent(jump, object)) return null;
    const body = jump ? stageContactFootprint(object)?.root ?? object : object;
    const bounds = "kind" in entity ? new THREE.Box3().setFromObject(object, true) : measureStudioBg3dModelBounds(body);
    if (bounds.isEmpty()) return null;
    const skin = jump && findStageWebtoonSkin(body);
    foot = bounds.getCenter(new THREE.Vector3()).setY(skin ? measureStageWebtoonSoleY(skin) : bounds.min.y).toArray();
  } else {
    // 캐시의 원본 크기로는 인물의 현재 자세와 원점에서 발까지의 거리를 알 수 없다.
    if (entity.parentId || !("kind" in entity)) return null;
    const onPlane = groundPrimitiveTransform(entity.kind, entity.position, entity.rotation, entity.scale);
    foot = [entity.position[0], entity.position[1] - onPlane[1], entity.position[2]];
  }
  if (!foot.every(Number.isFinite)) return null;
  return moveToGroundHeight(entity, object, (input.findSupportY?.(foot, input.selectedIds) ?? 0) - foot[1]);
}

function moveToGroundHeight(entity: BgPrimitive | BgCustomModelInstance, object: THREE.Object3D | undefined, deltaY: number) {
  if (!Number.isFinite(deltaY)) return null;
  if (Math.abs(deltaY) <= GROUND_TOLERANCE) return { deltaY: 0, position: entity.position };
  const world = object ? object.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(...entity.position);
  world.y += deltaY;
  const position = (object?.parent?.worldToLocal(world) ?? world).toArray();
  return position.every(Number.isFinite) ? { deltaY, position } : null;
}

/** 선택된 조상의 자식은 중복 이동하지 않고, 바뀐 위치만 하나의 배치 패치로 묶는다. */
export function planStudioBg3dGroundSelection(input: GroundSelection): {
  readonly changed: boolean;
  readonly result: StudioBg3dGroundResult;
  readonly primitives: BgPrimitive[];
  readonly customModels: BgCustomModelInstance[];
} {
  const { selectedIds, primitives, customModels } = input;
  const entityById = new Map<string, BgPrimitive | BgCustomModelInstance>([
    ...primitives.map((primitive): [string, BgPrimitive] => [primitive.id, primitive]),
    ...customModels.map((model): [string, BgCustomModelInstance] => [model.id, model]),
  ]);
  const hasSelectedActiveAncestor = (item: BgPrimitive | BgCustomModelInstance): boolean =>
    hasStudioBg3dSelectedAncestor(
      item,
      selectedIds,
      (id: string) => entityById.get(id),
      (ancestor: BgPrimitive | BgCustomModelInstance) => !studioBg3dGroundBlockReason(ancestor, input),
    );

  // 받침까지 함께 선택했을 때만 받침의 높이 차이를 공유한다. 나머지는 각각 바닥을 찾는다.
  const together = new Map<string, NonNullable<ReturnType<typeof groundTarget>>>();
  for (const [itemId, tableId] of input.tabletopSupports ?? []) {
    const item = entityById.get(itemId), table = entityById.get(tableId);
    if (!item || !table || !selectedIds.has(itemId) || !selectedIds.has(tableId) || item.parentId || table.parentId
      || input.tabletopSupports?.has(tableId) || studioBg3dGroundBlockReason(item, input)
      || studioBg3dGroundBlockReason(table, input)) return unavailable();
    const base = together.get(tableId) ?? groundTarget(input, table);
    const object = input.readSceneObject(itemId);
    if (!base || !object) return unavailable();
    object.updateWorldMatrix(true, false);
    const determinant = object.matrixWorld.determinant();
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) return unavailable();
    const movedItem = moveToGroundHeight(item, object, base.deltaY);
    if (!movedItem) return unavailable();
    together.set(tableId, base);
    together.set(itemId, movedItem);
  }
  function unavailable() {
    return { changed: false, result: { status: "unavailable" as const }, primitives: [...primitives], customModels: [...customModels] };
  }
  const groundedPositions = new Map<string, Position>();
  const landed = new Set<string>();
  let already = false;
  let skipped = 0;
  let deltaY: number | null = null;
  let blocked: ReturnType<typeof studioBg3dGroundBlockReason> | "unavailable" = null;
  for (const id of selectedIds) {
    const entity = entityById.get(id);
    if (!entity || hasSelectedActiveAncestor(entity)) continue;
    const reason = studioBg3dGroundBlockReason(entity, input);
    const target = reason ? null : together.get(id) ?? groundTarget(input, entity);
    if (!target) {
      skipped++;
      const failure = reason ?? "unavailable";
      blocked = blocked && blocked !== failure ? "unavailable" : failure;
      continue;
    }
    // 수동으로 먼저 내렸더라도 접지 명령 뒤 포즈 초기화가 점프 높이만큼 더 내리지 않게 한다.
    if (!("kind" in entity) && entity.pose?.soleLift && !input.tabletopSupports?.has(id)) landed.add(id);
    if (!target.deltaY || sameTuple3(entity.position, target.position)) {
      already = true;
      continue;
    }
    deltaY = target.deltaY;
    groundedPositions.set(id, target.position);
  }

  const moved = groundedPositions.size;
  const result: StudioBg3dGroundResult = moved
    ? { status: "moved", moved, deltaY: moved === 1 ? deltaY : null, skipped }
    : already ? { status: "already", skipped } : { status: blocked ?? "empty" };
  const nextPrimitives = primitives.map((primitive) => {
    const nextPos = groundedPositions.get(primitive.id);
    return nextPos ? { ...primitive, position: nextPos } : primitive;
  });
  const nextCustomModels = customModels.map((model) => {
    const nextPos = groundedPositions.get(model.id);
    if (model.pose && landed.has(model.id)) {
      const { soleLift: _removed, ...pose } = model.pose;
      return { ...model, position: nextPos ?? model.position, pose };
    }
    return nextPos ? { ...model, position: nextPos } : model;
  });

  return { changed: moved > 0 || landed.size > 0, result, primitives: nextPrimitives, customModels: nextCustomModels };
}
