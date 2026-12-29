/**
 * Continuous carrier for oil/acrylic paint.
 *
 * `planOilBrushDabs` remains the deterministic pressure/material station planner, but rendering
 * every station as an ellipse exposes a row of beads on long strokes. This adapter converts those
 * stations into one variable-width, direction-following body and five continuous bristle lanes.
 * Canvas and SVG consume the same quantized geometry.
 */

import { StudioBristlePhysicsOilPlanner } from "./studio-bristle-physics-oil";
import {
  studioOilRibbonProgramsFromSet,
  type StudioBrushOilProgramSet,
} from "./studio-brush-engine-program-set";
import { STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS } from "./studio-brush-symmetry";
import { StudioOilBristleLoadDynamicsPlanner } from "./studio-oil-bristle-load-dynamics";
import {
  StudioFixedAnchorBristleLanePlanner,
  assembleIncrementalOilBodyPath,
  createIncrementalOilBodyCache,
  resetIncrementalOilBodyCache,
} from "./studio-oil-ribbon-fixed-anchor";
import {
  BRISTLE_BAND_HYSTERESIS,
  type PlannedBristleRun,
} from "./studio-oil-ribbon-carrier-bristle-helpers";
import {
  BRISTLE_DRY_LIFTOFF,
  BRISTLE_LOAD_BANDS,
  STUDIO_OIL_BRISTLE_WIDTH_GAUGES,
  bandAnchorDeposit,
  buildBristleRunsForHair,
  planBristleLanes,
  planBristleLanesFromRuns,
  planBristlePhysics,
  planLoadDynamics,
  quantizedRun,
  reusableRunCountForHair,
  seriesSpansStations,
  tuftRestRadiusIsFrozen,
} from "./studio-oil-ribbon-bristle-lanes";
import {
  STUDIO_OIL_RIBBON_CARRIER_VERSION,
  type OilCarrierStation,
  type SmoothedOilCarrierGeometry,
  type StudioOilRibbonBristleLane,
  type StudioOilRibbonCarrierOptions,
  type StudioOilRibbonCarrierPlan,
  type StudioOilRibbonPath,
} from "./studio-oil-ribbon-carrier-types";
import {
  OIL_BODY_CAP_SHOULDER,
  OIL_BODY_CAP_SHOULDER_WIDTH,
  OIL_GEOMETRY_SMOOTHING_RADIUS,
  OIL_STATION_TANGENT_RADIUS,
  accumulatedOpacity,
  bodyCapLength,
  collectStations,
  collectStationsFrom,
  directionalTap,
  meanStationOpacity,
  normalizedDabs,
  quantize,
  smoothGeometryFrom,
  studioOilRibbonPathData,
  traceStudioOilRibbonPath,
  variableWidthBody,
} from "./studio-oil-ribbon-geometry";
import {
  STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
  STUDIO_OIL_IMPASTO_RELIEF_OVERLAY_VERSION,
  StudioImpastoReliefPlanner,
  buildImpastoReliefField,
  planImpastoReliefOverlayLanes,
  type ImpastoDirtyRect,
  type ImpastoFilmCursor,
  type ImpastoReliefField,
  type ImpastoReliefFieldSnapshot,
  type ImpastoReliefGrid,
  type ImpastoReliefPoint,
  type ImpastoReliefRunShape,
  type PlannedImpastoReliefRun,
} from "./studio-oil-ribbon-impasto-relief";
import {
  paintStudioOilRibbonCarrier,
  paintStudioOilRibbonCarrierOverlay,
  paintStudioOilRibbonHit,
  resolveStudioOilReliefPaintStyle,
  studioOilRibbonPaintIsHitPass,
} from "./studio-oil-ribbon-paint";
import { applyStudioOilWetIntoWetStroke } from "./studio-oil-wet-into-wet";

import { FX_OIL_DAB_VERIFIED_PREFIX_MAP } from "./studio-fx-brush-oil-incremental";
import type { FxOilDab } from "../workspace/fx-brush";

