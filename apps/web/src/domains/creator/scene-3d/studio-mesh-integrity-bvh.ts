/**
 * 3D 메시 무결성 검증·복구 · 바닥 접지(Y=0) 정규화 및 BVH 레이-삼각형 교차 (`studio-mesh-integrity-bvh`).
 *
 * `crates/studio-glb-envelope`의 `mesh_integrity` 및 `bvh` 알고리즘과 동일 규격으로
 * 브라우저 3D 아틀리에/부품 분리 워크벤치에서 즉시 다양체 상태와 피킹 광선 교차를 검증한다.
 */

import {
  getCachedStudioWasmSuiteRuntime,
  isStudioWasmDrawingToolsAccelerationEnabled,
} from "../wasm64-runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { getCachedExtendedSuiteRuntimeSlot } from "../wasm64-runtime-bridge/wasm64-cached-runtime-slots";

export type Vec3 = readonly [number, number, number];

export interface MeshAabb {
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface MeshIntegrityReport {
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly validTriangleCount: number;
  readonly degenerateTriangleCount: number;
  readonly outOfRangeIndexCount: number;
  readonly nonManifoldEdgeCount: number;
  readonly boundaryEdgeCount: number;
  readonly looseVertexCount: number;
  readonly bounds: MeshAabb;
  readonly groundYOffset: number;
  readonly isWatertightManifold: boolean;
}

export interface Ray3D {
  readonly origin: Vec3;
  readonly dir: Vec3;
}

export interface RayTriangleHit {
  readonly triangleIndex: number;
  readonly distance: number;
  readonly u: number;
  readonly v: number;
  readonly position: Vec3;
  readonly normal: Vec3;
}

function subVec3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dotVec3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalizeOrUp(v: Vec3): Vec3 {
  const lenSq = dotVec3(v, v);
  if (!Number.isFinite(lenSq) || lenSq <= 1e-20) return [0, 1, 0];
  const inv = 1 / Math.sqrt(lenSq);
  return [v[0] * inv, v[1] * inv, v[2] * inv];
}

export function computeMeshAabb(positions: readonly Vec3[]): MeshAabb {
  if (positions.length === 0) {
    return { min: [0, 0, 0], max: [0, 0, 0] };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const [x, y, z] of positions) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minX)) {
    return { min: [0, 0, 0], max: [0, 0, 0] };
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

export function inspectMeshIntegrity(
  positions: readonly Vec3[],
  indices: readonly number[],
  minTriangleAreaSq = 1e-12,
): MeshIntegrityReport {
  const vertexCount = positions.length;
  const triangleCount = Math.floor(indices.length / 3);
  const threshold4x = Math.max(0, minTriangleAreaSq) * 4;
  const used = new Uint8Array(vertexCount);
  const edgeCounts = new Map<string, number>();

  let validTriangleCount = 0;
  let degenerateTriangleCount = 0;
  let outOfRangeIndexCount = 0;

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    if (a < 0 || b < 0 || c < 0 || a >= vertexCount || b >= vertexCount || c >= vertexCount) {
      outOfRangeIndexCount += 1;
      continue;
    }
    if (a === b || b === c || c === a) {
      degenerateTriangleCount += 1;
      continue;
    }
    const pa = positions[a]!;
    const pb = positions[b]!;
    const pc = positions[c]!;
    const area2 = crossVec3(subVec3(pb, pa), subVec3(pc, pa));
    const area2Sq = dotVec3(area2, area2);
    if (!Number.isFinite(area2Sq) || area2Sq <= threshold4x) {
      degenerateTriangleCount += 1;
      continue;
    }

    validTriangleCount += 1;
    used[a] = 1;
    used[b] = 1;
    used[c] = 1;

    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }

  let nonManifoldEdgeCount = 0;
  let boundaryEdgeCount = 0;
  for (const count of edgeCounts.values()) {
    if (count === 1) boundaryEdgeCount += 1;
    else if (count > 2) nonManifoldEdgeCount += 1;
  }

  let looseVertexCount = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    if (used[v] === 0) looseVertexCount += 1;
  }

  const bounds = computeMeshAabb(positions);
  const groundYOffset = -bounds.min[1];
  const isWatertightManifold =
    validTriangleCount > 0 &&
    degenerateTriangleCount === 0 &&
    outOfRangeIndexCount === 0 &&
    indices.length % 3 === 0 &&
    nonManifoldEdgeCount === 0 &&
    boundaryEdgeCount === 0 &&
    looseVertexCount === 0;

  return {
    vertexCount,
    triangleCount,
    validTriangleCount,
    degenerateTriangleCount,
    outOfRangeIndexCount,
    nonManifoldEdgeCount,
    boundaryEdgeCount,
    looseVertexCount,
    bounds,
    groundYOffset,
    isWatertightManifold,
  };
}

export function rayTriangleMollerTrumbore(
  ray: Ray3D,
  v0: Vec3,
  v1: Vec3,
  v2: Vec3,
  maxDistance = 1000,
): { readonly t: number; readonly u: number; readonly v: number } | null {
  const EPSILON = 1e-7;
  const edge1 = subVec3(v1, v0);
  const edge2 = subVec3(v2, v0);
  const pvec = crossVec3(ray.dir, edge2);
  const det = dotVec3(edge1, pvec);
  if (!Number.isFinite(det) || Math.abs(det) < EPSILON) return null;

  const invDet = 1 / det;
  const tvec = subVec3(ray.origin, v0);
  const u = dotVec3(tvec, pvec) * invDet;
  if (u < 0 || u > 1) return null;

  const qvec = crossVec3(tvec, edge1);
  const v = dotVec3(ray.dir, qvec) * invDet;
  if (v < 0 || u + v > 1) return null;

  const t = dotVec3(edge2, qvec) * invDet;
  if (t > EPSILON && t <= maxDistance && Number.isFinite(t)) {
    return { t, u, v };
  }
  return null;
}

