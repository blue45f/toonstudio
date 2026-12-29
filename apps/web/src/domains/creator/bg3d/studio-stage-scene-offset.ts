import { Box3 } from "three";

import { resolveStudioBg3dCameraNearClip } from "./studio-bg3d-camera-orientation";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageScreenRight, stageTowardCamera, type StageGroundAxis } from "./studio-stage-floor-axis";

type FloorBox = { x: number; z: number; halfWidth: number; halfDepth: number };
type Interval = readonly [start: number, end: number];
const CLEARANCE = 0.08;

type Classify = (model: StudioStageModel) => "cast" | "prop" | null;
type Obstacle = FloorBox & { readonly cast: boolean; readonly bottom?: number; readonly top?: number };

function layoutBoxes(host: StudioStageSpawnerHostLike, classify?: Classify): Obstacle[] {
  const boxes: Obstacle[] = [];
  const liveModels = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels;
  const models: readonly StudioStageModel[] = classify
    ? [...(liveModels ?? []), ...(host.physicsRuntimeSourceRef?.current?.primitives ?? [])] : liveModels ?? [];
  for (const model of models) {
    if (model.visible === false || (classify && host.effectivelyVisibleLayerIds?.has(model.id) === false)) continue;
    const kind = classify?.(model);
    if (kind === null) continue;
    const cast = kind === "cast";
    const object = host.primitiveObjectsRef?.current.get(model.id);
    if (classify && object?.visible === false) continue;
    if (object?.isObject3D) {
      // 정점 전체를 매번 스캔하지 않고 캐시된 모델 경계를 월드 좌표에 맞춘다.
      object.updateWorldMatrix(true, false);
      const { min, max } = new Box3().setFromObject(object);
      // 바닥판 전체를 장애물로 잡으면 그 폭만큼 소품이 카메라 밖으로 밀린다.
      if (classify && !cast && max.y <= 0.01) continue;
      if ([min.x, max.x, min.z, max.z].every(Number.isFinite)) {
        boxes.push({
          cast, bottom: min.y, top: Number.isFinite(max.y) ? max.y : undefined,
          x: (max.x + min.x) / 2, z: (max.z + min.z) / 2,
          halfWidth: (max.x - min.x) / 2, halfDepth: (max.z - min.z) / 2,
        });
        continue;
      }
    }
    const [x, , z] = model.position ?? [0, 0, 0];
    if (Number.isFinite(x) && Number.isFinite(z)) boxes.push({ cast, x, z, halfWidth: 0.35, halfDepth: 0.3 });
  }
  for (const character of host.sharedCharacters ?? []) {
    const [x, , z] = character.stageTransform.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const yaw = classify ? character.stageTransform.rotationY : 0;
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    boxes.push({ cast: true, x, z, halfWidth: 0.35 * c + 0.25 * s, halfDepth: 0.25 * c + 0.35 * s });
  }
  return boxes;
}

/** 회전한 모델의 바닥 경계를 같은 방향에서 재어 충돌과 첫 구도에 사용한다. */
export function projectStageFloorSize(width: number, depth: number, yaw: number) {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  return { width: width * c + depth * s, depth: depth * c + width * s };
}

function footprint({ positionOffset, rotationYRadians = 0, footprintMeters }: StageSpawnSpec): FloorBox {
  const [x, , z] = positionOffset ?? [0, 0, 0];
  const [width, depth] = footprintMeters ?? [0.7, 0.5];
  const size = projectStageFloorSize(width, depth, rotationYRadians);
  return { x, z, halfWidth: size.width / 2, halfDepth: size.depth / 2 };
}

/** 0에서 시작해 서로 이어지는 충돌 구간의 끝까지만 이동한다. */
export function firstFreeStageOffset(intervals: Interval[], sign: 1 | -1): number {
  const sorted = intervals.map(([lo, hi]): Interval => sign > 0 ? [lo, hi] : [-hi, -lo])
    .sort(([a], [b]) => a - b);
  let distance = 0;
  for (const [start, end] of sorted) {
    if (start >= distance) break;
    // cm 단위로 올림한 경계가 다음 충돌 구간 안에 들 수도 있다.
    distance = Math.max(distance, Math.ceil(end * 100 - 1e-9) / 100);
  }
  return sign * distance;
}

export function nearestStageLateralOffset(intervals: Interval[]) {
  const right = firstFreeStageOffset(intervals, 1);
  if (!right) return 0;
  const left = firstFreeStageOffset(intervals, -1);
  return -left < right ? left : right;
}

