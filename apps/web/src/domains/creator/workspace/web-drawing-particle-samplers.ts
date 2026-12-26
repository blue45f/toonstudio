import {
  DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC,
  MAX_STUDIO_SCATTER_COUNT,
  resolveStudioScatterCount,
  type StudioWebScatterStampSpec,
} from "../brush/studio-brush-scatter-count";

export interface StudioWebPoint {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly t?: number;
}

export interface StudioWebCompetitiveSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly size: number;
  readonly opacity: number;
  readonly agent: number;
  readonly index: number;
  /** Optional chisel angle (radians) for flat-tip calligraphy. */
  readonly angleRadians?: number;
  /** Optional hue offset in degrees for rainbow/fun strokes. */
  readonly hueShift?: number;
}

export const STUDIO_WEB_DRIP_MAX = 48;
export const STUDIO_WEB_CLOUD_PARTICLE_MAX = 64;

const COORD_LIMIT = 1_000_000;
export const POINT_EPS = 1e-6;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function finite(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function hash01(x: number, y: number, z: number, seed: number): number {
  let value = (
    Math.imul(x | 0, 0x45d9_f3b)
    ^ Math.imul(y | 0, 0x27d4_eb2d)
    ^ Math.imul(z | 0, 0x1656_67b1)
    ^ (seed >>> 0)
  ) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x85eb_ca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2_ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

export function sanitizePoints(points: readonly StudioWebPoint[]): StudioWebPoint[] {
  const out: StudioWebPoint[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (Math.abs(point.x) > COORD_LIMIT || Math.abs(point.y) > COORD_LIMIT) continue;
    const pressure = clamp(finite(point.pressure, 0.55), 0.02, 1);
    out.push({
      x: point.x,
      y: point.y,
      pressure,
      ...(point.t !== undefined && Number.isFinite(point.t) ? { t: point.t } : {}),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gravity drip (Sumo-class drip / ink run)
// ---------------------------------------------------------------------------

export interface StudioWebGravityDripSpec {
  readonly gravity: number;
  readonly dripChance: number;
  readonly maxDrips: number;
  readonly seed: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC: StudioWebGravityDripSpec =
  Object.freeze({
    gravity: 14,
    dripChance: 0.22,
    maxDrips: 32,
    seed: 0xd2_10_0001,
    baseSize: 8,
  });

/**
 * From path samples, emit downward drip beads when pressure is high and a
 * deterministic chance fires — classic web “paint drip” toy behaviour.
 */
export function planStudioWebGravityDripSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebGravityDripSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const gravity = clamp(
    finite(spec.gravity, DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.gravity),
    2,
    80,
  );
  const dripChance = clamp(
    finite(spec.dripChance, DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.dripChance),
    0,
    1,
  );
  const maxDrips = clampInt(
    spec.maxDrips ?? DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.maxDrips,
    0,
    STUDIO_WEB_DRIP_MAX,
    DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.maxDrips,
  );
  const seed = clampInt(
    spec.seed ?? DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.seed,
    0,
    0xffffff,
    DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.seed,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC.baseSize),
    1,
    100,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  let drips = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    samples.push(Object.freeze({
      x: p.x,
      y: p.y,
      pressure,
      size: baseSize * (0.55 + pressure * 0.7),
      opacity: clamp(0.5 + pressure * 0.45, 0.12, 1),
      agent: 0,
      index: index++,
    }));
    if (drips >= maxDrips) continue;
    if (pressure < 0.45) continue;
    if (hash01(i, 0, 1, seed) > dripChance * pressure) continue;
    const length = gravity * (0.4 + hash01(i, 1, 2, seed) * 1.4) * pressure;
    const beads = 2 + Math.floor(hash01(i, 2, 3, seed) * 4);
    for (let b = 1; b <= beads; b++) {
      const u = b / beads;
      samples.push(Object.freeze({
        x: p.x + (hash01(i, b, 4, seed) - 0.5) * baseSize * 0.35,
        y: p.y + length * u * u,
        pressure: pressure * (1 - u * 0.55),
        size: baseSize * (0.7 - u * 0.35) * (0.7 + pressure * 0.4),
        opacity: clamp((1 - u) * (0.45 + pressure * 0.4), 0.08, 0.9),
        agent: 1,
        index: index++,
      }));
    }
    drips += 1;
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Soft cloud spray (Kleki / soft-airbrush class particle cloud)
// ---------------------------------------------------------------------------

export interface StudioWebSoftCloudSpec {
  readonly particlesPerStation: number;
  readonly cloudRadius: number;
  readonly seed: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC: StudioWebSoftCloudSpec = Object.freeze({
  particlesPerStation: 7,
  // Keep neighboring soft footprints overlapping instead of forming isolated scallops.
  cloudRadius: 14,
  seed: 0xc1_0d_0001,
  baseSize: 14,
});

export function planStudioWebSoftCloudSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebSoftCloudSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const particlesPerStation = clampInt(
    spec.particlesPerStation ?? DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.particlesPerStation,
    1,
    16,
    DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.particlesPerStation,
  );
  const cloudRadius = clamp(
    finite(spec.cloudRadius, DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.cloudRadius),
    2,
    160,
  );
  const seed = clampInt(
    spec.seed ?? DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.seed,
    0,
    0xffffff,
    DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.seed,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC.baseSize),
    2,
    120,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  let particleBudget = STUDIO_WEB_CLOUD_PARTICLE_MAX * 8;
  const stationCount = Math.min(path.length, 64, Math.floor(particleBudget / particlesPerStation));
  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let station = 0; station < stationCount; station++) {
    const i = stationCount === 1 ? 0 : Math.round(station * (path.length - 1) / (stationCount - 1));
    const p = path[i]!;
    const pressure = clamp(finite(p.pressure, 0.5), 0.05, 1);
    for (let k = 0; k < particlesPerStation && particleBudget > 0; k++) {
      const ang = hash01(i, k, 1, seed) * Math.PI * 2;
      const rad = cloudRadius * Math.sqrt(hash01(i, k, 2, seed)) * (0.55 + pressure * 0.55);
      const size = baseSize * (0.35 + hash01(i, k, 3, seed) * 0.75)
        * (0.5 + pressure * 0.6);
      samples.push(Object.freeze({
        x: p.x + Math.cos(ang) * rad,
        y: p.y + Math.sin(ang) * rad,
        pressure,
        size,
        opacity: clamp(0.08 + (1 - rad / Math.max(POINT_EPS, cloudRadius)) * 0.28 * pressure, 0.04, 0.55),
        agent: k,
        index: index++,
      }));
      particleBudget -= 1;
    }
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Scatter stamp fun brush (Ibis/Pixlr-class decorative stamps)
// ---------------------------------------------------------------------------

/** 스탬프가 가장 멀리 퍼졌을 때의 농도 감소율. */
const SCATTER_DISTANCE_FALLOFF = 0.28;

export function planStudioWebScatterStampSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebScatterStampSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const stampsPerStation = clampInt(
    spec.stampsPerStation ?? DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.stampsPerStation,
    1,
    MAX_STUDIO_SCATTER_COUNT,
    DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.stampsPerStation,
  );
  const radius = clamp(
    finite(spec.radius, DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.radius),
    2,
    120,
  );
  const seed = clampInt(
    spec.seed ?? DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.seed,
    0,
    0xffffff,
    DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.seed,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC.baseSize),
    2,
    100,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const jitter = clamp(finite(spec.countJitter, 0), 0, 1);
  const stride = Math.max(1, Math.floor(path.length / 48));
  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let i = 0; i < path.length; i += stride) {
    const p = path[i]!;
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    const count = resolveStudioScatterCount(stampsPerStation, jitter, hash01(i, 0, 7, seed), MAX_STUDIO_SCATTER_COUNT);
    for (let k = 0; k < count; k++) {
      const ang = hash01(i, k, 1, seed) * Math.PI * 2;
      const rad = radius * Math.sqrt(hash01(i, k, 2, seed)) * (0.4 + pressure * 0.7);
      samples.push(Object.freeze({
        x: p.x + Math.cos(ang) * rad,
        y: p.y + Math.sin(ang) * rad,
        pressure,
        size: baseSize * (0.45 + hash01(i, k, 3, seed) * 0.85) * (0.55 + pressure * 0.55),
        opacity: clamp(
          (0.35 + pressure * 0.5)
            * (0.72 + hash01(i, k, 6, seed) * 0.42)
            * (1 - Math.sqrt(hash01(i, k, 2, seed)) * SCATTER_DISTANCE_FALLOFF),
          0.1,
          0.95,
        ),
        agent: k,
        index: index++,
        angleRadians: hash01(i, k, 4, seed) * Math.PI * 2,
        hueShift: hash01(i, k, 5, seed) * 360,
      }));
    }
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Rainbow / hue-flow stroke (fun browser paint toys)
// ---------------------------------------------------------------------------

export interface StudioWebRainbowFlowSpec {
  readonly hueSpeed: number;
  readonly baseSize: number;
  readonly seed: number;
}

export const DEFAULT_STUDIO_WEB_RAINBOW_FLOW_SPEC: StudioWebRainbowFlowSpec =
  Object.freeze({
    hueSpeed: 48,
    baseSize: 14,
    seed: 0x2a_10_0001,
  });

export function planStudioWebRainbowFlowSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebRainbowFlowSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const hueSpeed = clamp(
    finite(spec.hueSpeed, DEFAULT_STUDIO_WEB_RAINBOW_FLOW_SPEC.hueSpeed),
    1,
    180,
  );
  const seed = clampInt(
    spec.seed ?? 0x2a_10_0001,
    0,
    0xffffff,
    0x2a_10_0001,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_RAINBOW_FLOW_SPEC.baseSize),
    2,
    100,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  let dist = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    if (i > 0) {
      dist += Math.hypot(p.x - path[i - 1]!.x, p.y - path[i - 1]!.y);
    }
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    const hueShift = (dist * hueSpeed * 0.15 + hash01(i, 0, 1, seed) * 12) % 360;
    samples.push(Object.freeze({
      x: p.x,
      y: p.y,
      pressure,
      size: baseSize * (0.55 + pressure * 0.7),
      opacity: clamp(0.55 + pressure * 0.4, 0.15, 1),
      agent: 0,
      index: index++,
      hueShift,
    }));
  }
  return Object.freeze(samples);
}
