import {
  StudioBristlePhysicsOilPlanner,
  planStudioBristlePhysicsOil,
  type StudioBristlePhysicsOilPlan,
} from "./studio-bristle-physics-oil";
import {
  StudioOilBristleLoadDynamicsPlanner,
  planStudioOilBristleLoadDynamics,
  type StudioOilBristleLoadDynamicsPlan,
} from "./studio-oil-bristle-load-dynamics";
import {
  createOilRibbonBristleHelpers,
  type PlannedBristleRun,
} from "./studio-oil-ribbon-carrier-bristle-helpers";
import {
  STUDIO_OIL_PHYSICS_REST_RADIUS_ANCHOR_STATIONS,
  type OilCarrierStation,
  type StudioOilRibbonBristleLane,
  type StudioOilRibbonCarrierBristleLoadDynamicsOptions,
  type StudioOilRibbonCarrierBristlePhysicsOptions,
  type StudioOilRibbonPath,
} from "./studio-oil-ribbon-carrier-types";
import {
  POINT_EPSILON,
  accumulatedOpacity,
  bristleCapPoint,
  clamp,
  finite,
  meanBy,
  quantize,
  quantizedPoints,
} from "./studio-oil-ribbon-geometry";

/**
 * Stations per emitted bristle run.
 *
 * The planner already varies each bristle's tooth per station (`hash2(si, 31 + i*7, seed)` in
 * `planOilBrushDabs` drives `radiusYRatio` and `opacity`), but collapsing a whole stroke into one
 * `mean()` width and one `mean()` opacity erased every bit of that: a 770 px oil stroke measured a
 * length-axis coefficient of variation of 0.002, i.e. it was constant along its own travel. Cutting
 * each hair into short runs lets the load change as the brush travels. Runs share their boundary
 * station with the next run, so the hair stays continuous.
 */
const BRISTLE_RUN_STATIONS = 3;

/** Stations each successive hair shifts its run boundaries by. Coprime-ish with the run length. */
const BRISTLE_RUN_PHASE_STRIDE = 1;

/** Normalised load below which a hair is off the paper and deposits nothing at all. */
export const BRISTLE_DRY_LIFTOFF = 0.2;

/**
 * Load bands the runs of one width gauge are quantised into - the stroke's tonal resolution.
 *
 * This used to be pinned at three by self-crossings rather than by tone: each band was its own
 * multiply pass, so N bands folded N alphas wherever a stroke crossed itself and the figure-eight
 * knot probe went 0.038 -> 0.084 -> 0.123 -> 0.135 (3/6/12/16 bands) against a limit three passes
 * only just cleared. Raising it bought interior tone and paid for it in dark knots.
 *
 * The shells below untie the two: a band's cost at a crossing is now zero regardless of the count,
 * so the constant is set by tone alone. Measured on a rendered stroke, the share of ink in the two
 * most-occupied tone bins falls 0.507 (3) -> 0.321 (6) -> 0.280 (12) -> 0.237 (16) -> 0.250 (24),
 * with entropy 3.41 -> 4.03 -> 4.37 -> 4.55 -> 4.57 bits. Sixteen is the knee: past it bands start
 * coming up empty (24 requested, 23 populated) and tone stops improving while the shell count, and
 * with it the repainted geometry, keeps growing.
 */
export const BRISTLE_LOAD_BANDS = 16;

