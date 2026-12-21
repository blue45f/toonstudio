import type {
  StudioWetRibbonCarrierBatch,
  StudioWetRibbonPolygon,
} from "./studio-wet-ribbon-carrier";
import {
  studioWetRibbonContinuousContours,
  studioWetRibbonPolygonSourcesAreImmutable,
  traceStudioWetRibbonCarrierBatch,
  traceStudioWetRibbonContours,
} from "./studio-wet-ribbon-contours";

import type { StudioCanvasContextLike } from "../canvas/studio-stage-handle-types";

type OffscreenSurface = OffscreenCanvas | HTMLCanvasElement;
type RibbonRenderTarget = StudioCanvasContextLike | CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function unwrapNative2dContext(
  context: RibbonRenderTarget,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  const candidate = (context as { _context?: unknown })._context ?? context;
  return candidate && typeof (candidate as CanvasRenderingContext2D).fill === "function"
    ? (candidate as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D)
    : null;
}

interface BakedWetRibbonEntry {
  readonly canvas: OffscreenSurface;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly stroke: string;
  readonly opacity: number;
  readonly scaleKey: number;
}

const PATH2D_CACHE = new WeakMap<readonly StudioWetRibbonPolygon[], Path2D>();
// The live planner reuses a mutable bucket array but the contour cache returns an immutable,
// content-checked snapshot. Reuse its compiled geometry across unchanged draft repaints.
const CONTOUR_PATH2D_CACHE = new WeakMap<readonly StudioWetRibbonPolygon[], Path2D>();
const BAKED_RIBBON_CACHE = new Map<readonly StudioWetRibbonCarrierBatch[], BakedWetRibbonEntry>();
const BAKED_RIBBON_MAX_BYTES = 48 * 1024 * 1024;
const BAKED_RIBBON_MAX_ENTRIES = 48;
let bakedRibbonTotalBytes = 0;

