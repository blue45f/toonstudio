import { describe, expect, it, vi } from "vitest";

import {
  DirtyTileBufferPool,
  computeDirtyRowSpans,
  nextPowerOfTwo,
} from "./dirty-tile-buffer-pool";
import {
  WebGpuDirtyTileBackend,
  compositeDirtyTilesIntegerCpu,
  type DirtyTileRect,
} from "./dirty-tile-compositor";

interface MockGpuBufferState {
  readonly id: number;
  readonly size: number;
  readonly usage: number;
  readonly bytes: Uint8Array;
  destroyCount: number;
  mapped: boolean;
  unmapCount: number;
  readonly buffer: GPUBuffer;
}

interface WriteRecord {
  readonly bufferId: number;
  readonly bufferOffset: number;
  readonly byteLength: number;
}

interface CopyRecord {
  readonly srcId: number;
  readonly srcOffset: number;
  readonly dstId: number;
  readonly dstOffset: number;
  readonly size: number;
}

interface MockBindGroupState {
  readonly uniform: MockGpuBufferState;
  readonly tiles: MockGpuBufferState;
  readonly src: MockGpuBufferState;
  readonly dst: MockGpuBufferState;
}

interface MapRecord {
  readonly bufferId: number;
  readonly offset: number | undefined;
  readonly size: number | undefined;
}

