import { Box3, Matrix4, Mesh, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";

import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { readStageInstanceBounds } from "./studio-stage-instanced-framing";
import { stageSelectionIssue } from "./studio-stage-selection";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { tableFrame, tabletopView } from "./studio-stage-tabletop-frame";
import { findTabletopSpot, stageTabletop, tabletopChoices, type StageTabletop, type TabletopObstacle } from "./studio-stage-tabletop";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StageTabletopHost = Pick<StudioUnifiedStageHostLike,
  "open" | "isTransforming" | "physicsInteractionLocked" | "isRestoringScene" | "importMarketplaceModelFiles" |
  "setSelectedIds" | "setSelectedSharedCharacterElementId" | "isCapturing" | "isBatchRenderingShots" |
  "captureInFlightRef" | "placementActive" | "immersiveSceneActive" |
  "selectedIds" | "selectedIdsRef" | "customModels" | "getCustomModels" | "physicsRuntimeSourceRef" |
  "modelLibrary" | "attachmentByStorageModelIdRef" | "genericModelClassifications" | "readyCloneIds" | "failedCloneIds" |
  "primitives" | "primitiveObjectsRef" | "sharedCharacters" | "sharedCharacterStatuses" | "captureRef" | "frozenCut"
> & {
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly placementSession?: { readonly phase?: string };
};

function sceneModels(h: StageTabletopHost) {
  return h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
}

/** 렌더 중에는 선택과 파일 정보만 읽는다. 실제 메시 측정은 추가할 때와 저장 직전에만 한다. */
export function selectedTabletop(h: StageTabletopHost) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (!ids || ids.size !== 1 || h.open === false || !h.importMarketplaceModelFiles) return null;
  const models = sceneModels(h);
  if (stageSelectionIssue([...models, ...(h.primitives ?? [])], ids, h.effectivelyVisibleLayerIds)) return null;
  const matches = models.filter(model => ids.has(model.id));
  const [model] = matches;
  if (matches.length !== 1 || !model || model.linkedSourceId || !model.id.trim()) return null;
  const { contentHash, locked, kind } = createStageModelResolver(h)(model);
  const surface = contentHash && stageTabletop(contentHash);
  return !locked && kind === "prop" && surface ? { model, contentHash, surface } : null;
}

// 방 한 채가 한 메시인 경우에는 외벽 경계가 방 안의 모든 상판을 덮는다.
// 이런 메시만 삼각형을 검사해서 실제로 가구 위의 공간에 닿는지 확인한다.
function touchesSurface(node: Mesh, matrix: Matrix4, space: Box3) {
  const { index, attributes } = node.geometry;
  const count = index?.count ?? attributes.position?.count ?? 0;
  const triangle = new Triangle();
  const read = (i: number, point: Vector3) => node.getVertexPosition(index ? index.getX(i) : i, point).applyMatrix4(matrix);
  for (let i = 0; i + 2 < count; i += 3) {
    read(i, triangle.a);
    read(i + 1, triangle.b);
    read(i + 2, triangle.c);
    if (space.intersectsTriangle(triangle)) return true;
  }
  return false;
}

