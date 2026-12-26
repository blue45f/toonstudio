/**
 * 3D 배경(BG3D) SAH Flat-BVH TS 레퍼런스 빌더·레이캐스터 및
 * 커널당 최대 16개 LRU 상주 WASM 아레나 슬롯 캐시.
 *
 * - `Scene3dFlatBvh`의 `nodesBounds`·`nodesMeta`·`primIndices`는 불변(immutable)으로 간주한다.
 * - 캐시 상한 초과 시 가장 오래 사용하지 않은 항목의 5개 슬롯을 즉시 `.release()`한다.
 */

import type { Vec3Tuple } from "../wasm64/procedural-pbr-frustum-culler/webgpu-gi-bvh-types-wgsl";
import type {
  Scene3dBvhRaycastResult,
  Scene3dFlatBvh,
  Scene3dRawWasmFn,
  Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-persistent-arena";

const BVH_LEAF_BIT = 0x8000_0000;
const BVH_SAH_BINS = 8;
const BVH_LEAF_MAX_PRIMS = 4;
const BVH_MAX_STACK = 64;

type Box6 = [number, number, number, number, number, number];
const emptyBox6 = (): Box6 => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

function halfSurfaceArea(b: Box6): number {
  const ex = Math.max(0, b[3] - b[0]);
  const ey = Math.max(0, b[4] - b[1]);
  const ez = Math.max(0, b[5] - b[2]);
  return ex * ey + ey * ez + ez * ex;
}

function mergeBox(dst: Box6, src: Box6): void {
  for (let a = 0; a < 3; a += 1) {
    dst[a] = Math.min(dst[a]!, src[a]!);
    dst[a + 3] = Math.max(dst[a + 3]!, src[a + 3]!);
  }
}

function growBoxFromSlice(box: Box6, src: Float32Array, off: number): void {
  for (let a = 0; a < 3; a += 1) {
    if (src[off + a]! < box[a]!) box[a] = src[off + a]!;
    if (src[off + 3 + a]! > box[a + 3]!) box[a + 3] = src[off + 3 + a]!;
  }
}

export function buildFlatBvh3dTsReference(primAabbs: Float32Array): Scene3dFlatBvh {
  const primCount = Math.floor(primAabbs.length / 6);
  if (primCount === 0) {
    return {
      nodesBounds: new Float32Array(0),
      nodesMeta: new Uint32Array(0),
      primIndices: new Uint32Array(0),
      nodeCount: 0,
      primCount: 0,
    };
  }
  const maxNodes = primCount * 2 - 1;
  const nodesBounds = new Float32Array(maxNodes * 6);
  const nodesMeta = new Uint32Array(maxNodes * 2);
  const primIndices = new Uint32Array(primCount);
  const centroids = new Float32Array(primCount * 3);
  for (let i = 0; i < primCount; i += 1) {
    primIndices[i] = i;
    const o = i * 6;
    centroids[i * 3] = (primAabbs[o]! + primAabbs[o + 3]!) * 0.5;
    centroids[i * 3 + 1] = (primAabbs[o + 1]! + primAabbs[o + 4]!) * 0.5;
    centroids[i * 3 + 2] = (primAabbs[o + 2]! + primAabbs[o + 5]!) * 0.5;
  }

  let nodeCount = 1;
  const stack: Array<readonly [number, number, number]> = [[0, 0, primCount]];
  while (stack.length > 0) {
    const [nodeIdx, start, end] = stack.pop()!;
    const count = end - start;
    const nBox = emptyBox6();
    const cBox = emptyBox6();
    for (let i = start; i < end; i += 1) {
      const p = primIndices[i]!;
      growBoxFromSlice(nBox, primAabbs, p * 6);
      for (let a = 0; a < 3; a += 1) {
        const cv = centroids[p * 3 + a]!;
        if (cv < cBox[a]!) cBox[a] = cv;
        if (cv > cBox[a + 3]!) cBox[a + 3] = cv;
      }
    }
    nodesBounds.set(nBox, nodeIdx * 6);
    const mo = nodeIdx * 2;
    if (count <= BVH_LEAF_MAX_PRIMS || nodeCount + 2 > maxNodes) {
      nodesMeta[mo] = start >>> 0;
      nodesMeta[mo + 1] = (BVH_LEAF_BIT | count) >>> 0;
      continue;
    }

    const parentArea = Math.max(1e-12, halfSurfaceArea(nBox));
    let bestCost = Infinity;
    let bestAxis = 0;
    let bestSplit = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const extent = cBox[axis + 3]! - cBox[axis]!;
      if (extent <= 1e-6 || !Number.isFinite(extent)) continue;
      const binCounts = new Uint32Array(BVH_SAH_BINS);
      const binBoxes = Array.from({ length: BVH_SAH_BINS }, emptyBox6);
      const scale = BVH_SAH_BINS / extent;
      for (let i = start; i < end; i += 1) {
        const p = primIndices[i]!;
        const bIdx = Math.max(0, Math.min(BVH_SAH_BINS - 1, Math.floor((centroids[p * 3 + axis]! - cBox[axis]!) * scale)));
        binCounts[bIdx] = (binCounts[bIdx] ?? 0) + 1;
        growBoxFromSlice(binBoxes[bIdx]!, primAabbs, p * 6);
      }
      const leftArea = new Float32Array(BVH_SAH_BINS - 1);
      const leftCnt = new Uint32Array(BVH_SAH_BINS - 1);
      const accL = emptyBox6();
      const accR = emptyBox6();
      let lSum = 0;
      let rSum = 0;
      for (let i = 0; i < BVH_SAH_BINS - 1; i += 1) {
        if (binCounts[i]! > 0) {
          mergeBox(accL, binBoxes[i]!);
          lSum += binCounts[i]!;
        }
        leftArea[i] = halfSurfaceArea(accL);
        leftCnt[i] = lSum;
      }
      for (let i = BVH_SAH_BINS - 2; i >= 0; i -= 1) {
        const rb = i + 1;
        if (binCounts[rb]! > 0) {
          mergeBox(accR, binBoxes[rb]!);
          rSum += binCounts[rb]!;
        }
        if (leftCnt[i]! > 0 && rSum > 0) {
          const cost = 0.5 + (leftArea[i]! * leftCnt[i]! + halfSurfaceArea(accR) * rSum) / parentArea;
          if (cost < bestCost) {
            bestCost = cost;
            bestAxis = axis;
            bestSplit = cBox[axis]! + extent * ((i + 1) / BVH_SAH_BINS);
          }
        }
      }
    }

    let mid = start + (count >> 1);
    if (Number.isFinite(bestCost)) {
      let i = start;
      let j = end;
      while (i < j) {
        if (centroids[primIndices[i]! * 3 + bestAxis]! < bestSplit) i += 1;
        else {
          j -= 1;
          const tmp = primIndices[i]!;
          primIndices[i] = primIndices[j]!;
          primIndices[j] = tmp;
        }
      }
      if (i > start && i < end) mid = i;
    }
    const leftIdx = nodeCount;
    const rightIdx = nodeCount + 1;
    nodeCount += 2;
    nodesMeta[mo] = leftIdx >>> 0;
    nodesMeta[mo + 1] = rightIdx >>> 0;
    stack.push([rightIdx, mid, end], [leftIdx, start, mid]);
  }
  return {
    nodesBounds: nodesBounds.slice(0, nodeCount * 6),
    nodesMeta: nodesMeta.slice(0, nodeCount * 2),
    primIndices,
    nodeCount,
    primCount,
  };
}

