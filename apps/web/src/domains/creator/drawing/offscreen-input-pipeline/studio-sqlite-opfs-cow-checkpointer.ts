/**
 * SQLite WASM 카탈로그 + OPFS SyncAccessHandle 64KB CoW 더티 타일 전용 체크포인터.
 * - 슬랩 오프셋 0..64KB에 이중 버퍼링(Slot A: 0..32KB, Slot B: 32..64KB) CRC32 영구 슈퍼블록을 기록하여
 *   워커 재시작·탭 새로고침 후에도 OPFS .slab 단독으로 최신 무결 세대를 자동 재수화(rehydrate)한다.
 * - cowStore.computeTileCrc32 무뷰 할당 경로, 상한 고정 세대 카탈로그 및 비트셋 슬롯 복원으로 할당·디스크 I/O를 최소화한다.
 */

import { COW_PAGE_SIZE_BYTES, StudioCowTileSnapshotStore, computeBytesCrc32 } from "./studio-cow-tile-snapshot-store";

export type StudioOpfsSaveStatus = "SAVED_OPFS_SQLITE" | "READONLY_FOLLOWER" | "DEGRADED_MEMORY_ONLY";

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

export interface OpfsPersistentRehydrateResult {
  readonly generation: number;
  readonly restoredTiles: number;
}

const SUPERBLOCK_HALF_BYTES = 32_768;
const SUPERBLOCK_MAGIC = 0x54534357; // "TSCW"
const SUPERBLOCK_VERSION = 1;
const SUPERBLOCK_HEADER_BYTES = 32;
const SUPERBLOCK_MAX_ENTRIES = 2_720;
const CATALOG_MAX_RETAINED_GENERATIONS = 32;

export class MultiTabWebLockRegistry {
  private readonly leaders = new Map<string, string>();
  public tryAcquireLeader(manuscriptId: string, tabId: string): boolean {
    const current = this.leaders.get(manuscriptId);
    if (current === undefined || current === tabId) { this.leaders.set(manuscriptId, tabId); return true; }
    return false;
  }
  public releaseLeader(manuscriptId: string, tabId: string): void {
    if (this.leaders.get(manuscriptId) === tabId) this.leaders.delete(manuscriptId);
  }
}

