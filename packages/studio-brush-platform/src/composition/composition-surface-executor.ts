import {
  brushProgramIRSchema,
  evaluateDynamicMapping,
  strokeIRSchema,
} from "@toonstudio/studio-project-model";

import {
  CompositionExecutionError,
  SurfaceBrushCancelledError,
} from "./composition-ir-schemas";

import type {
  ExecuteSurfaceBrushOptions,
  SurfaceBrushExecutionResult,
  SurfaceProjectionContext,
  SurfaceProjectionHit,
  SurfaceProjectionProvider,
  SurfaceTextureCommitReceipt,
  SurfaceTextureDabOperation,
  SurfaceTextureSize,
  SurfaceTextureTransaction,
} from "./composition-ir-schemas";
import type {
  BrushProgramIR,
  DynamicInputIR,
  ModeledSampleIR,
  StrokeIR,
} from "@toonstudio/studio-project-model";

const SURFACE_TEXTURE_MAX_DIMENSION = 4096;
const SURFACE_TEXTURE_MAX_TEXELS =
  SURFACE_TEXTURE_MAX_DIMENSION * SURFACE_TEXTURE_MAX_DIMENSION;
const SURFACE_DEFAULT_MAX_OPERATIONS = 200_000;

interface ResolvedSurfaceHit {
  readonly sample: ModeledSampleIR;
  readonly sampleIndex: number;
  readonly projection: "primary";
  readonly hit: SurfaceProjectionHit;
  readonly x: number;
  readonly y: number;
  readonly radiusTexels: number;
  readonly opacity: number;
}

function surfaceErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function surfaceProviderId(provider: SurfaceProjectionProvider): string {
  const id = provider.id?.trim();
  return id && id.length > 0 ? id : "surface-provider";
}

function cancelSurfaceProviders(
  providers: readonly SurfaceProjectionProvider[],
  strokeId: string,
  reason: "aborted" | "projection-failed" | "commit-failed",
): void {
  const visited = new Set<SurfaceProjectionProvider>();
  for (const provider of providers) {
    if (visited.has(provider)) continue;
    visited.add(provider);
    try {
      provider.cancelStroke?.({ strokeId, reason });
    } catch {
      // Cancellation is best-effort cleanup. Its exception must never hide the
      // projection/commit failure that caused rollback.
    }
  }
}

function assertSurfaceNotAborted(
  signal: AbortSignal | undefined,
  strokeId: string,
  processedSamples: number,
  providers: readonly SurfaceProjectionProvider[],
): void {
  if (signal?.aborted !== true) return;
  cancelSurfaceProviders(providers, strokeId, "aborted");
  throw new SurfaceBrushCancelledError(strokeId, processedSamples, signal.reason);
}

function readSurfaceTextureSize(
  provider: SurfaceProjectionProvider,
): SurfaceTextureSize {
  let value: SurfaceTextureSize;
  try {
    value = provider.textureSize();
  } catch (error) {
    throw new CompositionExecutionError(
      `surface.provider[${surfaceProviderId(provider)}].textureSize`,
      surfaceErrorMessage(error),
    );
  }
  if (
    !Number.isSafeInteger(value.width) ||
    !Number.isSafeInteger(value.height) ||
    value.width <= 0 ||
    value.height <= 0 ||
    value.width > SURFACE_TEXTURE_MAX_DIMENSION ||
    value.height > SURFACE_TEXTURE_MAX_DIMENSION ||
    value.width * value.height > SURFACE_TEXTURE_MAX_TEXELS
  ) {
    throw new CompositionExecutionError(
      `surface.provider[${surfaceProviderId(provider)}].textureSize`,
      `texture must be positive safe integers within ${SURFACE_TEXTURE_MAX_DIMENSION}²; ` +
        `received ${String(value.width)}×${String(value.height)}`,
    );
  }
  return { width: value.width, height: value.height };
}

