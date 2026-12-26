import { compositionProgramIRSchema } from "./composition-ir-schemas";

import type {
  CompositionProgramIR,
  UnavailableCompositionRow,
} from "./composition-ir-schemas";
import type { PathIR } from "@toonstudio/studio-project-model";

// ---------------------------------------------------------------------------
// §12.2 preset constants (문서 조합명 그대로)
// ---------------------------------------------------------------------------

/** Every §12.2 row name, verbatim, in document order. */
export const V12_SECTION_12_2_ROW_NAMES: readonly string[] = [
  "G펜·매핑펜",
  "캘리그래피",
  "모노라인·기술펜",
  "연필·샤프",
  "색연필·목탄",
  "수채·수묵",
  "유화·과슈",
  "스머지·믹서",
  "장식·패턴",
  "파티클",
  "리본·헤어·로프",
  "텍스트 브러시",
  "3D 표면 브러시",
];

function defineComposition(program: CompositionProgramIR): CompositionProgramIR {
  return compositionProgramIRSchema.parse(program);
}

const pressureCurve = (min: number, max: number) => ({
  input: "pressure" as const,
  curve: [0, 1],
  min,
  max,
});

/**
 * The 장식·패턴 preset motif, as SVG path data — a five-point star inscribed
 * in the unit circle (y-down, tip up). Kept as the authored source of truth so
 * the SVG lane (`parseSvgToScene`, studio-format-gateway) and the composition
 * preset can be proven to agree verb-for-verb.
 */
export const PATTERN_STAR_MOTIF_SVG_PATH_DATA =
  "M 0 -1 L 0.22452 -0.30902 L 0.95106 -0.30902 L 0.36327 0.11803 " +
  "L 0.58779 0.80902 L 0 0.38197 L -0.58779 0.80902 L -0.36327 0.11803 " +
  "L -0.95106 -0.30902 L -0.22452 -0.30902 Z";

/** {@link PATTERN_STAR_MOTIF_SVG_PATH_DATA} lifted into PathIR. */
export const PATTERN_STAR_MOTIF: PathIR = {
  verbs: [
    { v: "M", x: 0, y: -1 },
    { v: "L", x: 0.22452, y: -0.30902 },
    { v: "L", x: 0.95106, y: -0.30902 },
    { v: "L", x: 0.36327, y: 0.11803 },
    { v: "L", x: 0.58779, y: 0.80902 },
    { v: "L", x: 0, y: 0.38197 },
    { v: "L", x: -0.58779, y: 0.80902 },
    { v: "L", x: -0.36327, y: 0.11803 },
    { v: "L", x: -0.95106, y: -0.30902 },
    { v: "L", x: -0.22452, y: -0.30902 },
    { v: "Z" },
  ],
};

/**
 * §12.2 rows whose stage providers are all shipped, realized as composition
 * programs. `lane` records which document column the preset follows;
 * `laneNote` names every substitution or omitted optional provider.
 */