/**
 * Virtual overlaps folded into one deposit. See `planStudioOilRibbonCarrier` for the body budget.
 *
 * Lowered 14 -> 6 because 14 put the fold deep in its own saturated regime, and that - not the load
 * signal - is what made every oil stroke read as two flat tones. `accumulatedOpacity` folds n
 * overlaps as `1 - (1-a)^n` clamped at 0.96, so at n=14 ANY per-dab alpha above about 0.2 lands on
 * the ceiling: two of the three load bands came out at exactly 0.96 and the whole loaded range
 * collapsed onto a single value.
 *
 * Measured on a rendered stroke - share of inked pixels in the two most-occupied tone bins, so
 * LOWER means more tonal range and less of the "단 2색" flatness that was reported:
 *   n=14 71.1% [0.574, 0.96, 0.96]    n=10 72.0% [0.456, 0.96, 0.96]    n=8 70.8%    n=7 70.6%
 *   n=6  54.6% [0.306, 0.902, 0.96]   n=5  58.0%                        n=3 60.3%
 * Six is the knee: above it the second band re-saturates onto the ceiling, below it the bands
 * start collapsing downward instead. Mean ink moves only 0.883 -> 0.847 and the ink standard
 * deviation is unchanged, so this buys tonal range without thinning the stroke.
 */
const BRISTLE_VIRTUAL_OVERLAPS = 3;

/**
 * Ridge-width classes the runs are split into before they are banded by load.
 *
 * Two jobs, one split. The first is texture: a run's width comes from its own hair
 * (`0.15 + radiusYRatio * 1.18`, a 9x range across hairs) but the emitted lane can only carry one
 * `lineWidth`, and the old code averaged that over a whole load band. Load and width are drawn
 * from independent hashes, so every band's width mean converged on the same global mean and the
 * bed rendered as hairs of one thickness - a bristle brush whose hairs are all identical is
 * exactly the "단 2색" flatness read from the other direction.
 *
 * The second is a precondition for the load shells below: a shell repaints its members' geometry,
 * so every run inside one gauge must stroke at the SAME width or a run would be laid down at two
 * different widths by two shells and halo. Splitting on width first makes each gauge homogeneous
 * and the shells exact.
 *
 * Three gauges, because gauges are the one axis that still folds at a self-crossing (shells remove
 * the fold inside a gauge but not between them), and three folds is the depth the knot gate is
 * already measured against.
 */
export const STUDIO_OIL_BRISTLE_WIDTH_GAUGES = 2;

/**
 * Smallest incremental deposit a shell may carry before it is folded into the next one.
 *
 * A shell that darkens what is under it by less than one 8-bit step cannot change the rendered
 * image, but it still costs a full repaint of every run at and above its band. 1/255 is that step;
 * the bands it absorbs are the ones whose mean loads landed close enough together that they were
 * going to render as one tone anyway.
 */
const BRISTLE_SHELL_VISIBLE_DEPOSIT = 1 / 255;

const {
  widthGauges,
  weldOrderedHairRuns,
  bandArraysAlongEachHair,
  quantizedRun,
  bandAnchorDeposit,
  planFixedAnchorBristleLanes,
} = createOilRibbonBristleHelpers({
  pointEpsilon: POINT_EPSILON,
  widthGauges: STUDIO_OIL_BRISTLE_WIDTH_GAUGES,
  loadBands: BRISTLE_LOAD_BANDS,
  dryLiftoff: BRISTLE_DRY_LIFTOFF,
  virtualOverlaps: BRISTLE_VIRTUAL_OVERLAPS,
  quantize,
  quantizedPoints,
  accumulatedOpacity,
});

export { bandAnchorDeposit, quantizedRun };

/**
 * Hairs the bed can carry — the shortest bristle list any station offers.
 *
 * Spread-free on purpose: `Math.min(...stations.map(...))` allocated a whole array and then pushed
 * one argument per station onto the call stack, which a 4096-station bed paid on every pointer
 * move. Same value, same order of comparison.
 */
export function resolveBristleCount(stations: readonly OilCarrierStation[]): number {
  let count = Number.POSITIVE_INFINITY;
  for (const station of stations) {
    const length = station.source.bristles.length;
    if (length < count) count = length;
  }
  return count;
}

/**
 * Every run one hair emits along the bed, in emission order.
 *
 * `reusable` names how many LEADING runs the caller has already proven unchanged and is handing
 * back in `cached`; the walk then resumes at the first run past them. Run boundaries are a
 * function of `bristleIndex` and the station index alone, and a run reads only the stations it
 * spans, so a reused run is exactly the object the full walk would have built — see
 * `StudioOilRibbonCarrierPlanner` for how a caller earns a non-zero `reusable`.
 */
