/**
 * Power-of-two GPU buffer pool, bind-group cache, and 4-byte-aligned dirty row span planner
 * for WebGpuDirtyTileBackend.
 */

import type { DirtyTileRect } from "./dirty-tile-compositor";

export const DIRTY_FULL_COPY_COVERAGE_RATIO = 0.7;
export const MAX_DIRTY_ROW_SPANS = 8;

export const UNIFORM_BUFFER_BYTES = 256;
export const MIN_TILE_BUFFER_BYTES = 4 * 1024;
export const MAX_POOLED_TILE_BUFFER_BYTES = 4 * 1024 * 1024;
export const MIN_PIXEL_BUFFER_BYTES = 64 * 1024;
export const MAX_POOLED_PIXEL_BUFFER_BYTES = 64 * 1024 * 1024;

export interface GpuBufferConstants {
  readonly MAP_READ: number;
  readonly COPY_SRC: number;
  readonly COPY_DST: number;
  readonly UNIFORM: number;
  readonly STORAGE: number;
  readonly MAP_MODE_READ: number;
}

export function resolveGpuBufferConstants(): GpuBufferConstants {
  const globalGpu = globalThis as unknown as {
    readonly GPUBufferUsage?: {
      readonly MAP_READ: number;
      readonly COPY_SRC: number;
      readonly COPY_DST: number;
      readonly UNIFORM: number;
      readonly STORAGE: number;
    };
    readonly GPUMapMode?: { readonly READ: number };
  };
  return {
    MAP_READ: globalGpu.GPUBufferUsage?.MAP_READ ?? 0x0001,
    COPY_SRC: globalGpu.GPUBufferUsage?.COPY_SRC ?? 0x0004,
    COPY_DST: globalGpu.GPUBufferUsage?.COPY_DST ?? 0x0008,
    UNIFORM: globalGpu.GPUBufferUsage?.UNIFORM ?? 0x0040,
    STORAGE: globalGpu.GPUBufferUsage?.STORAGE ?? 0x0080,
    MAP_MODE_READ: globalGpu.GPUMapMode?.READ ?? 0x0001,
  };
}

export function align4(value: number): number {
  const safe = Math.max(4, Math.ceil(value));
  return Math.ceil(safe / 4) * 4;
}

export function nextPowerOfTwo(value: number): number {
  let size = 1;
  const target = Math.max(1, Math.ceil(value));
  while (size < target) size *= 2;
  return size;
}

export interface DirtyRowSpan {
  readonly srcOffsetBytes: number;
  readonly readbackOffsetBytes: number;
  readonly byteLength: number;
}

export interface DirtyRowSpanPlan {
  readonly spans: readonly DirtyRowSpan[];
  readonly totalReadbackBytes: number;
  readonly isFullCopy: boolean;
}

/**
 * Computes merged 4-byte-aligned row byte intervals covering all disjoint dirty tiles.
 * Falls back to a single full-buffer copy when dirty pixels or spanned rows reach >= 70%.
 */
export function computeDirtyRowSpans(
  disjointTiles: readonly DirtyTileRect[],
  width: number,
  height: number,
): DirtyRowSpanPlan {
  const rowBytes = width * 4;
  const pixelBytes = height * rowBytes;
  if (disjointTiles.length === 0 || pixelBytes === 0) {
    return { spans: [], totalReadbackBytes: 0, isFullCopy: false };
  }
  const fullPlan: DirtyRowSpanPlan = {
    spans: [{ srcOffsetBytes: 0, readbackOffsetBytes: 0, byteLength: pixelBytes }],
    totalReadbackBytes: pixelBytes,
    isFullCopy: true,
  };

  const totalPixels = width * height;
  let dirtyPixels = 0;
  const yIntervals: [number, number][] = [];
  for (const tile of disjointTiles) {
    dirtyPixels += tile.width * tile.height;
    yIntervals.push([tile.y, tile.y + tile.height]);
  }
  if (dirtyPixels * 10 >= totalPixels * 7) return fullPlan;

  yIntervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [y0, y1] of yIntervals) {
    const last = merged[merged.length - 1];
    if (last && y0 <= last[1]) {
      last[1] = Math.max(last[1], y1);
    } else {
      merged.push([y0, y1]);
    }
  }

  const effective: [number, number][] = merged.length > MAX_DIRTY_ROW_SPANS
    ? [[merged[0]![0], merged[merged.length - 1]![1]]]
    : merged;

  let totalSpanBytes = 0;
  const spans: DirtyRowSpan[] = [];
  for (const [y0, y1] of effective) {
    const srcOffsetBytes = y0 * rowBytes;
    const byteLength = (y1 - y0) * rowBytes;
    spans.push({ srcOffsetBytes, readbackOffsetBytes: totalSpanBytes, byteLength });
    totalSpanBytes += byteLength;
  }
  if (totalSpanBytes >= pixelBytes || totalSpanBytes * 10 >= pixelBytes * 7) {
    return fullPlan;
  }
  return { spans, totalReadbackBytes: totalSpanBytes, isFullCopy: false };
}

