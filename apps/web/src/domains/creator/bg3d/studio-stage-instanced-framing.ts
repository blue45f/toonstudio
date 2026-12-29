import { Box3, Group, Matrix4, Mesh, Scene, type Object3D } from "three";

import type { StudioBg3dCameraFramingBounds } from "./studio-bg3d-camera-framing";
import type { StudioBg3dThreeInstancePlacement, StudioBg3dThreeInstancingSuccess } from "./studio-bg3d-three-instancing";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";

type Placement = StudioBg3dThreeInstancePlacement & { readonly modelId: string };
interface Entry {
  readonly batch: StudioBg3dThreeInstancingSuccess;
  readonly index: number;
  readonly placementKey: string;
}
const registrations = new WeakMap<object, Map<string, Set<Entry>>>();
const placementKey = (model: StudioStageModel) => JSON.stringify([model.modelId, model.position, model.rotation, model.scale]);

/** 실제로 그린 인스턴스의 경계만 제공한다. 인스턴스 묶음을 편집 가능한 복제본으로 등록하지 않는다. */
export function registerStudioStageFramingBatch(owner: object, batch: StudioBg3dThreeInstancingSuccess, placements: readonly Placement[]): () => void {
  const registry = registrations.get(owner) ?? new Map<string, Set<Entry>>();
  registrations.set(owner, registry);
  const entries = placements.flatMap((placement, index) => {
    if (batch.resolveInstanceId(index) !== placement.id) return [];
    const entry: Entry = { batch, index, placementKey: placementKey(placement) };
    const group = registry.get(placement.id) ?? new Set<Entry>();
    group.add(entry);
    registry.set(placement.id, group);
    return [{ id: placement.id, entry }];
  });
  return () => {
    for (const { id, entry } of entries) {
      const group = registry.get(id);
      group?.delete(entry);
      if (group?.size === 0) registry.delete(id);
    }
    if (!registry.size && registrations.get(owner) === registry) registrations.delete(owner);
  };
}

export function readStudioStageFramingBatchBounds(
  owner: object | undefined,
  model: StudioStageModel,
  project?: Matrix4,
): StudioBg3dCameraFramingBounds | null {
  const box = readStageInstanceBounds(owner, model, project)?.bounds;
  return box ? { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] } : null;
}

// 상판 접점의 정점과 면을 검사할 때만 쓴다. 렌더 트리에 붙이거나 원본 버퍼·재질을 복제하지 않는다.
function contactSurface(batch: StudioBg3dThreeInstancingSuccess, index: number, model: StudioStageModel) {
  const group = new Group();
  if (model.position) group.position.fromArray(model.position);
  if (model.rotation) group.rotation.set(...model.rotation);
  if (model.scale) group.scale.fromArray(model.scale);
  group.updateMatrix();
  group.matrixAutoUpdate = false;
  group.matrix.premultiply(batch.root.matrixWorld);
  const inverse = group.matrix.clone().invert();
  for (const source of batch.meshes) {
    if (source.parent !== batch.root || !source.visible || index >= source.count) continue;
    const mesh = new Mesh(source.geometry, source.material);
    mesh.layers.mask = source.layers.mask;
    mesh.matrixAutoUpdate = false;
    source.getMatrixAt(index, mesh.matrix);
    mesh.matrix.premultiply(source.matrixWorld).premultiply(inverse);
    group.add(mesh);
  }
  group.updateMatrixWorld(true);
  return group;
}

/** 장면에 붙은 한 개체만 측정한다. 상판에서는 부품 사이의 빈칸까지 막지 않도록 각 경계도 읽는다. */
export function readStageInstanceBounds(
  owner: object | undefined,
  model: StudioStageModel,
  project?: Matrix4,
  visitPart?: (box: Box3) => void,
) {
  if (!owner || model.visible === false || model.parentId) return null;
  const key = placementKey(model);
  for (const { batch, index, placementKey: registeredKey } of registrations.get(owner)?.get(model.id) ?? []) {
    if (key !== registeredKey || !batch.root.parent) continue;
    let visible = true;
    let mounted = false;
    for (let node: Object3D | null = batch.root; node; node = node.parent) {
      if (!node.visible) { visible = false; break; }
      if (node instanceof Scene) mounted = true;
    }
    if (!visible || !mounted) continue;
    batch.root.updateWorldMatrix(true, true);
    const bounds = new Box3();
    const local = new Box3();
    const instance = new Matrix4();
    const world = new Matrix4();
    const partWorld = new Matrix4();
    const include = (box: Box3, matrix: Matrix4) => {
      local.copy(box).applyMatrix4(matrix);
      bounds.union(local);
      visitPart?.(local);
    };
    for (const mesh of batch.meshes) {
      if (mesh.parent !== batch.root || !mesh.visible || index >= mesh.count) continue;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox || mesh.geometry.boundingBox.isEmpty()) continue;
      mesh.getMatrixAt(index, instance);
      world.multiplyMatrices(mesh.matrixWorld, instance);
      if (project) world.premultiply(project);
      const parts = batch.partBounds.get(mesh);
      if (parts) {
        for (const { box, matrix } of parts) {
          include(box, partWorld.multiplyMatrices(world, matrix));
        }
      } else include(mesh.geometry.boundingBox, world);
    }
    if (bounds.isEmpty()) continue;
    if (![...bounds.min, ...bounds.max].every(Number.isFinite)) return null;
    return { bounds, batchId: batch.root.uuid, contactSurface: () => contactSurface(batch, index, model) };
  }
  return null;
}
