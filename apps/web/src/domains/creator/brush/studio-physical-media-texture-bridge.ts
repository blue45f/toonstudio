/**
 * 실물 물리 질감 엔진 통합 브리지:
 * - `real-media-tip-atlas`: 128×128 8종 팁 아틀라스 · 밉맵 선택 · Kubelka-Munk 감산 혼색
 * - `world-paper-heightfield`: 월드 종이 높이장 · R2 블루노이즈 · 3중 승산 · 틸트 음영 · 필압 커브
 * - `wet-soak-impasto-wax-resist`: 타일별 `impastoHeight`/`wetnessMap`/`waxMask` 누적 및 릴리프·모세관·이종 매체
 * 기존 저장 획 레거시 바이트 재현을 깨지 않도록 `physicalMediaProgram` 핀/옵트인 경로로만 활성화한다.
 */
import {
  mixPigmentsKubelkaMunkFast, RealMediaTipAtlasCache, selectTipMipLevel,
  type RealMediaTipId, type TipMipSize,
} from "./baked-tile-cache/real-media-tip-atlas";
import {
  applyCrossMediaInteraction, applyImpastoReliefLighting, depositImpastoBristleRidge,
  simulateCapillarySoakAndWetEdge, type CrossMediaInteractionMode,
} from "./paper-wet-physics/wet-soak-impasto-wax-resist";
import {
  blueNoiseOffset2D, evaluateDualBrushTripleMultiply, evaluatePressureCurve,
  evaluateTiltGrazingShading, getWorldPaperHeightfieldTile, samplePaperHeightFast,
  type DualBrushTextureMode, type PaperPresetId, type PressureCurvePresetId,
} from "./paper-wet-physics/world-paper-heightfield";
import { STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY } from "./studio-watercolor-and-bristle-enhancements";

export const STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_VERSION = "physical-media-texture-bridge-v1" as const;
export const STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_DIGEST =
  "8a4f9d3c1e7b0259f412c683a9d5e017b43c8f29a1e045d762b93f80c14d2e6a" as const;

export interface StudioPhysicalMediaProgramPin {
  readonly version: typeof STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_VERSION;
  readonly programDigest: typeof STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_DIGEST;
}

export function studioPhysicalMediaBridgeProgramPin(): StudioPhysicalMediaProgramPin {
  return Object.freeze({ version: STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_VERSION, programDigest: STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_DIGEST });
}

export function isStudioPhysicalMediaBridgeProgramPin(v: unknown): v is StudioPhysicalMediaProgramPin {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return c.version === STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_VERSION && c.programDigest === STUDIO_PHYSICAL_MEDIA_BRIDGE_PROGRAM_DIGEST
    && Object.keys(c).every((k) => k === "version" || k === "programDigest");
}

export interface RecommendedPhysicalMediaProfile {
  readonly brushId: string;
  readonly tipId: RealMediaTipId;
  readonly paperPreset: PaperPresetId;
  readonly dualMode: DualBrushTextureMode;
  readonly pressureCurve: PressureCurvePresetId;
  readonly paperToothStrength: number;
  readonly enableImpasto: boolean;
  readonly enableWetSoak: boolean;
  readonly enableWaxDeposit: boolean;
  readonly enableKubelkaMunkMix: boolean;
  readonly crossMediaMode: CrossMediaInteractionMode | null;
  readonly reliefDepth: number;
  readonly wetEdgeStrength: number;
  readonly granulationStrength: number;
}

