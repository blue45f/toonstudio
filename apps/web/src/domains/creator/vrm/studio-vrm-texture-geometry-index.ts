/**
 * VRM/일반 메시 텍스처 페인팅용 UV 아일랜드·텍셀 밀도 인덱스.
 *
 * 메시 전체를 훑는 작업은 `getStudioVrmTextureGeometryIndex` 최초 호출 때 한 번만 수행한다.
 * 이후 Raycaster의 `faceIndex` 조회는 배열 인덱싱과 삼각형 하나의 상수 시간 수학만 사용한다.
 * BufferGeometry의 attribute/index `version`이 바뀌면 캐시를 자동 재작성하며, 버퍼를 직접
 * 변경하면서 `needsUpdate`를 표시하지 않는 특수 경로는 명시적 invalidation API를 쓴다.
 *
 * UV 아일랜드는 "같은 3D 모서리 + 같은 UV 모서리"를 공유하는 삼각형의 연결 성분이다.
 * 위치까지 키에 포함하므로 아틀라스에서 우연히 겹친 별도 표면은 합쳐지지 않고, 인덱스가
 * 하드 노멀 때문에 분리됐어도 위치와 UV가 같으면 같은 아일랜드로 복원된다.
 */

import {
  buildStudioVrmTextureGeometryTopologyInWorker,
  type StudioVrmTextureGeometryWorkerBuildOptions,
} from "./studio-vrm-texture-geometry-worker-client";
import {
  hasValidStudioVrmTextureGeometryWorkerTopologyNumbers,
  isStudioVrmTextureGeometryWorkerTopology,
  type StudioVrmTextureGeometryWorkerTopology,
} from "./studio-vrm-texture-geometry-worker-protocol";
import { isStudioVrmTextureSize, type StudioVrmTextureSize } from "./studio-vrm-texture-uv";
import {
  DEFAULT_UV_EPSILON,
  type StudioVrmTextureGeometryLike,
  type StudioVrmMatrix4Like,
  type StudioVrmTextureGeometryIndexOptions,
  type StudioVrmTextureGeometryPrecomputeOptions,
  type StudioVrmTextureGeometryAdmission,
  type StudioVrmTextureTriangleDensityOptions,
  type StudioVrmTextureTriangleIsland,
  type StudioVrmTextureTrianglePaintClassification,
  type StudioVrmTextureGeometryIndex,
  type GeometrySignature,
  type VertexData,
  geometryIndexCache,
  geometryInvalidationEpoch,
  captureSignature,
  signaturesMatch,
  normalizedPositive,
  normalizedTriangleBudget,
  optionCacheKey,
  precomputeFailure,
  throwIfPrecomputeAborted,
  snapshotGeometryForWorker,
  resolvePositionEpsilon,
  readVertex,
  vertexTopologyKey,
  edgeTopologyKey,
  findRoot,
  unionByMinimumRoot,
  readTriangleVertexIndex,
} from "./studio-vrm-texture-geometry-topology";

export {
  STUDIO_VRM_TEXTURE_GEOMETRY_MAX_TRIANGLES,
  StudioVrmTextureGeometryPrecomputeError,
} from "./studio-vrm-texture-geometry-topology";
export type {
  StudioVrmTextureGeometryLike,
  StudioVrmMatrix4Like,
  StudioVrmTextureGeometryIndexOptions,
  StudioVrmTextureGeometryPrecomputeOptions,
  StudioVrmTextureGeometryPrecomputeErrorCode,
  StudioVrmTextureGeometryAdmission,
  StudioVrmTextureTriangleDensityOptions,
  StudioVrmTextureTriangleIsland,
  StudioVrmTextureTrianglePaintClassification,
  StudioVrmTextureGeometryIndex,
} from "./studio-vrm-texture-geometry-topology";

function validFaceIndex(faceIndex: number, triangleCount: number): boolean {
  return Number.isSafeInteger(faceIndex) && faceIndex >= 0 && faceIndex < triangleCount;
}

function matrixElements(
  matrix: StudioVrmMatrix4Like | undefined,
): readonly number[] | null | undefined {
  if (!matrix) return undefined;
  const source = matrix.elements;
  if (!source || source.length < 16) return null;
  const indices = [0, 1, 2, 4, 5, 6, 8, 9, 10] as const;
  const values = indices.map((index) => source[index]);
  return values.every((value) => typeof value === "number" && Number.isFinite(value))
    ? (values as readonly number[])
    : null;
}

