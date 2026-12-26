import {
  STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS,
  STUDIO_CANONICAL_BRUSH_PLAN_VERSION,
} from "../brush/canonical-brush-plan";
import type { StudioCanonicalBrushPlan } from "../brush/canonical-brush-plan";

const UINT32_MAX = 0xffff_ffff;
const TAU = Math.PI * 2;

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function inRange(value: unknown, minimum: number, maximum: number): value is number {
  return finite(value) && value >= minimum && value <= maximum;
}

export function unsignedSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function positiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function uint32(value: unknown): value is number {
  return unsignedSafeInteger(value) && (value as number) <= UINT32_MAX;
}

export function gpuNumber(value: number): number | null {
  const rounded = Math.fround(value);
  if (!Number.isFinite(value) || !Number.isFinite(rounded)) return null;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

type StrictRecord = Readonly<Record<string, unknown>>;

function strictFrozenRecord(
  input: unknown,
  expectedKeys: readonly string[],
): StrictRecord | null {
  try {
    if (
      typeof input !== "object"
      || input === null
      || Array.isArray(input)
      || !Object.isFrozen(input)
    ) return null;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return null;
    if (Object.getOwnPropertySymbols(input).length !== 0) return null;
    const descriptors = Object.getOwnPropertyDescriptors(input) as unknown as Record<
      string,
      PropertyDescriptor
    >;
    const actualKeys = Object.keys(descriptors);
    if (
      actualKeys.length !== expectedKeys.length
      || actualKeys.some((key) => !expectedKeys.includes(key))
    ) return null;
    const result: Record<string, unknown> = {};
    for (const key of expectedKeys) {
      const descriptor = descriptors[key];
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return null;
      result[key] = descriptor.value;
    }
    return result;
  } catch {
    return null;
  }
}

function strictFrozenArray(input: unknown, maximumLength: number): readonly unknown[] | null {
  try {
    if (
      !Array.isArray(input)
      || !Object.isFrozen(input)
      || Object.getPrototypeOf(input) !== Array.prototype
      || input.length > maximumLength
      || Object.getOwnPropertySymbols(input).length !== 0
    ) return null;
    const descriptors = Object.getOwnPropertyDescriptors(input) as unknown as Record<
      string,
      PropertyDescriptor
    >;
    if (
      Object.keys(descriptors).some(
        (key) => key !== "length" && !/^(0|[1-9]\d*)$/.test(key),
      )
    ) return null;
    const result: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return null;
      result.push(descriptor.value);
    }
    return result;
  } catch {
    return null;
  }
}

function identifier(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxIdentifierCharacters;
}

function contentHash(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= 12
    && value.length <= 128
    && /^[A-Za-z0-9:+_-]+$/.test(value);
}

function validResponseCurve(input: unknown): boolean {
  const curve = strictFrozenRecord(input, ["minimum", "maximum", "exponent"]);
  return curve !== null
    && inRange(curve.minimum, 0, 4)
    && inRange(curve.maximum, 0, 4)
    && curve.maximum >= curve.minimum
    && inRange(curve.exponent, 0.01, 16);
}

function validPressure(input: unknown): boolean {
  const pressure = strictFrozenRecord(input, ["size", "opacity", "flow"]);
  return pressure !== null
    && validResponseCurve(pressure.size)
    && validResponseCurve(pressure.opacity)
    && validResponseCurve(pressure.flow);
}

function validTip(input: unknown): boolean {
  const analytic = strictFrozenRecord(input, ["kind", "shape", "edgeSoftness"]);
  if (analytic?.kind === "analytic") {
    return (
      analytic.shape === "round"
      || analytic.shape === "ellipse"
      || analytic.shape === "square"
    ) && inRange(analytic.edgeSoftness, 0, 1);
  }
  const texture = strictFrozenRecord(
    input,
    ["kind", "assetId", "contentHash", "channel", "width", "height"],
  );
  return texture?.kind === "texture"
    && identifier(texture.assetId)
    && contentHash(texture.contentHash)
    && (texture.channel === "alpha" || texture.channel === "luminance")
    && positiveSafeInteger(texture.width)
    && texture.width <= STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxTextureDimension
    && positiveSafeInteger(texture.height)
    && texture.height <= STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxTextureDimension;
}

