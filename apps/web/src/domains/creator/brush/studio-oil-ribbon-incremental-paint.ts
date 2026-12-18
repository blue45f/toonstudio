/**
 * Quality-preserving incremental oil paint for live drafts.
 *
 * The shipped wet-into-wet path reads the growing stroke bbox every Konva sceneFunc. That
 * readback is a 50–150ms main-thread stall. Stations are prefix-stable under the ordinary
 * (sub-cap) sampler, so mixing only the new suffix into a retained paper snapshot is the same
 * algorithm as remixing the whole stroke from paper each frame.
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
import { applyStudioOilWetIntoWetStroke } from "./studio-oil-wet-into-wet";

const MAX_CACHES = 4;
const POINT_EPSILON = 1e-4;

export interface StudioOilRibbonIncrementalPaintInput extends StudioOilRibbonPaintInput {
  readonly incrementalKey: string;
}

interface OilIncrementalCache {
  readonly key: string;
  transform: AffineTransform;
  rect: DeviceRect;
  data: Uint8ClampedArray;
  imageData: ImageData | { data: Uint8ClampedArray; width: number; height: number };
  points: readonly { readonly x: number; readonly y: number }[];
}

const caches = new Map<string, OilIncrementalCache>();

export function resetStudioOilRibbonIncrementalPaintForTests(): void {
  caches.clear();
}

export function studioOilRibbonIncrementalCacheSizeForTests(): number {
  return caches.size;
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
  for (let row = 0; row < height; row += 1) {
    const sourceOffset = ((sourceY + row) * sourceWidth + sourceX) * 4;
    const destinationOffset = ((destinationY + row) * destinationWidth + destinationX) * 4;
    destination.set(
      source.subarray(sourceOffset, sourceOffset + width * 4),
      destinationOffset,
    );
  }
}

type DeviceStrip = DeviceRect;

function newDestinationStrips(previous: DeviceRect, union: DeviceRect): DeviceStrip[] {
  const strips: DeviceStrip[] = [];
  if (union.x < previous.x) {
    const width = Math.min(union.x + union.width, previous.x) - union.x;
    if (width > 0) {
      strips.push({ x: union.x, y: union.y, width, height: union.height });
    }
  }
  if (union.x + union.width > previous.x + previous.width) {
    const x = Math.max(union.x, previous.x + previous.width);
    const width = union.x + union.width - x;
    if (width > 0) {
      strips.push({ x, y: union.y, width, height: union.height });
    }
  }
  const innerLeft = Math.max(union.x, previous.x);
  const innerRight = Math.min(union.x + union.width, previous.x + previous.width);
  const innerWidth = innerRight - innerLeft;
  if (innerWidth > 0 && union.y < previous.y) {
    const height = Math.min(union.y + union.height, previous.y) - union.y;
    if (height > 0) {
      strips.push({ x: innerLeft, y: union.y, width: innerWidth, height });
    }
  }
  if (innerWidth > 0 && union.y + union.height > previous.y + previous.height) {
    const y = Math.max(union.y, previous.y + previous.height);
    const height = union.y + union.height - y;
    if (height > 0) {
      strips.push({ x: innerLeft, y, width: innerWidth, height });
    }
  }
  return strips;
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

/**
 * Live Konva oil: mix only the unseen suffix against a retained paper snapshot, then paint the
 * same bristle overlay the one-shot path uses.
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
    let mixed: Uint8ClampedArray;
    let mixedRect = rect;
    let image: ImageData | { data: Uint8ClampedArray; width: number; height: number };
    let putImage: ImageData | { data: Uint8ClampedArray; width: number; height: number } | null = null;
    let putX = rect.x;
    let putY = rect.y;
    if (
      previous
      && sameTransform(previous.transform, transform)
      && isPointPrefix(previous.points, input.points)
    ) {
      const prevRect = previous.rect;
      const unionX = Math.min(prevRect.x, rect.x);
      const unionY = Math.min(prevRect.y, rect.y);
      const unionW = Math.max(prevRect.x + prevRect.width, rect.x + rect.width) - unionX;
      const unionH = Math.max(prevRect.y + prevRect.height, rect.y + rect.height) - unionY;
      const sameBounds = (
        unionX === prevRect.x
        && unionY === prevRect.y
        && unionW === prevRect.width
        && unionH === prevRect.height
      );
      const suffixStart = previous.points.length;
      const suffixLen = input.points.length - suffixStart;

      if (sameBounds) {
        // Fast path: stroke stayed inside retained bbox — mutate in place with zero buffer copy or getImageData.
        mixedRect = prevRect;
        mixed = previous.data;
        image = previous.imageData;
      } else {
        mixedRect = { x: unionX, y: unionY, width: unionW, height: unionH };
        mixed = new Uint8ClampedArray(unionW * unionH * 4);
        copyRect(
          previous.data,
          prevRect.width,
          mixed,
          unionW,
          prevRect.width,
          prevRect.height,
          0,
          0,
          prevRect.x - unionX,
          prevRect.y - unionY,
        );
        for (const strip of newDestinationStrips(prevRect, mixedRect)) {
          const grown = native.getImageData(strip.x, strip.y, strip.width, strip.height);
          copyRect(
            grown.data,
            strip.width,
            mixed,
            unionW,
            strip.width,
            strip.height,
            0,
            0,
            strip.x - unionX,
            strip.y - unionY,
          );
        }
        image = typeof ImageData === "function"
          ? new ImageData(mixed as unknown as ImageDataArray, unionW, unionH)
          : { data: mixed, width: unionW, height: unionH };
      }

      if (suffixLen > 0) {
        const suffixPoints = input.points.slice(suffixStart);
        const dirtyRect = studioOilDeviceBounds(
          suffixPoints,
          Math.ceil(settings.radiusPx + 2),
          transform,
          canvas.width,
          canvas.height,
        );
        if (dirtyRect) {
          // Mix and upload only the suffix dirty sub-rect instead of pushing the entire growing bbox.
          const dx = dirtyRect.x;
          const dy = dirtyRect.y;
          const dw = dirtyRect.width;
          const dh = dirtyRect.height;
          const isFullUpload = (
            dx === mixedRect.x
            && dy === mixedRect.y
            && dw === mixedRect.width
            && dh === mixedRect.height
          );
          const mappedSuffix = new Array<{ x: number; y: number }>(suffixLen);
          if (isFullUpload) {
            for (let i = 0; i < suffixLen; i += 1) {
              const point = suffixPoints[i]!;
              const mapped = mapPoint(transform, point.x, point.y);
              mappedSuffix[i] = { x: mapped.x - mixedRect.x, y: mapped.y - mixedRect.y };
            }
            applyStudioOilWetIntoWetStroke(mixed, mixedRect.width, mixedRect.height, mappedSuffix, settings);
            putImage = image;
            putX = mixedRect.x;
            putY = mixedRect.y;
          } else {
            const dirtyData = new Uint8ClampedArray(dw * dh * 4);
            copyRect(
              mixed,
              mixedRect.width,
              dirtyData,
              dw,
              dw,
              dh,
              dx - mixedRect.x,
              dy - mixedRect.y,
              0,
              0,
            );
            for (let i = 0; i < suffixLen; i += 1) {
              const point = suffixPoints[i]!;
              const mapped = mapPoint(transform, point.x, point.y);
              mappedSuffix[i] = { x: mapped.x - dx, y: mapped.y - dy };
            }
            applyStudioOilWetIntoWetStroke(dirtyData, dw, dh, mappedSuffix, settings);
            copyRect(
              dirtyData,
              dw,
              mixed,
              mixedRect.width,
              dw,
              dh,
              0,
              0,
              dx - mixedRect.x,
              dy - mixedRect.y,
            );
            putImage = typeof ImageData === "function"
              ? new ImageData(dirtyData as unknown as ImageDataArray, dw, dh)
              : { data: dirtyData, width: dw, height: dh };
            putX = dx;
            putY = dy;
          }
        }
      }
    } else {
      const read = native.getImageData(rect.x, rect.y, rect.width, rect.height);
      mixed = read.data;
      const pointCount = input.points.length;
      const mappedPoints = new Array<{ x: number; y: number }>(pointCount);
      for (let i = 0; i < pointCount; i += 1) {
        const point = input.points[i]!;
        const mapped = mapPoint(transform, point.x, point.y);
        mappedPoints[i] = { x: mapped.x - rect.x, y: mapped.y - rect.y };
      }
      applyStudioOilWetIntoWetStroke(
        mixed,
        rect.width,
        rect.height,
        mappedPoints,
        settings,
      );
      image = typeof ImageData === "function"
        ? new ImageData(mixed as unknown as ImageDataArray, mixedRect.width, mixedRect.height)
        : { data: mixed, width: mixedRect.width, height: mixedRect.height };
      putImage = image;
      putX = mixedRect.x;
      putY = mixedRect.y;
    }

    if (putImage) {
      native.putImageData(putImage, putX, putY);
    }
    const nextPointCount = input.points.length;
    const savedPoints = new Array<{ x: number; y: number }>(nextPointCount);
    for (let i = 0; i < nextPointCount; i += 1) {
      const point = input.points[i]!;
      savedPoints[i] = { x: point.x, y: point.y };
    }
    remember({
      key: input.incrementalKey,
      transform,
      rect: mixedRect,
      data: mixed,
      imageData: image,
      points: savedPoints,
    });
    paintStudioOilRibbonCarrierOverlay(context, input, true);
    return { wetIntoWetApplied: true, usedLiveDestination: true, hitPass: false };
  } catch {
    caches.delete(input.incrementalKey);
    return paintStudioOilRibbonCarrier(context, input);
  }
}
