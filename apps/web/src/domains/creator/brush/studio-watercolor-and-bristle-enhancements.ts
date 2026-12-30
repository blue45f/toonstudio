/**
 * 2026년 4분기 클린룸 브러시 표현력 확장 엔진:
 * 1. 선명 수채 경계 (Vivid Watercolor Edge)  2. 모별 색상 변주 (Per-Bristle Color Jitter)
 * 3. 거친 깃털 에지 (Rough Feather)           4. 속도 연동 간격 & 알파 임계값
 * 5. 개별 필압 커브 (light/standard/heavy/custom)
 * 6. 정속+고속 이중 손떨림 보정 & 왼손/오른손 기울기 곡선
 */
import { tryWasmVividWatercolorEdgeRgba } from "../wasm64/runtime-bridge/wasm64-watercolor-edge-bridge";
import type { PressureCurvePresetId } from "./paper-wet-physics/world-paper-heightfield";

const LOCAL_PRESSURE_PRESETS: Readonly<Record<PressureCurvePresetId, { readonly gamma: number; readonly lift: number }>> = {
  light: { gamma: 0.65, lift: 0.08 },
  standard: { gamma: 1.0, lift: 0.0 },
  heavy: { gamma: 1.55, lift: -0.04 },
};

export const STUDIO_WATERCOLOR_BRISTLE_PROGRAM_VERSION = "watercolor-bristle-enhancements-v1" as const;
const clamp01 = (v: number): number => (!Number.isFinite(v) ? 0 : v <= 0 ? 0 : v >= 1 ? 1 : v);
const clampByte = (v: number): number => (!Number.isFinite(v) ? 0 : v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

function hashInt01(seed: number, index: number, salt: number): number {
  let h = (Math.imul(seed | 0, 374761393) + Math.imul(index | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface VividWatercolorEdgeOptions {
  readonly strength01: number;
  readonly chromaBoost01?: number;
  readonly interiorClarify01?: number;
}
export interface VividWatercolorEdgeResult {
  readonly rgba: Uint8ClampedArray;
  readonly vividEdgePixelCount: number;
  readonly edgeToInteriorContrastRatio: number;
}

function applyVividWatercolorEdgeRgbaJsInto(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
  chromaBoost01: number,
  interiorClarify01: number,
): { vividEdgePixelCount: number; edgeToInteriorContrastRatio: number } {
  const chromaBoost = chromaBoost01 * strength;
  const clarify = interiorClarify01 * strength;
  let [edgeCount, edgeAlphaSum, interiorCount, interiorAlphaSum] = [0, 0, 0, 0];

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const off = (y * width + x) * 4;
      const a0 = (src[off + 3] ?? 0) / 255;
      if (a0 <= 0.02) continue;
      const aL = (src[off - 1] ?? 0) / 255;
      const aR = (src[off + 7] ?? 0) / 255;
      const aT = (src[((y - 1) * width + x) * 4 + 3] ?? 0) / 255;
      const aB = (src[((y + 1) * width + x) * 4 + 3] ?? 0) / 255;
      const minN = Math.min(aL, aR, aT, aB);
      const rimScore = clamp01(Math.max(Math.hypot(aR - aL, aB - aT) * 0.7, (a0 - minN) * 1.6));
      let [r, g, b] = [src[off] ?? 0, src[off + 1] ?? 0, src[off + 2] ?? 0];
      let nextA: number;

      if (rimScore > 0.16 && minN < a0 * 0.9) {
        edgeCount += 1;
        nextA = clamp01(a0 * (1 + strength * rimScore * 0.55));
        const meanRgb = (r + g + b) / 3;
        const satGain = 1 + chromaBoost * rimScore * 0.48;
        const darken = 1 - strength * rimScore * 0.22;
        r = clampByte((meanRgb + (r - meanRgb) * satGain) * darken);
        g = clampByte((meanRgb + (g - meanRgb) * satGain) * darken);
        b = clampByte((meanRgb + (b - meanRgb) * satGain) * darken);
        edgeAlphaSum += nextA;
      } else {
        interiorCount += 1;
        nextA = clamp01(a0 * (1 - clarify * 0.24));
        interiorAlphaSum += nextA;
      }
      out[off] = r; out[off + 1] = g; out[off + 2] = b; out[off + 3] = clampByte(nextA * 255);
    }
  }
  const meanEdge = edgeCount > 0 ? edgeAlphaSum / edgeCount : 0;
  const meanInterior = interiorCount > 0 ? interiorAlphaSum / interiorCount : 0;
  return { vividEdgePixelCount: edgeCount, edgeToInteriorContrastRatio: meanInterior > 1e-4 ? meanEdge / meanInterior : 1 };
}

/** 1. 선명 수채 경계: 마른 테두리에 채도와 농도를 보존한 선명 안료 링을 형성하고 내부 워시를 맑게 정리한다. */
export function applyVividWatercolorEdgeRgba(
  rgba: Uint8ClampedArray, width: number, height: number, options: VividWatercolorEdgeOptions,
): VividWatercolorEdgeResult {
  const strength = clamp01(options.strength01);
  if (strength <= 0 || width < 3 || height < 3) {
    return { rgba: new Uint8ClampedArray(rgba), vividEdgePixelCount: 0, edgeToInteriorContrastRatio: 1 };
  }
  const chromaBoost01 = clamp01(options.chromaBoost01 ?? 0.35);
  const interiorClarify01 = clamp01(options.interiorClarify01 ?? 0.22);
  const out = new Uint8ClampedArray(rgba.length);
  const wasmStats = tryWasmVividWatercolorEdgeRgba(
    rgba,
    out,
    width,
    height,
    strength,
    chromaBoost01,
    interiorClarify01,
  );
  if (wasmStats) {
    const byteLen = width * height * 4;
    if (rgba.length > byteLen) out.set(rgba.subarray(byteLen), byteLen);
    return { rgba: out, ...wasmStats };
  }
  out.set(rgba);
  const jsStats = applyVividWatercolorEdgeRgbaJsInto(
    rgba,
    out,
    width,
    height,
    strength,
    chromaBoost01,
    interiorClarify01,
  );
  return { rgba: out, ...jsStats };
}

/** 1b. 선명 수채 경계 제자리 적용: WASM SIMD 준비 시 JS 전체 버퍼 복제 없이 `rgba`를 직접 갱신한다. */
export function applyVividWatercolorEdgeRgbaInplace(
  rgba: Uint8ClampedArray, width: number, height: number, options: VividWatercolorEdgeOptions,
): { readonly vividEdgePixelCount: number; readonly edgeToInteriorContrastRatio: number } {
  const strength = clamp01(options.strength01);
  if (strength <= 0 || width < 3 || height < 3) {
    return { vividEdgePixelCount: 0, edgeToInteriorContrastRatio: 1 };
  }
  const chromaBoost01 = clamp01(options.chromaBoost01 ?? 0.35);
  const interiorClarify01 = clamp01(options.interiorClarify01 ?? 0.22);
  const wasmStats = tryWasmVividWatercolorEdgeRgba(
    rgba,
    rgba,
    width,
    height,
    strength,
    chromaBoost01,
    interiorClarify01,
  );
  if (wasmStats) return wasmStats;
  const snapshot = new Uint8ClampedArray(rgba);
  return applyVividWatercolorEdgeRgbaJsInto(
    snapshot,
    rgba,
    width,
    height,
    strength,
    chromaBoost01,
    interiorClarify01,
  );
}

export interface PerBristleColorJitterInput {
  readonly baseRgb: readonly [number, number, number]; readonly bristleIndex: number; readonly bristleCount: number;
  readonly hueJitterDeg?: number; readonly saturationJitter01?: number; readonly lightnessJitter01?: number; readonly seed?: number;
}

/** 2. 모별 색상 변주(Per-Bristle Color Jitter): 브러시 모 가닥별로 미세한 색상·채도·명도 편차를 부여한다. */
export function computePerBristleColorVariant(input: PerBristleColorJitterInput): readonly [number, number, number] {
  const seed = input.seed ?? 2026;
  const idx = Math.max(0, Math.floor(input.bristleIndex));
  const strandNorm = input.bristleCount > 1 ? idx / (input.bristleCount - 1) - 0.5 : 0;
  const [hRand, sRand, lRand] = [hashInt01(seed, idx, 1) * 2 - 1, hashInt01(seed, idx, 2) * 2 - 1, hashInt01(seed, idx, 3) * 2 - 1];
  const [r0, g0, b0] = [input.baseRgb[0] / 255, input.baseRgb[1] / 255, input.baseRgb[2] / 255];
  const [mx, mn] = [Math.max(r0, g0, b0), Math.min(r0, g0, b0)];
  let l = (mx + mn) * 0.5;
  let s = mx === mn ? 0 : (mx - mn) / (l > 0.5 ? 2 - mx - mn : mx + mn);
  let h = 0;
  if (mx !== mn) {
    const d = mx - mn;
    h = (mx === r0 ? (g0 - b0) / d + (g0 < b0 ? 6 : 0) : mx === g0 ? (b0 - r0) / d + 2 : (r0 - g0) / d + 4) / 6;
  }
  h = (((h + ((input.hueJitterDeg ?? 14) / 360) * (hRand * 0.8 + strandNorm * 0.4)) % 1) + 1) % 1;
  s = clamp01(s + clamp01(input.saturationJitter01 ?? 0.16) * sRand * 0.5);
  l = clamp01(l + clamp01(input.lightnessJitter01 ?? 0.14) * lRand * 0.5);
  if (s === 0) { const gByte = clampByte(l * 255); return Object.freeze([gByte, gByte, gByte]); }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (tIn: number): number => {
    const t = ((tIn % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return Object.freeze([clampByte(hue2rgb(h + 1 / 3) * 255), clampByte(hue2rgb(h) * 255), clampByte(hue2rgb(h - 1 / 3) * 255)]);
}

/** 3. 거친 깃털 에지(Rough Feather): 팁 외곽을 비등방 섬유·지면 요철 기반으로 자연스럽게 부순다. */
export function evaluateRoughFeatherEdge(input: {
  readonly distNorm01: number; readonly angleRad: number; readonly x: number; readonly y: number;
  readonly featherWidth01: number; readonly grainStrength01?: number; readonly toothValue01?: number; readonly seed?: number;
}): number {
  const dist = clamp01(input.distNorm01);
  const feather = Math.max(0.05, clamp01(input.featherWidth01));
  const innerCore = Math.max(0, 1 - feather);
  if (dist <= innerCore) return 1;
  const bandT = clamp01((dist - innerCore) / feather);
  const fiberWave = 0.5 + 0.5 * Math.sin(input.angleRad * 11 + (input.seed ?? 2026) * 0.37);
  const noise = hashInt01(Math.round(input.x * 7) ^ (input.seed ?? 2026), Math.round(input.y * 13), 9);
  const threshold = bandT * (0.78 + clamp01(input.grainStrength01 ?? 0.6) * 0.34) - fiberWave * 0.22 - clamp01(input.toothValue01 ?? 0.5) * 0.24 * (1 - bandT);
  return clamp01((1 - threshold) * (0.72 + 0.28 * noise));
}

/** 4. 속도 연동 간격(Speed-Dynamics Spacing) & 알파 임계값(Alpha Threshold) 계산기. */
export function computeSpeedDynamicsSpacingAndAlphaThreshold(input: {
  readonly baseSpacingPx: number; readonly velocityPxPerSec: number; readonly referenceSpeedPxPerSec?: number;
  readonly minSpacingScale?: number; readonly maxSpacingScale?: number; readonly rawAlpha: number;
  readonly alphaThreshold01: number; readonly softKnee01?: number;
}): Readonly<{ effectiveSpacingPx: number; speedRatio01: number; thresholdedAlpha: number }> {
  const speedRatio01 = clamp01(input.velocityPxPerSec / Math.max(40, input.referenceSpeedPxPerSec ?? 900));
  const minS = input.minSpacingScale ?? 0.72;
  const maxS = input.maxSpacingScale ?? 2.35;
  const effectiveSpacingPx = Math.max(0.5, input.baseSpacingPx * (minS + (maxS - minS) * (speedRatio01 * speedRatio01 * 0.45 + speedRatio01 * 0.55)));
  const a = clamp01(input.rawAlpha);
  const thresh = clamp01(input.alphaThreshold01);
  const knee = clamp01(input.softKnee01 ?? 0.04);
  let thresholdedAlpha = a;
  if (thresh > 0) {
    if (knee <= 1e-4) thresholdedAlpha = a >= thresh ? a : 0;
    else {
      const [e0, e1] = [Math.max(0, thresh - knee), Math.min(1, thresh + knee)];
      const t = e1 > e0 ? clamp01((a - e0) / (e1 - e0)) : a >= thresh ? 1 : 0;
      thresholdedAlpha = a * (t * t * (3 - 2 * t));
    }
  }
  return Object.freeze({ effectiveSpacingPx, speedRatio01, thresholdedAlpha });
}

export type ExtendedPressureCurvePresetId = PressureCurvePresetId | "custom";
export interface IndividualPressureCurveSpec {
  readonly preset: ExtendedPressureCurvePresetId;
  readonly customControlPoints?: readonly { readonly x: number; readonly y: number }[];
}

/** 5. 개별 필압 커브(light / standard / heavy / custom 제어점 보간) 평가기. */
export function evaluateIndividualPressureCurve(rawPressure: number, spec: IndividualPressureCurveSpec): number {
  const p = clamp01(rawPressure);
  if (spec.preset !== "custom" || !spec.customControlPoints || spec.customControlPoints.length < 2) {
    if (p <= 0) return 0;
    const curve = LOCAL_PRESSURE_PRESETS[spec.preset === "custom" ? "standard" : spec.preset];
    return clamp01(Math.pow(p, curve.gamma) + curve.lift * p * (1 - p));
  }
  const pts = [...spec.customControlPoints].map((pt) => ({ x: clamp01(pt.x), y: clamp01(pt.y) })).sort((a, b) => a.x - b.x);
  if (p <= pts[0]!.x) return pts[0]!.y;
  if (p >= pts[pts.length - 1]!.x) return pts[pts.length - 1]!.y;
  for (let i = 1; i < pts.length; i += 1) {
    const [prev, curr] = [pts[i - 1]!, pts[i]!];
    if (p <= curr.x) {
      const span = curr.x - prev.x;
      if (span <= 1e-6) return curr.y;
      const t = (p - prev.x) / span;
      return clamp01(prev.y + (curr.y - prev.y) * (t * t * (3 - 2 * t)));
    }
  }
  return p;
}

export interface DualStabilizerState { readonly x: number; readonly y: number; readonly velocityPxPerSec: number; }

/** 6a. 정속+고속 이중 손떨림 보정: 저속에서는 고주파 떨림을 강하게 억제하고 고속에서는 즉시 추종한다. */
export function stepDualSpeedStrokeStabilizer(input: {
  readonly prevState: DualStabilizerState | null; readonly rawX: number; readonly rawY: number; readonly dtMs: number;
  readonly lowSpeedSmooth01: number; readonly highSpeedFollow01: number; readonly transitionSpeedPxPerSec?: number;
}): Readonly<{ state: DualStabilizerState; smoothingAlpha: number; fastBlendRatio01: number }> {
  const dtSec = Math.max(0.001, (Number.isFinite(input.dtMs) ? input.dtMs : 16) / 1000);
  if (!input.prevState) {
    return Object.freeze({ state: Object.freeze({ x: input.rawX, y: input.rawY, velocityPxPerSec: 0 }), smoothingAlpha: 1, fastBlendRatio01: 0 });
  }
  const instVel = Math.hypot(input.rawX - input.prevState.x, input.rawY - input.prevState.y) / dtSec;
  const velocityPxPerSec = input.prevState.velocityPxPerSec * 0.4 + instVel * 0.6;
  const fastBlendRatio01 = clamp01(velocityPxPerSec / Math.max(80, input.transitionSpeedPxPerSec ?? 650));
  const slowAlpha = 1 - clamp01(input.lowSpeedSmooth01) * 0.88;
  const smoothingAlpha = slowAlpha + ((0.45 + clamp01(input.highSpeedFollow01) * 0.55) - slowAlpha) * fastBlendRatio01;
  return Object.freeze({
    state: Object.freeze({
      x: input.prevState.x + (input.rawX - input.prevState.x) * smoothingAlpha,
      y: input.prevState.y + (input.rawY - input.prevState.y) * smoothingAlpha,
      velocityPxPerSec,
    }),
    smoothingAlpha,
    fastBlendRatio01,
  });
}

export type BrushGripHandedness = "right" | "left";

/** 6b. 왼손/오른손 기울기 곡선: 주손별 기울기 방위각 대칭 보정과 사용자 기울기 감도 커브를 적용한다. */
export function evaluateHandedTiltCurve(input: {
  readonly tiltXDeg: number; readonly tiltYDeg: number; readonly handedness: BrushGripHandedness;
  readonly minTiltDeg?: number; readonly maxTiltDeg?: number; readonly gamma?: number;
}): Readonly<{ tiltMagnitudeDeg: number; effectiveTilt01: number; azimuthRad: number; aspectExpandRatio: number }> {
  const signedTiltX = input.handedness === "left" ? -input.tiltXDeg : input.tiltXDeg;
  const magnitude = Math.min(90, Math.hypot(signedTiltX, input.tiltYDeg));
  const minD = Math.max(0, input.minTiltDeg ?? 12);
  const linear01 = clamp01((magnitude - minD) / (Math.max(minD + 5, input.maxTiltDeg ?? 68) - minD));
  const effectiveTilt01 = clamp01(Math.pow(linear01, Math.max(0.3, Math.min(3, input.gamma ?? 0.85))));
  return Object.freeze({ tiltMagnitudeDeg: magnitude, effectiveTilt01, azimuthRad: Math.atan2(input.tiltYDeg, signedTiltX), aspectExpandRatio: 1 + effectiveTilt01 * 1.45 });
}

export interface RecommendedBrushEnhancementPreset {
  readonly vividEdgeStrength01: number; readonly perBristleColorJitter01: number;
  readonly roughFeatherWidth01: number; readonly alphaThreshold01: number;
  readonly pressurePreset: ExtendedPressureCurvePresetId;
}

/** 브러시 계열별 기본 권장 수채·강모·깃털·필압 확장 프리셋을 조회한다. */
export function resolveRecommendedEnhancementsForBrushId(brushId: string): RecommendedBrushEnhancementPreset {
  const k = brushId.toLowerCase();
  if (/watercolor|wash|sumi/u.test(k)) return { vividEdgeStrength01: 0.78, perBristleColorJitter01: 0.08, roughFeatherWidth01: 0.34, alphaThreshold01: 0, pressurePreset: "light" };
  if (/oil|impasto|bristle|knife/u.test(k)) return { vividEdgeStrength01: 0, perBristleColorJitter01: 0.32, roughFeatherWidth01: 0.22, alphaThreshold01: 0, pressurePreset: "heavy" };
  if (/charcoal|pastel|chalk|crayon/u.test(k)) return { vividEdgeStrength01: 0, perBristleColorJitter01: 0.14, roughFeatherWidth01: 0.45, alphaThreshold01: 0.14, pressurePreset: "standard" };
  return { vividEdgeStrength01: 0, perBristleColorJitter01: 0, roughFeatherWidth01: 0.08, alphaThreshold01: 0, pressurePreset: "standard" };
}

/** `ImageData` 버퍼에 선명 수채 경계(`Vivid Watercolor Edge`) 후처리를 인플레이스로 적용한다. */
export function applyVividWatercolorEdgeToImageData(
  imageData: Pick<ImageData, "data" | "width" | "height">,
  strength01: number,
): number {
  if (strength01 <= 0) return 0;
  const res = applyVividWatercolorEdgeRgba(imageData.data, imageData.width, imageData.height, { strength01 });
  if (res.vividEdgePixelCount > 0) imageData.data.set(res.rgba);
  return res.vividEdgePixelCount;
}

/** 2D 타일 컨텍스트에 선명 수채 경계(`Vivid Watercolor Edge`) 후처리를 선택 적용한다. */
export function applyVividWatercolorEdgeToContext2d(context: object, width: number, height: number, strength01: number): number {
  if (strength01 <= 0) return 0;
  const ctx = context as Partial<{ getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(img: ImageData, x: number, y: number): void }>;
  if (typeof ctx.getImageData !== "function" || typeof ctx.putImageData !== "function") return 0;
  try {
    const img = ctx.getImageData(0, 0, Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
    const count = applyVividWatercolorEdgeToImageData(img, strength01);
    if (count > 0) ctx.putImageData(img, 0, 0);
    return count;
  } catch { return 0; }
}

export const STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY = Symbol.for("toonstudio.physicalMediaBridgeRuntime");
export interface StudioPhysicalMediaBridgePinShape {
  readonly version: "physical-media-texture-bridge-v1";
  readonly programDigest: "8a4f9d3c1e7b0259f412c683a9d5e017b43c8f29a1e045d762b93f80c14d2e6a";
}
export interface StudioPhysicalMediaBridgeRuntimeApi {
  readonly mixColorsKubelkaMunk: (a: readonly [number, number, number], b: readonly [number, number, number], r: number) => readonly [number, number, number];
  readonly evaluatePhysicalMediaDabModulation: (i: { readonly brushId: string; readonly dabIndex: number; readonly worldX: number; readonly worldY: number; readonly strokeDistancePx: number; readonly diameterPx: number; readonly pressure: number; readonly seed?: number }) => { readonly alphaMultiplier: number };
  readonly applyPhysicalMediaTileToContext2d: (
    ctx: object,
    o: {
      readonly width: number; readonly height: number; readonly brushId: string;
      readonly worldOriginX: number; readonly worldOriginY: number; readonly seed?: number;
      readonly pigmentRgb?: readonly [number, number, number]; readonly brushColor?: string;
      readonly brushRadiusPx?: number; readonly lightAzimuthDeg?: number; readonly tileKey?: string;
    },
  ) => unknown;
  readonly resolveRecommendedPhysicalMediaProfile: (brushId: string) => { readonly brushId: string; readonly tipId: string; readonly paperPreset: string; readonly enableKubelkaMunkMix: boolean; readonly enableImpasto: boolean; readonly enableWetSoak: boolean };
}
let preloadPromise: Promise<StudioPhysicalMediaBridgeRuntimeApi> | null = null;
export function isPhysicalMediaBridgePin(v: unknown): v is StudioPhysicalMediaBridgePinShape {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return c.version === "physical-media-texture-bridge-v1" && c.programDigest === "8a4f9d3c1e7b0259f412c683a9d5e017b43c8f29a1e045d762b93f80c14d2e6a" && Object.keys(c).every((k) => k === "version" || k === "programDigest");
}
export function createPhysicalMediaBridgePin(): StudioPhysicalMediaBridgePinShape {
  return Object.freeze({ version: "physical-media-texture-bridge-v1", programDigest: "8a4f9d3c1e7b0259f412c683a9d5e017b43c8f29a1e045d762b93f80c14d2e6a" });
}
export function getPhysicalMediaBridgeRuntime(): StudioPhysicalMediaBridgeRuntimeApi | null {
  return ((globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY] as StudioPhysicalMediaBridgeRuntimeApi | undefined) ?? null;
}
export function preloadPhysicalMediaBridgeRuntime(): Promise<StudioPhysicalMediaBridgeRuntimeApi> {
  const existing = getPhysicalMediaBridgeRuntime();
  if (existing) return Promise.resolve(existing);
  preloadPromise ??= import("./studio-physical-media-texture-bridge").then((mod) => mod as StudioPhysicalMediaBridgeRuntimeApi);
  return preloadPromise;
}
