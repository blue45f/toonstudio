import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type Material } from "three";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import {
  array, extensions, integer, item, nativeGltfAccessors, object, parseNativeGltf,
  type JsonRecord, type NativeGltfAccessor,
} from "../../hybrid-dcc/native-import/studio-hybrid-dcc-native-glb-data";
import {
  multiplyNativeMatrix, nativeMatrixDeterminant, nativeNodeMatrix, NATIVE_IDENTITY, type NativeMatrix,
} from "../../hybrid-dcc/native-import/studio-hybrid-dcc-native-glb-math";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.clay", ko, en);
export const CLAY_LIMITS = Object.freeze({
  bytes: 32 * 1024 * 1024, metadata: 4 * 1024 * 1024,
  nodes: 512, depth: 64, draws: 256, vertices: 750_000, triangles: 500_000,
});

export function checkClayFileSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 28 || size > CLAY_LIMITS.bytes) {
    throw new RangeError(t("클레이 렌더용 GLB 파일은 32 MiB 이하여야 해요.", "Choose a GLB file up to 32 MiB for clay rendering."));
  }
}

function unsupported(): never {
  throw new Error(t("스킨과 변형을 현재 포즈로 굽고, 압축하지 않은 삼각형 메시를 단일 GLB로 내보내 주세요.", "Bake skins and morphs into the current pose and export uncompressed triangles in one GLB."));
}

function resourceLimit(): never {
  throw new RangeError(t("장면이 너무 복잡해요. 50만 삼각형, 75만 정점, 256개 그리기 단위 이내로 줄여 주세요.", "Simplify the scene to 500,000 triangles, 750,000 vertices and 256 draws or fewer."));
}

function invalid(): never {
  throw new TypeError(t("GLB의 메시, 배치 또는 장면 연결을 확인해 주세요.", "Check the GLB geometry, transforms and scene graph."));
}

// 참조를 따라가거나 텍스처를 해독하지 않는다. 정적 메시의 위치·법선·인덱스만 읽는다.
function checkEmbeddedOnly(root: JsonRecord) {
  const pending: unknown[] = [root];
  while (pending.length) {
    const record = pending.pop();
    if (!record || typeof record !== "object") continue;
    for (const [key, value] of Object.entries(record)) {
      if (key === "uri") throw new Error(t("외부 파일이나 URI 없이 바이너리 버퍼를 포함한 GLB를 선택해 주세요.", "Embed the binary buffer in the GLB and remove external files and URI references."));
      if (value && typeof value === "object") pending.push(value);
    }
  }
  for (const ext of array(root.extensionsRequired, "extensionsRequired", true)) {
    if (typeof ext !== "string" || !ext.startsWith("KHR_materials_")) unsupported();
  }
}

function attribute(accessors: readonly NativeGltfAccessor[], index: unknown, field: string) {
  const source = accessors[integer(index, field, accessors.length - 1)];
  if (!source) invalid();
  return source;
}

function vectors(source: NativeGltfAccessor): BufferAttribute {
  if (source.type !== "VEC3" || source.componentType !== 5126) unsupported();
  source.validateAttribute();
  const data = new Float32Array(source.count * 3);
  for (let row = 0; row < source.count; row += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = source.get(row, axis);
      if (!Number.isFinite(value) || Math.abs(value) > 1e8) invalid();
      data[row * 3 + axis] = value;
    }
  }
  return new BufferAttribute(data, 3);
}

function triangles(position: NativeGltfAccessor, normal?: NativeGltfAccessor, indices?: NativeGltfAccessor) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", vectors(position));
  if (indices) {
    indices.validateIndices();
    const data = new Uint32Array(indices.count);
    for (let i = 0; i < indices.count; i += 1) {
      const value = indices.get(i, 0);
      if (value >= position.count) invalid();
      data[i] = value;
    }
    geometry.setIndex(new BufferAttribute(data, 1));
  }
  if (normal) {
    if (normal.count !== position.count) invalid();
    geometry.setAttribute("normal", vectors(normal));
    geometry.normalizeNormals();
  } else {
    geometry.computeVertexNormals();
  }
  return geometry;
}

export function releaseClayGeometry(group: Group) {
  group.traverse((part) => {
    if (part instanceof Mesh) part.geometry.dispose();
  });
  group.clear();
}

