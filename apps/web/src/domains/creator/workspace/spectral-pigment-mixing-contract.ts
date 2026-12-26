/**
 * Clean-room spectral pigment mixing contract constants, types, errors, and
 * scalar validation helpers.
 */

export const STUDIO_SPECTRAL_PIGMENT_RECIPE_VERSION = 1 as const;
export const STUDIO_SPECTRAL_PIGMENT_PROVIDER_REVISION = 1 as const;
export const STUDIO_SPECTRAL_PIGMENT_RECEIPT_VERSION = 1 as const;
export const STUDIO_SPECTRAL_PIGMENT_SAMPLE_COUNT = 31 as const;
export const STUDIO_SPECTRAL_PIGMENT_MIN_WAVELENGTH_NM = 400 as const;
export const STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM = 10 as const;
export const STUDIO_SPECTRAL_PIGMENT_COLOR_CONTRACT =
  "scene-linear-srgb-unbounded" as const;
export const STUDIO_SPECTRAL_PIGMENT_MODEL =
  "kubelka-munk-two-flux-spectral" as const;

export const STUDIO_SPECTRAL_PIGMENT_HARD_LIMITS = Object.freeze({
  maximumPigments: 64,
  maximumReflectance: 1,
  maximumWeight: 1_000_000,
  maximumConcentration: 64,
  maximumOpticalThickness: 64,
  maximumRecipeJsonCodeUnits: 262_144,
  minimumReflectanceForKs: 1 / 65_536,
} as const);

export type StudioSpectralPigmentIlluminant =
  | "equal-energy"
  | "daylight-6504k-planckian-approximation";

export interface StudioSpectralPigmentInput {
  readonly id: string;
  readonly reflectance: ArrayLike<number>;
  readonly weight: number;
  readonly concentration?: number;
}

export interface StudioSpectralPigmentRecipeInput {
  readonly pigments: readonly StudioSpectralPigmentInput[];
  readonly substrateReflectance?: ArrayLike<number>;
  readonly opticalThickness?: number;
  readonly illuminant?: StudioSpectralPigmentIlluminant;
}

export interface StudioSpectralPigment {
  readonly id: string;
  readonly reflectance: readonly number[];
  readonly weight: number;
  readonly concentration: number;
}

export interface StudioSpectralPigmentRecipe {
  readonly kind: "studio-spectral-pigment-recipe";
  readonly version: typeof STUDIO_SPECTRAL_PIGMENT_RECIPE_VERSION;
  readonly model: typeof STUDIO_SPECTRAL_PIGMENT_MODEL;
  readonly colorContract: typeof STUDIO_SPECTRAL_PIGMENT_COLOR_CONTRACT;
  readonly wavelengthRangeNm: readonly [
    minimum: typeof STUDIO_SPECTRAL_PIGMENT_MIN_WAVELENGTH_NM,
    maximum: 700,
    step: typeof STUDIO_SPECTRAL_PIGMENT_WAVELENGTH_STEP_NM,
  ];
  readonly pigments: readonly StudioSpectralPigment[];
  readonly substrateReflectance: readonly number[];
  readonly opticalThickness: number;
  readonly illuminant: StudioSpectralPigmentIlluminant;
  readonly fingerprint: `sha256:${string}`;
}

export type StudioSpectralPigmentRecipeCreationResult =
  | Readonly<{ status: "ready"; recipe: StudioSpectralPigmentRecipe }>
  | Readonly<{
      status: "rejected";
      reason: "invalid-recipe";
      path: string;
    }>;

export interface StudioSpectralPigmentMixArtifact {
  readonly kind: "studio-spectral-pigment-mix-artifact";
  readonly version: 1;
  readonly colorContract: typeof STUDIO_SPECTRAL_PIGMENT_COLOR_CONTRACT;
  /** Mixed reflectance at 400..700 nm, inclusive, in 10 nm steps. */
  readonly reflectance: Float32Array;
  readonly xyz: readonly [x: number, y: number, z: number];
  /** Unbounded scene-linear sRGB. Negative or >1 components preserve gamut information. */
  readonly sceneLinearRgb: readonly [red: number, green: number, blue: number];
  /** Convenience preview only; each component is clamped to [0, 1]. */
  readonly displayLinearRgbClamped: readonly [
    red: number,
    green: number,
    blue: number,
  ];
  readonly reflectanceHash: `sha256:${string}`;
}

export interface StudioSpectralPigmentMixReceipt {
  readonly kind: "studio-spectral-pigment-mix-receipt";
  readonly version: typeof STUDIO_SPECTRAL_PIGMENT_RECEIPT_VERSION;
  readonly providerRevision: typeof STUDIO_SPECTRAL_PIGMENT_PROVIDER_REVISION;
  readonly requestSequence: number;
  readonly deviceEpoch: number;
  readonly recipeFingerprint: `sha256:${string}`;
  readonly model: typeof STUDIO_SPECTRAL_PIGMENT_MODEL;
  readonly opaqueMixture: "kubelka-munk-k-over-s";
  readonly finiteThickness: "kubelka-munk-two-flux-unit-scattering";
  readonly observer: "cie-1931-2deg-analytic-fit";
  readonly illuminant: StudioSpectralPigmentIlluminant;
  readonly normalizedEffectiveWeights: readonly number[];
  readonly artifact: StudioSpectralPigmentMixArtifact;
  readonly receiptHash: `sha256:${string}`;
  readonly complete: true;
}

export interface StudioSpectralPigmentMixRequest {
  readonly requestSequence: number;
  readonly deviceEpoch: number;
  readonly recipe: StudioSpectralPigmentRecipe;
  readonly signal?: AbortSignal;
}

export interface StudioSpectralPigmentProviderOptions {
  readonly initialDeviceEpoch?: number;
  readonly maximumPigments?: number;
}

export type StudioSpectralPigmentErrorCode =
  | "invalid-recipe"
  | "invalid-request"
  | "budget-exceeded"
  | "request-sequence"
  | "device-epoch"
  | "aborted"
  | "disposed";

export class StudioSpectralPigmentError extends Error {
  public constructor(
    readonly code: StudioSpectralPigmentErrorCode,
    message: string,
    readonly path?: string,
  ) {
    super(message);
    this.name = "StudioSpectralPigmentError";
  }
}

export interface ObserverSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const DEFAULT_SUBSTRATE = Object.freeze(
  Array.from(
    { length: STUDIO_SPECTRAL_PIGMENT_SAMPLE_COUNT },
    () => 1,
  ),
);

export function finiteInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum;
}

export function safeIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= minimum
    && (value as number) <= maximum;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasExactKeys(
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key))
    && keys.every((key) => allowed.has(key));
}
