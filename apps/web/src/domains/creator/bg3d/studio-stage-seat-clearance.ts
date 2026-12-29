import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from "three";

import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { readStageCafeFurniture, stageModelTransformCurrent, type FurnitureHost } from "./studio-stage-floor-contact";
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

/** 의자 추가 요청과 반영 직전에만 읽는다. 좌판을 확인한 기존 의자의 동행·접지 판정은 건드리지 않는다. */
export function readStageSeatClearance(h: FurnitureHost, models: readonly StudioStageModel[]) {
  const visible = models.filter(model => {
    if (model.visible === false || model.handGrip || h.effectivelyVisibleLayerIds?.has(model.id) === false) return false;
    let node = h.primitiveObjectsRef?.current.get(model.id);
    while (node) {
      if (!node.visible) return false;
      node = node.parent ?? undefined;
    }
    return true;
  });
  const existing = readStageCafeFurniture(h, visible);
  if (!existing) return null;
  const identify = createStageModelResolver(h);
  const obstacles: NonNullable<ReturnType<typeof furnitureBounds>>[] = [];
  const key: unknown[] = [];
  for (const model of visible) {
    const { contentHash } = identify(model);
    if (!contentHash) continue;
    const fixture = stageCafeFixtureKind(contentHash);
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
    if (!stageModelTransformCurrent(model, group)) return null;
    group.updateWorldMatrix(true, true);
    key.push([model.id, model.modelId, model.parentId, contentHash, group.uuid, group.matrixWorld.elements]);
    // 기존 좌석과 찻상은 이미 있는 자리를 채우지 않도록 카페 배치 계획에서 별도로 대조한다.
    if (fixture) continue;
    const obstacle = furnitureBounds(group);
    if (!obstacle) return null;
    obstacles.push(obstacle);
    key.push([obstacle.bounds.min, obstacle.bounds.max]);
  }
  type MeasuredSeat = Pick<StageCafeFixture, "position" | "heightMeters"> & { readonly radius: number };
  const blocksPlacement = (target: StageCafeFixture | MeasuredSeat) => {
    const [x, floor, z] = target.position;
    const radius = "kind" in target ? stageFixtureRadius(target) : target.radius;
    const center = new Vector3();
    return obstacles.some(({ bounds: { min, max }, project }) => {
      // 바닥에 닿은 경계와 다른 층의 가구, 좌판 반지름보다도 작은 모형은 제외한다.
      if (Math.min(max.y, floor + target.heightMeters) - Math.max(min.y, floor) <= 0.01) return false;
      if (Math.max(max.x - min.x, max.y - min.y, max.z - min.z) < radius) return false;
      center.set(x, floor, z).applyMatrix4(project);
      return Math.hypot(Math.max(min.x - center.x, 0, center.x - max.x), Math.max(min.z - center.z, 0, center.z - max.z)) < radius;
    });
  };
  return { existing, key: JSON.stringify(key), blocksPlacement };
}