export {
  STUDIO_OIL_PHYSICS_REST_RADIUS_ANCHOR_STATIONS,
  STUDIO_OIL_RIBBON_CARRIER_VERSION,
} from "./studio-oil-ribbon-carrier-types";

export type {
  OilCarrierStation,
  SmoothedOilCarrierGeometry,
  StudioOilRibbonBristleLane,
  StudioOilRibbonCarrierBristleLoadDynamicsOptions,
  StudioOilRibbonCarrierBristlePhysicsOptions,
  StudioOilRibbonCarrierOptions,
  StudioOilRibbonCarrierPlan,
  StudioOilRibbonImpastoReliefKind,
  StudioOilRibbonImpastoReliefLane,
  StudioOilRibbonNativeReadback,
  StudioOilRibbonNativeSurface,
  StudioOilRibbonPaintContext,
  StudioOilRibbonPaintInput,
  StudioOilRibbonPaintReceipt,
  StudioOilRibbonPath,
  StudioOilRibbonPathSink,
} from "./studio-oil-ribbon-carrier-types";

export {
  STUDIO_OIL_BRISTLE_WIDTH_GAUGES,
  STUDIO_OIL_IMPASTO_RELIEF_HIGHLIGHT_COLOR,
  STUDIO_OIL_IMPASTO_RELIEF_OVERLAY_VERSION,
  StudioImpastoReliefPlanner,
  applyStudioOilWetIntoWetStroke,
  buildImpastoReliefField,
  paintStudioOilRibbonCarrier,
  paintStudioOilRibbonCarrierOverlay,
  paintStudioOilRibbonHit,
  planImpastoReliefOverlayLanes,
  resolveStudioOilReliefPaintStyle,
  studioOilRibbonPaintIsHitPass,
  studioOilRibbonPathData,
  traceStudioOilRibbonPath,
  type ImpastoDirtyRect,
  type ImpastoFilmCursor,
  type ImpastoReliefField,
  type ImpastoReliefFieldSnapshot,
  type ImpastoReliefGrid,
  type ImpastoReliefPoint,
  type ImpastoReliefRunShape,
  type PlannedImpastoReliefRun,
};

/**
 * Which carrier programs a given oil/acrylic lane runs.
 *
 * This replaces an either/or `brush === ...` chain that was duplicated in the Canvas renderer and
 * the SVG exporter. The chain could only ever grant ONE program, so a lane could not be both
 * loaded and impasto, and every lane that was not one of the three demo ids fell through to the
 * plain carrier - which is why oil--filbert-ribbon, oil--impasto-ribbon and brush--oil-lanes all
 * painted the same bed. Returning the option object from one place makes combinations expressible
 * and keeps the two renderers from drifting into disagreeing about a stroke's programs.
 *
 * The matrix is physical, not decorative:
 * - a filbert is a loaded tuft, so it splays under pressure          -> bristlePhysics
 * - impasto is that same tuft leaving standing ridges                -> bristlePhysics + relief
 * - flat and acrylic-stiff declare a HARD tip: flat instruments whose mechanism is not tuft
 *   splay, so they stay off the sim (acrylic is already separated by its fast-setting body)
 * - brush--oil-lanes stays plain, which is what now distinguishes it from the filbert
 * - the product oil/acrylic beds run all three: a loaded tuft that depletes as it travels and
 *   leaves ridges is what those tools sell
 */
