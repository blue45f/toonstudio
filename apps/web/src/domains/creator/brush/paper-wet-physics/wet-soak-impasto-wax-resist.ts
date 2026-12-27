/**
 * 수채/잉크 모세관 스며들기 & 웨트 엣지 · 2.5D 임파스토 Sobel 실시간 광원 셰이딩 ·
 * 이종 매체 물리 상호작용(왁스 레지스트 / 떡지우개 / 찰필).
 */

import { tryWasmApplyCrossMediaRgba, tryWasmApplyImpastoSobelReliefRgba, tryWasmDepositImpastoBristleRidge, tryWasmSimulateCapillarySoakRgba } from "../../wasm64/runtime-bridge/studio-wasm64-natural-media-bridge";
import {
  PAPER_PRESETS, getWorldPaperHeightfieldTile, samplePaperHeightFast,
  type PaperPresetId,
} from "./world-paper-heightfield";

export {
  DIRTY_TILE_SIZE,
  DirtyTileCompositor256,
  type DirtyTileCompositorMetrics,
  type DirtyTileFlushResult,
  type TileLayerBlendMode,
} from "./dirty-tile-compositor";

export type CrossMediaInteractionMode = "wax-resist" | "kneaded-eraser" | "blending-stump";

export interface CapillarySoakOptions {
  readonly paperPreset: PaperPresetId; readonly paperScale?: number; readonly paperSeed?: number;
  readonly wetnessMap?: Float32Array; readonly soakStrength?: number; readonly wetEdgeStrength?: number;
  readonly granulationStrength?: number; readonly iterations?: number;
  readonly paperBackground?: readonly [number, number, number];
}

export interface CapillarySoakResult {
  readonly rgba: Uint8ClampedArray; readonly wetness: Float32Array;
  readonly diffusedPixelCount: number; readonly wetEdgePixelCount: number;
  readonly meanInteriorOpticalDensity: number; readonly meanEdgeOpticalDensity: number;
  readonly wetEdgeRingRatio: number;
}

export interface ImpastoLightingOptions {
  readonly lightAzimuthDeg: number; readonly lightElevationDeg?: number; readonly reliefDepth?: number;
  readonly specularStrength?: number; readonly shadowStrength?: number;
  readonly paperPreset?: PaperPresetId; readonly ambientPaperInfluence?: number; readonly paperSeed?: number;
}

export interface ImpastoLightingResult {
  readonly rgba: Uint8ClampedArray; readonly litPixelCount: number;
  readonly highlightPixelCount: number; readonly shadowPixelCount: number;
  readonly maxLuminanceBoost: number; readonly maxShadowDrop: number;
}

export interface ImpastoBristleRidgeParams {
  readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number;
  readonly radiusPx: number; readonly pigmentRgb: readonly [number, number, number];
  readonly thickness?: number; readonly bristleCount?: number; readonly opacity?: number;
}

export interface CrossMediaInteractionInput {
  readonly mode: CrossMediaInteractionMode; readonly baseRgba: Uint8ClampedArray;
  readonly width: number; readonly height: number; readonly paperPreset: PaperPresetId;
  readonly paperScale?: number; readonly paperSeed?: number;
  readonly paperBackground?: readonly [number, number, number];
  readonly waxMask?: Float32Array; readonly watercolorRgba?: Uint8ClampedArray;
  readonly watercolorColor?: readonly [number, number, number]; readonly watercolorMask?: Float32Array;
  readonly watercolorCoverage?: number; readonly resistStrength?: number;
  readonly toolMask?: Float32Array; readonly strength?: number; readonly smudgeRadiusPx?: number;
}

export interface CrossMediaInteractionResult {
  readonly mode: CrossMediaInteractionMode; readonly rgba: Uint8ClampedArray;
  readonly affectedPixelCount: number; readonly waxProtectedPixels: number;
  readonly openValleyPaintedPixels: number; readonly waxResistRejectionRatio: number;
  readonly peakLiftDelta: number; readonly valleyLiftDelta: number; readonly valleyFillDelta: number;
  readonly toothVarianceBefore: number; readonly toothVarianceAfter: number;
}

const INV_255 = 1 / 255;
const INV_765 = 1 / 765;
const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
const pixelLuminance = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function opticalDensity(r: number, g: number, b: number, a: number, pR: number, pG: number, pB: number): number {
  if (a <= 0) return 0;
  const dr = Math.abs(pR - r) * INV_255;
  const dg = Math.abs(pG - g) * INV_255;
  const db = Math.abs(pB - b) * INV_255;
  return clamp01((0.3 * dr + 0.5 * dg + 0.2 * db + Math.max(dr, dg, db) * 0.55) * (a * INV_255));
}

