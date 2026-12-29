import type { FxOilDab } from "../workspace/fx-brush";
import type {
  OilCarrierStation,
  SmoothedOilCarrierGeometry,
  StudioOilRibbonPath,
  StudioOilRibbonPathSink,
} from "./studio-oil-ribbon-carrier-types";

const COORDINATE_LIMIT = 1_000_000;
const GEOMETRY_QUANTIZATION = 10_000;
export const POINT_EPSILON = 1e-6;

export function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function quantize(value: number): number {
  return Math.round(
    clamp(finite(value, 0), -COORDINATE_LIMIT, COORDINATE_LIMIT)
      * GEOMETRY_QUANTIZATION,
  ) / GEOMETRY_QUANTIZATION;
}

export function quantizedPoints(points: readonly number[]): readonly number[] {
  const len = points.length;
  const out = new Array<number>(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = Math.round(
      clamp(finite(points[i], 0), -COORDINATE_LIMIT, COORDINATE_LIMIT) * GEOMETRY_QUANTIZATION,
    ) / GEOMETRY_QUANTIZATION;
  }
  return Object.freeze(out);
}

export function accumulatedOpacity(opacity: number, overlapCount: number): number {
  const normalized = clamp(finite(opacity, 0), 0, 1);
  return clamp(1 - ((1 - normalized) ** overlapCount), 0, 0.96);
}

export function normalizedDabs(dabs: readonly FxOilDab[]): readonly FxOilDab[] {
  const len = dabs.length;
  for (let i = 0; i < len; i += 1) {
    const dab = dabs[i]!;
    if (!Number.isFinite(dab.x) || !Number.isFinite(dab.y)) {
      const accepted: FxOilDab[] = dabs.slice(0, i);
      for (let j = i + 1; j < len; j += 1) {
        const d = dabs[j]!;
        if (Number.isFinite(d.x) && Number.isFinite(d.y)) accepted.push(d);
      }
      return accepted;
    }
  }
  return dabs;
}

