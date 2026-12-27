import { DirtyTilePaintedCoverage } from "./dirty-tile-painted-coverage";
import { getWorldPaperHeightfieldTile, samplePaperHeightFast, type DualBrushDabStampParams } from "./world-paper-heightfield";

export const DIRTY_TILE_SIZE = 256;
const DIRTY_TILE_BYTES = DIRTY_TILE_SIZE * DIRTY_TILE_SIZE * 4;
const MAX_TILE_LATENCY_SAMPLES = 512;
const INV_255 = 1 / 255;

export type TileLayerBlendMode = "normal" | "multiply";

export interface DirtyTileFlushResult {
  readonly flushedTileCount: number; readonly skippedTileCount: number;
  readonly elapsedMs: number; readonly msPerTile: number;
}

export interface DirtyTileCompositorMetrics {
  readonly canvasWidth: number; readonly canvasHeight: number;
  readonly tilesX: number; readonly tilesY: number; readonly totalTiles: number;
  readonly allocatedLayerTiles: number; readonly allocatedCompositeTiles: number;
  readonly pendingDirtyTiles: number; readonly flushCount: number; readonly totalTilesFlushed: number;
  readonly lastFlushedTileCount: number; readonly lastFlushMs: number;
  readonly avgTileMs: number; readonly p50TileMs: number; readonly p95TileMs: number; readonly maxTileMs: number;
}

interface InternalTileLayer {
  readonly id: string; blendMode: TileLayerBlendMode; opacity: number; visible: boolean;
  readonly tiles: Map<number, Uint8ClampedArray>;
}

const clamp01 = (v: number): number => (!(v > 0) ? 0 : v >= 1 ? 1 : v);
const clampByte = (v: number): number => (!(v > 0) ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);

/** 대형 캔버스에서 변경된 256×256 타일만 O(1) 증분 합성하는 더티 타일 합성 풀. */
export class DirtyTileCompositor256 {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly tilesX: number;
  readonly tilesY: number;
  readonly totalTiles: number;
  private readonly paperTileTemplate: Uint8ClampedArray;
  private readonly layers: InternalTileLayer[] = [];
  private readonly layerIndexById = new Map<string, InternalTileLayer>();
  private readonly paintedCoverage = new DirtyTilePaintedCoverage();
  private readonly compositedTiles = new Map<number, Uint8ClampedArray>();
  private readonly dirtyTileIndices = new Set<number>();
  private readonly tileLatencySamplesMs = new Float64Array(MAX_TILE_LATENCY_SAMPLES);
  private tileLatencyWriteIndex = 0;
  private tileLatencySampleCount = 0;
  private lifetimeMaxTileMs = 0;
  private flushCount = 0;
  private totalTilesFlushed = 0;
  private lastFlushedTileCount = 0;
  private lastFlushMs = 0;

  constructor(canvasWidth: number, canvasHeight: number, paperBackground: readonly [number, number, number] = [248, 244, 236]) {
    this.canvasWidth = Math.max(DIRTY_TILE_SIZE, Math.round(canvasWidth));
    this.canvasHeight = Math.max(DIRTY_TILE_SIZE, Math.round(canvasHeight));
    this.tilesX = Math.ceil(this.canvasWidth / DIRTY_TILE_SIZE);
    this.tilesY = Math.ceil(this.canvasHeight / DIRTY_TILE_SIZE);
    this.totalTiles = this.tilesX * this.tilesY;
    this.paperTileTemplate = new Uint8ClampedArray(DIRTY_TILE_BYTES);
    const [bgR, bgG, bgB] = paperBackground;
    for (let i = 0; i < DIRTY_TILE_BYTES; i += 4) {
      this.paperTileTemplate[i] = bgR;
      this.paperTileTemplate[i + 1] = bgG;
      this.paperTileTemplate[i + 2] = bgB;
      this.paperTileTemplate[i + 3] = 255;
    }
  }

  ensureLayer(id: string, blendMode: TileLayerBlendMode = "normal", opacity = 1): void {
    const existing = this.layerIndexById.get(id);
    if (existing) { existing.blendMode = blendMode; existing.opacity = clamp01(opacity); return; }
    const created: InternalTileLayer = { id, blendMode, opacity: clamp01(opacity), visible: true, tiles: new Map() };
    this.layers.push(created);
    this.layerIndexById.set(id, created);
  }

  markDirtyRect(x: number, y: number, width: number, height: number): number {
    if (width <= 0 || height <= 0) return 0;
    const tx0 = Math.max(0, Math.floor(x / DIRTY_TILE_SIZE));
    const ty0 = Math.max(0, Math.floor(y / DIRTY_TILE_SIZE));
    const tx1 = Math.min(this.tilesX - 1, Math.floor((x + width - 1) / DIRTY_TILE_SIZE));
    const ty1 = Math.min(this.tilesY - 1, Math.floor((y + height - 1) / DIRTY_TILE_SIZE));
    let marked = 0;
    for (let ty = ty0; ty <= ty1; ty += 1) {
      const row = ty * this.tilesX;
      for (let tx = tx0; tx <= tx1; tx += 1) { this.dirtyTileIndices.add(row + tx); marked += 1; }
    }
    return marked;
  }

