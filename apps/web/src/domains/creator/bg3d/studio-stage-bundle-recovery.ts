import { Box3, InstancedMesh, Matrix4, Mesh, Raycaster, Vector3, type Object3D } from "three";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { isStageSetLocation, planStageBundleLayout, stageBundleSupportId } from "./studio-stage-bundle-layout";
import { STAGE_BUNDLE_DIMENSIONS } from "./studio-stage-bundle-metrics";
import type { StudioStageCatalogHost } from "./studio-stage-catalog-selection";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { stagePackFile, type StudioStageVerifiedMcpAssetEntry as Entry } from "./studio-stage-mcp-asset-packs";
import { stageContactFootprint } from "./studio-stage-model-contact";
import { createStageModelResolver } from "./studio-stage-model-identity";

const up = new Vector3(0, 1, 0);
const down = new Vector3(0, -1, 0);

function modelList(h: StudioStageCatalogHost) {
  return h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
}

function visible(h: StudioStageCatalogHost, model: StudioStageModel) {
  return model.visible !== false && h.effectivelyVisibleLayerIds?.has(model.id) !== false;
}

// 회전한 월드 경계의 중심은 비대칭 상판의 바닥 중앙과 다르다. 지정한 좌표계에서 실제 메시를 잰다.
function boundsIn(root: Object3D, frame: Matrix4) {
  root.updateWorldMatrix(true, true);
  const bounds = new Box3(), point = new Vector3(), matrix = new Matrix4();
  root.traverseVisible(mesh => {
    if (!(mesh instanceof Mesh) || mesh.userData.studioBg3dRendererOverlay) return;
    matrix.multiplyMatrices(frame, mesh.matrixWorld);
    if (mesh instanceof InstancedMesh) {
      if (!mesh.boundingBox) mesh.computeBoundingBox();
      if (mesh.boundingBox) bounds.union(mesh.boundingBox.clone().applyMatrix4(matrix));
      return;
    }
    const position = mesh.geometry.getAttribute("position");
    if (!position) return;
    for (let i = 0; i < position.count; i++) bounds.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(matrix));
  });
  return !bounds.isEmpty() && [...bounds.min, ...bounds.max].every(Number.isFinite) ? bounds : null;
}

function readAnchor(h: StudioStageCatalogHost, model: StudioStageModel, spec: StageSpawnSpec) {
  const group = h.primitiveObjectsRef?.current.get(model.id);
  const root = group && stageContactFootprint(group)?.root;
  if (!group || !root || !spec.footprintMeters || !spec.positionOffset || spec.rotationYRadians === undefined
    || model.parentId || model.handGrip || model.linkedSourceId || !visible(h, model)
    || h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id)
    || !stageModelTransformCurrent(model, group)) return;
  for (let node: Object3D | null = root; node; node = node.parent) if (!node.visible) return;
  group.updateWorldMatrix(true, true);
  const e = group.matrixWorld.elements;
  if (e[5] <= 0 || group.matrixWorld.determinant() <= 0 || [e[1], e[4], e[6], e[9]].some(n => Math.abs(n) > 1e-5)) return;
  const yaw = Math.atan2(e[8], e[10]);
  const box = boundsIn(root, new Matrix4().makeRotationY(-yaw));
  if (!box) return;
  const size = box.getSize(new Vector3());
  const scale = size.y / (spec.entry.furnitureHeightMeters ?? STAGE_BUNDLE_DIMENSIONS[spec.entry.id][1]);
  // 비균등 변형은 원래 상판의 접촉 영역과 방향을 보장할 수 없다.
  if (!(scale > 0) || Math.abs(size.x - scale * spec.footprintMeters[0]) > 0.002
    || Math.abs(size.z - scale * spec.footprintMeters[1]) > 0.002) return;
  const base = box.getCenter(new Vector3()).setY(box.min.y).applyAxisAngle(up, yaw);
  const turn = yaw - spec.rotationYRadians;
  const matrix = new Matrix4().makeRotationY(turn).scale(new Vector3(scale, scale, scale));
  matrix.setPosition(base.sub(new Vector3(...spec.positionOffset).applyMatrix4(matrix)));
  return { root, matrix, turn, scale };
}

// 원고 ID가 같더라도 실행 취소나 삭제 후 다시 넣은 복제본의 좌표를 재사용하지 않는다.
function sceneKey(h: StudioStageCatalogHost) {
  const scene = h.physicsRuntimeSourceRef?.current;
  const identify = createStageModelResolver(h);
  const nodes: readonly StudioStageModel[] = [...modelList(h), ...(scene?.primitives ?? h.primitives ?? [])];
  const key: unknown[] = [h.cutWorkId, h.cutDocumentKey, [...(h.selectedIdsRef?.current ?? h.selectedIds ?? [])].sort(),
    h.sharedCharacters?.map(actor => [actor.elementId, actor.placementHash, actor.stageTransform])];
  for (const model of nodes) {
    const root = h.primitiveObjectsRef?.current.get(model.id);
    root?.updateWorldMatrix(true, false);
    key.push([model.id, model.modelId, model.parentId, model.locked, visible(h, model), identify(model).contentHash,
      model.position, model.rotation, model.scale, root?.uuid, root?.visible, root?.matrixWorld.elements,
      root && stageContactFootprint(root)?.root?.uuid, h.readyCloneIds?.has(model.id), h.failedCloneIds?.has(model.id)]);
  }
  return JSON.stringify(key);
}

