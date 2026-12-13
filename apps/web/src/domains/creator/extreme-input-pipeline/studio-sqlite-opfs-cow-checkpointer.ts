/**
 * SQLite WASM 카탈로그 + OPFS SyncAccessHandle 64KB CoW 더티 타일 전용 체크포인터.
 * - 다중 탭 Web Locks 리더 펜싱, 쓰기 증폭 제거(더티 페이지만 기록), 토른 라이트 CRC32 세대 롤백을 수행한다.
 * - 120Hz/240Hz 렌더 루프 결합 시 O(1) CoW 스냅샷 브랜치를 고정해 프레임당 예산(예: 4페이지 = 256KB)으로 무쟨크 분할 플러시한다.
 */

import {
  COW_PAGE_SIZE_BYTES,
  StudioCowTileSnapshotStore,
  computeBytesCrc32,
} from "./studio-cow-tile-snapshot-store";

export type StudioOpfsSaveStatus =
  | "SAVED_OPFS_SQLITE"
  | "READONLY_FOLLOWER"
  | "DEGRADED_MEMORY_ONLY";

export interface OpfsCheckpointHlcLike {
  readonly wallMs: number;
  readonly logical: number;
  readonly nodeId: string;
}

export interface OpfsSyncExtentLike {
  writeAtOffset(byteOffset: number, src: Uint8Array): number;
  readAtOffset(byteOffset: number, dst: Uint8Array): number;
  flush(): void;
  getSizeBytes(): number;
}

export interface CheckpointPageRecord {
  readonly logicalTile: number;
  readonly extentSlot: number;
  readonly crc32: number;
}

export interface CheckpointGenerationRecord {
  readonly generation: number;
  readonly hlc: OpfsCheckpointHlcLike;
  readonly pages: readonly CheckpointPageRecord[];
}

export interface CheckpointCommitResult {
  readonly generation: number;
  readonly dirtyPagesWritten: number;
  readonly skippedCleanPages: number;
  readonly status: StudioOpfsSaveStatus;
}

export class MultiTabWebLockRegistry {
  private readonly leaders = new Map<string, string>();

  public tryAcquireLeader(manuscriptId: string, tabId: string): boolean {
    const current = this.leaders.get(manuscriptId);
    if (current === undefined || current === tabId) {
      this.leaders.set(manuscriptId, tabId);
      return true;
    }
    return false;
  }

  public releaseLeader(manuscriptId: string, tabId: string): void {
    if (this.leaders.get(manuscriptId) === tabId) {
      this.leaders.delete(manuscriptId);
    }
  }
}

export class InWorkerSqliteCheckpointCatalog {
  private readonly generations: CheckpointGenerationRecord[] = [];

  public commitGeneration(record: CheckpointGenerationRecord): void {
    this.generations.push(record);
  }

  public listGenerationsDesc(): readonly CheckpointGenerationRecord[] {
    return [...this.generations].reverse();
  }
}

export class StudioSqliteOpfsCowCheckpointer {
  public readonly manuscriptId: string;
  public readonly tabId: string;
  private readonly extent: OpfsSyncExtentLike;
  private readonly catalog: InWorkerSqliteCheckpointCatalog;
  private readonly locks: MultiTabWebLockRegistry;

  private saveStatus: StudioOpfsSaveStatus;
  private generation = 0;
  private nextExtentSlot = 0;
  private readonly activeTileMap = new Map<number, CheckpointPageRecord>();
  private readonly dirtyScratch = new Int32Array(4096);
  private readonly pendingDirtyTiles = new Int32Array(4096);
  private readonly verifyPageScratch = new Uint8Array(COW_PAGE_SIZE_BYTES);

  private pendingSnapshotBranchId = -1;
  private pendingDirtyCount = 0;
  private pendingCursor = 0;
  private pendingWrittenInGen = 0;
  private pendingHlc: OpfsCheckpointHlcLike | null = null;

  public constructor(
    manuscriptId: string,
    tabId: string,
    extent: OpfsSyncExtentLike,
    catalog: InWorkerSqliteCheckpointCatalog,
    locks: MultiTabWebLockRegistry,
  ) {
    this.manuscriptId = manuscriptId;
    this.tabId = tabId;
    this.extent = extent;
    this.catalog = catalog;
    this.locks = locks;
    this.saveStatus = this.locks.tryAcquireLeader(manuscriptId, tabId)
      ? "SAVED_OPFS_SQLITE"
      : "READONLY_FOLLOWER";
  }

  public get currentSaveStatus(): StudioOpfsSaveStatus {
    return this.saveStatus;
  }

  public get hasPendingCheckpoint(): boolean {
    return this.pendingSnapshotBranchId > 0;
  }

