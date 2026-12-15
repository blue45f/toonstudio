/**
 * 64KB (128x128 RGBA8 타일) Copy-on-Write 슬랩 스냅샷 스토어 및 이중 하드웨어 더티 비트맵.
 * - pageWordSlabs(Uint32Array 뷰 캐시)와 2-엔트리 MRU 브랜치 테이블 캐시로 핫패스 해시 조회·바이트 패킹을 제거한다.
 */

export const COW_PAGE_SIZE_BYTES = 65_536 as const;
export const COW_PAGE_WORD_LENGTH = 16_384 as const;
export const COW_TILE_DIM_PX = 128 as const;
export const WGSL_SUBTILE_DIM_PX = 16 as const;
export const SUBTILES_PER_AXIS = 8 as const;
export const SUBTILE_WORDS_PER_TILE = 2 as const;

const [CRC32_T0, CRC32_T1, CRC32_T2, CRC32_T3] = (() => {
  const t0 = new Uint32Array(256), t1 = new Uint32Array(256), t2 = new Uint32Array(256), t3 = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    t0[i] = c >>> 0;
  }
  for (let i = 0; i < 256; i += 1) {
    const c0 = t0[i] ?? 0, c1 = (c0 >>> 8) ^ (t0[c0 & 0xff] ?? 0);
    const c2 = (c1 >>> 8) ^ (t0[c1 & 0xff] ?? 0), c3 = (c2 >>> 8) ^ (t0[c2 & 0xff] ?? 0);
    t1[i] = c1 >>> 0; t2[i] = c2 >>> 0; t3[i] = c3 >>> 0;
  }
  return [t0, t1, t2, t3] as const;
})();

export function computeWordsCrc32(words: Uint32Array): number {
  let crc = 0xffffffff;
  for (let wIdx = 0; wIdx < words.length; wIdx += 1) {
    const q = (crc ^ (words[wIdx] ?? 0)) >>> 0;
    crc = ((CRC32_T3[q & 0xff] ?? 0) ^ (CRC32_T2[(q >>> 8) & 0xff] ?? 0) ^ (CRC32_T1[(q >>> 16) & 0xff] ?? 0) ^ (CRC32_T0[q >>> 24] ?? 0)) >>> 0;
  }
  return (~crc) >>> 0;
}

