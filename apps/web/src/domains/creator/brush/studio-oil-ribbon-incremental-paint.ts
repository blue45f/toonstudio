/**
 * Quality-preserving incremental oil paint for live drafts backed by a 256×256 sparse dirty-tile map.
 *
 * The shipped wet-into-wet path reads and copies a growing stroke bbox every Konva sceneFunc.
 * Fixed 256×256 sparse tiles ensure each move only touches the 1–4 tiles overlapping the new suffix
 * (`O(1)` per move as strokes grow from n=400 to n=3200), while lazy per-tile paper snapshots
 * preserve exact wet-into-wet spectral mixing pixels without ever rereading already-mixed areas.
 */

import { studioOilDeviceBounds, studioOilMapPoint as mapPoint, studioOilReadbackPlan } from "./studio-oil-readback-plan";
import type { StudioOilAffineTransform as AffineTransform, StudioOilDeviceRect as DeviceRect } from "./studio-oil-readback-plan";

import {
  paintStudioOilRibbonCarrier,
  paintStudioOilRibbonCarrierOverlay,
  studioOilRibbonPaintIsHitPass,
  type StudioOilRibbonPaintContext,
  type StudioOilRibbonPaintInput,
  type StudioOilRibbonPaintReceipt,
} from "./studio-oil-ribbon-carrier";
import type { StudioOilRibbonNativeReadback } from "./studio-oil-ribbon-carrier-types";
import { applyStudioOilWetIntoWetStroke } from "./studio-oil-wet-into-wet";
import { isWetMixWasmSessionError } from "./studio-wet-mix-wasm-session";

export const STUDIO_OIL_RIBBON_TILE_SIZE = 256;
const MAX_CACHES = 4;
const POINT_EPSILON = 1e-4;
const TILE_KEY_STRIDE = 65536;

export interface StudioOilRibbonIncrementalPaintInput extends StudioOilRibbonPaintInput {
  readonly incrementalKey: string;
}

interface OilTile {
  readonly tx: number;
  readonly ty: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly loaded: Uint8Array;
  loadedCount: number;
  dirtyMinX: number;
  dirtyMinY: number;
  dirtyMaxX: number;
  dirtyMaxY: number;
}

interface OilIncrementalCache {
  readonly key: string;
  readonly native: StudioOilRibbonNativeReadback;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly stroke: string;
  radiusPx: number;
  readonly mixModel: StudioOilRibbonPaintInput["mixModel"];
  transform: AffineTransform;
  readonly tiles: Map<number, OilTile>;
  readonly points: { x: number; y: number }[];
  scratchData: Uint8ClampedArray;
  scratchImageW: number;
  scratchImageH: number;
  scratchImage: ImageData | { data: Uint8ClampedArray; width: number; height: number } | null;
  mappedPointsScratch: { x: number; y: number }[];
}

const caches = new Map<string, OilIncrementalCache>();

export function releaseStudioOilRibbonIncrementalCache(key?: string): void {
  if (key === undefined) {
    caches.clear();
    return;
  }
  caches.delete(key);
  const prefix = `${key}:`;
  for (const cacheKey of caches.keys()) {
    if (cacheKey.startsWith(prefix)) caches.delete(cacheKey);
  }
}

export function resetStudioOilRibbonIncrementalPaintForTests(): void {
  caches.clear();
}

export function studioOilRibbonIncrementalCacheSizeForTests(): number {
  return caches.size;
}

export function studioOilRibbonIncrementalTileCountForTests(key: string): number {
  return caches.get(key)?.tiles.size ?? 0;
}

function tileKey(tx: number, ty: number): number {
  return ty * TILE_KEY_STRIDE + tx;
}

function sameTransform(left: AffineTransform, right: AffineTransform): boolean {
  return left.a === right.a
    && left.b === right.b
    && left.c === right.c
    && left.d === right.d
    && left.e === right.e
    && left.f === right.f;
}

function isPointPrefix(
  previous: readonly { readonly x: number; readonly y: number }[],
  next: readonly { readonly x: number; readonly y: number }[],
): boolean {
  if (next.length < previous.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    if (
      Math.abs(previous[index]!.x - next[index]!.x) > POINT_EPSILON
      || Math.abs(previous[index]!.y - next[index]!.y) > POINT_EPSILON
    ) {
      return false;
    }
  }
  return true;
}