function weightedMovingAverage(
  values: ArrayLike<number>,
  index: number,
  radius: number,
): number {
  let weighted = 0;
  let totalWeight = 0;
  const len = values.length;
  const start = Math.max(0, index - radius);
  const end = Math.min(len - 1, index + radius);
  for (let pos = start; pos <= end; pos += 1) {
    const sample = values[pos]!;
    const weight = radius + 1 - Math.abs(pos - index);
    weighted += sample * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? weighted / totalWeight : values[index] ?? 0;
}

/**
 * Widest smoothing radius any channel below reads, so an entry is settled once its whole window
 * lies inside the verified dab prefix. Keep in step with the `weightedMovingAverage` radii.
 */
export const OIL_GEOMETRY_SMOOTHING_RADIUS = 6;

/**
 * Neighbour reach of `tangentAt`, so a station is settled this far behind the settled geometry.
 *
 * Shared with `tangentAt` on purpose. The reuse chain rests on the settled boundary being at
 * least as deep as the widest window any settled entry reads, and widening the tangent stencil is
 * an ordinary quality change — so the two must not be able to drift. The suite cannot catch that
 * drift: the stations a one-entry-too-generous boundary reuses differ below `quantize`'s step, so
 * every plan still compares equal while the prefix argument has stopped being true.
 */
export const OIL_STATION_TANGENT_RADIUS = 2;

export function smoothGeometry(dabs: readonly FxOilDab[]): readonly SmoothedOilCarrierGeometry[] {
  return smoothGeometryFrom(dabs, [], 0);
}

/**
 * Smoothed geometry for `dabs`, keeping the first `settled` entries of `cached`.
 *
 * A caller may only pass a non-zero `settled` once it has proven that `dabs` shares a byte-equal
 * prefix with the array `cached` was built from AND that `settled + OIL_GEOMETRY_SMOOTHING_RADIUS`
 * still lands inside it: every kept entry then read the same window, with the same edge clamps, as
 * it would on a full rebuild. The raw channel arrays are refilled whole — four typed-array writes
 * per dab, against thirteen multiply-adds per channel in the window walk this skips.
 */
let smoothScratchCap = 0;
let smoothXs = new Float64Array(0);
let smoothYs = new Float64Array(0);
let smoothRadiusXs = new Float64Array(0);
let smoothRadiusYs = new Float64Array(0);

export function smoothGeometryFrom(
  dabs: readonly FxOilDab[],
  cached: readonly SmoothedOilCarrierGeometry[],
  settled: number,
): SmoothedOilCarrierGeometry[] {
  const len = dabs.length;
  if (len > smoothScratchCap) {
    smoothScratchCap = Math.max(len, smoothScratchCap * 2, 512);
    smoothXs = new Float64Array(smoothScratchCap);
    smoothYs = new Float64Array(smoothScratchCap);
    smoothRadiusXs = new Float64Array(smoothScratchCap);
    smoothRadiusYs = new Float64Array(smoothScratchCap);
  }
  const from = Math.max(0, Math.min(settled, len, cached.length));
  const fillStart = Math.max(0, from - OIL_GEOMETRY_SMOOTHING_RADIUS);
  const xs = smoothXs.subarray(0, len);
  const ys = smoothYs.subarray(0, len);
  const radiusXs = smoothRadiusXs.subarray(0, len);
  const radiusYs = smoothRadiusYs.subarray(0, len);
  for (let i = fillStart; i < len; i += 1) {
    const dab = dabs[i]!;
    xs[i] = dab.x;
    ys[i] = dab.y;
    radiusXs[i] = dab.radiusX;
    radiusYs[i] = dab.radiusY;
  }
  const result: SmoothedOilCarrierGeometry[] = Array.isArray(cached) && !Object.isFrozen(cached)
    ? (cached as SmoothedOilCarrierGeometry[])
    : new Array(len);
  if (result === cached) {
    result.length = len;
  } else {
    for (let index = 0; index < from; index += 1) result[index] = cached[index]!;
  }
  for (let index = from; index < len; index += 1) {
    const dab = dabs[index]!;
    result[index] = Object.freeze({
      // Normal-offset jitter belonged to the old overlapping-dab texture. Smooth it out of the
      // silhouette; the five explicit bristle lanes now own all high-frequency material detail.
      x: index === 0 || index === len - 1
        ? dab.x
        : weightedMovingAverage(xs, index, 3),
      y: index === 0 || index === len - 1
        ? dab.y
        : weightedMovingAverage(ys, index, 3),
      radiusX: weightedMovingAverage(radiusXs, index, 4),
      // Radius jitter is intentionally filtered more strongly than the centreline. Without this
      // separation a one-pixel sawtooth appears on both edges of an otherwise continuous ribbon.
      radiusY: weightedMovingAverage(radiusYs, index, 6),
    });
  }
  return result;
}

function tangentAt(
  geometry: readonly SmoothedOilCarrierGeometry[],
  index: number,
  fallbackAngle: number,
  previousTangent?: readonly [number, number],
): readonly [number, number] {
  const current = geometry[index]!;
  const maxIndex = geometry.length - 1;
  const before = geometry[Math.max(0, index - OIL_STATION_TANGENT_RADIUS)] ?? current;
  const after = geometry[Math.min(maxIndex, index + OIL_STATION_TANGENT_RADIUS)] ?? current;
  let dx = after.x - before.x;
  let dy = after.y - before.y;
  let length = Math.hypot(dx, dy);
  if (length <= POINT_EPSILON) {
    // Coincident or cancelling stencil samples (e.g. tight leading reversal):
    // try immediate forward/backward neighbour chords before reusing previous tangent or noisy angle.
    const next = index < maxIndex ? geometry[index + 1]! : null;
    const prev = index > 0 ? geometry[index - 1]! : null;
    if (next) {
      dx = next.x - current.x;
      dy = next.y - current.y;
      length = Math.hypot(dx, dy);
    }
    if (length <= POINT_EPSILON && prev) {
      dx = current.x - prev.x;
      dy = current.y - prev.y;
      length = Math.hypot(dx, dy);
    }
    if (length <= POINT_EPSILON && previousTangent) {
      return previousTangent;
    }
    if (length <= POINT_EPSILON) {
      dx = Math.cos(finite(fallbackAngle, 0));
      dy = Math.sin(finite(fallbackAngle, 0));
      length = Math.max(POINT_EPSILON, Math.hypot(dx, dy));
    }
  }
  return [dx / length, dy / length];
}

/**
 * Prevents the inner ribbon edge from folding backwards over the previous station on tight bends
 * where curvature radius is smaller than `radiusY` (eliminates bowtie and left-edge hook spikes).
 * Strictly causal so incremental and batch body paths stay bit-identical.
 */
export function clampOilRibbonEdgeStep(
  prevEdgeX: number,
  prevEdgeY: number,
  rawEdgeX: number,
  rawEdgeY: number,
  prevTangentX: number,
  prevTangentY: number,
  tangentX: number,
  tangentY: number,
): readonly [number, number] {
  let tx = prevTangentX + tangentX;
  let ty = prevTangentY + tangentY;
  const tLen = Math.hypot(tx, ty);
  if (tLen > POINT_EPSILON) {
    tx /= tLen;
    ty /= tLen;
  } else {
    tx = tangentX;
    ty = tangentY;
  }
  const forward = (rawEdgeX - prevEdgeX) * tx + (rawEdgeY - prevEdgeY) * ty;
  return forward < 0 ? [prevEdgeX, prevEdgeY] : [rawEdgeX, rawEdgeY];
}

export function collectStations(dabs: readonly FxOilDab[]): readonly OilCarrierStation[] {
  return collectStationsFrom(dabs, smoothGeometry(dabs), [], 0);
}

/**
 * Stations for `geometry`, keeping the first `settled` entries of `cached`.
 *
 * `tangentAt` reads ±2 neighbours, so a station is settled two entries behind the settled
 * geometry; the caller owns that arithmetic (`StudioOilRibbonCarrierPlanner`).
 */
export function collectStationsFrom(
  dabs: readonly FxOilDab[],
  geometry: readonly SmoothedOilCarrierGeometry[],
  cached: readonly OilCarrierStation[],
  settled: number,
): OilCarrierStation[] {
  const len = dabs.length;
  const from = Math.max(0, Math.min(settled, len, cached.length));
  const out: OilCarrierStation[] = Array.isArray(cached) && !Object.isFrozen(cached)
    ? (cached as OilCarrierStation[])
    : new Array<OilCarrierStation>(len);
  if (out === cached) {
    out.length = len;
  } else {
    for (let i = 0; i < from; i += 1) out[i] = cached[i]!;
  }
  for (let index = from; index < len; index += 1) {
    const source = dabs[index]!;
    const planned = geometry[index]!;
    const prevStation = index > 0 ? out[index - 1] : undefined;
    const [tangentX, tangentY] = tangentAt(
      geometry,
      index,
      source.angleRad,
      prevStation ? [prevStation.tangentX, prevStation.tangentY] : undefined,
    );
    out[index] = Object.freeze({
      x: quantize(planned.x),
      y: quantize(planned.y),
      tangentX,
      tangentY,
      normalX: -tangentY,
      normalY: tangentX,
      radiusX: clamp(finite(planned.radiusX, 0.4), 0.05, COORDINATE_LIMIT / 4),
      radiusY: clamp(finite(planned.radiusY, 0.25), 0.05, COORDINATE_LIMIT / 4),
      opacity: clamp(finite(source.opacity, 0), 0, 1),
      source,
    });
  }
  return out;
}

export function directionalTap(station: OilCarrierStation): StudioOilRibbonPath {
  const axis = Math.max(station.radiusX, station.radiusY * 1.25);
  const cross = station.radiusY;
  const diagonalAxis = axis * 0.68;
  const diagonalCross = cross * 0.72;
  const { x, y, tangentX: tx, tangentY: ty, normalX: nx, normalY: ny } = station;
  return Object.freeze({
    points: quantizedPoints([
      x + tx * axis,
      y + ty * axis,
      x + tx * diagonalAxis + nx * diagonalCross,
      y + ty * diagonalAxis + ny * diagonalCross,
      x + nx * cross,
      y + ny * cross,
      x - tx * diagonalAxis + nx * diagonalCross,
      y - ty * diagonalAxis + ny * diagonalCross,
      x - tx * axis,
      y - ty * axis,
      x - tx * diagonalAxis - nx * diagonalCross,
      y - ty * diagonalAxis - ny * diagonalCross,
      x - nx * cross,
      y - ny * cross,
      x + tx * diagonalAxis - nx * diagonalCross,
      y + ty * diagonalAxis - ny * diagonalCross,
    ]),
  });
}

/**
 * Directional cap the body overhangs its first and last station by.
 *
 * Shared with the bristle lanes on purpose. The body used to own these numbers privately and the
 * hairs stopped dead at the outermost station, so both ends of every oil stroke were up to 0.96
 * half-widths of smooth untextured pigment - a blunt blob stuck on a bed that is otherwise all
 * ridge and furrow, at exactly the two places a viewer looks first. Extracting the shoulder lets
 * `bristleCapPoint` place hair tips inside the same outline instead of guessing at it.
 */
const OIL_BODY_CAP_AXIS_SCALE = 0.56;
const OIL_BODY_CAP_RADIUS_SCALE = 0.96;
/** Where the cap's widest point sits, as a fraction of the cap, and its half-width there. */
export const OIL_BODY_CAP_SHOULDER = 0.5;
export const OIL_BODY_CAP_SHOULDER_WIDTH = 0.84;

export function bodyCapLength(station: OilCarrierStation): number {
  return Math.min(
    station.radiusX * OIL_BODY_CAP_AXIS_SCALE,
    station.radiusY * OIL_BODY_CAP_RADIUS_SCALE,
  );
}

/**
 * Where a hair carrying `offset` reaches into the cap, one station past the end of the path.
 *
 * The tip stops at the cap's shoulder rather than its point, and its offset is scaled by the
 * shoulder's own half-width, so the hair lands just inside the body outline. Running it to the
 * point instead would push the outer hairs past the closing pigment and leave them hanging in
 * open space; leaving the last stretch to smooth body is also what a loaded brush does, since the
 * film closes over the hairs where they lift off.
 */
export function bristleCapPoint(
  station: OilCarrierStation,
  offset: number,
  direction: 1 | -1,
): readonly [number, number] {
  const reach = bodyCapLength(station) * OIL_BODY_CAP_SHOULDER * direction;
  return [
    station.x + station.tangentX * reach + station.normalX * offset * OIL_BODY_CAP_SHOULDER_WIDTH,
    station.y + station.tangentY * reach + station.normalY * offset * OIL_BODY_CAP_SHOULDER_WIDTH,
  ];
}

export function variableWidthBody(stations: readonly OilCarrierStation[]): StudioOilRibbonPath {
  const first = stations[0]!;
  const last = stations.at(-1)!;
  const firstCap = bodyCapLength(first);
  const lastCap = bodyCapLength(last);
  const points: number[] = [
    first.x - first.tangentX * firstCap,
    first.y - first.tangentY * firstCap,
    first.x - first.tangentX * firstCap * OIL_BODY_CAP_SHOULDER
      + first.normalX * first.radiusY * OIL_BODY_CAP_SHOULDER_WIDTH,
    first.y - first.tangentY * firstCap * OIL_BODY_CAP_SHOULDER
      + first.normalY * first.radiusY * OIL_BODY_CAP_SHOULDER_WIDTH,
  ];

  const count = stations.length;
  const rightX = new Float64Array(count);
  const rightY = new Float64Array(count);
  let prevLeftX = 0;
  let prevLeftY = 0;
  let prevRightX = 0;
  let prevRightY = 0;
  for (let index = 0; index < count; index += 1) {
    const station = stations[index]!;
    const rawLeftX = station.x + station.normalX * station.radiusY;
    const rawLeftY = station.y + station.normalY * station.radiusY;
    const rawRightX = station.x - station.normalX * station.radiusY;
    const rawRightY = station.y - station.normalY * station.radiusY;
    let lx = rawLeftX;
    let ly = rawLeftY;
    let rx = rawRightX;
    let ry = rawRightY;
    if (index > 0) {
      const prevStation = stations[index - 1]!;
      [lx, ly] = clampOilRibbonEdgeStep(
        prevLeftX, prevLeftY, rawLeftX, rawLeftY,
        prevStation.tangentX, prevStation.tangentY,
        station.tangentX, station.tangentY,
      );
      [rx, ry] = clampOilRibbonEdgeStep(
        prevRightX, prevRightY, rawRightX, rawRightY,
        prevStation.tangentX, prevStation.tangentY,
        station.tangentX, station.tangentY,
      );
    }
    prevLeftX = lx;
    prevLeftY = ly;
    prevRightX = rx;
    prevRightY = ry;
    points.push(lx, ly);
    rightX[index] = rx;
    rightY[index] = ry;
  }
  const lastShoulder = lastCap * OIL_BODY_CAP_SHOULDER;
  const lastShoulderWidth = last.radiusY * OIL_BODY_CAP_SHOULDER_WIDTH;
  points.push(
    last.x + last.tangentX * lastShoulder + last.normalX * lastShoulderWidth,
    last.y + last.tangentY * lastShoulder + last.normalY * lastShoulderWidth,
    last.x + last.tangentX * lastCap,
    last.y + last.tangentY * lastCap,
    last.x + last.tangentX * lastShoulder - last.normalX * lastShoulderWidth,
    last.y + last.tangentY * lastShoulder - last.normalY * lastShoulderWidth,
  );
  for (let index = count - 1; index >= 0; index -= 1) {
    points.push(rightX[index]!, rightY[index]!);
  }
  points.push(
    first.x - first.tangentX * firstCap * OIL_BODY_CAP_SHOULDER
      - first.normalX * first.radiusY * OIL_BODY_CAP_SHOULDER_WIDTH,
    first.y - first.tangentY * firstCap * OIL_BODY_CAP_SHOULDER
      - first.normalY * first.radiusY * OIL_BODY_CAP_SHOULDER_WIDTH,
  );
  return Object.freeze({ points: quantizedPoints(points) });
}

/**
 * `mean(items.map(select))` without the intermediate array.
 *
 * Bit-identical: the same values are added in the same left-to-right order onto the same zero.
 * The carrier took these means once per width gauge and once per occupied load band on every
 * pointer frame, each one allocating an array the length of its member list.
 */
export function meanBy<TItem>(items: readonly TItem[], select: (item: TItem) => number): number {
  if (items.length === 0) return 0;
  let sum = 0;
  for (const item of items) sum += select(item);
  return sum / items.length;
}

/**
 * Stroke-mean station opacity, accumulated left to right.
 *
 * `mean(stations.map((s) => s.opacity))` allocated one array per pointer frame the length of the
 * bed to add its members in the same order; this adds them in that order directly, so the value
 * is bit-identical.
 */
export function meanStationOpacity(stations: readonly OilCarrierStation[]): number {
  if (stations.length === 0) return 0;
  let sum = 0;
  for (const station of stations) sum += station.opacity;
  return sum / stations.length;
}

export function traceStudioOilRibbonPath(
  sink: StudioOilRibbonPathSink,
  path: StudioOilRibbonPath,
  close = false,
): void {
  // Indexed, not rest-destructured. `const [x, y, ...rest] = path.points` copies the entire
  // coordinate array on every call, and a full oil plan traces one path per lane run — the copy
  // alone was ~0.9 ms per pointer move on a 4096-station stroke. Same coordinates, same order.
  const points = path.points;
  const firstX = points[0];
  const firstY = points[1];
  if (firstX === undefined || firstY === undefined) return;
  sink.moveTo(firstX, firstY);
  for (let index = 2; index < points.length; index += 2) {
    const x = points[index];
    const y = points[index + 1];
    if (x === undefined || y === undefined) break;
    sink.lineTo(x, y);
  }
  if (close) sink.closePath?.();
}

function formatPathNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(4).replace(/0+$/u, "").replace(/\.$/u, "");
}

/** SVG serializes the exact coordinates consumed by the retained Canvas renderer. */
export function studioOilRibbonPathData(
  path: StudioOilRibbonPath,
  close = false,
): string {
  const [firstX, firstY, ...remaining] = path.points;
  if (firstX === undefined || firstY === undefined) return "";
  let data = `M${formatPathNumber(firstX)} ${formatPathNumber(firstY)}`;
  for (let index = 0; index < remaining.length; index += 2) {
    const x = remaining[index];
    const y = remaining[index + 1];
    if (x === undefined || y === undefined) break;
    data += `L${formatPathNumber(x)} ${formatPathNumber(y)}`;
  }
  return close ? `${data}Z` : data;
}