/** 기존 배경의 바닥 중앙을 기준으로 삼고 새 배경 묶음의 상대 위치는 보존한다. */
export function replacementOffset(host: StudioStageSpawnerHostLike, instanceId: string, first: StageSpawnSpec) {
  const bounds = readStudioBg3dObjectWorldBounds(host.primitiveObjectsRef?.current.get(instanceId));
  const models = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels;
  const point = bounds
    ? [(bounds.min[0] + bounds.max[0]) / 2, bounds.min[1], (bounds.min[2] + bounds.max[2]) / 2] as const
    : models?.find(model => model.id === instanceId)?.position;
  if (!point || !point.every(Number.isFinite)) return null;
  const [x, y, z] = first.positionOffset ?? [0, 0, 0];
  return [point[0] - x, point[1] - y, point[2] - z] as const;
}

/** 기존 인물과 배경은 움직이지 않고 새 묶음의 상대 거리와 방향을 유지한다. */
export function resolveStageSceneOffset(
  host: StudioStageSpawnerHostLike,
  actors: readonly StageSpawnSpec[],
): readonly [number, number, number] {
  const occupied = layoutBoxes(host);
  const sideways: Interval[] = [], backward: Interval[] = [];
  for (const box of actors.map(footprint)) {
    for (const target of occupied) {
      const dx = target.x - box.x, dz = target.z - box.z;
      const width = target.halfWidth + box.halfWidth + CLEARANCE;
      const depth = target.halfDepth + box.halfDepth + CLEARANCE;
      if (Math.abs(dz) < depth) sideways.push([dx - width, dx + width]);
      if (Math.abs(dx) < width) backward.push([dz - depth, dz + depth]);
    }
  }
  const lateral = nearestStageLateralOffset(sideways);
  if (!lateral) return [0, 0, 0];
  // 원고에서 가져온 인물이 벽에 걸칠 때에는 배경만 조금 더 뒤로 민다.
  if (actors.every(({ entry }) => entry.kind === "stage-prop")) {
    const back = firstFreeStageOffset(backward, -1);
    if (-back < Math.abs(lateral) && back >= -1.5) return [0, 0, back];
  }
  return [lateral, 0, 0];
}

export interface StageImportMark {
  readonly position: readonly [number, number, number];
  readonly rotationYRadians: number;
}

/** 파일을 읽는 동안만 유지한다. 장면에는 계산이 끝난 좌표와 회전만 남긴다. */
export interface StageImportLayout {
  readonly role: "prop" | "set" | "character";
  readonly right: StageGroundAxis;
  readonly x: number;
  readonly z: number;
  readonly nearPlane?: number;
  readonly rotationYRadians?: number;
  readonly obstacles: readonly Obstacle[];
}

export function captureStageImportLayout(
  host: StudioStageSpawnerHostLike, role: StageImportLayout["role"],
  view: (Parameters<typeof stageScreenRight>[0] & { readonly nearClip?: number }) | undefined, classify: Classify,
  mark?: StageImportMark,
): StageImportLayout | undefined {
  const boxes = layoutBoxes(host, classify);
  if (!boxes.length && !view && !mark) return;
  const axis = view && stageScreenRight(view);
  const right = axis ?? { x: 1, z: 0 };
  const toward = stageTowardCamera(right);
  // 수직으로 내려다볼 때에는 바닥의 어느 한쪽도 카메라 뒤가 아니다.
  const near = axis && view ? view.position[0] * toward.x + view.position[2] * toward.z
    - resolveStudioBg3dCameraNearClip(view.nearClip) : undefined;
  const projectedDepth = (box: FloorBox) => Math.abs(toward.x) * box.halfWidth + Math.abs(toward.z) * box.halfDepth;
  const visible = near === undefined ? boxes
    : boxes.filter(box => box.x * toward.x + box.z * toward.z - projectedDepth(box) < near);
  // 구도의 중심에 가장 가까운 인물을 기준으로 잡는다. 기존 인물·카메라는 움직이지 않는다.
  const tx = view?.target[0] ?? 0, tz = view?.target[2] ?? 0;
  let x = mark?.position[0] ?? tx, z = mark?.position[2] ?? tz, distance = Infinity;
  for (const box of visible) {
    if (mark || !box.cast) continue;
    const d = Math.hypot(box.x - tx, box.z - tz);
    if (d < distance) { distance = d; x = box.x; z = box.z; }
  }
  const obstacles = visible.map(box => ({
    cast: box.cast, bottom: box.bottom, top: box.top,
    x: (box.x - x) * right.x + (box.z - z) * right.z,
    z: (box.x - x) * toward.x + (box.z - z) * toward.z,
    halfWidth: Math.abs(right.x) * box.halfWidth + Math.abs(right.z) * box.halfDepth,
    halfDepth: projectedDepth(box),
  }));
  return {
    role, x, z, right, obstacles,
    ...(near !== undefined && { nearPlane: near - x * toward.x - z * toward.z }),
    ...(mark && { rotationYRadians: mark.rotationYRadians }),
  };
}