  markDirtyPoint(cx: number, cy: number, radiusPx: number): number {
    const r = Math.max(1, Math.ceil(radiusPx));
    return this.markDirtyRect(cx - r, cy - r, r * 2 + 1, r * 2 + 1);
  }

  paintBrushDab(layerId: string, params: DualBrushDabStampParams, blendMode: TileLayerBlendMode = "normal"): number {
    this.ensureLayer(layerId, blendMode);
    const layer = this.layerIndexById.get(layerId);
    if (!layer) return 0;
    const radius = Math.max(1, params.dabRadiusPx);
    const flow = clamp01(params.flow ?? 0.82) * clamp01(params.pressure);
    // alpha = (1 - d2) * flow * paperFactor <= (1 - d2) * flow, so pixels beyond this radius never exceed 0.005.
    const effectiveReach = !(flow > 0.005) ? 0 : Math.ceil(radius * Math.sqrt(Math.max(0, 1 - 0.005 / flow))) + 1;
    if (effectiveReach === 0) return 0;
    const minX = Math.max(0, Math.floor(params.dabX - effectiveReach));
    const maxX = Math.min(this.canvasWidth - 1, Math.ceil(params.dabX + effectiveReach));
    const minY = Math.max(0, Math.floor(params.dabY - effectiveReach));
    const maxY = Math.min(this.canvasHeight - 1, Math.ceil(params.dabY + effectiveReach));
    if (minX > maxX || minY > maxY) return 0;

    const tx0 = Math.floor(minX / DIRTY_TILE_SIZE);
    const tx1 = Math.floor(maxX / DIRTY_TILE_SIZE);
    const ty0 = Math.floor(minY / DIRTY_TILE_SIZE);
    const ty1 = Math.floor(maxY / DIRTY_TILE_SIZE);
    const paperTile = getWorldPaperHeightfieldTile(params.paperPreset, params.seed ?? 1337);
    const invScale = 1 / Math.max(0.1, params.paperScale ?? 1);
    const [pigR, pigG, pigB] = params.pigmentRgb;
    const dabX = params.dabX;
    const dabY = params.dabY;
    const invRadius = 1 / radius;
    const d2Limit = Math.min(1, 1 - 0.005 / flow + 1e-12);
    const toothStrength = clamp01(params.paperToothStrength ?? 0.8);
    const baseTooth = 1 - toothStrength;
    let dirtyAdded = 0;

    for (let ty = ty0; ty <= ty1; ty += 1) {
      const originY = ty * DIRTY_TILE_SIZE;
      const lMinY = Math.max(0, minY - originY);
      const lMaxY = Math.min(DIRTY_TILE_SIZE - 1, maxY - originY);
      for (let tx = tx0; tx <= tx1; tx += 1) {
        const tileIndex = ty * this.tilesX + tx;
        let tileBuf = layer.tiles.get(tileIndex);
        const originX = tx * DIRTY_TILE_SIZE;
        const lMinX = Math.max(0, minX - originX);
        const lMaxX = Math.min(DIRTY_TILE_SIZE - 1, maxX - originX);
        let wrote = false;
        let wroteMinX = DIRTY_TILE_SIZE, wroteMaxX = -1, wroteMinY = DIRTY_TILE_SIZE, wroteMaxY = -1;
        for (let ly = lMinY; ly <= lMaxY; ly += 1) {
          const wy = originY + ly + 0.5;
          const dy = (wy - dabY) * invRadius;
          const dy2 = dy * dy;
          if (dy2 >= d2Limit) continue;
          const rowOff = ly * DIRTY_TILE_SIZE;
          for (let lx = lMinX; lx <= lMaxX; lx += 1) {
            const wx = originX + lx + 0.5;
            const dx = (wx - dabX) * invRadius;
            const d2 = dx * dx + dy2;
            if (d2 >= d2Limit) continue;
            const alpha = clamp01((1 - d2) * flow * (baseTooth + toothStrength * samplePaperHeightFast(paperTile, wx, wy, invScale)));
            if (alpha <= 0.005) continue;
            const off = (rowOff + lx) * 4;
            if (!tileBuf) { tileBuf = new Uint8ClampedArray(DIRTY_TILE_BYTES); layer.tiles.set(tileIndex, tileBuf); }
            const dstA = tileBuf[off + 3]! * INV_255;
            const dstWeight = dstA * (1 - alpha);
            const outA = alpha + dstWeight;
            if (outA > 1e-4) {
              const invOut = 1 / outA;
              tileBuf[off] = clampByte((pigR * alpha + tileBuf[off]! * dstWeight) * invOut);
              tileBuf[off + 1] = clampByte((pigG * alpha + tileBuf[off + 1]! * dstWeight) * invOut);
              tileBuf[off + 2] = clampByte((pigB * alpha + tileBuf[off + 2]! * dstWeight) * invOut);
              tileBuf[off + 3] = clampByte(outA * 255);
              if (!wrote) { wrote = true; wroteMinX = lx; wroteMaxX = lx; wroteMinY = ly; wroteMaxY = ly; }
              else { if (lx < wroteMinX) wroteMinX = lx; if (lx > wroteMaxX) wroteMaxX = lx; wroteMaxY = ly; }
            }
          }
        }
        if (wrote && tileBuf) {
          this.paintedCoverage.record(tileBuf, wroteMinX, wroteMinY, wroteMaxX, wroteMaxY);
          if (!this.dirtyTileIndices.has(tileIndex)) { this.dirtyTileIndices.add(tileIndex); dirtyAdded += 1; }
        }
      }
    }
    return dirtyAdded;
  }

