/**
 * Mirror, Array, Solidify 모디파이어 평가 연산.
 */

import type { StudioEditableMesh } from "../../studio-editable-half-edge-mesh";
import {
  clipStudioModifierTriangle,
  solidifyStudioModifierUvs,
  studioModifierSoupToMesh as soupToMesh,
  type StudioModifierUv,
} from "../../mesh-uv/studio-mesh-modifier-uv";
import { arrayStudioModifierPolygons, mirrorStudioModifierPolygons } from "../../mesh-surface/studio-mesh-modifier-polygons";
import {
  clipStudioModifierTriangleSurface,
  reverseStudioModifierSurface,
  solidifyStudioModifierSurfaces,
  studioModifierSurfaceFan,
  type StudioModifierTriangleSurface,
} from "../../mesh-surface/studio-mesh-modifier-surface";
import { deriveStudioModifierSurfaceInput } from "../../mesh-surface/studio-mesh-modifier-surface-input";
import { studioBlenderArrayStep, studioBlenderSolidifyDistances } from "../../mesh-modifiers/studio-blender-modifier-placement";
import type {
  StudioMeshMirrorModifier,
  StudioMeshArrayModifier,
  StudioMeshSolidifyModifier,
  StudioMeshModifierResult,
} from "../../mesh-modifiers/studio-mesh-modifier-types";
import { STUDIO_MESH_MODIFIER_STACK_LIMITS, ok, fail, finiteInRange } from "./modifier-stack-limits";
import {
  checkedProduct,
  checkedSum,
  reserveEvaluationBudget,
  validateEvaluatedTopologyCounts,
  materializeTriangleSoup,
  reserveGeneratedMesh,
  type StudioMeshEvaluationBudget,
  type StudioMeshEvaluationMetrics,
} from "./modifier-stack-evaluation-budget";

type MutablePoint3 = [number, number, number];

function pointAxis(point: MutablePoint3, axis: number): number {
  return point[axis] ?? 0;
}

