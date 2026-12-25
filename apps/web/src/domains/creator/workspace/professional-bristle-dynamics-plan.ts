import {
  parseStudioCanonicalBrushPlan,
  STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS,
} from "../brush/canonical-brush-plan";

import type { StudioCanonicalBrushPlan } from "../brush/canonical-brush-plan";

export const STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_VERSION = 1 as const;

export const STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS = Object.freeze({
  maxBristles: 512,
  maxStations: 65_536,
  maxDepositions: 262_144,
  maxIdentifierCharacters: 128,
  maxCoordinateAbsolute: STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxCoordinateAbsolute,
} as const);

export type StudioProfessionalBristleOrientation =
  | "stroke-direction"
  | "stylus-rotation"
  | "hybrid";

export interface StudioProfessionalBristleDynamicsPlan {
  readonly kind: "studio-professional-bristle-dynamics";
  readonly version: typeof STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_VERSION;
  readonly brushId: string;
  readonly seed: number;
  readonly bristleCount: number;
  /** Fraction of canonical brush diameter used by one bristle. */
  readonly bristleRadiusRatio: number;
  /** Fixed CSS-pixel feature diameter used when feature scaling is disabled. */
  readonly featureReferenceDiameter: number;
  /** Arc-length interval as a fraction of canonical brush diameter. */
  readonly spacingRatio: number;
  readonly spread: number;
  readonly fanning: number;
  readonly rigidity: number;
  readonly friction: number;
  /** Zero contacts the centre bristle only; PI makes the full head contact the surface. */
  readonly contactAngleRadians: number;
  readonly turnAmount: number;
  readonly softenEdge: number;
  readonly pressureSpread: number;
  readonly tiltSpread: number;
  readonly lengthVariation: number;
  readonly colorVariation: number;
  readonly orientation: StudioProfessionalBristleOrientation;
  readonly scaleFeatureWithBrushSize: boolean;
}

export interface StudioProfessionalBristleResolveOptions {
  readonly maximumStations?: number;
  readonly maximumDepositions?: number;
  readonly signal?: AbortSignal;
  readonly shouldCancel?: (progress: Readonly<{
    processedStations: number;
    emittedDepositions: number;
  }>) => boolean;
}

export interface StudioProfessionalBristleStation {
  readonly index: number;
  readonly distance: number;
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltMagnitude: number;
  readonly headingRadians: number;
  readonly diameter: number;
  readonly activeBristles: number;
}

export interface StudioProfessionalBristleDeposition {
  readonly stationIndex: number;
  readonly bristleIndex: number;
  readonly x: number;
  readonly y: number;
  /** Column-major unit-circle basis preserving affine scale, reflection and shear. */
  readonly localToDocument: readonly [number, number, number, number];
  /** Geometric-mean radius retained for UI diagnostics and budget estimates. */
  readonly radius: number;
  readonly opacity: number;
  /** Stable, zero-centred scalar for a later colour-variation provider. */
  readonly colorVariation: number;
  /** Stable, zero-centred scalar for diagnostics and later material loading. */
  readonly lengthVariation: number;
  readonly lateralOffset: number;
  readonly longitudinalOffset: number;
  readonly headingRadians: number;
}

export type StudioProfessionalBristleResolveResult =
  | Readonly<{
      status: "resolved";
      version: typeof STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_VERSION;
      strokeId: string;
      stations: readonly StudioProfessionalBristleStation[];
      depositions: readonly StudioProfessionalBristleDeposition[];
    }>
  | Readonly<{
      status: "rejected";
      reason:
        | "invalid-canonical-plan"
        | "invalid-dynamics-plan"
        | "invalid-options"
        | "station-limit-exceeded"
        | "deposition-limit-exceeded"
        | "numeric-overflow";
      path?: string;
    }>
  | Readonly<{
      status: "cancelled";
      processedStations: number;
      emittedDepositions: number;
    }>;

export type StudioProfessionalBristlePlanParseResult =
  | Readonly<{ ok: true; plan: StudioProfessionalBristleDynamicsPlan }>
  | Readonly<{ ok: false; path: string }>;

