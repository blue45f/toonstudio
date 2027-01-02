/**
 * 동일 평면 병합 및 각도 기반 Bevel 모디파이어 평가 연산.
 */

import {
  createStudioEditableMeshFromPolygons,
  faceNormalStudioEditableMesh,
  type StudioEditableMesh,
  type StudioMeshVec3,
} from "../../studio-editable-half-edge-mesh";
import type { StudioMeshBevelModifier, StudioMeshModifierResult } from "../../mesh-modifiers/studio-mesh-modifier-types";
import { ok, fail, v } from "./modifier-stack-limits";
import {
  checkedProduct,
  checkedSum,
  reserveEvaluationBudget,
  inspectEvaluationMesh,
  reserveGeneratedMesh,
  type StudioMeshEvaluationBudget,
  type StudioMeshEvaluationMetrics,
} from "./modifier-stack-evaluation-budget";

/** Dissolve only truly coplanar, uncreased triangulation seams before angle-limited beveling. */
function mergeCoplanarFacesForBevel(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  const parents = new Int32Array(mesh.faces.length);
  for (let index = 0; index < parents.length; index += 1) parents[index] = index;
  const find = (value: number): number => {
    let root = value;
    while (parents[root] !== root) root = parents[root]!;
    let cursor = value;
    while (parents[cursor] !== cursor) {
      const next = parents[cursor]!;
      parents[cursor] = root;
      cursor = next;
    }
    return root;
  };
  const unite = (left: number, right: number): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parents[rightRoot] = leftRoot;
  };
  const normals = new Map<number, StudioMeshVec3>();
  const normalFor = (faceId: number): StudioMeshVec3 => {
    const found = normals.get(faceId);
    if (found) return found;
    const normal = faceNormalStudioEditableMesh(mesh, faceId);
    normals.set(faceId, normal);
    return normal;
  };
  let mergeCount = 0;
  for (const edge of mesh.halfEdges) {
    if (edge.twin < 0 || edge.id > edge.twin || edge.crease > 0
      || mesh.halfEdges[edge.twin]!.crease > 0) continue;
    const twin = mesh.halfEdges[edge.twin]!;
    const left = normalFor(edge.face);
    const right = normalFor(twin.face);
    const dot = left.x * right.x + left.y * right.y + left.z * right.z;
    // Float32-derived offset shells can differ by a few ulps across a triangulation seam.
    if (dot >= 1 - 1e-5) {
      unite(edge.face, twin.face);
      mergeCount += 1;
    }
  }
  if (mergeCount === 0) return ok(mesh);

  const facesByRoot = new Map<number, number[]>();
  for (let faceId = 0; faceId < mesh.faces.length; faceId += 1) {
    const root = find(faceId);
    const faces = facesByRoot.get(root) ?? [];
    faces.push(faceId);
    facesByRoot.set(root, faces);
  }
  const polygons: number[][] = [];
  for (const faceIds of facesByRoot.values()) {
    const faceSet = new Set(faceIds);
    const boundary = mesh.halfEdges.filter((edge) => (
      faceSet.has(edge.face)
      && (edge.twin < 0 || !faceSet.has(mesh.halfEdges[edge.twin]!.face))
    ));
    const edgeByOrigin = new Map<number, number>();
    for (const edge of boundary) {
      const origin = mesh.halfEdges[edge.prev]!.vertex;
      if (edgeByOrigin.has(origin)) {
        return fail("invalid-stack", "coplanar bevel region has a branch or hole");
      }
      edgeByOrigin.set(origin, edge.id);
    }
    const first = boundary[0];
    if (!first) return fail("invalid-stack", "coplanar bevel region has no boundary");
    const loop: number[] = [];
    const used = new Set<number>();
    let cursor = first.id;
    while (!used.has(cursor)) {
      used.add(cursor);
      const edge = mesh.halfEdges[cursor]!;
      loop.push(mesh.halfEdges[edge.prev]!.vertex);
      const next = edgeByOrigin.get(edge.vertex);
      if (next === undefined) {
        return fail("invalid-stack", "coplanar bevel region boundary does not close");
      }
      cursor = next;
    }
    if (cursor !== first.id || used.size !== boundary.length || loop.length < 3) {
      return fail("invalid-stack", "coplanar bevel region has multiple boundary loops");
    }
    polygons.push(loop);
  }
  const construction = reserveGeneratedMesh(
    budget,
    metrics.vertexCount,
    metrics.indexCount,
    checkedSum(
      checkedProduct(metrics.vertexCount, 64) ?? Number.NaN,
      checkedProduct(metrics.indexCount, 32) ?? Number.NaN,
    ) ?? Number.NaN,
    checkedSum(mesh.halfEdges.length, mesh.faces.length * 2) ?? Number.NaN,
    "bevel coplanar seam dissolve",
  );
  if (!construction.ok) return construction;
  try {
    const merged = createStudioEditableMeshFromPolygons(
      mesh.vertices.map(({ position }) => ({ ...position })),
      polygons,
    );
    if (mesh.halfEdges.every(({ twin }) => twin >= 0)
      && merged.halfEdges.some(({ twin }) => twin < 0)) {
      return fail("invalid-stack", "coplanar seam dissolve opened a closed shell");
    }
    return ok(merged);
  } catch (error) {
    return fail(
      "invalid-stack",
      error instanceof Error ? error.message : "coplanar seam dissolve failed",
    );
  }
}