export function computeBytesCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff, i = 0;
  const len = bytes.byteLength;
  if ((bytes.byteOffset & 3) === 0 && len >= 16) {
    const wordLen = len >>> 2;
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, wordLen);
    for (let wIdx = 0; wIdx < wordLen; wIdx += 1) {
      const q = (crc ^ (words[wIdx] ?? 0)) >>> 0;
      crc = ((CRC32_T3[q & 0xff] ?? 0) ^ (CRC32_T2[(q >>> 8) & 0xff] ?? 0) ^ (CRC32_T1[(q >>> 16) & 0xff] ?? 0) ^ (CRC32_T0[q >>> 24] ?? 0)) >>> 0;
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
  private readonly zeroWords = new Uint32Array(this.zeroPage.buffer);
  private readonly pageSlabs: (Uint8Array | null)[];
  private readonly pageWordSlabs: (Uint32Array | null)[];
  private readonly pageRefCounts: Int32Array;
  private readonly pageOccupiedSubtileWords: Uint32Array;
  private readonly freePageStack: Int32Array;
  private freePageTop: number;
  private allocatedPageCount = 0;

  private nextBranchId = 2;
  private readonly branches = new Map<number, Int32Array>();
  private mruBranchIdA = -1;
  private mruBranchTableA: Int32Array | null = null;
  private mruBranchIdB = -1;
  private mruBranchTableB: Int32Array | null = null;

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
    this.pageWordSlabs = new Array<Uint32Array | null>(maxPhysicalPages + 1).fill(null);
    this.pageRefCounts = new Int32Array(maxPhysicalPages + 1);
    this.pageOccupiedSubtileWords = new Uint32Array((maxPhysicalPages + 1) * SUBTILE_WORDS_PER_TILE);
    this.freePageStack = new Int32Array(maxPhysicalPages);
    this.freePageTop = maxPhysicalPages;

    for (let p = 1; p <= maxPhysicalPages; p += 1) {
      this.freePageStack[maxPhysicalPages - p] = p;
      if (eagerPreallocate) {
        const slab = new Uint8Array(COW_PAGE_SIZE_BYTES);
        this.pageSlabs[p] = slab;
        this.pageWordSlabs[p] = new Uint32Array(slab.buffer);
      }
    }

    this.opfsDirtyTileWords = new Uint32Array(this.macroDirtyWordCount);
    this.gpuRenderDirtyTileWords = new Uint32Array(this.macroDirtyWordCount);
    this.gpuRenderDirtySubtileWords = new Uint32Array(maxLogicalTiles * SUBTILE_WORDS_PER_TILE);

    const rootTable = new Int32Array(maxLogicalTiles);
    this.branches.set(this.rootBranchId, rootTable);
    this.mruBranchIdA = this.rootBranchId;
    this.mruBranchTableA = rootTable;
  }

  public get activePhysicalPagesCount(): number { return this.allocatedPageCount; }
  public hasBranch(branchId: number): boolean { return this.branches.has(branchId); }

  public forkSnapshot(sourceBranchId: number): number {
    const cloned = new Int32Array(this.getBranchTable(sourceBranchId));
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const phys = cloned[t] ?? 0;
      if (phys > 0) this.pageRefCounts[phys] = (this.pageRefCounts[phys] ?? 0) + 1;
    }
    const branchId = this.nextBranchId;
    this.nextBranchId += 1;
    this.branches.set(branchId, cloned);
    this.mruBranchIdB = this.mruBranchIdA; this.mruBranchTableB = this.mruBranchTableA;
    this.mruBranchIdA = branchId; this.mruBranchTableA = cloned;
    return branchId;
  }

  public discardBranch(branchId: number): void {
    if (branchId === this.rootBranchId) throw new Error("루트 CoW 브랜치는 폐기할 수 없습니다.");
    const table = this.getBranchTable(branchId);
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const phys = table[t] ?? 0;
      if (phys > 0) this.releasePhysicalPage(phys);
    }
    this.branches.delete(branchId);
    if (this.mruBranchIdA === branchId) { this.mruBranchIdA = -1; this.mruBranchTableA = null; }
    if (this.mruBranchIdB === branchId) { this.mruBranchIdB = -1; this.mruBranchTableB = null; }
  }

  public readTileReadOnly(branchId: number, logicalTile: number): Uint8Array {
    this.assertLogicalTile(logicalTile);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    return phys === 0 ? this.zeroPage : (this.pageSlabs[phys] ?? this.zeroPage);
  }

  public readTileWordsReadOnly(branchId: number, logicalTile: number): Uint32Array {
    this.assertLogicalTile(logicalTile);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    return phys === 0 ? this.zeroWords : (this.pageWordSlabs[phys] ?? this.zeroWords);
  }

  public isTileMappedNonZero(branchId: number, logicalTile: number): boolean {
    this.assertLogicalTile(logicalTile);
    return (this.getBranchTable(branchId)[logicalTile] ?? 0) > 0;
  }

  public acquireWritableTileWords(branchId: number, logicalTile: number): Uint32Array {
    this.assertLogicalTile(logicalTile);
    const phys = this.ensureExclusivePhysicalPage(this.getBranchTable(branchId), logicalTile);
    const words = this.pageWordSlabs[phys];
    if (!words) throw new Error(`물리 워드 슬랩 ${phys}가 초기화되지 않았습니다.`);
    return words;
  }

  public commitDirtySubtileMask(branchId: number, logicalTile: number, subMask0: number, subMask1: number): void {
    if ((subMask0 | subMask1) === 0) return;
    this.assertLogicalTile(logicalTile);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    if (phys <= 0) return;
    const macroWord = logicalTile >>> 5, macroBit = 1 << (logicalTile & 31);
    this.opfsDirtyTileWords[macroWord] = (this.opfsDirtyTileWords[macroWord] ?? 0) | macroBit;
    this.gpuRenderDirtyTileWords[macroWord] = (this.gpuRenderDirtyTileWords[macroWord] ?? 0) | macroBit;
    const subBase = logicalTile * SUBTILE_WORDS_PER_TILE, occBase = phys * SUBTILE_WORDS_PER_TILE;
    this.gpuRenderDirtySubtileWords[subBase] = ((this.gpuRenderDirtySubtileWords[subBase] ?? 0) | subMask0) >>> 0;
    this.gpuRenderDirtySubtileWords[subBase + 1] = ((this.gpuRenderDirtySubtileWords[subBase + 1] ?? 0) | subMask1) >>> 0;
    this.pageOccupiedSubtileWords[occBase] = ((this.pageOccupiedSubtileWords[occBase] ?? 0) | subMask0) >>> 0;
    this.pageOccupiedSubtileWords[occBase + 1] = ((this.pageOccupiedSubtileWords[occBase + 1] ?? 0) | subMask1) >>> 0;
  }

  public writeTileSubregion(
    branchId: number, logicalTile: number, byteOffset: number, srcBytes: Uint8Array, subtileHintX = -1, subtileHintY = -1,
  ): void {
    this.assertLogicalTile(logicalTile);
    if (byteOffset < 0 || byteOffset + srcBytes.byteLength > COW_PAGE_SIZE_BYTES) {
      throw new RangeError(`64KB CoW 페이지 범위를 초과한 쓰기 오프셋입니다: ${byteOffset}`);
    }
    const phys = this.ensureExclusivePhysicalPage(this.getBranchTable(branchId), logicalTile);
    this.pageSlabs[phys]!.set(srcBytes, byteOffset);

    let mask0 = 0, mask1 = 0;
    if (subtileHintX >= 0 && subtileHintY >= 0) {
      const subIdx = ((subtileHintY & 7) << 3) | (subtileHintX & 7);
      if (subIdx < 32) mask0 |= 1 << subIdx; else mask1 |= 1 << (subIdx - 32);
    } else {
      const firstPx = byteOffset >>> 2, lastPx = Math.max(firstPx, (byteOffset + srcBytes.byteLength - 1) >>> 2);
      const sx0 = (firstPx & 127) >>> 4, sy0 = (firstPx >>> 7) >>> 4;
      const sx1 = (lastPx & 127) >>> 4, sy1 = (lastPx >>> 7) >>> 4;
      const minX = Math.min(sx0, sx1), maxX = Math.min(7, Math.max(sx0, sx1));
      const minY = Math.min(sy0, sy1), maxY = Math.min(7, Math.max(sy0, sy1));
      for (let sy = minY; sy <= maxY; sy += 1) {
        for (let sx = minX; sx <= maxX; sx += 1) {
          const subIdx = (sy << 3) | sx;
          if (subIdx < 32) mask0 |= 1 << subIdx; else mask1 |= 1 << (subIdx - 32);
        }
      }
    }
    this.commitDirtySubtileMask(branchId, logicalTile, mask0 >>> 0, mask1 >>> 0);
  }

  public overwriteFullTile(branchId: number, logicalTile: number, fullPage64Kb: Uint8Array): void {
    if (fullPage64Kb.byteLength !== COW_PAGE_SIZE_BYTES) {
      throw new RangeError(`전체 타일 덮어쓰기는 정확히 ${COW_PAGE_SIZE_BYTES}B여야 합니다.`);
    }
    this.assertLogicalTile(logicalTile);
    const phys = this.ensureExclusivePhysicalPage(this.getBranchTable(branchId), logicalTile);
    this.pageSlabs[phys]!.set(fullPage64Kb, 0);
    this.commitDirtySubtileMask(branchId, logicalTile, 0xffffffff, 0xffffffff);
  }

  public markBranchDiffDirtyForGpuRender(fromBranchId: number, toBranchId: number, alsoMarkOpfsDirty = false): number {
    const tableA = this.getBranchTable(fromBranchId), tableB = this.getBranchTable(toBranchId);
    let diffCount = 0;
    for (let t = 0; t < this.maxLogicalTiles; t += 1) {
      const pA = tableA[t] ?? 0, pB = tableB[t] ?? 0;
      if (pA !== pB) {
        const macroWord = t >>> 5, macroBit = 1 << (t & 31);
        if (alsoMarkOpfsDirty) this.opfsDirtyTileWords[macroWord] = (this.opfsDirtyTileWords[macroWord] ?? 0) | macroBit;
        const occ0 = (this.pageOccupiedSubtileWords[pA * 2] ?? 0) | (this.pageOccupiedSubtileWords[pB * 2] ?? 0);
        const occ1 = (this.pageOccupiedSubtileWords[pA * 2 + 1] ?? 0) | (this.pageOccupiedSubtileWords[pB * 2 + 1] ?? 0);
        if ((occ0 | occ1) !== 0) {
          this.gpuRenderDirtyTileWords[macroWord] = (this.gpuRenderDirtyTileWords[macroWord] ?? 0) | macroBit;
          const subBase = t * SUBTILE_WORDS_PER_TILE;
          this.gpuRenderDirtySubtileWords[subBase] = (this.gpuRenderDirtySubtileWords[subBase] ?? 0) | occ0;
          this.gpuRenderDirtySubtileWords[subBase + 1] = (this.gpuRenderDirtySubtileWords[subBase + 1] ?? 0) | occ1;
          diffCount += 1;
        }
      }
    }
    return diffCount;
  }

  public markTileOccupiedSubtilesDirtyForGpuRender(branchId: number, logicalTile: number): boolean {
    this.assertLogicalTile(logicalTile);
    const phys = this.getBranchTable(branchId)[logicalTile] ?? 0;
    if (phys <= 0) return false;
    const occ0 = this.pageOccupiedSubtileWords[phys * 2] ?? 0, occ1 = this.pageOccupiedSubtileWords[phys * 2 + 1] ?? 0;
    if ((occ0 | occ1) === 0) return false;
    this.gpuRenderDirtyTileWords[logicalTile >>> 5] = (this.gpuRenderDirtyTileWords[logicalTile >>> 5] ?? 0) | (1 << (logicalTile & 31));
    const subBase = logicalTile * SUBTILE_WORDS_PER_TILE;
    this.gpuRenderDirtySubtileWords[subBase] = (this.gpuRenderDirtySubtileWords[subBase] ?? 0) | occ0;
    this.gpuRenderDirtySubtileWords[subBase + 1] = (this.gpuRenderDirtySubtileWords[subBase + 1] ?? 0) | occ1;
    return true;
  }

  public markTileAllSubtilesDirtyForGpuRender(logicalTile: number): void {
    this.assertLogicalTile(logicalTile);
    this.gpuRenderDirtyTileWords[logicalTile >>> 5] = (this.gpuRenderDirtyTileWords[logicalTile >>> 5] ?? 0) | (1 << (logicalTile & 31));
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
        const tileIdx = (w << 5) + (31 - Math.clz32(lsb));
        if (tileIdx < this.maxLogicalTiles && count < outTileIndices.length) { outTileIndices[count] = tileIdx; count += 1; }
        word ^= lsb;
      }
    }
    return count;
  }

  public computeTileCrc32(branchId: number, logicalTile: number): number {
    return computeWordsCrc32(this.readTileWordsReadOnly(branchId, logicalTile));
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

  private ensureExclusivePhysicalPage(table: Int32Array, logicalTile: number): number {
    let phys = table[logicalTile] ?? 0;
    if (phys === 0) {
      phys = this.acquirePhysicalPage(0); table[logicalTile] = phys;
    } else if ((this.pageRefCounts[phys] ?? 0) > 1) {
      const sharedPhys = phys;
      phys = this.acquirePhysicalPage(sharedPhys);
      this.releasePhysicalPage(sharedPhys);
      table[logicalTile] = phys;
    }
    return phys;
  }

  private acquirePhysicalPage(copyFromPhys: number): number {
    if (this.freePageTop <= 0) throw new Error(`64KB CoW 물리 슬랩 풀 고갈 (상한=${this.maxPhysicalPages})`);
    this.freePageTop -= 1;
    const phys = this.freePageStack[this.freePageTop] ?? 0;
    let slab = this.pageSlabs[phys] ?? null;
    if (slab === null) {
      slab = new Uint8Array(COW_PAGE_SIZE_BYTES);
      this.pageSlabs[phys] = slab;
      this.pageWordSlabs[phys] = new Uint32Array(slab.buffer);
    }
    const srcSlab = copyFromPhys > 0 ? (this.pageSlabs[copyFromPhys] ?? null) : null;
    if (srcSlab !== null) {
      slab.set(srcSlab);
      this.pageOccupiedSubtileWords[phys * 2] = this.pageOccupiedSubtileWords[copyFromPhys * 2] ?? 0;
      this.pageOccupiedSubtileWords[phys * 2 + 1] = this.pageOccupiedSubtileWords[copyFromPhys * 2 + 1] ?? 0;
    } else {
      this.pageWordSlabs[phys]!.fill(0);
      this.pageOccupiedSubtileWords[phys * 2] = 0; this.pageOccupiedSubtileWords[phys * 2 + 1] = 0;
    }
    this.pageRefCounts[phys] = 1; this.allocatedPageCount += 1;
    return phys;
  }

  private releasePhysicalPage(phys: number): void {
    const nextRef = (this.pageRefCounts[phys] ?? 0) - 1;
    if (nextRef < 0) throw new Error(`물리 슬랩 ${phys} 참조 카운트 언더플로가 발생했습니다.`);
    this.pageRefCounts[phys] = nextRef;
    if (nextRef === 0) {
      this.freePageStack[this.freePageTop] = phys;
      this.freePageTop += 1; this.allocatedPageCount -= 1;
    }
  }

  private getBranchTable(branchId: number): Int32Array {
    if (branchId === this.mruBranchIdA && this.mruBranchTableA !== null) return this.mruBranchTableA;
    if (branchId === this.mruBranchIdB && this.mruBranchTableB !== null) return this.mruBranchTableB;
    const table = this.branches.get(branchId);
    if (!table) throw new Error(`존재하지 않는 CoW 브랜치 ID입니다: ${branchId}`);
    this.mruBranchIdB = this.mruBranchIdA; this.mruBranchTableB = this.mruBranchTableA;
    this.mruBranchIdA = branchId; this.mruBranchTableA = table;
    return table;
  }

  private assertLogicalTile(logicalTile: number): void {
    if (logicalTile < 0 || logicalTile >= this.maxLogicalTiles) {
      throw new RangeError(`논리 타일 인덱스 범위 초과: ${logicalTile}`);
    }
  }
}