function transformedEdge(
  x: number,
  y: number,
  z: number,
  linear: readonly number[] | undefined,
): readonly [number, number, number] {
  if (!linear) return [x, y, z];
  return [
    linear[0]! * x + linear[3]! * y + linear[6]! * z,
    linear[1]! * x + linear[4]! * y + linear[7]! * z,
    linear[2]! * x + linear[5]! * y + linear[8]! * z,
  ];
}

function buildGeometryIndex(
  signature: GeometrySignature,
  options: StudioVrmTextureGeometryIndexOptions,
): StudioVrmTextureGeometryIndex | null {
  const position = signature.position;
  const uv = signature.uv;
  const index = signature.index;
  if (!position || !uv || position.itemSize < 3 || uv.itemSize < 2) return null;
  const flatVertexCount = index ? index.count : position.count;
  if (!Number.isSafeInteger(flatVertexCount) || flatVertexCount < 3 || flatVertexCount % 3 !== 0) {
    return null;
  }
  const triangleCount = flatVertexCount / 3;
  const maxTriangles = normalizedTriangleBudget(options.maxTriangles);
  if (triangleCount > maxTriangles) return null;

  const uvAttribute = options.uvAttribute ?? "uv";
  const positionEpsilon = resolvePositionEpsilon(position, options.positionEpsilon);
  const uvEpsilon = normalizedPositive(options.uvEpsilon, DEFAULT_UV_EPSILON);
  const parents = new Int32Array(triangleCount);
  const validTriangles = new Uint8Array(triangleCount);
  const uvDoubleAreas = new Float64Array(triangleCount);
  const localEdges = new Float64Array(triangleCount * 6);
  const edgeOwners = new Map<string, number>();
  for (let faceIndex = 0; faceIndex < triangleCount; faceIndex += 1) {
    parents[faceIndex] = faceIndex;
    const base = faceIndex * 3;
    const vertexIndices = [
      readTriangleVertexIndex(index, base),
      readTriangleVertexIndex(index, base + 1),
      readTriangleVertexIndex(index, base + 2),
    ] as const;
    if (vertexIndices.some((value) => value === null)) continue;
    const a = readVertex(position, uv, vertexIndices[0] as number);
    const b = readVertex(position, uv, vertexIndices[1] as number);
    const c = readVertex(position, uv, vertexIndices[2] as number);
    if (!a || !b || !c) continue;
    const vertices = [a, b, c] as const;
    validTriangles[faceIndex] = 1;

    const edgeOffset = faceIndex * 6;
    localEdges[edgeOffset] = b.position[0] - a.position[0];
    localEdges[edgeOffset + 1] = b.position[1] - a.position[1];
    localEdges[edgeOffset + 2] = b.position[2] - a.position[2];
    localEdges[edgeOffset + 3] = c.position[0] - a.position[0];
    localEdges[edgeOffset + 4] = c.position[1] - a.position[1];
    localEdges[edgeOffset + 5] = c.position[2] - a.position[2];
    uvDoubleAreas[faceIndex] = Math.abs(
      (b.uv[0] - a.uv[0]) * (c.uv[1] - a.uv[1]) -
        (c.uv[0] - a.uv[0]) * (b.uv[1] - a.uv[1]),
    );

    const vertexKeys = vertices.map((vertex) =>
      vertexTopologyKey(vertex as VertexData, positionEpsilon, uvEpsilon),
    );
    const edgePairs = [
      [vertexKeys[0]!, vertexKeys[1]!],
      [vertexKeys[1]!, vertexKeys[2]!],
      [vertexKeys[2]!, vertexKeys[0]!],
    ] as const;
    for (const [first, second] of edgePairs) {
      const edgeKey = edgeTopologyKey(first, second);
      if (!edgeKey) continue;
      const owner = edgeOwners.get(edgeKey);
      if (owner === undefined) edgeOwners.set(edgeKey, faceIndex);
      else unionByMinimumRoot(parents, owner, faceIndex);
    }
  }

  const triangleIslandIds = new Int32Array(triangleCount);
  triangleIslandIds.fill(-1);
  const islandAnchors: number[] = [];
  const rootToIsland = new Map<number, number>();
  for (let faceIndex = 0; faceIndex < triangleCount; faceIndex += 1) {
    if (validTriangles[faceIndex] === 0) continue;
    const root = findRoot(parents, faceIndex);
    let islandId = rootToIsland.get(root);
    if (islandId === undefined) {
      islandId = islandAnchors.length;
      rootToIsland.set(root, islandId);
      islandAnchors.push(root);
    }
    triangleIslandIds[faceIndex] = islandId;
  }

  function getIsland(faceIndex: number): StudioVrmTextureTriangleIsland | null {
    if (!validFaceIndex(faceIndex, triangleCount)) return null;
    const id = triangleIslandIds[faceIndex]!;
    if (id < 0) return null;
    const anchorFaceIndex = islandAnchors[id]!;
    return Object.freeze({
      id,
      key: `${uvAttribute}:${anchorFaceIndex}`,
      anchorFaceIndex,
    });
  }

  function getTexelsPerWorldUnit(
    faceIndex: number,
    textureSize: StudioVrmTextureSize,
    densityOptions: StudioVrmTextureTriangleDensityOptions = {},
  ): number | null {
    if (!validFaceIndex(faceIndex, triangleCount) || !isStudioVrmTextureSize(textureSize)) {
      return null;
    }
    if (triangleIslandIds[faceIndex] === -1) return null;
    const uvDoubleArea = uvDoubleAreas[faceIndex]!;
    if (!(uvDoubleArea > 0)) return null;
    const linear = matrixElements(densityOptions.matrixWorld);
    if (linear === null) return null;
    const offset = faceIndex * 6;
    const first = transformedEdge(
      localEdges[offset]!,
      localEdges[offset + 1]!,
      localEdges[offset + 2]!,
      linear,
    );
    const second = transformedEdge(
      localEdges[offset + 3]!,
      localEdges[offset + 4]!,
      localEdges[offset + 5]!,
      linear,
    );
    const crossX = first[1] * second[2] - first[2] * second[1];
    const crossY = first[2] * second[0] - first[0] * second[2];
    const crossZ = first[0] * second[1] - first[1] * second[0];
    const worldDoubleArea = Math.hypot(crossX, crossY, crossZ);
    if (!(worldDoubleArea > 0)) return null;
    const uvAreaScale =
      densityOptions.uvAreaScale === undefined ? 1 : densityOptions.uvAreaScale;
    if (!Number.isFinite(uvAreaScale) || !(uvAreaScale > 0)) return null;
    const density = Math.sqrt(
      (uvDoubleArea *
        uvAreaScale *
        textureSize.width *
        textureSize.height) /
        worldDoubleArea,
    );
    return Number.isFinite(density) && density > 0 ? density : null;
  }

  return Object.freeze({
    triangleCount,
    islandCount: islandAnchors.length,
    uvAttribute,
    getIsland,
    getTexelsPerWorldUnit,
    resolvePaintClassification(
      faceIndex: number,
      textureSize: StudioVrmTextureSize,
      densityOptions: StudioVrmTextureTriangleDensityOptions = {},
    ): StudioVrmTextureTrianglePaintClassification | null {
      const island = getIsland(faceIndex);
      if (!island) return null;
      return Object.freeze({
        faceIndex,
        island,
        texelsPerWorldUnit: getTexelsPerWorldUnit(faceIndex, textureSize, densityOptions),
      });
    },
  });
}