export function studioOilRibbonProgramsForBrush(
  brush: string,
  seed: number,
  /**
   * A program set carried by the stroke or the saved brush. When present it REPLACES the id
   * matrix below rather than merging with it, because a user brush's program set is a complete
   * statement of what that brush is - merging would make it impossible to turn a preset's own
   * program off. Absent, the matrix runs unchanged and every shipped preset keeps a byte-identical
   * plan, which the program-set contract test pins for all seven ids and the default.
   */
  programs?: StudioBrushOilProgramSet | null,
): StudioOilRibbonCarrierOptions | undefined {
  if (programs) return studioOilRibbonProgramsFromSet(programs, seed);
  const bristlePhysics = { enabled: true, seed } as const;
  switch (brush) {
    case "brush--bristle-physics":
      // The mechanics showcase runs BOTH mechanical programs. It has to stay distinguishable from
      // oil--filbert-ribbon, which now also runs the sim: with the sim alone the two planned
      // identical beds (same lane widths, same opacities). Quarantining the demo instead is not
      // available - it is a pinned experimental lane and the governance audit keeps it through its
      // lab period - so it earns its own identity rather than losing its row.
      return { bristlePhysics, bristleLoadDynamics: { enabled: true, seed } };
    case "brush--bristle-depletion":
      return { bristleLoadDynamics: { enabled: true, seed } };
    case "brush--impasto-relief":
      return { impastoRelief: { enabled: true } };
    case "oil--filbert-ribbon":
      return { bristlePhysics };
    case "oil--impasto-ribbon":
      return { bristlePhysics, impastoRelief: { enabled: true } };
    case "oil":
    case "acrylic":
      return { bristlePhysics, bristleLoadDynamics: { enabled: true, seed }, impastoRelief: { enabled: true } };
    default:
      return undefined;
  }
}

export function planStudioOilRibbonCarrier(
  inputDabs: readonly FxOilDab[],
  options?: StudioOilRibbonCarrierOptions,
): StudioOilRibbonCarrierPlan {
  const dabs = normalizedDabs(Array.isArray(inputDabs) ? inputDabs : []);
  const stations = collectStations(dabs);
  const averageOpacity = meanStationOpacity(stations);
  const bodyOnly = options?.bodyOnly === true;
  const loadDynamicsOptions = options?.bristleLoadDynamics;
  const dynamics = !bodyOnly && loadDynamicsOptions?.enabled === true
    ? planLoadDynamics(stations, loadDynamicsOptions)
    : undefined;
  // v1 bristle physics touches ONLY the bristle lanes: body geometry/opacity
  // stay byte-identical so the pinned lane inherits the settled silhouette.
  const bristlePhysicsOptions = options?.bristlePhysics;
  const physics = !bodyOnly && bristlePhysicsOptions?.enabled === true
    ? planBristlePhysics(stations, bristlePhysicsOptions)
    : undefined;
  // The relief overlay is additive only: enabling it must never change the base plan fields, and
  // NOT enabling it must not even add the key (legacy plans stay structurally identical).
  const impastoReliefLanes = !bodyOnly && options?.impastoRelief?.enabled === true
    ? planImpastoReliefOverlayLanes(stations)
    : undefined;
  return Object.freeze({
    version: STUDIO_OIL_RIBBON_CARRIER_VERSION,
    sourceStationCount: stations.length,
    body: stations.length === 0
      ? null
      : stations.length === 1
        ? directionalTap(stations[0]!)
        : variableWidthBody(stations),
    // Body is the paint the bristles have already spread — a film UNDER the ridges, not a slab
    // beside them. Two virtual overlaps put it at 0.68 while the lowest band a hair can deposit
    // came out at 0.65, so every furrow lighter than the film was invisible by construction and
    // only the top two or three bands ever showed: a flat slab with a few dark decals on it, which
    // is exactly how the bed was reported. One overlap is the film itself, and it leaves the whole
    // band range visible against it.
    bodyOpacity: quantize(accumulatedOpacity(averageOpacity, 1)),
    bristleLanes: bodyOnly
      ? Object.freeze([])
      : planBristleLanes(stations, dynamics, physics, options?.bristleBanding),
    repeatedBodyStampCount: 0,
    ...(impastoReliefLanes ? { impastoReliefLanes } : {}),
  });
}

