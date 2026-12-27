/**
 * O(Δ) 증분 델타 라이브 스트로크 버퍼(IncrementalDeltaStrokeBuffer).
 *
 * pointermove마다 전체 획(0..N)을 다시 그리지 않고 직전 커밋 지점 이후의 신규 델타
 * 구간(Δpoints)만 증분 스탬핑한다. pointerup 시 재래스터화 0회로 라이브 타일을
 * 베이커 타일에 직접 합성(commitToBaker)해 Live === Committed 픽셀 오차 0.0000을 보장한다.
 */

import {
  RealMediaTipAtlasCache,
  isWasmKm16PigmentMixAvailable,
  mixPigmentsKubelkaMunkCompositePixelInto,
  mixPigmentsKubelkaMunkFastBatch,
  selectTipMipLevel,
  type RealMediaTipId,
  type RgbColor,
} from "./real-media-tip-atlas.ts";
import {
  BAKER_TILE_SIZE,
  TileBufferPool,
  compositeRgbaPixelInto,
  expandPixelBounds,
  getAlignedTileUint32View,
  type LayerStrokeBitmapBaker,
  type LiveTilePatch,
  type PixelBounds,
  type TileCompositeMode,
  type TileCompositeOptions,
} from "./layer-stroke-bitmap-baker.ts";
import {
  IS_LITTLE_ENDIAN_U32,
  PAPER_TOOTH_BLOCK_MASK,
  PAPER_TOOTH_BLOCK_SHIFT,
  PaperToothTileCache,
  type PaperToothTileSlot,
} from "./paper-tooth-tile-cache.ts";

export interface StrokePointerSample {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly timestampMs?: number;
}

export interface DeltaStrokeBrushConfig {
  readonly strokeId: string;
  readonly tipId: RealMediaTipId;
  readonly color: RgbColor;
  readonly radiusPx: number;
  readonly opacity?: number;
  readonly flow?: number;
  readonly spacingRatio?: number;
  readonly paperGrainStrength?: number;
  readonly compositeMode?: TileCompositeMode;
  /** 레이어 합성이 마커면 긋는 중에도 색만 섞고 불투명도는 쌓지 않는다. */
  readonly layerBlendMode?: string;
  readonly wetMixStrength?: number;
  readonly seed?: number;
  readonly clipBounds?: PixelBounds;
}

export interface DeltaAppendResult {
  readonly deltaPointCount: number;
  readonly stampedDabs: number;
  readonly deltaBounds: PixelBounds | null;
  readonly touchedTileCount: number;
  readonly elapsedMs: number;
}

export interface CommitToBakerResult {
  readonly strokeId: string;
  readonly committedTileCount: number;
  readonly dirtyBounds: PixelBounds | null;
  readonly commitElapsedMs: number;
  readonly totalStampedDabs: number;
  readonly reRasterizedDabs: 0;
}

export interface LiveBufferStats {
  readonly activeLiveTileCount: number;
  readonly activeBytes: number;
  readonly poolBytes: number;
  readonly poolHits: number;
  readonly poolMisses: number;
}

export interface RgbaRegionDiff {
  readonly maxAbsDiff: number;
  readonly meanAbsDiff: number;
  readonly rmse: number;
  readonly mismatchPixels: number;
  readonly totalPixels: number;
}

interface TipRuntimeDefaults {
  readonly spacingRatio: number;
  readonly flow: number;
  readonly paperGrain: number;
  readonly rotateMode: "tangent" | "apex-tangent" | "perpendicular" | "fixed";
  readonly defaultCompositeMode: TileCompositeMode;
  readonly wetMixStrength: number;
}

const TIP_DEFAULTS: Record<RealMediaTipId, TipRuntimeDefaults> = {
  "graphite-pencil-6b": { spacingRatio: 0.16, flow: 0.52, paperGrain: 0.65, rotateMode: "tangent", defaultCompositeMode: "source-over", wetMixStrength: 0 },
  "wax-crayon-block": { spacingRatio: 0.2, flow: 0.68, paperGrain: 0.72, rotateMode: "fixed", defaultCompositeMode: "kubelka-munk", wetMixStrength: 0.55 },
  "square-charcoal": { spacingRatio: 0.16, flow: 0.58, paperGrain: 0.68, rotateMode: "fixed", defaultCompositeMode: "source-over", wetMixStrength: 0 },
  "soft-pastel-chalk": { spacingRatio: 0.18, flow: 0.5, paperGrain: 0.7, rotateMode: "fixed", defaultCompositeMode: "kubelka-munk", wetMixStrength: 0.45 },
  "sable-watercolor": { spacingRatio: 0.14, flow: 0.34, paperGrain: 0.22, rotateMode: "apex-tangent", defaultCompositeMode: "kubelka-munk", wetMixStrength: 0.9 },
  "hog-bristle-oil": { spacingRatio: 0.14, flow: 0.62, paperGrain: 0.18, rotateMode: "perpendicular", defaultCompositeMode: "kubelka-munk", wetMixStrength: 0.85 },
  "gpen-nib-elastic": { spacingRatio: 0.09, flow: 0.96, paperGrain: 0.02, rotateMode: "apex-tangent", defaultCompositeMode: "source-over", wetMixStrength: 0 },
  "marker-chisel-felt": { spacingRatio: 0.13, flow: 0.72, paperGrain: 0.05, rotateMode: "fixed", defaultCompositeMode: "marker", wetMixStrength: 0 },
};

