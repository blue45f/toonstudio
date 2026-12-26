import {
  STUDIO_BRUSH_R8_GRAIN_ASSET_LIMITS,
  normalizeStudioBrushR8TextureGrainSource,
  serializeStudioBrushR8TextureGrainSourceCanonical,
  type StudioBrushR8TextureGrainSource,
} from "../brush/studio-brush-r8-grain-asset-contract";

export const STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION = 1 as const;

export const STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS = Object.freeze({
  maxEntries: 32,
  maxTextureDimension2D: STUDIO_BRUSH_R8_GRAIN_ASSET_LIMITS.maxDimension,
  maxTextureByteLength: STUDIO_BRUSH_R8_GRAIN_ASSET_LIMITS.maxDecodedByteLength,
  maxResidentBytes: 96 * 1_024 * 1_024,
  maxStagingBytes: 96 * 1_024 * 1_024,
  maxCoordinateAbsolute: 1_000_000,
  rowAlignment: 256,
} as const);

const UINT32_RANGE = 0x1_0000_0000;
const INPUT_KEYS = [
  "source",
  "space",
  "scale",
  "amount",
  "contrast",
  "seed",
  "strokeOriginX",
  "strokeOriginY",
  "strokeSeed",
] as const;

export interface StudioWebGpuR8GrainNativeInput {
  readonly source: unknown;
  readonly space: "canvas-fixed" | "stroke-fixed";
  /** CSS pixels per complete texture repeat, matching the Canvas/SVG R8 sampler. */
  readonly scale: number;
  readonly amount: number;
  readonly contrast: number;
  readonly seed: number;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly strokeSeed: number;
}

export interface StudioWebGpuR8GrainNativeParameters {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly phaseX: number;
  readonly phaseY: number;
  readonly scale: number;
  readonly amount: number;
  readonly contrast: number;
  readonly enabled: 1;
}

export interface StudioWebGpuR8GrainNativePlan {
  readonly kind: "studio-webgpu-r8-grain-native-plan";
  readonly revision: typeof STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION;
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  readonly textureFormat: "r8unorm";
  readonly sampler: "repeat-bilinear";
  readonly coordinateModel: "document-css-px-f64-center-f32-local";
  readonly parameters: Readonly<StudioWebGpuR8GrainNativeParameters>;
}

export type StudioWebGpuR8GrainNativePlanResult =
  | Readonly<{ status: "ready"; plan: Readonly<StudioWebGpuR8GrainNativePlan> }>
  | Readonly<{ status: "inactive" }>
  | Readonly<{
      status: "rejected";
      reason: "invalid-input" | "invalid-source" | "coordinate-budget";
    }>;

export interface StudioWebGpuR8GrainWgslBindings {
  readonly group: number;
  readonly textureBinding: number;
  readonly samplerBinding: number;
  readonly uniformBinding: number;
  readonly prefix?: string;
}

type ExactRecord = Readonly<Record<string, unknown>>;

function exactDataRecord(value: unknown, keys: readonly string[]): ExactRecord | null {
  try {
    if (
      typeof value !== "object"
      || value === null
      || Array.isArray(value)
      || (
        Object.getPrototypeOf(value) !== Object.prototype
        && Object.getPrototypeOf(value) !== null
      )
      || Object.getOwnPropertySymbols(value).length !== 0
    ) {
      return null;
    }
    const descriptors = Object.getOwnPropertyDescriptors(value) as Record<
      string,
      PropertyDescriptor
    >;
    const actualKeys = Object.keys(descriptors);
    if (
      actualKeys.length !== keys.length
      || actualKeys.some((key) => !keys.includes(key))
      || keys.some((key) => !actualKeys.includes(key))
    ) {
      return null;
    }
    const record: Record<string, unknown> = {};
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return null;
      record[key] = descriptor.value;
    }
    return record;
  } catch {
    return null;
  }
}

