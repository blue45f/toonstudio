/**
 * Pre-hoisted 9-tap affine footprint and point grain kernel with 2×2 parity-indexed cell memoization
 * and register-hoisted 9-tap quadrature evaluation.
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
const UNSET_CELL = 0x7fffffff;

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
  /** The four grain-derived fields below follow `retargetStudioBrushFootprintGrainKernel`. */
  plainDepth: number;
  texture: NormalizedStudioBrushTextureSettingsV1 | undefined;
  settings: NormalizedStudioBrushGrainSettings;
  movingFallbackSettings: NormalizedStudioBrushGrainSettings;
  readonly cellX: Int32Array;
  readonly cellY: Int32Array;
  readonly cellCoeff: Float64Array;
  lastIx: number;
  lastIy: number;
  lastH00: number;
  lastDTop: number;
  lastH01: number;
  lastDBot: number;
}

function plainDepthOf(settings: NormalizedStudioBrushGrainSettings): number {
  const { texture } = settings;
  return !texture ? settings.amount : studioBrushTextureIsPlainMultiplyV1(texture) ? texture.depth : -1;
}

function movingFallbackOf(settings: NormalizedStudioBrushGrainSettings): NormalizedStudioBrushGrainSettings {
  return settings.movement && settings.space !== "stroke-fixed" ? { ...settings, space: "stroke-fixed" } : settings;
}

export function createStudioBrushFootprintGrainKernel(
  strokeOriginX: number | undefined,
  strokeOriginY: number | undefined,
  strokeSeed: number,
  settings: NormalizedStudioBrushGrainSettings,
): StudioBrushFootprintGrainKernel {
  const active =
    settings.source === undefined && settings.tile === undefined && (Boolean(settings.texture) || settings.amount > 0);
  return {
    active,
    moving: Boolean(settings.movement),
    anchorX: settings.space === "stroke-fixed" ? finiteNumber(strokeOriginX, 0) : 0,
    anchorY: settings.space === "stroke-fixed" ? finiteNumber(strokeOriginY, 0) : 0,
    baseOriginX: strokeOriginX,
    baseOriginY: strokeOriginY,
    strokeSeed,
    seed: (uint32(strokeSeed, 1) ^ settings.seed ^ 0xb7e1_5163) >>> 0,
    scale: settings.scale,
    contrastGain: 1 + settings.contrast * 4,
    plainDepth: plainDepthOf(settings),
    texture: settings.texture,
    settings,
    movingFallbackSettings: movingFallbackOf(settings),
    cellX: new Int32Array([UNSET_CELL, UNSET_CELL, UNSET_CELL, UNSET_CELL]),
    cellY: new Int32Array([UNSET_CELL, UNSET_CELL, UNSET_CELL, UNSET_CELL]),
    cellCoeff: new Float64Array(16),
    lastIx: UNSET_CELL,
    lastIy: UNSET_CELL,
    lastH00: 0,
    lastDTop: 0,
    lastH01: 0,
    lastDBot: 0,
  };
}

/**
 * Points a stroke's kernel at one dab's grain. Only the texture section may differ from the settings
 * the kernel was created with (`createStudioBrushDabGrainResolver`): the pattern, scale, anchor and
 * seed stay the stroke's, so the memoized noise cells remain valid across dabs.
 */
export function retargetStudioBrushFootprintGrainKernel(
  kernel: StudioBrushFootprintGrainKernel,
  settings: NormalizedStudioBrushGrainSettings,
): void {
  if (kernel.settings === settings) return;
  kernel.plainDepth = plainDepthOf(settings);
  kernel.texture = settings.texture;
  kernel.settings = settings;
  kernel.movingFallbackSettings = movingFallbackOf(settings);
}

