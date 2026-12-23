/**
 * Glitter / star-dust scatter particle planner (batch + O(delta) / O(K log(N/K)) incremental).
 *
 * Pure deterministic geometry + FNV/hash2 templates. Below `stationLimit`, advances sanitized
 * vertices, cumulative arc length, and walked station particles incrementally in O(delta).
 * At/above `stationLimit` (`refit-v1` arc redistribution), binary-searches cumulative arc length
 * with zero per-segment `Math.hypot` calls and reuses precomputed per-station trig/hash templates,
 * remaining 100% bit-identical to `planGlitterBrushParticles`.
 */

import { hash2 } from "../workspace/lattice-hash";

import { STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS } from "./studio-brush-symmetry";
import {
  DEFAULT_FX_BRUSH_SEED,
  DEFAULT_PRESSURE,
  FX_BRUSH_PARTICLE_CAP,
  FX_BRUSH_SEED_RANGE,
  POINT_EPS,
  TAU,
  clamp,
  clamp01,
  finiteNumber,
  safeCoord,
  sampleStations,
  sanitizePoints,
  shouldAppendOilStationEndpoint,
  type StrokePoint,
} from "./studio-fx-brush-sampling";

export type FxGlitterMode = "glitter" | "star-dust" | "sparkle-star";

export type FxGlitterParticle = {
  x: number;
  y: number;
  radius: number;
  opacity: number;
  /** 0 = circle spark, 1 = diamond-ish cross (renderer may draw rotated square). */
  kind: 0 | 1;
};

export type FxGlitterPlanInput = {
  points: readonly number[];
  pressures?: readonly number[] | null;
  baseWidth: number;
  seed: number;
  /** "glitter" denser; "star-dust" sparser larger sparks. */
  mode?: FxGlitterMode;
  maxParticles?: number;
};

const FX_PARTICLE_DISTANCE_FALLOFF = 0.3;

interface NormalizedGlitterSettings {
  readonly baseWidth: number;
  readonly seed: number;
  readonly mode: FxGlitterMode;
  readonly maxParticles: number;
  readonly spacing: number;
  readonly perStation: number;
  readonly stationLimit: number;
  readonly scatter: number;
  readonly maxRawCountPerStation: number;
}

function resolveGlitterSettings(input: FxGlitterPlanInput): NormalizedGlitterSettings {
  const baseWidth = clamp(finiteNumber(input.baseWidth, 18), 0.5, 2048);
  const seed = Math.floor(
    clamp(
      finiteNumber(input.seed, DEFAULT_FX_BRUSH_SEED),
      FX_BRUSH_SEED_RANGE.min,
      FX_BRUSH_SEED_RANGE.max,
    ),
  );
  const mode: FxGlitterMode =
    input.mode === "star-dust"
      ? "star-dust"
      : input.mode === "sparkle-star"
        ? "sparkle-star"
        : "glitter";
  const maxParticles = Math.floor(
    clamp(finiteNumber(input.maxParticles, FX_BRUSH_PARTICLE_CAP), 4, FX_BRUSH_PARTICLE_CAP),
  );
  const spacing =
    mode === "star-dust"
      ? Math.max(2.2, baseWidth * 0.55)
      : mode === "sparkle-star"
        ? Math.max(1.8, baseWidth * 0.4)
        : Math.max(1.4, baseWidth * 0.28);
  const perStation = mode === "star-dust" ? 2 : mode === "sparkle-star" ? 3 : 4;
  const stationLimit = Math.max(2, Math.floor(maxParticles / perStation));
  const scatter = baseWidth * (mode === "star-dust" ? 0.85 : mode === "sparkle-star" ? 0.65 : 0.55);
  const maxRawCountPerStation = Math.max(1, Math.round(perStation * 1.1));
  return {
    baseWidth,
    seed,
    mode,
    maxParticles,
    spacing,
    perStation,
    stationLimit,
    scatter,
    maxRawCountPerStation,
  };
}

