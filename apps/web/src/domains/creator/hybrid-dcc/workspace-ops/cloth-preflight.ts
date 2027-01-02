/**
 * Hybrid DCC cloth preflight validation, exact SHA-256 hashing, and bounded LRU runtime cache.
 */

import {
  STUDIO_CLOTH_XPBD_V2_BUDGETS,
  type StudioClothXpbdCapsuleFrameV2,
  type StudioClothXpbdVec3V2,
} from "../../workspace/cloth-xpbd-kernel";
import type { StudioEditableMesh } from "../../studio-editable-half-edge-mesh";
import { sha256HexPortable } from "../../studio-sha256";
import {
  isBoundedClothRuntimeCacheStore,
  STUDIO_HYBRID_DCC_CLOTH_CACHE_MAX_ENTRIES,
  type StudioHybridDccClothRuntimeCache,
  type StudioHybridDccClothRuntimeCacheStore,
} from "../studio-hybrid-dcc-geometry-sync";
import { validateStudioHybridDccFanPolygon } from "../studio-hybrid-dcc-polygon-validation";

export function selectClothAnchorParticles(positions: Float32Array): Uint32Array {
  const particleCount = positions.length / 3;
  if (particleCount === 0) return new Uint32Array();
  let highestY = Number.NEGATIVE_INFINITY;
  for (let particle = 0; particle < particleCount; particle += 1) {
    highestY = Math.max(highestY, positions[particle * 3 + 1]!);
  }
  const heightTolerance = Math.max(1e-6, Math.abs(highestY) * 1e-6);
  const top = Array.from({ length: particleCount }, (_, particle) => particle)
    .filter((particle) => highestY - positions[particle * 3 + 1]! <= heightTolerance)
    .sort((left, right) => (
      positions[left * 3]! - positions[right * 3]!
      || positions[left * 3 + 2]! - positions[right * 3 + 2]!
      || left - right
    ));
  if (top.length === 1) return Uint32Array.of(top[0]!);
  return Uint32Array.of(top[0]!, top.at(-1)!);
}

const STUDIO_HYBRID_DCC_CLOTH_MAX_FACE_CORNERS = 128 as const;
const STUDIO_HYBRID_DCC_CLOTH_MAX_POLYGON_PAIR_WORK = 2_000_000 as const;

export interface StudioHybridDccClothMeshPreflight {
  readonly positions: Float32Array;
  readonly triangleIndices: Uint32Array;
  readonly sourceFaceByTriangle: readonly StudioEditableMesh["faces"][number][];
}

