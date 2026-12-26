/**
 * Contract types, profile constants, polygon winding, and convex-hull geometry
 * primitives for the specialist connected-ribbon brush carrier.
 */

import type { StudioBrushTipAlphaMap } from "../brush/studio-brush-tip-stamp";

export const STUDIO_COMPETITOR_SPECIALTY_RIBBON_CARRIER_VERSION =
  "competitor-specialty-ribbon-carrier-v1" as const;
export const STUDIO_COMPETITOR_SPECIALTY_RIBBON_MAX_STATIONS = 1_048_576;
export const STUDIO_COMPETITOR_SPECIALTY_RIBBON_MAX_CONTOURS = 1_048_576;

export const STUDIO_COMPETITOR_SPECIALTY_RIBBON_CATALOG_IDS = Object.freeze([
  "hard-airbrush",
  "erodible-pencil",
  "paint-tube",
  "tangent-normal-brush",
] as const);

export type StudioCompetitorSpecialtyRibbonCatalogId =
  (typeof STUDIO_COMPETITOR_SPECIALTY_RIBBON_CATALOG_IDS)[number];

export type StudioCompetitorSpecialtyRibbonSemanticProfile =
  | "hard-airbrush-envelope"
  | "progressive-erodible-tip"
  | "extruded-paint-bead"
  | "tangent-normal-vector";

export type StudioCompetitorSpecialtyRibbonContourRole =
  | "body"
  | "highlight"
  | "shadow";

export interface StudioCompetitorSpecialtyRibbonContourStyle {
  readonly role: StudioCompetitorSpecialtyRibbonContourRole;
  readonly color: string;
  readonly alphaMultiplier: number;
}

export interface StudioCompetitorSpecialtyRibbonPolygon {
  readonly kind: "competitor-specialty-ribbon-polygon";
  readonly version: typeof STUDIO_COMPETITOR_SPECIALTY_RIBBON_CARRIER_VERSION;
  readonly role: "stroke-union";
  readonly semanticProfile: StudioCompetitorSpecialtyRibbonSemanticProfile;
  /**
   * Quantized `[x0,y0,x1,y1,…]` contours. Paint-tube grooves use opposite winding so Canvas and
   * SVG cut them from the outer bead without introducing transparent circular stamps.
   */
  readonly polygons: readonly (readonly number[])[];
  /** Present only when each contour is intentionally painted as a separate relief layer. */
  readonly contourStyles?: readonly StudioCompetitorSpecialtyRibbonContourStyle[];
}

export interface StudioCompetitorSpecialtyRibbonSourceMark {
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  readonly alpha: number;
  readonly color: string;
  readonly texture?: Readonly<{
    readonly kind: "alpha-map";
    readonly alphaMap: StudioBrushTipAlphaMap;
  }>;
  readonly falloff?: Readonly<{
    readonly kind: "analytic-radial";
    readonly exponent: number;
  }>;
}

export interface StudioCompetitorSpecialtyRibbonCoverageMark
  extends Omit<
    StudioCompetitorSpecialtyRibbonSourceMark,
    "falloff" | "texture"
  > {
  readonly ribbon: StudioCompetitorSpecialtyRibbonPolygon;
}

export type StudioCompetitorSpecialtyRibbonPlanResult =
  | Readonly<{
      readonly applied: true;
      readonly catalogId: StudioCompetitorSpecialtyRibbonCatalogId;
      readonly semanticProfile: StudioCompetitorSpecialtyRibbonSemanticProfile;
      readonly marks: readonly StudioCompetitorSpecialtyRibbonCoverageMark[];
    }>
  | Readonly<{
      readonly applied: false;
      readonly reason:
        | "contour-budget"
        | "ineligible-material"
        | "invalid-geometry"
        | "mark-dab-mismatch"
        | "station-budget";
      readonly marks: readonly StudioCompetitorSpecialtyRibbonSourceMark[];
    }>;

export interface SpecialtyProfile {
  readonly semanticProfile: StudioCompetitorSpecialtyRibbonSemanticProfile;
  readonly spanScale: number;
  readonly tapLengthRatio: number;
  readonly contourCount: number;
}

export interface StationGeometry {
  readonly x: number;
  readonly y: number;
  readonly tangentX: number;
  readonly tangentY: number;
  readonly normalX: number;
  readonly normalY: number;
  readonly halfSpan: number;
  readonly stationIndex: number;
  readonly directionDegrees: number;
  readonly distanceFromStrokeStart: number;
  readonly contactLoadFromStrokeStart: number;
  readonly contactFactor: number;
  readonly wearScale: number;
}