export function planGlitterBrushParticles(input: FxGlitterPlanInput): FxGlitterParticle[] {
  const points = sanitizePoints(input.points, input.pressures);
  if (points.length === 0) return [];
  const {
    baseWidth,
    seed,
    mode,
    maxParticles,
    spacing,
    perStation,
    stationLimit,
    scatter,
  } = resolveGlitterSettings(input);
  const stations = sampleStations(points, spacing, stationLimit);
  const particles: FxGlitterParticle[] = [];
  const perStationBudget = Math.max(1, Math.floor(maxParticles / stations.length));

  for (let si = 0; si < stations.length; si++) {
    const st = stations[si]!;
    const stationParticleStart = particles.length;
    const density = 0.55 + st.pressure * 0.55;
    const count = Math.min(perStationBudget, Math.max(1, Math.round(perStation * density)));
    for (let k = 0; k < count; k++) {
      if (particles.length >= maxParticles) return particles;
      const n1 = hash2(si, k * 3 + 1, seed);
      const n2 = hash2(si, k * 3 + 2, seed);
      const n3 = hash2(si, k * 3 + 3, seed);
      const n4 = hash2(si + 17, k + 9, seed);
      const n5 = hash2(si + 53, k * 3 + 5, seed);
      const n6 = hash2(si + 89, k * 3 + 7, seed);
      if (n4 > density * 0.92) continue;
      const ang = n1 * TAU;
      const dist = scatter * Math.sqrt(n2);
      const rBase =
        mode === "star-dust"
          ? baseWidth * (0.08 + n3 * 0.22)
          : baseWidth * (0.04 + n3 * 0.14);
      particles.push({
        x: st.x + Math.cos(ang) * dist,
        y: st.y + Math.sin(ang) * dist,
        radius: Math.max(0.35, rBase),
        opacity: clamp(
          0.35 + n5 * 0.6 * (1 - Math.sqrt(n2) * FX_PARTICLE_DISTANCE_FALLOFF),
          0.2,
          1,
        ),
        kind: n6 > 0.62 ? 1 : 0,
      });
    }
    if (particles.length === stationParticleStart && particles.length < maxParticles) {
      const n1 = hash2(si, 101, seed);
      const n2 = hash2(si, 103, seed);
      const n3 = hash2(si, 107, seed);
      const angle = n1 * TAU;
      const distance = scatter * Math.sqrt(n2);
      const radiusScale = mode === "star-dust" ? 0.08 + n3 * 0.22 : 0.04 + n3 * 0.14;
      particles.push({
        x: st.x + Math.cos(angle) * distance,
        y: st.y + Math.sin(angle) * distance,
        radius: Math.max(0.35, baseWidth * radiusScale),
        opacity: clamp(0.55 + n2 * 0.35, 0.55, 0.9),
        kind: n3 > 0.62 ? 1 : 0,
      });
    }
  }

  return particles;
}

interface GlitterStationTemplate {
  readonly slotN4: Float64Array;
  readonly slotDx: Float64Array;
  readonly slotDy: Float64Array;
  readonly slotRadius: Float64Array;
  readonly slotOpacity: Float64Array;
  readonly slotKind: Uint8Array;
  readonly fbDx: number;
  readonly fbDy: number;
  readonly fbRadius: number;
  readonly fbOpacity: number;
  readonly fbKind: 0 | 1;
}

