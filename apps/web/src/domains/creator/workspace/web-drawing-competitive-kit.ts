import {
  DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC,
  DEFAULT_STUDIO_WEB_RAINBOW_FLOW_SPEC,
  DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC,
  POINT_EPS,
  STUDIO_WEB_CLOUD_PARTICLE_MAX,
  STUDIO_WEB_DRIP_MAX,
  clamp,
  clampInt,
  finite,
  hash01,
  planStudioWebGravityDripSamples,
  planStudioWebRainbowFlowSamples,
  planStudioWebScatterStampSamples,
  planStudioWebSoftCloudSamples,
  sanitizePoints,
  type StudioWebCompetitiveSample,
  type StudioWebGravityDripSpec,
  type StudioWebPoint,
  type StudioWebRainbowFlowSpec,
  type StudioWebSoftCloudSpec,
} from "./web-drawing-particle-samplers";

export { DEFAULT_STUDIO_WEB_SCATTER_STAMP_SPEC, type StudioWebScatterStampSpec } from "../brush/studio-brush-scatter-count";
export {
  DEFAULT_STUDIO_WEB_GRAVITY_DRIP_SPEC,
  DEFAULT_STUDIO_WEB_RAINBOW_FLOW_SPEC,
  DEFAULT_STUDIO_WEB_SOFT_CLOUD_SPEC,
  STUDIO_WEB_CLOUD_PARTICLE_MAX,
  STUDIO_WEB_DRIP_MAX,
  planStudioWebGravityDripSamples,
  planStudioWebRainbowFlowSamples,
  planStudioWebScatterStampSamples,
  planStudioWebSoftCloudSamples,
};
export type {
  StudioWebCompetitiveSample,
  StudioWebGravityDripSpec,
  StudioWebPoint,
  StudioWebRainbowFlowSpec,
  StudioWebSoftCloudSpec,
};

/**
 * Clean-room competitive web-drawing kit.
 *
 * Techniques distilled from *public* behaviour of browser drawing toys and tools
 * (Bomomo-class multi-agent trails, hand-drawn “rough” ink, gravity drips, soft
 * cloud spray, N-fold kaleidoscope). No proprietary bytecode or assets are
 * copied — only geometric intents that artists expect from those genres.
 *
 * All functions are pure, deterministic, and bounded for live pointer frames.
 */

export const STUDIO_WEB_DRAWING_COMPETITIVE_KIT_VERSION =
  "web-drawing-competitive-v2" as const;

/**
 * Competitive web-drawing brush ids (clean-room genre kit).
 *
 * Wave-1: Bomomo swarm, comic rough ink, drip, soft cloud.
 * Wave-2: calligraphy ribbon, dash/stitch, scatter stamps, rainbow flow, lazy-mouse ink
 * (inspired by public behaviours of Kleki, Aggie, Infinite Painter fun tools, rough.js/sketchy
 * ink, atrament-style lag smoothing — no proprietary source copied).
 */
export const STUDIO_WEB_COMPETITIVE_BRUSH_IDS = Object.freeze([
  "web-multi-agent",
  "web-rough-ink",
  "web-gravity-drip",
  "web-soft-cloud",
  "web-calligraphy-ribbon",
  "web-dash-stitch",
  "web-scatter-stamp",
  "web-rainbow-flow",
  "web-lazy-ink",
] as const);

export type StudioWebCompetitiveBrushId =
  (typeof STUDIO_WEB_COMPETITIVE_BRUSH_IDS)[number];

export function isStudioWebCompetitiveBrushId(
  value: unknown,
): value is StudioWebCompetitiveBrushId {
  return typeof value === "string"
    && (STUDIO_WEB_COMPETITIVE_BRUSH_IDS as readonly string[]).includes(value);
}

export const STUDIO_WEB_MULTI_AGENT_MAX = 12;
export const STUDIO_WEB_KALEIDO_FOLDS_MAX = 16;
export const STUDIO_WEB_ROUGH_PASSES_MAX = 5;

// ---------------------------------------------------------------------------
// Bomomo-class multi-agent trails
// ---------------------------------------------------------------------------

