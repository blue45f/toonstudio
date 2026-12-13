import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
  Vector3,
} from "three";

import { createSha256Portable } from "../../studio-sha256";
import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";
import { studioVrmAuthoringPositionRows } from "../../vrm/studio-vrm-authoring-positions";
import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "../../vrm/studio-vrm-adaptive-face-deformer";

import { buildCharacterSurfaceInkRibbon } from "./character-surface-ink";

import type {
  CharacterInkVector3,
  CharacterInkVector4,
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStroke,
  CharacterTriangleSurface,
} from "./character-surface-ink";
import type { BufferAttribute, InterleavedBufferAttribute, Object3D, Scene } from "three";

export const CHARACTER_SURFACE_INK_GROUP_NAME = "__toonstudio_character_surface_ink__";

export function characterSurfaceObjectPath(object: Object3D): string {
  const parts: string[] = [];
  let current: Object3D | null = object;
  while (current) {
    if (current.name) parts.push(current.name);
    current = current.parent;
  }
  return parts.reverse().join("/") || object.uuid;
}

type SurfaceAttribute = BufferAttribute | InterleavedBufferAttribute;
const geometryDigests = new WeakMap<BufferGeometry, {
  position: SurfaceAttribute | undefined;
  index: BufferAttribute | null;
  positionVersion: number;
  indexVersion: number;
  digest: string;
}>();

function attributeVersion(attribute: SurfaceAttribute | null | undefined): number {
  if (!attribute) return -1;
  return "data" in attribute ? attribute.data.version : attribute.version;
}

/** Bind geometry only: ordinary skeleton poses and scene transforms do not change anchors. */
function geometryDigest(geometry: BufferGeometry): string {
  const position = geometry.attributes.position;
  const index = studioVrmAuthoringIndex(geometry);
  const positionVersion = attributeVersion(position);
  const indexVersion = attributeVersion(index);
  const cached = geometryDigests.get(geometry);
  if (cached && cached.position === position && cached.index === index
    && cached.positionVersion === positionVersion && cached.indexVersion === indexVersion) {
    return cached.digest;
  }
  const hash = createSha256Portable();
  hash.update(new TextEncoder().encode(JSON.stringify(["geometry-v2", position?.count ?? 0, index !== null, index?.count ?? 0])));
  const bytes = new Uint8Array(8192);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const write = (value: number) => {
    view.setFloat64(offset, value, true);
    offset += 8;
    if (offset === bytes.length) { hash.update(bytes); offset = 0; }
  };
  const originals = studioVrmAuthoringPositionRows(geometry);
  let row = 0;
  for (let vertex = 0; vertex < (position?.count ?? 0); vertex += 1) {
    if (originals && originals[row] === vertex) {
      write(originals[row + 1]); write(originals[row + 2]); write(originals[row + 3]);
      row += 4;
      continue;
    }
    write(position.getX(vertex)); write(position.getY(vertex)); write(position.getZ(vertex));
  }
  for (let vertex = 0; vertex < (index?.count ?? 0); vertex += 1) write(index!.getX(vertex));
  if (offset) hash.update(bytes.subarray(0, offset));
  const digest = hash.finalizeHex();
  // Three's standard mutation contract increments the attribute (or interleaved buffer) version
  // through needsUpdate. Replaced geometry/attributes also invalidate without object UUIDs.
  geometryDigests.set(geometry, { position, index, positionVersion, indexVersion, digest });
  return digest;
}

function surfaceRevision(modelKey: string, mesh: Mesh, geometry: BufferGeometry): string {
  return [modelKey, characterSurfaceObjectPath(mesh), "geometry-v2", geometryDigest(geometry)].join(":");
}

/**
 * 표면 개정. 적응형 얼굴 조형이 바꿔 끼운 지오메트리는 조형 전 원본으로 지문을 낸다(G12). 조형은 정점 위치만 바꾸고
 * 삼각형 연결은 그대로라 무게중심 표면점이 그대로 맞고, 리본은 지금 지오메트리에서 다시 만든다. 그래서 눈 · 코 카드나
 * 그것을 담은 프리셋을 적용해도 그 얼굴의 펜선이 숨지 않는다.
 */
export function characterSurfaceTopologyRevision(modelKey: string, mesh: Mesh): string {
  return surfaceRevision(modelKey, mesh, resolveStudioVrmAdaptiveFaceSourceGeometry(mesh.geometry));
}