function copyRect(
  source: Uint8ClampedArray,
  sourceWidth: number,
  destination: Uint8ClampedArray,
  destinationWidth: number,
  width: number,
  height: number,
  sourceX: number,
  sourceY: number,
  destinationX: number,
  destinationY: number,
): void {
  if ((source.byteOffset & 3) === 0 && (destination.byteOffset & 3) === 0) {
    const src32 = new Uint32Array(source.buffer, source.byteOffset, source.byteLength >> 2);
    const dst32 = new Uint32Array(destination.buffer, destination.byteOffset, destination.byteLength >> 2);
    for (let row = 0; row < height; row += 1) {
      const srcOffset = (sourceY + row) * sourceWidth + sourceX;
      const dstOffset = (destinationY + row) * destinationWidth + destinationX;
      dst32.set(src32.subarray(srcOffset, srcOffset + width), dstOffset);
    }
    return;
  }
  const rowBytes = width * 4;
  for (let row = 0; row < height; row += 1) {
    const sourceOffset = ((sourceY + row) * sourceWidth + sourceX) * 4;
    const destinationOffset = ((destinationY + row) * destinationWidth + destinationX) * 4;
    destination.set(
      source.subarray(sourceOffset, sourceOffset + rowBytes),
      destinationOffset,
    );
  }
}

function getOrCreateTile(
  cache: OilIncrementalCache,
  tx: number,
  ty: number,
): OilTile {
  const key = tileKey(tx, ty);
  const existing = cache.tiles.get(key);
  if (existing) return existing;
  const x = tx * STUDIO_OIL_RIBBON_TILE_SIZE;
  const y = ty * STUDIO_OIL_RIBBON_TILE_SIZE;
  const width = Math.min(STUDIO_OIL_RIBBON_TILE_SIZE, cache.canvasWidth - x);
  const height = Math.min(STUDIO_OIL_RIBBON_TILE_SIZE, cache.canvasHeight - y);
  const pixelCount = width * height;
  const tile: OilTile = {
    tx,
    ty,
    x,
    y,
    width,
    height,
    data: new Uint8ClampedArray(pixelCount * 4),
    loaded: new Uint8Array(pixelCount),
    loadedCount: 0,
    dirtyMinX: width,
    dirtyMinY: height,
    dirtyMaxX: -1,
    dirtyMaxY: -1,
  };
  cache.tiles.set(key, tile);
  return tile;
}

/**
 * Ensures every pixel inside the device intersection `[ix, iy, iw, ih]` of `tile`
 * has been snapshotted once from `native.getImageData`, never overwriting already-mixed pixels.
 */
function ensureTileRectLoaded(
  native: NonNullable<StudioOilRibbonPaintContext["_context"]>,
  tile: OilTile,
  ix: number,
  iy: number,
  iw: number,
  ih: number,
): void {
  const lx0 = ix - tile.x;
  const ly0 = iy - tile.y;
  let minUx = iw;
  let minUy = ih;
  let maxUx = -1;
  let maxUy = -1;
  for (let row = 0; row < ih; row += 1) {
    const rowBase = (ly0 + row) * tile.width + lx0;
    for (let col = 0; col < iw; col += 1) {
      if (tile.loaded[rowBase + col] === 0) {
        if (col < minUx) minUx = col;
        if (col > maxUx) maxUx = col;
        if (row < minUy) minUy = row;
        if (row > maxUy) maxUy = row;
      }
    }
  }
  if (maxUx < minUx) return;
  const uw = maxUx - minUx + 1;
  const uh = maxUy - minUy + 1;
  const read = native.getImageData(ix + minUx, iy + minUy, uw, uh);
  const src = read.data;
  for (let row = 0; row < uh; row += 1) {
    const ly = ly0 + minUy + row;
    const tileRowBase = ly * tile.width + (lx0 + minUx);
    const srcRowBase = row * uw;
    for (let col = 0; col < uw; col += 1) {
      const idx = tileRowBase + col;
      if (tile.loaded[idx] === 0) {
        const lx = lx0 + minUx + col;
        const sOff = (srcRowBase + col) * 4;
        const dOff = idx * 4;
        tile.data[dOff] = src[sOff]!;
        tile.data[dOff + 1] = src[sOff + 1]!;
        tile.data[dOff + 2] = src[sOff + 2]!;
        tile.data[dOff + 3] = src[sOff + 3]!;
        tile.loaded[idx] = 1;
        tile.loadedCount += 1;
        if (lx < tile.dirtyMinX) tile.dirtyMinX = lx;
        if (lx > tile.dirtyMaxX) tile.dirtyMaxX = lx;
        if (ly < tile.dirtyMinY) tile.dirtyMinY = ly;
        if (ly > tile.dirtyMaxY) tile.dirtyMaxY = ly;
      }
    }
  }
}