function buildGeometryIndexFromWorkerTopology(
  topology: StudioVrmTextureGeometryWorkerTopology,
): StudioVrmTextureGeometryIndex {
  if (
    !isStudioVrmTextureGeometryWorkerTopology(topology) ||
    !hasValidStudioVrmTextureGeometryWorkerTopologyNumbers(topology)
  ) precomputeFailure("topology-invalid");
  const {
    triangleCount,
    islandCount,
    uvAttribute,
    triangleIslandIds,
    islandAnchors,
    uvDoubleAreas,
    localEdges,
  } = topology;

  function getIsland(faceIndex: number): StudioVrmTextureTriangleIsland | null {
    if (!validFaceIndex(faceIndex, triangleCount)) return null;
    const id = triangleIslandIds[faceIndex]!;
    if (id < 0) return null;
    const anchorFaceIndex = islandAnchors[id]!;
    return Object.freeze({
      id,
      key: `${uvAttribute}:${anchorFaceIndex}`,
      anchorFaceIndex,
    });
  }

  function getTexelsPerWorldUnit(
    faceIndex: number,
    textureSize: StudioVrmTextureSize,
    densityOptions: StudioVrmTextureTriangleDensityOptions = {},
  ): number | null {
    if (!validFaceIndex(faceIndex, triangleCount) || !isStudioVrmTextureSize(textureSize)) {
      return null;
    }
    if (triangleIslandIds[faceIndex] === -1) return null;
    const uvDoubleArea = uvDoubleAreas[faceIndex]!;
    if (!(uvDoubleArea > 0)) return null;
    const linear = matrixElements(densityOptions.matrixWorld);
    if (linear === null) return null;
    const offset = faceIndex * 6;
    const first = transformedEdge(
      localEdges[offset]!,
      localEdges[offset + 1]!,
      localEdges[offset + 2]!,
      linear,
    );
    const second = transformedEdge(
      localEdges[offset + 3]!,
      localEdges[offset + 4]!,
      localEdges[offset + 5]!,
      linear,
    );
    const crossX = first[1] * second[2] - first[2] * second[1];
    const crossY = first[2] * second[0] - first[0] * second[2];
    const crossZ = first[0] * second[1] - first[1] * second[0];
    const worldDoubleArea = Math.hypot(crossX, crossY, crossZ);
    if (!(worldDoubleArea > 0)) return null;
    const uvAreaScale =
      densityOptions.uvAreaScale === undefined ? 1 : densityOptions.uvAreaScale;
    if (!Number.isFinite(uvAreaScale) || !(uvAreaScale > 0)) return null;
    const density = Math.sqrt(
      (uvDoubleArea *
        uvAreaScale *
        textureSize.width *
        textureSize.height) /
        worldDoubleArea,
    );
    return Number.isFinite(density) && density > 0 ? density : null;
  }

  return Object.freeze({
    triangleCount,
    islandCount,
    uvAttribute,
    getIsland,
    getTexelsPerWorldUnit,
    resolvePaintClassification(
      faceIndex: number,
      textureSize: StudioVrmTextureSize,
      densityOptions: StudioVrmTextureTriangleDensityOptions = {},
    ): StudioVrmTextureTrianglePaintClassification | null {
      const island = getIsland(faceIndex);
      if (!island) return null;
      return Object.freeze({
        faceIndex,
        island,
        texelsPerWorldUnit: getTexelsPerWorldUnit(faceIndex, textureSize, densityOptions),
      });
    },
  });
}