export function preflightClothMeshBeforeHash(
  mesh: StudioEditableMesh,
): StudioHybridDccClothMeshPreflight {
  const { maxParticles, maxTriangles } = STUDIO_CLOTH_XPBD_V2_BUDGETS;
  if (mesh.vertices.length > maxParticles) {
    throw new Error(
      `cloth-v2-compile:budget-exceeded:vertices ${mesh.vertices.length} exceed ${maxParticles}`,
    );
  }
  if (mesh.faces.length > maxTriangles) {
    throw new Error(
      `cloth-v2-compile:budget-exceeded:faces ${mesh.faces.length} exceed ${maxTriangles}`,
    );
  }
  const maxFaceCorners = maxTriangles * 3;
  if (mesh.halfEdges.length > maxFaceCorners) {
    throw new Error(
      `cloth-v2-compile:budget-exceeded:half-edges ${mesh.halfEdges.length} exceed ${maxFaceCorners}`,
    );
  }

  const faceIds = new Set<number>();
  const globallyVisitedHalfEdges = new Set<number>();
  const faceLoops: Array<{
    readonly face: StudioEditableMesh["faces"][number];
    readonly vertexIds: readonly number[];
  }> = [];
  let triangleCount = 0;
  let polygonPairWork = 0;
  for (const face of mesh.faces) {
    if (!Number.isSafeInteger(face.id) || face.id < 0 || faceIds.has(face.id)) {
      throw new Error("cloth-v2-compile:invalid-input:face ids must be unique safe integers");
    }
    faceIds.add(face.id);
    const start = face.he;
    let halfEdgeIndex = start;
    let cornerCount = 0;
    const visited = new Set<number>();
    const vertexIds: number[] = [];
    const vertexIdSet = new Set<number>();
    let repeatedVertexId: number | null = null;
    while (true) {
      if (
        !Number.isSafeInteger(halfEdgeIndex)
        || halfEdgeIndex < 0
        || halfEdgeIndex >= mesh.halfEdges.length
      ) {
        throw new Error(`cloth-v2-compile:invalid-input:face ${face.id} has an invalid loop`);
      }
      if (visited.has(halfEdgeIndex)) {
        if (halfEdgeIndex !== start) {
          throw new Error(`cloth-v2-compile:invalid-input:face ${face.id} loop does not close`);
        }
        break;
      }
      visited.add(halfEdgeIndex);
      if (globallyVisitedHalfEdges.has(halfEdgeIndex)) {
        throw new Error(
          `cloth-v2-compile:invalid-input:half-edge ${halfEdgeIndex} belongs to multiple faces`,
        );
      }
      globallyVisitedHalfEdges.add(halfEdgeIndex);
      cornerCount += 1;
      if (cornerCount - 2 + triangleCount > maxTriangles) {
        throw new Error(
          `cloth-v2-compile:budget-exceeded:triangles exceed ${maxTriangles}`,
        );
      }
      const halfEdge = mesh.halfEdges[halfEdgeIndex]!;
      const previous = mesh.halfEdges[halfEdge.prev];
      const next = mesh.halfEdges[halfEdge.next];
      if (
        halfEdge.id !== halfEdgeIndex
        || halfEdge.face !== face.id
        || !previous
        || !next
        || previous.next !== halfEdgeIndex
        || next.prev !== halfEdgeIndex
      ) {
        throw new Error(
          `cloth-v2-compile:invalid-input:face ${face.id} has inconsistent half-edge links`,
        );
      }
      if (vertexIdSet.has(previous.vertex)) {
        repeatedVertexId ??= previous.vertex;
      }
      vertexIdSet.add(previous.vertex);
      vertexIds.push(previous.vertex);
      halfEdgeIndex = halfEdge.next;
    }
    if (cornerCount < 3) {
      throw new Error(`cloth-v2-compile:invalid-input:face ${face.id} needs at least 3 corners`);
    }
    if (cornerCount > STUDIO_HYBRID_DCC_CLOTH_MAX_FACE_CORNERS) {
      throw new Error(
        `cloth-v2-compile:budget-exceeded:face ${face.id} corners ${cornerCount} exceed `
          + STUDIO_HYBRID_DCC_CLOTH_MAX_FACE_CORNERS,
      );
    }
    polygonPairWork += cornerCount * cornerCount;
    if (polygonPairWork > STUDIO_HYBRID_DCC_CLOTH_MAX_POLYGON_PAIR_WORK) {
      throw new Error(
        "cloth-v2-compile:budget-exceeded:polygon-pair validation work exceeds "
          + STUDIO_HYBRID_DCC_CLOTH_MAX_POLYGON_PAIR_WORK,
      );
    }
    if (repeatedVertexId !== null) {
      throw new Error(
        `cloth-v2-compile:invalid-input:face ${face.id} repeats vertex ${repeatedVertexId}`,
      );
    }
    triangleCount += cornerCount - 2;
    faceLoops.push({ face, vertexIds });
  }
  if (triangleCount === 0) {
    throw new Error("cloth-v2-compile:invalid-input:mesh needs at least one face");
  }
  if (globallyVisitedHalfEdges.size !== mesh.halfEdges.length) {
    throw new Error("cloth-v2-compile:invalid-input:mesh contains unattached half-edges");
  }

  const vertexIndexById = new Map<number, number>();
  const positions = new Float32Array(mesh.vertices.length * 3);
  for (let index = 0; index < mesh.vertices.length; index += 1) {
    const vertex = mesh.vertices[index]!;
    if (
      !Number.isSafeInteger(vertex.id)
      || vertex.id < 0
      || vertexIndexById.has(vertex.id)
      || !Number.isFinite(vertex.position.x)
      || !Number.isFinite(vertex.position.y)
      || !Number.isFinite(vertex.position.z)
      || !Number.isFinite(vertex.crease)
    ) {
      throw new Error("cloth-v2-compile:invalid-input:vertices must have unique ids and finite data");
    }
    vertexIndexById.set(vertex.id, index);
    positions[index * 3] = vertex.position.x;
    positions[index * 3 + 1] = vertex.position.y;
    positions[index * 3 + 2] = vertex.position.z;
  }

  // A broken twin is not used by the fan itself, but keeping it would commit corrupt canonical
  // authority when the input is already triangular.
  for (const halfEdge of mesh.halfEdges) {
    if (halfEdge.twin === -1) continue;
    const twin = mesh.halfEdges[halfEdge.twin];
    const previous = mesh.halfEdges[halfEdge.prev];
    const twinPrevious = twin ? mesh.halfEdges[twin.prev] : undefined;
    if (
      !twin
      || twin.twin !== halfEdge.id
      || !previous
      || !twinPrevious
      || previous.vertex !== twin.vertex
      || halfEdge.vertex !== twinPrevious.vertex
    ) {
      throw new Error(`cloth-v2-compile:invalid-input:half-edge ${halfEdge.id} has an invalid twin`);
    }
  }

  const triangleIndices: number[] = [];
  const sourceFaceByTriangle: StudioEditableMesh["faces"][number][] = [];
  for (const { face, vertexIds } of faceLoops) {
    const points = vertexIds.map((vertexId) => {
      const vertexIndex = vertexIndexById.get(vertexId);
      if (vertexIndex === undefined) {
        throw new Error(
          `cloth-v2-compile:invalid-input:face ${face.id} references missing vertex ${vertexId}`,
        );
      }
      const vertex = mesh.vertices[vertexIndex]!;
      return [
        vertex.position.x,
        vertex.position.y,
        vertex.position.z,
      ] as const;
    });
    try {
      validateStudioHybridDccFanPolygon(points, face.id);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "polygon validation failed";
      throw new Error(`cloth-v2-compile:invalid-input:${detail}`, { cause: error });
    }
    const first = vertexIndexById.get(vertexIds[0]!)!;
    for (let index = 1; index + 1 < vertexIds.length; index += 1) {
      triangleIndices.push(
        first,
        vertexIndexById.get(vertexIds[index]!)!,
        vertexIndexById.get(vertexIds[index + 1]!)!,
      );
      sourceFaceByTriangle.push(face);
    }
  }

  return {
    positions,
    triangleIndices: new Uint32Array(triangleIndices),
    sourceFaceByTriangle,
  };
}