interface LiveTileEntry {
  readonly key: number; readonly tx: number; readonly ty: number;
  readonly data: Uint8ClampedArray; readonly u32: Uint32Array | null;
  minX: number; minY: number; maxX: number; maxY: number;
}

export function studioLiveCompositeMode(
  layerBlendMode: string | undefined,
  brushMode: TileCompositeMode | undefined,
  fallback: TileCompositeMode,
): TileCompositeMode {
  if (layerBlendMode === "marker") return "marker";
  return brushMode ?? fallback;
}

function clamp01(v: number): number { return v <= 0 ? 0 : v >= 1 ? 1 : v; }
function clampByte(v: number): number { return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0; }
const KM_PREVIEW_RETAIN_CAP = 16384;
const BYTE_TO_UNIT_LUT = new Float64Array(256);
for (let b = 0; b < 256; b += 1) BYTE_TO_UNIT_LUT[b] = b / 255;

const PREV_ALPHA_COMPLEMENT = new Float64Array(256);
for (let b = 0; b < 256; b += 1) PREV_ALPHA_COMPLEMENT[b] = 1 - b / 255;

function packTileCoord(tx: number, ty: number): number {
  return ((tx & 0xffff) << 16) | (ty & 0xffff);
}

export class IncrementalDeltaStrokeBuffer {
  private readonly atlasCache: RealMediaTipAtlasCache;
  private readonly pool: TileBufferPool;
  private readonly liveTiles = new Map<number, LiveTileEntry>();
  private readonly touchedTileKeys = new Set<number>();
  private readonly paperTileCache = new PaperToothTileCache();
  private lastLiveTileKey = 0x7fffffff;
  private lastLiveTile: LiveTileEntry | null = null;
  private kmPreviewInputs = new Float64Array(0);
  private kmPreviewOutputs = new Float64Array(0);
  private kmPreviewMeta = new Float64Array(0);
  private activeConfig: DeltaStrokeBrushConfig | null = null;
  private activeDefaults: TipRuntimeDefaults | null = null;
  private lastSample: StrokePointerSample | null = null;
  private residualDistPx = 0;
  private lastAngleRad = 0;
  private stampedDabCount = 0;
  private processedPointCount = 0;
  private dirtyBounds: PixelBounds | null = null;

  constructor(options: { readonly atlasCache?: RealMediaTipAtlasCache; readonly maxPoolBuffers?: number } = {}) {
    this.atlasCache = options.atlasCache ?? new RealMediaTipAtlasCache();
    this.pool = new TileBufferPool(options.maxPoolBuffers ?? 24);
  }

  private recycleLiveTiles(): void {
    for (const tile of this.liveTiles.values()) {
      this.pool.release(tile.data, { minX: tile.minX, minY: tile.minY, maxX: tile.maxX, maxY: tile.maxY });
    }
    this.liveTiles.clear();
    this.lastLiveTileKey = 0x7fffffff;
    this.lastLiveTile = null;
  }

  private ensureKmPreviewCapacity(sampleCount: number, liveCount = 0): void {
    if (this.kmPreviewInputs.length >= sampleCount * 7) return;
    let nextCap = Math.max(256, Math.floor(this.kmPreviewInputs.length / 7) * 2);
    while (nextCap < sampleCount) nextCap *= 2;
    const grownInputs = new Float64Array(nextCap * 7);
    const grownOutputs = new Float64Array(nextCap * 3);
    const grownMeta = new Float64Array(nextCap * 8);
    if (liveCount > 0) {
      grownInputs.set(this.kmPreviewInputs.subarray(0, liveCount * 7));
      grownMeta.set(this.kmPreviewMeta.subarray(0, liveCount * 8));
    }
    this.kmPreviewInputs = grownInputs;
    this.kmPreviewOutputs = grownOutputs;
    this.kmPreviewMeta = grownMeta;
  }
  private trimKmPreviewScratch(): void {
    if (this.kmPreviewInputs.length > KM_PREVIEW_RETAIN_CAP * 7) {
      this.kmPreviewInputs = new Float64Array(0); this.kmPreviewOutputs = new Float64Array(0); this.kmPreviewMeta = new Float64Array(0);
    }
  }

  beginStroke(config: DeltaStrokeBrushConfig): void {
    this.recycleLiveTiles();
    this.activeConfig = config;
    this.activeDefaults = TIP_DEFAULTS[config.tipId];
    this.lastSample = null;
    this.residualDistPx = 0;
    this.lastAngleRad = 0;
    this.stampedDabCount = 0;
    this.processedPointCount = 0;
    this.dirtyBounds = null;
  }

  private getOrCreateLiveTile(tx: number, ty: number): LiveTileEntry {
    const key = packTileCoord(tx, ty);
    if (key === this.lastLiveTileKey && this.lastLiveTile !== null) return this.lastLiveTile;
    let tile = this.liveTiles.get(key);
    if (!tile) {
      const data = this.pool.acquire();
      tile = { key, tx, ty, data, u32: getAlignedTileUint32View(data), minX: BAKER_TILE_SIZE, minY: BAKER_TILE_SIZE, maxX: 0, maxY: 0 };
      this.liveTiles.set(key, tile);
    }
    this.lastLiveTileKey = key; this.lastLiveTile = tile;
    return tile;
  }

