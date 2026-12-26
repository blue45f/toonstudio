import { STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS } from "../brush/canonical-brush-plan";
import {
  STUDIO_PROFESSIONAL_BRUSH_DYNAMICS_VERSION,
  parseStudioProfessionalBrushDynamicsPlan,
  resolveStudioProfessionalBrushDynamics,
} from "./professional-brush-dynamics";
import {
  deepFreeze,
  gpuNumber,
  inRange,
  isValidatedCanonicalPlan,
  positiveSafeInteger,
} from "./professional-brush-lowering-validators";

import type {
  StudioEngineWebGpuBrushPlan,
} from "../render/studio-engine-webgpu-brush-runtime";
import type {
  StudioCanonicalBrushPlan,
} from "../brush/canonical-brush-plan";
import type {
  StudioCanonicalWebGpuAnalyticBatch,
  StudioCanonicalWebGpuAnalyticDab,
  StudioCanonicalWebGpuComposite,
} from "../brush/canonical-brush-webgpu-lowering";
import type {
  StudioProfessionalBrushDynamicsPlan,
  StudioProfessionalBrushResolveProgress,
} from "./professional-brush-dynamics";

/**
 * Clean lowering boundary between the independently implemented professional dynamics plan and
 * the current rich RGBA16F analytic WebGPU runtime. It never approximates specialist texture,
 * grain, wet-media, gamut or blend paths.
 */
export const STUDIO_PROFESSIONAL_BRUSH_WEBGPU_LOWERING_VERSION = 1 as const;
export const STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_DABS = 65_536;
export const STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_COORDINATE_ABSOLUTE =
  STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute;

export interface StudioProfessionalBrushWebGpuLoweringOptions {
  readonly mode?: "append" | "rebuild";
  readonly maximumDabs?: number;
  readonly maximumCoordinateAbsolute?: number;
  readonly signal?: AbortSignal;
  readonly shouldCancel?: (progress: StudioProfessionalBrushResolveProgress) => boolean;
}

export type StudioProfessionalBrushWebGpuUnsupportedReason =
  | "texture-tip"
  | "grain"
  | "wet-media"
  | "texture-depth"
  | "unsupported-blend-mode"
  | "unsupported-color-space";

export type StudioProfessionalBrushWebGpuRejectionReason =
  | "invalid-options"
  | "invalid-canonical-plan"
  | "invalid-dynamics-plan"
  | "sample-clock-mismatch"
  | "dynamics-rejected"
  | "dab-limit-exceeded"
  | "coordinate-budget-exceeded"
  | "numeric-overflow";

export type StudioProfessionalBrushWebGpuLoweringResult =
  | Readonly<{
      status: "ready";
      plan: StudioEngineWebGpuBrushPlan;
    }>
  | Readonly<{
      status: "unsupported";
      reason: StudioProfessionalBrushWebGpuUnsupportedReason;
      detail?: string;
    }>
  | Readonly<{
      status: "rejected";
      reason: StudioProfessionalBrushWebGpuRejectionReason;
      path?: string;
    }>
  | Readonly<{
      status: "cancelled";
      processedSamples: number;
      emittedEvents: number;
    }>;

const SCATTER_ANGLE_SALT = 0xa341_316c;
const SCATTER_RADIUS_SALT = 0xc801_3ea4;
const TAU = Math.PI * 2;

function specialistRejection(
  plan: StudioCanonicalBrushPlan,
): Extract<StudioProfessionalBrushWebGpuLoweringResult, { status: "unsupported" }> | null {
  if (plan.recipe.tip.kind === "texture") {
    return Object.freeze({ status: "unsupported", reason: "texture-tip" });
  }
  if (plan.recipe.grain !== null) {
    return Object.freeze({ status: "unsupported", reason: "grain" });
  }
  if (plan.recipe.engine === "wet-media-v1" || plan.recipe.wetMedia !== null) {
    return Object.freeze({ status: "unsupported", reason: "wet-media" });
  }
  if (plan.color.space !== "linear-srgb") {
    return Object.freeze({
      status: "unsupported",
      reason: "unsupported-color-space",
      detail: plan.color.space,
    });
  }
  if (plan.composite.blendMode !== "normal") {
    return Object.freeze({
      status: "unsupported",
      reason: "unsupported-blend-mode",
      detail: plan.composite.blendMode,
    });
  }
  return null;
}

function acceptedSamples(
  canonical: StudioCanonicalBrushPlan,
  dynamics: StudioProfessionalBrushDynamicsPlan,
): readonly Readonly<{
  sequence: number;
  timeTick: number;
  x: number;
  y: number;
  pressure: number;
  tiltXDegrees: number;
  tiltYDegrees: number;
  tangentialPressure: number;
  twistDegrees: number;
}>[] | null {
  const samples = [];
  for (const sample of canonical.source.samples) {
    const tick = sample.timeMilliseconds / dynamics.clock.tickMilliseconds;
    if (!Number.isSafeInteger(tick) || tick < 0) return null;
    samples.push({
      sequence: sample.sequence,
      timeTick: tick,
      x: sample.x,
      y: sample.y,
      pressure: sample.pressure,
      tiltXDegrees: sample.tiltX,
      tiltYDegrees: sample.tiltY,
      tangentialPressure: sample.tangentialPressure,
      twistDegrees: sample.twist,
    });
  }
  return samples;
}

