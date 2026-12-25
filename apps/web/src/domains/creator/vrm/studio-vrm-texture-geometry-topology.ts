import {
  StudioVrmTextureGeometryWorkerClientError,
  type StudioVrmTextureGeometryFloatSource,
  type StudioVrmTextureGeometryExecutionBackend,
  type StudioVrmTextureGeometryIndexSource,
  type StudioVrmTextureGeometryWorkerFactory,
  type StudioVrmTextureGeometryWorkerInput,
} from "./studio-vrm-texture-geometry-worker-client";
import {
  STUDIO_VRM_TEXTURE_GEOMETRY_WORKER_MAX_VERTICES,
} from "./studio-vrm-texture-geometry-worker-protocol";
import type { StudioVrmTextureSize } from "./studio-vrm-texture-uv";

export const STUDIO_VRM_TEXTURE_GEOMETRY_MAX_TRIANGLES = 500_000;

export const DEFAULT_UV_EPSILON = 1e-7;
const MIN_POSITION_EPSILON = 1e-9;
const RELATIVE_POSITION_EPSILON = 1e-8;

interface StudioVrmGeometryAttributeLike {
  readonly count: number;
  readonly itemSize: number;
  readonly version?: number;
  /** THREE.BufferAttribute fast path. Interleaved/normalized integer attributes use getters. */
  readonly array?: unknown;
  readonly isInterleavedBufferAttribute?: boolean;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
}

/** THREE.BufferGeometry와 구조적으로 호환된다. */
export interface StudioVrmTextureGeometryLike {
  readonly index: StudioVrmGeometryAttributeLike | null;
  getAttribute(name: string): StudioVrmGeometryAttributeLike | undefined;
}

export interface StudioVrmMatrix4Like {
  /** THREE.Matrix4와 같은 column-major 16개 성분. 이동 성분은 밀도 계산에서 무시한다. */
  readonly elements: ArrayLike<number>;
}

export interface StudioVrmTextureGeometryIndexOptions {
  /** glTF TEXCOORD_0=`uv`, TEXCOORD_1=`uv1`. */
  readonly uvAttribute?: string;
  /** 미지정 시 메시 바운드 크기에 비례해 자동 결정한다. */
  readonly positionEpsilon?: number;
  readonly uvEpsilon?: number;
  /** 제품 하드 상한 이내에서 더 낮은 가져오기 예산을 적용할 때 사용한다. */
  readonly maxTriangles?: number;
}

export interface StudioVrmTextureGeometryPrecomputeOptions
  extends StudioVrmTextureGeometryIndexOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Selected once before precomputation. Omission selects the product Worker. */
  readonly executionBackend?: StudioVrmTextureGeometryExecutionBackend;
  readonly workerFactory?: StudioVrmTextureGeometryWorkerFactory | null;
}

export type StudioVrmTextureGeometryPrecomputeErrorCode =
  | "geometry-invalid"
  | "geometry-stale"
  | "topology-invalid";

export class StudioVrmTextureGeometryPrecomputeError extends Error {
  constructor(readonly code: StudioVrmTextureGeometryPrecomputeErrorCode) {
    super(code);
    this.name = "StudioVrmTextureGeometryPrecomputeError";
  }
}

export interface StudioVrmTextureGeometryAdmission {
  readonly triangleCount: number;
  readonly maxTriangles: number;
  readonly admitted: boolean;
}

export interface StudioVrmTextureTriangleDensityOptions {
  /** 로컬 위치를 실제 월드 길이로 변환한다. 미지정 시 로컬 1단위를 월드 1단위로 본다. */
  readonly matrixWorld?: StudioVrmMatrix4Like;
  /**
   * 텍스처 matrix의 UV 선형부 determinant 절댓값.
   * repeat/rotation/scale이 없는 일반 glTF 텍스처는 기본값 1이다.
   */
  readonly uvAreaScale?: number;
}

export interface StudioVrmTextureTriangleIsland {
  /** 한 geometry/uvAttribute 인덱스 안에서 0부터 연속인 결정적 ID. */
  readonly id: number;
  /** 같은 geometry가 같은 삼각형 순서를 유지하는 동안 재빌드 후에도 안정적인 키. */
  readonly key: string;
  /** 연결 성분 안에서 가장 작은 faceIndex. */
  readonly anchorFaceIndex: number;
}

