/**
 * CC0 MyPaint preset import v1 — verbatim parameter harvest from mypaint/mypaint-brushes.
 *
 * Upstream: github.com/mypaint/mypaint-brushes (CC0 1.0 Universal). Parameter tables below are
 * transcribed verbatim from the named `.myb` v3 JSON files with exact upstream paths as provenance.
 * Lightweight runtime stamp math and lookup helpers live in `./cc0-mypaint-stamp-tuning` and are
 * re-exported by name here so callers that only need stamp execution stay off the verbatim catalog.
 *
 * Known down-scoped inputs (honesty policy — approximations are named, never silent):
 * - `smudge*`, `tracking_noise`, `slow_tracking*`, stroke/speed input envelopes, and `dabs_per_second`
 *   are recorded verbatim but not executed by the distance-based stamp walker.
 */

import {
  isStudioCc0MypaintPresetBrushId,
  resolveStudioCc0MypaintDabDynamicsStyle,
  resolveStudioCc0MypaintStampBrushKind,
  resolveStudioCc0MypaintStampTuning,
  STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX,
  studioCc0MypaintPresetUsesIntentionalDiscreteCarrier,
  studioLibmypaintDabsPerPixel,
  studioLibmypaintLinearizedDabAlpha,
  type StudioCc0MypaintDabDynamicsStyle,
  type StudioCc0MypaintStampKind,
  type StudioCc0MypaintStampTuning,
} from "./cc0-mypaint-stamp-tuning";

export {
  isStudioCc0MypaintPresetBrushId,
  resolveStudioCc0MypaintDabDynamicsStyle,
  resolveStudioCc0MypaintStampBrushKind,
  resolveStudioCc0MypaintStampTuning,
  STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX,
  studioCc0MypaintPresetUsesIntentionalDiscreteCarrier,
  studioLibmypaintDabsPerPixel,
  studioLibmypaintLinearizedDabAlpha,
};
export type {
  StudioCc0MypaintDabDynamicsStyle,
  StudioCc0MypaintStampKind,
  StudioCc0MypaintStampTuning,
};

export const STUDIO_CC0_MYPAINT_PRESET_IMPORT_VERSION_V1 = 1 as const;

/** Exact upstream provenance for every value in this module. */
export const STUDIO_CC0_MYPAINT_PRESET_PROVENANCE = Object.freeze({
  repository: "github.com/mypaint/mypaint-brushes",
  license: "CC0-1.0",
  licenseEvidence:
    "mypaint-brushes COPYING = CC0 1.0 Universal legal code; README: \"Only public domain (CC0 1.0) is an acceptable license for the official mypaint-brushes package\"",
  linearizationReference:
    "libmypaint mypaint-brush.c prepare_and_draw_dab (ISC license, © 2007-2011 Martin Renold) — alpha_dab = 1 − (1 − opaque)^(1/dabs_per_pixel)",
} as const);

/** One verbatim `.myb` setting: base value + optional input curves, exactly as upstream. */
export interface StudioCc0MypaintVerbatimSetting {
  readonly baseValue: number;
  readonly inputs?: Readonly<Record<string, readonly (readonly [number, number])[]>>;
}

export type StudioCc0MypaintVerbatimSettings = Readonly<
  Record<string, StudioCc0MypaintVerbatimSetting>
>;

export interface StudioCc0MypaintPresetImport {
  /** Short preset id (brushId = `mypaint-cc0--` + presetId). */
  readonly presetId: string;
  readonly brushId: string;
  readonly nameKo: string;
  /** Exact file inside github.com/mypaint/mypaint-brushes. */
  readonly upstreamFile: string;
  readonly pack: "classic" | "deevad" | "tanda" | "ramon";
  readonly kind: StudioCc0MypaintStampKind;
  readonly verbatim: StudioCc0MypaintVerbatimSettings;
  readonly mapped: StudioCc0MypaintStampTuning;
  /** Honesty notes: which verbatim behaviors the stamp walker does not execute. */
  readonly mappingNotes: string;
}

