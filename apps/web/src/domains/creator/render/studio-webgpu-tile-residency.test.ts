import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SPARSE_TILE_LRU_MAX_BYTES,
  SPARSE_TILE_PAGE_BYTES,
} from "@toonstudio/studio-brush-platform/sparse-tile-lru-cache";

import {
  SPARSE_TILE_COORD_MAX,
  SPARSE_TILE_COORD_MIN,
  StudioWebGpuTileResidency,
  assertValidSparseTileCoord,
  isValidSparseTileCoord,
} from "./studio-webgpu-tile-residency";

function makeBytes(length: number, fill: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.fill(fill & 0xff);
  return bytes;
}

describe("StudioWebGpuTileResidency", () => {
  it("signed 16-bit 타일 좌표 경계(-32768..32767)를 검증하고 범위 밖 값은 명시적으로 거절한다", () => {
    expect(isValidSparseTileCoord(0, 0)).toBe(true);
    expect(isValidSparseTileCoord(SPARSE_TILE_COORD_MIN, SPARSE_TILE_COORD_MAX)).toBe(true);
    expect(() => assertValidSparseTileCoord(SPARSE_TILE_COORD_MIN, SPARSE_TILE_COORD_MAX)).not.toThrow();

    for (const [tx, ty] of [
      [SPARSE_TILE_COORD_MAX + 1, 0],
      [0, SPARSE_TILE_COORD_MIN - 1],
      [Number.NaN, 0],
      [1.5, 0],
      [100_000, -100_000],
    ] as const) {
      expect(isValidSparseTileCoord(tx, ty)).toBe(false);
      expect(() => assertValidSparseTileCoord(tx, ty)).toThrow(RangeError);
    }

    const residency = new StudioWebGpuTileResidency();
    expect(() =>
      residency.put({ tx: 32_768, ty: 0, bytes: makeBytes(16, 1) }),
    ).toThrow(RangeError);
    residency.dispose();
  });

  it("더티 타일 퇴거 시 onFlushDirtyTile을 동기 호출하고 클린 타일은 건너뛴다", () => {
    const flushed: { tx: number; ty: number; fill: number; residentDuringFlush: boolean }[] = [];
    const holder: { current?: StudioWebGpuTileResidency } = {};
    const residency = new StudioWebGpuTileResidency({
      maxBytes: 2_000,
      onFlushDirtyTile: (tx, ty, entry) => {
        flushed.push({
          tx,
          ty,
          fill: entry.bytes[0] ?? -1,
          residentDuringFlush: holder.current?.has(tx, ty) ?? false,
        });
        return true;
      },
    });
    holder.current = residency;

    expect(residency.put({ tx: 0, ty: 0, bytes: makeBytes(1_000, 11), dirty: true, revision: 1 })).toBe(true);
    expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1_000, 22), dirty: false, revision: 2 })).toBe(true);
    // 0:0 (dirty, LRU)가 예산 초과로 퇴거되며 동기 플러시된다.
    expect(residency.put({ tx: 2, ty: 0, bytes: makeBytes(1_000, 33), dirty: true, revision: 3 })).toBe(true);
    expect(flushed).toEqual([{ tx: 0, ty: 0, fill: 11, residentDuringFlush: true }]);

    // 1:0 (clean, LRU)는 플러시 콜백 없이 퇴거된다.
    expect(residency.put({ tx: 3, ty: 0, bytes: makeBytes(1_000, 44), dirty: false, revision: 4 })).toBe(true);
    expect(flushed).toHaveLength(1);
    expect(residency.stats().flushedDirtyCount).toBe(1);

    // clear/dispose 시 남은 더티 타일(2:0)도 동기 플러시된다.
    residency.clear();
    expect(flushed).toEqual([
      { tx: 0, ty: 0, fill: 11, residentDuringFlush: true },
      { tx: 2, ty: 0, fill: 33, residentDuringFlush: true },
    ]);
    residency.dispose();
  });

  it("pin된 타일을 LRU 퇴거에서 보호하고 모든 타일이 pin되어 있으면 조용히 버리지 않고 false를 반환한다", () => {
    const onFlush = vi.fn(() => true);
    const residency = new StudioWebGpuTileResidency({
      maxBytes: 2_000,
      onFlushDirtyTile: onFlush,
    });
    expect(residency.put({ tx: 0, ty: 0, bytes: makeBytes(1_000, 1), dirty: true })).toBe(true);
    expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1_000, 2), dirty: false })).toBe(true);
    expect(residency.pin(0, 0)).toBe(true);
    expect(residency.isPinned(0, 0)).toBe(true);

    // 0:0이 LRU이지만 pin 상태이므로 clean 타일 1:0을 먼저 퇴거한다.
    expect(residency.put({ tx: 2, ty: 0, bytes: makeBytes(1_000, 3), dirty: true })).toBe(true);
    expect(residency.has(0, 0)).toBe(true);
    expect(residency.has(1, 0)).toBe(false);
    expect(residency.has(2, 0)).toBe(true);
    expect(onFlush).not.toHaveBeenCalled();

    // 2:0도 pin하면 공간 확보가 불가능해 false 반환(기존 타일 무손실 보존).
    expect(residency.pin(2, 0)).toBe(true);
    expect(residency.put({ tx: 3, ty: 0, bytes: makeBytes(1_000, 4), dirty: true })).toBe(false);
    expect(residency.has(0, 0)).toBe(true);
    expect(residency.has(2, 0)).toBe(true);
    expect(onFlush).not.toHaveBeenCalled();

    expect(residency.unpin(0, 0)).toBe(true);
    expect(residency.isPinned(0, 0)).toBe(false);
    expect(residency.put({ tx: 3, ty: 0, bytes: makeBytes(1_000, 4), dirty: false })).toBe(true);
    expect(onFlush).toHaveBeenCalledOnce();
    expect(residency.dispose()).toBe(false); // active pin still owns tile 2:0
    expect(residency.isPinned(2, 0)).toBe(true);
    expect(residency.unpin(2, 0)).toBe(true);
    expect(residency.dispose()).toBe(true);
  });

  it("플러시 콜백이 없으면 더티 바이트·리비전을 퇴거하거나 덮거나 폐기하지 않는다", () => {
    const residency = new StudioWebGpuTileResidency({ maxBytes: 1000 });
    const original = makeBytes(1000, 23);
    expect(residency.put({ tx: 0, ty: 0, bytes: original, revision: 7, contentDigest: "original", dirty: true })).toBe(true);
    expect(residency.flushTile(0, 0)).toBe(false);
    expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1000, 44) })).toBe(false);
    expect(residency.put({ tx: 0, ty: 0, bytes: makeBytes(1000, 55), revision: 8, dirty: false })).toBe(false);
    expect(residency.evict(0, 0)).toBe(false);
    expect(residency.clear()).toBe(0);
    expect(residency.dispose()).toBe(false);
    expect(residency.peek(0, 0)).toMatchObject({ bytes: original, revision: 7, contentDigest: "original", dirty: true });
    expect(residency.stats()).toMatchObject({ tileCount: 1, residentBytes: 1000, dirtyCount: 1, flushedDirtyCount: 0, disposed: false });
    // A separate authoritative acknowledgement can explicitly clean the resident tile.
    expect(residency.clearDirty(0, 0)).toBe(true);
    expect(residency.dispose()).toBe(true);
  });

  it("동기 플러시 예외 시 원래 바이트와 메타데이터를 보존하고 성공 후에만 제거한다", () => {
    let fail = true;
    const original = makeBytes(1000, 31);
    const residency = new StudioWebGpuTileResidency({
      maxBytes: 1000,
      onFlushDirtyTile: (tx, ty, entry) => {
        expect(residency.has(tx, ty)).toBe(true);
        expect(residency.isDirty(tx, ty)).toBe(true);
        expect(residency.evict(tx, ty)).toBe(false); // reentrant removal is forbidden
        if (fail) {
          entry.bytes[0] = 99; // consumer receives a snapshot, not the resident buffer
          residency.get(tx, ty)!.bytes[0] = 98;
          residency.peek(tx, ty)!.bytes[0] = 97;
          throw new Error("synthetic flush rejection");
        }
        return true;
      },
    });
    expect(residency.put({ tx: 0, ty: 0, bytes: original, revision: 9, contentDigest: "old", dirty: true })).toBe(true);
    expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1000, 2) })).toBe(false);
    expect(residency.evict(0, 0)).toBe(false);
    expect(residency.clear()).toBe(0);
    expect(residency.dispose()).toBe(false);
    expect(residency.peek(0, 0)).toMatchObject({ bytes: makeBytes(1000, 31), revision: 9, contentDigest: "old", dirty: true });
    expect(residency.stats()).toMatchObject({ tileCount: 1, dirtyCount: 1, flushedDirtyCount: 0, disposed: false });
    fail = false;
    expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1000, 2) })).toBe(true);
    expect(residency.has(0, 0)).toBe(false);
    expect(residency.stats()).toMatchObject({ tileCount: 1, dirtyCount: 0, flushedDirtyCount: 1 });
    expect(residency.dispose()).toBe(true);
  });

  it("명시적인 true 없는 결과를 동기 플러시 성공으로 기록하지 않는다", async () => {
    for (const callback of [() => undefined, () => false, async () => true, async () => { throw new Error("async rejection"); }]) {
      // Simulate untyped/JavaScript callers violating the synchronous boolean contract.
      const onFlushDirtyTile = callback as unknown as () => boolean;
      const residency = new StudioWebGpuTileResidency({ maxBytes: 1000, onFlushDirtyTile });
      expect(residency.put({ tx: 0, ty: 0, bytes: makeBytes(1000, 3), dirty: true })).toBe(true);
      expect(residency.flushTile(0, 0)).toBe(false);
      expect(residency.put({ tx: 1, ty: 0, bytes: makeBytes(1000, 4) })).toBe(false);
      expect(residency.put({ tx: 0, ty: 0, bytes: makeBytes(1000, 5) })).toBe(false);
      expect(residency.evict(0, 0)).toBe(false);
      expect(residency.clear()).toBe(0);
      expect(residency.peek(0, 0)?.bytes).toEqual(makeBytes(1000, 3));
      expect(residency.dispose()).toBe(false);
      await Promise.resolve();
      expect(residency.stats()).toMatchObject({ dirtyCount: 1, flushedDirtyCount: 0, disposed: false });
      expect(residency.clearDirty(0, 0)).toBe(true);
      expect(residency.dispose()).toBe(true);
    }
  });

  it("기본 50 MiB 예산을 256×256 CoW 타일 160장 정확 수용 기준으로 강제한다", () => {
    const residency = new StudioWebGpuTileResidency();
    expect(residency.stats().maxBytes).toBe(DEFAULT_SPARSE_TILE_LRU_MAX_BYTES);
    expect(DEFAULT_SPARSE_TILE_LRU_MAX_BYTES / SPARSE_TILE_PAGE_BYTES).toBe(160);
    const rgba8 = new Uint8Array(256 * 256 * 4);
    const optical = new Uint8Array(256 * 256);
    for (let tx = 0; tx < 162; tx += 1) {
      residency.put({ tx, ty: 0, bytes: rgba8, opticalMass64K: optical, dirty: false });
    }
    expect(residency.stats().tileCount).toBe(160);
    expect(residency.stats().residentBytes).toBe(DEFAULT_SPARSE_TILE_LRU_MAX_BYTES);
    expect(residency.has(0, 0)).toBe(false);
    expect(residency.has(1, 0)).toBe(false);
    expect(residency.has(2, 0)).toBe(true);
    residency.dispose();
  });
});