function buildGlitterStationTemplate(
  si: number,
  settings: NormalizedGlitterSettings,
): GlitterStationTemplate {
  const { baseWidth, seed, mode, scatter, maxRawCountPerStation } = settings;
  const slotN4 = new Float64Array(maxRawCountPerStation);
  const slotDx = new Float64Array(maxRawCountPerStation);
  const slotDy = new Float64Array(maxRawCountPerStation);
  const slotRadius = new Float64Array(maxRawCountPerStation);
  const slotOpacity = new Float64Array(maxRawCountPerStation);
  const slotKind = new Uint8Array(maxRawCountPerStation);
  for (let k = 0; k < maxRawCountPerStation; k += 1) {
    const n1 = hash2(si, k * 3 + 1, seed);
    const n2 = hash2(si, k * 3 + 2, seed);
    const n3 = hash2(si, k * 3 + 3, seed);
    const n4 = hash2(si + 17, k + 9, seed);
    const n5 = hash2(si + 53, k * 3 + 5, seed);
    const n6 = hash2(si + 89, k * 3 + 7, seed);
    const ang = n1 * TAU;
    const sqrtN2 = Math.sqrt(n2);
    const dist = scatter * sqrtN2;
    const rBase =
      mode === "star-dust"
        ? baseWidth * (0.08 + n3 * 0.22)
        : baseWidth * (0.04 + n3 * 0.14);
    slotN4[k] = n4;
    slotDx[k] = Math.cos(ang) * dist;
    slotDy[k] = Math.sin(ang) * dist;
    slotRadius[k] = Math.max(0.35, rBase);
    slotOpacity[k] = clamp(
      0.35 + n5 * 0.6 * (1 - sqrtN2 * FX_PARTICLE_DISTANCE_FALLOFF),
      0.2,
      1,
    );
    slotKind[k] = n6 > 0.62 ? 1 : 0;
  }
  const fn1 = hash2(si, 101, seed);
  const fn2 = hash2(si, 103, seed);
  const fn3 = hash2(si, 107, seed);
  const fAng = fn1 * TAU;
  const fDist = scatter * Math.sqrt(fn2);
  const fScale = mode === "star-dust" ? 0.08 + fn3 * 0.22 : 0.04 + fn3 * 0.14;
  return {
    slotN4,
    slotDx,
    slotDy,
    slotRadius,
    slotOpacity,
    slotKind,
    fbDx: Math.cos(fAng) * fDist,
    fbDy: Math.sin(fAng) * fDist,
    fbRadius: Math.max(0.35, baseWidth * fScale),
    fbOpacity: clamp(0.55 + fn2 * 0.35, 0.55, 0.9),
    fbKind: fn3 > 0.62 ? 1 : 0,
  };
}

function emitStationParticlesFromTemplate(
  out: FxGlitterParticle[],
  stX: number,
  stY: number,
  stPressure: number,
  tpl: GlitterStationTemplate,
  perStation: number,
  perStationBudget: number,
  maxParticles: number,
): void {
  const startLen = out.length;
  const density = 0.55 + stPressure * 0.55;
  const threshold = density * 0.92;
  const count = Math.min(perStationBudget, Math.max(1, Math.round(perStation * density)));
  for (let k = 0; k < count; k += 1) {
    if (out.length >= maxParticles) return;
    if (tpl.slotN4[k]! > threshold) continue;
    out.push({
      x: stX + tpl.slotDx[k]!,
      y: stY + tpl.slotDy[k]!,
      radius: tpl.slotRadius[k]!,
      opacity: tpl.slotOpacity[k]!,
      kind: (tpl.slotKind[k]! as 0 | 1),
    });
  }
  if (out.length === startLen && out.length < maxParticles) {
    out.push({
      x: stX + tpl.fbDx,
      y: stY + tpl.fbDy,
      radius: tpl.fbRadius,
      opacity: tpl.fbOpacity,
      kind: tpl.fbKind,
    });
  }
}

export class FxGlitterParticlePlanner {
  private settingsKey: string | null = null;
  private templates: GlitterStationTemplate[] = [];
  private rawPairCount = 0;
  private lastRawX = 0;
  private lastRawY = 0;
  private lastRawP = 0;
  private prevRawX = 0;
  private prevRawY = 0;
  private prevRawP = 0;
  private sanitized: StrokePoint[] = [];
  private segLengths = new Float64Array(256);
  private cumArc = new Float64Array(256);
  private walkSanitizedCount = 0;
  private walkCarry = 0;
  private walkStations: StrokePoint[] = [];
  private settledParticles: FxGlitterParticle[] = [];
  private settledStationCount = 0;
  private settledEffectiveCap = -1;

  reset(): void {
    this.settingsKey = null;
    this.templates = [];
    this.rawPairCount = 0;
    this.sanitized = [];
    this.walkSanitizedCount = 0;
    this.walkCarry = 0;
    this.walkStations = [];
    this.settledParticles = [];
    this.settledStationCount = 0;
    this.settledEffectiveCap = -1;
  }

