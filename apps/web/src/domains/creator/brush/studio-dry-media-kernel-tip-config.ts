/**
 * Constants, shaping tables, stroke-tooth configuration, and deterministic hash
 * helpers for core dry-media kernel tip baking.
 */

import { STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1 } from "./studio-dry-media-anisotropic-grain";

export const STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION =
  "dry-media-kernel-tip-v2" as const;

export const STUDIO_DRY_MEDIA_CORE_IDS = [
  "crayon",
  "chalk",
  "charcoal",
  "pastel",
  "oil-pastel",
] as const;

export type StudioDryMediaCoreId = (typeof STUDIO_DRY_MEDIA_CORE_IDS)[number];

export const CORE_DRY_MEDIA_ID_SET: ReadonlySet<string> = new Set(
  STUDIO_DRY_MEDIA_CORE_IDS,
);

/**
 * Authored primary tip shape per core dry medium. A user who re-shapes the tip has left the
 * catalogue material, so both the union carrier and this kernel path release ownership and the
 * generic dynamics pipeline keeps its existing byte-identical output.
 */
export const STUDIO_DRY_MEDIA_CORE_TIP_SHAPES = Object.freeze({
  crayon: "hard",
  chalk: "sponge",
  charcoal: "bristle",
  pastel: "sponge",
  "oil-pastel": "bristle",
} as const);

export const STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT = 4;
export const STUDIO_DRY_MEDIA_KERNEL_TIP_MAP_SIZE = 128;
export const KERNEL_TIP_CACHE_LIMIT = 128;
export const STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS = 8;

export const STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES = Object.freeze([
  2.15,
  3.4,
  5.2,
] as const);

/** Upper bounds of aspect bands 0 and 1; band 2 is everything above. */
export const ASPECT_BAND_UPPER_BOUNDS: readonly [number, number] = [2.75, 4.25];

export function clampKernelTip01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** FNV-1a over the cache identity — the only seed source, so baking is fully deterministic. */
export function kernelTipSeed(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export const STROKE_TOOTH_SALT: Readonly<Record<StudioDryMediaCoreId, number>> = {
  crayon: kernelTipSeed("stroke-tooth:crayon"),
  chalk: kernelTipSeed("stroke-tooth:chalk"),
  charcoal: kernelTipSeed("stroke-tooth:charcoal"),
  pastel: kernelTipSeed("stroke-tooth:pastel"),
  "oil-pastel": kernelTipSeed("stroke-tooth:oil-pastel"),
};

export interface KernelTipShaping {
  readonly cut: number;
  readonly gamma: number;
  readonly gain: number;
  readonly rimShoulder: number;
  readonly band?: Readonly<{ zeroAt: number; shoulder: number; floor?: number }>;
  readonly depositionLinearize: number;
}

export const KERNEL_TIP_SHAPING: Readonly<Record<StudioDryMediaCoreId, KernelTipShaping>> = Object.freeze({
  crayon: Object.freeze({
    cut: 0.3,
    gamma: 1,
    gain: 1.5,
    rimShoulder: 0.1,
    band: Object.freeze({ zeroAt: 0.72, shoulder: 0.14 }),
    depositionLinearize: 3,
  }),
  chalk: Object.freeze({
    cut: 0.24,
    gamma: 0.4,
    gain: 6,
    rimShoulder: 0.08,
    depositionLinearize: 6,
  }),
  charcoal: Object.freeze({
    cut: 0.14,
    gamma: 0.45,
    gain: 5,
    rimShoulder: 0.08,
    depositionLinearize: 5,
  }),
  pastel: Object.freeze({
    cut: 0.22,
    gamma: 0.45,
    gain: 5,
    rimShoulder: 0.08,
    depositionLinearize: 6.5,
  }),
  "oil-pastel": Object.freeze({
    cut: 0.12,
    gamma: 0.8,
    gain: 2.2,
    rimShoulder: 0.08,
    band: Object.freeze({ zeroAt: 0.72, shoulder: 0.14, floor: 0.3 }),
    depositionLinearize: 4,
  }),
});

export interface KernelStrokeTooth {
  readonly depth: number;
  readonly threshold: number;
  readonly width: number;
  readonly scale: number;
  readonly space: "stroke-world" | "arc-lane";
  readonly railThresholdRatio?: number;
  readonly patch?: Readonly<{ scale: number; depth: number; saltX: number; saltY: number }>;
}

export const KERNEL_STROKE_TOOTH: Readonly<Record<StudioDryMediaCoreId, KernelStrokeTooth>> = Object.freeze({
  crayon: Object.freeze({
    depth: 1,
    threshold: 0.6,
    width: 0.21,
    scale: 4.2,
    space: "arc-lane",
    railThresholdRatio: 0.73,
  }),
  chalk: Object.freeze({
    depth: 0.95,
    threshold: 0.38,
    width: 0.08,
    scale: 2.8,
    space: "stroke-world",
  }),
  charcoal: Object.freeze({
    depth: 0.95,
    threshold: 0.35,
    width: 0.08,
    scale: 2,
    space: "stroke-world",
    patch: Object.freeze({ scale: 14, depth: 0.32, saltX: 23.9, saltY: -41.1 }),
  }),
  pastel: Object.freeze({
    depth: 0.95,
    threshold: 0.38,
    width: 0.08,
    scale: 2.6,
    space: "stroke-world",
    patch: Object.freeze({ scale: 18, depth: 0.26, saltX: 47.3, saltY: -11.7 }),
  }),
  "oil-pastel": Object.freeze({
    depth: 0.95,
    threshold: 0.5,
    width: 0.12,
    scale: 3.6,
    space: "arc-lane",
    railThresholdRatio: 0.6,
  }),
});

/** Native kernel lane count per material (the bridge's expanded-index modulus). */
export const KERNEL_NATIVE_LANE_COUNT = Object.freeze({
  crayon: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.crayon.laneCount,
  chalk: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.chalk.laneCount,
  charcoal: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.charcoal.laneCount,
  pastel: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.pastel.laneCount,
  "oil-pastel": STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.pastel.laneCount,
} as const satisfies Readonly<Record<StudioDryMediaCoreId, number>>);

/** Idle-prewarm order: banded wax sticks first. */
export const KERNEL_TIP_COLD_PREWARM_ORDER: readonly StudioDryMediaCoreId[] = [
  "crayon",
  "oil-pastel",
  "charcoal",
  "chalk",
  "pastel",
];