/**
 * UV 인덱스를 실제로 만들기 전에 삼각형 수만 상수 시간으로 검사한다.
 * 대형 메시가 동기 topology build에 진입하지 않도록 pointerdown 경로에서 사용한다.
 */
export function inspectStudioVrmTextureGeometryAdmission(
  geometry: StudioVrmTextureGeometryLike,
  options: Pick<StudioVrmTextureGeometryIndexOptions, "maxTriangles" | "uvAttribute"> = {},
): StudioVrmTextureGeometryAdmission | null {
  if (typeof geometry !== "object" || geometry === null) return null;
  const uvAttribute = options.uvAttribute ?? "uv";
  if (typeof uvAttribute !== "string" || uvAttribute.length === 0 || uvAttribute.length > 64) {
    return null;
  }
  const signature = captureSignature(geometry, uvAttribute);
  const position = signature?.position;
  if (!signature || !position || position.itemSize < 3) return null;
  const flatVertexCount = signature.index ? signature.indexCount : signature.positionCount;
  if (
    !Number.isSafeInteger(flatVertexCount)
    || flatVertexCount < 3
    || flatVertexCount % 3 !== 0
  ) {
    return null;
  }
  const triangleCount = flatVertexCount / 3;
  const maxTriangles = normalizedTriangleBudget(options.maxTriangles);
  return Object.freeze({
    triangleCount,
    maxTriangles,
    admitted: triangleCount <= maxTriangles,
  });
}

/**
 * Returns only an already-built, signature-current index.
 *
 * Unlike `getStudioVrmTextureGeometryIndex`, this function never scans vertex/index coordinates
 * and never installs a negative cache entry. Pointer-input paths use it for Worker-prewarmed
 * meshes so a cache miss can fall back to the hit face without blocking the main thread.
 */
export function getCachedStudioVrmTextureGeometryIndex(
  geometry: StudioVrmTextureGeometryLike,
  options: StudioVrmTextureGeometryIndexOptions = {},
): StudioVrmTextureGeometryIndex | null {
  if (typeof geometry !== "object" || geometry === null) return null;
  const cacheKey = optionCacheKey(options);
  if (!cacheKey) return null;
  const signature = captureSignature(geometry, options.uvAttribute ?? "uv");
  if (!signature) return null;
  const cached = geometryIndexCache.get(geometry)?.get(cacheKey);
  return cached && signaturesMatch(cached.signature, signature)
    ? cached.index
    : null;
}

