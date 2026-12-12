/** 공유 형상과 부모 기준 변환을 보존하면서 실제 배치 정점으로 가져오기 통계를 검증한다. */
import { StudioBg3dSkpParseError, STUDIO_BG3D_SKP_ORIENTATION_CHECK_MAX_TRIANGLES } from "./studio-bg3d-skp-contract";
import { createStudioBg3dSkpGeometryCleanup } from "./studio-bg3d-skp-geometry-cleanup";
import { analyzeStudioBg3dSkpMesh, type StudioBg3dSkpMeshStats } from "./studio-bg3d-skp-mesh-analysis";
import { validateStudioBg3dSkpPrimitive, type StudioBg3dSkpPrimitive } from "./studio-bg3d-skp-mesh-merge";
import { isStudioBg3dSkpDataRecord, parseStudioBg3dSkpNodeSource, type StudioBg3dSkpNodeSource } from "./studio-bg3d-skp-node-source";

const MAX_NODES = 50_000;
const MAX_METADATA_BYTES = 8 * 1024 * 1024;
const MAX_PLACED_VERTICES = 8_000_000;
const MAX_RESOURCE_INDICES = 24_000_000;
const MAX_RESOURCE_BYTES = 256 * 1024 * 1024;
const MAX_ANALYSIS_VERTICES = 450_000;
export const STUDIO_BG3D_SKP_IDENTITY_MATRIX: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export interface StudioBg3dSkpInstancedNode {
  readonly name: string;
  readonly definitionName: string;
  readonly matrix: readonly number[];
  readonly meshResourceId?: string;
  readonly children: readonly StudioBg3dSkpInstancedNode[];
  readonly source: StudioBg3dSkpNodeSource;
}

interface MeshResource {
  readonly id: string;
  readonly definitionName: string;
  readonly primitives: readonly StudioBg3dSkpPrimitive[];
}

interface PlacedPrimitive {
  readonly primitive: StudioBg3dSkpPrimitive;
  readonly world: readonly number[];
}

export interface StudioBg3dSkpInstancedScene {
  readonly writerScene: Record<string, unknown>;
  readonly nodes: readonly StudioBg3dSkpInstancedNode[];
  readonly resources: readonly MeshResource[];
  readonly stats: StudioBg3dSkpMeshStats;
  readonly hiddenNodes: number;
  readonly removedTriangles: number;
  readonly cleanupSkipped: boolean;
}

function invalid(detail: string): never {
  throw new StudioBg3dSkpParseError(`SKP 컴포넌트 계층을 읽지 못했어요: ${detail}`, { reason: "invalid-geometry" });
}

function array(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) invalid("배열 형식이 맞지 않아요.");
  return value;
}

function label(value: unknown, limit = 1024): string {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > limit) invalid("이름 또는 속성 길이가 허용 범위를 넘어요.");
  return value;
}

function matrix(value: unknown): readonly number[] {
  const values = array(value);
  const result: number[] = [];
  if (values.length !== 16) invalid("배치 행렬이 4×4가 아니에요.");
  for (const entry of values) {
    if (typeof entry !== "number" || !Number.isFinite(entry) || Math.abs(entry) > 1e12) invalid("배치 행렬에 잘못된 값이 있어요.");
    result.push(entry);
  }
  if (Math.abs(result[3]) > 1e-10 || Math.abs(result[7]) > 1e-10
    || Math.abs(result[11]) > 1e-10 || Math.abs(result[15] - 1) > 1e-10) invalid("투영 행렬은 배치에 사용할 수 없어요.");
  // glTF 노드 행렬은 TRS로 분해할 수 있어야 한다. 비직교 축을 조용히 다른 모양으로 바꾸지 않는다.
  for (const offset of [0, 4, 8]) {
    if (Math.hypot(result[offset], result[offset + 1], result[offset + 2]) <= 1e-12) invalid("0 배율 축이 있는 배치는 지원하지 않아요.");
  }
  for (const [left, right] of [[0, 4], [0, 8], [4, 8]]) {
    const leftLength = Math.hypot(result[left], result[left + 1], result[left + 2]);
    const rightLength = Math.hypot(result[right], result[right + 1], result[right + 2]);
    const dot = result[left] * result[right] + result[left + 1] * result[right + 1] + result[left + 2] * result[right + 2];
    if (Math.abs(dot) > 1e-8 * leftLength * rightLength) invalid("기울임(shear) 배치는 현재 계층 변환에서 지원하지 않아요.");
  }
  return result;
}

function multiply(left: readonly number[], right: readonly number[]): number[] {
  const result = Array<number>(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      for (let index = 0; index < 4; index += 1) result[column * 4 + row] += left[index * 4 + row] * right[column * 4 + index];
    }
  }
  if (result.some((value) => !Number.isFinite(value))) invalid("누적 배치 행렬이 유한하지 않아요.");
  return result;
}