function evaluateKernelNoiseMemoized(
  kernel: StudioBrushFootprintGrainKernel,
  x: number,
  y: number,
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const txR = x - x0;
  const txC = txR <= 0 ? 0 : txR >= 1 ? 1 : txR;
  const tx = txC * txC * (3 - 2 * txC);
  const tyR = y - y0;
  const tyC = tyR <= 0 ? 0 : tyR >= 1 ? 1 : tyR;
  const ty = tyC * tyC * (3 - 2 * tyC);
  const ix = x0 | 0;
  const iy = y0 | 0;
  if (ix === kernel.lastIx && iy === kernel.lastIy && x0 === ix && y0 === iy) {
    const top = kernel.lastH00 + kernel.lastDTop * tx;
    const bottom = kernel.lastH01 + kernel.lastDBot * tx;
    return top + (bottom - top) * ty;
  }
  if (x0 === ix && y0 === iy && ix !== UNSET_CELL && iy !== UNSET_CELL) {
    const slot = ((ix & 1) << 1) | (iy & 1);
    const base = slot << 2;
    const cellX = kernel.cellX;
    const cellY = kernel.cellY;
    const coeff = kernel.cellCoeff;
    let h00: number;
    let dTop: number;
    let h01: number;
    let dBot: number;
    if (cellX[slot] === ix && cellY[slot] === iy) {
      h00 = coeff[base]!;
      dTop = coeff[base + 1]!;
      h01 = coeff[base + 2]!;
      dBot = coeff[base + 3]!;
    } else {
      const seed = kernel.seed;
      const xTerm0 = Math.imul(ix, 0x1f12_3bb5);
      const xTerm1 = Math.imul((ix + 1) | 0, 0x1f12_3bb5);
      const ySeed0 = seed ^ Math.imul(iy, 0x5f35_6495);
      const ySeed1 = seed ^ Math.imul((iy + 1) | 0, 0x5f35_6495);
      h00 = finalizeHash(ySeed0 ^ xTerm0);
      dTop = finalizeHash(ySeed0 ^ xTerm1) - h00;
      h01 = finalizeHash(ySeed1 ^ xTerm0);
      dBot = finalizeHash(ySeed1 ^ xTerm1) - h01;
      cellX[slot] = ix;
      cellY[slot] = iy;
      coeff[base] = h00;
      coeff[base + 1] = dTop;
      coeff[base + 2] = h01;
      coeff[base + 3] = dBot;
    }
    kernel.lastIx = ix;
    kernel.lastIy = iy;
    kernel.lastH00 = h00;
    kernel.lastDTop = dTop;
    kernel.lastH01 = h01;
    kernel.lastDBot = dBot;
    const top = h00 + dTop * tx;
    const bottom = h01 + dBot * tx;
    return top + (bottom - top) * ty;
  }
  return evaluateStudioBrushValueNoise(x, y, kernel.seed);
}

const TAP_COORDS_SCRATCH = new Float64Array(18);

function textureTapAlpha(
  kernel: StudioBrushFootprintGrainKernel,
  rawSx: number,
  rawSy: number,
  anchorX: number,
  anchorY: number,
  scale: number,
  contrastGain: number,
  texture: NormalizedStudioBrushTextureSettingsV1,
  strokeSeed: number,
  dabIndex: number,
): number {
  const sx = Number.isFinite(rawSx) ? rawSx : 0;
  const sy = Number.isFinite(rawSy) ? rawSy : 0;
  const pattern = clamp01(
    (evaluateKernelNoiseMemoized(kernel, (sx - anchorX) / scale, (sy - anchorY) / scale) - 0.5) *
      contrastGain +
      0.5,
  );
  return applyStudioBrushTextureV1(texture, 1, pattern, strokeSeed, dabIndex);
}

/** Resolve the per-dab grain anchor once for all sub-samples of a sampled-tip dab. */
export function resolveStudioBrushGrainKernelDabAnchorInto(
  kernel: StudioBrushFootprintGrainKernel,
  centerX: number,
  centerY: number,
  out2: Float64Array,
): void {
  if (!kernel.moving) {
    out2[0] = kernel.anchorX;
    out2[1] = kernel.anchorY;
    return;
  }
  const moved = resolveStudioBrushGrainMovementAnchor(
    kernel.settings,
    centerX,
    centerY,
    kernel.baseOriginX,
    kernel.baseOriginY,
  );
  out2[0] = finiteNumber(moved.strokeOriginX, 0);
  out2[1] = finiteNumber(moved.strokeOriginY, 0);
}