function getScratchView(
  cache: OilIncrementalCache,
  width: number,
  height: number,
): { data: Uint8ClampedArray; image: ImageData | { data: Uint8ClampedArray; width: number; height: number } } {
  const needed = width * height * 4;
  if (cache.scratchData.length < needed) {
    // Grow geometrically so minor dirty-rect jitter never reallocates.
    const nextSize = Math.max(needed, cache.scratchData.length * 2, 64 * 64 * 4);
    cache.scratchData = new Uint8ClampedArray(nextSize);
    cache.scratchImage = null;
  }
  const view = cache.scratchData.length === needed
    ? cache.scratchData
    : cache.scratchData.subarray(0, needed);
  if (
    !cache.scratchImage
    || cache.scratchImageW !== width
    || cache.scratchImageH !== height
    || cache.scratchImage.data.buffer !== view.buffer
    || cache.scratchImage.data.byteOffset !== view.byteOffset
    || cache.scratchImage.data.byteLength !== view.byteLength
  ) {
    cache.scratchImageW = width;
    cache.scratchImageH = height;
    cache.scratchImage = typeof ImageData === "function"
      ? new ImageData(view as unknown as ImageDataArray, width, height)
      : { data: view, width, height };
  }
  return { data: view, image: cache.scratchImage };
}

function getMappedPointsScratch(
  cache: OilIncrementalCache,
  length: number,
): { x: number; y: number }[] {
  const arr = cache.mappedPointsScratch;
  while (arr.length < length) {
    arr.push({ x: 0, y: 0 });
  }
  if (arr.length !== length) {
    arr.length = length;
  }
  return arr;
}

function restoreLoadedTiles(
  native: NonNullable<StudioOilRibbonPaintContext["_context"]>,
  cache: OilIncrementalCache,
): void {
  for (const tile of cache.tiles.values()) {
    if (tile.loadedCount === 0 || tile.dirtyMaxX < tile.dirtyMinX || tile.dirtyMaxY < tile.dirtyMinY) {
      continue;
    }
    const lx0 = tile.dirtyMinX;
    const ly0 = tile.dirtyMinY;
    const dw = tile.dirtyMaxX - lx0 + 1;
    const dh = tile.dirtyMaxY - ly0 + 1;
    const destX = tile.x + lx0;
    const destY = tile.y + ly0;
    if (tile.loadedCount === dw * dh) {
      // Every pixel inside the tile's dirty sub-rect is loaded: restore directly without GPU readback.
      const { data, image } = getScratchView(cache, dw, dh);
      copyRect(tile.data, tile.width, data, dw, dw, dh, lx0, ly0, 0, 0);
      native.putImageData(image, destX, destY);
      continue;
    }
    const scene = native.getImageData(destX, destY, dw, dh);
    const data = scene.data;
    if ((data.byteOffset & 3) === 0 && (tile.data.byteOffset & 3) === 0) {
      const dst32 = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
      const src32 = new Uint32Array(tile.data.buffer, tile.data.byteOffset, tile.data.byteLength >> 2);
      const loaded = tile.loaded;
      for (let row = 0; row < dh; row += 1) {
        const tileRowBase = (ly0 + row) * tile.width + lx0;
        const destRowBase = row * dw;
        for (let col = 0; col < dw; col += 1) {
          const tileIdx = tileRowBase + col;
          if (loaded[tileIdx] === 1) dst32[destRowBase + col] = src32[tileIdx]!;
        }
      }
    } else {
      for (let row = 0; row < dh; row += 1) {
        const tileRowBase = (ly0 + row) * tile.width + lx0;
        const destRowBase = row * dw;
        for (let col = 0; col < dw; col += 1) {
          const tileIdx = tileRowBase + col;
          if (tile.loaded[tileIdx] !== 1) continue;
          const source = tileIdx * 4;
          const destination = (destRowBase + col) * 4;
          data[destination] = tile.data[source]!;
          data[destination + 1] = tile.data[source + 1]!;
          data[destination + 2] = tile.data[source + 2]!;
          data[destination + 3] = tile.data[source + 3]!;
        }
      }
    }
    const image = typeof ImageData === "function" && !(scene instanceof ImageData)
      ? new ImageData(data as unknown as ImageDataArray, dw, dh)
      : scene;
    native.putImageData(image, destX, destY);
  }
}

