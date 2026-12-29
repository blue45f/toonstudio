/**
 * PicsArt / Express-class FX brush planners (glow, glitter, oil, pastel).
 *
 * Pure, deterministic dab/particle plans shared by Canvas (Konva) and SVG export.
 * No Math.random / DOM / Konva — seed + stroke geometry only.
 */

import {
  DEFAULT_FX_BRUSH_SEED,
  FX_BRUSH_SEED_RANGE,
  FX_PASTEL_DAB_CAP,
  POINT_EPS,
  clamp,
  finiteNumber,
  sampleStations,
  sanitizePoints,
} from "../brush/studio-fx-brush-sampling";
import { hash2 } from "./lattice-hash";

export {
  DEFAULT_FX_BRUSH_SEED,
  FX_BRUSH_DAB_CAP,
  FX_BRUSH_PARTICLE_CAP,
  FX_BRUSH_SEED_RANGE,
  FX_OIL_DAB_CAP,
  FX_PASTEL_DAB_CAP,
  fxBrushSeedFromKey,
  type FxOilCapStationMode,
} from "../brush/studio-fx-brush-sampling";
export {
  createStudioIncrementalFxPressurePathBuilder,
  isStudioFxPressureBrushId,
  planStudioFxBrushPressurePath,
  resolveStudioFxBrushPressureResponse,
  resolveStudioFxBrushTapPressureResponse,
  resolveStudioFxPressurePassResponse,
  type StudioFxBrushPressureResponse,
  type StudioFxPressureBrushId,
  type StudioFxPressurePassResponse,
  type StudioFxPressurePathPlan,
  type StudioFxPressurePathSegment,
  type StudioIncrementalFxPressurePathBuilder,
} from "../brush/studio-fx-brush-pressure-path";
export {
  STUDIO_FX_LUMINOUS_COMPOSITE_OPERATION,
  planStudioFxLuminousRibbonPass,
  studioFxLuminousRibbonPolygonCount,
  traceStudioFxLuminousRibbonPass,
  traceStudioFxLuminousRibbonPassRange,
  type StudioFxLuminousBrushId,
  type StudioFxLuminousRibbonPassPlan,
  type StudioFxLuminousRibbonPathSink,
  type StudioFxLuminousRibbonPolygon,
  type StudioFxLuminousRibbonRole,
} from "../brush/studio-fx-brush-luminous-geometry";
export {
  createStudioIncrementalFxLuminousRibbonBuilder,
  type StudioIncrementalFxLuminousRibbonBuilder,
} from "../brush/studio-fx-brush-luminous-incremental";
export {
  planOilBrushDabs,
  studioOilPaintBodyForBrush,
  studioOilTipProfileForBrush,
  type FxOilBristle,
  type FxOilDab,
  type FxOilPaintBody,
  type FxOilPlanInput,
  type FxOilTipProfile,
} from "../brush/studio-fx-brush-oil-dabs";
export {
  FxOilDabPlanner,
  planOilBrushDabsIncremental,
  releaseOilBrushDabDraftPlanners,
} from "../brush/studio-fx-brush-oil-incremental";
export {
  FxGlitterParticlePlanner,
  planGlitterBrushParticles,
  planGlitterBrushParticlesIncremental,
  releaseGlitterBrushDraftPlanners,
  type FxGlitterMode,
  type FxGlitterParticle,
  type FxGlitterPlanInput,
} from "../brush/studio-fx-brush-glitter-incremental";

// ---------------------------------------------------------------------------
// Glow — multi-pass halo (PicsArt / Express neon-glow depth)
// ---------------------------------------------------------------------------

export type FxGlowPass = {
  /** Stroke width multiplier vs base. */
  widthScale: number;
  /** Relative opacity (0–1), multiplied by element opacity later. */
  opacity: number;
};

export type FxNeonPass = FxGlowPass & {
  /** Coloured halo passes sit behind a near-white luminous core. */
  tone: "color" | "white-core";
};

