import { computeStudioImpastoReliefShading } from "./impasto-relief-shading";

export const STUDIO_STAMP_KNIFE_RELIEF_VERSION =
  "stamp-knife-relief-v1" as const;

/** Lit crest or shaded flank. The surfaces own the colours, exactly like the oil relief lanes. */
export type StudioStampKnifeReliefKind = "highlight" | "shadow";

export interface StudioStampKnifeReliefBand {
  readonly kind: StudioStampKnifeReliefKind;
  /** One polyline per welded run of the same bead, flattened `x, y, …`. */
  readonly runs: ReadonlyArray<readonly number[]>;
  readonly lineWidth: number;
  readonly opacity: number;
}

export interface InkStation {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  /** Flat-nib minor axis. Absent (the default) means a round nib and the historical geometry. */
  readonly radiusY?: number;
  /** Major-axis direction of the nib, radians. Present only with `radiusY`. */
  readonly angleRadians?: number;
}

export const COORDINATE_LIMIT = 1_000_000_000;
export const RADIUS_LIMIT = 65_536;
export const POINT_EPSILON = 1e-6;
export const QUANTIZE_SCALE = 10_000;

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function quantize(value: number): number {
  const result = Math.round(value * QUANTIZE_SCALE) / QUANTIZE_SCALE;
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Half-width of the nib measured along `(nx, ny)`.
 *
 * A round nib answers `radius` in every direction, which is why the ribbon was previously able to
 * ignore direction entirely. A flat nib does not: this is the ellipse support function
 * `sqrt(a²(u·n)² + b²(v·n)²)` for semi-axes `a` along the nib and `b` across it, so a stroke that
 * travels ACROSS the nib is laid down at full width while one travelling ALONG it thins to `b`.
 * That direction-dependent swelling is what makes a calligraphy nib legible as calligraphy, and
 * without it CC0 calligraphy (ratio 5.46) and the fat marker (ratio 10.0) rendered 0.186 apart -
 * effectively the same brush - despite obviously different upstream files.
 */
export function nibSupport(station: InkStation, nx: number, ny: number): number {
  const minor = station.radiusY;
  if (minor === undefined || !(minor > 0)) return station.radius;
  const angle = station.angleRadians ?? 0;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const alongNib = ux * nx + uy * ny;
  const acrossNib = -uy * nx + ux * ny;
  return Math.hypot(station.radius * alongNib, minor * acrossNib);
}

// ---------------------------------------------------------------------------
// Knife relief — standing paint along the slab's own edges.
// ---------------------------------------------------------------------------

/**
 * A palette knife is not a pen that happens to be flat. It carries a LOAD, and the blade's two
 * long edges drag that load into a bead which stands proud of the film between them; that bead,
 * catching the light on one flank and shading the other, is the entire reason a knife mark reads
 * as paint rather than as fill. The `.myb` file says the tip is flat and hard (elliptical ratio
 * 6.52, hardness 0.8) and the ink nib already draws exactly that, so the missing signal was never
 * the dab — softening it measured 5 → 92 interior tones and rendered as a graded ribbon, further
 * from a knife than the slab it replaced. What was missing is the body.
 *
 * The height field is the ribbon's OWN geometry (same stations, same `nibSupport` ellipse), so the
 * bead can never drift off the silhouette the fill covers, and it is shaded by the shared dli GGX
 * lamp the oil impasto lane uses — one lamp for every relief in the app.
 *
 * Unlike the oil lane the bands carry NO blend mode. `mix-blend-mode` is dropped by the SVG
 * rasterisers this repo measures with, so a screened glint is a highlight that the metrics cannot
 * see and the browser can — plain alpha over a mid-tone slab lightens and darkens just as well and
 * keeps every surface, and every measurement, in agreement.
 */
const KNIFE_RELIEF_GRID_LONG_SIDE = 192;
/** Cell-count cap for scribble-shaped strokes, mirroring the oil field's blob guard. */
const KNIFE_RELIEF_GRID_MAX_CELLS = 24_000;
const KNIFE_RELIEF_MIN_CELL_PX = 0.6;
/** Wet film level under the plateau (heights stay 0..1 like dli's alpha channel). */
const KNIFE_RELIEF_FILM_HEIGHT = 0.5;
/** Extra standing paint the edge bead adds at its crest. */
const KNIFE_RELIEF_BEAD_HEIGHT = 0.5;
/**
 * Outer share of the nib's half-width the bead occupies. The crest therefore sits at
 * `1 − BEAD/2` of the half-width — inside the rim, never on it, so the bead and the film's own
 * edge cliff stay two separate features instead of one doubled edge.
 */
const KNIFE_RELIEF_BEAD_FRACTION = 0.32;
/** Film rim slope width in cells — thick paint ends in a cliff, not an alias step. */
const KNIFE_RELIEF_EDGE_FEATHER_CELLS = 1.2;
/** Same height gain the oil relief uses, so one stroke's tile answers dli's reference slope. */
const KNIFE_RELIEF_HEIGHT_SCALE = 3;
/** |shading − 1| below this is flat paint and emits no band. */
const KNIFE_RELIEF_MIN_STRENGTH = 0.02;
/** Shading distance → opacity gains. Asymmetric for the same reason as the oil lane's. */
const KNIFE_RELIEF_HIGHLIGHT_GAIN = 2.6;
const KNIFE_RELIEF_SHADOW_GAIN = 3.6;
/**
 * The oil lane's caps are calibrated for a `screen`-blended glint, which multiplies brightness;
 * these bands composite as plain alpha, so the lit crest needs a higher ceiling to reach the same
 * lightness over a mid-tone slab. At the oil lane's 0.44 the crest measured invisible against the
 * shaded flank and the mark read as a bar with one dark edge instead of a bead with two flanks.
 */
const KNIFE_RELIEF_MAX_HIGHLIGHT_OPACITY = 0.55;
const KNIFE_RELIEF_MAX_SHADOW_OPACITY = 0.3;
/** Stations per sampled run — the bead's tone is allowed to change this often, not per station. */
const KNIFE_RELIEF_RUN_STATIONS = 6;
const KNIFE_RELIEF_OPACITY_BUCKETS = 3;
/** Non-uniform bucket edges keep whisper / accent / glint tonally apart (oil lane's rationale). */
const KNIFE_RELIEF_BUCKET_EDGE_LOW = 0.18;
const KNIFE_RELIEF_BUCKET_EDGE_HIGH = 0.45;
/**
 * Overshoot, as a fraction of the max opacity, a bead must commit before it changes tone bucket.
 *
 * Not optional polish. Bucketing each run independently let one bead flicker between two buckets
 * from one six-station run to the next, which put consecutive stretches of a single crest into two
 * different bands: the weld could not rejoin them and the lit edge rendered as a dashed line of
 * white ticks rather than a continuous crest. Same Schmitt trigger, same reason, as the oil
 * relief's bucket hysteresis.
 */
const KNIFE_RELIEF_BUCKET_HYSTERESIS = 0.06;

/** Upper edge of a bucket, as a fraction of max opacity — Infinity for the top bucket. */
function knifeBucketEdgeAbove(bucket: number): number {
  return bucket === 0
    ? KNIFE_RELIEF_BUCKET_EDGE_LOW
    : bucket === 1
      ? KNIFE_RELIEF_BUCKET_EDGE_HIGH
      : Number.POSITIVE_INFINITY;
}

/** Lower edge of a bucket, as a fraction of max opacity — 0 for the bottom bucket. */
function knifeBucketEdgeBelow(bucket: number): number {
  return bucket === 0
    ? 0
    : bucket === 1
      ? KNIFE_RELIEF_BUCKET_EDGE_LOW
      : KNIFE_RELIEF_BUCKET_EDGE_HIGH;
}

interface KnifeReliefField {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly cell: number;
  readonly originX: number;
  readonly originY: number;
  /** Flat-normalized dli shading multipliers (1 = flat paint). */
  readonly shading: Float32Array;
}

interface PlannedKnifeReliefRun {
  readonly points: number[];
  readonly strength: number;
  readonly width: number;
  readonly trackIndex: number;
  readonly runIndex: number;
}

/** Unit normal at `index`, averaged across the two segments that meet there. */
function stationNormal(
  stations: readonly InkStation[],
  index: number,
): readonly [number, number] {
  const previous = stations[Math.max(0, index - 1)]!;
  const next = stations[Math.min(stations.length - 1, index + 1)]!;
  const dx = next.x - previous.x;
  const dy = next.y - previous.y;
  const length = Math.hypot(dx, dy);
  if (length <= POINT_EPSILON) return [0, 1];
  return [-dy / length, dx / length];
}

/**
 * Cross-section of the load: a plateau of film, a bead standing over the outer
 * `KNIFE_RELIEF_BEAD_FRACTION` of the half-width, then the rim cliff feathering to bare paper.
 * `u` is the distance from the centreline in half-widths.
 */
function knifeReliefProfile(u: number, film: number, featherRatio: number): number {
  const inner = 1 - KNIFE_RELIEF_BEAD_FRACTION;
  if (u <= inner) return film;
  if (u <= 1) {
    const s = (u - inner) / KNIFE_RELIEF_BEAD_FRACTION;
    return film + KNIFE_RELIEF_BEAD_HEIGHT * Math.sin(Math.PI * s);
  }
  if (featherRatio <= 0) return 0;
  return Math.max(0, film * (1 - (u - 1) / featherRatio));
}

/**
 * Fold the ribbon's stations into a coarse stroke-local height tile and relief-shade it with the
 * shared dli GGX port. Height is max-blended: a slab crossing its own earlier pass is one level of
 * standing paint, not two stacked ones. Pure function of the stations — no clock, no randomness.
 */
function buildKnifeReliefField(
  stations: readonly InkStation[],
): KnifeReliefField | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxAlpha = 0;
  for (const station of stations) {
    const pad = station.radius + 2;
    minX = Math.min(minX, station.x - pad);
    minY = Math.min(minY, station.y - pad);
    maxX = Math.max(maxX, station.x + pad);
    maxY = Math.max(maxY, station.y + pad);
    maxAlpha = Math.max(maxAlpha, station.alpha);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || maxAlpha <= 0) return null;
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);
  let cell = Math.max(
    KNIFE_RELIEF_MIN_CELL_PX,
    Math.max(spanX, spanY) / KNIFE_RELIEF_GRID_LONG_SIDE,
  );
  const cellsAtLongSide = (spanX / cell) * (spanY / cell);
  if (cellsAtLongSide > KNIFE_RELIEF_GRID_MAX_CELLS) {
    cell *= Math.sqrt(cellsAtLongSide / KNIFE_RELIEF_GRID_MAX_CELLS);
  }
  const gridWidth = Math.max(4, Math.ceil(spanX / cell) + 1);
  const gridHeight = Math.max(4, Math.ceil(spanY / cell) + 1);
  const heights = new Float32Array(gridWidth * gridHeight);
  const feather = KNIFE_RELIEF_EDGE_FEATHER_CELLS * cell;

  // Walk the same segments the body polygons are cut from, so the tile's rim is the fill's rim.
  // Stride by a third of the nib width: consecutive stations sit far closer than that and
  // max-blending makes the stride invisible in the level.
  let travelled = Number.POSITIVE_INFINITY;
  for (let index = 0; index + 1 < stations.length; index += 1) {
    const from = stations[index]!;
    const to = stations[index + 1]!;
    const segmentX = to.x - from.x;
    const segmentY = to.y - from.y;
    const length = Math.hypot(segmentX, segmentY);
    if (length <= POINT_EPSILON) continue;
    travelled += length;
    const stampGap = Math.max(cell, from.radius * 0.33);
    if (index !== 0 && index + 2 !== stations.length && travelled < stampGap) continue;
    travelled = 0;
    const normalX = -segmentY / length;
    const normalY = segmentX / length;
    const fromHalf = Math.max(POINT_EPSILON, nibSupport(from, normalX, normalY));
    const toHalf = Math.max(POINT_EPSILON, nibSupport(to, normalX, normalY));
    const maximumHalf = Math.max(fromHalf, toHalf);
    const reach = maximumHalf + feather;
    const inverseLengthSquared = 1 / (length * length);
    const minCellX = Math.max(0, Math.floor((Math.min(from.x, to.x) - reach - minX) / cell));
    const maxCellX = Math.min(
      gridWidth - 1,
      Math.ceil((Math.max(from.x, to.x) + reach - minX) / cell),
    );
    const minCellY = Math.max(0, Math.floor((Math.min(from.y, to.y) - reach - minY) / cell));
    const maxCellY = Math.min(
      gridHeight - 1,
      Math.ceil((Math.max(from.y, to.y) + reach - minY) / cell),
    );
    for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
      const pointY = minY + (cellY + 0.5) * cell - from.y;
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        const pointX = minX + (cellX + 0.5) * cell - from.x;
        const t = clamp(
          (pointX * segmentX + pointY * segmentY) * inverseLengthSquared,
          0,
          1,
        );
        const deltaX = pointX - segmentX * t;
        const deltaY = pointY - segmentY * t;
        const half = fromHalf + (toHalf - fromHalf) * t;
        const u = Math.hypot(deltaX, deltaY) / half;
        if (u > 1 + feather / half) continue;
        // Load stands the film proud: a pressed station carries more paint than a feathered one.
        const load = (from.alpha + (to.alpha - from.alpha) * t) / maxAlpha;
        const film = KNIFE_RELIEF_FILM_HEIGHT * (0.72 + 0.28 * clamp(load, 0, 1));
        const value = knifeReliefProfile(u, film, feather / half);
        const at = cellY * gridWidth + cellX;
        if (value > heights[at]!) heights[at] = value;
      }
    }
  }

  return {
    gridWidth,
    gridHeight,
    cell,
    originX: minX,
    originY: minY,
    shading: computeStudioImpastoReliefShading(heights, {
      width: gridWidth,
      height: gridHeight,
      heightScale: KNIFE_RELIEF_HEIGHT_SCALE,
    }),
  };
}

