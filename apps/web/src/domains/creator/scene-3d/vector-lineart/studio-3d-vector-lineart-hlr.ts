/**
 * 3D→웹툰 벡터 강약선 추출기용 2D 화면 그리드 + 3D AABB 브로드페이즈 가속
 * 레이-삼각형 은선 제거(HLR) 모듈.
 *
 * 동차 클립 프러스텀 클리핑 후 가시성 샘플링 + 6단계 이진 탐색 분할로
 * 부분 가림 엣지의 정확한 차폐 경계를 서브픽셀 정밀도로 산출하며,
 * 핫 루프 내부에서 `Float64Array`/`Uint8Array` 스크래치를 재사용해
 * 반복당 객체·배열 할당을 제거한다.
 */

import { tryWasmHlrExtractVisibleSegments } from "../../wasm64/scene3d-accelerator/scene3d-wasm64-vrm-paint-hlr-ops";

import {
  clamp,
  clamp01,
  rayTriangleIntersect,
  type CameraBasis,
  type CameraProjectionInput,
  type NdcDepthRange,
} from "./studio-3d-vector-lineart-math";
import type { VectorLineArtEdgeKind, VisibleEdgeSegment } from "./studio-3d-vector-lineart-svg";

export interface WorldTriangle {
  readonly id: number;
  readonly v0x: number;
  readonly v0y: number;
  readonly v0z: number;
  readonly v1x: number;
  readonly v1y: number;
  readonly v1z: number;
  readonly v2x: number;
  readonly v2y: number;
  readonly v2z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly frontFacing: boolean;
  readonly materialId: number;
  readonly screenMinX: number;
  readonly screenMaxX: number;
  readonly screenMinY: number;
  readonly screenMaxY: number;
  readonly canOcclude: boolean;
}

export interface FeatureEdgeCandidate {
  readonly kind: VectorLineArtEdgeKind;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  readonly avgNx: number;
  readonly avgNy: number;
  readonly avgNz: number;
  readonly dihedralAngleDeg: number;
  readonly ownerTriIds: readonly number[];
}

export interface HlrVisibilityOptions {
  readonly hiddenLineRemoval: boolean;
  readonly visibilitySampleStepPx: number;
  readonly depthBias: number;
  readonly minSegmentLengthPx: number;
}

const OCCLUSION_GRID_RES = 32;
const HLR_BINARY_SEARCH_ITERS = 6;
const ORTHO_RAY_BACK_OFFSET = 500;
/** Möller–Trumbore 바리센트릭 허용오차(`1e-5`)보다 넉넉한 보수적 3D AABB 슬랩 여유. */
const AABB_SLAB_PAD = 1e-4;

/** 반복당 튜플/객체 할당을 없애는 재사용 스크래치 버퍼. */
const _clipT = new Float64Array(2);
const _proj0 = new Float64Array(4);
const _proj1 = new Float64Array(4);
const _sampleProj = new Float64Array(4);
const _visFlags = new Uint8Array(65);

interface PackedTriangleArrays {
  readonly verts: Float64Array;
  readonly worldAabb: Float64Array;
  readonly screenAabb: Float64Array;
  readonly count: number;
}

