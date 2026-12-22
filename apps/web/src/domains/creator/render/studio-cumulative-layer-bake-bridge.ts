import type {
  BakerMemoryStats,
  LayerStrokeBitmapBaker,
  LayerStrokeBitmapBakerOptions,
  LiveTilePatch,
  PixelBounds,
  TileCompositeOptions,
} from "../brush/baked-tile-cache/layer-stroke-bitmap-baker";
import type {
  DirtyTileCompositor256,
  DirtyTileFlushResult,
  TileLayerBlendMode,
} from "../brush/paper-wet-physics/dirty-tile-compositor";
import { tryWasmCompositeRgbaFixedSimd } from "../wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";

export const DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT = 24 as const;
export const DEFAULT_INCREMENTAL_BAKE_BUDGET_MS = 4.5 as const;
export const DEFAULT_MAX_BAKED_UNDO_RECORDS = 512 as const;
const DEFAULT_CANVAS_EXTENT_PX = 2048;
const SCRATCH_TILE_SIDE_PX = 256;
const SCRATCH_TILE_FLOATS_OR_BYTES = SCRATCH_TILE_SIDE_PX * SCRATCH_TILE_SIDE_PX * 4;
const DEFAULT_SCRATCH_POOL_SLOTS = 4;
const MAX_SCRATCH_POOL_SLOTS = 8;

export interface StudioCumulativeLayerConfig {
  readonly blendMode?: TileLayerBlendMode;
  readonly opacity?: number;
}

export interface StudioCumulativeStrokeRecord {
  readonly id: string;
  readonly layerId: string;
  readonly bounds: PixelBounds;
  readonly compositeOptions?: TileCompositeOptions;
  readonly renderPatches: (clipBounds?: PixelBounds) => readonly LiveTilePatch[];
}

export interface StudioCumulativeLayerBakeBridgeOptions extends LayerStrokeBitmapBakerOptions {
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
  readonly maxActiveHotStrokes?: number;
  readonly maxBakedUndoRecords?: number;
  readonly scratchPoolSlots?: number;
  readonly frameBudgetMs?: number;
}

export interface StudioCumulativeBakeStepMetrics {
  readonly layerId: string;
  readonly strokeId: string;
  readonly hotStrokeCount: number;
  readonly bakedStrokeCount: number;
  readonly pendingBakeCount: number;
  readonly bakedThisStep: number;
  readonly touchedTileCount: number;
  readonly elapsedMs: number;
  readonly totalTrackedBytes: number;
  readonly budgetComplianceOk: boolean;
}

export interface StudioCumulativeScratchPoolStats {
  readonly rgbaPoolCount: number;
  readonly f32PoolCount: number;
  readonly rgbaActiveCount: number;
  readonly f32ActiveCount: number;
  readonly reuseCount: number;
  readonly allocationCount: number;
  readonly totalPoolBytes: number;
}

export interface StudioCumulativeLayerStats {
  readonly hotStrokeCount: number;
  readonly pendingBakeCount: number;
  readonly bakedStrokeCount: number;
  readonly bakedIds: readonly string[];
}

interface CumulativeLayerBucket {
  readonly hotQueue: StudioCumulativeStrokeRecord[];
  readonly pendingBakeQueue: StudioCumulativeStrokeRecord[];
  pendingHead: number;
  readonly bakedRecords: Map<string, StudioCumulativeStrokeRecord>;
  bakedCount: number;
}

function dequeuePendingBake(bucket: CumulativeLayerBucket): StudioCumulativeStrokeRecord | undefined {
  const q = bucket.pendingBakeQueue;
  if (bucket.pendingHead >= q.length) {
    if (q.length > 0) {
      q.length = 0;
      bucket.pendingHead = 0;
    }
    return undefined;
  }
  const item = q[bucket.pendingHead];
  bucket.pendingHead += 1;
  if (bucket.pendingHead >= q.length) {
    q.length = 0;
    bucket.pendingHead = 0;
  } else if (bucket.pendingHead >= 64 && bucket.pendingHead * 2 >= q.length) {
    q.splice(0, bucket.pendingHead);
    bucket.pendingHead = 0;
  }
  return item;
}

/**
 * Fixed-point `div255` matching `crates/studio-wasm64-fast-kernels/src/simd_compositor.rs`.
 * Keeps JS/CPU tile compositing aligned with WASM64 SIMD128 bit-for-bit without heap allocation.
 */