export interface StudioWebMultiAgentSpec {
  readonly agentCount: number;
  /** Max lateral offset in document units. */
  readonly orbitRadius: number;
  /** How quickly agents chase the pointer (0..1). */
  readonly chase: number;
  /** Angular drift per sample (radians). */
  readonly spin: number;
  readonly seed: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC: StudioWebMultiAgentSpec = Object.freeze({
  agentCount: 6,
  orbitRadius: 28,
  chase: 0.38,
  spin: 0.17,
  seed: 0xb0_00_0001,
  baseSize: 10,
});

/**
 * Each agent orbits the pointer with lagged pursuit — produces the “swarm of pens”
 * look without nondeterministic physics.
 */
export function planStudioWebMultiAgentSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebMultiAgentSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const agentCount = clampInt(
    spec.agentCount ?? DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.agentCount,
    1,
    STUDIO_WEB_MULTI_AGENT_MAX,
    DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.agentCount,
  );
  const orbitRadius = clamp(
    finite(spec.orbitRadius, DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.orbitRadius),
    2,
    240,
  );
  const chase = clamp(
    finite(spec.chase, DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.chase),
    0.05,
    0.95,
  );
  const spin = clamp(
    finite(spec.spin, DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.spin),
    0,
    1.2,
  );
  const seed = clampInt(
    spec.seed ?? DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.seed,
    0,
    0xffffff,
    DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.seed,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_MULTI_AGENT_SPEC.baseSize),
    1,
    120,
  );

  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const agents = Array.from({ length: agentCount }, (_, agent) => {
    const angle0 = (Math.PI * 2 * agent) / agentCount
      + hash01(agent, 1, 0, seed) * 0.4;
    return {
      x: path[0]!.x + Math.cos(angle0) * orbitRadius * 0.35,
      y: path[0]!.y + Math.sin(angle0) * orbitRadius * 0.35,
      angle: angle0,
    };
  });

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const t = finite(p.t, i / Math.max(1, path.length - 1));
    for (let agent = 0; agent < agentCount; agent++) {
      const state = agents[agent]!;
      const jitterR = orbitRadius * (0.55 + hash01(agent, i, 2, seed) * 0.7);
      state.angle += spin * (0.6 + hash01(agent, i, 3, seed) * 0.8);
      const targetX = p.x + Math.cos(state.angle) * jitterR;
      const targetY = p.y + Math.sin(state.angle) * jitterR;
      const agentChase = chase * (0.75 + hash01(agent, 0, 4, seed) * 0.5);
      state.x += (targetX - state.x) * agentChase;
      state.y += (targetY - state.y) * agentChase;
      const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
      const size = baseSize * (0.45 + pressure * 0.7)
        * (0.7 + hash01(agent, i, 5, seed) * 0.55);
      const opacity = 0.35 + pressure * 0.55
        * (0.65 + hash01(agent, i, 6, seed) * 0.35);
      samples.push(Object.freeze({
        x: state.x,
        y: state.y,
        pressure,
        size,
        opacity: clamp(opacity, 0.08, 1),
        agent,
        index: index++,
      }));
    }
    void t;
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Rough / sketchy ink (comic hand-drawn)
// ---------------------------------------------------------------------------

export interface StudioWebRoughInkSpec {
  readonly passes: number;
  readonly jitter: number;
  readonly seed: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC: StudioWebRoughInkSpec = Object.freeze({
  passes: 3,
  jitter: 1.8,
  seed: 0x20_f0_0001,
  baseSize: 6,
});

/** Multiple slightly offset passes of the path for a hand-inked comic line. */
export function planStudioWebRoughInkSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebRoughInkSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const passes = clampInt(
    spec.passes ?? DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.passes,
    1,
    STUDIO_WEB_ROUGH_PASSES_MAX,
    DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.passes,
  );
  const jitter = clamp(
    finite(spec.jitter, DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.jitter),
    0,
    12,
  );
  const seed = clampInt(
    spec.seed ?? DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.seed,
    0,
    0xffffff,
    DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.seed,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_ROUGH_INK_SPEC.baseSize),
    0.5,
    80,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < path.length; i++) {
      const p = path[i]!;
      const jx = (hash01(pass, i, 1, seed) - 0.5) * 2 * jitter;
      const jy = (hash01(pass, i, 2, seed) - 0.5) * 2 * jitter;
      const pressure = clamp(finite(p.pressure, 0.6), 0.05, 1);
      const size = baseSize * (0.85 + pressure * 0.35)
        * (0.88 + hash01(pass, i, 3, seed) * 0.22);
      samples.push(Object.freeze({
        x: p.x + jx,
        y: p.y + jy,
        pressure,
        size,
        opacity: clamp(0.55 + pressure * 0.4 - pass * 0.08, 0.15, 1),
        agent: pass,
        index: index++,
      }));
    }
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// N-fold kaleidoscope (beyond simple mirror)
// ---------------------------------------------------------------------------

export interface StudioWebKaleidoscopeSpec {
  readonly folds: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly mirror: boolean;
}

export const DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC: StudioWebKaleidoscopeSpec =
  Object.freeze({
    folds: 8,
    centerX: 400,
    centerY: 600,
    mirror: true,
  });

export function planStudioWebKaleidoscopeSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebKaleidoscopeSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const folds = clampInt(
    spec.folds ?? DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC.folds,
    2,
    STUDIO_WEB_KALEIDO_FOLDS_MAX,
    DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC.folds,
  );
  const centerX = finite(spec.centerX, DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC.centerX);
  const centerY = finite(spec.centerY, DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC.centerY);
  const mirror = spec.mirror ?? DEFAULT_STUDIO_WEB_KALEIDOSCOPE_SPEC.mirror;
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const dx = p.x - centerX;
    const dy = p.y - centerY;
    const r = Math.hypot(dx, dy);
    const a0 = Math.atan2(dy, dx);
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    for (let f = 0; f < folds; f++) {
      const a = a0 + (Math.PI * 2 * f) / folds;
      const x = centerX + Math.cos(a) * r;
      const y = centerY + Math.sin(a) * r;
      samples.push(Object.freeze({
        x,
        y,
        pressure,
        size: 8 * (0.6 + pressure * 0.6),
        opacity: clamp(0.5 + pressure * 0.4, 0.1, 1),
        agent: f,
        index: index++,
      }));
      if (mirror) {
        const am = -a0 + (Math.PI * 2 * f) / folds;
        samples.push(Object.freeze({
          x: centerX + Math.cos(am) * r,
          y: centerY + Math.sin(am) * r,
          pressure,
          size: 8 * (0.6 + pressure * 0.6),
          opacity: clamp(0.45 + pressure * 0.4, 0.1, 1),
          agent: f + folds,
          index: index++,
        }));
      }
    }
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Calligraphy ribbon (flat chisel tip, Infinite Painter / CSP chisel genre)
// ---------------------------------------------------------------------------

export interface StudioWebCalligraphySpec {
  readonly baseSize: number;
  readonly minRoundness: number;
  readonly maxRoundness: number;
}

export const DEFAULT_STUDIO_WEB_CALLIGRAPHY_SPEC: StudioWebCalligraphySpec =
  Object.freeze({
    baseSize: 16,
    minRoundness: 0.18,
    maxRoundness: 0.55,
  });

export function planStudioWebCalligraphyRibbonSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebCalligraphySpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_CALLIGRAPHY_SPEC.baseSize),
    2,
    120,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    const prev = path[Math.max(0, i - 1)]!;
    const next = path[Math.min(path.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const angle = Math.atan2(dy, dx);
    const speed = Math.hypot(dx, dy);
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    // Flat ribbon: size grows with pressure; angle follows stroke tangent.
    const size = baseSize * (0.55 + pressure * 0.85) * (1 + Math.min(0.35, speed * 0.02));
    samples.push(Object.freeze({
      x: p.x,
      y: p.y,
      pressure,
      size,
      opacity: clamp(0.7 + pressure * 0.28, 0.2, 1),
      agent: 0,
      index: index++,
      angleRadians: angle + Math.PI / 2,
    }));
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Dash / stitch pattern (design tools, embroidery-like web pens)
// ---------------------------------------------------------------------------

export interface StudioWebDashStitchSpec {
  readonly dashLength: number;
  readonly gapLength: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_DASH_STITCH_SPEC: StudioWebDashStitchSpec =
  Object.freeze({
    dashLength: 10,
    gapLength: 7,
    baseSize: 5,
  });

export function planStudioWebDashStitchSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebDashStitchSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const dashLength = clamp(
    finite(spec.dashLength, DEFAULT_STUDIO_WEB_DASH_STITCH_SPEC.dashLength),
    2,
    80,
  );
  const gapLength = clamp(
    finite(spec.gapLength, DEFAULT_STUDIO_WEB_DASH_STITCH_SPEC.gapLength),
    1,
    80,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_DASH_STITCH_SPEC.baseSize),
    0.5,
    60,
  );
  const path = sanitizePoints(points);
  if (path.length < 2) return Object.freeze([]);

  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  let inDash = true;
  let segmentAcc = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < POINT_EPS) continue;
    const steps = Math.max(1, Math.ceil(len / 2));
    for (let s = 0; s < steps; s++) {
      const u = (s + 0.5) / steps;
      const stepLen = len / steps;
      segmentAcc += stepLen;
      const limit = inDash ? dashLength : gapLength;
      if (segmentAcc >= limit) {
        segmentAcc = 0;
        inDash = !inDash;
      }
      if (!inDash) continue;
      const pressure = clamp(
        finite(a.pressure, 0.55) * (1 - u) + finite(b.pressure, 0.55) * u,
        0.05,
        1,
      );
      samples.push(Object.freeze({
        x: a.x + dx * u,
        y: a.y + dy * u,
        pressure,
        size: baseSize * (0.75 + pressure * 0.4),
        opacity: clamp(0.75 + pressure * 0.2, 0.2, 1),
        agent: 0,
        index: index++,
        angleRadians: Math.atan2(dy, dx),
      }));
    }
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Lazy-mouse / lag stabilizer ink (Atrament / Lazy Nezumi genre)
// ---------------------------------------------------------------------------

export interface StudioWebLazyInkSpec {
  /** 0..1 — higher = smoother, more lag. */
  readonly smoothness: number;
  readonly baseSize: number;
}

export const DEFAULT_STUDIO_WEB_LAZY_INK_SPEC: StudioWebLazyInkSpec = Object.freeze({
  smoothness: 0.72,
  baseSize: 8,
});

/**
 * Exponential lag of the tip toward the pointer — classic “lazy mouse” smoothing
 * that produces elegant calligraphy curves without nondeterministic physics.
 */
export function planStudioWebLazyInkSamples(
  points: readonly StudioWebPoint[],
  spec: Partial<StudioWebLazyInkSpec> = {},
): readonly StudioWebCompetitiveSample[] {
  const smoothness = clamp(
    finite(spec.smoothness, DEFAULT_STUDIO_WEB_LAZY_INK_SPEC.smoothness),
    0.05,
    0.95,
  );
  const baseSize = clamp(
    finite(spec.baseSize, DEFAULT_STUDIO_WEB_LAZY_INK_SPEC.baseSize),
    1,
    80,
  );
  const path = sanitizePoints(points);
  if (path.length === 0) return Object.freeze([]);

  let cx = path[0]!.x;
  let cy = path[0]!.y;
  const alpha = 1 - smoothness;
  const samples: StudioWebCompetitiveSample[] = [];
  let index = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!;
    cx += (p.x - cx) * alpha;
    cy += (p.y - cy) * alpha;
    const pressure = clamp(finite(p.pressure, 0.55), 0.05, 1);
    // Pull distance softens size slightly for elegant taper on sharp turns.
    const pull = Math.hypot(p.x - cx, p.y - cy);
    const size = baseSize * (0.5 + pressure * 0.7) * (1 / (1 + pull * 0.04));
    samples.push(Object.freeze({
      x: cx,
      y: cy,
      pressure,
      size,
      opacity: clamp(0.65 + pressure * 0.32, 0.15, 1),
      agent: 0,
      index: index++,
    }));
  }
  return Object.freeze(samples);
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

/** Plan competitive samples for a registered brush id (product / test entrypoint). */
export function planStudioWebCompetitiveSamplesForBrush(
  brushId: unknown,
  points: readonly StudioWebPoint[],
  options: {
    readonly scatterCount?: { readonly count: number; readonly jitter: number };
    readonly seed?: number;
    readonly baseSize?: number;
    readonly centerX?: number;
    readonly centerY?: number;
  } = {},
): readonly StudioWebCompetitiveSample[] {
  if (!isStudioWebCompetitiveBrushId(brushId)) return Object.freeze([]);
  const seed = options.seed ?? 41;
  const baseSize = options.baseSize;
  switch (brushId) {
    case "web-multi-agent":
      return planStudioWebMultiAgentSamples(points, { seed, baseSize });
    case "web-rough-ink":
      return planStudioWebRoughInkSamples(points, { seed, baseSize });
    case "web-gravity-drip":
      return planStudioWebGravityDripSamples(points, { seed, baseSize });
    case "web-soft-cloud":
      return planStudioWebSoftCloudSamples(points, { seed, baseSize });
    case "web-calligraphy-ribbon":
      return planStudioWebCalligraphyRibbonSamples(points, { baseSize });
    case "web-dash-stitch":
      return planStudioWebDashStitchSamples(points, { baseSize });
    case "web-scatter-stamp":
      return planStudioWebScatterStampSamples(points, { seed, baseSize, stampsPerStation: options.scatterCount?.count, countJitter: options.scatterCount?.jitter });
    case "web-rainbow-flow":
      return planStudioWebRainbowFlowSamples(points, { seed, baseSize });
    case "web-lazy-ink":
      return planStudioWebLazyInkSamples(points, { baseSize });
    default:
      return Object.freeze([]);
  }
}

/** Symmetry hint for product wiring. */
export function resolveStudioWebCompetitiveBrushSymmetryHint(
  brushId: unknown,
): "none" | "vertical" | "kaleidoscope" {
  if (!isStudioWebCompetitiveBrushId(brushId)) return "none";
  return "none";
}