export interface InterpolatedSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly tangentX: number;
  readonly tangentY: number;
}

export interface BristleFeature {
  readonly index: number;
  readonly normalizedOffset: number;
  readonly radiusVariation: number;
  readonly lengthVariation: number;
  readonly colorVariation: number;
}

const UINT32_MAX = 0xffff_ffff;
const PLAN_KEYS = [
  "kind",
  "version",
  "brushId",
  "seed",
  "bristleCount",
  "bristleRadiusRatio",
  "featureReferenceDiameter",
  "spacingRatio",
  "spread",
  "fanning",
  "rigidity",
  "friction",
  "contactAngleRadians",
  "turnAmount",
  "softenEdge",
  "pressureSpread",
  "tiltSpread",
  "lengthVariation",
  "colorVariation",
  "orientation",
  "scaleFeatureWithBrushSize",
] as const;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function inRange(value: unknown, minimum: number, maximum: number): value is number {
  return finite(value) && value >= minimum && value <= maximum;
}

function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function uint32(value: unknown): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= UINT32_MAX;
}

function exactDataRecord(
  input: unknown,
  keys: readonly string[],
): Readonly<Record<string, unknown>> | null {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const actualKeys = Reflect.ownKeys(descriptors);
    if (
      actualKeys.length !== keys.length
      || actualKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) return null;
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (
        !descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, "value")
      ) return null;
      result[key] = descriptor.value;
    }
    return result;
  } catch {
    return null;
  }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export function parseStudioProfessionalBristleDynamicsPlan(
  input: unknown,
): StudioProfessionalBristlePlanParseResult {
  const value = exactDataRecord(input, PLAN_KEYS);
  if (!value) return Object.freeze({ ok: false, path: "$" });
  if (value.kind !== "studio-professional-bristle-dynamics") {
    return Object.freeze({ ok: false, path: "$.kind" });
  }
  if (value.version !== STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_VERSION) {
    return Object.freeze({ ok: false, path: "$.version" });
  }
  if (
    typeof value.brushId !== "string"
    || value.brushId.length < 1
    || value.brushId.length > STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS
      .maxIdentifierCharacters
  ) return Object.freeze({ ok: false, path: "$.brushId" });
  if (!uint32(value.seed)) return Object.freeze({ ok: false, path: "$.seed" });
  if (
    !positiveSafeInteger(value.bristleCount)
    || value.bristleCount > STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS.maxBristles
  ) return Object.freeze({ ok: false, path: "$.bristleCount" });
  const ranges = [
    ["bristleRadiusRatio", value.bristleRadiusRatio, 0.000_25, 0.5],
    [
      "featureReferenceDiameter",
      value.featureReferenceDiameter,
      0.01,
      STUDIO_CANONICAL_BRUSH_PLAN_BUDGETS.maxBrushSize,
    ],
    ["spacingRatio", value.spacingRatio, 0.000_5, 4],
    ["spread", value.spread, 0, 1],
    ["fanning", value.fanning, 0, 1],
    ["rigidity", value.rigidity, 0, 1],
    ["friction", value.friction, 0, 1],
    ["contactAngleRadians", value.contactAngleRadians, 0, Math.PI],
    ["turnAmount", value.turnAmount, 0, 4],
    ["softenEdge", value.softenEdge, 0, 1],
    ["pressureSpread", value.pressureSpread, 0, 2],
    ["tiltSpread", value.tiltSpread, 0, 2],
    ["lengthVariation", value.lengthVariation, 0, 1],
    ["colorVariation", value.colorVariation, 0, 1],
  ] as const;
  for (const [field, candidate, minimum, maximum] of ranges) {
    if (!inRange(candidate, minimum, maximum)) {
      return Object.freeze({ ok: false, path: `$.${field}` });
    }
  }
  if (
    value.orientation !== "stroke-direction"
    && value.orientation !== "stylus-rotation"
    && value.orientation !== "hybrid"
  ) return Object.freeze({ ok: false, path: "$.orientation" });
  if (typeof value.scaleFeatureWithBrushSize !== "boolean") {
    return Object.freeze({ ok: false, path: "$.scaleFeatureWithBrushSize" });
  }
  return Object.freeze({
    ok: true,
    plan: deepFreeze({
      kind: value.kind,
      version: value.version,
      brushId: value.brushId,
      seed: value.seed,
      bristleCount: value.bristleCount,
      bristleRadiusRatio: value.bristleRadiusRatio as number,
      featureReferenceDiameter: value.featureReferenceDiameter as number,
      spacingRatio: value.spacingRatio as number,
      spread: value.spread as number,
      fanning: value.fanning as number,
      rigidity: value.rigidity as number,
      friction: value.friction as number,
      contactAngleRadians: value.contactAngleRadians as number,
      turnAmount: value.turnAmount as number,
      softenEdge: value.softenEdge as number,
      pressureSpread: value.pressureSpread as number,
      tiltSpread: value.tiltSpread as number,
      lengthVariation: value.lengthVariation as number,
      colorVariation: value.colorVariation as number,
      orientation: value.orientation,
      scaleFeatureWithBrushSize: value.scaleFeatureWithBrushSize,
    } satisfies StudioProfessionalBristleDynamicsPlan),
  });
}