function rayAabbHitT(
  bounds: Float32Array,
  nodeIdx: number,
  origin: Vec3Tuple,
  dir: Vec3Tuple,
  tMin: number,
  tMax: number,
): number | null {
  const o = nodeIdx * 6;
  let tmin = tMin;
  let tmax = tMax;
  for (let a = 0; a < 3; a += 1) {
    const bmin = bounds[o + a]!;
    const bmax = bounds[o + 3 + a]!;
    const d = dir[a]!;
    if (Math.abs(d) <= 1e-12) {
      if (origin[a]! < bmin || origin[a]! > bmax) return null;
    } else {
      const invD = 1 / d;
      let t0 = (bmin - origin[a]!) * invD;
      let t1 = (bmax - origin[a]!) * invD;
      if (t0 > t1) {
        const tmp = t0;
        t0 = t1;
        t1 = tmp;
      }
      if (t0 > tmin) tmin = t0;
      if (t1 < tmax) tmax = t1;
      if (tmax < tmin) return null;
    }
  }
  return tmin;
}

export function raycastFlatBvh3dTsReference(
  bvh: Scene3dFlatBvh,
  rayOrigin: Vec3Tuple,
  rayDir: Vec3Tuple,
  tMin: number,
  tMax: number,
  maxHits: number,
): Scene3dBvhRaycastResult {
  if (bvh.nodeCount === 0 || maxHits <= 0 || rayAabbHitT(bvh.nodesBounds, 0, rayOrigin, rayDir, tMin, tMax) === null) {
    return { hitPrims: new Uint32Array(0), hitCount: 0, nodeCount: bvh.nodeCount };
  }
  const stack = new Uint32Array(BVH_MAX_STACK);
  let sp = 1;
  let hitCount = 0;
  const out = new Uint32Array(maxHits);
  while (sp > 0) {
    const nodeIdx = stack[--sp]!;
    const firstOrLeft = bvh.nodesMeta[nodeIdx * 2]!;
    const countOrRight = bvh.nodesMeta[nodeIdx * 2 + 1]!;
    if ((countOrRight & BVH_LEAF_BIT) !== 0) {
      const end = Math.min(bvh.primIndices.length, firstOrLeft + (countOrRight & ~BVH_LEAF_BIT));
      for (let i = firstOrLeft; i < end && hitCount < maxHits; i += 1) out[hitCount++] = bvh.primIndices[i]!;
    } else {
      const tl = firstOrLeft < bvh.nodeCount ? rayAabbHitT(bvh.nodesBounds, firstOrLeft, rayOrigin, rayDir, tMin, tMax) : null;
      const tr = countOrRight < bvh.nodeCount ? rayAabbHitT(bvh.nodesBounds, countOrRight, rayOrigin, rayDir, tMin, tMax) : null;
      if (tl !== null && tr !== null && sp + 2 <= BVH_MAX_STACK) {
        if (tl <= tr) {
          stack[sp++] = countOrRight;
          stack[sp++] = firstOrLeft;
        } else {
          stack[sp++] = firstOrLeft;
          stack[sp++] = countOrRight;
        }
      } else if (tl !== null && sp < BVH_MAX_STACK) stack[sp++] = firstOrLeft;
      else if (tr !== null && sp < BVH_MAX_STACK) stack[sp++] = countOrRight;
    }
  }
  return { hitPrims: out.slice(0, hitCount), hitCount, nodeCount: bvh.nodeCount };
}