/** 지금 끼워진 지오메트리 그대로의 개정. 조형 중 지오메트리로 적힌 예전 획도 그 조형이 걸린 동안은 맞게 둔다. */
export function characterSurfaceLiveTopologyRevision(modelKey: string, mesh: Mesh): string {
  return surfaceRevision(modelKey, mesh, mesh.geometry);
}

function tuple4(
  attribute: BufferAttribute | InterleavedBufferAttribute | undefined,
  index: number,
  fallback: CharacterInkVector4,
): CharacterInkVector4 {
  return attribute ? [attribute.getX(index), attribute.getY(index), attribute.getZ(index), attribute.getW(index)] : fallback;
}

export function characterSurfaceVertexIndex(mesh: Mesh, faceIndex: number, corner: number): number {
  const offset = faceIndex * 3 + corner;
  return studioVrmAuthoringIndex(mesh.geometry)?.getX(offset) ?? offset;
}

export function characterSurfaceTriangle(mesh: Mesh, faceIndex: number, applyMorph = false): CharacterTriangleSurface | null {
  const position = mesh.geometry.attributes.position;
  if (!position || !Number.isSafeInteger(faceIndex) || faceIndex < 0
    || faceIndex * 3 + 2 >= (mesh.geometry.index?.count ?? position.count)) return null;
  const normal = mesh.geometry.attributes.normal;
  const skinIndex = mesh.geometry.attributes.skinIndex;
  const skinWeight = mesh.geometry.attributes.skinWeight;
  const positions: CharacterInkVector3[] = [];
  const normals: CharacterInkVector3[] = [];
  const skinIndices: CharacterInkVector4[] = [];
  const skinWeights: CharacterInkVector4[] = [];
  for (let corner = 0; corner < 3; corner += 1) {
    const index = characterSurfaceVertexIndex(mesh, faceIndex, corner);
    if (!Number.isSafeInteger(index) || index < 0 || index >= position.count) return null;
    const coordinates = [position.getX(index), position.getY(index), position.getZ(index)];
    if (!coordinates.every(Number.isFinite)) return null;
    // Ribbon의 SkinnedMesh가 관절 변형을 담당하므로 morph만 먼저 적용한다.
    const vertex = applyMorph
      ? Mesh.prototype.getVertexPosition.call(mesh, index, new Vector3())
      : new Vector3(position.getX(index), position.getY(index), position.getZ(index));
    if (![vertex.x, vertex.y, vertex.z].every(Number.isFinite)) return null;
    positions.push([vertex.x, vertex.y, vertex.z]);
    normals.push(normal ? [normal.getX(index), normal.getY(index), normal.getZ(index)] : [0, 0, 1]);
    skinIndices.push(tuple4(skinIndex, index, [0, 0, 0, 0]));
    skinWeights.push(tuple4(skinWeight, index, [1, 0, 0, 0]));
  }
  if (!normal || applyMorph && mesh.morphTargetInfluences?.some((value) => value !== 0)) {
    const a = new Vector3(...positions[0]);
    const b = new Vector3(...positions[1]);
    const c = new Vector3(...positions[2]);
    const computed = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    normals[0] = normals[1] = normals[2] = [computed.x, computed.y, computed.z];
  }
  return {
    positions: positions as unknown as CharacterTriangleSurface["positions"],
    normals: normals as unknown as CharacterTriangleSurface["normals"],
    skinIndices: skinIndices as unknown as CharacterTriangleSurface["skinIndices"],
    skinWeights: skinWeights as unknown as CharacterTriangleSurface["skinWeights"],
  };
}

export function characterSurfaceSourceMap(scene: Scene): Map<string, Mesh> {
  const values = new Map<string, Mesh>();
  const ambiguous = new Set<string>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh) || object.userData.toonstudioSurfaceInk === true || object.userData.characterAuthoringDerivative) return;
    const path = characterSurfaceObjectPath(object);
    // 중복 이름의 표면은 임의의 다른 메시로 획을 옮기지 않는다.
    if (values.has(path) || ambiguous.has(path)) { values.delete(path); ambiguous.add(path); }
    else values.set(path, object);
  });
  return values;
}