function packTrianglesFlat(triangles: readonly WorldTriangle[]): PackedTriangleArrays {
  const count = triangles.length;
  const verts = new Float64Array(count * 9);
  const worldAabb = new Float64Array(count * 6);
  const screenAabb = new Float64Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const tri = triangles[i]!;
    const v0x = tri.v0x;
    const v0y = tri.v0y;
    const v0z = tri.v0z;
    const v1x = tri.v1x;
    const v1y = tri.v1y;
    const v1z = tri.v1z;
    const v2x = tri.v2x;
    const v2y = tri.v2y;
    const v2z = tri.v2z;
    const vb = i * 9;
    verts[vb] = v0x;
    verts[vb + 1] = v0y;
    verts[vb + 2] = v0z;
    verts[vb + 3] = v1x;
    verts[vb + 4] = v1y;
    verts[vb + 5] = v1z;
    verts[vb + 6] = v2x;
    verts[vb + 7] = v2y;
    verts[vb + 8] = v2z;
    const wb = i * 6;
    worldAabb[wb] = (v0x < v1x ? (v0x < v2x ? v0x : v2x) : (v1x < v2x ? v1x : v2x)) - AABB_SLAB_PAD;
    worldAabb[wb + 1] = (v0x > v1x ? (v0x > v2x ? v0x : v2x) : (v1x > v2x ? v1x : v2x)) + AABB_SLAB_PAD;
    worldAabb[wb + 2] = (v0y < v1y ? (v0y < v2y ? v0y : v2y) : (v1y < v2y ? v1y : v2y)) - AABB_SLAB_PAD;
    worldAabb[wb + 3] = (v0y > v1y ? (v0y > v2y ? v0y : v2y) : (v1y > v2y ? v1y : v2y)) + AABB_SLAB_PAD;
    worldAabb[wb + 4] = (v0z < v1z ? (v0z < v2z ? v0z : v2z) : (v1z < v2z ? v1z : v2z)) - AABB_SLAB_PAD;
    worldAabb[wb + 5] = (v0z > v1z ? (v0z > v2z ? v0z : v2z) : (v1z > v2z ? v1z : v2z)) + AABB_SLAB_PAD;
    const sb = i * 4;
    screenAabb[sb] = tri.screenMinX;
    screenAabb[sb + 1] = tri.screenMaxX;
    screenAabb[sb + 2] = tri.screenMinY;
    screenAabb[sb + 3] = tri.screenMaxY;
  }
  return { verts, worldAabb, screenAabb, count };
}

/** 단일 클립 평면 `d(t) = dA + t*(dB - dA) >= 0`에 대해 `[outT[0], outT[1]]`을 제자리 갱신한다. */
function clipPlaneInPlace(dA: number, dB: number, outT: Float64Array): boolean {
  if (dA < 0 && dB < 0) return false;
  if (dA >= 0 && dB >= 0) return true;
  const denom = dA - dB;
  if (Math.abs(denom) <= 1e-12) return true;
  const t = dA / denom;
  if (dA < 0) {
    if (t > outT[0]!) outT[0] = t;
  } else if (t < outT[1]!) {
    outT[1] = t;
  }
  return outT[0]! <= outT[1]!;
}

/** 튜플·평면 배열 할당 없이 3D 선분을 동차 클립 프러스텀에 클리핑한다. */
function clipSegmentToFrustumInto(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  vp: Float64Array,
  zeroToOne: boolean,
  outT: Float64Array,
): boolean {
  const vp0 = vp[0]!;
  const vp1 = vp[1]!;
  const vp2 = vp[2]!;
  const vp3 = vp[3]!;
  const vp4 = vp[4]!;
  const vp5 = vp[5]!;
  const vp6 = vp[6]!;
  const vp7 = vp[7]!;
  const vp8 = vp[8]!;
  const vp9 = vp[9]!;
  const vp10 = vp[10]!;
  const vp11 = vp[11]!;
  const vp12 = vp[12]!;
  const vp13 = vp[13]!;
  const vp14 = vp[14]!;
  const vp15 = vp[15]!;

  const cax = vp0 * ax + vp4 * ay + vp8 * az + vp12;
  const cay = vp1 * ax + vp5 * ay + vp9 * az + vp13;
  const caz = vp2 * ax + vp6 * ay + vp10 * az + vp14;
  const caw = vp3 * ax + vp7 * ay + vp11 * az + vp15;

  const cbx = vp0 * bx + vp4 * by + vp8 * bz + vp12;
  const cby = vp1 * bx + vp5 * by + vp9 * bz + vp13;
  const cbz = vp2 * bx + vp6 * by + vp10 * bz + vp14;
  const cbw = vp3 * bx + vp7 * by + vp11 * bz + vp15;

  outT[0] = 0;
  outT[1] = 1;
  if (!clipPlaneInPlace(caw - 1e-5, cbw - 1e-5, outT)) return false;
  if (!clipPlaneInPlace(caw + cax, cbw + cbx, outT)) return false;
  if (!clipPlaneInPlace(caw - cax, cbw - cbx, outT)) return false;
  if (!clipPlaneInPlace(caw + cay, cbw + cby, outT)) return false;
  if (!clipPlaneInPlace(caw - cay, cbw - cby, outT)) return false;
  if (!clipPlaneInPlace(zeroToOne ? caz : caw + caz, zeroToOne ? cbz : cbw + cbz, outT)) return false;
  if (!clipPlaneInPlace(caw - caz, cbw - cbz, outT)) return false;

  outT[0] = clamp01(outT[0]!);
  outT[1] = clamp01(outT[1]!);
  return true;
}