interface PersistentBvhSlots {
  readonly nodesBounds: Scene3dArenaSlot<Float32Array>;
  readonly nodesMeta: Scene3dArenaSlot<Uint32Array>;
  readonly primIndices: Scene3dArenaSlot<Uint32Array>;
  readonly ray: Scene3dArenaSlot<Float32Array>;
  readonly outHits: Scene3dArenaSlot<Uint32Array>;
}

const BVH_ARENA_CACHE_MAX_ENTRIES = 16;
const bvhSlotsByKernel = new WeakMap<Scene3dWasmKernel, Map<Scene3dFlatBvh, PersistentBvhSlots>>();
const bvhArenaByKernel = new WeakMap<Scene3dWasmKernel, Scene3dPersistentArena>();
let nextBvhSlotId = 1;

function releaseBvhSlots(slots: PersistentBvhSlots): void {
  slots.nodesBounds.release();
  slots.nodesMeta.release();
  slots.primIndices.release();
  slots.ray.release();
  slots.outHits.release();
}

function getOrCreateBvhArena(kernel: Scene3dWasmKernel): Scene3dPersistentArena | null {
  const existing = bvhArenaByKernel.get(kernel);
  if (existing && !existing.getStats().disposed) return existing;
  const arena = createScene3dPersistentArena(kernel);
  if (!arena) return null;
  bvhArenaByKernel.set(kernel, arena);
  kernel.getRawAccess().onDispose(() => {
    bvhArenaByKernel.delete(kernel);
    bvhSlotsByKernel.delete(kernel);
    arena.dispose();
  });
  return arena;
}