export interface StudioVrmTextureTrianglePaintClassification {
  readonly faceIndex: number;
  readonly island: StudioVrmTextureTriangleIsland;
  /** 퇴화 UV/월드 삼각형이면 null. */
  readonly texelsPerWorldUnit: number | null;
}

export interface StudioVrmTextureGeometryIndex {
  readonly triangleCount: number;
  readonly islandCount: number;
  readonly uvAttribute: string;
  getIsland(faceIndex: number): StudioVrmTextureTriangleIsland | null;
  getTexelsPerWorldUnit(
    faceIndex: number,
    textureSize: StudioVrmTextureSize,
    options?: StudioVrmTextureTriangleDensityOptions,
  ): number | null;
  resolvePaintClassification(
    faceIndex: number,
    textureSize: StudioVrmTextureSize,
    options?: StudioVrmTextureTriangleDensityOptions,
  ): StudioVrmTextureTrianglePaintClassification | null;
}

export interface GeometrySignature {
  readonly position: StudioVrmGeometryAttributeLike | undefined;
  readonly positionVersion: number;
  readonly positionCount: number;
  readonly positionItemSize: number;
  readonly uv: StudioVrmGeometryAttributeLike | undefined;
  readonly uvVersion: number;
  readonly uvCount: number;
  readonly uvItemSize: number;
  readonly index: StudioVrmGeometryAttributeLike | null;
  readonly indexVersion: number;
  readonly indexCount: number;
}

interface GeometryCacheEntry {
  readonly signature: GeometrySignature;
  readonly index: StudioVrmTextureGeometryIndex | null;
}

export interface VertexData {
  readonly position: readonly [number, number, number];
  readonly uv: readonly [number, number];
}

export const geometryIndexCache = new WeakMap<
  StudioVrmTextureGeometryLike,
  Map<string, GeometryCacheEntry>
>();
export const geometryInvalidationEpoch = new WeakMap<StudioVrmTextureGeometryLike, number>();

function finiteVersion(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function finiteCount(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : -1;
}

function finiteItemSize(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : -1;
}

export function captureSignature(
  geometry: StudioVrmTextureGeometryLike,
  uvAttribute: string,
): GeometrySignature | null {
  try {
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute(uvAttribute);
    const index = geometry.index;
    return {
      position,
      positionVersion: finiteVersion(position?.version),
      positionCount: finiteCount(position?.count),
      positionItemSize: finiteItemSize(position?.itemSize),
      uv,
      uvVersion: finiteVersion(uv?.version),
      uvCount: finiteCount(uv?.count),
      uvItemSize: finiteItemSize(uv?.itemSize),
      index,
      indexVersion: finiteVersion(index?.version),
      indexCount: index ? finiteCount(index.count) : 0,
    };
  } catch {
    return null;
  }
}

export function signaturesMatch(first: GeometrySignature, second: GeometrySignature): boolean {
  return (
    first.position === second.position &&
    first.positionVersion === second.positionVersion &&
    first.positionCount === second.positionCount &&
    first.positionItemSize === second.positionItemSize &&
    first.uv === second.uv &&
    first.uvVersion === second.uvVersion &&
    first.uvCount === second.uvCount &&
    first.uvItemSize === second.uvItemSize &&
    first.index === second.index &&
    first.indexVersion === second.indexVersion &&
    first.indexCount === second.indexCount
  );
}

export function normalizedPositive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function normalizedTriangleBudget(value: unknown): number {
  return Math.min(
    STUDIO_VRM_TEXTURE_GEOMETRY_MAX_TRIANGLES,
    Math.max(
      0,
      Number.isSafeInteger(value)
        ? (value as number)
        : STUDIO_VRM_TEXTURE_GEOMETRY_MAX_TRIANGLES,
    ),
  );
}

export function optionCacheKey(options: StudioVrmTextureGeometryIndexOptions): string | null {
  const uvAttribute = options.uvAttribute ?? "uv";
  if (typeof uvAttribute !== "string" || uvAttribute.length === 0 || uvAttribute.length > 64) {
    return null;
  }
  const positionEpsilon =
    options.positionEpsilon === undefined
      ? "auto"
      : normalizedPositive(options.positionEpsilon, MIN_POSITION_EPSILON);
  const uvEpsilon = normalizedPositive(options.uvEpsilon, DEFAULT_UV_EPSILON);
  const maxTriangles = normalizedTriangleBudget(options.maxTriangles);
  return JSON.stringify([uvAttribute, positionEpsilon, uvEpsilon, maxTriangles]);
}

export function precomputeFailure(code: StudioVrmTextureGeometryPrecomputeErrorCode): never {
  throw new StudioVrmTextureGeometryPrecomputeError(code);
}

export function throwIfPrecomputeAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new StudioVrmTextureGeometryWorkerClientError("aborted");
}