  private stampDab(
    cx: number,
    cy: number,
    pressure: number,
    angleRad: number,
    touchedKeys: Set<number>,
  ): PixelBounds | null {
    const cfg = this.activeConfig;
    const defaults = this.activeDefaults;
    if (!cfg || !defaults) return null;

    const p = clamp01(pressure);
    const radiusScale =
      cfg.tipId === "gpen-nib-elastic"
        ? 0.28 + 0.72 * Math.pow(p, 0.85)
        : 0.45 + 0.55 * Math.pow(p, 0.75);
    const dabRadius = Math.max(1, cfg.radiusPx * radiusScale);
    const diameter = dabRadius * 2;
    const tipMask = this.atlasCache.getFast(cfg.tipId, p, cfg.seed);
    const mip = selectTipMipLevel(tipMask.mipmaps, diameter);
    const mipSize = mip.size, mipData = mip.data, mipMax = mipSize - 1, bounds = mip.bounds;

    let minX = Math.floor(cx - dabRadius - 1);
    let minY = Math.floor(cy - dabRadius - 1);
    let maxX = Math.ceil(cx + dabRadius + 1);
    let maxY = Math.ceil(cy + dabRadius + 1);
    if (cfg.clipBounds) {
      minX = Math.max(minX, Math.floor(cfg.clipBounds.minX));
      minY = Math.max(minY, Math.floor(cfg.clipBounds.minY));
      maxX = Math.min(maxX, Math.ceil(cfg.clipBounds.maxX));
      maxY = Math.min(maxY, Math.ceil(cfg.clipBounds.maxY));
    }
    if (minX >= maxX || minY >= maxY) return null;

    const isFixedRot = defaults.rotateMode === "fixed";
    const rot = isFixedRot ? 0 : defaults.rotateMode === "tangent" ? angleRad : angleRad + Math.PI * 0.5;
    const cosR = isFixedRot ? 1 : Math.cos(-rot), sinR = isFixedRot ? 0 : Math.sin(-rot);
    const invRadius = 1 / dabRadius;
    const flow = clamp01(cfg.flow ?? defaults.flow);
    const maxPossibleDabA = clamp01(flow * (1 + 1e-12));
    let saturatingPrevAByte =
      maxPossibleDabA <= 0 ? 0 : maxPossibleDabA >= 1 ? 255 : Math.min(255, Math.ceil(255 - 0.5 / maxPossibleDabA));
    while (
      saturatingPrevAByte > 0 &&
      clampByte((1 - PREV_ALPHA_COMPLEMENT[saturatingPrevAByte - 1]! * (1 - maxPossibleDabA)) * 255) <=
        saturatingPrevAByte - 1
    ) {
      saturatingPrevAByte -= 1;
    }
    if (saturatingPrevAByte === 0) {
      this.stampedDabCount += 1;
      const dabBounds: PixelBounds = { minX, minY, maxX, maxY };
      this.dirtyBounds = expandPixelBounds(this.dirtyBounds, dabBounds);
      return dabBounds;
    }
    const grainSkipThreshold = maxPossibleDabA > 0 ? 0.4999 / maxPossibleDabA : 1e9;
    const mipShift = 31 - Math.clz32(mipSize);
    const grainStrength = clamp01(cfg.paperGrainStrength ?? defaults.paperGrain);
    const useGrain = grainStrength > 0.005, grainPressureScale = 1.08 - 0.55 * p;
    const grainSeed = (cfg.seed ?? 20261123) ^ 0x51f23;
    const seedTerm = Math.imul(grainSeed, 1442695041), fineSeedTerm = Math.imul(grainSeed + 131, 1442695041);
    const sr = clampByte(cfg.color.r), sg = clampByte(cfg.color.g), sb = clampByte(cfg.color.b);
    const rgbWord = (sr | (sg << 8) | (sb << 16)) >>> 0, satAlphaWord = (saturatingPrevAByte << 24) >>> 0;
    const paperCache = this.paperTileCache;

    const dMinU = Math.max(-1, 2 * bounds.uMin - 1), dMaxU = Math.min(1, 2 * bounds.uMax - 1);
    const dMinV = Math.max(-1, 2 * bounds.vMin - 1), dMaxV = Math.min(1, 2 * bounds.vMax - 1);
    if (dMinU <= dMaxU && dMinV <= dMaxV) {
      const midU = (dMinU + dMaxU) * 0.5, halfU = (dMaxU - dMinU) * 0.5;
      const midV = (dMinV + dMaxV) * 0.5, halfV = (dMaxV - dMinV) * 0.5;
      const absCos = Math.abs(cosR), absSin = Math.abs(sinR);
      const dxC = midU * cosR + midV * sinR, dxH = halfU * absCos + halfV * absSin;
      const dyC = -midU * sinR + midV * cosR, dyH = halfU * absSin + halfV * absCos;
      const effMinX = Math.max(minX, Math.floor(cx + (dxC - dxH) * dabRadius - 1));
      const effMaxX = Math.min(maxX, Math.ceil(cx + (dxC + dxH) * dabRadius + 1));
      const effMinY = Math.max(minY, Math.floor(cy + (dyC - dyH) * dabRadius - 1));
      const effMaxY = Math.min(maxY, Math.ceil(cy + (dyC + dyH) * dabRadius + 1));
      if (effMinX < effMaxX && effMinY < effMaxY) {
        const minTx = Math.floor(effMinX / BAKER_TILE_SIZE), minTy = Math.floor(effMinY / BAKER_TILE_SIZE);
        const maxTx = Math.floor((effMaxX - 1) / BAKER_TILE_SIZE), maxTy = Math.floor((effMaxY - 1) / BAKER_TILE_SIZE);
        const fixedPxLo = Math.ceil(cx + dMinU * dabRadius - 0.5 - 1e-7);
        const fixedPxHi = Math.floor(cx + dMaxU * dabRadius - 0.5 + 1e-7) + 1;

        for (let ty = minTy; ty <= maxTy; ty += 1) {
          const originY = ty * BAKER_TILE_SIZE;
          const pyStart = Math.max(effMinY, originY), pyEnd = Math.min(effMaxY, originY + BAKER_TILE_SIZE);
          for (let tx = minTx; tx <= maxTx; tx += 1) {
            const originX = tx * BAKER_TILE_SIZE;
            const pxStart = Math.max(effMinX, originX), pxEnd = Math.min(effMaxX, originX + BAKER_TILE_SIZE);
            const tile = this.getOrCreateLiveTile(tx, ty), tileData = tile.data;
            const tileU32 = IS_LITTLE_ENDIAN_U32 ? tile.u32 : null;
            let wrote = false, wMinX: number = BAKER_TILE_SIZE, wMinY: number = BAKER_TILE_SIZE, wMaxX = 0, wMaxY = 0;
            let curBx = 0x7fffffff, curBy = 0x7fffffff, curBlock: PaperToothTileSlot | null = null;
            let bGen = 0, bStamp: Uint16Array | null = null, bOmt: Float64Array | null = null;

            if (isFixedRot) {
              const rowPxStart = Math.max(pxStart, fixedPxLo), rowPxEnd = Math.min(pxEnd, fixedPxHi);
              if (rowPxStart < rowPxEnd) {
                for (let py = pyStart; py < pyEnd; py += 1) {
                  const dy = (py + 0.5 - cy) * invRadius, v = dy * 0.5 + 0.5;
                  if (v < bounds.vMin || v > bounds.vMax) continue;
                  const fy = v * mipMax, iy0 = fy | 0, tyFrac = fy - iy0;
                  const r0 = iy0 << mipShift, r1 = iy0 < mipMax ? r0 + mipSize : r0;
                  const py011 = py * 0.11, py024 = py * 0.24;
                  const fineRowTerm = useGrain ? (Math.imul(py | 0, 668265263) + fineSeedTerm) | 0 : 0;
                  const by = py >> PAPER_TOOTH_BLOCK_SHIFT;
                  const inBlockRow = (py & PAPER_TOOTH_BLOCK_MASK) << PAPER_TOOTH_BLOCK_SHIFT;
                  let rowFirstPx = -1, rowLastPx = -1;
                  let tIdx = (py - originY) * BAKER_TILE_SIZE + (rowPxStart - originX);
                  for (let px = rowPxStart; px < rowPxEnd; px += 1, tIdx += 1) {
                    const prevAByte = tileU32 !== null ? (tileU32[tIdx]! >>> 24) : tileData[(tIdx << 2) + 3]!;
                    if (prevAByte >= saturatingPrevAByte) {
                      if (tileU32 !== null) {
                        while (px + 3 < rowPxEnd && tileU32[tIdx + 1]! >= satAlphaWord && tileU32[tIdx + 2]! >= satAlphaWord && tileU32[tIdx + 3]! >= satAlphaWord) { px += 3; tIdx += 3; }
                      }
                      continue;
                    }
                    const dx = (px + 0.5 - cx) * invRadius, u = dx * 0.5 + 0.5;
                    if (u < 0 || u > 1) continue;
                    const fx = u * mipMax, ix0 = fx | 0, ix1 = ix0 < mipMax ? ix0 + 1 : ix0, txFrac = fx - ix0;
                    const m00 = mipData[r0 + ix0]!, m10 = mipData[r1 + ix0]!;
                    const top = m00 + (mipData[r0 + ix1]! - m00) * txFrac;
                    const bot = m10 + (mipData[r1 + ix1]! - m10) * txFrac;
                    let maskVal = top + (bot - top) * tyFrac;
                    if (maskVal <= 0.004) continue;
                    if (useGrain) {
                      if (prevAByte > 0 && (255 - prevAByte) * maskVal < grainSkipThreshold) continue;
                      const bx = px >> PAPER_TOOTH_BLOCK_SHIFT;
                      if (bx !== curBx || by !== curBy) {
                        curBx = bx; curBy = by;
                        curBlock = paperCache.acquireSlot(bx, by, grainSeed, seedTerm, fineSeedTerm);
                        bGen = curBlock.gen; bStamp = curBlock.genStamp; bOmt = curBlock.oneMinusTooth;
                      }
                      const bIdx = inBlockRow | (px & PAPER_TOOTH_BLOCK_MASK);
                      const omt = bStamp![bIdx] === bGen ? bOmt![bIdx]! : paperCache.sampleOneMinusTooth(curBlock!, bIdx, px, py011, py024, fineRowTerm);
                      maskVal *= clamp01(1 - grainStrength * omt * grainPressureScale);
                      if (maskVal <= 0.004) continue;
                    }
                    const dabA = clamp01(maskVal * flow);
                    const nextAByte = clampByte((1 - PREV_ALPHA_COMPLEMENT[prevAByte]! * (1 - dabA)) * 255);
                    if (nextAByte > prevAByte) {
                      if (tileU32 !== null) tileU32[tIdx] = (rgbWord | (nextAByte << 24)) >>> 0;
                      else { const off = tIdx << 2; tileData[off] = sr; tileData[off + 1] = sg; tileData[off + 2] = sb; tileData[off + 3] = nextAByte; }
                      if (rowFirstPx < 0) rowFirstPx = px;
                      rowLastPx = px;
                    }
                  }
                  if (rowFirstPx >= 0) {
                    const lx0 = rowFirstPx - originX, lx1 = rowLastPx - originX + 1, ly = py - originY;
                    if (lx0 < wMinX) wMinX = lx0;
                    if (lx1 > wMaxX) wMaxX = lx1;
                    if (ly < wMinY) wMinY = ly;
                    wMaxY = ly + 1; wrote = true;
                  }
                }
              }
            } else {
              for (let py = pyStart; py < pyEnd; py += 1) {
                const dy = (py + 0.5 - cy) * invRadius, dySinR = dy * sinR, dyCosR = dy * cosR;
                let dxLo = -1, dxHi = 1;
                const a1 = dMinU + dySinR, b1 = dMaxU + dySinR;
                if (cosR > 1e-9) { const l = a1 / cosR, h = b1 / cosR; if (l > dxLo) dxLo = l; if (h < dxHi) dxHi = h; }
                else if (cosR < -1e-9) { const l = b1 / cosR, h = a1 / cosR; if (l > dxLo) dxLo = l; if (h < dxHi) dxHi = h; }
                else if (a1 > 0 || b1 < 0) continue;
                const a2 = dMinV - dyCosR, b2 = dMaxV - dyCosR;
                if (sinR > 1e-9) { const l = a2 / sinR, h = b2 / sinR; if (l > dxLo) dxLo = l; if (h < dxHi) dxHi = h; }
                else if (sinR < -1e-9) { const l = b2 / sinR, h = a2 / sinR; if (l > dxLo) dxLo = l; if (h < dxHi) dxHi = h; }
                else if (a2 > 0 || b2 < 0) continue;
                if (dxLo > dxHi + 1e-7) continue;
                const rowPxStart = Math.max(pxStart, Math.ceil(cx + dxLo * dabRadius - 0.5 - 1e-7));
                const rowPxEnd = Math.min(pxEnd, Math.floor(cx + dxHi * dabRadius - 0.5 + 1e-7) + 1);
                if (rowPxStart >= rowPxEnd) continue;

                const py011 = py * 0.11, py024 = py * 0.24;
                const fineRowTerm = useGrain ? (Math.imul(py | 0, 668265263) + fineSeedTerm) | 0 : 0;
                const by = py >> PAPER_TOOTH_BLOCK_SHIFT;
                const inBlockRow = (py & PAPER_TOOTH_BLOCK_MASK) << PAPER_TOOTH_BLOCK_SHIFT;
                let rowFirstPx = -1, rowLastPx = -1;
                let tIdx = (py - originY) * BAKER_TILE_SIZE + (rowPxStart - originX);
                for (let px = rowPxStart; px < rowPxEnd; px += 1, tIdx += 1) {
                  const prevAByte = tileU32 !== null ? (tileU32[tIdx]! >>> 24) : tileData[(tIdx << 2) + 3]!;
                  if (prevAByte >= saturatingPrevAByte) {
                    if (tileU32 !== null) {
                      while (px + 3 < rowPxEnd && tileU32[tIdx + 1]! >= satAlphaWord && tileU32[tIdx + 2]! >= satAlphaWord && tileU32[tIdx + 3]! >= satAlphaWord) { px += 3; tIdx += 3; }
                    }
                    continue;
                  }
                  const dx = (px + 0.5 - cx) * invRadius;
                  const u = (dx * cosR - dySinR) * 0.5 + 0.5;
                  if (u < 0 || u > 1) continue;
                  const v = (dx * sinR + dyCosR) * 0.5 + 0.5;
                  if (v < 0 || v > 1) continue;
                  const fx = u * mipMax, fy = v * mipMax, ix0 = fx | 0, iy0 = fy | 0;
                  const ix1 = ix0 < mipMax ? ix0 + 1 : ix0, txFrac = fx - ix0, tyFrac = fy - iy0;
                  const r0 = iy0 << mipShift, r1 = iy0 < mipMax ? r0 + mipSize : r0;
                  const m00 = mipData[r0 + ix0]!, m10 = mipData[r1 + ix0]!;
                  const top = m00 + (mipData[r0 + ix1]! - m00) * txFrac;
                  const bot = m10 + (mipData[r1 + ix1]! - m10) * txFrac;
                  let maskVal = top + (bot - top) * tyFrac;
                  if (maskVal <= 0.004) continue;
                  if (useGrain) {
                    if (prevAByte > 0 && (255 - prevAByte) * maskVal < grainSkipThreshold) continue;
                    const bx = px >> PAPER_TOOTH_BLOCK_SHIFT;
                    if (bx !== curBx || by !== curBy) {
                      curBx = bx; curBy = by;
                      curBlock = paperCache.acquireSlot(bx, by, grainSeed, seedTerm, fineSeedTerm);
                      bGen = curBlock.gen; bStamp = curBlock.genStamp; bOmt = curBlock.oneMinusTooth;
                    }
                    const bIdx = inBlockRow | (px & PAPER_TOOTH_BLOCK_MASK);
                    const omt = bStamp![bIdx] === bGen ? bOmt![bIdx]! : paperCache.sampleOneMinusTooth(curBlock!, bIdx, px, py011, py024, fineRowTerm);
                    maskVal *= clamp01(1 - grainStrength * omt * grainPressureScale);
                    if (maskVal <= 0.004) continue;
                  }
                  const dabA = clamp01(maskVal * flow);
                  const nextAByte = clampByte((1 - PREV_ALPHA_COMPLEMENT[prevAByte]! * (1 - dabA)) * 255);
                  if (nextAByte > prevAByte) {
                    if (tileU32 !== null) tileU32[tIdx] = (rgbWord | (nextAByte << 24)) >>> 0;
                    else { const off = tIdx << 2; tileData[off] = sr; tileData[off + 1] = sg; tileData[off + 2] = sb; tileData[off + 3] = nextAByte; }
                    if (rowFirstPx < 0) rowFirstPx = px;
                    rowLastPx = px;
                  }
                }
                if (rowFirstPx >= 0) {
                  const lx0 = rowFirstPx - originX, lx1 = rowLastPx - originX + 1, ly = py - originY;
                  if (lx0 < wMinX) wMinX = lx0;
                  if (lx1 > wMaxX) wMaxX = lx1;
                  if (ly < wMinY) wMinY = ly;
                  wMaxY = ly + 1; wrote = true;
                }
              }
            }

            if (wrote) {
              if (wMinX < tile.minX) tile.minX = wMinX;
              if (wMinY < tile.minY) tile.minY = wMinY;
              if (wMaxX > tile.maxX) tile.maxX = wMaxX;
              if (wMaxY > tile.maxY) tile.maxY = wMaxY;
              touchedKeys.add(tile.key);
            }
          }
        }
      }
    }

    this.stampedDabCount += 1;
    const dabBounds: PixelBounds = { minX, minY, maxX, maxY };
    this.dirtyBounds = expandPixelBounds(this.dirtyBounds, dabBounds);
    return dabBounds;
  }