/** 수채/잉크 모세관 스며들기와 웨트 엣지(마르는 가장자리 안료 농축)를 실제 RGBA 버퍼에서 시뮬레이션한다. */
export function simulateCapillarySoakAndWetEdge(
  rgba: Uint8ClampedArray, width: number, height: number, options: CapillarySoakOptions,
): CapillarySoakResult {
  const pixelCount = width * height;
  const outRgba = new Uint8ClampedArray(rgba);
  const spec = PAPER_PRESETS[options.paperPreset];
  const paperRgb = options.paperBackground ?? spec.basePaperRgb;
  const [pR, pG, pB] = paperRgb;
  const paperTile = getWorldPaperHeightfieldTile(options.paperPreset, options.paperSeed ?? 1337);
  const invScale = 1 / Math.max(0.1, options.paperScale ?? 1);
  const soakStrength = clamp01(options.soakStrength ?? 0.65);
  const wetEdgeStrength = clamp01(options.wetEdgeStrength ?? 0.75);
  const granulationStrength = clamp01(options.granulationStrength ?? 0.45);
  const iterations = Math.max(1, Math.min(8, Math.round(options.iterations ?? 3)));

  const paperHeights = new Float32Array(pixelCount);
  for (let y = 0; y < height; y += 1) { const row = y * width; for (let x = 0; x < width; x += 1) paperHeights[row + x] = samplePaperHeightFast(paperTile, x + 0.5, y + 0.5, invScale); }
  const wasmSoak = tryWasmSimulateCapillarySoakRgba(rgba, paperHeights, options.wetnessMap ?? null, width, height, iterations, [pR, pG, pB, spec.absorbency, soakStrength, wetEdgeStrength, granulationStrength]);
  if (wasmSoak) return wasmSoak;
  let [curDens, nxtDens] = [new Float32Array(pixelCount), new Float32Array(pixelCount)];
  let [curWet, nxtWet] = [new Float32Array(pixelCount), new Float32Array(pixelCount)];
  let [curR, nxtR] = [new Float32Array(pixelCount), new Float32Array(pixelCount)];
  let [curG, nxtG] = [new Float32Array(pixelCount), new Float32Array(pixelCount)];
  let [curB, nxtB] = [new Float32Array(pixelCount), new Float32Array(pixelCount)];

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const off = idx * 4;
      const r = rgba[off] ?? pR;
      const g = rgba[off + 1] ?? pG;
      const b = rgba[off + 2] ?? pB;
      const dens = opticalDensity(r, g, b, rgba[off + 3] ?? 255, pR, pG, pB);
      curDens[idx] = dens;
      curWet[idx] = options.wetnessMap ? clamp01(options.wetnessMap[idx] ?? 0) : clamp01(dens * 1.45);
      const invMix = dens > 0.015 ? 1 / Math.max(0.25, Math.min(1, dens * 1.25)) : 0;
      curR[idx] = invMix > 0 ? clampByte(pR + (r - pR) * invMix) : pR;
      curG[idx] = invMix > 0 ? clampByte(pG + (g - pG) * invMix) : pG;
      curB[idx] = invMix > 0 ? clampByte(pB + (b - pB) * invMix) : pB;
    }
  }

  const baseTransfer = soakStrength * (0.28 + 0.52 * spec.absorbency) * 0.24;
  const massR = new Float32Array(pixelCount);
  const massG = new Float32Array(pixelCount);
  const massB = new Float32Array(pixelCount);

  for (let iter = 0; iter < iterations; iter += 1) {
    nxtDens.set(curDens); nxtWet.set(curWet); nxtR.set(curR); nxtG.set(curG); nxtB.set(curB);
    for (let i = 0; i < pixelCount; i += 1) {
      const m = curDens[i]!;
      massR[i] = curR[i]! * m;
      massG[i] = curG[i]! * m;
      massB[i] = curB[i]! * m;
    }
    for (let y = 1; y < height - 1; y += 1) {
      const row = y * width;
      for (let x = 1; x < width - 1; x += 1) {
        const idx = row + x;
        const w = curWet[idx]!;
        const d = curDens[idx]!;
        if (w <= 0.02 || d <= 0.005) continue;
        const n0 = idx - 1, n1 = idx + 1, n2 = idx - width, n3 = idx + width;
        const w0 = 0.25 + 0.75 * (1 - paperHeights[n0]!);
        const w1 = 0.25 + 0.75 * (1 - paperHeights[n1]!);
        const w2 = 0.25 + 0.75 * (1 - paperHeights[n2]!);
        const w3 = 0.25 + 0.75 * (1 - paperHeights[n3]!);
        const invWSum = 1 / (w0 + w1 + w2 + w3);
        const outFlow = baseTransfer * w;
        const lostD = d * outFlow;
        const lostW = w * outFlow * 0.85;
        const cR = curR[idx]!, cG = curG[idx]!, cB = curB[idx]!;
        nxtDens[idx] = nxtDens[idx]! - lostD;
        nxtWet[idx] = nxtWet[idx]! - lostW;
        massR[idx] = massR[idx]! - cR * lostD;
        massG[idx] = massG[idx]! - cG * lostD;
        massB[idx] = massB[idx]! - cB * lostD;
        let share = w0 * invWSum, addD = lostD * share;
        nxtDens[n0] = nxtDens[n0]! + addD; nxtWet[n0] = Math.min(1, nxtWet[n0]! + lostW * share);
        massR[n0] = massR[n0]! + cR * addD; massG[n0] = massG[n0]! + cG * addD; massB[n0] = massB[n0]! + cB * addD;
        share = w1 * invWSum; addD = lostD * share;
        nxtDens[n1] = nxtDens[n1]! + addD; nxtWet[n1] = Math.min(1, nxtWet[n1]! + lostW * share);
        massR[n1] = massR[n1]! + cR * addD; massG[n1] = massG[n1]! + cG * addD; massB[n1] = massB[n1]! + cB * addD;
        share = w2 * invWSum; addD = lostD * share;
        nxtDens[n2] = nxtDens[n2]! + addD; nxtWet[n2] = Math.min(1, nxtWet[n2]! + lostW * share);
        massR[n2] = massR[n2]! + cR * addD; massG[n2] = massG[n2]! + cG * addD; massB[n2] = massB[n2]! + cB * addD;
        share = w3 * invWSum; addD = lostD * share;
        nxtDens[n3] = nxtDens[n3]! + addD; nxtWet[n3] = Math.min(1, nxtWet[n3]! + lostW * share);
        massR[n3] = massR[n3]! + cR * addD; massG[n3] = massG[n3]! + cG * addD; massB[n3] = massB[n3]! + cB * addD;
      }
    }
    for (let i = 0; i < pixelCount; i += 1) {
      const m = nxtDens[i]!;
      if (m > 0.004) {
        const invM = 1 / m;
        nxtR[i] = clampByte(massR[i]! * invM);
        nxtG[i] = clampByte(massG[i]! * invM);
        nxtB[i] = clampByte(massB[i]! * invM);
      }
    }
    [curDens, nxtDens] = [nxtDens, curDens];
    [curWet, nxtWet] = [nxtWet, curWet];
    [curR, nxtR] = [nxtR, curR];
    [curG, nxtG] = [nxtG, curG];
    [curB, nxtB] = [nxtB, curB];
  }

  let diffusedPixelCount = 0;
  let wetEdgePixelCount = 0;
  let interiorDensitySum = 0;
  let interiorCount = 0;
  let edgeDensitySum = 0;
  let edgeCount = 0;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const dens = curDens[idx]!;
      const wet = curWet[idx]!;
      if (dens <= 0.005) continue;
      const origOff = idx * 4;
      const origA = rgba[origOff + 3] ?? 255;
      const origDens = opticalDensity(
        rgba[origOff] ?? pR, rgba[origOff + 1] ?? pG,
        rgba[origOff + 2] ?? pB, origA, pR, pG, pB,
      );
      if (origDens <= 0.01 && dens > 0.015) diffusedPixelCount += 1;

      const wL = x > 0 ? curWet[idx - 1]! : 0;
      const wR = x < width - 1 ? curWet[idx + 1]! : 0;
      const wT = y > 0 ? curWet[idx - width]! : 0;
      const wB = y < height - 1 ? curWet[idx + width]! : 0;
      const minW = Math.min(wL, wR, wT, wB);
      const wgX = wR - wL, wgY = wB - wT;
      const edgeFactor = clamp01(Math.max(Math.sqrt(wgX * wgX + wgY * wgY) * 0.775, clamp01((wet - minW) * 1.45)));
      const isWetEdge = wet > 0.07 && edgeFactor > 0.22 && minW < wet * 0.85;

      let finalDens = dens;
      if (isWetEdge && wetEdgeStrength > 0) {
        finalDens = dens * (1 + wetEdgeStrength * edgeFactor * 0.92);
        wetEdgePixelCount += 1;
      } else if (wet > 0.18 && wetEdgeStrength > 0) {
        finalDens = dens * (1 - wetEdgeStrength * 0.16);
      }
      finalDens *= 1 + granulationStrength * (0.5 - paperHeights[idx]!) * 0.48;

      const absorbAlpha = clamp01(1 - Math.exp(-finalDens * 2.05));
      const invAbsorb = 1 - absorbAlpha;
      const deepenAbsorb = (finalDens > 0.42 ? Math.max(0.58, 1 - (finalDens - 0.42) * 0.38) : 1) * absorbAlpha;
      const outR = clampByte(pR * invAbsorb + curR[idx]! * deepenAbsorb);
      const outG = clampByte(pG * invAbsorb + curG[idx]! * deepenAbsorb);
      const outB = clampByte(pB * invAbsorb + curB[idx]! * deepenAbsorb);
      const outA = Math.max(origA, clampByte(absorbAlpha * 255));
      outRgba[origOff] = outR;
      outRgba[origOff + 1] = outG;
      outRgba[origOff + 2] = outB;
      outRgba[origOff + 3] = outA;

      const measured = opticalDensity(outR, outG, outB, outA, pR, pG, pB);
      if (isWetEdge) { edgeDensitySum += measured; edgeCount += 1; }
      else if (wet > 0.25) { interiorDensitySum += measured; interiorCount += 1; }
    }
  }
  const meanInterior = interiorCount > 0 ? interiorDensitySum / interiorCount : 0;
  const meanEdge = edgeCount > 0 ? edgeDensitySum / edgeCount : meanInterior;
  return {
    rgba: outRgba, wetness: curWet, diffusedPixelCount, wetEdgePixelCount,
    meanInteriorOpticalDensity: meanInterior, meanEdgeOpticalDensity: meanEdge,
    wetEdgeRingRatio: meanInterior > 1e-4 ? meanEdge / meanInterior : 1,
  };
}