/** Bilinear read of the shading buffer at a document point. 1 (flat) outside the tile. */
function sampleKnifeReliefShading(
  field: KnifeReliefField,
  x: number,
  y: number,
): number {
  const gridX = (x - field.originX) / field.cell - 0.5;
  const gridY = (y - field.originY) / field.cell - 0.5;
  const baseX = Math.floor(gridX);
  const baseY = Math.floor(gridY);
  const fractionX = gridX - baseX;
  const fractionY = gridY - baseY;
  const at = (cellX: number, cellY: number): number => {
    if (cellX < 0 || cellY < 0 || cellX >= field.gridWidth || cellY >= field.gridHeight) return 1;
    return field.shading[cellY * field.gridWidth + cellX]!;
  };
  const top = at(baseX, baseY) * (1 - fractionX) + at(baseX + 1, baseY) * fractionX;
  const bottom = at(baseX, baseY + 1) * (1 - fractionX) + at(baseX + 1, baseY + 1) * fractionX;
  return top * (1 - fractionY) + bottom * fractionY;
}

function bucketOf(ratio: number): number {
  return ratio < KNIFE_RELIEF_BUCKET_EDGE_LOW
    ? 0
    : ratio < KNIFE_RELIEF_BUCKET_EDGE_HIGH
      ? 1
      : KNIFE_RELIEF_OPACITY_BUCKETS - 1;
}

