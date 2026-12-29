import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";

import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageGroundAxis } from "./studio-stage-floor-axis";
import type { FurnitureHost } from "./studio-stage-floor-contact";
import { stageFloorPropBodyBounds } from "./studio-stage-floor-prop-clearance";
import { readStudioStageFramingBatchBounds } from "./studio-stage-instanced-framing";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { stageCafeFixtureKind, stageFixtureRadius, type StageCafeFixture } from "./studio-stage-seat-fixtures";
import { stageTabletop } from "./studio-stage-tabletop";

// 같은 소파가 원본과 빠른 소품 양쪽에 있어도 파일 하나는 한 번만 판별한다.
const furniture = new Set([
  ...STUDIO_STAGE_QUICK_PROP_CATALOG,
  ...STAGE_SEARCH_PROPS.filter(entry => entry.mount === "floor"),
  ...STUDIO_STAGE_VERIFIED_PROP_PACK.filter(entry => entry.socketBinding?.slot === "floorSnap"),
].map(entry => "sha256:" + entry.sha256));

/** 가구의 방향을 되돌린 좌표계에서 자기 메시만 잰다. 대각선 벤치 양옆의 빈 공간은 남겨 둔다. */
function furnitureBounds(group: Object3D) {
  const source = stageContactFootprint(group)?.root ?? group;
  const e = group.matrixWorld.elements;
  const project = new Matrix4().makeRotationY(Math.atan2(e[2], e[0]));
  const bounds = new Box3(), box = new Box3(), transform = new Matrix4();
  const visit = (node: Object3D) => {
    if (!node.visible || node.userData.studioBg3dRendererOverlay || node.userData.studioBg3dSelectionHighlightFor
      || (node !== source && node.userData.studioBg3dEntityId)) return;
    if (node instanceof Mesh) {
      const shape = node instanceof InstancedMesh ? node : node.geometry;
      if (!shape.boundingBox) shape.computeBoundingBox();
      if (shape.boundingBox) bounds.union(box.copy(shape.boundingBox).applyMatrix4(transform.multiplyMatrices(project, node.matrixWorld)));
    }
    for (const child of node.children) visit(child);
  };
  visit(source);
  if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) return null;
  return { bounds, project };
}

type TransformCurrent = (model: StudioStageModel, group: Object3D) => boolean;

/** 의자 추가와 이동에서 같은 등록 가구의 회전·높이·실제 인스턴스 경계를 쓴다. */
export function readStageSeatObstacles(
  h: FurnitureHost, models: readonly StudioStageModel[], current: TransformCurrent,
  movingSeatId?: string, excludedSeatIds?: ReadonlySet<string>,
) {
  const visible = models.filter(model => {
    if (model.visible === false || model.handGrip || h.effectivelyVisibleLayerIds?.has(model.id) === false) return false;
    let node = h.primitiveObjectsRef?.current.get(model.id);
    while (node) {
      if (!node.visible) return false;
      node = node.parent ?? undefined;
    }
    return true;
  });
  const identify = createStageModelResolver(h);
  const obstacles: NonNullable<ReturnType<typeof furnitureBounds>>[] = [];
  const key: unknown[] = [];
  for (const model of visible) {
    const { contentHash } = identify(model);
    if (!contentHash) continue;
    const fixture = stageCafeFixtureKind(contentHash);
    // 동행 의자와 기존 좌판·찻상의 접촉은 이동 전용 판정에서 이미 확인한다.
    if (movingSeatId !== undefined && (fixture || model.id === movingSeatId || excludedSeatIds?.has(model.id))) continue;
    if (!fixture && !furniture.has(contentHash) && !stageTabletop(contentHash)) continue;
    const group = h.primitiveObjectsRef?.current.get(model.id);
    if (h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id)) return null;
    if (!group) {
      // 같은 물체가 세 개 이상이면 별도 복제본 대신 화면에서 그린 인스턴스의 경계를 쓴다.
      if (fixture) return null;
      const project = new Matrix4().makeRotationY(-(model.rotation?.[1] ?? 0));
      const box = readStudioStageFramingBatchBounds(h.primitiveObjectsRef, model, project);
      if (!box || ![...box.min, ...box.max].every(Number.isFinite)) return null;
      obstacles.push({ project, bounds: new Box3(new Vector3(...box.min), new Vector3(...box.max)) });
      key.push([model.id, model.modelId, contentHash, model.position, model.rotation, model.scale, box]);
      continue;
    }
    if (!current(model, group)) return null;
    group.updateWorldMatrix(true, true);
    key.push([model.id, model.modelId, model.parentId, contentHash, group.uuid, group.matrixWorld.elements]);
    // 기존 좌석과 찻상은 이미 있는 자리를 채우지 않도록 카페 배치 계획에서 별도로 대조한다.
    if (fixture) continue;
    const obstacle = furnitureBounds(group);
    if (!obstacle) return null;
    obstacles.push(obstacle);
    key.push([obstacle.bounds.min, obstacle.bounds.max]);
  }
  return { visible, obstacles, key };
}