export class InWorkerSqliteCheckpointCatalog {
  private readonly generations: CheckpointGenerationRecord[] = [];
  private readonly maxRetained: number;
  public constructor(maxRetained = CATALOG_MAX_RETAINED_GENERATIONS) {
    this.maxRetained = Math.max(4, maxRetained | 0);
  }
  public commitGeneration(record: CheckpointGenerationRecord): void {
    if (this.generations.length >= this.maxRetained) {
      this.generations.copyWithin(0, 1);
      this.generations[this.generations.length - 1] = record;
    } else {
      this.generations.push(record);
    }
  }
  public listGenerationsDesc(): readonly CheckpointGenerationRecord[] {
    const len = this.generations.length;
    const out = new Array<CheckpointGenerationRecord>(len);
    for (let i = 0; i < len; i += 1) out[i] = this.generations[len - 1 - i]!;
    return out;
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
  private nextExtentSlot = 1; // Slot 0(0..64KB)은 이중 버퍼링 영구 슈퍼블록 전용
  private readonly freeExtentSlots = new Int32Array(4096);
  private freeSlotTop = 0;
  private readonly retiredInFlightSlots = new Int32Array(4096);
  private retiredInFlightCount = 0;
  private readonly occupiedSlotWords = new Uint32Array(128);

  private readonly activeTileMap = new Map<number, CheckpointPageRecord>();
  private readonly dirtyScratch = new Int32Array(4096);
  private readonly pendingDirtyTiles = new Int32Array(4096);
  private readonly verifyPageScratch = new Uint8Array(COW_PAGE_SIZE_BYTES);
  private readonly superblockScratch = new Uint8Array(SUPERBLOCK_HALF_BYTES);
  private readonly superblockView: DataView;

  private pendingSnapshotBranchId = -1;
  private pendingDirtyCount = 0;
  private pendingCursor = 0;
  private pendingWrittenInGen = 0;
  private pendingHlc: OpfsCheckpointHlcLike | null = null;

  public constructor(
    manuscriptId: string, tabId: string, extent: OpfsSyncExtentLike,
    catalog: InWorkerSqliteCheckpointCatalog, locks: MultiTabWebLockRegistry,
  ) {
    this.manuscriptId = manuscriptId; this.tabId = tabId;
    this.extent = extent; this.catalog = catalog; this.locks = locks;
    this.superblockView = new DataView(this.superblockScratch.buffer);
    this.saveStatus = this.locks.tryAcquireLeader(manuscriptId, tabId) ? "SAVED_OPFS_SQLITE" : "READONLY_FOLLOWER";
  }

  public get currentSaveStatus(): StudioOpfsSaveStatus { return this.saveStatus; }
  public get hasPendingCheckpoint(): boolean { return this.pendingSnapshotBranchId > 0; }

  public commitCheckpointOnPointerUp(
    cowStore: StudioCowTileSnapshotStore, branchId: number, hlc: OpfsCheckpointHlcLike, maxPagesImmediate = 0,
  ): CheckpointCommitResult {
    if (this.pendingSnapshotBranchId > 0) this.stepPendingCheckpoint(cowStore, 4096);
    if (!this.locks.tryAcquireLeader(this.manuscriptId, this.tabId)) {
      this.saveStatus = "READONLY_FOLLOWER";
      return { generation: this.generation, dirtyPagesWritten: 0, skippedCleanPages: 0, status: this.saveStatus };
    }
    const dirtyCount = cowStore.consumeOpfsDirtyTilesInto(this.dirtyScratch);
    if (dirtyCount <= 0) {
      return { generation: this.generation, dirtyPagesWritten: 0, skippedCleanPages: this.activeTileMap.size, status: this.saveStatus };
    }
    if (maxPagesImmediate > 0 && dirtyCount > maxPagesImmediate) {
      for (let i = 0; i < dirtyCount; i += 1) this.pendingDirtyTiles[i] = this.dirtyScratch[i] ?? 0;
      this.pendingSnapshotBranchId = cowStore.forkSnapshot(branchId);
      this.pendingDirtyCount = dirtyCount;
      this.pendingCursor = 0;
      this.pendingWrittenInGen = 0;
      this.pendingHlc = hlc;
      const writtenNow = this.stepPendingCheckpoint(cowStore, maxPagesImmediate);
      return {
        generation: this.generation, dirtyPagesWritten: writtenNow,
        skippedCleanPages: Math.max(0, this.activeTileMap.size - writtenNow), status: this.saveStatus,
      };
    }
    const written = this.writePagesBatch(cowStore, branchId, this.dirtyScratch, 0, dirtyCount);
    this.finalizeGeneration(hlc);
    return {
      generation: this.generation, dirtyPagesWritten: written,
      skippedCleanPages: Math.max(0, this.activeTileMap.size - written), status: this.saveStatus,
    };
  }

  public stepPendingCheckpoint(cowStore: StudioCowTileSnapshotStore, maxPages: number): number {
    if (this.pendingSnapshotBranchId <= 0 || maxPages <= 0) return 0;
    const end = Math.min(this.pendingDirtyCount, this.pendingCursor + maxPages);
    const written = this.writePagesBatch(cowStore, this.pendingSnapshotBranchId, this.pendingDirtyTiles, this.pendingCursor, end);
    this.pendingCursor = end;
    this.pendingWrittenInGen += written;

    if (this.pendingCursor >= this.pendingDirtyCount) {
      const hlc = this.pendingHlc ?? { wallMs: 0, logical: 0, nodeId: "local" };
      const snapBranch = this.pendingSnapshotBranchId;
      this.pendingSnapshotBranchId = -1;
      this.pendingDirtyCount = 0;
      this.pendingCursor = 0;
      this.pendingHlc = null;
      if (this.saveStatus === "SAVED_OPFS_SQLITE") this.finalizeGeneration(hlc);
      if (cowStore.hasBranch(snapBranch)) cowStore.discardBranch(snapBranch);
    }
    return written;
  }

  private allocExtentSlot(): number {
    if (this.freeSlotTop > 0) {
      this.freeSlotTop -= 1;
      return this.freeExtentSlots[this.freeSlotTop] ?? this.nextExtentSlot++;
    }
    const slot = this.nextExtentSlot;
    this.nextExtentSlot += 1;
    return slot;
  }

  private writePagesBatch(
    cowStore: StudioCowTileSnapshotStore, branchId: number, tileList: Int32Array, startIdx: number, endIdx: number,
  ): number {
    let written = 0;
    try {
      for (let i = startIdx; i < endIdx; i += 1) {
        const logicalTile = tileList[i] ?? 0;
        const prev = this.activeTileMap.get(logicalTile);
        if (!cowStore.isTileMappedNonZero(branchId, logicalTile)) {
          if (prev && this.retiredInFlightCount < this.retiredInFlightSlots.length) {
            this.retiredInFlightSlots[this.retiredInFlightCount++] = prev.extentSlot;
          }
          this.activeTileMap.delete(logicalTile);
          continue;
        }
        const pageBytes = cowStore.readTileReadOnly(branchId, logicalTile);
        const crc = cowStore.computeTileCrc32(branchId, logicalTile);
        const slot = this.allocExtentSlot();
        this.extent.writeAtOffset(slot * COW_PAGE_SIZE_BYTES, pageBytes);
        if (prev && this.retiredInFlightCount < this.retiredInFlightSlots.length) {
          this.retiredInFlightSlots[this.retiredInFlightCount++] = prev.extentSlot;
        }
        this.activeTileMap.set(logicalTile, { logicalTile, extentSlot: slot, crc32: crc });
        written += 1;
      }
      this.saveStatus = "SAVED_OPFS_SQLITE";
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("QuotaExceeded") || msg.includes("ENOSPC")) this.saveStatus = "DEGRADED_MEMORY_ONLY";
      else throw err;
    }
    return written;
  }