function transformPoint(
  plan: StudioCanonicalBrushPlan,
  x: number,
  y: number,
): readonly [number, number] {
  return [
    plan.transform.m11 * x + plan.transform.m21 * y + plan.transform.translateX,
    plan.transform.m12 * x + plan.transform.m22 * y + plan.transform.translateY,
  ];
}

function transformVector(
  plan: StudioCanonicalBrushPlan,
  x: number,
  y: number,
): readonly [number, number] {
  return [
    plan.transform.m11 * x + plan.transform.m21 * y,
    plan.transform.m12 * x + plan.transform.m22 * y,
  ];
}

function mixUint32(value: number): number {
  let mixed = value >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb_352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846c_a68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

function seededUnit(eventSeed: number, canonicalSeed: number, salt: number): number {
  return mixUint32(eventSeed ^ canonicalSeed ^ salt) / 0x1_0000_0000;
}

function checkedGpuValues(
  values: readonly number[],
  maximumCoordinateAbsolute: number,
): readonly number[] | null {
  const rounded = values.map(gpuNumber);
  if (
    rounded.some(
      (value) => value === null || Math.abs(value) > maximumCoordinateAbsolute,
    )
  ) return null;
  return rounded as number[];
}

function parseOptions(
  options: StudioProfessionalBrushWebGpuLoweringOptions,
): Readonly<{
  mode: "append" | "rebuild";
  maximumDabs: number;
  maximumCoordinateAbsolute: number;
}> | null {
  const mode = options.mode ?? "rebuild";
  const maximumDabs =
    options.maximumDabs ?? STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_DABS;
  const maximumCoordinateAbsolute = options.maximumCoordinateAbsolute
    ?? STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_COORDINATE_ABSOLUTE;
  if (
    (mode !== "append" && mode !== "rebuild")
    || !positiveSafeInteger(maximumDabs)
    || maximumDabs > STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_DABS
    || !inRange(
      maximumCoordinateAbsolute,
      1,
      STUDIO_PROFESSIONAL_BRUSH_WEBGPU_DEFAULT_MAX_COORDINATE_ABSOLUTE,
    )
  ) return null;
  return { mode, maximumDabs, maximumCoordinateAbsolute };
}

/**
 * Resolves one complete authoritative sample prefix and produces one complete append/rebuild
 * payload. There is no hidden chunk cursor: identical plans and accepted samples produce identical
 * dabs and batches, with `mode` being the only append/rebuild difference.
 */
export function lowerStudioProfessionalBrushToWebGpu(
  canonicalInput: StudioCanonicalBrushPlan,
  dynamicsInput: StudioProfessionalBrushDynamicsPlan,
  options: StudioProfessionalBrushWebGpuLoweringOptions = {},
): StudioProfessionalBrushWebGpuLoweringResult {
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    return Object.freeze({ status: "rejected", reason: "invalid-options" });
  }
  const parsedOptions = parseOptions(options);
  if (!parsedOptions) {
    return Object.freeze({ status: "rejected", reason: "invalid-options" });
  }
  if (!isValidatedCanonicalPlan(canonicalInput)) {
    return Object.freeze({ status: "rejected", reason: "invalid-canonical-plan" });
  }
  const dynamics = parseStudioProfessionalBrushDynamicsPlan(dynamicsInput);
  if (!dynamics.ok || dynamics.plan.version !== STUDIO_PROFESSIONAL_BRUSH_DYNAMICS_VERSION) {
    return Object.freeze({
      status: "rejected",
      reason: "invalid-dynamics-plan",
      path: dynamics.ok ? "$.version" : dynamics.path,
    });
  }
  const specialist = specialistRejection(canonicalInput);
  if (specialist) return specialist;
  if (canonicalInput.recipe.tip.kind !== "analytic") {
    return Object.freeze({ status: "rejected", reason: "invalid-canonical-plan" });
  }
  const samples = acceptedSamples(canonicalInput, dynamics.plan);
  if (!samples) {
    return Object.freeze({ status: "rejected", reason: "sample-clock-mismatch" });
  }
  const resolved = resolveStudioProfessionalBrushDynamics(
    dynamics.plan,
    samples,
    {
      signal: options.signal,
      shouldCancel: options.shouldCancel,
    },
  );
  if (resolved.status === "cancelled") return resolved;
  if (resolved.status === "rejected") {
    return Object.freeze({
      status: "rejected",
      reason: "dynamics-rejected",
      path: resolved.path,
    });
  }
  if (resolved.depositions.length > parsedOptions.maximumDabs) {
    return Object.freeze({ status: "rejected", reason: "dab-limit-exceeded" });
  }
  if (resolved.depositions.some((event) => event.channels.textureDepth !== 0)) {
    return Object.freeze({ status: "unsupported", reason: "texture-depth" });
  }

  const composite: StudioCanonicalWebGpuComposite = {
    porterDuff: canonicalInput.composite.porterDuff,
    blendMode: canonicalInput.composite.blendMode,
  };
  const dabs: StudioCanonicalWebGpuAnalyticDab[] = [];
  for (const event of resolved.depositions) {
    if (options.signal?.aborted) {
      return Object.freeze({
        status: "cancelled",
        processedSamples: resolved.states.length,
        emittedEvents: dabs.length,
      });
    }
    const station = transformPoint(canonicalInput, event.x, event.y);
    const scatterAngle = seededUnit(
      event.randomUint32,
      canonicalInput.seed,
      SCATTER_ANGLE_SALT,
    ) * TAU;
    const scatterRadius = Math.sqrt(seededUnit(
      event.randomUint32,
      canonicalInput.seed,
      SCATTER_RADIUS_SALT,
    )) * event.channels.scatter;
    const scatter = transformVector(
      canonicalInput,
      Math.cos(scatterAngle) * scatterRadius,
      Math.sin(scatterAngle) * scatterRadius,
    );
    const centerX = station[0] + scatter[0];
    const centerY = station[1] + scatter[1];

    const radius = event.channels.size / 2;
    const cosine = Math.cos(event.channels.angle);
    const sine = Math.sin(event.channels.angle);
    const basisX = transformVector(
      canonicalInput,
      cosine * radius,
      sine * radius,
    );
    const basisY = transformVector(
      canonicalInput,
      -sine * radius * event.channels.roundness,
      cosine * radius * event.channels.roundness,
    );
    const geometry = checkedGpuValues(
      [
        station[0],
        station[1],
        centerX,
        centerY,
        event.channels.size,
        basisX[0],
        basisX[1],
        basisY[0],
        basisY[1],
      ],
      parsedOptions.maximumCoordinateAbsolute,
    );
    if (!geometry) {
      return Object.freeze({
        status: "rejected",
        reason: "coordinate-budget-exceeded",
      });
    }
    const [
      stationX,
      stationY,
      x,
      y,
      diameter,
      xx,
      xy,
      yx,
      yy,
    ] = geometry;
    const determinant = Math.fround(xx! * yy! - xy! * yx!);
    const opacity = gpuNumber(
      canonicalInput.composite.opacity * event.channels.opacity,
    );
    const flow = gpuNumber(event.channels.flow);
    const pressure = gpuNumber(event.sources.pressure);
    const angleRadians = gpuNumber(event.channels.angle);
    const roundness = gpuNumber(event.channels.roundness);
    const hardness = gpuNumber(canonicalInput.recipe.hardness);
    const edgeSoftness = gpuNumber(canonicalInput.recipe.tip.edgeSoftness);
    const alpha = gpuNumber(
      canonicalInput.color.components[3]
        * canonicalInput.composite.opacity
        * event.channels.opacity
        * event.channels.flow,
    );
    const red = gpuNumber(canonicalInput.color.components[0]);
    const green = gpuNumber(canonicalInput.color.components[1]);
    const blue = gpuNumber(canonicalInput.color.components[2]);
    if (
      !Number.isFinite(determinant)
      || determinant === 0
      || diameter! <= 0
      || opacity === null
      || flow === null
      || pressure === null
      || angleRadians === null
      || roundness === null
      || roundness <= 0
      || hardness === null
      || edgeSoftness === null
      || alpha === null
      || red === null
      || green === null
      || blue === null
    ) {
      return Object.freeze({ status: "rejected", reason: "numeric-overflow" });
    }
    dabs.push({
      index: dabs.length,
      stationX: stationX!,
      stationY: stationY!,
      x: x!,
      y: y!,
      pressure,
      diameter: diameter!,
      opacity,
      flow,
      color: {
        space: "linear-srgb",
        alphaMode: "straight",
        components: [red, green, blue, alpha],
      },
      composite,
      tip: {
        shape: canonicalInput.recipe.tip.shape,
        hardness,
        edgeSoftness,
        roundness,
        angleRadians,
        localToDocument: [xx!, xy!, yx!, yy!],
      },
    });
  }

  const batches: StudioCanonicalWebGpuAnalyticBatch[] = dabs.length === 0
    ? []
    : [{
        composite,
        colorSpace: "linear-srgb",
        firstInstance: 0,
        instanceCount: dabs.length,
      }];
  const plan: StudioEngineWebGpuBrushPlan = {
    kind: "studio-engine-webgpu-canonical-plan",
    mode: parsedOptions.mode,
    loweringVersion: STUDIO_PROFESSIONAL_BRUSH_WEBGPU_LOWERING_VERSION,
    strokeId: canonicalInput.strokeId,
    dabs,
    batches,
  };
  return deepFreeze({ status: "ready", plan });
}
