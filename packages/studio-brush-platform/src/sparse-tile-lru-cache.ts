/**
 * `256×256` 희소 CoW 타일 상주 LRU 캐시 (`COW_TILE_DIM = 256` 래퍼).
 *
 * - 기본 바이트 예산: `50 MiB` (`52,428,800 B` = `320 KiB` 정식 타일 정확히 `160`장).
 * - 이중 연결 리스트(intrusive doubly-linked list) 기반 O(1) 히트 갱신으로 히트 경로 힙 할당 0건을 보장한다.
 * - 더티 타일 추적(`markDirty` / `clearDirty` / `getDirtyKeys`)과 명시적 `evict` · `clear` · `dispose` 훅을 제공한다.
 */
import {
  COW_TILE_DIM,
  COW_TILE_PIXELS,
  type ImmutableCowTilePage,
} from "./extreme-brush-cow-hlc";

export const SPARSE_TILE_DIM = COW_TILE_DIM;
export const SPARSE_TILE_PIXELS = COW_TILE_PIXELS;
export const SPARSE_TILE_RGBA8_BYTES = COW_TILE_PIXELS * 4; // 262,144 B (256 KiB)
export const SPARSE_TILE_OPTICAL_MASS_BYTES = COW_TILE_PIXELS; // 65,536 B (64 KiB)
export const SPARSE_TILE_PAGE_BYTES =
  SPARSE_TILE_RGBA8_BYTES + SPARSE_TILE_OPTICAL_MASS_BYTES; // 327,680 B (320 KiB)
/** 기본 캐시 상한: 50 MiB (정식 256×256 CoW 타일 160장 정확 수용). */
export const DEFAULT_SPARSE_TILE_LRU_MAX_BYTES = 50 * 1024 * 1024;

export type SparseTileEvictionReason = "budget" | "evict" | "clear" | "dispose";

export interface SparseTileEvictionEvent {
  readonly key: number;
  readonly page: ImmutableCowTilePage;
  readonly byteLength: number;
  readonly dirty: boolean;
  readonly reason: SparseTileEvictionReason;
}

export interface SparseTileLruCacheOptions {
  readonly maxBytes?: number;
  readonly onEvict?: (event: SparseTileEvictionEvent) => void;
}

export interface SparseTilePutOptions {
  readonly dirty?: boolean;
}

export interface SparseTileLruCacheStats {
  readonly tileCount: number;
  readonly residentBytes: number;
  readonly maxBytes: number;
  readonly dirtyCount: number;
  readonly hitCount: number;
  readonly missCount: number;
  readonly evictionCount: number;
  readonly budgetEvictionCount: number;
  readonly disposed: boolean;
}

interface CacheNode {
  key: number;
  page: ImmutableCowTilePage | null;
  byteLength: number;
  dirty: boolean;
  prev: CacheNode | null;
  next: CacheNode | null;
}

/** 타일 좌표 `(tx, ty)` (`-32768..32767`)를 `extreme-brush-cow-hlc`와 동일한 32-bit 키로 패킹한다. */
export function packSparseTileKey(tx: number, ty: number): number {
  return ((ty & 0xffff) << 16) | (tx & 0xffff);
}

/** 32-bit 희소 타일 키를 부호 있는 `(tx, ty)` 좌표로 복원한다. */
export function unpackSparseTileKey(key: number): { readonly tx: number; readonly ty: number } {
  return {
    tx: (key << 16) >> 16,
    ty: key >> 16,
  };
}

/** `ImmutableCowTilePage`의 실제 백킹 TypedArray 바이트 합을 반환한다. */
export function measureCowTilePageBytes(page: ImmutableCowTilePage): number {
  return page.rgba8.byteLength + page.opticalMass64K.byteLength;
}

function normalizeMaxBytes(raw: number | undefined): number {
  if (raw === undefined) return DEFAULT_SPARSE_TILE_LRU_MAX_BYTES;
  if (!Number.isFinite(raw) || raw < 0) {
    throw new RangeError(`희소 타일 LRU 바이트 예산은 0 이상 유한 수치여야 해요: ${String(raw)}`);
  }
  return Math.floor(raw);
}