/** Join runs that are consecutive on the same track, dropping the shared boundary point once. */
function weldKnifeReliefRuns(
  runs: readonly PlannedKnifeReliefRun[],
): ReadonlyArray<readonly number[]> {
  const byTrack = new Map<number, PlannedKnifeReliefRun[]>();
  for (const run of runs) {
    const bucket = byTrack.get(run.trackIndex);
    if (bucket) bucket.push(run);
    else byTrack.set(run.trackIndex, [run]);
  }
  const welded: (readonly number[])[] = [];
  for (const track of [...byTrack.keys()].sort((left, right) => left - right)) {
    let current: number[] | null = null;
    let previousIndex = Number.NEGATIVE_INFINITY;
    for (const run of byTrack.get(track)!.sort((left, right) => left.runIndex - right.runIndex)) {
      if (current && run.runIndex === previousIndex + 1) current.push(...run.points.slice(2));
      else {
        if (current) welded.push(Object.freeze(current));
        current = [...run.points];
      }
      previousIndex = run.runIndex;
    }
    if (current) welded.push(Object.freeze(current));
  }
  return Object.freeze(welded);
}

/**
 * Express the shaded tile as bands both surfaces can stroke identically: one polyline per welded
 * run of bead crest, classified by the shading sampled where that crest actually lives. Band
 * orientation therefore FOLLOWS the light — with dli's (0, −1, 1) the upper edge of a horizontal
 * slab is lit and the lower one shaded, and a stroke running toward the lamp emits neither.
 */
