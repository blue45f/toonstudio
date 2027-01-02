import type { StudioDynamicBrushCoverageMark } from "../../studio-dynamic-brush-coverage-renderer";
import {
  resolveStudioLiveSurfaceDevicePixelRatio,
  STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS,
} from "../../studio-low-latency-canvas";
import type { StudioLiveInkSurface } from "../studio-live-ink-overlay";
import type { PresentationPixelRect } from "../studio-live-presentation-pixel-rect";
import { clamp } from "./contracts";

function rotatedEllipseExtent(
  radiusX: number,
  radiusY: number,
  angleRadians: number,
): Readonly<{ x: number; y: number }> {
  const cosine = Math.cos(angleRadians);
  const sine = Math.sin(angleRadians);
  return {
    x: Math.hypot(radiusX * cosine, radiusY * sine),
    y: Math.hypot(radiusX * sine, radiusY * cosine),
  };
}

export function presentationRectForMarks(
  marks: readonly StudioDynamicBrushCoverageMark[],
  surface: StudioLiveInkSurface,
  dpr: number,
  canvas: Pick<HTMLCanvasElement, "width" | "height">,
): PresentationPixelRect | null {
  let minimumDocumentX = Number.POSITIVE_INFINITY;
  let minimumDocumentY = Number.POSITIVE_INFINITY;
  let maximumDocumentX = Number.NEGATIVE_INFINITY;
  let maximumDocumentY = Number.NEGATIVE_INFINITY;
  for (const mark of marks) {
    if (
      mark.ribbon?.role === "stroke-union"
      && Number.isFinite(mark.x)
      && Number.isFinite(mark.y)
      && Number.isFinite(mark.radiusX)
      && Number.isFinite(mark.radiusY)
      && mark.radiusX >= 0
      && mark.radiusY >= 0
    ) {
      minimumDocumentX = Math.min(minimumDocumentX, mark.x - mark.radiusX);
      minimumDocumentY = Math.min(minimumDocumentY, mark.y - mark.radiusY);
      maximumDocumentX = Math.max(maximumDocumentX, mark.x + mark.radiusX);
      maximumDocumentY = Math.max(maximumDocumentY, mark.y + mark.radiusY);
      continue;
    }
    if (mark.ribbon) {
      for (const polygon of mark.ribbon.polygons) {
        const len = polygon.length;
        for (let index = 0; index < len; index += 2) {
          const x = polygon[index];
          const y = polygon[index + 1];
          if (x === undefined || y === undefined) continue;
          minimumDocumentX = Math.min(minimumDocumentX, x);
          minimumDocumentY = Math.min(minimumDocumentY, y);
          maximumDocumentX = Math.max(maximumDocumentX, x);
          maximumDocumentY = Math.max(maximumDocumentY, y);
        }
      }
      continue;
    }
    const radiusX = Math.max(0, mark.radiusX);
    const radiusY = Math.max(0, mark.radiusY);
    const cosine = Math.cos(mark.angleRadians);
    const sine = Math.sin(mark.angleRadians);
    // Texture stamps are rotated rectangles, not ellipses. Use the complete corner footprint so
    // a dirty presentation crop never omits a grain texel that the committed tile path retains.
    const extent = mark.texture
      ? {
          x: Math.abs(radiusX * cosine) + Math.abs(radiusY * sine),
          y: Math.abs(radiusX * sine) + Math.abs(radiusY * cosine),
        }
      : rotatedEllipseExtent(radiusX, radiusY, mark.angleRadians);
    minimumDocumentX = Math.min(minimumDocumentX, mark.x - extent.x);
    minimumDocumentY = Math.min(minimumDocumentY, mark.y - extent.y);
    maximumDocumentX = Math.max(maximumDocumentX, mark.x + extent.x);
    maximumDocumentY = Math.max(maximumDocumentY, mark.y + extent.y);
  }
  if (
    !Number.isFinite(minimumDocumentX)
    || !Number.isFinite(minimumDocumentY)
    || !Number.isFinite(maximumDocumentX)
    || !Number.isFinite(maximumDocumentY)
  ) return null;

  return projectDocumentBoundsToPixelRect(
    minimumDocumentX,
    minimumDocumentY,
    maximumDocumentX,
    maximumDocumentY,
    surface,
    dpr,
    canvas,
  );
}