/**
 * Flat-BVH의 `nodesBounds`·`nodesMeta`·`primIndices`는 불변(immutable)으로 간주해
 * 커널당 최대 16개까지 LRU 상주 아레나 슬롯으로 캐시하고, 초과분은 5개 슬롯을 즉시 해제한다.
 */
export function raycastFlatBvhWithResidentArena(
  kernel: Scene3dWasmKernel,
  bvh: Scene3dFlatBvh,
  rayOrigin: Vec3Tuple,
  rayDir: Vec3Tuple,
  tMin: number,
  tMax: number,
  maxHits: number,
): Scene3dBvhRaycastResult | null {
  const raw = kernel.getRawAccess();
  const raycastFn = raw.exports.wasm_scene3d_raycast_flat_bvh_3d;
  if (raw.isDisposed() || typeof raycastFn !== "function") return null;
  const arena = getOrCreateBvhArena(kernel);
  if (!arena) return null;
  let perBvh = bvhSlotsByKernel.get(kernel);
  if (!perBvh) {
    perBvh = new Map<Scene3dFlatBvh, PersistentBvhSlots>();
    bvhSlotsByKernel.set(kernel, perBvh);
  }
  let cached = perBvh.get(bvh);
  if (cached && !cached.nodesBounds.isReleased()) {
    // LRU 갱신: JS Map 삽입 순서를 최신 사용 시점으로 옮긴다.
    perBvh.delete(bvh);
    perBvh.set(bvh, cached);
  } else {
    if (cached) {
      releaseBvhSlots(cached);
      perBvh.delete(bvh);
    }
    while (perBvh.size >= BVH_ARENA_CACHE_MAX_ENTRIES) {
      const oldestKey = perBvh.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = perBvh.get(oldestKey);
      perBvh.delete(oldestKey);
      if (oldest) releaseBvhSlots(oldest);
    }
    const id = nextBvhSlotId++;
    const nb = arena.allocF32(`bvh_nb_${id}`, bvh.nodesBounds.length);
    const nm = arena.allocU32(`bvh_nm_${id}`, bvh.nodesMeta.length);
    const pi = arena.allocU32(`bvh_pi_${id}`, bvh.primIndices.length);
    const ray = arena.allocF32(`bvh_ray_${id}`, 8);
    const outHits = arena.allocU32(`bvh_hits_${id}`, Math.max(16, maxHits));
    nb.getView().set(bvh.nodesBounds);
    nm.getView().set(bvh.nodesMeta);
    pi.getView().set(bvh.primIndices);
    cached = { nodesBounds: nb, nodesMeta: nm, primIndices: pi, ray, outHits };
    perBvh.set(bvh, cached);
  }
  if (cached.outHits.length < maxHits) cached.outHits.resize(maxHits);
  const rv = cached.ray.getView();
  rv[0] = rayOrigin[0];
  rv[1] = rayOrigin[1];
  rv[2] = rayOrigin[2];
  rv[3] = rayDir[0];
  rv[4] = rayDir[1];
  rv[5] = rayDir[2];
  rv[6] = tMin;
  rv[7] = tMax;
  const hitCount = Number((raycastFn as Scene3dRawWasmFn)(
    cached.nodesBounds.ptr,
    cached.nodesMeta.ptr,
    bvh.nodeCount >>> 0,
    cached.primIndices.ptr,
    bvh.primCount >>> 0,
    cached.ray.ptr,
    cached.outHits.ptr,
    maxHits >>> 0,
  ));
  if (hitCount < 0) return null;
  return { hitPrims: cached.outHits.getView().slice(0, hitCount), hitCount, nodeCount: bvh.nodeCount };
}
