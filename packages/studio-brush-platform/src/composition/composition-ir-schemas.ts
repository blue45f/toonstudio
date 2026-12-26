import {
  colorIRSchema,
  dynamicMappingIRSchema,
  pathIRSchema,
  tipGraphIRSchema,
} from "@toonstudio/studio-project-model";
import { z } from "zod";

import type { CompositionTextEngine } from "../composition-providers";
import type { InkStrokeModeler } from "../ink-modeler";
import type { LibMypaintRaw } from "../libmypaint/index";
import type { HokusaiModuleLike } from "../raster-compile";
import type {
  ModeledSampleIR,
  PathIR,
  SceneIR,
  StrokeIR,
} from "@toonstudio/studio-project-model";

// ---------------------------------------------------------------------------
// CompositionProgramIR (zod)
// ---------------------------------------------------------------------------

/** Input stage: which stabilizer lane conditions the raw samples. */
export const compositionInputStageIRSchema = z.object({
  backend: z.enum(["ema", "spring", "ink-stroke-modeler"]).default("ema"),
  /** First-party lanes only; the ink lane runs its pinned upstream params. */
  strength: z.number().min(0).max(1).default(0.35),
  predictionMs: z.number().min(0).max(50).default(0),
});
export type CompositionInputStageIR = z.infer<typeof compositionInputStageIRSchema>;

export const vectorOutlineGeometryIRSchema = z.object({
  kind: z.literal("vector-outline"),
  thinning: z.number().min(-1).max(1).default(0.5),
  smoothing: z.number().min(0).max(1).default(0.5),
  streamline: z.number().min(0).max(1).default(0.5),
  capStart: z.boolean().default(true),
  capEnd: z.boolean().default(true),
  /**
   * Kurbo CENTERLINE fit (§12.2 "Kurbo centerline"): the stabilized sample
   * polyline collapses into sparse G1 cubics (fit_polyline_json via the
   * injected Vello engine) and is re-flattened before the outline generator
   * runs, so the outline follows the simplified centerline. Requires
   * `engines.vello.fitPolyline`.
   *
   * The outline POLYGON is deliberately never fed to the fitter: kurbo's
   * optimizing simplifier does not terminate in practical time on the
   * near-degenerate slivers a low-pressure stroke start produces (measured
   * 2026-08-08: a 168-point ramp outline ran > 30 s with no result, while
   * the same stroke's 96–199 point centerline fits in 0.1–112 ms).
   */
  kurboFitAccuracy: z.number().positive().max(4).optional(),
});
export type VectorOutlineGeometryIR = z.infer<typeof vectorOutlineGeometryIRSchema>;

export const rasterDabGeometryIRSchema = z.object({
  kind: z.literal("raster-dab"),
});
export type RasterDabGeometryIR = z.infer<typeof rasterDabGeometryIRSchema>;

/**
 * §12.2 "장식·패턴": arc-length pattern stamping. `motif` is a plain PathIR,
 * which is exactly what studio-format-gateway's `parseSvgToScene` yields for
 * an authored SVG decoration, so the SVG lane feeds this field unchanged.
 */
export const patternStampGeometryIRSchema = z.object({
  kind: z.literal("pattern-stamp"),
  motif: pathIRSchema,
  /** Arc-length distance between stamp sites, in px. */
  spacingPx: z.number().positive().max(256).default(12),
  /** Motif bounding-box extent at pressure 1, in px. */
  sizePx: z.number().positive().max(256).default(14),
  sizePressure: z.number().min(0).max(1).default(0.6),
  alignToTangent: z.boolean().default(true),
  /** Site phase as a fraction of `spacingPx`. */
  phase: z.number().min(0).max(1).default(0),
});
export type PatternStampGeometryIR = z.infer<typeof patternStampGeometryIRSchema>;

/** §12.2 "파티클": deterministic CPU reference of the particle lane. */
export const particleSplatGeometryIRSchema = z.object({
  kind: z.literal("particle-splat"),
  emissionSpacingPx: z.number().positive().max(64).default(3),
  particlesPerSite: z.number().int().min(1).max(8).default(2),
  lifetimeMs: z.number().positive().max(2000).default(120),
  stepMs: z.number().positive().max(50).default(8),
  gravityPxPerMs2: z.number().min(-0.05).max(0.05).default(0.0012),
  drag: z.number().min(0).max(0.5).default(0.02),
  speedPxPerMs: z.number().min(0).max(4).default(0.12),
  /** Pressure share of the emission speed — widens the spray cone. */
  speedPressure: z.number().min(0).max(1).default(0),
  radiusPx: z.number().positive().max(16).default(1.8),
  radiusPressure: z.number().min(0).max(1).default(0.85),
  /** Mixed into the execution seed so two particle layers differ. */
  seedSalt: z.number().int().min(0).max(0xffff).default(0),
});
export type ParticleSplatGeometryIR = z.infer<typeof particleSplatGeometryIRSchema>;

