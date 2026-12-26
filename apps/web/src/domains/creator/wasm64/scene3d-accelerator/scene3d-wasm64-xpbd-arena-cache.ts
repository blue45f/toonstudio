/**
 * XPBD 의상 시뮬레이션 토폴로지 상주 WASM 아레나 슬롯 LRU 캐시.
 *
 * - 캐시된 토폴로지 TypedArray(`restPositions`·질량·반경·고정 마스크·제약·제외 쌍)는
 *   불변(immutable)으로 간주한다.
 * - 커널당 최대 12개 엔트리를 유지하고 초과 퇴거 시 4~8개 슬롯을 즉시 `.release()`한다.
 */

import type { Scene3dWasmKernel } from "./scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "./scene3d-wasm64-persistent-arena";

export interface CachedXpbdTopologySlots {
  readonly inverseMassesRef: Float32Array;
  readonly particleRadiiRef: Float32Array;
  readonly fixedMaskRef: Uint8Array;
  readonly sPairsRef: Uint32Array;
  readonly sRestRef: Float32Array;
  readonly bPairsRef: Uint32Array;
  readonly bRestRef: Float32Array;
  readonly mPairsRef: Uint32Array;
  readonly mRestRef: Float32Array;
  readonly mCompRef: Float32Array;
  readonly exclPairsRef: Uint32Array;
  readonly restSlot: Scene3dArenaSlot<Float32Array>;
  readonly invSlot: Scene3dArenaSlot<Float32Array>;
  readonly radSlot: Scene3dArenaSlot<Float32Array>;
  readonly fixSlot: Scene3dArenaSlot<Uint8Array>;
  readonly distPairsSlot: Scene3dArenaSlot<Uint32Array> | null;
  readonly distRestSlot: Scene3dArenaSlot<Float32Array> | null;
  readonly seamCompSlot: Scene3dArenaSlot<Float32Array> | null;
  readonly exclSlot: Scene3dArenaSlot<Uint32Array> | null;
}

const XPBD_TOPO_ARENA_CACHE_MAX_ENTRIES = 12;
const xpbdArenaByKernel = new WeakMap<Scene3dWasmKernel, Scene3dPersistentArena>();
const xpbdTopoByKernel = new WeakMap<Scene3dWasmKernel, Map<Float32Array, CachedXpbdTopologySlots>>();
let nextXpbdTopoId = 1;

function releaseXpbdTopologySlots(entry: CachedXpbdTopologySlots): void {
  entry.restSlot.release();
  entry.invSlot.release();
  entry.radSlot.release();
  entry.fixSlot.release();
  entry.distPairsSlot?.release();
  entry.distRestSlot?.release();
  entry.seamCompSlot?.release();
  entry.exclSlot?.release();
}

/**
 * 캐시된 토폴로지 TypedArray는 불변(immutable)으로 간주해
 * 커널당 최대 12개까지 LRU 상주 아레나 슬롯으로 유지하고, 퇴거 시 4~8개 슬롯을 즉시 해제한다.
 */