function readPrimitive(value: unknown, name: string): StudioBg3dSkpPrimitive {
  if (!isStudioBg3dSkpDataRecord(value) || !(value.positions instanceof Float32Array)
    || !(value.normals instanceof Float32Array) || !(value.uvs instanceof Float32Array)
    || !(value.indices instanceof Uint32Array) || typeof value.materialIndex !== "number") invalid("형상 버퍼가 올바르지 않아요.");
  const primitive = { positions: value.positions, normals: value.normals, uvs: value.uvs,
    indices: value.indices, materialIndex: value.materialIndex, geomName: name };
  validateStudioBg3dSkpPrimitive(primitive);
  for (const buffer of [primitive.positions, primitive.normals, primitive.uvs]) {
    for (const entry of buffer) if (!Number.isFinite(entry)) invalid("형상에 유한하지 않은 값이 있어요.");
  }
  return primitive;
}

function readResources(value: unknown): MeshResource[] {
  const resources: MeshResource[] = [];
  const ids = new Set<string>();
  let vertices = 0, indices = 0, bytes = 0;
  for (const entry of array(value)) {
    if (!isStudioBg3dSkpDataRecord(entry)) invalid("공유 형상 정의가 올바르지 않아요.");
    const id = label(entry.id, 256);
    if (!id || ids.has(id) || ids.size >= MAX_NODES) invalid("공유 형상 식별자가 중복되거나 너무 많아요.");
    ids.add(id);
    const definitionName = label(entry.definitionName);
    const primitives = array(entry.primitives).map((raw) => {
      // writer가 숨김·미참조 정의도 저장하므로 배치 가시성과 별도로 모든 리소스를 센다.
      const primitive = readPrimitive(raw, definitionName);
      vertices += primitive.positions.length / 3;
      indices += primitive.indices.length;
      bytes += primitive.positions.byteLength + primitive.normals.byteLength + primitive.uvs.byteLength + primitive.indices.byteLength;
      if (vertices > MAX_PLACED_VERTICES || indices > MAX_RESOURCE_INDICES || bytes > MAX_RESOURCE_BYTES) invalid("공유 형상 정점·인덱스·용량이 가져오기 한도를 넘어요.");
      return primitive;
    });
    resources.push({ id, definitionName, primitives });
  }
  return resources;
}

function readProperties(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!isStudioBg3dSkpDataRecord(value)) invalid("컴포넌트 속성이 객체가 아니에요.");
  const entries = Object.entries(value);
  if (entries.length > 256) invalid("컴포넌트 속성이 너무 많아요.");
  return Object.fromEntries(entries.map(([key, entry]) => {
    if (key.length > 256 || key === "__proto__" || key === "constructor" || key === "prototype") invalid("컴포넌트 속성 이름이 올바르지 않아요.");
    return [key, label(entry, 16_384)];
  }));
}

function placedStats(placed: readonly PlacedPrimitive[]): StudioBg3dSkpMeshStats {
  let vertices = 0, triangles = 0;
  const materials = new Set<number>();
  for (const { primitive } of placed) {
    vertices += primitive.positions.length / 3;
    triangles += primitive.indices.length / 3;
    materials.add(primitive.materialIndex);
  }
  if (vertices > MAX_PLACED_VERTICES) invalid("배치 정점 수가 가져오기 한도를 넘어요.");
  const detailed = triangles <= STUDIO_BG3D_SKP_ORIENTATION_CHECK_MAX_TRIANGLES && vertices <= MAX_ANALYSIS_VERTICES;
  const analysis: StudioBg3dSkpPrimitive<Float64Array>[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const { primitive, world: m } of placed) {
    const positions = detailed ? new Float64Array(primitive.positions.length) : null;
    for (let index = 0; index < primitive.positions.length; index += 3) {
      const x = primitive.positions[index], y = primitive.positions[index + 1], z = primitive.positions[index + 2];
      for (let axis = 0; axis < 3; axis += 1) {
        const value = m[axis] * x + m[axis + 4] * y + m[axis + 8] * z + m[axis + 12];
        if (!Number.isFinite(value) || Math.abs(value) > 1e12) invalid("월드 정점이 허용 범위를 넘어요.");
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
        if (positions) positions[index + axis] = value;
      }
    }
    if (positions) analysis.push({ ...primitive, positions });
  }
  if (detailed) return analyzeStudioBg3dSkpMesh(analysis, { orientationTriangleBudget: STUDIO_BG3D_SKP_ORIENTATION_CHECK_MAX_TRIANGLES });
  const hasVertices = vertices > 0;
  return {
    primitiveCount: placed.length, materialCount: materials.size, vertexCount: vertices, triangleCount: triangles,
    degenerateTriangles: 0, bounds: hasVertices ? { min, max } : null,
    sizeMeters: hasVertices ? [max[0] - min[0], max[1] - min[1], max[2] - min[2]] : null,
    orientation: { status: "skipped", sharedEdges: 0, conflictingEdges: 0 },
    integrity: { status: "skipped", nonManifoldEdges: 0, coplanarZFightingPairs: 0,
      floorMinYMeters: hasVertices ? min[1] : null, groundedAtY0: hasVertices && Math.abs(min[1]) <= 1e-4 },
  };
}

