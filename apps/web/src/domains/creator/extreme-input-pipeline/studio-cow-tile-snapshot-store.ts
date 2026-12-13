/**
 * 64KB (128x128 RGBA8 타일) Copy-on-Write 슬랩 스냅샷 스토어 및 이중 하드웨어 더티 비트맵.
 * - opfsDirtyTileWords: pointerup 시점 OPFS/SQLite 더티 전용 체크포인터가 소비한다.
 * - gpuRenderDirtyTileWords + gpuRenderDirtySubtileWords (타일당 8x8 = 64비트 = 2 x u32):
 *   120Hz/240Hz OffscreenCanvas WGSL 16x16 Kubelka-Munk 렌더 루프가 무할당으로 소비한다.
 */

export const COW_PAGE_SIZE_BYTES = 65_536 as const;
export const COW_TILE_DIM_PX = 128 as const;
export const WGSL_SUBTILE_DIM_PX = 16 as const;
export const SUBTILES_PER_AXIS = 8 as const;
export const SUBTILE_WORDS_PER_TILE = 2 as const;

const [CRC32_T0, CRC32_T1, CRC32_T2, CRC32_T3] = (() => {
  const t0 = new Uint32Array(256);
  const t1 = new Uint32Array(256);
  const t2 = new Uint32Array(256);
  const t3 = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    t0[i] = c >>> 0;
  }
  for (let i = 0; i < 256; i += 1) {
    const c0 = t0[i] ?? 0;
    const c1 = (c0 >>> 8) ^ (t0[c0 & 0xff] ?? 0);
    const c2 = (c1 >>> 8) ^ (t0[c1 & 0xff] ?? 0);
    const c3 = (c2 >>> 8) ^ (t0[c2 & 0xff] ?? 0);
    t1[i] = c1 >>> 0;
    t2[i] = c2 >>> 0;
    t3[i] = c3 >>> 0;
  }
  return [t0, t1, t2, t3] as const;
})();

export function computeBytesCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  const len = bytes.byteLength;
  let i = 0;
  if ((bytes.byteOffset & 3) === 0 && len >= 16) {
    const wordLen = len >>> 2;
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, wordLen);
    for (let wIdx = 0; wIdx < wordLen; wIdx += 1) {
      const q = (crc ^ (words[wIdx] ?? 0)) >>> 0;
      crc =
        ((CRC32_T3[q & 0xff] ?? 0) ^
          (CRC32_T2[(q >>> 8) & 0xff] ?? 0) ^
          (CRC32_T1[(q >>> 16) & 0xff] ?? 0) ^
          (CRC32_T0[q >>> 24] ?? 0)) >>>
        0;
    }
    i = wordLen << 2;
  }
  while (i < len) {
    crc = ((crc >>> 8) ^ (CRC32_T0[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0)) >>> 0;
    i += 1;
  }
  return (~crc) >>> 0;
}

export class StudioCowTileSnapshotStore {
  public readonly maxLogicalTiles: number;
  public readonly maxPhysicalPages: number;
  public readonly rootBranchId = 1;
  public readonly macroDirtyWordCount: number;

  private readonly zeroPage = new Uint8Array(COW_PAGE_SIZE_BYTES);
  private readonly pageSlabs: (Uint8Array | null)[];
  private readonly pageRefCounts: Int32Array;
  private readonly pageOccupiedSubtileWords: Uint32Array;
  private readonly freePageStack: Int32Array;
  private freePageTop: number;
  private allocatedPageCount = 0;

  private nextBranchId = 2;
  private readonly branches = new Map<number, Int32Array>();

  // Independent persistence vs 120Hz/240Hz GPU render dirty bitmaps (0 cross-stealing)
  public readonly opfsDirtyTileWords: Uint32Array;
  public readonly gpuRenderDirtyTileWords: Uint32Array;
  public readonly gpuRenderDirtySubtileWords: Uint32Array;

  public constructor(maxLogicalTiles = 1024, maxPhysicalPages = 384, eagerPreallocate = false) {
    if (maxLogicalTiles <= 0 || maxPhysicalPages < 8) {
      throw new RangeError("CoW 논리 타일 및 물리 슬랩 용량은 양수여야 합니다.");
    }
    this.maxLogicalTiles = maxLogicalTiles;
    this.maxPhysicalPages = maxPhysicalPages;
    this.macroDirtyWordCount = (maxLogicalTiles + 31) >>> 5;

    this.pageSlabs = new Array<Uint8Array | null>(maxPhysicalPages + 1).fill(null);
    this.pageRefCounts = new Int32Array(maxPhysicalPages + 1);
    this.pageOccupiedSubtileWords = new Uint32Array((maxPhysicalPages + 1) * SUBTILE_WORDS_PER_TILE);
    this.freePageStack = new Int32Array(maxPhysicalPages);
    this.freePageTop = maxPhysicalPages;

    for (let p = 1; p <= maxPhysicalPages; p += 1) {
      this.freePageStack[maxPhysicalPages - p] = p;
      if (eagerPreallocate) {
        this.pageSlabs[p] = new Uint8Array(COW_PAGE_SIZE_BYTES);
      }
    }

    this.opfsDirtyTileWords = new Uint32Array(this.macroDirtyWordCount);
    this.gpuRenderDirtyTileWords = new Uint32Array(this.macroDirtyWordCount);
    this.gpuRenderDirtySubtileWords = new Uint32Array(maxLogicalTiles * SUBTILE_WORDS_PER_TILE);

    const rootTable = new Int32Array(maxLogicalTiles);
    rootTable.fill(0);
    this.branches.set(this.rootBranchId, rootTable);
  }

