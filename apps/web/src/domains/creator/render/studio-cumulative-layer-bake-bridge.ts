import type {
  BakerMemoryStats,
  LayerStrokeBitmapBaker,
  LayerStrokeBitmapBakerOptions,
  LiveTilePatch,
  PixelBounds,
  TileCompositeOptions,
} from "../brush-baked-cache/layer-stroke-bitmap-baker";
import type {
  DirtyTileCompositor256,
  DirtyTileFlushResult,
  TileLayerBlendMode,
} from "../brush-physics-pro/dirty-tile-compositor";

export const DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT = 24 as const;
const DEFAULT_CANVAS_EXTENT_PX = 2048;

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
}

export interface StudioCumulativeBakeStepMetrics {
  readonly layerId: string;
  readonly strokeId: string;
  readonly hotStrokeCount: number;
  readonly bakedStrokeCount: number;
  readonly bakedThisStep: number;
  readonly touchedTileCount: number;
  readonly elapsedMs: number;
  readonly totalTrackedBytes: number;
  readonly budgetComplianceOk: boolean;
}

export interface StudioCumulativeLayerStats {
  readonly hotStrokeCount: number;
  readonly bakedStrokeCount: number;
  readonly bakedIds: readonly string[];
}

interface CumulativeLayerBucket {
  readonly hotQueue: StudioCumulativeStrokeRecord[];
  readonly bakedRecords: Map<string, StudioCumulativeStrokeRecord>;
  bakedCount: number;
}

/**
 * 누적 드로잉 획이 임계치(기본 24획)를 넘기면 오래된 획을 256×256 타일 비트맵으로
 * 증분 베이킹해 리셋 없이 수백~수천 획이 쌓여도 프레임당 비용을 O(1)로 유지한다.
 */
export class StudioCumulativeLayerBakeBridge {
  private readonly maxActiveHotStrokes: number;
  private readonly bakerOptions: LayerStrokeBitmapBakerOptions;
  private readonly canvasWidth: number;
  private readonly canvasHeight: number;
  private readonly layerBuckets = new Map<string, CumulativeLayerBucket>();
  private baker: LayerStrokeBitmapBaker | null = null;
  private compositor: DirtyTileCompositor256 | null = null;
  private loadingPromise: Promise<void> | null = null;
  private disposed = false;

  constructor(options: StudioCumulativeLayerBakeBridgeOptions = {}) {
    this.maxActiveHotStrokes = Math.max(
      1,
      Math.floor(options.maxActiveHotStrokes ?? DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT),
    );
    this.canvasWidth = Math.max(256, Math.round(options.canvasWidth ?? DEFAULT_CANVAS_EXTENT_PX));
    this.canvasHeight = Math.max(256, Math.round(options.canvasHeight ?? DEFAULT_CANVAS_EXTENT_PX));
    this.bakerOptions = {
      ...(options.maxMemoryBytes !== undefined ? { maxMemoryBytes: options.maxMemoryBytes } : {}),
      ...(options.maxPoolBuffers !== undefined ? { maxPoolBuffers: options.maxPoolBuffers } : {}),
    };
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
          import("../brush-baked-cache/layer-stroke-bitmap-baker"),
          import("../brush-physics-pro/dirty-tile-compositor"),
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
    while (bucket.hotQueue.length > this.maxActiveHotStrokes) {
      const evicted = bucket.hotQueue.shift();
      if (!evicted) break;
      touchedTileCount += this.bakeRecord(evicted, baker, compositor);
      bucket.bakedRecords.set(evicted.id, evicted);
      bucket.bakedCount += 1;
      bakedThisStep += 1;
    }

    const stats = baker.getMemoryStats();
    return {
      layerId: stroke.layerId,
      strokeId: stroke.id,
      hotStrokeCount: bucket.hotQueue.length,
      bakedStrokeCount: bucket.bakedCount,
      bakedThisStep,
      touchedTileCount,
      elapsedMs: performance.now() - t0,
      totalTrackedBytes: stats.totalTrackedBytes,
      budgetComplianceOk: stats.budgetComplianceOk,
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
      bakedStrokeCount: bucket?.bakedCount ?? 0,
      bakedIds: this.baker ? this.baker.getLayerStrokeIds(layerId) : [],
    };
  }

  getMemoryStats(): BakerMemoryStats | null {
    return this.baker ? this.baker.getMemoryStats() : null;
  }

  dispose(): void {
    this.disposed = true;
    this.layerBuckets.clear();
    this.baker?.dispose();
    this.baker = null;
    this.compositor = null;
    this.loadingPromise = null;
  }

  private ensureBucket(layerId: string): CumulativeLayerBucket {
    let bucket = this.layerBuckets.get(layerId);
    if (!bucket) {
      bucket = { hotQueue: [], bakedRecords: new Map(), bakedCount: 0 };
      this.layerBuckets.set(layerId, bucket);
    }
    return bucket;
  }

  private bakeRecord(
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
    const { minX, minY, maxX, maxY } = record.bounds;
    compositor.markDirtyRect(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
    return receipt.touchedTileCount;
  }
}