function validGrain(input: unknown): boolean {
  if (input === null) return true;
  const grain = strictFrozenRecord(input, [
    "kind",
    "assetId",
    "contentHash",
    "space",
    "scale",
    "depth",
    "contrast",
    "seed",
  ]);
  if (!grain) return false;
  const validIdentity = grain.kind === "texture"
    ? identifier(grain.assetId) && contentHash(grain.contentHash)
    : grain.kind === "procedural-noise"
      && grain.assetId === null
      && grain.contentHash === null;
  return validIdentity
    && (grain.space === "document" || grain.space === "stroke")
    && inRange(grain.scale, 0.01, 65_536)
    && inRange(grain.depth, 0, 1)
    && inRange(grain.contrast, 0, 1)
    && uint32(grain.seed);
}

const WET_MEDIA_KEYS = [
  "model",
  "fieldScale",
  "fixedRateHz",
  "simulationSteps",
  "absorption",
  "bleed",
  "dryingRate",
  "edgeDarkening",
  "fixationRate",
  "granulation",
  "paperRoughness",
  "pigmentLoad",
  "waterLoad",
  "wetnessLoad",
] as const;

function validWetMedia(input: unknown): boolean {
  if (input === null) return true;
  const wet = strictFrozenRecord(input, WET_MEDIA_KEYS);
  return wet !== null
    && wet.model === "pigment-water-v1"
    && positiveSafeInteger(wet.fieldScale)
    && wet.fieldScale <= STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxWetFieldScale
    && inRange(wet.fixedRateHz, 1, 2_000)
    && positiveSafeInteger(wet.simulationSteps)
    && wet.simulationSteps <= STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxWetSimulationSteps
    && WET_MEDIA_KEYS.slice(4).every((key) => inRange(wet[key], 0, 4));
}

function validRecipe(input: unknown): boolean {
  const recipe = strictFrozenRecord(input, [
    "version",
    "brushId",
    "engine",
    "material",
    "tip",
    "size",
    "flow",
    "hardness",
    "spacingRatio",
    "scatter",
    "angleRadians",
    "roundness",
    "pressure",
    "grain",
    "wetMedia",
  ]);
  if (!recipe) return false;
  const scatter = strictFrozenRecord(recipe.scatter, ["radiusRatio", "distribution"]);
  const wetRelationship =
    (recipe.engine === "wet-media-v1") === (recipe.wetMedia !== null)
    && (recipe.wetMedia === null || recipe.material === "pigment");
  return recipe.version === 1
    && identifier(recipe.brushId)
    && (recipe.engine === "dab-v1" || recipe.engine === "wet-media-v1")
    && (
      recipe.material === "ink"
      || recipe.material === "graphite"
      || recipe.material === "marker"
      || recipe.material === "air"
      || recipe.material === "pigment"
      || recipe.material === "eraser"
    )
    && validTip(recipe.tip)
    && inRange(recipe.size, 0.01, STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxBrushSize)
    && inRange(recipe.flow, 0, 1)
    && inRange(recipe.hardness, 0, 1)
    && inRange(
      recipe.spacingRatio,
      0.001,
      STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxSpacingRatio,
    )
    && scatter !== null
    && inRange(
      scatter.radiusRatio,
      0,
      STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxScatterRatio,
    )
    && scatter.distribution === "uniform-disk"
    && inRange(recipe.angleRadians, -TAU, TAU)
    && inRange(recipe.roundness, 0.01, 1)
    && validPressure(recipe.pressure)
    && validGrain(recipe.grain)
    && validWetMedia(recipe.wetMedia)
    && wetRelationship;
}

