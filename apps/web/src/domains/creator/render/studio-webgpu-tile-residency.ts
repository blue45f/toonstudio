/**
 * WebGPU tile staging/mirror residency backed by `@toonstudio/studio-brush-platform`'s
 * `SparseTileLruCache` (default `50 MiB` = 160 `256×256` CoW tiles or 25 `512×512` RGBA16F tiles).
 *
 * Safety invariants:
 * - Signed 16-bit coordinate validation (`-32768..32767`) before `packSparseTileKey(tx, ty)` so
 *   out-of-range coordinates or `bigint` tile indices can never wrap silently.
 * - Dirty tile protection: flush synchronously while the tile is still resident. A missing or failed
 *   acknowledgement prevents removal or replacement; the underlying LRU eviction callback is cleanup only.
 * - Active pins protect tiles from replacement/removal, including clear and dispose.
 */

import {
  DEFAULT_SPARSE_TILE_LRU_MAX_BYTES,
  SparseTileLruCache,
  measureCowTilePageBytes,
  packSparseTileKey,
  unpackSparseTileKey,
  type SparseTileEvictionEvent,
  type SparseTileLruCacheStats,
} from "@toonstudio/studio-brush-platform/sparse-tile-lru-cache";

export const SPARSE_TILE_COORD_MIN = -32_768 as const;
export const SPARSE_TILE_COORD_MAX = 32_767 as const;
const EMPTY_OPTICAL_MASS = new Uint8Array(0);

export interface StudioWebGpuResidentTile {
  readonly tx: number;
  readonly ty: number;
  readonly tileId: string;
  readonly revision: number;
  readonly contentDigest: string | null;
  readonly bytes: Uint8Array;
  readonly opticalMass64K: Uint8Array;
  readonly byteLength: number;
  readonly dirty: boolean;
}

export interface StudioWebGpuTileResidencyOptions {
  readonly maxBytes?: number;
  /** Synchronous flush acknowledgement; only an explicit synchronous true acknowledges; throwing or any other result prevents removal. */
  readonly onFlushDirtyTile?: (
    tx: number,
    ty: number,
    entry: StudioWebGpuResidentTile,
  ) => boolean;
}

export interface StudioWebGpuTileResidencyStats extends SparseTileLruCacheStats {
  readonly pinnedCount: number;
  readonly flushedDirtyCount: number;
}

interface ResidentMeta {
  readonly tileId: string;
  revision: number;
  contentDigest: string | null;
}

export function isValidSparseTileCoord(tx: unknown, ty: unknown): tx is number {
  return (
    typeof tx === "number"
    && typeof ty === "number"
    && Number.isSafeInteger(tx)
    && Number.isSafeInteger(ty)
    && tx >= SPARSE_TILE_COORD_MIN
    && tx <= SPARSE_TILE_COORD_MAX
    && ty >= SPARSE_TILE_COORD_MIN
    && ty <= SPARSE_TILE_COORD_MAX
  );
}

export function assertValidSparseTileCoord(tx: number, ty: number): number {
  if (!isValidSparseTileCoord(tx, ty)) {
    throw new RangeError(
      `타일 좌표는 signed 16-bit 범위(${SPARSE_TILE_COORD_MIN}..${SPARSE_TILE_COORD_MAX})여야 해요: (${String(tx)}, ${String(ty)})`,
    );
  }
  return packSparseTileKey(tx, ty);
}

export class StudioWebGpuTileResidency {
  private readonly maxBytes: number;
  private readonly onFlushDirtyTile?: (
    tx: number,
    ty: number,
    entry: StudioWebGpuResidentTile,
  ) => boolean;
  private readonly cache: SparseTileLruCache;
  private readonly meta = new Map<number, ResidentMeta>();
  private readonly pinCounts = new Map<number, number>();
  private flushedDirtyCount = 0;
  private flushing = false;

  constructor(options: StudioWebGpuTileResidencyOptions = {}) {
    this.maxBytes = options.maxBytes ?? DEFAULT_SPARSE_TILE_LRU_MAX_BYTES;
    this.onFlushDirtyTile = options.onFlushDirtyTile;
    this.cache = new SparseTileLruCache({
      maxBytes: this.maxBytes,
      onEvict: (event) => this.handleEviction(event),
    });
  }