function assertStableSurfaceId(
  value: string | number | undefined,
  label: string,
  stage: string,
): void {
  if (value === undefined) return;
  if (
    (typeof value === "string" && value.length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return;
  }
  throw new CompositionExecutionError(stage, `${label} must be a non-empty string or finite number`);
}

function assertSurfaceHit(
  hit: SurfaceProjectionHit,
  provider: SurfaceProjectionProvider,
  sampleIndex: number,
): void {
  const stage = `surface.provider[${surfaceProviderId(provider)}].sample[${sampleIndex}]`;
  if (
    !Number.isFinite(hit.u) ||
    !Number.isFinite(hit.v) ||
    hit.u < 0 ||
    hit.u > 1 ||
    hit.v < 0 ||
    hit.v > 1
  ) {
    throw new CompositionExecutionError(
      stage,
      `UV must be finite and inside [0, 1]²; received (${String(hit.u)}, ${String(hit.v)})`,
    );
  }
  if (!Number.isFinite(hit.texelDensity) || hit.texelDensity <= 0) {
    throw new CompositionExecutionError(
      stage,
      `texelDensity must be finite and positive; received ${String(hit.texelDensity)}`,
    );
  }
  assertStableSurfaceId(hit.triangleId, "triangleId", stage);
  assertStableSurfaceId(hit.islandId, "islandId", stage);
  if (
    hit.world &&
    (!Number.isFinite(hit.world.x) ||
      !Number.isFinite(hit.world.y) ||
      !Number.isFinite(hit.world.z))
  ) {
    throw new CompositionExecutionError(stage, "world position must contain finite x/y/z");
  }
  if (
    hit.texelsPerWorldUnit !== undefined &&
    (!Number.isFinite(hit.texelsPerWorldUnit) || hit.texelsPerWorldUnit <= 0)
  ) {
    throw new CompositionExecutionError(
      stage,
      "texelsPerWorldUnit must be finite and positive when supplied",
    );
  }
}

function surfaceRandom(seed: number, sampleIndex: number): number {
  let value = (seed ^ Math.imul(sampleIndex + 1, 0x9e3779b1)) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b) >>> 0;
  value ^= value >>> 16;
  return value / 0x1_0000_0000;
}

function surfaceDynamicInputValue(
  input: DynamicInputIR,
  sample: ModeledSampleIR,
  sampleIndex: number,
  seed: number,
): number {
  switch (input) {
    case "pressure":
      return sample.pressure;
    case "velocity":
      return sample.velocity / (1 + sample.velocity);
    case "tiltAltitude":
      return 1 - sample.altitudeDeg / 90;
    case "tiltAzimuth":
      return sample.azimuthDeg / 360;
    case "random":
      return surfaceRandom(seed, sampleIndex);
    case "constant":
      return 1;
    case "twist":
      if (sample.twistDeg === undefined) {
        throw new CompositionExecutionError(
          `surface.dynamics.sample[${sampleIndex}]`,
          "BrushProgramIR requests twist, but this ModeledSampleIR does not carry twistDeg; refusing silent substitution",
        );
      }
      return sample.twistDeg / 360;
  }
}

function surfaceMappingProduct(
  mappings: BrushProgramIR["sizeDynamics"] | BrushProgramIR["flowDynamics"],
  sample: ModeledSampleIR,
  sampleIndex: number,
  seed: number,
  label: "size" | "flow",
): number {
  let product = 1;
  for (const [mappingIndex, mapping] of mappings.entries()) {
    const inputValue = surfaceDynamicInputValue(mapping.input, sample, sampleIndex, seed);
    const value = evaluateDynamicMapping(mapping, inputValue);
    if (!Number.isFinite(value) || value < 0) {
      throw new CompositionExecutionError(
        `surface.dynamics.${label}[${mappingIndex}].sample[${sampleIndex}]`,
        `mapping produced ${String(value)}; a surface multiplier must be finite and non-negative`,
      );
    }
    product *= value;
    if (!Number.isFinite(product)) {
      throw new CompositionExecutionError(
        `surface.dynamics.${label}[${mappingIndex}].sample[${sampleIndex}]`,
        "mapping product overflowed",
      );
    }
  }
  return product;
}