function tryWasmRaycastMeshClosest(
  positions: readonly Vec3[],
  indices: readonly number[],
  ray: Ray3D,
  maxDistance: number,
): { readonly hit: RayTriangleHit | null } | null {
  if (!isStudioWasmDrawingToolsAccelerationEnabled()) return null;
  const suite = getCachedStudioWasmSuiteRuntime() ?? getCachedExtendedSuiteRuntimeSlot();
  const raw = suite?.getRawExports?.() as Record<string, unknown> | undefined;
  if (!suite || !raw || !(raw.memory instanceof WebAssembly.Memory)) return null;
  const raycastFn = raw.wasm_raycast_mesh_sah_bvh_3d as ((...a: (number | bigint)[]) => number) | undefined;
  const allocFn = raw.wasm_alloc as ((n: number | bigint) => number | bigint) | undefined;
  const freeFn = raw.wasm_free as ((p: number | bigint, n: number | bigint) => void) | undefined;
  if (typeof raycastFn !== "function" || typeof allocFn !== "function" || typeof freeFn !== "function") {
    return null;
  }

  const nv = positions.length;
  const nt = Math.floor(indices.length / 3);
  if (nv === 0 || nt === 0) return { hit: null };

  const mem64 = suite.getMetadata().memory64Active;
  const argPtr = (p: number): number | bigint => (mem64 ? BigInt(p) : p >>> 0);
  const argSize = (n: number): number | bigint => (mem64 ? BigInt(n) : n >>> 0);
  const posBytes = nv * 3 * 4;
  const idxBytes = nt * 3 * 4;
  const rayBytes = 8 * 4;
  const outBytes = 12 * 4;

  let posPtr = 0;
  let idxPtr = 0;
  let rayPtr = 0;
  let outPtr = 0;
  try {
    posPtr = Number(allocFn(argSize(posBytes)));
    idxPtr = Number(allocFn(argSize(idxBytes)));
    rayPtr = Number(allocFn(argSize(rayBytes)));
    outPtr = Number(allocFn(argSize(outBytes)));
    if (!posPtr || !idxPtr || !rayPtr || !outPtr) return null;

    const posView = new Float32Array(raw.memory.buffer, posPtr, nv * 3);
    for (let i = 0; i < nv; i += 1) {
      const v = positions[i]!;
      posView[i * 3] = v[0];
      posView[i * 3 + 1] = v[1];
      posView[i * 3 + 2] = v[2];
    }
    const idxView = new Uint32Array(raw.memory.buffer, idxPtr, nt * 3);
    for (let i = 0; i < nt * 3; i += 1) idxView[i] = indices[i]! >>> 0;

    new Float32Array(raw.memory.buffer, rayPtr, 8).set([
      ray.origin[0],
      ray.origin[1],
      ray.origin[2],
      ray.dir[0],
      ray.dir[1],
      ray.dir[2],
      1e-7,
      maxDistance,
    ]);

    const rc = Number(
      raycastFn(
        argPtr(posPtr),
        nv >>> 0,
        argPtr(idxPtr),
        nt >>> 0,
        argPtr(rayPtr),
        0,
        argPtr(outPtr),
      ),
    );
    if (rc < 0) return null;
    if (rc === 0) return { hit: null };
    const hitView = new Float32Array(raw.memory.buffer, outPtr, 12);
    return {
      hit: {
        triangleIndex: Math.round(hitView[0]!),
        distance: hitView[1]!,
        u: hitView[2]!,
        v: hitView[3]!,
        position: [hitView[4]!, hitView[5]!, hitView[6]!],
        normal: normalizeOrUp([hitView[7]!, hitView[8]!, hitView[9]!]),
      },
    };
  } catch {
    return null;
  } finally {
    if (outPtr) freeFn(argPtr(outPtr), argSize(outBytes));
    if (rayPtr) freeFn(argPtr(rayPtr), argSize(rayBytes));
    if (idxPtr) freeFn(argPtr(idxPtr), argSize(idxBytes));
    if (posPtr) freeFn(argPtr(posPtr), argSize(posBytes));
  }
}

export function raycastMeshClosest(
  positions: readonly Vec3[],
  indices: readonly number[],
  ray: Ray3D,
  maxDistance = 1000,
): RayTriangleHit | null {
  const wasmAttempt = tryWasmRaycastMeshClosest(positions, indices, ray, maxDistance);
  if (wasmAttempt) return wasmAttempt.hit;

  let bestT = maxDistance;
  let bestHit: RayTriangleHit | null = null;
  for (let triIdx = 0; triIdx * 3 + 2 < indices.length; triIdx += 1) {
    const base = triIdx * 3;
    const v0 = positions[indices[base]!]!;
    const v1 = positions[indices[base + 1]!]!;
    const v2 = positions[indices[base + 2]!]!;
    const res = rayTriangleMollerTrumbore(ray, v0, v1, v2, bestT);
    if (res) {
      bestT = res.t;
      bestHit = {
        triangleIndex: triIdx,
        distance: res.t,
        u: res.u,
        v: res.v,
        position: [
          ray.origin[0] + ray.dir[0] * res.t,
          ray.origin[1] + ray.dir[1] * res.t,
          ray.origin[2] + ray.dir[2] * res.t,
        ],
        normal: normalizeOrUp(crossVec3(subVec3(v1, v0), subVec3(v2, v0))),
      };
    }
  }
  return bestHit;
}
