/**
 * VRoid XWear · CC4 Conform Clothing 클린룸 — 3D 의상 버텍스 자동 컨폼,
 * 피부 충돌 밀어내기(Pushout) 및 대칭 언더메시 트리밍 엔진.
 *
 * - 기준 체형 대비 타깃 체형의 구간별(어깨·가슴·허리·골반·신장) 비율 편차를 의상 정점에 자동 컨폼
 * - 피부 관통 정점을 최근접 체형 표면 법선 밖으로 밀어내어 최소 여유 간격(`minClearanceMm`) 확보
 * - 의상 아래 가려지는 캐릭터 피부 삼각형을 대칭 브러시(`mirrorX`) 또는 자동 근접 가림으로 트리밍
 * - WASM64/WASM32 `scene3d-kernels` 준비 시 투명 가속하며, 미로딩 대규모 메시(`>= 4096` 쌍)에서도
 *   동일한 27셀 3D 공간 해시 격자로 O(N) 결정론 폴백을 수행한다.
 */

import {
  tryWasmBuildVrmUndermeshTrimMask,
  tryWasmConformVrmGarmentToBody,
  tryWasmResolveVrmGarmentSkinPushout,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-vrm-garment-ops";

export type Vec3Tuple = readonly [number, number, number];

export interface ConformMeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
}

export interface BodyZoneFitProfile {
  readonly heightScale: number;
  readonly shoulderWidthScale: number;
  readonly chestDepthScale: number;
  readonly waistWidthScale: number;
  readonly hipWidthScale: number;
}

export interface GarmentConformOptions {
  /** 의상이 피부 표면 바깥에 유지해야 할 최소 여유 두께(mm). */
  readonly minClearanceMm: number;
  /** 피부 밀어내기 후 스파이크 방지를 위한 완화 패스 반복 수. */
  readonly pushoutIterations: number;
  /** 피부 관통 검출 최대 반경(m). */
  readonly collisionSearchRadiusM: number;
}

export interface GarmentConformResult {
  readonly positions: Float32Array;
  readonly initialPenetrationCount: number;
  readonly remainingPenetrationCount: number;
  readonly maxPushoutMm: number;
}

export interface UnderMeshTrimMask {
  readonly vertexCount: number;
  /** `1`이면 의상에 가려져 렌더링에서 제외(트리밍), `0`이면 표시 유지. */
  readonly hiddenFlags: Uint8Array;
}

export const NEUTRAL_BODY_ZONE_PROFILE: BodyZoneFitProfile = Object.freeze({
  heightScale: 1,
  shoulderWidthScale: 1,
  chestDepthScale: 1,
  waistWidthScale: 1,
  hipWidthScale: 1,
});

export const DEFAULT_GARMENT_CONFORM_OPTIONS: GarmentConformOptions = Object.freeze({
  minClearanceMm: 3.5,
  pushoutIterations: 2,
  collisionSearchRadiusM: 0.12,
});

const MM_TO_M = 0.001;
const JS_SPATIAL_GRID_PAIR_THRESHOLD = 4096;
const CELL_COORD_LIMIT = 1_073_741_824; // 2^30
const CELL_MARGIN_RATIO = 1.0001;
const CELL_PRUNE_EPS_RATIO = 1e-5;
const MIN_HASH_BUCKETS = 64;
const MAX_HASH_BUCKETS = 65_536;

/** 중심 셀 우선(맨해튼 거리 0 -> 1 -> 2 -> 3) 27개 이웃 셀 오프셋(flat 3-튜플). */
const NEIGHBOR_OFFSETS_27 = new Int8Array([
  0, 0, 0,
  -1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1,
  -1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0,
  -1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0, 1,
  0, -1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1,
  -1, -1, -1, -1, -1, 1, -1, 1, -1, -1, 1, 1,
  1, -1, -1, 1, -1, 1, 1, 1, -1, 1, 1, 1,
]);

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function gaussianWeight(value: number, center: number, sigma: number): number {
  const d = (value - center) / Math.max(1e-4, sigma);
  return Math.exp(-0.5 * d * d);
}