/**
 * Growing-stroke carrier planner: the same plan `planStudioOilRibbonCarrier` returns, without
 * rebuilding the parts of it that an append cannot have changed.
 *
 * ## Why the batch planner is the wrong shape for a live stroke
 *
 * A live oil stroke replans the whole carrier on every pointer frame. Measured on this tree at a
 * 2906-dab bed that is ~17 ms per move, and at the 4096-dab cap ~28 ms — both past a 60 Hz frame
 * on their own, before a single pixel is painted, and both paid again on the next move.
 *
 * ## What is settled, and why it is exactly settled
 *
 * The chain is `dabs → smoothed geometry → stations → bristle runs`, and every stage reads a
 * BOUNDED window:
 *   - `smoothGeometry` weights ±6 neighbours at most, and its first/last raw passthrough only
 *     touches the two ends;
 *   - `tangentAt` reads ±2 geometry entries;
 *   - a bristle run reads only the stations it spans, plus the cap at index 0.
 * So with a byte-equal dab prefix of `identical`, geometry is settled to `identical - 6` entries
 * and stations to `identical - 8` — the N−8 settled prefix the 2026-08-22 carrier anatomy
 * measured. A run is settled while its UNCLAMPED end index stays inside that station prefix,
 * which also keeps it clear of the end cap the last station carries.
 *
 * The verification is object identity on the dab array, not a field compare: `FxOilDabPlanner`
 * hands its own verified prefix back as the same `FxOilDab` objects, so identity is both the
 * cheapest test available and strictly stronger than comparing the fields this planner reads.
 * Anything it cannot prove is rebuilt, so a wrong reuse is not expressible.
 *
 * ## What is NOT settled, and stays a full pass
 *
 * Banding, band means and the telescoping shell deltas are stroke-global by design: the load span
 * comes from the observed minimum and maximum, so one append can re-band every run. That stage
 * therefore always runs in full (`planBristleLanesFromRuns`), and the plan this class returns is
 * byte-identical to the batch planner's rather than an incremental approximation of it. Removing
 * the global aggregation itself is the separate, tone-changing `fixed-anchor-v2` work
 * (docs/perf/brush-advancement-roadmap-2026-08-22.md §3).
 *
 * The v1 load-dynamics and bristle-physics programs publish per-station arrays that are replanned
 * across the whole bed, so their runs are never reused — geometry and stations still are. The
 * impasto relief overlay reads stations only, so `StudioImpastoReliefPlanner` resumes on the same
 * settled boundary for all three of its stages: the height rasters, the shading of the cells whose
 * neighbourhood moved, and the flank runs sampled off them. Bucketing the runs into tone lanes is
 * the one relief stage still run in full, for the same reason the bristle banding is.
 */
export class StudioOilRibbonCarrierPlanner {
  private optionsKey: string | null = null;
  private dabs: readonly FxOilDab[] = [];
  private lastTagPlanner: object | null = null;
  private lastTagGeneration = -1;
  private geometry: SmoothedOilCarrierGeometry[] = [];
  private stations: OilCarrierStation[] = [];
  private runsByHair: PlannedBristleRun[][] = [];
  private lastReusedRuns = 0;
  private lastSettledStations = 0;
  /** Hair count the retained runs were built for; -1 until the first plan. */
  private lastBristleCount = -1;
  private cachedOpacityPrefixLen = 0;
  private cachedOpacityPrefixSum = 0;
  private cachedBristlePrefixLen = 0;
  private cachedBristlePrefixMin = Number.POSITIVE_INFINITY;
  private readonly bodyCache = createIncrementalOilBodyCache();
  /**
   * Retained load-dynamics march. The program is strictly causal in the station index, so unlike
   * the bristle-physics program (whose `baseRadiusPx` is a stroke-global mean) its settled prefix
   * is byte-stable under an append and is kept across pointer frames.
   */
  private readonly loadDynamics = new StudioOilBristleLoadDynamicsPlanner();
  /**
   * Retained bristle-physics tuft. Causal in the station index once the rest-radius anchor is
   * frozen (`restRadiusAnchor`), which is what lets the already-drawn hairs stop being
   * re-simulated on every pointer frame.
   */
  private readonly bristlePhysics = new StudioBristlePhysicsOilPlanner();
  /**
   * Retained impasto height field and the relief runs cut from it. Reads stations only, and only
   * the settled prefix is baked, so it resumes on the same boundary the bristle runs do.
   */
  private readonly impastoRelief = new StudioImpastoReliefPlanner();
  private readonly fixedAnchorLanes = new StudioFixedAnchorBristleLanePlanner<PlannedBristleRun>();

