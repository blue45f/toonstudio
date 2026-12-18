import type { StudioWetRibbonCarrierBatch, StudioWetRibbonPolygon } from "./studio-wet-ribbon-carrier";

const COORDINATE_LIMIT = 1_000_000;
const GEOMETRY_QUANTIZATION = 10_000;
const POINT_EPSILON = 1e-6;

function quantizeCoord(value: number): number {
  return Math.round(
    Math.min(COORDINATE_LIMIT, Math.max(-COORDINATE_LIMIT, value)) * GEOMETRY_QUANTIZATION,
  ) / GEOMETRY_QUANTIZATION;
}

function freezeContourPolygon(points: readonly number[]): StudioWetRibbonPolygon {
  return Object.freeze({ points: Object.freeze(points.map(quantizeCoord)) });
}

export interface StudioWetRibbonPathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

/**
 * Number of interior polygonal vertices inserted along each semicircular end-cap of a flat
 * continuous wash strip (6 chords across 180°, < 0.9px sagitta at 52px wash width).
 */
export const STUDIO_WET_RIBBON_ROUNDED_CAP_INTERIOR_POINTS = 5;

function roundedStripCapInteriorPoints(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  outwardX: number,
  outwardY: number,
): readonly number[] {
  const centerX = (fromX + toX) * 0.5;
  const centerY = (fromY + toY) * 0.5;
  const vx = fromX - centerX;
  const vy = fromY - centerY;
  const radius = Math.hypot(vx, vy);
  const outwardLength = Math.hypot(outwardX, outwardY);
  if (radius <= POINT_EPSILON || outwardLength <= POINT_EPSILON) return [];
  const ox = outwardX / outwardLength;
  const oy = outwardY / outwardLength;
  const interior: number[] = [];
  const segments = STUDIO_WET_RIBBON_ROUNDED_CAP_INTERIOR_POINTS + 1;
  for (let step = 1; step < segments; step += 1) {
    const theta = (step / segments) * Math.PI;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    interior.push(
      centerX + vx * cosTheta + ox * radius * sinTheta,
      centerY + vy * cosTheta + oy * radius * sinTheta,
    );
  }
  return interior;
}

/** Joins adjacent segment quads into one continuous strip with smooth semicircular end-caps. */
function buildContinuousBatchContours(
  polygons: readonly StudioWetRibbonPolygon[],
): readonly StudioWetRibbonPolygon[] {
  const contours: StudioWetRibbonPolygon[] = [];
  let leftBoundary: number[] | null = null;
  let rightBoundary: number[] | null = null;
  let startSection: readonly number[] | null = null;
  let endSection: readonly number[] | null = null;
  let startDirection: readonly [number, number] | null = null;
  let previousDirection: readonly [number, number] | null = null;

  const flush = () => {
    if (!leftBoundary || !rightBoundary || !startSection || !endSection || !startDirection || !previousDirection) return;
    const joined = [...leftBoundary];
    if (endSection.length === 4) {
      joined.push(...roundedStripCapInteriorPoints(endSection[0]!, endSection[1]!, endSection[2]!, endSection[3]!, previousDirection[0], previousDirection[1]));
    }
    joined.push(...endSection.slice(2));
    for (let sourceIndex = rightBoundary.length - 4; sourceIndex >= 0; sourceIndex -= 2) {
      joined.push(rightBoundary[sourceIndex]!, rightBoundary[sourceIndex + 1]!);
    }
    if (startSection.length === 4) {
      joined.push(...roundedStripCapInteriorPoints(startSection[2]!, startSection[3]!, startSection[0]!, startSection[1]!, -startDirection[0], -startDirection[1]));
    } else {
      for (let sourceIndex = startSection.length - 4; sourceIndex >= 2; sourceIndex -= 2) {
        joined.push(startSection[sourceIndex]!, startSection[sourceIndex + 1]!);
      }
    }
    contours.push(freezeContourPolygon(joined));
    leftBoundary = null;
    rightBoundary = null;
    startSection = null;
    endSection = null;
    startDirection = null;
    previousDirection = null;
  };

  for (const plannedPolygon of polygons) {
    const strip = plannedPolygon.strip;
    if (!strip) {
      flush();
      contours.push(plannedPolygon);
      continue;
    }
    const direction = [strip.directionX, strip.directionY] as const;
    const currentLeftBoundary = leftBoundary;
    const currentRightBoundary = rightBoundary;
    const connects = currentLeftBoundary !== null
      && currentRightBoundary !== null
      && endSection !== null
      && previousDirection !== null
      && previousDirection[0] * direction[0] + previousDirection[1] * direction[1] > 0
      && endSection.length === strip.startSection.length
      && endSection.every((coordinate, index) => coordinate === strip.startSection[index]);
    if (!connects) {
      flush();
      startSection = strip.startSection;
      endSection = strip.endSection;
      leftBoundary = [strip.startSection[0]!, strip.startSection[1]!, strip.endSection[0]!, strip.endSection[1]!];
      rightBoundary = [strip.startSection.at(-2)!, strip.startSection.at(-1)!, strip.endSection.at(-2)!, strip.endSection.at(-1)!];
      startDirection = direction;
      previousDirection = direction;
      continue;
    }
    currentLeftBoundary.push(strip.endSection[0]!, strip.endSection[1]!);
    currentRightBoundary.push(strip.endSection.at(-2)!, strip.endSection.at(-1)!);
    endSection = strip.endSection;
    previousDirection = direction;
  }
  flush();
  return Object.freeze(contours);
}