function createOffscreenSurface(width: number, height: number): OffscreenSurface | null {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

function measureBatchesBounds(
  batches: readonly StudioWetRibbonCarrierBatch[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const measuredPolygons = new Set<StudioWetRibbonPolygon>();
  for (const batch of batches) {
    for (const poly of batch.polygons) {
      // Opacity bands can reference the same polygon, which cannot extend the union twice.
      if (measuredPolygons.has(poly)) continue;
      measuredPolygons.add(poly);
      const pts = poly.points;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const x = pts[i]!;
        const y = pts[i + 1]!;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const strip = poly.strip;
      if (strip) {
        for (const sec of [strip.startSection, strip.endSection]) {
          for (let i = 0; i + 1 < sec.length; i += 2) {
            const x = sec[i]!;
            const y = sec[i + 1]!;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function compileBatchPath2D(batch: StudioWetRibbonCarrierBatch): Path2D | null {
  if (typeof Path2D !== "function") return null;
  const cached = PATH2D_CACHE.get(batch.polygons);
  if (cached) return cached;
  const contours = studioWetRibbonContinuousContours(batch.polygons);
  let path = CONTOUR_PATH2D_CACHE.get(contours);
  if (!path) {
    path = new Path2D();
    traceStudioWetRibbonContours(path, contours);
    CONTOUR_PATH2D_CACHE.set(contours, path);
  }
  if (Object.isFrozen(batch.polygons) && studioWetRibbonPolygonSourcesAreImmutable(batch.polygons)) {
    PATH2D_CACHE.set(batch.polygons, path);
  }
  return path;
}

function drawBatchesDirectly(
  context: RibbonRenderTarget,
  batches: readonly StudioWetRibbonCarrierBatch[],
  stroke: string,
  opacity: number,
): void {
  const native = unwrapNative2dContext(context);
  context.fillStyle = stroke;
  if (native && native !== context) native.fillStyle = stroke;
  let previousPolygons: readonly StudioWetRibbonPolygon[] | null = null;
  let previousPath: Path2D | null = null;
  for (const batch of batches) {
    if (batch.polygons.length === 0) continue;
    const alpha = Math.min(1, Math.max(0, batch.opacity * opacity));
    if (alpha <= 0) continue;
    context.globalAlpha = alpha;
    // Adjacent opacity levels often emit the same ordered immutable strips. Reuse their
    // geometry, not the paint operation: merging the fills would change antialiased edges.
    const polygons = batch.polygons;
    const previous = previousPolygons;
    const sameGeometry: boolean = previousPath !== null && previous !== null
      && (previous === polygons
        || (previous.length === polygons.length
          && polygons.every((polygon, index) => polygon === previous[index])));
    const compiled: Path2D | null = native ? (sameGeometry ? previousPath : compileBatchPath2D(batch)) : null;
    previousPath = compiled;
    previousPolygons = polygons;
    if (compiled && native) {
      if (native !== context) native.globalAlpha = alpha;
      native.fill(compiled);
    } else {
      context.beginPath();
      traceStudioWetRibbonCarrierBatch(context, batch);
      context.fill();
    }
  }
}

function releaseBakedSurface(surface: OffscreenSurface): void {
  try {
    surface.width = 1;
    surface.height = 1;
  } catch {
    // Host surface may be read-only in synthetic tests.
  }
}

function evictOldestBaked(
  maxEntries = BAKED_RIBBON_MAX_ENTRIES,
  maxBytes = BAKED_RIBBON_MAX_BYTES,
): void {
  while (
    BAKED_RIBBON_CACHE.size > maxEntries
    || bakedRibbonTotalBytes > maxBytes
  ) {
    const oldest = BAKED_RIBBON_CACHE.entries().next().value;
    if (!oldest) break;
    BAKED_RIBBON_CACHE.delete(oldest[0]);
    bakedRibbonTotalBytes = Math.max(0, bakedRibbonTotalBytes - oldest[1].bytes);
    releaseBakedSurface(oldest[1].canvas);
  }
}

export function trimStudioWetRibbonCanvasCache(
  maxBytes = 16 * 1024 * 1024,
  maxEntries = 16,
): void {
  evictOldestBaked(Math.max(0, Math.floor(maxEntries)), Math.max(0, Math.floor(maxBytes)));
}

export function clearStudioWetRibbonCanvasCache(): void {
  for (const entry of BAKED_RIBBON_CACHE.values()) releaseBakedSurface(entry.canvas);
  BAKED_RIBBON_CACHE.clear();
  bakedRibbonTotalBytes = 0;
}

export function paintStudioWetRibbonPlanFast(
  context: RibbonRenderTarget,
  batches: readonly StudioWetRibbonCarrierBatch[],
  stroke: string,
  opacity: number,
  activeDraft: boolean,
): void {
  if (batches.length === 0 || opacity <= 0) return;

  if (activeDraft) {
    drawBatchesDirectly(context, batches, stroke, opacity);
    return;
  }

  const native = unwrapNative2dContext(context);
  const transform = native && typeof native.getTransform === "function" ? native.getTransform() : null;
  const backingScale = transform
    ? Math.max(1, Math.min(4, Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d)))
    : 1;
  const scaleKey = Math.round(backingScale * 4) / 4;

  const cached = BAKED_RIBBON_CACHE.get(batches);
  if (
    cached
    && cached.stroke === stroke
    && cached.opacity === opacity
    && cached.scaleKey === scaleKey
    && typeof context.drawImage === "function"
  ) {
    BAKED_RIBBON_CACHE.delete(batches);
    BAKED_RIBBON_CACHE.set(batches, cached);
    const prevAlpha = context.globalAlpha;
    context.globalAlpha = 1;
    context.drawImage(
      cached.canvas as CanvasImageSource,
      0,
      0,
      cached.canvas.width,
      cached.canvas.height,
      cached.left,
      cached.top,
      cached.width,
      cached.height,
    );
    context.globalAlpha = prevAlpha;
    return;
  }

  if (!Object.isFrozen(batches) || typeof context.drawImage !== "function") {
    drawBatchesDirectly(context, batches, stroke, opacity);
    return;
  }

  const bounds = measureBatchesBounds(batches);
  if (!bounds) return;
  const pad = 2;
  const left = Math.floor(bounds.minX - pad);
  const top = Math.floor(bounds.minY - pad);
  const logicalWidth = Math.max(1, Math.ceil(bounds.maxX + pad) - left);
  const logicalHeight = Math.max(1, Math.ceil(bounds.maxY + pad) - top);
  const pixelWidth = Math.ceil(logicalWidth * scaleKey);
  const pixelHeight = Math.ceil(logicalHeight * scaleKey);
  if (pixelWidth <= 0 || pixelHeight <= 0 || pixelWidth > 2048 || pixelHeight > 2048) {
    drawBatchesDirectly(context, batches, stroke, opacity);
    return;
  }

  const offscreen = createOffscreenSurface(pixelWidth, pixelHeight);
  const offCtx = offscreen?.getContext("2d") as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!offscreen || !offCtx) {
    drawBatchesDirectly(context, batches, stroke, opacity);
    return;
  }

  offCtx.setTransform(scaleKey, 0, 0, scaleKey, -left * scaleKey, -top * scaleKey);
  drawBatchesDirectly(offCtx, batches, stroke, opacity);

  const bytes = pixelWidth * pixelHeight * 4;
  if (cached) {
    BAKED_RIBBON_CACHE.delete(batches);
    bakedRibbonTotalBytes -= cached.bytes;
  }
  BAKED_RIBBON_CACHE.set(batches, {
    canvas: offscreen,
    left,
    top,
    width: logicalWidth,
    height: logicalHeight,
    bytes,
    stroke,
    opacity,
    scaleKey,
  });
  bakedRibbonTotalBytes += bytes;
  evictOldestBaked();

  context.globalAlpha = 1;
  context.drawImage(
    offscreen as CanvasImageSource,
    0,
    0,
    pixelWidth,
    pixelHeight,
    left,
    top,
    logicalWidth,
    logicalHeight,
  );
}