export type PooledBufferSlot = "uniform" | "tiles" | "src" | "dst" | "readback";

export interface PooledBufferEntry {
  readonly slot: PooledBufferSlot;
  readonly buffer: GPUBuffer;
  readonly size: number;
  readonly poolable: boolean;
  mapped: boolean;
  destroyed: boolean;
}

export interface PooledDispatchBuffers {
  readonly uniform: PooledBufferEntry;
  readonly tiles: PooledBufferEntry;
  readonly src: PooledBufferEntry;
  readonly dst: PooledBufferEntry;
  readonly readback: PooledBufferEntry;
}

export type DispatchReleaseOutcome = "ok" | "readback-error" | "submit-error";

interface CachedBindGroup {
  readonly uniform: GPUBuffer;
  readonly tiles: GPUBuffer;
  readonly src: GPUBuffer;
  readonly dst: GPUBuffer;
  readonly bindGroup: GPUBindGroup;
}

export interface DirtyTileBufferPoolLimits {
  readonly uniformBytes?: number;
  readonly minTileBytes?: number;
  readonly maxPooledTileBytes?: number;
  readonly minPixelBytes?: number;
  readonly maxPooledPixelBytes?: number;
}

interface SlotConfig {
  readonly minBytes: number;
  readonly maxPooledBytes: number;
  readonly usage: number;
}

export class DirtyTileBufferPool {
  private readonly device: GPUDevice;
  private readonly pipeline: GPUComputePipeline;
  private readonly slotConfigs: Readonly<Record<PooledBufferSlot, SlotConfig>>;
  private readonly idle = new Map<PooledBufferSlot, PooledBufferEntry>();
  private readonly active = new Set<PooledBufferEntry>();
  private cachedBindGroup: CachedBindGroup | null = null;

  public constructor(
    device: GPUDevice,
    pipeline: GPUComputePipeline,
    limits: DirtyTileBufferPoolLimits = {},
  ) {
    this.device = device;
    this.pipeline = pipeline;
    const gpu = resolveGpuBufferConstants();
    const uniformBytes = align4(limits.uniformBytes ?? UNIFORM_BUFFER_BYTES);
    const minTileBytes = align4(limits.minTileBytes ?? MIN_TILE_BUFFER_BYTES);
    const maxPooledTileBytes = Math.max(minTileBytes, align4(limits.maxPooledTileBytes ?? MAX_POOLED_TILE_BUFFER_BYTES));
    const minPixelBytes = align4(limits.minPixelBytes ?? MIN_PIXEL_BUFFER_BYTES);
    const maxPooledPixelBytes = Math.max(minPixelBytes, align4(limits.maxPooledPixelBytes ?? MAX_POOLED_PIXEL_BUFFER_BYTES));

    this.slotConfigs = {
      uniform: { minBytes: uniformBytes, maxPooledBytes: uniformBytes, usage: gpu.UNIFORM | gpu.COPY_DST },
      tiles: { minBytes: minTileBytes, maxPooledBytes: maxPooledTileBytes, usage: gpu.STORAGE | gpu.COPY_DST },
      src: { minBytes: minPixelBytes, maxPooledBytes: maxPooledPixelBytes, usage: gpu.STORAGE | gpu.COPY_DST },
      dst: { minBytes: minPixelBytes, maxPooledBytes: maxPooledPixelBytes, usage: gpu.STORAGE | gpu.COPY_DST | gpu.COPY_SRC },
      readback: { minBytes: minPixelBytes, maxPooledBytes: maxPooledPixelBytes, usage: gpu.MAP_READ | gpu.COPY_DST },
    };
  }