  /** Runs reused from the previous call. Diagnostics and identity tests only. */
  get reusedRuns(): number {
    return this.lastReusedRuns;
  }

  /** Stations proven settled on the previous call. Diagnostics and identity tests only. */
  get settledStations(): number {
    return this.lastSettledStations;
  }

  /** Relief runs reused from the previous call. Diagnostics and identity tests only. */
  get reusedReliefRuns(): number {
    return this.impastoRelief.reusedRuns;
  }

  /** The retained relief shading tile. Diagnostics and identity tests only. */
  get reliefField(): ImpastoReliefFieldSnapshot | null {
    return this.impastoRelief.snapshot();
  }

  reset(): void {
    this.optionsKey = null;
    this.dabs = [];
    this.lastTagPlanner = null;
    this.lastTagGeneration = -1;
    this.geometry = [];
    this.stations = [];
    this.runsByHair = [];
    this.lastReusedRuns = 0;
    this.lastSettledStations = 0;
    this.lastBristleCount = -1;
    this.cachedOpacityPrefixLen = 0;
    this.cachedOpacityPrefixSum = 0;
    this.cachedBristlePrefixLen = 0;
    this.cachedBristlePrefixMin = Number.POSITIVE_INFINITY;
    resetIncrementalOilBodyCache(this.bodyCache);
    this.loadDynamics.reset();
    this.bristlePhysics.reset();
    this.impastoRelief.reset();
    this.fixedAnchorLanes.reset();
  }