/** Evaluate point-sampled procedural grain using pre-resolved dab anchor and 1-cell + 2×2 memoization. */
export function evaluateStudioBrushPointGrainAtAnchor(
  kernel: StudioBrushFootprintGrainKernel,
  sampleX: number,
  sampleY: number,
  anchorX: number,
  anchorY: number,
  dabIndex = 0,
): number {
  if (!kernel.active) return 1;
  const depth = kernel.plainDepth;
  if (depth >= 0) {
    if (!kernel.texture && depth <= 0) return 1;
    const sx = Number.isFinite(sampleX) ? sampleX : 0;
    const sy = Number.isFinite(sampleY) ? sampleY : 0;
    const rawP =
      (evaluateKernelNoiseMemoized(kernel, (sx - anchorX) / kernel.scale, (sy - anchorY) / kernel.scale) - 0.5) *
        kernel.contrastGain +
      0.5;
    const pattern = rawP <= 0 ? 0 : rawP >= 1 ? 1 : rawP;
    const res = 1 - depth * (1 - pattern);
    return res <= 0 ? 0 : res >= 1 ? 1 : res;
  }
  return textureTapAlpha(
    kernel,
    sampleX,
    sampleY,
    anchorX,
    anchorY,
    kernel.scale,
    kernel.contrastGain,
    kernel.texture!,
    kernel.strokeSeed,
    dabIndex,
  );
}

