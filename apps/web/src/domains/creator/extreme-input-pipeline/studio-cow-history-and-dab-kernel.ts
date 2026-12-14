/**
 * 무할당(0 B/frame) 상한 고정 O(1) 64KB CoW Undo/Redo 히스토리 스택 및
 * 필압·6자유도(tiltX/tiltY) 감응형 2D 안티에일리어싱 Kubelka-Munk 브러시 댑 커널.
 * - 로컬 사용자 Undo/Redo 스택을 사전 할당 Int32Array 링으로 관리하며 폐기 브랜치 슬랩을 즉시 회수한다.
 * - ROW_SLICE_VIEWS 사전 할당 뷰 테이블로 TypedArray.subarray 뷰 헤더 할당까지 0 B로 제거한다.
 */

import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore } from "./studio-cow-tile-snapshot-store";
import { mixKubelkaMunkPigmentRgba8Into } from "./studio-webgpu-spectral-tile-dispatcher";

const MAX_DAB_SPAN_PIXELS = 16;
const ROW_SCRATCH_BUFFER = new ArrayBuffer(MAX_DAB_SPAN_PIXELS * 4);
const ROW_SCRATCH_BYTES = new Uint8Array(ROW_SCRATCH_BUFFER);
const ROW_SLICE_VIEWS: readonly Uint8Array[] = Object.freeze(
  Array.from({ length: MAX_DAB_SPAN_PIXELS + 1 }, (_, pixelCount) => new Uint8Array(ROW_SCRATCH_BUFFER, 0, pixelCount * 4)),
);

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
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

  public get undoDepth(): number {
    return this.undoTop;
  }

  public get redoDepth(): number {
    return this.redoTop;
  }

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
    cowStore: StudioCowTileSnapshotStore,
    preStateBranchId: number,
    nextActiveBranchId: number,
  ): void {
    if (preStateBranchId <= 0 || preStateBranchId === nextActiveBranchId) return;
    this.discardRedoStack(cowStore, nextActiveBranchId);
    if (this.undoTop >= this.maxDepth) {
      const evicted = this.undoBranches[0] ?? 0;
      if (
        evicted > 0 &&
        evicted !== cowStore.rootBranchId &&
        evicted !== preStateBranchId &&
        evicted !== nextActiveBranchId &&
        cowStore.hasBranch(evicted)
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
          currentActiveBranchId !== target &&
          cowStore.hasBranch(currentActiveBranchId)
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
          currentActiveBranchId !== target &&
          cowStore.hasBranch(currentActiveBranchId)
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

/**
 * 128x128 CoW 타일 경계를 매끄럽게 가로지르는 무할당 필압·틸트 타원형 Kubelka-Munk 브러시 스탬퍼.
 * - baseReadBranchId(스트로크 시작 전 건조 도료 상태) 위에 현재 습식 안료를 글레이징하여 자기 중첩 흑화를 방지한다.
 */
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
  const p = clamp01(pressure > 0 ? pressure : 0.5);
  const baseRadius = 0.72 + 1.38 * p;
  const tiltNorm = Math.min(1.0, Math.hypot(tiltXDeg, tiltYDeg) / 60.0);
  const majorR = Math.min(3.6, baseRadius * (1.0 + 0.42 * tiltNorm));
  const minorR = Math.max(0.65, baseRadius * (1.0 - 0.20 * tiltNorm));

  let cosT = 1.0;
  let sinT = 0.0;
  if (tiltNorm > 0.02) {
    const rad = Math.atan2(tiltYDeg, tiltXDeg);
    cosT = Math.cos(rad);
    sinT = Math.sin(rad);
  }
  const invMajor = 1.0 / majorR;
  const invMinor = 1.0 / minorR;
  const reach = Math.ceil(majorR + 0.35);
  const maxCanvasX = canvasTilesX * COW_TILE_DIM_PX - 1;
  const xMin = Math.max(0, Math.floor(centerX - reach));
  const xMax = Math.min(maxCanvasX, Math.ceil(centerX + reach));
  const yMin = Math.max(0, Math.floor(centerY - reach));
  const yMax = Math.max(yMin, Math.ceil(centerY + reach));
  const maxTiles = cowStore.maxLogicalTiles;

  for (let py = yMin; py <= yMax; py += 1) {
    const dy = py - centerY;
    const tileY = py >>> 7;
    const localY = py & 127;
    const subY = localY >>> 4;

    let cursorX = xMin;
    while (cursorX <= xMax) {
      const tileX = cursorX >>> 7;
      const tileEndX = Math.min(xMax, ((tileX + 1) << 7) - 1);
      const logicalTile = (tileY * canvasTilesX + (tileX % canvasTilesX)) % maxTiles;
      const dryTile = cowStore.readTileReadOnly(baseReadBranchId, logicalTile);
      const wetTile = cowStore.readTileReadOnly(targetWriteBranchId, logicalTile);

      let spanStartX = -1;
      let spanLen = 0;

      for (let px = cursorX; px <= tileEndX; px += 1) {
        const dx = px - centerX;
        const u = (dx * cosT + dy * sinT) * invMajor;
        const v = (-dx * sinT + dy * cosT) * invMinor;
        const distSq = u * u + v * v;

        let wetAlpha = 0;
        if (distSq < 1.25) {
          const cov = distSq <= 0.36 ? 1.0 : Math.max(0.0, 1.0 - (Math.sqrt(distSq) - 0.6) * 1.9230769);
          wetAlpha = Math.round(p * cov * a);
        }

        const localX = px & 127;
        const pixOff = (localY * COW_TILE_DIM_PX + localX) * 4;
        const prevWetA = wetTile[pixOff + 3] ?? 0;
        const dryA = dryTile[pixOff + 3] ?? 0;

        if (wetAlpha > 0 && (wetAlpha >= prevWetA || prevWetA === dryA)) {
          if (spanStartX < 0) {
            spanStartX = localX;
            spanLen = 0;
          }
          const k = spanLen * 4;
          if (dryA === 0) {
            ROW_SCRATCH_BYTES[k] = r;
            ROW_SCRATCH_BYTES[k + 1] = g;
            ROW_SCRATCH_BYTES[k + 2] = b;
            ROW_SCRATCH_BYTES[k + 3] = wetAlpha;
          } else {
            mixKubelkaMunkPigmentRgba8Into(
              dryTile[pixOff] ?? 0,
              dryTile[pixOff + 1] ?? 0,
              dryTile[pixOff + 2] ?? 0,
              dryA,
              r,
              g,
              b,
              wetAlpha,
              ROW_SCRATCH_BYTES,
              k,
            );
          }
          spanLen += 1;
          if (spanLen >= MAX_DAB_SPAN_PIXELS) {
            const view = ROW_SLICE_VIEWS[spanLen]!;
            const firstSubX = spanStartX >>> 4;
            const lastSubX = (spanStartX + spanLen - 1) >>> 4;
            cowStore.writeTileSubregion(
              targetWriteBranchId,
              logicalTile,
              (localY * COW_TILE_DIM_PX + spanStartX) * 4,
              view,
              firstSubX === lastSubX ? firstSubX : -1,
              firstSubX === lastSubX ? subY : -1,
            );
            spanStartX = -1;
            spanLen = 0;
          }
        } else if (spanLen > 0) {
          const view = ROW_SLICE_VIEWS[spanLen]!;
          const firstSubX = spanStartX >>> 4;
          const lastSubX = (spanStartX + spanLen - 1) >>> 4;
          cowStore.writeTileSubregion(
            targetWriteBranchId,
            logicalTile,
            (localY * COW_TILE_DIM_PX + spanStartX) * 4,
            view,
            firstSubX === lastSubX ? firstSubX : -1,
            firstSubX === lastSubX ? subY : -1,
          );
          spanStartX = -1;
          spanLen = 0;
        }
      }

      if (spanLen > 0 && spanStartX >= 0) {
        const view = ROW_SLICE_VIEWS[spanLen]!;
        const firstSubX = spanStartX >>> 4;
        const lastSubX = (spanStartX + spanLen - 1) >>> 4;
        cowStore.writeTileSubregion(
          targetWriteBranchId,
          logicalTile,
          (localY * COW_TILE_DIM_PX + spanStartX) * 4,
          view,
          firstSubX === lastSubX ? firstSubX : -1,
          firstSubX === lastSubX ? subY : -1,
        );
      }
      cursorX = tileEndX + 1;
    }
  }
}
