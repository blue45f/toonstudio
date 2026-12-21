/**
 * Growing-stroke incremental dab planner for oil and acrylic brush lanes.
 *
 * Incrementally sanitizes only unseen raw coordinate pairs and incrementally advances the
 * arc-length station cursor below the dab cap so `n=400 -> n=3200` does not rescan 6400 numbers
 * or re-walk the entire polyline on every pointer move. Byte-identical to `planOilBrushDabs`.
 */

import { STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS } from "./studio-brush-symmetry";
import {
  appendOilBrushDabs,
  bristleBedOffsets,
  planOilBrushDabs,
  resolveOilDabSettings,
  type FxOilDab,
  type FxOilPlanInput,
} from "./studio-fx-brush-oil-dabs";
import {
  POINT_EPS,
  finiteNumber,
  safeCoord,
  sampleStations,
  sanitizePoints,
  shouldAppendOilStationEndpoint,
  type StrokePoint,
} from "./studio-fx-brush-sampling";

export interface FxOilDabVerifiedPrefixMeta {
  readonly planner: object;
  readonly generation: number;
  readonly reusedCount: number;
}
export const FX_OIL_DAB_VERIFIED_PREFIX_MAP = new WeakMap<readonly FxOilDab[], FxOilDabVerifiedPrefixMeta>();