/**
 * {@link presentationRectForMarks}와 같은 변환·같은 3px 프린지로 문서 경계를 픽셀 rect 로 변환한다.
 */
export function projectDocumentBoundsToPixelRect(
  minimumDocumentX: number,
  minimumDocumentY: number,
  maximumDocumentX: number,
  maximumDocumentY: number,
  surface: StudioLiveInkSurface,
  dpr: number,
  canvas: Pick<HTMLCanvasElement, "width" | "height">,
): PresentationPixelRect | null {
  const scale = dpr * surface.documentScale;
  const translateX = surface.flipX
    ? (surface.documentWidth * surface.documentScale - surface.left) * dpr
    : -surface.left * dpr;
  const translateY = -surface.top * dpr;
  const firstPixelX = (surface.flipX ? -scale : scale) * minimumDocumentX + translateX;
  const secondPixelX = (surface.flipX ? -scale : scale) * maximumDocumentX + translateX;
  const firstPixelY = scale * minimumDocumentY + translateY;
  const secondPixelY = scale * maximumDocumentY + translateY;
  // Canvas antialiasing and filtered alpha-map samples may touch the next pixel outside the
  // analytic footprint. Three physical pixels cover that fringe without turning an append into a
  // full-surface presentation copy.
  const fringe = 3;
  const minimumPixelX = Math.max(0, Math.floor(Math.min(firstPixelX, secondPixelX)) - fringe);
  const minimumPixelY = Math.max(0, Math.floor(Math.min(firstPixelY, secondPixelY)) - fringe);
  const maximumPixelX = Math.min(canvas.width, Math.ceil(Math.max(firstPixelX, secondPixelX)) + fringe);
  const maximumPixelY = Math.min(canvas.height, Math.ceil(Math.max(firstPixelY, secondPixelY)) + fringe);
  const width = maximumPixelX - minimumPixelX;
  const height = maximumPixelY - minimumPixelY;
  return width > 0 && height > 0
    ? { x: minimumPixelX, y: minimumPixelY, width, height }
    : null;
}

export function liveDynamicDevicePixelRatio(surface: StudioLiveInkSurface): number {
  const devicePixelRatio =
    typeof globalThis.devicePixelRatio === "number"
    && Number.isFinite(globalThis.devicePixelRatio)
      ? globalThis.devicePixelRatio
      : 1;
  return resolveStudioLiveSurfaceDevicePixelRatio({
    cssWidth: surface.width,
    cssHeight: surface.height,
    devicePixelRatio,
    // Coverage, Canvas2D presentation and settled surfaces share the transient backing budget.
    maximumBackingPixels: STUDIO_LIVE_SURFACE_MAX_BACKING_PIXELS / 3,
  });
}

export function nativeStudioDevicePixelRatio(): number {
  const devicePixelRatio =
    typeof globalThis.devicePixelRatio === "number"
    && Number.isFinite(globalThis.devicePixelRatio)
      ? globalThis.devicePixelRatio
      : 1;
  return clamp(devicePixelRatio, 1, 4);
}

export function sealDebugCensus(
  canvas: HTMLCanvasElement | null,
  context: CanvasRenderingContext2D | null,
): number {
  if (!canvas || !context || canvas.width === 0 || canvas.height === 0) {
    return -1;
  }
  try {
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    for (let index = 3; index < data.length; index += 16) {
      if ((data[index] ?? 0) > 16) ink += 1;
    }
    return ink;
  } catch {
    return -1;
  }
}
