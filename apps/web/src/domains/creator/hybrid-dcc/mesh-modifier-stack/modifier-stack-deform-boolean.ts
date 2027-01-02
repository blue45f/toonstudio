/**
 * Subdivision, Weld, Decimate, SimpleDeform 및 AABB 불리언 백엔드·출력 검증.
 */

import { studioEditableMeshToTriangleSoup, type StudioEditableMesh } from "../../studio-editable-half-edge-mesh";
import { studioModifierSoupToMesh as soupToMesh } from "../../mesh-uv/studio-mesh-modifier-uv";
import { repositionStudioModifierMesh } from "../../mesh-surface/studio-mesh-modifier-polygons";
import { deriveStudioModifierSurfaceInput } from "../../mesh-surface/studio-mesh-modifier-surface-input";
import { countStudioModifierSubdivisionVertices, subdivideStudioModifierSurface } from "../../mesh-surface/studio-mesh-modifier-subdivision";
import { decimateStudioMesh } from "../../studio-mesh-ops-advanced";
import type {
  StudioMeshSubdivisionModifier,
  StudioMeshWeldModifier,
  StudioMeshDecimateModifier,
  StudioMeshSimpleDeformModifier,
  StudioMeshModifierResult,
  StudioSolidBooleanBackend,
} from "../../mesh-modifiers/studio-mesh-modifier-types";
import { STUDIO_MESH_MODIFIER_STACK_LIMITS, ok, fail, finiteInRange } from "./modifier-stack-limits";
import {
  checkedProduct,
  checkedSum,
  reserveEvaluationBudget,
  validateEvaluatedTopologyCounts,
  inspectEvaluationMesh,
  materializeTriangleSoup,
  reserveGeneratedMesh,
  type StudioMeshEvaluationBudget,
  type StudioMeshEvaluationMetrics,
  type StudioTriangleSoup,
} from "./modifier-stack-evaluation-budget";

/**
 * MOD-017: 삼각 midpoint 4분할과 선택적 이웃 평균을 같은 누적 예산으로 평가한다.
 */
export function applySubdivision(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshSubdivisionModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  let current = mesh;
  let currentMetrics = metrics;
  for (let level = 0; level < mod.levels; level += 1) {
    const context = `subdivision ${mod.id} level ${level + 1}`;
    const soupResult = materializeTriangleSoup(current, currentMetrics, budget, context);
    if (!soupResult.ok) return soupResult;
    const soup = deriveStudioModifierSurfaceInput(current);
    const analysis = reserveEvaluationBudget(budget, { bytes: soup.indices.length * 64, workUnits: soup.indices.length }, `${context} edge receipt`);
    if (!analysis.ok) return analysis;
    const worstVertices = countStudioModifierSubdivisionVertices(soup);
    const worstIndices = checkedProduct(soup.indices.length, 4);
    if (worstVertices === null || worstIndices === null) {
      return fail("budget-exceeded", `${context}: topology arithmetic overflow`);
    }
    const reserved = reserveGeneratedMesh(
      budget,
      worstVertices,
      worstIndices,
      checkedSum(
        checkedProduct(worstVertices, 96) ?? Number.NaN,
        checkedProduct(worstIndices, 24) ?? Number.NaN,
      ) ?? Number.NaN,
      checkedSum(worstVertices, worstIndices) ?? Number.NaN,
      context,
    );
    if (!reserved.ok) return reserved;
    const output = subdivideStudioModifierSurface(soup, mod.smooth);
    current = soupToMesh(output.positions, output.indices, output.uvs, output.surfaces);
    const inspected = inspectEvaluationMesh(current, budget, `${context} result`, false);
    if (!inspected.ok) return inspected;
    currentMetrics = inspected.value;
  }
  return ok(current);
}

/** MOD-019 subset: weld duplicated vertices by positional quantum and drop degenerate faces. */
export function applyWeld(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshWeldModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  const context = `weld ${mod.id}`;
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, context);
  if (!soupResult.ok) return soupResult;
  const soup = soupResult.value;
  const reserved = reserveGeneratedMesh(
    budget,
    soup.positions.length / 3,
    soup.indices.length,
    checkedSum(soup.positions.byteLength, soup.indices.byteLength) ?? Number.NaN,
    checkedSum(soup.positions.length, soup.indices.length) ?? Number.NaN,
    context,
  );
  if (!reserved.ok) return reserved;
  const q = 1 / mod.quantum;
  const keyOf = (i: number) =>
    `${Math.round(soup.positions[i * 3]! * q)}|${Math.round(soup.positions[i * 3 + 1]! * q)}|${Math.round(soup.positions[i * 3 + 2]! * q)}`;
  const remap = new Map<string, number>();
  const positions: number[] = [];
  const vertexIndexOf = (i: number) => {
    const key = keyOf(i);
    let target = remap.get(key);
    if (target === undefined) {
      target = positions.length / 3;
      remap.set(key, target);
      positions.push(soup.positions[i * 3]!, soup.positions[i * 3 + 1]!, soup.positions[i * 3 + 2]!);
    }
    return target;
  };
  const indices: number[] = [];
  for (let t = 0; t < soup.indices.length; t += 3) {
    const a = vertexIndexOf(soup.indices[t]!);
    const b = vertexIndexOf(soup.indices[t + 1]!);
    const c = vertexIndexOf(soup.indices[t + 2]!);
    if (a === b || b === c || a === c) continue;
    indices.push(a, b, c);
  }
  if (indices.length < 3) {
    return fail("invalid-parameter", `${context}: weld collapsed every face`);
  }
  return ok(soupToMesh(new Float32Array(positions), new Uint32Array(indices)));
}