function clamp01Local(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Growing-stroke planner for the oil/acrylic lanes: same output as `planOilBrushDabs`, without
 * rebuilding the whole bed or rescanning the full coordinate prefix on every pointer move.
 */
export class FxOilDabPlanner {
  private settingsKey: string | null = null;
  private stations: StrokePoint[] = [];
  private dabs: FxOilDab[] = [];
  private stationViewA: StrokePoint[] = [];
  private stationViewB: StrokePoint[] = [];
  private stationViewAWalkSynced = 0;
  private stationViewBWalkSynced = 0;
  private useViewA = true;
  private lastReusedDabs = 0;
  private strokeGeneration = 0;

  // Incremental raw -> sanitized points -> arc-length stations state
  private rawPairCount = 0;
  private lastRawX = 0;
  private lastRawY = 0;
  private lastRawP = 0;
  private prevRawX = 0;
  private prevRawY = 0;
  private prevRawP = 0;
  private sanitized: StrokePoint[] = [];
  private totalArcLength = 0;
  private walkSanitizedCount = 0;
  private walkCarry = 0;
  private walkStations: StrokePoint[] = [];
  private cachedBristleOffsets: readonly number[] | null = null;

  /** Dabs reused from the previous call. Diagnostics and identity tests only. */
  get reusedDabs(): number {
    return this.lastReusedDabs;
  }

  plan(input: FxOilPlanInput): FxOilDab[] {
    const rawPoints = input.points;
    const rawPressures = input.pressures;
    if (!Array.isArray(rawPoints) || rawPoints.length < 2) {
      const fallback = sanitizePoints(rawPoints, rawPressures);
      if (fallback.length === 0) {
        this.reset();
        return [];
      }
    }

    const settings = resolveOilDabSettings(input);
    const key = `${settings.baseWidth}|${settings.seed}|${settings.maxDabs}`
      + `|${settings.paintBody}|${settings.tipProfile}|${settings.spacing}`
      + `|${settings.capMode}`;
    if (key !== this.settingsKey) {
      this.reset();
      this.settingsKey = key;
      this.cachedBristleOffsets = bristleBedOffsets(settings.baseWidth, settings.seed);
    }
    // A stroke with no extra tip can expose walkStations directly. Its length grows below,
    // but stations added by this input did not have dabs in the previous render.
    const previousStationCount = this.stations.length;
    const offsets = this.cachedBristleOffsets ?? bristleBedOffsets(settings.baseWidth, settings.seed);

    const pairCount = Array.isArray(rawPoints) ? Math.floor(rawPoints.length / 2) : 0;
    const alignedPressures = Array.isArray(rawPressures) && rawPressures.length === pairCount
      ? rawPressures
      : null;

    // Fast incremental sanitization + arc-length station walk when pressures are 1:1 aligned
    let stations: StrokePoint[];
    const step = Math.max(0.35, settings.spacing);
    const canIncrementalWalk =
      alignedPressures !== null
      && pairCount >= 4
      && this.rawPairCount >= 2
      && pairCount >= this.rawPairCount
      && rawPoints[(this.rawPairCount - 1) * 2] === this.lastRawX
      && rawPoints[(this.rawPairCount - 1) * 2 + 1] === this.lastRawY
      && alignedPressures[this.rawPairCount - 1] === this.lastRawP
      && rawPoints[(this.rawPairCount - 2) * 2] === this.prevRawX
      && rawPoints[(this.rawPairCount - 2) * 2 + 1] === this.prevRawY
      && alignedPressures[this.rawPairCount - 2] === this.prevRawP;

    if (canIncrementalWalk && alignedPressures) {
      // Note: sanitizePoints mutates `prev.pressure = pressure` if a new point is within POINT_EPS
      // of the last sanitized point. Save the last sanitized point's pressure check by tracking index!
      const prevSanLen = this.sanitized.length;
      const tailBeforeP = prevSanLen > 0 ? this.sanitized[prevSanLen - 1]!.pressure : 0;
      for (let i = this.rawPairCount; i < pairCount; i += 1) {
        const x = safeCoord(rawPoints[i * 2]);
        const y = safeCoord(rawPoints[i * 2 + 1]);
        if (x === null || y === null) continue;
        const pressure = clamp01Local(finiteNumber(alignedPressures[i], 0.5));
        const prev = this.sanitized.length > 0 ? this.sanitized[this.sanitized.length - 1]! : undefined;
        if (prev && Math.hypot(x - prev.x, y - prev.y) <= POINT_EPS) {
          prev.pressure = pressure;
          continue;
        }
        if (prev) {
          this.totalArcLength += Math.hypot(x - prev.x, y - prev.y);
        }
        this.sanitized.push({ x, y, pressure });
      }
      this.rawPairCount = pairCount;
      this.lastRawX = rawPoints[(pairCount - 1) * 2] as number;
      this.lastRawY = rawPoints[(pairCount - 1) * 2 + 1] as number;
      this.lastRawP = alignedPressures[pairCount - 1] as number;
      this.prevRawX = rawPoints[(pairCount - 2) * 2] as number;
      this.prevRawY = rawPoints[(pairCount - 2) * 2 + 1] as number;
      this.prevRawP = alignedPressures[pairCount - 2] as number;

      const naturalStepCount = Math.floor(this.totalArcLength / step);
      const naturalTail = this.totalArcLength - naturalStepCount * step;
      const naturalStationCount = 1 + naturalStepCount + (naturalTail > POINT_EPS ? 1 : 0);

      // If tail pressure mutated in place or we hit the cap or totalArcLength <= POINT_EPS, fall back to sampleStations on this.sanitized
      const tailMutated = prevSanLen > 0 && this.sanitized[prevSanLen - 1]!.pressure !== tailBeforeP;
      if (
        tailMutated
        || this.sanitized.length < 2
        || this.totalArcLength <= POINT_EPS
        || naturalStationCount > settings.maxDabs
        || this.walkSanitizedCount === 0
      ) {
        stations = sampleStations(this.sanitized, settings.spacing, settings.maxDabs, settings.capMode);
        this.walkStations.length = 0;
        this.walkSanitizedCount = 0;
        this.stationViewAWalkSynced = 0;
        this.stationViewBWalkSynced = 0;
      } else {
        // Advance walkStations from `walkSanitizedCount`..`sanitized.length - 1`
        for (let i = this.walkSanitizedCount; i < this.sanitized.length; i += 1) {
          const a = this.sanitized[i - 1]!;
          const b = this.sanitized[i]!;
          const segLen = Math.hypot(b.x - a.x, b.y - a.y);
          if (segLen <= POINT_EPS) continue;
          let consumed = 0;
          while (this.walkCarry + (segLen - consumed) >= step) {
            const need = step - this.walkCarry;
            const t = (consumed + need) / segLen;
            this.walkStations.push({
              x: a.x + (b.x - a.x) * t,
              y: a.y + (b.y - a.y) * t,
              pressure: a.pressure + (b.pressure - a.pressure) * t,
            });
            consumed += need;
            this.walkCarry = 0;
          }
          this.walkCarry += segLen - consumed;
        }
        this.walkSanitizedCount = this.sanitized.length;
        // Assemble view with optional natural endpoint tail, syncing only newly appended walkStations
        const tip = this.sanitized[this.sanitized.length - 1]!;
        if (shouldAppendOilStationEndpoint(this.walkStations[this.walkStations.length - 1]!, tip)) {
          const isA = this.useViewA;
          const view = isA ? this.stationViewA : this.stationViewB;
          const wLen = this.walkStations.length;
          const synced = Math.min(isA ? this.stationViewAWalkSynced : this.stationViewBWalkSynced, wLen);
          this.useViewA = !isA;
          view.length = wLen + 1;
          for (let i = synced; i < wLen; i += 1) view[i] = this.walkStations[i]!;
          view[wLen] = tip;
          if (isA) this.stationViewAWalkSynced = wLen;
          else this.stationViewBWalkSynced = wLen;
          stations = view;
        } else {
          stations = this.walkStations;
        }
      }
    } else {
      const points = sanitizePoints(rawPoints, rawPressures);
      if (points.length === 0) {
        this.reset();
        return [];
      }
      this.sanitized = points;
      this.totalArcLength = 0;
      for (let i = 1; i < points.length; i += 1) {
        this.totalArcLength += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
      }
      if (alignedPressures && pairCount >= 2) {
        this.rawPairCount = pairCount;
        this.lastRawX = rawPoints[(pairCount - 1) * 2] as number;
        this.lastRawY = rawPoints[(pairCount - 1) * 2 + 1] as number;
        this.lastRawP = alignedPressures[pairCount - 1] as number;
        this.prevRawX = rawPoints[(pairCount - 2) * 2] as number;
        this.prevRawY = rawPoints[(pairCount - 2) * 2 + 1] as number;
        this.prevRawP = alignedPressures[pairCount - 2] as number;
      } else {
        this.rawPairCount = 0;
      }

      const naturalStepCount = Math.floor(this.totalArcLength / step);
      const naturalTail = this.totalArcLength - naturalStepCount * step;
      const naturalStationCount = 1 + naturalStepCount + (naturalTail > POINT_EPS ? 1 : 0);
      this.stationViewAWalkSynced = 0;
      this.stationViewBWalkSynced = 0;
      if (
        alignedPressures
        && points.length >= 2
        && this.totalArcLength > POINT_EPS
        && naturalStationCount <= settings.maxDabs
      ) {
        this.walkStations = [points[0]!];
        this.walkCarry = 0;
        for (let i = 1; i < points.length; i += 1) {
          const a = points[i - 1]!;
          const b = points[i]!;
          const segLen = Math.hypot(b.x - a.x, b.y - a.y);
          if (segLen <= POINT_EPS) continue;
          let consumed = 0;
          while (this.walkCarry + (segLen - consumed) >= step) {
            const need = step - this.walkCarry;
            const t = (consumed + need) / segLen;
            this.walkStations.push({
              x: a.x + (b.x - a.x) * t,
              y: a.y + (b.y - a.y) * t,
              pressure: a.pressure + (b.pressure - a.pressure) * t,
            });
            consumed += need;
            this.walkCarry = 0;
          }
          this.walkCarry += segLen - consumed;
        }
        this.walkSanitizedCount = points.length;
        stations = this.walkStations.slice();
        const tip = points[points.length - 1]!;
        if (shouldAppendOilStationEndpoint(stations[stations.length - 1]!, tip)) stations.push(tip);
      } else {
        this.walkStations.length = 0;
        this.walkSanitizedCount = 0;
        stations = sampleStations(points, settings.spacing, settings.maxDabs, settings.capMode);
      }
    }

    if (settings.capMode === "refit-v1" && stations.length >= settings.maxDabs) {
      this.stations = [];
      this.dabs = [];
      this.lastReusedDabs = 0;
    this.strokeGeneration += 1;
      const full: FxOilDab[] = [];
      appendOilBrushDabs(full, stations, 0, settings, offsets);
      return full;
    }

    const cached = this.stations;
    const cachedLength = Math.min(previousStationCount, cached.length);
    let verified = (stations.length === 1) === (cachedLength === 1)
      ? Math.min(stations.length, cachedLength)
      : 0;
    // Fast O(1) check from the tail of `verified` downward (at most 1-2 elements differ due to natural endpoint tail!)
    if (verified > 0) {
      if (canIncrementalWalk && this.walkSanitizedCount > 0) {
        // Under incremental walkStations, indices [0 .. cached.length - 2] are identical objects; only cached[cached.length - 1] may have been the previous natural endpoint tail!
        while (verified > 0) {
          const idx = verified - 1;
          const next = stations[idx]!;
          const previous = cached[idx]!;
          if (
            Object.is(next.x, previous.x)
            && Object.is(next.y, previous.y)
            && Object.is(next.pressure, previous.pressure)
          ) {
            break;
          }
          verified -= 1;
        }
      } else {
        for (let index = 0; index < verified; index += 1) {
          const next = stations[index]!;
          const previous = cached[index]!;
          if (
            !Object.is(next.x, previous.x)
            || !Object.is(next.y, previous.y)
            || !Object.is(next.pressure, previous.pressure)
          ) {
            verified = index;
            break;
          }
        }
      }
    }

    const reuse = Math.max(0, Math.min(verified - 1, this.dabs.length));
    // Truncate in place and append onto a shallow return copy so `this.dabs` avoids double-cloning!
    this.dabs.length = reuse;
    appendOilBrushDabs(this.dabs, stations, reuse, settings, offsets);
    this.stations = stations;
    this.lastReusedDabs = reuse;
    const out = this.dabs.slice();
    FX_OIL_DAB_VERIFIED_PREFIX_MAP.set(out, { planner: this, generation: this.strokeGeneration, reusedCount: reuse });
    return out;
  }

  reset(): void {
    this.settingsKey = null;
    this.stations = [];
    this.dabs = [];
    this.stationViewA.length = 0;
    this.stationViewB.length = 0;
    this.stationViewAWalkSynced = 0;
    this.stationViewBWalkSynced = 0;
    this.lastReusedDabs = 0;
    this.strokeGeneration += 1;
    this.rawPairCount = 0;
    this.sanitized = [];
    this.totalArcLength = 0;
    this.walkSanitizedCount = 0;
    this.walkCarry = 0;
    this.walkStations = [];
    this.cachedBristleOffsets = null;
  }
}

interface RetainedOilDabDraft {
  readonly draftId: string;
  readonly planners: Map<number, FxOilDabPlanner>;
}

let retainedOilDabDraft: RetainedOilDabDraft | null = null;

/**
 * Stroke-keyed `FxOilDabPlanner`, for renderers that cannot hold one themselves.
 */
export function planOilBrushDabsIncremental(
  draftId: string,
  variationIndex: number,
  input: FxOilPlanInput,
): FxOilDab[] {
  if (retainedOilDabDraft?.draftId !== draftId) {
    retainedOilDabDraft = { draftId, planners: new Map() };
  }
  const planners = retainedOilDabDraft.planners;
  let planner = planners.get(variationIndex);
  if (!planner) {
    if (planners.size >= STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS) {
      return planOilBrushDabs(input);
    }
    planner = new FxOilDabPlanner();
    planners.set(variationIndex, planner);
  }
  return planner.plan(input);
}

/** Frees `draftId`'s retained beds. A no-op once a different draft has already replaced them. */
export function releaseOilBrushDabDraftPlanners(draftId: string): void {
  if (retainedOilDabDraft?.draftId === draftId) retainedOilDabDraft = null;
}
