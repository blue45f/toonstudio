import { Vector3 } from "three";
import { getStageLocationMarks, type StageActorMarks } from "./studio-stage-actor-marks";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { stageFloorAt, stageLocationRooms, type LocationRoom } from "./studio-stage-support-surface";
import type { StageDialogueSpacing } from "./studio-stage-dialogue-layout";

type Point = readonly [number, number, number];
type View = NonNullable<StageDialogueSpacing["view"]>;

export interface StageCastFrameHint {
  readonly actorId: string;
  readonly roomId: string;
}

interface Placement {
  readonly revealRoomId?: string;
  readonly position: Point;
  readonly rotationYRadians: number;
}

export function readStageCastFrame(host: StudioStageSpawnerHostLike) {
  const api = host.viewportApiRef?.current;
  const live = api?.readFramingState?.();
  const document = host.physicsRuntimeSourceRef?.current?.document;
  const view = live?.view ?? api?.readView?.() ?? document?.camera;
  return {
    view: view && view.position.every(Number.isFinite) && view.target.every(Number.isFinite) ? view : undefined,
    wide: (live?.viewportAspect ?? 0) >= 1 && (document?.output?.exportAspectRatio ?? 1) >= 1,
  };
}

function inScene(room: LocationRoom, point: Point) {
  return new Vector3(...point).applyMatrix4(room.sourceToWorld);
}

function chooseLocation(host: StudioStageSpawnerHostLike, rooms: LocationRoom[], view?: View) {
  const selected = host.selectedIdsRef?.current ?? host.selectedIds;
  const chosen = rooms.find(room => selected?.has(room.id));
  if (chosen || !view || rooms.length < 2) return chosen ?? rooms[0];
  // 여러 장소를 함께 놓은 원고에서는 보고 있는 구도의 중심에 가장 가까운 장소를 쓴다.
  const target = new Vector3(...view.target);
  const distance = (room: LocationRoom) => inScene(room, room.asset.camera.target).distanceToSquared(target);
  return rooms.reduce((nearest, room) => distance(room) < distance(nearest) ? room : nearest);
}

function viewDistance(room: LocationRoom, view: View, preset: View) {
  return inScene(room, preset.position).distanceTo(new Vector3(...view.position))
    + inScene(room, preset.target).distanceTo(new Vector3(...view.target));
}

function facing(from: Point, towards: Point) {
  return Math.atan2(towards[0] - from[0], towards[2] - from[2]);
}

function enoughSpace(a: Point, b: Point) {
  return Math.abs(a[1] - b[1]) > 2.1 || Math.hypot(a[0] - b[0], a[2] - b[2]) >= 0.58;
}

function facingPair(left: Point, right: Point): Placement[] {
  return [
    { position: left, rotationYRadians: facing(left, right) },
    { position: right, rotationYRadians: facing(right, left) },
  ];
}

function reservePositions(marks: StageActorMarks, wide: boolean) {
  return [...(marks.extra ?? []), ...(wide ? marks.wideOnly ?? [] : [])];
}

/** 실제 장소가 있으면 저장된 구도나 카메라는 건드리지 않고 배우의 발 위치·방향만 정한다. */
export function placeStageCast(
  host: StudioStageSpawnerHostLike,
  occupied: readonly Point[],
  duo: boolean,
): Placement[] | undefined {
  const rooms = stageLocationRooms(host);
  if (!rooms.length) return;
  const { view, wide } = readStageCastFrame(host);
  const room = chooseLocation(host, rooms, view);
  const marks = getStageLocationMarks(room.asset.fileName);
  if (!marks) return;
  const { camera, detailCamera } = room.asset;
  const broadDistance = view ? viewDistance(room, view, camera) : 0;
  const nearDistance = view && detailCamera ? viewDistance(room, view, detailCamera) : Infinity;
  const close = nearDistance < broadDistance;
  const detail = close && (!duo || marks.detail?.duo) ? marks.detail : undefined;
  const shot = detail ?? marks.wide;
  // 일부 세부 컷은 사물·풍경만 담는다. 넓은 컷의 자리로 옮긴 경우에만 구도를 다시 안내한다.
  const suggestWide = !detail && (close || broadDistance > 1.5);
  const eye = view && !suggestWide ? view.position : inScene(room, camera.position).toArray();
  const ready = (placements: Placement[]) => suggestWide
    ? placements.map(mark => ({ ...mark, revealRoomId: room.id })) : placements;
  const free = (point: Point) => occupied.every(other => enoughSpace(point, other));
  const settle = (point: Point): Point | undefined => {
    if (!free(point) || !point.every(value => Number.isFinite(value) && Math.abs(value) < 10_000)) return;
    const y = stageFloorAt(room, point[0], point[2]);
    if (y === null || Math.abs(y - point[1]) > 0.12) return;
    return [point[0], y, point[2]];
  };
  const source = (point: Point) => inScene(room, point).toArray();
  const positions = duo
    ? [...(shot.duo ?? []), ...reservePositions(shot, wide), shot.solo]
    : [shot.solo, ...reservePositions(shot, wide), ...(shot.duo ?? [])];
  const available: Point[] = [];
  const consider = (point: Point) => {
    const settled = settle(point);
    if (!settled) return;
    if (!duo) return [{ position: settled, rotationYRadians: facing(settled, eye) }];
    const other = available.find(p => enoughSpace(p, settled)
      && Math.hypot(p[0] - settled[0], p[2] - settled[2]) < 2.2);
    if (other) return facingPair(other, settled);
    available.push(settled);
  };
  for (const mark of positions) {
    const result = consider(source(mark));
    if (result) return ready(result);
  }
  // 좁은 장소의 지정석이 찼을 때도 원점으로 보내지 않는다. 같은 발판의 좌우만 제한적으로 검사한다.
  const center = source(shot.solo);
  const yaw = facing(center, eye);
  for (const offset of [0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
    const result = consider([center[0] + Math.cos(yaw) * offset, center[1], center[2] - Math.sin(yaw) * offset]);
    if (result) return ready(result);
  }
  return [];
}