export function compositeTilePremulFast(
  dstRgba: Uint8ClampedArray,
  srcRgba: Uint8ClampedArray,
  opacityU8 = 255,
): number {
  const len = Math.min(dstRgba.length, srcRgba.length) & ~3;
  if (len === 0 || opacityU8 <= 0) return 0;
  const op = Math.min(255, Math.max(0, Math.round(opacityU8)));
  if (len >= 4096) {
    const wasmCount = tryWasmCompositeRgbaFixedSimd(dstRgba, srcRgba, 0, op);
    if (wasmCount !== null) return wasmCount;
  }
  const srcU32 =
    (srcRgba.byteOffset & 3) === 0 && len >= 64
      ? new Uint32Array(srcRgba.buffer, srcRgba.byteOffset, len >>> 2)
      : null;
  for (let i = 0; i < len; ) {
    if (srcU32 !== null) {
      let px = i >>> 2;
      const maxPx = len >>> 2;
      while (
        px + 4 <= maxPx &&
        (srcU32[px]! | srcU32[px + 1]! | srcU32[px + 2]! | srcU32[px + 3]!) === 0
      ) {
        px += 4;
      }
      i = px << 2;
      if (i >= len) break;
    }
    const sa0 = srcRgba[i + 3]!;
    if (sa0 === 0) {
      i += 4;
      continue;
    }
    let sa = sa0;
    let sr = srcRgba[i]!;
    let sg = srcRgba[i + 1]!;
    let sb = srcRgba[i + 2]!;
    if (op !== 255) {
      let t = sa0 * op + 128;
      sa = (t + (t >> 8)) >> 8;
      t = sr * op + 128;
      sr = (t + (t >> 8)) >> 8;
      t = sg * op + 128;
      sg = (t + (t >> 8)) >> 8;
      t = sb * op + 128;
      sb = (t + (t >> 8)) >> 8;
    }
    if (sr > sa) sr = sa;
    if (sg > sa) sg = sa;
    if (sb > sa) sb = sa;
    const invSa = 255 - sa;
    const tr = dstRgba[i]! * invSa + 128;
    const tg = dstRgba[i + 1]! * invSa + 128;
    const tb = dstRgba[i + 2]! * invSa + 128;
    const ta = dstRgba[i + 3]! * invSa + 128;
    dstRgba[i] = Math.min(255, sr + ((tr + (tr >> 8)) >> 8));
    dstRgba[i + 1] = Math.min(255, sg + ((tg + (tg >> 8)) >> 8));
    dstRgba[i + 2] = Math.min(255, sb + ((tb + (tb >> 8)) >> 8));
    dstRgba[i + 3] = Math.min(255, sa + ((ta + (ta >> 8)) >> 8));
    i += 4;
  }
  return len >>> 2;
}

/**
 * 누적 드로잉 획이 임계치(기본 24획)를 넘기면 오래된 획을 256×256 타일 비트맵으로
 * 증분·타임슬라이스 베이킹하고, 사전 할당 TypedArray 스크래치 풀을 재사용해 장시간 스트로크에서도
 * 프레임당 비용과 GC 압력을 O(1)로 억제한다.
 */
export class StudioCumulativeLayerBakeBridge {
  private readonly maxActiveHotStrokes: number;
  private readonly maxBakedUndoRecords: number;
  private readonly bakerOptions: LayerStrokeBitmapBakerOptions;
  private readonly canvasWidth: number;
  private readonly canvasHeight: number;
  private readonly frameBudgetMs: number;
  private readonly maxScratchPoolSlots: number;
  private readonly layerBuckets = new Map<string, CumulativeLayerBucket>();
  private readonly freeRgbaScratch: Uint8ClampedArray[] = [];
  private readonly freeF32Scratch: Float32Array[] = [];
  private readonly leasedRgbaScratch = new Set<Uint8ClampedArray>();
  private readonly leasedF32Scratch = new Set<Float32Array>();
  private scratchReuseCount = 0;
  private scratchAllocCount = 0;
  private baker: LayerStrokeBitmapBaker | null = null;
  private compositor: DirtyTileCompositor256 | null = null;
  private loadingPromise: Promise<void> | null = null;
  private scheduledBakeHandle: { kind: "raf" | "timer"; id: number } | null = null;
  private disposed = false;