/** §12.2 "리본·헤어·로프": XPBD guide-curve solver over the stroke. */
export const ribbonXpbdGeometryIRSchema = z.object({
  kind: z.literal("ribbon-xpbd"),
  /** Chain nodes; node 0 is kinematic, each node paints one lagging strand. */
  strands: z.number().int().min(2).max(24).default(5),
  restLengthPx: z.number().positive().max(64).default(3),
  iterations: z.number().int().min(1).max(32).default(8),
  /** XPBD compliance (inverse stiffness); 0 is a rigid rope. */
  compliance: z.number().min(0).max(10).default(0),
  gravityPxPerMs2: z.number().min(-0.05).max(0.05).default(0.0015),
  damping: z.number().min(0).max(1).default(0.06),
  widthPx: z.number().positive().max(64).default(4),
  widthPressure: z.number().min(0).max(1).default(0.8),
  /** Width falloff from the guide strand to the last trailing strand. */
  taper: z.number().min(0).max(1).default(0.5),
  substepMs: z.number().positive().max(64).default(6),
});
export type RibbonXpbdGeometryIR = z.infer<typeof ribbonXpbdGeometryIRSchema>;

/** §12.2 "텍스트 브러시": a shaped glyph run laid on the brush path. */
export const textOnPathGeometryIRSchema = z.object({
  kind: z.literal("text-on-path"),
  text: z.string().min(1).max(128),
  fontSizePx: z.number().positive().max(256).default(18),
  letterSpacingPx: z.number().min(-32).max(64).default(1),
  repeat: z.boolean().default(true),
  alignToTangent: z.boolean().default(true),
  sizePressure: z.number().min(0).max(1).default(0.7),
  baselineOffsetPx: z.number().min(-64).max(64).default(0),
});
export type TextOnPathGeometryIR = z.infer<typeof textOnPathGeometryIRSchema>;

export const compositionGeometryStageIRSchema = z.discriminatedUnion("kind", [
  vectorOutlineGeometryIRSchema,
  rasterDabGeometryIRSchema,
  patternStampGeometryIRSchema,
  particleSplatGeometryIRSchema,
  ribbonXpbdGeometryIRSchema,
  textOnPathGeometryIRSchema,
]);
export type CompositionGeometryStageIR = z.infer<
  typeof compositionGeometryStageIRSchema
>;

/**
 * Geometry kinds that emit a PathIR for the `vector-fill` engine. Everything
 * else is a raster-dab passthrough for the natural-media engines.
 */
const VECTOR_GEOMETRY_KINDS = new Set<CompositionGeometryStageIR["kind"]>([
  "vector-outline",
  "pattern-stamp",
  "particle-splat",
  "ribbon-xpbd",
  "text-on-path",
]);

export const vectorFillEngineIRSchema = z.object({
  engine: z.literal("vector-fill"),
  color: colorIRSchema.default({ r: 0, g: 0, b: 0, a: 1 }),
  baseSizePx: z.number().positive().max(64).default(8),
});
export type VectorFillEngineIR = z.infer<typeof vectorFillEngineIRSchema>;

const libmypaintCurvePointSchema = z.tuple([z.number(), z.number()]);
export const libmypaintSettingIRSchema = z.object({
  base_value: z.number(),
  inputs: z
    .record(z.string(), z.array(libmypaintCurvePointSchema).min(2))
    .default({}),
});
export const libmypaintEngineIRSchema = z.object({
  engine: z.literal("libmypaint"),
  /** `.myb` v3 settings injected through the pinned 1.6.1 injection API. */
  settings: z.record(z.string(), libmypaintSettingIRSchema),
});
export type LibmypaintEngineIR = z.infer<typeof libmypaintEngineIRSchema>;