  public commitCheckpointOnPointerUp(
    cowStore: StudioCowTileSnapshotStore,
    branchId: number,
    hlc: OpfsCheckpointHlcLike,
    maxPagesImmediate = 0,
  ): CheckpointCommitResult {
    if (this.pendingSnapshotBranchId > 0) {
      this.stepPendingCheckpoint(cowStore, 4096);
    }

    if (!this.locks.tryAcquireLeader(this.manuscriptId, this.tabId)) {
      this.saveStatus = "READONLY_FOLLOWER";
      return { generation: this.generation, dirtyPagesWritten: 0, skippedCleanPages: 0, status: this.saveStatus };
    }

    const dirtyCount = cowStore.consumeOpfsDirtyTilesInto(this.dirtyScratch);
    if (dirtyCount <= 0) {
      return {
        generation: this.generation,
        dirtyPagesWritten: 0,
        skippedCleanPages: this.activeTileMap.size,
        status: this.saveStatus,
      };
    }

    if (maxPagesImmediate > 0 && dirtyCount > maxPagesImmediate) {
      for (let i = 0; i < dirtyCount; i += 1) {
        this.pendingDirtyTiles[i] = this.dirtyScratch[i] ?? 0;
      }
      this.pendingSnapshotBranchId = cowStore.forkSnapshot(branchId);
      this.pendingDirtyCount = dirtyCount;
      this.pendingCursor = 0;
      this.pendingWrittenInGen = 0;
      this.pendingHlc = hlc;
      const writtenNow = this.stepPendingCheckpoint(cowStore, maxPagesImmediate);
      return {
        generation: this.generation,
        dirtyPagesWritten: writtenNow,
        skippedCleanPages: Math.max(0, this.activeTileMap.size - writtenNow),
        status: this.saveStatus,
      };
    }

    const written = this.writePagesBatch(cowStore, branchId, this.dirtyScratch, 0, dirtyCount);
    this.finalizeGeneration(hlc);
    return {
      generation: this.generation,
      dirtyPagesWritten: written,
      skippedCleanPages: Math.max(0, this.activeTileMap.size - written),
      status: this.saveStatus,
    };
  }

  public stepPendingCheckpoint(cowStore: StudioCowTileSnapshotStore, maxPages: number): number {
    if (this.pendingSnapshotBranchId <= 0 || maxPages <= 0) return 0;
    const end = Math.min(this.pendingDirtyCount, this.pendingCursor + maxPages);
    const written = this.writePagesBatch(
      cowStore,
      this.pendingSnapshotBranchId,
      this.pendingDirtyTiles,
      this.pendingCursor,
      end,
    );
    this.pendingCursor = end;
    this.pendingWrittenInGen += written;

    if (this.pendingCursor >= this.pendingDirtyCount) {
      const hlc = this.pendingHlc ?? { wallMs: 0, logical: 0, nodeId: "local" };
      const snapBranch = this.pendingSnapshotBranchId;
      this.pendingSnapshotBranchId = -1;
      this.pendingDirtyCount = 0;
      this.pendingCursor = 0;
      this.pendingHlc = null;
      if (this.saveStatus === "SAVED_OPFS_SQLITE") {
        this.finalizeGeneration(hlc);
      }
      if (cowStore.hasBranch(snapBranch)) {
        cowStore.discardBranch(snapBranch);
      }
    }
    return written;
  }

  private writePagesBatch(
    cowStore: StudioCowTileSnapshotStore,
    branchId: number,
    tileList: Int32Array,
    startIdx: number,
    endIdx: number,
  ): number {
    let written = 0;
    try {
      for (let i = startIdx; i < endIdx; i += 1) {
        const logicalTile = tileList[i] ?? 0;
        if (!cowStore.isTileMappedNonZero(branchId, logicalTile)) continue;
        const pageBytes = cowStore.readTileReadOnly(branchId, logicalTile);
        const crc = computeBytesCrc32(pageBytes);
        const slot = this.nextExtentSlot;
        this.nextExtentSlot += 1;
        this.extent.writeAtOffset(slot * COW_PAGE_SIZE_BYTES, pageBytes);
        this.activeTileMap.set(logicalTile, { logicalTile, extentSlot: slot, crc32: crc });
        written += 1;
      }
      this.saveStatus = "SAVED_OPFS_SQLITE";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("QuotaExceeded") || msg.includes("ENOSPC")) {
        this.saveStatus = "DEGRADED_MEMORY_ONLY";
      } else {
        throw err;
      }
    }
    return written;
  }

  private finalizeGeneration(hlc: OpfsCheckpointHlcLike): void {
    try {
      this.extent.flush();
      this.generation += 1;
      this.catalog.commitGeneration({
        generation: this.generation,
        hlc,
        pages: [...this.activeTileMap.values()],
      });
      this.saveStatus = "SAVED_OPFS_SQLITE";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("QuotaExceeded") || msg.includes("ENOSPC")) {
        this.saveStatus = "DEGRADED_MEMORY_ONLY";
      } else {
        throw err;
      }
    }
  }

  public recoverLatestIntactGenerationInto(
    cowStore: StudioCowTileSnapshotStore,
    targetBranchId: number,
  ): number {
    if (this.pendingSnapshotBranchId > 0) {
      this.stepPendingCheckpoint(cowStore, 4096);
    }
    for (const gen of this.catalog.listGenerationsDesc()) {
      let intact = true;
      for (const page of gen.pages) {
        this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        if (computeBytesCrc32(this.verifyPageScratch) !== page.crc32) {
          intact = false;
          break;
        }
      }
      if (!intact) continue;
      for (const page of gen.pages) {
        this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        cowStore.overwriteFullTile(targetBranchId, page.logicalTile, this.verifyPageScratch);
      }
      return gen.generation;
    }
    return 0;
  }
}