export function buildBristleRunsForHair(
  stations: readonly OilCarrierStation[],
  bristleIndex: number,
  dynamics: StudioOilBristleLoadDynamicsPlan | undefined,
  physics: StudioBristlePhysicsOilPlan | undefined,
  cached: PlannedBristleRun[] = [],
  reusable = 0,
  mutateCachedInPlace = false,
): PlannedBristleRun[] {
  let emitted: PlannedBristleRun[];
  if (reusable > 0) {
    if (mutateCachedInPlace) {
      cached.length = reusable;
      emitted = cached;
    } else {
      emitted = cached.slice(0, reusable);
    }
  } else {
    emitted = [];
  }
  {
    // Each hair cuts its runs on a different phase. A run carries ONE load, so a run boundary is a
    // hard tonal step; with every hair cutting at stations 0, 5, 10, … those steps lined up across
    // the whole ribbon and the bed rendered as a stack of rectangular blocks with seams running
    // clean through it - the "각진" look, arriving through tone rather than through geometry.
    // Striding the phase by 2 spreads seven hairs over all five phases (0,2,4,1,3,0,2), so the
    // steps scatter into a mosaic instead of a grid. Nothing about the load itself changes.
    const phase = (bristleIndex * BRISTLE_RUN_PHASE_STRIDE) % BRISTLE_RUN_STATIONS;
    let runIndex = reusable - 1;
    for (
      let runOrigin = -phase + reusable * BRISTLE_RUN_STATIONS;
      runOrigin < stations.length - 1;
      runOrigin += BRISTLE_RUN_STATIONS
    ) {
      runIndex += 1;
      const runStart = Math.max(0, runOrigin);
      const runEnd = Math.min(stations.length - 1, runOrigin + BRISTLE_RUN_STATIONS);
      if (runEnd <= runStart) continue;
      const points: number[] = [];
      for (let index = runStart; index <= runEnd; index += 1) {
        const station = stations[index]!;
        const bristle = station.source.bristles[bristleIndex]!;
        // v1 bristle physics (flag-gated): the simulated tuft's contact
        // trajectory replaces the hashed per-station offset, in the same
        // radiusY units, so splay/hysteresis/clump-split drive the lane path.
        const offset = physics
          ? station.radiusY
            * physics.laneOffsetRatio[index * physics.laneCount + bristleIndex]!
          : station.radiusY * bristle.offsetRatio;
        // The body overhangs the outermost stations by a directional cap. A hair that stopped at
        // the station left that cap as smooth pigment, so every oil stroke began and ended with a
        // blunt untextured head. Reaching one point into the cap - at the same shoulder the body
        // outline turns on - carries the ridge and furrow all the way to the tip.
        if (index === 0) points.push(...bristleCapPoint(station, offset, -1));
        points.push(
          station.x + station.normalX * offset,
          station.y + station.normalY * offset,
        );
        if (index === stations.length - 1) points.push(...bristleCapPoint(station, offset, 1));
      }
      // One representative station per run rather than the run's mean. Averaging is what erased the
      // tooth: the per-station noise is independent, so a mean over six stations shrinks its
      // amplitude by √6 and a mean over a whole stroke annihilates it.
      const sampleIndex = Math.min(runEnd, runStart + ((runEnd - runStart) >> 1));
      const sample = stations[sampleIndex]!;
      const sampleBristle = sample.source.bristles[bristleIndex]!;
      let load = clamp(sample.opacity * sampleBristle.opacity, 0, 1);
      // Ridge width against lane pitch. The constant term used to be 0.15 — over half the final
      // width — which flattened the hairs' own diameters into one gauge no matter what the planner
      // hashed. Shifting the weight onto the ratio spreads the bed over 2.4x instead of 1.6x, so
      // fine hairs and clumped ones are visibly different strands. 0.15–0.37·radiusY still keeps
      // impasto readable at 1x while surviving the body opacity headroom reserved below.
      let width = Math.max(0.38, sample.radiusY * (0.075 + sampleBristle.radiusYRatio * 2.35));
      if (dynamics) {
        // v1 load dynamics (flag-gated): the lane's evolving film strength
        // scales the deposit and the flattened footprint widens the ridge.
        load = clamp(
          load * dynamics.laneFilmStrength[sampleIndex * dynamics.laneCount + bristleIndex]!,
          0,
          1,
        );
        width *= dynamics.footprintScale[sampleIndex]!;
      }
      if (physics) {
        // v1 bristle physics (flag-gated): simulated contact alpha modulates
        // the deposit (lifted/starving hairs thin) and simulated contact
        // radius flattens/thins the ridge width per lane.
        load = clamp(
          load * physics.laneLoadMultiplier[sampleIndex * physics.laneCount + bristleIndex]!,
          0,
          1,
        );
        width *= physics.laneWidthScale[sampleIndex * physics.laneCount + bristleIndex]!;
      }
      emitted.push({ points, load, width, bristleIndex, runIndex });
    }
  }
  return emitted;
}