  private ensureArcCapacity(required: number): void {
    if (required <= this.cumArc.length) return;
    let nextCap = Math.max(256, this.cumArc.length * 2);
    while (nextCap < required) nextCap *= 2;
    const nextSeg = new Float64Array(nextCap);
    const nextCum = new Float64Array(nextCap);
    nextSeg.set(this.segLengths.subarray(0, this.sanitized.length));
    nextCum.set(this.cumArc.subarray(0, this.sanitized.length));
    this.segLengths = nextSeg;
    this.cumArc = nextCum;
  }

  private getTemplate(si: number, settings: NormalizedGlitterSettings): GlitterStationTemplate {
    while (this.templates.length <= si) {
      this.templates.push(buildGlitterStationTemplate(this.templates.length, settings));
    }
    return this.templates[si]!;
  }

  plan(input: FxGlitterPlanInput): FxGlitterParticle[] {
    const rawPoints = input.points;
    const rawPressures = input.pressures;
    if (!Array.isArray(rawPoints) || rawPoints.length < 2) {
      this.reset();
      return [];
    }
    const pairCount = Math.floor(rawPoints.length / 2);
    const aligned =
      Array.isArray(rawPressures) && rawPressures.length === pairCount ? rawPressures : null;
    if (!aligned) {
      // Non-aligned pressure journals resample across `[0..pairCount-1]`; delegate to batch.
      this.reset();
      return planGlitterBrushParticles(input);
    }

    const settings = resolveGlitterSettings(input);
    const key = `${settings.baseWidth}|${settings.seed}|${settings.mode}|${settings.maxParticles}`;
    if (key !== this.settingsKey) {
      this.reset();
      this.settingsKey = key;
    }

    const canAppend =
      pairCount >= 4
      && this.rawPairCount >= 2
      && pairCount >= this.rawPairCount
      && rawPoints[(this.rawPairCount - 1) * 2] === this.lastRawX
      && rawPoints[(this.rawPairCount - 1) * 2 + 1] === this.lastRawY
      && aligned[this.rawPairCount - 1] === this.lastRawP
      && rawPoints[(this.rawPairCount - 2) * 2] === this.prevRawX
      && rawPoints[(this.rawPairCount - 2) * 2 + 1] === this.prevRawY
      && aligned[this.rawPairCount - 2] === this.prevRawP;

    let tailMutated = false;
    if (canAppend) {
      const prevSanLen = this.sanitized.length;
      const tailBeforeP = prevSanLen > 0 ? this.sanitized[prevSanLen - 1]!.pressure : 0;
      for (let i = this.rawPairCount; i < pairCount; i += 1) {
        const x = safeCoord(rawPoints[i * 2]);
        const y = safeCoord(rawPoints[i * 2 + 1]);
        if (x === null || y === null) continue;
        const pressure = clamp01(finiteNumber(aligned[i], DEFAULT_PRESSURE));
        const curLen = this.sanitized.length;
        const prev = curLen > 0 ? this.sanitized[curLen - 1]! : undefined;
        if (prev && Math.hypot(x - prev.x, y - prev.y) <= POINT_EPS) {
          prev.pressure = pressure;
          continue;
        }
        this.ensureArcCapacity(curLen + 1);
        if (prev) {
          const d = Math.hypot(x - prev.x, y - prev.y);
          this.segLengths[curLen] = d;
          this.cumArc[curLen] = this.cumArc[curLen - 1]! + d;
        } else {
          this.segLengths[0] = 0;
          this.cumArc[0] = 0;
        }
        this.sanitized.push({ x, y, pressure });
      }
      tailMutated = prevSanLen > 0 && this.sanitized[prevSanLen - 1]!.pressure !== tailBeforeP;
    } else {
      this.sanitized = [];
      this.walkSanitizedCount = 0;
      this.walkCarry = 0;
      this.walkStations = [];
      this.settledParticles = [];
      this.settledStationCount = 0;
      this.settledEffectiveCap = -1;
      for (let i = 0; i < pairCount; i += 1) {
        const x = safeCoord(rawPoints[i * 2]);
        const y = safeCoord(rawPoints[i * 2 + 1]);
        if (x === null || y === null) continue;
        const pressure = clamp01(finiteNumber(aligned[i], DEFAULT_PRESSURE));
        const curLen = this.sanitized.length;
        const prev = curLen > 0 ? this.sanitized[curLen - 1]! : undefined;
        if (prev && Math.hypot(x - prev.x, y - prev.y) <= POINT_EPS) {
          prev.pressure = pressure;
          continue;
        }
        this.ensureArcCapacity(curLen + 1);
        if (prev) {
          const d = Math.hypot(x - prev.x, y - prev.y);
          this.segLengths[curLen] = d;
          this.cumArc[curLen] = this.cumArc[curLen - 1]! + d;
        } else {
          this.segLengths[0] = 0;
          this.cumArc[0] = 0;
        }
        this.sanitized.push({ x, y, pressure });
      }
    }

    if (pairCount >= 2) {
      this.rawPairCount = pairCount;
      this.lastRawX = rawPoints[(pairCount - 1) * 2] as number;
      this.lastRawY = rawPoints[(pairCount - 1) * 2 + 1] as number;
      this.lastRawP = aligned[pairCount - 1] as number;
      this.prevRawX = rawPoints[(pairCount - 2) * 2] as number;
      this.prevRawY = rawPoints[(pairCount - 2) * 2 + 1] as number;
      this.prevRawP = aligned[pairCount - 2] as number;
    } else {
      this.rawPairCount = 0;
    }

    const sLen = this.sanitized.length;
    if (sLen === 0) return [];
    const { perStation, maxParticles, stationLimit, spacing, maxRawCountPerStation } = settings;
    if (sLen === 1) {
      const pt = this.sanitized[0]!;
      const out: FxGlitterParticle[] = [];
      emitStationParticlesFromTemplate(
        out,
        pt.x,
        pt.y,
        pt.pressure,
        this.getTemplate(0, settings),
        perStation,
        maxParticles,
        maxParticles,
      );
      return out;
    }

    const totalLength = this.cumArc[sLen - 1]!;
    if (totalLength <= POINT_EPS) {
      const pt = this.sanitized[sLen - 1]!;
      const out: FxGlitterParticle[] = [];
      emitStationParticlesFromTemplate(
        out,
        pt.x,
        pt.y,
        pt.pressure,
        this.getTemplate(0, settings),
        perStation,
        maxParticles,
        maxParticles,
      );
      return out;
    }

    const step = Math.max(0.35, spacing);
    const naturalStepCount = Math.floor(totalLength / step);
    const naturalTail = totalLength - naturalStepCount * step;
    const naturalStationCount = 1 + naturalStepCount + (naturalTail > POINT_EPS ? 1 : 0);

    // Post-cap `refit-v1` regime: O(K log(N/K)) monotonic binary search over cumArc + templates
    if (naturalStationCount > stationLimit) {
      this.walkSanitizedCount = 0;
      this.walkStations.length = 0;
      this.settledParticles.length = 0;
      this.settledStationCount = 0;
      this.settledEffectiveCap = -1;

      const out: FxGlitterParticle[] = [];
      const perStationBudget = Math.max(1, Math.floor(maxParticles / stationLimit));
      const pts = this.sanitized;
      const cum = this.cumArc;
      const segs = this.segLengths;
      const lastSeg = sLen - 1;
      let segIdx = 1;

      for (let si = 0; si < stationLimit; si += 1) {
        if (out.length >= maxParticles) break;
        let stX: number;
        let stY: number;
        let stP: number;
        if (si === 0) {
          const p0 = pts[0]!;
          stX = p0.x;
          stY = p0.y;
          stP = p0.pressure;
        } else if (si === stationLimit - 1) {
          const pLast = pts[lastSeg]!;
          stX = pLast.x;
          stY = pLast.y;
          stP = pLast.pressure;
        } else {
          const targetDistance = totalLength * (si / (stationLimit - 1));
          let lo = segIdx;
          let hi = lastSeg;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (cum[mid]! < targetDistance) lo = mid + 1;
            else hi = mid;
          }
          segIdx = lo;
          const segStartDist = cum[segIdx - 1]!;
          const segLen = segs[segIdx]!;
          const amount =
            segLen > POINT_EPS ? clamp((targetDistance - segStartDist) / segLen, 0, 1) : 0;
          const a = pts[segIdx - 1]!;
          const b = pts[segIdx]!;
          stX = a.x + (b.x - a.x) * amount;
          stY = a.y + (b.y - a.y) * amount;
          stP = a.pressure + (b.pressure - a.pressure) * amount;
        }
        emitStationParticlesFromTemplate(
          out,
          stX,
          stY,
          stP,
          this.getTemplate(si, settings),
          perStation,
          perStationBudget,
          maxParticles,
        );
      }
      return out;
    }