interface ContourCacheEntry {
  readonly sources: readonly StudioWetRibbonPolygon[];
  readonly contours: readonly StudioWetRibbonPolygon[];
  readonly coordinateCount: number;
}

const CONTOUR_CACHE = new Map<readonly StudioWetRibbonPolygon[], ContourCacheEntry>();
const CONTOUR_CACHE_MAX_ENTRIES = 512;
const CONTOUR_CACHE_MAX_COORDINATES = 1_048_576;
let cachedContourCoordinates = 0;

export function studioWetRibbonPolygonSourcesAreImmutable(polygons: readonly StudioWetRibbonPolygon[]): boolean {
  return polygons.every((source) => (
    Object.isFrozen(source) && Object.isFrozen(source.points)
    && (!source.strip || (Object.isFrozen(source.strip) && Object.isFrozen(source.strip.startSection) && Object.isFrozen(source.strip.endSection)))
  ));
}

export function studioWetRibbonContinuousContours(polygons: readonly StudioWetRibbonPolygon[]): readonly StudioWetRibbonPolygon[] {
  const cached = CONTOUR_CACHE.get(polygons);
  if (cached) {
    CONTOUR_CACHE.delete(polygons);
    if (cached.sources.length === polygons.length && cached.sources.every((source, index) => source === polygons[index])) {
      CONTOUR_CACHE.set(polygons, cached);
      return cached.contours;
    }
    cachedContourCoordinates -= cached.coordinateCount;
  }
  const contours = buildContinuousBatchContours(polygons);
  if (!studioWetRibbonPolygonSourcesAreImmutable(polygons)) return contours;
  const coordinateCount = contours.reduce((count, contour) => count + contour.points.length, 0)
    + polygons.reduce((count, poly) => count + poly.points.length + (poly.strip?.startSection.length ?? 0) + (poly.strip?.endSection.length ?? 0), 0);
  if (coordinateCount > CONTOUR_CACHE_MAX_COORDINATES) return contours;
  CONTOUR_CACHE.set(polygons, { sources: [...polygons], contours, coordinateCount });
  cachedContourCoordinates += coordinateCount;
  while (CONTOUR_CACHE.size > CONTOUR_CACHE_MAX_ENTRIES || cachedContourCoordinates > CONTOUR_CACHE_MAX_COORDINATES) {
    const oldest = CONTOUR_CACHE.entries().next().value;
    if (!oldest) break;
    CONTOUR_CACHE.delete(oldest[0]);
    cachedContourCoordinates -= oldest[1].coordinateCount;
  }
  return contours;
}

/** Canvas and test adapters trace the exact continuous contours shared with SVG. */
export function traceStudioWetRibbonCarrierBatch(
  sink: StudioWetRibbonPathSink,
  batch: StudioWetRibbonCarrierBatch,
): void {
  traceStudioWetRibbonContours(sink, studioWetRibbonContinuousContours(batch.polygons));
}

export function traceStudioWetRibbonContours(
  sink: StudioWetRibbonPathSink,
  contours: readonly StudioWetRibbonPolygon[],
): void {
  for (const plannedPolygon of contours) {
    const points = plannedPolygon.points;
    const firstX = points[0];
    const firstY = points[1];
    if (firstX === undefined || firstY === undefined) continue;
    sink.moveTo(firstX, firstY);
    for (let index = 2; index < points.length; index += 2) {
      const x = points[index];
      const y = points[index + 1];
      if (x === undefined || y === undefined) break;
      sink.lineTo(x, y);
    }
    sink.closePath();
  }
}

function formatPathNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  return Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}

/** SVG serializes the same continuous, quantized contours consumed by the Canvas path sink. */
export function studioWetRibbonCarrierBatchPathData(batch: StudioWetRibbonCarrierBatch): string {
  return studioWetRibbonContinuousContours(batch.polygons).map((plannedPolygon) => {
    const points = plannedPolygon.points;
    const firstX = points[0];
    const firstY = points[1];
    if (firstX === undefined || firstY === undefined) return "";
    let path = `M${formatPathNumber(firstX)} ${formatPathNumber(firstY)}`;
    for (let index = 2; index < points.length; index += 2) {
      const x = points[index];
      const y = points[index + 1];
      if (x === undefined || y === undefined) break;
      path += `L${formatPathNumber(x)} ${formatPathNumber(y)}`;
    }
    return `${path}Z`;
  }).join("");
}
