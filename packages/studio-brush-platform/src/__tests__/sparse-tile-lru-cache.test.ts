import { describe, expect, it } from "vitest";

import { COW_TILE_DIM, COW_TILE_PIXELS, type ImmutableCowTilePage } from "../extreme-brush-cow-hlc";
import {
  DEFAULT_SPARSE_TILE_LRU_MAX_BYTES,
  SPARSE_TILE_DIM,
  SPARSE_TILE_OPTICAL_MASS_BYTES,
  SPARSE_TILE_PAGE_BYTES,
  SPARSE_TILE_PIXELS,
  SPARSE_TILE_RGBA8_BYTES,
  SparseTileLruCache,
  measureCowTilePageBytes,
  packSparseTileKey,
  unpackSparseTileKey,
  type SparseTileEvictionEvent,
} from "../sparse-tile-lru-cache";

function makeTilePage(
  tag: number,
  rgbaBytes: number = SPARSE_TILE_RGBA8_BYTES,
  massBytes: number = SPARSE_TILE_OPTICAL_MASS_BYTES,
): ImmutableCowTilePage {
  const rgba8 = new Uint8Array(rgbaBytes);
  rgba8[0] = tag & 0xff;
  const opticalMass64K = new Uint8Array(massBytes);
  opticalMass64K[0] = tag & 0xff;
  return { rgba8, opticalMass64K };
}