  private writePersistentSuperblockHalf(generation: number, hlc: OpfsCheckpointHlcLike, pages: readonly CheckpointPageRecord[]): void {
    const entryCount = Math.min(pages.length, SUPERBLOCK_MAX_ENTRIES);
    this.superblockView.setUint32(0, SUPERBLOCK_MAGIC, true);
    this.superblockView.setUint32(4, SUPERBLOCK_VERSION, true);
    this.superblockView.setUint32(8, generation >>> 0, true);
    this.superblockView.setUint32(12, entryCount >>> 0, true);
    this.superblockView.setFloat64(16, hlc.wallMs, true);
    this.superblockView.setUint32(24, hlc.logical >>> 0, true);
    this.superblockView.setUint32(28, 0, true);

    let off = SUPERBLOCK_HEADER_BYTES;
    for (let i = 0; i < entryCount; i += 1) {
      const p = pages[i]!;
      this.superblockView.setUint32(off, p.logicalTile >>> 0, true);
      this.superblockView.setUint32(off + 4, p.extentSlot >>> 0, true);
      this.superblockView.setUint32(off + 8, p.crc32 >>> 0, true);
      off += 12;
    }
    const headerCrc = computeBytesCrc32(this.superblockScratch.subarray(0, off));
    this.superblockView.setUint32(off, headerCrc >>> 0, true);
    if (off + 4 < SUPERBLOCK_HALF_BYTES) this.superblockScratch.fill(0, off + 4);
    const halfOffset = (generation & 1) === 1 ? 0 : SUPERBLOCK_HALF_BYTES;
    this.extent.writeAtOffset(halfOffset, this.superblockScratch);
  }