function canonicalEpochs(input: unknown): Readonly<{
  sessionEpoch: number;
  strokeEpoch: number;
  commandSequence: number;
}> | null {
  const value = exactDataRecord(input, [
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
    !value
    || !positiveSafeInteger(value.sessionEpoch)
    || !positiveSafeInteger(value.strokeEpoch)
    || !positiveSafeInteger(value.commandSequence)
  ) return null;
  return Object.freeze({
    sessionEpoch: value.sessionEpoch,
    strokeEpoch: value.strokeEpoch,
    commandSequence: value.commandSequence,
  });
}

export function parseCanonical(input: unknown): StudioCanonicalBrushPlan | null {
  const epochs = canonicalEpochs(input);
  if (!epochs) return null;
  const parsed = parseStudioCanonicalBrushPlan(input, {
    sessionEpoch: epochs.sessionEpoch,
    strokeEpoch: epochs.strokeEpoch,
    lastAcceptedCommandSequence: epochs.commandSequence - 1,
  });
  return parsed.ok ? parsed.value.plan : null;
}

export function parseOptions(input: StudioProfessionalBristleResolveOptions): Readonly<{
  maximumStations: number;
  maximumDepositions: number;
  signal: AbortSignal | undefined;
  shouldCancel: StudioProfessionalBristleResolveOptions["shouldCancel"];
}> | null {
  const allowed = ["maximumStations", "maximumDepositions", "signal", "shouldCancel"] as const;
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const descriptors = Object.getOwnPropertyDescriptors(input);
    const keys = Reflect.ownKeys(descriptors);
    if (
      keys.some((key) => (
        typeof key !== "string"
        || !(allowed as readonly string[]).includes(key)
      ))
    ) return null;
    const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of keys as string[]) {
      const descriptor = descriptors[key];
      if (
        !descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, "value")
      ) return null;
      values[key] = descriptor.value;
    }
    const maximumStations = values.maximumStations
      ?? STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS.maxStations;
    const maximumDepositions = values.maximumDepositions
      ?? STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS.maxDepositions;
    if (
      !positiveSafeInteger(maximumStations)
      || maximumStations > STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS.maxStations
      || !positiveSafeInteger(maximumDepositions)
      || maximumDepositions > STUDIO_PROFESSIONAL_BRISTLE_DYNAMICS_BUDGETS.maxDepositions
      || (
        values.shouldCancel !== undefined
        && typeof values.shouldCancel !== "function"
      )
      || (
        values.signal !== undefined
        && (
          typeof AbortSignal === "undefined"
          || !(values.signal instanceof AbortSignal)
        )
      )
    ) return null;
    return Object.freeze({
      maximumStations,
      maximumDepositions,
      signal: values.signal as AbortSignal | undefined,
      shouldCancel: values.shouldCancel as StudioProfessionalBristleResolveOptions[
      "shouldCancel"
      ],
    });
  } catch {
    return null;
  }
}
