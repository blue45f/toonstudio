import { planFixedAnchorBristleLanesFast } from "./studio-oil-ribbon-fixed-anchor";
import type {
  StudioOilRibbonBristleLane,
  StudioOilRibbonPath,
} from "./studio-oil-ribbon-carrier-types";

export interface PlannedBristleRun {
  readonly points: readonly number[];
  readonly load: number;
  readonly width: number;
  /** Which hair this run belongs to, and where in that hair's travel it sits. */
  readonly bristleIndex: number;
  readonly runIndex: number;
}

export interface BristleWidthGauge {
  readonly hairIndices: readonly number[];
  readonly lineWidth: number;
}

export const BRISTLE_BAND_HYSTERESIS = 0.4;

export function createOilRibbonBristleHelpers(config: {
  readonly pointEpsilon: number;
  readonly widthGauges: number;
  readonly loadBands: number;
  readonly dryLiftoff: number;
  readonly virtualOverlaps: number;
  readonly quantize: (value: number) => number;
  readonly quantizedPoints: (points: readonly number[]) => readonly number[];
  readonly accumulatedOpacity: (opacity: number, overlapCount: number) => number;
}) {
  const {
    pointEpsilon: POINT_EPSILON,
    widthGauges: STUDIO_OIL_BRISTLE_WIDTH_GAUGES,
    loadBands: BRISTLE_LOAD_BANDS,
    dryLiftoff: BRISTLE_DRY_LIFTOFF,
    virtualOverlaps: BRISTLE_VIRTUAL_OVERLAPS,
    quantize,
    quantizedPoints,
    accumulatedOpacity,
  } = config;

/**
 * Welds a hair's consecutive runs that landed in the same band back into one polyline.
 *
 * A run carries ONE load, so a run boundary is a hard tonal step — and at 4x that step is exactly
 * the "dash" the oil bed was reported as: short dark bars with square ends floating on a flat
 * slab, never a furrow dragged the length of the stroke. Neighbouring runs of one hair very often
 * land in the SAME band (the load is smoothstepped along travel, so it changes slowly), and when
 * they do the step between them is not a step at all — it is a seam this planner invented by
 * cutting the hair up. Welding them removes the seam without changing one deposited value.
 *
 * It is also the change that pays for the wider bed: the run count falls by roughly the mean weld
 * length, so a bed with five times the hairs does not emit five times the geometry.
 *
 * Runs share their boundary station by construction, so the joint point is dropped exactly once.
 */

/**
 * Equal-count width quantiles over the HAIRS, so each gauge is a real population rather than an
 * empty bucket — and so a hair is never split between two of them.
 *
 * This used to quantile the runs. A run's width is `radiusY · f(hair)` and radiusY tracks
 * pressure, so one hair's runs spanned a 2x width range down a pressure-tapered stroke and landed
 * on both sides of the gauge boundary. That put the two halves of one furrow into two different
 * lanes, which the weld can never rejoin — measured, it was holding the median welded furrow at
 * seven stations while the load signal was already carrying it for seventy. Grouping by hair costs
 * the ridge its pressure-widening (the lane can only carry one lineWidth either way) and buys back
 * every furrow's continuity; the bed still fans under pressure because the hairs' OFFSETS scale
 * with radiusY.
 */
function widthGauges(
  runsByHair: readonly (readonly PlannedBristleRun[])[],
): readonly BristleWidthGauge[] {
  const hairs: { hairIndex: number; runs: readonly PlannedBristleRun[]; widthSum: number; width: number }[] = [];
  for (let i = 0; i < runsByHair.length; i += 1) {
    const runs = runsByHair[i]!;
    const len = runs.length;
    if (len === 0) continue;
    let widthSum = 0;
    for (let j = 0; j < len; j += 1) widthSum += runs[j]!.width;
    hairs.push({ hairIndex: i, runs, widthSum, width: widthSum / len });
  }
  hairs.sort((left, right) => left.width - right.width);
  const gauges: BristleWidthGauge[] = [];
  const size = Math.ceil(hairs.length / STUDIO_OIL_BRISTLE_WIDTH_GAUGES);
  for (let start = 0; start < hairs.length; start += size) {
    const end = Math.min(hairs.length, start + size);
    if (end <= start) continue;
    const hairIndices: number[] = [];
    let totalWidthSum = 0;
    let totalRunCount = 0;
    for (let k = start; k < end; k += 1) {
      const h = hairs[k]!;
      hairIndices.push(h.hairIndex);
      totalWidthSum += h.widthSum;
      totalRunCount += h.runs.length;
    }
    // Sort hairIndices ascending so iterating them yields runs already ordered by (bristleIndex, runIndex) — matching weldByTrack's sort with zero per-run sort!
    hairIndices.sort((a, b) => a - b);
    gauges.push({ hairIndices, lineWidth: totalRunCount > 0 ? totalWidthSum / totalRunCount : 0 });
  }
  return gauges;
}

function weldOrderedHairRuns(runs: readonly PlannedBristleRun[]): PlannedBristleRun[] {
  const len = runs.length;
  if (len <= 1) return runs.length === 1 ? [runs[0]!] : [];
  const welded: PlannedBristleRun[] = [];
  let buffer: number[] | null = null;
  let first: PlannedBristleRun | null = null;
  let previous: PlannedBristleRun | null = null;
  let members = 0;
  for (let i = 0; i < len; i += 1) {
    const run = runs[i]!;
    if (
      previous !== null
      && previous.bristleIndex === run.bristleIndex
      && previous.runIndex === run.runIndex - 1
    ) {
      if (buffer === null) {
        buffer = previous.points.slice();
      }
      const pts = run.points;
      for (let k = 2; k < pts.length; k += 1) buffer.push(pts[k]!);
      previous = run;
      members += 1;
      continue;
    }
    if (previous !== null && first !== null) {
      welded.push(
        members === 1 || buffer === null
          ? previous
          : {
              points: buffer,
              load: (first.load + previous.load) / 2,
              width: (first.width + previous.width) / 2,
              bristleIndex: previous.bristleIndex,
              runIndex: previous.runIndex,
            },
      );
    }
    buffer = null;
    first = run;
    previous = run;
    members = 1;
  }
  if (previous !== null && first !== null) {
    welded.push(
      members === 1 || buffer === null
        ? previous
        : {
            points: buffer,
            load: (first.load + previous.load) / 2,
            width: (first.width + previous.width) / 2,
            bristleIndex: previous.bristleIndex,
            runIndex: previous.runIndex,
          },
    );
  }
  return welded;
}

/**
 * Band width a hair's load must overshoot before the hair is allowed to change band.
 *
 * Quantising each run independently is what cut the furrows into dashes. A hair's load wanders
 * slowly, so it spends much of its travel sitting ON a band boundary — and there the raw
 * `floor(load · bands)` flickers between two bands from one run to the next. Every flicker is a
 * seam the weld cannot close, and a row of seams three stations apart is exactly the bar-code the
 * oil bed was reported as. The flicker is not tone: the load either side of it differs by a
 * millionth, while the rendered step is a full band.
 *
 * A Schmitt trigger removes it. The band follows the load only once the load has committed past
 * the boundary by this margin, so genuine ramps still move band by band while boundary noise does
 * not. Nothing is smoothed and no load is altered — only the *choice of quantiser* changes, and it
 * changes toward the one whose output is stable under an input that barely moves.
 */

/**
 * Assigns every run its load band, walking each hair along its own travel so the trigger has a
 * history. Runs below the dry-liftoff cut get no band at all and are simply never emitted.
 *
 * A hair that runs out of paint lifts off the paper. Without that cut every hair painted the full
 * length of the stroke at SOME opacity — the virtual-overlap fold guarantees it, since
 * `1 - (1-a)^6` turns even a 0.015 load into 0.087 — so the bed rendered as unbroken parallel
 * ribbons, which is the grain of plywood rather than the mark of a brush. Skipping the driest runs
 * is what breaks those ribbons into the interrupted, skipping stroke that reads as bristle.
 */
function bandArraysAlongEachHair(
  runsByHair: readonly (readonly PlannedBristleRun[])[],
  minimumLoad: number,
  span: number,
): readonly Int8Array[] {
  const invSpan = span > POINT_EPSILON ? 1 / span : 0;
  const out = new Array<Int8Array>(runsByHair.length);
  for (let h = 0; h < runsByHair.length; h += 1) {
    const hair = runsByHair[h]!;
    const bands = new Int8Array(hair.length);
    let held = -1;
    for (let r = 0; r < hair.length; r += 1) {
      const normalized = invSpan > 0 ? (hair[r]!.load - minimumLoad) * invSpan : 0;
      if (normalized < BRISTLE_DRY_LIFTOFF) {
        held = -1;
        bands[r] = -1;
        continue;
      }
      const scaled = normalized * BRISTLE_LOAD_BANDS;
      const raw = Math.min(BRISTLE_LOAD_BANDS - 1, scaled | 0);
      const band = held < 0
        || (raw > held && scaled >= held + 1 + BRISTLE_BAND_HYSTERESIS)
        || (raw < held && scaled <= held - BRISTLE_BAND_HYSTERESIS)
        ? raw
        : held;
      held = band;
      bands[r] = band;
    }
    out[h] = bands;
  }
  return out;
}

/**
 * One frozen, quantised path per run, memoised so the shells above it can share it.
 *
 * The memo is a module-level `WeakMap` rather than a per-call `Map` so it also spans pointer
 * frames: a run object the incremental planner reused keeps the path it was already quantised
 * into, and a run that is dropped takes its entry with it. `PlannedBristleRun` is immutable once
 * emitted — the weld hands its buffer over and never writes to it again — so a hit is exact.
 */
const QUANTIZED_RUN_PATHS = new WeakMap<PlannedBristleRun, StudioOilRibbonPath>();

function quantizedRun(run: PlannedBristleRun): StudioOilRibbonPath {
  const cached = QUANTIZED_RUN_PATHS.get(run);
  if (cached) return cached;
  const frozen = Object.freeze({ points: quantizedPoints(run.points) });
  QUANTIZED_RUN_PATHS.set(run, frozen);
  return frozen;
}

/**
 * Fixed width bucket for the v2 fixed-anchor lanes, in document units.
 *
 * v1 groups hairs into equal-count quantiles and strokes each gauge at the observed mean — both
 * values move when the stroke grows. The v2 lane's width must be a pure function of its members'
 * shared key, so runs are binned by their own sample width on an absolute ruler. 4 units keeps
 * the within-bucket stroke-width error under half a typical hair diameter; 8 buckets span the
 * practical radiusY·2.425 range many times over.
 */
function bandAnchorDeposit(band: number): number {
  return accumulatedOpacity(
    (band + 0.5) / BRISTLE_LOAD_BANDS,
    BRISTLE_VIRTUAL_OVERLAPS,
  );
}

function planFixedAnchorBristleLanes(
  runsByHair: readonly (readonly PlannedBristleRun[])[],
): readonly StudioOilRibbonBristleLane[] {
  return planFixedAnchorBristleLanesFast(runsByHair, {
    loadBands: BRISTLE_LOAD_BANDS,
    dryLiftoff: BRISTLE_DRY_LIFTOFF,
    hysteresis: BRISTLE_BAND_HYSTERESIS,
    quantize,
    quantizedPathOf: quantizedRun,
    bandDepositOpacity: bandAnchorDeposit,
  });
}


  return {
    widthGauges,
    weldOrderedHairRuns,
    bandArraysAlongEachHair,
    quantizedRun,
    bandAnchorDeposit,
    planFixedAnchorBristleLanes,
  };
}