export function getOrCreateXpbdTopologySlots(
  kernel: Scene3dWasmKernel,
  restPositions: Float32Array,
  inverseMasses: Float32Array,
  particleRadii: Float32Array,
  fixedMask: Uint8Array,
  sPairs: Uint32Array,
  sRest: Float32Array,
  bPairs: Uint32Array,
  bRest: Float32Array,
  mPairs: Uint32Array,
  mRest: Float32Array,
  mComp: Float32Array,
  exclPairs: Uint32Array,
): CachedXpbdTopologySlots | null {
  let arena = xpbdArenaByKernel.get(kernel);
  if (!arena || arena.getStats().disposed) {
    arena = createScene3dPersistentArena(kernel) ?? undefined;
    if (!arena) return null;
    const ownedArena = arena;
    xpbdArenaByKernel.set(kernel, ownedArena);
    kernel.getRawAccess().onDispose(() => {
      xpbdArenaByKernel.delete(kernel);
      xpbdTopoByKernel.delete(kernel);
      ownedArena.dispose();
    });
  }
  let cache = xpbdTopoByKernel.get(kernel);
  if (!cache) {
    cache = new Map<Float32Array, CachedXpbdTopologySlots>();
    xpbdTopoByKernel.set(kernel, cache);
  }
  const existing = cache.get(restPositions);
  if (
    existing
    && !existing.restSlot.isReleased()
    && existing.inverseMassesRef === inverseMasses
    && existing.particleRadiiRef === particleRadii
    && existing.fixedMaskRef === fixedMask
    && existing.sPairsRef === sPairs
    && existing.sRestRef === sRest
    && existing.bPairsRef === bPairs
    && existing.bRestRef === bRest
    && existing.mPairsRef === mPairs
    && existing.mRestRef === mRest
    && existing.mCompRef === mComp
    && existing.exclPairsRef === exclPairs
  ) {
    cache.delete(restPositions);
    cache.set(restPositions, existing);
    return existing;
  }
  if (existing) {
    releaseXpbdTopologySlots(existing);
    cache.delete(restPositions);
  }
  while (cache.size >= XPBD_TOPO_ARENA_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey);
    if (oldest) releaseXpbdTopologySlots(oldest);
  }
  const id = nextXpbdTopoId++;
  const sCnt = sRest.length;
  const bCnt = bRest.length;
  const mCnt = mRest.length;
  const totalDist = sCnt + bCnt + mCnt;
  const restSlot = arena.allocF32(`xpbd_rest_${id}`, restPositions.length);
  const invSlot = arena.allocF32(`xpbd_inv_${id}`, inverseMasses.length);
  const radSlot = arena.allocF32(`xpbd_rad_${id}`, particleRadii.length);
  const fixSlot = arena.allocU8(`xpbd_fix_${id}`, fixedMask.length);
  const distPairsSlot = totalDist > 0 ? arena.allocU32(`xpbd_dp_${id}`, totalDist * 2) : null;
  const distRestSlot = totalDist > 0 ? arena.allocF32(`xpbd_dr_${id}`, totalDist) : null;
  const seamCompSlot = mCnt > 0 ? arena.allocF32(`xpbd_mc_${id}`, mCnt) : null;
  const exclSlot = exclPairs.length > 0 ? arena.allocU32(`xpbd_ex_${id}`, exclPairs.length) : null;

  restSlot.getView().set(restPositions);
  invSlot.getView().set(inverseMasses);
  radSlot.getView().set(particleRadii);
  fixSlot.getView().set(fixedMask);
  if (distPairsSlot && distRestSlot) {
    const dpView = distPairsSlot.getView();
    const drView = distRestSlot.getView();
    if (sCnt > 0) {
      dpView.set(sPairs, 0);
      drView.set(sRest, 0);
    }
    if (bCnt > 0) {
      dpView.set(bPairs, sCnt * 2);
      drView.set(bRest, sCnt);
    }
    if (mCnt > 0) {
      dpView.set(mPairs, (sCnt + bCnt) * 2);
      drView.set(mRest, sCnt + bCnt);
      seamCompSlot?.getView().set(mComp);
    }
  }
  if (exclSlot) exclSlot.getView().set(exclPairs);

  const created: CachedXpbdTopologySlots = {
    inverseMassesRef: inverseMasses,
    particleRadiiRef: particleRadii,
    fixedMaskRef: fixedMask,
    sPairsRef: sPairs,
    sRestRef: sRest,
    bPairsRef: bPairs,
    bRestRef: bRest,
    mPairsRef: mPairs,
    mRestRef: mRest,
    mCompRef: mComp,
    exclPairsRef: exclPairs,
    restSlot,
    invSlot,
    radSlot,
    fixSlot,
    distPairsSlot,
    distRestSlot,
    seamCompSlot,
    exclSlot,
  };
  cache.set(restPositions, created);
  return created;
}