  /**
   * 직전 커밋 지점(lastSample) 이후의 신규 델타 포인트만 O(Δ) 증분 스탬핑한다.
   */
  appendPoints(deltaPoints: readonly StrokePointerSample[]): DeltaAppendResult {
    const t0 = performance.now();
    const cfg = this.activeConfig;
    const defaults = this.activeDefaults;
    if (!cfg || !defaults || deltaPoints.length === 0) {
      return { deltaPointCount: deltaPoints.length, stampedDabs: 0, deltaBounds: null, touchedTileCount: 0, elapsedMs: performance.now() - t0 };
    }

    const spacingRatio = Math.max(0.05, cfg.spacingRatio ?? defaults.spacingRatio);
    const stepPx = Math.max(1.25, cfg.radiusPx * 2 * spacingRatio);
    const touchedKeys = this.touchedTileKeys;
    touchedKeys.clear();
    let stampedDabs = 0;
    let deltaBounds: PixelBounds | null = null;

    for (let i = 0; i < deltaPoints.length; i += 1) {
      const sample = deltaPoints[i];
      if (!sample) continue;
      const pressure = clamp01(sample.pressure ?? 0.78);

      if (!this.lastSample) {
        const b = this.stampDab(sample.x, sample.y, pressure, this.lastAngleRad, touchedKeys);
        if (b) deltaBounds = expandPixelBounds(deltaBounds, b);
        stampedDabs += 1;
        this.lastSample = sample;
        this.residualDistPx = 0;
        this.processedPointCount += 1;
        continue;
      }

      const prev = this.lastSample;
      const prevPressure = clamp01(prev.pressure ?? 0.78);
      const dx = sample.x - prev.x;
      const dy = sample.y - prev.y;
      const segLen = Math.hypot(dx, dy);
      if (segLen > 1e-4) this.lastAngleRad = Math.atan2(dy, dx);

      let dist = stepPx - this.residualDistPx;
      while (dist <= segLen && segLen > 1e-4) {
        const frac = dist / segLen;
        const px = prev.x + dx * frac;
        const py = prev.y + dy * frac;
        const pr = prevPressure + (pressure - prevPressure) * frac;
        const b = this.stampDab(px, py, pr, this.lastAngleRad, touchedKeys);
        if (b) deltaBounds = expandPixelBounds(deltaBounds, b);
        stampedDabs += 1;
        dist += stepPx;
      }
      this.residualDistPx = segLen - (dist - stepPx);
      this.lastSample = sample;
      this.processedPointCount += 1;
    }

    const touchedTileCount = touchedKeys.size;
    touchedKeys.clear();
    return {
      deltaPointCount: deltaPoints.length,
      stampedDabs,
      deltaBounds,
      touchedTileCount,
      elapsedMs: performance.now() - t0,
    };
  }

