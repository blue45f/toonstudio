/**
 * 모디파이어 스택 평가 시 누적 정점·인덱스·바이트·작업량 예산 관리.
 */

import { studioEditableMeshToTriangleSoup, type StudioEditableMesh } from "../../studio-editable-half-edge-mesh";
import type { StudioMeshModifierResult } from "../../mesh-modifiers/studio-mesh-modifier-types";
import { STUDIO_MESH_MODIFIER_STACK_LIMITS, ok, fail, finiteInRange } from "./modifier-stack-limits";

export interface StudioMeshEvaluationBudget {
  allocatedVertices: number;
  allocatedIndexValues: number;
  allocatedBytes: number;
  workUnits: number;
}

export interface StudioMeshEvaluationMetrics {
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly triangleCount: number;
}

export interface StudioTriangleSoup {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export function createEvaluationBudget(): StudioMeshEvaluationBudget {
  return {
    allocatedVertices: 0,
    allocatedIndexValues: 0,
    allocatedBytes: 0,
    workUnits: 0,
  };
}

export function checkedProduct(left: number, right: number): number | null {
  const product = left * right;
  return Number.isSafeInteger(product) && product >= 0 ? product : null;
}

export function checkedSum(...values: readonly number[]): number | null {
  let sum = 0;
  for (const value of values) {
    sum += value;
    if (!Number.isSafeInteger(sum) || sum < 0) return null;
  }
  return sum;
}

export function reserveEvaluationBudget(
  budget: StudioMeshEvaluationBudget,
  request: {
    readonly vertices?: number;
    readonly indexValues?: number;
    readonly bytes?: number;
    readonly workUnits?: number;
  },
  context: string,
): StudioMeshModifierResult<undefined> {
  const vertices = request.vertices ?? 0;
  const indexValues = request.indexValues ?? 0;
  const bytes = request.bytes ?? 0;
  const workUnits = request.workUnits ?? 0;
  if (![vertices, indexValues, bytes, workUnits].every(
    (value) => Number.isSafeInteger(value) && value >= 0,
  )) return fail("budget-exceeded", `${context}: budget arithmetic overflow`);

  const nextVertices = checkedSum(budget.allocatedVertices, vertices);
  const nextIndices = checkedSum(budget.allocatedIndexValues, indexValues);
  const nextBytes = checkedSum(budget.allocatedBytes, bytes);
  const nextWork = checkedSum(budget.workUnits, workUnits);
  if (nextVertices === null || nextIndices === null || nextBytes === null || nextWork === null
    || nextVertices > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluationAllocatedVertices
    || nextIndices > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluationAllocatedIndexValues
    || nextBytes > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluationAllocatedBytes
    || nextWork > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluationWorkUnits) {
    return fail("budget-exceeded", `${context}: cumulative evaluation budget exceeded`);
  }
  budget.allocatedVertices = nextVertices;
  budget.allocatedIndexValues = nextIndices;
  budget.allocatedBytes = nextBytes;
  budget.workUnits = nextWork;
  return ok(undefined);
}

export function validateEvaluatedTopologyCounts(
  vertexCount: number,
  indexCount: number,
  context: string,
): StudioMeshModifierResult<undefined> {
  if (!Number.isSafeInteger(vertexCount) || vertexCount < 3
    || vertexCount > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedVertices
    || !Number.isSafeInteger(indexCount) || indexCount < 3 || indexCount % 3 !== 0
    || indexCount > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedIndexValues) {
    return fail("budget-exceeded", `${context}: evaluated topology budget exceeded`);
  }
  return ok(undefined);
}

/** Inspect canonical topology without asking the soup converter to allocate first. */
export function inspectEvaluationMesh(
  mesh: StudioEditableMesh,
  budget: StudioMeshEvaluationBudget,
  context: string,
  chargeBudget: boolean = true,
): StudioMeshModifierResult<StudioMeshEvaluationMetrics> {
  if (mesh.revision !== 1 || !Array.isArray(mesh.vertices)
    || !Array.isArray(mesh.halfEdges) || !Array.isArray(mesh.faces)) {
    return fail("invalid-stack", `${context}: editable mesh header is invalid`);
  }
  const vertexCount = mesh.vertices.length;
  const halfEdgeCount = mesh.halfEdges.length;
  if (vertexCount < 3
    || vertexCount > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedVertices
    || halfEdgeCount < 3
    || halfEdgeCount > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedHalfEdges
    || mesh.faces.length < 1
    || mesh.faces.length > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedIndexValues / 3) {
    return fail("budget-exceeded", `${context}: editable mesh topology budget exceeded`);
  }
  if (chargeBudget) {
    const inspection = reserveEvaluationBudget(budget, {
      bytes: halfEdgeCount,
      workUnits: checkedSum(vertexCount, halfEdgeCount * 2, mesh.faces.length) ?? Number.NaN,
    }, `${context} inspection`);
    if (!inspection.ok) return inspection;
  }
  const seenHalfEdges = new Uint8Array(halfEdgeCount);
  const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
  for (let index = 0; index < vertexCount; index += 1) {
    const vertex = mesh.vertices[index]!;
    if (vertex.id !== index
      || !finiteInRange(vertex.position.x, -coordinateLimit, coordinateLimit)
      || !finiteInRange(vertex.position.y, -coordinateLimit, coordinateLimit)
      || !finiteInRange(vertex.position.z, -coordinateLimit, coordinateLimit)) {
      return fail("invalid-stack", `${context}: vertex ${index} is invalid`);
    }
  }
  for (let index = 0; index < halfEdgeCount; index += 1) {
    const edge = mesh.halfEdges[index]!;
    if (edge.id !== index || !Number.isSafeInteger(edge.vertex)
      || edge.vertex < 0 || edge.vertex >= vertexCount
      || !Number.isSafeInteger(edge.next) || edge.next < 0 || edge.next >= halfEdgeCount
      || !Number.isSafeInteger(edge.prev) || edge.prev < 0 || edge.prev >= halfEdgeCount
      || !Number.isSafeInteger(edge.twin) || edge.twin < -1 || edge.twin >= halfEdgeCount
      || !Number.isSafeInteger(edge.face) || edge.face < 0 || edge.face >= mesh.faces.length) {
      return fail("invalid-stack", `${context}: half-edge ${index} is invalid`);
    }
  }

  let indexCount = 0;
  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex += 1) {
    const face = mesh.faces[faceIndex]!;
    if (face.id !== faceIndex || !Number.isSafeInteger(face.he)
      || face.he < 0 || face.he >= halfEdgeCount) {
      return fail("invalid-stack", `${context}: face ${faceIndex} is invalid`);
    }
    const start = face.he;
    let cursor = start;
    let loopLength = 0;
    do {
      const edge = mesh.halfEdges[cursor]!;
      if (edge.face !== faceIndex || seenHalfEdges[cursor] !== 0) {
        return fail("invalid-stack", `${context}: face ${faceIndex} loop overlaps or escapes`);
      }
      seenHalfEdges[cursor] = 1;
      cursor = edge.next;
      loopLength += 1;
      if (loopLength > halfEdgeCount) {
        return fail("invalid-stack", `${context}: face ${faceIndex} loop does not close`);
      }
    } while (cursor !== start);
    if (loopLength < 3) return fail("invalid-stack", `${context}: face ${faceIndex} is degenerate`);
    const faceIndices = checkedProduct(loopLength - 2, 3);
    if (faceIndices === null) return fail("budget-exceeded", `${context}: triangle count overflow`);
    const nextIndexCount = checkedSum(indexCount, faceIndices);
    if (nextIndexCount === null
      || nextIndexCount > STUDIO_MESH_MODIFIER_STACK_LIMITS.maxEvaluatedIndexValues) {
      return fail("budget-exceeded", `${context}: triangle index budget exceeded`);
    }
    indexCount = nextIndexCount;
  }
  if (seenHalfEdges.some((value) => value === 0)) {
    return fail("invalid-stack", `${context}: unowned half-edge found`);
  }
  return ok({ vertexCount, indexCount, triangleCount: indexCount / 3 });
}