    // Pre-cap incremental walk regime: O(delta) station & particle emission
    if (tailMutated || this.walkSanitizedCount === 0) {
      this.walkStations = [this.sanitized[0]!];
      this.walkCarry = 0;
      this.walkSanitizedCount = 1;
      this.settledParticles.length = 0;
      this.settledStationCount = 0;
      this.settledEffectiveCap = -1;
    }
    for (let i = this.walkSanitizedCount; i < sLen; i += 1) {
      const a = this.sanitized[i - 1]!;
      const b = this.sanitized[i]!;
      const segLen = this.segLengths[i]!;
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
    this.walkSanitizedCount = sLen;

    const wLen = this.walkStations.length;
    const tip = this.sanitized[sLen - 1]!;
    const hasTip = shouldAppendOilStationEndpoint(this.walkStations[wLen - 1]!, tip);
    const totalStations = wLen + (hasTip ? 1 : 0);
    const perStationBudget = Math.max(1, Math.floor(maxParticles / totalStations));
    const effectiveCap = Math.min(perStationBudget, maxRawCountPerStation);

    if (effectiveCap !== this.settledEffectiveCap) {
      this.settledParticles.length = 0;
      this.settledStationCount = 0;
      this.settledEffectiveCap = effectiveCap;
    }

    for (let si = this.settledStationCount; si < wLen; si += 1) {
      if (this.settledParticles.length >= maxParticles) break;
      const st = this.walkStations[si]!;
      emitStationParticlesFromTemplate(
        this.settledParticles,
        st.x,
        st.y,
        st.pressure,
        this.getTemplate(si, settings),
        perStation,
        perStationBudget,
        maxParticles,
      );
    }
    this.settledStationCount = wLen;

    const out = this.settledParticles.slice();
    if (hasTip && out.length < maxParticles) {
      emitStationParticlesFromTemplate(
        out,
        tip.x,
        tip.y,
        tip.pressure,
        this.getTemplate(wLen, settings),
        perStation,
        perStationBudget,
        maxParticles,
      );
    }
    return out;
  }
}

interface RetainedGlitterDraft {
  readonly draftId: string;
  readonly planners: Map<number, FxGlitterParticlePlanner>;
}

let retainedGlitterDraft: RetainedGlitterDraft | null = null;

export function planGlitterBrushParticlesIncremental(
  draftId: string,
  variationIndex: number,
  input: FxGlitterPlanInput,
): FxGlitterParticle[] {
  if (retainedGlitterDraft?.draftId !== draftId) {
    retainedGlitterDraft = { draftId, planners: new Map() };
  }
  const planners = retainedGlitterDraft.planners;
  let planner = planners.get(variationIndex);
  if (!planner) {
    if (planners.size >= STUDIO_BRUSH_RETAINED_DRAFT_SYMMETRY_VARIATIONS) {
      return planGlitterBrushParticles(input);
    }
    planner = new FxGlitterParticlePlanner();
    planners.set(variationIndex, planner);
  }
  return planner.plan(input);
}

export function releaseGlitterBrushDraftPlanners(draftId: string): void {
  if (retainedGlitterDraft?.draftId === draftId) retainedGlitterDraft = null;
}