function createStatefulMockGpuDevice(options?: {
  readonly onMapAsync?: (state: MockGpuBufferState, callIndex: number) => Promise<void>;
  readonly onGetMappedRange?: (state: MockGpuBufferState, callIndex: number) => void;
  readonly onSubmit?: (callIndex: number) => void;
  readonly onTimeline?: (event: string) => void;
}) {
  let nextId = 1;
  let mapCallIndex = 0;
  let getRangeCallIndex = 0;
  let submitCallIndex = 0;
  let resolveLost!: (info: GPUDeviceLostInfo) => void;
  const lost = new Promise<GPUDeviceLostInfo>((res) => {
    resolveLost = res;
  });

  const buffers: MockGpuBufferState[] = [];
  const bufferByObj = new WeakMap<GPUBuffer, MockGpuBufferState>();
  const writes: WriteRecord[] = [];
  const copies: CopyRecord[] = [];
  const maps: MapRecord[] = [];
  let createBufferCount = 0;
  let createBindGroupCount = 0;
  let pendingCommands: Array<() => void> = [];

  const bindGroups = new WeakMap<GPUBindGroup, MockBindGroupState>();

  const device = {
    lost,
    createShaderModule: vi.fn(() => ({})),
    createComputePipeline: vi.fn(() => ({ getBindGroupLayout: () => ({}) })),
    createBuffer: vi.fn((desc: GPUBufferDescriptor) => {
      createBufferCount += 1;
      const bytes = new Uint8Array(desc.size);
      const state: MockGpuBufferState = {
        id: nextId++,
        size: desc.size,
        usage: desc.usage,
        bytes,
        destroyCount: 0,
        mapped: false,
        unmapCount: 0,
        buffer: null as unknown as GPUBuffer,
      };
      const buffer = {
        size: desc.size,
        usage: desc.usage,
        destroy: vi.fn(() => {
          state.destroyCount += 1;
          state.mapped = false;
        }),
        mapAsync: vi.fn(async (_mode: number, offset?: number, size?: number) => {
          const idx = mapCallIndex++;
          maps.push({ bufferId: state.id, offset, size });
          options?.onTimeline?.(`mapAsync:start:${idx}`);
          if (state.destroyCount > 0) {
            throw new Error("Buffer destroyed before mapAsync");
          }
          if (options?.onMapAsync) {
            await options.onMapAsync(state, idx);
          }
          state.mapped = true;
          options?.onTimeline?.(`mapAsync:end:${idx}`);
        }),
        getMappedRange: vi.fn((offset = 0, size = state.size - offset) => {
          const idx = getRangeCallIndex++;
          options?.onGetMappedRange?.(state, idx);
          return state.bytes.buffer.slice(offset, offset + size);
        }),
        unmap: vi.fn(() => {
          state.unmapCount += 1;
          state.mapped = false;
          options?.onTimeline?.("unmap");
        }),
      } as unknown as GPUBuffer;
      (state as { buffer: GPUBuffer }).buffer = buffer;
      buffers.push(state);
      bufferByObj.set(buffer, state);
      return buffer;
    }),
    createBindGroup: vi.fn((desc: GPUBindGroupDescriptor) => {
      createBindGroupCount += 1;
      const entries = Array.from(desc.entries);
      const lookup = (binding: number): MockGpuBufferState => {
        const entry = entries.find((e) => e.binding === binding);
        const res = entry?.resource as GPUBufferBinding;
        return bufferByObj.get(res.buffer)!;
      };
      const group = {
        uniform: lookup(0),
        tiles: lookup(1),
        src: lookup(2),
        dst: lookup(3),
      };
      const token = {} as GPUBindGroup;
      bindGroups.set(token, group);
      return token;
    }),
    createCommandEncoder: vi.fn(() => {
      const commands: Array<() => void> = [];
      let activeGroup: MockBindGroupState | null = null;
      return {
        beginComputePass: () => ({
          setPipeline: vi.fn(),
          setBindGroup: (_idx: number, bg: GPUBindGroup) => {
            activeGroup = bindGroups.get(bg) ?? null;
          },
          dispatchWorkgroups: (_x: number, _y: number, z: number) => {
            const captured = activeGroup;
            commands.push(() => {
              if (!captured) throw new Error("Missing bind group");
              const u32 = new Uint32Array(captured.uniform.bytes.buffer, 0, 4);
              const width = u32[0]!;
              const height = u32[1]!;
              const dirtyCount = u32[2]!;
              const opacityU8 = u32[3]!;
              expect(dirtyCount).toBe(z);
              const tileWords = new Uint32Array(captured.tiles.bytes.buffer, 0, dirtyCount * 4);
              const dirtyTiles: DirtyTileRect[] = [];
              for (let i = 0; i < dirtyCount; i += 1) {
                dirtyTiles.push({
                  x: tileWords[i * 4]!,
                  y: tileWords[i * 4 + 1]!,
                  width: tileWords[i * 4 + 2]!,
                  height: tileWords[i * 4 + 3]!,
                });
              }
              const pixelBytes = width * height * 4;
              const dstView = captured.dst.bytes.subarray(0, pixelBytes);
              const srcView = captured.src.bytes.subarray(0, pixelBytes);
              compositeDirtyTilesIntegerCpu({
                dstRgba: dstView,
                srcRgba: srcView,
                width,
                height,
                dirtyTiles,
                opacityU8,
              });
            });
          },
          end: vi.fn(),
        }),
        copyBufferToBuffer: (
          src: GPUBuffer,
          srcOffset: number,
          dst: GPUBuffer,
          dstOffset: number,
          size: number,
        ) => {
          const srcState = bufferByObj.get(src)!;
          const dstState = bufferByObj.get(dst)!;
          copies.push({
            srcId: srcState.id,
            srcOffset,
            dstId: dstState.id,
            dstOffset,
            size,
          });
          commands.push(() => {
            if (srcOffset % 4 !== 0 || dstOffset % 4 !== 0 || size % 4 !== 0) {
              throw new Error(`Unaligned copyBufferToBuffer (${srcOffset}, ${dstOffset}, ${size})`);
            }
            dstState.bytes.set(srcState.bytes.subarray(srcOffset, srcOffset + size), dstOffset);
          });
        },
        finish: vi.fn(() => {
          pendingCommands = commands;
          return {} as GPUCommandBuffer;
        }),
      };
    }),
    queue: {
      writeBuffer: vi.fn(
        (
          target: GPUBuffer,
          bufferOffset: number,
          data: ArrayBuffer | ArrayBufferView,
          dataOffset = 0,
          size?: number,
        ) => {
          const state = bufferByObj.get(target)!;
          const srcBytes = data instanceof ArrayBuffer
            ? new Uint8Array(data, dataOffset, size ?? (data.byteLength - dataOffset))
            : new Uint8Array(
              data.buffer,
              data.byteOffset + dataOffset,
              size ?? (data.byteLength - dataOffset),
            );
          if (bufferOffset % 4 !== 0 || srcBytes.byteLength % 4 !== 0) {
            throw new Error(`Unaligned writeBuffer (${bufferOffset}, ${srcBytes.byteLength})`);
          }
          writes.push({ bufferId: state.id, bufferOffset, byteLength: srcBytes.byteLength });
          state.bytes.set(srcBytes, bufferOffset);
          options?.onTimeline?.(`writeBuffer:${state.id}:${bufferOffset}:${srcBytes.byteLength}`);
        },
      ),
      submit: vi.fn(() => {
        const idx = submitCallIndex++;
        options?.onTimeline?.(`submit:${idx}`);
        options?.onSubmit?.(idx);
        const cmds = pendingCommands;
        pendingCommands = [];
        for (const cmd of cmds) cmd();
      }),
    },
  } as unknown as GPUDevice;

  return {
    device,
    buffers,
    writes,
    copies,
    maps,
    getCreateBufferCount: () => createBufferCount,
    getCreateBindGroupCount: () => createBindGroupCount,
    resolveLost: (message = "gpu lost") => {
      resolveLost({ reason: "destroyed", message } as GPUDeviceLostInfo);
    },
  };
}

