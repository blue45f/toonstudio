/**
 * Bristle brush error type, deterministic seeded hash utilities, configuration
 * contract, defaults, range table, and loud validator.
 */

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class BristleModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BristleModelError";
  }
}

// ---------------------------------------------------------------------------
// Deterministic hashing (seeded; never Math.random)
// ---------------------------------------------------------------------------

const UINT32_SPAN = 0x1_0000_0000;

/** murmur-style 32-bit finalizer; integer in, integer out. */
function mix32(value: number): number {
  let mixed = value >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb_352d);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846c_a68b);
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

/** Stable value in [0, 1) for a (seed, salt, index) triple. */
export function hashUnit(seed: number, salt: number, index: number): number {
  const identity =
    (seed >>> 0) ^
    Math.imul(salt + 1, 0x9e37_79b9) ^
    Math.imul(index + 1, 0x85eb_ca6b);
  return mix32(identity) / UINT32_SPAN;
}

/** Stable value in [-1, 1) for a (seed, salt, index) triple. */
export function hashSigned(seed: number, salt: number, index: number): number {
  return hashUnit(seed, salt, index) * 2 - 1;
}

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Cross-section contact profile — how tip length falls off toward the edge. */
export type BristleTipProfile = "round" | "flat" | "irregular";

/**
 * Bristle brush configuration. Only the five fields the model cannot infer are
 * required; every tuning constant is optional and documented with its unit so
 * a preset override never becomes a silent behavioural change.
 */
export interface BristleBrushConfig {
  /** Number of hairs across the tuft cross-section (2..512). */
  bristleCount: number;
  /** Spring stiffness of the fan, 0..1 (1 = snaps back instantly). */
  stiffness: number;
  /** Fan opening at full pressure, as a fraction of the rest half-width (0..4). */
  spreadResponse: number;
  /** Ink units a fully loaded bristle carries (>0). */
  inkCapacity: number;
  /** Deterministic seed for layout + clump + lift noise. */
  seed: number;

  /** Rest half-width of the tuft in px (default 14). */
  baseRadiusPx?: number;
  /** Tip contact falloff across the cross-section (default "round"). */
  tipProfile?: BristleTipProfile;
  /** Bristle diameter as a multiple of rest spacing (default 1.7 = solid at rest). */
  coverage?: number;

  /** Spring rate scale in 1/s applied to `stiffness` (default 18). */
  springRateHz?: number;
  /**
   * Loading/unloading asymmetry, 0..0.9 (default 0.35). Loading runs at
   * `1 + hysteresis` and unloading at `1 - hysteresis` times the spring rate,
   * so the tuft stays open on the way down — the hysteresis loop is the
   * 손맛 signal the quality gate measures.
   */
  hysteresis?: number;
  /** Pressure exponent of the spread target (default 1.3). */
  spreadExponent?: number;
  /** Extra spread per unit tilt magnitude (default 0.35). */
  tiltSpreadGain?: number;
  /** Extra spread at `velocityRefPxPerMs` (default 0.12). */
  velocitySpread?: number;
  /** Velocity that saturates `velocitySpread`, px/ms (default 2). */
  velocityRefPxPerMs?: number;

  /** Contact centroid shift per unit tilt, in rest half-widths (default 0.45). */
  tiltShift?: number;
  /** Per-bristle contact asymmetry under tilt, 0..1.5 (default 0.6). */
  tiltContact?: number;
  /** Tip elongation at full tilt (default 0.25). */
  tiltElongation?: number;
  /** Tip flattening (radius growth) at spread 1 (default 0.8). */
  flattenGain?: number;

  /** Ink units drawn per px of travel at full contact pressure (default 0.005). */
  flowRate?: number;
  /** Ink drawn per step even when stationary, in px-equivalents (default 0.15). */
  idleFlowPx?: number;
  /** Ink ratio below which alpha starts fading, 0..1 (default 0.35). */
  inkFadeFraction?: number;
  /** Capillary exchange rate between neighbouring bristles, 1/s (default 0.35). */
  capillary?: number;
  /** Peak stamp alpha at full contact pressure, 0..1 (default 1). */
  opacity?: number;

