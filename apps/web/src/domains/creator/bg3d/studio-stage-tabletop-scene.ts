import { Box3, Matrix4, Mesh, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";

import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { stageSelectionIssue } from "./studio-stage-selection";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { findTabletopSpot, stageTabletop, tabletopChoices, type StageTabletop, type TabletopObstacle } from "./studio-stage-tabletop";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StageTabletopHost = Pick<StudioUnifiedStageHostLike,
  "open" | "isTransforming" | "physicsInteractionLocked" | "isRestoringScene" | "importMarketplaceModelFiles" |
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

/** 실제 상판의 좌표계로 돌려서 측정한다. 월드 경계만 쓰면 45도 돌린 책상이 더 커진다. */
function tableFrame(root: Object3D, surface: StageTabletop) {
  root.updateWorldMatrix(true, true);
  const matrix = root.matrixWorld;
  const e = matrix.elements;
  if (!root.visible || !e.every(Number.isFinite) || matrix.determinant() <= 0 || e[5] <= 0
    || Math.max(Math.abs(e[1]), Math.abs(e[4]), Math.abs(e[6]), Math.abs(e[9])) > 1e-5
    || Math.abs(e[0] * e[8] + e[2] * e[10]) > 1e-5) return null;
  const yaw = Math.atan2(-e[2], e[0]);
  const unrotate = new Matrix4().makeRotationY(-yaw);
  const bounds = new Box3(), point = new Vector3(), local = new Matrix4();
  // 등록 루트에는 사용자가 연결한 물체도 들어간다. 원본 상판의 경계에는 포함하지 않는다.
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node?.visible) continue;
    const entityId = node.userData.studioBg3dEntityId;
    if (node !== root && typeof entityId === "string" && entityId !== root.userData.studioBg3dEntityId) continue;
    pending.push(...node.children);
    if (!(node instanceof Mesh) || node.userData.studioBg3dSelectionHighlightFor) continue;
    local.multiplyMatrices(unrotate, node.matrixWorld);
    const count = node.geometry.getAttribute("position")?.count ?? 0;
    for (let i = 0; i < count; i++) bounds.expandByPoint(node.getVertexPosition(i, point).applyMatrix4(local));
  }
  const scale = bounds.getSize(new Vector3()).divide(new Vector3(...surface.size));
  const unit = Math.min(scale.x, scale.y, scale.z);
  if (unit <= 0 || !scale.toArray().every(Number.isFinite)) return null;
  const origin = bounds.getCenter(new Vector3());
  origin.y = bounds.min.y + surface.top * scale.y;
  const project = new Matrix4().makeScale(1 / scale.x, 1 / scale.y, 1 / scale.z)
    .multiply(new Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z)).multiply(unrotate);
  return { project, scale, yaw, unit };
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

function occupiedAreas(h: StageTabletopHost, target: Object3D, surface: StageTabletop, project: Matrix4, height: number) {
  const { center: [cx, cz], outline } = surface;
  const [w, d] = typeof outline === "number" ? [outline, outline] : outline;
  const space = new Box3(new Vector3(cx - w, 0.001, cz - d), new Vector3(cx + w, height, cz + d));
  const occupied: TabletopObstacle[] = [];
  const matrix = new Matrix4(), box = new Box3();
  const identify = createStageModelResolver(h);
  const visit = (object: Object3D, environment = false) => {
    object.updateWorldMatrix(true, true);
    object.traverseVisible(node => {
      if (!(node instanceof Mesh) || node.userData.studioBg3dSelectionHighlightFor) return;
      matrix.multiplyMatrices(project, node.matrixWorld);
      const source = node instanceof SkinnedMesh ? node : node.geometry;
      if (!source.boundingBox || node instanceof SkinnedMesh) source.computeBoundingBox();
      if (!source.boundingBox) return;
      box.copy(source.boundingBox).applyMatrix4(matrix);
      if (!box.intersectsBox(space)) return;
      const { min, max } = box;
      if (environment && max.x - min.x > 2 * w && max.z - min.z > 2 * d && !touchesSurface(node, matrix, space)) return;
      occupied.push([min.x, max.x, min.z, max.z]);
    });
  };
  for (const model of sceneModels(h)) {
    if (model.visible === false || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    const object = h.primitiveObjectsRef?.current.get(model.id);
    if (!object || h.readyCloneIds?.has(model.id) === false) return null;
    if (object !== target) visit(object, identify(model).kind === "environment");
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
  return occupied;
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
  const { project, scale, yaw, unit } = frame;
  const [width, height, depth] = item.size;
  const occupied = occupiedAreas(h, root, surface, project, height * unit / scale.y);
  if (!occupied) return "unavailable";
  const spot = findTabletopSpot(surface, width * unit / scale.x, depth * unit / scale.z, occupied);
  if (!spot) return "full";
  const positionOffset = new Vector3(spot.x, 0, spot.z).applyMatrix4(project.clone().invert()).toArray();
  const spec: StageSpawnSpec = {
    entry: { ...item.entry, furnitureHeightMeters: height * unit },
    positionOffset,
    rotationYRadians: yaw,
  };
  const key = JSON.stringify([model.id, model.modelId, contentHash, model.parentId, model.position, model.rotation,
    model.scale, root.matrixWorld.elements, propId, positionOffset, unit]);
  return { key, spec };
}