const DEFAULT_TIP_CACHE = new RealMediaTipAtlasCache({ maxEntries: 32, maxBytes: 12 * 1024 * 1024 });
type ProfileBase = Omit<RecommendedPhysicalMediaProfile, "brushId">;
const mkProfile = (tipId: RealMediaTipId, paperPreset: PaperPresetId, pressureCurve: PressureCurvePresetId, tooth: number, flags: Partial<Omit<ProfileBase, "tipId" | "paperPreset" | "pressureCurve" | "paperToothStrength">>): ProfileBase => ({
  tipId, paperPreset, dualMode: flags.dualMode ?? "fixed-world", pressureCurve, paperToothStrength: tooth,
  enableImpasto: flags.enableImpasto ?? false, enableWetSoak: flags.enableWetSoak ?? false, enableWaxDeposit: flags.enableWaxDeposit ?? false,
  enableKubelkaMunkMix: flags.enableKubelkaMunkMix ?? false, crossMediaMode: flags.crossMediaMode ?? null,
  reliefDepth: flags.reliefDepth ?? 0, wetEdgeStrength: flags.wetEdgeStrength ?? 0, granulationStrength: flags.granulationStrength ?? 0,
});
const PROFILE_RULES: readonly (readonly [RegExp, ProfileBase])[] = [
  [/palette-knife|knife-edge/u, mkProfile("hog-bristle-oil", "linen-canvas", "heavy", 0.48, { enableImpasto: true, enableKubelkaMunkMix: true, reliefDepth: 1.25 })],
  [/oil|impasto|filbert|bristle/u, mkProfile("hog-bristle-oil", "linen-canvas", "heavy", 0.62, { enableImpasto: true, enableKubelkaMunkMix: true, reliefDepth: 1.05, wetEdgeStrength: 0.12, granulationStrength: 0.1 })],
  [/watercolor|ink-wash|sumi|wash/u, mkProfile("sable-watercolor", "cold-press", "light", 0.56, { enableWetSoak: true, enableKubelkaMunkMix: true, crossMediaMode: "wax-resist", wetEdgeStrength: 0.82, granulationStrength: 0.55 })],
  [/crayon|wax|oil-pastel/u, mkProfile("wax-crayon-block", "rough-cotton", "heavy", 0.88, { enableWaxDeposit: true, reliefDepth: 0.25 })],
  [/pastel|chalk/u, mkProfile("soft-pastel-chalk", "cold-press", "standard", 0.8, {})],
  [/charcoal|hartz/u, mkProfile("square-charcoal", "rough-cotton", "standard", 0.9, {})],
  [/pencil|graphite|2b|hb|6b/u, mkProfile("graphite-pencil-6b", "sketchbook-tooth", "light", 0.78, {})],
  [/marker|highlight/u, mkProfile("marker-chisel-felt", "kent", "standard", 0.2, { dualMode: "rolling-tip", enableWetSoak: true, enableKubelkaMunkMix: true, wetEdgeStrength: 0.22 })],
  [/kneaded|eraser|putty/u, mkProfile("graphite-pencil-6b", "cold-press", "light", 0.85, { crossMediaMode: "kneaded-eraser" })],
  [/stump|smudge|blender/u, mkProfile("sable-watercolor", "sketchbook-tooth", "standard", 0.65, { enableKubelkaMunkMix: true, crossMediaMode: "blending-stump" })],
];
const FALLBACK_PROFILE = mkProfile("gpen-nib-elastic", "kent", "standard", 0.24, { dualMode: "rolling-tip" });
const PROFILE_CACHE = new Map<string, RecommendedPhysicalMediaProfile>();
let reusableToolMask: Float32Array | null = null;
const hasActiveWax = (w: Float32Array): boolean => { for (let i = 0; i < w.length; i += 1) if (w[i]! > 0.05) return true; return false; };
const acquireToolMask = (n: number): Float32Array => n > 1_048_576 ? new Float32Array(n) : (reusableToolMask && reusableToolMask.length >= n ? reusableToolMask : (reusableToolMask = new Float32Array(Math.max(n, 4096)))).subarray(0, n);

/** 기본·추천 브러시 ID에 대응하는 실물 매체 물리 프로파일을 결정한다. */
export function resolveRecommendedPhysicalMediaProfile(brushId: string): RecommendedPhysicalMediaProfile {
  const cached = PROFILE_CACHE.get(brushId);
  if (cached) return cached;
  const key = brushId.toLowerCase();
  let resolved: RecommendedPhysicalMediaProfile | null = null;
  for (const [pattern, base] of PROFILE_RULES) if (pattern.test(key)) { resolved = Object.freeze({ brushId, ...base }); break; }
  resolved ??= Object.freeze({ brushId, ...FALLBACK_PROFILE });
  if (PROFILE_CACHE.size >= 256) PROFILE_CACHE.delete(PROFILE_CACHE.keys().next().value!);
  PROFILE_CACHE.set(brushId, resolved);
  return resolved;
}