  public acquireAll(tileBytes: number, pixelBytes: number, readbackBytes: number): PooledDispatchBuffers {
    const acquired: PooledBufferEntry[] = [];
    const take = (slot: PooledBufferSlot, required: number): PooledBufferEntry => {
      const entry = this.acquireSlot(slot, required);
      acquired.push(entry);
      return entry;
    };
    try {
      return {
        uniform: take("uniform", 16),
        tiles: take("tiles", tileBytes),
        src: take("src", pixelBytes),
        dst: take("dst", pixelBytes),
        readback: take("readback", readbackBytes),
      };
    } catch (err) {
      for (const entry of acquired) {
        this.active.delete(entry);
        this.destroyEntry(entry);
      }
      throw err;
    }
  }

  public getOrCreateBindGroup(buffers: PooledDispatchBuffers): GPUBindGroup {
    const cached = this.cachedBindGroup;
    if (
      cached
      && cached.uniform === buffers.uniform.buffer
      && cached.tiles === buffers.tiles.buffer
      && cached.src === buffers.src.buffer
      && cached.dst === buffers.dst.buffer
    ) {
      return cached.bindGroup;
    }
    const bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: buffers.uniform.buffer } },
        { binding: 1, resource: { buffer: buffers.tiles.buffer } },
        { binding: 2, resource: { buffer: buffers.src.buffer } },
        { binding: 3, resource: { buffer: buffers.dst.buffer } },
      ],
    });
    this.cachedBindGroup = {
      uniform: buffers.uniform.buffer,
      tiles: buffers.tiles.buffer,
      src: buffers.src.buffer,
      dst: buffers.dst.buffer,
      bindGroup,
    };
    return bindGroup;
  }

  public releaseAll(buffers: PooledDispatchBuffers, outcome: DispatchReleaseOutcome): void {
    const keepCompute = outcome !== "submit-error";
    const keepReadback = outcome === "ok";
    this.releaseSlot(buffers.uniform, keepCompute);
    this.releaseSlot(buffers.tiles, keepCompute);
    this.releaseSlot(buffers.src, keepCompute);
    this.releaseSlot(buffers.dst, keepCompute);
    this.releaseSlot(buffers.readback, keepReadback);
  }

  public destroyAll(): void {
    this.cachedBindGroup = null;
    for (const entry of this.idle.values()) {
      this.destroyEntry(entry);
    }
    this.idle.clear();
    for (const entry of this.active) {
      this.destroyEntry(entry);
    }
    this.active.clear();
  }

  private acquireSlot(slot: PooledBufferSlot, requiredBytes: number): PooledBufferEntry {
    const cfg = this.slotConfigs[slot];
    const alignedRequired = align4(requiredBytes);
    const poolable = alignedRequired <= cfg.maxPooledBytes;
    const existing = this.idle.get(slot);

    if (existing && !existing.destroyed && existing.size >= alignedRequired) {
      this.idle.delete(slot);
      this.active.add(existing);
      return existing;
    }

    if (poolable && existing) {
      this.idle.delete(slot);
      this.destroyEntry(existing);
    }

    const size = poolable
      ? nextPowerOfTwo(Math.max(cfg.minBytes, alignedRequired))
      : alignedRequired;
    const buffer = this.device.createBuffer({ size, usage: cfg.usage });
    const entry: PooledBufferEntry = { slot, buffer, size, poolable, mapped: false, destroyed: false };
    this.active.add(entry);
    return entry;
  }

  private releaseSlot(entry: PooledBufferEntry, healthy: boolean): void {
    this.active.delete(entry);
    if (!healthy || !entry.poolable || entry.destroyed) {
      this.destroyEntry(entry);
      return;
    }
    const currentIdle = this.idle.get(entry.slot);
    if (currentIdle && currentIdle !== entry) {
      this.destroyEntry(currentIdle);
    }
    this.idle.set(entry.slot, entry);
  }

  private destroyEntry(entry: PooledBufferEntry): void {
    if (entry.destroyed) return;
    entry.destroyed = true;
    entry.mapped = false;
    const cached = this.cachedBindGroup;
    if (
      cached
      && (
        cached.uniform === entry.buffer
        || cached.tiles === entry.buffer
        || cached.src === entry.buffer
        || cached.dst === entry.buffer
      )
    ) {
      this.cachedBindGroup = null;
    }
    entry.buffer.destroy();
  }
}