/** 객체 할당 없이 월드 점을 `[sx, sy, ndcZ, viewDepth]`로 투영해 `out`에 기록한다. */
function projectWorldPointInto(
  x: number,
  y: number,
  z: number,
  vp: Float64Array,
  viewMatrix: Float32Array | readonly number[],
  viewportWidth: number,
  viewportHeight: number,
  out: Float64Array,
): boolean {
  const cw = vp[3]! * x + vp[7]! * y + vp[11]! * z + vp[15]!;
  if (!Number.isFinite(cw) || cw <= 1e-6) return false;
  const invW = 1 / cw;
  const cx = vp[0]! * x + vp[4]! * y + vp[8]! * z + vp[12]!;
  const cy = vp[1]! * x + vp[5]! * y + vp[9]! * z + vp[13]!;
  const cz = vp[2]! * x + vp[6]! * y + vp[10]! * z + vp[14]!;
  const viewZ =
    (viewMatrix[2] ?? 0) * x +
    (viewMatrix[6] ?? 0) * y +
    (viewMatrix[10] ?? 0) * z +
    (viewMatrix[14] ?? 0);

  out[0] = (cx * invW * 0.5 + 0.5) * viewportWidth;
  out[1] = (0.5 - cy * invW * 0.5) * viewportHeight;
  out[2] = cz * invW;
  out[3] = viewZ < 0 ? -viewZ : 0;
  return true;
}

/** 3D 레이-AABB 슬랩 교차 브로드페이즈(축 평행·서브노멀 방향 포함, 거짓 거절 0건). */
export function rayIntersectsAabb(
  ox: number,
  oy: number,
  oz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  minDist: number,
  maxDist: number,
): boolean {
  let tMin = minDist;
  let tMax = maxDist;

  if (!Number.isFinite(invDx)) {
    if (ox < minX || ox > maxX) return false;
  } else {
    const tx0 = (minX - ox) * invDx;
    const tx1 = (maxX - ox) * invDx;
    const lo = tx0 < tx1 ? tx0 : tx1;
    const hi = tx0 < tx1 ? tx1 : tx0;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return false;
  }

  if (!Number.isFinite(invDy)) {
    if (oy < minY || oy > maxY) return false;
  } else {
    const ty0 = (minY - oy) * invDy;
    const ty1 = (maxY - oy) * invDy;
    const lo = ty0 < ty1 ? ty0 : ty1;
    const hi = ty0 < ty1 ? ty1 : ty0;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return false;
  }

  if (!Number.isFinite(invDz)) {
    if (oz < minZ || oz > maxZ) return false;
  } else {
    const tz0 = (minZ - oz) * invDz;
    const tz1 = (maxZ - oz) * invDz;
    const lo = tz0 < tz1 ? tz0 : tz1;
    const hi = tz0 < tz1 ? tz1 : tz0;
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return false;
  }

  return true;
}

export function buildOcclusionGrid(
  triangles: readonly WorldTriangle[],
  viewportWidth: number,
  viewportHeight: number,
): readonly (readonly number[])[] {
  const cells: number[][] = Array.from({ length: OCCLUSION_GRID_RES * OCCLUSION_GRID_RES }, () => []);
  const invW = OCCLUSION_GRID_RES / Math.max(1, viewportWidth);
  const invH = OCCLUSION_GRID_RES / Math.max(1, viewportHeight);

  for (const tri of triangles) {
    if (!tri.canOcclude) continue;
    const x0 = clamp(Math.floor(tri.screenMinX * invW), 0, OCCLUSION_GRID_RES - 1);
    const x1 = clamp(Math.floor(tri.screenMaxX * invW), 0, OCCLUSION_GRID_RES - 1);
    const y0 = clamp(Math.floor(tri.screenMinY * invH), 0, OCCLUSION_GRID_RES - 1);
    const y1 = clamp(Math.floor(tri.screenMaxY * invH), 0, OCCLUSION_GRID_RES - 1);
    for (let cy = y0; cy <= y1; cy += 1) {
      const rowOffset = cy * OCCLUSION_GRID_RES;
      for (let cx = x0; cx <= x1; cx += 1) {
        cells[rowOffset + cx]?.push(tri.id);
      }
    }
  }
  return cells;
}