/** Call only after the current model has attached to its ready capture scene. */
export function reconcileCharacterSurfaceInkTopology(
  document: CharacterSurfaceInkDocument,
  modelKey: string,
  scene: Scene,
): CharacterSurfaceInkDocument {
  if (document.layers.every((layer) => layer.strokes.length === 0)) return document;
  const sources = characterSurfaceSourceMap(scene);
  let changed = false;
  const layers = document.layers.map((layer) => {
    let layerChanged = false;
    const strokes = layer.strokes.map((stroke) => {
      const source = sources.get(stroke.meshAssetId);
      const status = source && (characterSurfaceTopologyRevision(modelKey, source) === stroke.topologyRevision
        || characterSurfaceLiveTopologyRevision(modelKey, source) === stroke.topologyRevision)
        && stroke.anchors.every((anchor) => characterSurfaceTriangle(source, anchor.triangleIndex) !== null)
        ? "valid" : "needs-reprojection";
      if (status === stroke.status) return stroke;
      changed = layerChanged = true;
      return Object.freeze({ ...stroke, status });
    });
    return layerChanged ? Object.freeze({ ...layer, strokes: Object.freeze(strokes) }) : layer;
  });
  return changed ? Object.freeze({ ...document, layers: Object.freeze(layers) }) : document;
}

export function disposeCharacterSurfaceInkGroup(group: Group): void {
  group.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  });
  group.removeFromParent();
}

function materialFor(stroke: CharacterSurfaceInkStroke): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color: stroke.style.color,
    transparent: stroke.style.opacity < 1,
    opacity: stroke.style.opacity,
    side: DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export function rebuildCharacterSurfaceInkGroup(scene: Scene, document: CharacterSurfaceInkDocument, parent: Object3D = scene): Group {
  const previous = scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME);
  if (previous instanceof Group) disposeCharacterSurfaceInkGroup(previous);
  const group = new Group();
  group.name = CHARACTER_SURFACE_INK_GROUP_NAME;
  group.userData.toonstudioSurfaceInk = true;
  const sources = characterSurfaceSourceMap(scene);
  for (const layer of document.layers) {
    if (!layer.visible) continue;
    for (const stroke of layer.strokes) {
      if (stroke.status !== "valid") continue;
      const source = sources.get(stroke.meshAssetId);
      if (!source) continue;
      const triangles = new Map<number, CharacterTriangleSurface>();
      for (const anchor of stroke.anchors) {
        const triangle = characterSurfaceTriangle(source, anchor.triangleIndex, true);
        if (triangle) triangles.set(anchor.triangleIndex, triangle);
      }
      try {
        const ribbon = buildCharacterSurfaceInkRibbon(stroke, triangles);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(ribbon.positions, 3));
        geometry.setAttribute("normal", new Float32BufferAttribute(ribbon.normals, 3));
        geometry.setAttribute("uv", new Float32BufferAttribute(ribbon.uvs, 2));
        geometry.setAttribute("skinIndex", new Uint16BufferAttribute(ribbon.skinIndices, 4));
        geometry.setAttribute("skinWeight", new Float32BufferAttribute(ribbon.skinWeights, 4));
        geometry.setIndex(new Uint32BufferAttribute(ribbon.indices, 1));
        geometry.computeBoundingSphere();
        const ink = source instanceof SkinnedMesh ? new SkinnedMesh(geometry, materialFor(stroke)) : new Mesh(geometry, materialFor(stroke));
        if (source instanceof SkinnedMesh && ink instanceof SkinnedMesh) {
          ink.bindMode = source.bindMode;
          ink.bind(source.skeleton, source.bindMatrix.clone());
          ink.bindMatrixInverse.copy(source.bindMatrixInverse);
        }
        // 원본 메시 분류를 유지해 기존 PNG/PSD의 부분 마스크에서 펜선도 함께 격리한다.
        ink.name = `surface-ink:${source.name}:${stroke.strokeId}`;
        ink.userData.toonstudioSurfaceInk = true;
        ink.userData.characterAuthoringDerivative = "surface-ink";
        if (typeof source.userData.toonstudioComponent === "string") ink.userData.toonstudioComponent = source.userData.toonstudioComponent;
        ink.renderOrder = 10_000;
        ink.frustumCulled = false;
        ink.matrixAutoUpdate = false;
        // Keep one disposable group owner, but refresh each ribbon from its source on every
        // scene transform update. A one-time world matrix copy detaches ink after pose edits.
        const updateMatrixWorld = ink.updateMatrixWorld.bind(ink);
        ink.updateMatrixWorld = (force) => {
          source.updateWorldMatrix(true, false);
          ink.matrix.copy(group.matrixWorld).invert().multiply(source.matrixWorld);
          updateMatrixWorld(force);
        };
        group.add(ink);
      } catch {
        // Corrupt/orphaned data remains recoverable but is omitted from rendering.
      }
    }
  }
  parent.add(group);
  group.updateMatrixWorld(true);
  return group;
}