export interface PhysicalMediaDabModulationInput {
  readonly brushId: string; readonly dabIndex: number; readonly worldX: number; readonly worldY: number;
  readonly strokeDistancePx: number; readonly strokeAngleRad?: number; readonly diameterPx: number;
  readonly pressure: number; readonly tiltDeg?: number; readonly azimuthRad?: number;
  readonly seed?: number; readonly blueNoiseAmplitude?: number; readonly pressureCurve?: PressureCurvePresetId;
}

export interface PhysicalMediaDabModulationResult {
  readonly tipId: RealMediaTipId; readonly tipMipSize: TipMipSize; readonly paperPreset: PaperPresetId;
  readonly effectivePressure: number; readonly blueNoiseDx: number; readonly blueNoiseDy: number;
  readonly alphaMultiplier: number; readonly paperHeight: number; readonly grazingRatio: number;
  readonly peakCatch: number; readonly valleySkipMask: number;
}

/** 128×128 밉맵 팁 · R2 블루노이즈 · 월드 종이 높이장 · 틸트 음영 · 필압 커브를 단일 스탬프 계수로 결합한다. */
export function evaluatePhysicalMediaDabModulation(
  input: PhysicalMediaDabModulationInput, tipCache: RealMediaTipAtlasCache = DEFAULT_TIP_CACHE,
): PhysicalMediaDabModulationResult {
  const profile = resolveRecommendedPhysicalMediaProfile(input.brushId);
  const seed = input.seed ?? 2026;
  const effectivePressure = evaluatePressureCurve(input.pressure, input.pressureCurve ?? profile.pressureCurve);
  const mask = tipCache.get(profile.tipId, { pressure: effectivePressure, seed });
  const mip = selectTipMipLevel(mask.mipmaps, input.diameterPx);
  const centerIdx = Math.floor(mip.size / 2) * mip.size + Math.floor(mip.size / 2);
  const tipCenterDensity = mip.data[centerIdx] ?? mask.stats.mean;
  const bn = blueNoiseOffset2D(input.dabIndex, seed, input.blueNoiseAmplitude ?? 0.65);
  const [dabX, dabY] = [input.worldX + bn.dx, input.worldY + bn.dy];
  const paperTile = getWorldPaperHeightfieldTile(profile.paperPreset, seed);
  const paperHeight = samplePaperHeightFast(paperTile, dabX, dabY, 1);
  const dual = evaluateDualBrushTripleMultiply({
    worldX: dabX, worldY: dabY, dabX, dabY, dabRadiusPx: Math.max(1, input.diameterPx * 0.5),
    dabIndex: input.dabIndex, strokeDistancePx: input.strokeDistancePx, strokeAngleRad: input.strokeAngleRad,
    pressure: effectivePressure, pressureCurve: input.pressureCurve ?? profile.pressureCurve,
    tiltDeg: input.tiltDeg, azimuthRad: input.azimuthRad, paperPreset: profile.paperPreset,
    paperToothStrength: profile.paperToothStrength, dualMode: profile.dualMode, seed,
  });
  const tilt = evaluateTiltGrazingShading({
    tiltDeg: input.tiltDeg ?? 0, azimuthRad: input.azimuthRad, pressure: effectivePressure, paperHeight, grainHardness: profile.paperToothStrength,
  });
  return {
    tipId: profile.tipId, tipMipSize: mip.size, paperPreset: profile.paperPreset, effectivePressure,
    blueNoiseDx: bn.dx, blueNoiseDy: bn.dy,
    alphaMultiplier: Math.max(0.05, Math.min(1.35, (0.45 + 0.55 * tipCenterDensity) * Math.max(0.2, dual.coverage) * tilt.grazingOpacityFactor)),
    paperHeight, grazingRatio: tilt.grazingRatio, peakCatch: tilt.peakCatch, valleySkipMask: tilt.valleySkipMask,
  };
}

