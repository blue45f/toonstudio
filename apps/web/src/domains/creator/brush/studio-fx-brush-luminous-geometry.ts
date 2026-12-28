/**
 * Luminous ribbon pass geometry planner and path tracer for neon, glow, and soft-glow brushes.
 */

import type {
  StudioFxPressurePathPlan,
  StudioFxPressurePathSegment,
} from "./studio-fx-brush-pressure-path";
import {
  POINT_EPS,
  TAU,
  clamp,
  finiteNumber,
} from "./studio-fx-brush-sampling";
import {
  isWasmHotpathAcceleratorReady,
  tryWasmLuminousBodyPolygon,
  tryWasmLuminousExtrudeSections,
} from "../wasm64/runtime-bridge/studio-wasm64-drawing-hotpath-accelerators";

export type StudioFxLuminousBrushId = "neon" | "glow" | "soft-glow";

/**
 * Luminous colour is accumulated with premultiplied source-over rather than raw additive RGB.
 */
export const STUDIO_FX_LUMINOUS_COMPOSITE_OPERATION = "source-over" as const;

export type StudioFxLuminousRibbonRole =
  | "body"
  | "join"
  | "start-cap"
  | "end-cap";

export interface StudioFxLuminousRibbonPolygon {
  /**
   * Clockwise/counter-clockwise is normalised across every polygon. A non-zero compound fill
   * therefore behaves as a geometric union even when the centreline retraces or crosses itself.
   */
  readonly points: readonly number[];
  readonly role: StudioFxLuminousRibbonRole;
}

export interface StudioFxLuminousRibbonPassPlan {
  readonly kind: "studio-fx-luminous-ribbon-pass";
  readonly version: "studio-fx-luminous-ribbon-v1";
  readonly brushId: StudioFxLuminousBrushId;
  readonly coverageOperation: "stroke-local-single-fill";
  readonly compositeOperation: typeof STUDIO_FX_LUMINOUS_COMPOSITE_OPERATION;
  readonly fillRule: "nonzero";
  readonly cap: "round";
  readonly sourceSegmentCount: number;
  readonly flattenedSegmentCount: number;
  readonly capped: boolean;
  readonly passWidthScale: number;
  readonly luminousCore: boolean;
  /** Complete pass alpha, including the pressure response. */
  readonly opacity: number;
  readonly polygons: readonly StudioFxLuminousRibbonPolygon[];
}

export interface StudioFxLuminousRibbonPathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

/**
 * Packed flat section stride in `FxLuminousPlanState.sectionData`:
 * `[fromX, fromY, toX, toY, fromRadius, toRadius, length]`.
 */
const FX_SECTION_STRIDE = 7;

export interface FxLuminousPlanState {
  sectionData: Float64Array;
  sectionCount: number;
  readonly polygons: StudioFxLuminousRibbonPolygon[];
  openRunStart: number;
  bodyJoinCount: number;
  capped: boolean;
  weightedOpacity: number;
  totalLength: number;
}

export interface FxLuminousPassConfig {
  readonly baseWidth: number;
  readonly passWidthScale: number;
  readonly passOpacity: number;
  readonly luminousCore: boolean;
}

const FX_LUMINOUS_RIBBON_VERSION =
  "studio-fx-luminous-ribbon-v1" as const;
const FX_LUMINOUS_MAX_FLATTENED_SEGMENTS = 262_144;
const FX_LUMINOUS_MAX_SUBDIVISIONS = 16;
const FX_LUMINOUS_ROUND_STEPS = 24;
const FX_LUMINOUS_QUANTIZE_SCALE = 10_000;
const POINT_EPS_SQ = POINT_EPS * POINT_EPS;

function fastHypot2(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const s = dx * dx + dy * dy;
  return s > 1e-300 && s < 1e300 ? Math.sqrt(s) : Math.hypot(dx, dy);
}