const FLOW_PRESSURE_RESPONSE_SAMPLES = 17;
const FLOW_REFERENCE_PRESSURE = 0.5;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function mybCurveAt(
  points: readonly (readonly [number, number])[] | undefined,
  at: number,
): number {
  if (!points || points.length === 0) return 0;
  const first = points[0]!;
  if (at <= first[0]) return first[1];
  const last = points[points.length - 1]!;
  if (at >= last[0]) return last[1];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (at <= current[0]) {
      const span = current[0] - previous[0];
      if (span <= 0) return current[1];
      return previous[1] + ((at - previous[0]) / span) * (current[1] - previous[1]);
    }
  }
  return last[1];
}

function effectiveOpaqueAtPressure(
  verbatim: StudioCc0MypaintVerbatimSettings,
  pressure: number,
): number {
  const opaque = verbatim.opaque;
  const multiply = verbatim.opaque_multiply;
  const base = clamp01((opaque?.baseValue ?? 0) + mybCurveAt(opaque?.inputs?.pressure, pressure));
  const scale = multiply
    ? clamp01(multiply.baseValue + mybCurveAt(multiply.inputs?.pressure, pressure))
    : 1;
  return base * scale;
}

function flowPressureResponseTable(
  verbatim: StudioCc0MypaintVerbatimSettings,
): readonly number[] | null {
  const reference = effectiveOpaqueAtPressure(verbatim, FLOW_REFERENCE_PRESSURE);
  if (!(reference > 0)) return null;
  const table: number[] = [];
  let varies = false;
  for (let index = 0; index < FLOW_PRESSURE_RESPONSE_SAMPLES; index += 1) {
    const pressure = index / (FLOW_PRESSURE_RESPONSE_SAMPLES - 1);
    const ratio = effectiveOpaqueAtPressure(verbatim, pressure) / reference;
    if (Math.abs(ratio - 1) > 1e-6) varies = true;
    table.push(Math.max(0, ratio));
  }
  return varies ? Object.freeze(table) : null;
}

// ---------------------------------------------------------------------------
// Verbatim preset tables (transcribed from the named upstream .myb v3 files)
// ---------------------------------------------------------------------------

function preset(
  presetId: string,
  nameKo: string,
  upstreamFile: string,
  pack: StudioCc0MypaintPresetImport["pack"],
  kind: StudioCc0MypaintStampKind,
  verbatim: StudioCc0MypaintVerbatimSettings,
  mapped: StudioCc0MypaintStampTuning,
  mappingNotes: string,
): StudioCc0MypaintPresetImport {
  return Object.freeze({
    presetId,
    brushId: `${STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX}${presetId}`,
    nameKo,
    upstreamFile,
    pack,
    kind,
    verbatim: Object.freeze(verbatim),
    mapped: Object.freeze(((): StudioCc0MypaintStampTuning => {
      const flowPressureResponse = flowPressureResponseTable(verbatim);
      return flowPressureResponse ? { ...mapped, flowPressureResponse } : mapped;
    })()),
    mappingNotes,
  });
}

