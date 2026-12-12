import { Box3 } from "three";

import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

type FloorBox = { x: number; z: number; halfWidth: number; halfDepth: number };
type Interval = readonly [start: number, end: number];
const CLEARANCE = 0.08;

function layoutBoxes(host: StudioStageSpawnerHostLike): FloorBox[] {
  const boxes: FloorBox[] = [];
  const liveModels = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels;
  for (const model of liveModels ?? []) {
    if (model.visible === false) continue;
    const object = host.primitiveObjectsRef?.current.get(model.id);
    if (object?.isObject3D) {
      // 정점 전체를 매번 스캔하지 않고 캐시된 모델 경계를 월드 좌표에 맞춘다.
      object.updateWorldMatrix(true, false);
      const { min, max } = new Box3().setFromObject(object);
      if ([min.x, max.x, min.z, max.z].every(Number.isFinite)) {
        boxes.push({
          x: (max.x + min.x) / 2, z: (max.z + min.z) / 2,
          halfWidth: (max.x - min.x) / 2, halfDepth: (max.z - min.z) / 2,
        });
        continue;
      }
    }
    const [x, , z] = model.position ?? [0, 0, 0];
    if (Number.isFinite(x) && Number.isFinite(z)) boxes.push({ x, z, halfWidth: 0.35, halfDepth: 0.3 });
  }
  for (const character of host.sharedCharacters ?? []) {
    const [x, , z] = character.stageTransform.position;
    if (Number.isFinite(x) && Number.isFinite(z)) boxes.push({ x, z, halfWidth: 0.35, halfDepth: 0.25 });
  }
  return boxes;
}

function footprint({ positionOffset, rotationYRadians = 0, footprintMeters }: StageSpawnSpec): FloorBox {
  const [x, , z] = positionOffset ?? [0, 0, 0];
  const [width, depth] = footprintMeters ?? [0.7, 0.5];
  const cos = Math.abs(Math.cos(rotationYRadians)), sin = Math.abs(Math.sin(rotationYRadians));
  return { x, z, halfWidth: (width * cos + depth * sin) / 2, halfDepth: (depth * cos + width * sin) / 2 };
}

/** 0에서 시작해 서로 이어지는 충돌 구간의 끝까지만 이동한다. */
function firstFree(intervals: Interval[], sign: 1 | -1): number {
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
  const right = firstFree(intervals, 1);
  if (!right) return 0;
  const left = firstFree(intervals, -1);
  return -left < right ? left : right;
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
    const back = firstFree(backward, -1);
    if (-back < Math.abs(lateral) && back >= -1.5) return [0, 0, back];
  }
  return [lateral, 0, 0];
}