/** MOD-018: deterministic shortest-edge-collapse decimation toward a triangle ratio. */
export function applyDecimate(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshDecimateModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  const context = `decimate ${mod.id}`;
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, context);
  if (!soupResult.ok) return soupResult;
  const soup = soupResult.value;
  const triangleCount = soup.indices.length / 3;
  const target = Math.max(4, Math.floor(triangleCount * mod.ratio));
  if (target >= triangleCount) return ok(mesh);
  // Edge-collapse keeps the shell closed; the op owns determinism and degenerate cleanup.
  const decimated = decimateStudioMesh(mesh, mod.ratio);
  if (!decimated.ok) {
    return fail(
      decimated.code === "budget-exceeded" ? "budget-exceeded" : "invalid-parameter",
      `${context}: ${decimated.detail}`,
    );
  }
  const reserved = reserveGeneratedMesh(
    budget,
    decimated.value.vertices.length,
    studioEditableMeshToTriangleSoup(decimated.value).indices.length,
    checkedProduct(decimated.value.vertices.length, 128) ?? Number.NaN,
    checkedSum(triangleCount, decimated.value.vertices.length) ?? Number.NaN,
    context,
  );
  if (!reserved.ok) return reserved;
  return ok(decimated.value);
}

/** MOD-020 subset: twist/taper/stretch along a world axis. */
export function applySimpleDeform(
  mesh: StudioEditableMesh,
  metrics: StudioMeshEvaluationMetrics,
  mod: StudioMeshSimpleDeformModifier,
  budget: StudioMeshEvaluationBudget,
): StudioMeshModifierResult<StudioEditableMesh> {
  const context = `simple-deform ${mod.id}`;
  const soupResult = materializeTriangleSoup(mesh, metrics, budget, context);
  if (!soupResult.ok) return soupResult;
  const soup = soupResult.value;
  const reserved = reserveGeneratedMesh(
    budget,
    soup.positions.length / 3,
    soup.indices.length,
    checkedSum(soup.positions.byteLength, soup.indices.byteLength) ?? Number.NaN,
    checkedSum(soup.positions.length, soup.indices.length) ?? Number.NaN,
    context,
  );
  if (!reserved.ok) return reserved;
  const axisIndex = mod.axis === "x" ? 0 : mod.axis === "y" ? 1 : 2;
  const uIndex = (axisIndex + 1) % 3;
  const vIndex = (axisIndex + 2) % 3;
  const positions = new Float32Array(soup.positions);
  let minAxis = Infinity;
  let maxAxis = -Infinity;
  for (let i = axisIndex; i < positions.length; i += 3) {
    minAxis = Math.min(minAxis, positions[i]!);
    maxAxis = Math.max(maxAxis, positions[i]!);
  }
  const span = Math.max(1e-6, maxAxis - minAxis);
  for (let i = 0; i < positions.length / 3; i += 1) {
    const t = (positions[i * 3 + axisIndex]! - minAxis) / span;
    if (mod.mode === "twist") {
      const angle = mod.angleRad * t;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const u = positions[i * 3 + uIndex]!;
      const w = positions[i * 3 + vIndex]!;
      positions[i * 3 + uIndex] = u * c - w * s;
      positions[i * 3 + vIndex] = u * s + w * c;
    } else if (mod.mode === "taper") {
      const scale = 1 + (mod.factor - 1) * t;
      positions[i * 3 + uIndex] = positions[i * 3 + uIndex]! * scale;
      positions[i * 3 + vIndex] = positions[i * 3 + vIndex]! * scale;
    } else {
      positions[i * 3 + axisIndex] = positions[i * 3 + axisIndex]! * mod.factor;
    }
  }
  return ok(repositionStudioModifierMesh(mesh, positions));
}

/**
 * Pure AABB solid boolean for watertight axis-aligned boxes (shipped fallback commit path).
 * Production may inject Manifold WASM via StudioSolidBooleanBackend.
 */
