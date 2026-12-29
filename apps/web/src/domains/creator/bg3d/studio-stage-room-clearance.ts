import { Box3 } from "three";

import { studioRoomObjectSize } from "../workspace/studio-room-object-size";
import { studioMountedActorForCamera } from "./studio-bg3d-six-pass-cast";
import { readStageImportLayout, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { hasStagePlacement, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { readStageInstanceBounds } from "./studio-stage-instanced-framing";
import { firstFreeStageOffset, projectStageFloorSize, type StageImportLayout } from "./studio-stage-scene-offset";
import { stageFloorAt, stageSupportRooms, type SupportRoom } from "./studio-stage-support-surface";

type Point = readonly [number, number, number];
export type StageRoomSpec = StageSpawnSpec & { readonly positionOffset: Point; readonly rotationYRadians: number };
type Obstacle = StageImportLayout["obstacles"][number];
const clearance = 0.08;
const maxShift = 3;

class StageRoomClearanceError extends Error {
  override name = "StageRoomClearanceError";
}

function occupiedFloor(host: StudioStageSpawnerHostLike) {
  const source = host.physicsRuntimeSourceRef?.current;
  const models = host.getCustomModels?.() ?? source?.customModels ?? host.customModels ?? [];
  const nodes: readonly StudioStageModel[] = [...models, ...(source?.primitives ?? [])];
  const obstacles: Obstacle[] = [];
  function addBounds(box: Box3, cast: boolean) {
    const { min, max } = box;
    if (box.isEmpty() || ![...min, ...max].every(Number.isFinite)) throw new StageRoomClearanceError();
    if (cast || max.y > 0.01) obstacles.push({ cast, bottom: min.y, top: max.y,
      x: (min.x + max.x) / 2, z: (min.z + max.z) / 2,
      halfWidth: (max.x - min.x) / 2, halfDepth: (max.z - min.z) / 2 });
  }
  const ordinary = nodes.filter(model => {
    if (model.visible === false || host.effectivelyVisibleLayerIds?.has(model.id) === false) return false;
    if (model.position?.some(value => !Number.isFinite(value))) throw new StageRoomClearanceError();
    if (host.primitiveObjectsRef?.current.has(model.id)) {
      if (model.modelId && (host.failedCloneIds?.has(model.id) || host.readyCloneIds?.has(model.id) === false)) {
        throw new StageRoomClearanceError();
      }
      return true;
    }
    // 같은 의자 여러 개를 한 번에 그리는 경우 각 자리의 실제 경계를 쓴다.
    const box = readStageInstanceBounds(host.primitiveObjectsRef, model)?.bounds;
    if (!box) throw new StageRoomClearanceError();
    addBounds(box, false);
    return false;
  });
  // 원고 배우의 발점만으로는 팔과 의상이 차지하는 폭을 알 수 없다.
  for (const actor of host.sharedCharacters ?? []) {
    const camera = host.captureRef?.current?.camera;
    if (!camera || !actor.sourceHash || !hasStagePlacement(actor)
      || (host.sharedCharacterStatuses && host.sharedCharacterStatuses[actor.runtimeKey] !== "ready")) {
      throw new StageRoomClearanceError();
    }
    const root = studioMountedActorForCamera(camera, { ...actor, sourceHash: actor.sourceHash });
    if (!root) throw new StageRoomClearanceError();
    root.updateWorldMatrix(true, false);
    addBounds(new Box3().setFromObject(root), true);
  }
  // 프리셋은 세계 좌표다. 화면 밖의 물체도 보호하도록 카메라와 무관하게 바닥 원점에서 잰다.
  const layout = readStageImportLayout({
    customModels: ordinary, primitiveObjectsRef: host.primitiveObjectsRef,
    attachmentByStorageModelIdRef: host.attachmentByStorageModelIdRef, genericModelClassifications: host.genericModelClassifications,
  }, "set", undefined, { position: [0, 0, 0], rotationYRadians: 0 });
  for (const box of layout?.obstacles ?? []) obstacles.push(box);
  // 실측할 수 없는 소품을 임의의 작은 상자로 대신하면 잠긴 가구를 관통할 수 있다.
  if (obstacles.some(box => box.bottom === undefined || !Number.isFinite(box.bottom))) throw new StageRoomClearanceError();
  const rooms = stageSupportRooms({
    customModels: ordinary, primitiveObjectsRef: host.primitiveObjectsRef,
    attachmentByStorageModelIdRef: host.attachmentByStorageModelIdRef,
  });
  return { obstacles, rooms };
}

function roomSurface(rooms: readonly SupportRoom[], x: number, z: number) {
  let top: number | null = null;
  for (const room of rooms) {
    const y = stageFloorAt(room, x, z);
    if (y !== null && (top === null || y > top)) top = y;
  }
  return top;
}

/** 직접 정한 좌우·앞뒤 위치는 고정하고, 각 자리의 바닥을 목록의 높이 0으로 삼는다. */
export function createStageRoomHeightResolver(host: StudioStageSpawnerHostLike) {
  const rooms = stageSupportRooms({
    customModels: host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels,
    primitiveObjectsRef: host.primitiveObjectsRef,
    attachmentByStorageModelIdRef: host.attachmentByStorageModelIdRef,
    effectivelyVisibleLayerIds: host.effectivelyVisibleLayerIds,
  });
  return (point: Point, table: Point = point): Point => {
    if (!rooms.length) return point;
    // 상판이 단차를 가로질러도 복제한 잔까지 같은 면에 놓인다.
    const [x, y, z] = point;
    const height = y + (roomSurface(rooms, table[0], table[2]) ?? 0);
    if (!Number.isFinite(height) || Math.abs(height) > 10_000) throw new StageRoomClearanceError();
    return [x, height, z];
  };
}

function roomFootprints(specs: readonly StageRoomSpec[]) {
  const marks = [];
  for (const { entry, positionOffset, rotationYRadians, additionalPlacements } of specs) {
    const size = studioRoomObjectSize(entry.assetUrl);
    if (!size || !size.every(value => Number.isFinite(value) && value > 0)) throw new StageRoomClearanceError();
    const heightMeters = entry.defaultHeightMeters ?? entry.furnitureHeightMeters;
    for (const mark of [{ position: positionOffset, rotationYRadians, heightMeters }, ...(additionalPlacements ?? [])]) {
      const [x, y, z] = mark.position;
      const height = mark.heightMeters ?? size[1];
      const scale = height / size[1];
      const span = projectStageFloorSize(size[0] * scale, size[2] * scale, mark.rotationYRadians);
      if (![height, span.width, span.depth].every(value => Number.isFinite(value) && value > 0 && value <= 10_000)) {
        throw new StageRoomClearanceError();
      }
      marks.push({ x, y, z, height, span, yaw: mark.rotationYRadians, width: size[0] * scale, depth: size[2] * scale });
    }
  }
  return marks;
}

type RoomFootprints = ReturnType<typeof roomFootprints>;

// 절대 높이를 정하지 않는다. 장소 모델을 회전하거나 키웠을 때도 그 위를 걷는 인물과 같은 면을 찾는다.
function roomFloorHeight(rooms: readonly SupportRoom[], marks: RoomFootprints, dx: number, dz: number) {
  if (!rooms.length) return 0;
  let low = Infinity, high = -Infinity;
  const hasBase = marks.some(mark => Math.abs(mark.y) <= 0.005);
  for (const mark of marks) {
    // 받침이 있으면 세트의 상대 높이를 지킨다. 공중 소품만 있으면 중심 아래 바닥을 잰다.
    if (hasBase && Math.abs(mark.y) > 0.005) continue;
    const c = Math.cos(mark.yaw), s = Math.sin(mark.yaw);
    const w = mark.width * 0.4, d = mark.depth * 0.4;
    const samples = hasBase ? [[0, 0], [w, d], [w, -d], [-w, d], [-w, -d]] : [[0, 0]];
    for (const [u, v] of samples) {
      const x = mark.x + dx + u * c + v * s;
      const z = mark.z + dz + v * c - u * s;
      const top = roomSurface(rooms, x, z);
      if (top === null) return null;
      low = Math.min(low, top);
      high = Math.max(high, top);
      if (high - low > 0.01) return null;
    }
  }
  return high === -Infinity ? 0 : high;
}

function blockedRoomOffsets(marks: RoomFootprints, obstacles: readonly Obstacle[], lift: number) {
  const lateral: [number, number][] = [], depth: [number, number][] = [];
  for (const { x, y, z, height, span } of marks) {
    for (const box of obstacles) {
      // 천장 장식 아래와 공중 소품 아래의 빈 공간은 모두 쓸 수 있다. 높이가 불확실하면 피한다.
      if ((box.bottom !== undefined && box.bottom > y + lift + height)
        || (box.top !== undefined && box.top < y + lift)) continue;
      const dx = box.x - x, dz = box.z - z;
      const w = box.halfWidth + span.width / 2 + clearance;
      const d = box.halfDepth + span.depth / 2 + clearance;
      if (Math.abs(dz) < d) lateral.push([dx - w, dx + w]);
      if (Math.abs(dx) < w) depth.push([dz - d, dz + d]);
    }
  }
  return { lateral, depth };
}

/** 인물·기존 소품과 충돌하는 이동 구간을 모은다. 받침과 소품을 한 덩어리로 옮긴다. */
export function arrangeStageRoom(host: StudioStageSpawnerHostLike, specs: readonly StageRoomSpec[]) {
  const { obstacles, rooms } = occupiedFloor(host);
  const marks = roomFootprints(specs);
  const lift = roomFloorHeight(rooms, marks, 0, 0);
  if (lift === null) throw new StageRoomClearanceError();
  const { lateral, depth } = blockedRoomOffsets(marks, obstacles, lift);
  const right = firstFreeStageOffset(lateral, 1);
  if (!right) return lift ? moveRoom(specs, 0, lift, 0) : specs;
  // 거리가 같으면 좌우부터 검사한다. 한쪽이 바닥 밖이라도 반대쪽을 확인한다.
  const candidates = [
    [right, 0], [firstFreeStageOffset(lateral, -1), 0],
    [0, firstFreeStageOffset(depth, -1)], [0, firstFreeStageOffset(depth, 1)],
  ].sort(([x, z], [u, v]) => Math.abs(x + z) - Math.abs(u + v));
  for (const [dx, dz] of candidates) {
    if (Math.hypot(dx, dz) > maxShift) continue;
    const level = roomFloorHeight(rooms, marks, dx, dz);
    if (level === null) continue;
    // 빈자리의 바닥이 더 높으면 처음에 지나갈 수 있던 선반에도 부딪힐 수 있다.
    if (level !== lift) {
      const shifted = blockedRoomOffsets(marks, obstacles, level);
      const coordinate = dx || dz;
      if ((dx ? shifted.lateral : shifted.depth).some(([lo, hi]) => lo < coordinate && coordinate < hi)) continue;
    }
    return moveRoom(specs, dx, level, dz);
  }
  throw new StageRoomClearanceError();
}

function moveRoom(specs: readonly StageRoomSpec[], dx: number, dy: number, dz: number) {
  function shift([x, y, z]: Point): Point {
    if (Math.max(Math.abs(x + dx), Math.abs(y + dy), Math.abs(z + dz)) > 10_000) throw new StageRoomClearanceError();
    return [x + dx, y + dy, z + dz];
  }
  return specs.map(spec => ({
    ...spec, positionOffset: shift(spec.positionOffset),
    ...(spec.additionalPlacements && { additionalPlacements: spec.additionalPlacements.map(mark => ({
      ...mark, position: shift(mark.position),
    })) }),
  }));
}
