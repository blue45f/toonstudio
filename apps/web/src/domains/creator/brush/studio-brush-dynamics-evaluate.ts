/**
 * Zero-allocation property and dab-recipe evaluator for normalized brush dynamics.
 *
 * Extracted from `studio-brush-dynamics-normalize` to keep normalization and hot-loop per-dab
 * recipe evaluation separated under the 800-line module boundary with zero circular dependencies.
 */

import {
  MAX_POINTER_SPEED,
  type NormalizedStudioBrushDynamicsProperty,
  type NormalizedStudioBrushDynamicsSample,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioBrushDynamicsRecipe,
  type StudioBrushDynamicsSample,
  type StudioBrushDynamicsSettings,
  type StudioBrushDynamicsSource,
} from "./studio-brush-dynamics-types";

const MAX_UINT32 = 0xffff_ffff;
const TAU = Math.PI * 2;
const STROKE_RANDOM_SALT = 0x1f83_d9ab;

const PROPERTY_SALTS = {
  width: 0x91e1_0da5,
  opacity: 0x6a09_e667,
  flow: 0xbb67_ae85,
  spacing: 0x3c6e_f372,
  scatter: 0xa54f_f53a,
  angle: 0x510e_527f,
  roundness: 0x9b05_688c,
} as const;

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function normalizeSignedDegrees(value: number): number {
  const wrapped = ((value + 180) % 360 + 360) % 360;
  return wrapped - 180;
}

function normalizedAngle(value: number): number {
  return ((value % 360) + 360) % 360 / 360;
}

function uint32(value: unknown, fallback: number): number {
  return Math.trunc(clamp(finiteNumber(value, fallback), 0, MAX_UINT32));
}

/** Normalizes browser/serialized pointer data without mutating the source object. */
export function normalizeStudioBrushDynamicsSample(
  sample?: StudioBrushDynamicsSample | null,
  options?: Pick<StudioBrushDynamicsSettings, "fallbackPressure" | "maxSpeed"> | null,
): NormalizedStudioBrushDynamicsSample {
  const fallbackPressure = clamp01(finiteNumber(options?.fallbackPressure, 0.5));
  const maxSpeed = clamp(finiteNumber(options?.maxSpeed, 1.6), 0.01, MAX_POINTER_SPEED);
  const pressure = clamp01(finiteNumber(sample?.pressure, fallbackPressure));
  const tangentialPressure = clamp(finiteNumber(sample?.tangentialPressure, 0), -1, 1);
  const speed = clamp(finiteNumber(sample?.speed, 0), 0, MAX_POINTER_SPEED);
  const rawTiltX = clamp(finiteNumber(sample?.tiltX, 0), -90, 90);
  const rawTiltY = clamp(finiteNumber(sample?.tiltY, 0), -90, 90);
  const rawAltitude = sample?.altitudeAngle;
  const hasSphericalAltitude = typeof rawAltitude === "number" && Number.isFinite(rawAltitude);
  const altitudeRad = hasSphericalAltitude ? clamp(rawAltitude, 0, Math.PI / 2) : Math.PI / 2;
  const sphericalMagnitude = hasSphericalAltitude ? clamp01(1 - altitudeRad / (Math.PI / 2)) : 0;
  // Prefer continuous Pointer Events Level 3 spherical angles (Apple Pencil) when tilted, while
  // preserving explicit planar tiltX/tiltY if a caller left altitudeAngle at the perpendicular default.
  const useSphericalTilt =
    hasSphericalAltitude && (sphericalMagnitude > Number.EPSILON || (rawTiltX === 0 && rawTiltY === 0));
  let tiltX = rawTiltX;
  let tiltY = rawTiltY;
  let tiltMagnitude = clamp01(Math.sqrt(rawTiltX * rawTiltX + rawTiltY * rawTiltY) / 90);
  let hasTilt = tiltMagnitude > Number.EPSILON;
  let tiltAzimuth = hasTilt ? normalizeSignedDegrees(Math.atan2(rawTiltY, rawTiltX) * 180 / Math.PI) : 0;
  if (useSphericalTilt) {
    tiltMagnitude = sphericalMagnitude;
    hasTilt = tiltMagnitude > Number.EPSILON;
    if (hasTilt) {
      const rawAzimuth = sample?.azimuthAngle;
      const azimuthRad = typeof rawAzimuth === "number" && Number.isFinite(rawAzimuth)
        ? rawAzimuth
        : (rawTiltX !== 0 || rawTiltY !== 0 ? Math.atan2(rawTiltY, rawTiltX) : 0);
      const cosAlt = Math.cos(altitudeRad);
      const sinAlt = Math.sin(altitudeRad);
      const rawCosAz = Math.cos(azimuthRad);
      const rawSinAz = Math.sin(azimuthRad);
      const cosAz = Math.abs(rawCosAz) < 1e-9 ? 0 : rawCosAz;
      const sinAz = Math.abs(rawSinAz) < 1e-9 ? 0 : rawSinAz;
      tiltX = clamp(Math.atan2(cosAz * cosAlt, sinAlt) * 180 / Math.PI, -90, 90);
      tiltY = clamp(Math.atan2(sinAz * cosAlt, sinAlt) * 180 / Math.PI, -90, 90);
      tiltAzimuth = normalizeSignedDegrees(azimuthRad * 180 / Math.PI);
    } else {
      tiltX = 0;
      tiltY = 0;
      tiltAzimuth = 0;
    }
  }
  const rawDirection = finiteNumber(sample?.direction, Number.NaN);
  const hasDirection = Number.isFinite(rawDirection);

  return {
    pressure,
    tangentialPressure,
    tangentialPressureNormalized: (tangentialPressure + 1) / 2,
    speed,
    speedNormalized: clamp01(speed / maxSpeed),
    tiltX,
    tiltY,
    tiltMagnitude,
    tiltAzimuth,
    twist: clamp(finiteNumber(sample?.twist, 0), 0, 359),
    direction: hasDirection ? normalizeSignedDegrees(rawDirection) : 0,
    hasTilt,
    hasDirection,
    stampIndex: uint32(sample?.stampIndex, 0),
  };
}