/** 유화/아크릴/두꺼운 크레파스 붓모 고랑을 RGBA와 Float32 높이 채널에 동시 기록한다. */
export function depositImpastoBristleRidge(
  rgba: Uint8ClampedArray, heightField: Float32Array, width: number, height: number, params: ImpastoBristleRidgeParams,
): number {
  const wasmTouched = tryWasmDepositImpastoBristleRidge(rgba, heightField, width, height, [params.x0, params.y0, params.x1, params.y1, params.radiusPx, params.pigmentRgb[0], params.pigmentRgb[1], params.pigmentRgb[2], params.thickness ?? 0.9, params.bristleCount ?? 7, params.opacity ?? 0.94]);
  if (wasmTouched !== null) return wasmTouched;
  const dx = params.x1 - params.x0;
  const dy = params.y1 - params.y0;
  const length = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(length * 1.4));
  const nx = length > 1e-4 ? -dy / length : 0;
  const ny = length > 1e-4 ? dx / length : 1;
  const radius = Math.max(1.5, params.radiusPx);
  const radiusSq = radius * radius;
  const invRadius = 1 / radius;
  const thickness = Math.max(0.1, params.thickness ?? 0.9);
  const bristles = Math.max(3, Math.round(params.bristleCount ?? 7));
  const bristleFreq = Math.PI * bristles;
  const opacity = clamp01(params.opacity ?? 0.94);
  const [pigR, pigG, pigB] = params.pigmentRgb;
  const rCeil = Math.ceil(radius) + 1;
  const invSteps = 1 / steps;
  let touched = 0;

  for (let s = 0; s <= steps; s += 1) {
    const t = s * invSteps;
    const cx = params.x0 + dx * t;
    const cy = params.y0 + dy * t;
    const minX = Math.max(0, Math.floor(cx - rCeil));
    const maxX = Math.min(width - 1, Math.ceil(cx + rCeil));
    const minY = Math.max(0, Math.floor(cy - rCeil));
    const maxY = Math.min(height - 1, Math.ceil(cy + rCeil));
    for (let py = minY; py <= maxY; py += 1) {
      const row = py * width;
      const ry = py + 0.5 - cy;
      const rySq = ry * ry;
      if (rySq > radiusSq) continue;
      const ryNy = ry * ny;
      for (let px = minX; px <= maxX; px += 1) {
        const rx = px + 0.5 - cx;
        const d2 = rx * rx + rySq;
        if (d2 > radiusSq) continue;
        const norm = Math.sqrt(d2) * invRadius;
        const furrow = 0.62 + 0.38 * Math.cos(((rx * nx + ryNy) * invRadius) * bristleFreq);
        const shoulderDelta = (norm - 0.72) * 6.25;
        const shoulder = 1 - norm * norm * 0.55 + Math.exp(-(shoulderDelta * shoulderDelta)) * 0.45;
        const localHeight = thickness * shoulder * furrow * (1 - smoothstep(0.86, 1.0, norm));
        const alpha = opacity * (1 - smoothstep(0.78, 1.0, norm));
        if (alpha <= 0.01) continue;
        const invAlpha = 1 - alpha;
        const idx = row + px;
        if (localHeight > (heightField[idx] ?? 0)) heightField[idx] = Math.min(2.5, localHeight);
        const off = idx * 4;
        rgba[off] = clampByte(pigR * alpha + (rgba[off] ?? 255) * invAlpha);
        rgba[off + 1] = clampByte(pigG * alpha + (rgba[off + 1] ?? 255) * invAlpha);
        rgba[off + 2] = clampByte(pigB * alpha + (rgba[off + 2] ?? 255) * invAlpha);
        rgba[off + 3] = 255;
        touched += 1;
      }
    }
  }
  return touched;
}