export function exactClothMeshSha256(mesh: StudioEditableMesh): `sha256:${string}` {
  const fields: string[] = [
    `revision=${mesh.revision}`,
    `next=${mesh.nextVertexId}:${mesh.nextHalfEdgeId}:${mesh.nextFaceId}`,
  ];
  for (const vertex of mesh.vertices) {
    fields.push([
      "v",
      vertex.id,
      vertex.position.x.toPrecision(17),
      vertex.position.y.toPrecision(17),
      vertex.position.z.toPrecision(17),
      vertex.crease.toPrecision(17),
      vertex.he,
    ].join(":"));
  }
  for (const halfEdge of mesh.halfEdges) {
    fields.push([
      "h",
      halfEdge.id,
      halfEdge.vertex,
      halfEdge.face,
      halfEdge.next,
      halfEdge.prev,
      halfEdge.twin,
      halfEdge.crease.toPrecision(17),
    ].join(":"));
  }
  for (const face of mesh.faces) {
    fields.push([
      "f",
      face.id,
      face.he,
      face.materialSlot,
      face.smooth ? 1 : 0,
    ].join(":"));
  }
  return `sha256:${sha256HexPortable(new TextEncoder().encode(fields.join("|")))}`;
}

function isUsableClothRuntimeCache(
  cache: StudioHybridDccClothRuntimeCache | undefined,
  assetId: string,
  expectedParticleCount: number,
): cache is StudioHybridDccClothRuntimeCache {
  const expectedScalarCount = expectedParticleCount * 3;
  return cache?.kind === "studio-hybrid-dcc-cloth-runtime-cache"
    && cache.version === 1
    && cache.assetId === assetId
    && cache.restPositions instanceof Float32Array
    && cache.triangleIndices instanceof Uint32Array
    && cache.fixedParticleIndices instanceof Uint32Array
    && cache.positions instanceof Float32Array
    && cache.velocities instanceof Float32Array
    && cache.restPositions.length === expectedScalarCount
    && cache.positions.length === expectedScalarCount
    && cache.velocities.length === expectedScalarCount
    && cache.triangleIndices.length >= 3
    && cache.triangleIndices.length % 3 === 0
    && cache.triangleIndices.length <= STUDIO_CLOTH_XPBD_V2_BUDGETS.maxTriangles * 3
    && cache.fixedParticleIndices.length <= Math.min(
      expectedParticleCount,
      STUDIO_CLOTH_XPBD_V2_BUDGETS.maxPins,
    )
    && Number.isSafeInteger(cache.stepIndex)
    && cache.stepIndex >= 0;
}