/**
 * 바이트 예산 기반 `256×256` 희소 CoW 타일 LRU 캐시.
 * - `head`가 가장 최근 사용(MRU), `tail`이 가장 오래된(LRU) 노드다.
 * - `onEvict`는 내부 링크·바이트·더티 상태를 먼저 해제한 뒤 호출되므로 재진입이나 예외 시에도 누수 없이 일관성을 유지한다.
 */
export class SparseTileLruCache {
  private readonly maxBytes: number;
  private readonly onEvict?: (event: SparseTileEvictionEvent) => void;
  private readonly nodes = new Map<number, CacheNode>();
  private readonly dirtyKeys = new Set<number>();

  private head: CacheNode | null = null;
  private tail: CacheNode | null = null;
  private residentBytes = 0;
  private hitCount = 0;
  private missCount = 0;
  private evictionCount = 0;
  private budgetEvictionCount = 0;
  private disposed = false;

  constructor(options: SparseTileLruCacheOptions = {}) {
    this.maxBytes = normalizeMaxBytes(options.maxBytes);
    this.onEvict = options.onEvict;
  }

  /** 타일을 조회하고 히트 시 MRU 헤드로 이동한다(할당 0건). */
  get(key: number): ImmutableCowTilePage | undefined {
    if (this.disposed) return undefined;
    const node = this.nodes.get(key);
    if (!node || !node.page) {
      this.missCount += 1;
      return undefined;
    }
    this.hitCount += 1;
    this.moveToHead(node);
    return node.page;
  }

  /** LRU 순서나 히트/미스 카운터를 변경하지 않고 타일을 읽는다. */
  peek(key: number): ImmutableCowTilePage | undefined {
    if (this.disposed) return undefined;
    return this.nodes.get(key)?.page ?? undefined;
  }

  has(key: number): boolean {
    return !this.disposed && this.nodes.has(key);
  }

  /**
   * 타일을 삽입하거나 갱신하고 바이트 예산 초과 시 LRU 테일부터 결정론적으로 퇴거한다.
   * 내부 상태 불변식(`residentBytes <= maxBytes`, 중복 키 0건)을 먼저 복원한 뒤 `onEvict`를 호출하므로
   * 재진입·예외 상황에서도 누수나 고아 노드가 생기지 않는다.
   * 캐시가 파기되었거나 단일 타일 크기가 `maxBytes`보다 크면 기존 엔트리를 건드리지 않고 `false`를 반환한다.
   */
  put(key: number, page: ImmutableCowTilePage, options?: SparseTilePutOptions): boolean {
    if (this.disposed) return false;
    const byteLength = measureCowTilePageBytes(page);
    if (byteLength > this.maxBytes) return false;

    let evicted: SparseTileEvictionEvent[] | null;
    const existing = this.nodes.get(key);
    if (existing) {
      this.residentBytes += byteLength - existing.byteLength;
      existing.page = page;
      existing.byteLength = byteLength;
      if (options?.dirty === true) {
        existing.dirty = true;
        this.dirtyKeys.add(key);
      } else if (options?.dirty === false) {
        existing.dirty = false;
        this.dirtyKeys.delete(key);
      }
      this.moveToHead(existing);
      evicted = this.evictUntilWithinBudget(this.maxBytes);
    } else {
      evicted = this.evictUntilWithinBudget(this.maxBytes - byteLength);
      const dirty = options?.dirty === true;
      const node: CacheNode = {
        key,
        page,
        byteLength,
        dirty,
        prev: null,
        next: null,
      };
      this.nodes.set(key, node);
      if (dirty) this.dirtyKeys.add(key);
      this.residentBytes += byteLength;
      this.insertAtHead(node);
    }

    this.dispatchEvictions(evicted);
    return !this.disposed && this.nodes.has(key);
  }

  markDirty(key: number): boolean {
    if (this.disposed) return false;
    const node = this.nodes.get(key);
    if (!node) return false;
    node.dirty = true;
    this.dirtyKeys.add(key);
    return true;
  }

  clearDirty(key: number): boolean {
    if (this.disposed) return false;
    const node = this.nodes.get(key);
    if (!node || !node.dirty) return false;
    node.dirty = false;
    this.dirtyKeys.delete(key);
    return true;
  }

  isDirty(key: number): boolean {
    return !this.disposed && this.dirtyKeys.has(key);
  }

  getDirtyKeys(): number[] {
    return Array.from(this.dirtyKeys);
  }