  /** Dryness+speed drive below which the tuft never splits, 0..1 (default 0.35). */
  splitThreshold?: number;
  /** Weight of dryness in the split drive (default 0.85). */
  splitDrynessWeight?: number;
  /** Weight of speed in the split drive (default 0.5). */
  splitSpeedWeight?: number;
  /** Speed that saturates the split drive, px/ms (default 2.5). */
  splitSpeedRefPxPerMs?: number;
  /** Clump separation at full split drive, in rest half-widths (default 0.5). */
  splitAmplitude?: number;
  /** Fraction of bristles that lift off the surface at full split drive (default 0.55). */
  liftFraction?: number;
  /** Bristles per clump; clumps are what separate into streaks (default 4). */
  bristlesPerClump?: number;

  /** Rest-offset jitter as a fraction of spacing, 0..1 (default 0.25). */
  layoutJitter?: number;
  /** Per-bristle stiffness spread, 0..0.9 (default 0.25). */
  stiffnessVariation?: number;
  /** Per-bristle tip radius spread, 0..0.9 (default 0.15). */
  radiusVariation?: number;
  /** Per-bristle ink capacity spread, 0..0.9 (default 0.3). */
  capacityVariation?: number;

  /** Sample dt is clamped into [minDtMs, maxDtMs] before integration. */
  minDtMs?: number;
  maxDtMs?: number;
}

export type ResolvedBristleBrushConfig = Required<BristleBrushConfig>;

/** The five dimensions a tuft cannot be inferred from. */
type BristleRequiredField =
  | "bristleCount"
  | "stiffness"
  | "spreadResponse"
  | "inkCapacity"
  | "seed";

const DEFAULT_TIP_PROFILE: BristleTipProfile = "round";

const CONFIG_DEFAULTS = {
  baseRadiusPx: 14,
  coverage: 1.7,
  springRateHz: 18,
  hysteresis: 0.35,
  spreadExponent: 1.3,
  tiltSpreadGain: 0.35,
  velocitySpread: 0.12,
  velocityRefPxPerMs: 2,
  tiltShift: 0.45,
  tiltContact: 0.6,
  tiltElongation: 0.25,
  flattenGain: 0.8,
  flowRate: 0.005,
  idleFlowPx: 0.15,
  inkFadeFraction: 0.35,
  capillary: 0.35,
  opacity: 1,
  splitThreshold: 0.35,
  splitDrynessWeight: 0.85,
  splitSpeedWeight: 0.5,
  splitSpeedRefPxPerMs: 2.5,
  splitAmplitude: 0.5,
  liftFraction: 0.55,
  bristlesPerClump: 4,
  layoutJitter: 0.25,
  stiffnessVariation: 0.25,
  radiusVariation: 0.15,
  capacityVariation: 0.3,
  minDtMs: 1,
  maxDtMs: 40,
} as const satisfies Record<
  Exclude<BristleNumericField, BristleRequiredField>,
  number
>;

interface RangeSpec {
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
}

/** Every field of the resolved config except the enum. */
type BristleNumericField = keyof Omit<ResolvedBristleBrushConfig, "tipProfile">;

/**
 * `satisfies Record<BristleNumericField, RangeSpec>` is load-bearing: adding a
 * config field without a range would fail the build instead of slipping
 * through validation as `undefined`.
 */