/** 원본의 월드 배치를 유지한 채 반지름 1인 구 안에 장면을 넣는다. */
export function frameClayGroup(group: Group): Group {
  // 수동 배치한 자식의 matrixWorld까지 갱신한 뒤 경계를 읽는다.
  group.updateMatrixWorld(true);
  const box = new Box3().setFromObject(group);
  const radius = box.getSize(new Vector3()).length() / 2;
  const center = box.getCenter(new Vector3());
  if (box.isEmpty() || !Number.isFinite(radius) || radius < 1e-8 || radius > 1e8 || center.length() > 1e8) invalid();
  group.scale.setScalar(1 / radius);
  group.position.copy(center).multiplyScalar(-1 / radius);
  group.updateMatrixWorld(true);
  return group;
}

/** 장면 인스턴스마다 실제 그리기 비용을 차감한다. 같은 메시를 여러 노드가 참조해도 합산한다. */
export function loadClayGroup(bytes: Uint8Array, material: Material): Group {
  checkClayFileSize(bytes.byteLength);
  if (new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, true) > CLAY_LIMITS.metadata) resourceLimit();
  const data = parseNativeGltf(bytes, true);
  const { root } = data;
  checkEmbeddedOnly(root);
  if (data.views.some((view) => {
    const ext = extensions(object(view, "bufferView"), "bufferView");
    return ext.EXT_meshopt_compression || ext.KHR_meshopt_compression;
  })) unsupported();
  const accessors = nativeGltfAccessors(data);
  const nodes = array(root.nodes, "nodes");
  const meshes = array(root.meshes, "meshes");
  const scene = item(array(root.scenes, "scenes"), root.scene ?? 0, "scene");
  if (nodes.length > CLAY_LIMITS.nodes || meshes.length > CLAY_LIMITS.draws) resourceLimit();
  const group = new Group();
  const seen = new Set<number>();
  let draws = 0;
  let vertices = 0;
  let faces = 0;
  function visit(value: unknown, parent: NativeMatrix, depth: number) {
    const index = integer(value, "node", nodes.length - 1);
    if (seen.has(index) || depth > CLAY_LIMITS.depth) invalid();
    seen.add(index);
    const node = object(nodes[index], "node");
    if (node.skin !== undefined || extensions(node, "node").EXT_mesh_gpu_instancing) unsupported();
    const world = multiplyNativeMatrix(parent, nativeNodeMatrix(node, "node"));
    if (world.some((n) => Math.abs(n) > 1e8) || Math.abs(nativeMatrixDeterminant(world)) < 1e-12) invalid();
    if (node.mesh !== undefined) {
      const mesh = item(meshes, node.mesh, "mesh");
      for (const raw of array(mesh.primitives, "primitives")) {
        const primitive = object(raw, "primitive");
        if ((primitive.mode ?? 4) !== 4 || primitive.targets !== undefined || extensions(primitive, "primitive").KHR_draco_mesh_compression) unsupported();
        const attrs = object(primitive.attributes, "attributes");
        const position = attribute(accessors, attrs.POSITION, "POSITION");
        const normal = attrs.NORMAL === undefined ? undefined : attribute(accessors, attrs.NORMAL, "NORMAL");
        const indices = primitive.indices === undefined ? undefined : attribute(accessors, primitive.indices, "indices");
        const count = indices?.count ?? position.count;
        if (count < 3 || count % 3 !== 0) invalid();
        vertices += position.count;
        faces += count / 3;
        draws += 1;
        if (draws > CLAY_LIMITS.draws || vertices > CLAY_LIMITS.vertices || faces > CLAY_LIMITS.triangles) resourceLimit();
        const part = new Mesh(triangles(position, normal, indices), material);
        part.matrix.fromArray(world);
        part.matrixAutoUpdate = false;
        part.castShadow = true;
        part.receiveShadow = true;
        group.add(part);
      }
    }
    for (const child of array(node.children, "children", true)) visit(child, world, depth + 1);
  }
  try {
    for (const index of array(scene.nodes, "scene.nodes")) visit(index, NATIVE_IDENTITY, 0);
    return frameClayGroup(group);
  } catch (error) {
    releaseClayGeometry(group);
    throw error;
  }
}