export const STUDIO_CC0_MYPAINT_PRESET_IMPORTS: readonly StudioCc0MypaintPresetImport[] =
  Object.freeze([
    preset(
      "charcoal",
      "MyPaint 오픈소스 · 목탄",
      "brushes/classic/charcoal.myb",
      "classic",
      "charcoal",
      {
        opaque: { baseValue: 0.4, inputs: { pressure: [[0, 0], [1, 0.4]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0 },
        radius_logarithmic: { baseValue: 0.7 },
        hardness: { baseValue: 0.2 },
        dabs_per_actual_radius: { baseValue: 5 },
        offset_by_random: { baseValue: 1.6, inputs: { pressure: [[0, 0], [1, -1.4]] } },
        smudge_length: { baseValue: 0.5 },
        slow_tracking: { baseValue: 2 },
      },
      {
        spacingRatio: 0.1, flow: 0.3, hardness: 0.2, minSizeRatio: 1, sizeScale: 1,
        scatter: 1.6, scatterPressureResponse: -1.4, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 10,
      },
      "smudge_length / slow_tracking are recorded but not executed by the stamp walker.",
    ),
    preset(
      "charcoal-tanda",
      "MyPaint 오픈소스 · 목탄 슬리버",
      "brushes/tanda/charcoal-01.myb",
      "tanda",
      "charcoal",
      {
        opaque: { baseValue: 0.2, inputs: { pressure: [[0, 0], [1, 0.5]], random: [[0, -0.6], [1, 0.6]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.083333, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 1 },
        radius_logarithmic: { baseValue: -0.4, inputs: { pressure: [[0, 0], [1, 0.6]] } },
        hardness: { baseValue: 0.9 },
        dabs_per_actual_radius: { baseValue: 5 },
        offset_by_random: { baseValue: 1 },
        elliptical_dab_ratio: { baseValue: 3, inputs: { random: [[0, -1], [1, 1]] } },
        elliptical_dab_angle: { baseValue: 0, inputs: { random: [[0, -180], [1, 180]] } },
        smudge: { baseValue: 0, inputs: { speed1: [[0, 0], [4, 0.2]] } },
      },
      {
        spacingRatio: 0.1, flow: 0.45, hardness: 0.9, minSizeRatio: 0.5488, sizeScale: 1,
        scatter: 1, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 1, dabsPerPixel: 10,
      },
      "Random-oriented elliptical slivers (ratio 3, angle ±180°) and per-dab opacity flicker (random ±0.6) are recorded, not executed — scatter 1.0 carries the tooth.",
    ),
    preset(
      "2b-pencil",
      "MyPaint 오픈소스 · 2B 연필",
      "brushes/deevad/2B_pencil.myb",
      "deevad",
      "pencil",
      {
        opaque: { baseValue: 0.15000000000027122 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0 },
        radius_logarithmic: { baseValue: 0.75, inputs: { pressure: [[0, -0.687917], [0.752976, 0.236471], [1, 0.286632]] } },
        hardness: { baseValue: 0.2, inputs: { pressure: [[0, 0], [1, 0.3]] } },
        dabs_per_actual_radius: { baseValue: 4 },
        offset_by_random: { baseValue: 0.5, inputs: { pressure: [[0, 0], [1, -0.3]] } },
        slow_tracking: { baseValue: 1.03 },
        slow_tracking_per_dab: { baseValue: 1.5 },
      },
      {
        spacingRatio: 0.125, flow: 0.075, hardness: 0.2, minSizeRatio: 0.3773, sizeScale: 1,
        scatter: 0.5, scatterPressureResponse: -0.3, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 8,
      },
      "Pressure→hardness (+0.3) and slow_tracking smoothing are recorded, not executed.",
    ),
    preset(
      "dry-brush",
      "MyPaint 오픈소스 · 드라이 브러시",
      "brushes/classic/dry_brush.myb",
      "classic",
      // Grainy dry tip kernel rather than solid-disc ink tip (2026-08-16).
      "charcoal",
      {
        opaque: { baseValue: 0.8, inputs: { pressure: [[0, 0], [1, 0.2]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0 },
        radius_logarithmic: { baseValue: 0.6, inputs: { speed2: [[0, 0.042857], [4, -0.3]] } },
        hardness: { baseValue: 0.2 },
        dabs_per_basic_radius: { baseValue: 6 },
        dabs_per_actual_radius: { baseValue: 6 },
        offset_by_random: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1.4]] } },
        radius_by_random: { baseValue: 0.1 },
      },
      {
        spacingRatio: 0.0417, flow: 0.45, hardness: 0.2, minSizeRatio: 1, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 1.4, radiusJitter: 0.1, opaqueLinearize: 0, dabsPerPixel: 24,
      },
      "speed2→radius thinning is recorded, not executed — the stamp engine has no velocity term.",
    ),
    preset(
      "splatter",
      "MyPaint 오픈소스 · 스플래터",
      "brushes/tanda/splatter-02.myb",
      "tanda",
      "airbrush",
      {
        opaque: { baseValue: 0.5, inputs: { pressure: [[0, -0.3], [1, 0.45]] } },
        opaque_multiply: { baseValue: 1 },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 1.3 },
        hardness: { baseValue: 0.88, inputs: { pressure: [[0, 0], [1, 0.3]] } },
        dabs_per_basic_radius: { baseValue: 0.05 },
        offset_by_random: { baseValue: 2 },
        radius_by_random: { baseValue: 1.5 },
        tracking_noise: { baseValue: 12 },
        slow_tracking: { baseValue: 1 },
      },
      {
        spacingRatio: 0.65, flow: 0.575, hardness: 0.88, minSizeRatio: 1, sizeScale: 1,
        scatter: 2, scatterPressureResponse: 0, radiusJitter: 1.5, opaqueLinearize: 0.9, dabsPerPixel: 1,
        burstDroplets: 5,
      },
      "tracking_noise 12 and dabs_per_second are recorded verbatim and not executed by the distance walker; spacingRatio is lowered from the raw 4-diameter floor to 0.65 with 5 deterministic satellite burst droplets per station (equal-area scatter + power-law radius decay).",
    ),
    preset(
      "ink-blot",
      "MyPaint 오픈소스 · 잉크 블롯",
      "brushes/classic/ink_blot.myb",
      "classic",
      "mypaint",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 2.5 },
        hardness: { baseValue: 0.28 },
        dabs_per_actual_radius: { baseValue: 3.32 },
        dabs_per_second: { baseValue: 15 },
        offset_by_random: { baseValue: 0.17 },
        radius_by_random: { baseValue: 0.63 },
      },
      {
        spacingRatio: 0.1506, flow: 0.5, hardness: 0.28, minSizeRatio: 1, sizeScale: 1,
        scatter: 0.17, scatterPressureResponse: 0, radiusJitter: 0.63, opaqueLinearize: 0.9, dabsPerPixel: 6.64,
      },
      "dabs_per_second 15 (time dabs while hovering) has no distance-walker equivalent; recorded only.",
    ),
    preset(
      "kabura",
      "MyPaint 오픈소스 · 카부라 펜",
      "brushes/classic/kabura.myb",
      "classic",
      "ink",
      {
        opaque: { baseValue: 1.29, inputs: { pressure: [[0, -0.989583], [0.38253, -0.59375], [0.656627, 0.041667], [1, 1]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.015, 0], [0.069277, 0.9375], [0.25, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.29 },
        radius_logarithmic: { baseValue: 0.92, inputs: { pressure: [[0, -0.7875], [0.237952, -0.6], [0.5, -0.15], [0.76506, 0.6], [1, 0.9]] } },
        hardness: { baseValue: 0.43 },
        dabs_per_basic_radius: { baseValue: 3.24 },
        dabs_per_actual_radius: { baseValue: 2 },
        dabs_per_second: { baseValue: 48.87 },
        slow_tracking_per_dab: { baseValue: 10, inputs: { speed1: [[0, -1.428571], [4, 10]], speed2: [[0, -1.428571], [4, 10]] } },
      },
      {
        spacingRatio: 0.0954, flow: 0.9686, hardness: 0.43, minSizeRatio: 0.185, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.29, dabsPerPixel: 10.48,
      },
      "Speed-adaptive smoothing (slow_tracking_per_dab ← speed) is recorded, not executed; the ink kind's velocity thinning stands in for the pen's speed response.",
    ),
    preset(
      "watercolor-fringe",
      "MyPaint 오픈소스 · 수채 프린지",
      "brushes/deevad/large_watercolor_fringe.myb",
      "deevad",
      "watercolor",
      {
        opaque: { baseValue: 0.17146776406, inputs: { pressure: [[0, 0.81], [1, 0.81]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.058642, 0.604167], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 3.8000000000000007 },
        hardness: { baseValue: 0.9 },
        dabs_per_basic_radius: { baseValue: 4.39 },
        dabs_per_actual_radius: { baseValue: 6 },
        dabs_per_second: { baseValue: 6.99 },
        elliptical_dab_ratio: { baseValue: 10, inputs: { random: [[0, -1.9], [1, 1.9]] } },
        elliptical_dab_angle: { baseValue: 90, inputs: { random: [[0, -180], [1, 180]] } },
        smudge: { baseValue: 0.75 },
        smudge_length: { baseValue: 0.7 },
        smudge_radius_log: { baseValue: -0.8 },
        direction_filter: { baseValue: 1.68 },
      },
      {
        spacingRatio: 0.0481, flow: 0.7752, hardness: 0.9, minSizeRatio: 1, sizeScale: 1,
        scatter: 0.35, scatterPressureResponse: 0, radiusJitter: 0.5, opaqueLinearize: 0.9, dabsPerPixel: 20.78,
      },
      "The elliptical sliver fringe (ratio 10, random angle) and small-radius smudge are approximated by scatter 0.35 + radius jitter 0.5 on the watercolor wet-edge tip; verbatim values retained for a future elliptical-dab planner.",
    ),
    preset(
      "watercolor-expressive",
      "MyPaint 오픈소스 · 수채 익스프레시브",
      "brushes/deevad/watercolor_expressive.myb",
      "deevad",
      "watercolor",
      {
        opaque: { baseValue: 2, inputs: { random: [[0, 1], [1, 1]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.040123, 0.885417], [0.138889, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 3.5, inputs: { pressure: [[0, -2.9], [1, 0.845833]] } },
        hardness: { baseValue: 0.23, inputs: { pressure: [[0, 0], [0.746914, 0], [0.884375, 0], [1, -0.032083]] } },
        dabs_per_basic_radius: { baseValue: 6 },
        dabs_per_actual_radius: { baseValue: 2 },
        offset_by_random: { baseValue: 0, inputs: { pressure: [[0, 0], [0.75, 0], [1, 0.8]] } },
        elliptical_dab_ratio: { baseValue: 4, inputs: { pressure: [[0, 0], [0.75, 0], [1, -2.7]], speed1: [[0, -0.37], [4, 0.37]] } },
        elliptical_dab_angle: { baseValue: 90, inputs: { random: [[0, -180], [1, 180]] } },
        smudge: { baseValue: 0.71, inputs: { pressure: [[0, -0.65], [0.5, -0.358854], [0.796875, -0.094792], [1, 0.24375]], speed1: [[0, -0.01], [4, 0.01]] } },
        smudge_length: { baseValue: 0.1 },
      },
      {
        spacingRatio: 0.0625, flow: 1, hardness: 0.23, minSizeRatio: 0.0236, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0.8, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 16,
      },
      "Canvas-color smudge 0.71 (the MyPaint wash pull) is not executed — translucency comes from the default lane opacity; offset curve gates at p>0.75 upstream, linear ramp here (approximation).",
    ),
    preset(
      "oil-paint",
      "MyPaint 오픈소스 · 오일 페인트",
      "brushes/tanda/oil-01-paint.myb",
      "tanda",
      "mypaint",
      {
        opaque: { baseValue: 1, inputs: { pressure: [[0, 0], [0.166667, 0.75], [1, 1]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.067901, 0.78125], [0.185185, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 2, inputs: { pressure: [[0, -2.3], [0.398148, 0], [1, 0]] } },
        hardness: { baseValue: 0.8 },
        dabs_per_basic_radius: { baseValue: 6 },
        dabs_per_actual_radius: { baseValue: 6 },
        dabs_per_second: { baseValue: 80 },
        offset_by_random: { baseValue: 0.6 },
        elliptical_dab_ratio: { baseValue: 7.1, inputs: { stroke: [[0, -0.4], [1, 0.4]] } },
        elliptical_dab_angle: { baseValue: 0, inputs: { direction: [[0, 0], [180, 180]] } },
        smudge: { baseValue: 0.4, inputs: { pressure: [[0, 0], [1, -0.6]], stroke: [[0, 0], [0.5, 0], [1, 1]] } },
        smudge_length: { baseValue: 0, inputs: { stroke: [[0, 1], [1, -1]] } },
        tracking_noise: { baseValue: 0.2 },
      },
      {
        spacingRatio: 0.0417, flow: 1, hardness: 0.8, minSizeRatio: 0.1003, sizeScale: 1,
        scatter: 0.6, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 24,
      },
      "Direction-following elliptical bristle (angle ← stroke direction) and stroke-length smudge envelope are recorded, not executed.",
    ),
    preset(
      "pastel",
      "MyPaint 오픈소스 · 파스텔",
      "brushes/ramon/Pastel_1.myb",
      "ramon",
      "pastel",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0.48, inputs: { pressure: [[0, -0.3125], [0.0701219512195122, -0.10416666666666674], [1, 1]] } },
        opaque_linearize: { baseValue: 0.45 },
        radius_logarithmic: { baseValue: 0.71 },
        hardness: { baseValue: 0.8, inputs: { pressure: [[0, -0.666667], [0.426471, 0.052083], [0.755882, 0.072917], [0.844118, 0.947917], [1, 1]] } },
        dabs_per_basic_radius: { baseValue: 3.54 },
        dabs_per_actual_radius: { baseValue: 3.57 },
        offset_by_random: {
          baseValue: 0,
          inputs: {
            pressure: [[0, 0], [0.435294, -0.041667], [0.753425, -0.6875], [1, 0]],
            speed1: [[0, -0.24285690000000001], [4, 1.7]],
            speed2: [[0, -0.24285690000000001], [4, 1.7]],
          },
        },
        radius_by_random: { baseValue: 1.08 },
        elliptical_dab_ratio: { baseValue: 1.48 },
        smudge: { baseValue: 0.1 },
      },
      {
        spacingRatio: 0.0703, flow: 0.887, hardness: 0.8, minSizeRatio: 1, sizeScale: 1,
        scatter: 0.35, scatterPressureResponse: 0, radiusJitter: 1.08, opaqueLinearize: 0.45, dabsPerPixel: 14.22,
      },
      "Speed-driven scatter approximated by a mid-speed constant; hardness←pressure S-curve (soft graze → hard press) recorded, not executed.",
    ),
    preset(
      "calligraphy",
      "MyPaint 오픈소스 · 캘리그래피",
      "brushes/classic/calligraphy.myb",
      "classic",
      "ink",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.015, 0], [0.015, 1], [1, 1]] } },
        radius_logarithmic: { baseValue: 2.02, inputs: { pressure: [[0, 0], [1, 0.5]], speed1: [[0, -0], [1, -0.12]] } },
        hardness: { baseValue: 0.74, inputs: { pressure: [[0, 0], [1, 0.05]], speed1: [[0, -0], [1, -0.04]] } },
        dabs_per_actual_radius: { baseValue: 2.2 },
        elliptical_dab_ratio: { baseValue: 5.46 },
        elliptical_dab_angle: { baseValue: 45.92 },
        direction_filter: { baseValue: 2 },
        anti_aliasing: { baseValue: 3.53 },
        offset_by_speed_slowness: { baseValue: 1 },
        smudge_length: { baseValue: 0.5 },
        slow_tracking: { baseValue: 0.65 },
        slow_tracking_per_dab: { baseValue: 0.8 },
      },
      {
        spacingRatio: 0.2273, flow: 1, hardness: 0.74, minSizeRatio: 0.6065, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0, dabsPerPixel: 4.4,
        ellipticalRatio: 5.46, ellipticalAngleDegrees: 45.92,
      },
      "elliptical_dab_ratio 5.46 / angle 45.92 is the flat nib and is NOT executed by the stamp walker — this import lands the wax/ink density and spacing, not the chisel geometry. direction_filter, speed1 envelopes, smudge_length and both slow_tracking settings are recorded verbatim and unexecuted.",
    ),
    preset(
      "marker-fat",
      "MyPaint 오픈소스 · 광폭 마커",
      "brushes/classic/marker_fat.myb",
      "classic",
      "ink",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.060241, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 2.48, inputs: { tilt_declination: [[20, -0], [50, -0], [80, -1]] } },
        hardness: { baseValue: 1 },
        dabs_per_actual_radius: { baseValue: 2 },
        dabs_per_basic_radius: { baseValue: 1.5 },
        elliptical_dab_ratio: { baseValue: 10, inputs: { tilt_declination: [[0, -0], [68.042169, -9], [90, -9]] } },
        elliptical_dab_angle: { baseValue: 113.08, inputs: { tilt_ascension: [[-180, -180], [180, 180]] } },
        direction_filter: { baseValue: 2 },
        anti_aliasing: { baseValue: 0.78 },
        smudge_length: { baseValue: 0.5 },
        slow_tracking: { baseValue: 3 },
      },
      {
        spacingRatio: 0.1429, flow: 1, hardness: 1, minSizeRatio: 1, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 7,
        ellipticalRatio: 10, ellipticalAngleDegrees: 113.08,
      },
      "The chisel is tilt-driven upstream (elliptical_dab_ratio 10 collapsing to -9 with declination, angle following ascension); the stamp walker executes neither tilt input nor elliptical dabs, so this import lands the dense saturated marker bed and its 0.9 linearization, not the chisel. minSizeRatio is 1 because the radius envelope is tilt-driven, not pressure-driven.",
    ),
    preset(
      "marker-small",
      "MyPaint 오픈소스 · 세필 마커",
      "brushes/classic/marker_small.myb",
      "classic",
      "ink",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.060241, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 1, inputs: { tilt_declination: [[20, 0], [50, 0], [80, -0.8]] } },
        hardness: { baseValue: 0.8 },
        dabs_per_actual_radius: { baseValue: 2 },
        elliptical_dab_ratio: { baseValue: 8, inputs: { tilt_declination: [[0, 0], [68.042169, -9], [90, -9]] } },
        elliptical_dab_angle: { baseValue: 113.08, inputs: { tilt_ascension: [[-180, -180], [180, 180]] } },
        smudge_length: { baseValue: 0.5 },
        slow_tracking: { baseValue: 3 },
        speed1_slowness: { baseValue: 0.04 },
        stroke_duration_logarithmic: { baseValue: 4 },
      },
      {
        spacingRatio: 0.25, flow: 1.0, hardness: 0.8, minSizeRatio: 1.0, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0.0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 4.0,
        ellipticalRatio: 8.0, ellipticalAngleDegrees: 113.08,
      },
      "Tilt-driven nib inputs are recorded and unexecuted; the declared elliptical ratio IS executed, so this reads as a narrower chisel than the fat marker.",
    ),
    preset(
      "slow-ink",
      "MyPaint 오픈소스 · 슬로우 잉크",
      "brushes/classic/slow_ink.myb",
      "classic",
      "ink",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [0.191358, 0], [0.200617, 1], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 1.37, inputs: { pressure: [[0, 0], [1, 0.5]], speed1: [[0, 0], [1, -0.16]] } },
        hardness: { baseValue: 0.8, inputs: { pressure: [[0, 0], [1, 0.06]], speed1: [[0, 0], [1, -0.08]] } },
        dabs_per_actual_radius: { baseValue: 2 },
        elliptical_dab_ratio: { baseValue: 1 },
        elliptical_dab_angle: { baseValue: 90 },
        smudge_length: { baseValue: 0.5 },
        slow_tracking: { baseValue: 8.64 },
        speed1_slowness: { baseValue: 0.11 },
        stroke_duration_logarithmic: { baseValue: 4 },
      },
      {
        spacingRatio: 0.25, flow: 1.0, hardness: 0.8, minSizeRatio: 0.6065, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0.0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 4.0,
      },
      "slow_tracking is recorded but the distance walker has no time term; spacing and flow carry the deposit.",
    ),
    preset(
      "knife",
      "MyPaint 오픈소스 · 나이프",
      "brushes/classic/knife.myb",
      "classic",
      // Hard-edged flat blade with edge relief bands (`reliefBody: true`).
      "ink",
      {
        opaque: { baseValue: 1 },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0.9 },
        radius_logarithmic: { baseValue: 2.9 },
        hardness: { baseValue: 0.8 },
        dabs_per_actual_radius: { baseValue: 5.75 },
        elliptical_dab_ratio: { baseValue: 6.52 },
        elliptical_dab_angle: { baseValue: 90, inputs: { direction: [[0, 0], [180, 180]] } },
        smudge_length: { baseValue: 0.26 },
        speed1_slowness: { baseValue: 0.04 },
        stroke_duration_logarithmic: { baseValue: 4 },
      },
      {
        spacingRatio: 0.087, flow: 0.5, hardness: 0.8, minSizeRatio: 1.0, sizeScale: 1,
        scatter: 0, scatterPressureResponse: 0.0, radiusJitter: 0, opaqueLinearize: 0.9, dabsPerPixel: 11.5,
        ellipticalRatio: 6.52, ellipticalAngleDegrees: 90.0, reliefBody: true,
      },
      "smudge/colour pickup is recorded and unexecuted (the stamp walker deposits stroke colour); the flat blade geometry IS executed.",
    ),
    preset(
      "spray",
      "MyPaint 오픈소스 · 스프레이",
      "brushes/deevad/spray.myb",
      "deevad",
      "airbrush",
      {
        opaque: { baseValue: 1, inputs: { stroke: [[0, 0], [0.62963, 0], [1, -1]] } },
        opaque_multiply: { baseValue: 0, inputs: { pressure: [[0, 0], [1, 1]] } },
        opaque_linearize: { baseValue: 0 },
        radius_logarithmic: { baseValue: 2.19, inputs: { stroke: [[0, 0], [0.54321, -1.82], [1, 0]] } },
        hardness: { baseValue: 0.43 },
        dabs_per_basic_radius: { baseValue: 3.92 },
        dabs_per_actual_radius: { baseValue: 0.95 },
        dabs_per_second: { baseValue: 74.55 },
        offset_by_random: { baseValue: 2 },
        radius_by_random: { baseValue: 0.28 },
        tracking_noise: { baseValue: 1.36 },
        slow_tracking: { baseValue: 0.83 },
      },
      {
        spacingRatio: 0.1027, flow: 0.5, hardness: 0.43, minSizeRatio: 1, sizeScale: 1,
        scatter: 2, scatterPressureResponse: 0, radiusJitter: 0.28, opaqueLinearize: 0, dabsPerPixel: 9.74,
      },
      "Stroke-length fade-out envelope (opaque/radius ← stroke) is recorded, not executed.",
    ),
  ]);

const PRESET_BY_BRUSH_ID: ReadonlyMap<string, StudioCc0MypaintPresetImport> = new Map(
  STUDIO_CC0_MYPAINT_PRESET_IMPORTS.map((entry) => [entry.brushId, entry]),
);

export function listStudioCc0MypaintPresetImports(): readonly StudioCc0MypaintPresetImport[] {
  return STUDIO_CC0_MYPAINT_PRESET_IMPORTS;
}

export function resolveStudioCc0MypaintPresetImport(
  brushId: string | null | undefined,
): StudioCc0MypaintPresetImport | null {
  if (!brushId) return null;
  return PRESET_BY_BRUSH_ID.get(brushId) ?? null;
}
