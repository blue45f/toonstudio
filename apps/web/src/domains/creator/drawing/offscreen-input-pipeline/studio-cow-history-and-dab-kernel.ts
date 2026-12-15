/**
 * 무할당(0 B/frame) 상한 고정 O(1) 64KB CoW Undo/Redo 히스토리 스택 및
 * 단일 타일 패스트패스 + 256-엔트리 커버리지 LUT + 4,096슬롯 L1 분광 글레이징 캐시 기반
 * 필압·6자유도(tiltX/tiltY) Kubelka-Munk 브러시 댑 커널.
 * - 불투명(dryA=255) 하부 도료 위에서 후속 댑 외곽 저알파 프린지가 중심부 고농도 글레이징을 덮어쓰던 헤일로 결함을 차단하고,
 *   동일 획 내 중복 픽셀 재기록을 O(1)에 생략한다.
 */

import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore } from "./studio-cow-tile-snapshot-store";
import { mixKubelkaMunkPigmentPacked32 } from "./studio-spectral-pigment-color-kernel";

const GLAZE_L1_SLOTS = 4096;
const GLAZE_L1_MASK = GLAZE_L1_SLOTS - 1;
const GLAZE_TAG_DRY = new Uint32Array(GLAZE_L1_SLOTS);
const GLAZE_TAG_WET = new Uint32Array(GLAZE_L1_SLOTS);
const GLAZE_VAL_MIX = new Uint32Array(GLAZE_L1_SLOTS);

const WET_MAX_SLOTS = 8192;
const WET_MAX_MASK = WET_MAX_SLOTS - 1;
const WET_MAX_BRANCH_TAG = new Int32Array(WET_MAX_SLOTS);
const WET_MAX_ADDR_TAG = new Int32Array(WET_MAX_SLOTS);
const WET_MAX_ALPHA = new Uint8Array(WET_MAX_SLOTS);

const COV_RING_LUT_SIZE = 256;
const COV_RING_SCALE = (COV_RING_LUT_SIZE - 1) / (1.25 - 0.36);
const COV_Q8_LUT = (() => {
  const lut = new Uint16Array(COV_RING_LUT_SIZE);
  for (let i = 0; i < COV_RING_LUT_SIZE; i += 1) {
    const distSq = 0.36 + (i / (COV_RING_LUT_SIZE - 1)) * (1.25 - 0.36);
    const cov = Math.max(0.0, 1.0 - (Math.sqrt(distSq) - 0.6) * 1.9230769);
    lut[i] = Math.round(cov * 256.0);
  }
  return lut;
})();

const TOUCHED_TILE_CAP = 8;
const TOUCHED_LOGICAL_TILES = new Int32Array(TOUCHED_TILE_CAP);
const TOUCHED_DRY_WORDS: (Uint32Array | null)[] = new Array<Uint32Array | null>(TOUCHED_TILE_CAP).fill(null);
const TOUCHED_WET_WORDS: (Uint32Array | null)[] = new Array<Uint32Array | null>(TOUCHED_TILE_CAP).fill(null);
const TOUCHED_MASK_LO = new Uint32Array(TOUCHED_TILE_CAP);
const TOUCHED_MASK_HI = new Uint32Array(TOUCHED_TILE_CAP);

function mixCachedKubelkaMunkPacked32(dryPacked: number, wetPacked: number): number {
  const slot = (Math.imul(dryPacked ^ Math.imul(wetPacked, 0x85ebca6b), 0x9e3779b1) >>> 20) & GLAZE_L1_MASK;
  if (GLAZE_TAG_DRY[slot] === dryPacked && GLAZE_TAG_WET[slot] === wetPacked) {
    return GLAZE_VAL_MIX[slot] ?? wetPacked;
  }
  const mixed = mixKubelkaMunkPigmentPacked32(dryPacked, wetPacked);
  GLAZE_TAG_DRY[slot] = dryPacked;
  GLAZE_TAG_WET[slot] = wetPacked;
  GLAZE_VAL_MIX[slot] = mixed;
  return mixed;
}

function shouldApplyGlazeOverDry(
  writeBranchId: number, logicalTile: number, wordIdx: number,
  dryPacked: number, prevWetPacked: number, wetAlpha: number,
): boolean {
  const addr = (logicalTile << 14) | wordIdx;
  const hSlot = (Math.imul(addr ^ Math.imul(writeBranchId, 0x9e3779b1), 0x85ebca6b) >>> 19) & WET_MAX_MASK;
  if (prevWetPacked === dryPacked) {
    WET_MAX_BRANCH_TAG[hSlot] = writeBranchId;
    WET_MAX_ADDR_TAG[hSlot] = addr;
    WET_MAX_ALPHA[hSlot] = wetAlpha;
    return true;
  }
  if (WET_MAX_BRANCH_TAG[hSlot] === writeBranchId && WET_MAX_ADDR_TAG[hSlot] === addr) {
    if (wetAlpha <= (WET_MAX_ALPHA[hSlot] ?? 0)) return false;
    WET_MAX_ALPHA[hSlot] = wetAlpha;
    return true;
  }
  if (wetAlpha <= (prevWetPacked >>> 24)) return false;
  WET_MAX_BRANCH_TAG[hSlot] = writeBranchId;
  WET_MAX_ADDR_TAG[hSlot] = addr;
  WET_MAX_ALPHA[hSlot] = wetAlpha;
  return true;
}

