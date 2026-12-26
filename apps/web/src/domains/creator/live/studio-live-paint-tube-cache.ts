import type { PresentationPixelRect } from "./studio-live-presentation-pixel-rect";
import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";

export interface PaintTubeIncrementalCache {
  readonly roles: readonly [(readonly number[])[], (readonly number[])[], (readonly number[])[]];
  readonly colors: readonly [string, string, string];
  readonly alphas: readonly [number, number, number];
  hasPolygons: boolean;
  unionBounds: PaintTubeDocBounds | null;
}

export interface PaintTubeDocBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

const clamp01 = (value: number): number => (value <= 0 ? 0 : value >= 1 ? 1 : value);

function initPaintTubeCache(mark: StudioDynamicBrushCoverageMark): PaintTubeIncrementalCache | null {
  const ribbon = mark.ribbon;
  if (!ribbon || ribbon.kind !== "competitor-specialty-ribbon-polygon" || !ribbon.contourStyles) {
    return null;
  }
  const roles = ribbon.contourStyles;
  const perRole = Math.max(1, Math.floor(ribbon.polygons.length / 3));
  const c0 = roles[0];
  const c1 = roles[perRole] ?? c0;
  const c2 = roles[perRole * 2] ?? c0;
  return {
    roles: [[], [], []],
    colors: [c0?.color ?? mark.color, c1?.color ?? mark.color, c2?.color ?? mark.color],
    alphas: [
      clamp01(mark.alpha * (c0?.alphaMultiplier ?? 1)),
      clamp01(mark.alpha * (c1?.alphaMultiplier ?? 1)),
      clamp01(mark.alpha * (c2?.alphaMultiplier ?? 1)),
    ],
    hasPolygons: false,
    unionBounds: null,
  };
}

export function appendPaintTubeMarkPolygons(
  existing: PaintTubeIncrementalCache | undefined,
  mark: StudioDynamicBrushCoverageMark,
): { readonly cache: PaintTubeIncrementalCache; readonly dirtyBounds: PaintTubeDocBounds | null; readonly hadPolygons: boolean } | null {
  const ribbon = mark.ribbon;
  if (!ribbon || ribbon.kind !== "competitor-specialty-ribbon-polygon" || !ribbon.contourStyles) {
    return null;
  }
  const cache = existing ?? initPaintTubeCache(mark);
  if (!cache) return null;
  const hadPolygons = cache.hasPolygons;
  const styles = ribbon.contourStyles;
  const polygons = ribbon.polygons;
  let dirtyMinX = Number.POSITIVE_INFINITY;
  let dirtyMinY = Number.POSITIVE_INFINITY;
  let dirtyMaxX = Number.NEGATIVE_INFINITY;
  let dirtyMaxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < polygons.length; i += 1) {
    const pts = polygons[i]!;
    if (pts.length < 6) continue;
    for (let k = 0; k < pts.length; k += 2) {
      const x = pts[k]!;
      const y = pts[k + 1]!;
      if (x < dirtyMinX) dirtyMinX = x;
      if (x > dirtyMaxX) dirtyMaxX = x;
      if (y < dirtyMinY) dirtyMinY = y;
      if (y > dirtyMaxY) dirtyMaxY = y;
    }
    const style = styles[i];
    const roleIdx = style?.role === "highlight" ? 1 : style?.role === "shadow" ? 2 : 0;
    cache.roles[roleIdx].push(pts);
    cache.hasPolygons = true;
  }
  const dirtyBounds =
    Number.isFinite(dirtyMinX)
    && Number.isFinite(dirtyMaxX)
    && Number.isFinite(dirtyMinY)
    && Number.isFinite(dirtyMaxY)
      ? { minX: dirtyMinX, minY: dirtyMinY, maxX: dirtyMaxX, maxY: dirtyMaxY }
      : null;
  if (dirtyBounds) {
    const prev = cache.unionBounds;
    cache.unionBounds = prev
      ? {
          minX: Math.min(prev.minX, dirtyBounds.minX),
          minY: Math.min(prev.minY, dirtyBounds.minY),
          maxX: Math.max(prev.maxX, dirtyBounds.maxX),
          maxY: Math.max(prev.maxY, dirtyBounds.maxY),
        }
      : dirtyBounds;
  }
  return { cache, dirtyBounds, hadPolygons };
}

export function createPaintTubeCacheFromMarks(
  marks: readonly StudioDynamicBrushCoverageMark[],
): PaintTubeIncrementalCache | undefined {
  let cache: PaintTubeIncrementalCache | undefined;
  for (let i = 0; i < marks.length; i += 1) {
    const appended = appendPaintTubeMarkPolygons(cache, marks[i]!);
    if (appended) cache = appended.cache;
  }
  return cache;
}

export function computePaintTubeDirtyPixelRect(
  bounds: PaintTubeDocBounds | null,
  surface: {
    readonly left: number;
    readonly top: number;
    readonly documentScale: number;
    readonly documentWidth: number;
    readonly flipX: boolean;
  },
  dpr: number,
  canvas: Pick<HTMLCanvasElement, "width" | "height">,
  fringe = 4,
): PresentationPixelRect | null {
  if (!bounds) return null;
  const scale = dpr * surface.documentScale;
  const translateX = surface.flipX
    ? (surface.documentWidth * surface.documentScale - surface.left) * dpr
    : -surface.left * dpr;
  const translateY = -surface.top * dpr;
  const px0 = (surface.flipX ? -scale : scale) * bounds.minX + translateX;
  const px1 = (surface.flipX ? -scale : scale) * bounds.maxX + translateX;
  const py0 = scale * bounds.minY + translateY;
  const py1 = scale * bounds.maxY + translateY;
  const x0 = Math.max(0, Math.floor(Math.min(px0, px1)) - fringe);
  const y0 = Math.max(0, Math.floor(Math.min(py0, py1)) - fringe);
  const x1 = Math.min(canvas.width, Math.ceil(Math.max(px0, px1)) + fringe);
  const y1 = Math.min(canvas.height, Math.ceil(Math.max(py0, py1)) + fringe);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

export function drawPaintTubeDirtyRegion(
  context: CanvasRenderingContext2D,
  cache: PaintTubeIncrementalCache,
  clearPixelRect: PresentationPixelRect | null,
  applyDocTransform: (ctx: CanvasRenderingContext2D) => void,
): void {
  // Skia's analytic Path AA depends on both the full union path and the unclipped target;
  // clipping to a suffix rect shifts AA coverage inside the rect (up to maxDelta=214 at DPR 1.5/2),
  // and skipping distant polygons leaves stale edge AA outside it. Clear only the stroke's tight
  // cumulative union pixel rect (never the whole 4K canvas) and redraw the cached buckets unclipped.
  if (clearPixelRect) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(clearPixelRect.x, clearPixelRect.y, clearPixelRect.width, clearPixelRect.height);
    applyDocTransform(context);
  }
  for (let r = 0; r < 3; r += 1) {
    const list = cache.roles[r]!;
    if (list.length === 0) continue;
    context.globalAlpha = cache.alphas[r]!;
    if (context.fillStyle !== cache.colors[r]!) context.fillStyle = cache.colors[r]!;
    context.beginPath();
    for (let i = 0; i < list.length; i += 1) {
      const pts = list[i]!;
      context.moveTo(pts[0]!, pts[1]!);
      for (let k = 2; k < pts.length; k += 2) context.lineTo(pts[k]!, pts[k + 1]!);
      context.closePath();
    }
    context.fill();
  }
}