function quantizeFxLuminous(value: number): number {
  const result = Math.round(value * FX_LUMINOUS_QUANTIZE_SCALE)
    / FX_LUMINOUS_QUANTIZE_SCALE;
  return result === 0 ? 0 : result;
}

let pointScratchX = 0;
let pointScratchY = 0;

function fxLuminousPointAtToScratch(
  segment: StudioFxPressurePathSegment,
  progress: number,
): void {
  const amount = clamp(progress, 0, 1);
  const inverse = 1 - amount;
  if (segment.command === "cubic") {
    const inv2 = inverse * inverse;
    const inv3 = inv2 * inverse;
    const amt2 = amount * amount;
    const amt3 = amt2 * amount;
    const c1 = 3 * inv2 * amount;
    const c2 = 3 * inverse * amt2;
    pointScratchX = inv3 * segment.moveX
      + c1 * segment.control1X
      + c2 * segment.control2X
      + amt3 * segment.endX;
    pointScratchY = inv3 * segment.moveY
      + c1 * segment.control1Y
      + c2 * segment.control2Y
      + amt3 * segment.endY;
    return;
  }
  if (segment.command === "quadratic") {
    const inv2 = inverse * inverse;
    const c1 = 2 * inverse * amount;
    const amt2 = amount * amount;
    pointScratchX = inv2 * segment.moveX
      + c1 * segment.controlX
      + amt2 * segment.endX;
    pointScratchY = inv2 * segment.moveY
      + c1 * segment.controlY
      + amt2 * segment.endY;
    return;
  }
  pointScratchX = segment.moveX + (segment.endX - segment.moveX) * amount;
  pointScratchY = segment.moveY + (segment.endY - segment.moveY) * amount;
}

function fxLuminousPointLineDistanceCoords(
  px: number,
  py: number,
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  dx: number,
  dy: number,
  length: number,
): number {
  if (length <= POINT_EPS) {
    return fastHypot2(px - sx, py - sy);
  }
  return Math.abs(
    dy * px
    - dx * py
    + ex * sy
    - ey * sx,
  ) / length;
}

function fxLuminousSubdivisionCount(
  segment: StudioFxPressurePathSegment,
  passWidth: number,
): number {
  if (segment.command === "line") return 1;
  const sx = segment.moveX;
  const sy = segment.moveY;
  const ex = segment.endX;
  const ey = segment.endY;
  const dx = ex - sx;
  const dy = ey - sy;
  const length = fastHypot2(dx, dy);
  const flatness = segment.command === "cubic"
    ? Math.max(
        fxLuminousPointLineDistanceCoords(
          segment.control1X,
          segment.control1Y,
          sx,
          sy,
          ex,
          ey,
          dx,
          dy,
          length,
        ),
        fxLuminousPointLineDistanceCoords(
          segment.control2X,
          segment.control2Y,
          sx,
          sy,
          ex,
          ey,
          dx,
          dy,
          length,
        ),
      )
    : fxLuminousPointLineDistanceCoords(
        segment.controlX,
        segment.controlY,
        sx,
        sy,
        ex,
        ey,
        dx,
        dy,
        length,
      );
  const tolerance = clamp(passWidth * 0.025, 0.1, 0.55);
  if (!Number.isFinite(flatness) || flatness <= tolerance) return 1;
  return clamp(
    2 ** Math.ceil(Math.log2(Math.sqrt(flatness / tolerance))),
    1,
    FX_LUMINOUS_MAX_SUBDIVISIONS,
  );
}

function fxLuminousSameCoords(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  if (ax === bx && ay === by) return true;
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy <= POINT_EPS_SQ;
}

export function resolveFxLuminousHaloWeight(
  passWidthScale: number,
  luminousCore: boolean,
): number {
  return luminousCore
    ? 0
    : clamp((finiteNumber(passWidthScale, 1) - 0.8) / 3.4, 0, 1);
}