export function applyMirror(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshMirrorModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  if (mod.clip && !mod.merge) {
    return fail("invalid-parameter", "mirror clip requires merge so the center seam is authoritative");
  }
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, `mirror ${mod.id}`);
  if (!soupResult.ok) return soupResult;
  const input = mod.bisect ? deriveStudioModifierSurfaceInput(mesh) : undefined;
  const soup = input ?? soupResult.value;
  const sourceUvs = input?.uvs;
  const axis = mod.axis === "x" ? 0 : mod.axis === "y" ? 1 : 2;
  const worstBaseVertices = mod.bisect
    ? checkedProduct(metrics.triangleCount, 4)
    : metrics.vertexCount;
  const worstBaseIndices = mod.bisect
    ? checkedProduct(metrics.indexCount, 2)
    : metrics.indexCount;
  const worstVertices = worstBaseVertices === null ? null : checkedProduct(worstBaseVertices, 2);
  const worstIndices = worstBaseIndices === null ? null : checkedProduct(worstBaseIndices, 2);
  if (worstBaseVertices === null || worstBaseIndices === null
    || worstVertices === null || worstIndices === null) {
    return fail("budget-exceeded", `mirror ${mod.id}: topology arithmetic overflow`);
  }
  const stagingBytes = checkedSum(
    checkedProduct(worstVertices, 40) ?? Number.NaN,
    checkedProduct(worstIndices, 12) ?? Number.NaN,
  );
  const reserved = reserveGeneratedMesh(
    budget,
    worstVertices,
    worstIndices,
    stagingBytes ?? Number.NaN,
    checkedSum(worstVertices, worstIndices) ?? Number.NaN,
    `mirror ${mod.id}`,
  );
  if (!reserved.ok) return reserved;

  const basePositions: number[] = [];
  const baseIndices: number[] = [];
  const baseUvs: StudioModifierUv[] | undefined = sourceUvs ? [] : undefined;
  const baseSurfaces: StudioModifierTriangleSurface[] = [];
  const seamThreshold = mod.merge ? mod.mergeThreshold : -1;
  if (!mod.bisect) {
    for (let index = 0; index < soup.positions.length; index += 3) {
      const point: MutablePoint3 = [
        soup.positions[index]!,
        soup.positions[index + 1]!,
        soup.positions[index + 2]!,
      ];
      if (Math.abs(pointAxis(point, axis)) <= seamThreshold) point[axis] = 0;
      basePositions.push(point[0], point[1], point[2]);
    }
    for (let index = 0; index < soup.indices.length; index += 1) {
      baseIndices.push(soup.indices[index]!);
      if (baseUvs && sourceUvs) baseUvs.push(sourceUvs[index]!);
    }
  } else {
    // This DTO has no bisect-direction flag, so its documented side is the positive axis half-space.
    const vertexByCoordinate = new Map<string, number>();
    const addVertex = (point: MutablePoint3): number => {
      if (Math.abs(pointAxis(point, axis)) <= Math.max(seamThreshold, 1e-12)) point[axis] = 0;
      const key = `${point[0].toPrecision(15)}|${point[1].toPrecision(15)}|${point[2].toPrecision(15)}`;
      const existing = vertexByCoordinate.get(key);
      if (existing !== undefined) return existing;
      const next = basePositions.length / 3;
      basePositions.push(point[0], point[1], point[2]);
      vertexByCoordinate.set(key, next);
      return next;
    };
    for (let index = 0; index < soup.indices.length; index += 3) {
      const triangle = [0, 1, 2].map((corner): MutablePoint3 => {
        const vertexIndex = soup.indices[index + corner]! * 3;
        return [
          soup.positions[vertexIndex]!,
          soup.positions[vertexIndex + 1]!,
          soup.positions[vertexIndex + 2]!,
        ];
      });
      const clippedResult = clipStudioModifierTriangle(triangle, axis, sourceUvs?.slice(index, index + 3));
      const sourceSurface = input?.surfaces[index / 3]; if (!sourceSurface) throw new Error("대칭 절단의 원본 면 속성이 없어요.");
      const clippedSurface = clipStudioModifierTriangleSurface(triangle, axis, sourceSurface);
      const clipped = clippedResult.points;
      if (clipped.length < 3) continue;
      const polygon = clipped.map(addVertex);
      for (let corner = 1; corner + 1 < polygon.length; corner += 1) {
        const a = polygon[0]!;
        const b = polygon[corner]!;
        const c = polygon[corner + 1]!;
        if (a !== b && b !== c && c !== a) {
          baseIndices.push(a, b, c);
          baseSurfaces.push(studioModifierSurfaceFan(sourceSurface, clippedSurface, [0, corner, corner + 1]));
          if (baseUvs && clippedResult.uvs) baseUvs.push(clippedResult.uvs[0]!, clippedResult.uvs[corner]!, clippedResult.uvs[corner + 1]!);
        }
      }
    }
  }
  if (baseIndices.length < 3) {
    return fail("invalid-parameter", `mirror ${mod.id}: bisect/merge collapsed the source mesh`);
  }

  const baseVertexCount = basePositions.length / 3;
  const positions = [...basePositions];
  const mirroredVertex = new Uint32Array(baseVertexCount);
  for (let vertexIndex = 0; vertexIndex < baseVertexCount; vertexIndex += 1) {
    const sourceOffset = vertexIndex * 3;
    const coordinate = basePositions[sourceOffset + axis]!;
    if (mod.merge && Math.abs(coordinate) <= mod.mergeThreshold) {
      mirroredVertex[vertexIndex] = vertexIndex;
      continue;
    }
    const reflected: MutablePoint3 = [
      basePositions[sourceOffset]!,
      basePositions[sourceOffset + 1]!,
      basePositions[sourceOffset + 2]!,
    ];
    reflected[axis] = -reflected[axis]!;
    mirroredVertex[vertexIndex] = positions.length / 3;
    positions.push(reflected[0], reflected[1], reflected[2]);
  }
  const indices = [...baseIndices];
  const outputUvs = baseUvs ? [...baseUvs] : undefined;
  const outputSurfaces = [...baseSurfaces];
  for (let index = 0; index < baseIndices.length; index += 3) {
    const a = mirroredVertex[baseIndices[index]!]!;
    const b = mirroredVertex[baseIndices[index + 1]!]!;
    const c = mirroredVertex[baseIndices[index + 2]!]!;
    if (a !== b && b !== c && c !== a
      && !(a === baseIndices[index] && b === baseIndices[index + 1]
        && c === baseIndices[index + 2])) {
      indices.push(a, c, b);
      if (mod.bisect) { const source = baseSurfaces[index / 3]; if (!source) throw new Error("대칭 결과의 원본 면 속성이 없어요."); outputSurfaces.push(reverseStudioModifierSurface(source)); }
      if (outputUvs && baseUvs) outputUvs.push(baseUvs[index]!, baseUvs[index + 2]!, baseUvs[index + 1]!);
    }
  }
  const exactTopology = validateEvaluatedTopologyCounts(
    positions.length / 3,
    indices.length,
    `mirror ${mod.id}`,
  );
  if (!exactTopology.ok) return exactTopology;
  return ok(mod.bisect ? soupToMesh(new Float32Array(positions), new Uint32Array(indices), outputUvs, outputSurfaces)
    : mirrorStudioModifierPolygons(mesh, new Float32Array(positions), mirroredVertex));
}

