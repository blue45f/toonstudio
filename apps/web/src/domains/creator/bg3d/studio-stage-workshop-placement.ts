import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { BUNDLE_CAST_CLEARANCE } from "./studio-stage-bundle-layout";
import { stageTowardCamera } from "./studio-stage-floor-axis";
import { nearestStageLateralOffset, type StageImportLayout } from "./studio-stage-scene-offset";
import { CERAMIC_WORKSHOP, WORKSHOP_ASSETS, WORKSHOP_SCENE } from "./studio-stage-workshop";

const shelf = WORKSHOP_ASSETS.find(asset => asset.id === CERAMIC_WORKSHOP.id && asset.kind === "prop");
const shelfMark = WORKSHOP_SCENE.models.find(item => item.entry === CERAMIC_WORKSHOP)?.positionOffset;
const emptyStage: StageImportLayout = { role: "set", right: { x: 1, z: 0 }, x: 0, z: 0, obstacles: [] };
const clearance = 0.08;

/** 저장 후 이름과 저장소 키가 바뀌어도 검수한 선반만 배우의 배치 기준으로 쓴다. */
export function isWorkshopShelfHash(hash: string | null | undefined) {
  return !!shelf && hash === shelf.sha256;
}

/** 다운로드가 끝난 시점의 화면을 쓴다. 묶음·교체·직접 지정한 자리에는 개입하지 않는다. */
export function planWorkshopShelf(items: readonly StageSpawnSpec[]) {
  const [item] = items;
  if (!shelf || !shelfMark || items.length !== 1 || !item || item.entry.id !== shelf.id
    || item.entry.kind !== "stage-prop" || !isWorkshopShelfHash("sha256:" + item.entry.sha256)
    || item.entry.furnitureHeightMeters !== shelf.bounds[1] || item.initialCamera || item.positionOffset
    || item.rotationYRadians !== undefined || item.replaceInstanceId !== undefined || item.replaceActorId !== undefined
    || item.additionalPlacements || item.gripTarget || item.surfaceHeightMeters !== undefined) return;
  const [width, height, depth] = shelf.bounds;
  const reach = depth / 2 + clearance, span = width / 2 + clearance;
  const preferred = shelfMark[2];

  return (layout: StageImportLayout = emptyStage): StageSpawnSpec[] => {
    const { right, x, z, obstacles } = layout;
    const toward = stageTowardCamera(right);
    const cast = obstacles.filter(box => box.cast);
    const left = Math.min(...cast.map(box => box.x - box.halfWidth));
    const edge = Math.max(...cast.map(box => box.x + box.halfWidth));
    const center = cast.length ? (left + edge) / 2 : 0;
    // 선반부터 놓아도 카메라의 주시점 앞에 다음 배우가 설 자리를 남긴다.
    const limit = Math.min(layout.nearPlane ?? Infinity, -BUNDLE_CAST_CLEARANCE.radius,
      ...cast.map(box => box.z - box.halfDepth)) - reach;
    const desired = Math.min(preferred, limit);
    const props = obstacles.filter(box => !box.cast && (box.bottom === undefined || box.bottom <= height));

    // 이미 배경이 있으면 배우와 배경 사이의 틈을 먼저 찾는다. 긴 벽 뒤로 숨기지 않는다.
    const rows = new Set([desired]);
    for (const box of props) {
      const gap = box.halfDepth + reach;
      if (Math.abs(box.x - center) >= box.halfWidth + span || Math.abs(box.z - desired) >= gap) continue;
      if (box.z + gap <= limit) rows.add(box.z + gap);
      if (box.halfWidth < 1) rows.add(box.z - gap);
    }
    let along = desired, across = center, best = Infinity;
    for (const row of rows) {
      const intervals: [number, number][] = [];
      for (const box of props) {
        if (Math.abs(box.z - row) >= box.halfDepth + reach - 1e-7) continue;
        const dx = box.x - center, radius = box.halfWidth + span;
        intervals.push([dx - radius, dx + radius]);
      }
      const shift = nearestStageLateralOffset(intervals);
      const distance = Math.hypot(shift, row - desired);
      if (distance >= best) continue;
      best = distance;
      across = center + shift;
      along = row;
    }
    return [{
      ...item, footprintMeters: [width, depth],
      positionOffset: [x + right.x * across + toward.x * along, 0, z + right.z * across + toward.z * along],
      rotationYRadians: Math.atan2(toward.x, toward.z) || 0,
    }];
  };
}