/**
 * Bands, welds and shells a finished run bed into lanes.
 *
 * Split out of `planBristleLanes` so an incremental caller can hand over a run bed it assembled
 * from a verified prefix. Everything from here down reads the WHOLE bed by design — the load span,
 * the band means and the telescoping shell deltas are all stroke-global — so this stage always
 * runs in full, and it is the one that decides tone. The saved work is upstream, in the geometry
 * the runs carry.
 */
export function planBristleLanesFromRuns(
  runsByHair: readonly (readonly PlannedBristleRun[])[],
  banding: "observed-span-v1" | "fixed-anchor-v2",
): readonly StudioOilRibbonBristleLane[] {
  if (banding === "fixed-anchor-v2") {
    return runsByHair.some((runs) => runs.length > 0)
      ? planFixedAnchorBristleLanes(runsByHair)
      : [];
  }

  let minimumLoad = Number.POSITIVE_INFINITY;
  let maximumLoad = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (const hair of runsByHair) {
    for (const run of hair) {
      minimumLoad = Math.min(minimumLoad, run.load);
      maximumLoad = Math.max(maximumLoad, run.load);
      count += 1;
    }
  }
  if (count === 0) return [];
  const span = maximumLoad - minimumLoad;
  const bandsByHair = bandArraysAlongEachHair(runsByHair, minimumLoad, span);
  const lanes: StudioOilRibbonBristleLane[] = [];
  for (const gauge of widthGauges(runsByHair)) {
    const bands: PlannedBristleRun[][] = new Array(BRISTLE_LOAD_BANDS);
    for (let b = 0; b < BRISTLE_LOAD_BANDS; b += 1) bands[b] = [];
    for (let hi = 0; hi < gauge.hairIndices.length; hi += 1) {
      const h = gauge.hairIndices[hi]!;
      const hairRuns = runsByHair[h]!;
      const hairBands = bandsByHair[h]!;
      for (let r = 0; r < hairRuns.length; r += 1) {
        const band = hairBands[r]!;
        if (band < 0) continue;
        bands[band]!.push(hairRuns[r]!);
      }
    }
    for (let band = 0; band < BRISTLE_LOAD_BANDS; band += 1) {
      bands[band] = weldOrderedHairRuns(bands[band]!);
    }

    // Target deposit per band, monotone in load. Flat overlap count, deliberately: the bands are
    // ALREADY ordered by load, so scaling the overlap count by the band index applied that
    // ordering a second time and pushed the top of the load range onto `accumulatedOpacity`'s
    // 0.96 clamp - measured across 288 planned strokes, 126 emitted only TWO distinct lane
    // opacities and none ever exceeded three.
    const occupied: { band: number; target: number; runs: PlannedBristleRun[] }[] = [];
    let previousTarget = 0;
    for (const [band, runs] of bands.entries()) {
      if (runs.length === 0) continue;
      const target = Math.max(
        previousTarget,
        accumulatedOpacity(meanBy(runs, (run) => run.load), BRISTLE_VIRTUAL_OVERLAPS),
      );
      occupied.push({ band, target, runs });
      previousTarget = target;
    }

    // Cumulative shells, not one pass per band. Shell k carries every run in band >= k, so a
    // pixel in band m is painted by shells 0..m and its folded transmittance is the telescoping
    // product of (1 - delta), which is exactly 1 - target(m). Two arms crossing at bands i and m
    // are jointly covered by shells 0..max(i, m) and each shell is ONE paint, so the crossing
    // lands on max(target) instead of folding both - the knot cost of a band goes to zero and the
    // count stops being capped by self-crossings.
    //
    // Built as SUFFIXES from the outermost band inward, and quantised once per run. A run in band
    // m belongs to shells 0..m, and the straightforward `slice(index).flatMap(...).map(quantise)`
    // re-walked and re-quantised its coordinates once for every one of those shells — on a
    // 1300-station scribble that redundancy was most of the planner's time. Shell k is exactly
    // `band k ++ shell k+1`, and the frozen path objects are shared, so the emitted plan is
    // identical while each coordinate is touched once.
    // The deposit walk runs FIRST and touches no geometry, so a shell whose deposit cannot survive
    // 8-bit quantisation is never built at all. Materialising every band's suffix up front and
    // discarding the skipped ones measured slower than the redundant version it replaced.
    //
    // A shell repaints every run at and above its band, so it is the most expensive thing this
    // planner emits - measured, the shells raise an oil stroke's lane path data about 6x. A shell
    // that is skipped deliberately does NOT advance `carried`, which leaves the skipped band's
    // target to the next shell that IS worth painting, so tone stays exact instead of drifting.
    const emitted: { index: number; band: number; delta: number }[] = [];
    let carried = 0;
    for (let index = 0; index < occupied.length; index += 1) {
      const entry = occupied[index]!;
      // Incremental deposit that lands the fold on this band's target given everything already
      // laid by the shells outside it.
      const delta = carried >= 1
        ? 0
        : clamp(1 - (1 - entry.target) / (1 - carried), 0, 1);
      if (delta < BRISTLE_SHELL_VISIBLE_DEPOSIT) continue;
      carried = entry.target;
      emitted.push({ index, band: entry.band, delta });
    }

    // Built inward from the outermost emitted shell, and quantised once per run. A run in band m
    // belongs to shells 0..m, and the straightforward `slice(index).flatMap(...)` re-walked and
    // re-quantised its coordinates once for every one of those shells — on a 1300-station scribble
    // that redundancy was most of the planner's time. Shell k is exactly `bands k..next ++ shell
    // next`, and the frozen path objects are shared, so the emitted plan is identical while each
    // coordinate is quantised once.
    const shells: (readonly StudioOilRibbonPath[])[] = new Array(emitted.length);
    for (let slot = emitted.length - 1; slot >= 0; slot -= 1) {
      const from = emitted[slot]!.index;
      const to = emitted[slot + 1]?.index ?? occupied.length;
      const own: StudioOilRibbonPath[] = [];
      for (let index = from; index < to; index += 1) {
        for (const run of occupied[index]!.runs) own.push(quantizedRun(run));
      }
      const outer = shells[slot + 1];
      shells[slot] = outer ? own.concat(outer) : own;
    }
    for (const [slot, shell] of emitted.entries()) {
      lanes.push(Object.freeze({
        runs: Object.freeze(shells[slot]!),
        lineWidth: quantize(gauge.lineWidth),
        opacity: quantize(shell.delta),
        loadBand: shell.band,
      }));
    }
  }
  return Object.freeze(lanes);
}