  get(tx: number, ty: number): StudioWebGpuResidentTile | undefined {
    const key = assertValidSparseTileCoord(tx, ty);
    const page = this.flushing ? this.cache.peek(key) : this.cache.get(key);
    if (!page) return undefined;
    return this.materialize(tx, ty, key, this.flushing ? page.rgba8.slice() : page.rgba8,
      this.flushing ? page.opticalMass64K.slice() : page.opticalMass64K, this.cache.isDirty(key));
  }

  peek(tx: number, ty: number): StudioWebGpuResidentTile | undefined {
    const key = assertValidSparseTileCoord(tx, ty);
    const page = this.cache.peek(key);
    if (!page) return undefined;
    return this.materialize(tx, ty, key, this.flushing ? page.rgba8.slice() : page.rgba8,
      this.flushing ? page.opticalMass64K.slice() : page.opticalMass64K, this.cache.isDirty(key));
  }

  has(tx: number, ty: number): boolean {
    return this.cache.has(assertValidSparseTileCoord(tx, ty));
  }

  put(input: {
    readonly tx: number;
    readonly ty: number;
    readonly bytes: Uint8Array;
    readonly opticalMass64K?: Uint8Array;
    readonly revision?: number;
    readonly contentDigest?: string | null;
    readonly dirty?: boolean;
  }): boolean {
    const key = assertValidSparseTileCoord(input.tx, input.ty);
    if (this.cache.isDisposed() || this.flushing || (this.pinCounts.get(key) ?? 0) > 0) return false;
    const opticalMass64K = input.opticalMass64K ?? EMPTY_OPTICAL_MASS;
    const page = { rgba8: input.bytes, opticalMass64K };
    const byteLength = measureCowTilePageBytes(page);
    if (byteLength > this.maxBytes) return false;

    const existingPage = this.cache.peek(key);
    if (existingPage && this.cache.isDirty(key) && !this.flushKey(key)) return false;
    const deltaBytes = existingPage ? byteLength - measureCowTilePageBytes(existingPage) : byteLength;
    const required = Math.max(0, this.cache.stats().residentBytes + deltaBytes - this.maxBytes);
    if (required > 0 && !this.evictUnpinnedBytes(required, key)) {
      return false;
    }

    const previousMeta = this.meta.get(key);
    this.meta.set(key, {
      tileId: `${input.tx}:${input.ty}`,
      revision: input.revision ?? 0,
      contentDigest: input.contentDigest ?? null,
    });
    const stored = this.cache.put(key, page, input.dirty === undefined ? undefined : { dirty: input.dirty });
    if (!stored) {
      if (previousMeta) this.meta.set(key, previousMeta);
      else this.meta.delete(key);
      return false;
    }
    return true;
  }

  markDirty(tx: number, ty: number): boolean {
    if (this.flushing) return false;
    return this.cache.markDirty(assertValidSparseTileCoord(tx, ty));
  }

  clearDirty(tx: number, ty: number): boolean {
    if (this.flushing) return false;
    return this.cache.clearDirty(assertValidSparseTileCoord(tx, ty));
  }

  isDirty(tx: number, ty: number): boolean {
    return this.cache.isDirty(assertValidSparseTileCoord(tx, ty));
  }

  pin(tx: number, ty: number): boolean {
    const key = assertValidSparseTileCoord(tx, ty);
    if (this.flushing || !this.cache.has(key)) return false;
    this.cache.get(key);
    this.pinCounts.set(key, (this.pinCounts.get(key) ?? 0) + 1);
    return true;
  }

  unpin(tx: number, ty: number): boolean {
    const key = assertValidSparseTileCoord(tx, ty);
    const count = this.pinCounts.get(key) ?? 0;
    if (this.flushing || count <= 0) return false;
    if (count === 1) this.pinCounts.delete(key);
    else this.pinCounts.set(key, count - 1);
    return true;
  }

  isPinned(tx: number, ty: number): boolean {
    return (this.pinCounts.get(assertValidSparseTileCoord(tx, ty)) ?? 0) > 0;
  }

