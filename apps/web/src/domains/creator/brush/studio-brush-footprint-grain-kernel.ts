/**
 * Pre-hoisted 9-tap affine footprint grain quadrature kernel for Studio dynamic brushes.
 *
 * Hoists stroke-level grain invariants (seed mixing, anchor coordinates, scale, contrast gain, and
 * plain-multiply depth vs texture combine mode) outside 30k+ per-dab loops and unrolls the 9-tap
 * rotated carrier quadrature with 0-ULP IEEE-754 parity against `resolveNormalizedStudioBrushFootprintGrainAlphaMultiplierAt`.
 */

import { resolveStudioBrushGrainMovementAnchor } from "./studio-brush-grain-movement";
import {
  resolveNormalizedStudioBrushGrainAlphaMultiplierAt,
  type NormalizedStudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";
import {
  applyStudioBrushTextureV1,
  studioBrushTextureIsPlainMultiplyV1,
  type NormalizedStudioBrushTextureSettingsV1,
} from "./studio-brush-texture-combine";

const INV_UINT32_RANGE = 1 / 0x1_0000_0000;
const MAX_UINT32 = 0xffff_ffff;

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function clampRadius(value: number): number {
  const abs = Math.abs(value);
  return abs <= 0 ? 0 : abs >= 1_000_000 ? 1_000_000 : abs;
}

function uint32(value: unknown, fallback: number): number {
  const n = finiteNumber(value, fallback);
  const clamped = n <= 0 ? 0 : n >= MAX_UINT32 ? MAX_UINT32 : n;
  return Math.trunc(clamped) >>> 0;
}

function finalizeHash(raw: number): number {
  let value = raw ^ (raw >>> 16);
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) * INV_UINT32_RANGE;
}

function smoothstep(value: number): number {
  const t = value <= 0 ? 0 : value >= 1 ? 1 : value;
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D value noise shared across point and footprint procedural grain samplers. */
export function evaluateStudioBrushValueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothstep(x - x0);
  const ty = smoothstep(y - y0);
  const xTerm0 = Math.imul(x0 | 0, 0x1f12_3bb5);
  const xTerm1 = Math.imul((x0 + 1) | 0, 0x1f12_3bb5);
  const ySeed0 = seed ^ Math.imul(y0 | 0, 0x5f35_6495);
  const ySeed1 = seed ^ Math.imul((y0 + 1) | 0, 0x5f35_6495);
  const h00 = finalizeHash(ySeed0 ^ xTerm0);
  const h01 = finalizeHash(ySeed1 ^ xTerm0);
  const top = h00 + (finalizeHash(ySeed0 ^ xTerm1) - h00) * tx;
  const bottom = h01 + (finalizeHash(ySeed1 ^ xTerm1) - h01) * tx;
  return top + (bottom - top) * ty;
}

export interface StudioBrushFootprintGrainKernel {
  readonly active: boolean;
  readonly moving: boolean;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly baseOriginX: number | undefined;
  readonly baseOriginY: number | undefined;
  readonly strokeSeed: number;
  readonly seed: number;
  readonly scale: number;
  readonly contrastGain: number;
  readonly plainDepth: number;
  readonly texture: NormalizedStudioBrushTextureSettingsV1 | undefined;
  readonly settings: NormalizedStudioBrushGrainSettings;
  readonly movingFallbackSettings: NormalizedStudioBrushGrainSettings;
}

export function createStudioBrushFootprintGrainKernel(
  strokeOriginX: number | undefined,
  strokeOriginY: number | undefined,
  strokeSeed: number,
  settings: NormalizedStudioBrushGrainSettings,
): StudioBrushFootprintGrainKernel {
  const active =
    settings.source?.kind !== "r8-texture-v1" && (Boolean(settings.texture) || settings.amount > 0);
  const moving = Boolean(settings.movement);
  const texture = settings.texture;
  const plainDepth = !texture
    ? settings.amount
    : studioBrushTextureIsPlainMultiplyV1(texture)
      ? texture.depth
      : -1;
  return {
    active,
    moving,
    anchorX: settings.space === "stroke-fixed" ? finiteNumber(strokeOriginX, 0) : 0,
    anchorY: settings.space === "stroke-fixed" ? finiteNumber(strokeOriginY, 0) : 0,
    baseOriginX: strokeOriginX,
    baseOriginY: strokeOriginY,
    strokeSeed,
    seed: (uint32(strokeSeed, 1) ^ settings.seed ^ 0xb7e1_5163) >>> 0,
    scale: settings.scale,
    contrastGain: 1 + settings.contrast * 4,
    plainDepth,
    texture,
    settings,
    movingFallbackSettings:
      moving && settings.space !== "stroke-fixed" ? { ...settings, space: "stroke-fixed" } : settings,
  };
}

function plainTapAlpha(
  rawSx: number,
  rawSy: number,
  anchorX: number,
  anchorY: number,
  scale: number,
  seed: number,
  contrastGain: number,
  plainDepth: number,
): number {
  const sx = Number.isFinite(rawSx) ? rawSx : 0;
  const sy = Number.isFinite(rawSy) ? rawSy : 0;
  const pattern = clamp01(
    (evaluateStudioBrushValueNoise((sx - anchorX) / scale, (sy - anchorY) / scale, seed) - 0.5) *
      contrastGain +
      0.5,
  );
  return clamp01(1 - plainDepth * (1 - pattern));
}