function remember(cache: OilIncrementalCache): void {
  caches.delete(cache.key);
  caches.set(cache.key, cache);
  while (caches.size > MAX_CACHES) {
    const oldest = caches.keys().next().value;
    if (oldest === undefined) break;
    caches.delete(oldest);
  }
}

function writeRectIntoTiles(
  cache: OilIncrementalCache,
  rect: DeviceRect,
  source: Uint8ClampedArray,
  markLoaded: boolean,
): void {
  const tx0 = Math.floor(rect.x / STUDIO_OIL_RIBBON_TILE_SIZE);
  const ty0 = Math.floor(rect.y / STUDIO_OIL_RIBBON_TILE_SIZE);
  const tx1 = Math.floor((rect.x + rect.width - 1) / STUDIO_OIL_RIBBON_TILE_SIZE);
  const ty1 = Math.floor((rect.y + rect.height - 1) / STUDIO_OIL_RIBBON_TILE_SIZE);
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const tile = getOrCreateTile(cache, tx, ty);
      const ix0 = Math.max(rect.x, tile.x);
      const iy0 = Math.max(rect.y, tile.y);
      const ix1 = Math.min(rect.x + rect.width, tile.x + tile.width);
      const iy1 = Math.min(rect.y + rect.height, tile.y + tile.height);
      const iw = ix1 - ix0;
      const ih = iy1 - iy0;
      if (iw <= 0 || ih <= 0) continue;
      copyRect(
        source,
        rect.width,
        tile.data,
        tile.width,
        iw,
        ih,
        ix0 - rect.x,
        iy0 - rect.y,
        ix0 - tile.x,
        iy0 - tile.y,
      );
      if (markLoaded) {
        const lx0 = ix0 - tile.x;
        const ly0 = iy0 - tile.y;
        const lx1 = lx0 + iw - 1;
        const ly1 = ly0 + ih - 1;
        if (lx0 < tile.dirtyMinX) tile.dirtyMinX = lx0;
        if (lx1 > tile.dirtyMaxX) tile.dirtyMaxX = lx1;
        if (ly0 < tile.dirtyMinY) tile.dirtyMinY = ly0;
        if (ly1 > tile.dirtyMaxY) tile.dirtyMaxY = ly1;
        for (let row = 0; row < ih; row += 1) {
          const start = (ly0 + row) * tile.width + lx0;
          for (let col = 0; col < iw; col += 1) {
            const idx = start + col;
            if (tile.loaded[idx] === 0) {
              tile.loaded[idx] = 1;
              tile.loadedCount += 1;
            }
          }
        }
      }
    }
  }
}

/**
 * Live Konva oil: mix only the unseen suffix against the 256×256 sparse dirty-tile backing buffer,
 * then paint the same bristle overlay the one-shot path uses.
 */