function occupiedAreas(h: StageTabletopHost, target: Object3D, surface: StageTabletop, project: Matrix4, height: number,
  view: ReturnType<typeof tabletopView>) {
  const { center: [cx, cz], outline } = surface;
  const [w, d] = typeof outline === "number" ? [outline, outline] : outline;
  const space = new Box3(new Vector3(cx - w, 0.001, cz - d), new Vector3(cx + w, height, cz + d));
  const occupied: TabletopObstacle[] = [];
  const instances: unknown[] = [];
  const include = (part: Box3, environment = false) => {
    if (!part.intersectsBox(space)) return;
    occupied.push([part.min.x, part.max.x, part.min.z, part.max.z]);
    if (!environment) view?.include(part);
  };
  const matrix = new Matrix4(), box = new Box3();
  const identify = createStageModelResolver(h);
  const targetEntityId = typeof target.userData?.studioBg3dEntityId === "string"
    ? target.userData.studioBg3dEntityId
    : undefined;
  const isTargetNode = (node: Object3D) =>
    node === target || (targetEntityId !== undefined && node.userData?.studioBg3dEntityId === targetEntityId);
  const visit = (object: Object3D, environment = false) => {
    if (isTargetNode(object)) return;
    object.updateWorldMatrix(true, true);
    const pending: Object3D[] = [object];
    while (pending.length) {
      const node = pending.pop()!;
      if (!node.visible || node.userData?.studioBg3dSelectionHighlightFor || isTargetNode(node)) continue;
      for (let i = node.children.length - 1; i >= 0; i -= 1) pending.push(node.children[i]!);
      if (!(node instanceof Mesh)) continue;
      matrix.multiplyMatrices(project, node.matrixWorld);
      const source = node instanceof SkinnedMesh ? node : node.geometry;
      if (!source.boundingBox || node instanceof SkinnedMesh) source.computeBoundingBox();
      if (!source.boundingBox) continue;
      box.copy(source.boundingBox).applyMatrix4(matrix);
      if (!box.intersectsBox(space)) continue;
      const { min, max } = box;
      if (environment && max.x - min.x > 2 * w && max.z - min.z > 2 * d && !touchesSurface(node, matrix, space)) continue;
      include(box, environment);
    }
  };
  for (const model of sceneModels(h)) {
    if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    const object = h.primitiveObjectsRef?.current.get(model.id);
    if (h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id)) return null;
    if (object === target) continue;
    const { kind } = identify(model);
    if (object) visit(object, kind === "environment");
    else {
      if (kind !== "prop" || (h.selectedIdsRef?.current ?? h.selectedIds)?.has(model.id)) return null;
      const instance = readStageInstanceBounds(h.primitiveObjectsRef, model, project, include);
      if (!instance) return null;
      instances.push([model.id, model.modelId, model.position, model.rotation, model.scale, instance.batchId, instance.bounds]);
    }
  }
  for (const primitive of h.primitives ?? []) {
    if (h.effectivelyVisibleLayerIds?.has(primitive.id) === false) continue;
    const object = h.primitiveObjectsRef?.current.get(primitive.id);
    if (object) visit(object);
  }
  for (const actor of resolveStageCameraSubjects(h, []).actors) {
    const object = stageSubjectObject({ captureRef: h.captureRef }, actor);
    if (!object) return null;
    visit(object);
  }
  return { occupied, instances };
}

export function planStageTabletop(h: StageTabletopHost, propId: string) {
  const selected = selectedTabletop(h);
  if (!selected || h.physicsInteractionLocked || h.isTransforming || h.isRestoringScene
    || h.frozenCut || h.placementSession?.phase === "preview") return "unavailable";
  const { model, surface, contentHash } = selected;
  const item = tabletopChoices(surface).find(choice => choice.entry.id === propId);
  const root = h.primitiveObjectsRef?.current.get(model.id);
  if (!item || !root) return "unavailable";
  const frame = tableFrame(root, surface);
  if (!frame) return "tilted";
  const { project, scale, yaw } = frame;
  // 자유 배치 소품은 책상 배율과 무관하게 원본 크기로 빈자리를 찾고 그대로 가져온다.
  const authored = item.entry.mount === "free";
  const unit = authored ? 1 : frame.unit;
  const width = item.size[0] * unit / scale.x;
  const worldHeight = item.size[1] * unit;
  const height = worldHeight / scale.y;
  const depth = item.size[2] * unit / scale.z;
  const toWorld = project.clone().invert();
  const view = tabletopView(h.captureRef?.current?.camera, toWorld, width, height, depth);
  const areas = occupiedAreas(h, root, surface, project, height, view);
  if (!areas) return "unavailable";
  const spot = findTabletopSpot(surface, width, depth, areas.occupied, view?.separation);
  if (!spot) return "full";
  const positionOffset = new Vector3(spot.x, 0, spot.z).applyMatrix4(toWorld).toArray();
  const spec: StageSpawnSpec = {
    entry: authored ? item.entry : { ...item.entry, furnitureHeightMeters: worldHeight },
    positionOffset,
    rotationYRadians: yaw,
  };
  const key = JSON.stringify([model.id, model.modelId, contentHash, model.parentId, model.position, model.rotation,
    model.scale, root.matrixWorld.elements, propId, positionOffset, unit, areas.instances]);
  return { key, spec };
}
