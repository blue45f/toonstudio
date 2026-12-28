import { parseStudioGpuColor } from "../render/studio-webgpu-color";
import type { StudioOilRibbonNativeReadback, StudioOilRibbonPaintInput } from "./studio-oil-ribbon-carrier-types";
import type { StudioOilWetIntoWetSettings } from "./studio-oil-wet-into-wet";

export type StudioOilAffineTransform = Readonly<{ a: number; b: number; c: number; d: number; e: number; f: number }>;
export type StudioOilDeviceRect = Readonly<{ x: number; y: number; width: number; height: number }>;
export const STUDIO_OIL_IDENTITY_TRANSFORM: StudioOilAffineTransform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function studioOilMapPoint(transform: StudioOilAffineTransform, x: number, y: number): { x: number; y: number } {
  return { x: transform.a * x + transform.c * y + transform.e,
    y: transform.b * x + transform.d * y + transform.f };
}

/** 정본·증분·retained가 같은 반올림과 clipping으로 혼색 영역을 읽는다. */
export function studioOilDeviceBounds(
  points: readonly { readonly x: number; readonly y: number }[],
  padding: number,
  transform: StudioOilAffineTransform,
  canvasWidth: number,
  canvasHeight: number,
  startIndex = 0,
): StudioOilDeviceRect | null {
  if (startIndex >= points.length) return null;
  let minX = points[startIndex]!.x;
  let minY = points[startIndex]!.y;
  let maxX = minX;
  let maxY = minY;
  for (let i = startIndex + 1; i < points.length; i += 1) {
    const point = points[i]!;
    if (point.x < minX) minX = point.x;
    else if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    else if (point.y > maxY) maxY = point.y;
  }
  const lx = minX - padding;
  const ly = minY - padding;
  const rx = maxX + padding;
  const ry = maxY + padding;
  const { a, b, c, d, e, f } = transform;
  const c0x = a * lx + c * ly + e;
  const c0y = b * lx + d * ly + f;
  const c1x = a * rx + c * ly + e;
  const c1y = b * rx + d * ly + f;
  const c2x = a * lx + c * ry + e;
  const c2y = b * lx + d * ry + f;
  const c3x = a * rx + c * ry + e;
  const c3y = b * rx + d * ry + f;
  const minCx = Math.min(c0x, c1x, c2x, c3x);
  const maxCx = Math.max(c0x, c1x, c2x, c3x);
  const minCy = Math.min(c0y, c1y, c2y, c3y);
  const maxCy = Math.max(c0y, c1y, c2y, c3y);
  const x = Math.max(0, Math.floor(minCx));
  const y = Math.max(0, Math.floor(minCy));
  const width = Math.min(canvasWidth, Math.ceil(maxCx)) - x;
  const height = Math.min(canvasHeight, Math.ceil(maxCy)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function studioOilWetSettings(input: Pick<StudioOilRibbonPaintInput, "radiusPx" | "stroke" | "mixModel">): StudioOilWetIntoWetSettings {
  const parsed = parseStudioGpuColor(input.stroke);
  return {
    radiusPx: Number.isFinite(input.radiusPx) && input.radiusPx > 0 ? input.radiusPx : 8,
    hardness: 0.58, strength: 0.88, wetness: 0.65, pickup: 0.55,
    paintColor: parsed ? { r: Math.round(parsed[0] * 255), g: Math.round(parsed[1] * 255), b: Math.round(parsed[2] * 255) }
      : { r: 0, g: 0, b: 0 },
    loadDepletion: 0, mixModel: input.mixModel ?? "spectral-wgm",
    bristleStreak: 0.22,
    paperGrainDepth: 0.14,
    spectralBands: 7,
  };
}

export function studioOilReadbackPlan(native: StudioOilRibbonNativeReadback, input: StudioOilRibbonPaintInput) {
  const transform = native.getTransform?.() ?? STUDIO_OIL_IDENTITY_TRANSFORM;
  const settings = studioOilWetSettings(input);
  const rect = studioOilDeviceBounds(input.points, Math.ceil(settings.radiusPx + 2), transform, native.canvas.width, native.canvas.height);
  return rect ? { transform, settings, rect } : null;
}