export const SPECIALTY_RIBBON_PROFILE_BY_ID: Readonly<
  Record<StudioCompetitorSpecialtyRibbonCatalogId, SpecialtyProfile>
> = Object.freeze({
  "hard-airbrush": Object.freeze({
    semanticProfile: "hard-airbrush-envelope",
    spanScale: 1,
    tapLengthRatio: 0.48,
    contourCount: 1,
  }),
  "erodible-pencil": Object.freeze({
    semanticProfile: "progressive-erodible-tip",
    spanScale: 1,
    tapLengthRatio: 0.52,
    contourCount: 1,
  }),
  "paint-tube": Object.freeze({
    semanticProfile: "extruded-paint-bead",
    spanScale: 1.08,
    tapLengthRatio: 0.52,
    contourCount: 3,
  }),
  "tangent-normal-brush": Object.freeze({
    semanticProfile: "tangent-normal-vector",
    spanScale: 1,
    tapLengthRatio: 0.46,
    contourCount: 1,
  }),
});

export const SPECIALTY_RIBBON_ELIGIBLE_ID_SET = new Set<string>(
  STUDIO_COMPETITOR_SPECIALTY_RIBBON_CATALOG_IDS,
);
const COORDINATE_LIMIT = 1_000_000_000;
const GEOMETRY_QUANTIZATION = 10_000;
export const SPECIALTY_RIBBON_POINT_EPSILON = 1e-6;
export const SPECIALTY_RIBBON_TAU = Math.PI * 2;

export function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function quantizeCoordinate(value: number): number {
  return Math.round(
    clampNumber(finiteNumber(value, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT)
      * GEOMETRY_QUANTIZATION,
  ) / GEOMETRY_QUANTIZATION;
}

function signedArea(points: readonly number[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 2) {
    const next = (index + 2) % points.length;
    area += points[index]! * points[next + 1]!
      - points[next]! * points[index + 1]!;
  }
  return area / 2;
}

export function withWinding(
  points: readonly number[],
  winding: "counter-clockwise" | "clockwise",
): readonly number[] {
  const quantized = points.map(quantizeCoordinate);
  const clockwise = signedArea(quantized) < 0;
  if (
    (winding === "clockwise" && clockwise)
    || (winding === "counter-clockwise" && !clockwise)
  ) {
    return Object.freeze(quantized);
  }
  const reversed: number[] = [];
  for (let index = quantized.length - 2; index >= 0; index -= 2) {
    reversed.push(quantized[index]!, quantized[index + 1]!);
  }
  return Object.freeze(reversed);
}

export function convexHull(
  coordinates: readonly (readonly [number, number])[],
): readonly number[] {
  const points = coordinates
    .map(([x, y]) => Object.freeze([quantizeCoordinate(x), quantizeCoordinate(y)] as const))
    .filter(([x, y], index, candidates) => (
      candidates.findIndex(([candidateX, candidateY]) => (
        candidateX === x && candidateY === y
      )) === index
    ))
    .sort(([leftX, leftY], [rightX, rightY]) => (
      leftX === rightX ? leftY - rightY : leftX - rightX
    ));
  if (points.length < 3) return Object.freeze([]);
  const cross = (
    origin: readonly [number, number],
    first: readonly [number, number],
    second: readonly [number, number],
  ) => (
    (first[0] - origin[0]) * (second[1] - origin[1])
    - (first[1] - origin[1]) * (second[0] - origin[0])
  );
  const lower: Array<readonly [number, number]> = [];
  for (const point of points) {
    while (
      lower.length >= 2
      && cross(lower.at(-2)!, lower.at(-1)!, point) <= SPECIALTY_RIBBON_POINT_EPSILON
    ) lower.pop();
    lower.push(point);
  }
  const upper: Array<readonly [number, number]> = [];
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index]!;
    while (
      upper.length >= 2
      && cross(upper.at(-2)!, upper.at(-1)!, point) <= SPECIALTY_RIBBON_POINT_EPSILON
    ) upper.pop();
    upper.push(point);
  }
  return withWinding(
    [...lower.slice(0, -1), ...upper.slice(0, -1)]
      .flatMap(([x, y]) => [x, y]),
    "counter-clockwise",
  );
}