describe("SparseTileLruCache (256×256 CoW 희소 타일 바이트 예산 LRU)", () => {
  it("COW_TILE_DIM=256 정본 규격과 기본 50 MiB(160장) 상한 및 키 왕복을 유지한다", () => {
    expect(SPARSE_TILE_DIM).toBe(COW_TILE_DIM);
    expect(SPARSE_TILE_PIXELS).toBe(COW_TILE_PIXELS);
    expect(SPARSE_TILE_RGBA8_BYTES).toBe(262_144);
    expect(SPARSE_TILE_OPTICAL_MASS_BYTES).toBe(65_536);
    expect(SPARSE_TILE_PAGE_BYTES).toBe(327_680);
    expect(DEFAULT_SPARSE_TILE_LRU_MAX_BYTES).toBe(50 * 1024 * 1024);
    expect(DEFAULT_SPARSE_TILE_LRU_MAX_BYTES / SPARSE_TILE_PAGE_BYTES).toBe(160);

    for (const [tx, ty] of [
      [0, 0],
      [7, 42],
      [-1, -5],
      [-32768, 32767],
    ] as const) {
      expect(unpackSparseTileKey(packSparseTileKey(tx, ty))).toEqual({ tx, ty });
    }
  });

  it("바이트 예산 초과 시 LRU 테일부터 결정론적으로 퇴거하고 residentBytes <= maxBytes 를 유지한다", () => {
    const evicted: SparseTileEvictionEvent[] = [];
    const cache = new SparseTileLruCache({
      maxBytes: SPARSE_TILE_PAGE_BYTES * 3,
      onEvict: (event) => evicted.push(event),
    });

    for (let i = 0; i < 5; i += 1) {
      expect(cache.put(packSparseTileKey(i, 0), makeTilePage(i))).toBe(true);
    }

    expect(cache.stats()).toMatchObject({
      tileCount: 3,
      residentBytes: SPARSE_TILE_PAGE_BYTES * 3,
      evictionCount: 2,
      budgetEvictionCount: 2,
      disposed: false,
    });
    expect(evicted.map((e) => [e.key, e.reason, e.dirty])).toEqual([
      [packSparseTileKey(0, 0), "budget", false],
      [packSparseTileKey(1, 0), "budget", false],
    ]);
    expect(cache.tileKeysMruToLru()).toEqual([
      packSparseTileKey(4, 0),
      packSparseTileKey(3, 0),
      packSparseTileKey(2, 0),
    ]);
  });

  it("get() 히트는 진정한 LRU 터치를 수행하고 peek() 는 순서를 바꾸지 않는다", () => {
    const evictedKeys: number[] = [];
    const cache = new SparseTileLruCache({
      maxBytes: SPARSE_TILE_PAGE_BYTES * 3,
      onEvict: (event) => evictedKeys.push(event.key),
    });

    const k0 = packSparseTileKey(0, 0);
    const k1 = packSparseTileKey(1, 0);
    const k2 = packSparseTileKey(2, 0);
    const k3 = packSparseTileKey(3, 0);
    cache.put(k0, makeTilePage(0));
    cache.put(k1, makeTilePage(1));
    cache.put(k2, makeTilePage(2));

    // k0 을 get() 으로 만지면 MRU 로 승격, peek(k1) 은 순서 유지 → 퇴거 대상은 k1.
    expect(cache.get(k0)?.rgba8[0]).toBe(0);
    expect(cache.peek(k1)?.rgba8[0]).toBe(1);
    expect(cache.tileKeysMruToLru()).toEqual([k0, k2, k1]);

    cache.put(k3, makeTilePage(3));
    expect(evictedKeys).toEqual([k1]);
    expect(cache.has(k0)).toBe(true);
    expect(cache.has(k1)).toBe(false);
    expect(cache.get(k1)).toBeUndefined();
    expect(cache.stats().hitCount).toBe(1);
    expect(cache.stats().missCount).toBe(1);
  });

  it("더티 타일 추적·갱신 크기 재계산·예산 초과 단일 타일 거절을 정확히 처리한다", () => {
    const evicted: SparseTileEvictionEvent[] = [];
    const cache = new SparseTileLruCache({
      maxBytes: 1024,
      onEvict: (event) => evicted.push(event),
    });

    const kA = packSparseTileKey(1, 1);
    const kB = packSparseTileKey(2, 1);
    const kBig = packSparseTileKey(9, 9);

    expect(cache.put(kA, makeTilePage(1, 300, 100), { dirty: true })).toBe(true);
    expect(cache.put(kB, makeTilePage(2, 300, 100))).toBe(true);
    expect(cache.isDirty(kA)).toBe(true);
    expect(cache.markDirty(kB)).toBe(true);
    expect(cache.getDirtyKeys().sort((a, b) => a - b)).toEqual([kA, kB].sort((a, b) => a - b));
    expect(cache.clearDirty(kB)).toBe(true);
    expect(cache.isDirty(kB)).toBe(false);

    // 단일 타일이 maxBytes(1024)보다 크면 기존 타일을 날리지 않고 false 반환.
    expect(cache.put(kBig, makeTilePage(9, 900, 300))).toBe(false);
    expect(cache.has(kA)).toBe(true);
    expect(cache.has(kB)).toBe(true);
    expect(cache.stats().residentBytes).toBe(800);

    // kA 를 700B 로 키우면 총합 1100B > 1024B → LRU 인 kB(400B)가 퇴거된다.
    const grown = makeTilePage(11, 500, 200);
    expect(measureCowTilePageBytes(grown)).toBe(700);
    expect(cache.put(kA, grown)).toBe(true);
    expect(cache.stats().residentBytes).toBe(700);
    expect(cache.has(kB)).toBe(false);
    expect(cache.isDirty(kA)).toBe(true);
    expect(evicted).toHaveLength(1);
    expect(evicted[0]).toMatchObject({ key: kB, dirty: false, reason: "budget" });

    // kA 를 dirty=false 로 갱신하면 더티 집합에서 제거된다.
    expect(cache.put(kA, makeTilePage(12, 300, 100), { dirty: false })).toBe(true);
    expect(cache.isDirty(kA)).toBe(false);
    expect(cache.stats().dirtyCount).toBe(0);
  });

  it("evict · clear · 멱등 dispose 훅과 재진입·잘못된 예산 경계를 안전하게 처리한다", () => {
    const reasons: Array<readonly [number, string, boolean]> = [];
    const cache = new SparseTileLruCache({
      maxBytes: SPARSE_TILE_PAGE_BYTES * 2,
      onEvict: (event) => reasons.push([event.key, event.reason, event.dirty]),
    });

    const k0 = packSparseTileKey(0, 0);
    const k1 = packSparseTileKey(1, 0);
    cache.put(k0, makeTilePage(0), { dirty: true });
    cache.put(k1, makeTilePage(1));

    expect(cache.evict(k0)).toBe(true);
    expect(cache.evict(k0)).toBe(false);
    expect(cache.isDirty(k0)).toBe(false);
    expect(cache.clear()).toBe(1);
    expect(cache.stats().residentBytes).toBe(0);

    // clear() 뒤에는 재사용 가능.
    expect(cache.put(k0, makeTilePage(7), { dirty: true })).toBe(true);
    cache.dispose();
    cache.dispose(); // 멱등
    expect(cache.isDisposed()).toBe(true);
    expect(cache.put(k1, makeTilePage(8))).toBe(false);
    expect(cache.get(k0)).toBeUndefined();
    expect(cache.markDirty(k0)).toBe(false);
    expect(cache.stats()).toMatchObject({
      tileCount: 0,
      residentBytes: 0,
      dirtyCount: 0,
      disposed: true,
    });
    expect(reasons).toEqual([
      [k0, "evict", true],
      [k1, "clear", false],
      [k0, "dispose", true],
    ]);

    // onEvict 재진입 중 dispose 가 일어나면 새 타일을 삽입하지 않는다.
    let reentrant: SparseTileLruCache | null = null;
    reentrant = new SparseTileLruCache({
      maxBytes: 400,
      onEvict: () => reentrant?.dispose(),
    });
    expect(reentrant.put(1, makeTilePage(1, 200, 100))).toBe(true);
    expect(reentrant.put(2, makeTilePage(2, 200, 100))).toBe(false);
    expect(reentrant.stats()).toMatchObject({ tileCount: 0, residentBytes: 0, disposed: true });

    expect(() => new SparseTileLruCache({ maxBytes: -1 })).toThrow(RangeError);
    expect(() => new SparseTileLruCache({ maxBytes: Number.NaN })).toThrow(RangeError);
  });

  it("onEvict 내 동일 키 재진입 put 이 고아·중복 노드 없이 최신 엔트리 하나만 유지한다", () => {
    let insertedOverride = false;
    const evictedKeys: number[] = [];
    const cache = new SparseTileLruCache({
      maxBytes: 600,
      onEvict: (event) => {
        evictedKeys.push(event.key);
        if (event.key === 1 && !insertedOverride) {
          insertedOverride = true;
          cache.put(3, makeTilePage(99, 200, 100), { dirty: true });
        }
      },
    });

    expect(cache.put(1, makeTilePage(1, 200, 100))).toBe(true);
    expect(cache.put(2, makeTilePage(2, 200, 100))).toBe(true);
    expect(cache.put(3, makeTilePage(3, 200, 100))).toBe(true);

    expect(insertedOverride).toBe(true);
    expect(evictedKeys).toEqual([1]);
    expect(cache.tileKeysMruToLru()).toEqual([3, 2]);
    expect(cache.peek(3)?.rgba8[0]).toBe(99);
    expect(cache.isDirty(3)).toBe(true);
    expect(cache.stats()).toMatchObject({
      tileCount: 2,
      residentBytes: 600,
      dirtyCount: 1,
    });

    // 이후 예산 퇴거 시 중복 노드로 인해 라이브 키(3)가 지워지지 않아야 한다.
    expect(cache.put(4, makeTilePage(4, 200, 100))).toBe(true);
    expect(cache.has(3)).toBe(true);
    expect(cache.peek(3)?.rgba8[0]).toBe(99);
    expect(cache.tileKeysMruToLru()).toEqual([4, 3]);
    expect(cache.stats().residentBytes).toBe(600);
  });

  it("clear·dispose 중 첫 onEvict 가 예외를 던져도 나머지 콜백과 전체 노드·더티 정리를 마친다", () => {
    const clearSeen: number[] = [];
    const clearCache = new SparseTileLruCache({
      maxBytes: 1200,
      onEvict: (event) => {
        clearSeen.push(event.key);
        if (clearSeen.length === 1) throw new Error("clear hook boom");
      },
    });
    clearCache.put(1, makeTilePage(1, 200, 100), { dirty: true });
    clearCache.put(2, makeTilePage(2, 200, 100), { dirty: true });
    clearCache.put(3, makeTilePage(3, 200, 100), { dirty: true });

    expect(() => clearCache.clear()).toThrow("clear hook boom");
    expect(clearSeen).toEqual([1, 2, 3]);
    expect(clearCache.tileKeysMruToLru()).toEqual([]);
    expect(clearCache.getDirtyKeys()).toEqual([]);
    expect(clearCache.stats()).toMatchObject({
      tileCount: 0,
      residentBytes: 0,
      dirtyCount: 0,
      disposed: false,
    });

    const disposeSeen: number[] = [];
    const disposeCache = new SparseTileLruCache({
      maxBytes: 1200,
      onEvict: (event) => {
        disposeSeen.push(event.key);
        if (disposeSeen.length === 1) throw new Error("dispose hook boom");
      },
    });
    disposeCache.put(10, makeTilePage(10, 200, 100), { dirty: true });
    disposeCache.put(20, makeTilePage(20, 200, 100), { dirty: true });
    disposeCache.put(30, makeTilePage(30, 200, 100), { dirty: true });

    expect(() => disposeCache.dispose()).toThrow("dispose hook boom");
    expect(disposeSeen).toEqual([10, 20, 30]);
    expect(disposeCache.tileKeysMruToLru()).toEqual([]);
    expect(disposeCache.getDirtyKeys()).toEqual([]);
    expect(disposeCache.stats()).toMatchObject({
      tileCount: 0,
      residentBytes: 0,
      dirtyCount: 0,
      disposed: true,
    });
  });

  it("기존 키 크기 확대 put 중 onEvict 예외가 발생해도 residentBytes <= maxBytes 불변식을 지킨다", () => {
    const evictedKeys: number[] = [];
    const cache = new SparseTileLruCache({
      maxBytes: 1000,
      onEvict: (event) => {
        evictedKeys.push(event.key);
        throw new Error("budget hook boom");
      },
    });

    cache.put(1, makeTilePage(1, 200, 100)); // 300B
    cache.put(2, makeTilePage(2, 200, 100)); // 300B
    cache.put(3, makeTilePage(3, 200, 100)); // 300B (총 900B)

    // 키 3을 800B 로 확대(총 1400B) → LRU 1·2(600B)가 모두 먼저 퇴거된 뒤 예외가 전파된다.
    expect(() => cache.put(3, makeTilePage(33, 500, 300))).toThrow("budget hook boom");
    expect(evictedKeys).toEqual([1, 2]);
    expect(cache.tileKeysMruToLru()).toEqual([3]);
    expect(cache.peek(3)?.rgba8[0]).toBe(33);
    expect(cache.stats().residentBytes).toBe(800);
    expect(cache.stats().residentBytes).toBeLessThanOrEqual(cache.stats().maxBytes);
  });
});