export function applyArray(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshArrayModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  if (!mod.realizeInstances) {
    return fail(
      "invalid-parameter",
      `array ${mod.id}: unrealized instances cannot be represented by the editable-mesh result contract`,
    );
  }
  const outputVertices = checkedProduct(metrics.vertexCount, mod.count);
  const outputIndices = checkedProduct(metrics.indexCount, mod.count);
  if (outputVertices === null || outputIndices === null) {
    return fail("budget-exceeded", `array ${mod.id}: topology arithmetic overflow`);
  }
  const stagingBytes = checkedSum(
    checkedProduct(outputVertices, 12) ?? Number.NaN,
    checkedProduct(outputIndices, 4) ?? Number.NaN,
  );
  const reserved = reserveGeneratedMesh(
    budget,
    outputVertices,
    outputIndices,
    stagingBytes ?? Number.NaN,
    checkedSum(outputVertices, outputIndices) ?? Number.NaN,
    `array ${mod.id}`,
  );
  if (!reserved.ok) return reserved;
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, `array ${mod.id}`);
  if (!soupResult.ok) return soupResult;
  const soup = soupResult.value;
  const positions = new Float32Array(outputVertices * 3);
  const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
  const totalAngle = mod.radialAngleRad ?? Math.PI * 2;
  const step = studioBlenderArrayStep(mesh, mod);
  for (let instance = 0; instance < mod.count; instance += 1) {
    const angle = mod.mode === "radial" ? totalAngle * (instance / mod.count) : 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const offsetX = mod.mode === "radial"
      ? step.x * cos - step.z * sin
      : step.x * instance;
    const offsetY = step.y * instance;
    const offsetZ = mod.mode === "radial"
      ? step.x * sin + step.z * cos
      : step.z * instance;
    const vertexBase = instance * metrics.vertexCount;
    for (let vertexIndex = 0; vertexIndex < metrics.vertexCount; vertexIndex += 1) {
      const sourceOffset = vertexIndex * 3;
      const x = soup.positions[sourceOffset]!;
      const y = soup.positions[sourceOffset + 1]!;
      const z = soup.positions[sourceOffset + 2]!;
      const outputX = (mod.mode === "radial" ? x * cos - z * sin : x) + offsetX;
      const outputY = y + offsetY;
      const outputZ = (mod.mode === "radial" ? x * sin + z * cos : z) + offsetZ;
      if (!finiteInRange(outputX, -coordinateLimit, coordinateLimit)
        || !finiteInRange(outputY, -coordinateLimit, coordinateLimit)
        || !finiteInRange(outputZ, -coordinateLimit, coordinateLimit)) {
        return fail("invalid-parameter", `array ${mod.id}: transformed coordinate is out of range`);
      }
      const outputOffset = (vertexBase + vertexIndex) * 3;
      positions[outputOffset] = outputX;
      positions[outputOffset + 1] = outputY;
      positions[outputOffset + 2] = outputZ;
    }
  }
  return ok(arrayStudioModifierPolygons(mesh, positions, mod.count));
}