let batchResponseWidthsScratch = new Float64Array(64);
let batchResponseOpacitiesScratch = new Float64Array(64);

function populateBatchSegmentResponses(
  pressurePath: StudioFxPressurePathPlan,
  passWidthScale: number,
  luminousCore: boolean,
): number {
  const segments = pressurePath.segments;
  const count = segments.length;
  if (batchResponseWidthsScratch.length < count) {
    let nextCap = Math.max(64, batchResponseWidthsScratch.length * 2);
    while (nextCap < count) nextCap *= 2;
    batchResponseWidthsScratch = new Float64Array(nextCap);
    batchResponseOpacitiesScratch = new Float64Array(nextCap);
  }
  const haloWeight = resolveFxLuminousHaloWeight(passWidthScale, luminousCore);
  for (let i = 0; i < count; i += 1) {
    const seg = segments[i]!;
    batchResponseWidthsScratch[i] =
      seg.widthScale + (seg.haloScale - seg.widthScale) * haloWeight;
    batchResponseOpacitiesScratch[i] = luminousCore
      ? Math.sqrt(seg.opacityScale)
      : seg.opacityScale;
  }
  return count;
}

export function createFxLuminousPlanState(initialSectionCapacity = 16): FxLuminousPlanState {
  return {
    sectionData: new Float64Array(Math.max(4, initialSectionCapacity) * FX_SECTION_STRIDE),
    sectionCount: 0,
    polygons: [],
    openRunStart: 0,
    bodyJoinCount: 0,
    capped: false,
    weightedOpacity: 0,
    totalLength: 0,
  };
}

function pushFxLuminousSection(
  state: FxLuminousPlanState,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fromRadius: number,
  toRadius: number,
  length: number,
): void {
  const index = state.sectionCount;
  const neededFloats = (index + 1) * FX_SECTION_STRIDE;
  let data = state.sectionData;
  if (data.length < neededFloats) {
    let nextFloats = Math.max(64 * FX_SECTION_STRIDE, data.length * 2);
    while (nextFloats < neededFloats) nextFloats *= 2;
    const grown = new Float64Array(nextFloats);
    grown.set(data.subarray(0, index * FX_SECTION_STRIDE));
    data = grown;
    state.sectionData = grown;
  }
  const base = index * FX_SECTION_STRIDE;
  data[base] = fromX;
  data[base + 1] = fromY;
  data[base + 2] = toX;
  data[base + 3] = toY;
  data[base + 4] = fromRadius;
  data[base + 5] = toRadius;
  data[base + 6] = length;
  state.sectionCount = index + 1;
}

