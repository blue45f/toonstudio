/**
 * 변환된 SketchUp 형상의 통계와 면 방향 점검.
 *
 * - 경계(bounds)는 OpenSKP 의 scene.bounds 를 믿지 않고 실제 정점에서 다시 구한다. 가짜 모듈·병합 이후에도
 *   같은 값이 나오고, 유한하지 않은 좌표(NaN/Infinity)를 가장 먼저 걸러 낼 수 있다.
 * - "뒤집힌 면"은 인접한 두 면의 앞면 방향이 서로 어긋난 경계(edge)의 수로 센다. 용접한 정점 위치를
 *   기준으로 정확히 두 삼각형이 공유하는 경계에서, 두 삼각형이 같은 방향으로 그 경계를 지나가면
 *   한쪽이 뒤집힌 것이다. 한 삼각형만 쓰는 열린 경계와 세 개 이상이 만나는 경계는 판단하지 않는다.
 *   OpenSKP 는 정점 법선을 면 방향에서 만들기 때문에 "법선과 와인딩이 어긋남" 검사는 항상 0 이라 쓸 수 없었다.
 * - 점검 비용은 삼각형 수에 비례하므로 예산을 넘으면 건너뛰고 skipped 로 보고한다.
 */

import {
  tryWasmAnalyzeSkpMeshTopology,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-extended-ops";
import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { StudioBg3dSkpParseError } from "./studio-bg3d-skp-contract";
import {
  validateStudioBg3dSkpPrimitive,
  type StudioBg3dSkpPrimitive,
} from "./studio-bg3d-skp-mesh-merge";

export type StudioBg3dSkpVector3 = readonly [number, number, number];
type AnalysisPrimitive = StudioBg3dSkpPrimitive<Float32Array | Float64Array>;

export interface StudioBg3dSkpMeshBounds {
  readonly min: StudioBg3dSkpVector3;
  readonly max: StudioBg3dSkpVector3;
}

export interface StudioBg3dSkpOrientationCheck {
  readonly status: "checked" | "skipped";
  /** 정확히 두 삼각형이 공유하는 경계 수. */
  readonly sharedEdges: number;
  /** 그중 두 삼각형의 방향이 어긋난 경계 수. */
  readonly conflictingEdges: number;
}

export interface StudioBg3dSkpMeshIntegrity {
  readonly status: "checked" | "skipped";
  /** 3개 이상의 삼각형이 만나는 비다양체(non-manifold) 경계 수. */
  readonly nonManifoldEdges: number;
  /** 동일 평면에서 겹쳐 Z-fighting을 유발하는 삼각형 쌍 수. */
  readonly coplanarZFightingPairs: number;
  /** 최하단 Y 좌표(미터). 정점이 없으면 null. */
  readonly floorMinYMeters: number | null;
  /** `|minY| <= 1e-4`로 바닥(Y = 0)에 접지되어 있는지 여부. */
  readonly groundedAtY0: boolean;
}

export interface StudioBg3dSkpMeshStats {
  readonly primitiveCount: number;
  readonly materialCount: number;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly degenerateTriangles: number;
  readonly bounds: StudioBg3dSkpMeshBounds | null;
  /** bounds 의 변 길이(미터). 정점이 없으면 null. */
  readonly sizeMeters: StudioBg3dSkpVector3 | null;
  readonly orientation: StudioBg3dSkpOrientationCheck;
  readonly integrity: StudioBg3dSkpMeshIntegrity;
}

export interface StudioBg3dSkpMeshAnalysisOptions {
  /** 이 삼각형 수를 넘으면 면 방향 점검을 건너뛴다. */
  readonly orientationTriangleBudget: number;
}

/** 용접 해상도: 0.1mm. 미터 단위 좌표를 정수 격자로 눌러 같은 위치의 분할 정점을 하나로 본다. */
const WELD_GRID_PER_METER = 1e4;
const DEGENERATE_AREA_SQUARED = 1e-24;
const COUNTER_CAP = 0xffff;

function nonFiniteGeometry(): StudioBg3dSkpParseError {
  return new StudioBg3dSkpParseError(
    "변환 결과에 유한하지 않은 좌표(NaN 또는 무한대)가 있어요.",
    { reason: "invalid-geometry" },
  );
}

interface BoundsAccumulator {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function accumulatePositions(positions: Float32Array | Float64Array, acc: BoundsAccumulator): void {
  for (let index = 0; index < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw nonFiniteGeometry();
    if (x < acc.minX) acc.minX = x;
    if (y < acc.minY) acc.minY = y;
    if (z < acc.minZ) acc.minZ = z;
    if (x > acc.maxX) acc.maxX = x;
    if (y > acc.maxY) acc.maxY = y;
    if (z > acc.maxZ) acc.maxZ = z;
  }
}

function countDegenerateTriangles(primitive: AnalysisPrimitive): number {
  const { positions, indices } = primitive;
  let degenerate = 0;
  for (let index = 0; index < indices.length; index += 3) {
    const a = indices[index] * 3;
    const b = indices[index + 1] * 3;
    const c = indices[index + 2] * 3;
    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    if (cx * cx + cy * cy + cz * cz < DEGENERATE_AREA_SQUARED) degenerate += 1;
  }
  return degenerate;
}

const WELD_INT32_BOUND = 0x7fff_fffe;

function nextPowerOfTwo(value: number): number {
  let cap = 16;
  while (cap < value) cap *= 2;
  return cap;
}

function hashInt32Triple(x: number, y: number, z: number): number {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return h ^ (h >>> 13);
}

function weldPrimitivesStringFallback(primitives: readonly AnalysisPrimitive[]): {
  readonly welded: readonly Uint32Array[];
  readonly weldedCount: number;
} {
  const ids = new Map<string, number>();
  const welded = primitives.map((primitive) => {
    const mapping = new Uint32Array(primitive.positions.length / 3);
    for (let vertex = 0; vertex < mapping.length; vertex += 1) {
      const offset = vertex * 3;
      const key = `${Math.round(primitive.positions[offset] * WELD_GRID_PER_METER)},${
        Math.round(primitive.positions[offset + 1] * WELD_GRID_PER_METER)},${
        Math.round(primitive.positions[offset + 2] * WELD_GRID_PER_METER)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      mapping[vertex] = id;
    }
    return mapping;
  });
  return { welded, weldedCount: ids.size };
}

function weldPrimitives(primitives: readonly AnalysisPrimitive[]): {
  readonly welded: readonly Uint32Array[];
  readonly weldedCount: number;
} {
  let totalVertices = 0;
  for (const primitive of primitives) totalVertices += primitive.positions.length / 3;
  if (totalVertices === 0) {
    return { welded: primitives.map(() => new Uint32Array(0)), weldedCount: 0 };
  }
  const keysX = new Int32Array(totalVertices);
  const keysY = new Int32Array(totalVertices);
  const keysZ = new Int32Array(totalVertices);
  let tableCap = nextPowerOfTwo(Math.max(16, totalVertices));
  let mask = tableCap - 1;
  let slotHead = new Int32Array(tableCap).fill(-1);
  let weldedCount = 0;

  const welded: Uint32Array[] = new Array(primitives.length);
  for (let p = 0; p < primitives.length; p += 1) {
    const positions = primitives[p].positions;
    const vertexCount = positions.length / 3;
    const mapping = new Uint32Array(vertexCount);
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      const offset = vertex * 3;
      const rawX = Math.round(positions[offset] * WELD_GRID_PER_METER);
      const rawY = Math.round(positions[offset + 1] * WELD_GRID_PER_METER);
      const rawZ = Math.round(positions[offset + 2] * WELD_GRID_PER_METER);
      if (
        !(rawX >= -WELD_INT32_BOUND && rawX <= WELD_INT32_BOUND)
        || !(rawY >= -WELD_INT32_BOUND && rawY <= WELD_INT32_BOUND)
        || !(rawZ >= -WELD_INT32_BOUND && rawZ <= WELD_INT32_BOUND)
      ) {
        return weldPrimitivesStringFallback(primitives);
      }
      // `| 0` normalizes -0 to 0 while preserving every integer in [-0x7fff_fffe, 0x7fff_fffe].
      const qx = rawX | 0;
      const qy = rawY | 0;
      const qz = rawZ | 0;
      let slot = hashInt32Triple(qx, qy, qz) & mask;
      let id = slotHead[slot];
      while (id !== -1) {
        if (keysX[id] === qx && keysY[id] === qy && keysZ[id] === qz) break;
        slot = (slot + 1) & mask;
        id = slotHead[slot];
      }
      if (id === -1) {
        id = weldedCount;
        weldedCount += 1;
        keysX[id] = qx;
        keysY[id] = qy;
        keysZ[id] = qz;
        slotHead[slot] = id;
        if (weldedCount * 2 >= tableCap) {
          tableCap *= 2;
          mask = tableCap - 1;
          slotHead = new Int32Array(tableCap).fill(-1);
          for (let existing = 0; existing < weldedCount; existing += 1) {
            let nextSlot = hashInt32Triple(keysX[existing], keysY[existing], keysZ[existing]) & mask;
            while (slotHead[nextSlot] !== -1) nextSlot = (nextSlot + 1) & mask;
            slotHead[nextSlot] = existing;
          }
        }
      }
      mapping[vertex] = id;
    }
    welded[p] = mapping;
  }
  return { welded, weldedCount };
}

const PLANE_NORMAL_QUANT = 1e3;
const PLANE_OFFSET_QUANT = 1e4;
const COPLANAR_BUCKET_PAIR_CAP = 64;
const STRICT_EPS = 1e-4;
// 삼각형당 평탄 Float64 레이아웃: [u0, v0, u1, v1, u2, v2, minU, minV, maxU, maxV, cu, cv]
const COPLANAR_TRI_STRIDE = 12;

function growInt32Array(source: Int32Array, nextLength: number): Int32Array<ArrayBuffer> {
  const grown = new Int32Array(nextLength);
  grown.set(source);
  return grown;
}

function growFloat64Array(source: Float64Array, nextLength: number): Float64Array<ArrayBuffer> {
  const grown = new Float64Array(nextLength);
  grown.set(source);
  return grown;
}

function hashPlaneKey(normalKey: number, offsetKey: number): number {
  const nLo = normalKey | 0;
  const nHi = Math.floor(normalKey / 0x1_0000_0000) | 0;
  const dLo = offsetKey | 0;
  const dHi = Math.floor(offsetKey / 0x1_0000_0000) | 0;
  let h =
    Math.imul(nLo, 0x9e3779b1)
    ^ Math.imul(nHi, 0x85ebca77)
    ^ Math.imul(dLo, 0xc2b2ae3d)
    ^ Math.imul(dHi, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return h ^ (h >>> 13);
}

function cross2d(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function pointStrictlyInsideTriangle2d(
  px: number,
  py: number,
  triData: Float64Array,
  triBase: number,
): boolean {
  const u0 = triData[triBase];
  const v0 = triData[triBase + 1];
  const u1 = triData[triBase + 2];
  const v1 = triData[triBase + 3];
  const u2 = triData[triBase + 4];
  const v2 = triData[triBase + 5];
  const c0 = cross2d(u0, v0, u1, v1, px, py);
  const c1 = cross2d(u1, v1, u2, v2, px, py);
  const c2 = cross2d(u2, v2, u0, v0, px, py);
  return (c0 > STRICT_EPS && c1 > STRICT_EPS && c2 > STRICT_EPS)
    || (c0 < -STRICT_EPS && c1 < -STRICT_EPS && c2 < -STRICT_EPS);
}

function segmentsStrictlyIntersect2d(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o1 = cross2d(ax, ay, bx, by, cx, cy);
  const o2 = cross2d(ax, ay, bx, by, dx, dy);
  const o3 = cross2d(cx, cy, dx, dy, ax, ay);
  const o4 = cross2d(cx, cy, dx, dy, bx, by);
  return ((o1 > STRICT_EPS && o2 < -STRICT_EPS) || (o1 < -STRICT_EPS && o2 > STRICT_EPS))
    && ((o3 > STRICT_EPS && o4 < -STRICT_EPS) || (o3 < -STRICT_EPS && o4 > STRICT_EPS));
}

function trianglesOverlapInPlane2d(
  triData: Float64Array,
  leftBase: number,
  rightBase: number,
): boolean {
  if (
    triData[leftBase + 8] <= triData[rightBase + 6] + STRICT_EPS
    || triData[rightBase + 8] <= triData[leftBase + 6] + STRICT_EPS
    || triData[leftBase + 9] <= triData[rightBase + 7] + STRICT_EPS
    || triData[rightBase + 9] <= triData[leftBase + 7] + STRICT_EPS
  ) {
    return false;
  }
  const lu0 = triData[leftBase];
  const lv0 = triData[leftBase + 1];
  const lu1 = triData[leftBase + 2];
  const lv1 = triData[leftBase + 3];
  const lu2 = triData[leftBase + 4];
  const lv2 = triData[leftBase + 5];
  const lcu = triData[leftBase + 10];
  const lcv = triData[leftBase + 11];
  const ru0 = triData[rightBase];
  const rv0 = triData[rightBase + 1];
  const ru1 = triData[rightBase + 2];
  const rv1 = triData[rightBase + 3];
  const ru2 = triData[rightBase + 4];
  const rv2 = triData[rightBase + 5];
  const rcu = triData[rightBase + 10];
  const rcv = triData[rightBase + 11];
  // 동일/겹친 중심점(중복 면·양면 겹침) 또는 한쪽 중심/꼭짓점이 다른 삼각형 내부에 엄격히 포함
  if (
    (Math.abs(lcu - rcu) <= 1e-3 && Math.abs(lcv - rcv) <= 1e-3)
    || pointStrictlyInsideTriangle2d(lcu, lcv, triData, rightBase)
    || pointStrictlyInsideTriangle2d(rcu, rcv, triData, leftBase)
    || pointStrictlyInsideTriangle2d(lu0, lv0, triData, rightBase)
    || pointStrictlyInsideTriangle2d(lu1, lv1, triData, rightBase)
    || pointStrictlyInsideTriangle2d(lu2, lv2, triData, rightBase)
    || pointStrictlyInsideTriangle2d(ru0, rv0, triData, leftBase)
    || pointStrictlyInsideTriangle2d(ru1, rv1, triData, leftBase)
    || pointStrictlyInsideTriangle2d(ru2, rv2, triData, leftBase)
  ) {
    return true;
  }
  return (
    segmentsStrictlyIntersect2d(lu0, lv0, lu1, lv1, ru0, rv0, ru1, rv1)
    || segmentsStrictlyIntersect2d(lu0, lv0, lu1, lv1, ru1, rv1, ru2, rv2)
    || segmentsStrictlyIntersect2d(lu0, lv0, lu1, lv1, ru2, rv2, ru0, rv0)
    || segmentsStrictlyIntersect2d(lu1, lv1, lu2, lv2, ru0, rv0, ru1, rv1)
    || segmentsStrictlyIntersect2d(lu1, lv1, lu2, lv2, ru1, rv1, ru2, rv2)
    || segmentsStrictlyIntersect2d(lu1, lv1, lu2, lv2, ru2, rv2, ru0, rv0)
    || segmentsStrictlyIntersect2d(lu2, lv2, lu0, lv0, ru0, rv0, ru1, rv1)
    || segmentsStrictlyIntersect2d(lu2, lv2, lu0, lv0, ru1, rv1, ru2, rv2)
    || segmentsStrictlyIntersect2d(lu2, lv2, lu0, lv0, ru2, rv2, ru0, rv0)
  );
}

function countCoplanarZFightingPairs(primitives: readonly AnalysisPrimitive[]): number {
  let totalTriangles = 0;
  for (const primitive of primitives) totalTriangles += primitive.indices.length / 3;
  if (totalTriangles === 0) return 0;

  let bucketCap = Math.max(16, Math.min(totalTriangles, 4096));
  let bucketTableCap = nextPowerOfTwo(Math.max(32, bucketCap * 2));
  let bucketMask = bucketTableCap - 1;
  let slotBucket = new Int32Array(bucketTableCap).fill(-1);
  let bucketNormal = new Float64Array(bucketCap);
  let bucketOffset = new Float64Array(bucketCap);
  let bucketHead = new Int32Array(bucketCap);
  let bucketTail = new Int32Array(bucketCap);
  let bucketCounts = new Int32Array(bucketCap);
  let bucketTotal = 0;

  let triCap = Math.max(16, Math.min(totalTriangles, 16_384));
  let triData = new Float64Array(triCap * COPLANAR_TRI_STRIDE);
  let triNext = new Int32Array(triCap);
  let triTotal = 0;

  for (const primitive of primitives) {
    const { positions, indices } = primitive;
    for (let index = 0; index < indices.length; index += 3) {
      const a = indices[index] * 3;
      const b = indices[index + 1] * 3;
      const c = indices[index + 2] * 3;
      const ax = positions[a];
      const ay = positions[a + 1];
      const az = positions[a + 2];
      const bx = positions[b];
      const by = positions[b + 1];
      const bz = positions[b + 2];
      const cxp = positions[c];
      const cyp = positions[c + 1];
      const czp = positions[c + 2];
      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cxp - ax;
      const e2y = cyp - ay;
      const e2z = czp - az;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq < DEGENERATE_AREA_SQUARED) continue;
      const invLen = 1 / Math.sqrt(lenSq);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      // 방향 부호를 정규화해 앞뒤가 반대여도 같은 평면 버킷으로 묶는다.
      if (nx < -1e-4 || (Math.abs(nx) <= 1e-4 && (ny < -1e-4 || (Math.abs(ny) <= 1e-4 && nz < 0)))) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const d = nx * ax + ny * ay + nz * az;
      const qnx = Math.round(nx * PLANE_NORMAL_QUANT);
      const qny = Math.round(ny * PLANE_NORMAL_QUANT);
      const qnz = Math.round(nz * PLANE_NORMAL_QUANT);
      const qd = Math.round(d * PLANE_OFFSET_QUANT);
      // 법선 각 성분은 [-1000, 1000]이므로 base-4096 패킹 시 36비트 미만으로 IEEE-754 double에 정확히 담긴다.
      const normalKey = ((qnx + 1000) * 4096 + (qny + 1000)) * 4096 + (qnz + 1000);
      const offsetKey = qd === 0 ? 0 : qd;

      let slot = hashPlaneKey(normalKey, offsetKey) & bucketMask;
      let bucketId = slotBucket[slot];
      while (bucketId !== -1) {
        if (bucketNormal[bucketId] === normalKey && bucketOffset[bucketId] === offsetKey) break;
        slot = (slot + 1) & bucketMask;
        bucketId = slotBucket[slot];
      }
      if (bucketId === -1) {
        if (bucketTotal === bucketCap) {
          bucketCap *= 2;
          bucketNormal = growFloat64Array(bucketNormal, bucketCap);
          bucketOffset = growFloat64Array(bucketOffset, bucketCap);
          bucketHead = growInt32Array(bucketHead, bucketCap);
          bucketTail = growInt32Array(bucketTail, bucketCap);
          bucketCounts = growInt32Array(bucketCounts, bucketCap);
        }
        bucketId = bucketTotal;
        bucketTotal += 1;
        bucketNormal[bucketId] = normalKey;
        bucketOffset[bucketId] = offsetKey;
        bucketHead[bucketId] = -1;
        bucketTail[bucketId] = -1;
        bucketCounts[bucketId] = 0;
        slotBucket[slot] = bucketId;
        if (bucketTotal * 2 >= bucketTableCap) {
          bucketTableCap *= 2;
          bucketMask = bucketTableCap - 1;
          slotBucket = new Int32Array(bucketTableCap).fill(-1);
          for (let existing = 0; existing < bucketTotal; existing += 1) {
            let nextSlot = hashPlaneKey(bucketNormal[existing], bucketOffset[existing]) & bucketMask;
            while (slotBucket[nextSlot] !== -1) nextSlot = (nextSlot + 1) & bucketMask;
            slotBucket[nextSlot] = existing;
          }
        }
      } else if (bucketCounts[bucketId] >= COPLANAR_BUCKET_PAIR_CAP) {
        continue;
      }

      // 주 법선 축을 제외하고 2D 평면 (u, v)로 정사영해 면 내부 실제 겹침만 판정한다.
      const absX = Math.abs(nx);
      const absY = Math.abs(ny);
      const absZ = Math.abs(nz);
      let u0: number;
      let v0: number;
      let u1: number;
      let v1: number;
      let u2: number;
      let v2: number;
      if (absX >= absY && absX >= absZ) {
        u0 = ay; v0 = az; u1 = by; v1 = bz; u2 = cyp; v2 = czp;
      } else if (absY >= absZ) {
        u0 = ax; v0 = az; u1 = bx; v1 = bz; u2 = cxp; v2 = czp;
      } else {
        u0 = ax; v0 = ay; u1 = bx; v1 = by; u2 = cxp; v2 = cyp;
      }

      if (triTotal === triCap) {
        triCap *= 2;
        triData = growFloat64Array(triData, triCap * COPLANAR_TRI_STRIDE);
        triNext = growInt32Array(triNext, triCap);
      }
      const triIdx = triTotal;
      triTotal += 1;
      const base = triIdx * COPLANAR_TRI_STRIDE;
      triData[base] = u0;
      triData[base + 1] = v0;
      triData[base + 2] = u1;
      triData[base + 3] = v1;
      triData[base + 4] = u2;
      triData[base + 5] = v2;
      triData[base + 6] = u0 < u1 ? (u0 < u2 ? u0 : u2) : (u1 < u2 ? u1 : u2);
      triData[base + 7] = v0 < v1 ? (v0 < v2 ? v0 : v2) : (v1 < v2 ? v1 : v2);
      triData[base + 8] = u0 > u1 ? (u0 > u2 ? u0 : u2) : (u1 > u2 ? u1 : u2);
      triData[base + 9] = v0 > v1 ? (v0 > v2 ? v0 : v2) : (v1 > v2 ? v1 : v2);
      triData[base + 10] = (u0 + u1 + u2) / 3;
      triData[base + 11] = (v0 + v1 + v2) / 3;
      triNext[triIdx] = -1;
      const head = bucketHead[bucketId];
      if (head === -1) {
        bucketHead[bucketId] = triIdx;
        bucketTail[bucketId] = triIdx;
      } else {
        triNext[bucketTail[bucketId]] = triIdx;
        bucketTail[bucketId] = triIdx;
      }
      bucketCounts[bucketId] += 1;
    }
  }

  let pairs = 0;
  for (let b = 0; b < bucketTotal; b += 1) {
    if (bucketCounts[b] < 2) continue;
    for (let leftIdx = bucketHead[b]; leftIdx !== -1; leftIdx = triNext[leftIdx]) {
      const leftBase = leftIdx * COPLANAR_TRI_STRIDE;
      for (let rightIdx = triNext[leftIdx]; rightIdx !== -1; rightIdx = triNext[rightIdx]) {
        if (trianglesOverlapInPlane2d(triData, leftBase, rightIdx * COPLANAR_TRI_STRIDE)) {
          pairs += 1;
        }
      }
    }
  }
  return pairs;
}

function checkTopologyAndOrientation(primitives: readonly AnalysisPrimitive[]): {
  readonly orientation: StudioBg3dSkpOrientationCheck;
  readonly nonManifoldEdges: number;
  readonly coplanarZFightingPairs: number;
} {
  const { welded, weldedCount } = weldPrimitives(primitives);
  const stride = Math.max(weldedCount, 1);
  // 값: 하위 16비트 = 작은 id → 큰 id 방향 통과 수, 상위 16비트 = 반대 방향 통과 수.
  const edges = new Map<number, number>();
  const visit = (from: number, to: number): void => {
    if (from === to) return;
    const forward = from < to;
    const key = forward ? from * stride + to : to * stride + from;
    const current = edges.get(key) ?? 0;
    const forwardCount = current & COUNTER_CAP;
    const backwardCount = current >>> 16;
    edges.set(
      key,
      forward
        ? Math.min(forwardCount + 1, COUNTER_CAP) | (backwardCount << 16)
        : forwardCount | (Math.min(backwardCount + 1, COUNTER_CAP) << 16),
    );
  };
  primitives.forEach((primitive, primitiveIndex) => {
    const mapping = welded[primitiveIndex];
    for (let index = 0; index < primitive.indices.length; index += 3) {
      const a = mapping[primitive.indices[index]];
      const b = mapping[primitive.indices[index + 1]];
      const c = mapping[primitive.indices[index + 2]];
      if (a === b || b === c || a === c) continue;
      visit(a, b);
      visit(b, c);
      visit(c, a);
    }
  });
  let sharedEdges = 0;
  let conflictingEdges = 0;
  let nonManifoldEdges = 0;
  for (const value of edges.values()) {
    const forwardCount = value & COUNTER_CAP;
    const backwardCount = value >>> 16;
    const total = forwardCount + backwardCount;
    if (total > 2) {
      nonManifoldEdges += 1;
      continue;
    }
    if (total !== 2) continue;
    sharedEdges += 1;
    if (forwardCount === 2 || backwardCount === 2) conflictingEdges += 1;
  }
  return {
    orientation: { status: "checked", sharedEdges, conflictingEdges },
    nonManifoldEdges,
    coplanarZFightingPairs: countCoplanarZFightingPairs(primitives),
  };
}

/**
 * 프리미티브 정점을 `1.0 = 1m` 비율을 유지한 채 바닥(`Y = 0`)에 정확히 접지시킨다.
 */
export function groundStudioBg3dSkpPrimitivesToFloorY0(
  primitives: readonly StudioBg3dSkpPrimitive[],
): {
  readonly primitives: readonly StudioBg3dSkpPrimitive[];
  readonly shiftedYMeters: number;
  readonly groundedAtY0: boolean;
} {
  let minY = Number.POSITIVE_INFINITY;
  for (const primitive of primitives) {
    const { positions } = primitive;
    for (let index = 1; index < positions.length; index += 3) {
      const y = positions[index];
      if (!Number.isFinite(y)) throw nonFiniteGeometry();
      if (y < minY) minY = y;
    }
  }
  if (!Number.isFinite(minY) || Math.abs(minY) <= 1e-6) {
    return { primitives, shiftedYMeters: 0, groundedAtY0: Number.isFinite(minY) };
  }
  const shifted = primitives.map((primitive) => {
    const nextPositions = new Float32Array(primitive.positions);
    for (let index = 1; index < nextPositions.length; index += 3) {
      nextPositions[index] -= minY;
    }
    return { ...primitive, positions: nextPositions };
  });
  return { primitives: shifted, shiftedYMeters: -minY, groundedAtY0: true };
}

/**
 * 프리미티브 목록의 정점·삼각형 수, 경계, 퇴화 삼각형, 면 방향 어긋남,
 * 비다양체 경계·Z-fighting·바닥 접지(`Y = 0`) 무결성을 계산한다.
 * 손상된 배열이나 유한하지 않은 좌표는 skp-parse-failed 로 실패한다.
 */
export function analyzeStudioBg3dSkpMesh(
  primitives: readonly AnalysisPrimitive[],
  options: StudioBg3dSkpMeshAnalysisOptions,
): StudioBg3dSkpMeshStats {
  let vertexCount = 0;
  let triangleCount = 0;
  let allPositionsF32 = true;
  const materials = new Set<number>();
  for (const primitive of primitives) {
    vertexCount += validateStudioBg3dSkpPrimitive(primitive);
    triangleCount += primitive.indices.length / 3;
    materials.add(primitive.materialIndex);
    if (!(primitive.positions instanceof Float32Array)) allPositionsF32 = false;
  }
  const shouldCheckTopology = triangleCount <= options.orientationTriangleBudget;

  if (primitives.length > 0 && allPositionsF32) {
    const kernel = getReadyScene3dWasmKernel();
    if (kernel) {
      // Rust 커널에서 budget=0은 무제한 검사를 뜻하므로 TS 예산 판정(shouldCheckTopology)을 그대로 전달한다.
      const wasmBudget = shouldCheckTopology
        ? 0
        : Math.max(1, Math.min(Math.max(0, triangleCount - 1), 0xffff_ffff));
      const wasmInput = primitives.length === 1
        ? {
            positions: primitives[0]!.positions,
            indices: primitives[0]!.indices,
            orientationTriangleBudget: wasmBudget,
          }
        : {
            primitives,
            orientationTriangleBudget: wasmBudget,
          };
      const wasmResult = tryWasmAnalyzeSkpMeshTopology(wasmInput, kernel);
      if (wasmResult) {
        if (wasmResult.hasNonFinite) throw nonFiniteGeometry();
        const bounds: StudioBg3dSkpMeshBounds | null = wasmResult.boundsMin && wasmResult.boundsMax
          ? { min: wasmResult.boundsMin, max: wasmResult.boundsMax }
          : null;
        const checked = shouldCheckTopology && wasmResult.orientationChecked;
        const orientation: StudioBg3dSkpOrientationCheck = checked
          ? {
              status: "checked",
              sharedEdges: wasmResult.sharedEdges,
              conflictingEdges: wasmResult.conflictingEdges,
            }
          : { status: "skipped", sharedEdges: 0, conflictingEdges: 0 };
        const floorMinYMeters = bounds ? bounds.min[1] : null;
        const integrity: StudioBg3dSkpMeshIntegrity = {
          status: checked ? "checked" : "skipped",
          nonManifoldEdges: checked ? wasmResult.nonManifoldEdges : 0,
          coplanarZFightingPairs: checked ? wasmResult.coplanarZFightingPairs : 0,
          floorMinYMeters,
          groundedAtY0: floorMinYMeters !== null && Math.abs(floorMinYMeters) <= 1e-4,
        };
        return {
          primitiveCount: primitives.length,
          materialCount: materials.size,
          vertexCount,
          triangleCount,
          degenerateTriangles: wasmResult.degenerateTriangles,
          bounds,
          sizeMeters: bounds
            ? [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]]
            : null,
          orientation,
          integrity,
        };
      }
    } else {
      void preloadScene3dWasmKernel();
    }
  }

  const acc: BoundsAccumulator = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  };
  let degenerateTriangles = 0;
  for (const primitive of primitives) {
    accumulatePositions(primitive.positions, acc);
    degenerateTriangles += countDegenerateTriangles(primitive);
  }
  const hasVertices = Number.isFinite(acc.minX);
  const bounds: StudioBg3dSkpMeshBounds | null = hasVertices
    ? { min: [acc.minX, acc.minY, acc.minZ], max: [acc.maxX, acc.maxY, acc.maxZ] }
    : null;
  const topology = shouldCheckTopology
    ? checkTopologyAndOrientation(primitives)
    : null;
  const orientation: StudioBg3dSkpOrientationCheck = topology
    ? topology.orientation
    : { status: "skipped", sharedEdges: 0, conflictingEdges: 0 };
  const floorMinYMeters = bounds ? bounds.min[1] : null;
  const integrity: StudioBg3dSkpMeshIntegrity = {
    status: topology ? "checked" : "skipped",
    nonManifoldEdges: topology?.nonManifoldEdges ?? 0,
    coplanarZFightingPairs: topology?.coplanarZFightingPairs ?? 0,
    floorMinYMeters,
    groundedAtY0: floorMinYMeters !== null && Math.abs(floorMinYMeters) <= 1e-4,
  };
  return {
    primitiveCount: primitives.length,
    materialCount: materials.size,
    vertexCount,
    triangleCount,
    degenerateTriangles,
    bounds,
    sizeMeters: bounds
      ? [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]]
      : null,
    orientation,
    integrity,
  };
}