  /** 지정 타일 하나를 즉시 퇴거하고 참조 체인을 끊은 뒤 `onEvict`를 호출한다. */
  evict(key: number): boolean {
    if (this.disposed) return false;
    const node = this.nodes.get(key);
    if (!node) return false;
    const event = this.releaseNode(node, "evict");
    if (event !== null) this.dispatchEvictions([event]);
    return true;
  }

  /** 모든 상주 타일을 비우지만 캐시 인스턴스는 계속 재사용할 수 있다. */
  clear(): number {
    return this.drainAll("clear");
  }

  /** 멱등 파기 — 모든 상주 타일·링크·더티 집합을 해제하고 이후 접근을 차단한다. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.drainAll("dispose");
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  /** MRU(헤드)→LRU(테일) 순서를 반환한다(진단·검증용). */
  tileKeysMruToLru(): number[] {
    const out: number[] = [];
    let current = this.head;
    while (current !== null) {
      out.push(current.key);
      current = current.next;
    }
    return out;
  }

  stats(): SparseTileLruCacheStats {
    return Object.freeze({
      tileCount: this.nodes.size,
      residentBytes: this.residentBytes,
      maxBytes: this.maxBytes,
      dirtyCount: this.dirtyKeys.size,
      hitCount: this.hitCount,
      missCount: this.missCount,
      evictionCount: this.evictionCount,
      budgetEvictionCount: this.budgetEvictionCount,
      disposed: this.disposed,
    });
  }

  private evictUntilWithinBudget(targetMaxBytes: number): SparseTileEvictionEvent[] | null {
    let evicted: SparseTileEvictionEvent[] | null = null;
    while (this.residentBytes > targetMaxBytes && this.tail !== null) {
      const event = this.releaseNode(this.tail, "budget");
      if (event !== null) {
        if (evicted === null) evicted = [];
        evicted.push(event);
      }
    }
    return evicted;
  }

  private drainAll(reason: "clear" | "dispose"): number {
    let removed = 0;
    let evicted: SparseTileEvictionEvent[] | null = null;
    while (this.tail !== null) {
      const event = this.releaseNode(this.tail, reason);
      if (event !== null) {
        if (evicted === null) evicted = [];
        evicted.push(event);
      }
      removed += 1;
    }
    this.nodes.clear();
    this.dirtyKeys.clear();
    this.head = null;
    this.tail = null;
    this.residentBytes = 0;
    this.dispatchEvictions(evicted);
    return removed;
  }

  private dispatchEvictions(evicted: readonly SparseTileEvictionEvent[] | null): void {
    if (evicted === null || !this.onEvict) return;
    let hasError = false;
    let firstError: unknown;
    for (let i = 0; i < evicted.length; i += 1) {
      try {
        this.onEvict(evicted[i]!);
      } catch (error) {
        if (!hasError) {
          firstError = error;
          hasError = true;
        }
      }
    }
    if (hasError) throw firstError;
  }

  private insertAtHead(node: CacheNode): void {
    node.prev = null;
    node.next = this.head;
    if (this.head !== null) {
      this.head.prev = node;
    } else {
      this.tail = node;
    }
    this.head = node;
  }

  private unlinkNode(node: CacheNode): void {
    const prev = node.prev;
    const next = node.next;
    if (prev !== null) {
      prev.next = next;
    } else if (this.head === node) {
      this.head = next;
    }
    if (next !== null) {
      next.prev = prev;
    } else if (this.tail === node) {
      this.tail = prev;
    }
    node.prev = null;
    node.next = null;
  }

  private moveToHead(node: CacheNode): void {
    if (this.head === node) return;
    this.unlinkNode(node);
    this.insertAtHead(node);
  }

  private releaseNode(node: CacheNode, reason: SparseTileEvictionReason): SparseTileEvictionEvent | null {
    const page = node.page;
    const { key, byteLength, dirty } = node;
    this.unlinkNode(node);
    this.nodes.delete(key);
    if (dirty) this.dirtyKeys.delete(key);
    this.residentBytes -= byteLength;
    node.page = null;
    node.dirty = false;
    this.evictionCount += 1;
    if (reason === "budget") this.budgetEvictionCount += 1;
    if (page !== null && this.onEvict) {
      return { key, page, byteLength, dirty, reason };
    }
    return null;
  }
}