export class BoundedCowUndoRedoHistory {
  public readonly maxDepth: number;
  private readonly undoBranches: Int32Array;
  private readonly redoBranches: Int32Array;
  private undoTop = 0;
  private redoTop = 0;

  public constructor(maxDepth = 24) {
    this.maxDepth = Math.max(2, maxDepth | 0);
    this.undoBranches = new Int32Array(this.maxDepth);
    this.redoBranches = new Int32Array(this.maxDepth);
  }

  public get undoDepth(): number { return this.undoTop; }
  public get redoDepth(): number { return this.redoTop; }

  public containsBranch(branchId: number): boolean {
    if (branchId <= 0) return false;
    for (let i = 0; i < this.undoTop; i += 1) if (this.undoBranches[i] === branchId) return true;
    for (let i = 0; i < this.redoTop; i += 1) if (this.redoBranches[i] === branchId) return true;
    return false;
  }

  public discardRedoStack(cowStore: StudioCowTileSnapshotStore, protectedBranchId: number): void {
    for (let i = 0; i < this.redoTop; i += 1) {
      const b = this.redoBranches[i] ?? 0;
      if (b > 0 && b !== cowStore.rootBranchId && b !== protectedBranchId && cowStore.hasBranch(b)) {
        cowStore.discardBranch(b);
      }
      this.redoBranches[i] = 0;
    }
    this.redoTop = 0;
  }

  public recordCommittedPreState(
    cowStore: StudioCowTileSnapshotStore, preStateBranchId: number, nextActiveBranchId: number,
  ): void {
    if (preStateBranchId <= 0 || preStateBranchId === nextActiveBranchId) return;
    this.discardRedoStack(cowStore, nextActiveBranchId);
    if (this.undoTop >= this.maxDepth) {
      const evicted = this.undoBranches[0] ?? 0;
      if (
        evicted > 0 && evicted !== cowStore.rootBranchId &&
        evicted !== preStateBranchId && evicted !== nextActiveBranchId && cowStore.hasBranch(evicted)
      ) {
        cowStore.discardBranch(evicted);
      }
      this.undoBranches.copyWithin(0, 1, this.maxDepth);
      this.undoTop = this.maxDepth - 1;
    }
    this.undoBranches[this.undoTop] = preStateBranchId;
    this.undoTop += 1;
  }

  public stepUndo(cowStore: StudioCowTileSnapshotStore, currentActiveBranchId: number): number {
    while (this.undoTop > 0) {
      this.undoTop -= 1;
      const target = this.undoBranches[this.undoTop] ?? 0;
      this.undoBranches[this.undoTop] = 0;
      if (target > 0 && cowStore.hasBranch(target)) {
        if (this.redoTop < this.maxDepth) {
          this.redoBranches[this.redoTop] = currentActiveBranchId;
          this.redoTop += 1;
        } else if (
          currentActiveBranchId !== cowStore.rootBranchId &&
          currentActiveBranchId !== target && cowStore.hasBranch(currentActiveBranchId)
        ) {
          cowStore.discardBranch(currentActiveBranchId);
        }
        return target;
      }
    }
    return -1;
  }

  public stepRedo(cowStore: StudioCowTileSnapshotStore, currentActiveBranchId: number): number {
    while (this.redoTop > 0) {
      this.redoTop -= 1;
      const target = this.redoBranches[this.redoTop] ?? 0;
      this.redoBranches[this.redoTop] = 0;
      if (target > 0 && cowStore.hasBranch(target)) {
        if (this.undoTop < this.maxDepth) {
          this.undoBranches[this.undoTop] = currentActiveBranchId;
          this.undoTop += 1;
        } else if (
          currentActiveBranchId !== cowStore.rootBranchId &&
          currentActiveBranchId !== target && cowStore.hasBranch(currentActiveBranchId)
        ) {
          cowStore.discardBranch(currentActiveBranchId);
        }
        return target;
      }
    }
    return -1;
  }