export function appendFxLuminousSections(
  state: FxLuminousPlanState,
  pressurePath: StudioFxPressurePathPlan,
  passWidth: number,
  responseWidths: ArrayLike<number>,
  responseOpacities: ArrayLike<number>,
  fromSegmentIndex: number,
  toSegmentIndex: number,
): void {
  const segments = pressurePath.segments;
  const segCount = segments.length;
  const halfPassWidth = passWidth * 0.5;
  for (
    let segmentIndex = fromSegmentIndex;
    segmentIndex < toSegmentIndex;
    segmentIndex += 1
  ) {
    const segment = segments[segmentIndex]!;
    const subdivisions = fxLuminousSubdivisionCount(segment, passWidth);
    const curW = responseWidths[segmentIndex]!;
    const curO = responseOpacities[segmentIndex]!;

    let fromWidthScale = curW;
    let fromOpacityScale = curO;
    if (segmentIndex > 0) {
      const prevSeg = segments[segmentIndex - 1]!;
      if (fxLuminousSameCoords(prevSeg.endX, prevSeg.endY, segment.moveX, segment.moveY)) {
        fromWidthScale = (curW + responseWidths[segmentIndex - 1]!) * 0.5;
        fromOpacityScale = (curO + responseOpacities[segmentIndex - 1]!) * 0.5;
      }
    }

    let toWidthScale = curW;
    let toOpacityScale = curO;
    if (segmentIndex + 1 < segCount) {
      const nextSeg = segments[segmentIndex + 1]!;
      if (fxLuminousSameCoords(segment.endX, segment.endY, nextSeg.moveX, nextSeg.moveY)) {
        toWidthScale = (curW + responseWidths[segmentIndex + 1]!) * 0.5;
        toOpacityScale = (curO + responseOpacities[segmentIndex + 1]!) * 0.5;
      }
    }

    const deltaWidthScale = toWidthScale - fromWidthScale;
    const deltaOpacityScale = toOpacityScale - fromOpacityScale;
    fxLuminousPointAtToScratch(segment, 0);
    let nextFromX = pointScratchX;
    let nextFromY = pointScratchY;

    for (let subdivision = 0; subdivision < subdivisions; subdivision += 1) {
      if (state.sectionCount >= FX_LUMINOUS_MAX_FLATTENED_SEGMENTS) {
        state.capped = true;
        return;
      }
      const fromProgress = subdivision / subdivisions;
      const toProgress = (subdivision + 1) / subdivisions;
      const fromX = nextFromX;
      const fromY = nextFromY;
      fxLuminousPointAtToScratch(segment, toProgress);
      const toX = pointScratchX;
      const toY = pointScratchY;
      nextFromX = toX;
      nextFromY = toY;

      if (fromX === toX && fromY === toY) continue;
      const segDx = toX - fromX;
      const segDy = toY - fromY;
      if (segDx * segDx + segDy * segDy <= POINT_EPS_SQ) continue;
      const length = fastHypot2(segDx, segDy);
      if (length <= POINT_EPS) continue;

      const fromResponseWidth = fromWidthScale + deltaWidthScale * fromProgress;
      const toResponseWidth = fromWidthScale + deltaWidthScale * toProgress;
      const midpointProgress = (fromProgress + toProgress) * 0.5;
      const opacityScale = clamp(
        fromOpacityScale + deltaOpacityScale * midpointProgress,
        0,
        4,
      );
      pushFxLuminousSection(
        state,
        fromX,
        fromY,
        toX,
        toY,
        clamp(halfPassWidth * fromResponseWidth, 0.25, 2048),
        clamp(halfPassWidth * toResponseWidth, 0.25, 2048),
        length,
      );
      state.weightedOpacity += opacityScale * length;
      state.totalLength += length;
    }
  }
}

const FX_LUMINOUS_ROUND_COS = new Float64Array(FX_LUMINOUS_ROUND_STEPS);
const FX_LUMINOUS_ROUND_SIN = new Float64Array(FX_LUMINOUS_ROUND_STEPS);
for (let step = 0; step < FX_LUMINOUS_ROUND_STEPS; step += 1) {
  const angle = TAU * step / FX_LUMINOUS_ROUND_STEPS;
  FX_LUMINOUS_ROUND_COS[step] = Math.cos(angle);
  FX_LUMINOUS_ROUND_SIN[step] = Math.sin(angle);
}

let luminousBatchedSectionsScratch = new Float32Array(0);

function fxLuminousPolygonSignedArea(points: readonly number[]): number {
  const len = points.length;
  if (len < 6) return 0;
  let area = 0;
  for (let index = 0; index + 3 < len; index += 2) {
    area += points[index]! * points[index + 3]!
      - points[index + 2]! * points[index + 1]!;
  }
  area += points[len - 2]! * points[1]! - points[0]! * points[len - 1]!;
  return area * 0.5;
}

function normalizeWindingInPlace(
  points: number[],
  freeze: boolean,
): readonly number[] {
  if (fxLuminousPolygonSignedArea(points) < 0) {
    let left = 0;
    let right = points.length - 2;
    while (left < right) {
      const lx = points[left]!;
      const ly = points[left + 1]!;
      points[left] = points[right]!;
      points[left + 1] = points[right + 1]!;
      points[right] = lx;
      points[right + 1] = ly;
      left += 2;
      right -= 2;
    }
  }
  return freeze ? Object.freeze(points) : points;
}