  plan(
    inputDabs: readonly FxOilDab[],
    options?: StudioOilRibbonCarrierOptions,
  ): StudioOilRibbonCarrierPlan {
    const tag = Array.isArray(inputDabs)
      ? FX_OIL_DAB_VERIFIED_PREFIX_MAP.get(inputDabs)
      : undefined;
    const dabs = tag !== undefined
      ? inputDabs
      : normalizedDabs(Array.isArray(inputDabs) ? inputDabs : []);
    // Any option that reaches the plan invalidates the retained bed when it moves. Cheap: the
    // options object is a handful of flags and scalars, never per-sample data of stroke length.
    const optionsKey = JSON.stringify(options ?? null);
    if (optionsKey !== this.optionsKey) {
      this.reset();
      this.optionsKey = optionsKey;
    }

    const previous = this.dabs;
    const shared = Math.min(previous.length, dabs.length);
    let identical = 0;
    if (
      tag !== undefined
      && tag.planner === this.lastTagPlanner
      && tag.generation === this.lastTagGeneration
      && tag.reusedCount <= shared
    ) {
      identical = tag.reusedCount;
      while (identical < shared && previous[identical] === dabs[identical]) identical += 1;
    } else {
      while (identical < shared && previous[identical] === dabs[identical]) identical += 1;
    }
    this.lastTagPlanner = tag?.planner ?? null;
    this.lastTagGeneration = tag?.generation ?? -1;
    if (identical === 0) {
      // Nothing survives — the lattice refit at the dab cap, a new stroke, an undo. Drop the
      // retained bed BEFORE building the replacement rather than holding two full generations
      // of 4096 stations × 7–44 hairs alive next to each other; `FxOilDabPlanner` measured that
      // overlap at +4.5 ms per move in GC alone, and bailing out here can only ever cause a full
      // rebuild, never a wrong reuse.
      this.dabs = [];
      this.geometry = [];
      this.stations = [];
      this.runsByHair = [];
      this.cachedOpacityPrefixLen = 0;
      this.cachedOpacityPrefixSum = 0;
      this.cachedBristlePrefixLen = 0;
      this.cachedBristlePrefixMin = Number.POSITIVE_INFINITY;
      resetIncrementalOilBodyCache(this.bodyCache);
      // Same reason: the retained march holds stationCount x laneCount doubles.
      this.loadDynamics.reset();
      this.bristlePhysics.reset();
      this.impastoRelief.reset();
    this.fixedAnchorLanes.reset();
    }

    const settledGeometry = Math.max(0, identical - OIL_GEOMETRY_SMOOTHING_RADIUS);
    // `tangentAt` reaches this far past the station it builds, so the station boundary trails the
    // geometry one by the same stencil the reader uses.
    const settledStations = Math.max(0, settledGeometry - OIL_STATION_TANGENT_RADIUS);
    const geometry = smoothGeometryFrom(dabs, this.geometry, settledGeometry);
    const stations = collectStationsFrom(dabs, geometry, this.stations, settledStations);

    const bodyOnly = options?.bodyOnly === true;
    const loadDynamicsOptions = options?.bristleLoadDynamics;
    const dynamics = !bodyOnly && loadDynamicsOptions?.enabled === true
      ? planLoadDynamics(stations, loadDynamicsOptions, {
        planner: this.loadDynamics,
        settled: settledStations,
      })
      : undefined;
    const bristlePhysicsOptions = options?.bristlePhysics;
    const physics = !bodyOnly && bristlePhysicsOptions?.enabled === true
      ? planBristlePhysics(stations, bristlePhysicsOptions, {
        planner: this.bristlePhysics,
        // The tuft may only resume where its own anchor has stopped moving. Below the window the
        // anchor is still a running mean, so the settled station prefix is not a settled tuft.
        settled: tuftRestRadiusIsFrozen(stations, bristlePhysicsOptions.restRadiusAnchor)
          ? settledStations
          : 0,
      })
      : undefined;
    const impastoReliefLanes = !bodyOnly && options?.impastoRelief?.enabled === true
      ? planImpastoReliefOverlayLanes(stations, {
        planner: this.impastoRelief,
        settled: settledStations,
      })
      : undefined;

    let bristleLanes: readonly StudioOilRibbonBristleLane[] = Object.freeze([]);
    let reusedRuns = 0;
    if (!bodyOnly && stations.length >= 2) {
      if (settledStations < this.cachedBristlePrefixLen) {
        this.cachedBristlePrefixLen = 0;
        this.cachedBristlePrefixMin = Number.POSITIVE_INFINITY;
      }
      for (let i = this.cachedBristlePrefixLen; i < settledStations; i += 1) {
        const len = stations[i]!.source.bristles.length;
        if (len < this.cachedBristlePrefixMin) this.cachedBristlePrefixMin = len;
      }
      this.cachedBristlePrefixLen = settledStations;
      let bristleCount = this.cachedBristlePrefixMin;
      for (let i = settledStations; i < stations.length; i += 1) {
        const len = stations[i]!.source.bristles.length;
        if (len < bristleCount) bristleCount = len;
      }
      // Both programs publish per-station arrays that a run reads by station index, so a run is
      // only reusable while every array it reads is settled too.
      //
      //  - load dynamics is a strictly causal march and is now resumed rather than replanned
      //    (`StudioOilBristleLoadDynamicsPlanner`), so its prefix is byte-stable by construction;
      //  - bristle physics is causal as well, but its `baseRadiusPx` anchor decides the whole
      //    simulation. Under the shipped `stroke-mean-v1` anchor that number moves on every
      //    append, so nothing it produces is settled. Under `settled-prefix-v2` it stops moving
      //    once the window is full, and from there the physics prefix is settled too.
      //
      // The hair count also has to hold: both programs are indexed `station * laneCount + lane`,
      // so a bed that re-resolved its lane count is reading a different array shape and the
      // cached runs belong to a different tuft.
      const physicsSettled = physics === undefined
        || (tuftRestRadiusIsFrozen(stations, bristlePhysicsOptions?.restRadiusAnchor)
          && seriesSpansStations(bristlePhysicsOptions?.pressures, stations.length)
          && seriesSpansStations(bristlePhysicsOptions?.speeds, stations.length));
      const dynamicsSettled = dynamics === undefined
        || (seriesSpansStations(loadDynamicsOptions?.pressures, stations.length)
          && seriesSpansStations(loadDynamicsOptions?.speeds, stations.length));
      const programsSettled =
        physicsSettled && dynamicsSettled && bristleCount === this.lastBristleCount;
      const reusableStations = programsSettled ? settledStations : 0;
      this.lastBristleCount = bristleCount;
      const runsByHair: PlannedBristleRun[][] = new Array(bristleCount);
      const reusableByHair: number[] = new Array(bristleCount);
      for (let bristleIndex = 0; bristleIndex < bristleCount; bristleIndex += 1) {
        const cached = this.runsByHair[bristleIndex] ?? [];
        const reusable = reusableRunCountForHair(
          bristleIndex,
          stations.length,
          reusableStations,
          cached.length,
        );
        reusableByHair[bristleIndex] = reusable;
        reusedRuns += reusable;
        const runs = buildBristleRunsForHair(
          stations,
          bristleIndex,
          dynamics,
          physics,
          cached,
          reusable,
          true,
        );
        runsByHair[bristleIndex] = runs;
      }
      this.runsByHair = runsByHair;
      const banding = options?.bristleBanding ?? "observed-span-v1";
      bristleLanes = banding === "fixed-anchor-v2"
        ? (runsByHair.some((runs) => runs.length > 0)
            ? this.fixedAnchorLanes.plan(runsByHair, reusableByHair, {
                loadBands: BRISTLE_LOAD_BANDS,
                dryLiftoff: BRISTLE_DRY_LIFTOFF,
                hysteresis: BRISTLE_BAND_HYSTERESIS,
                quantize,
                quantizedPathOf: quantizedRun,
                bandDepositOpacity: bandAnchorDeposit,
              })
            : Object.freeze([]))
        : planBristleLanesFromRuns(runsByHair, banding);
    } else {
      this.runsByHair = [];
    }

    this.dabs = dabs;
    this.geometry = geometry;
    this.stations = stations;
    this.lastReusedRuns = reusedRuns;
    this.lastSettledStations = settledStations;

    // Incremental station opacity sum on settled prefix (bit-identical left-to-right addition!)
    if (settledStations < this.cachedOpacityPrefixLen) {
      this.cachedOpacityPrefixLen = 0;
      this.cachedOpacityPrefixSum = 0;
    }
    for (let i = this.cachedOpacityPrefixLen; i < settledStations; i += 1) {
      this.cachedOpacityPrefixSum += stations[i]!.opacity;
    }
    this.cachedOpacityPrefixLen = settledStations;
    let totalOpacity = this.cachedOpacityPrefixSum;
    for (let i = settledStations; i < stations.length; i += 1) {
      totalOpacity += stations[i]!.opacity;
    }
    const meanOp = stations.length === 0 ? 0 : totalOpacity / stations.length;

    let bodyPath: StudioOilRibbonPath | null = null;
    if (stations.length === 1) {
      bodyPath = directionalTap(stations[0]!);
    } else if (stations.length >= 2) {
      bodyPath = assembleIncrementalOilBodyPath(
        stations,
        settledStations,
        this.bodyCache,
        quantize,
        bodyCapLength,
        OIL_BODY_CAP_SHOULDER,
        OIL_BODY_CAP_SHOULDER_WIDTH,
      );
    }

    return Object.freeze({
      version: STUDIO_OIL_RIBBON_CARRIER_VERSION,
      sourceStationCount: stations.length,
      body: bodyPath,
      bodyOpacity: quantize(accumulatedOpacity(meanOp, 1)),
      bristleLanes,
      repeatedBodyStampCount: 0,
      ...(impastoReliefLanes ? { impastoReliefLanes } : {}),
    });
  }
}