/** 2.5D 임파스토 높이 채널에서 3×3 Sobel 법선을 계산해 광원 기준 스페큘러 하이라이트와 그림자를 1패스로 합성한다. */
export function applyImpastoReliefLighting(
  rgba: Uint8ClampedArray, heightField: Float32Array, width: number, height: number, options: ImpastoLightingOptions,
): ImpastoLightingResult {
  const outRgba = new Uint8ClampedArray(rgba);
  const azRad = (options.lightAzimuthDeg * Math.PI) / 180;
  const elRad = (Math.max(12, Math.min(82, options.lightElevationDeg ?? 38)) * Math.PI) / 180;
  const reliefDepth = Math.max(0.1, options.reliefDepth ?? 1.0);
  const specularStrength = clamp01(options.specularStrength ?? 0.72);
  const shadowStrength = clamp01(options.shadowStrength ?? 0.78);
  const paperInfluence = clamp01(options.ambientPaperInfluence ?? 0.08);
  const paperTile = options.paperPreset ? getWorldPaperHeightfieldTile(options.paperPreset, options.paperSeed ?? 1337) : null;
  let effHeights = heightField;
  if (paperTile && paperInfluence > 0) {
    effHeights = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1) { const row = y * width; for (let x = 0; x < width; x += 1) { const bH = heightField[row + x] ?? 0; effHeights[row + x] = bH <= 0.01 ? bH : bH + samplePaperHeightFast(paperTile, x + 0.5, y + 0.5, 1) * paperInfluence; } }
  }
  const wasmLit = tryWasmApplyImpastoSobelReliefRgba(rgba, effHeights, heightField, width, height, [options.lightAzimuthDeg, options.lightElevationDeg ?? 38, reliefDepth, specularStrength, shadowStrength]);
  if (wasmLit) return wasmLit;

  const lx = Math.cos(elRad) * Math.cos(azRad);
  const ly = Math.cos(elRad) * Math.sin(azRad);
  const lz = Math.sin(elRad);
  const hLen = Math.hypot(lx, ly, lz + 1);
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;
  const reliefScale = 2.6 * reliefDepth;

  let litPixelCount = 0;
  let highlightPixelCount = 0;
  let shadowPixelCount = 0;
  let maxLuminanceBoost = 0;
  let maxShadowDrop = 0;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const rowYm = (y > 0 ? y - 1 : 0) * width;
    const rowYp = (y + 1 < height ? y + 1 : height - 1) * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const centerH = heightField[idx] ?? 0;
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < width ? x + 1 : width - 1;
      const hTL = effHeights[rowYm + xm]!, hTC = effHeights[rowYm + x]!, hTR = effHeights[rowYm + xp]!;
      const hML = effHeights[row + xm]!, hMR = effHeights[row + xp]!;
      const hBL = effHeights[rowYp + xm]!, hBC = effHeights[rowYp + x]!, hBR = effHeights[rowYp + xp]!;
      const gx = hTR + 2 * hMR + hBR - (hTL + 2 * hML + hBL);
      const gy = hBL + 2 * hBC + hBR - (hTL + 2 * hTC + hTR);
      const slopeMag = Math.sqrt(gx * gx + gy * gy);
      if (centerH <= 0.002 && slopeMag <= 0.002) continue;

      const sgx = -gx * reliefScale;
      const sgy = -gy * reliefScale;
      const invN = 1 / Math.sqrt(sgx * sgx + sgy * sgy + 1);
      const nx = sgx * invN;
      const ny = sgy * invN;
      const diffuseDelta = clamp01(nx * lx + ny * ly + invN * lz) - lz;
      const specBase = clamp01(nx * hx + ny * hy + invN * hz);
      let spec = 0;
      if (specBase > 0 && specularStrength > 0) {
        const s2 = specBase * specBase, s4 = s2 * s2, s8 = s4 * s4, s16 = s8 * s8;
        spec = s16 * s4 * s2 * specularStrength * clamp01(slopeMag * 1.45) * clamp01(centerH * 1.35 + 0.15);
      }
      const shift = (diffuseDelta >= 0 ? diffuseDelta * 68 : diffuseDelta * 82 * shadowStrength) * reliefDepth + spec * 104;

      const off = idx * 4;
      const srcR = rgba[off] ?? 0;
      const srcG = rgba[off + 1] ?? 0;
      const srcB = rgba[off + 2] ?? 0;
      const outR = clampByte(srcR + shift);
      const outG = clampByte(srcG + shift);
      const outB = clampByte(srcB + shift);
      outRgba[off] = outR;
      outRgba[off + 1] = outG;
      outRgba[off + 2] = outB;

      const lumaDiff = pixelLuminance(outR, outG, outB) - pixelLuminance(srcR, srcG, srcB);
      litPixelCount += 1;
      if (lumaDiff > 2.5) { highlightPixelCount += 1; if (lumaDiff > maxLuminanceBoost) maxLuminanceBoost = lumaDiff; }
      else if (lumaDiff < -2.5) { shadowPixelCount += 1; if (-lumaDiff > maxShadowDrop) maxShadowDrop = -lumaDiff; }
    }
  }
  return { rgba: outRgba, litPixelCount, highlightPixelCount, shadowPixelCount, maxLuminanceBoost, maxShadowDrop };
}