function validSource(input: unknown): boolean {
  const source = strictFrozenRecord(input, [
    "encoding",
    "firstSequence",
    "lastSequence",
    "samples",
  ]);
  if (
    !source
    || source.encoding !== "accepted-authoritative-samples-v1"
    || !unsignedSafeInteger(source.firstSequence)
    || !unsignedSafeInteger(source.lastSequence)
  ) return false;
  const samples = strictFrozenArray(
    source.samples,
    STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxSamples,
  );
  if (!samples || samples.length === 0) return false;
  let previousSequence = -1;
  let previousTime = -1;
  for (const inputSample of samples) {
    const sample = strictFrozenRecord(inputSample, [
      "sequence",
      "x",
      "y",
      "pressure",
      "tangentialPressure",
      "tiltX",
      "tiltY",
      "twist",
      "timeMilliseconds",
      "pointerId",
      "flags",
    ]);
    if (
      !sample
      || !unsignedSafeInteger(sample.sequence)
      || sample.sequence <= previousSequence
      || !inRange(
        sample.x,
        -STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
        STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
      )
      || !inRange(
        sample.y,
        -STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
        STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
      )
      || !inRange(sample.pressure, 0, 1)
      || !inRange(sample.tangentialPressure, -1, 1)
      || !inRange(sample.tiltX, -90, 90)
      || !inRange(sample.tiltY, -90, 90)
      || !inRange(sample.twist, 0, 360 - Number.EPSILON)
      || !inRange(
        sample.timeMilliseconds,
        0,
        STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxTimeMilliseconds,
      )
      || sample.timeMilliseconds < previousTime
      || !unsignedSafeInteger(sample.pointerId)
      || !uint32(sample.flags)
    ) return false;
    previousSequence = sample.sequence;
    previousTime = sample.timeMilliseconds;
  }
  const first = strictFrozenRecord(samples[0], [
    "sequence",
    "x",
    "y",
    "pressure",
    "tangentialPressure",
    "tiltX",
    "tiltY",
    "twist",
    "timeMilliseconds",
    "pointerId",
    "flags",
  ]);
  const last = strictFrozenRecord(samples.at(-1), [
    "sequence",
    "x",
    "y",
    "pressure",
    "tangentialPressure",
    "tiltX",
    "tiltY",
    "twist",
    "timeMilliseconds",
    "pointerId",
    "flags",
  ]);
  return first?.sequence === source.firstSequence && last?.sequence === source.lastSequence;
}

/**
 * The candidate parser's `role` field is intentionally absent from the durable plan, so this
 * lowering boundary performs a complete descriptor-based validation of that durable schema. It
 * requires the parser's deep-frozen authority shape, rejects unknown fields and accessors without
 * invoking them, and validates every recipe field even when a specialist backend would consume it.
 */
export function isValidatedCanonicalPlan(input: StudioCanonicalBrushPlan): boolean {
  const plan = strictFrozenRecord(input, [
    "kind",
    "version",
    "sessionEpoch",
    "strokeEpoch",
    "commandSequence",
    "strokeId",
    "seed",
    "coordinateSpace",
    "transform",
    "color",
    "composite",
    "recipe",
    "source",
  ]);
  if (
    !plan
    || plan.kind !== "studio-canonical-brush-plan"
    || plan.version !== STUDIO_CANONICAL_BRUSH_PLAN_VERSION
    || !positiveSafeInteger(plan.sessionEpoch)
    || !positiveSafeInteger(plan.strokeEpoch)
    || !positiveSafeInteger(plan.commandSequence)
    || !identifier(plan.strokeId)
    || !uint32(plan.seed)
    || plan.coordinateSpace !== "document-css-px"
  ) return false;
  const transform = strictFrozenRecord(plan.transform, [
    "encoding",
    "m11",
    "m12",
    "m21",
    "m22",
    "translateX",
    "translateY",
  ]);
  if (
    !transform
    || transform.encoding !== "affine-f64-v1"
    || ![
      transform.m11,
      transform.m12,
      transform.m21,
      transform.m22,
      transform.translateX,
      transform.translateY,
    ].every((value) => inRange(
      value,
      -STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
      STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
    ))
  ) return false;
  const determinant =
    (transform.m11 as number) * (transform.m22 as number)
      - (transform.m12 as number) * (transform.m21 as number);
  if (!finite(determinant) || Math.abs(determinant) < 1e-12) return false;

  const color = strictFrozenRecord(plan.color, ["space", "alphaMode", "components"]);
  const components = color
    ? strictFrozenArray(color.components, 4)
    : null;
  if (
    !color
    || (color.space !== "linear-srgb" && color.space !== "linear-display-p3")
    || color.alphaMode !== "straight"
    || !components
    || components.length !== 4
    || !components.every((component) => inRange(component, 0, 1))
  ) return false;

  const composite = strictFrozenRecord(
    plan.composite,
    ["porterDuff", "blendMode", "opacity"],
  );
  if (
    !composite
    || (
      composite.porterDuff !== "source-over"
      && composite.porterDuff !== "destination-out"
    )
    || (
      composite.blendMode !== "normal"
      && composite.blendMode !== "multiply"
      && composite.blendMode !== "screen"
      && composite.blendMode !== "overlay"
      && composite.blendMode !== "darken"
      && composite.blendMode !== "lighten"
    )
    || (composite.porterDuff === "destination-out" && composite.blendMode !== "normal")
    || !inRange(composite.opacity, 0, 1)
  ) return false;
  return validRecipe(plan.recipe) && validSource(plan.source);
}