function fxLuminousBodyPolygonCoords(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fromRadius: number,
  toRadius: number,
  length: number,
  wasmReady: boolean,
  freeze: boolean,
): readonly number[] {
  if (wasmReady) {
    const accelerated = tryWasmLuminousBodyPolygon(
      fromX,
      fromY,
      fromRadius,
      toX,
      toY,
      toRadius,
    );
    if (accelerated) return accelerated;
  }
  const dx = toX - fromX;
  const dy = toY - fromY;
  const invLen = 1 / length;
  const normalX = -dy * invLen;
  const normalY = dx * invLen;
  const r0x = normalX * fromRadius;
  const r0y = normalY * fromRadius;
  const r1x = normalX * toRadius;
  const r1y = normalY * toRadius;
  const points = [
    quantizeFxLuminous(fromX - r0x),
    quantizeFxLuminous(fromY - r0y),
    quantizeFxLuminous(toX - r1x),
    quantizeFxLuminous(toY - r1y),
    quantizeFxLuminous(toX + r1x),
    quantizeFxLuminous(toY + r1y),
    quantizeFxLuminous(fromX + r0x),
    quantizeFxLuminous(fromY + r0y),
  ];
  return normalizeWindingInPlace(points, freeze);
}

function fxLuminousRoundPolygonCoords(
  cx: number,
  cy: number,
  radius: number,
  _wasmReady: boolean,
  freeze: boolean,
): readonly number[] {
  const points = new Array<number>(FX_LUMINOUS_ROUND_STEPS * 2);
  for (let step = 0; step < FX_LUMINOUS_ROUND_STEPS; step += 1) {
    const offset = step * 2;
    points[offset] = quantizeFxLuminous(cx + FX_LUMINOUS_ROUND_COS[step]! * radius);
    points[offset + 1] = quantizeFxLuminous(cy + FX_LUMINOUS_ROUND_SIN[step]! * radius);
  }
  if (radius >= 0.01) {
    return freeze ? Object.freeze(points) : points;
  }
  return normalizeWindingInPlace(points, freeze);
}

function makePolygon(
  points: readonly number[],
  role: StudioFxLuminousRibbonRole,
  freeze: boolean,
): StudioFxLuminousRibbonPolygon {
  const poly: StudioFxLuminousRibbonPolygon = { points, role };
  return freeze ? Object.freeze(poly) : poly;
}

function pushFxLuminousRunCaps(
  polygons: StudioFxLuminousRibbonPolygon[],
  sectionData: Float64Array,
  firstIndex: number,
  lastIndex: number,
  wasmReady: boolean,
  freeze: boolean,
): void {
  const firstBase = firstIndex * FX_SECTION_STRIDE;
  const lastBase = lastIndex * FX_SECTION_STRIDE;
  polygons.push(
    makePolygon(
      fxLuminousRoundPolygonCoords(
        sectionData[firstBase]!,
        sectionData[firstBase + 1]!,
        sectionData[firstBase + 4]!,
        wasmReady,
        freeze,
      ),
      "start-cap",
      freeze,
    ),
    makePolygon(
      fxLuminousRoundPolygonCoords(
        sectionData[lastBase + 2]!,
        sectionData[lastBase + 3]!,
        sectionData[lastBase + 5]!,
        wasmReady,
        freeze,
      ),
      "end-cap",
      freeze,
    ),
  );
}

