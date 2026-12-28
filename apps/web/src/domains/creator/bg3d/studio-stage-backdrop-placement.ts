import { Box3, InstancedMesh, Matrix4, Mesh, type Object3D } from "three";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { BUNDLE_CAST_CLEARANCE } from "./studio-stage-bundle-layout";
import { stageTowardCamera, type StageGroundAxis } from "./studio-stage-floor-axis";
import { nearestStageLateralOffset, type StageImportLayout } from "./studio-stage-scene-offset";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";
import { WORKSHOP_SCENE } from "./studio-stage-workshop";

const emptyStage: StageImportLayout = { role: "set", right: { x: 1, z: 0 }, x: 0, z: 0, obstacles: [] };
const clearance = 0.08;

/** 이름이나 저장소 키가 달라진 원고에서도 검수한 배경 원본만 배우의 배치 기준으로 쓴다. */
export function stageBackdropForHash(hash: string | null | undefined) {
  return hash ? STAGE_BACKDROPS.find(({ asset, entry }) => asset.kind === "prop" && asset.sha256 === hash
    && entry.kind === "stage-prop" && entry.id === asset.id && "sha256:" + entry.sha256 === hash) : undefined;
}

/** 긴 배경의 월드 경계를 다시 회전하면 폭까지 깊이에 더해진다. 메시 경계를 촬영축으로 한 번만 옮긴다. */
export function stageBackdropBounds(root: Object3D | undefined, right: StageGroundAxis) {
  if (!root?.visible) return;
  const screen = new Matrix4().makeRotationY(Math.atan2(right.z, right.x));
  const bounds = new Box3(), part = new Box3(), transform = new Matrix4();
  root.updateWorldMatrix(true, true);
  root.traverseVisible(node => {
    if (!(node instanceof Mesh) || node.userData.studioBg3dRendererOverlay) return;
    const source = node instanceof InstancedMesh ? node : node.geometry;
    if (source.boundingBox === null) source.computeBoundingBox();
    if (source.boundingBox) bounds.union(part.copy(source.boundingBox).applyMatrix4(
      transform.multiplyMatrices(screen, node.matrixWorld),
    ));
  });
  const { min, max } = bounds;
  if (bounds.isEmpty() || ![...min, ...max].every(Number.isFinite)) return;
  return { min: min.toArray(), max: max.toArray() };
}

/** 다운로드가 끝난 시점의 화면을 쓴다. 묶음·교체·직접 지정한 자리에는 개입하지 않는다. */
export function planStageBackdrop(items: readonly StageSpawnSpec[]) {
  const [item] = items;
  if (items.length !== 1 || !item || item.entry.kind !== "stage-prop" || item.initialCamera || item.positionOffset
    || item.rotationYRadians !== undefined || item.replaceInstanceId !== undefined || item.replaceActorId !== undefined
    || item.replaceSetting !== undefined || item.fitSetting !== undefined || item.footprintMeters
    || item.additionalPlacements || item.gripTarget || item.surfaceHeightMeters !== undefined) return;
  const backdrop = stageBackdropForHash("sha256:" + item.entry.sha256);
  if (!backdrop || item.entry.id !== backdrop.asset.id || item.entry.assetUrl !== backdrop.asset.url
    || item.entry.defaultHeightMeters !== null || item.entry.furnitureHeightMeters !== backdrop.asset.bounds[1]) return;
  const [width, height, depth] = backdrop.asset.bounds;
  const reach = depth / 2 + clearance, span = width / 2 + clearance;
  // 공방은 완성 구도의 발점을 유지하고 나머지는 주시점과 앞면 사이에 58cm를 남긴다.
  const preferred = WORKSHOP_SCENE.models.find(model => model.entry.sha256 === backdrop.entry.sha256)?.positionOffset?.[2]
    ?? -(depth / 2 + 0.58);

  return (layout: StageImportLayout = emptyStage): StageSpawnSpec[] => {
    const { right, x, z, obstacles } = layout;
    const toward = stageTowardCamera(right);
    const cast = obstacles.filter(box => box.cast);
    const left = Math.min(...cast.map(box => box.x - box.halfWidth));
    const edge = Math.max(...cast.map(box => box.x + box.halfWidth));
    const center = cast.length ? (left + edge) / 2 : 0;
    // 배경부터 놓아도 주시점 앞에 다음 배우가 설 자리를 남긴다.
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