function packedFloatView(
  attribute: StudioVrmGeometryAttributeLike,
  componentCount: number,
  count: number,
): StudioVrmTextureGeometryFloatSource | null {
  const source = attribute.array;
  if (
    attribute.isInterleavedBufferAttribute === true ||
    attribute.itemSize !== componentCount ||
    attribute.count < count ||
    !(source instanceof Float32Array || source instanceof Float64Array) ||
    source.length < count * componentCount
  ) return null;
  return source.subarray(0, count * componentCount);
}

function readPackedAttribute(
  attribute: StudioVrmGeometryAttributeLike,
  componentCount: 2 | 3,
  outputCount: number,
  signal: AbortSignal | undefined,
): StudioVrmTextureGeometryFloatSource {
  const direct = packedFloatView(attribute, componentCount, outputCount);
  if (direct) return direct;
  const output = new Float64Array(outputCount * componentCount);
  // UV count may be shorter than position count. NaN preserves the synchronous index's
  // triangle-local invalidation instead of silently inventing zero UVs.
  output.fill(Number.NaN);
  const readableCount = Math.min(outputCount, attribute.count);
  try {
    for (let index = 0; index < readableCount; index += 1) {
      if ((index & 0x1fff) === 0) throwIfPrecomputeAborted(signal);
      const offset = index * componentCount;
      output[offset] = attribute.getX(index);
      output[offset + 1] = attribute.getY(index);
      if (componentCount === 3) output[offset + 2] = attribute.getZ(index);
    }
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    precomputeFailure("geometry-invalid");
  }
  return output;
}

function packedIndexView(
  index: StudioVrmGeometryAttributeLike,
): StudioVrmTextureGeometryIndexSource | null {
  const source = index.array;
  if (
    index.isInterleavedBufferAttribute === true ||
    index.itemSize !== 1 ||
    !(
      source instanceof Uint8Array ||
      source instanceof Uint16Array ||
      source instanceof Uint32Array
    ) ||
    source.length < index.count
  ) return null;
  return source.subarray(0, index.count);
}

function readPackedIndex(
  index: StudioVrmGeometryAttributeLike,
  signal: AbortSignal | undefined,
): StudioVrmTextureGeometryIndexSource {
  const direct = packedIndexView(index);
  if (direct) return direct;
  const output = new Uint32Array(index.count);
  try {
    for (let offset = 0; offset < index.count; offset += 1) {
      if ((offset & 0x1fff) === 0) throwIfPrecomputeAborted(signal);
      const value = index.getX(offset);
      // Invalid fractional/negative/oversized indices remain triangle-local invalid data in the
      // Worker instead of being truncated into a potentially valid vertex.
      output[offset] = Number.isSafeInteger(value) && value >= 0 && value <= 0xffff_ffff
        ? value
        : 0xffff_ffff;
    }
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    precomputeFailure("geometry-invalid");
  }
  return output;
}