export function readStudioBg3dSkpInstancedScene(value: unknown): StudioBg3dSkpInstancedScene {
  if (!isStudioBg3dSkpDataRecord(value)) invalid("장면이 객체가 아니에요.");
  const resources = readResources(value.meshResources);
  const original = array(value.meshResources);
  const indexCount = resources.reduce((total, resource) => total
    + resource.primitives.reduce((n, p) => n + p.indices.length, 0), 0);
  const cleanup = createStudioBg3dSkpGeometryCleanup(value.gltfMaterials, indexCount);
  // 원본 크기와 모든 인덱스를 검증한 다음에만 정리한다. 공유 정의는 배치 횟수와 무관하게 한 번만 쓴다.
  const writerResources = original.map((raw, index) => {
    if (!isStudioBg3dSkpDataRecord(raw)) invalid("공유 형상 정의가 올바르지 않아요.");
    const resource = resources[index];
    const sources = array(raw.primitives);
    const primitives = resource.primitives.map((primitive, i) => cleanup.clean(primitive, sources[i]));
    if (primitives.every((p, i) => p === resource.primitives[i])) return raw;
    resources[index] = { ...resource, primitives };
    return { ...raw, primitives: sources.map((source, i) => {
      if (!isStudioBg3dSkpDataRecord(source)) invalid("공유 형상 버퍼가 올바르지 않아요.");
      return primitives[i] === resource.primitives[i] ? source : { ...source, indices: primitives[i].indices };
    }) };
  });
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const layerHidden = isStudioBg3dSkpDataRecord(value.layerHidden) ? value.layerHidden : {};
  const nodes: StudioBg3dSkpInstancedNode[] = [];
  const visited = new Set<object>();
  const placed: PlacedPrimitive[] = [];
  let metadataBytes = 0, hiddenNodes = 0, placedVertices = 0;
  function visit(raw: unknown, path: string, parentWorld: readonly number[], parentHidden: boolean, depth: number): StudioBg3dSkpInstancedNode {
    if (!isStudioBg3dSkpDataRecord(raw) || depth > 128 || nodes.length >= MAX_NODES || visited.has(raw)) invalid("계층에 순환이 있거나 깊이·개수 한도를 넘어요.");
    visited.add(raw);
    const local = matrix(raw.matrix), world = multiply(parentWorld, local);
    const name = label(raw.name), definitionName = label(raw.definitionName), tag = label(raw.layer);
    const properties = { ...readProperties(isStudioBg3dSkpDataRecord(raw.attributeDictionaries) ? raw.attributeDictionaries.dynamic_attributes : undefined), ...readProperties(raw.properties) };
    const source = parseStudioBg3dSkpNodeSource({ version: 1, path, definitionName, tag,
      guid: label(raw.guid, 256), hidden: raw.hidden === true || layerHidden[tag] === true, properties });
    if (!source) invalid("배치 출처가 올바르지 않아요.");
    metadataBytes += new TextEncoder().encode(JSON.stringify(source)).byteLength;
    if (metadataBytes > MAX_METADATA_BYTES) invalid("컴포넌트 메타데이터 용량이 너무 커요.");
    if (source.hidden) hiddenNodes += 1;
    const meshResourceId = raw.meshResourceId === undefined ? undefined : label(raw.meshResourceId, 256);
    const resource = meshResourceId === undefined ? undefined : byId.get(meshResourceId);
    if (meshResourceId !== undefined && !resource) invalid("배치가 없는 형상 정의를 가리켜요.");
    const hidden = parentHidden || source.hidden;
    if (resource && !hidden) for (const primitive of resource.primitives) {
      placedVertices += primitive.positions.length / 3;
      if (placedVertices > MAX_PLACED_VERTICES) invalid("배치 정점 수가 가져오기 한도를 넘어요.");
      placed.push({ primitive, world });
    }
    const children: StudioBg3dSkpInstancedNode[] = [];
    const node = { name, definitionName, matrix: local, ...(meshResourceId === undefined ? {} : { meshResourceId }), children, source };
    nodes.push(node);
    for (const [index, child] of array(raw.children).entries()) children.push(visit(child, `${path}.${index}`, world, hidden, depth + 1));
    return node;
  }
  const sceneHierarchy = visit(value.sceneHierarchy, "0", STUDIO_BG3D_SKP_IDENTITY_MATRIX, false, 0);
  return {
    writerScene: { ...value, ...(cleanup.removed ? { meshResources: writerResources } : {}), sceneHierarchy },
    nodes, resources, stats: placedStats(placed), hiddenNodes,
    removedTriangles: cleanup.removed, cleanupSkipped: cleanup.skipped,
  };
}
