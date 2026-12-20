import { Box3, InstancedMesh, Matrix3, Matrix4, Mesh, Raycaster, Vector3, type Object3D } from "three";

import {
  getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash,
} from "./studio-bg3d-environment-catalog";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { readStageVerticalExtent, stageModelSourceMatrix } from "./studio-stage-model-contact";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";

type Point = readonly [number, number, number];
type Model = Pick<StudioStageModel, "id" | "modelId" | "visible">;

interface SupportHost {
  readonly customModels?: readonly Model[];
  readonly physicsRuntimeSourceRef?: { readonly current?: { readonly customModels?: readonly Model[] } };
  readonly primitiveObjectsRef?: { readonly current: ReadonlyMap<string, Object3D> };
  readonly attachmentByStorageModelIdRef?: { readonly current: ReadonlyMap<string, { readonly hash: string }> };
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
}

function supportAsset(host: SupportHost, model: Pick<Model, "modelId">) {
  if (!model.modelId) return null;
  const hash = host.attachmentByStorageModelIdRef?.current.get(model.modelId)?.hash;
  const asset = hash ? getStudioBg3dEnvironmentAssetByHash(hash) : getStudioBg3dEnvironmentAsset(model.modelId);
  return asset && getStudioBg3dBundledAssetKind(asset.id) === "environment" ? asset : null;
}

export function isStageSupportModel(host: SupportHost, model: Pick<Model, "modelId">): boolean {
  return supportAsset(host, model) !== null;
}

function walkableParts(root: Object3D) {
  const parts: Mesh[] = [];
  const visit = (node: Object3D) => {
    if (!node.visible || node.userData.studioBg3dRendererOverlay || node.userData.studioBg3dSharedCharacterSelection) return;
    if (node !== root && node.userData.studioBg3dEntityId) return;
    if (node instanceof Mesh) parts.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return parts;
}

/** 장소를 소유한 모델의 표면만 검사한다. 연결된 자식 소품과 인물은 발판으로 쓰지 않는다. */
export function stageSupportRooms(host: SupportHost, excludedIds?: ReadonlySet<string>) {
  const models = host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels ?? [];
  return models.flatMap(model => {
    if (model.visible === false || excludedIds?.has(model.id) || host.effectivelyVisibleLayerIds?.has(model.id) === false) return [];
    const root = host.primitiveObjectsRef?.current.get(model.id);
    if (!root?.visible) return [];
    const asset = supportAsset(host, model);
    if (!asset) return [];
    for (let parent = root.parent; parent; parent = parent.parent) if (!parent.visible) return [];
    root.updateWorldMatrix(true, true);
    const parts = walkableParts(root);
    const box = new Box3();
    const extent = readStageVerticalExtent(root);
    if (extent) {
      const { base, radius, height } = extent;
      box.min.set(base.x - radius, base.y, base.z - radius);
      box.max.set(base.x + radius, base.y + height, base.z + radius);
    } else {
      // 축이 다른 재질을 하나로 합친 GLB는 회전한 경계 상자의 모서리가 실제 바닥보다 몇 m 아래일 수 있다.
      const point = new Vector3();
      const transform = new Matrix4();
      for (const mesh of parts) {
        const position = mesh.geometry.getAttribute("position");
        if (!position) continue;
        const count = mesh instanceof InstancedMesh ? mesh.count : 1;
        for (let i = 0; i < count; i++) {
          if (mesh instanceof InstancedMesh) {
            mesh.getMatrixAt(i, transform);
            transform.premultiply(mesh.matrixWorld);
          } else transform.copy(mesh.matrixWorld);
          for (let v = 0; v < position.count; v++) {
            box.expandByPoint(point.fromBufferAttribute(position, v).applyMatrix4(transform));
          }
        }
      }
    }
    if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) return [];
    const sourceToWorld = stageModelSourceMatrix(root);
    if (!sourceToWorld.elements.every(Number.isFinite) || Math.abs(sourceToWorld.determinant()) < 1e-14) return [];
    return [{ id: model.id, root, asset, box, parts, sourceToWorld }];
  });
}

export type SupportRoom = ReturnType<typeof stageSupportRooms>[number];

/** 접지와 그림자가 같은 높이의 바닥판·연석만 검사하도록 범위를 공유한다. */
export function stageFloorBand(room: SupportRoom) {
  const { box, asset } = room;
  const scale = (box.max.y - box.min.y) / asset.bounds[1];
  if (!(scale > 0) || !Number.isFinite(scale)) return null;
  // 방파제 아래의 수면이나 암초는 바닥으로 선택하지 않는다.
  const platform = getStageLocationMarks(asset.fileName)?.walkLevel;
  const reference = platform === undefined ? box.min.y
    : new Vector3(0, platform, 0).applyMatrix4(room.sourceToWorld).y;
  const below = platform === undefined ? 0 : 0.12 * scale;
  const above = (platform === undefined ? 0.44 : 0.12) * scale;
  return { top: reference + above, distance: above + below + 0.005 };
}

/** 높은 책상이나 의자, 천장에 배우가 올라가지 않도록 하단에서만 찾는다. */
export function stageFloorAt(room: SupportRoom, x: number, z: number): number | null {
  const { box, parts } = room;
  if (x < box.min.x || x > box.max.x || z < box.min.z || z > box.max.z) return null;
  const band = stageFloorBand(room);
  if (!band) return null;
  const ray = new Raycaster(new Vector3(x, band.top, z), new Vector3(0, -1, 0), 0, band.distance);
  const normal = new Vector3();
  const transform = new Matrix4();
  const normals = new Matrix3();
  for (const hit of ray.intersectObjects(parts, false)) {
    const { object, face } = hit;
    if (!(object instanceof Mesh) || !face || !Number.isFinite(hit.point.y)) continue;
    const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
    if (!material?.visible || !material.colorWrite || (material.transparent && material.opacity <= 0)) continue;
    if (object instanceof InstancedMesh && hit.instanceId !== undefined) {
      object.getMatrixAt(hit.instanceId, transform);
      transform.premultiply(object.matrixWorld);
    } else transform.copy(object.matrixWorld);
    normal.copy(face.normal).applyNormalMatrix(normals.getNormalMatrix(transform));
    if (normal.y >= 0.85) return hit.point.y;
  }
  return null;
}

export function findStageSupportY(host: SupportHost, foot: Point, excludedIds: ReadonlySet<string>): number | null {
  return stageSupportYAt(stageSupportRooms(host, excludedIds), foot);
}

export function stageSupportYAt(rooms: readonly SupportRoom[], foot: Point): number | null {
  if (!foot.every(Number.isFinite)) return null;
  let result: number | null = null;
  for (const room of rooms) {
    const y = stageFloorAt(room, foot[0], foot[2]);
    if (y === null || y > foot[1] + 0.5) continue;
    if (result === null || Math.abs(y - foot[1]) < Math.abs(result - foot[1])) result = y;
  }
  return result;
}