export function readClothRuntimeCacheEntry(
  store: StudioHybridDccClothRuntimeCacheStore | null,
  assetId: string,
  expectedParticleCount: number,
): StudioHybridDccClothRuntimeCache | null {
  if (!isBoundedClothRuntimeCacheStore(store)) return null;
  const cache = store.entries.get(assetId);
  return isUsableClothRuntimeCache(cache, assetId, expectedParticleCount) ? cache : null;
}

export function upsertClothRuntimeCacheEntry(
  store: StudioHybridDccClothRuntimeCacheStore | null,
  cache: StudioHybridDccClothRuntimeCache,
): StudioHybridDccClothRuntimeCacheStore {
  // An oversized or forged store is discarded in O(1); never copy attacker-sized runtime state.
  const entries = isBoundedClothRuntimeCacheStore(store)
    ? new Map(store.entries)
    : new Map<string, StudioHybridDccClothRuntimeCache>();
  entries.delete(cache.assetId);
  entries.set(cache.assetId, cache);
  while (entries.size > STUDIO_HYBRID_DCC_CLOTH_CACHE_MAX_ENTRIES) {
    const oldestAssetId = entries.keys().next().value;
    if (typeof oldestAssetId !== "string") break;
    entries.delete(oldestAssetId);
  }
  return {
    kind: "studio-hybrid-dcc-cloth-runtime-cache-store",
    version: 1,
    maxEntries: STUDIO_HYBRID_DCC_CLOTH_CACHE_MAX_ENTRIES,
    entries,
  };
}

export function removeClothRuntimeCacheEntry(
  store: StudioHybridDccClothRuntimeCacheStore | null,
  assetId: string,
): StudioHybridDccClothRuntimeCacheStore | null {
  if (!isBoundedClothRuntimeCacheStore(store)) return null;
  if (!store.entries.has(assetId)) return store;
  const entries = new Map(store.entries);
  entries.delete(assetId);
  return entries.size === 0 ? null : { ...store, entries };
}

function assertBoundedClothVec3(
  value: unknown,
  label: string,
  magnitude: number,
): asserts value is StudioClothXpbdVec3V2 {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error(`cloth-v2-step:invalid-input:${label} must be a three-number tuple`);
  }
  for (let axis = 0; axis < 3; axis += 1) {
    const coordinate = value[axis];
    if (!Number.isFinite(coordinate) || Math.abs(coordinate) > magnitude) {
      throw new Error(
        `cloth-v2-step:invalid-input:${label}[${axis}] must be finite and within +/-${magnitude}`,
      );
    }
  }
}

