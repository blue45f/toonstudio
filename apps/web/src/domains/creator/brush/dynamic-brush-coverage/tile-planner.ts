/**
 * World-aligned tile range binning, candidate physical scale selection, and compact streaming tile
 * planning for dynamic brush coverage rendering.
 */

import {
  STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS,
  STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE,
  finitePositive,
  type MutableTileBin,
  type StudioDynamicBrushCoverageDestinationContext,
  type StudioDynamicBrushCoverageMark,
  type TilePlan,
} from "./contracts";

const MARK_TILE_RANGE_SCRATCH = new Int32Array(4);
const TILE_COORD_BIAS = 1_048_576;
const TILE_COORD_STRIDE = 2_097_152;

function packCoverageTileKey(tileX: number, tileY: number): number | string {
  if (tileX >= -TILE_COORD_BIAS && tileX < TILE_COORD_BIAS && tileY >= -TILE_COORD_BIAS && tileY < TILE_COORD_BIAS) {
    return (tileY + TILE_COORD_BIAS) * TILE_COORD_STRIDE + (tileX + TILE_COORD_BIAS);
  }
  return `${tileX}:${tileY}`;
}

function markTileRangeInto(
  mark: StudioDynamicBrushCoverageMark,
  scale: number,
  antialiasPadding: number,
  out4: Int32Array,
): number {
  let minX: number;
  let minY: number;
  let maxX: number;
  let maxY: number;
  if (mark.ribbon) {
    minX = Number.POSITIVE_INFINITY;
    minY = Number.POSITIVE_INFINITY;
    maxX = Number.NEGATIVE_INFINITY;
    maxY = Number.NEGATIVE_INFINITY;
    for (const points of mark.ribbon.polygons) {
      for (let index = 0; index < points.length; index += 2) {
        const x = points[index]!;
        const y = points[index + 1]!;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  } else if (mark.angleRadians === 0) {
    const hw = Math.abs(mark.radiusX);
    const hh = Math.abs(mark.radiusY);
    minX = mark.x - hw;
    minY = mark.y - hh;
    maxX = mark.x + hw;
    maxY = mark.y + hh;
  } else {
    const cosine = Math.cos(mark.angleRadians);
    const sine = Math.sin(mark.angleRadians);
    const halfWidth = mark.texture
      ? Math.abs(mark.radiusX * cosine) + Math.abs(mark.radiusY * sine)
      : Math.hypot(mark.radiusX * cosine, mark.radiusY * sine);
    const halfHeight = mark.texture
      ? Math.abs(mark.radiusX * sine) + Math.abs(mark.radiusY * cosine)
      : Math.hypot(mark.radiusX * sine, mark.radiusY * cosine);
    minX = mark.x - halfWidth;
    minY = mark.y - halfHeight;
    maxX = mark.x + halfWidth;
    maxY = mark.y + halfHeight;
  }
  const tilePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE;
  const minTileX = Math.floor((minX - antialiasPadding) * scale / tilePixels);
  const minTileY = Math.floor((minY - antialiasPadding) * scale / tilePixels);
  const maxTileX = Math.floor((maxX + antialiasPadding) * scale / tilePixels);
  const maxTileY = Math.floor((maxY + antialiasPadding) * scale / tilePixels);
  const columns = maxTileX - minTileX + 1;
  const rows = maxTileY - minTileY + 1;
  const area = columns * rows;
  if (!Number.isSafeInteger(columns) || !Number.isSafeInteger(rows) || columns <= 0 || rows <= 0 || !Number.isSafeInteger(area)) return -1;
  out4[0] = minTileX;
  out4[1] = minTileY;
  out4[2] = maxTileX;
  out4[3] = maxTileY;
  return area;
}

function destinationPhysicalScale(
  context: StudioDynamicBrushCoverageDestinationContext,
): number {
  try {
    const transform = context._context?.getTransform()
      ?? context.getTransform?.();
    if (!transform) return 1;
    const scaleX = Math.hypot(transform.a, transform.b);
    const scaleY = Math.hypot(transform.c, transform.d);
    const scale = Math.max(scaleX, scaleY);
    return finitePositive(scale) ? scale : 1;
  } catch {
    return 1;
  }
}

export function candidateScales(
  context: StudioDynamicBrushCoverageDestinationContext,
  _activeDraft: boolean,
): readonly number[] {
  const wanted = Math.min(4, Math.max(1, destinationPhysicalScale(context)));
  const out: number[] = Number.isFinite(wanted) ? [wanted] : [];
  if (2 < wanted - 1e-9) out.push(2);
  if (1 < wanted - 1e-9) out.push(1);
  return out;
}

export function planTilesAtScale(
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
  byteBudget: number,
  tileMarkReferenceBudget: number,
): TilePlan | "surface-budget" | "tile-mark-budget" {
  const surfacePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE + STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS * 2;
  const bytesPerTile = surfacePixels * surfacePixels * 4;
  const maximumTiles = Math.max(1, Math.floor(byteBudget / bytesPerTile));
  const antialiasPadding = 1 / scale;
  const bins = new Map<number | string, MutableTileBin>();
  let lastKey: number | string = -1;
  let lastBin: MutableTileBin | null = null;
  let tileMarkReferences = 0;

  for (let markIndex = 0; markIndex < marks.length; markIndex += 1) {
    const area = markTileRangeInto(marks[markIndex]!, scale, antialiasPadding, MARK_TILE_RANGE_SCRATCH);
    if (area < 0 || area > tileMarkReferenceBudget - tileMarkReferences) return "tile-mark-budget";
    const minTx = MARK_TILE_RANGE_SCRATCH[0]!;
    const minTy = MARK_TILE_RANGE_SCRATCH[1]!;
    const maxTx = MARK_TILE_RANGE_SCRATCH[2]!;
    const maxTy = MARK_TILE_RANGE_SCRATCH[3]!;
    for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
      for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
        const key = packCoverageTileKey(tileX, tileY);
        let bin: MutableTileBin | undefined;
        if (lastBin !== null && key === lastKey) {
          bin = lastBin;
        } else {
          bin = bins.get(key);
          if (!bin) {
            if (bins.size >= maximumTiles) return "surface-budget";
            bin = { tileX, tileY, markIndexes: [] };
            bins.set(key, bin);
          }
          lastKey = key;
          lastBin = bin;
        }
        bin.markIndexes.push(markIndex);
        tileMarkReferences += 1;
      }
    }
  }

  const binList = bins.size <= 1
    ? [...bins.values()]
    : [...bins.values()].sort((left, right) => left.tileY - right.tileY || left.tileX - right.tileX);
  return { bins: binList, scale, allocatedBytes: bins.size * bytesPerTile, tileMarkReferences };
}