function hashCell3d(ix: number, iy: number, iz: number): number {
  let h = (
    Math.imul(ix | 0, 73_856_093)
    ^ Math.imul(iy | 0, 19_349_663)
    ^ Math.imul(iz | 0, 83_492_791)
  ) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x045d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function nextPow2Clamped(target: number): number {
  let size = MIN_HASH_BUCKETS;
  const clamped = Math.min(MAX_HASH_BUCKETS, Math.max(MIN_HASH_BUCKETS, target));
  while (size < clamped && size < MAX_HASH_BUCKETS) size <<= 1;
  return size;
}

interface JsSpatialHashGrid {
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly pruneMargin: number;
  readonly bucketMask: number;
  readonly offsets: Uint32Array;
  readonly gridX: Float32Array;
  readonly gridY: Float32Array;
  readonly gridZ: Float32Array;
  readonly gridIdx3: Uint32Array;
  readonly overflowX: number[];
  readonly overflowY: number[];
  readonly overflowZ: number[];
  readonly overflowIdx3: number[];
}

function buildJsSpatialHashGrid(positions: Float32Array, vertCount: number, searchRadiusM: number): JsSpatialHashGrid {
  const cellSize = searchRadiusM * CELL_MARGIN_RATIO;
  const invRaw = Number.isFinite(cellSize) && cellSize > 0 ? 1 / cellSize : 0;
  const invCellSize = Number.isFinite(invRaw) ? invRaw : 0;
  const pruneMargin = Number.isFinite(cellSize) ? cellSize * CELL_PRUNE_EPS_RATIO : 0;
  const tableSize = nextPow2Clamped(vertCount * 2);
  const bucketMask = tableSize - 1;

  const counts = new Uint32Array(tableSize);
  const overflowX: number[] = [];
  const overflowY: number[] = [];
  const overflowZ: number[] = [];
  const overflowIdx3: number[] = [];
  let gridCount = 0;

  for (let v = 0; v < vertCount; v += 1) {
    const v3 = v * 3;
    const x = positions[v3]!;
    const y = positions[v3 + 1]!;
    const z = positions[v3 + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const sx = x * invCellSize;
    const sy = y * invCellSize;
    const sz = z * invCellSize;
    if (
      invCellSize === 0
      || (
        Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)
        && Math.abs(sx) < CELL_COORD_LIMIT && Math.abs(sy) < CELL_COORD_LIMIT && Math.abs(sz) < CELL_COORD_LIMIT
      )
    ) {
      const ix = invCellSize === 0 ? 0 : Math.floor(sx);
      const iy = invCellSize === 0 ? 0 : Math.floor(sy);
      const iz = invCellSize === 0 ? 0 : Math.floor(sz);
      counts[hashCell3d(ix, iy, iz) & bucketMask]! += 1;
      gridCount += 1;
    } else {
      overflowX.push(x);
      overflowY.push(y);
      overflowZ.push(z);
      overflowIdx3.push(v3);
    }
  }

  const offsets = new Uint32Array(tableSize + 1);
  let running = 0;
  for (let i = 0; i < tableSize; i += 1) {
    offsets[i] = running;
    running += counts[i]!;
  }
  offsets[tableSize] = running;

  const cursor = new Uint32Array(offsets.subarray(0, tableSize));
  const gridX = new Float32Array(gridCount);
  const gridY = new Float32Array(gridCount);
  const gridZ = new Float32Array(gridCount);
  const gridIdx3 = new Uint32Array(gridCount);

  for (let v = 0; v < vertCount; v += 1) {
    const v3 = v * 3;
    const x = positions[v3]!;
    const y = positions[v3 + 1]!;
    const z = positions[v3 + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const sx = x * invCellSize;
    const sy = y * invCellSize;
    const sz = z * invCellSize;
    if (
      invCellSize === 0
      || (
        Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)
        && Math.abs(sx) < CELL_COORD_LIMIT && Math.abs(sy) < CELL_COORD_LIMIT && Math.abs(sz) < CELL_COORD_LIMIT
      )
    ) {
      const ix = invCellSize === 0 ? 0 : Math.floor(sx);
      const iy = invCellSize === 0 ? 0 : Math.floor(sy);
      const iz = invCellSize === 0 ? 0 : Math.floor(sz);
      const b = hashCell3d(ix, iy, iz) & bucketMask;
      const dst = cursor[b]!;
      cursor[b] = dst + 1;
      gridX[dst] = x;
      gridY[dst] = y;
      gridZ[dst] = z;
      gridIdx3[dst] = v3;
    }
  }

  return {
    cellSize,
    invCellSize,
    pruneMargin,
    bucketMask,
    offsets,
    gridX,
    gridY,
    gridZ,
    gridIdx3,
    overflowX,
    overflowY,
    overflowZ,
    overflowIdx3,
  };
}

function axisMinDist(q: number, c: number, offset: number, cellSize: number, pruneMargin: number): number {
  if (offset === 0) return 0;
  const raw = offset < 0 ? q - c * cellSize : (c + 1) * cellSize - q;
  const d = raw - pruneMargin;
  return d > 0 ? d : 0;
}

function findNearestBodyIdx3InGrid(
  grid: JsSpatialHashGrid,
  gx: number,
  gy: number,
  gz: number,
  maxRadiusSq: number,
  visitedBuckets: Uint32Array,
): number {
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(gz)) return -1;
  let bestDistSq = maxRadiusSq;
  let bestBodyIdx3 = -1;

  const { cellSize, invCellSize, pruneMargin, bucketMask, offsets, gridX, gridY, gridZ, gridIdx3 } = grid;
  const scanRange = (start: number, end: number) => {
    for (let k = start; k < end; k += 1) {
      const dx = gx - gridX[k]!;
      const dy = gy - gridY[k]!;
      const dz = gz - gridZ[k]!;
      const dSq = dx * dx + dy * dy + dz * dz;
      const b3 = gridIdx3[k]!;
      if (dSq < bestDistSq || (bestBodyIdx3 >= 0 && dSq === bestDistSq && b3 < bestBodyIdx3)) {
        bestDistSq = dSq;
        bestBodyIdx3 = b3;
      }
    }
  };

  const sx = gx * invCellSize;
  const sy = gy * invCellSize;
  const sz = gz * invCellSize;
  if (
    invCellSize === 0
    || (
      Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)
      && Math.abs(sx) < CELL_COORD_LIMIT && Math.abs(sy) < CELL_COORD_LIMIT && Math.abs(sz) < CELL_COORD_LIMIT
    )
  ) {
    const cx = invCellSize === 0 ? 0 : Math.floor(sx);
    const cy = invCellSize === 0 ? 0 : Math.floor(sy);
    const cz = invCellSize === 0 ? 0 : Math.floor(sz);
    let visitedLen = 0;
    for (let n = 0; n < 81; n += 3) {
      const ox = NEIGHBOR_OFFSETS_27[n]!;
      const oy = NEIGHBOR_OFFSETS_27[n + 1]!;
      const oz = NEIGHBOR_OFFSETS_27[n + 2]!;
      if ((ox !== 0 || oy !== 0 || oz !== 0) && invCellSize !== 0) {
        const dxMin = axisMinDist(gx, cx, ox, cellSize, pruneMargin);
        const dyMin = axisMinDist(gy, cy, oy, cellSize, pruneMargin);
        const dzMin = axisMinDist(gz, cz, oz, cellSize, pruneMargin);
        if (dxMin * dxMin + dyMin * dyMin + dzMin * dzMin > bestDistSq) continue;
      }
      const bucket = hashCell3d(cx + ox, cy + oy, cz + oz) & bucketMask;
      const start = offsets[bucket]!;
      const end = offsets[bucket + 1]!;
      if (start === end) continue;
      let dup = false;
      for (let v = 0; v < visitedLen; v += 1) {
        if (visitedBuckets[v] === bucket) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      visitedBuckets[visitedLen] = bucket;
      visitedLen += 1;
      scanRange(start, end);
    }
  } else {
    scanRange(0, gridIdx3.length);
  }

  for (let k = 0; k < grid.overflowIdx3.length; k += 1) {
    const dx = gx - grid.overflowX[k]!;
    const dy = gy - grid.overflowY[k]!;
    const dz = gz - grid.overflowZ[k]!;
    const dSq = dx * dx + dy * dy + dz * dz;
    const b3 = grid.overflowIdx3[k]!;
    if (dSq < bestDistSq || (bestBodyIdx3 >= 0 && dSq === bestDistSq && b3 < bestBodyIdx3)) {
      bestDistSq = dSq;
      bestBodyIdx3 = b3;
    }
  }

  return bestBodyIdx3;
}