  constructor(options: StudioCumulativeLayerBakeBridgeOptions = {}) {
    this.maxActiveHotStrokes = Math.max(
      1,
      Math.floor(options.maxActiveHotStrokes ?? DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT),
    );
    this.maxBakedUndoRecords = Math.max(
      32,
      Math.floor(options.maxBakedUndoRecords ?? DEFAULT_MAX_BAKED_UNDO_RECORDS),
    );
    this.canvasWidth = Math.max(256, Math.round(options.canvasWidth ?? DEFAULT_CANVAS_EXTENT_PX));
    this.canvasHeight = Math.max(256, Math.round(options.canvasHeight ?? DEFAULT_CANVAS_EXTENT_PX));
    this.frameBudgetMs = Math.max(
      0.5,
      Number.isFinite(options.frameBudgetMs)
        ? Number(options.frameBudgetMs)
        : DEFAULT_INCREMENTAL_BAKE_BUDGET_MS,
    );
    this.maxScratchPoolSlots = Math.max(
      1,
      Math.min(
        MAX_SCRATCH_POOL_SLOTS,
        Math.floor(options.scratchPoolSlots ?? DEFAULT_SCRATCH_POOL_SLOTS),
      ),
    );
    this.bakerOptions = {
      ...(options.maxMemoryBytes !== undefined ? { maxMemoryBytes: options.maxMemoryBytes } : {}),
      ...(options.maxPoolBuffers !== undefined ? { maxPoolBuffers: options.maxPoolBuffers } : {}),
    };
    // 첫 베이크 전에 기본 스크래치 슬롯을 사전 할당해 런타임 첫 프레임 할당 스파이크를 막는다.
    const prewarmCount = Math.min(2, this.maxScratchPoolSlots);
    for (let i = 0; i < prewarmCount; i += 1) {
      this.freeRgbaScratch.push(new Uint8ClampedArray(SCRATCH_TILE_FLOATS_OR_BYTES));
      this.freeF32Scratch.push(new Float32Array(SCRATCH_TILE_FLOATS_OR_BYTES));
      this.scratchAllocCount += 2;
    }
  }

  isReady(): boolean {
    return !this.disposed && this.baker !== null && this.compositor !== null;
  }

  async ensureReady(): Promise<void> {
    if (this.disposed) throw new Error("누적 레이어 베이크 브리지가 이미 해제되었어요.");
    if (this.baker && this.compositor) return;
    if (!this.loadingPromise) {
      this.loadingPromise = (async () => {
        const [{ LayerStrokeBitmapBaker }, { DirtyTileCompositor256 }] = await Promise.all([
          import("../brush/baked-tile-cache/layer-stroke-bitmap-baker"),
          import("../brush/paper-wet-physics/dirty-tile-compositor"),
        ]);
        if (this.disposed) return;
        this.baker ??= new LayerStrokeBitmapBaker(this.bakerOptions);
        this.compositor ??= new DirtyTileCompositor256(this.canvasWidth, this.canvasHeight);
      })();
    }
    await this.loadingPromise;
  }

  configureLayer(layerId: string, config: StudioCumulativeLayerConfig): void {
    this.ensureBucket(layerId);
    this.compositor?.ensureLayer(layerId, config.blendMode ?? "normal", config.opacity ?? 1);
  }

  async recordCommittedStroke(
    stroke: StudioCumulativeStrokeRecord,
  ): Promise<StudioCumulativeBakeStepMetrics> {
    await this.ensureReady();
    return this.recordCommittedStrokeSync(stroke);
  }

  recordCommittedStrokeSync(stroke: StudioCumulativeStrokeRecord): StudioCumulativeBakeStepMetrics {
    const baker = this.baker;
    const compositor = this.compositor;
    if (!baker || !compositor) {
      throw new Error("ensureReady()가 완료되기 전에 동기 기록을 호출했어요.");
    }
    const t0 = performance.now();
    compositor.ensureLayer(stroke.layerId);
    const bucket = this.ensureBucket(stroke.layerId);
    bucket.hotQueue.push(stroke);

    let bakedThisStep = 0;
    let touchedTileCount = 0;
    while (bucket.pendingHead < bucket.pendingBakeQueue.length) {
      const queued = dequeuePendingBake(bucket);
      if (!queued) break;
      touchedTileCount += this.bakeAndRetainRecord(bucket, queued, baker, compositor);
      bakedThisStep += 1;
    }
    while (bucket.hotQueue.length > this.maxActiveHotStrokes) {
      const evicted = bucket.hotQueue.shift();
      if (!evicted) break;
      touchedTileCount += this.bakeAndRetainRecord(bucket, evicted, baker, compositor);
      bakedThisStep += 1;
    }

    const stats = baker.getMemoryStats();
    return {
      layerId: stroke.layerId,
      strokeId: stroke.id,
      hotStrokeCount: bucket.hotQueue.length,
      bakedStrokeCount: bucket.bakedCount,
      pendingBakeCount: bucket.pendingBakeQueue.length - bucket.pendingHead,
      bakedThisStep,
      touchedTileCount,
      elapsedMs: performance.now() - t0,
      totalTrackedBytes: stats.totalTrackedBytes,
      budgetComplianceOk: stats.budgetComplianceOk,
    };
  }

