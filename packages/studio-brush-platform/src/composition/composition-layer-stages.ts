import { brushProgramIRSchema } from "@toonstudio/studio-project-model";

import { flattenCenterline } from "../compile";
import {
  layTextOnPath,
  simulateParticleSplats,
  solveRibbonStrands,
  stampPatternAlongPath,
} from "../composition-providers";
import { strokeOutlinePath } from "../geometry";
import { renderLibMypaintStroke } from "../libmypaint";
import {
  compileRasterBrush,
  renderCompiledBrushStroke,
} from "../raster-compile";
import { selectStabilizerBackend } from "../stabilizer-provider";

import { CompositionExecutionError } from "./composition-ir-schemas";

import type { RasterStrokeSample } from "../raster-compile";
import type { StabilizerBackend } from "../stabilizer-provider";
import type {
  CompositionCompositeIR,
  CompositionEngines,
  CompositionGeometryStageIR,
  CompositionInputStageIR,
  CompositionLayerIR,
  HokusaiEngineIR,
  LibmypaintEngineIR,
  VectorFillEngineIR,
  VectorOutlineGeometryIR,
} from "./composition-ir-schemas";
import type {
  ModeledSampleIR,
  PathIR,
  SceneIR,
  StrokeIR,
} from "@toonstudio/studio-project-model";

export interface FrameContext {
  width: number;
  height: number;
  seed: number;
}

export interface LayerFrame {
  /** Straight-alpha RGBA8, width*height*4 (pre-composite). */
  frame: Uint8Array;
  warnings: string[];
  inkedPixels?: number;
  centerlineVerbs?: number;
  geometrySamples?: number;
  instances?: number;
}

function assertFiniteSamples(
  stage: string,
  samples: readonly ModeledSampleIR[],
): void {
  if (samples.length === 0) {
    throw new CompositionExecutionError(stage, "produced zero samples");
  }
  for (const [index, sample] of samples.entries()) {
    if (
      !Number.isFinite(sample.x) ||
      !Number.isFinite(sample.y) ||
      !Number.isFinite(sample.tMs) ||
      !Number.isFinite(sample.pressure) ||
      sample.pressure < 0 ||
      sample.pressure > 1
    ) {
      throw new CompositionExecutionError(
        stage,
        `sample[${index}] violates the ModeledSampleIR contract (finite x/y/tMs, pressure in [0, 1])`,
      );
    }
  }
}

export function runInputStage(
  input: CompositionInputStageIR,
  strokeInput: readonly ModeledSampleIR[],
  engines: CompositionEngines,
): ModeledSampleIR[] {
  const stage = `input[${input.backend}]`;
  if (strokeInput.length === 0) {
    throw new CompositionExecutionError(stage, "stroke input is empty");
  }
  let backend: StabilizerBackend;
  try {
    backend = selectStabilizerBackend(input.backend, {
      allowInk: input.backend === "ink-stroke-modeler",
      ...(engines.inkModeler ? { inkModeler: engines.inkModeler } : {}),
    });
  } catch (error) {
    throw new CompositionExecutionError(stage, (error as Error).message);
  }
  let stabilized: ModeledSampleIR[];
  try {
    stabilized = backend.process(strokeInput, {
      strength: input.strength,
      predictionMs: input.predictionMs,
    });
  } catch (error) {
    throw new CompositionExecutionError(stage, (error as Error).message);
  }
  assertFiniteSamples(stage, stabilized);
  return stabilized;
}

/** Lower IR tilt (altitude/azimuth) to the engines' [-1, 1] tilt plane. */
function toRasterSamples(
  samples: readonly ModeledSampleIR[],
): RasterStrokeSample[] {
  return samples.map((sample) => {
    const altitudeRad = (sample.altitudeDeg * Math.PI) / 180;
    const azimuthRad = (sample.azimuthDeg * Math.PI) / 180;
    const magnitude = Math.cos(altitudeRad);
    return {
      x: sample.x,
      y: sample.y,
      pressure: sample.pressure,
      tiltX: magnitude * Math.cos(azimuthRad),
      tiltY: magnitude * Math.sin(azimuthRad),
      tMs: sample.tMs,
    };
  });
}

