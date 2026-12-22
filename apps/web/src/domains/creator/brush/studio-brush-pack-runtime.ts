import { STUDIO_MATERIAL_BRUSH_IDS, studioMaterialBrushDefinition } from "./studio-material-brush-catalog";
import { materializeStudioMaterialBrushDynamics } from "./studio-material-morphology-runtime";
import { studioProceduralTipCache } from "./studio-procedural-tip-rasterizer";

import {
  renderStudioDualBrushTip,
  STUDIO_DUAL_TIP_CONTRACT_VERSION,
  type StudioDualTipCombineMode,
  type StudioDualTipDynamics,
  type StudioDualTipAlphaField,
  type StudioDualTipJitter,
  type StudioDualTipOutputSurface,
  type StudioDualTipResult,
  type StudioDualTipStrokeSample,
  type StudioDualTipTransform,
} from "../workspace/dual-brush-tip-engine";

import {
  applyStudioBrushContinuousCarrierQualityPolicy,
} from "./studio-brush-carrier-quality";
import {
  normalizeStudioBrushDynamicsSettings,
  serializeStudioBrushDynamicsSettingsCanonical,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
  studioBrushDynamicsPresetSettings,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioBrushDynamicsMappingSettings,
  type StudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import { getOrBuildStudioBrushPackDynamics, memoizeStudioBrushPackCustomTipBase64 } from "./studio-brush-pack-dynamics-cache";
import { applyStudioBrushPackExpansionTuning, studioBrushPackExpansionTuningById } from "./studio-brush-pack-expansion";
import { STUDIO_BRUSH_PACK_CATALOG_IDS, type StudioBrushPackCatalogId } from "./studio-brush-pack-id";
import {
  STUDIO_BRUSH_PACK_DESCRIPTORS,
  studioBrushPackDescriptorById,
  type StudioBrushPackDescriptor,
  type StudioBrushPackRuntimeBrushId,
} from "./studio-brush-pack-index";
import {
  buildStudioBrushTipAlphaMap,
  encodeStudioBrushTipAlphaMapBase64,
  isStudioBrushTipShapeId,
  normalizeStudioBrushTipSettings,
  STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE,
  STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE,
  type NormalizedStudioBrushTipSettings,
  type StudioBrushTipSettings,
  type StudioBrushTipShapeId,
} from "./studio-brush-tip-stamp";

import type { StudioBrushCatalogSelection } from "./studio-brush-selection";
import type { StudioBrushTipLayerSettings } from "./studio-brush-tip-composition";
import type { StudioBrushPreviewStyle } from "./studio-brush-visual";
import type { StudioBrushMediaGroup } from "../workspace/creative-ux";

import {
  compileStudioBrushPackCustomTipEvaluator,
  STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS,
  type StudioBrushPackCustomTipMotif,
} from "./studio-brush-pack-custom-tip-evaluator";

export { STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS, type StudioBrushPackCustomTipMotif };
export type StudioBrushPackTipMotif = StudioBrushTipShapeId | StudioBrushPackCustomTipMotif;

export interface StudioBrushPackSelection extends StudioBrushCatalogSelection {
  catalogId: StudioBrushPackCatalogId;
  runtimeBrushId: StudioBrushPackRuntimeBrushId;
  brushDynamics: NormalizedStudioBrushDynamicsSettings;
  /**
   * Optional next-generation dual-tip execution descriptor. Missing means the established
   * single-tip/legacy dual-brush renderer remains the sole authority.
   */
  dualTip?: NormalizedStudioBrushPackDualTipDescriptor;
  mediaGroup: StudioBrushMediaGroup;
  previewStyle: StudioBrushPreviewStyle;
  shortName: string;
  hint: string;
}

/**
 * Serializable brush-pack adapter for the independent CPU dual-tip oracle. Descriptor presence
 * opts into the new path; absence is deliberately not normalized to an enabled default.
 */
export interface StudioBrushPackDualTipDescriptor {
  readonly contractVersion?: typeof STUDIO_DUAL_TIP_CONTRACT_VERSION;
  readonly secondaryTip?: StudioBrushTipSettings | null;
  readonly combineMode?: StudioDualTipCombineMode;
  readonly primaryTransform?: StudioDualTipTransform;
  readonly secondaryTransform?: StudioDualTipTransform;
  readonly dynamics?: StudioDualTipDynamics;
  readonly jitter?: StudioDualTipJitter;
}

export interface NormalizedStudioBrushPackDualTipDescriptor {
  readonly contractVersion: typeof STUDIO_DUAL_TIP_CONTRACT_VERSION;
  readonly secondaryTip: NormalizedStudioBrushTipSettings;
  readonly combineMode: StudioDualTipCombineMode;
  readonly primaryTransform: Required<StudioDualTipTransform>;
  readonly secondaryTransform: Required<StudioDualTipTransform>;
  readonly dynamics: Required<StudioDualTipDynamics>;
  readonly jitter: Required<StudioDualTipJitter>;
}

export interface StudioBrushPackDualTipRenderInput {
  readonly samples: readonly StudioDualTipStrokeSample[];
  /** Defaults to the selection's normalized brush width. */
  readonly diameter?: number;
  /** Defaults to the normalized pack spacing ratio. */
  readonly spacingRatio?: number;
  /** Defaults to the normalized pack seed. */
  readonly seed?: number;
  /** Defaults to the catalogue opacity. */
  readonly opacity?: number;
  readonly linearColor?: readonly [number, number, number];
  /**
   * Authority operation for exact GPU/replay providers. The CPU artifact remains a premultiplied
   * source/mask and the provider applies this operation when it reaches an existing authority.
   */
  readonly porterDuff?: "source-over" | "destination-out";
  readonly output: StudioDualTipOutputSurface;
  readonly workBudget?: number;
}

export interface StudioBrushPackDualTipR8Asset {
  readonly assetId: string;
  readonly width: number;
  readonly height: number;
  readonly channel: "alpha";
  readonly bytes: Uint8Array;
  readonly field: StudioDualTipAlphaField;
}

export interface StudioBrushPackDualTipR8Materialization {
  readonly descriptor: NormalizedStudioBrushPackDualTipDescriptor;
  readonly primary: StudioBrushPackDualTipR8Asset;
  readonly secondary: StudioBrushPackDualTipR8Asset;
}

const CUSTOM_MOTIF_SET: ReadonlySet<string> = new Set(STUDIO_BRUSH_PACK_CUSTOM_TIP_MOTIFS);
/**
 * Bundled custom motifs use the full document-safe R8 tip resolution. This keeps the smallest
 * authored texture texel below 3.2 CSS px even at a 200 px brush diameter, while retaining the
 * existing collaboration/import payload boundary.
 */
const CUSTOM_TIP_SIZE = STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE;
const DUAL_TIP_COMBINE_MODES: readonly StudioDualTipCombineMode[] = [
  "multiply",
  "min",
  "max",
  "add",
  "subtract",
  "intersect",
];

function dualTipRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function dualTipOwn(
  source: Record<string, unknown>,
  key: string
): unknown {
  return Object.prototype.hasOwnProperty.call(source, key) ? source[key] : undefined;
}

function dualTipFinite(
  source: Record<string, unknown>,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number
): number | null {
  const candidate = dualTipOwn(source, key);
  if (candidate === undefined) return fallback;
  return typeof candidate === "number"
    && Number.isFinite(candidate)
    && candidate >= minimum
    && candidate <= maximum
    ? candidate
    : null;
}

function normalizeBrushPackDualTipTransform(
  value: unknown,
  secondary: boolean
): Required<StudioDualTipTransform> | null {
  const source = value === undefined ? {} : dualTipRecord(value);
  if (!source) return null;
  const rotationDegrees = dualTipFinite(source, "rotationDegrees", 0, -360_000, 360_000);
  const scaleX = dualTipFinite(source, "scaleX", 1, 1 / 64, 64);
  const scaleY = dualTipFinite(source, "scaleY", 1, 1 / 64, 64);
  const offsetX = dualTipFinite(source, "offsetX", 0, -8, 8);
  const offsetY = dualTipFinite(source, "offsetY", 0, -8, 8);
  if (
    rotationDegrees === null
    || scaleX === null
    || scaleY === null
    || offsetX === null
    || offsetY === null
    || (!secondary && (offsetX !== 0 || offsetY !== 0))
  ) return null;
  return { rotationDegrees, scaleX, scaleY, offsetX, offsetY };
}

function normalizeBrushPackDualTipDynamics(
  value: unknown
): Required<StudioDualTipDynamics> | null {
  const source = value === undefined ? {} : dualTipRecord(value);
  if (!source) return null;
  const pressureSizeGain = dualTipFinite(source, "pressureSizeGain", 0, -1, 1);
  const pressureOpacityGain = dualTipFinite(source, "pressureOpacityGain", 0, 0, 1);
  const tiltStretchGain = dualTipFinite(source, "tiltStretchGain", 0, 0, 4);
  const tiltRotationGain = dualTipFinite(source, "tiltRotationGain", 0, 0, 1);
  const velocitySizeGain = dualTipFinite(source, "velocitySizeGain", 0, 0, 1);
  const velocityOpacityGain = dualTipFinite(source, "velocityOpacityGain", 0, 0, 1);
  const referenceVelocity = dualTipFinite(
    source,
    "referenceVelocity",
    1_000,
    Number.EPSILON,
    1_000_000_000
  );
  if (
    pressureSizeGain === null
    || pressureOpacityGain === null
    || tiltStretchGain === null
    || tiltRotationGain === null
    || velocitySizeGain === null
    || velocityOpacityGain === null
    || referenceVelocity === null
  ) return null;
  return {
    pressureSizeGain,
    pressureOpacityGain,
    tiltStretchGain,
    tiltRotationGain,
    velocitySizeGain,
    velocityOpacityGain,
    referenceVelocity,
  };
}

function normalizeBrushPackDualTipJitter(
  value: unknown
): Required<StudioDualTipJitter> | null {
  const source = value === undefined ? {} : dualTipRecord(value);
  if (!source) return null;
  const position = dualTipFinite(source, "position", 0, 0, 4);
  const rotationDegrees = dualTipFinite(source, "rotationDegrees", 0, 0, 360);
  const scale = dualTipFinite(source, "scale", 0, 0, 0.95);
  const opacity = dualTipFinite(source, "opacity", 0, 0, 1);
  if (
    position === null
    || rotationDegrees === null
    || scale === null
    || opacity === null
  ) return null;
  return { position, rotationDegrees, scale, opacity };
}

function normalizeBrushPackDualTipSecondaryTip(
  value: unknown,
  fallbackValue: unknown
): NormalizedStudioBrushTipSettings | null {
  if (value === undefined || value === null) {
    return normalizeStudioBrushTipSettings(fallbackValue);
  }
  const source = dualTipRecord(value);
  if (!source) return null;
  const shape = dualTipOwn(source, "shape");
  const softness = dualTipOwn(source, "softness");
  const alphaMapSize = dualTipOwn(source, "alphaMapSize");
  const alphaMapBase64 = dualTipOwn(source, "alphaMapBase64");
  if (shape !== undefined && !isStudioBrushTipShapeId(shape)) return null;
  if (
    softness !== undefined
    && (
      typeof softness !== "number"
      || !Number.isFinite(softness)
      || softness < 0
      || softness > 1
    )
  ) return null;
  if (
    alphaMapSize !== undefined
    && (
      !Number.isInteger(alphaMapSize)
      || (alphaMapSize as number) < STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.min
      || (alphaMapSize as number) > STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max
    )
  ) return null;
  if (
    alphaMapBase64 !== undefined
    && alphaMapBase64 !== null
    && (typeof alphaMapBase64 !== "string" || alphaMapBase64.length === 0)
  ) return null;
  const normalized = normalizeStudioBrushTipSettings(source);
  if (typeof alphaMapBase64 === "string" && normalized.alphaMapBase64 === null) return null;
  return normalized;
}

/**
 * Strict optional boundary: absent/null means no new engine path, while a present descriptor
 * either becomes one canonical JSON-safe value or fails closed as null.
 */
export function normalizeStudioBrushPackDualTipDescriptor(
  value: unknown,
  fallbackSecondaryTipValue?: unknown
): NormalizedStudioBrushPackDualTipDescriptor | null {
  if (value === undefined || value === null) return null;
  const source = dualTipRecord(value);
  if (!source) return null;
  const contractVersion = dualTipOwn(source, "contractVersion")
    ?? STUDIO_DUAL_TIP_CONTRACT_VERSION;
  const combineMode = dualTipOwn(source, "combineMode") ?? "multiply";
  if (
    contractVersion !== STUDIO_DUAL_TIP_CONTRACT_VERSION
    || typeof combineMode !== "string"
    || !DUAL_TIP_COMBINE_MODES.includes(combineMode as StudioDualTipCombineMode)
  ) return null;
  const secondaryTip = normalizeBrushPackDualTipSecondaryTip(
    dualTipOwn(source, "secondaryTip"),
    fallbackSecondaryTipValue
  );
  const primaryTransform = normalizeBrushPackDualTipTransform(
    dualTipOwn(source, "primaryTransform"),
    false
  );
  const secondaryTransform = normalizeBrushPackDualTipTransform(
    dualTipOwn(source, "secondaryTransform"),
    true
  );
  const dynamics = normalizeBrushPackDualTipDynamics(dualTipOwn(source, "dynamics"));
  const jitter = normalizeBrushPackDualTipJitter(dualTipOwn(source, "jitter"));
  if (!secondaryTip || !primaryTransform || !secondaryTransform || !dynamics || !jitter) {
    return null;
  }
  return {
    contractVersion: STUDIO_DUAL_TIP_CONTRACT_VERSION,
    secondaryTip,
    combineMode: combineMode as StudioDualTipCombineMode,
    primaryTransform,
    secondaryTransform,
    dynamics,
    jitter,
  };
}

/** Canonical persistence/collaboration form; invalid and absent descriptors return null. */
export function serializeStudioBrushPackDualTipDescriptorCanonical(
  value: unknown,
  fallbackSecondaryTipValue?: unknown
): string | null {
  const normalized = normalizeStudioBrushPackDualTipDescriptor(
    value,
    fallbackSecondaryTipValue
  );
  return normalized ? JSON.stringify(normalized) : null;
}

/**
 * Compact per-brush physics row. Values are intentionally renderer-neutral:
 * `[motif, spacing bias, scatter bias, roundness, angle, behavior flags]`.
 */
type CompactProfileRow = readonly [
  motif: StudioBrushPackTipMotif,
  spacingBias: number,
  scatterBias: number,
  roundness: number,
  angle: number,
  flags: number,
];

const FOLLOW_DIRECTION = 1;
const TAPER = 2;
const PRESSURE_OPACITY = 4;
const WIDTH_GRAIN = 8;
const ANGLE_GRAIN = 16;
const SPEED_SPACING = 32;

/* Aligned with STUDIO_BRUSH_PACK_CATALOG_IDS; no alpha bitmap or third-party asset is stored. */
const COMPACT_PROFILE_ROWS: readonly CompactProfileRow[] = [
  ["hard", 0.00, 0.00, 1.00, 0, FOLLOW_DIRECTION | TAPER],
  ["hard", -0.05, 0.00, 0.92, 0, FOLLOW_DIRECTION | TAPER | SPEED_SPACING],
  ["sumi", -0.03, 0.02, 0.62, -8, FOLLOW_DIRECTION | TAPER | ANGLE_GRAIN],
  ["soft", 0.12, 0.02, 1.00, 0, PRESSURE_OPACITY],
  ["soft", 0.18, 0.04, 1.00, 0, PRESSURE_OPACITY | WIDTH_GRAIN],
  ["grain", 0.06, 0.09, 0.86, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | SPEED_SPACING],
  ["round", 0.02, 0.03, 0.96, 0, FOLLOW_DIRECTION | TAPER],
  ["bristle", 0.08, 0.06, 0.7, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["grain", -0.02, 0.02, 0.82, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY],
  ["soft", 0.05, 0.03, 0.84, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["hair", 0.00, 0.01, 0.72, 0, FOLLOW_DIRECTION | TAPER],
  ["round", 0.03, 0.00, 1.00, 0, PRESSURE_OPACITY],
  ["chisel", 0.02, 0.00, 0.48, -18, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["grain", 0.08, 0.08, 0.88, 0, WIDTH_GRAIN | PRESSURE_OPACITY],
  ["sponge", 0.11, 0.12, 0.82, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["chisel", 0.06, 0.04, 0.54, -12, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["stripe", 0.12, 0.05, 0.52, 20, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["hair", 0.1, 0.06, 0.5, -10, FOLLOW_DIRECTION | ANGLE_GRAIN | SPEED_SPACING],
  ["sponge", 0.14, 0.09, 0.9, 0, PRESSURE_OPACITY | WIDTH_GRAIN],
  ["line-block", 0.05, 0.01, 0.42, -20, FOLLOW_DIRECTION | TAPER],
  ["square", 0.03, 0.00, 1.00, 0, FOLLOW_DIRECTION],
  ["chisel", -0.01, 0.00, 0.28, 0, FOLLOW_DIRECTION | TAPER],
  ["chisel", -0.01, 0.00, 0.28, 90, FOLLOW_DIRECTION | TAPER],
  ["chisel", 0.03, 0.00, 0.44, -12, FOLLOW_DIRECTION],
  ["chisel", 0.08, 0.16, 0.46, -8, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["chisel", 0.24, 0.02, 0.46, -12, FOLLOW_DIRECTION],
  ["chisel", 0.11, 0.2, 0.42, -10, FOLLOW_DIRECTION | ANGLE_GRAIN | SPEED_SPACING],
  ["round", 0.01, 0.00, 0.96, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["bristle", 0.07, 0.03, 0.72, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["chisel", 0.02, 0.00, 0.42, -16, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["chisel", 0.09, 0.01, 0.5, -12, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["round", 0.01, 0.00, 0.55, -8, FOLLOW_DIRECTION],
  ["checker", 0.12, 0.02, 0.82, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["grain", 0.1, 0.1, 0.86, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["sponge", 0.13, 0.12, 0.88, 0, WIDTH_GRAIN | PRESSURE_OPACITY],
  ["sponge", 0.17, 0.08, 0.78, 0, WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["sponge", 0.16, 0.05, 0.92, 0, PRESSURE_OPACITY | ANGLE_GRAIN],
  ["grain", 0.14, 0.2, 0.9, 0, WIDTH_GRAIN],
  ["sponge", 0.18, 0.08, 0.76, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["sponge", 0.2, 0.14, 0.72, 0, WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["hair", 0.12, 0.16, 0.6, 0, ANGLE_GRAIN | PRESSURE_OPACITY],
  ["grain", 0.15, 0.12, 0.84, 0, WIDTH_GRAIN | PRESSURE_OPACITY],
  ["round", 0.02, 0.00, 0.94, 0, FOLLOW_DIRECTION | TAPER],
  ["sumi", 0.03, 0.02, 0.68, -7, FOLLOW_DIRECTION | TAPER | WIDTH_GRAIN],
  ["stripe", 0.11, 0.02, 0.52, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["grain", 0.16, 0.42, 0.92, 0, WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["sumi", 0.08, 0.06, 0.64, -6, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["rake", 0.08, 0.02, 0.62, 0, FOLLOW_DIRECTION | TAPER],
  ["rake", 0.1, 0.03, 0.54, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["rake", 0.14, 0.05, 0.58, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | SPEED_SPACING],
  ["grass", 0.16, 0.22, 0.72, 0, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["grass", 0.2, 0.48, 0.62, 0, FOLLOW_DIRECTION | ANGLE_GRAIN | SPEED_SPACING],
  ["grass", 0.11, 0.22, 0.68, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["leaf", 0.18, 0.28, 0.66, 0, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["leaf", 0.16, 0.22, 0.44, 0, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["leaf", 0.14, 0.18, 0.8, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["leaf-cluster", 0.2, 0.38, 0.7, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["flake", 0.22, 0.24, 0.8, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["round", 0.2, 0.5, 0.58, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["round", 0.22, 0.02, 0.56, 0, FOLLOW_DIRECTION],
  ["oval-stack", 0.26, 0.12, 0.54, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["checker", 0.24, 0.00, 1.00, 0, FOLLOW_DIRECTION],
  ["hair", 0.05, 0.01, 0.38, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY],
  ["stripe", 0.14, 0.00, 0.68, 0, FOLLOW_DIRECTION],
  ["stripe", 0.16, 0.06, 0.62, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["footstep", 0.34, 0.04, 0.72, 0, FOLLOW_DIRECTION],
  ["heart", 0.3, 0.08, 0.82, 0, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["hard", -0.06, 0, 0.34, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | SPEED_SPACING],
  ["sumi", 0.13, 0.05, 0.58, -7, FOLLOW_DIRECTION | TAPER | WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["chisel", 0.07, 0.04, 0.28, -18, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["sponge", 0.1, 0.08, 0.45, -12, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["round", 0.04, 0.01, 0.9, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY],
  ["chisel", 0.1, 0.02, 0.32, -12, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["sponge", 0.03, 0.01, 0.82, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["oval-stack", 0.08, 0.03, 0.6, -8, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["chisel", 0.02, 0, 0.34, -22, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["bristle", 0.05, 0.02, 0.58, -8, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["square", -0.05, 0, 1, 0, FOLLOW_DIRECTION],
  ["checker", 0.16, 0, 1, 0, FOLLOW_DIRECTION],
  ["cross-hatch", 0.18, 0.01, 0.92, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["rake", 0.14, 0.04, 0.52, 0, FOLLOW_DIRECTION | TAPER | SPEED_SPACING],
  ["halftone", 0.14, 0, 1, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["soft", 0.22, 0.58, 1, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["weave", 0.12, 0.03, 0.82, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["hair", 0.04, 0.015, 0.28, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | ANGLE_GRAIN],
  ["fold", 0.11, 0.04, 0.5, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["pine", 0.18, 0.32, 0.58, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  // ── 2026-07 확장 웨이브(33) — 세부 물성은 studio-brush-pack-expansion.ts 튜닝이 덮어쓴다.
  ["grain", 0.02, 0.04, 0.86, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["hard", -0.06, 0.00, 0.97, 0, FOLLOW_DIRECTION | TAPER],
  ["grain", 0.04, 0.05, 0.8, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["sponge", 0.06, 0.08, 0.66, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["grain", 0.08, 0.03, 0.8, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["hard", -0.05, 0.00, 0.9, 0, FOLLOW_DIRECTION | TAPER | SPEED_SPACING],
  ["hard", -0.07, 0.00, 0.95, 0, FOLLOW_DIRECTION | TAPER],
  ["round", -0.04, 0.00, 0.93, 0, FOLLOW_DIRECTION | TAPER],
  ["sumi", -0.02, 0.02, 0.55, -6, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | SPEED_SPACING],
  ["chisel", 0.00, 0.00, 0.24, -32, TAPER],
  ["hard", -0.03, 0.00, 1.00, 0, 0],
  ["soft", 0.08, 0.04, 1.00, 0, PRESSURE_OPACITY | WIDTH_GRAIN],
  ["sponge", 0.14, 0.08, 0.94, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["bristle", -0.07, 0.01, 0.62, -6, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["bristle", 0.08, 0.05, 0.58, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["sponge", 0.09, 0.05, 0.85, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["grain", 0.03, 0.03, 0.78, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["soft", 0.2, 0.02, 1.00, 0, PRESSURE_OPACITY],
  ["sponge", 0.6, 0.16, 0.9, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["soft", 0.08, 0.00, 0.86, 0, PRESSURE_OPACITY],
  ["chisel", 0.00, 0.00, 0.3, -35, 0],
  ["hard", 0.28, 0.9, 1.00, 0, PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["star", 0.55, 0.5, 1.00, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["leaf", 0.45, 0.6, 0.6, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["sponge", 0.22, 0.1, 1.00, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["fold", 0.85, 0.00, 0.55, 90, FOLLOW_DIRECTION],
  ["halftone", 0.3, 0.00, 1.00, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY],
  ["hair", 0.35, 0.5, 0.3, -70, SPEED_SPACING | WIDTH_GRAIN],
  ["star", 0.9, 0.35, 1.00, 0, PRESSURE_OPACITY | WIDTH_GRAIN],
  ["flake", 0.55, 0.65, 0.95, 0, ANGLE_GRAIN | WIDTH_GRAIN],
  ["hard", 0.45, 0.8, 0.9, 0, WIDTH_GRAIN],
  ["hair", 0.06, 0.1, 0.5, 0, FOLLOW_DIRECTION | TAPER | ANGLE_GRAIN],
  ["fold", 0.08, 0.02, 0.6, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | SPEED_SPACING],
  // ── 2026-07 재료·장식·효과 확장 웨이브(40) ───────────────────────────
  ["bristle", -0.03, 0.02, 0.82, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["fan-bristle", 0.11, 0.04, 0.42, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["rake", 0.03, 0.02, 0.38, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["knife-edge", -0.02, 0.01, 0.22, -18, FOLLOW_DIRECTION | PRESSURE_OPACITY | ANGLE_GRAIN],
  ["grain", 0.1, 0.06, 0.82, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["salt-crystal", 0.32, 0.22, 0.88, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["bloom-ring", 0.24, 0.12, 0.94, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["soft", 0.12, 0.04, 0.72, -8, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["chisel", 0.02, 0.02, 0.48, -10, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["chisel", -0.02, 0, 0.34, -14, FOLLOW_DIRECTION | PRESSURE_OPACITY | TAPER],
  ["bristle", -0.04, 0.015, 0.58, -6, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["sumi", 0.04, 0.03, 0.54, -4, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["ribbon-fold", 0.18, 0, 0.52, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | ANGLE_GRAIN],
  ["fold", 0.28, 0, 0.5, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["chain-link", 0.62, 0.01, 0.7, 0, FOLLOW_DIRECTION | ANGLE_GRAIN],
  ["lace-scallop", 0.44, 0.02, 0.66, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["stitch-dash", 0.48, 0.01, 0.36, 0, FOLLOW_DIRECTION | TAPER],
  ["cross-hatch", 0.38, 0.01, 0.72, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["knit-loop", 0.2, 0.015, 0.78, 0, FOLLOW_DIRECTION | WIDTH_GRAIN],
  ["metal-scratch", 0.16, 0.08, 0.48, -22, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["smoke-wisp", 0.2, 0.12, 0.84, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["flame-tongue", 0.32, 0.22, 0.58, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | WIDTH_GRAIN],
  ["hair", 0.24, 0.34, 0.32, -68, SPEED_SPACING | WIDTH_GRAIN | ANGLE_GRAIN],
  ["flake", 0.4, 0.62, 0.9, 0, WIDTH_GRAIN | ANGLE_GRAIN | SPEED_SPACING],
  ["grain", 0.38, 0.76, 0.95, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["hard", 0.3, 0.84, 0.86, 0, PRESSURE_OPACITY | WIDTH_GRAIN | ANGLE_GRAIN],
  ["bokeh-ring", 0.56, 0.46, 1, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["smoke-wisp", 0.11, 0.06, 0.42, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["leaf-cluster", 0.25, 0.42, 0.68, 0, FOLLOW_DIRECTION | WIDTH_GRAIN | ANGLE_GRAIN],
  ["fold", 0.08, 0.025, 0.5, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["flower-petal", 0.42, 0.58, 0.76, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["rock-shard", 0.24, 0.26, 0.74, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["brick", 0.5, 0, 0.84, 0, FOLLOW_DIRECTION],
  ["rake", 0.09, 0.035, 0.48, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | WIDTH_GRAIN | SPEED_SPACING],
  ["hair", 0.05, 0.08, 0.56, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | ANGLE_GRAIN],
  ["curl", 0.11, 0.02, 0.46, 0, FOLLOW_DIRECTION | TAPER | PRESSURE_OPACITY | ANGLE_GRAIN],
  ["sesame", 0.58, 0.46, 0.78, 0, WIDTH_GRAIN | ANGLE_GRAIN],
  ["halftone", 0.2, 0.01, 1, 0, FOLLOW_DIRECTION | PRESSURE_OPACITY | SPEED_SPACING],
  ["rake", 0.08, 0.03, 0.44, 0, FOLLOW_DIRECTION | TAPER | WIDTH_GRAIN | ANGLE_GRAIN],
  ["focus-ray", 0.14, 0.04, 0.3, 0, FOLLOW_DIRECTION | TAPER | WIDTH_GRAIN | SPEED_SPACING],
];

if (COMPACT_PROFILE_ROWS.length + STUDIO_MATERIAL_BRUSH_IDS.length !== STUDIO_BRUSH_PACK_CATALOG_IDS.length) {
  throw new Error("Studio procedural brush runtime table is out of sync with its stable ids");
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function buildCustomTipBytes(motif: StudioBrushPackCustomTipMotif, variant: number, size = CUSTOM_TIP_SIZE): Uint8Array {
  const seed = Number.isFinite(variant) ? Math.trunc(variant) : 0;
  return studioProceduralTipCache.getReadonly(
    `legacy-motif:${motif}:${seed}`,
    size,
    compileStudioBrushPackCustomTipEvaluator(motif, seed),
    2,
  );
}

/** Materialize a deterministic procedural/custom alpha tip without any external image asset. */
export function materializeStudioBrushPackTipSettings(
  motif: StudioBrushPackTipMotif, variant = 0, softness = 0.2
): NormalizedStudioBrushTipSettings {
  if (!CUSTOM_MOTIF_SET.has(motif)) return normalizeStudioBrushTipSettings({ shape: motif, softness });
  const customMotif = motif as StudioBrushPackCustomTipMotif;
  const alphaMapBase64 = memoizeStudioBrushPackCustomTipBase64(customMotif, variant, CUSTOM_TIP_SIZE, () =>
    encodeStudioBrushTipAlphaMapBase64(buildCustomTipBytes(customMotif, variant)),
  );
  return { shape: "hard", softness: clamp01(Number.isFinite(softness) ? softness : 0.2), alphaMapBase64, alphaMapSize: CUSTOM_TIP_SIZE };
}

function profileSoftness(descriptor: StudioBrushPackDescriptor, index: number): number {
  if (descriptor.runtimeBrushId === "airbrush") return 0.58 + (index % 5) * 0.065;
  if (descriptor.runtimeBrushId === "dry-media") return 0.08 + (index % 6) * 0.055;
  return 0.04 + (index % 5) * 0.045;
}

function pressureWidthMapping(
  descriptor: StudioBrushPackDescriptor,
  index: number
): StudioBrushDynamicsMappingSettings {
  const dry = descriptor.runtimeBrushId === "dry-media";
  const soft = descriptor.runtimeBrushId === "airbrush";
  return {
    source: "pressure",
    from: dry ? 0.5 + (index % 3) * 0.06 : soft ? 0.7 : 0.22 + (index % 4) * 0.07,
    to: dry ? 1.2 + (index % 4) * 0.08 : soft ? 1.12 + (index % 3) * 0.06 : 1.42 + (index % 5) * 0.075,
    curve: 0.78 + (index % 6) * 0.11,
  };
}

function angleMappings(flags: number): readonly StudioBrushDynamicsMappingSettings[] {
  if ((flags & FOLLOW_DIRECTION) === 0) return [];
  return [{ source: "direction", mode: "add", from: 0, to: 360 }];
}

function colorDynamicsFor(
  descriptor: StudioBrushPackDescriptor,
  index: number
): StudioBrushDynamicsSettings["colorDynamics"] {
  if (descriptor.category === "foliage") {
    return {
      hueJitter: 5 + (index % 4) * 1.5,
      saturationJitter: 0.035 + (index % 3) * 0.015,
      valueJitter: 0.055 + (index % 4) * 0.012,
    };
  }
  if (
    descriptor.category === "pattern"
    || descriptor.category === "stamp"
    || descriptor.category === "tone"
    || descriptor.category === "effect"
  ) {
    return {
      hueJitter: 2 + (index % 3),
      saturationJitter: 0.02,
      valueJitter: 0.035 + (index % 3) * 0.012,
    };
  }
  if (descriptor.category === "paint" || descriptor.category === "marker") {
    return { valueJitter: 0.018 + (index % 4) * 0.009 };
  }
  return undefined;
}

function grainFor(
  descriptor: StudioBrushPackDescriptor,
  index: number
): StudioBrushDynamicsSettings["grain"] {
  const textured = descriptor.category === "sketch"
    || descriptor.category === "chalk"
    || descriptor.category === "texture"
    || descriptor.category === "rake";
  if (!textured) return undefined;
  return {
    space: index % 2 === 0 ? "canvas-fixed" : "stroke-fixed",
    amount: descriptor.category === "texture"
      ? 0.34 + (index % 4) * 0.055
      : 0.2 + (index % 4) * 0.045,
    scale: 2.5 + (index % 7) * 1.15,
    contrast: 0.38 + (index % 5) * 0.09,
    seed: (0x6d2b_79f5 + Math.imul(index + 3, 0x85eb_ca6b)) >>> 0,
  };
}

function tipLayersFor(
  descriptor: StudioBrushPackDescriptor,
  motif: StudioBrushPackTipMotif,
  index: number
): readonly StudioBrushTipLayerSettings[] | undefined {
  if (
    motif === "salt-crystal"
    || motif === "bloom-ring"
    || motif === "smoke-wisp"
    || motif === "flame-tongue"
    || motif === "bokeh-ring"
  ) {
    const secondaryMotif: StudioBrushPackTipMotif = motif === "salt-crystal"
      ? "sponge"
      : motif === "flame-tongue"
        ? "star"
        : "soft";
    return [
      {
        tip: materializeStudioBrushPackTipSettings(secondaryMotif, index + 131, 0.54),
        scale: motif === "smoke-wisp" ? 1.42 : 0.72,
        opacity: motif === "smoke-wisp" || motif === "bloom-ring" ? 0.28 : 0.48,
        offsetX: 0.26,
        offsetY: -0.34,
        angle: 18,
        roundness: 0.82,
      },
      {
        tip: materializeStudioBrushPackTipSettings(motif, index + 257, 0.16),
        scale: 0.5,
        opacity: 0.38,
        offsetX: -0.4,
        offsetY: 0.38,
        angle: -24,
        roundness: 0.68,
      },
    ];
  }
  if (
    motif === "ribbon-fold"
    || motif === "chain-link"
    || motif === "lace-scallop"
    || motif === "stitch-dash"
    || motif === "knit-loop"
    || motif === "brick"
  ) {
    return [{
      tip: materializeStudioBrushPackTipSettings(motif, index + 97, 0.08),
      scale: 0.58,
      opacity: 0.48,
      offsetY: 0.48,
      angle: motif === "chain-link" ? 90 : 8,
      roundness: 0.76,
    }];
  }
  if (
    motif === "flower-petal"
    || motif === "rock-shard"
    || motif === "curl"
    || motif === "sesame"
    || motif === "focus-ray"
  ) {
    return [{
      tip: materializeStudioBrushPackTipSettings(motif, index + 149, 0.08),
      scale: 0.56,
      opacity: 0.52,
      offsetX: 0.36,
      offsetY: -0.32,
      angle: 26,
      roundness: 0.74,
    }];
  }
  if (descriptor.category === "rake") {
    return [
      {
        tip: materializeStudioBrushPackTipSettings(motif, index + 101, 0.12),
        scale: 0.78,
        opacity: 0.62,
        offsetY: -0.48,
        angle: -3,
        roundness: 0.82,
      },
      {
        tip: materializeStudioBrushPackTipSettings(motif, index + 211, 0.16),
        scale: 0.64,
        opacity: 0.46,
        offsetY: 0.5,
        angle: 4,
        roundness: 0.7,
      },
    ];
  }
  if (descriptor.category === "foliage" && motif === "pine") {
    return [
      {
        tip: materializeStudioBrushPackTipSettings("pine", index + 79, 0.08),
        scale: 0.72,
        opacity: 0.64,
        offsetX: 0.34,
        offsetY: -0.28,
        angle: 18,
        roundness: 0.7,
      },
      {
        tip: materializeStudioBrushPackTipSettings("hair", index + 37, 0.1),
        scale: 0.34,
        opacity: 0.4,
        offsetX: -0.38,
        offsetY: 0.3,
        angle: -16,
        roundness: 0.54,
      },
    ];
  }
  if (descriptor.category === "foliage") {
    return [
      {
        tip: materializeStudioBrushPackTipSettings("leaf", index + 79, 0.1),
        scale: 0.7,
        opacity: 0.68,
        offsetX: 0.4,
        offsetY: -0.32,
        angle: 24,
        roundness: 0.72,
      },
      {
        tip: materializeStudioBrushPackTipSettings("round", index, 0.18),
        scale: 0.3,
        opacity: 0.42,
        offsetX: -0.42,
        offsetY: 0.28,
        angle: -18,
        roundness: 0.8,
      },
    ];
  }
  if (
    descriptor.category === "pattern"
    && (motif === "oval-stack" || motif === "stripe" || motif === "checker")
  ) {
    return [{
      tip: materializeStudioBrushPackTipSettings(motif, index + 53, 0.14),
      scale: 0.62,
      opacity: 0.58,
      offsetY: 0.52,
      angle: 12,
      roundness: 0.78,
    }];
  }
  return undefined;
}

/** Expand one compact catalogue row into a detached, finite, renderer-ready settings snapshot. */
export function materializeStudioBrushPackDynamics(value: unknown): NormalizedStudioBrushDynamicsSettings | null {
  const descriptor = studioBrushPackDescriptorById(value);
  if (!descriptor) return null;
  return getOrBuildStudioBrushPackDynamics(descriptor.catalogId, () => buildStudioBrushPackDynamicsUncached(descriptor));
}

function buildStudioBrushPackDynamicsUncached(descriptor: StudioBrushPackDescriptor): NormalizedStudioBrushDynamicsSettings {
  const material = studioMaterialBrushDefinition(descriptor.catalogId);
  if (material) return materializeStudioMaterialBrushDynamics(material, descriptor.defaultWidth);
  const index = STUDIO_BRUSH_PACK_CATALOG_IDS.indexOf(descriptor.catalogId), profile = COMPACT_PROFILE_ROWS[index]!;
  const motif = profile[0];
  const flags = profile[5];
  const tuning = studioBrushPackExpansionTuningById(descriptor.catalogId);
  const base = studioBrushDynamicsPresetSettings(descriptor.runtimeBrushId);
  const widthMapping = pressureWidthMapping(descriptor, index);
  const opacityMappings: StudioBrushDynamicsMappingSettings[] = (flags & PRESSURE_OPACITY) !== 0
    ? [{ source: "pressure", from: 0.32 + (index % 4) * 0.07, to: 1, curve: 0.82 + (index % 5) * 0.1 }]
    : [];
  const spacingMappings: StudioBrushDynamicsMappingSettings[] = (flags & SPEED_SPACING) !== 0
    ? [{ source: "speed", from: 0.78, to: 1.3 + (index % 4) * 0.08 }]
    : [];
  const seed = (0x51f1_5e5d + Math.imul(index + 1, 0x9e37_79b1)) >>> 0;
  const spacingBase = descriptor.runtimeBrushId === "airbrush"
    ? 0.18
    : descriptor.runtimeBrushId === "dry-media" ? 0.2 : 0.12;
  const scatterBase = descriptor.runtimeBrushId === "airbrush"
    ? 0.2
    : descriptor.runtimeBrushId === "dry-media" ? 0.04 : 0;
  // Toolbar opacity is stored on the draw element and multiplied after every planned dab. Keep
  // the dynamics opacity neutral so a 34% catalogue default is not applied twice (0.34²) before
  // flow/pressure. Media character belongs to flow; the artist's opacity lock remains an outer,
  // predictable control.
  const flowBase = descriptor.runtimeBrushId === "airbrush"
    ? 0.22 + (index % 4) * 0.035
    : descriptor.runtimeBrushId === "dry-media"
      ? 0.46 + (index % 5) * 0.045
      : 0.72 + (index % 4) * 0.055;
  const settings: StudioBrushDynamicsSettings = {
    ...base,
    depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V4,
    seed,
    fallbackPressure: 0.48 + (index % 5) * 0.025,
    maxSpeed: 1.2 + (index % 7) * 0.14,
    tip: materializeStudioBrushPackTipSettings(
      // The causal G-pen's pressure/roundness channels already describe the nib silhouette. A
      // round primitive keeps that same ellipse on the renderer's exact one-mark fast path.
      descriptor.catalogId === "g-pen-flex" ? "round" : motif,
      index,
      // The 3% software feather previously expanded every G-pen dab into a 5×5 alpha lattice.
      // Canvas already antialiases the primitive at the sub-pixel edge, so that lattice added
      // pointer latency without a visible benefit and exhausted the live mark budget on ordinary
      // curves. Persisted older snapshots retain their serialized hard-tip settings and pixels.
      descriptor.catalogId === "g-pen-flex"
        ? 0
        : tuning?.tipSoftness ?? profileSoftness(descriptor, index)
    ),
    colorDynamics: colorDynamicsFor(descriptor, index),
    grain: grainFor(descriptor, index),
    tipLayers: tipLayersFor(descriptor, motif, index),
    taper: {
      ...base.taper,
      enabled: (flags & TAPER) !== 0,
      startLength: 0.06 + (index % 5) * 0.018,
      endLength: 0.1 + (index % 6) * 0.018,
      minSizeRatio: 0.12 + (index % 4) * 0.06,
      minOpacityRatio: 0.34 + (index % 5) * 0.07,
      curve: 0.82 + (index % 6) * 0.12,
    },
    width: {
      ...base.width,
      base: descriptor.defaultWidth,
      mappings: [widthMapping],
      jitter: (flags & WIDTH_GRAIN) !== 0
        ? { mode: "multiply", amount: 0.035 + (index % 6) * 0.022 }
        : null,
    },
    opacity: {
      ...base.opacity,
      base: 1,
      mappings: opacityMappings,
      jitter: descriptor.runtimeBrushId === "dry-media"
        ? { mode: "multiply", amount: 0.04 + (index % 5) * 0.018 }
        : null,
    },
    flow: {
      ...base.flow,
      base: Math.min(1, flowBase),
      mappings: (flags & PRESSURE_OPACITY) !== 0
        ? [{ source: "pressure", from: 0.58, to: 1, curve: 0.9 + (index % 3) * 0.12 }]
        : [],
    },
    spacingRatio: Math.max(0.02, spacingBase + profile[1] + (index % 11) * 0.0031),
    spacing: { ...base.spacing, mappings: spacingMappings },
    scatterRatio: Math.max(0, scatterBase + profile[2] + (index % 13) * 0.0027),
    scatter: {
      ...base.scatter,
      mappings: profile[2] > 0.1
        ? [{ source: "speed", from: 0.62, to: 1.18 + (index % 5) * 0.08 }]
        : [],
      jitter: profile[2] > 0.02 ? { mode: "add", amount: 0.08 + (index % 7) * 0.025 } : null,
    },
    angle: {
      ...base.angle,
      base: profile[4] + ((index % 3) - 1) * 1.5,
      mappings: angleMappings(flags),
      jitter: (flags & ANGLE_GRAIN) !== 0
        ? { mode: "add", amount: 3 + (index % 7) * 2.25 }
        : null,
    },
    roundness: {
      ...base.roundness,
      base: profile[3],
      mappings: motif === "chisel" || motif === "leaf" || motif === "leaf-cluster"
        ? [{ source: "tilt-magnitude", from: 1, to: 0.72, amount: 0.5 }]
        : [],
      jitter: (flags & WIDTH_GRAIN) !== 0
        ? { mode: "multiply", amount: 0.025 + (index % 4) * 0.018 }
        : null,
    },
  };
  if (tuning) {
    // Expansion presets replace the index-derived formula with hand-tuned physics. Catalogue
    // width and the neutral dynamics opacity stay invariant so the toolbar remains the artist's
    // outer control (same contract as the formula path above).
    const tuned = applyStudioBrushPackExpansionTuning(settings, tuning);
    return applyStudioBrushContinuousCarrierQualityPolicy({
      runtimeBrushId: descriptor.runtimeBrushId,
      category: descriptor.category,
      previewStyle: descriptor.previewStyle,
      settings: normalizeStudioBrushDynamicsSettings({
        ...tuned,
        width: { ...tuned.width, base: descriptor.defaultWidth },
        opacity: { ...tuned.opacity, base: 1 },
      }),
    });
  }
  return applyStudioBrushContinuousCarrierQualityPolicy({
    runtimeBrushId: descriptor.runtimeBrushId,
    category: descriptor.category,
    previewStyle: descriptor.previewStyle,
    settings: normalizeStudioBrushDynamicsSettings(settings),
  });
}

/**
 * Materialize the serializable selection contract consumed by StudioPage. The catalogue id/name
 * remain available for UI history while runtimeBrushId + brushDynamics are sufficient to replay.
 */
function materializeStudioBrushPackSelectionInternal(
  value: unknown,
  dualTipValue: unknown,
  dualTipRequested: boolean
): StudioBrushPackSelection | null {
  const descriptor = studioBrushPackDescriptorById(value);
  if (!descriptor) return null;
  const brushDynamics = materializeStudioBrushPackDynamics(descriptor.catalogId);
  if (!brushDynamics) return null;
  const dualTip = dualTipRequested
    ? normalizeStudioBrushPackDualTipDescriptor(
      dualTipValue,
      brushDynamics.dualBrush?.tip ?? brushDynamics.tip
    )
    : null;
  if (dualTipRequested && !dualTip) return null;
  return {
    catalogId: descriptor.catalogId,
    catalogName: descriptor.catalogName,
    operation: "paint",
    defaultWidth: descriptor.defaultWidth,
    defaultOpacity: descriptor.defaultOpacity,
    runtimeBrushId: descriptor.runtimeBrushId,
    brushDynamics,
    ...(dualTip ? { dualTip } : {}),
    mediaGroup: descriptor.mediaGroup,
    previewStyle: descriptor.previewStyle,
    shortName: descriptor.shortName,
    hint: descriptor.hint,
  };
}

/** Legacy materialization entry point. Its one-argument callback behavior remains unchanged. */
export function materializeStudioBrushPackSelection(
  value: unknown
): StudioBrushPackSelection | null {
  return materializeStudioBrushPackSelectionInternal(value, undefined, false);
}

/** Explicit opt-in materialization boundary for the next-generation dual-tip descriptor. */
export function materializeStudioBrushPackSelectionWithDualTip(
  value: unknown,
  dualTipValue: unknown
): StudioBrushPackSelection | null {
  return materializeStudioBrushPackSelectionInternal(value, dualTipValue, true);
}

/** Stable cache/collaboration key for a fully materialized library behavior. */
export function studioBrushPackRuntimeSignature(
  value: unknown
): string | null {
  const selection = materializeStudioBrushPackSelection(value);
  if (!selection) return null;
  return `${selection.runtimeBrushId}:${serializeStudioBrushDynamicsSettingsCanonical(selection.brushDynamics)}`;
}

/** Dual-tip-aware signature without changing the callback arity/semantics of the legacy helper. */
export function studioBrushPackRuntimeSignatureWithDualTip(
  value: unknown,
  dualTipValue: unknown
): string | null {
  const selection = materializeStudioBrushPackSelectionWithDualTip(value, dualTipValue);
  if (!selection?.dualTip) return null;
  const legacy = `${selection.runtimeBrushId}:${serializeStudioBrushDynamicsSettingsCanonical(selection.brushDynamics)}`;
  return `${legacy}:dual-tip:${JSON.stringify(selection.dualTip)}`;
}

/** Eager materialization is intentionally opt-in; the library loader may call this after import. */
export function materializeAllStudioBrushPackSelections(): readonly StudioBrushPackSelection[] {
  return STUDIO_BRUSH_PACK_DESCRIPTORS.map((descriptor) =>
    materializeStudioBrushPackSelection(descriptor.catalogId)!
  );
}

function invalidStudioBrushPackDualTipResult(): StudioDualTipResult {
  return {
    ok: false,
    error: {
      code: "invalid-request",
      stage: "validation",
    },
  };
}

function studioBrushPackTipMapToR8(
  selection: StudioBrushPackSelection,
  role: "primary" | "secondary",
  tip: NormalizedStudioBrushTipSettings,
): StudioBrushPackDualTipR8Asset {
  const map = buildStudioBrushTipAlphaMap(tip);
  const bytes = Uint8Array.from(
    map.alphas,
    (alpha) => Math.round(Math.min(1, Math.max(0, alpha)) * 255),
  );
  return Object.freeze({
    assetId: `brush-pack:${selection.catalogId}:dual-tip:${role}`,
    width: map.size,
    height: map.size,
    channel: "alpha" as const,
    bytes,
    field: Object.freeze({
      width: map.size,
      height: map.size,
      alpha: Object.freeze(Array.from(bytes, (alpha) => alpha / 255)),
    }),
  });
}

/**
 * One canonical R8 materialization shared by CPU authority, exact WebGPU and saved replay.
 *
 * Quantizing once at this boundary prevents the CPU oracle from sampling an f32 procedural map
 * while WebGPU samples a different R8 representation.
 */
export function materializeStudioBrushPackDualTipR8(
  selection: StudioBrushPackSelection,
): StudioBrushPackDualTipR8Materialization | null {
  const selectionSource = dualTipRecord(selection);
  if (
    !selectionSource
    || !Object.prototype.hasOwnProperty.call(selectionSource, "dualTip")
    || selectionSource.dualTip === undefined
    || selectionSource.dualTip === null
  ) return null;
  const brushDynamics = normalizeStudioBrushDynamicsSettings(
    dualTipOwn(selectionSource, "brushDynamics"),
  );
  const descriptor = normalizeStudioBrushPackDualTipDescriptor(
    selectionSource.dualTip,
    brushDynamics.dualBrush?.tip ?? brushDynamics.tip,
  );
  if (!descriptor) return null;
  return Object.freeze({
    descriptor,
    primary: studioBrushPackTipMapToR8(selection, "primary", brushDynamics.tip),
    secondary: studioBrushPackTipMapToR8(
      selection,
      "secondary",
      descriptor.secondaryTip,
    ),
  });
}

/**
 * Optional bridge into the authoritative dual-tip CPU oracle.
 *
 * A null return is a deliberate single-tip pass-through signal: callers must continue through
 * their established renderer unchanged. A present but malformed descriptor returns a fail-closed
 * validation error, while oracle work/stamp budget failures are forwarded without partial output.
 */
export function renderStudioBrushPackDualTipIfConfigured(
  selection: StudioBrushPackSelection,
  input: StudioBrushPackDualTipRenderInput
): StudioDualTipResult | null {
  const selectionSource = dualTipRecord(selection);
  if (!selectionSource) return invalidStudioBrushPackDualTipResult();
  if (
    !Object.prototype.hasOwnProperty.call(selectionSource, "dualTip")
    || selectionSource.dualTip === undefined
    || selectionSource.dualTip === null
  ) {
    return null;
  }
  const inputSource = dualTipRecord(input);
  if (!inputSource) return invalidStudioBrushPackDualTipResult();
  const brushDynamics = normalizeStudioBrushDynamicsSettings(
    dualTipOwn(selectionSource, "brushDynamics")
  );
  const materialized = materializeStudioBrushPackDualTipR8(selection);
  if (!materialized) return invalidStudioBrushPackDualTipResult();
  const { descriptor, primary, secondary } = materialized;
  const diameterValue = dualTipOwn(inputSource, "diameter");
  const diameter = diameterValue === undefined
    ? brushDynamics.width.base
    : diameterValue as number;
  const spacingRatioValue = dualTipOwn(inputSource, "spacingRatio");
  const spacingRatio = spacingRatioValue === undefined
    ? brushDynamics.spacingRatio
      ?? brushDynamics.spacing.base / Math.max(0.1, diameter)
    : spacingRatioValue as number;
  const seedValue = dualTipOwn(inputSource, "seed");
  const selectionOpacity = dualTipOwn(selectionSource, "defaultOpacity");
  const opacityValue = dualTipOwn(inputSource, "opacity");

  return renderStudioDualBrushTip({
    contractVersion: descriptor.contractVersion,
    primary: primary.field,
    secondary: secondary.field,
    samples: dualTipOwn(inputSource, "samples") as readonly StudioDualTipStrokeSample[],
    combineMode: descriptor.combineMode,
    diameter,
    spacingRatio,
    seed: (seedValue === undefined ? brushDynamics.seed : seedValue) as number,
    opacity: (
      opacityValue === undefined
        ? selectionOpacity
        : opacityValue
    ) as number | undefined,
    linearColor: dualTipOwn(inputSource, "linearColor") as
      | readonly [number, number, number]
      | undefined,
    primaryTransform: descriptor.primaryTransform,
    secondaryTransform: descriptor.secondaryTransform,
    dynamics: descriptor.dynamics,
    jitter: descriptor.jitter,
    output: dualTipOwn(inputSource, "output") as StudioDualTipOutputSurface,
    workBudget: dualTipOwn(inputSource, "workBudget") as number | undefined,
  });
}