function isOwnerTri(ownerTriIds: readonly number[], tid: number): boolean {
  for (let i = 0; i < ownerTriIds.length; i += 1) {
    if (ownerTriIds[i] === tid) return true;
  }
  return false;
}

function isWorldPointVisible(
  px: number,
  py: number,
  pz: number,
  screenX: number,
  screenY: number,
  ownerTriIds: readonly number[],
  packed: PackedTriangleArrays,
  grid: readonly (readonly number[])[],
  camBasis: CameraBasis,
  invViewportW: number,
  invViewportH: number,
  depthBias: number,
): boolean {
  const gx = clamp(Math.floor(screenX * invViewportW), 0, OCCLUSION_GRID_RES - 1);
  const gy = clamp(Math.floor(screenY * invViewportH), 0, OCCLUSION_GRID_RES - 1);
  const candidates = grid[gy * OCCLUSION_GRID_RES + gx];
  if (!candidates || candidates.length === 0) return true;

  let ox: number;
  let oy: number;
  let oz: number;
  let dx: number;
  let dy: number;
  let dz: number;
  let targetDist: number;

  if (camBasis.isOrthographic) {
    dx = camBasis.forward[0];
    dy = camBasis.forward[1];
    dz = camBasis.forward[2];
    ox = px - dx * ORTHO_RAY_BACK_OFFSET;
    oy = py - dy * ORTHO_RAY_BACK_OFFSET;
    oz = pz - dz * ORTHO_RAY_BACK_OFFSET;
    targetDist = ORTHO_RAY_BACK_OFFSET;
  } else {
    ox = camBasis.position[0];
    oy = camBasis.position[1];
    oz = camBasis.position[2];
    const rx = px - ox;
    const ry = py - oy;
    const rz = pz - oz;
    targetDist = Math.hypot(rx, ry, rz);
    if (targetDist <= 1e-6) return true;
    const invTarget = 1 / targetDist;
    dx = rx * invTarget;
    dy = ry * invTarget;
    dz = rz * invTarget;
  }

  const maxHitDist = targetDist - Math.max(depthBias, targetDist * 2.5e-4);
  if (maxHitDist <= 1e-5) return true;

  const invDx = 1 / dx;
  const invDy = 1 / dy;
  const invDz = 1 / dz;
  const verts = packed.verts;
  const worldAabb = packed.worldAabb;
  const screenAabb = packed.screenAabb;
  const triCount = packed.count;

  for (let i = 0; i < candidates.length; i += 1) {
    const tid = candidates[i]!;
    if (tid < 0 || tid >= triCount || isOwnerTri(ownerTriIds, tid)) continue;
    const sb = tid * 4;
    if (
      screenX < screenAabb[sb]! ||
      screenX > screenAabb[sb + 1]! ||
      screenY < screenAabb[sb + 2]! ||
      screenY > screenAabb[sb + 3]!
    ) {
      continue;
    }
    const wb = tid * 6;
    if (
      !rayIntersectsAabb(
        ox, oy, oz, invDx, invDy, invDz,
        worldAabb[wb]!, worldAabb[wb + 1]!,
        worldAabb[wb + 2]!, worldAabb[wb + 3]!,
        worldAabb[wb + 4]!, worldAabb[wb + 5]!,
        1e-5, maxHitDist,
      )
    ) {
      continue;
    }
    const vb = tid * 9;
    const hit = rayTriangleIntersect(
      ox, oy, oz, dx, dy, dz,
      verts[vb]!, verts[vb + 1]!, verts[vb + 2]!,
      verts[vb + 3]!, verts[vb + 4]!, verts[vb + 5]!,
      verts[vb + 6]!, verts[vb + 7]!, verts[vb + 8]!,
      1e-5,
      maxHitDist,
    );
    if (hit > 0) return false;
  }
  return true;
}

function testEdgePointAt(
  u: number,
  p0x: number,
  p0y: number,
  p0z: number,
  dpX: number,
  dpY: number,
  dpZ: number,
  ownerTriIds: readonly number[],
  packed: PackedTriangleArrays,
  grid: readonly (readonly number[])[],
  camBasis: CameraBasis,
  viewProj: Float64Array,
  viewMatrix: Float32Array | readonly number[],
  viewportWidth: number,
  viewportHeight: number,
  invViewportW: number,
  invViewportH: number,
  depthBias: number,
): boolean {
  const evalU = u <= 0.015 ? 0.015 : u >= 0.985 ? 0.985 : u;
  const wx = p0x + dpX * evalU;
  const wy = p0y + dpY * evalU;
  const wz = p0z + dpZ * evalU;
  if (!projectWorldPointInto(wx, wy, wz, viewProj, viewMatrix, viewportWidth, viewportHeight, _sampleProj)) {
    return false;
  }
  return isWorldPointVisible(
    wx, wy, wz, _sampleProj[0]!, _sampleProj[1]!, ownerTriIds, packed, grid,
    camBasis, invViewportW, invViewportH, depthBias,
  );
}