export function planBristleLanes(
  stations: readonly OilCarrierStation[],
  dynamics?: StudioOilBristleLoadDynamicsPlan,
  physics?: StudioBristlePhysicsOilPlan,
  banding: "observed-span-v1" | "fixed-anchor-v2" = "observed-span-v1",
): readonly StudioOilRibbonBristleLane[] {
  if (stations.length < 2) return [];
  const bristleCount = resolveBristleCount(stations);
  const runsByHair: PlannedBristleRun[][] = new Array(bristleCount);
  for (let bristleIndex = 0; bristleIndex < bristleCount; bristleIndex += 1) {
    runsByHair[bristleIndex] = buildBristleRunsForHair(stations, bristleIndex, dynamics, physics);
  }
  return planBristleLanesFromRuns(runsByHair, banding);
}

/**
 * Pressure proxy used when the dynamics flag is enabled without explicit
 * pressures: inverts the planner's non-tap station opacity map
 * (`0.16 + pressureFeel·0.38 + n2·0.045`, clamped to [0.14, 0.62]). A proxy —
 * programs that own the raw stylus samples should pass `pressures` instead.
 */
function pressureProxyFromStationOpacity(opacity: number): number {
  return clamp((opacity - 0.16) / 0.38, 0, 1);
}

/**
 * The tuft's rest half-width for this bed. See `restRadiusAnchor`.
 *
 * The default window sums the same values in the same order `meanBy` does, so a stroke shorter
 * than the window produces a bit-for-bit identical anchor — and past it the anchor cancels out of
 * everything the program publishes anyway.
 */
