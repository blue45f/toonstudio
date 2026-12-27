/**
 * 동일 크기 오프스크린 타일 캔버스(기본 260×260) 프리리스트 풀.
 *
 * iOS Safari 등 모바일 메모리 예산을 넘지 않도록 최대 타일 수(32장)와 바이트 상한(16 MiB)을
 * 함께 제한한다. 반환 시 `width`/`height`를 유지해 backing store 재할당을 막고 `clearRect`로
 * 픽셀과 변환 상태를 초기화하며, 상한 초과나 `trimTileCanvasPool()` 시 `1×1`로 축소 파기한다.
 */

export const STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_TILES = 32;
export const STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

export type TileCanvasContext2D =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export type PooledTileCanvas = CanvasImageSource & {
  width: number;
  height: number;
  getContext(
    contextId: "2d",
    options?: CanvasRenderingContext2DSettings,
  ): TileCanvasContext2D | null;
};

export interface AcquireTileCanvasOptions {
  readonly willReadFrequently?: boolean;
}

export interface TileCanvasPoolStats {
  readonly pooledTiles: number;
  readonly pooledBytes: number;
  readonly bucketCount: number;
  readonly acquiredCount: number;
  readonly reusedCount: number;
  readonly createdCount: number;
  readonly discardedCount: number;
  readonly trimmedCount: number;
  readonly maxTiles: number;
  readonly maxBytes: number;
}

interface PooledCanvasMeta {
  readonly bucketKey: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly willReadFrequently: boolean;
  readonly context: TileCanvasContext2D;
}

const buckets = new Map<string, PooledTileCanvas[]>();
const canvasMeta = new WeakMap<PooledTileCanvas, PooledCanvasMeta>();
const inPool = new Set<PooledTileCanvas>();

let pooledTileCount = 0;
let pooledByteTotal = 0;
let acquiredCount = 0;
let reusedCount = 0;
let createdCount = 0;
let discardedCount = 0;
let trimmedCount = 0;

function makeBucketKey(width: number, height: number, willReadFrequently: boolean): string {
  return `${width}x${height}:${willReadFrequently ? 1 : 0}`;
}

function discardCanvasSurface(canvas: PooledTileCanvas): void {
  try {
    canvas.width = 1;
    canvas.height = 1;
  } catch {
    // 이미 해제되거나 크기가 고정된 호스트 캔버스는 조용히 참조만 버린다.
  }
  canvasMeta.delete(canvas);
}

function resetTileContext(
  context: TileCanvasContext2D,
  width: number,
  height: number,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  if (context.globalCompositeOperation !== "source-over") {
    context.globalCompositeOperation = "source-over";
  }
  if (context.globalAlpha !== 1) {
    context.globalAlpha = 1;
  }
  context.clearRect(0, 0, width, height);
}