function isBodyCoveredInGrid(
  grid: JsSpatialHashGrid,
  bx: number,
  by: number,
  bz: number,
  nx: number,
  ny: number,
  nz: number,
  radiusSq: number,
  visitedBuckets: Uint32Array,
): boolean {
  if (!Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz)) return false;
  const { cellSize, invCellSize, pruneMargin, bucketMask, offsets, gridX, gridY, gridZ } = grid;
  const scanRange = (start: number, end: number): boolean => {
    for (let k = start; k < end; k += 1) {
      const dx = gridX[k]! - bx;
      const dy = gridY[k]! - by;
      const dz = gridZ[k]! - bz;
      if (dx * dx + dy * dy + dz * dz <= radiusSq && dx * nx + dy * ny + dz * nz >= -0.005) {
        return true;
      }
    }
    return false;
  };

  const sx = bx * invCellSize;
  const sy = by * invCellSize;
  const sz = bz * invCellSize;
  if (
    invCellSize === 0
    || (
      Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)
      && Math.abs(sx) < CELL_COORD_LIMIT && Math.abs(sy) < CELL_COORD_LIMIT && Math.abs(sz) < CELL_COORD_LIMIT
    )
  ) {
    const cx = invCellSize === 0 ? 0 : Math.floor(sx);
    const cy = invCellSize === 0 ? 0 : Math.floor(sy);
    const cz = invCellSize === 0 ? 0 : Math.floor(sz);
    let visitedLen = 0;
    for (let n = 0; n < 81; n += 3) {
      const ox = NEIGHBOR_OFFSETS_27[n]!;
      const oy = NEIGHBOR_OFFSETS_27[n + 1]!;
      const oz = NEIGHBOR_OFFSETS_27[n + 2]!;
      if ((ox !== 0 || oy !== 0 || oz !== 0) && invCellSize !== 0) {
        const dxMin = axisMinDist(bx, cx, ox, cellSize, pruneMargin);
        const dyMin = axisMinDist(by, cy, oy, cellSize, pruneMargin);
        const dzMin = axisMinDist(bz, cz, oz, cellSize, pruneMargin);
        if (dxMin * dxMin + dyMin * dyMin + dzMin * dzMin > radiusSq) continue;
      }
      const bucket = hashCell3d(cx + ox, cy + oy, cz + oz) & bucketMask;
      const start = offsets[bucket]!;
      const end = offsets[bucket + 1]!;
      if (start === end) continue;
      let dup = false;
      for (let v = 0; v < visitedLen; v += 1) {
        if (visitedBuckets[v] === bucket) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      visitedBuckets[visitedLen] = bucket;
      visitedLen += 1;
      if (scanRange(start, end)) return true;
    }
  } else if (scanRange(0, gridX.length)) {
    return true;
  }

  for (let k = 0; k < grid.overflowX.length; k += 1) {
    const dx = grid.overflowX[k]! - bx;
    const dy = grid.overflowY[k]! - by;
    const dz = grid.overflowZ[k]! - bz;
    if (dx * dx + dy * dy + dz * dz <= radiusSq && dx * nx + dy * ny + dz * nz >= -0.005) {
      return true;
    }
  }
  return false;
}