/** 이종 매체 물리 상호작용 3종: 왁스 레지스트 · 떡지우개(봉우리 리프트) · 찰필(골짜기 문지르기). */
export function applyCrossMediaInteraction(input: CrossMediaInteractionInput): CrossMediaInteractionResult {
  const { width, height, baseRgba, mode } = input;
  const pixelCount = width * height;
  const paperRgb = input.paperBackground ?? PAPER_PRESETS[input.paperPreset].basePaperRgb;
  const paperTile = getWorldPaperHeightfieldTile(input.paperPreset, input.paperSeed ?? 1337);
  const invScale = 1 / Math.max(0.1, input.paperScale ?? 1);
  const sampledPaperH = new Float32Array(pixelCount);
  for (let y = 0; y < height; y += 1) { const row = y * width; for (let x = 0; x < width; x += 1) sampledPaperH[row + x] = samplePaperHeightFast(paperTile, x + 0.5, y + 0.5, invScale); }
  const modeCode: 0 | 1 | 2 = mode === "wax-resist" ? 0 : mode === "kneaded-eraser" ? 1 : 2;
  const defWc = input.watercolorColor ?? ([38, 108, 178] as const);
  const wasmCross = tryWasmApplyCrossMediaRgba(modeCode, baseRgba, sampledPaperH, modeCode === 0 ? (input.waxMask ?? null) : (input.toolMask ?? null), input.watercolorRgba ?? null, input.watercolorMask ?? null, width, height, [paperRgb[0], paperRgb[1], paperRgb[2], defWc[0], defWc[1], defWc[2], input.watercolorCoverage ?? 0.72, modeCode === 0 ? (input.resistStrength ?? 0.94) : (input.strength ?? 0.78), input.smudgeRadiusPx ?? 3]);
  if (wasmCross) { const m = wasmCross.metrics9; return { mode, rgba: wasmCross.rgba, affectedPixelCount: Math.round(m[0] ?? 0), waxProtectedPixels: Math.round(m[1] ?? 0), openValleyPaintedPixels: Math.round(m[2] ?? 0), waxResistRejectionRatio: m[3] ?? 0, peakLiftDelta: m[4] ?? 0, valleyLiftDelta: m[5] ?? 0, valleyFillDelta: m[6] ?? 0, toothVarianceBefore: m[7] ?? 0, toothVarianceAfter: m[8] ?? 0 }; }
  const outRgba = new Uint8ClampedArray(baseRgba);

  if (mode === "wax-resist") {
    const waxMask = input.waxMask ?? null;
    const resistStrength = clamp01(input.resistStrength ?? 0.94);
    const [defR, defG, defB] = defWc;
    const defCov = clamp01(input.watercolorCoverage ?? 0.72);
    const [pR, pG, pB] = paperRgb;
    const wcRgba = input.watercolorRgba;
    const wcMask = input.watercolorMask;
    let affectedPixelCount = 0, waxProtectedPixels = 0, openValleyPaintedPixels = 0;
    let waxDepositSum = 0, waxSampleCount = 0, openDepositSum = 0, openSampleCount = 0;

    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const idx = row + x;
        const off = idx * 4;
        const pH = sampledPaperH[idx]!;
        const wax = waxMask ? clamp01(waxMask[idx] ?? 0) : 0;
        const wR = wcRgba ? (wcRgba[off] ?? defR) : defR;
        const wG = wcRgba ? (wcRgba[off + 1] ?? defG) : defG;
        const wB = wcRgba ? (wcRgba[off + 2] ?? defB) : defB;
        const wCov = wcRgba
          ? ((wcRgba[off + 3] ?? 0) * INV_255) * (wcMask ? clamp01(wcMask[idx] ?? 1) : 1)
          : wcMask ? clamp01(wcMask[idx] ?? 0) : defCov;
        if (wCov <= 0.005) continue;

        let nMaxWax = 0;
        if (waxMask && wax < 0.12) {
          if (x > 0) nMaxWax = Math.max(nMaxWax, waxMask[idx - 1] ?? 0);
          if (x < width - 1) nMaxWax = Math.max(nMaxWax, waxMask[idx + 1] ?? 0);
          if (y > 0) nMaxWax = Math.max(nMaxWax, waxMask[idx - width] ?? 0);
          if (y < height - 1) nMaxWax = Math.max(nMaxWax, waxMask[idx + width] ?? 0);
        }
        const repel = clamp01(wax * resistStrength * (0.88 + 0.22 * pH));
        const accepted = clamp01(wCov * (1 - repel) * (0.72 + 0.52 * (1 - pH) + (nMaxWax > 0.35 ? 0.16 : 0)));
        const invAccepted = 1 - accepted;
        const baseR = baseRgba[off] ?? pR, baseG = baseRgba[off + 1] ?? pG, baseB = baseRgba[off + 2] ?? pB;
        const outR = clampByte(baseR * invAccepted + (wR * 0.45 + (baseR * wR * INV_255) * 0.55) * accepted);
        const outG = clampByte(baseG * invAccepted + (wG * 0.45 + (baseG * wG * INV_255) * 0.55) * accepted);
        const outB = clampByte(baseB * invAccepted + (wB * 0.45 + (baseB * wB * INV_255) * 0.55) * accepted);
        outRgba[off] = outR; outRgba[off + 1] = outG; outRgba[off + 2] = outB;
        outRgba[off + 3] = Math.max(baseRgba[off + 3] ?? 255, clampByte(accepted * 255));

        const deposit = (Math.abs(outR - baseR) + Math.abs(outG - baseG) + Math.abs(outB - baseB)) * INV_765;
        if (deposit > 0.004) affectedPixelCount += 1;
        if (wax >= 0.45) { waxDepositSum += deposit; waxSampleCount += 1; if (repel >= 0.5) waxProtectedPixels += 1; }
        else if (wax <= 0.08) { openDepositSum += deposit; openSampleCount += 1; if (accepted >= 0.25) openValleyPaintedPixels += 1; }
      }
    }
    const meanOpen = openSampleCount > 0 ? openDepositSum / openSampleCount : 0;
    const rejection = meanOpen > 1e-4 ? clamp01(1 - (waxSampleCount > 0 ? waxDepositSum / waxSampleCount : 0) / meanOpen) : 0;
    return { mode, rgba: outRgba, affectedPixelCount, waxProtectedPixels, openValleyPaintedPixels, waxResistRejectionRatio: rejection, peakLiftDelta: 0, valleyLiftDelta: 0, valleyFillDelta: 0, toothVarianceBefore: 0, toothVarianceAfter: 0 };
  }

  const toolMask = input.toolMask ?? new Float32Array(pixelCount).fill(1);
  const strength = clamp01(input.strength ?? 0.78);
  const [pR, pG, pB] = paperRgb;
  if (mode === "kneaded-eraser") {
    let affectedPixelCount = 0, peakLiftSum = 0, peakCount = 0, valleyLiftSum = 0, valleyCount = 0;
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const idx = row + x;
        const m = clamp01(toolMask[idx] ?? 0);
        if (m <= 0.01) continue;
        const pH = sampledPaperH[idx]!;
        const lift = clamp01(m * strength * (0.12 + 0.88 * smoothstep(0.18, 0.84, pH)));
        const off = idx * 4;
        const srcR = baseRgba[off] ?? pR, srcG = baseRgba[off + 1] ?? pG, srcB = baseRgba[off + 2] ?? pB;
        const outR = clampByte(srcR + (pR - srcR) * lift);
        const outG = clampByte(srcG + (pG - srcG) * lift);
        const outB = clampByte(srcB + (pB - srcB) * lift);
        outRgba[off] = outR; outRgba[off + 1] = outG; outRgba[off + 2] = outB;
        const gain = pixelLuminance(outR, outG, outB) - pixelLuminance(srcR, srcG, srcB);
        if (Math.abs(gain) > 0.5) affectedPixelCount += 1;
        if (pH >= 0.65) { peakLiftSum += gain; peakCount += 1; }
        else if (pH <= 0.35) { valleyLiftSum += gain; valleyCount += 1; }
      }
    }
    return { mode, rgba: outRgba, affectedPixelCount, waxProtectedPixels: 0, openValleyPaintedPixels: 0, waxResistRejectionRatio: 0, peakLiftDelta: peakCount > 0 ? peakLiftSum / peakCount : 0, valleyLiftDelta: valleyCount > 0 ? valleyLiftSum / valleyCount : 0, valleyFillDelta: 0, toothVarianceBefore: 0, toothVarianceAfter: 0 };
  }

  // mode === "blending-stump" (찰필: 주변 봉우리 흑연을 종이 골짜기로 밀어 넣어 매끈하게 펴기)
  const radius = Math.max(1, Math.min(6, Math.round(input.smudgeRadiusPx ?? 3)));
  const radiusSqLimit = radius * radius + 0.5;
  const kernelDx: number[] = [], kernelDy: number[] = [], kernelDistWeight: number[] = [];
  for (let ky = -radius; ky <= radius; ky += 1) {
    for (let kx = -radius; kx <= radius; kx += 1) {
      const dist2 = kx * kx + ky * ky;
      if (dist2 <= radiusSqLimit) { kernelDx.push(kx); kernelDy.push(ky); kernelDistWeight.push(1 / (1 + dist2 * 0.45)); }
    }
  }
  const kernelLen = kernelDx.length;
  const beforeLuma = new Float32Array(pixelCount);
  const darkAffinity = new Float32Array(pixelCount);
  let beforeMean = 0, maskCount = 0, varBefore = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const off = idx * 4;
      const l = pixelLuminance(baseRgba[off] ?? 255, baseRgba[off + 1] ?? 255, baseRgba[off + 2] ?? 255);
      beforeLuma[idx] = l;
      darkAffinity[idx] = clamp01(1 - l * INV_255) * 6.5;
      if ((toolMask[idx] ?? 0) > 0.1) { beforeMean += l; maskCount += 1; }
    }
  }
  beforeMean = maskCount > 0 ? beforeMean / maskCount : 0;
  for (let i = 0; i < pixelCount; i += 1) {
    if ((toolMask[i] ?? 0) > 0.1) { const d = beforeLuma[i]! - beforeMean; varBefore += d * d; }
  }

  let affectedPixelCount = 0, valleyDarkenSum = 0, valleyCount = 0, afterMean = 0, varAfter = 0;
  const afterLuma = new Float32Array(pixelCount);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      const m = clamp01(toolMask[idx] ?? 0);
      if (m <= 0.01) { afterLuma[idx] = beforeLuma[idx]!; continue; }
      const pH = sampledPaperH[idx]!;
      const valleyAffinity = 1 - pH;
      let sumR = 0, sumG = 0, sumB = 0, wTotal = 0;
      for (let k = 0; k < kernelLen; k += 1) {
        const sy = y + kernelDy[k]!;
        const cy = sy < 0 ? 0 : sy >= height ? height - 1 : sy;
        const sx = x + kernelDx[k]!;
        const cx = sx < 0 ? 0 : sx >= width ? width - 1 : sx;
        const nIdx = cy * width + cx;
        const nOff = nIdx * 4;
        const weight = kernelDistWeight[k]! * (1 + darkAffinity[nIdx]! * valleyAffinity);
        sumR += (baseRgba[nOff] ?? pR) * weight;
        sumG += (baseRgba[nOff + 1] ?? pG) * weight;
        sumB += (baseRgba[nOff + 2] ?? pB) * weight;
        wTotal += weight;
      }
      const off = idx * 4;
      const srcR = baseRgba[off] ?? pR, srcG = baseRgba[off + 1] ?? pG, srcB = baseRgba[off + 2] ?? pB;
      const blend = clamp01(m * strength * (0.55 + 0.45 * valleyAffinity));
      const invBlend = 1 - blend;
      const invW = wTotal > 0 ? 1 / wTotal : 0;
      const outR = clampByte(srcR * invBlend + (wTotal > 0 ? sumR * invW : srcR) * blend);
      const outG = clampByte(srcG * invBlend + (wTotal > 0 ? sumG * invW : srcG) * blend);
      const outB = clampByte(srcB * invBlend + (wTotal > 0 ? sumB * invW : srcB) * blend);
      outRgba[off] = outR; outRgba[off + 1] = outG; outRgba[off + 2] = outB;
      const lAfter = pixelLuminance(outR, outG, outB);
      afterLuma[idx] = lAfter;
      if (m > 0.1) afterMean += lAfter;
      const diff = beforeLuma[idx]! - lAfter;
      if (Math.abs(diff) > 0.4) affectedPixelCount += 1;
      if (pH <= 0.35) { valleyDarkenSum += diff; valleyCount += 1; }
    }
  }
  afterMean = maskCount > 0 ? afterMean / maskCount : 0;
  for (let i = 0; i < pixelCount; i += 1) {
    if ((toolMask[i] ?? 0) > 0.1) { const d = (afterLuma[i] ?? afterMean) - afterMean; varAfter += d * d; }
  }
  return {
    mode, rgba: outRgba, affectedPixelCount, waxProtectedPixels: 0, openValleyPaintedPixels: 0,
    waxResistRejectionRatio: 0, peakLiftDelta: 0, valleyLiftDelta: 0,
    valleyFillDelta: valleyCount > 0 ? valleyDarkenSum / valleyCount : 0,
    toothVarianceBefore: maskCount > 0 ? varBefore / maskCount : 0,
    toothVarianceAfter: maskCount > 0 ? varAfter / maskCount : 0,
  };
}