/** Kubelka-Munk 감산 광학 혼색으로 두 sRGB 색을 자연스럽게 섞는다(파랑+노랑 -> 녹색). */
export function mixColorsKubelkaMunk(rgb1: readonly [number, number, number], rgb2: readonly [number, number, number], ratio: number): readonly [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  mixPigmentsKubelkaMunkFast(rgb1[0], rgb1[1], rgb1[2], rgb2[0], rgb2[1], rgb2[2], ratio, out);
  return Object.freeze(out);
}

export interface PhysicalMediaTileBuffers {
  readonly impastoHeight: Float32Array; readonly wetnessMap: Float32Array; readonly waxMask: Float32Array;
}
const MAX_TILE_STATE_ENTRIES = 64;
const tileBufferCache = new Map<string, PhysicalMediaTileBuffers>();

export function acquirePhysicalMediaTileBuffers(tileKey: string, pixelCount: number): PhysicalMediaTileBuffers {
  const existing = tileBufferCache.get(tileKey);
  if (existing && existing.impastoHeight.length === pixelCount) {
    tileBufferCache.delete(tileKey); tileBufferCache.set(tileKey, existing); return existing;
  }
  const buffers: PhysicalMediaTileBuffers = {
    impastoHeight: new Float32Array(pixelCount), wetnessMap: new Float32Array(pixelCount), waxMask: new Float32Array(pixelCount),
  };
  if (tileBufferCache.size >= MAX_TILE_STATE_ENTRIES) {
    const oldest = tileBufferCache.keys().next().value;
    if (oldest !== undefined) tileBufferCache.delete(oldest);
  }
  tileBufferCache.set(tileKey, buffers);
  return buffers;
}

export interface PhysicalMediaTilePassInput {
  readonly rgba: Uint8ClampedArray; readonly width: number; readonly height: number; readonly brushId: string;
  readonly tileKey?: string; readonly worldOriginX?: number; readonly worldOriginY?: number;
  readonly pigmentRgb?: readonly [number, number, number]; readonly brushRadiusPx?: number;
  readonly lightAzimuthDeg?: number; readonly seed?: number;
}

export interface PhysicalMediaTilePassResult {
  readonly rgba: Uint8ClampedArray; readonly profile: RecommendedPhysicalMediaProfile;
  readonly impastoLitPixels: number; readonly wetEdgePixelCount: number;
  readonly wetEdgeRingRatio: number; readonly crossMediaAffectedPixels: number;
  readonly tileBuffers: PhysicalMediaTileBuffers;
}