/**
 * 1단계: 타깃 체형 비율(어깨·가슴·허리·골반·신장)을 의상 정점에 매끄럽게 자동 컨폼한다.
 */
export function conformGarmentVerticesToBodyProfile(
  garmentPositions: Float32Array,
  targetProfile: BodyZoneFitProfile,
  referenceHeightM = 1.7,
): Float32Array {
  const wasmOut = tryWasmConformVrmGarmentToBody(garmentPositions, targetProfile, referenceHeightM);
  if (wasmOut !== null) return wasmOut;

  const out = new Float32Array(garmentPositions.length);
  const hScale = clamp(targetProfile.heightScale, 0.65, 1.35);
  const shScale = clamp(targetProfile.shoulderWidthScale, 0.75, 1.35);
  const chScale = clamp(targetProfile.chestDepthScale, 0.75, 1.35);
  const waScale = clamp(targetProfile.waistWidthScale, 0.75, 1.35);
  const hiScale = clamp(targetProfile.hipWidthScale, 0.75, 1.35);
  const safeRefH = Math.max(0.5, referenceHeightM);

  for (let i = 0; i < garmentPositions.length; i += 3) {
    const x = garmentPositions[i]!;
    const y = garmentPositions[i + 1]!;
    const z = garmentPositions[i + 2]!;
    const normY = clamp(y / safeRefH, 0, 1);

    const wShoulder = gaussianWeight(normY, 0.81, 0.1);
    const wChest = gaussianWeight(normY, 0.72, 0.1);
    const wWaist = gaussianWeight(normY, 0.61, 0.08);
    const wHip = gaussianWeight(normY, 0.51, 0.1);

    const scaleX =
      1
      + (shScale - 1) * wShoulder
      + (waScale - 1) * wWaist
      + (hiScale - 1) * wHip;
    const scaleZ =
      1
      + (chScale - 1) * wChest
      + (waScale - 1) * wWaist * 0.7
      + (hiScale - 1) * wHip * 0.8;

    out[i] = x * scaleX;
    out[i + 1] = y * hScale;
    out[i + 2] = z * scaleZ;
  }
  return out;
}