  public get activePhysicalPagesCount(): number {
    return this.allocatedPageCount;
  }

  public hasBranch(branchId: number): boolean {
    return this.branches.has(branchId);
  }

  public forkSnapshot(sourceBranchId: number): number {
    const srcTable = this.getBranchTable(sourceBranchId);
    const cloned = new Int32Array(srcTable);
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const phys = cloned[t] ?? 0;
      if (phys > 0) {
        this.pageRefCounts[phys] = (this.pageRefCounts[phys] ?? 0) + 1;
      }
    }
    const branchId = this.nextBranchId;
    this.nextBranchId += 1;
    this.branches.set(branchId, cloned);
    return branchId;
  }

  public discardBranch(branchId: number): void {
    if (branchId === this.rootBranchId) {
      throw new Error("루트 CoW 브랜치는 폐기할 수 없습니다.");
    }
    const table = this.getBranchTable(branchId);
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const phys = table[t] ?? 0;
      if (phys > 0) {
        this.releasePhysicalPage(phys);
      }
    }
    this.branches.delete(branchId);
  }

  public readTileReadOnly(branchId: number, logicalTile: number): Uint8Array {
    this.assertLogicalTile(logicalTile);
    const table = this.getBranchTable(branchId);
    const phys = table[logicalTile] ?? 0;
    if (phys === 0) return this.zeroPage;
    return this.pageSlabs[phys] ?? this.zeroPage;
  }

  public isTileMappedNonZero(branchId: number, logicalTile: number): boolean {
    this.assertLogicalTile(logicalTile);
    const table = this.getBranchTable(branchId);
    return (table[logicalTile] ?? 0) > 0;
  }

  public writeTileSubregion(
    branchId: number,
    logicalTile: number,
    byteOffset: number,
    srcBytes: Uint8Array,
    subtileHintX = -1,
    subtileHintY = -1,
  ): void {
    this.assertLogicalTile(logicalTile);
    if (byteOffset < 0 || byteOffset + srcBytes.byteLength > COW_PAGE_SIZE_BYTES) {
      throw new RangeError(`64KB CoW 페이지 범위를 초과한 쓰기 오프셋입니다: ${byteOffset}`);
    }
    const table = this.getBranchTable(branchId);
    let phys = table[logicalTile] ?? 0;
    if (phys === 0) {
      phys = this.acquirePhysicalPage(0);
      table[logicalTile] = phys;
    } else if ((this.pageRefCounts[phys] ?? 0) > 1) {
      const sharedPhys = phys;
      phys = this.acquirePhysicalPage(sharedPhys);
      this.releasePhysicalPage(sharedPhys);
      table[logicalTile] = phys;
    }

    const slab = this.pageSlabs[phys];
    if (!slab) throw new Error(`물리 슬랩 ${phys}가 초기화되지 않았습니다.`);
    slab.set(srcBytes, byteOffset);

    const macroWord = logicalTile >>> 5;
    const macroBit = 1 << (logicalTile & 31);
    this.opfsDirtyTileWords[macroWord] = (this.opfsDirtyTileWords[macroWord] ?? 0) | macroBit;
    this.gpuRenderDirtyTileWords[macroWord] = (this.gpuRenderDirtyTileWords[macroWord] ?? 0) | macroBit;

    const subBase = logicalTile * SUBTILE_WORDS_PER_TILE;
    const occBase = phys * SUBTILE_WORDS_PER_TILE;
    if (subtileHintX >= 0 && subtileHintY >= 0) {
      const subIdx = ((subtileHintY & 7) << 3) | (subtileHintX & 7);
      const wOff = subIdx >>> 5;
      const bit = 1 << (subIdx & 31);
      this.gpuRenderDirtySubtileWords[subBase + wOff] = (this.gpuRenderDirtySubtileWords[subBase + wOff] ?? 0) | bit;
      this.pageOccupiedSubtileWords[occBase + wOff] = (this.pageOccupiedSubtileWords[occBase + wOff] ?? 0) | bit;
    } else {
      const firstPx = byteOffset >>> 2;
      const lastPx = Math.max(firstPx, (byteOffset + srcBytes.byteLength - 1) >>> 2);
      const sx0 = (firstPx & 127) >>> 4, sy0 = (firstPx >>> 7) >>> 4;
      const sx1 = (lastPx & 127) >>> 4, sy1 = (lastPx >>> 7) >>> 4;
      const minX = Math.min(sx0, sx1), maxX = Math.min(7, Math.max(sx0, sx1));
      const minY = Math.min(sy0, sy1), maxY = Math.min(7, Math.max(sy0, sy1));
      for (let sy = minY; sy <= maxY; sy += 1) {
        for (let sx = minX; sx <= maxX; sx += 1) {
          const subIdx = (sy << 3) | sx;
          const wOff = subIdx >>> 5;
          const bit = 1 << (subIdx & 31);
          this.gpuRenderDirtySubtileWords[subBase + wOff] = (this.gpuRenderDirtySubtileWords[subBase + wOff] ?? 0) | bit;
          this.pageOccupiedSubtileWords[occBase + wOff] = (this.pageOccupiedSubtileWords[occBase + wOff] ?? 0) | bit;
        }
      }
    }
  }

  public overwriteFullTile(branchId: number, logicalTile: number, fullPage64Kb: Uint8Array): void {
    if (fullPage64Kb.byteLength !== COW_PAGE_SIZE_BYTES) {
      throw new RangeError(`전체 타일 덮어쓰기는 정확히 ${COW_PAGE_SIZE_BYTES}B여야 합니다.`);
    }
    this.writeTileSubregion(branchId, logicalTile, 0, fullPage64Kb);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    if (phys > 0) {
      this.pageOccupiedSubtileWords[phys * 2] = 0xffffffff;
      this.pageOccupiedSubtileWords[phys * 2 + 1] = 0xffffffff;
    }
    this.markTileAllSubtilesDirtyForGpuRender(logicalTile);
  }

  /** pointercancel 롤백 또는 Undo/Redo 브랜치 전환 시 도료 점유 서브타일 합집합만 GPU 재전송 대상으로 표시한다. */
  public markBranchDiffDirtyForGpuRender(fromBranchId: number, toBranchId: number): number {
    const tableA = this.getBranchTable(fromBranchId);
    const tableB = this.getBranchTable(toBranchId);
    let diffCount = 0;
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const pA = tableA[t] ?? 0, pB = tableB[t] ?? 0;
      if (pA !== pB) {
        const occ0 = (this.pageOccupiedSubtileWords[pA * 2] ?? 0) | (this.pageOccupiedSubtileWords[pB * 2] ?? 0);
        const occ1 = (this.pageOccupiedSubtileWords[pA * 2 + 1] ?? 0) | (this.pageOccupiedSubtileWords[pB * 2 + 1] ?? 0);
        if ((occ0 | occ1) !== 0) {
          this.gpuRenderDirtyTileWords[t >>> 5] = (this.gpuRenderDirtyTileWords[t >>> 5] ?? 0) | (1 << (t & 31));
          const subBase = t * SUBTILE_WORDS_PER_TILE;
          this.gpuRenderDirtySubtileWords[subBase] = (this.gpuRenderDirtySubtileWords[subBase] ?? 0) | occ0;
          this.gpuRenderDirtySubtileWords[subBase + 1] = (this.gpuRenderDirtySubtileWords[subBase + 1] ?? 0) | occ1;
          diffCount += 1;
        }
      }
    }
    return diffCount;
  }

  /** 스크롤 진입 또는 WebGPU device.lost 복구 시 실제 도료가 점유된 16x16 서브타일만 희소 재수화한다. */
  public markTileOccupiedSubtilesDirtyForGpuRender(branchId: number, logicalTile: number): boolean {
    this.assertLogicalTile(logicalTile);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    if (phys <= 0) return false;
    const occ0 = this.pageOccupiedSubtileWords[phys * 2] ?? 0;
    const occ1 = this.pageOccupiedSubtileWords[phys * 2 + 1] ?? 0;
    if ((occ0 | occ1) === 0) return false;
    this.gpuRenderDirtyTileWords[logicalTile >>> 5] =
      (this.gpuRenderDirtyTileWords[logicalTile >>> 5] ?? 0) | (1 << (logicalTile & 31));
    const subBase = logicalTile * SUBTILE_WORDS_PER_TILE;
    this.gpuRenderDirtySubtileWords[subBase] = (this.gpuRenderDirtySubtileWords[subBase] ?? 0) | occ0;
    this.gpuRenderDirtySubtileWords[subBase + 1] = (this.gpuRenderDirtySubtileWords[subBase + 1] ?? 0) | occ1;
    return true;
  }

  public markTileAllSubtilesDirtyForGpuRender(logicalTile: number): void {
    this.assertLogicalTile(logicalTile);
    this.gpuRenderDirtyTileWords[logicalTile >>> 5] =
      (this.gpuRenderDirtyTileWords[logicalTile >>> 5] ?? 0) | (1 << (logicalTile & 31));
    const subBase = logicalTile * SUBTILE_WORDS_PER_TILE;
    this.gpuRenderDirtySubtileWords[subBase] = 0xffffffff;
    this.gpuRenderDirtySubtileWords[subBase + 1] = 0xffffffff;
  }

  public consumeOpfsDirtyTilesInto(outTileIndices: Int32Array): number {
    let count = 0;
    for (let w = 0; w < this.macroDirtyWordCount; w += 1) {
      let word = this.opfsDirtyTileWords[w] ?? 0;
      if (word === 0) continue;
      this.opfsDirtyTileWords[w] = 0;
      while (word !== 0) {
        const lsb = word & -word;
        const bit = 31 - Math.clz32(lsb);
        const tileIdx = (w << 5) + bit;
        if (tileIdx < this.maxLogicalTiles && count < outTileIndices.length) {
          outTileIndices[count] = tileIdx;
          count += 1;
        }
        word ^= lsb;
      }
    }
    return count;
  }

  public computeTileCrc32(branchId: number, logicalTile: number): number {
    return computeBytesCrc32(this.readTileReadOnly(branchId, logicalTile));
  }

  public verifyZeroSlabLeakInvariant(): boolean {
    const expectedRefs = new Int32Array(this.maxPhysicalPages + 1);
    for (const table of this.branches.values()) {
      for (let t = 0; t < this.maxLogicalTiles; t += 1) {
        const phys = table[t] ?? 0;
        if (phys > 0) expectedRefs[phys] = (expectedRefs[phys] ?? 0) + 1;
      }
    }
    let livePages = 0;
    for (let p = 1; p <= this.maxPhysicalPages; p += 1) {
      if ((expectedRefs[p] ?? 0) !== (this.pageRefCounts[p] ?? 0)) return false;
      if ((expectedRefs[p] ?? 0) > 0) livePages += 1;
    }
    return livePages === this.allocatedPageCount && livePages + this.freePageTop === this.maxPhysicalPages;
  }

  private acquirePhysicalPage(copyFromPhys: number): number {
    if (this.freePageTop <= 0) {
      throw new Error(`64KB CoW 물리 슬랩 풀 고갈 (상한=${this.maxPhysicalPages})`);
    }
    this.freePageTop -= 1;
    const phys = this.freePageStack[this.freePageTop] ?? 0;
    let slab = this.pageSlabs[phys] ?? null;
    if (slab === null) {
      slab = new Uint8Array(COW_PAGE_SIZE_BYTES);
      this.pageSlabs[phys] = slab;
    }
    const srcSlab = copyFromPhys > 0 ? (this.pageSlabs[copyFromPhys] ?? null) : null;
    if (srcSlab !== null) {
      slab.set(srcSlab);
      this.pageOccupiedSubtileWords[phys * 2] = this.pageOccupiedSubtileWords[copyFromPhys * 2] ?? 0;
      this.pageOccupiedSubtileWords[phys * 2 + 1] = this.pageOccupiedSubtileWords[copyFromPhys * 2 + 1] ?? 0;
    } else {
      slab.fill(0);
      this.pageOccupiedSubtileWords[phys * 2] = 0;
      this.pageOccupiedSubtileWords[phys * 2 + 1] = 0;
    }
    this.pageRefCounts[phys] = 1;
    this.allocatedPageCount += 1;
    return phys;
  }

  private releasePhysicalPage(phys: number): void {
    const nextRef = (this.pageRefCounts[phys] ?? 0) - 1;
    if (nextRef < 0) {
      throw new Error(`물리 슬랩 ${phys} 참조 카운트 언더플로가 발생했습니다.`);
    }
    this.pageRefCounts[phys] = nextRef;
    if (nextRef === 0) {
      this.freePageStack[this.freePageTop] = phys;
      this.freePageTop += 1;
      this.allocatedPageCount -= 1;
    }
  }

  private getBranchTable(branchId: number): Int32Array {
    const table = this.branches.get(branchId);
    if (!table) throw new Error(`존재하지 않는 CoW 브랜치 ID입니다: ${branchId}`);
    return table;
  }

  private assertLogicalTile(logicalTile: number): void {
    if (logicalTile < 0 || logicalTile >= this.maxLogicalTiles) {
      throw new RangeError(`논리 타일 인덱스 범위 초과: ${logicalTile}`);
    }
  }
}