/** 인물만 있는 장면에서는 첫 장소의 앞면을 촬영 방향에 맞추고 인물 뒤에 놓는다.
 * 상판과 소품을 따로 밀면 받침에서 떨어지므로 한 덩어리로 회전하고 이동한다.
 */
export function placeStageSetBehindCast(layout: StageImportLayout | undefined, items: readonly StageSpawnSpec[]) {
  if (!layout || layout.role !== "set" || layout.nearPlane === undefined || !items.length
    || !layout.obstacles.length || layout.obstacles.some(box => !box.cast)
    || items.some(item => item.entry.kind !== "stage-prop" || !item.positionOffset || !item.footprintMeters
      || item.additionalPlacements || item.gripTarget)) return;
  const { x, z, right, obstacles } = layout;
  const toward = stageTowardCamera(right);
  const yaw = Math.atan2(toward.x, toward.z);
  const left = Math.min(...obstacles.map(box => box.x - box.halfWidth));
  const edge = Math.max(...obstacles.map(box => box.x + box.halfWidth));
  const across = (left + edge) / 2;
  const back = Math.min(...obstacles.map(box => box.z - box.halfDepth));
  const front = Math.max(...items.map(footprint).map(box => box.z + box.halfDepth));
  const depth = back - front - CLEARANCE;
  if (![across, depth, yaw].every(Number.isFinite)) return;
  return items.map((item): StageSpawnSpec => {
    const [px, height, pz] = item.positionOffset ?? [0, 0, 0];
    return {
      ...item,
      positionOffset: [
        x + right.x * (across + px) + toward.x * (depth + pz),
        height,
        z + right.z * (across + px) + toward.z * (depth + pz),
      ],
      rotationYRadians: (item.rotationYRadians ?? 0) + yaw,
    };
  });
}

/** 높이 보정 후의 실측 폭과 깊이를 사용한다. 화면 기준 뒤는 -Z, 오른쪽은 +X다. */
export function placeStageImport(layout: StageImportLayout, width: number, depth: number, height: number, yawOffsetRadians = 0) {
  const { x, z, right, obstacles, role } = layout;
  const toward = stageTowardCamera(right);
  const screenYaw = Math.atan2(toward.x, toward.z);
  const rotationYRadians = (layout.rotationYRadians ?? screenYaw) + yawOffsetRadians;
  // 화면 한쪽에 선 인물은 카메라를 향해 비스듬히 선다. 팔을 벌린 폭도 벽까지의 깊이에 포함한다.
  const size = projectStageFloorSize(width, depth, rotationYRadians - screenYaw);
  const halfWidth = size.width / 2 + CLEARANCE;
  const halfDepth = size.depth / 2 + CLEARANCE;
  const limit = (layout.nearPlane ?? Infinity) - halfDepth;
  let along = Math.min(0, limit);
  const blocking = obstacles.filter(box => box.cast || box.bottom === undefined || box.bottom <= height);
  for (const box of blocking) {
    if (Math.abs(box.x) >= box.halfWidth + halfWidth) continue;
    const d = box.halfDepth + halfDepth;
    if (role === "set") {
      along = Math.min(along, box.z - d);
    } else if (!box.cast && box.z + d <= limit
      && (box.halfWidth >= 1 || (layout.rotationYRadians !== undefined && Math.abs(box.z) < d))) {
      // 벽과 카메라 사이에 모델 전체가 들어갈 때만 앞으로 옮긴다.
      along = Math.max(along, box.z + d);
    }
  }
  // 장애물 순서에 따라 빈자리가 달라지지 않도록 최종 깊이에서 가로 간격을 구한다.
  const intervals: Interval[] = [];
  if (role !== "set") {
    for (const box of blocking) {
      if (!box.cast && box.z + (box.halfDepth + halfDepth) <= along) continue;
      const w = box.halfWidth + halfWidth;
      intervals.push([box.x - w, box.x + w]);
    }
  }
  const across = nearestStageLateralOffset(intervals);
  return {
    position: [x + right.x * across + toward.x * along, 0, z + right.z * across + toward.z * along] as const,
    rotationYRadians,
  };
}