  /**
   * 프레임 예산(`frameBudgetMs`) 안에서만 오래된 초과 획을 베이크하고, 남은 초과분은
   * 협조적 rAF 타임슬라이스 큐에 넘겨 24획 이상의 연속 드로잉 중에도 16.7ms 프레임을 지킨다.
   */
  recordCommittedStrokeFrameBudgeted(
    stroke: StudioCumulativeStrokeRecord,
    budgetMs = this.frameBudgetMs,
  ): StudioCumulativeBakeStepMetrics {
    const baker = this.baker;
    const compositor = this.compositor;
    if (!baker || !compositor) {
      throw new Error("ensureReady()가 완료되기 전에 프레임 예산 기록을 호출했어요.");
    }
    const t0 = performance.now();
    compositor.ensureLayer(stroke.layerId);
    const bucket = this.ensureBucket(stroke.layerId);
    bucket.hotQueue.push(stroke);
    while (bucket.hotQueue.length > this.maxActiveHotStrokes) {
      const evicted = bucket.hotQueue.shift();
      if (evicted) bucket.pendingBakeQueue.push(evicted);
    }

    const drain = this.drainIncrementalBakeBudget(budgetMs, t0);
    if (this.getPendingBakeQueueCount() > 0) {
      this.scheduleIncrementalBakeStep(budgetMs);
    }
    const stats = baker.getMemoryStats();
    return {
      layerId: stroke.layerId,
      strokeId: stroke.id,
      hotStrokeCount: bucket.hotQueue.length,
      bakedStrokeCount: bucket.bakedCount,
      pendingBakeCount: bucket.pendingBakeQueue.length - bucket.pendingHead,
      bakedThisStep: drain.bakedThisStep,
      touchedTileCount: drain.touchedTileCount,
      elapsedMs: performance.now() - t0,
      totalTrackedBytes: stats.totalTrackedBytes,
      budgetComplianceOk: stats.budgetComplianceOk,
    };
  }

  drainIncrementalBakeBudget(
    budgetMs = this.frameBudgetMs,
    startTimeMs = performance.now(),
  ): { readonly bakedThisStep: number; readonly touchedTileCount: number; readonly remainingQueueCount: number } {
    const baker = this.baker;
    const compositor = this.compositor;
    if (!baker || !compositor || this.disposed) {
      return { bakedThisStep: 0, touchedTileCount: 0, remainingQueueCount: this.getPendingBakeQueueCount() };
    }
    const budget = Math.max(0.2, budgetMs);
    let bakedThisStep = 0;
    let touchedTileCount = 0;
    for (const bucket of this.layerBuckets.values()) {
      while (bucket.pendingHead < bucket.pendingBakeQueue.length) {
        if (bakedThisStep > 0 && performance.now() - startTimeMs >= budget) {
          return {
            bakedThisStep,
            touchedTileCount,
            remainingQueueCount: this.getPendingBakeQueueCount(),
          };
        }
        const queued = dequeuePendingBake(bucket);
        if (!queued) break;
        touchedTileCount += this.bakeAndRetainRecord(bucket, queued, baker, compositor);
        bakedThisStep += 1;
        if (performance.now() - startTimeMs >= budget) {
          return {
            bakedThisStep,
            touchedTileCount,
            remainingQueueCount: this.getPendingBakeQueueCount(),
          };
        }
      }
    }
    return { bakedThisStep, touchedTileCount, remainingQueueCount: this.getPendingBakeQueueCount() };
  }