function createHostTileCanvas(
  width: number,
  height: number,
  willReadFrequently: boolean,
): { canvas: PooledTileCanvas; context: TileCanvasContext2D } | null {
  const contextOptions: CanvasRenderingContext2DSettings = willReadFrequently
    ? { alpha: true, willReadFrequently: true }
    : { alpha: true };
  try {
    if (typeof globalThis.OffscreenCanvas === "function") {
      const surface = new globalThis.OffscreenCanvas(width, height) as unknown as PooledTileCanvas;
      const context = surface.getContext("2d", contextOptions);
      if (context) return { canvas: surface, context };
    }
    if (typeof globalThis.document !== "undefined") {
      const surface = globalThis.document.createElement("canvas") as unknown as PooledTileCanvas;
      surface.width = width;
      surface.height = height;
      const context = surface.getContext("2d", contextOptions);
      if (context) return { canvas: surface, context };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 풀에서 동일 크기·동일 readback 속성의 타일 캔버스를 대여한다.
 * 빈 버킷이면 새 캔버스를 만들고 첫 `getContext("2d", ...)` 호출에서
 * CPU 픽셀 읽기가 필요한 경우 `{ alpha: true, willReadFrequently: true }`를 명시한다.
 */
export function acquireTileCanvas(
  width: number,
  height: number,
  options: AcquireTileCanvasOptions = {},
): PooledTileCanvas | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return null;
  }
  const safeWidth = Math.floor(width);
  const safeHeight = Math.floor(height);
  const bytes = safeWidth * safeHeight * 4;
  if (!Number.isSafeInteger(bytes)) return null;

  const willReadFrequently = options.willReadFrequently ?? false;
  const bucketKey = makeBucketKey(safeWidth, safeHeight, willReadFrequently);
  const list = buckets.get(bucketKey);

  while (list && list.length > 0) {
    const candidate = list.pop()!;
    inPool.delete(candidate);
    const meta = canvasMeta.get(candidate);
    if (meta) {
      pooledTileCount = Math.max(0, pooledTileCount - 1);
      pooledByteTotal = Math.max(0, pooledByteTotal - meta.bytes);
    }
    if (list.length === 0) buckets.delete(bucketKey);

    if (meta && candidate.width === safeWidth && candidate.height === safeHeight) {
      acquiredCount += 1;
      reusedCount += 1;
      return candidate;
    }
    discardedCount += 1;
    discardCanvasSurface(candidate);
  }

  const created = createHostTileCanvas(safeWidth, safeHeight, willReadFrequently);
  if (!created) return null;

  canvasMeta.set(created.canvas, {
    bucketKey,
    width: safeWidth,
    height: safeHeight,
    bytes,
    willReadFrequently,
    context: created.context,
  });
  acquiredCount += 1;
  createdCount += 1;
  return created.canvas;
}

/**
 * 타일 캔버스를 풀에 반납한다. 풀에서 만든 캔버스만 재사용하며 외부 팩토리 표면은 `1×1`로
 * 축소 파기한다. 상한(32장 또는 16 MiB) 초과분 역시 즉시 `1×1`로 축소 파기한다.
 */
export function releaseTileCanvas(canvas: PooledTileCanvas | null | undefined): boolean {
  if (!canvas) return false;
  const meta = canvasMeta.get(canvas);
  if (!meta) {
    discardCanvasSurface(canvas);
    return false;
  }
  if (inPool.has(canvas)) return true;

  const sizeIntact = canvas.width === meta.width && canvas.height === meta.height;
  const withinBudget =
    pooledTileCount < STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_TILES
    && pooledByteTotal + meta.bytes <= STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES;
  if (!sizeIntact || !withinBudget) {
    discardedCount += 1;
    discardCanvasSurface(canvas);
    return false;
  }

  try {
    resetTileContext(meta.context, meta.width, meta.height);
  } catch {
    discardedCount += 1;
    discardCanvasSurface(canvas);
    return false;
  }

  let list = buckets.get(meta.bucketKey);
  if (!list) {
    list = [];
    buckets.set(meta.bucketKey, list);
  }
  list.push(canvas);
  inPool.add(canvas);
  pooledTileCount += 1;
  pooledByteTotal += meta.bytes;
  return true;
}

/**
 * 유휴 타일 캔버스를 지정 상한까지 남기고 초과분을 `1×1`로 축소 파기한다.
 * 인자 없이 호출하면 풀을 완전히 비운다(`visibilitychange: hidden` / 문서 정리용).
 */
export function trimTileCanvasPool(
  maxRetainedTiles = 0,
  maxRetainedBytes = maxRetainedTiles > 0 ? STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES : 0,
): number {
  const safeMaxTiles = Math.max(0, Math.floor(maxRetainedTiles));
  const safeMaxBytes = Math.max(0, Math.floor(maxRetainedBytes));
  let removed = 0;

  while (pooledTileCount > safeMaxTiles || pooledByteTotal > safeMaxBytes) {
    const oldestBucketEntry = buckets.entries().next().value;
    if (!oldestBucketEntry) {
      pooledTileCount = 0;
      pooledByteTotal = 0;
      break;
    }
    const [bucketKey, list] = oldestBucketEntry;
    const canvas = list.shift();
    if (list.length === 0) buckets.delete(bucketKey);
    if (!canvas) continue;

    inPool.delete(canvas);
    const meta = canvasMeta.get(canvas);
    if (meta) {
      pooledTileCount = Math.max(0, pooledTileCount - 1);
      pooledByteTotal = Math.max(0, pooledByteTotal - meta.bytes);
    }
    discardCanvasSurface(canvas);
    removed += 1;
    trimmedCount += 1;
  }
  return removed;
}

export function isPooledTileCanvas(canvas: PooledTileCanvas): boolean {
  return canvasMeta.has(canvas);
}

export function getTileCanvasPoolStats(): TileCanvasPoolStats {
  return Object.freeze({
    pooledTiles: pooledTileCount,
    pooledBytes: pooledByteTotal,
    bucketCount: buckets.size,
    acquiredCount,
    reusedCount,
    createdCount,
    discardedCount,
    trimmedCount,
    maxTiles: STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_TILES,
    maxBytes: STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES,
  });
}

export function resetTileCanvasPoolStatsForTests(): void {
  trimTileCanvasPool();
  acquiredCount = 0;
  reusedCount = 0;
  createdCount = 0;
  discardedCount = 0;
  trimmedCount = 0;
}