function surfacePressureSize(program: BrushProgramIR, pressure: number): number {
  const thinning = program.geometry.thinning;
  return thinning >= 0
    ? 1 - thinning + thinning * pressure
    : 1 + -thinning * (1 - pressure);
}

function resolveSurfaceHitDynamics(
  program: BrushProgramIR,
  stroke: StrokeIR,
  sample: ModeledSampleIR,
  sampleIndex: number,
  hit: SurfaceProjectionHit,
): { radiusTexels: number; opacity: number } {
  const sizeScale =
    surfacePressureSize(program, sample.pressure) *
    surfaceMappingProduct(
      program.sizeDynamics,
      sample,
      sampleIndex,
      stroke.seed,
      "size",
    );
  const radiusTexels = (stroke.baseSizePx * hit.texelDensity * sizeScale) / 2;
  const maximumRadius = SURFACE_TEXTURE_MAX_DIMENSION * 4;
  if (
    !Number.isFinite(radiusTexels) ||
    radiusTexels <= 0 ||
    radiusTexels > maximumRadius
  ) {
    throw new CompositionExecutionError(
      `surface.dynamics.size.sample[${sampleIndex}]`,
      `radius must be finite in (0, ${maximumRadius}]; received ${String(radiusTexels)}`,
    );
  }
  const flowScale = surfaceMappingProduct(
    program.flowDynamics,
    sample,
    sampleIndex,
    stroke.seed,
    "flow",
  );
  const opacity = Math.min(1, stroke.color.a * sample.pressure * flowScale);
  if (!Number.isFinite(opacity) || opacity < 0) {
    throw new CompositionExecutionError(
      `surface.dynamics.flow.sample[${sampleIndex}]`,
      `opacity must be finite and non-negative; received ${String(opacity)}`,
    );
  }
  return { radiusTexels, opacity };
}

function surfaceIslandKey(hit: SurfaceProjectionHit): string | null {
  return hit.islandId === undefined ? null : `${typeof hit.islandId}:${String(hit.islandId)}`;
}

function surfaceSeamReason(
  previous: ResolvedSurfaceHit,
  current: ResolvedSurfaceHit,
  seamBreakTexels: number,
  seamStretchRatio: number,
): string | null {
  if (current.hit.seamBefore === true) return "provider marked seamBefore";
  const previousIsland = surfaceIslandKey(previous.hit);
  const currentIsland = surfaceIslandKey(current.hit);
  if (
    previousIsland !== null &&
    currentIsland !== null &&
    previousIsland !== currentIsland
  ) {
    return `UV island changed ${String(previous.hit.islandId)} → ${String(current.hit.islandId)}`;
  }
  const actual = Math.hypot(current.x - previous.x, current.y - previous.y);
  const brushGuard = Math.max(previous.radiusTexels, current.radiusTexels) * 2;
  let threshold: number;
  if (
    previous.hit.world &&
    current.hit.world &&
    previous.hit.texelsPerWorldUnit !== undefined &&
    current.hit.texelsPerWorldUnit !== undefined
  ) {
    const worldStep = Math.hypot(
      current.hit.world.x - previous.hit.world.x,
      current.hit.world.y - previous.hit.world.y,
      current.hit.world.z - previous.hit.world.z,
    );
    const expected =
      worldStep *
      ((previous.hit.texelsPerWorldUnit + current.hit.texelsPerWorldUnit) / 2);
    // With mesh-space evidence the absolute atlas threshold is intentionally
    // omitted: a small seam on a dense face chart must still be detected.
    threshold = Math.max(brushGuard, expected * seamStretchRatio);
  } else {
    const sceneStep = Math.hypot(
      current.sample.x - previous.sample.x,
      current.sample.y - previous.sample.y,
    );
    const expected =
      sceneStep * ((previous.hit.texelDensity + current.hit.texelDensity) / 2);
    threshold = Math.max(
      seamBreakTexels,
      brushGuard,
      expected * seamStretchRatio,
    );
  }
  return actual > threshold
    ? `UV jump ${actual.toFixed(3)}px exceeded seam threshold ${threshold.toFixed(3)}px`
    : null;
}

function surfaceLerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function appendSurfaceSegment(
  operations: SurfaceTextureDabOperation[],
  previous: ResolvedSurfaceHit | null,
  current: ResolvedSurfaceHit,
  run: number,
  program: BrushProgramIR,
  stroke: StrokeIR,
  maxOperations: number,
): void {
  const distance = previous
    ? Math.hypot(current.x - previous.x, current.y - previous.y)
    : 0;
  const averageDiameter = previous
    ? previous.radiusTexels + current.radiusTexels
    : current.radiusTexels * 2;
  const spacing = Math.max(0.5, averageDiameter * (program.tip.spacingPct / 100));
  const steps = previous ? Math.max(1, Math.ceil(distance / spacing)) : 1;
  if (operations.length + steps > maxOperations) {
    throw new CompositionExecutionError(
      "surface.operations",
      `operation budget ${maxOperations} exceeded while lowering sample[${current.sampleIndex}]`,
    );
  }
  for (let step = 1; step <= steps; step += 1) {
    const t = previous ? step / steps : 1;
    const source = previous ?? current;
    const chooseCurrentIdentity = !previous || t >= 0.5;
    const identity = chooseCurrentIdentity ? current.hit : source.hit;
    operations.push({
      kind: "dab",
      sequence: operations.length,
      sampleIndex: current.sampleIndex,
      interpolation: t,
      run,
      projection: "primary",
      u: surfaceLerp(source.hit.u, current.hit.u, t),
      v: surfaceLerp(source.hit.v, current.hit.v, t),
      x: surfaceLerp(source.x, current.x, t),
      y: surfaceLerp(source.y, current.y, t),
      pressure: surfaceLerp(source.sample.pressure, current.sample.pressure, t),
      radiusTexels: surfaceLerp(source.radiusTexels, current.radiusTexels, t),
      opacity: surfaceLerp(source.opacity, current.opacity, t),
      hardness: program.tip.hardness,
      color: { ...stroke.color },
      ...(identity.triangleId === undefined
        ? {}
        : { triangleId: identity.triangleId }),
      ...(identity.islandId === undefined ? {} : { islandId: identity.islandId }),
    });
  }
}