export const COMPOSITION_PRESETS: readonly CompositionProgramIR[] = [
  defineComposition({
    id: "g-pen-mapping-pen",
    name: "G펜·매핑펜",
    lane: "studio-max",
    laneNote:
      "Google Ink model (ink-stroke-modeler) + Kurbo centerline fit + Vello composite; " +
      "the ink mesh tessellator is not shipped, so the outline comes from the " +
      "perfect-freehand generator on the ink-modeled samples.",
    input: { backend: "ink-stroke-modeler", strength: 0, predictionMs: 0 },
    layers: [
      {
        id: "nib",
        geometry: {
          kind: "vector-outline",
          thinning: 0.72,
          smoothing: 0.35,
          streamline: 0.3,
          capStart: true,
          capEnd: true,
          kurboFitAccuracy: 0.35,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.05, g: 0.05, b: 0.08, a: 1 },
          baseSizePx: 7,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "calligraphy",
    name: "캘리그래피",
    lane: "studio-max",
    laneNote:
      "Google Ink BrushBehavior tilt/twist is not shipped — the ink stroke " +
      "modeler drives the input stage instead; multi-coat is realized as two " +
      "composite layers; CanvasKit stable renderer substituted by Vello CPU.",
    input: { backend: "ink-stroke-modeler", strength: 0, predictionMs: 0 },
    layers: [
      {
        id: "coat",
        geometry: {
          kind: "vector-outline",
          thinning: 0.25,
          smoothing: 0.6,
          streamline: 0.5,
          capStart: true,
          capEnd: true,
          kurboFitAccuracy: 0.5,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.12, g: 0.16, b: 0.38, a: 0.55 },
          baseSizePx: 12,
        },
        composite: { blend: "multiply", opacity: 0.85 },
      },
      {
        id: "core",
        geometry: {
          kind: "vector-outline",
          thinning: 0.55,
          smoothing: 0.45,
          streamline: 0.4,
          capStart: true,
          capEnd: true,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.05, g: 0.06, b: 0.16, a: 1 },
          baseSizePx: 6,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "monoline-technical-pen",
    name: "모노라인·기술펜",
    lane: "studio-max",
    laneNote:
      "Kurbo fit + Vello Classic; thinning 0 keeps the width pressure-free " +
      "by design (technical pen).",
    input: { backend: "ema", strength: 0.2, predictionMs: 0 },
    layers: [
      {
        id: "line",
        geometry: {
          kind: "vector-outline",
          thinning: 0,
          smoothing: 0.5,
          streamline: 0.5,
          capStart: true,
          capEnd: true,
          kurboFitAccuracy: 0.35,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0, g: 0, b: 0, a: 1 },
          baseSizePx: 5,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "pencil-mechanical",
    name: "연필·샤프",
    lane: "stable",
    laneNote:
      "Graphite/CanvasKit raster challenger + paper material are not shipped; " +
      "the stable path runs on the Hokusai challenger raster engine.",
    input: { backend: "ema", strength: 0.3, predictionMs: 0 },
    layers: [
      {
        id: "graphite",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "hokusai",
          sizeDynamics: [pressureCurve(0.35, 1)],
          flowDynamics: [pressureCurve(0.2, 0.85)],
          tip: { kind: "round", hardness: 0.85, spacingPct: 4, angleJitterDeg: 0 },
          colorHsv: [0, 0, 0.25],
          radiusLog2: 1.6,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "colored-pencil-charcoal",
    name: "색연필·목탄",
    lane: "studio-max",
    laneNote:
      "libmypaint/Hokusai dynamics realized on Hokusai; spectral pigment and " +
      "paper material providers are not shipped; the Vello texture composite " +
      "column is realized by the composite stage (multiply coat + grain).",
    input: { backend: "ema", strength: 0.35, predictionMs: 0 },
    layers: [
      {
        id: "base",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "hokusai",
          sizeDynamics: [pressureCurve(0.5, 1)],
          flowDynamics: [pressureCurve(0.15, 0.6)],
          tip: { kind: "round", hardness: 0.3, spacingPct: 5, angleJitterDeg: 0 },
          colorHsv: [0.08, 0.55, 0.45],
          radiusLog2: 2.2,
        },
        composite: { blend: "multiply", opacity: 0.9 },
      },
      {
        id: "grain",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "hokusai",
          sizeDynamics: [pressureCurve(0.3, 0.9)],
          flowDynamics: [pressureCurve(0.2, 0.7)],
          tip: { kind: "round", hardness: 0.7, spacingPct: 3.5, angleJitterDeg: 0 },
          colorHsv: [0.08, 0.6, 0.3],
          radiusLog2: 1.5,
        },
        composite: { blend: "src-over", opacity: 0.85 },
      },
    ],
  }),
  defineComposition({
    id: "watercolor-ink-wash",
    name: "수채·수묵",
    lane: "studio-max",
    laneNote:
      "libmypaint injection lane; the optional ToonWet compute extension is " +
      "not applied; Vello final composite realized by the composite stage.",
    input: { backend: "spring", strength: 0.5, predictionMs: 0 },
    layers: [
      {
        id: "wash",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "libmypaint",
          settings: {
            radius_logarithmic: {
              base_value: 2.5,
              inputs: { pressure: [[0, -0.4], [1, 0.35]] },
            },
            opaque: { base_value: 0.55, inputs: {} },
            opaque_multiply: {
              base_value: 0,
              inputs: { pressure: [[0, 0.1], [1, 1]] },
            },
            hardness: { base_value: 0.25, inputs: {} },
            dabs_per_actual_radius: { base_value: 4, inputs: {} },
            smudge: { base_value: 0.3, inputs: {} },
            smudge_length: { base_value: 0.5, inputs: {} },
            color_h: { base_value: 0.58, inputs: {} },
            color_s: { base_value: 0.65, inputs: {} },
            color_v: { base_value: 0.55, inputs: {} },
          },
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "oil-gouache",
    name: "유화·과슈",
    lane: "studio-max",
    laneNote:
      "libmypaint pickup/deposit (smudge chain); the optional viscosity/height " +
      "field extension is not shipped.",
    input: { backend: "spring", strength: 0.45, predictionMs: 0 },
    layers: [
      {
        id: "paint",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "libmypaint",
          settings: {
            radius_logarithmic: {
              base_value: 2.3,
              inputs: { pressure: [[0, -0.25], [1, 0.25]] },
            },
            opaque: { base_value: 0.95, inputs: {} },
            opaque_multiply: {
              base_value: 0,
              inputs: { pressure: [[0, 0.35], [1, 1]] },
            },
            hardness: { base_value: 0.55, inputs: {} },
            dabs_per_actual_radius: { base_value: 6, inputs: {} },
            smudge: { base_value: 0.55, inputs: {} },
            smudge_length: { base_value: 0.65, inputs: {} },
            color_h: { base_value: 0.07, inputs: {} },
            color_s: { base_value: 0.78, inputs: {} },
            color_v: { base_value: 0.62, inputs: {} },
          },
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "smudge-mixer",
    name: "스머지·믹서",
    lane: "studio-max",
    laneNote:
      "Cross-engine multi-layer: a Hokusai base coat mixed by a " +
      "libmypaint smudge pass; multi-layer texture references are not " +
      "shipped — the composite stage layers the two engine frames instead.",
    input: { backend: "ema", strength: 0.3, predictionMs: 0 },
    layers: [
      {
        id: "base",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "hokusai",
          sizeDynamics: [pressureCurve(0.6, 1)],
          flowDynamics: [pressureCurve(0.3, 0.8)],
          tip: { kind: "round", hardness: 0.25, spacingPct: 6, angleJitterDeg: 0 },
          colorHsv: [0.6, 0.5, 0.6],
          radiusLog2: 2.4,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
      {
        id: "mix",
        geometry: { kind: "raster-dab" },
        engine: {
          engine: "libmypaint",
          settings: {
            radius_logarithmic: { base_value: 2.4, inputs: {} },
            opaque: { base_value: 0.65, inputs: {} },
            opaque_multiply: {
              base_value: 0,
              inputs: { pressure: [[0, 0.2], [1, 1]] },
            },
            hardness: { base_value: 0.4, inputs: {} },
            dabs_per_actual_radius: { base_value: 4, inputs: {} },
            smudge: { base_value: 0.9, inputs: {} },
            smudge_length: { base_value: 0.85, inputs: {} },
            color_h: { base_value: 0.02, inputs: {} },
            color_s: { base_value: 0.7, inputs: {} },
            color_v: { base_value: 0.5, inputs: {} },
          },
        },
        composite: { blend: "src-over", opacity: 0.9 },
      },
    ],
  }),
  defineComposition({
    id: "decoration-pattern",
    name: "장식·패턴",
    lane: "studio-max",
    laneNote:
      "Arc-length pattern stamping (./composition-providers stampPatternAlongPath) " +
      "on the stabilized centerline, rendered by Vello CPU. The motif is a plain " +
      "PathIR, which is exactly what studio-format-gateway's SVG lane " +
      "(parseSvgToScene) yields — see PATTERN_STAR_MOTIF_SVG_PATH_DATA. The " +
      "ThorVG/CanvasKit recording-and-replay stamp caches are not shipped; each " +
      "instance is an affine image of the motif path instead.",
    input: { backend: "ema", strength: 0.3, predictionMs: 0 },
    layers: [
      {
        id: "trail",
        geometry: {
          kind: "pattern-stamp",
          motif: PATTERN_STAR_MOTIF,
          // Sites sit just under the smallest stamp (sizePx × (1 −
          // sizePressure) = 5.4 px vs 6 px spacing) so the trail never breaks
          // into a comb of gaps — a comb makes column ink mass measure the
          // stamp phase instead of the pressure (measured on the §12.2 ramp:
          // r = 0.74 at 7 px spacing / 13 px stamps, r = 0.92 here). Stamps
          // stay individually legible at the low-pressure end and merge into
          // a dense spiked trail at the high end, which is the point of the
          // row.
          spacingPx: 6,
          sizePx: 18,
          sizePressure: 0.7,
          alignToTangent: true,
          phase: 0,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.42, g: 0.1, b: 0.36, a: 1 },
          baseSizePx: 8,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "particle-spray",
    name: "파티클",
    lane: "stable",
    laneNote:
      "Deterministic CPU reference of the particle lane " +
      "(./composition-providers simulateParticleSplats): fixed arc-length " +
      "emission, fixed-step semi-implicit integration with gravity + linear " +
      "drag, seeded mulberry32 jitter. The WGSL compute lane is NOT shipped " +
      "for particles (studio-engine-registry wgsl-variants covers filter ops " +
      "only) — this reference is what a GPU port must reproduce bit-for-bit.",
    input: { backend: "spring", strength: 0.4, predictionMs: 0 },
    layers: [
      {
        id: "spray",
        geometry: {
          kind: "particle-splat",
          // Emission density is a QUALITY parameter here, not a performance
          // knob: a spray is stochastic, so column ink mass only tracks
          // pressure once each column averages enough splats. Measured on the
          // §12.2 ramp (sweep over spacing × count × radius × speed):
          // 2 px / 3 per site → r = 0.60, 1 px / 8 → r = 0.92,
          // 0.5 px / 8 → r = 0.96. The last one is what ships.
          emissionSpacingPx: 0.5,
          particlesPerSite: 8,
          lifetimeMs: 110,
          stepMs: 8,
          gravityPxPerMs2: 0.0012,
          drag: 0.02,
          speedPxPerMs: 0.3,
          speedPressure: 0.4,
          radiusPx: 1.6,
          radiusPressure: 0.85,
          seedSalt: 0,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.08, g: 0.28, b: 0.5, a: 1 },
          baseSizePx: 4,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "ribbon-hair-rope",
    name: "리본·헤어·로프",
    lane: "studio-max",
    laneNote:
      "XPBD guide-curve solver (./composition-providers solveRibbonStrands): the " +
      "stroke pins the kinematic head, the trailing chain is projected with " +
      "compliant distance constraints and each node paints one lagging ribbon. " +
      "Pure math, no dependency; the GPU strand tessellator is not shipped, so " +
      "the ribbons are polygon offsets rendered by Vello CPU.",
    input: { backend: "ema", strength: 0.25, predictionMs: 0 },
    layers: [
      {
        id: "strands",
        geometry: {
          kind: "ribbon-xpbd",
          strands: 5,
          restLengthPx: 4,
          iterations: 8,
          // Rigid rope: the strands keep their length, only their pose lags.
          compliance: 0,
          // Gravity dominates the head's drag so the chain HANGS from the pen
          // instead of trailing behind it. A trailing chain shifts every
          // strand backwards in x, which detaches ink mass from the pressure
          // that produced it (measured on the §12.2 ramp: r = 0.76 at
          // g = 0.0016, r = 0.998 at g = 0.02).
          gravityPxPerMs2: 0.02,
          damping: 0.08,
          widthPx: 5,
          widthPressure: 0.8,
          taper: 0.55,
          substepMs: 6,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.1, g: 0.34, b: 0.22, a: 1 },
          baseSizePx: 6,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
  defineComposition({
    id: "text-brush",
    name: "텍스트 브러시",
    lane: "studio-max",
    laneNote:
      "Parley glyph-run shaper (studio-engine-vello shapeTextToGlyphPaths, " +
      "injected as engines.text and cacheable through shapeTextCached) laid on " +
      "the brush path by arc length (./composition-providers layTextOnPath): " +
      "font-metric advances become arc offsets, glyphs rotate onto the tangent " +
      "and scale with pressure. CanvasKit Paragraph is not used; glyph outlines " +
      "are filled by Vello CPU.",
    input: { backend: "ema", strength: 0.3, predictionMs: 0 },
    layers: [
      {
        id: "run",
        geometry: {
          kind: "text-on-path",
          text: "TOON",
          fontSizePx: 15,
          letterSpacingPx: 1.5,
          repeat: true,
          alignToTangent: true,
          sizePressure: 0.7,
          baselineOffsetPx: 5,
        },
        engine: {
          engine: "vector-fill",
          color: { r: 0.12, g: 0.12, b: 0.14, a: 1 },
          baseSizePx: 6,
        },
        composite: { blend: "src-over", opacity: 1 },
      },
    ],
  }),
];

/** Executable §12.2 surface lane; only its host-specific picker is injected. */
export const SURFACE_COMPOSITION_CAPABILITY = Object.freeze({
  name: "3D 표면 브러시",
  entryPoint: "executeSurfaceBrushStroke",
  referenceBackend: "deterministic-cpu-rgba8",
  projectionBackend: "injected-surface-hit-provider",
});

/**
 * Legacy 2D CompositionProgramIR preset coverage ledger. The 3D row remains
 * here only because it is not a 2D `COMPOSITION_PRESETS` entry and its concrete
 * Three.js raycaster cannot live in packages/*. The feature itself is shipped
 * through `executeSurfaceBrushStroke`; this entry quarantines the
 * unavailable app-owned backend, not the complete surface-brush lane.
 *
 * @deprecated Use {@link SURFACE_COMPOSITION_CAPABILITY} for feature status.
 */
export const UNAVAILABLE_COMPOSITION_ROWS: readonly UnavailableCompositionRow[] = [
  {
    name: "3D 표면 브러시",
    missing:
      "Only the concrete Three.js hit/UV adapter is unavailable inside packages/. " +
      "executeSurfaceBrushStroke now provides deterministic UV operations and real " +
      "RGBA8 output through SurfaceProjectionProvider; the app-owned adapter remains at " +
      "apps/web/src/domains/creator/studio-vrm-texture-uv.ts (computeStudioVrmBarycentric, " +
      "resolveStudioVrmTriangleUv, resolveStudioVrmTextureHit) and " +
      "studio-vrm-texture-paint-ops.ts (applyStudioVrmTexturePaintOp, the 2D dab " +
      "engine reused on the UV atlas). packages/* must not import src/*; hosts adapt " +
      "that picker to the stable package-facing provider contract.",
  },
];