function sourceIsActive(
  source: Exclude<StudioBrushDynamicsSource, "stroke-random">,
  sample: NormalizedStudioBrushDynamicsSample,
): boolean {
  if (source === "tilt-azimuth") return sample.hasTilt;
  if (source === "direction") return sample.hasDirection;
  return true;
}

function sourceScalarValue(
  source: Exclude<StudioBrushDynamicsSource, "stroke-random">,
  sample: NormalizedStudioBrushDynamicsSample,
): number {
  switch (source) {
    case "pressure": return sample.pressure;
    case "tangential-pressure": return sample.tangentialPressureNormalized;
    case "speed": return sample.speedNormalized;
    case "tilt":
    case "tilt-magnitude": return sample.tiltMagnitude;
    case "tilt-azimuth": return normalizedAngle(sample.tiltAzimuth);
    case "twist": return sample.twist / 360;
    case "direction": return normalizedAngle(sample.direction);
  }
}

/** Stable unsigned hash converted to [0, 1); intentionally independent of Math.random. */
function seededUnit(seed: number, stampIndex: number, salt: number): number {
  let value = (seed ^ Math.imul((stampIndex + 1) >>> 0, 0x9e37_79b1) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / 0x1_0000_0000;
}

function resolvePropertyFast(
  property: NormalizedStudioBrushDynamicsProperty,
  propertySalt: number,
  isAngle: boolean,
  sample: NormalizedStudioBrushDynamicsSample,
  seed: number,
): number {
  let value = property.base;
  const mappings = property.mappings;
  if (mappings.length === 0 && property.jitter === null) {
    if (!Number.isFinite(value)) value = property.base;
    if (isAngle) value = normalizeSignedDegrees(value);
    return clamp(value, property.min, property.max);
  }
  for (let mIdx = 0; mIdx < mappings.length; mIdx += 1) {
    const mapping = mappings[mIdx]!;
    const source = mapping.source;
    const active = source === "stroke-random" || sourceIsActive(source, sample);
    if (!active || mapping.amount <= 0) continue;
    const inputValue = source === "stroke-random"
      ? seededUnit(seed, 0, STROKE_RANDOM_SALT ^ propertySalt)
      : sourceScalarValue(source, sample);
    const clampedLinear = clamp01(mapping.invert ? 1 - inputValue : inputValue);
    const response = mapping.curveMode === "bezier" && mapping.curveLUT
      ? mapping.curveLUT[Math.round(clampedLinear * 255)]!
      : mapping.curve === 1
        ? clampedLinear
        : Math.pow(clampedLinear, mapping.curve);
    const target = mapping.from + (mapping.to - mapping.from) * response;
    if (mapping.mode === "multiply") value *= 1 + (target - 1) * mapping.amount;
    else value += target * mapping.amount;
  }
  if (property.jitter) {
    const signedRandom = seededUnit(seed, sample.stampIndex, propertySalt) * 2 - 1;
    if (property.jitter.mode === "multiply") value *= 1 + signedRandom * property.jitter.amount;
    else value += signedRandom * property.jitter.amount;
  }
  if (!Number.isFinite(value)) value = property.base;
  if (isAngle) value = normalizeSignedDegrees(value);
  return clamp(value, property.min, property.max);
}

const RATIO_SCRATCH_PROPERTY: {
  base: number;
  min: number;
  max: number;
  mappings: NormalizedStudioBrushDynamicsProperty["mappings"];
  jitter: NormalizedStudioBrushDynamicsProperty["jitter"];
} = { base: 0, min: 0, max: 0, mappings: [], jitter: null };

function ratioRebasedProperty(
  property: NormalizedStudioBrushDynamicsProperty,
  tipWidth: number,
  ratio: number,
): NormalizedStudioBrushDynamicsProperty {
  RATIO_SCRATCH_PROPERTY.base = clamp(tipWidth * ratio, property.min, property.max);
  RATIO_SCRATCH_PROPERTY.min = property.min;
  RATIO_SCRATCH_PROPERTY.max = property.max;
  RATIO_SCRATCH_PROPERTY.mappings = property.mappings;
  RATIO_SCRATCH_PROPERTY.jitter = property.jitter;
  return RATIO_SCRATCH_PROPERTY;
}

export interface MutableStudioBrushDynamicsRecipe {
  size: number;
  width: number;
  opacity: number;
  flow: number;
  spacing: number;
  scatter: number;
  scatterOffsetX: number;
  scatterOffsetY: number;
  scatterAngle: number;
  angle: number;
  roundness: number;
}

function writeNormalizedStudioBrushDynamicsInto(
  sample: NormalizedStudioBrushDynamicsSample,
  settings: NormalizedStudioBrushDynamicsSettings,
  out: MutableStudioBrushDynamicsRecipe,
): MutableStudioBrushDynamicsRecipe {
  const seed = settings.seed;
  const width = resolvePropertyFast(settings.width, PROPERTY_SALTS.width, false, sample, seed);
  const opacity = resolvePropertyFast(settings.opacity, PROPERTY_SALTS.opacity, false, sample, seed);
  const flow = resolvePropertyFast(settings.flow, PROPERTY_SALTS.flow, false, sample, seed);
  const spacing = settings.spacingRatio !== null && settings.spacing.mappings.length === 0 && settings.spacing.jitter === null
    ? clamp(width * settings.spacingRatio, settings.spacing.min, settings.spacing.max)
    : resolvePropertyFast(
        settings.spacingRatio !== null ? ratioRebasedProperty(settings.spacing, width, settings.spacingRatio) : settings.spacing,
        PROPERTY_SALTS.spacing, false, sample, seed,
      );
  const scatterZero =
    settings.scatter.mappings.length === 0 && settings.scatter.jitter === null && settings.scatter.min <= 0
    && (settings.scatterRatio !== null ? settings.scatterRatio <= 0 : settings.scatter.base <= 0);
  const scatter = scatterZero
    ? 0
    : resolvePropertyFast(
        settings.scatterRatio !== null ? ratioRebasedProperty(settings.scatter, width, settings.scatterRatio) : settings.scatter,
        PROPERTY_SALTS.scatter, false, sample, seed,
      );
  const angle = resolvePropertyFast(settings.angle, PROPERTY_SALTS.angle, true, sample, seed);
  const roundness = resolvePropertyFast(settings.roundness, PROPERTY_SALTS.roundness, false, sample, seed);
  out.size = width;
  out.width = width;
  out.opacity = opacity;
  out.flow = flow;
  out.spacing = spacing;
  out.angle = angle;
  out.roundness = roundness;
  if (scatter <= 0) {
    out.scatter = 0;
    out.scatterOffsetX = 0;
    out.scatterOffsetY = 0;
    out.scatterAngle = 0;
    return out;
  }
  const scatterAngleRadians = seededUnit(seed, sample.stampIndex, 0x243f_6a88) * TAU;
  const scatterDistance = Math.sqrt(seededUnit(seed, sample.stampIndex, 0x85a3_08d3)) * scatter;
  out.scatter = scatter;
  out.scatterOffsetX = Math.cos(scatterAngleRadians) * scatterDistance;
  out.scatterOffsetY = Math.sin(scatterAngleRadians) * scatterDistance;
  out.scatterAngle = normalizeSignedDegrees(scatterAngleRadians * 180 / Math.PI);
  return out;
}

const NORMALIZED_SAMPLE_SCRATCH = {
  pressure: 0.5,
  tangentialPressure: 0,
  tangentialPressureNormalized: 0.5,
  speed: 0,
  speedNormalized: 0,
  tiltX: 0,
  tiltY: 0,
  tiltMagnitude: 0,
  tiltAzimuth: 0,
  twist: 0,
  direction: 0,
  hasTilt: false,
  hasDirection: false,
  stampIndex: 0,
};

/** Zero-allocation fast path for causal walkers that consume `out` synchronously per dab. */
export function resolveStudioBrushDynamicsForCausalSampleInto(
  pressureInput: number,
  tangentialPressureInput: number,
  speedInput: number,
  tiltXInput: number,
  tiltYInput: number,
  twistInput: number,
  directionInput: number,
  stampIndexInput: number,
  settings: NormalizedStudioBrushDynamicsSettings,
  out: MutableStudioBrushDynamicsRecipe,
): MutableStudioBrushDynamicsRecipe {
  const maxSpeed = clamp(finiteNumber(settings.maxSpeed, 1.6), 0.01, MAX_POINTER_SPEED);
  const pressure = clamp01(finiteNumber(pressureInput, clamp01(finiteNumber(settings.fallbackPressure, 0.5))));
  const tangentialPressure = clamp(finiteNumber(tangentialPressureInput, 0), -1, 1);
  const speed = clamp(finiteNumber(speedInput, 0), 0, MAX_POINTER_SPEED);
  const tiltX = clamp(finiteNumber(tiltXInput, 0), -90, 90);
  const tiltY = clamp(finiteNumber(tiltYInput, 0), -90, 90);
  let tiltMagnitude = 0;
  let hasTilt = false;
  let tiltAzimuth = 0;
  if (tiltX !== 0 || tiltY !== 0) {
    tiltMagnitude = clamp01(Math.sqrt(tiltX * tiltX + tiltY * tiltY) / 90);
    hasTilt = tiltMagnitude > Number.EPSILON;
    if (hasTilt) tiltAzimuth = normalizeSignedDegrees(Math.atan2(tiltY, tiltX) * 180 / Math.PI);
  }
  const hasDirection = Number.isFinite(directionInput);
  NORMALIZED_SAMPLE_SCRATCH.pressure = pressure;
  NORMALIZED_SAMPLE_SCRATCH.tangentialPressure = tangentialPressure;
  NORMALIZED_SAMPLE_SCRATCH.tangentialPressureNormalized = (tangentialPressure + 1) / 2;
  NORMALIZED_SAMPLE_SCRATCH.speed = speed;
  NORMALIZED_SAMPLE_SCRATCH.speedNormalized = clamp01(speed / maxSpeed);
  NORMALIZED_SAMPLE_SCRATCH.tiltX = tiltX;
  NORMALIZED_SAMPLE_SCRATCH.tiltY = tiltY;
  NORMALIZED_SAMPLE_SCRATCH.tiltMagnitude = tiltMagnitude;
  NORMALIZED_SAMPLE_SCRATCH.tiltAzimuth = tiltAzimuth;
  NORMALIZED_SAMPLE_SCRATCH.twist = clamp(finiteNumber(twistInput, 0), 0, 359);
  NORMALIZED_SAMPLE_SCRATCH.direction = hasDirection ? normalizeSignedDegrees(directionInput) : 0;
  NORMALIZED_SAMPLE_SCRATCH.hasTilt = hasTilt;
  NORMALIZED_SAMPLE_SCRATCH.hasDirection = hasDirection;
  NORMALIZED_SAMPLE_SCRATCH.stampIndex = uint32(stampIndexInput, 0);
  return writeNormalizedStudioBrushDynamicsInto(NORMALIZED_SAMPLE_SCRATCH, settings, out);
}

export function resolveNormalizedStudioBrushDynamics(
  sample: NormalizedStudioBrushDynamicsSample,
  settings: NormalizedStudioBrushDynamicsSettings,
): StudioBrushDynamicsRecipe {
  return writeNormalizedStudioBrushDynamicsInto(sample, settings, {
    size: 0,
    width: 0,
    opacity: 0,
    flow: 0,
    spacing: 0,
    scatter: 0,
    scatterOffsetX: 0,
    scatterOffsetY: 0,
    scatterAngle: 0,
    angle: 0,
    roundness: 0,
  });
}

export function resolveStudioBrushDynamicsForNormalizedSettings(
  sample: StudioBrushDynamicsSample | null | undefined,
  settings: NormalizedStudioBrushDynamicsSettings,
): StudioBrushDynamicsRecipe {
  return resolveNormalizedStudioBrushDynamics(
    normalizeStudioBrushDynamicsSample(sample, settings),
    settings,
  );
}