export function appendFxLuminousRunPolygons(
  state: FxLuminousPlanState,
  fromSectionIndex: number,
  freezePolygons = true,
): void {
  const { polygons, sectionData, sectionCount } = state;
  polygons.length = state.bodyJoinCount;
  const remaining = sectionCount - fromSectionIndex;
  const wasmReady = remaining > 0 && isWasmHotpathAcceleratorReady();
  let batchedBodies: readonly (readonly number[])[] | null = null;
  if (wasmReady) {
    const neededFloats = remaining * 6;
    if (luminousBatchedSectionsScratch.length < neededFloats) {
      luminousBatchedSectionsScratch = new Float32Array(
        Math.max(96, luminousBatchedSectionsScratch.length * 2, neededFloats),
      );
    }
    const batchedSections = luminousBatchedSectionsScratch.subarray(0, neededFloats);
    for (let index = fromSectionIndex; index < sectionCount; index += 1) {
      const base = index * FX_SECTION_STRIDE;
      const offset = (index - fromSectionIndex) * 6;
      batchedSections[offset] = sectionData[base]!;
      batchedSections[offset + 1] = sectionData[base + 1]!;
      batchedSections[offset + 2] = sectionData[base + 4]!;
      batchedSections[offset + 3] = sectionData[base + 2]!;
      batchedSections[offset + 4] = sectionData[base + 3]!;
      batchedSections[offset + 5] = sectionData[base + 5]!;
    }
    batchedBodies = tryWasmLuminousExtrudeSections(batchedSections);
  }
  for (let index = fromSectionIndex; index < sectionCount; index += 1) {
    const base = index * FX_SECTION_STRIDE;
    const fromX = sectionData[base]!;
    const fromY = sectionData[base + 1]!;
    const toX = sectionData[base + 2]!;
    const toY = sectionData[base + 3]!;
    const fromRadius = sectionData[base + 4]!;
    const toRadius = sectionData[base + 5]!;
    const length = sectionData[base + 6]!;

    if (index > 0) {
      const prevBase = (index - 1) * FX_SECTION_STRIDE;
      const prevToX = sectionData[prevBase + 2]!;
      const prevToY = sectionData[prevBase + 3]!;
      if (!fxLuminousSameCoords(prevToX, prevToY, fromX, fromY)) {
        pushFxLuminousRunCaps(
          polygons,
          sectionData,
          state.openRunStart,
          index - 1,
          wasmReady,
          freezePolygons,
        );
        state.openRunStart = index;
      }
    }
    polygons.push(makePolygon(
      batchedBodies?.[index - fromSectionIndex]
        ?? fxLuminousBodyPolygonCoords(
          fromX,
          fromY,
          toX,
          toY,
          fromRadius,
          toRadius,
          length,
          wasmReady,
          freezePolygons,
        ),
      "body",
      freezePolygons,
    ));
    if (index > 0 && index > state.openRunStart) {
      const prevBase = (index - 1) * FX_SECTION_STRIDE;
      polygons.push(makePolygon(
        fxLuminousRoundPolygonCoords(
          sectionData[prevBase + 2]!,
          sectionData[prevBase + 3]!,
          Math.max(sectionData[prevBase + 5]!, fromRadius),
          wasmReady,
          freezePolygons,
        ),
        "join",
        freezePolygons,
      ));
    }
    state.bodyJoinCount = polygons.length;
  }
  if (sectionCount > 0) {
    pushFxLuminousRunCaps(
      polygons,
      sectionData,
      state.openRunStart,
      sectionCount - 1,
      wasmReady,
      freezePolygons,
    );
  }
}

function fxLuminousPlanWeightedOpacity(state: FxLuminousPlanState): number {
  return state.totalLength <= POINT_EPS
    ? 1
    : state.weightedOpacity / state.totalLength;
}

export function resolveFxLuminousPassConfig(input: {
  readonly baseWidth: unknown;
  readonly passWidthScale: unknown;
  readonly passOpacity: unknown;
  readonly luminousCore?: boolean;
}): FxLuminousPassConfig {
  return {
    baseWidth: clamp(finiteNumber(input.baseWidth, 0), 0, 4096),
    passWidthScale: clamp(finiteNumber(input.passWidthScale, 1), 0.025, 16),
    passOpacity: clamp(finiteNumber(input.passOpacity, 0), 0, 1),
    luminousCore: input.luminousCore === true,
  };
}

