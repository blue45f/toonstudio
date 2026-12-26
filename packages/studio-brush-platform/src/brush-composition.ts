import { BRUSH_PREVIEW_DEFAULTS } from "./brush-preview";
import {
  compositionProgramIRSchema,
} from "./composition/composition-ir-schemas";
import {
  compositeLayerFrames,
  countInkedPixels,
  runInputStage,
  runLayer,
} from "./composition/composition-layer-stages";
import { standardZigzagStrokeSamples } from "./raster-compile";

import type {
  CompositionCompositeIR,
  CompositionEngines,
  CompositionLayerReport,
  CompositionProgramIR,
  ExecuteCompositionOptions,
  ExecuteCompositionResult,
} from "./composition/composition-ir-schemas";
import type { FrameContext } from "./composition/composition-layer-stages";
import type { ModeledSampleIR } from "@toonstudio/studio-project-model";

/**
 * Composition brush program executor — V12 §12.2 "대표 공격적 조합".
 *
 * §12.1 promotes the BrushProgram (not a single provider) to the product
 * unit: one brush chains several next-generation engines. This module gives
 * that chain a declarative IR and a deterministic executor over the shipped
 * providers (schemas, layer stages, surface executor, and presets live under
 * `./composition/`).
 *
 * Contract: import this file by direct path (like ./stabilizer-provider it
 * is intentionally NOT re-exported from the package barrel; barrel
 * integration is a coordinator decision).
 */

export {
  CompositionExecutionError,
  SurfaceBrushCancelledError,
  compositionCompositeIRSchema,
  compositionEngineStageIRSchema,
  compositionGeometryStageIRSchema,
  compositionInputStageIRSchema,
  compositionLayerIRSchema,
  compositionProgramIRSchema,
  hokusaiEngineIRSchema,
  libmypaintEngineIRSchema,
  libmypaintSettingIRSchema,
  particleSplatGeometryIRSchema,
  patternStampGeometryIRSchema,
  rasterDabGeometryIRSchema,
  ribbonXpbdGeometryIRSchema,
  textOnPathGeometryIRSchema,
  vectorFillEngineIRSchema,
  vectorOutlineGeometryIRSchema,
} from "./composition/composition-ir-schemas";
export type {
  CompositionCompositeIR,
  CompositionEngineStageIR,
  CompositionEngines,
  CompositionGeometryStageIR,
  CompositionInputStageIR,
  CompositionLayerIR,
  CompositionLayerReport,
  CompositionProgramIR,
  ExecuteCompositionOptions,
  ExecuteCompositionResult,
  ExecuteSurfaceBrushOptions,
  HokusaiEngineIR,
  LibmypaintEngineIR,
  ParticleSplatGeometryIR,
  PatternStampGeometryIR,
  RasterDabGeometryIR,
  RibbonXpbdGeometryIR,
  SurfaceBrushExecutionReceipt,
  SurfaceBrushExecutionResult,
  SurfaceBrushMissPolicy,
  SurfaceProjectionContext,
  SurfaceProjectionHit,
  SurfaceProjectionProvider,
  SurfaceTextureCommitReceipt,
  SurfaceTextureDabOperation,
  SurfaceTextureSize,
  SurfaceTextureTransaction,
  SurfaceWorldPoint,
  TextOnPathGeometryIR,
  UnavailableCompositionRow,
  VectorFillEngineIR,
  VectorOutlineGeometryIR,
  VelloCompositionEngine,
} from "./composition/composition-ir-schemas";
export { carryDynamicsOntoCenterline } from "./composition/composition-layer-stages";
export {
  COMPOSITION_PRESETS,
  PATTERN_STAR_MOTIF,
  PATTERN_STAR_MOTIF_SVG_PATH_DATA,
  SURFACE_COMPOSITION_CAPABILITY,
  UNAVAILABLE_COMPOSITION_ROWS,
  V12_SECTION_12_2_ROW_NAMES,
} from "./composition/composition-presets";
export { executeSurfaceBrushStroke } from "./composition/composition-surface-executor";