export function planCommittedStreamingTilesAtScale(
  marks: readonly StudioDynamicBrushCoverageMark[],
  scale: number,
): TilePlan | null {
  interface CountedBin {
    readonly tileX: number;
    readonly tileY: number;
    count: number;
    cursor: number;
    markIndexes: Uint32Array;
  }
  try {
    const counted = new Map<number | string, CountedBin>();
    const emptyMarkIndexes = new Uint32Array(0);
    const antialiasPadding = 1 / scale;
    const markCount = marks.length;
    const cachedRanges = new Int32Array(markCount * 4);
    let lastKey: number | string = -1;
    let lastBin: CountedBin | null = null;
    let tileMarkReferences = 0;

    for (let markIndex = 0; markIndex < markCount; markIndex += 1) {
      const area = markTileRangeInto(marks[markIndex]!, scale, antialiasPadding, MARK_TILE_RANGE_SCRATCH);
      if (area < 0) return null;
      const minTx = MARK_TILE_RANGE_SCRATCH[0]!;
      const minTy = MARK_TILE_RANGE_SCRATCH[1]!;
      const maxTx = MARK_TILE_RANGE_SCRATCH[2]!;
      const maxTy = MARK_TILE_RANGE_SCRATCH[3]!;
      const rOff = markIndex * 4;
      cachedRanges[rOff] = minTx;
      cachedRanges[rOff + 1] = minTy;
      cachedRanges[rOff + 2] = maxTx;
      cachedRanges[rOff + 3] = maxTy;
      for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
        for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
          const key = packCoverageTileKey(tileX, tileY);
          let bin: CountedBin | undefined;
          if (lastBin !== null && key === lastKey) {
            bin = lastBin;
            bin.count += 1;
          } else {
            bin = counted.get(key);
            if (bin) bin.count += 1;
            else {
              bin = { tileX, tileY, count: 1, cursor: 0, markIndexes: emptyMarkIndexes };
              counted.set(key, bin);
            }
            lastKey = key;
            lastBin = bin;
          }
          tileMarkReferences += 1;
        }
      }
      if (!Number.isSafeInteger(tileMarkReferences)) return null;
    }

    if (counted.size === 1 && lastBin !== null && lastBin.count === markCount) {
      const idx = new Uint32Array(markCount);
      for (let i = 0; i < markCount; i += 1) idx[i] = i;
      lastBin.markIndexes = idx;
    } else {
      for (const bin of counted.values()) bin.markIndexes = new Uint32Array(bin.count);
      for (let markIndex = 0; markIndex < markCount; markIndex += 1) {
        const rOff = markIndex * 4;
        const minTx = cachedRanges[rOff]!;
        const minTy = cachedRanges[rOff + 1]!;
        const maxTx = cachedRanges[rOff + 2]!;
        const maxTy = cachedRanges[rOff + 3]!;
        for (let tileY = minTy; tileY <= maxTy; tileY += 1) {
          for (let tileX = minTx; tileX <= maxTx; tileX += 1) {
            const key = packCoverageTileKey(tileX, tileY);
            const bin = lastBin !== null && key === lastKey ? lastBin : (lastKey = key, lastBin = counted.get(key)!);
            bin.markIndexes[bin.cursor] = markIndex;
            bin.cursor += 1;
          }
        }
      }
    }

    const surfacePixels = STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE + STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS * 2;
    const allocatedBytes = counted.size * (surfacePixels * surfacePixels * 4);
    if (!Number.isSafeInteger(allocatedBytes)) return null;
    const bins = counted.size <= 1
      ? [...counted.values()]
      : [...counted.values()].sort((left, right) => left.tileY - right.tileY || left.tileX - right.tileX);
    counted.clear();
    return { bins, scale, allocatedBytes, tileMarkReferences };
  } catch {
    // A compact index allocation failure is an actual host allocation failure, not a policy cap.
    return null;
  }
}