function tuftRestRadiusPx(
  stations: readonly OilCarrierStation[],
  anchor: "stroke-mean-v1" | "settled-prefix-v2" | undefined,
): number {
  if (anchor === "stroke-mean-v1") return meanBy(stations, (station) => station.radiusY);
  const count = Math.min(stations.length, STUDIO_OIL_PHYSICS_REST_RADIUS_ANCHOR_STATIONS);
  if (count === 0) return 0;
  let sum = 0;
  for (let index = 0; index < count; index += 1) sum += stations[index]!.radiusY;
  return sum / count;
}

/**
 * A per-station series both programs read through `sampleSeries`, which HOLDS a short series at
 * its last value — so a station already marched would read a number that moves as the stroke
 * grows. Absent or exactly station-length is stable; anything else is not.
 */
export function seriesSpansStations(
  series: readonly number[] | undefined,
  stationCount: number,
): boolean {
  return series === undefined || series.length === 0 || series.length >= stationCount;
}

/** True once the anchor can no longer move, which is what makes the physics prefix reusable. */
export function tuftRestRadiusIsFrozen(
  stations: readonly OilCarrierStation[],
  anchor: "stroke-mean-v1" | "settled-prefix-v2" | undefined,
): boolean {
  return anchor !== "stroke-mean-v1"
    && stations.length >= STUDIO_OIL_PHYSICS_REST_RADIUS_ANCHOR_STATIONS;
}

interface PhysicsInputScratch {
  readonly stationXs: number[];
  readonly stationYs: number[];
  readonly pressures: number[];
  settled: number;
  hasProxyPressures: boolean;
  firstStation: OilCarrierStation | undefined;
  boundaryStation: OilCarrierStation | undefined;
}

interface LoadInputScratch {
  readonly pressures: number[];
  settled: number;
  hasProxyPressures: boolean;
  firstStation: OilCarrierStation | undefined;
  boundaryStation: OilCarrierStation | undefined;
}

const physicsInputScratchByPlanner = new WeakMap<StudioBristlePhysicsOilPlanner, PhysicsInputScratch>();
const loadInputScratchByPlanner = new WeakMap<StudioOilBristleLoadDynamicsPlanner, LoadInputScratch>();