  flushTile(tx: number, ty: number): boolean {
    return this.flushKey(assertValidSparseTileCoord(tx, ty));
  }

  flushAllDirty(): number {
    let flushed = 0;
    for (const key of this.cache.getDirtyKeys()) {
      const { tx, ty } = unpackSparseTileKey(key);
      if (this.flushTile(tx, ty)) flushed += 1;
    }
    return flushed;
  }

  evict(tx: number, ty: number): boolean {
    const key = assertValidSparseTileCoord(tx, ty);
    if (this.flushing || (this.pinCounts.get(key) ?? 0) > 0
      || (this.cache.isDirty(key) && !this.flushKey(key))) return false;
    return this.cache.evict(key);
  }

  clear(): number {
    if (!this.prepareClear()) return 0;
    return this.cache.clear();
  }

  dispose(): boolean {
    if (this.cache.isDisposed()) return true;
    if (!this.prepareClear()) return false;
    this.cache.dispose();
    return true;
  }

  private prepareClear(): boolean {
    if (this.flushing || this.pinCounts.size > 0) return false;
    this.flushAllDirty();
    return this.cache.getDirtyKeys().length === 0;
  }

  private flushKey(key: number): boolean {
    if (this.flushing || !this.cache.isDirty(key) || !this.onFlushDirtyTile) return false;
    const page = this.cache.peek(key);
    if (!page) return false;
    const { tx, ty } = unpackSparseTileKey(key);
    this.flushing = true;
    try {
      // Snapshot the bytes so a failing consumer cannot mutate the resident page passed to it.
      const entry = this.materialize(tx, ty, key, page.rgba8.slice(), page.opticalMass64K.slice(), true);
      const result: unknown = this.onFlushDirtyTile(tx, ty, entry);
      if (result !== true) {
        // A thenable is not a synchronous durability acknowledgement.
        if (result && typeof (result as PromiseLike<unknown>).then === "function") void Promise.resolve(result).catch(() => {});
        return false;
      }
      if (!this.cache.clearDirty(key)) return false;
      this.flushedDirtyCount += 1;
      return true;
    } catch {
      return false;
    } finally {
      this.flushing = false;
    }
  }

  stats(): StudioWebGpuTileResidencyStats {
    return Object.freeze({
      ...this.cache.stats(),
      pinnedCount: this.pinCounts.size,
      flushedDirtyCount: this.flushedDirtyCount,
    });
  }

  private evictUnpinnedBytes(bytesNeeded: number, protectedKey: number): boolean {
    const order = this.cache.tileKeysMruToLru();
    const candidates: { key: number; bytes: number }[] = [];
    let available = 0;
    for (let i = order.length - 1; i >= 0 && available < bytesNeeded; i -= 1) {
      const key = order[i]!;
      if (key === protectedKey || (this.pinCounts.get(key) ?? 0) > 0
        || (this.cache.isDirty(key) && !this.onFlushDirtyTile)) continue;
      const page = this.cache.peek(key);
      if (!page) continue;
      const bytes = measureCowTilePageBytes(page);
      candidates.push({ key, bytes });
      available += bytes;
    }
    if (available < bytesNeeded) return false;
    for (const { key } of candidates) {
      if (this.cache.isDirty(key) && !this.flushKey(key)) return false;
    }
    for (const candidate of candidates) this.cache.evict(candidate.key);
    return true;
  }

  private handleEviction(event: SparseTileEvictionEvent): void {
    // The underlying LRU has already released the page. Flush must happen before entering it.
    this.meta.delete(event.key);
    this.pinCounts.delete(event.key);
  }

  private materialize(
    tx: number,
    ty: number,
    key: number,
    bytes: Uint8Array,
    opticalMass64K: Uint8Array,
    dirty: boolean,
  ): StudioWebGpuResidentTile {
    const meta = this.meta.get(key);
    return Object.freeze({
      tx,
      ty,
      tileId: meta?.tileId ?? `${tx}:${ty}`,
      revision: meta?.revision ?? 0,
      contentDigest: meta?.contentDigest ?? null,
      bytes,
      opticalMass64K,
      byteLength: bytes.byteLength + opticalMass64K.byteLength,
      dirty,
    });
  }
}