type Step = StageGroundAxis & { readonly y?: number };

/** 가구의 수평 경계에서 안쪽으로 들어온 거리. 좌판은 원형, 몸과 옷은 높이별 상자로 잰다. */
function penetration(obstacle: Box3, part: Box3, delta: Vector3, radius = 0) {
  const { min, max } = obstacle;
  if (Math.min(max.y, part.max.y + delta.y) - Math.max(min.y, part.min.y + delta.y) <= 0.01) return 0;
  const dx = Math.max(min.x - part.max.x - delta.x, part.min.x + delta.x - max.x);
  const dz = Math.max(min.z - part.max.z - delta.z, part.min.z + delta.z - max.z);
  return radius - (dx <= 0 && dz <= 0 ? Math.max(dx, dz) : Math.hypot(Math.max(dx, 0), Math.max(dz, 0)));
}

/** 첫 이동 후보에서만 표면을 측정한다. 놓는 순간에는 새 동행 판정으로 최신 가구와 자세를 다시 읽는다. */
export function createStageSeatMoveCheck(
  h: FurnitureHost, models: readonly StudioStageModel[], current: TransformCurrent, body: Object3D,
  seat: StageCafeFixture & { readonly id: string },
) {
  let cache: { key: string; check: (step: Step) => boolean } | undefined;
  function measure(excludedSeatIds?: ReadonlySet<string>) {
    const layout = readStageSeatObstacles(h, models, current, seat.id, excludedSeatIds);
    if (!layout) return () => true;
    const radius = stageFixtureRadius(seat);
    const obstacles = layout.obstacles.filter(({ bounds: { min, max } }) =>
      Math.max(max.x - min.x, max.y - min.y, max.z - min.z) >= radius);
    if (!obstacles.length) return () => false;
    const parts = stageFloorPropBodyBounds(body);
    if (!parts) return () => true;
    const extent = new Box3();
    for (const part of parts) extent.union(part);
    const base = new Vector3(...("base" in seat ? seat.base : seat.position));
    const top = base.clone();
    top.y += "base" in seat ? seat.totalHeightMeters : seat.heightMeters;
    const delta = new Vector3(), projected = new Box3();
    const checks = obstacles.map(({ bounds, project }) => {
      const chair = new Box3(base.clone(), top.clone()).applyMatrix4(project);
      const actor = extent.clone().applyMatrix4(project);
      const center = bounds.getCenter(new Vector3());
      const depth = () => {
        let value = penetration(bounds, chair, delta, radius);
        if (penetration(bounds, actor, delta) <= 0) return value;
        for (const part of parts) value = Math.max(value, penetration(bounds, projected.copy(part).applyMatrix4(project), delta));
        return value;
      };
      const before = depth();
      return (step: Step) => {
        delta.set(step.x, step.y ?? 0, step.z).applyMatrix4(project);
        const after = depth();
        if (after <= 0) return false;
        if (before <= 0 || after > before + 1e-6) return true;
        // 넓은 가구 안에서 겹친 깊이가 그대로인 동안에도 가장자리 쪽으로 빠져나올 수 있다.
        const x = chair.min.x - center.x, z = chair.min.z - center.z;
        return after >= before - 1e-6 && Math.hypot(x + delta.x, z + delta.z) <= Math.hypot(x, z) + 1e-6;
      };
    });
    return (step: Step) => checks.some(blocks => blocks(step));
  }
  return (step: Step, excludedSeatIds?: ReadonlySet<string>) => {
    const key = excludedSeatIds?.size ? JSON.stringify([...excludedSeatIds].sort()) : "";
    if (!cache || cache.key !== key) cache = { key, check: measure(excludedSeatIds) };
    return cache.check(step);
  };
}