function finiteFloat32(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && Number.isFinite(Math.fround(value));
}

function finiteCoordinate(value: unknown): value is number {
  return finiteFloat32(value)
    && Math.abs(value) <= STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxCoordinateAbsolute;
}

function unitInterval(value: unknown): value is number {
  return finiteFloat32(value) && value >= 0 && value <= 1;
}

function uint32(value: unknown): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= 0
    && (value as number) <= 0xffff_ffff;
}

export function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

export function boundedPositiveInteger(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined) return fallback;
  if (!positiveSafeInteger(value)) {
    throw new TypeError("Invalid positive WebGPU R8 cache budget");
  }
  return Math.min(value, maximum);
}

export function boundedNonNegativeInteger(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("Invalid non-negative WebGPU R8 cache budget");
  }
  return Math.min(value, maximum);
}

export function align(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function mixedUnit(seed: number, salt: number): number {
  let value = ((Math.trunc(seed) >>> 0) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / UINT32_RANGE;
}

export function canonicalSourceKey(source: unknown): string | null {
  return serializeStudioBrushR8TextureGrainSourceCanonical(source);
}

export function exactPrivateBytes(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array
    && Object.getPrototypeOf(value) === Uint8Array.prototype
    && !(
      typeof SharedArrayBuffer !== "undefined"
      && value.buffer instanceof SharedArrayBuffer
    );
}

function clonePlanSource(
  source: Readonly<StudioBrushR8TextureGrainSource>,
): Readonly<StudioBrushR8TextureGrainSource> {
  return Object.freeze({
    kind: "r8-texture-v1" as const,
    asset: Object.freeze({ ...source.asset }),
  });
}

/**
 * Produces the immutable coordinate/identity portion of a native R8 binding. The plan contains no
 * decoded bytes; texture acquisition must still cross the verified registry snapshot boundary.
 */
export function planStudioWebGpuR8GrainNative(
  input: unknown,
): StudioWebGpuR8GrainNativePlanResult {
  const record = exactDataRecord(input, INPUT_KEYS);
  if (!record) return Object.freeze({ status: "rejected", reason: "invalid-input" });
  const source = normalizeStudioBrushR8TextureGrainSource(record.source);
  const sourceKey = source ? canonicalSourceKey(source) : null;
  if (!source || !sourceKey) {
    return Object.freeze({ status: "rejected", reason: "invalid-source" });
  }
  if (
    (record.space !== "canvas-fixed" && record.space !== "stroke-fixed")
    || !finiteFloat32(record.scale)
    || record.scale < 0.25
    || record.scale > 512
    || !unitInterval(record.amount)
    || !unitInterval(record.contrast)
    || !uint32(record.seed)
    || !finiteCoordinate(record.strokeOriginX)
    || !finiteCoordinate(record.strokeOriginY)
    || !uint32(record.strokeSeed)
  ) {
    return Object.freeze({ status: "rejected", reason: "invalid-input" });
  }
  if (record.amount === 0) return Object.freeze({ status: "inactive" });

  const phaseSeed = ((record.strokeSeed as number) ^ (record.seed as number)) >>> 0;
  const anchorX = record.space === "stroke-fixed" ? record.strokeOriginX as number : 0;
  const anchorY = record.space === "stroke-fixed" ? record.strokeOriginY as number : 0;
  const parameters: StudioWebGpuR8GrainNativeParameters = Object.freeze({
    // These values stay in JS f64 until each dab-centre UV is wrapped. Only the wrapped UV and
    // small vertex-local offset cross the f32 GPU boundary; rounding a fractional million-pixel
    // stroke origin here would reintroduce the precision failure this bridge exists to avoid.
    anchorX,
    anchorY,
    phaseX: mixedUnit(phaseSeed, 0x9e37_79b9),
    phaseY: mixedUnit(phaseSeed, 0x243f_6a88),
    scale: record.scale as number,
    amount: Math.fround(record.amount as number),
    contrast: Math.fround(record.contrast as number),
    enabled: 1,
  });
  if (
    !finiteCoordinate(parameters.anchorX)
    || !finiteCoordinate(parameters.anchorY)
    || !finiteFloat32(parameters.phaseX)
    || !finiteFloat32(parameters.phaseY)
  ) {
    return Object.freeze({ status: "rejected", reason: "coordinate-budget" });
  }
  return Object.freeze({
    status: "ready",
    plan: Object.freeze({
      kind: "studio-webgpu-r8-grain-native-plan",
      revision: STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION,
      sourceKey,
      source: clonePlanSource(source),
      textureFormat: "r8unorm",
      sampler: "repeat-bilinear",
      coordinateModel: "document-css-px-f64-center-f32-local",
      parameters,
    }),
  });
}

/**
 * Packs the exact uniform layout consumed by `studioWebGpuR8GrainNativeWgsl`.
 *
 * `anchor_phase = [anchorX, anchorY, phaseX, phaseY]`
 * `scale_amount_contrast_enabled = [scale, amount, contrast, 1]`
 */
export function packStudioWebGpuR8GrainNativeUniform(
  parameters: Readonly<StudioWebGpuR8GrainNativeParameters>,
): Float32Array {
  return new Float32Array([
    parameters.anchorX,
    parameters.anchorY,
    parameters.phaseX,
    parameters.phaseY,
    parameters.scale,
    parameters.amount,
    parameters.contrast,
    parameters.enabled,
  ]);
}

/**
 * Computes a dab-centre UV in JavaScript's f64 domain before packing it to f32.
 *
 * The fragment shader must not evaluate `(document - anchor) / scale` at million-pixel document
 * coordinates: at a 0.3 px repeat, f32 has already lost most of the fractional UV. The host packs
 * this wrapped centre UV once per dab; the vertex shader then adds only the small local offset.
 */
export function studioWebGpuR8GrainDabCenterUv(
  parameters: Readonly<StudioWebGpuR8GrainNativeParameters>,
  documentCenterX: number,
  documentCenterY: number,
): readonly [number, number] | null {
  if (
    !finiteCoordinate(documentCenterX)
    || !finiteCoordinate(documentCenterY)
    || !finiteCoordinate(parameters.anchorX)
    || !finiteCoordinate(parameters.anchorY)
    || !finiteFloat32(parameters.phaseX)
    || !finiteFloat32(parameters.phaseY)
    || !finiteFloat32(parameters.scale)
    || parameters.scale <= 0
  ) {
    return null;
  }
  return Object.freeze([
    Math.fround(positiveModulo(
      (documentCenterX - parameters.anchorX) / parameters.scale
        + parameters.phaseX,
      1,
    )),
    Math.fround(positiveModulo(
      (documentCenterY - parameters.anchorY) / parameters.scale
        + parameters.phaseY,
      1,
    )),
  ]);
}

/**
 * Generates collision-free declarations for a host brush shader. The generated function accepts
 * the small document offset from the dab centre plus the f64-derived centre UV, and returns the
 * same alpha multiplier as the CPU R8 sampler. Native repeat+linear sampling performs the
 * `u * width - 0.5` texel-centre interpolation without allocating a per-dab Float32 alpha map.
 */
export function studioWebGpuR8GrainNativeWgsl(
  bindings: StudioWebGpuR8GrainWgslBindings,
): string | null {
  const { group, textureBinding, samplerBinding, uniformBinding } = bindings;
  const prefix = bindings.prefix ?? "studio_r8_grain";
  if (
    ![group, textureBinding, samplerBinding, uniformBinding].every(
      (value) => Number.isSafeInteger(value) && value >= 0 && value <= 255,
    )
    || new Set([textureBinding, samplerBinding, uniformBinding]).size !== 3
    || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(prefix)
  ) {
    return null;
  }
  return `
struct ${prefix}_uniform {
  anchor_phase: vec4f,
  scale_amount_contrast_enabled: vec4f,
};

@group(${group}) @binding(${textureBinding})
var ${prefix}_texture: texture_2d<f32>;
@group(${group}) @binding(${samplerBinding})
var ${prefix}_sampler: sampler;
@group(${group}) @binding(${uniformBinding})
var<uniform> ${prefix}_params: ${prefix}_uniform;

fn ${prefix}_alpha_multiplier(
  document_offset_from_dab_center: vec2f,
  dab_center_uv: vec2f,
) -> f32 {
  let scale = ${prefix}_params.scale_amount_contrast_enabled.x;
  let amount = ${prefix}_params.scale_amount_contrast_enabled.y;
  let contrast = ${prefix}_params.scale_amount_contrast_enabled.z;
  let enabled = ${prefix}_params.scale_amount_contrast_enabled.w;
  let uv = dab_center_uv + document_offset_from_dab_center / scale;
  let sampled = textureSample(${prefix}_texture, ${prefix}_sampler, uv).r;
  let contrasted = clamp((sampled - 0.5) * (1.0 + contrast * 4.0) + 0.5, 0.0, 1.0);
  return clamp(mix(1.0, 1.0 - amount * (1.0 - contrasted), enabled), 0.0, 1.0);
}
`.trim();
}

/**
 * CPU mirror of the generated WGSL, intended for deterministic parity tests and readback gates.
 * Bytes are interpreted as the exact tightly packed decoded R8 payload; alpha and luminance assets
 * deliberately share this sampler because channel extraction happened before registry hydration.
 */
export function sampleStudioWebGpuR8GrainNativeCpu(
  plan: Readonly<StudioWebGpuR8GrainNativePlan>,
  decodedBytes: Uint8Array,
  documentX: number,
  documentY: number,
): number {
  const { width, height } = plan.source.asset;
  if (
    plan.kind !== "studio-webgpu-r8-grain-native-plan"
    || plan.revision !== STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION
    || plan.textureFormat !== "r8unorm"
    || plan.sampler !== "repeat-bilinear"
    || !exactPrivateBytes(decodedBytes)
    || decodedBytes.byteLength !== width * height
    || !finiteCoordinate(documentX)
    || !finiteCoordinate(documentY)
  ) {
    return 1;
  }
  const { anchorX, anchorY, phaseX, phaseY, scale, amount, contrast } = plan.parameters;
  const u = (documentX - anchorX) / scale + phaseX;
  const v = (documentY - anchorY) / scale + phaseY;
  const texelX = positiveModulo(u, 1) * width - 0.5;
  const texelY = positiveModulo(v, 1) * height - 0.5;
  const x0 = Math.floor(texelX);
  const y0 = Math.floor(texelY);
  const tx = texelX - x0;
  const ty = texelY - y0;
  const wrappedX0 = positiveModulo(x0, width);
  const wrappedY0 = positiveModulo(y0, height);
  const wrappedX1 = (wrappedX0 + 1) % width;
  const wrappedY1 = (wrappedY0 + 1) % height;
  const topLeft = decodedBytes[wrappedY0 * width + wrappedX0]! / 255;
  const topRight = decodedBytes[wrappedY0 * width + wrappedX1]! / 255;
  const bottomLeft = decodedBytes[wrappedY1 * width + wrappedX0]! / 255;
  const bottomRight = decodedBytes[wrappedY1 * width + wrappedX1]! / 255;
  const top = topLeft + (topRight - topLeft) * tx;
  const bottom = bottomLeft + (bottomRight - bottomLeft) * tx;
  const sampled = top + (bottom - top) * ty;
  const contrasted = Math.min(
    1,
    Math.max(0, (sampled - 0.5) * (1 + contrast * 4) + 0.5),
  );
  return Math.min(1, Math.max(0, 1 - amount * (1 - contrasted)));
}