function makePatternRgba(width: number, height: number, seed: number): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = (i * 13 + seed) & 0xff;
    buf[i * 4 + 1] = (i * 29 + seed * 3) & 0xff;
    buf[i * 4 + 2] = (i * 47 + seed * 7) & 0xff;
    buf[i * 4 + 3] = 128 + ((i + seed) & 0x7f);
  }
  return buf;
}

describe("dirty-tile-compositor buffer pool and partial dirty transfer", () => {
  it("computes power-of-two sizes and 4-byte-aligned dirty row spans with 70% full-copy threshold", () => {
    expect(nextPowerOfTwo(1)).toBe(1);
    expect(nextPowerOfTwo(256)).toBe(256);
    expect(nextPowerOfTwo(65537)).toBe(131072);

    const single = computeDirtyRowSpans([{ x: 10, y: 12, width: 8, height: 4 }], 64, 64);
    expect(single.isFullCopy).toBe(false);
    expect(single.spans).toEqual([{ srcOffsetBytes: 12 * 256, readbackOffsetBytes: 0, byteLength: 4 * 256 }]);
    expect(single.totalReadbackBytes).toBe(1024);

    // Two distant small tiles stay split instead of copying the empty middle rows.
    const split = computeDirtyRowSpans(
      [
        { x: 0, y: 1, width: 4, height: 2 },
        { x: 0, y: 60, width: 4, height: 2 },
      ],
      64,
      64,
    );
    expect(split.isFullCopy).toBe(false);
    expect(split.spans).toEqual([
      { srcOffsetBytes: 256, readbackOffsetBytes: 0, byteLength: 512 },
      { srcOffsetBytes: 60 * 256, readbackOffsetBytes: 512, byteLength: 512 },
    ]);
    expect(split.totalReadbackBytes).toBe(1024);

    // Coverage >= 70% falls back cleanly to a single full copy.
    const wide = computeDirtyRowSpans([{ x: 0, y: 0, width: 64, height: 45 }], 64, 64);
    expect(wide.isFullCopy).toBe(true);
    expect(wide.spans).toEqual([{ srcOffsetBytes: 0, readbackOffsetBytes: 0, byteLength: 64 * 64 * 4 }]);

    // > 8 bands collapse into one bounding y-span (or full copy if >= 70%).
    const manyBands: DirtyTileRect[] = [];
    for (let i = 0; i < 10; i += 1) {
      manyBands.push({ x: 0, y: i * 4, width: 8, height: 1 });
    }
    const collapsed = computeDirtyRowSpans(manyBands, 64, 64);
    expect(collapsed.isFullCopy).toBe(false);
    expect(collapsed.spans).toEqual([{ srcOffsetBytes: 0, readbackOffsetBytes: 0, byteLength: 37 * 256 }]);
  });

  it("reuses pooled buffers and cached bind group across 3 consecutive dispatches and destroys on dispose()", async () => {
    const mock = createStatefulMockGpuDevice();
    const backend = await WebGpuDirtyTileBackend.create(mock.device);

    const width = 64;
    const height = 64;
    const dst = makePatternRgba(width, height, 1);
    const expected = new Uint8Array(dst);
    const tilesList: DirtyTileRect[][] = [
      [{ x: 4, y: 4, width: 12, height: 6 }],
      [{ x: 20, y: 30, width: 16, height: 8 }],
      [{ x: 0, y: 50, width: 10, height: 4 }],
    ];

    for (let i = 0; i < tilesList.length; i += 1) {
      const src = makePatternRgba(width, height, 10 + i);
      const tiles = tilesList[i]!;
      await backend.compositeDirtyTiles({
        dstRgba: dst,
        srcRgba: src,
        width,
        height,
        dirtyTiles: tiles,
        opacityU8: 180 + i * 20,
      });
      compositeDirtyTilesIntegerCpu({
        dstRgba: expected,
        srcRgba: src,
        width,
        height,
        dirtyTiles: tiles,
        opacityU8: 180 + i * 20,
      });
      expect(dst).toEqual(expected);
    }

    expect(mock.getCreateBufferCount()).toBe(5);
    expect(mock.getCreateBindGroupCount()).toBe(1);
    expect(mock.buffers.every((b) => b.destroyCount === 0)).toBe(true);

    backend.dispose();
    backend.dispose();
    expect(mock.buffers).toHaveLength(5);
    expect(mock.buffers.every((b) => b.destroyCount === 1)).toBe(true);

    await expect(
      backend.compositeDirtyTiles({
        dstRgba: dst,
        srcRgba: makePatternRgba(width, height, 99),
        width,
        height,
        dirtyTiles: [{ x: 0, y: 0, width: 4, height: 4 }],
        opacityU8: 255,
      }),
    ).rejects.toThrow(/lost or disposed/i);
  });

  it("transfers only dirty row byte spans with 4-byte alignment (including odd canvas width) and keeps readback at offset 0", async () => {
    const mock = createStatefulMockGpuDevice();
    const backend = await WebGpuDirtyTileBackend.create(mock.device);

    const width = 5; // rowBytes = 20 (4-byte aligned, NOT 8-byte aligned)
    const height = 20;
    const rowBytes = width * 4;
    const dst = makePatternRgba(width, height, 3);
    const src = makePatternRgba(width, height, 21);
    const expected = new Uint8Array(dst);
    const tiles: DirtyTileRect[] = [
      { x: 1, y: 1, width: 2, height: 1 },
      { x: 0, y: 17, width: 3, height: 1 },
    ];

    await backend.compositeDirtyTiles({
      dstRgba: dst,
      srcRgba: src,
      width,
      height,
      dirtyTiles: tiles,
      opacityU8: 200,
    });
    compositeDirtyTilesIntegerCpu({
      dstRgba: expected,
      srcRgba: src,
      width,
      height,
      dirtyTiles: tiles,
      opacityU8: 200,
    });
    expect(dst).toEqual(expected);

    const srcBufferWrites = mock.writes.filter((w) => w.bufferId === 3);
    const dstBufferWrites = mock.writes.filter((w) => w.bufferId === 4);
    expect(srcBufferWrites).toEqual([
      { bufferId: 3, bufferOffset: rowBytes, byteLength: rowBytes },
      { bufferId: 3, bufferOffset: 17 * rowBytes, byteLength: rowBytes },
    ]);
    expect(dstBufferWrites).toEqual([
      { bufferId: 4, bufferOffset: rowBytes, byteLength: rowBytes },
      { bufferId: 4, bufferOffset: 17 * rowBytes, byteLength: rowBytes },
    ]);
    expect(mock.copies).toEqual([
      { srcId: 4, srcOffset: rowBytes, dstId: 5, dstOffset: 0, size: rowBytes },
      { srcId: 4, srcOffset: 17 * rowBytes, dstId: 5, dstOffset: rowBytes, size: rowBytes },
    ]);
    expect(mock.maps).toEqual([{ bufferId: 5, offset: 0, size: rowBytes * 2 }]);
    backend.dispose();
  });

  it("handles growing/shrinking canvas sizes and immediately destroys oversized one-off buffers", async () => {
    const mock = createStatefulMockGpuDevice();
    const backend = await WebGpuDirtyTileBackend.create(mock.device);

    // 64x64 -> 16KB (fits in 64KB bucket)
    const smallDst = makePatternRgba(64, 64, 2);
    const smallSrc = makePatternRgba(64, 64, 5);
    const smallExpected = new Uint8Array(smallDst);
    await backend.compositeDirtyTiles({
      dstRgba: smallDst,
      srcRgba: smallSrc,
      width: 64,
      height: 64,
      dirtyTiles: [{ x: 0, y: 0, width: 16, height: 16 }],
      opacityU8: 255,
    });
    compositeDirtyTilesIntegerCpu({
      dstRgba: smallExpected,
      srcRgba: smallSrc,
      width: 64,
      height: 64,
      dirtyTiles: [{ x: 0, y: 0, width: 16, height: 16 }],
      opacityU8: 255,
    });
    expect(smallDst).toEqual(smallExpected);
    expect(mock.getCreateBufferCount()).toBe(5);
    expect(mock.getCreateBindGroupCount()).toBe(1);

    // 256x256 -> 256KB (exceeds 64KB bucket -> reallocates src, dst, readback and rebuilds bindGroup)
    const medDst = makePatternRgba(256, 256, 9);
    const medSrc = makePatternRgba(256, 256, 11);
    const medExpected = new Uint8Array(medDst);
    await backend.compositeDirtyTiles({
      dstRgba: medDst,
      srcRgba: medSrc,
      width: 256,
      height: 256,
      dirtyTiles: [{ x: 10, y: 10, width: 200, height: 200 }],
      opacityU8: 150,
    });
    compositeDirtyTilesIntegerCpu({
      dstRgba: medExpected,
      srcRgba: medSrc,
      width: 256,
      height: 256,
      dirtyTiles: [{ x: 10, y: 10, width: 200, height: 200 }],
      opacityU8: 150,
    });
    expect(medDst).toEqual(medExpected);
    expect(mock.getCreateBufferCount()).toBe(8);
    expect(mock.getCreateBindGroupCount()).toBe(2);

    // Shrinking back to 64x64 reuses the 256KB buffers with zero new allocations.
    const shrunkDst = makePatternRgba(64, 64, 15);
    const shrunkSrc = makePatternRgba(64, 64, 17);
    const shrunkExpected = new Uint8Array(shrunkDst);
    await backend.compositeDirtyTiles({
      dstRgba: shrunkDst,
      srcRgba: shrunkSrc,
      width: 64,
      height: 64,
      dirtyTiles: [{ x: 4, y: 8, width: 12, height: 12 }],
      opacityU8: 255,
    });
    compositeDirtyTilesIntegerCpu({
      dstRgba: shrunkExpected,
      srcRgba: shrunkSrc,
      width: 64,
      height: 64,
      dirtyTiles: [{ x: 4, y: 8, width: 12, height: 12 }],
      opacityU8: 255,
    });
    expect(shrunkDst).toEqual(shrunkExpected);
    expect(mock.getCreateBufferCount()).toBe(8);
    expect(mock.getCreateBindGroupCount()).toBe(2);

    backend.dispose();
    expect(mock.buffers.every((b) => b.destroyCount === 1)).toBe(true);

    // Direct pool cap verification: oversized one-off allocation is destroyed immediately without evicting warm buffers.
    const cappedMock = createStatefulMockGpuDevice();
    const pipeline = cappedMock.device.createComputePipeline({
      layout: "auto",
      compute: { module: cappedMock.device.createShaderModule({ code: "" }), entryPoint: "main" },
    });
    const pool = new DirtyTileBufferPool(cappedMock.device, pipeline, {
      minPixelBytes: 16 * 1024,
      maxPooledPixelBytes: 64 * 1024,
    });

    const warm = pool.acquireAll(16, 16 * 1024, 16 * 1024);
    pool.releaseAll(warm, "ok");
    const warmCount = cappedMock.getCreateBufferCount();
    expect(warmCount).toBe(5);

    const oversized = pool.acquireAll(16, 128 * 1024, 128 * 1024);
    expect(oversized.src.poolable).toBe(false);
    expect(oversized.dst.poolable).toBe(false);
    expect(oversized.readback.poolable).toBe(false);
    pool.releaseAll(oversized, "ok");
    expect(cappedMock.buffers.find((b) => b.buffer === oversized.src.buffer)?.destroyCount).toBe(1);
    expect(cappedMock.buffers.find((b) => b.buffer === oversized.dst.buffer)?.destroyCount).toBe(1);
    expect(cappedMock.buffers.find((b) => b.buffer === oversized.readback.buffer)?.destroyCount).toBe(1);
    expect(cappedMock.buffers.find((b) => b.buffer === warm.src.buffer)?.destroyCount).toBe(0);

    const warmAgain = pool.acquireAll(16, 16 * 1024, 16 * 1024);
    expect(warmAgain.src.buffer).toBe(warm.src.buffer);
    pool.releaseAll(warmAgain, "ok");
    pool.destroyAll();
    expect(cappedMock.buffers.every((b) => b.destroyCount === 1)).toBe(true);
  });

  it("serializes concurrent compositeDirtyTiles calls without racing on pooled buffers", async () => {
    const timeline: string[] = [];
    const resolvers: Array<() => void> = [];
    const mock = createStatefulMockGpuDevice({
      onTimeline: (ev) => timeline.push(ev),
      onMapAsync: () => new Promise<void>((res) => {
        resolvers.push(res);
      }),
    });
    const backend = await WebGpuDirtyTileBackend.create(mock.device);

    const width = 32;
    const height = 32;
    const dst = makePatternRgba(width, height, 4);
    const expected = new Uint8Array(dst);
    const reqs = [0, 1, 2].map((i) => ({
      src: makePatternRgba(width, height, 30 + i),
      tiles: [{ x: i * 4, y: i * 4, width: 8, height: 4 }] as DirtyTileRect[],
      opacity: 160 + i * 30,
    }));

    const promises = reqs.map((r) => backend.compositeDirtyTiles({
      dstRgba: dst,
      srcRgba: r.src,
      width,
      height,
      dirtyTiles: r.tiles,
      opacityU8: r.opacity,
    }));

    for (let i = 0; i < reqs.length; i += 1) {
      await vi.waitFor(() => expect(resolvers.length).toBe(i + 1));
      // Next dispatch must not submit while current mapAsync is pending.
      expect(timeline.filter((e) => e.startsWith("submit:")).length).toBe(i + 1);
      resolvers[i]!();
    }

    await Promise.all(promises);

    for (const r of reqs) {
      compositeDirtyTilesIntegerCpu({
        dstRgba: expected,
        srcRgba: r.src,
        width,
        height,
        dirtyTiles: r.tiles,
        opacityU8: r.opacity,
      });
    }
    expect(dst).toEqual(expected);
    expect(mock.getCreateBufferCount()).toBe(5);
    expect(mock.getCreateBindGroupCount()).toBe(1);
    expect(timeline.indexOf("unmap")).toBeLessThan(timeline.indexOf("submit:1"));
    backend.dispose();
  });

  it("recovers cleanly from mapAsync, getMappedRange, and submit errors, and destroys all buffers on mid-flight device.lost", async () => {
    // 1. Transient mapAsync rejection evicts only readbackBuf and recovers cleanly.
    let failMapOnce = true;
    const mapMock = createStatefulMockGpuDevice({
      onMapAsync: async () => {
        if (failMapOnce) {
          failMapOnce = false;
          throw new Error("transient map failure");
        }
      },
    });
    const mapBackend = await WebGpuDirtyTileBackend.create(mapMock.device);
    const dst = makePatternRgba(32, 32, 6);
    const originalDst = new Uint8Array(dst);
    const src = makePatternRgba(32, 32, 12);
    const tiles = [{ x: 2, y: 2, width: 6, height: 6 }];

    await expect(
      mapBackend.compositeDirtyTiles({ dstRgba: dst, srcRgba: src, width: 32, height: 32, dirtyTiles: tiles, opacityU8: 255 }),
    ).rejects.toThrow("transient map failure");
    expect(dst).toEqual(originalDst);
    expect(mapMock.buffers[4]?.destroyCount).toBe(1);

    await mapBackend.compositeDirtyTiles({ dstRgba: dst, srcRgba: src, width: 32, height: 32, dirtyTiles: tiles, opacityU8: 255 });
    const expected = new Uint8Array(originalDst);
    compositeDirtyTilesIntegerCpu({ dstRgba: expected, srcRgba: src, width: 32, height: 32, dirtyTiles: tiles, opacityU8: 255 });
    expect(dst).toEqual(expected);
    expect(mapMock.getCreateBufferCount()).toBe(6); // Only readbackBuf recreated.
    expect(mapMock.getCreateBindGroupCount()).toBe(1);
    mapBackend.dispose();
    expect(mapMock.buffers.every((b) => b.destroyCount === 1)).toBe(true);

    // 2. getMappedRange error unmaps readbackBuf before destroying it.
    let failRangeOnce = true;
    const rangeMock = createStatefulMockGpuDevice({
      onGetMappedRange: () => {
        if (failRangeOnce) {
          failRangeOnce = false;
          throw new Error("mapped range fault");
        }
      },
    });
    const rangeBackend = await WebGpuDirtyTileBackend.create(rangeMock.device);
    await expect(
      rangeBackend.compositeDirtyTiles({ dstRgba: new Uint8Array(dst), srcRgba: src, width: 32, height: 32, dirtyTiles: tiles, opacityU8: 255 }),
    ).rejects.toThrow("mapped range fault");
    expect(rangeMock.buffers[4]?.unmapCount).toBe(1);
    expect(rangeMock.buffers[4]?.destroyCount).toBe(1);
    rangeBackend.dispose();

    // 3. submit error destroys all active buffers and rebuilds cleanly next dispatch.
    let failSubmitOnce = true;
    const submitMock = createStatefulMockGpuDevice({
      onSubmit: () => {
        if (failSubmitOnce) {
          failSubmitOnce = false;
          throw new Error("queue submit failed");
        }
      },
    });
    const submitBackend = await WebGpuDirtyTileBackend.create(submitMock.device);
    const submitDst = makePatternRgba(16, 16, 1);
    const submitExpected = new Uint8Array(submitDst);
    await expect(
      submitBackend.compositeDirtyTiles({ dstRgba: submitDst, srcRgba: makePatternRgba(16, 16, 2), width: 16, height: 16, dirtyTiles: [{ x: 0, y: 0, width: 4, height: 4 }], opacityU8: 255 }),
    ).rejects.toThrow("queue submit failed");
    expect(submitMock.buffers.every((b) => b.destroyCount === 1)).toBe(true);
    const recoverySrc = makePatternRgba(16, 16, 7);
    await submitBackend.compositeDirtyTiles({ dstRgba: submitDst, srcRgba: recoverySrc, width: 16, height: 16, dirtyTiles: [{ x: 0, y: 0, width: 4, height: 4 }], opacityU8: 255 });
    compositeDirtyTilesIntegerCpu({ dstRgba: submitExpected, srcRgba: recoverySrc, width: 16, height: 16, dirtyTiles: [{ x: 0, y: 0, width: 4, height: 4 }], opacityU8: 255 });
    expect(submitDst).toEqual(submitExpected);
    expect(submitMock.getCreateBindGroupCount()).toBe(2);
    submitBackend.dispose();

    // 4. device.lost during pending mapAsync destroys buffers once and leaves dstRgba unmodified.
    let releasePendingMap!: () => void;
    const lostMock = createStatefulMockGpuDevice({
      onMapAsync: () => new Promise<void>((res) => {
        releasePendingMap = res;
      }),
    });
    const lostBackend = await WebGpuDirtyTileBackend.create(lostMock.device);
    const lostDst = makePatternRgba(16, 16, 8);
    const lostOriginal = new Uint8Array(lostDst);
    const inflight = lostBackend.compositeDirtyTiles({
      dstRgba: lostDst,
      srcRgba: makePatternRgba(16, 16, 9),
      width: 16,
      height: 16,
      dirtyTiles: [{ x: 0, y: 0, width: 4, height: 4 }],
      opacityU8: 255,
    });
    await vi.waitFor(() => expect(releasePendingMap).toBeDefined());
    lostMock.resolveLost("mid-flight reset");
    await Promise.resolve();
    releasePendingMap();

    await expect(inflight).rejects.toThrow(/lost or disposed/i);
    expect(lostDst).toEqual(lostOriginal);
    expect(lostBackend.diagnostics().lost).toBe(true);
    expect(lostBackend.diagnostics().epoch).toBe(2);
    expect(lostMock.buffers.every((b) => b.destroyCount === 1)).toBe(true);
  });
});