/**
 * The standard preview stroke (raster-compile's pressure-ramp zigzag) lifted
 * into ModeledSampleIR so one input feeds stabilizer, vector and raster
 * stages alike. Velocity is derived from the path (px/ms); tilt is neutral
 * (altitude 90°), matching the zigzag's tiltX/tiltY = 0.
 */
export function standardCompositionStrokeSamples(
  width: number = BRUSH_PREVIEW_DEFAULTS.width,
  height: number = BRUSH_PREVIEW_DEFAULTS.height,
  sampleCount: number = BRUSH_PREVIEW_DEFAULTS.sampleCount,
): ModeledSampleIR[] {
  const zigzag = standardZigzagStrokeSamples(width, height, sampleCount);
  return zigzag.map((sample, index) => {
    const previous = index > 0 ? zigzag[index - 1] : undefined;
    const dtMs = previous ? Math.max(1e-6, sample.tMs - previous.tMs) : 1;
    const velocity = previous
      ? Math.hypot(sample.x - previous.x, sample.y - previous.y) / dtMs
      : 0;
    return {
      x: sample.x,
      y: sample.y,
      tMs: sample.tMs,
      pressure: sample.pressure,
      velocity,
      altitudeDeg: 90,
      azimuthDeg: 0,
    };
  });
}

/**
 * Execute one composition brush program: stabilize once, run every layer's
 * geometry → engine chain on the shared stabilized samples, then composite
 * the layer frames in declared order. Deterministic; loud on broken stages.
 */
export function executeCompositionProgram(
  program: CompositionProgramIR,
  strokeInput: readonly ModeledSampleIR[],
  engines: CompositionEngines,
  options: ExecuteCompositionOptions = {},
): ExecuteCompositionResult {
  const normalized = compositionProgramIRSchema.parse(program);
  const context: FrameContext = {
    width: Math.max(16, Math.floor(options.width ?? BRUSH_PREVIEW_DEFAULTS.width)),
    height: Math.max(
      16,
      Math.floor(options.height ?? BRUSH_PREVIEW_DEFAULTS.height),
    ),
    seed: options.seed ?? BRUSH_PREVIEW_DEFAULTS.seed,
  };
  const background = options.background ?? { r: 1, g: 1, b: 1 };

  const stabilized = runInputStage(normalized.input, strokeInput, engines);

  const layerFrames: Array<{
    frame: Uint8Array;
    composite: CompositionCompositeIR;
  }> = [];
  const layerReports: CompositionLayerReport[] = [];
  const warnings: string[] = [];
  for (const layer of normalized.layers) {
    const rendered = runLayer(layer, stabilized, engines, context);
    layerFrames.push({ frame: rendered.frame, composite: layer.composite });
    layerReports.push({
      id: layer.id,
      geometry: layer.geometry.kind,
      engine: layer.engine.engine,
      inkedPixels: rendered.inkedPixels ?? countInkedPixels(rendered.frame),
      ...(rendered.centerlineVerbs !== undefined
        ? { centerlineVerbs: rendered.centerlineVerbs }
        : {}),
      ...(rendered.geometrySamples !== undefined
        ? { geometrySamples: rendered.geometrySamples }
        : {}),
      ...(rendered.instances !== undefined ? { instances: rendered.instances } : {}),
    });
    warnings.push(...rendered.warnings);
  }

  return {
    pixels: compositeLayerFrames(
      layerFrames,
      context.width,
      context.height,
      background,
    ),
    width: context.width,
    height: context.height,
    input: {
      backend: normalized.input.backend,
      inSamples: strokeInput.length,
      outSamples: stabilized.length,
    },
    layers: layerReports,
    warnings,
  };
}

/** Human-readable chain summary for goldens/reports. */
export function describeCompositionChain(program: CompositionProgramIR): string {
  const layers = program.layers
    .map((layer) => {
      const geometry =
        layer.geometry.kind === "vector-outline" &&
        layer.geometry.kurboFitAccuracy !== undefined
          ? "kurbo-centerline+vector-outline"
          : layer.geometry.kind;
      return `${layer.id}: ${geometry} → ${layer.engine.engine} → ${layer.composite.blend}@${layer.composite.opacity}`;
    })
    .join(" | ");
  return `${program.input.backend} → [${layers}]`;
}