/**
 * geometry + UV attribute + 허용오차 조합별 캐시된 인덱스를 반환한다.
 * 같은 attribute/index 버전에서는 참조 동일성도 보장된다.
 */
export function getStudioVrmTextureGeometryIndex(
  geometry: StudioVrmTextureGeometryLike,
  options: StudioVrmTextureGeometryIndexOptions = {},
): StudioVrmTextureGeometryIndex | null {
  if (typeof geometry !== "object" || geometry === null) return null;
  const cacheKey = optionCacheKey(options);
  if (!cacheKey) return null;
  const uvAttribute = options.uvAttribute ?? "uv";
  const signature = captureSignature(geometry, uvAttribute);
  if (!signature) return null;
  let geometryCache = geometryIndexCache.get(geometry);
  if (!geometryCache) {
    geometryCache = new Map();
    geometryIndexCache.set(geometry, geometryCache);
  }
  const cached = geometryCache.get(cacheKey);
  if (cached && signaturesMatch(cached.signature, signature)) return cached.index;
  const index = buildGeometryIndex(signature, options);
  geometryCache.set(cacheKey, { signature, index });
  return index;
}

/**
 * Builds the same island/density lookup contract in a Worker before pointer input begins.
 *
 * Successful results enter the existing geometry/version/options cache, so later synchronous
 * `getStudioVrmTextureGeometryIndex` calls return this object by identity and do no topology work.
 * Worker/client abort, timeout, availability, and budget errors intentionally propagate unchanged.
 */
export async function precomputeStudioVrmTextureGeometryIndex(
  geometry: StudioVrmTextureGeometryLike,
  options: StudioVrmTextureGeometryPrecomputeOptions = {},
): Promise<StudioVrmTextureGeometryIndex> {
  throwIfPrecomputeAborted(options.signal);
  if (typeof geometry !== "object" || geometry === null) {
    precomputeFailure("geometry-invalid");
  }
  const cacheKey = optionCacheKey(options);
  if (!cacheKey) precomputeFailure("geometry-invalid");
  const uvAttribute = options.uvAttribute ?? "uv";
  const signature = captureSignature(geometry, uvAttribute);
  if (!signature) precomputeFailure("geometry-invalid");
  const invalidationEpoch = geometryInvalidationEpoch.get(geometry) ?? 0;
  const cached = geometryIndexCache.get(geometry)?.get(cacheKey);
  if (cached && signaturesMatch(cached.signature, signature)) {
    if (cached.index) return cached.index;
    precomputeFailure("geometry-invalid");
  }

  const input = snapshotGeometryForWorker(signature, options, options.signal);
  const workerOptions: StudioVrmTextureGeometryWorkerBuildOptions = {
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    executionBackend: options.executionBackend,
    workerFactory: options.workerFactory,
  };
  const result = await buildStudioVrmTextureGeometryTopologyInWorker(input, workerOptions);
  throwIfPrecomputeAborted(options.signal);
  const currentSignature = captureSignature(geometry, uvAttribute);
  if (
    !currentSignature ||
    !signaturesMatch(signature, currentSignature) ||
    (geometryInvalidationEpoch.get(geometry) ?? 0) !== invalidationEpoch
  ) {
    precomputeFailure("geometry-stale");
  }
  const index = buildGeometryIndexFromWorkerTopology(result.topology);
  let geometryCache = geometryIndexCache.get(geometry);
  if (!geometryCache) {
    geometryCache = new Map();
    geometryIndexCache.set(geometry, geometryCache);
  }
  geometryCache.set(cacheKey, { signature: currentSignature, index });
  return index;
}

/**
 * attribute 배열을 Three의 `needsUpdate` 없이 직접 바꾼 특수 경로에서만 필요하다.
 * 일반 BufferAttribute 갱신은 version 변경으로 자동 무효화된다.
 */
export function invalidateStudioVrmTextureGeometryIndex(
  geometry: StudioVrmTextureGeometryLike,
): void {
  geometryIndexCache.delete(geometry);
  const epoch = geometryInvalidationEpoch.get(geometry) ?? 0;
  geometryInvalidationEpoch.set(
    geometry,
    epoch >= Number.MAX_SAFE_INTEGER ? 1 : epoch + 1,
  );
}