  private resolveCompositeOptions(): TileCompositeOptions {
    const cfg = this.activeConfig;
    const defaults = this.activeDefaults;
    return {
      mode: studioLiveCompositeMode(
        cfg?.layerBlendMode,
        cfg?.compositeMode,
        defaults?.defaultCompositeMode ?? "source-over",
      ),
      opacity: clamp01(cfg?.opacity ?? 1),
      wetMixStrength: clamp01(cfg?.wetMixStrength ?? defaults?.wetMixStrength ?? 0.85),
    };
  }

  /**
   * 현재 베이커 커밋 타일 위에 라이브 버퍼를 커밋과 100% 동일한 커널로 합성한 프리뷰를 반환한다.
   */
  composePreviewRegion(
    baker: LayerStrokeBitmapBaker,
    layerId: string,
    x: number,
    y: number,
    width: number,
    height: number,
    out?: Uint8ClampedArray,
  ): Uint8ClampedArray {
    const w = Math.max(0, Math.floor(width));
    const h = Math.max(0, Math.floor(height));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const preview = baker.readRegion(layerId, x0, y0, w, h, out);
    if (w === 0 || h === 0 || !this.activeConfig) return preview;

    const compOpts = this.resolveCompositeOptions();
    const kmMode = (compOpts.mode ?? "source-over") === "kubelka-munk";
    const useWasmKmBatch = kmMode && isWasmKm16PigmentMixAvailable();
    const opacity = Math.max(0, Math.min(1, compOpts.opacity ?? 1));
    const wetStrength = Math.max(0, Math.min(1, compOpts.wetMixStrength ?? 0.85));
    let kmCount = 0;
    let kmCap = (this.kmPreviewInputs.length / 7) | 0;
    let kmInputs = this.kmPreviewInputs, kmMeta = this.kmPreviewMeta;

    for (const tile of this.liveTiles.values()) {
      if (tile.maxX <= tile.minX || tile.maxY <= tile.minY) continue;
      const originX = tile.tx * BAKER_TILE_SIZE, originY = tile.ty * BAKER_TILE_SIZE;
      const minPx = Math.max(x0, originX + tile.minX), minPy = Math.max(y0, originY + tile.minY);
      const maxPx = Math.min(x0 + w, originX + tile.maxX), maxPy = Math.min(y0 + h, originY + tile.maxY);
      if (minPx >= maxPx || minPy >= maxPy) continue;

      const tileData = tile.data, tileU32 = maxPx - minPx >= 8 ? tile.u32 : null;
      for (let py = minPy; py < maxPy; py += 1) {
        const ly = py - originY, dstRow = (py - y0) * w;
        let pxIdx = ly * BAKER_TILE_SIZE + (minPx - originX), srcOff = pxIdx * 4, dstOff = (dstRow + (minPx - x0)) * 4;
        for (let px = minPx; px < maxPx; ) {
          if (tileU32 !== null) {
            while (px + 4 <= maxPx && (tileU32[pxIdx]! | tileU32[pxIdx + 1]! | tileU32[pxIdx + 2]! | tileU32[pxIdx + 3]!) === 0) {
              px += 4; pxIdx += 4; srcOff += 16; dstOff += 16;
            }
            if (px >= maxPx) break;
          }
          const rawSa = tileData[srcOff + 3]!;
          if (rawSa > 0) {
            if (!kmMode) {
              compositeRgbaPixelInto(preview, dstOff, tileData[srcOff]!, tileData[srcOff + 1]!, tileData[srcOff + 2]!, rawSa, compOpts);
            } else {
              const sa = (rawSa * opacity) / 255;
              const daByte = preview[dstOff + 3]!;
              if (sa > 0 && daByte === 0) {
                preview[dstOff] = tileData[srcOff]!;
                preview[dstOff + 1] = tileData[srcOff + 1]!;
                preview[dstOff + 2] = tileData[srcOff + 2]!;
                preview[dstOff + 3] = clampByte(sa * 255);
              } else if (sa > 0) {
                const da = BYTE_TO_UNIT_LUT[daByte & 255]!, outA = sa + da * (1 - sa);
                if (outA > 1e-6) {
                  const sr = tileData[srcOff]!, sg = tileData[srcOff + 1]!, sb = tileData[srcOff + 2]!;
                  if (!useWasmKmBatch) {
                    mixPigmentsKubelkaMunkCompositePixelInto(preview, dstOff, sr, sg, sb, sa, da, outA, wetStrength);
                  } else {
                    if (kmCount >= kmCap) {
                      this.ensureKmPreviewCapacity(kmCount + 1, kmCount);
                      kmInputs = this.kmPreviewInputs; kmMeta = this.kmPreviewMeta; kmCap = (kmInputs.length / 7) | 0;
                    }
                    const inOff = kmCount * 7;
                    kmInputs[inOff] = preview[dstOff]!; kmInputs[inOff + 1] = preview[dstOff + 1]!; kmInputs[inOff + 2] = preview[dstOff + 2]!;
                    kmInputs[inOff + 3] = sr; kmInputs[inOff + 4] = sg; kmInputs[inOff + 5] = sb; kmInputs[inOff + 6] = sa / outA;
                    const meta = kmCount * 8;
                    kmMeta[meta] = dstOff; kmMeta[meta + 1] = sr; kmMeta[meta + 2] = sg; kmMeta[meta + 3] = sb;
                    kmMeta[meta + 4] = sa; kmMeta[meta + 5] = da; kmMeta[meta + 6] = outA; kmMeta[meta + 7] = wetStrength;
                    kmCount += 1;
                  }
                }
              }
            }
          }
          px += 1;
          pxIdx += 1;
          srcOff += 4;
          dstOff += 4;
        }
      }
    }
    if (kmCount > 0) {
      const kmOutputs = this.kmPreviewOutputs;
      mixPigmentsKubelkaMunkFastBatch(kmInputs.subarray(0, kmCount * 7), kmOutputs.subarray(0, kmCount * 3));
      for (let i = 0; i < kmCount; i += 1) {
        const meta = i * 8;
        const dstOff = kmMeta[meta]!;
        const sr = kmMeta[meta + 1]!;
        const sg = kmMeta[meta + 2]!;
        const sb = kmMeta[meta + 3]!;
        const sa = kmMeta[meta + 4]!;
        const da = kmMeta[meta + 5]!;
        const outA = kmMeta[meta + 6]!;
        const wet = kmMeta[meta + 7]!;
        const invOutA = 1 / outA;
        const wDst = da * (1 - sa);
        const pdR = (sr * sa + preview[dstOff]! * wDst) * invOutA;
        const pdG = (sg * sa + preview[dstOff + 1]! * wDst) * invOutA;
        const pdB = (sb * sa + preview[dstOff + 2]! * wDst) * invOutA;
        const mixed = i * 3;
        preview[dstOff] = clampByte(pdR + (kmOutputs[mixed]! - pdR) * wet);
        preview[dstOff + 1] = clampByte(pdG + (kmOutputs[mixed + 1]! - pdG) * wet);
        preview[dstOff + 2] = clampByte(pdB + (kmOutputs[mixed + 2]! - pdB) * wet);
        preview[dstOff + 3] = clampByte(outA * 255);
      }
    }
    return preview;
  }