interface SolidifyEdgeUse {
  readonly a: number;
  readonly b: number;
  count: number;
}

function triangleCornerAngle(
  positions: Float32Array,
  center: number,
  left: number,
  right: number,
): number {
  const cx = positions[center * 3]!;
  const cy = positions[center * 3 + 1]!;
  const cz = positions[center * 3 + 2]!;
  const lx = positions[left * 3]! - cx;
  const ly = positions[left * 3 + 1]! - cy;
  const lz = positions[left * 3 + 2]! - cz;
  const rx = positions[right * 3]! - cx;
  const ry = positions[right * 3 + 1]! - cy;
  const rz = positions[right * 3 + 2]! - cz;
  const denominator = Math.hypot(lx, ly, lz) * Math.hypot(rx, ry, rz);
  if (denominator <= 1e-12) return 0;
  const cosine = Math.max(-1, Math.min(1, (lx * rx + ly * ry + lz * rz) / denominator));
  return Math.acos(cosine);
}

export function applySolidify(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshSolidifyModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  if (mod.thickness === 0) return ok(mesh);
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, `solidify ${mod.id}`);
  if (!soupResult.ok) return soupResult;
  const input = deriveStudioModifierSurfaceInput(mesh);
  const soup = input;
  const normalBytes = checkedSum(
    checkedProduct(metrics.vertexCount, Float64Array.BYTES_PER_ELEMENT * 5) ?? Number.NaN,
    checkedProduct(metrics.indexCount, 80) ?? Number.NaN,
  );
  const analysis = reserveEvaluationBudget(budget, {
    bytes: normalBytes ?? Number.NaN,
    workUnits: checkedSum(metrics.indexCount * 3, metrics.vertexCount * 2) ?? Number.NaN,
  }, `solidify ${mod.id} boundary/normal analysis`);
  if (!analysis.ok) return analysis;

  const normals = new Float64Array(metrics.vertexCount * 3);
  const projectionSums = new Float64Array(metrics.vertexCount);
  const projectionWeights = new Float64Array(metrics.vertexCount);
  const edgeUses = new Map<string, SolidifyEdgeUse>();
  const addEdge = (a: number, b: number): StudioMeshModifierResult<undefined> => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const found = edgeUses.get(key);
    if (!found) {
      edgeUses.set(key, { a, b, count: 1 });
      return ok(undefined);
    }
    found.count += 1;
    if (found.count > 2) {
      return fail("invalid-stack", `solidify ${mod.id}: non-manifold edge ${key}`);
    }
    return ok(undefined);
  };
  for (let index = 0; index < soup.indices.length; index += 3) {
    const ia = soup.indices[index]!;
    const ib = soup.indices[index + 1]!;
    const ic = soup.indices[index + 2]!;
    const ax = soup.positions[ia * 3]!;
    const ay = soup.positions[ia * 3 + 1]!;
    const az = soup.positions[ia * 3 + 2]!;
    const bx = soup.positions[ib * 3]! - ax;
    const by = soup.positions[ib * 3 + 1]! - ay;
    const bz = soup.positions[ib * 3 + 2]! - az;
    const cx = soup.positions[ic * 3]! - ax;
    const cy = soup.positions[ic * 3 + 1]! - ay;
    const cz = soup.positions[ic * 3 + 2]! - az;
    let nx = by * cz - bz * cy;
    let ny = bz * cx - bx * cz;
    let nz = bx * cy - by * cx;
    const faceNormalLength = Math.hypot(nx, ny, nz);
    if (faceNormalLength <= 1e-12) {
      return fail("invalid-stack", `solidify ${mod.id}: zero-area triangle`);
    }
    nx /= faceNormalLength;
    ny /= faceNormalLength;
    nz /= faceNormalLength;
    for (const [vertexIndex, left, right] of [
      [ia, ib, ic],
      [ib, ic, ia],
      [ic, ia, ib],
    ] as const) {
      const weight = triangleCornerAngle(soup.positions, vertexIndex, left, right);
      normals[vertexIndex * 3]! += nx * weight;
      normals[vertexIndex * 3 + 1]! += ny * weight;
      normals[vertexIndex * 3 + 2]! += nz * weight;
    }
    for (const [a, b] of [[ia, ib], [ib, ic], [ic, ia]] as const) {
      const edge = addEdge(a, b);
      if (!edge.ok) return edge;
    }
  }
  for (let vertexIndex = 0; vertexIndex < metrics.vertexCount; vertexIndex += 1) {
    const length = Math.hypot(
      normals[vertexIndex * 3]!,
      normals[vertexIndex * 3 + 1]!,
      normals[vertexIndex * 3 + 2]!,
    );
    if (length <= 1e-12) {
      return fail("invalid-stack", `solidify ${mod.id}: vertex ${vertexIndex} has no stable normal`);
    }
    normals[vertexIndex * 3]! /= length;
    normals[vertexIndex * 3 + 1]! /= length;
    normals[vertexIndex * 3 + 2]! /= length;
  }
  if (mod.evenThickness) {
    for (let index = 0; index < soup.indices.length; index += 3) {
      const ia = soup.indices[index]!;
      const ib = soup.indices[index + 1]!;
      const ic = soup.indices[index + 2]!;
      const ax = soup.positions[ia * 3]!;
      const ay = soup.positions[ia * 3 + 1]!;
      const az = soup.positions[ia * 3 + 2]!;
      const abx = soup.positions[ib * 3]! - ax;
      const aby = soup.positions[ib * 3 + 1]! - ay;
      const abz = soup.positions[ib * 3 + 2]! - az;
      const acx = soup.positions[ic * 3]! - ax;
      const acy = soup.positions[ic * 3 + 1]! - ay;
      const acz = soup.positions[ic * 3 + 2]! - az;
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const length = Math.hypot(nx, ny, nz);
      nx /= length;
      ny /= length;
      nz /= length;
      for (const [vertexIndex, left, right] of [
        [ia, ib, ic],
        [ib, ic, ia],
        [ic, ia, ib],
      ] as const) {
        const weight = triangleCornerAngle(soup.positions, vertexIndex, left, right);
        projectionSums[vertexIndex]! += Math.abs(
          normals[vertexIndex * 3]! * nx
          + normals[vertexIndex * 3 + 1]! * ny
          + normals[vertexIndex * 3 + 2]! * nz,
        ) * weight;
        projectionWeights[vertexIndex]! += weight;
      }
    }
  }
  const boundaryEdges = mod.rim
    ? [...edgeUses.values()].filter(({ count }) => count === 1)
    : [];
  const outputVertices = checkedProduct(metrics.vertexCount, 2);
  const rimIndices = checkedProduct(boundaryEdges.length, 6);
  const shellIndices = checkedProduct(soup.indices.length, 2);
  const outputIndices = rimIndices === null || shellIndices === null
    ? null
    : checkedSum(shellIndices, rimIndices);
  if (outputVertices === null || outputIndices === null) {
    return fail("budget-exceeded", `solidify ${mod.id}: topology arithmetic overflow`);
  }
  const stagingBytes = checkedSum(
    checkedProduct(outputVertices, 12) ?? Number.NaN,
    checkedProduct(outputIndices, 4) ?? Number.NaN,
  );
  const reserved = reserveGeneratedMesh(
    budget,
    outputVertices,
    outputIndices,
    stagingBytes ?? Number.NaN,
    checkedSum(outputVertices, outputIndices) ?? Number.NaN,
    `solidify ${mod.id}`,
  );
  if (!reserved.ok) return reserved;

  const positions = new Float32Array(outputVertices * 3);
  const indices = new Uint32Array(outputIndices);
  const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
  for (let vertexIndex = 0; vertexIndex < metrics.vertexCount; vertexIndex += 1) {
    const sourceOffset = vertexIndex * 3;
    positions[sourceOffset] = soup.positions[sourceOffset]!;
    positions[sourceOffset + 1] = soup.positions[sourceOffset + 1]!;
    positions[sourceOffset + 2] = soup.positions[sourceOffset + 2]!;
    const projection = mod.evenThickness
      ? projectionSums[vertexIndex]! / projectionWeights[vertexIndex]!
      : 1;
    if (!Number.isFinite(projection) || projection <= 1e-6) {
      return fail("invalid-stack", `solidify ${mod.id}: even-thickness projection is unstable`);
    }
    const distance = mod.thickness / projection;
    const [frontDistance, backDistance] = mod.offset === undefined
      ? [0, distance] : studioBlenderSolidifyDistances(distance, mod.offset);
    for (let axis = 0; axis < 3; axis += 1) {
      const front = soup.positions[sourceOffset + axis]! + normals[sourceOffset + axis]! * frontDistance;
      if (!finiteInRange(front, -coordinateLimit, coordinateLimit)) return fail("invalid-parameter", `solidify ${mod.id}: offset coordinate is out of range`);
      positions[sourceOffset + axis] = front;
    }
    const outputOffset = (metrics.vertexCount + vertexIndex) * 3;
    const outputX = soup.positions[sourceOffset]! + normals[sourceOffset]! * backDistance;
    const outputY = soup.positions[sourceOffset + 1]! + normals[sourceOffset + 1]! * backDistance;
    const outputZ = soup.positions[sourceOffset + 2]! + normals[sourceOffset + 2]! * backDistance;
    if (!finiteInRange(outputX, -coordinateLimit, coordinateLimit)
      || !finiteInRange(outputY, -coordinateLimit, coordinateLimit)
      || !finiteInRange(outputZ, -coordinateLimit, coordinateLimit)) {
      return fail("invalid-parameter", `solidify ${mod.id}: offset coordinate is out of range`);
    }
    positions[outputOffset] = outputX;
    positions[outputOffset + 1] = outputY;
    positions[outputOffset + 2] = outputZ;
  }
  let outputIndex = 0;
  for (let index = 0; index < soup.indices.length; index += 3) {
    const a = soup.indices[index]!;
    const b = soup.indices[index + 1]!;
    const c = soup.indices[index + 2]!;
    indices.set([a, b, c], outputIndex);
    outputIndex += 3;
    indices.set([
      a + metrics.vertexCount,
      c + metrics.vertexCount,
      b + metrics.vertexCount,
    ], outputIndex);
    outputIndex += 3;
  }
  for (const edge of boundaryEdges) {
    indices.set([
      edge.a,
      edge.a + metrics.vertexCount,
      edge.b + metrics.vertexCount,
      edge.a,
      edge.b + metrics.vertexCount,
      edge.b,
    ], outputIndex);
    outputIndex += 6;
  }
  return ok(soupToMesh(positions, indices, solidifyStudioModifierUvs(input.uvs, soup.indices, boundaryEdges), solidifyStudioModifierSurfaces(input.surfaces, soup.indices, boundaryEdges)));
}