export const hokusaiEngineIRSchema = z.object({
  engine: z.literal("hokusai"),
  sizeDynamics: z.array(dynamicMappingIRSchema).default([]),
  flowDynamics: z.array(dynamicMappingIRSchema).default([]),
  tip: tipGraphIRSchema.default({
    kind: "round",
    hardness: 1,
    spacingPct: 10,
    angleJitterDeg: 0,
  }),
  /** Stroke color, HSV in [0, 1] (StrokeIR color lives outside `.myb`). */
  colorHsv: z
    .tuple([
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
    ])
    .default([0, 0, 0]),
  /** Base-2 log radius override (per-stroke baseSizePx concern). */
  radiusLog2: z.number().min(-2).max(6).optional(),
});
export type HokusaiEngineIR = z.infer<typeof hokusaiEngineIRSchema>;

export const compositionEngineStageIRSchema = z.discriminatedUnion("engine", [
  vectorFillEngineIRSchema,
  libmypaintEngineIRSchema,
  hokusaiEngineIRSchema,
]);
export type CompositionEngineStageIR = z.infer<
  typeof compositionEngineStageIRSchema
>;

export const compositionCompositeIRSchema = z.object({
  blend: z.enum(["src-over", "multiply"]).default("src-over"),
  opacity: z.number().min(0).max(1).default(1),
});
export type CompositionCompositeIR = z.infer<typeof compositionCompositeIRSchema>;

export const compositionLayerIRSchema = z
  .object({
    id: z.string().min(1),
    geometry: compositionGeometryStageIRSchema,
    engine: compositionEngineStageIRSchema,
    composite: compositionCompositeIRSchema.default({
      blend: "src-over",
      opacity: 1,
    }),
  })
  .superRefine((layer, context) => {
    const vectorGeometry = VECTOR_GEOMETRY_KINDS.has(layer.geometry.kind);
    const vectorEngine = layer.engine.engine === "vector-fill";
    if (vectorGeometry !== vectorEngine) {
      context.addIssue({
        code: "custom",
        message:
          `layer ${layer.id}: geometry ${layer.geometry.kind} cannot feed engine ` +
          `${layer.engine.engine} ([${[...VECTOR_GEOMETRY_KINDS].join("|")}] ↔ ` +
          `vector-fill, raster-dab ↔ libmypaint|hokusai)`,
        path: ["engine"],
      });
    }
  });
export type CompositionLayerIR = z.infer<typeof compositionLayerIRSchema>;

export const compositionProgramIRSchema = z.object({
  id: z.string().min(1),
  /** §12.2 row name verbatim for presets (e.g. "G펜·매핑펜"). */
  name: z.string().min(1),
  /** Which §12.2 column this program realizes. */
  lane: z.enum(["studio-max", "stable"]),
  /** Explicit substitution/omission record — zero silent loss. */
  laneNote: z.string().default(""),
  input: compositionInputStageIRSchema.default({
    backend: "ema",
    strength: 0.35,
    predictionMs: 0,
  }),
  layers: z.array(compositionLayerIRSchema).min(1).max(4),
});
export type CompositionProgramIR = z.infer<typeof compositionProgramIRSchema>;

// ---------------------------------------------------------------------------
// Engine injection boundary
// ---------------------------------------------------------------------------

/** Structural Vello boundary (studio-engine-vello render.ts, injected). */
export interface VelloCompositionEngine {
  /** Straight-alpha RGBA8 of scene.width × scene.height. */
  renderScene(scene: SceneIR): Uint8Array;
  /** Kurbo polyline simplification (fitPolylineToPath). */
  fitPolyline?(
    points: ReadonlyArray<readonly [number, number]>,
    options: { closed?: boolean; accuracy?: number },
  ): PathIR;
}

export interface CompositionEngines {
  /** Pinned libmypaint bridge (`await loadLibMypaint()`). */
  libmypaint?: LibMypaintRaw;
  /** Initialized studio-hokusai-wasm module. */
  hokusai?: HokusaiModuleLike;
  /** Vello CPU boundary for vector-fill layers and Kurbo fitting. */
  vello?: VelloCompositionEngine;
  /** Google ink lane (`await loadInkStrokeModeler()`), opt-in per ADR-0009. */
  inkModeler?: InkStrokeModeler;
  /**
   * Glyph shaper for `text-on-path` layers — the parley lane
   * (`shapeTextToGlyphPaths`, optionally fronted by `shapeTextCached`) with
   * the font bytes bound by the host.
   */
  text?: CompositionTextEngine;
  /**
   * §12.2 "3D 표면 브러시" hit/UV provider. It is consumed by
   * `executeSurfaceBrushStroke`; the 2D composition executor deliberately
   * remains byte-compatible and does not infer a surface transaction from a
   * 2D-only CompositionProgramIR.
   */
  surface?: SurfaceProjectionProvider;
}