export function createStudioAabbSolidBooleanBackend(): StudioSolidBooleanBackend {
  return {
    async boolean(input) {
      const bounds = (positions: Float32Array) => {
        let minX = Infinity;
        let minY = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < positions.length; i += 3) {
          minX = Math.min(minX, positions[i]!);
          minY = Math.min(minY, positions[i + 1]!);
          minZ = Math.min(minZ, positions[i + 2]!);
          maxX = Math.max(maxX, positions[i]!);
          maxY = Math.max(maxY, positions[i + 1]!);
          maxZ = Math.max(maxZ, positions[i + 2]!);
        }
        return { minX, minY, minZ, maxX, maxY, maxZ };
      };
      const a = bounds(input.left.positions);
      const b = bounds(input.right.positions);
      let minX: number;
      let minY: number;
      let minZ: number;
      let maxX: number;
      let maxY: number;
      let maxZ: number;
      if (input.operation === "union") {
        minX = Math.min(a.minX, b.minX);
        minY = Math.min(a.minY, b.minY);
        minZ = Math.min(a.minZ, b.minZ);
        maxX = Math.max(a.maxX, b.maxX);
        maxY = Math.max(a.maxY, b.maxY);
        maxZ = Math.max(a.maxZ, b.maxZ);
      } else if (input.operation === "intersection") {
        minX = Math.max(a.minX, b.minX);
        minY = Math.max(a.minY, b.minY);
        minZ = Math.max(a.minZ, b.minZ);
        maxX = Math.min(a.maxX, b.maxX);
        maxY = Math.min(a.maxY, b.maxY);
        maxZ = Math.min(a.maxZ, b.maxZ);
        if (minX >= maxX || minY >= maxY || minZ >= maxZ) {
          throw new Error("boolean empty intersection");
        }
      } else {
        // difference: keep A when no overlap; when overlap, shrink A by clipping to non-overlap slab (simplified)
        minX = a.minX;
        minY = a.minY;
        minZ = a.minZ;
        maxX = a.maxX;
        maxY = a.maxY;
        maxZ = a.maxZ;
        const ox = Math.max(a.minX, b.minX) < Math.min(a.maxX, b.maxX);
        const oy = Math.max(a.minY, b.minY) < Math.min(a.maxY, b.maxY);
        const oz = Math.max(a.minZ, b.minZ) < Math.min(a.maxZ, b.maxZ);
        if (ox && oy && oz) {
          // cut maxX back if B covers the +X half of A
          if (b.minX <= a.minX && b.maxX < a.maxX) {
            minX = b.maxX;
          } else if (b.maxX >= a.maxX && b.minX > a.minX) {
            maxX = b.minX;
          }
        }
      }
      return boxSoup(minX, minY, minZ, maxX, maxY, maxZ);
    },
  };
}

function boxSoup(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): { positions: Float32Array; indices: Uint32Array } {
  const positions = new Float32Array([
    minX, minY, minZ,
    maxX, minY, minZ,
    maxX, maxY, minZ,
    minX, maxY, minZ,
    minX, minY, maxZ,
    maxX, minY, maxZ,
    maxX, maxY, maxZ,
    minX, maxY, maxZ,
  ]);
  const indices = new Uint32Array([
    0, 1, 2, 0, 2, 3,
    4, 6, 5, 4, 7, 6,
    0, 4, 5, 0, 5, 1,
    2, 6, 7, 2, 7, 3,
    0, 3, 7, 0, 7, 4,
    1, 5, 6, 1, 6, 2,
  ]);
  return { positions, indices };
}

export function validateBooleanBackendOutput(
  output: unknown,
  budget: StudioMeshEvaluationBudget,
  context: string,
): StudioMeshModifierResult<StudioTriangleSoup> {
  if (output === null || typeof output !== "object") {
    return fail("boolean-failed", `${context}: backend result must be an object`);
  }
  const positions = (output as { positions?: unknown }).positions;
  const indices = (output as { indices?: unknown }).indices;
  if (!(positions instanceof Float32Array) || !(indices instanceof Uint32Array)) {
    return fail("boolean-failed", `${context}: backend must return Float32Array/Uint32Array`);
  }
  if (positions.length < 9 || positions.length % 3 !== 0
    || indices.length < 3 || indices.length % 3 !== 0) {
    return fail("boolean-empty", `${context}: backend returned an empty or malformed triangle soup`);
  }
  const vertexCount = positions.length / 3;
  const topology = validateEvaluatedTopologyCounts(vertexCount, indices.length, context);
  if (!topology.ok) return topology;
  const backendBytes = checkedSum(positions.byteLength, indices.byteLength);
  const reserved = reserveGeneratedMesh(
    budget,
    vertexCount,
    indices.length,
    backendBytes ?? Number.NaN,
    checkedSum(positions.length, indices.length) ?? Number.NaN,
    context,
  );
  if (!reserved.ok) return reserved;
  const coordinateLimit = STUDIO_MESH_MODIFIER_STACK_LIMITS.maxCoordinateMagnitude;
  for (let index = 0; index < positions.length; index += 1) {
    if (!finiteInRange(positions[index], -coordinateLimit, coordinateLimit)) {
      return fail("boolean-failed", `${context}: backend position ${index} is non-finite or unbounded`);
    }
  }
  for (let index = 0; index < indices.length; index += 1) {
    if (indices[index]! >= vertexCount) {
      return fail("boolean-failed", `${context}: backend index ${index} is out of range`);
    }
  }
  return ok({ positions, indices });
}