export function planBristlePhysics(
  stations: readonly OilCarrierStation[],
  options: StudioOilRibbonCarrierBristlePhysicsOptions,
  /**
   * Live stroke only: a retained tuft plus the station prefix this planner has already proven
   * byte-identical. Absent (batch, export, settle) simulates the whole stroke as before.
   */
  resume?: { readonly planner: StudioBristlePhysicsOilPlanner; readonly settled: number },
): StudioBristlePhysicsOilPlan | undefined {
  if (stations.length < 2) return undefined;
  const laneCount = resolveBristleCount(stations);
  if (laneCount <= 0) return undefined;
  const hasExplicitPressures = Boolean(options.pressures && options.pressures.length > 0);
  let stationXs: number[];
  let stationYs: number[];
  let pressures: readonly number[];
  if (resume) {
    let scratch = physicsInputScratchByPlanner.get(resume.planner);
    if (!scratch) {
      scratch = {
        stationXs: [],
        stationYs: [],
        pressures: [],
        settled: 0,
        hasProxyPressures: false,
        firstStation: undefined,
        boundaryStation: undefined,
      };
      physicsInputScratchByPlanner.set(resume.planner, scratch);
    }
    const n = stations.length;
    const prevSettled = scratch.settled;
    const canReusePrefix =
      prevSettled > 0
      && resume.settled >= prevSettled
      && n >= prevSettled
      && scratch.firstStation === stations[0]
      && scratch.boundaryStation === stations[prevSettled - 1];
    const start = canReusePrefix ? prevSettled : 0;
    scratch.stationXs.length = n;
    scratch.stationYs.length = n;
    for (let i = start; i < n; i += 1) {
      const station = stations[i]!;
      scratch.stationXs[i] = station.x;
      scratch.stationYs[i] = station.y;
    }
    stationXs = scratch.stationXs;
    stationYs = scratch.stationYs;
    if (hasExplicitPressures) {
      pressures = options.pressures!;
      scratch.hasProxyPressures = false;
    } else {
      const pressureStart = canReusePrefix && scratch.hasProxyPressures ? prevSettled : 0;
      scratch.pressures.length = n;
      for (let i = pressureStart; i < n; i += 1) {
        scratch.pressures[i] = pressureProxyFromStationOpacity(stations[i]!.opacity);
      }
      pressures = scratch.pressures;
      scratch.hasProxyPressures = true;
    }
    const nextSettled = Math.min(resume.settled, n);
    scratch.settled = nextSettled;
    scratch.firstStation = stations[0];
    scratch.boundaryStation = nextSettled > 0 ? stations[nextSettled - 1] : undefined;
  } else {
    stationXs = stations.map((station) => station.x);
    stationYs = stations.map((station) => station.y);
    pressures = hasExplicitPressures
      ? options.pressures!
      : stations.map((station) => pressureProxyFromStationOpacity(station.opacity));
  }
  const input = {
    stationXs,
    stationYs,
    laneCount,
    seed: Math.floor(finite(options.seed, 0)),
    // Tuft rest half-width — the offset stream's normalization radius.
    // Stroke-global by design — and the reason a physics program's bristle runs are never reused
    // across a pointer move: this normalization radius moves with every appended station, so the
    // whole simulated bed legitimately differs. See `StudioOilRibbonCarrierPlanner`.
    baseRadiusPx: tuftRestRadiusPx(stations, options.restRadiusAnchor),
    pressures,
    ...(options.speeds ? { speeds: options.speeds } : {}),
    ...(options.tiltX !== undefined ? { tiltX: options.tiltX } : {}),
    ...(options.tiltY !== undefined ? { tiltY: options.tiltY } : {}),
    ...(options.bristleCount !== undefined
      ? { bristleCount: options.bristleCount }
      : {}),
    ...(options.initialLoad !== undefined
      ? { initialLoad: options.initialLoad }
      : {}),
  };
  // One construction site for the input, so the resumable path cannot be fed a different stroke
  // than the batch path would have been.
  return resume
    ? resume.planner.plan(input, resume.settled)
    : planStudioBristlePhysicsOil(input);
}