export function preflightClothStepConfiguration(
  gravity: StudioClothXpbdVec3V2,
  selfCollisionEnabled: boolean,
  solverIterations: number,
  capsules: readonly StudioClothXpbdCapsuleFrameV2[],
): readonly StudioClothXpbdCapsuleFrameV2[] {
  assertBoundedClothVec3(
    gravity,
    "gravity",
    STUDIO_CLOTH_XPBD_V2_BUDGETS.maxGravityMagnitude,
  );
  if (typeof selfCollisionEnabled !== "boolean") {
    throw new Error("cloth-v2-step:invalid-input:selfCollisionEnabled must be boolean");
  }
  if (
    !Number.isInteger(solverIterations)
    || solverIterations < 1
    || solverIterations > STUDIO_CLOTH_XPBD_V2_BUDGETS.maxSolverIterations
  ) {
    throw new Error(
      "cloth-v2-step:invalid-input:solverIterations must be an integer in [1, "
        + `${STUDIO_CLOTH_XPBD_V2_BUDGETS.maxSolverIterations}]`,
    );
  }
  if (!Array.isArray(capsules)) {
    throw new Error("cloth-v2-step:invalid-input:capsules must be an array");
  }
  if (capsules.length > STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCapsules) {
    throw new Error(
      `cloth-v2-step:budget-exceeded:capsules exceed ${STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCapsules}`,
    );
  }

  for (const capsule of capsules) {
    if (
      typeof capsule !== "object"
      || capsule === null
      || typeof capsule.id !== "string"
      || capsule.id.length === 0
      || capsule.id.length > STUDIO_CLOTH_XPBD_V2_BUDGETS.maxIdentifierLength
    ) {
      throw new Error("cloth-v2-step:invalid-input:capsule ids must be non-empty bounded strings");
    }
  }
  const normalized = [...capsules].sort((left, right) => (
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  ));
  let previousId: string | undefined;
  for (const capsule of normalized) {
    if (capsule.id === previousId) {
      throw new Error(`cloth-v2-step:invalid-input:duplicate capsule id ${capsule.id}`);
    }
    assertBoundedClothVec3(
      capsule.previousHead,
      `capsule ${capsule.id} previousHead`,
      STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCoordinateMagnitude,
    );
    assertBoundedClothVec3(
      capsule.previousTail,
      `capsule ${capsule.id} previousTail`,
      STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCoordinateMagnitude,
    );
    assertBoundedClothVec3(
      capsule.currentHead,
      `capsule ${capsule.id} currentHead`,
      STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCoordinateMagnitude,
    );
    assertBoundedClothVec3(
      capsule.currentTail,
      `capsule ${capsule.id} currentTail`,
      STUDIO_CLOTH_XPBD_V2_BUDGETS.maxCoordinateMagnitude,
    );
    if (
      !Number.isFinite(capsule.radius)
      || capsule.radius < STUDIO_CLOTH_XPBD_V2_BUDGETS.minParticleRadius
      || capsule.radius > STUDIO_CLOTH_XPBD_V2_BUDGETS.maxParticleRadius
    ) {
      throw new Error(`cloth-v2-step:invalid-input:capsule ${capsule.id} radius is invalid`);
    }
    const friction = capsule.friction ?? 0;
    if (!Number.isFinite(friction) || friction < 0 || friction > 1) {
      throw new Error(`cloth-v2-step:invalid-input:capsule ${capsule.id} friction is invalid`);
    }
    const compliance = capsule.compliance ?? 0;
    if (!Number.isFinite(compliance) || compliance < 0 || compliance > 1) {
      throw new Error(`cloth-v2-step:invalid-input:capsule ${capsule.id} compliance is invalid`);
    }
    previousId = capsule.id;
  }
  return normalized;
}

export function exactClothSimulationConfigSha256(
  gravity: StudioClothXpbdVec3V2,
  selfCollisionEnabled: boolean,
  solverIterations: number,
  capsules: readonly StudioClothXpbdCapsuleFrameV2[],
): `sha256:${string}` {
  const fields: readonly unknown[] = [
    ["gravity", ...gravity.map((value) => value.toPrecision(17))],
    ["self", selfCollisionEnabled ? 1 : 0],
    ["iterations", solverIterations],
    ...capsules.map((capsule) => [
      "capsule-static",
      capsule.id,
      capsule.radius.toPrecision(17),
      (capsule.friction ?? 0).toPrecision(17),
      (capsule.compliance ?? 0).toPrecision(17),
    ]),
  ];
  return `sha256:${sha256HexPortable(new TextEncoder().encode(JSON.stringify(fields)))}`;
}