/**
 * Planners retained for the ONE draft currently being drawn.
 *
 * A single slot, not an LRU over strokes: only one stroke is ever active, and its symmetry copies
 * are the whole working set. An LRU got this wrong twice over — sized below the fan it evicted
 * every copy just before its next use (0% hit rate, and worse than no cache once construction and
 * a doomed verification pass are charged), and sized above it, a finished stroke's beds stayed
 * strongly reachable while later single-copy strokes aged out one stale entry at a time. At the
 * dab cap one copy holds ~27k run objects, so a 16-copy stroke is hundreds of thousands of objects
 * that must not outlive the stroke that needed them.
 *
 * Starting a different draft therefore drops the previous one outright, and
 * `releaseStudioOilRibbonDraftPlanners` frees the last one when its committed render arrives.
 */
interface RetainedOilCarrierDraft {
  readonly draftId: string;
  readonly planners: Map<number, StudioOilRibbonCarrierPlanner>;
}

let retainedOilCarrierDraft: RetainedOilCarrierDraft | null = null;

/**
 * Stroke-keyed `StudioOilRibbonCarrierPlanner`, for renderers that cannot hold one themselves.
 *
 * Same plan as `planStudioOilRibbonCarrier` — see the class for why — so this is a drop-in for the
 * ACTIVE DRAFT only. Committed and export renders must keep calling the batch planner: they render
 * arbitrary strokes in arbitrary order and would evict each other's beds for nothing.
 *
 * A symmetry transform draws one element several times from different point arrays, so the copy's
 * `variationIndex` selects its own planner. A fan wider than
 * `STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS` falls back to the batch planner rather than
 * retaining beds without bound; callers should not reach that guard, since they are expected to
 * check the same bound before routing here.
 */