export function estimateSoupConversionBytes(metrics: StudioMeshEvaluationMetrics): number | null {
  // Float32/Uint32 outputs plus the converter's vertex map and temporary JS triangle list.
  return checkedSum(
    checkedProduct(metrics.vertexCount, 64) ?? Number.NaN,
    checkedProduct(metrics.indexCount, 16) ?? Number.NaN,
  );
}

export function estimateMeshConstructionBytes(vertexCount: number, indexCount: number): number | null {
  // Conservative object/Map/string/face-loop allowance for half-edge reconstruction.
  return checkedSum(
    checkedProduct(vertexCount, 128) ?? Number.NaN,
    checkedProduct(indexCount, 128) ?? Number.NaN,
  );
}

export function materializeTriangleSoup(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  budget: StudioMeshEvaluationBudget,
  context: string,
): StudioMeshModifierResult<StudioTriangleSoup> {
  const bytes = estimateSoupConversionBytes(metrics);
  const reserved = reserveEvaluationBudget(budget, {
    vertices: metrics.vertexCount,
    indexValues: metrics.indexCount,
    bytes: bytes ?? Number.NaN,
    workUnits: checkedSum(metrics.vertexCount, metrics.indexCount) ?? Number.NaN,
  }, `${context} triangle soup`);
  if (!reserved.ok) return reserved;
  const soup = studioEditableMeshToTriangleSoup(mesh);
  if (soup.positions.length !== metrics.vertexCount * 3
    || soup.indices.length !== metrics.indexCount) {
    return fail("invalid-stack", `${context}: triangle soup disagrees with topology preflight`);
  }
  return ok(soup);
}

export function reserveGeneratedMesh(
  budget: StudioMeshEvaluationBudget,
  vertexCount: number,
  indexCount: number,
  extraBytes: number,
  extraWork: number,
  context: string,
): StudioMeshModifierResult<undefined> {
  const topology = validateEvaluatedTopologyCounts(vertexCount, indexCount, context);
  if (!topology.ok) return topology;
  const constructionBytes = estimateMeshConstructionBytes(vertexCount, indexCount);
  return reserveEvaluationBudget(budget, {
    vertices: vertexCount,
    indexValues: indexCount,
    bytes: checkedSum(constructionBytes ?? Number.NaN, extraBytes) ?? Number.NaN,
    workUnits: checkedSum(vertexCount, indexCount, extraWork) ?? Number.NaN,
  }, `${context} output`);
}