/**
 * Build a complete segments=1 bevel in one immutable reconstruction.
 * Face strips, edge chamfers, and fully cut vertex caps are emitted together; there is no
 * sequential "some edges succeeded" state to leak when topology validation fails.
 */
function bevelSelectedEdgesSingleSegment(
  mesh: StudioEditableMesh,
  edgeIds: readonly number[],
  amount: number,
): StudioMeshModifierResult<StudioEditableMesh> {
  const selectedKeys = new Set<string>();
  const keyForVertices = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const edgeId of edgeIds) {
    const edge = mesh.halfEdges[edgeId];
    if (!edge) return fail("invalid-stack", `bevel edge ${edgeId} disappeared before rebuild`);
    const origin = mesh.halfEdges[edge.prev]!.vertex;
    selectedKeys.add(keyForVertices(origin, edge.vertex));
  }
  const incidentEdgesByVertex = new Map<number, Set<string>>();
  for (const edge of mesh.halfEdges) {
    if (edge.twin >= 0 && edge.id > edge.twin) continue;
    const origin = mesh.halfEdges[edge.prev]!.vertex;
    const edgeKey = keyForVertices(origin, edge.vertex);
    for (const vertexId of [origin, edge.vertex]) {
      const incident = incidentEdgesByVertex.get(vertexId) ?? new Set<string>();
      incident.add(edgeKey);
      incidentEdgesByVertex.set(vertexId, incident);
    }
  }
  for (const [vertexId, incident] of incidentEdgesByVertex) {
    let selectedCount = 0;
    for (const edgeKey of incident) {
      if (selectedKeys.has(edgeKey)) selectedCount += 1;
    }
    if (selectedCount > 0 && selectedCount !== incident.size) {
      return fail(
        "invalid-parameter",
        `bevel vertex ${vertexId} has a partial edge selection (${selectedCount}/${incident.size}); vertex-complete selection is required`,
      );
    }
  }

  const positions: StudioMeshVec3[] = mesh.vertices.map(({ position }) => ({ ...position }));
  const polygons: number[][] = [];
  const cornerPoints = new Map<string, number>();
  const pointsByOriginalVertex = new Map<number, number[]>();
  const capNextByOriginalVertex = new Map<number, Map<number, number>>();
  const originalVerticesStillUsed = new Set<number>();
  const t = Math.min(0.49, Math.max(0.01, amount));

  const faceEdgeLoop = (start: number): number[] => {
    const loop: number[] = [];
    let cursor = start;
    do {
      loop.push(cursor);
      cursor = mesh.halfEdges[cursor]!.next;
    } while (cursor !== start);
    return loop;
  };
  const pointForFullySelectedCorner = (
    faceId: number,
    vertexId: number,
    previousVertexId: number,
    nextVertexId: number,
  ): number => {
    const key = `${faceId}|${vertexId}|fully-selected`;
    const existing = cornerPoints.get(key);
    if (existing !== undefined) return existing;
    const source = mesh.vertices[vertexId]!.position;
    const previous = mesh.vertices[previousVertexId]!.position;
    const next = mesh.vertices[nextVertexId]!.position;
    const point = v(
      source.x + (previous.x - source.x) * t + (next.x - source.x) * t,
      source.y + (previous.y - source.y) * t + (next.y - source.y) * t,
      source.z + (previous.z - source.z) * t + (next.z - source.z) * t,
    );
    const pointIndex = positions.length;
    positions.push(point);
    cornerPoints.set(key, pointIndex);
    cornerPoints.set(`${faceId}|${vertexId}|incoming`, pointIndex);
    cornerPoints.set(`${faceId}|${vertexId}|outgoing`, pointIndex);
    const vertexPoints = pointsByOriginalVertex.get(vertexId) ?? [];
    vertexPoints.push(pointIndex);
    pointsByOriginalVertex.set(vertexId, vertexPoints);
    return pointIndex;
  };

  for (const face of mesh.faces) {
    const edgeLoop = faceEdgeLoop(face.he);
    const polygon: number[] = [];
    for (let corner = 0; corner < edgeLoop.length; corner += 1) {
      const outgoing = mesh.halfEdges[edgeLoop[corner]!]!;
      const incoming = mesh.halfEdges[edgeLoop[
        (corner + edgeLoop.length - 1) % edgeLoop.length
      ]!]!;
      const vertexId = mesh.halfEdges[outgoing.prev]!.vertex;
      const previousVertexId = mesh.halfEdges[incoming.prev]!.vertex;
      const nextVertexId = outgoing.vertex;
      const incomingSelected = selectedKeys.has(keyForVertices(previousVertexId, vertexId));
      const outgoingSelected = selectedKeys.has(keyForVertices(vertexId, nextVertexId));
      if (incomingSelected !== outgoingSelected) {
        return fail("invalid-parameter", `bevel face ${face.id} has a partial corner selection`);
      }
      if (incomingSelected && outgoingSelected) {
        polygon.push(pointForFullySelectedCorner(
          face.id,
          vertexId,
          previousVertexId,
          nextVertexId,
        ));
      } else {
        polygon.push(vertexId);
        originalVerticesStillUsed.add(vertexId);
      }
    }
    const clean = polygon.filter((point, index) => point !== polygon[index - 1]);
    if (clean.length < 3) {
      return fail("invalid-stack", `bevel face ${face.id} collapsed during corner reconstruction`);
    }
    polygons.push(clean);
  }

  for (const edgeId of edgeIds) {
    const edge = mesh.halfEdges[edgeId]!;
    const origin = mesh.halfEdges[edge.prev]!.vertex;
    const destination = edge.vertex;
    const originOnLeft = cornerPoints.get(`${edge.face}|${origin}|outgoing`);
    const destinationOnLeft = cornerPoints.get(`${edge.face}|${destination}|incoming`);
    if (originOnLeft === undefined || destinationOnLeft === undefined) {
      return fail("invalid-stack", `bevel edge ${edgeId} is missing its left face strip`);
    }
    if (edge.twin < 0) {
      polygons.push([origin, destination, destinationOnLeft, originOnLeft]);
      originalVerticesStillUsed.add(origin);
      originalVerticesStillUsed.add(destination);
      continue;
    }
    const twin = mesh.halfEdges[edge.twin]!;
    const destinationOnRight = cornerPoints.get(`${twin.face}|${destination}|outgoing`);
    const originOnRight = cornerPoints.get(`${twin.face}|${origin}|incoming`);
    if (destinationOnRight === undefined || originOnRight === undefined) {
      return fail("invalid-stack", `bevel edge ${edgeId} is missing its right face strip`);
    }
    polygons.push([
      destinationOnLeft,
      originOnLeft,
      originOnRight,
      destinationOnRight,
    ]);
    const originCapNext = capNextByOriginalVertex.get(origin) ?? new Map<number, number>();
    originCapNext.set(originOnRight, originOnLeft);
    capNextByOriginalVertex.set(origin, originCapNext);
    const destinationCapNext = capNextByOriginalVertex.get(destination)
      ?? new Map<number, number>();
    destinationCapNext.set(destinationOnLeft, destinationOnRight);
    capNextByOriginalVertex.set(destination, destinationCapNext);
  }

  for (const [vertexId, rawPoints] of pointsByOriginalVertex) {
    if (originalVerticesStillUsed.has(vertexId)) continue;
    const pointIds = [...new Set(rawPoints)];
    if (pointIds.length < 3) {
      return fail("invalid-stack", `bevel vertex ${vertexId} has an incomplete cap`);
    }
    const capNext = capNextByOriginalVertex.get(vertexId);
    if (!capNext || capNext.size !== pointIds.length) {
      return fail("invalid-stack", `bevel vertex ${vertexId} cap adjacency is incomplete`);
    }
    const cap: number[] = [];
    const start = pointIds[0]!;
    let cursor = start;
    do {
      if (cap.includes(cursor)) {
        return fail("invalid-stack", `bevel vertex ${vertexId} cap cycle repeats early`);
      }
      cap.push(cursor);
      const next = capNext.get(cursor);
      if (next === undefined) {
        return fail("invalid-stack", `bevel vertex ${vertexId} cap cycle is open`);
      }
      cursor = next;
    } while (cursor !== start);
    if (cap.length !== pointIds.length) {
      return fail("invalid-stack", `bevel vertex ${vertexId} has multiple cap cycles`);
    }
    polygons.push(cap);
  }

  try {
    const usedVertexIds = [...new Set(polygons.flat())].toSorted((left, right) => left - right);
    const compactIndex = new Map(usedVertexIds.map((vertexId, index) => [vertexId, index] as const));
    const compactPositions = usedVertexIds.map((vertexId) => positions[vertexId]!);
    const compactPolygons = polygons.map((polygon) => polygon.map((vertexId) => (
      compactIndex.get(vertexId)!
    )));
    const beveled = createStudioEditableMeshFromPolygons(compactPositions, compactPolygons);
    const sourceClosed = mesh.halfEdges.every(({ twin }) => twin >= 0);
    const openEdges = beveled.halfEdges.filter(({ twin }) => twin < 0).length;
    if (sourceClosed && openEdges > 0) {
      return fail(
        "invalid-stack",
        `bevel reconstruction opened a previously closed shell (${openEdges} boundary half-edges)`,
      );
    }
    if (beveled.vertices.length <= mesh.vertices.length
      || beveled.faces.length <= mesh.faces.length) {
      return fail("invalid-stack", "bevel reconstruction did not increase topology");
    }
    return ok(beveled);
  } catch (error) {
    return fail(
      "invalid-stack",
      error instanceof Error ? error.message : "bevel reconstruction failed",
    );
  }
}