/**
 * Stable world-space point carried by a surface hit. The core only compares
 * distances; it does not depend on Three.js or another scene runtime.
 */
export interface SurfaceWorldPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Context supplied to every projection call in original StrokeIR order. */
export interface SurfaceProjectionContext {
  readonly sampleIndex: number;
  readonly strokeId: string;
  readonly brushProgramId: string;
  readonly signal?: AbortSignal;
}

/** A successful screen/sample → mesh → UV projection. */
export interface SurfaceProjectionHit {
  /** Texture-space UV. Values outside [0, 1] are rejected, never clamped. */
  readonly u: number;
  readonly v: number;
  /** Texels covered by one scene-space pixel at this hit; must be positive. */
  readonly texelDensity: number;
  /** Stable picking identifiers used in evidence and diagnostics. */
  readonly triangleId?: string | number;
  readonly islandId?: string | number;
  /** Optional world point enables density-aware seam detection. */
  readonly world?: SurfaceWorldPoint;
  /** World-unit → texel scale from the hit triangle, when available. */
  readonly texelsPerWorldUnit?: number;
  /** Provider-known chart boundary before this hit. */
  readonly seamBefore?: boolean;
}

export interface SurfaceTextureSize {
  readonly width: number;
  readonly height: number;
}

/** One deterministic texture-space dab, in application order. */
export interface SurfaceTextureDabOperation {
  readonly kind: "dab";
  readonly sequence: number;
  /** Source StrokeIR sample at the right side of this interpolation interval. */
  readonly sampleIndex: number;
  /** 0..1 position from the preceding projected sample to sampleIndex. */
  readonly interpolation: number;
  /** UV-continuous run. Misses and seams start a new run. */
  readonly run: number;
  /** The selected provider is the only projection authority for this operation. */
  readonly projection: "primary";
  readonly u: number;
  readonly v: number;
  readonly x: number;
  readonly y: number;
  /** The calibrated/modelled pressure is retained without quantization. */
  readonly pressure: number;
  readonly radiusTexels: number;
  readonly opacity: number;
  readonly hardness: number;
  readonly color: StrokeIR["color"];
  readonly triangleId?: string | number;
  readonly islandId?: string | number;
}

/** Transaction optionally committed by the injected texture owner. */
export interface SurfaceTextureTransaction {
  readonly version: 1;
  readonly strokeId: string;
  readonly brushProgramId: string;
  readonly width: number;
  readonly height: number;
  readonly operations: readonly SurfaceTextureDabOperation[];
}

export interface SurfaceTextureCommitReceipt {
  /** Must exactly match the transaction operation count. */
  readonly appliedOperations: number;
  /** Provider-side changed texels, when the backend can report it. */
  readonly changedTexels?: number;
  readonly revision?: string | number;
}

/**
 * §12.2 "3D 표면 브러시" injection boundary — evidence-backed interface.
 *
 * The provider projects a screen-space stroke sample onto a mesh and answers
 * with UV/chart identity. This package deterministically lowers those hits to
 * pressure-bearing texture operations and a CPU RGBA8 reference image. A host
 * may additionally commit the exact operation transaction to its GPU/Canvas
 * texture owner through `commitTextureOperations`.
 *
 * App implementation surveyed 2026-08-08:
 * - `src/domains/creator/studio-vrm-texture-uv.ts` —
 *   `computeStudioVrmBarycentric`, `resolveStudioVrmTriangleUv`,
 *   `resolveStudioVrmTextureHit`, `resolveStudioVrmTexelPoint`;
 * - `src/domains/creator/studio-vrm-texture-paint-ops.ts` —
 *   `applyStudioVrmTexturePaintOp` (2D brush engine reused on the atlas);
 * - `src/domains/creator/studio-vrm-texture-stroke.ts` — stroke walking.
 *
 * The dependency direction remains package-safe: the app adapts its hit data
 * to this structural contract. The deterministic reference rasterizer below
 * is real output, not a neutral placeholder; unavailable GPU upload/raycast
 * backends are isolated behind this provider instead of quarantining the
 * complete feature.
 */