export function applyPhysicalMediaTilePipeline(input: PhysicalMediaTilePassInput): PhysicalMediaTilePassResult {
  const { width, height, brushId } = input, pixelCount = width * height;
  const profile = resolveRecommendedPhysicalMediaProfile(brushId);
  const tileKey = input.tileKey ?? `${brushId}:${Math.round(input.worldOriginX ?? 0)},${Math.round(input.worldOriginY ?? 0)}:${width}x${height}`;
  const state = acquirePhysicalMediaTileBuffers(tileKey, pixelCount);
  let working: Uint8ClampedArray = profile.enableImpasto ? new Uint8ClampedArray(input.rgba) : input.rgba;
  let [impastoLitPixels, wetEdgePixelCount, wetEdgeRingRatio, crossMediaAffectedPixels] = [0, 0, 1, 0];
  const toolMask = profile.crossMediaMode !== null ? acquireToolMask(pixelCount) : null;
  if (profile.enableWaxDeposit || profile.enableWetSoak || toolMask) {
    for (let i = 0; i < pixelCount; i += 1) {
      const a = (working[i * 4 + 3] ?? 0) / 255;
      if (toolMask) toolMask[i] = a;
      if (profile.enableWaxDeposit && a > 0.08) state.waxMask[i] = Math.min(1, (state.waxMask[i] ?? 0) + a * 0.72);
      if (profile.enableWetSoak && a > 0.04) state.wetnessMap[i] = Math.min(1, (state.wetnessMap[i] ?? 0) + a * 0.82);
    }
  }
  if (profile.enableImpasto && pixelCount > 0) {
    depositImpastoBristleRidge(working, state.impastoHeight, width, height, {
      x0: width * 0.18, y0: height * 0.5, x1: width * 0.82, y1: height * 0.5,
      radiusPx: Math.max(2, input.brushRadiusPx ?? Math.min(width, height) * 0.16),
      pigmentRgb: input.pigmentRgb ?? [192, 68, 42], thickness: profile.reliefDepth, bristleCount: 9, opacity: 0.9,
    });
    const lit = applyImpastoReliefLighting(working, state.impastoHeight, width, height, {
      lightAzimuthDeg: input.lightAzimuthDeg ?? 315, reliefDepth: profile.reliefDepth, paperPreset: profile.paperPreset, paperSeed: input.seed ?? 1337,
    });
    working = lit.rgba; impastoLitPixels = lit.litPixelCount;
  }
  if (profile.enableWetSoak && pixelCount > 0) {
    const soaked = simulateCapillarySoakAndWetEdge(working, width, height, {
      paperPreset: profile.paperPreset, paperSeed: input.seed ?? 1337, wetnessMap: state.wetnessMap,
      soakStrength: 0.68, wetEdgeStrength: profile.wetEdgeStrength, granulationStrength: profile.granulationStrength, iterations: 2,
    });
    working = soaked.rgba; state.wetnessMap.set(soaked.wetness);
    wetEdgePixelCount = soaked.wetEdgePixelCount; wetEdgeRingRatio = soaked.wetEdgeRingRatio;
  }
  if (profile.crossMediaMode && (profile.crossMediaMode !== "wax-resist" || hasActiveWax(state.waxMask))) {
    const interacted = applyCrossMediaInteraction({
      mode: profile.crossMediaMode, baseRgba: working, width, height, paperPreset: profile.paperPreset,
      paperSeed: input.seed ?? 1337, waxMask: profile.crossMediaMode === "wax-resist" ? state.waxMask : undefined,
      watercolorColor: input.pigmentRgb ?? [42, 118, 198],
      watercolorMask: profile.crossMediaMode === "wax-resist" ? toolMask! : undefined, toolMask: toolMask!, strength: 0.72,
    });
    working = interacted.rgba; crossMediaAffectedPixels = interacted.affectedPixelCount;
  }
  if (working === input.rgba) working = new Uint8ClampedArray(input.rgba);
  return { rgba: working, profile, impastoLitPixels, wetEdgePixelCount, wetEdgeRingRatio, crossMediaAffectedPixels, tileBuffers: state };
}

/** 2D 타일 컨텍스트가 `getImageData`/`putImageData`를 지원하면 실물 물리 질감 파이프라인을 1패스로 적용한다. */
export function applyPhysicalMediaTileToContext2d(
  context: object,
  options: { readonly width: number; readonly height: number; readonly brushId: string; readonly worldOriginX: number; readonly worldOriginY: number; readonly seed?: number },
): PhysicalMediaTilePassResult | null {
  const ctx = context as Partial<{ getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(img: ImageData, x: number, y: number): void }>;
  if (typeof ctx.getImageData !== "function" || typeof ctx.putImageData !== "function") return null;
  const w = Math.max(1, Math.floor(options.width));
  const h = Math.max(1, Math.floor(options.height));
  try {
    const img = ctx.getImageData(0, 0, w, h);
    const res = applyPhysicalMediaTilePipeline({ rgba: img.data, width: w, height: h, brushId: options.brushId, worldOriginX: options.worldOriginX, worldOriginY: options.worldOriginY, seed: options.seed });
    if (res.impastoLitPixels > 0 || res.wetEdgePixelCount > 0 || res.crossMediaAffectedPixels > 0) {
      img.data.set(res.rgba);
      ctx.putImageData(img, 0, 0);
    }
    return res;
  } catch {
    return null;
  }
}

(globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY] = Object.freeze({
  mixColorsKubelkaMunk,
  evaluatePhysicalMediaDabModulation,
  applyPhysicalMediaTileToContext2d,
  resolveRecommendedPhysicalMediaProfile,
});