export function planKnifeReliefBands(
  stations: readonly InkStation[],
): readonly StudioStampKnifeReliefBand[] {
  if (stations.length < 2) return Object.freeze([]);
  const field = buildKnifeReliefField(stations);
  if (!field) return Object.freeze([]);
  const crestRatio = 1 - KNIFE_RELIEF_BEAD_FRACTION / 2;
  const planned: PlannedKnifeReliefRun[] = [];
  for (
    let runStart = 0;
    runStart < stations.length - 1;
    runStart += KNIFE_RELIEF_RUN_STATIONS
  ) {
    const runEnd = Math.min(stations.length - 1, runStart + KNIFE_RELIEF_RUN_STATIONS);
    const runIndex = runStart / KNIFE_RELIEF_RUN_STATIONS;
    for (const side of [-1, 1] as const) {
      const points: number[] = [];
      let strengthSum = 0;
      let widthSum = 0;
      for (let index = runStart; index <= runEnd; index += 1) {
        const station = stations[index]!;
        const [normalX, normalY] = stationNormal(stations, index);
        const half = nibSupport(station, normalX, normalY);
        const offset = side * half * crestRatio;
        const x = station.x + normalX * offset;
        const y = station.y + normalY * offset;
        points.push(x, y);
        strengthSum += sampleKnifeReliefShading(field, x, y) - 1;
        widthSum += clamp(half * KNIFE_RELIEF_BEAD_FRACTION * 0.8, 0.4, 3);
      }
      const samples = runEnd - runStart + 1;
      if (samples < 2) continue;
      planned.push({
        points,
        strength: strengthSum / samples,
        width: widthSum / samples,
        // One track per side, so a welded band is always the same physical bead end to end.
        trackIndex: side === 1 ? 1 : 0,
        runIndex,
      });
    }
  }

  const buckets = new Map<string, {
    kind: StudioStampKnifeReliefKind;
    order: number;
    runs: PlannedKnifeReliefRun[];
    opacities: number[];
  }>();
  // Walked in track order so the bucket choice has a history — see KNIFE_RELIEF_BUCKET_HYSTERESIS.
  const held = new Map<number, { kind: StudioStampKnifeReliefKind; bucket: number }>();
  for (const run of [...planned].sort((left, right) =>
    left.trackIndex - right.trackIndex || left.runIndex - right.runIndex)) {
    const magnitude = Math.abs(run.strength);
    if (magnitude < KNIFE_RELIEF_MIN_STRENGTH) {
      held.delete(run.trackIndex);
      continue;
    }
    const kind: StudioStampKnifeReliefKind = run.strength > 0 ? "highlight" : "shadow";
    const maxOpacity = kind === "highlight"
      ? KNIFE_RELIEF_MAX_HIGHLIGHT_OPACITY
      : KNIFE_RELIEF_MAX_SHADOW_OPACITY;
    const gain = kind === "highlight"
      ? KNIFE_RELIEF_HIGHLIGHT_GAIN
      : KNIFE_RELIEF_SHADOW_GAIN;
    const opacity = Math.min(maxOpacity, magnitude * gain);
    const ratio = opacity / maxOpacity;
    const raw = bucketOf(ratio);
    // A flank that flips lit/shaded is a genuinely different surface, so the trigger only holds
    // within one kind; crossing zero always re-enters on the raw bucket.
    const previous = held.get(run.trackIndex);
    const bucket = !previous || previous.kind !== kind
      ? raw
      : raw > previous.bucket
        ? (ratio >= knifeBucketEdgeAbove(previous.bucket) + KNIFE_RELIEF_BUCKET_HYSTERESIS
            ? raw : previous.bucket)
        : raw < previous.bucket
          ? (ratio <= knifeBucketEdgeBelow(previous.bucket) - KNIFE_RELIEF_BUCKET_HYSTERESIS
              ? raw : previous.bucket)
          : raw;
    held.set(run.trackIndex, { kind, bucket });
    // Shadows first, glints last: paint order is plan order on both surfaces.
    const order = (kind === "shadow" ? 0 : KNIFE_RELIEF_OPACITY_BUCKETS) + bucket;
    const key = `${kind}:${bucket}`;
    const entry = buckets.get(key) ?? { kind, order, runs: [], opacities: [] };
    entry.runs.push(run);
    entry.opacities.push(opacity);
    buckets.set(key, entry);
  }

  const mean = (values: readonly number[]): number => (
    values.reduce((total, value) => total + value, 0) / Math.max(1, values.length)
  );
  return Object.freeze(
    [...buckets.values()]
      .sort((left, right) => left.order - right.order)
      .map((entry) => Object.freeze({
        kind: entry.kind,
        runs: weldKnifeReliefRuns(entry.runs).map((run) => Object.freeze(run.map(quantize))),
        // Width and opacity are the bucket's means over its RUNS, not over the welded bands:
        // welding is a geometry join and must not re-weight the tone by band length.
        lineWidth: quantize(mean(entry.runs.map(({ width }) => width))),
        opacity: quantize(mean(entry.opacities)),
      })),
  );
}