function requireEngine<T>(engine: T | undefined, stage: string, hint: string): T {
  if (engine === undefined) {
    throw new CompositionExecutionError(stage, `needs ${hint}`);
  }
  return engine;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Normalized cumulative arc length (0..1) of a point sequence. */
function normalizedArcLengths(
  points: ReadonlyArray<readonly [number, number]>,
): number[] {
  const cumulative: number[] = [0];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    total += Math.hypot(
      (current?.[0] ?? 0) - (previous?.[0] ?? 0),
      (current?.[1] ?? 0) - (previous?.[1] ?? 0),
    );
    cumulative.push(total);
  }
  if (total === 0) return cumulative.map((_, index) => index / (points.length - 1 || 1));
  return cumulative.map((value) => value / total);
}

/**
 * Carry the source samples' dynamics (pressure, time, velocity, tilt) onto a
 * re-flattened centerline by matching normalized arc-length position. Linear
 * interpolation only — no invented dynamics. Optional sensor passthrough
 * channels (twist, tangential pressure, contact patch, buttons, provenance)
 * cannot be interpolated without inventing data, so each rebuilt sample copies
 * them from the nearest source neighbour (t < 0.5 → lower, else upper; the
 * documented nearest-sample choice for twist — no angle-lerp helper exists).
 * A channel absent on that neighbour stays absent — no default injection.
 *
 * Exported: this is the canonical resampler-side passthrough contract that
 * input.ts documents, so planner/GPU lanes reuse it instead of re-deriving it.
 */
export function carryDynamicsOntoCenterline(
  points: ReadonlyArray<readonly [number, number]>,
  source: readonly ModeledSampleIR[],
): ModeledSampleIR[] {
  const sourceU = normalizedArcLengths(
    source.map((sample) => [sample.x, sample.y] as const),
  );
  const targetU = normalizedArcLengths(points);
  let cursor = 0;
  return points.map((point, index) => {
    const u = targetU[index] ?? 0;
    while (cursor < source.length - 2 && (sourceU[cursor + 1] ?? 1) < u) cursor += 1;
    const lower = source[cursor] ?? source[0];
    const upper = source[cursor + 1] ?? lower;
    const lowerU = sourceU[cursor] ?? 0;
    const upperU = sourceU[cursor + 1] ?? 1;
    const span = upperU - lowerU;
    const t = span > 0 ? Math.min(1, Math.max(0, (u - lowerU) / span)) : 0;
    const from = lower as ModeledSampleIR;
    const to = upper as ModeledSampleIR;
    const nearest = t < 0.5 ? from : to;
    return {
      x: point[0],
      y: point[1],
      tMs: lerp(from.tMs, to.tMs, t),
      pressure: Math.min(1, Math.max(0, lerp(from.pressure, to.pressure, t))),
      velocity: Math.max(0, lerp(from.velocity, to.velocity, t)),
      altitudeDeg: lerp(from.altitudeDeg, to.altitudeDeg, t),
      azimuthDeg: lerp(from.azimuthDeg, to.azimuthDeg, t),
      // Conditional spreads keep absent channels absent (no default injection).
      ...(nearest.twistDeg !== undefined ? { twistDeg: nearest.twistDeg } : {}),
      ...(nearest.tangentialPressure !== undefined
        ? { tangentialPressure: nearest.tangentialPressure }
        : {}),
      ...(nearest.contactWidth !== undefined
        ? { contactWidth: nearest.contactWidth }
        : {}),
      ...(nearest.contactHeight !== undefined
        ? { contactHeight: nearest.contactHeight }
        : {}),
      ...(nearest.buttons !== undefined ? { buttons: nearest.buttons } : {}),
      ...(nearest.source !== undefined ? { source: nearest.source } : {}),
      ...(nearest.sourceSampleIndex !== undefined
        ? { sourceSampleIndex: nearest.sourceSampleIndex }
        : {}),
    };
  });
}