/** Evaluate 9-tap footprint grain quadrature with 0-ULP IEEE-754 parity and register-cached cell state. */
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
  const scale = kernel.scale, gain = kernel.contrastGain, depth = kernel.plainDepth;

  if (depth >= 0) {
    const taps = TAP_COORDS_SCRATCH;
    taps[0] = x; taps[1] = y;
    taps[2] = x - axX; taps[3] = y - axY;
    taps[4] = x + axX; taps[5] = y + axY;
    taps[6] = x + ayX; taps[7] = y - ayY;
    taps[8] = x - ayX; taps[9] = y + ayY;
    taps[10] = x - dxX + dyX; taps[11] = y - dxY - dyY;
    taps[12] = x + dxX + dyX; taps[13] = y + dxY - dyY;
    taps[14] = x - dxX - dyX; taps[15] = y - dxY + dyY;
    taps[16] = x + dxX - dyX; taps[17] = y + dxY + dyY;

    const latticeLimit = 1e9 * scale;
    const safeIntLattice =
      Number.isFinite(cosine) && Number.isFinite(sine)
      && Math.abs(x - anchorX) + rx + ry < latticeLimit
      && Math.abs(y - anchorY) + rx + ry < latticeLimit;
    const cellX = kernel.cellX, cellY = kernel.cellY, coeff = kernel.cellCoeff, seed = kernel.seed;
    let regIx = kernel.lastIx, regIy = kernel.lastIy;
    let h00 = kernel.lastH00, dTop = kernel.lastDTop, h01 = kernel.lastH01, dBot = kernel.lastDBot;
    let weighted = 0;

    if (safeIntLattice) {
      for (let t = 0; t < 9; t += 1) {
        const nx = (taps[t * 2]! - anchorX) / scale, ny = (taps[t * 2 + 1]! - anchorY) / scale;
        const x0 = Math.floor(nx), y0 = Math.floor(ny);
        const ix = x0 | 0, iy = y0 | 0;
        if (ix !== regIx || iy !== regIy) {
          const slot = ((ix & 1) << 1) | (iy & 1), base = slot << 2;
          if (cellX[slot] === ix && cellY[slot] === iy) {
            h00 = coeff[base]!; dTop = coeff[base + 1]!; h01 = coeff[base + 2]!; dBot = coeff[base + 3]!;
          } else {
            const xTerm0 = Math.imul(ix, 0x1f12_3bb5), xTerm1 = Math.imul((ix + 1) | 0, 0x1f12_3bb5);
            const ySeed0 = seed ^ Math.imul(iy, 0x5f35_6495), ySeed1 = seed ^ Math.imul((iy + 1) | 0, 0x5f35_6495);
            h00 = finalizeHash(ySeed0 ^ xTerm0); dTop = finalizeHash(ySeed0 ^ xTerm1) - h00;
            h01 = finalizeHash(ySeed1 ^ xTerm0); dBot = finalizeHash(ySeed1 ^ xTerm1) - h01;
            cellX[slot] = ix; cellY[slot] = iy;
            coeff[base] = h00; coeff[base + 1] = dTop; coeff[base + 2] = h01; coeff[base + 3] = dBot;
          }
          regIx = ix; regIy = iy;
        }
        const txR = nx - x0, txC = txR <= 0 ? 0 : txR >= 1 ? 1 : txR, tx = txC * txC * (3 - 2 * txC);
        const tyR = ny - y0, tyC = tyR <= 0 ? 0 : tyR >= 1 ? 1 : tyR, ty = tyC * tyC * (3 - 2 * tyC);
        const top = h00 + dTop * tx, bottom = h01 + dBot * tx;
        const rawP = (top + (bottom - top) * ty - 0.5) * gain + 0.5;
        const pattern = rawP <= 0 ? 0 : rawP >= 1 ? 1 : rawP;
        const rawA = 1 - depth * (1 - pattern);
        const tapAlpha = rawA <= 0 ? 0 : rawA >= 1 ? 1 : rawA;
        weighted += t === 0 ? tapAlpha * 4 : t < 5 ? tapAlpha : tapAlpha * 0.75;
      }
      kernel.lastIx = regIx; kernel.lastIy = regIy;
      kernel.lastH00 = h00; kernel.lastDTop = dTop; kernel.lastH01 = h01; kernel.lastDBot = dBot;
      return clamp01(weighted / 11);
    }

    for (let t = 0; t < 9; t += 1) {
      const rawSx = taps[t * 2]!, rawSy = taps[t * 2 + 1]!;
      const sx = Number.isFinite(rawSx) ? rawSx : 0, sy = Number.isFinite(rawSy) ? rawSy : 0;
      const noise = evaluateKernelNoiseMemoized(kernel, (sx - anchorX) / scale, (sy - anchorY) / scale);
      const rawP = (noise - 0.5) * gain + 0.5;
      const pattern = rawP <= 0 ? 0 : rawP >= 1 ? 1 : rawP;
      const rawA = 1 - depth * (1 - pattern);
      const tapAlpha = rawA <= 0 ? 0 : rawA >= 1 ? 1 : rawA;
      weighted += t === 0 ? tapAlpha * 4 : t < 5 ? tapAlpha : tapAlpha * 0.75;
    }
    return clamp01(weighted / 11);
  }

  const tex = kernel.texture!;
  const sSeed = kernel.strokeSeed;
  const u0 = textureTapAlpha(kernel, x, y, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u1 = textureTapAlpha(kernel, x - axX, y - axY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u2 = textureTapAlpha(kernel, x + axX, y + axY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u3 = textureTapAlpha(kernel, x + ayX, y - ayY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u4 = textureTapAlpha(kernel, x - ayX, y + ayY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u5 = textureTapAlpha(kernel, x - dxX + dyX, y - dxY - dyY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u6 = textureTapAlpha(kernel, x + dxX + dyX, y + dxY - dyY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u7 = textureTapAlpha(kernel, x - dxX - dyX, y - dxY + dyY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const u8 = textureTapAlpha(kernel, x + dxX - dyX, y + dxY + dyY, anchorX, anchorY, scale, gain, tex, sSeed, dabIndex);
  const weighted =
    (((((((u0 * 4 + u1) + u2) + u3) + u4) + u5 * 0.75) + u6 * 0.75) + u7 * 0.75) + u8 * 0.75;
  return clamp01(weighted / 11);
}