  flushDirtyTiles(): DirtyTileFlushResult {
    const flushedCount = this.dirtyTileIndices.size;
    if (flushedCount === 0) {
      this.lastFlushedTileCount = 0; this.lastFlushMs = 0;
      return { flushedTileCount: 0, skippedTileCount: this.totalTiles, elapsedMs: 0, msPerTile: 0 };
    }
    const startMs = performance.now();
    for (const tileIndex of this.dirtyTileIndices) {
      let dst = this.compositedTiles.get(tileIndex);
      if (!dst) { dst = new Uint8ClampedArray(DIRTY_TILE_BYTES); this.compositedTiles.set(tileIndex, dst); }
      dst.set(this.paperTileTemplate);
      for (let li = 0; li < this.layers.length; li += 1) {
        const layer = this.layers[li];
        if (!layer || !layer.visible || layer.opacity <= 0) continue;
        const src = layer.tiles.get(tileIndex);
        if (!src) continue;
        const layerOpacity = layer.opacity;
        const isMultiply = layer.blendMode === "multiply";
        this.paintedCoverage.composite(src, dst, DIRTY_TILE_SIZE, layerOpacity, isMultiply);
      }
    }
    const elapsedMs = performance.now() - startMs;
    const msPerTile = elapsedMs / flushedCount;
    this.dirtyTileIndices.clear();
    this.flushCount += 1; this.totalTilesFlushed += flushedCount;
    this.lastFlushedTileCount = flushedCount; this.lastFlushMs = elapsedMs;
    this.tileLatencySamplesMs[this.tileLatencyWriteIndex] = msPerTile;
    this.tileLatencyWriteIndex = (this.tileLatencyWriteIndex + 1) % MAX_TILE_LATENCY_SAMPLES;
    if (this.tileLatencySampleCount < MAX_TILE_LATENCY_SAMPLES) this.tileLatencySampleCount += 1;
    if (msPerTile > this.lifetimeMaxTileMs) this.lifetimeMaxTileMs = msPerTile;
    return { flushedTileCount: flushedCount, skippedTileCount: this.totalTiles - flushedCount, elapsedMs, msPerTile };
  }

  getTileRgba(tx: number, ty: number): Uint8ClampedArray {
    return tx < 0 || ty < 0 || tx >= this.tilesX || ty >= this.tilesY
      ? this.paperTileTemplate
      : (this.compositedTiles.get(ty * this.tilesX + tx) ?? this.paperTileTemplate);
  }

  getMetrics(): DirtyTileCompositorMetrics {
    let allocatedLayerTiles = 0;
    for (const layer of this.layers) allocatedLayerTiles += layer.tiles.size;
    const count = this.tileLatencySampleCount;
    const sorted = this.tileLatencySamplesMs.subarray(0, count).slice().sort();
    let sampleSum = 0;
    for (let i = 0; i < count; i += 1) sampleSum += sorted[i]!;
    const avgTileMs = count > 0 ? sampleSum / count : 0;
    const p50TileMs = count > 0 ? (sorted[Math.floor(count * 0.5)] ?? 0) : 0;
    const p95TileMs = count > 0 ? (sorted[Math.min(count - 1, Math.ceil(count * 0.95) - 1)] ?? 0) : 0;
    const maxTileMs = this.lifetimeMaxTileMs;
    return {
      canvasWidth: this.canvasWidth, canvasHeight: this.canvasHeight, tilesX: this.tilesX, tilesY: this.tilesY,
      totalTiles: this.totalTiles, allocatedLayerTiles, allocatedCompositeTiles: this.compositedTiles.size,
      pendingDirtyTiles: this.dirtyTileIndices.size, flushCount: this.flushCount, totalTilesFlushed: this.totalTilesFlushed,
      lastFlushedTileCount: this.lastFlushedTileCount, lastFlushMs: this.lastFlushMs, avgTileMs, p50TileMs, p95TileMs, maxTileMs,
    };
  }
}