interface CenterlineStage {
  samples: readonly ModeledSampleIR[];
  verbs?: number;
}

/**
 * §12.2 "Kurbo centerline": simplify the stabilized centerline into sparse
 * cubics, then re-flatten it (fixed steps) so the outline generator draws on
 * the simplified path. The outline polygon itself is never fitted — see the
 * schema doc for the measured upstream pathology.
 */
function runCenterlineFit(
  layer: CompositionLayerIR,
  geometry: VectorOutlineGeometryIR,
  samples: readonly ModeledSampleIR[],
  engines: CompositionEngines,
): CenterlineStage {
  if (geometry.kurboFitAccuracy === undefined) return { samples };
  const stage = `layer[${layer.id}].geometry[vector-outline:kurbo-centerline]`;
  const vello = requireEngine(
    engines.vello,
    stage,
    "engines.vello with fitPolyline (fitPolylineToPath from studio-engine-vello)",
  );
  const fitPolyline = requireEngine(
    vello.fitPolyline?.bind(vello),
    stage,
    "engines.vello.fitPolyline (fitPolylineToPath from studio-engine-vello)",
  );
  const fitted = fitPolyline(
    samples.map((sample) => [sample.x, sample.y] as const),
    { closed: false, accuracy: geometry.kurboFitAccuracy },
  );
  if (fitted.verbs.length < 2) {
    throw new CompositionExecutionError(
      stage,
      `kurbo fit collapsed the centerline to ${fitted.verbs.length} verbs`,
    );
  }
  const flattened = flattenCenterline(fitted);
  if (flattened.length < 2) {
    throw new CompositionExecutionError(
      stage,
      `flattening the fitted centerline produced ${flattened.length} points`,
    );
  }
  const carried = carryDynamicsOntoCenterline(flattened, samples);
  assertFiniteSamples(stage, carried);
  return { samples: carried, verbs: fitted.verbs.length };
}

function buildVectorOutline(
  layer: CompositionLayerIR,
  geometry: VectorOutlineGeometryIR,
  engineStage: VectorFillEngineIR,
  samples: readonly ModeledSampleIR[],
  context: FrameContext,
): PathIR {
  const stage = `layer[${layer.id}].geometry[vector-outline]`;
  const outlineProgram = brushProgramIRSchema.parse({
    id: `${layer.id}:outline`,
    name: `${layer.id} outline`,
    // Stage 1 owns smoothing — a second stabilizer here would double-smooth.
    stabilizer: { kind: "none", strength: 0, predictionMs: 0 },
    geometry: {
      kind: "perfect-freehand",
      thinning: geometry.thinning,
      smoothing: geometry.smoothing,
      streamline: geometry.streamline,
      capStart: geometry.capStart,
      capEnd: geometry.capEnd,
    },
  });
  const stroke: StrokeIR = {
    id: `${layer.id}:stroke`,
    brushPresetId: layer.id,
    seed: context.seed,
    color: engineStage.color,
    baseSizePx: engineStage.baseSizePx,
    samples: [...samples],
  };
  const outline = strokeOutlinePath(outlineProgram, stroke);
  if (outline.verbs.length < 4) {
    throw new CompositionExecutionError(
      stage,
      `outline collapsed to ${outline.verbs.length} verbs (expected a closed polygon)`,
    );
  }
  return outline;
}

function runVectorFillEngine(
  layer: CompositionLayerIR,
  engineStage: VectorFillEngineIR,
  path: PathIR,
  engines: CompositionEngines,
  context: FrameContext,
): LayerFrame {
  const stage = `layer[${layer.id}].engine[vector-fill]`;
  const vello = requireEngine(
    engines.vello,
    stage,
    "engines.vello (renderSceneToPixels from studio-engine-vello)",
  );
  const scene: SceneIR = {
    version: 11,
    width: context.width,
    height: context.height,
    background: { r: 0, g: 0, b: 0, a: 0 },
    nodes: [
      {
        id: `${layer.id}:fill`,
        kind: "fill-path",
        path,
        paint: { kind: "solid", color: engineStage.color },
        opacity: 1,
        blend: "src-over",
        fillRule: "nonzero",
      },
    ],
  };
  return { frame: vello.renderScene(scene), warnings: [] };
}