export function snapshotGeometryForWorker(
  signature: GeometrySignature,
  options: StudioVrmTextureGeometryIndexOptions,
  signal: AbortSignal | undefined,
): StudioVrmTextureGeometryWorkerInput {
  const position = signature.position;
  const uv = signature.uv;
  if (
    !position ||
    !uv ||
    position.itemSize < 3 ||
    uv.itemSize < 2 ||
    position.count < 3
  ) precomputeFailure("geometry-invalid");
  if (position.count > STUDIO_VRM_TEXTURE_GEOMETRY_WORKER_MAX_VERTICES) {
    throw new StudioVrmTextureGeometryWorkerClientError("vertex-budget-exceeded");
  }
  const flatVertexCount = signature.index ? signature.indexCount : signature.positionCount;
  if (flatVertexCount < 3 || flatVertexCount % 3 !== 0) {
    precomputeFailure("geometry-invalid");
  }
  const maxTriangles = normalizedTriangleBudget(options.maxTriangles);
  if (flatVertexCount / 3 > maxTriangles) {
    throw new StudioVrmTextureGeometryWorkerClientError("triangle-budget-exceeded");
  }
  throwIfPrecomputeAborted(signal);
  return {
    positions: readPackedAttribute(position, 3, signature.positionCount, signal),
    uvs: readPackedAttribute(uv, 2, signature.positionCount, signal),
    indices: signature.index ? readPackedIndex(signature.index, signal) : null,
    uvAttribute: options.uvAttribute ?? "uv",
    positionEpsilon: options.positionEpsilon === undefined
      ? undefined
      : normalizedPositive(options.positionEpsilon, MIN_POSITION_EPSILON),
    uvEpsilon: normalizedPositive(options.uvEpsilon, DEFAULT_UV_EPSILON),
    // The client requires a positive limit. A zero caller budget has already failed above.
    maxTriangles: Math.max(1, maxTriangles),
  };
}

export function resolvePositionEpsilon(
  position: StudioVrmGeometryAttributeLike,
  configured: number | undefined,
): number {
  if (configured !== undefined) return normalizedPositive(configured, MIN_POSITION_EPSILON);
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (let vertexIndex = 0; vertexIndex < position.count; vertexIndex += 1) {
    const x = position.getX(vertexIndex);
    const y = position.getY(vertexIndex);
    const z = position.getZ(vertexIndex);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
  }
  const diagonal = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  if (!Number.isFinite(diagonal) || diagonal <= 0) return MIN_POSITION_EPSILON;
  return Math.max(MIN_POSITION_EPSILON, diagonal * RELATIVE_POSITION_EPSILON);
}

export function readVertex(
  position: StudioVrmGeometryAttributeLike,
  uv: StudioVrmGeometryAttributeLike,
  vertexIndex: number,
): VertexData | null {
  if (!Number.isSafeInteger(vertexIndex) || vertexIndex < 0) return null;
  if (vertexIndex >= position.count || vertexIndex >= uv.count) return null;
  const x = position.getX(vertexIndex);
  const y = position.getY(vertexIndex);
  const z = position.getZ(vertexIndex);
  const u = uv.getX(vertexIndex);
  const v = uv.getY(vertexIndex);
  if (![x, y, z, u, v].every(Number.isFinite)) return null;
  return { position: [x, y, z], uv: [u, v] };
}

function quantized(value: number, epsilon: number): string {
  const rounded = Math.round(value / epsilon);
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export function vertexTopologyKey(
  vertex: VertexData,
  positionEpsilon: number,
  uvEpsilon: number,
): string {
  return [
    quantized(vertex.position[0], positionEpsilon),
    quantized(vertex.position[1], positionEpsilon),
    quantized(vertex.position[2], positionEpsilon),
    quantized(vertex.uv[0], uvEpsilon),
    quantized(vertex.uv[1], uvEpsilon),
  ].join(",");
}

export function edgeTopologyKey(first: string, second: string): string | null {
  if (first === second) return null;
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

export function findRoot(parents: Int32Array, value: number): number {
  let root = value;
  while (parents[root] !== root) root = parents[root]!;
  let current = value;
  while (parents[current] !== current) {
    const next = parents[current]!;
    parents[current] = root;
    current = next;
  }
  return root;
}

export function unionByMinimumRoot(parents: Int32Array, first: number, second: number): void {
  const firstRoot = findRoot(parents, first);
  const secondRoot = findRoot(parents, second);
  if (firstRoot === secondRoot) return;
  const lower = Math.min(firstRoot, secondRoot);
  const higher = Math.max(firstRoot, secondRoot);
  parents[higher] = lower;
}

export function readTriangleVertexIndex(
  index: StudioVrmGeometryAttributeLike | null,
  flatVertexIndex: number,
): number | null {
  const value = index ? index.getX(flatVertexIndex) : flatVertexIndex;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