function rasterizeSurfaceOperations(
  width: number,
  height: number,
  initialPixels: Uint8Array | undefined,
  operations: readonly SurfaceTextureDabOperation[],
): { pixels: Uint8Array; changedTexels: number } {
  const byteLength = width * height * 4;
  if (initialPixels && initialPixels.length !== byteLength) {
    throw new CompositionExecutionError(
      "surface.initialPixels",
      `buffer is ${initialPixels.length} bytes; texture requires ${byteLength}`,
    );
  }
  const before = initialPixels ? new Uint8Array(initialPixels) : new Uint8Array(byteLength);
  const pixels = new Uint8Array(before);
  for (const operation of operations) {
    if (operation.opacity <= 0) continue;
    const radius = operation.radiusTexels;
    const minX = Math.max(0, Math.floor(operation.x - radius - 0.5));
    const maxX = Math.min(width - 1, Math.ceil(operation.x + radius + 0.5));
    const minY = Math.max(0, Math.floor(operation.y - radius - 0.5));
    const maxY = Math.min(height - 1, Math.ceil(operation.y + radius + 0.5));
    const hardRadius = radius * operation.hardness;
    const maxDist = radius + 0.5;
    const maxDistSq = maxDist * maxDist;
    for (let y = minY; y <= maxY; y += 1) {
      const dy = y + 0.5 - operation.y;
      const dySq = dy * dy;
      for (let x = minX; x <= maxX; x += 1) {
        const dx = x + 0.5 - operation.x;
        const distSq = dx * dx + dySq;
        if (distSq >= maxDistSq) continue;
        const distance = Math.sqrt(distSq);
        const edgeCoverage = Math.min(1, Math.max(0, maxDist - distance));
        if (edgeCoverage === 0) continue;
        const softness =
          distance <= hardRadius || hardRadius >= radius
            ? 1
            : Math.min(1, Math.max(0, (radius - distance) / (radius - hardRadius)));
        const sourceAlpha = Math.min(1, operation.opacity * edgeCoverage * softness);
        if (sourceAlpha === 0) continue;
        const at = (y * width + x) * 4;
        const destinationAlpha = (pixels[at + 3] ?? 0) / 255;
        const outputAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
        for (let channel = 0; channel < 3; channel += 1) {
          const source =
            channel === 0
              ? operation.color.r
              : channel === 1
                ? operation.color.g
                : operation.color.b;
          const destination = (pixels[at + channel] ?? 0) / 255;
          const output =
            outputAlpha === 0
              ? 0
              : (source * sourceAlpha +
                  destination * destinationAlpha * (1 - sourceAlpha)) /
                outputAlpha;
          pixels[at + channel] = Math.round(output * 255);
        }
        pixels[at + 3] = Math.round(outputAlpha * 255);
      }
    }
  }
  let changedTexels = 0;
  for (let at = 0; at < width * height; at += 1) {
    const offset = at * 4;
    if (
      pixels[offset] !== before[offset] ||
      pixels[offset + 1] !== before[offset + 1] ||
      pixels[offset + 2] !== before[offset + 2] ||
      pixels[offset + 3] !== before[offset + 3]
    ) {
      changedTexels += 1;
    }
  }
  return { pixels, changedTexels };
}

function projectSurfaceSample(
  provider: SurfaceProjectionProvider,
  sample: ModeledSampleIR,
  context: SurfaceProjectionContext,
): SurfaceProjectionHit | null {
  try {
    return provider.projectSample(sample, context);
  } catch (error) {
    throw new CompositionExecutionError(
      `surface.provider[${surfaceProviderId(provider)}].sample[${context.sampleIndex}]`,
      surfaceErrorMessage(error),
    );
  }
}

/**
 * Execute one real 3D surface-brush transaction.
 *
 * The original StrokeIR and BrushProgramIR remain the durable source of truth.
 * Projection is sequential in sample order, UV seams split interpolation runs,
 * and the returned operation list is suitable for a retained GPU texture owner.
 * The CPU reference pixels make the path independently testable and provide a
 * deterministic export surface without GPU→CPU readback. They are not an
 * alternate runtime provider.
 */