const CONFIG_RANGES = {
  bristleCount: { min: 2, max: 512, integer: true },
  stiffness: { min: 0.01, max: 1 },
  spreadResponse: { min: 0, max: 4 },
  inkCapacity: { min: 1e-6, max: 1e6 },
  seed: { min: 0, max: 0xffff_ffff, integer: true },
  baseRadiusPx: { min: 0.25, max: 512 },
  coverage: { min: 0.1, max: 8 },
  springRateHz: { min: 0.1, max: 1000 },
  hysteresis: { min: 0, max: 0.9 },
  spreadExponent: { min: 0.1, max: 6 },
  tiltSpreadGain: { min: 0, max: 4 },
  velocitySpread: { min: 0, max: 4 },
  velocityRefPxPerMs: { min: 1e-3, max: 100 },
  tiltShift: { min: 0, max: 4 },
  tiltContact: { min: 0, max: 1.5 },
  tiltElongation: { min: 0, max: 4 },
  flattenGain: { min: 0, max: 4 },
  flowRate: { min: 0, max: 10 },
  idleFlowPx: { min: 0, max: 100 },
  inkFadeFraction: { min: 1e-3, max: 1 },
  capillary: { min: 0, max: 40 },
  opacity: { min: 0, max: 1 },
  splitThreshold: { min: 0, max: 0.99 },
  splitDrynessWeight: { min: 0, max: 4 },
  splitSpeedWeight: { min: 0, max: 4 },
  splitSpeedRefPxPerMs: { min: 1e-3, max: 100 },
  splitAmplitude: { min: 0, max: 8 },
  liftFraction: { min: 0, max: 1 },
  bristlesPerClump: { min: 1, max: 512, integer: true },
  layoutJitter: { min: 0, max: 1 },
  stiffnessVariation: { min: 0, max: 0.9 },
  radiusVariation: { min: 0, max: 0.9 },
  capacityVariation: { min: 0, max: 0.9 },
  minDtMs: { min: 1e-3, max: 1000 },
  maxDtMs: { min: 1e-3, max: 1000 },
} as const satisfies Record<BristleNumericField, RangeSpec>;

const CONFIG_FIELDS = Object.keys(CONFIG_RANGES) as BristleNumericField[];

const TIP_PROFILES: ReadonlySet<string> = new Set<BristleTipProfile>([
  "round",
  "flat",
  "irregular",
]);

function requireInRange(name: BristleNumericField, value: number): number {
  const range: RangeSpec = CONFIG_RANGES[name];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BristleModelError(`config.${name} must be a finite number`);
  }
  if (range.integer && !Number.isInteger(value)) {
    throw new BristleModelError(`config.${name} must be an integer, got ${value}`);
  }
  if (value < range.min || value > range.max) {
    throw new BristleModelError(
      `config.${name} must be within [${range.min}, ${range.max}], got ${value}`,
    );
  }
  return value;
}

/** Validate loudly and fill defaults. Never clamps a caller's value silently. */
export function resolveBristleBrushConfig(
  config: BristleBrushConfig,
): ResolvedBristleBrushConfig {
  const tipProfile = config.tipProfile ?? DEFAULT_TIP_PROFILE;
  if (!TIP_PROFILES.has(tipProfile)) {
    throw new BristleModelError(
      `config.tipProfile must be one of round|flat|irregular, got ${String(tipProfile)}`,
    );
  }
  const defaults: Partial<Record<BristleNumericField, number>> = CONFIG_DEFAULTS;
  const merged = {} as Record<BristleNumericField, number>;
  for (const name of CONFIG_FIELDS) {
    const value = config[name] ?? defaults[name];
    if (value === undefined) {
      throw new BristleModelError(`config.${name} is required`);
    }
    merged[name] = requireInRange(name, value);
  }
  if (merged.minDtMs > merged.maxDtMs) {
    throw new BristleModelError(
      `config.minDtMs (${merged.minDtMs}) must not exceed config.maxDtMs (${merged.maxDtMs})`,
    );
  }
  if (merged.bristlesPerClump > merged.bristleCount) {
    throw new BristleModelError(
      `config.bristlesPerClump (${merged.bristlesPerClump}) must not exceed config.bristleCount (${merged.bristleCount})`,
    );
  }
  return { ...merged, tipProfile };
}