export function paintStudioOilRibbonCarrierIncremental(
  context: StudioOilRibbonPaintContext,
  input: StudioOilRibbonIncrementalPaintInput,
): StudioOilRibbonPaintReceipt {
  if (studioOilRibbonPaintIsHitPass(context, input.hitPass === true)) {
    return paintStudioOilRibbonCarrier(context, input);
  }
  const native = context._context;
  const canvas = native?.canvas;
  if (
    !native
    || !canvas
    || typeof native.getImageData !== "function"
    || typeof native.putImageData !== "function"
    || input.points.length === 0
    || canvas.width <= 0
    || canvas.height <= 0
  ) {
    return paintStudioOilRibbonCarrier(context, input);
  }

  const plan = studioOilReadbackPlan(native, input);
  if (!plan) return paintStudioOilRibbonCarrier(context, input);
  const { transform, rect, settings } = plan;
  const previous = caches.get(input.incrementalKey);

  try {
    if (
      previous
      && previous.native === native
      && previous.canvasWidth === canvas.width
      && previous.canvasHeight === canvas.height
      && previous.stroke === input.stroke
      && (previous.points.length < input.points.length || previous.radiusPx === settings.radiusPx)
      && previous.mixModel === input.mixModel
      && sameTransform(previous.transform, transform)
      && isPointPrefix(previous.points, input.points)
    ) {
      const suffixStart = previous.points.length;
      const suffixLen = input.points.length - suffixStart;
      // Konva may clear the scene between frames. Restore mixed pixels only.
      restoreLoadedTiles(native, previous);
      if (suffixLen > 0) {
        const dirtyRect = studioOilDeviceBounds(
          input.points,
          Math.ceil(settings.radiusPx + 2),
          transform,
          canvas.width,
          canvas.height,
          suffixStart,
        );
        if (dirtyRect) {
          const dx = dirtyRect.x;
          const dy = dirtyRect.y;
          const dw = dirtyRect.width;
          const dh = dirtyRect.height;
          const { data: dirtyData, image: dirtyImage } = getScratchView(previous, dw, dh);
          const tx0 = Math.floor(dx / STUDIO_OIL_RIBBON_TILE_SIZE);
          const ty0 = Math.floor(dy / STUDIO_OIL_RIBBON_TILE_SIZE);
          const tx1 = Math.floor((dx + dw - 1) / STUDIO_OIL_RIBBON_TILE_SIZE);
          const ty1 = Math.floor((dy + dh - 1) / STUDIO_OIL_RIBBON_TILE_SIZE);
          for (let ty = ty0; ty <= ty1; ty += 1) {
            for (let tx = tx0; tx <= tx1; tx += 1) {
              const tile = getOrCreateTile(previous, tx, ty);
              const ix0 = Math.max(dx, tile.x);
              const iy0 = Math.max(dy, tile.y);
              const ix1 = Math.min(dx + dw, tile.x + tile.width);
              const iy1 = Math.min(dy + dh, tile.y + tile.height);
              const iw = ix1 - ix0;
              const ih = iy1 - iy0;
              if (iw <= 0 || ih <= 0) continue;
              ensureTileRectLoaded(native, tile, ix0, iy0, iw, ih);
              copyRect(tile.data, tile.width, dirtyData, dw, iw, ih, ix0 - tile.x, iy0 - tile.y, ix0 - dx, iy0 - dy);
            }
          }
          const mappedSuffix = getMappedPointsScratch(previous, suffixLen);
          for (let i = 0; i < suffixLen; i += 1) {
            const point = input.points[suffixStart + i]!;
            const mapped = mapPoint(transform, point.x, point.y);
            mappedSuffix[i]!.x = mapped.x - dx;
            mappedSuffix[i]!.y = mapped.y - dy;
          }
          applyStudioOilWetIntoWetStroke(dirtyData, dw, dh, mappedSuffix, settings);
          writeRectIntoTiles(previous, dirtyRect, dirtyData, false);
          native.putImageData(dirtyImage, dx, dy);
        }
        for (let i = suffixStart; i < input.points.length; i += 1) {
          const point = input.points[i]!;
          previous.points.push({ x: point.x, y: point.y });
        }
      }
      previous.radiusPx = settings.radiusPx;
      remember(previous);
      paintStudioOilRibbonCarrierOverlay(context, input, true);
      return { wetIntoWetApplied: true, usedLiveDestination: true, hitPass: false };
    }

    // Fresh stroke or invalidated transform/prefix: read initial bbox once and seed sparse tiles.
    const cache: OilIncrementalCache = {
      key: input.incrementalKey,
      native,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      stroke: input.stroke,
      radiusPx: settings.radiusPx,
      mixModel: input.mixModel,
      transform,
      tiles: new Map(),
      points: new Array<{ x: number; y: number }>(input.points.length),
      scratchData: new Uint8ClampedArray(Math.max(rect.width * rect.height * 4, 64 * 64 * 4)),
      scratchImageW: 0,
      scratchImageH: 0,
      scratchImage: null,
      mappedPointsScratch: [],
    };
    const read = native.getImageData(rect.x, rect.y, rect.width, rect.height);
    const mixed = read.data;
    const pointCount = input.points.length;
    const mappedPoints = getMappedPointsScratch(cache, pointCount);
    for (let i = 0; i < pointCount; i += 1) {
      const point = input.points[i]!;
      cache.points[i] = { x: point.x, y: point.y };
      const mapped = mapPoint(transform, point.x, point.y);
      mappedPoints[i]!.x = mapped.x - rect.x;
      mappedPoints[i]!.y = mapped.y - rect.y;
    }
    applyStudioOilWetIntoWetStroke(mixed, rect.width, rect.height, mappedPoints, settings);
    const image = typeof ImageData === "function"
      ? new ImageData(mixed as unknown as ImageDataArray, rect.width, rect.height)
      : { data: mixed, width: rect.width, height: rect.height };
    writeRectIntoTiles(cache, rect, mixed, true);
    native.putImageData(image, rect.x, rect.y);
    remember(cache);
    paintStudioOilRibbonCarrierOverlay(context, input, true);
    return { wetIntoWetApplied: true, usedLiveDestination: true, hitPass: false };
  } catch (error) {
    caches.delete(input.incrementalKey);
    if (isWetMixWasmSessionError(error)) throw error;
    return paintStudioOilRibbonCarrier(context, input);
  }
}