function runLibmypaintEngine(
  layer: CompositionLayerIR,
  engineStage: LibmypaintEngineIR,
  samples: readonly RasterStrokeSample[],
  engines: CompositionEngines,
  context: FrameContext,
): LayerFrame {
  const stage = `layer[${layer.id}].engine[libmypaint]`;
  const lmp = requireEngine(
    engines.libmypaint,
    stage,
    "engines.libmypaint (await loadLibMypaint())",
  );
  const result = renderLibMypaintStroke(
    lmp,
    { settings: engineStage.settings },
    {
      width: context.width,
      height: context.height,
      seed: context.seed,
      samples,
    },
  );
  return {
    frame: result.frame,
    warnings: [
      ...result.settings.unknownSettings.map(
        (name) => `${stage} unknown setting: ${name}`,
      ),
      ...result.settings.unknownInputs.map(
        (name) => `${stage} unknown input: ${name}`,
      ),
    ],
  };
}

function runHokusaiEngine(
  layer: CompositionLayerIR,
  engineStage: HokusaiEngineIR,
  samples: readonly RasterStrokeSample[],
  engines: CompositionEngines,
  context: FrameContext,
): LayerFrame {
  const stage = `layer[${layer.id}].engine[hokusai]`;
  const hokusai = requireEngine(
    engines.hokusai,
    stage,
    "engines.hokusai (the initialized studio-hokusai-wasm module)",
  );
  const rasterProgram = brushProgramIRSchema.parse({
    id: `${layer.id}:raster`,
    name: `${layer.id} raster`,
    // Stage 1 owns smoothing: no slow_tracking is synthesized here.
    stabilizer: { kind: "none", strength: 0, predictionMs: 0 },
    sizeDynamics: engineStage.sizeDynamics,
    flowDynamics: engineStage.flowDynamics,
    tip: engineStage.tip,
    mixing: { kind: "none", strength: 0 },
    output: { target: "raster-tiles", bake: "flatten" },
    providerPreference: ["hokusai-natural-media"],
  });
  const compiled = compileRasterBrush(rasterProgram);
  const rendered = renderCompiledBrushStroke(hokusai, compiled, {
    width: context.width,
    height: context.height,
    seed: context.seed,
    samples,
    colorHsv: engineStage.colorHsv,
    ...(engineStage.radiusLog2 !== undefined
      ? { radiusLog2: engineStage.radiusLog2 }
      : {}),
  });
  return {
    frame: rendered.frame,
    warnings: [
      ...compiled.warnings.map((warning) => `${stage} compile: ${warning}`),
      ...compiled.unmapped.map((entry) => `${stage} compile unmapped: ${entry}`),
    ],
  };
}

/** Shape of a row-9..12 provider stage before the vector-fill engine runs. */
interface ProviderStage {
  path: PathIR;
  instances: number;
  warnings: string[];
}

/**
 * Run one of the §12.2 row-9..12 path providers. Each returns a single PathIR
 * that the shared vector-fill engine rasterizes, so the new rows travel the
 * same engine + composite seam as the eight rows that shipped first.
 */
