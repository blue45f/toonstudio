import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getCachedDabTipEntry,
  resetStudioStampDabTipCanvasCacheForTests,
  studioStampOssTipCoverage,
  type StudioStampOssTexturedTipKind,
} from "../../brush/studio-brush-dry-tooth-cache";
import {
  createHotpathBenchmarkFixtures,
  createPersistentWasmTilePoolFromCoreBytes,
  createPersistentWasmTilePoolFromFastKernelsBytes,
  createRgbaScratchBufferPool,
  createStudioWasm64HotpathFromBytes,
  createWasmLinearMemoryViewCache,
  type TileBlendModeCode,
} from "./index";

const REPO_ROOT = path.resolve(process.cwd());
const PUBLIC_WASM_DIR = path.join(REPO_ROOT, "apps/web/public/wasm");

function readPublicWasm(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function maxDiff(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray): number {
  expect(a.length).toBe(b.length);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (d > diff) diff = d;
  }
  return diff;
}

describe("WASM 선형 메모리 뷰 캐시 · JS 스크래치 풀 · 지속형 타일 풀", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetStudioStampDabTipCanvasCacheForTests();
  });

  it("WasmLinearMemoryViewCache는 memory.grow 전 뷰를 재사용하고 grow 직후 안전하게 새 버퍼로 갱신한다", () => {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
    const cache = createWasmLinearMemoryViewCache(memory);

    const view1 = cache.getU8();
    const view2 = cache.getU8();
    expect(view1).toBe(view2);

    const sample = new Uint8Array([10, 20, 30, 40]);
    cache.writeU8(64, sample);
    expect(Array.from(cache.readU8Copy(64, 4))).toEqual([10, 20, 30, 40]);

    memory.grow(1);
    const viewAfterGrow = cache.getU8();
    expect(viewAfterGrow !== view1).toBe(true);
    expect(viewAfterGrow.byteLength).toBe(131_072);

    const out = new Uint8Array(4);
    cache.readU8Into(64, 4, out);
    expect(Array.from(out)).toEqual([10, 20, 30, 40]);
  });

  it("RgbaScratchBufferPool은 동일 크기 버퍼를 재사용하고 상한 초과 반환을 차단한다", () => {
    const pool = createRgbaScratchBufferPool(2);
    const a = pool.acquire(1024);
    const b = pool.acquire(1024);
    const c = pool.acquire(1024);
    expect(pool.getStats()).toMatchObject({ acquires: 3, hits: 0, allocations: 3, pooledCount: 0 });

    pool.release(a);
    pool.release(b);
    pool.release(c); // 상한 2 초과 -> 무시
    expect(pool.getStats()).toMatchObject({ pooledCount: 2, pooledBytes: 2048 });

    const reused = pool.acquire(1024);
    expect(reused === a || reused === b).toBe(true);
    expect(pool.getStats()).toMatchObject({ acquires: 4, hits: 1, allocations: 3, pooledCount: 1 });

    pool.clear();
    expect(pool.getStats().pooledCount).toBe(0);
  });

  it("compositeTileDirtyRect 소영역 패킹 전송 및 targetOutput 제자리 기록이 전 12종 모드에서 0-diff다", async () => {
    const simdBytes = readPublicWasm("studio-wasm64-drawing-core-simd.wasm");
    const mem64Bytes = readPublicWasm("studio-wasm64-drawing-core-memory64.wasm");
    const rt32 = await createStudioWasm64HotpathFromBytes(simdBytes);
    const rt64 = await createStudioWasm64HotpathFromBytes(mem64Bytes);
    try {
      const fixtures = createHotpathBenchmarkFixtures(64, 64);
      const src = new Uint8Array(fixtures.nextTileRgba);
      for (let i = 3; i < src.length; i += 4) src[i] = 190;

      // 소영역(< 50%): 16x16 dirty rect on 64x64 tile -> 패킹 경로 검증
      const smallDirty = { x: 12, y: 20, width: 16, height: 16 };
      const reusedOut = new Uint8Array(fixtures.rgba.length);
      for (let mode = 0 as TileBlendModeCode; mode <= 11; mode = (mode + 1) as TileBlendModeCode) {
        const refJs = rt32.compositeTileDirtyRect(fixtures.rgba, src, 64, 64, {
          dirtyRect: smallDirty,
          blendMode: mode,
          opacityU8: 204,
          forceBackend: "js-fallback",
        });
        const res32 = rt32.compositeTileDirtyRect(fixtures.rgba, src, 64, 64, {
          dirtyRect: smallDirty,
          blendMode: mode,
          opacityU8: 204,
          targetOutput: reusedOut,
        });
        expect(res32.output).toBe(reusedOut);
        expect(res32.processedPixels).toBe(16 * 16);
        expect(maxDiff(res32.output, refJs.output)).toBe(0);

        const inPlace = new Uint8Array(fixtures.rgba);
        const res64 = rt64.compositeTileDirtyRect(inPlace, src, 64, 64, {
          dirtyRect: smallDirty,
          blendMode: mode,
          opacityU8: 204,
          targetOutput: inPlace,
        });
        expect(res64.output).toBe(inPlace);
        expect(maxDiff(inPlace, refJs.output)).toBe(0);
      }

      // 가로 전체 띠(x=0, width=tileWidth, height < tileHeight/2) 패킹 경로 검증
      const bandDirty = { x: 0, y: 10, width: 64, height: 12 };
      const bandJs = rt32.compositeTileDirtyRect(fixtures.rgba, src, 64, 64, {
        dirtyRect: bandDirty,
        blendMode: 1,
        opacityU8: 180,
        forceBackend: "js-fallback",
      });
      const bandWasm = rt32.compositeTileDirtyRect(fixtures.rgba, src, 64, 64, {
        dirtyRect: bandDirty,
        blendMode: 1,
        opacityU8: 180,
      });
      expect(maxDiff(bandWasm.output, bandJs.output)).toBe(0);
    } finally {
      rt32.dispose();
      rt64.dispose();
    }
  });

  it("PersistentWasmTilePool(drawing-core wasm32/memory64) 다층 스택 합성이 0-diff로 일치하고 누수 0건이다", async () => {
    const simdBytes = readPublicWasm("studio-wasm64-drawing-core-simd.wasm");
    const mem64Bytes = readPublicWasm("studio-wasm64-drawing-core-memory64.wasm");
    const hotpath = await createStudioWasm64HotpathFromBytes(simdBytes);
    const pool32 = await createPersistentWasmTilePoolFromCoreBytes(simdBytes);
    const pool64 = await createPersistentWasmTilePoolFromCoreBytes(mem64Bytes);
    try {
      const fixtures = createHotpathBenchmarkFixtures(64, 64);
      const layers = [0, 1, 2, 3].map((idx) => {
        const buf = new Uint8Array(fixtures.nextTileRgba);
        for (let i = 0; i < buf.length; i += 4) {
          buf[i] = ((buf[i] ?? 0) + idx * 31) & 0xff;
          buf[i + 3] = 170 + idx * 15;
        }
        return buf;
      });
      const modes: readonly TileBlendModeCode[] = [0, 1, 2, 3];

      let expected = fixtures.rgba;
      for (let i = 0; i < layers.length; i += 1) {
        expected = hotpath.compositeTileDirtyRect(expected, layers[i]!, 64, 64, {
          blendMode: modes[i],
          opacityU8: 204,
        }).output;
      }

      for (const pool of [pool32, pool64]) {
        pool.uploadTile("dst", fixtures.rgba, 64, 64);
        layers.forEach((buf, idx) => pool.uploadTile(`layer-${idx}`, buf, 64, 64));

        const totalPx = pool.compositeTileStack(
          "dst",
          layers.map((_, idx) => ({
            srcTileId: `layer-${idx}`,
            blendMode: modes[idx],
            opacityU8: 204,
          })),
        );
        expect(totalPx).toBe(64 * 64 * layers.length);

        const out = new Uint8Array(fixtures.rgba.length);
        pool.readTileInto("dst", out);
        expect(maxDiff(out, expected)).toBe(0);
        expect(maxDiff(pool.borrowTileView("dst"), expected)).toBe(0);

        const stats = pool.getStats();
        expect(stats.residentTileCount).toBe(5);
        expect(stats.zeroCopyResidentComposites).toBe(4);
        expect(pool.releaseTile("dst")).toBe(true);
        expect(pool.getStats().residentTileCount).toBe(4);
      }

      expect(pool32.getStats().addressBits).toBe(32);
      expect(pool64.getStats().addressBits).toBe(64);
      expect(pool64.getStats().memory64Active).toBe(true);
    } finally {
      hotpath.dispose();
      pool32.dispose();
      pool64.dispose();
    }
    expect(pool32.getStats().residentBytes).toBe(0);
    expect(pool64.getStats().residentBytes).toBe(0);
  });

  it("PersistentWasmTilePool(fast-kernels 고정소수점 SIMD)이 wasm32와 memory64 간 0-diff로 일치한다", async () => {
    const fk32Bytes = readPublicWasm("studio-wasm64-fast-kernels.wasm");
    const fk64Bytes = readPublicWasm("studio-wasm64-fast-kernels-memory64.wasm");
    const pool32 = await createPersistentWasmTilePoolFromFastKernelsBytes(fk32Bytes);
    const pool64 = await createPersistentWasmTilePoolFromFastKernelsBytes(fk64Bytes);
    try {
      const w = 64;
      const h = 64;
      const len = w * h * 4;
      const base = new Uint8Array(len);
      const top = new Uint8Array(len);
      // 프리멀티플라이드 RGBA8 유효 픽셀 (r,g,b <= a)
      for (let p = 0; p < w * h; p += 1) {
        const off = p * 4;
        const da = 220;
        base[off] = (p * 7) % (da + 1);
        base[off + 1] = (p * 13) % (da + 1);
        base[off + 2] = (p * 19) % (da + 1);
        base[off + 3] = da;

        const sa = 160;
        top[off] = (p * 11) % (sa + 1);
        top[off + 1] = (p * 5) % (sa + 1);
        top[off + 2] = (p * 23) % (sa + 1);
        top[off + 3] = sa;
      }

      const out32 = new Uint8Array(len);
      const out64 = new Uint8Array(len);
      for (const mode of [0, 1, 2, 3] as const) {
        pool32.uploadTile("dst", base, w, h);
        pool32.uploadTile("src", top, w, h);
        pool64.uploadTile("dst", base, w, h);
        pool64.uploadTile("src", top, w, h);

        expect(pool32.compositeResidentTile("dst", "src", { blendMode: mode, opacityU8: 204 })).toBe(w * h);
        expect(pool64.compositeResidentTile("dst", "src", { blendMode: mode, opacityU8: 204 })).toBe(w * h);

        pool32.readTileInto("dst", out32);
        pool64.readTileInto("dst", out64);
        expect(maxDiff(out32, out64)).toBe(0);
      }

      expect(pool32.getStats().engine).toBe("fast-kernels-premul-simd");
      expect(pool64.getStats().memory64Active).toBe(true);
    } finally {
      pool32.dispose();
      pool64.dispose();
    }
    expect(pool32.getStats().residentBytes).toBe(0);
    expect(pool64.getStats().residentBytes).toBe(0);
  });

  it("건식 팁 캐시 알파 마스크 재사용 및 ImageData 풀링이 색상 전환 시에도 0-diff 비트 동등성을 보장한다", () => {
    resetStudioStampDabTipCanvasCacheForTests();
    let createImageDataCount = 0;
    const snapshots = new Map<string, Uint8ClampedArray>();
    let currentTag = "";

    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (w: number, h: number) => {
            createImageDataCount += 1;
            return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
          },
          putImageData: (image: ImageData) => {
            snapshots.set(currentTag, new Uint8ClampedArray(image.data));
          },
        }),
      }),
    });

    const kinds: readonly StudioStampOssTexturedTipKind[] = [
      "airbrush",
      "watercolor",
      "pencil",
      "crayon",
      "chalk",
      "charcoal",
      "pastel",
    ];
    const radius = 16;
    const size = radius * 2 + 4;
    const hardness = 0.7;
    const tipSeed =
      (Math.imul(radius + 1, 0x9e37) ^ Math.imul(Math.round(hardness * 100) + 1, 0x85eb)) >>> 0;

    for (const kind of kinds) {
      currentTag = `${kind}:#112233`;
      expect(getCachedDabTipEntry(kind, "#112233", radius, hardness, 0)).not.toBeNull();
      currentTag = `${kind}:#abcdef`;
      expect(getCachedDabTipEntry(kind, "#abcdef", radius, hardness, 0)).not.toBeNull();

      const first = snapshots.get(`${kind}:#112233`)!;
      const recolored = snapshots.get(`${kind}:#abcdef`)!;
      expect(first.length).toBe(size * size * 4);
      expect(recolored.length).toBe(size * size * 4);

      const cx = (size - 1) / 2;
      const cy = (size - 1) / 2;
      const invR = 1 / radius;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const nx = (x - cx) * invR;
          const ny = (y - cy) * invR;
          const expectedAlpha = (Math.max(0, Math.min(1, studioStampOssTipCoverage(kind, nx, ny, tipSeed, hardness))) * 255 + 0.5) | 0;
          const off = (y * size + x) * 4;
          expect(first[off]).toBe(0x11);
          expect(first[off + 1]).toBe(0x22);
          expect(first[off + 2]).toBe(0x33);
          expect(first[off + 3]).toBe(expectedAlpha);

          expect(recolored[off]).toBe(0xab);
          expect(recolored[off + 1]).toBe(0xcd);
          expect(recolored[off + 2]).toBe(0xef);
          expect(recolored[off + 3]).toBe(expectedAlpha);
        }
      }
    }

    // 7종 × 2색 = 14회 팁 굽기 동안 동일 버킷(size=36) ImageData는 단 1회만 할당됐다.
    expect(createImageDataCount).toBe(1);
  });

  it("ensureTileSlot 확장 할당 실패 시 residentBytes·tiles가 선초기화되어 이중 해제가 0건이다", async () => {
    const simdBytes = readPublicWasm("studio-wasm64-drawing-core-simd.wasm");
    const freeCounts = new Map<string, number>();
    let failAlloc = false;
    const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
    const spy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (
      source: BufferSource | WebAssembly.Module,
      imports?: WebAssembly.Imports,
    ) => {
      const result = await origInstantiate(source as BufferSource, imports);
      const inst = "instance" in result ? result.instance : result;
      const origExports = inst.exports;
      const wrappedExports: WebAssembly.Exports = {
        ...origExports,
        wasm_alloc: (len: number | bigint) => {
          if (failAlloc) return 0;
          return (origExports.wasm_alloc as (n: number | bigint) => number | bigint)(len);
        },
        wasm_free: (ptr: number | bigint, len: number | bigint) => {
          const key = `${String(ptr)}:${String(len)}`;
          freeCounts.set(key, (freeCounts.get(key) ?? 0) + 1);
          (origExports.wasm_free as (p: number | bigint, n: number | bigint) => void)(ptr, len);
        },
      };
      return "instance" in result
        ? { module: result.module, instance: { exports: wrappedExports } as WebAssembly.Instance }
        : ({ exports: wrappedExports } as WebAssembly.Instance);
    }) as typeof WebAssembly.instantiate);

    try {
      const pool = await createPersistentWasmTilePoolFromCoreBytes(simdBytes);
      pool.uploadTile("tile-a", new Uint8Array(16 * 16 * 4), 16, 16);
      expect(pool.getStats().residentBytes).toBe(16 * 16 * 4);
      failAlloc = true;
      expect(() => pool.uploadTile("tile-a", new Uint8Array(32 * 32 * 4), 32, 32)).toThrow(/할당 실패/);
      expect(pool.getStats().residentBytes).toBe(0);
      expect(pool.getStats().residentTileCount).toBe(0);
      pool.dispose();
      for (const [key, count] of freeCounts) {
        expect(count, `double-free on ${key}`).toBe(1);
      }
    } finally {
      spy.mockRestore();
    }
  });
});