const LUMINOUS_CORE_WHITE_MIX = 0.55;
const GLOW_HALO_SHELLS = 48;

/**
 * The colour a luminous lane's core pass paints, given the stroke colour.
 */
export function studioLuminousCoreColor(stroke: unknown): string {
  const hex = typeof stroke === "string" ? stroke.trim() : "";
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(hex);
  if (!match) return "#ffffff";
  const digits = match[1]!;
  const full = digits.length === 3
    ? digits.split("").map((d) => d + d).join("")
    : digits;
  const channel = (index: number): number => {
    const value = Number.parseInt(full.slice(index * 2, index * 2 + 2), 16);
    const mixed = Math.round(value + (255 - value) * LUMINOUS_CORE_WHITE_MIX);
    return Math.max(0, Math.min(255, mixed));
  };
  return `#${[0, 1, 2].map((index) => channel(index).toString(16).padStart(2, "0")).join("")}`;
}

export function planNeonBrushPasses(baseWidth: number): FxNeonPass[] {
  const w = clamp(finiteNumber(baseWidth, 12), 0.5, 2048);
  const outer = w < 6 ? 3.1 : 2.7;
  return [
    { widthScale: outer, opacity: 0.14, tone: "color" },
    { widthScale: 1.65, opacity: 0.34, tone: "color" },
    { widthScale: 0.54, opacity: 0.96, tone: "white-core" },
  ];
}

function expandHaloShells(
  rings: readonly { widthScale: number; opacity: number }[],
): { widthScale: number; opacity: number }[] {
  const cumulative: { widthScale: number; alpha: number }[] = [];
  let carried = 0;
  for (const ring of rings) {
    carried = 1 - (1 - carried) * (1 - clamp(ring.opacity, 0, 1));
    cumulative.push({ widthScale: ring.widthScale, alpha: carried });
  }
  const core = cumulative.at(-1)?.alpha ?? 0;
  if (core <= 0 || cumulative.length < 2) return rings.map((ring) => ({ ...ring }));
  const widthAt = (alpha: number): number => {
    if (alpha <= cumulative[0]!.alpha) return cumulative[0]!.widthScale;
    for (let index = 1; index < cumulative.length; index += 1) {
      const previous = cumulative[index - 1]!;
      const current = cumulative[index]!;
      if (alpha > current.alpha) continue;
      const span = current.alpha - previous.alpha;
      const t = span > 1e-9 ? (alpha - previous.alpha) / span : 1;
      return previous.widthScale + (current.widthScale - previous.widthScale) * t;
    }
    return cumulative.at(-1)!.widthScale;
  };
  const shells: { widthScale: number; opacity: number }[] = [];
  let previousTarget = 0;
  for (let index = 0; index < GLOW_HALO_SHELLS; index += 1) {
    const target = core * (index + 1) / GLOW_HALO_SHELLS;
    const opacity = clamp((target - previousTarget) / (1 - previousTarget), 0, 1);
    previousTarget = target;
    if (opacity <= 0) continue;
    shells.push({ widthScale: widthAt(target), opacity });
  }
  return shells;
}

/**
 * Outer soft halo → bright core. Renderer draws passes back-to-front.
 * softGlow=true widens the halo (soft-glow preset).
 */
export function planGlowBrushPasses(baseWidth: number, softGlow = false): FxGlowPass[] {
  const w = clamp(finiteNumber(baseWidth, 12), 0.5, 2048);
  if (softGlow) {
    return expandHaloShells([
      { widthScale: 4.2, opacity: 0.12 },
      { widthScale: 2.8, opacity: 0.2 },
      { widthScale: 1.6, opacity: 0.38 },
      { widthScale: 0.85, opacity: 0.92 },
    ]);
  }
  const outer = w < 6 ? 3.4 : 3.0;
  return expandHaloShells([
    { widthScale: outer, opacity: 0.16 },
    { widthScale: outer * 0.62, opacity: 0.32 },
    { widthScale: 1.05, opacity: 0.95 },
  ]);
}