function runPathProvider(
  layer: CompositionLayerIR,
  geometry: Exclude<
    CompositionGeometryStageIR,
    { kind: "vector-outline" } | { kind: "raster-dab" }
  >,
  samples: readonly ModeledSampleIR[],
  engines: CompositionEngines,
  context: FrameContext,
): ProviderStage {
  const stage = `layer[${layer.id}].geometry[${geometry.kind}]`;
  const warnings: string[] = [];
  let produced: { path: PathIR; instances: number };
  switch (geometry.kind) {
    case "pattern-stamp":
      produced = stampPatternAlongPath(samples, {
        motif: geometry.motif,
        spacingPx: geometry.spacingPx,
        sizePx: geometry.sizePx,
        sizePressure: geometry.sizePressure,
        alignToTangent: geometry.alignToTangent,
        phase: geometry.phase,
      });
      break;
    case "particle-splat":
      produced = simulateParticleSplats(samples, {
        emissionSpacingPx: geometry.emissionSpacingPx,
        particlesPerSite: geometry.particlesPerSite,
        lifetimeMs: geometry.lifetimeMs,
        stepMs: geometry.stepMs,
        gravityPxPerMs2: geometry.gravityPxPerMs2,
        drag: geometry.drag,
        speedPxPerMs: geometry.speedPxPerMs,
        speedPressure: geometry.speedPressure,
        radiusPx: geometry.radiusPx,
        radiusPressure: geometry.radiusPressure,
        // Seeded from the execution seed so the whole program stays
        // reproducible while two particle layers stay decorrelated.
        seed: (context.seed * 0x9e3779b1 + geometry.seedSalt) >>> 0,
      });
      break;
    case "ribbon-xpbd":
      produced = solveRibbonStrands(samples, {
        strands: geometry.strands,
        restLengthPx: geometry.restLengthPx,
        iterations: geometry.iterations,
        compliance: geometry.compliance,
        gravityPxPerMs2: geometry.gravityPxPerMs2,
        damping: geometry.damping,
        widthPx: geometry.widthPx,
        widthPressure: geometry.widthPressure,
        taper: geometry.taper,
        substepMs: geometry.substepMs,
      });
      break;
    case "text-on-path": {
      const text = requireEngine(
        engines.text,
        stage,
        "engines.text (shapeTextToGlyphPaths from studio-engine-vello with font bytes bound)",
      );
      let shaped;
      try {
        shaped = layTextOnPath(samples, text, {
          text: geometry.text,
          fontSizePx: geometry.fontSizePx,
          letterSpacingPx: geometry.letterSpacingPx,
          repeat: geometry.repeat,
          alignToTangent: geometry.alignToTangent,
          sizePressure: geometry.sizePressure,
          baselineOffsetPx: geometry.baselineOffsetPx,
        });
      } catch (error) {
        throw new CompositionExecutionError(stage, (error as Error).message);
      }
      if (shaped.lineCount !== 1) {
        warnings.push(
          `${stage} shaper wrapped the run into ${shaped.lineCount} lines; only the laid glyphs are stamped`,
        );
      }
      produced = { path: shaped.path, instances: shaped.instances };
      break;
    }
  }
  if (produced.instances === 0 || produced.path.verbs.length === 0) {
    throw new CompositionExecutionError(
      stage,
      `provider produced ${produced.instances} instances / ${produced.path.verbs.length} verbs — an empty provider is a broken chain, not a fallback`,
    );
  }
  return { path: produced.path, instances: produced.instances, warnings };
}

export function runLayer(
  layer: CompositionLayerIR,
  stabilized: readonly ModeledSampleIR[],
  engines: CompositionEngines,
  context: FrameContext,
): LayerFrame {
  let result: LayerFrame;
  if (layer.engine.engine === "vector-fill") {
    if (layer.geometry.kind === "raster-dab") {
      // Unreachable when the program came through the schema (superRefine),
      // but the executor re-checks so a hand-built program fails loudly.
      throw new CompositionExecutionError(
        `layer[${layer.id}].geometry[${layer.geometry.kind}]`,
        "vector-fill requires a path geometry stage",
      );
    }
    if (layer.geometry.kind !== "vector-outline") {
      const provider = runPathProvider(
        layer,
        layer.geometry,
        stabilized,
        engines,
        context,
      );
      const rendered = runVectorFillEngine(
        layer,
        layer.engine,
        provider.path,
        engines,
        context,
      );
      return finalizeLayerFrame(layer, context, {
        ...rendered,
        warnings: [...provider.warnings, ...rendered.warnings],
        instances: provider.instances,
        geometrySamples: stabilized.length,
      });
    }
    const centerline = runCenterlineFit(
      layer,
      layer.geometry,
      stabilized,
      engines,
    );
    const path = buildVectorOutline(
      layer,
      layer.geometry,
      layer.engine,
      centerline.samples,
      context,
    );
    result = {
      ...runVectorFillEngine(layer, layer.engine, path, engines, context),
      ...(centerline.verbs !== undefined ? { centerlineVerbs: centerline.verbs } : {}),
      geometrySamples: centerline.samples.length,
    };
  } else {
    const rasterSamples = toRasterSamples(stabilized);
    result =
      layer.engine.engine === "libmypaint"
        ? runLibmypaintEngine(layer, layer.engine, rasterSamples, engines, context)
        : runHokusaiEngine(layer, layer.engine, rasterSamples, engines, context);
  }
  return finalizeLayerFrame(layer, context, result);
}