export function applyBevel(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshBevelModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  if (mod.amount === 0) return ok(mesh);
  if (mod.amount > 0.45) {
    return fail("invalid-parameter", `bevel ${mod.id}: amount must be within 0..0.45`);
  }
  if (mod.segments !== 1) {
    return fail(
      "invalid-parameter",
      `bevel ${mod.id}: exact multi-segment topology is unavailable; segments must be 1`,
    );
  }
  const selectionBytes = checkedSum(
    checkedProduct(mesh.faces.length, 64) ?? Number.NaN,
    checkedProduct(mesh.halfEdges.length, 16) ?? Number.NaN,
  );
  const selectionReserve = reserveEvaluationBudget(budget, {
    bytes: selectionBytes ?? Number.NaN,
    workUnits: checkedSum(mesh.faces.length * 2, mesh.halfEdges.length * 2) ?? Number.NaN,
  }, `bevel ${mod.id} edge selection`);
  if (!selectionReserve.ok) return selectionReserve;
  const merged = mergeCoplanarFacesForBevel(mesh, metrics, budget);
  if (!merged.ok) return merged;
  const workingMesh = merged.value;
  const workingMetricsResult = inspectEvaluationMesh(
    workingMesh,
    budget,
    `bevel ${mod.id} coplanar-normalized input`,
    false,
  );
  if (!workingMetricsResult.ok) return workingMetricsResult;
  const workingMetrics = workingMetricsResult.value;
  const faceNormals = new Map<number, StudioMeshVec3>();
  const normalFor = (faceId: number): StudioMeshVec3 => {
    const cached = faceNormals.get(faceId);
    if (cached) return cached;
    const normal = faceNormalStudioEditableMesh(workingMesh, faceId);
    faceNormals.set(faceId, normal);
    return normal;
  };
  const edgeIds: number[] = [];
  const effectiveFactors: number[] = [];
  for (const edge of workingMesh.halfEdges) {
    if (edge.twin >= 0 && edge.id > edge.twin) continue;
    let angle = Math.PI;
    if (edge.twin >= 0) {
      const left = normalFor(edge.face);
      const right = normalFor(workingMesh.halfEdges[edge.twin]!.face);
      const dot = Math.max(-1, Math.min(1,
        left.x * right.x + left.y * right.y + left.z * right.z,
      ));
      angle = Math.acos(dot);
    }
    if (angle + 1e-9 < mod.angleLimitRad) continue;
    edgeIds.push(edge.id);
    const twinCrease = edge.twin >= 0
      ? workingMesh.halfEdges[edge.twin]!.crease
      : edge.crease;
    const weight = Math.max(edge.crease, twinCrease);
    effectiveFactors.push((1 - mod.weightInfluence) + mod.weightInfluence * weight);
  }
  if (edgeIds.length === 0) return ok(mesh);
  const firstFactor = effectiveFactors[0]!;
  if (effectiveFactors.some((factor) => Math.abs(factor - firstFactor) > 1e-6)) {
    return fail(
      "invalid-parameter",
      `bevel ${mod.id}: mixed edge weights require a per-edge bevel kernel`,
    );
  }
  const effectiveAmount = mod.amount * firstFactor;
  if (effectiveAmount <= 1e-9) return ok(mesh);
  const bevelWork = checkedProduct(
    edgeIds.length,
    checkedSum(workingMesh.halfEdges.length, workingMesh.faces.length) ?? Number.NaN,
  );
  const worstVertices = checkedSum(workingMetrics.vertexCount, edgeIds.length * 4);
  const worstIndices = checkedSum(workingMesh.halfEdges.length * 6, edgeIds.length * 18);
  if (bevelWork === null || worstVertices === null || worstIndices === null) {
    return fail("budget-exceeded", `bevel ${mod.id}: topology/work arithmetic overflow`);
  }
  const reserved = reserveGeneratedMesh(
    budget,
    worstVertices,
    worstIndices,
    checkedSum(
      checkedProduct(worstVertices, 64) ?? Number.NaN,
      checkedProduct(worstIndices, 32) ?? Number.NaN,
    ) ?? Number.NaN,
    bevelWork,
    `bevel ${mod.id}`,
  );
  if (!reserved.ok) return reserved;
  const beveled = bevelSelectedEdgesSingleSegment(workingMesh, edgeIds, effectiveAmount);
  if (!beveled.ok) {
    return fail(
      beveled.code === "budget-exceeded" ? "budget-exceeded" : "invalid-stack",
      `bevel ${mod.id}: ${beveled.detail}`,
    );
  }
  const outputMetrics = inspectEvaluationMesh(
    beveled.value,
    budget,
    `bevel ${mod.id} result`,
    false,
  );
  if (!outputMetrics.ok) return outputMetrics;
  return ok(beveled.value);
}