function refineVisibilityTransition(
  uVis: number,
  uOcc: number,
  p0x: number,
  p0y: number,
  p0z: number,
  dpX: number,
  dpY: number,
  dpZ: number,
  ownerTriIds: readonly number[],
  packed: PackedTriangleArrays,
  grid: readonly (readonly number[])[],
  camBasis: CameraBasis,
  viewProj: Float64Array,
  viewMatrix: Float32Array | readonly number[],
  viewportWidth: number,
  viewportHeight: number,
  invViewportW: number,
  invViewportH: number,
  depthBias: number,
): number {
  let vis = uVis;
  let occ = uOcc;
  for (let iter = 0; iter < HLR_BINARY_SEARCH_ITERS; iter += 1) {
    const mid = (vis + occ) * 0.5;
    if (
      testEdgePointAt(
        mid, p0x, p0y, p0z, dpX, dpY, dpZ, ownerTriIds, packed, grid,
        camBasis, viewProj, viewMatrix, viewportWidth, viewportHeight,
        invViewportW, invViewportH, depthBias,
      )
    ) {
      vis = mid;
    } else {
      occ = mid;
    }
  }
  return vis;
}

function tryEmitSubSegment(
  edge: FeatureEdgeCandidate,
  p0x: number,
  p0y: number,
  p0z: number,
  dpX: number,
  dpY: number,
  dpZ: number,
  uStart: number,
  uEnd: number,
  viewProj: Float64Array,
  viewMatrix: Float32Array | readonly number[],
  viewportWidth: number,
  viewportHeight: number,
  minSegmentLengthPx: number,
  segments: VisibleEdgeSegment[],
): boolean {
  const wx0 = p0x + dpX * uStart;
  const wy0 = p0y + dpY * uStart;
  const wz0 = p0z + dpZ * uStart;
  const wx1 = p0x + dpX * uEnd;
  const wy1 = p0y + dpY * uEnd;
  const wz1 = p0z + dpZ * uEnd;
  if (!projectWorldPointInto(wx0, wy0, wz0, viewProj, viewMatrix, viewportWidth, viewportHeight, _proj0)) {
    return false;
  }
  if (!projectWorldPointInto(wx1, wy1, wz1, viewProj, viewMatrix, viewportWidth, viewportHeight, _proj1)) {
    return false;
  }
  if (Math.hypot(_proj1[0]! - _proj0[0]!, _proj1[1]! - _proj0[1]!) < minSegmentLengthPx) {
    return false;
  }
  segments.push({
    kind: edge.kind,
    ax: wx0, ay: wy0, az: wz0,
    bx: wx1, by: wy1, bz: wz1,
    sax: _proj0[0]!, say: _proj0[1]!, saDepth: _proj0[3]!,
    sbx: _proj1[0]!, sby: _proj1[1]!, sbDepth: _proj1[3]!,
    avgNx: edge.avgNx, avgNy: edge.avgNy, avgNz: edge.avgNz,
    dihedralAngleDeg: edge.dihedralAngleDeg,
  });
  return true;
}