/** Shared frame contract: exact byte count and non-empty ink, or a loud stop. */
function finalizeLayerFrame(
  layer: CompositionLayerIR,
  context: FrameContext,
  result: LayerFrame,
): LayerFrame {
  const stage = `layer[${layer.id}].engine[${layer.engine.engine}]`;
  const expectedBytes = context.width * context.height * 4;
  if (result.frame.length !== expectedBytes) {
    throw new CompositionExecutionError(
      stage,
      `frame is ${result.frame.length} bytes, contract requires width*height*4 = ${expectedBytes}`,
    );
  }
  const inkedPixels = countInkedPixels(result.frame);
  if (inkedPixels === 0) {
    throw new CompositionExecutionError(
      stage,
      "frame carries zero ink — an empty layer is a broken chain, not a fallback",
    );
  }
  return { ...result, inkedPixels };
}

/** Pixels with alpha > 0 in a straight-alpha RGBA8 frame. */
export function countInkedPixels(frame: Uint8Array): number {
  let inked = 0;
  for (let offset = 3; offset < frame.length; offset += 4) {
    if ((frame[offset] ?? 0) > 0) inked += 1;
  }
  return inked;
}

/**
 * Deterministic straight-alpha compositing onto an opaque background.
 * With an opaque backdrop the separable blend formula reduces to
 * `result = B(cb, cs) * as + cb * (1 - as)` per channel.
 *
 * Uses Float32Array (24-bit mantissa precision, halving memory vs Float64Array:
 * 96 MB -> 48 MB at 2K×2K) before rounding to 8-bit RGBA output.
 */
export function compositeLayerFrames(
  frames: ReadonlyArray<{ frame: Uint8Array; composite: CompositionCompositeIR }>,
  width: number,
  height: number,
  background: { r: number; g: number; b: number },
): Uint8Array {
  const pixelCount = width * height;
  const canvas = new Float32Array(pixelCount * 3);
  for (let at = 0; at < pixelCount; at += 1) {
    canvas[at * 3] = background.r;
    canvas[at * 3 + 1] = background.g;
    canvas[at * 3 + 2] = background.b;
  }
  for (const { frame, composite } of frames) {
    for (let at = 0; at < pixelCount; at += 1) {
      const base = at * 4;
      const alpha = ((frame[base + 3] ?? 0) / 255) * composite.opacity;
      if (alpha === 0) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        const cb = canvas[at * 3 + channel] ?? 0;
        const cs = (frame[base + channel] ?? 0) / 255;
        const blended = composite.blend === "multiply" ? cb * cs : cs;
        canvas[at * 3 + channel] = blended * alpha + cb * (1 - alpha);
      }
    }
  }
  const pixels = new Uint8Array(pixelCount * 4);
  for (let at = 0; at < pixelCount; at += 1) {
    pixels[at * 4] = Math.round((canvas[at * 3] ?? 0) * 255);
    pixels[at * 4 + 1] = Math.round((canvas[at * 3 + 1] ?? 0) * 255);
    pixels[at * 4 + 2] = Math.round((canvas[at * 3 + 2] ?? 0) * 255);
    pixels[at * 4 + 3] = 255;
  }
  return pixels;
}