export function sealFxLuminousRibbonPassPlan(
  brushId: StudioFxLuminousBrushId,
  pressurePath: StudioFxPressurePathPlan,
  config: FxLuminousPassConfig,
  state: FxLuminousPlanState,
  polygons: readonly StudioFxLuminousRibbonPolygon[],
): StudioFxLuminousRibbonPassPlan {
  return {
    kind: "studio-fx-luminous-ribbon-pass",
    version: FX_LUMINOUS_RIBBON_VERSION,
    brushId,
    coverageOperation: "stroke-local-single-fill",
    compositeOperation: STUDIO_FX_LUMINOUS_COMPOSITE_OPERATION,
    fillRule: "nonzero",
    cap: "round",
    sourceSegmentCount: pressurePath.segments.length,
    flattenedSegmentCount: state.sectionCount,
    capped: state.capped,
    passWidthScale: config.passWidthScale,
    luminousCore: config.luminousCore,
    opacity: clamp(
      config.passOpacity * fxLuminousPlanWeightedOpacity(state),
      0,
      1,
    ),
    polygons,
  };
}

/**
 * Plans one luminous pass as a stroke-local coverage mask.
 */
export function planStudioFxLuminousRibbonPass(input: {
  readonly brushId: StudioFxLuminousBrushId;
  readonly pressurePath: StudioFxPressurePathPlan;
  readonly baseWidth: unknown;
  readonly passWidthScale: unknown;
  readonly passOpacity: unknown;
  readonly luminousCore?: boolean;
}): StudioFxLuminousRibbonPassPlan {
  const config = resolveFxLuminousPassConfig(input);
  const state = createFxLuminousPlanState(Math.max(4, input.pressurePath.segments.length * 2));
  if (config.baseWidth > 0 && input.pressurePath.segments.length > 0) {
    const segCount = populateBatchSegmentResponses(
      input.pressurePath,
      config.passWidthScale,
      config.luminousCore,
    );
    appendFxLuminousSections(
      state,
      input.pressurePath,
      clamp(config.baseWidth * config.passWidthScale, 0.5, 4096),
      batchResponseWidthsScratch,
      batchResponseOpacitiesScratch,
      0,
      segCount,
    );
    appendFxLuminousRunPolygons(state, 0, true);
  }
  return Object.freeze(sealFxLuminousRibbonPassPlan(
    input.brushId,
    input.pressurePath,
    config,
    state,
    Object.freeze(state.polygons),
  ));
}

/**
 * Appends a luminous pass to the caller's current path.
 */
export function traceStudioFxLuminousRibbonPass(
  sink: StudioFxLuminousRibbonPathSink,
  plan: StudioFxLuminousRibbonPassPlan,
): void {
  traceStudioFxLuminousRibbonPassRange(sink, plan, 0, plan.polygons.length);
}

/**
 * Appends polygons `[fromPolygonIndex, toPolygonIndex)` of a luminous pass.
 */
export function traceStudioFxLuminousRibbonPassRange(
  sink: StudioFxLuminousRibbonPathSink,
  plan: StudioFxLuminousRibbonPassPlan,
  fromPolygonIndex: number,
  toPolygonIndex: number,
): void {
  const polygons = plan.polygons;
  const from = Math.max(0, Math.min(fromPolygonIndex, polygons.length));
  const to = Math.max(from, Math.min(toPolygonIndex, polygons.length));
  for (let index = from; index < to; index += 1) {
    const points = polygons[index]!.points;
    const len = points.length;
    if (len < 6) continue;
    sink.moveTo(points[0]!, points[1]!);
    for (let offset = 2; offset + 1 < len; offset += 2) {
      sink.lineTo(points[offset]!, points[offset + 1]!);
    }
    sink.closePath();
  }
}