  private finalizeGeneration(hlc: OpfsCheckpointHlcLike): void {
    try {
      this.extent.flush();
      const nextGen = this.generation + 1;
      const pages = Array.from(this.activeTileMap.values());
      if (this.extent.getSizeBytes() >= COW_PAGE_SIZE_BYTES) {
        this.writePersistentSuperblockHalf(nextGen, hlc, pages);
        this.extent.flush();
      }
      this.generation = nextGen;
      this.catalog.commitGeneration({ generation: this.generation, hlc, pages });
      for (let i = 0; i < this.retiredInFlightCount; i += 1) {
        const oldSlot = this.retiredInFlightSlots[i] ?? 0;
        if (oldSlot >= 1 && this.freeSlotTop < this.freeExtentSlots.length) {
          this.freeExtentSlots[this.freeSlotTop++] = oldSlot;
        }
      }
      this.retiredInFlightCount = 0;
      this.saveStatus = "SAVED_OPFS_SQLITE";
    } catch (err) {
      this.retiredInFlightCount = 0;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("QuotaExceeded") || msg.includes("ENOSPC")) this.saveStatus = "DEGRADED_MEMORY_ONLY";
      else throw err;
    }
  }

  private readSuperblockCandidatesFromExtent(): CheckpointGenerationRecord[] {
    if (this.extent.getSizeBytes() < COW_PAGE_SIZE_BYTES) return [];
    const found: CheckpointGenerationRecord[] = [];
    for (const halfOffset of [0, SUPERBLOCK_HALF_BYTES]) {
      this.superblockScratch.fill(0);
      this.extent.readAtOffset(halfOffset, this.superblockScratch);
      if (this.superblockView.getUint32(0, true) !== SUPERBLOCK_MAGIC) continue;
      if (this.superblockView.getUint32(4, true) !== SUPERBLOCK_VERSION) continue;
      const generation = this.superblockView.getUint32(8, true);
      const count = this.superblockView.getUint32(12, true);
      if (generation === 0 || count > SUPERBLOCK_MAX_ENTRIES) continue;
      const payloadBytes = SUPERBLOCK_HEADER_BYTES + count * 12;
      if (computeBytesCrc32(this.superblockScratch.subarray(0, payloadBytes)) !== this.superblockView.getUint32(payloadBytes, true)) {
        continue;
      }
      const wallMs = this.superblockView.getFloat64(16, true);
      const logical = this.superblockView.getUint32(24, true);
      const pages = new Array<CheckpointPageRecord>(count);
      for (let i = 0; i < count; i += 1) {
        const base = SUPERBLOCK_HEADER_BYTES + i * 12;
        pages[i] = {
          logicalTile: this.superblockView.getUint32(base, true),
          extentSlot: this.superblockView.getUint32(base + 4, true),
          crc32: this.superblockView.getUint32(base + 8, true),
        };
      }
      found.push({ generation, hlc: { wallMs, logical, nodeId: this.tabId }, pages });
    }
    found.sort((a, b) => b.generation - a.generation);
    return found;
  }

  public rehydrateFromPersistentExtent(cowStore: StudioCowTileSnapshotStore, targetBranchId: number): OpfsPersistentRehydrateResult {
    const extentSize = this.extent.getSizeBytes();
    for (const cand of this.readSuperblockCandidatesFromExtent()) {
      let intact = true, maxSlot = 0;
      const singlePage = cand.pages.length === 1;
      for (const page of cand.pages) {
        if (page.extentSlot < 1 || page.logicalTile >= cowStore.maxLogicalTiles || (page.extentSlot + 1) * COW_PAGE_SIZE_BYTES > extentSize) {
          intact = false; break;
        }
        this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        if (computeBytesCrc32(this.verifyPageScratch) !== page.crc32) { intact = false; break; }
        if (page.extentSlot > maxSlot) maxSlot = page.extentSlot;
      }
      if (!intact) continue;
      this.activeTileMap.clear();
      this.freeSlotTop = 0;
      this.occupiedSlotWords.fill(0);
      for (const page of cand.pages) {
        if (!singlePage) this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        cowStore.overwriteFullTile(targetBranchId, page.logicalTile, this.verifyPageScratch);
        this.activeTileMap.set(page.logicalTile, page);
        if (page.extentSlot < 4096) {
          const w = page.extentSlot >>> 5;
          this.occupiedSlotWords[w] = (this.occupiedSlotWords[w] ?? 0) | (1 << (page.extentSlot & 31));
        }
      }
      cowStore.opfsDirtyTileWords.fill(0);
      this.generation = cand.generation;
      this.nextExtentSlot = Math.max(1, maxSlot + 1);
      const scanCap = Math.min(maxSlot, 4095);
      for (let s = 1; s <= scanCap; s += 1) {
        const isOcc = ((this.occupiedSlotWords[s >>> 5] ?? 0) & (1 << (s & 31))) !== 0;
        if (!isOcc && this.freeSlotTop < this.freeExtentSlots.length) this.freeExtentSlots[this.freeSlotTop++] = s;
      }
      this.catalog.commitGeneration(cand);
      return { generation: cand.generation, restoredTiles: cand.pages.length };
    }
    return { generation: 0, restoredTiles: 0 };
  }

  public recoverLatestIntactGenerationInto(cowStore: StudioCowTileSnapshotStore, targetBranchId: number): number {
    if (this.pendingSnapshotBranchId > 0) this.stepPendingCheckpoint(cowStore, 4096);
    const inMem = this.catalog.listGenerationsDesc();
    const candidates = inMem.length > 0 ? inMem : this.readSuperblockCandidatesFromExtent();
    for (const gen of candidates) {
      let intact = true;
      const singlePage = gen.pages.length === 1;
      for (const page of gen.pages) {
        this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        if (computeBytesCrc32(this.verifyPageScratch) !== page.crc32) { intact = false; break; }
      }
      if (!intact) continue;
      for (const page of gen.pages) {
        if (!singlePage) this.extent.readAtOffset(page.extentSlot * COW_PAGE_SIZE_BYTES, this.verifyPageScratch);
        cowStore.overwriteFullTile(targetBranchId, page.logicalTile, this.verifyPageScratch);
      }
      return gen.generation;
    }
    return 0;
  }
}