// Glitter / star-dust planners live in ../brush/studio-fx-brush-glitter-incremental.ts (re-exported above).

// ---------------------------------------------------------------------------
// Pastel — direction-aligned soft pigment fibres (dry chalky build-up)
// ---------------------------------------------------------------------------

export type FxPastelDab = {
  x: number;
  y: number;
  /** Tangent-aligned half-length. Always materially larger than radiusY. */
  radiusX: number;
  /** Cross-stroke half-thickness. */
  radiusY: number;
  angleRad: number;
  opacity: number;
};

export type FxPastelPlanInput = {
  points: readonly number[];
  pressures?: readonly number[] | null;
  baseWidth: number;
  seed: number;
  maxDabs?: number;
};

export function planPastelBrushDabs(input: FxPastelPlanInput): FxPastelDab[] {
  const points = sanitizePoints(input.points, input.pressures);
  if (points.length === 0) return [];
  const baseWidth = clamp(finiteNumber(input.baseWidth, 20), 0.5, 2048);
  const seed = Math.floor(
    clamp(finiteNumber(input.seed, DEFAULT_FX_BRUSH_SEED), FX_BRUSH_SEED_RANGE.min, FX_BRUSH_SEED_RANGE.max),
  );
  const maxDabs = Math.floor(clamp(
    finiteNumber(input.maxDabs, FX_PASTEL_DAB_CAP),
    2,
    FX_PASTEL_DAB_CAP,
  ));
  const spacing = Math.max(0.55, baseWidth * 0.12);
  const stations = sampleStations(points, spacing, maxDabs);
  const dabs: FxPastelDab[] = [];

  for (let si = 0; si < stations.length; si++) {
    if (dabs.length >= maxDabs) break;
    const st = stations[si]!;
    const before = stations[Math.max(0, si - 1)]!;
    const after = stations[Math.min(stations.length - 1, si + 1)]!;
    const tangentX = after.x - before.x;
    const tangentY = after.y - before.y;
    const tangentLength = Math.hypot(tangentX, tangentY);
    const tangent = tangentLength > POINT_EPS
      ? Math.atan2(tangentY, tangentX)
      : 0;
    const normalX = -Math.sin(tangent);
    const normalY = Math.cos(tangent);
    const lengthNoise = hash2(si, 3, seed);
    const thicknessNoise = hash2(si, 5, seed);
    const offsetNoise = hash2(si, 7, seed);
    const angleNoise = hash2(si, 11, seed);
    const pressureScale = 0.72 + st.pressure * 0.48;
    const radiusX = Math.max(
      0.75,
      baseWidth * pressureScale * (0.46 + lengthNoise * 0.1),
    );
    const radiusY = Math.max(
      0.18,
      Math.min(
        radiusX / 3.2,
        baseWidth * pressureScale * (0.09 + thicknessNoise * 0.035),
      ),
    );
    const normalOffset = (offsetNoise - 0.5) * baseWidth * 0.07;
    dabs.push({
      x: st.x + normalX * normalOffset,
      y: st.y + normalY * normalOffset,
      radiusX,
      radiusY,
      angleRad: tangent + (angleNoise - 0.5) * 0.14,
      opacity: clamp(
        0.1 + st.pressure * 0.2 + thicknessNoise * 0.06,
        0.08,
        0.38,
      ),
    });
  }
  if (stations.length === 1 && dabs.length === 1 && maxDabs >= 2) {
    const first = dabs[0]!;
    dabs.push({
      ...first,
      radiusX: first.radiusX * 0.78,
      radiusY: first.radiusY * 0.86,
      angleRad: first.angleRad + Math.PI / 2,
      opacity: first.opacity * 0.72,
    });
  }
  return dabs;
}