  /**
   * pointerup 시 라이브 타일을 재래스터화 0회로 베이커 타일에 직접 합성하고 버퍼를 풀에 반납한다.
   */
  commitToBaker(
    baker: LayerStrokeBitmapBaker,
    layerId: string,
    recordMetadata = true,
  ): CommitToBakerResult {
    const cfg = this.activeConfig;
    if (!cfg) {
      return { strokeId: "", committedTileCount: 0, dirtyBounds: null, commitElapsedMs: 0, totalStampedDabs: 0, reRasterizedDabs: 0 };
    }
    const patches: LiveTilePatch[] = [];
    for (const tile of this.liveTiles.values()) {
      if (tile.maxX <= tile.minX || tile.maxY <= tile.minY) continue;
      patches.push({
        tx: tile.tx,
        ty: tile.ty,
        data: tile.data,
        dirtyRect: { minX: tile.minX, minY: tile.minY, maxX: tile.maxX, maxY: tile.maxY },
      });
    }
    const bounds = this.dirtyBounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    const metrics = baker.bakeStrokePatch(
      layerId,
      cfg.strokeId,
      patches,
      bounds,
      this.resolveCompositeOptions(),
      recordMetadata,
    );
    const totalStampedDabs = this.stampedDabCount;
    const finalBounds = this.dirtyBounds;
    this.recycleLiveTiles();
    this.trimKmPreviewScratch();
    this.activeConfig = null;
    this.activeDefaults = null;
    this.lastSample = null;
    this.dirtyBounds = null;
    this.stampedDabCount = 0;
    this.processedPointCount = 0;
    return {
      strokeId: cfg.strokeId,
      committedTileCount: metrics.touchedTileCount,
      dirtyBounds: finalBounds,
      commitElapsedMs: metrics.commitElapsedMs,
      totalStampedDabs,
      reRasterizedDabs: 0,
    };
  }