export function executeSurfaceBrushStroke(
  brushProgram: BrushProgramIR,
  strokeInput: StrokeIR,
  provider: SurfaceProjectionProvider,
  options: ExecuteSurfaceBrushOptions = {},
): SurfaceBrushExecutionResult {
  let program: BrushProgramIR;
  let stroke: StrokeIR;
  try {
    program = brushProgramIRSchema.parse(brushProgram);
    stroke = strokeIRSchema.parse(strokeInput);
  } catch (error) {
    throw new CompositionExecutionError("surface.input", surfaceErrorMessage(error));
  }
  if (stroke.samples.length === 0) {
    throw new CompositionExecutionError("surface.input", "StrokeIR contains zero samples");
  }
  if (program.tip.kind !== "round") {
    throw new CompositionExecutionError(
      "surface.brush.tip",
      `${program.tip.kind} tips need a provider-specific stamp sampler; the deterministic CPU backend supports round tips only`,
    );
  }
  if (program.mixing.kind !== "none") {
    throw new CompositionExecutionError(
      "surface.brush.mixing",
      `${program.mixing.kind} mixing needs a texture-neighborhood backend; refusing a flat-color substitution`,
    );
  }

  const legacyOptions = options as unknown as Record<string, unknown>;
  if (
    legacyOptions.fallbackProvider !== undefined ||
    legacyOptions.providerFailurePolicy !== undefined ||
    legacyOptions.missPolicy === "fallback"
  ) {
    throw new CompositionExecutionError(
      "surface.options",
      "automatic fallback options are forbidden; surface execution is single-provider and fail-closed",
    );
  }
  const missPolicy = options.missPolicy ?? "break";
  if (missPolicy !== "break" && missPolicy !== "reject") {
    throw new CompositionExecutionError(
      "surface.options",
      `missPolicy must be break or reject; received ${String(missPolicy)}`,
    );
  }
  const providers = [provider];
  assertSurfaceNotAborted(options.signal, stroke.id, 0, providers);
  const size = readSurfaceTextureSize(provider);
  const seamBreakTexels = options.seamBreakTexels ?? Math.max(64, Math.min(size.width, size.height) * 0.25);
  const seamStretchRatio = options.seamStretchRatio ?? 4;
  const maxOperations = options.maxOperations ?? SURFACE_DEFAULT_MAX_OPERATIONS;
  if (!Number.isFinite(seamBreakTexels) || seamBreakTexels <= 0) {
    throw new CompositionExecutionError("surface.options", "seamBreakTexels must be positive and finite");
  }
  if (!Number.isFinite(seamStretchRatio) || seamStretchRatio <= 0) {
    throw new CompositionExecutionError("surface.options", "seamStretchRatio must be positive and finite");
  }
  if (!Number.isSafeInteger(maxOperations) || maxOperations <= 0) {
    throw new CompositionExecutionError("surface.options", "maxOperations must be a positive safe integer");
  }

  const warnings: string[] = [];
  if (stroke.brushPresetId !== program.id) {
    warnings.push(
      `surface.input: StrokeIR brushPresetId ${stroke.brushPresetId} differs from BrushProgramIR id ${program.id}`,
    );
  }
  if (program.output.target !== "raster-tiles") {
    warnings.push(
      "surface.output: vector-path policy lowered to UV texture dabs; the original StrokeIR remains the editable proxy",
    );
  }
  if (program.geometry.kind !== "perfect-freehand") {
    warnings.push(
      `surface.geometry: ${program.geometry.kind} centerline samples are projected directly; mesh tessellation remains provider-side`,
    );
  }

  const operations: SurfaceTextureDabOperation[] = [];
  let previous: ResolvedSurfaceHit | null = null;
  let pendingBreak = false;
  let run = -1;
  let projectedSamples = 0;
  let missedSamples = 0;
  let seamBreaks = 0;

  for (const [sampleIndex, sample] of stroke.samples.entries()) {
    assertSurfaceNotAborted(options.signal, stroke.id, sampleIndex, providers);
    const context: SurfaceProjectionContext = {
      sampleIndex,
      strokeId: stroke.id,
      brushProgramId: program.id,
      ...(options.signal ? { signal: options.signal } : {}),
    };
    let hit: SurfaceProjectionHit | null;
    try {
      hit = projectSurfaceSample(provider, sample, context);
    } catch (error) {
      cancelSurfaceProviders(providers, stroke.id, "projection-failed");
      throw error;
    }
    if (hit === null) {
      missedSamples += 1;
      if (missPolicy === "reject") {
        cancelSurfaceProviders(providers, stroke.id, "projection-failed");
        throw new CompositionExecutionError(
          `surface.provider[${surfaceProviderId(provider)}].sample[${sampleIndex}]`,
          "ray missed and missPolicy is reject",
        );
      }
      warnings.push(
        `surface.sample[${sampleIndex}]: ray miss; no texture operation emitted and the UV run was split`,
      );
      pendingBreak = true;
      previous = null;
      continue;
    }
    assertSurfaceHit(hit, provider, sampleIndex);
    const dynamics = resolveSurfaceHitDynamics(program, stroke, sample, sampleIndex, hit);
    const resolved: ResolvedSurfaceHit = {
      sample,
      sampleIndex,
      projection: "primary",
      hit,
      x: hit.u * size.width,
      y: hit.v * size.height,
      ...dynamics,
    };
    projectedSamples += 1;
    if (previous === null) {
      run += 1;
      pendingBreak = false;
      appendSurfaceSegment(operations, null, resolved, run, program, stroke, maxOperations);
    } else {
      const seamReason = surfaceSeamReason(
        previous,
        resolved,
        seamBreakTexels,
        seamStretchRatio,
      );
      if (pendingBreak || seamReason !== null) {
        run += 1;
        if (seamReason !== null) {
          seamBreaks += 1;
          warnings.push(
            `surface.sample[${sampleIndex}]: UV seam split run ${run - 1} → ${run}: ${seamReason}`,
          );
        }
        appendSurfaceSegment(operations, null, resolved, run, program, stroke, maxOperations);
      } else {
        appendSurfaceSegment(
          operations,
          previous,
          resolved,
          run,
          program,
          stroke,
          maxOperations,
        );
      }
      pendingBreak = false;
    }
    previous = resolved;
    assertSurfaceNotAborted(options.signal, stroke.id, sampleIndex + 1, providers);
  }

  if (projectedSamples === 0 || operations.length === 0) {
    cancelSurfaceProviders(providers, stroke.id, "projection-failed");
    throw new CompositionExecutionError(
      "surface.operations",
      `projection produced ${projectedSamples} hit(s) / ${operations.length} operation(s); refusing a neutral surface result`,
    );
  }
  const rasterized = rasterizeSurfaceOperations(
    size.width,
    size.height,
    options.initialPixels,
    operations,
  );
  if (rasterized.changedTexels === 0) {
    cancelSurfaceProviders(providers, stroke.id, "projection-failed");
    throw new CompositionExecutionError(
      "surface.raster",
      "operations changed zero texels; refusing to report a no-op surface stroke",
    );
  }

  assertSurfaceNotAborted(options.signal, stroke.id, stroke.samples.length, providers);
  let commitReceipt: SurfaceTextureCommitReceipt | undefined;
  if (options.commit !== false && provider.commitTextureOperations) {
    const transaction: SurfaceTextureTransaction = {
      version: 1,
      strokeId: stroke.id,
      brushProgramId: program.id,
      width: size.width,
      height: size.height,
      operations,
    };
    try {
      commitReceipt = provider.commitTextureOperations(transaction);
    } catch (error) {
      cancelSurfaceProviders(providers, stroke.id, "commit-failed");
      throw new CompositionExecutionError(
        `surface.provider[${surfaceProviderId(provider)}].commit`,
        surfaceErrorMessage(error),
      );
    }
    if (
      !Number.isSafeInteger(commitReceipt.appliedOperations) ||
      commitReceipt.appliedOperations !== operations.length ||
      (commitReceipt.changedTexels !== undefined &&
        (!Number.isSafeInteger(commitReceipt.changedTexels) ||
          commitReceipt.changedTexels < 0))
    ) {
      cancelSurfaceProviders(providers, stroke.id, "commit-failed");
      throw new CompositionExecutionError(
        `surface.provider[${surfaceProviderId(provider)}].commit`,
        `invalid receipt: applied ${String(commitReceipt.appliedOperations)} of ${operations.length} operations`,
      );
    }
  }

  return {
    width: size.width,
    height: size.height,
    pixels: rasterized.pixels,
    operations,
    warnings,
    receipt: {
      providerId: surfaceProviderId(provider),
      inputSamples: stroke.samples.length,
      projectedSamples,
      missedSamples,
      runs: run + 1,
      seamBreaks,
      operations: operations.length,
      changedTexels: rasterized.changedTexels,
      committed: commitReceipt !== undefined,
      ...(commitReceipt ? { commitReceipt } : {}),
    },
  };
}