export function planStudioOilRibbonCarrierIncremental(
  draftId: string,
  variationIndex: number,
  dabs: readonly FxOilDab[],
  options?: StudioOilRibbonCarrierOptions,
): StudioOilRibbonCarrierPlan {
  if (retainedOilCarrierDraft?.draftId !== draftId) {
    retainedOilCarrierDraft = { draftId, planners: new Map() };
  }
  const planners = retainedOilCarrierDraft.planners;
  let planner = planners.get(variationIndex);
  if (!planner) {
    if (planners.size >= STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS) {
      return planStudioOilRibbonCarrier(dabs, options);
    }
    planner = new StudioOilRibbonCarrierPlanner();
    planners.set(variationIndex, planner);
  }
  return planner.plan(dabs, options);
}

/** Frees `draftId`'s retained beds. A no-op once a different draft has already replaced them. */
export function releaseStudioOilRibbonDraftPlanners(draftId: string): void {
  if (retainedOilCarrierDraft?.draftId === draftId) retainedOilCarrierDraft = null;
}

/**
 * Runs the retained planner for one copy of `draftId` reused on its last call, or `null` when no
 * planner is held for it. @internal — the colocated retention contract test only; a caller cannot
 * act on this, and a hit/miss is never a correctness signal (every plan is byte-identical either
 * way).
 */
export function studioOilRibbonCarrierRetainedReuse(
  draftId: string,
  variationIndex: number,
): number | null {
  if (retainedOilCarrierDraft?.draftId !== draftId) return null;
  return retainedOilCarrierDraft.planners.get(variationIndex)?.reusedRuns ?? null;
}