  scheduleIncrementalBakeStep(budgetMs = this.frameBudgetMs): void {
    if (this.disposed || this.scheduledBakeHandle !== null || this.getPendingBakeQueueCount() === 0) {
      return;
    }
    const runSlice = () => {
      this.scheduledBakeHandle = null;
      if (this.disposed) return;
      const result = this.drainIncrementalBakeBudget(budgetMs);
      if (result.remainingQueueCount > 0) {
        this.scheduleIncrementalBakeStep(budgetMs);
      }
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      this.scheduledBakeHandle = {
        kind: "raf",
        id: globalThis.requestAnimationFrame(runSlice),
      };
      return;
    }
    const timerId = globalThis.setTimeout(runSlice, 8) as unknown as number;
    this.scheduledBakeHandle = { kind: "timer", id: timerId };
  }

  flushAllPendingBakes(): number {
    if (!this.baker || !this.compositor || this.disposed) return 0;
    let total = 0;
    for (const bucket of this.layerBuckets.values()) {
      while (bucket.pendingHead < bucket.pendingBakeQueue.length) {
        const queued = dequeuePendingBake(bucket);
        if (!queued) break;
        this.bakeAndRetainRecord(bucket, queued, this.baker, this.compositor);
        total += 1;
      }
    }
    return total;
  }

  getPendingBakeQueueCount(): number {
    let total = 0;
    for (const bucket of this.layerBuckets.values()) {
      total += bucket.pendingBakeQueue.length - bucket.pendingHead;
    }
    return total;
  }

  acquireScratchTileRgba(zeroClear = false): Uint8ClampedArray {
    const recycled = this.freeRgbaScratch.pop();
    if (recycled) {
      if (zeroClear) recycled.fill(0);
      this.leasedRgbaScratch.add(recycled);
      this.scratchReuseCount += 1;
      return recycled;
    }
    const fresh = new Uint8ClampedArray(SCRATCH_TILE_FLOATS_OR_BYTES);
    this.leasedRgbaScratch.add(fresh);
    this.scratchAllocCount += 1;
    return fresh;
  }

  releaseScratchTileRgba(buffer: Uint8ClampedArray): void {
    if (!this.leasedRgbaScratch.delete(buffer)) return;
    if (this.freeRgbaScratch.length < this.maxScratchPoolSlots) {
      this.freeRgbaScratch.push(buffer);
    }
  }

  acquireScratchTileLinearF32(zeroClear = false): Float32Array {
    const recycled = this.freeF32Scratch.pop();
    if (recycled) {
      if (zeroClear) recycled.fill(0);
      this.leasedF32Scratch.add(recycled);
      this.scratchReuseCount += 1;
      return recycled;
    }
    const fresh = new Float32Array(SCRATCH_TILE_FLOATS_OR_BYTES);
    this.leasedF32Scratch.add(fresh);
    this.scratchAllocCount += 1;
    return fresh;
  }

  releaseScratchTileLinearF32(buffer: Float32Array): void {
    if (!this.leasedF32Scratch.delete(buffer)) return;
    if (this.freeF32Scratch.length < this.maxScratchPoolSlots) {
      this.freeF32Scratch.push(buffer);
    }
  }

  getScratchPoolStats(): StudioCumulativeScratchPoolStats {
    const totalRgba = this.freeRgbaScratch.length + this.leasedRgbaScratch.size;
    const totalF32 = this.freeF32Scratch.length + this.leasedF32Scratch.size;
    return {
      rgbaPoolCount: this.freeRgbaScratch.length,
      f32PoolCount: this.freeF32Scratch.length,
      rgbaActiveCount: this.leasedRgbaScratch.size,
      f32ActiveCount: this.leasedF32Scratch.size,
      reuseCount: this.scratchReuseCount,
      allocationCount: this.scratchAllocCount,
      totalPoolBytes:
        totalRgba * SCRATCH_TILE_FLOATS_OR_BYTES +
        totalF32 * SCRATCH_TILE_FLOATS_OR_BYTES * Float32Array.BYTES_PER_ELEMENT,
    };
  }

  flushDirtyTiles(): DirtyTileFlushResult | null {
    return this.compositor ? this.compositor.flushDirtyTiles() : null;
  }