export function planLoadDynamics(
  stations: readonly OilCarrierStation[],
  options: StudioOilRibbonCarrierBristleLoadDynamicsOptions,
  /**
   * Live stroke only: a retained march plus the station prefix this planner has already proven
   * byte-identical. Absent (batch, export, settle) marches the whole stroke as before.
   */
  resume?: { readonly planner: StudioOilBristleLoadDynamicsPlanner; readonly settled: number },
): StudioOilBristleLoadDynamicsPlan | undefined {
  if (stations.length < 2) return undefined;
  const laneCount = resolveBristleCount(stations);
  if (laneCount <= 0) return undefined;
  const hasExplicitPressures = Boolean(options.pressures && options.pressures.length > 0);
  let pressures: readonly number[];
  if (resume && !hasExplicitPressures) {
    let scratch = loadInputScratchByPlanner.get(resume.planner);
    if (!scratch) {
      scratch = {
        pressures: [],
        settled: 0,
        hasProxyPressures: false,
        firstStation: undefined,
        boundaryStation: undefined,
      };
      loadInputScratchByPlanner.set(resume.planner, scratch);
    }
    const n = stations.length;
    const prevSettled = scratch.settled;
    const canReusePrefix =
      prevSettled > 0
      && scratch.hasProxyPressures
      && resume.settled >= prevSettled
      && n >= prevSettled
      && scratch.firstStation === stations[0]
      && scratch.boundaryStation === stations[prevSettled - 1];
    const start = canReusePrefix ? prevSettled : 0;
    scratch.pressures.length = n;
    for (let i = start; i < n; i += 1) {
      scratch.pressures[i] = pressureProxyFromStationOpacity(stations[i]!.opacity);
    }
    pressures = scratch.pressures;
    const nextSettled = Math.min(resume.settled, n);
    scratch.settled = nextSettled;
    scratch.hasProxyPressures = true;
    scratch.firstStation = stations[0];
    scratch.boundaryStation = nextSettled > 0 ? stations[nextSettled - 1] : undefined;
  } else {
    pressures = hasExplicitPressures
      ? options.pressures!
      : stations.map((station) => pressureProxyFromStationOpacity(station.opacity));
    if (resume) {
      const scratch = loadInputScratchByPlanner.get(resume.planner);
      if (scratch) scratch.hasProxyPressures = false;
    }
  }
  const input = {
    stationCount: stations.length,
    laneCount,
    seed: Math.floor(finite(options.seed, 0)),
    pressures,
    ...(options.speeds ? { speeds: options.speeds } : {}),
    ...(options.initialLoad !== undefined ? { initialLoad: options.initialLoad } : {}),
    ...(options.depletionRate !== undefined
      ? { depletionRate: options.depletionRate }
      : {}),
  };
  // One construction site for the input, so the resumable path cannot be fed a different stroke
  // than the batch path would have been.
  return resume
    ? resume.planner.plan(input, resume.settled)
    : planStudioOilBristleLoadDynamics(input);
}

/**
 * Leading runs of one hair whose spans lie wholly inside the settled station prefix.
 *
 * Walks the same origins the builder does rather than closing the form, so the two can never
 * disagree about which run is which — the count is what matters, and each step is a comparison.
 */
export function reusableRunCountForHair(
  bristleIndex: number,
  stationCount: number,
  settledStations: number,
  cachedLength: number,
): number {
  if (settledStations < 2 || stationCount < 2 || cachedLength === 0) return 0;
  const phase = (bristleIndex * BRISTLE_RUN_PHASE_STRIDE) % BRISTLE_RUN_STATIONS;
  const maxSettledOrigin = Math.min(stationCount - 2, settledStations - 1 - BRISTLE_RUN_STATIONS);
  if (-phase > maxSettledOrigin) return 0;
  const count = Math.floor((maxSettledOrigin + phase) / BRISTLE_RUN_STATIONS) + 1;
  return Math.min(count, cachedLength);
}