  public clearAll(cowStore: StudioCowTileSnapshotStore, keepBranchId: number): void {
    this.discardRedoStack(cowStore, keepBranchId);
    for (let i = 0; i < this.undoTop; i += 1) {
      const b = this.undoBranches[i] ?? 0;
      if (b > 0 && b !== cowStore.rootBranchId && b !== keepBranchId && cowStore.hasBranch(b)) {
        cowStore.discardBranch(b);
      }
      this.undoBranches[i] = 0;
    }
    this.undoTop = 0;
  }
}

export function stampCalligraphicKubelkaMunkDab(
  cowStore: StudioCowTileSnapshotStore,
  baseReadBranchId: number,
  targetWriteBranchId: number,
  canvasTilesX: number,
  centerX: number,
  centerY: number,
  pressure: number,
  tiltXDeg: number,
  tiltYDeg: number,
  r: number,
  g: number,
  b: number,
  a: number,
): void {
  if (a <= 0) return;
  const rawP = pressure > 0 ? pressure : 0.5;
  const p = rawP < 0 ? 0 : rawP > 1 ? 1 : rawP;
  const baseRadius = 0.72 + 1.38 * p;
  const tiltSq = tiltXDeg * tiltXDeg + tiltYDeg * tiltYDeg;
  let tiltNorm = 0.0, cosT = 1.0, sinT = 0.0;
  if (tiltSq > 1.44) {
    const tiltMag = Math.sqrt(tiltSq);
    tiltNorm = tiltMag >= 60.0 ? 1.0 : tiltMag * (1.0 / 60.0);
    const invMag = 1.0 / tiltMag;
    cosT = tiltXDeg * invMag;
    sinT = tiltYDeg * invMag;
  }
  const majorR = Math.min(3.6, baseRadius * (1.0 + 0.42 * tiltNorm));
  const minorR = Math.max(0.65, baseRadius * (1.0 - 0.20 * tiltNorm));
  const invMajor = 1.0 / majorR, invMinor = 1.0 / minorR;
  const uStepX = cosT * invMajor, uStepY = sinT * invMajor;
  const vStepX = -sinT * invMinor, vStepY = cosT * invMinor;

  const reach = Math.ceil(majorR + 0.35);
  const maxCanvasX = canvasTilesX * COW_TILE_DIM_PX - 1;
  const xMin = Math.max(0, Math.floor(centerX - reach));
  const xMax = Math.min(maxCanvasX, Math.ceil(centerX + reach));
  const yMin = Math.max(0, Math.floor(centerY - reach));
  const yMax = Math.max(yMin, Math.ceil(centerY + reach));
  if (xMin > xMax) return;

  const maxTiles = cowStore.maxLogicalTiles;
  const rgb24 = ((r & 0xff) | ((g & 0xff) << 8) | ((b & 0xff) << 16)) >>> 0;
  const paQ8 = Math.round(p * a * 256.0);

  if ((xMin >>> 7) === (xMax >>> 7) && (yMin >>> 7) === (yMax >>> 7)) {
    const logicalTile = ((yMin >>> 7) * canvasTilesX + ((xMin >>> 7) % canvasTilesX)) % maxTiles;
    const dryWords = cowStore.readTileWordsReadOnly(baseReadBranchId, logicalTile);
    let wetWords: Uint32Array | null = null;
    let readWetWords = cowStore.readTileWordsReadOnly(targetWriteBranchId, logicalTile);
    let maskLo = 0, maskHi = 0;
    const dx0 = xMin - centerX;

    for (let py = yMin; py <= yMax; py += 1) {
      const dy = py - centerY, localY = py & 127;
      const rowWordBase = localY << 7, subYShift = (localY >>> 4) << 3;
      let u = dx0 * uStepX + dy * uStepY, v = dx0 * vStepX + dy * vStepY;

      for (let px = xMin; px <= xMax; px += 1) {
        const distSq = u * u + v * v;
        u += uStepX; v += vStepX;
        if (distSq >= 1.25) continue;

        const covQ8 = distSq <= 0.36 ? 256 : (COV_Q8_LUT[((distSq - 0.36) * COV_RING_SCALE) | 0] ?? 0);
        const wetAlpha = (paQ8 * covQ8 + 32_768) >>> 16;
        if (wetAlpha <= 0) continue;

        const localX = px & 127, wordIdx = rowWordBase + localX;
        const dryPacked = dryWords[wordIdx] ?? 0, dryA = dryPacked >>> 24;
        const prevWetPacked = readWetWords[wordIdx] ?? 0;

        const canWrite = dryA === 0
          ? wetAlpha > (prevWetPacked >>> 24)
          : shouldApplyGlazeOverDry(targetWriteBranchId, logicalTile, wordIdx, dryPacked, prevWetPacked, wetAlpha);
        if (canWrite) {
          if (wetWords === null) {
            wetWords = cowStore.acquireWritableTileWords(targetWriteBranchId, logicalTile);
            readWetWords = wetWords;
          }
          const wetPacked = (rgb24 | ((wetAlpha & 0xff) << 24)) >>> 0;
          wetWords[wordIdx] = dryA === 0 ? wetPacked : mixCachedKubelkaMunkPacked32(dryPacked, wetPacked);
          const subIdx = subYShift | (localX >>> 4);
          if (subIdx < 32) maskLo |= 1 << subIdx; else maskHi |= 1 << (subIdx - 32);
        }
      }
    }
    if ((maskLo | maskHi) !== 0) {
      cowStore.commitDirtySubtileMask(targetWriteBranchId, logicalTile, maskLo >>> 0, maskHi >>> 0);
    }
    return;
  }

  let touchedCount = 0;
  for (let py = yMin; py <= yMax; py += 1) {
    const dy = py - centerY, dyU = dy * uStepY, dyV = dy * vStepY;
    const tileY = py >>> 7, localY = py & 127, rowWordBase = localY << 7, subYShift = (localY >>> 4) << 3;
    let cursorX = xMin;
    while (cursorX <= xMax) {
      const tileX = cursorX >>> 7, tileEndX = Math.min(xMax, ((tileX + 1) << 7) - 1);
      const logicalTile = (tileY * canvasTilesX + (tileX % canvasTilesX)) % maxTiles;

      let slot = -1;
      for (let s = 0; s < touchedCount; s += 1) {
        if (TOUCHED_LOGICAL_TILES[s] === logicalTile) { slot = s; break; }
      }
      if (slot < 0) {
        slot = touchedCount;
        TOUCHED_LOGICAL_TILES[slot] = logicalTile;
        TOUCHED_DRY_WORDS[slot] = cowStore.readTileWordsReadOnly(baseReadBranchId, logicalTile);
        TOUCHED_WET_WORDS[slot] = null; TOUCHED_MASK_LO[slot] = 0; TOUCHED_MASK_HI[slot] = 0;
        touchedCount += 1;
      }

      const dryWords = TOUCHED_DRY_WORDS[slot]!;
      let wetWords = TOUCHED_WET_WORDS[slot];
      let readWetWords = wetWords ?? cowStore.readTileWordsReadOnly(targetWriteBranchId, logicalTile);
      let maskLo = TOUCHED_MASK_LO[slot] ?? 0, maskHi = TOUCHED_MASK_HI[slot] ?? 0;
      const dx0 = cursorX - centerX;
      let u = dx0 * uStepX + dyU, v = dx0 * vStepX + dyV;

      for (let px = cursorX; px <= tileEndX; px += 1) {
        const distSq = u * u + v * v;
        u += uStepX; v += vStepX;
        if (distSq >= 1.25) continue;

        const covQ8 = distSq <= 0.36 ? 256 : (COV_Q8_LUT[((distSq - 0.36) * COV_RING_SCALE) | 0] ?? 0);
        const wetAlpha = (paQ8 * covQ8 + 32_768) >>> 16;
        if (wetAlpha <= 0) continue;

        const localX = px & 127, wordIdx = rowWordBase + localX;
        const dryPacked = dryWords[wordIdx] ?? 0, dryA = dryPacked >>> 24;
        const prevWetPacked = readWetWords[wordIdx] ?? 0;

        const canWrite = dryA === 0
          ? wetAlpha > (prevWetPacked >>> 24)
          : shouldApplyGlazeOverDry(targetWriteBranchId, logicalTile, wordIdx, dryPacked, prevWetPacked, wetAlpha);
        if (canWrite) {
          if (wetWords === null) {
            wetWords = cowStore.acquireWritableTileWords(targetWriteBranchId, logicalTile);
            TOUCHED_WET_WORDS[slot] = wetWords; readWetWords = wetWords;
          }
          const wetPacked = (rgb24 | ((wetAlpha & 0xff) << 24)) >>> 0;
          wetWords[wordIdx] = dryA === 0 ? wetPacked : mixCachedKubelkaMunkPacked32(dryPacked, wetPacked);
          const subIdx = subYShift | (localX >>> 4);
          if (subIdx < 32) maskLo |= 1 << subIdx; else maskHi |= 1 << (subIdx - 32);
        }
      }
      TOUCHED_MASK_LO[slot] = maskLo >>> 0; TOUCHED_MASK_HI[slot] = maskHi >>> 0;
      cursorX = tileEndX + 1;
    }
  }

  for (let s = 0; s < touchedCount; s += 1) {
    const m0 = TOUCHED_MASK_LO[s] ?? 0, m1 = TOUCHED_MASK_HI[s] ?? 0;
    if ((m0 | m1) !== 0) cowStore.commitDirtySubtileMask(targetWriteBranchId, TOUCHED_LOGICAL_TILES[s] ?? 0, m0, m1);
    TOUCHED_DRY_WORDS[s] = null; TOUCHED_WET_WORDS[s] = null;
  }
}