  undoStroke(layerId: string, strokeId: string): boolean {
    const bucket = this.layerBuckets.get(layerId);
    if (!bucket) return false;
    const hotIndex = bucket.hotQueue.findIndex((item) => item.id === strokeId);
    if (hotIndex >= 0) {
      bucket.hotQueue.splice(hotIndex, 1);
      return true;
    }
    for (let p = bucket.pendingHead; p < bucket.pendingBakeQueue.length; p += 1) {
      if (bucket.pendingBakeQueue[p]?.id === strokeId) {
        bucket.pendingBakeQueue.splice(p, 1);
        if (bucket.pendingHead >= bucket.pendingBakeQueue.length) {
          bucket.pendingBakeQueue.length = 0;
          bucket.pendingHead = 0;
        }
        return true;
      }
    }
    const baked = bucket.bakedRecords.get(strokeId);
    if (!baked || !this.baker || !this.compositor) return false;
    const result = this.baker.removeStrokeAndRebake(layerId, strokeId, (remainingId, clipBounds) => {
      const remaining = bucket.bakedRecords.get(remainingId);
      if (!remaining) return;
      const patches = remaining.renderPatches(clipBounds);
      this.baker?.bakeStrokePatch(
        layerId,
        remaining.id,
        patches,
        remaining.bounds,
        remaining.compositeOptions,
        false,
      );
    });
    if (!result.removedStrokeId) return false;
    bucket.bakedRecords.delete(strokeId);
    bucket.bakedCount = Math.max(0, bucket.bakedCount - 1);
    if (result.rebakeClipBounds) {
      const b = result.rebakeClipBounds;
      this.compositor.markDirtyRect(b.minX, b.minY, Math.max(1, b.maxX - b.minX), Math.max(1, b.maxY - b.minY));
    }
    return true;
  }

  invalidateLayer(layerId: string): number {
    this.layerBuckets.delete(layerId);
    return this.baker ? this.baker.invalidateLayer(layerId) : 0;
  }

  readBakedTile(layerId: string, tx: number, ty: number): Uint8ClampedArray | null {
    return this.baker ? this.baker.readTileSnapshot(layerId, tx, ty) : null;
  }

  readBakedRegion(
    layerId: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Uint8ClampedArray | null {
    return this.baker ? this.baker.readRegion(layerId, x, y, width, height) : null;
  }

  getLayerStats(layerId: string): StudioCumulativeLayerStats {
    const bucket = this.layerBuckets.get(layerId);
    return {
      hotStrokeCount: bucket?.hotQueue.length ?? 0,
      pendingBakeCount: bucket ? bucket.pendingBakeQueue.length - bucket.pendingHead : 0,
      bakedStrokeCount: bucket?.bakedCount ?? 0,
      bakedIds: this.baker ? this.baker.getLayerStrokeIds(layerId) : [],
    };
  }

  getMemoryStats(): BakerMemoryStats | null {
    return this.baker ? this.baker.getMemoryStats() : null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.scheduledBakeHandle !== null) {
      if (this.scheduledBakeHandle.kind === "raf" && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(this.scheduledBakeHandle.id);
      } else {
        globalThis.clearTimeout(this.scheduledBakeHandle.id);
      }
      this.scheduledBakeHandle = null;
    }
    this.layerBuckets.clear();
    this.freeRgbaScratch.length = 0;
    this.freeF32Scratch.length = 0;
    this.leasedRgbaScratch.clear();
    this.leasedF32Scratch.clear();
    this.baker?.dispose();
    this.baker = null;
    this.compositor = null;
    this.loadingPromise = null;
  }

  private ensureBucket(layerId: string): CumulativeLayerBucket {
    let bucket = this.layerBuckets.get(layerId);
    if (!bucket) {
      bucket = { hotQueue: [], pendingBakeQueue: [], pendingHead: 0, bakedRecords: new Map(), bakedCount: 0 };
      this.layerBuckets.set(layerId, bucket);
    }
    return bucket;
  }

  private bakeAndRetainRecord(
    bucket: CumulativeLayerBucket,
    record: StudioCumulativeStrokeRecord,
    baker: LayerStrokeBitmapBaker,
    compositor: DirtyTileCompositor256,
  ): number {
    const patches = record.renderPatches();
    const receipt = baker.bakeStrokePatch(
      record.layerId,
      record.id,
      patches,
      record.bounds,
      record.compositeOptions,
      true,
    );
    bucket.bakedRecords.set(record.id, record);
    bucket.bakedCount += 1;
    while (bucket.bakedRecords.size > this.maxBakedUndoRecords) {
      const oldestId = bucket.bakedRecords.keys().next().value;
      if (oldestId === undefined) break;
      bucket.bakedRecords.delete(oldestId);
    }
    baker.pruneLayerStrokeHistory(record.layerId, this.maxBakedUndoRecords);
    const { minX, minY, maxX, maxY } = record.bounds;
    compositor.markDirtyRect(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
    return receipt.touchedTileCount;
  }
}
