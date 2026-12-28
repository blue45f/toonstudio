import {
  BufferGeometry,
  Color,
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
import { readStudioVrmMorphedPosition } from "../../vrm/studio-vrm-morphed-position";
import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";
import { studioVrmAuthoringPositionRows } from "../../vrm/studio-vrm-authoring-positions";
import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "../../vrm/studio-vrm-adaptive-face-deformer";
import { buildCharacterSurfaceInkRibbon } from "../../contracts/character-document/character-surface-ink";

import {
  characterSurfaceInkSessionOutlineColor,
  resolveCharacterSurfaceInkColor,
  type CharacterSurfaceInkOutlineSettings,
} from "./character-surface-ink-outline-color";

import type {
  CharacterInkVector3,
  CharacterInkVector4,
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkLayer,
  CharacterSurfaceInkStroke,
  CharacterTriangleSurface,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { BufferAttribute, InterleavedBufferAttribute, Object3D } from "three";

export const CHARACTER_SURFACE_INK_GROUP_NAME = "__toonstudio_character_surface_ink__";
/** 펜선 리본의 기본 그리기 순서. 레이어 순번(맨 아래가 0)을 더해 위 레이어가 나중에 그려진다. */
export const CHARACTER_SURFACE_INK_RENDER_ORDER = 10_000;
/** 레이어 그룹 이름 접두사. 뒤에 layerId 가 붙는다(찾을 때는 이름 대신 userData 를 읽는다). */
const LAYER_GROUP_NAME_PREFIX = "surface-ink-layer:";

export function characterSurfaceObjectPath(object: Object3D, root?: Object3D): string {
  const parts: string[] = [];
  let current: Object3D | null = object;
  while (current) {
    if (current.name) parts.push(current.name);
    if (current === root) break;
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

function surfaceRevision(modelKey: string, mesh: Mesh, geometry: BufferGeometry, root?: Object3D): string {
  return [modelKey, characterSurfaceObjectPath(mesh, root), "geometry-v2", geometryDigest(geometry)].join(":");
}

/**
 * 표면 개정. 적응형 얼굴 조형이 바꿔 끼운 지오메트리는 조형 전 원본으로 지문을 낸다(G12). 조형은 정점 위치만 바꾸고
 * 삼각형 연결은 그대로라 무게중심 표면점이 그대로 맞고, 리본은 지금 지오메트리에서 다시 만든다. 그래서 눈 · 코 카드나
 * 그것을 담은 프리셋을 적용해도 그 얼굴의 펜선이 숨지 않는다.
 */
export function characterSurfaceTopologyRevision(modelKey: string, mesh: Mesh, root?: Object3D): string {
  return surfaceRevision(modelKey, mesh, resolveStudioVrmAdaptiveFaceSourceGeometry(mesh.geometry), root);
}

/** 지금 끼워진 지오메트리 그대로의 개정. 조형 중 지오메트리로 적힌 예전 획도 그 조형이 걸린 동안은 맞게 둔다. */
export function characterSurfaceLiveTopologyRevision(modelKey: string, mesh: Mesh, root?: Object3D): string {
  return surfaceRevision(modelKey, mesh, mesh.geometry, root);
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
      ? readStudioVrmMorphedPosition(mesh, index, new Vector3())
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

/** 장면 안에서 같은 모델을 여러 번 써도 배우 루트 바깥의 이름과 메시를 섞지 않는다. */
export function characterSurfaceSourceMap(scene: Object3D): Map<string, Mesh> {
  const values = new Map<string, Mesh>();
  const ambiguous = new Set<string>();
  scene.traverse((object) => {
    if (!(object instanceof Mesh) || object.userData.toonstudioSurfaceInk === true || object.userData.characterAuthoringDerivative) return;
    const path = characterSurfaceObjectPath(object, scene);
    // 중복 이름의 표면은 임의의 다른 메시로 획을 옮기지 않는다.
    if (values.has(path) || ambiguous.has(path)) { values.delete(path); ambiguous.add(path); }
    else values.set(path, object);
  });
  return values;
}

const connectivity = new WeakMap<BufferGeometry, { index: BufferAttribute | null; version: number; count: number; signature: string }>();

/** 정점 수와 삼각형 연결(인덱스)로만 만든 서명. 위치 · 모프가 달라도 같은 기본 메시면 같다. */
export function characterMeshConnectivitySignature(mesh: Mesh): string {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const index = studioVrmAuthoringIndex(geometry);
  const count = position?.count ?? 0;
  const version = index ? index.version : -1;
  const cached = connectivity.get(geometry);
  if (cached && cached.index === index && cached.version === version && cached.count === count) return cached.signature;
  if (!index) {
    // 인덱스가 없으면 정점 순서가 곧 연결이라 위치 없이 구별할 수 없다. 같은 경로일 때만 믿는다.
    const signature = `conn:${count}:none`;
    connectivity.set(geometry, { index, version, count, signature });
    return signature;
  }
  const hash = createSha256Portable();
  const bytes = new Uint8Array(8192);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const write = (value: number) => {
    view.setUint32(offset, value >>> 0, true);
    offset += 4;
    if (offset === bytes.length) { hash.update(bytes); offset = 0; }
  };
  write(count);
  write(index.count);
  for (let item = 0; item < index.count; item += 1) write(index.getX(item));
  if (offset) hash.update(bytes.subarray(0, offset));
  const signature = `conn:${count}:${index.count}:${hash.finalizeHex().slice(0, 32)}`;
  connectivity.set(geometry, { index, version, count, signature });
  return signature;
}

const PRESET_INK_PENDING_PREFIX = "preset-ink:";

function matchPendingPresetMesh(
  meshAssetId: string,
  expectedTopology: string,
  sources: ReadonlyMap<string, Mesh>,
): { readonly mesh: Mesh; readonly path: string } | null {
  const direct = sources.get(meshAssetId);
  if (direct && characterMeshConnectivitySignature(direct) === expectedTopology) {
    return { mesh: direct, path: meshAssetId };
  }
  if (expectedTopology.endsWith(":none")) return null;
  const matches = [...sources.entries()].filter(([, mesh]) => characterMeshConnectivitySignature(mesh) === expectedTopology);
  const only = matches.length === 1 ? matches[0] : undefined;
  return only ? { mesh: only[1], path: only[0] } : null;
}

function resolvePendingPresetInkStroke(
  stroke: CharacterSurfaceInkStroke,
  modelKey: string,
  scene: Object3D,
  sources: ReadonlyMap<string, Mesh>,
): CharacterSurfaceInkStroke {
  if (stroke.status !== "needs-reprojection" || !stroke.topologyRevision.startsWith(PRESET_INK_PENDING_PREFIX)) {
    return stroke;
  }
  const expectedTopology = stroke.topologyRevision.slice(PRESET_INK_PENDING_PREFIX.length);
  const matched = matchPendingPresetMesh(stroke.meshAssetId, expectedTopology, sources);
  if (!matched) return stroke;
  const triangles = stroke.anchors.map((anchor) => characterSurfaceTriangle(matched.mesh, anchor.triangleIndex));
  if (triangles.some((triangle) => triangle === null)) return stroke;
  const revision = characterSurfaceTopologyRevision(modelKey, matched.mesh, scene);
  const anchors = stroke.anchors.map((anchor, index) => {
    const triangle = triangles[index]!;
    const [a, b, c] = triangle.positions;
    const face = new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a))).normalize();
    const localNormal: CharacterInkVector3 = [face.x, face.y, face.z].every(Number.isFinite) && face.lengthSq() > 0
      ? [face.x, face.y, face.z]
      : anchor.localNormal;
    return Object.freeze({
      ...anchor,
      meshAssetId: matched.path,
      topologyRevision: revision,
      localNormal: Object.freeze(localNormal),
    });
  });
  return Object.freeze({
    ...stroke,
    meshAssetId: matched.path,
    topologyRevision: revision,
    status: "valid" as const,
    anchors: Object.freeze(anchors),
  });
}

/** Call only after the current model has attached to its ready capture scene. */
export function reconcileCharacterSurfaceInkTopology(
  document: CharacterSurfaceInkDocument,
  modelKey: string,
  scene: Object3D,
): CharacterSurfaceInkDocument {
  if (document.layers.every((layer) => layer.strokes.length === 0)) return document;
  const sources = characterSurfaceSourceMap(scene);
  let changed = false;
  const layers = document.layers.map((layer) => {
    let layerChanged = false;
    const strokes = layer.strokes.map((stroke) => {
      const upgraded = resolvePendingPresetInkStroke(stroke, modelKey, scene, sources);
      if (upgraded !== stroke) {
        changed = layerChanged = true;
        return upgraded;
      }
      const source = sources.get(stroke.meshAssetId);
      const status = source && (characterSurfaceTopologyRevision(modelKey, source, scene) === stroke.topologyRevision
        || characterSurfaceLiveTopologyRevision(modelKey, source, scene) === stroke.topologyRevision)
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

/** 복원된 파츠 메시가 붙어 `preset-ink:` 대기 획이 `valid` 가 된 경우에만 원본 문서를 승격한다. */
export function upgradeReconciledPresetInk(
  current: CharacterSurfaceInkDocument,
  reconciled: CharacterSurfaceInkDocument,
): CharacterSurfaceInkDocument {
  let changed = false;
  const reconciledByLayer = new Map(reconciled.layers.map((layer) => [layer.layerId, layer]));
  const layers = current.layers.map((layer) => {
    const candidateLayer = reconciledByLayer.get(layer.layerId);
    if (!candidateLayer) return layer;
    const byId = new Map(candidateLayer.strokes.map((stroke) => [stroke.strokeId, stroke]));
    let layerChanged = false;
    const strokes = layer.strokes.map((stroke) => {
      if (stroke.status !== "needs-reprojection" || !stroke.topologyRevision.startsWith(PRESET_INK_PENDING_PREFIX)) {
        return stroke;
      }
      const next = byId.get(stroke.strokeId);
      if (!next || next.status !== "valid") return stroke;
      changed = layerChanged = true;
      return next;
    });
    return layerChanged ? Object.freeze({ ...layer, strokes: Object.freeze(strokes) }) : layer;
  });
  return changed ? Object.freeze({ ...current, layers: Object.freeze(layers) }) : current;
}

export function disposeCharacterSurfaceInkGroup(group: Group): void {
  group.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  });
  group.removeFromParent();
  group.clear();
}

/**
 * 리본마다 원본 표면과 외곽선 색을 고를 삼각형(첫 표면점). 객체 참조를 userData 에 두면 복제 · JSON 직렬화가
 * 원본 메시까지 끌고 가므로 따로 기억한다. 리본이 사라지면 함께 사라진다.
 */
const ribbonSurfaces = new WeakMap<Mesh, { readonly source: Mesh; readonly triangleIndex: number | null }>();

/**
 * 재질 불투명도 = 획 불투명도 × 레이어 불투명도. 획 불투명도는 재질에 기억해 PSD · 슬라이더가 다시 곱한다.
 * 불투명한 리본도 반투명 패스에 둔다. three.js 는 불투명 패스를 다 그린 뒤 반투명 패스를 그리므로, 패스가 갈리면
 * 위 레이어의 불투명 리본이 아래 레이어의 반투명 리본보다 먼저 그려져 레이어 순서(`renderOrder`)가 뒤집힌다.
 */
function materialFor(stroke: CharacterSurfaceInkStroke, layerOpacity: number, color: string): MeshBasicMaterial {
  const opacity = stroke.style.opacity * layerOpacity;
  const material = new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.userData.toonstudioSurfaceInkStrokeOpacity = stroke.style.opacity;
  if (stroke.style.colorSource === "outline") {
    // 색은 그릴 때마다 정한다(획에 굽지 않는다). 외곽선 색이 바뀌면 이 표식이 달린 재질만 제자리에서 다시 칠한다.
    material.userData.toonstudioSurfaceInkColorSource = "outline";
    material.userData.toonstudioSurfaceInkFallbackColor = stroke.style.color;
  }
  return material;
}

function createLayerGroup(layer: CharacterSurfaceInkLayer): Group {
  const group = new Group();
  group.name = `${LAYER_GROUP_NAME_PREFIX}${layer.layerId}`;
  // 숨긴 레이어도 짓는다. PSD 캡처가 잠시 보이게 켤 수 있고, 보이는 것만 도는 순회는 지금처럼 건너뛴다.
  group.visible = layer.visible;
  // 선 범위(PSD)가 펜선 뿌리를 맨 위 그룹 하나로 찾도록 레이어 그룹도 펜선 표식을 단다.
  group.userData.toonstudioSurfaceInk = true;
  group.userData.toonstudioSurfaceInkLayerId = layer.layerId;
  group.userData.toonstudioSurfaceInkLayerName = layer.name;
  group.userData.toonstudioSurfaceInkLayerOpacity = layer.opacity;
  group.userData.toonstudioSurfaceInkLayerVisible = layer.visible;
  return group;
}

interface RibbonContext {
  readonly layer: CharacterSurfaceInkLayer;
  readonly layerIndex: number;
  readonly sources: ReadonlyMap<string, Mesh>;
  readonly sessionOutline: string | null;
}

function projectRibbon(source: Mesh, stroke: CharacterSurfaceInkStroke) {
  const triangles = new Map<number, CharacterTriangleSurface>();
  for (const anchor of stroke.anchors) {
    if (triangles.has(anchor.triangleIndex)) continue;
    const triangle = characterSurfaceTriangle(source, anchor.triangleIndex, true);
    if (triangle) triangles.set(anchor.triangleIndex, triangle);
  }
  return buildCharacterSurfaceInkRibbon(stroke, triangles);
}

function morphMovesStroke(source: Mesh, stroke: CharacterSurfaceInkStroke, index: number): boolean {
  const { position } = source.geometry.attributes;
  const target = source.geometry.morphAttributes.position?.[index];
  if (!target || !position) return false;
  const relative = source.geometry.morphTargetsRelative;
  for (const { triangleIndex } of stroke.anchors) {
    for (let corner = 0; corner < 3; corner++) {
      const vertex = characterSurfaceVertexIndex(source, triangleIndex, corner);
      if (target.getX(vertex) !== (relative ? 0 : position.getX(vertex))
        || target.getY(vertex) !== (relative ? 0 : position.getY(vertex))
        || target.getZ(vertex) !== (relative ? 0 : position.getZ(vertex))) return true;
    }
  }
  return false;
}

// 표정 오류와 지우개 미리보기가 겹쳐도 마지막 사유가 사라질 때만 원래 보이던 획을 복원한다.
const ribbonHideCounts = new WeakMap<Mesh, number>();

function holdRibbonHidden(ink: Mesh) {
  const count = ribbonHideCounts.get(ink) ?? 0;
  if (!count && !ink.visible) return;
  ribbonHideCounts.set(ink, count + 1);
  ink.visible = false;
  return () => {
    const remaining = (ribbonHideCounts.get(ink) ?? 0) - 1;
    if (remaining > 0) ribbonHideCounts.set(ink, remaining);
    else {
      ribbonHideCounts.delete(ink);
      ink.visible = true;
    }
  };
}

/** 뼈대는 스키닝으로 따라간다. 표정이나 메시가 달라질 때만 같은 삼각형에서 표면점과 폭을 다시 구한다. */
function bindRibbonMorph(source: Mesh, ink: Mesh, stroke: CharacterSurfaceInkStroke) {
  const weights = source.morphTargetInfluences?.slice() ?? [];
  const original = geometryDigest(resolveStudioVrmAdaptiveFaceSourceGeometry(source.geometry));
  const affected: boolean[] = [];
  let geometryId: number | undefined = source.geometry.id;
  let resumeProjection: (() => void) | undefined;
  const position = ink.geometry.getAttribute("position");
  const normal = ink.geometry.getAttribute("normal");
  const uv = ink.geometry.getAttribute("uv");
  return () => {
    const current = source.morphTargetInfluences;
    const count = source.geometry.morphAttributes.position?.length ?? 0;
    // 교체 중인 메시의 표정 목록과 가중치가 아직 맞지 않으면 이전 표면의 획도 보류한다.
    if (count && current?.length !== count) {
      geometryId = undefined;
      resumeProjection ??= holdRibbonHidden(ink);
      return;
    }
    let changed = source.geometry.id !== geometryId || count !== weights.length;
    if (changed) {
      affected.length = 0;
      weights.length = count;
    }
    for (let i = 0; current && i < count; i++) {
      if (Object.is(weights[i], current[i])) continue;
      weights[i] = current[i];
      // 눈 깜박임이 입술 등 다른 부위의 펜선까지 매번 다시 계산하지 않게 한다.
      if (!changed) changed = Boolean(resumeProjection) || (affected[i] ??= morphMovesStroke(source, stroke, i));
    }
    if (!changed) return;
    // 호환되지 않는 동안은 가중치가 그대로여도 원본 표면이 돌아왔는지 확인한다.
    if (geometryDigest(resolveStudioVrmAdaptiveFaceSourceGeometry(source.geometry)) !== original) {
      geometryId = undefined;
      resumeProjection ??= holdRibbonHidden(ink);
      return;
    }
    geometryId = source.geometry.id;
    try {
      const ribbon = projectRibbon(source, stroke);
      position.array.set(ribbon.positions);
      normal.array.set(ribbon.normals);
      uv.array.set(ribbon.uvs);
      position.needsUpdate = normal.needsUpdate = uv.needsUpdate = true;
      ink.geometry.computeBoundingSphere();
      if (ink.geometry.boundingBox) ink.geometry.computeBoundingBox();
      resumeProjection?.();
      resumeProjection = undefined;
    } catch {
      // 손상된 표정이 다른 획이나 원본 배우의 렌더링을 막지 않도록 해당 획만 보류한다.
      resumeProjection ??= holdRibbonHidden(ink);
    }
  };
}

function buildRibbon(stroke: CharacterSurfaceInkStroke, context: RibbonContext): Mesh | null {
  if (stroke.status !== "valid") return null;
  const source = context.sources.get(stroke.meshAssetId);
  if (!source) return null;
  try {
    const ribbon = projectRibbon(source, stroke);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(ribbon.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(ribbon.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(ribbon.uvs, 2));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(ribbon.skinIndices, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(ribbon.skinWeights, 4));
    geometry.setIndex(new Uint32BufferAttribute(ribbon.indices, 1));
    geometry.computeBoundingSphere();
    const triangleIndex = stroke.anchors[0]?.triangleIndex ?? null;
    const color = resolveCharacterSurfaceInkColor(stroke.style, { mesh: source, triangleIndex }, context.sessionOutline);
    const material = materialFor(stroke, context.layer.opacity, color);
    const ink = source instanceof SkinnedMesh ? new SkinnedMesh(geometry, material) : new Mesh(geometry, material);
    if (source instanceof SkinnedMesh && ink instanceof SkinnedMesh) {
      ink.bindMode = source.bindMode;
      ink.bind(source.skeleton, source.bindMatrix.clone());
      ink.bindMatrixInverse.copy(source.bindMatrixInverse);
    }
    // 원본 메시 분류를 유지해 기존 PNG/PSD의 부분 마스크에서 펜선도 함께 격리한다.
    ink.name = `surface-ink:${source.name}:${stroke.strokeId}`;
    ink.userData.toonstudioSurfaceInk = true;
    ink.userData.characterAuthoringDerivative = "surface-ink";
    ink.userData.toonstudioSurfaceInkLayerId = context.layer.layerId;
    ink.userData.toonstudioSurfaceInkStrokeId = stroke.strokeId;
    if (typeof source.userData.toonstudioComponent === "string") ink.userData.toonstudioComponent = source.userData.toonstudioComponent;
    ink.renderOrder = CHARACTER_SURFACE_INK_RENDER_ORDER + context.layerIndex;
    ink.frustumCulled = false;
    ink.matrixAutoUpdate = false;
    // Keep one disposable group owner, but refresh each ribbon from its source on every
    // scene transform update. A one-time world matrix copy detaches ink after pose edits.
    // The parent is the ribbon's layer group, updated just before its children.
    const syncMorph = bindRibbonMorph(source, ink, stroke);
    const updateMatrixWorld = ink.updateMatrixWorld.bind(ink);
    ink.updateMatrixWorld = (force) => {
      syncMorph();
      source.updateWorldMatrix(true, false);
      if (ink.parent) ink.matrix.copy(ink.parent.matrixWorld).invert().multiply(source.matrixWorld);
      else ink.matrix.copy(source.matrixWorld);
      ink.matrixWorldNeedsUpdate = true;
      updateMatrixWorld(force);
    };
    ribbonSurfaces.set(ink, { source, triangleIndex });
    return ink;
  } catch {
    // Corrupt/orphaned data remains recoverable but is omitted from rendering.
    return null;
  }
}

export interface CharacterSurfaceInkRebuildOptions {
  /** 「외곽선 색 따라가기」 획에 쓸 세션 외곽선 색 설정. 없으면 원본 메시 외곽선 색 → 저장된 색 순서다. */
  readonly outline?: CharacterSurfaceInkOutlineSettings | null;
}

/**
 * 펜선 그룹을 다시 짓는다. 맨 위 그룹 아래에 레이어마다 그룹 하나(문서 순서, 맨 아래 먼저)를 두고 그 아래에 획
 * 리본을 단다. 블렌드 모드는 쓰지 않는다(뷰포트 · PSD 모두 보통 합성).
 */
export function rebuildCharacterSurfaceInkGroup(
  scene: Object3D,
  document: CharacterSurfaceInkDocument,
  parent: Object3D = scene,
  options: CharacterSurfaceInkRebuildOptions = {},
): Group {
  const previous = parent.children.find(child => child.name === CHARACTER_SURFACE_INK_GROUP_NAME && child.userData.toonstudioSurfaceInk);
  if (previous instanceof Group) disposeCharacterSurfaceInkGroup(previous);
  const group = new Group();
  group.name = CHARACTER_SURFACE_INK_GROUP_NAME;
  group.userData.toonstudioSurfaceInk = true;
  let sources: Map<string, Mesh> | undefined;
  const sessionOutline = characterSurfaceInkSessionOutlineColor(options.outline);
  document.layers.forEach((layer, layerIndex) => {
    const layerGroup = createLayerGroup(layer);
    group.add(layerGroup);
    for (const stroke of layer.strokes) {
      sources ??= characterSurfaceSourceMap(scene);
      const ink = buildRibbon(stroke, { layer, layerIndex, sources, sessionOutline });
      if (ink) layerGroup.add(ink);
    }
  });
  parent.add(group);
  group.updateMatrixWorld(true);
  return group;
}

/** 저장 직전에는 화면의 리본과 실제 배우의 메시를 대조한다. 배경에 우연히 같은 이름의 표면이 있어도 쓰지 않는다. */
export function matchesCharacterSurfaceInkProjection(
  root: Object3D, document: CharacterSurfaceInkDocument, modelKey: string,
): boolean {
  if (!document.layers.some(layer => layer.visible && layer.strokes.length)) return true;
  const group = root.children.find(child => child.name === CHARACTER_SURFACE_INK_GROUP_NAME && child.userData.toonstudioSurfaceInk);
  if (!group || !group.visible || group.children.length !== document.layers.length) return false;
  const sources = characterSurfaceSourceMap(root);
  return document.layers.every((layer, i) => {
    const rendered = group.children[i];
    if (!rendered || rendered.userData.toonstudioSurfaceInkLayerId !== layer.layerId || rendered.visible !== layer.visible) return false;
    return !layer.visible || (rendered.children.length === layer.strokes.length && layer.strokes.every((stroke, j) => {
      const ribbon = rendered.children[j];
      if (!(ribbon instanceof Mesh) || !ribbon.visible || ribbon.userData.toonstudioSurfaceInkStrokeId !== stroke.strokeId) return false;
      const source = sources.get(stroke.meshAssetId);
      return !!source && source === ribbonSurfaces.get(ribbon)?.source
        && (characterSurfaceTopologyRevision(modelKey, source, root) === stroke.topologyRevision
          || characterSurfaceLiveTopologyRevision(modelKey, source, root) === stroke.topologyRevision);
    }));
  });
}

export interface CharacterSurfaceInkLayerGroupInfo {
  readonly layerId: string;
  readonly name: string;
  readonly opacity: number;
  readonly visible: boolean;
}

/** 레이어 그룹의 userData 를 읽는다. 레이어 그룹이 아니면 null. PSD 캡처가 문서 없이 레이어를 나눌 때 쓴다. */
export function characterSurfaceInkLayerGroupInfo(object: Object3D): CharacterSurfaceInkLayerGroupInfo | null {
  const data = object.userData;
  const layerId: unknown = data.toonstudioSurfaceInkLayerId;
  const name: unknown = data.toonstudioSurfaceInkLayerName;
  const opacity: unknown = data.toonstudioSurfaceInkLayerOpacity;
  const visible: unknown = data.toonstudioSurfaceInkLayerVisible;
  if (!(object instanceof Group) || typeof layerId !== "string" || typeof name !== "string"
    || typeof opacity !== "number" || typeof visible !== "boolean") return null;
  return Object.freeze({ layerId, name, opacity, visible });
}

function ribbonMaterialOf(object: Object3D): MeshBasicMaterial | null {
  if (!(object instanceof Mesh) || object.userData.toonstudioSurfaceInk !== true) return null;
  const material = object.material;
  return material instanceof MeshBasicMaterial ? material : null;
}

/**
 * 「외곽선 색 따라가기」 리본의 색만 제자리에서 바꾼다(다시 짓지 않는다). 세션 외곽선 색이 바뀔 때 부른다. 세션
 * 색이 없을 때는 원본 메시의 지금 외곽선 색을 읽으므로, 툰 재질 동기화가 MToon 외곽선 색을 바꾼 뒤에 부른다.
 * 색이 실제로 바뀐 재질 수를 돌려준다.
 */
export function recolorCharacterSurfaceInkGroup(
  group: Object3D,
  outline: CharacterSurfaceInkOutlineSettings | null | undefined,
): number {
  const sessionOutline = characterSurfaceInkSessionOutlineColor(outline);
  const next = new Color();
  let changed = 0;
  group.traverse((object) => {
    const material = ribbonMaterialOf(object);
    if (!material || material.userData.toonstudioSurfaceInkColorSource !== "outline" || !(object instanceof Mesh)) return;
    const fallback: unknown = material.userData.toonstudioSurfaceInkFallbackColor;
    const surface = ribbonSurfaces.get(object);
    next.set(resolveCharacterSurfaceInkColor(
      { color: typeof fallback === "string" ? fallback : `#${material.color.getHexString()}`, colorSource: "outline" },
      { mesh: surface?.source ?? null, triangleIndex: surface?.triangleIndex ?? null },
      sessionOutline,
    ));
    if (next.equals(material.color)) return;
    material.color.copy(next);
    changed += 1;
  });
  return changed;
}

/**
 * 레이어 하나의 불투명도를 제자리에서 바꾼다(불투명도 슬라이더를 끄는 동안의 미리보기 — 문서 커밋은 놓을 때 한
 * 번). 바뀐 리본 재질 수를 돌려준다.
 */
export function applyCharacterSurfaceInkLayerOpacity(group: Object3D, layerId: string, opacity: number): number {
  if (!Number.isFinite(opacity)) return 0;
  const layerOpacity = Math.min(1, Math.max(0, opacity));
  let changed = 0;
  for (const layerGroup of group.children) {
    if (characterSurfaceInkLayerGroupInfo(layerGroup)?.layerId !== layerId) continue;
    layerGroup.userData.toonstudioSurfaceInkLayerOpacity = layerOpacity;
    layerGroup.traverse((object) => {
      const material = ribbonMaterialOf(object);
      const strokeOpacity: unknown = material?.userData.toonstudioSurfaceInkStrokeOpacity;
      if (!material || typeof strokeOpacity !== "number") return;
      const next = strokeOpacity * layerOpacity;
      if (material.opacity === next) return;
      // 리본은 늘 반투명 패스라(`materialFor`) 불투명도만 바꾼다. 셰이더를 다시 만들지 않는다.
      material.opacity = next;
      changed += 1;
    });
  }
  return changed;
}

/** 지우개 미리보기 — 이 획들의 리본을 잠시 숨긴다. 돌려준 함수가 숨긴 리본만 다시 보이게 한다. */
export function hideCharacterSurfaceInkStrokes(group: Object3D, strokeIds: ReadonlySet<string>): () => void {
  const restore: (() => void)[] = [];
  group.traverse((object) => {
    const strokeId: unknown = object.userData.toonstudioSurfaceInkStrokeId;
    if (!(object instanceof Mesh) || typeof strokeId !== "string" || !strokeIds.has(strokeId)) return;
    const release = holdRibbonHidden(object);
    if (release) restore.push(release);
  });
  return () => {
    for (const release of restore) release();
    restore.length = 0;
  };
}