  cancelStroke(): void {
    this.recycleLiveTiles();
    this.trimKmPreviewScratch();
    this.activeConfig = null;
    this.activeDefaults = null;
    this.lastSample = null;
    this.dirtyBounds = null;
    this.stampedDabCount = 0;
    this.processedPointCount = 0;
  }

  getActiveBounds(): PixelBounds | null { return this.dirtyBounds; }
  getProcessedPointCount(): number { return this.processedPointCount; }
  getStampedDabCount(): number { return this.stampedDabCount; }

  getBufferStats(): LiveBufferStats {
    return {
      activeLiveTileCount: this.liveTiles.size,
      activeBytes: this.liveTiles.size * BAKER_TILE_SIZE * BAKER_TILE_SIZE * 4,
      poolBytes: this.pool.getByteLength(),
      poolHits: this.pool.getHits(),
      poolMisses: this.pool.getMisses(),
    };
  }

  dispose(): void {
    this.cancelStroke();
    this.touchedTileKeys.clear();
    this.paperTileCache.clear();
    this.kmPreviewInputs = new Float64Array(0);
    this.kmPreviewOutputs = new Float64Array(0);
    this.kmPreviewMeta = new Float64Array(0);
    this.pool.clear();
  }
}

export function computeRgbaRegionDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): RgbaRegionDiff {
  const len = Math.min(a.length, b.length);
  const totalPixels = Math.floor(len / 4);
  if (totalPixels === 0) {
    return { maxAbsDiff: 0, meanAbsDiff: 0, rmse: 0, mismatchPixels: 0, totalPixels: 0 };
  }
  let maxAbsDiff = 0;
  let sumAbs = 0;
  let sumSq = 0;
  let mismatchPixels = 0;
  for (let p = 0; p < totalPixels; p += 1) {
    const off = p * 4;
    let pxMismatch = false;
    for (let c = 0; c < 4; c += 1) {
      const diff = Math.abs((a[off + c] ?? 0) - (b[off + c] ?? 0));
      if (diff > 0) pxMismatch = true;
      if (diff > maxAbsDiff) maxAbsDiff = diff;
      sumAbs += diff;
      sumSq += diff * diff;
    }
    if (pxMismatch) mismatchPixels += 1;
  }
  const channels = totalPixels * 4;
  return {
    maxAbsDiff,
    meanAbsDiff: sumAbs / channels,
    rmse: Math.sqrt(sumSq / channels),
    mismatchPixels,
    totalPixels,
  };
}