export function extractVisibleSegments(
  edges: readonly FeatureEdgeCandidate[],
  triangles: readonly WorldTriangle[],
  gridOrLazy: readonly (readonly number[])[] | (() => readonly (readonly number[])[]),
  camera: CameraProjectionInput,
  camBasis: CameraBasis,
  viewProj: Float64Array,
  ndcDepthRange: NdcDepthRange,
  opts: HlrVisibilityOptions,
): { readonly segments: readonly VisibleEdgeSegment[]; readonly occludedCount: number } {
  const accelerated = tryWasmHlrExtractVisibleSegments(
    edges, triangles, camera, camBasis, viewProj, ndcDepthRange, opts,
  );
  if (accelerated) return accelerated;

  const grid = typeof gridOrLazy === "function" ? gridOrLazy() : gridOrLazy;
  const packed = opts.hiddenLineRemoval ? packTrianglesFlat(triangles) : null;
  const segments: VisibleEdgeSegment[] = [];
  let occludedCount = 0;

  const vw = camera.viewportWidth;
  const vh = camera.viewportHeight;
  const vm = camera.viewMatrix;
  const zeroToOne = ndcDepthRange === "zero-to-one";
  const invViewportW = OCCLUSION_GRID_RES / Math.max(1, vw);
  const invViewportH = OCCLUSION_GRID_RES / Math.max(1, vh);
  const minSegLen = opts.minSegmentLengthPx;
  const depthBias = opts.depthBias;
  const sampleStep = opts.visibilitySampleStepPx;

  for (let ei = 0; ei < edges.length; ei += 1) {
    const edge = edges[ei]!;
    if (!clipSegmentToFrustumInto(edge.ax, edge.ay, edge.az, edge.bx, edge.by, edge.bz, viewProj, zeroToOne, _clipT)) {
      continue;
    }
    const t0 = _clipT[0]!;
    const t1 = _clipT[1]!;
    if (t1 - t0 < 1e-6) continue;

    const ex = edge.bx - edge.ax;
    const ey = edge.by - edge.ay;
    const ez = edge.bz - edge.az;
    const p0x = edge.ax + ex * t0;
    const p0y = edge.ay + ey * t0;
    const p0z = edge.az + ez * t0;
    const p1x = edge.ax + ex * t1;
    const p1y = edge.ay + ey * t1;
    const p1z = edge.az + ez * t1;

    if (!projectWorldPointInto(p0x, p0y, p0z, viewProj, vm, vw, vh, _proj0)) continue;
    if (!projectWorldPointInto(p1x, p1y, p1z, viewProj, vm, vw, vh, _proj1)) continue;

    const screenLen = Math.hypot(_proj1[0]! - _proj0[0]!, _proj1[1]! - _proj0[1]!);
    if (screenLen < minSegLen) continue;

    const dpX = p1x - p0x;
    const dpY = p1y - p0y;
    const dpZ = p1z - p0z;

    if (!opts.hiddenLineRemoval || !packed) {
      tryEmitSubSegment(edge, p0x, p0y, p0z, dpX, dpY, dpZ, 0, 1, viewProj, vm, vw, vh, minSegLen, segments);
      continue;
    }

    const steps = clamp(Math.ceil(screenLen / sampleStep), 4, 64);
    const invSteps = 1 / steps;
    for (let k = 0; k <= steps; k += 1) {
      _visFlags[k] = testEdgePointAt(
        k * invSteps, p0x, p0y, p0z, dpX, dpY, dpZ, edge.ownerTriIds, packed, grid,
        camBasis, viewProj, vm, vw, vh, invViewportW, invViewportH, depthBias,
      ) ? 1 : 0;
    }

    let emittedAny = false;
    let runStartU = -1;
    for (let k = 0; k <= steps; k += 1) {
      const curVis = _visFlags[k] === 1;
      const u = k * invSteps;
      if (curVis && runStartU < 0) {
        runStartU = k === 0
          ? 0
          : refineVisibilityTransition(
              u, (k - 1) * invSteps, p0x, p0y, p0z, dpX, dpY, dpZ, edge.ownerTriIds,
              packed, grid, camBasis, viewProj, vm, vw, vh, invViewportW, invViewportH, depthBias,
            );
      } else if (!curVis && runStartU >= 0) {
        const endU = refineVisibilityTransition(
          (k - 1) * invSteps, u, p0x, p0y, p0z, dpX, dpY, dpZ, edge.ownerTriIds,
          packed, grid, camBasis, viewProj, vm, vw, vh, invViewportW, invViewportH, depthBias,
        );
        if (tryEmitSubSegment(edge, p0x, p0y, p0z, dpX, dpY, dpZ, runStartU, endU, viewProj, vm, vw, vh, minSegLen, segments)) {
          emittedAny = true;
        }
        runStartU = -1;
      }
    }
    if (
      runStartU >= 0 &&
      tryEmitSubSegment(edge, p0x, p0y, p0z, dpX, dpY, dpZ, runStartU, 1, viewProj, vm, vw, vh, minSegLen, segments)
    ) {
      emittedAny = true;
    }
    if (!emittedAny) occludedCount += 1;
  }

  return { segments, occludedCount };
}