/**
 * 2단계: 타깃 캐릭터 피부 메시와의 관통 정점을 검출해 최소 여유 간격(`minClearanceMm`) 밖으로 밀어낸다.
 */
export function resolveGarmentSkinPushout(
  garmentPositions: Float32Array,
  bodyMesh: ConformMeshData,
  options: GarmentConformOptions = DEFAULT_GARMENT_CONFORM_OPTIONS,
): GarmentConformResult {
  const bodyPos = bodyMesh.positions;
  const bodyNorm = bodyMesh.normals;
  const bodyVertCount = Math.floor(bodyPos.length / 3);
  if (bodyVertCount === 0) {
    return {
      positions: new Float32Array(garmentPositions),
      initialPenetrationCount: 0,
      remainingPenetrationCount: 0,
      maxPushoutMm: 0,
    };
  }

  const wasmOut = tryWasmResolveVrmGarmentSkinPushout(garmentPositions, bodyPos, bodyNorm, options);
  if (wasmOut !== null) return wasmOut;

  const out = new Float32Array(garmentPositions);
  const garmentVertCount = Math.floor(out.length / 3);
  const clearanceM = Math.max(0.0005, options.minClearanceMm * MM_TO_M);
  const searchRadiusM = Math.max(0.01, options.collisionSearchRadiusM);
  const maxRadiusSq = searchRadiusM ** 2;
  const iterations = Math.max(1, Math.min(6, Math.floor(options.pushoutIterations)));

  const useGrid = bodyVertCount * garmentVertCount >= JS_SPATIAL_GRID_PAIR_THRESHOLD;
  const grid = useGrid ? buildJsSpatialHashGrid(bodyPos, bodyVertCount, searchRadiusM) : null;
  const visitedBuckets = useGrid ? new Uint32Array(27) : null;

  let initialPenetrationCount = 0;
  let maxPushoutM = 0;

  const evaluatePenetration = (gIdx: number) => {
    const gx = out[gIdx]!;
    const gy = out[gIdx + 1]!;
    const gz = out[gIdx + 2]!;

    let bestBodyIdx = -1;
    if (grid && visitedBuckets) {
      bestBodyIdx = findNearestBodyIdx3InGrid(grid, gx, gy, gz, maxRadiusSq, visitedBuckets);
    } else {
      let bestDistSq = maxRadiusSq;
      for (let b = 0; b < bodyVertCount; b += 1) {
        const b3 = b * 3;
        const dx = gx - bodyPos[b3]!;
        const dy = gy - bodyPos[b3 + 1]!;
        const dz = gz - bodyPos[b3 + 2]!;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestBodyIdx = b3;
        }
      }
    }
    if (bestBodyIdx < 0) return null;

    const nx = bodyNorm[bestBodyIdx]!;
    const ny = bodyNorm[bestBodyIdx + 1]!;
    const nz = bodyNorm[bestBodyIdx + 2]!;
    const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!Number.isFinite(nLen) || nLen <= 1e-8) return null;
    const invN = 1 / nLen;
    const unx = nx * invN;
    const uny = ny * invN;
    const unz = nz * invN;

    const signedDist =
      (gx - bodyPos[bestBodyIdx]!) * unx
      + (gy - bodyPos[bestBodyIdx + 1]!) * uny
      + (gz - bodyPos[bestBodyIdx + 2]!) * unz;

    return { signedDist, unx, uny, unz };
  };

  for (let iter = 0; iter < iterations; iter += 1) {
    for (let g = 0; g < out.length; g += 3) {
      const hit = evaluatePenetration(g);
      if (!hit) continue;
      if (hit.signedDist < clearanceM) {
        if (iter === 0) initialPenetrationCount += 1;
        const push = clearanceM - hit.signedDist;
        out[g] = out[g]! + hit.unx * push;
        out[g + 1] = out[g + 1]! + hit.uny * push;
        out[g + 2] = out[g + 2]! + hit.unz * push;
        if (push > maxPushoutM) maxPushoutM = push;
      }
    }
  }

  let remainingPenetrationCount = 0;
  for (let g = 0; g < out.length; g += 3) {
    const hit = evaluatePenetration(g);
    if (hit && hit.signedDist < clearanceM - 1e-4) {
      remainingPenetrationCount += 1;
    }
  }

  return {
    positions: out,
    initialPenetrationCount,
    remainingPenetrationCount,
    maxPushoutMm: maxPushoutM / MM_TO_M,
  };
}