export interface SurfaceProjectionProvider {
  /** Stable diagnostics identifier. */
  readonly id?: string;
  /**
   * Project one screen-space sample onto the bound mesh.
   * Returns `null` for a ray miss. The executor applies the explicit miss
   * policy; provider exceptions are failures, not misses.
   */
  projectSample(
    sample: ModeledSampleIR,
    context: SurfaceProjectionContext,
  ): SurfaceProjectionHit | null;
  /** Atlas size the projected texels address. */
  textureSize(): SurfaceTextureSize;
  /** Optional product texture commit. A mismatched receipt fails loudly. */
  commitTextureOperations?(
    transaction: SurfaceTextureTransaction,
  ): SurfaceTextureCommitReceipt;
  /** Called once when execution aborts or rolls back after provider entry. */
  cancelStroke?(context: {
    readonly strokeId: string;
    readonly reason: "aborted" | "projection-failed" | "commit-failed";
  }): void;
}

export type SurfaceBrushMissPolicy = "break" | "reject";

export interface ExecuteSurfaceBrushOptions {
  readonly signal?: AbortSignal;
  /** Default `break`: keep valid hits, split the UV run, and warn. */
  readonly missPolicy?: SurfaceBrushMissPolicy;
  /** Absolute UV-atlas jump gate. Default max(64, minDimension * 0.25). */
  readonly seamBreakTexels?: number;
  /** Actual/expected texel motion gate when density is known. Default 4. */
  readonly seamStretchRatio?: number;
  /** Deterministic operation budget. Default 200,000. */
  readonly maxOperations?: number;
  /** Optional existing straight-alpha RGBA8 texture; copied before painting. */
  readonly initialPixels?: Uint8Array;
  /** Default true: invoke commitTextureOperations when the provider owns it. */
  readonly commit?: boolean;
}

export interface SurfaceBrushExecutionReceipt {
  readonly providerId: string;
  readonly inputSamples: number;
  readonly projectedSamples: number;
  readonly missedSamples: number;
  readonly runs: number;
  readonly seamBreaks: number;
  readonly operations: number;
  readonly changedTexels: number;
  readonly committed: boolean;
  readonly commitReceipt?: SurfaceTextureCommitReceipt;
}

export interface SurfaceBrushExecutionResult {
  readonly width: number;
  readonly height: number;
  /** Straight-alpha RGBA8 reference texture after applying all operations. */
  readonly pixels: Uint8Array;
  readonly operations: readonly SurfaceTextureDabOperation[];
  readonly warnings: readonly string[];
  readonly receipt: SurfaceBrushExecutionReceipt;
}

export interface ExecuteCompositionOptions {
  /** Canvas width in px (default 192 — the shared preview spec). */
  width?: number;
  /** Canvas height in px (default 96). */
  height?: number;
  /** Seed for the seeded raster engines (default 7). */
  seed?: number;
  /** Background color, sRGB in [0, 1] (default white, preview spec). */
  background?: { r: number; g: number; b: number };
}

export interface CompositionLayerReport {
  id: string;
  geometry: CompositionGeometryStageIR["kind"];
  engine: CompositionEngineStageIR["engine"];
  /** Pixels with alpha > 0 in the layer's pre-composite frame. */
  inkedPixels: number;
  /** Verb count of the Kurbo-fitted centerline; absent when the fit is off. */
  centerlineVerbs?: number;
  /** Samples the outline generator consumed (post-fit resampling). */
  geometrySamples?: number;
  /**
   * Instances the row-9..12 providers emitted (stamps / particles / strands /
   * glyphs). Absent for vector-outline and raster-dab layers.
   */
  instances?: number;
}

export interface ExecuteCompositionResult {
  /** RGBA8 over `background`, row-major, alpha 255 (preview pixel space). */
  pixels: Uint8Array;
  width: number;
  height: number;
  input: {
    backend: CompositionInputStageIR["backend"];
    inSamples: number;
    outSamples: number;
  };
  layers: CompositionLayerReport[];
  /** Stage-prefixed reports in execution order — never dropped. */
  warnings: string[];
}

export class CompositionExecutionError extends Error {
  constructor(
    readonly stage: string,
    message: string,
  ) {
    super(`${stage}: ${message}`);
    this.name = "CompositionExecutionError";
  }
}

/** Explicit cancellation result; a partial UV transaction is never returned. */
export class SurfaceBrushCancelledError extends Error {
  constructor(
    readonly strokeId: string,
    readonly processedSamples: number,
    readonly abortReason: unknown,
  ) {
    super(
      `surface[${strokeId}]: cancelled after ${processedSamples} projected sample(s)`,
    );
    this.name = "SurfaceBrushCancelledError";
  }
}

export interface UnavailableCompositionRow {
  /** §12.2 row name verbatim. */
  name: string;
  /** The provider(s) neither §12.2 column can run on shipped parts. */
  missing: string;
}