function textureTapAlpha(
  rawSx: number,
  rawSy: number,
  anchorX: number,
  anchorY: number,
  scale: number,
  seed: number,
  contrastGain: number,
  texture: NormalizedStudioBrushTextureSettingsV1,
  strokeSeed: number,
  dabIndex: number,
): number {
  const sx = Number.isFinite(rawSx) ? rawSx : 0;
  const sy = Number.isFinite(rawSy) ? rawSy : 0;
  const pattern = clamp01(
    (evaluateStudioBrushValueNoise((sx - anchorX) / scale, (sy - anchorY) / scale, seed) - 0.5) *
      contrastGain +
      0.5,
  );
  return applyStudioBrushTextureV1(texture, 1, pattern, strokeSeed, dabIndex);
}

/** Evaluate 9-tap footprint grain quadrature with 0-ULP IEEE-754 parity and zero heap allocations. */
export function evaluateStudioBrushFootprintGrainKernel(
  kernel: StudioBrushFootprintGrainKernel,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  angleRadians: number,
  dabIndex = 0,
  precomputedCos?: number,
  precomputedSin?: number,
): number {
  if (!kernel.active) return 1;
  const x = finiteNumber(centerX, 0);
  const y = finiteNumber(centerY, 0);
  const rx = clampRadius(finiteNumber(radiusX, 0));
  const ry = clampRadius(finiteNumber(radiusY, 0));
  const angle = finiteNumber(angleRadians, 0);

  let anchorX = kernel.anchorX;
  let anchorY = kernel.anchorY;
  if (kernel.moving) {
    const moved = resolveStudioBrushGrainMovementAnchor(
      kernel.settings,
      x,
      y,
      kernel.baseOriginX,
      kernel.baseOriginY,
    );
    if (rx <= 1e-6 && ry <= 1e-6) {
      return resolveNormalizedStudioBrushGrainAlphaMultiplierAt(
        x,
        y,
        moved.strokeOriginX,
        moved.strokeOriginY,
        kernel.strokeSeed,
        kernel.movingFallbackSettings,
        dabIndex,
      );
    }
    anchorX = finiteNumber(moved.strokeOriginX, 0);
    anchorY = finiteNumber(moved.strokeOriginY, 0);
  } else if (rx <= 1e-6 && ry <= 1e-6) {
    return resolveNormalizedStudioBrushGrainAlphaMultiplierAt(
      x,
      y,
      kernel.baseOriginX,
      kernel.baseOriginY,
      kernel.strokeSeed,
      kernel.settings,
      dabIndex,
    );
  }

  const cosine = precomputedCos ?? Math.cos(angle);
  const sine = precomputedSin ?? Math.sin(angle);
  const axX = 0.46 * rx * cosine, axY = 0.46 * rx * sine;
  const ayX = 0.46 * ry * sine, ayY = 0.46 * ry * cosine;
  const dxX = 0.32 * rx * cosine, dxY = 0.32 * rx * sine;
  const dyX = 0.32 * ry * sine, dyY = 0.32 * ry * cosine;
  const scale = kernel.scale, seed = kernel.seed, gain = kernel.contrastGain, depth = kernel.plainDepth;

  if (depth >= 0) {
    const t0 = plainTapAlpha(x, y, anchorX, anchorY, scale, seed, gain, depth);
    const t1 = plainTapAlpha(x - axX, y - axY, anchorX, anchorY, scale, seed, gain, depth);
    const t2 = plainTapAlpha(x + axX, y + axY, anchorX, anchorY, scale, seed, gain, depth);
    const t3 = plainTapAlpha(x + ayX, y - ayY, anchorX, anchorY, scale, seed, gain, depth);
    const t4 = plainTapAlpha(x - ayX, y + ayY, anchorX, anchorY, scale, seed, gain, depth);
    const t5 = plainTapAlpha(x - dxX + dyX, y - dxY - dyY, anchorX, anchorY, scale, seed, gain, depth);
    const t6 = plainTapAlpha(x + dxX + dyX, y + dxY - dyY, anchorX, anchorY, scale, seed, gain, depth);
    const t7 = plainTapAlpha(x - dxX - dyX, y - dxY + dyY, anchorX, anchorY, scale, seed, gain, depth);
    const t8 = plainTapAlpha(x + dxX - dyX, y + dxY + dyY, anchorX, anchorY, scale, seed, gain, depth);
    const weighted =
      (((((((t0 * 4 + t1) + t2) + t3) + t4) + t5 * 0.75) + t6 * 0.75) + t7 * 0.75) + t8 * 0.75;
    return clamp01(weighted / 11);
  }

  const tex = kernel.texture!;
  const sSeed = kernel.strokeSeed;
  const u0 = textureTapAlpha(x, y, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u1 = textureTapAlpha(x - axX, y - axY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u2 = textureTapAlpha(x + axX, y + axY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u3 = textureTapAlpha(x + ayX, y - ayY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u4 = textureTapAlpha(x - ayX, y + ayY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u5 = textureTapAlpha(x - dxX + dyX, y - dxY - dyY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u6 = textureTapAlpha(x + dxX + dyX, y + dxY - dyY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u7 = textureTapAlpha(x - dxX - dyX, y - dxY + dyY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const u8 = textureTapAlpha(x + dxX - dyX, y + dxY + dyY, anchorX, anchorY, scale, seed, gain, tex, sSeed, dabIndex);
  const weighted =
    (((((((u0 * 4 + u1) + u2) + u3) + u4) + u5 * 0.75) + u6 * 0.75) + u7 * 0.75) + u8 * 0.75;
  return clamp01(weighted / 11);
}