/** 의상 정점과 근접·덮인 캐릭터 피부 정점을 자동 탐지해 초기 언더메시 트리밍 마스크를 생성한다. */
export function createAutoUnderMeshTrimMask(
  bodyMesh: ConformMeshData,
  garmentPositions: Float32Array,
  coverRadiusM = 0.045,
): UnderMeshTrimMask {
  const bodyVertCount = Math.floor(bodyMesh.positions.length / 3);
  const gVertCount = Math.floor(garmentPositions.length / 3);
  if (bodyVertCount === 0 || gVertCount === 0) {
    return { vertexCount: bodyVertCount, hiddenFlags: new Uint8Array(bodyVertCount) };
  }

  const wasmFlags = tryWasmBuildVrmUndermeshTrimMask(
    bodyMesh.positions,
    bodyMesh.normals,
    garmentPositions,
    coverRadiusM,
  );
  if (wasmFlags !== null) {
    return { vertexCount: bodyVertCount, hiddenFlags: wasmFlags };
  }

  const hiddenFlags = new Uint8Array(bodyVertCount);
  const radius = Math.max(0.005, coverRadiusM);
  const radiusSq = radius ** 2;

  if (bodyVertCount * gVertCount >= JS_SPATIAL_GRID_PAIR_THRESHOLD) {
    const grid = buildJsSpatialHashGrid(garmentPositions, gVertCount, radius);
    const visitedBuckets = new Uint32Array(27);
    for (let b = 0; b < bodyVertCount; b += 1) {
      const b3 = b * 3;
      if (
        isBodyCoveredInGrid(
          grid,
          bodyMesh.positions[b3]!,
          bodyMesh.positions[b3 + 1]!,
          bodyMesh.positions[b3 + 2]!,
          bodyMesh.normals[b3]!,
          bodyMesh.normals[b3 + 1]!,
          bodyMesh.normals[b3 + 2]!,
          radiusSq,
          visitedBuckets,
        )
      ) {
        hiddenFlags[b] = 1;
      }
    }
    return { vertexCount: bodyVertCount, hiddenFlags };
  }

  for (let b = 0; b < bodyVertCount; b += 1) {
    const b3 = b * 3;
    const bx = bodyMesh.positions[b3]!;
    const by = bodyMesh.positions[b3 + 1]!;
    const bz = bodyMesh.positions[b3 + 2]!;
    const nx = bodyMesh.normals[b3]!;
    const ny = bodyMesh.normals[b3 + 1]!;
    const nz = bodyMesh.normals[b3 + 2]!;

    for (let g = 0; g < gVertCount; g += 1) {
      const g3 = g * 3;
      const dx = garmentPositions[g3]! - bx;
      const dy = garmentPositions[g3 + 1]! - by;
      const dz = garmentPositions[g3 + 2]! - bz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq <= radiusSq && dx * nx + dy * ny + dz * nz >= -0.005) {
        hiddenFlags[b] = 1;
        break;
      }
    }
  }

  return { vertexCount: bodyVertCount, hiddenFlags };
}