/** undefined는 신규 묶음, null은 받침이나 빈자리를 검증할 수 없어 기존 원고를 유지해야 하는 경우다. */
export function recoverStageBundle(h: StudioStageCatalogHost, full: readonly Entry[], missing: readonly Entry[]) {
  const pending = new Set(missing.map(item => item.id));
  const supports = new Set(full.map(entry => stageBundleSupportId(full, entry.id)).filter(id => !!id));
  if (!supports.size) return;
  const identify = createStageModelResolver(h);
  const candidates = new Map<string, StudioStageModel[]>();
  for (const model of modelList(h)) {
    const hash = identify(model).contentHash;
    if (hash === null) {
      const sources = [h.attachmentByStorageModelIdRef?.current.get(model.modelId ?? "")?.hash,
        ...(h.modelLibrary?.filter(row => row.id === model.modelId).map(row => row.contentHash) ?? [])];
      if (sources.some(source => full.some(entry => source?.trim().toLowerCase().replace(/^sha256:/u, "") === entry.sha256))) return null;
    }
    const entry = hash && stagePackFile(hash.slice("sha256:".length));
    if (entry) candidates.set(entry.id, [...(candidates.get(entry.id) ?? []), model]);
  }
  const hosts = full.filter(entry => supports.has(entry.id) && !pending.has(entry.id));
  const anchor = hosts[0] ?? full.find(entry => isStageSetLocation(entry) && !pending.has(entry.id));
  if (!anchor) return;
  if (hosts.length > 1 || h.isTransforming) return null;
  const choices = candidates.get(anchor.id) ?? [];
  const selected = h.selectedIdsRef?.current ?? h.selectedIds;
  const chosen = choices.length > 1 ? choices.filter(model => selected?.has(model.id)) : choices;
  if (chosen.length !== 1) return null;
  const model = chosen[0];
  const layout = planStageBundleLayout(full);
  const reference = layout.find(spec => spec.entry.id === anchor.id);
  const live = reference && readAnchor(h, model, reference);
  if (!live) return null;

  const scene = h.physicsRuntimeSourceRef?.current;
  const nodes: readonly StudioStageModel[] = [...modelList(h), ...(scene?.primitives ?? h.primitives ?? [])];
  const models: StageSpawnSpec[] = [];
  for (const spec of layout) {
    const { entry, positionOffset, rotationYRadians, footprintMeters } = spec;
    if (!pending.has(entry.id)) continue;
    if (!positionOffset || !footprintMeters || rotationYRadians === undefined) return null;
    const target = new Vector3(...positionOffset).applyMatrix4(live.matrix);
    const yaw = rotationYRadians + live.turn;
    const [width, depth] = footprintMeters.map(length => length * live.scale);
    const height = (entry.furnitureHeightMeters ?? STAGE_BUNDLE_DIMENSIONS[entry.id][1]) * live.scale;
    if (![...target, width, height, depth].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return null;
    const mounted = stageBundleSupportId(full, entry.id) === anchor.id;
    if (mounted) {
      const ray = new Raycaster(target.clone().addScaledVector(up, 0.05), down, 0, 0.07);
      const surface = ray.intersectObject(live.root, true)[0];
      if (!surface || surface.distance < 0.044) return null;
    }
    const world = new Matrix4().makeRotationY(yaw).setPosition(target);
    const local = world.clone().invert();
    const box = new Box3(new Vector3(-width / 2, 0.001, -depth / 2), new Vector3(width / 2, height, depth / 2));
    for (const other of nodes) {
      if (!visible(h, other) || (other.id === model.id && mounted)) continue;
      const group = h.primitiveObjectsRef?.current.get(other.id);
      if (!group || !group.visible || h.failedCloneIds?.has(other.id)
        || (other.modelId && (h.readyCloneIds?.has(other.id) === false || !stageModelTransformCurrent(other, group)))) return null;
      // 양쪽의 가로·세로 축을 모두 검사한다. 긴 벽은 소품 축에서만 보면 빈자리까지 가린다.
      group.updateWorldMatrix(true, false);
      const e = group.matrixWorld.elements;
      const frame = new Matrix4().makeRotationY(-Math.atan2(e[8], e[10]));
      const obstacle = boundsIn(stageContactFootprint(group)?.root ?? group, frame);
      if (!obstacle || (obstacle.intersectsBox(box.clone().applyMatrix4(frame.clone().multiply(world)))
        && box.intersectsBox(obstacle.applyMatrix4(local.clone().multiply(frame.invert()))))) return null;
    }
    for (const actor of h.sharedCharacters ?? []) {
      const feet = new Vector3(...actor.stageTransform.position).applyMatrix4(local);
      if (feet.y + 2 > 0 && feet.y < height && Math.abs(feet.x) < width / 2 + 0.32 && Math.abs(feet.z) < depth / 2 + 0.32) return null;
    }
    // 절대 배치에 최초 구도를 넘기면 평면 충돌 회피가 소품을 다시 상판 밖으로 민다.
    models.push({ entry, footprintMeters: [width, depth], positionOffset: target.toArray(), rotationYRadians: yaw, surfaceHeightMeters: height });
  }
  if (models.length !== missing.length) return null;
  const key = sceneKey(h);
  return { models, isCurrent: () => !h.isTransforming && h.physicsRuntimeSourceRef?.current === scene && sceneKey(h) === key };
}