/**
 * VRoid Dress-up 스타일 대칭 브러시(`mirrorX`)로 언더메시 트리밍 마스크를 칠하거나 지운다.
 */
export function paintUnderMeshTrimBrush(
  mask: UnderMeshTrimMask,
  bodyPositions: Float32Array,
  brushCenter: Vec3Tuple,
  brushRadiusM: number,
  action: "hide" | "reveal",
  mirrorX = true,
): UnderMeshTrimMask {
  const nextFlags = new Uint8Array(mask.hiddenFlags);
  const rSq = Math.max(0.002, brushRadiusM) ** 2;
  const flagValue = action === "hide" ? 1 : 0;

  const paintAt = (cx: number, cy: number, cz: number) => {
    for (let v = 0; v < mask.vertexCount; v += 1) {
      const v3 = v * 3;
      const dx = bodyPositions[v3]! - cx;
      const dy = bodyPositions[v3 + 1]! - cy;
      const dz = bodyPositions[v3 + 2]! - cz;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        nextFlags[v] = flagValue;
      }
    }
  };

  paintAt(brushCenter[0], brushCenter[1], brushCenter[2]);
  if (mirrorX) {
    paintAt(-brushCenter[0], brushCenter[1], brushCenter[2]);
  }
  return { vertexCount: mask.vertexCount, hiddenFlags: nextFlags };
}

/** 트리밍 마스크의 모든 꼭짓점이 숨김(`1`)인 피부 삼각형을 제거한 새 인덱스 버퍼를 반환한다. */
export function applyUnderMeshTrimToIndices(
  bodyIndices: Uint16Array | Uint32Array,
  mask: UnderMeshTrimMask,
): Uint32Array {
  const kept: number[] = [];
  for (let i = 0; i < bodyIndices.length; i += 3) {
    const a = bodyIndices[i]!;
    const b = bodyIndices[i + 1]!;
    const c = bodyIndices[i + 2]!;
    if (mask.hiddenFlags[a] === 1 && mask.hiddenFlags[b] === 1 && mask.hiddenFlags[c] === 1) {
      continue;
    }
    kept.push(a, b, c);
  }
  return new Uint32Array(kept);
}
