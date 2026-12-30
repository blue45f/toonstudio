/**
 * Studio Wet Mix — "혼색 브러시" 순수 코어(CSP 색혼합 브러시 재현).
 * 기존 스머지는 바닥 픽셀을 밀기만 하고 새 안료를 얹지 못한다 — 혼색 브러시는 현재 그리기 색을
 * 칠하면서 지나가는 자리의 바닥색을 계속 샘플링해 붓에 머금고(묻힘), 머금은 색과 현재 색을
 * 섞어(혼색) 얹는다. 드래그가 길어질수록 앞서 지나온 색이 꼬리처럼 묻어나는 CSP 물감 감각.
 *
 * studio-smudge.ts / studio-dodge-burn.ts 의 관례를 그대로 따른다:
 *   - 픽셀 공간(원본 자연 해상도) 좌표·in-place 변형·같은 참조 반환(smudgeStroke 계약).
 *   - 도장 자리는 retouch-dab-path 재사용, 하드니스 감쇠는 dodgeBurnBrushFalloff 재사용
 *     (중복 금지 — dodge-burn 이 smudge 헬퍼를 재사용하는 것과 동일 정신).
 *
 * 도장(dab) 1개당 모델:
 *   1) 도장 발자국 아래 바닥색 평균을 샘플(감쇠×알파 가중 — 투명 픽셀은 색에 기여하지 않는다).
 *   2) well = lerp(well, sampled, pickup) — 붓이 바닥색을 머금는다(묻힘율). 첫 도장은 샘플로
 *      초기화하고, 발자국 전체가 투명이면 well 을 유지한다(머금을 것이 없다).
 *   3) deposit = lerp(paintColor, well, wetness) — 혼색율. 0=순수 현재 색, 1=머금은 색 그대로.
 *   4) deposit 을 소스-오버로 얹는다: 픽셀별 소스 알파 = strength × 감쇠(하드니스 페더).
 *
 * 알파 규칙(소스-오버 합성에서 자동으로 따라온다):
 *   - 완전 투명(a=0) 픽셀엔 deposit 색이 감쇠 알파(strength×falloff)로 새로 얹힌다 — 빈 곳에도
 *     안료를 깔 수 있다(스머지가 못 하는 것).
 *   - 반투명 픽셀은 얹힌 만큼 불투명해진다(outA = srcA + destA(1-srcA) — 알파는 절대 줄지 않는다).
 *   - 완전 불투명(a=255) 픽셀은 불투명을 유지하고 색만 섞인다.
 *
 * DOM 의존성 없음 — 이 파일 전체가 순수·결정적이다(Math.random/Date.now 금지). 캔버스/Image
 * 오케스트레이션(이미지 로드 → getImageData → wetMixStroke → PNG 재인코딩)은 호출부(StudioPage 의
 * applyWetMixStroke)가 담당한다 — applyDodgeBurnStroke 와 동일 분리.
 */
import { mixSpectral38BandSrgb8Into } from "@toonstudio/studio-brush-platform/spectral-km";

import { mixSrgb8PaintPigmentInto } from "./stroke-sandbox/pigment/paint-pigment-mixer";
import { mixKm7SpectralSrgb8Into } from "../render/studio-webgpu-km7-spectral-core";
import {
  resolveStudioHandFeelMediaLoadV1,
  studioHandFeelTravelSpeedV1,
} from "./hand-feel-media-load";
import { STUDIO_OSS_OIL_FILM_RECIPE } from "../studio-oss-brush-kernels";
import { createRetouchDabPath } from "../workspace/retouch-dab-path";
import {
  EMPTY_RETOUCH_STROKE_SESSION,
  trackRetouchTouchedArea,
  type RetouchStrokeSession,
  type RetouchStrokeSessionOptions,
} from "../workspace/retouch-stroke-session";
import { openRetouchTip, type RetouchTip, type RetouchTipDab } from "../workspace/retouch-tip";
import { mixStudioSpectralWgmSrgb8 } from "../workspace/spectral-wgm-mix";

import {
  studioFluidPaintRgbToRyb,
  studioFluidPaintRybToRgb,
} from "./studio-fluid-paint-reference";
import { averageUnderWetMixTip, layWetMixTip, weightUnderWetMixTip } from "./studio-wet-mix-tip";
import { tryCreateWetMixWasmStrokeSession, tryRunWetMixWasmOneShot } from "./studio-wet-mix-wasm-session";
import {
  applyVividWatercolorEdgeRgbaInplace,
  computePerBristleColorVariant,
  computeSpeedDynamicsSpacingAndAlphaThreshold,
  getPhysicalMediaBridgeRuntime,
  preloadPhysicalMediaBridgeRuntime,
} from "./studio-watercolor-and-bristle-enhancements";

import type { SmudgePixelPoint } from "../workspace/smudge-path";
import type { StudioWetMixModel } from "./studio-wet-mix-model";

// 픽셀 공간(원본 자연 해상도) 좌표 — smudge/dodge-burn 과 같은 개념이라 타입을 공유한다.
export type WetMixPixelPoint = SmudgePixelPoint;

/** 0..255 정수 채널 RGB — StudioPage 가 hexToRgb(studio-filters)로 만들어 넘긴다. */
export type WetMixColor = { r: number; g: number; b: number };

export type WetMixSettings = {
  /** 브러시 반경(px, 자연 해상도). */
  radiusPx: number;
  /** 0..1 — 1=하드 엣지, 0=최대 페더(DODGE_BURN_HARDNESS_RANGE 와 동일 규약). */
  hardness: number;
  /** 도포량 0..1 — 도장 중심에서 얹히는 소스 알파(1=완전 덮음). */
  strength: number;
  /** 혼색율 0..1 — 0=현재 색만, 1=붓이 머금은 바닥색만 얹는다. */
  wetness: number;
  /** 묻힘율 0..1 — 도장마다 붓이 바닥색을 새로 머금는 비율(0=첫 샘플 고정, 1=즉시 교체). */
  pickup: number;
  /** 현재 그리기 색(안료). */
  paintColor: WetMixColor;
  /**
   * 0..1 — 도장마다 남는 붓 로드에 곱해지는 소모 비율. 0(기본)은 기존 일정 도포량.
   * david.li Fluid Paint 의 load drain: 같은 스트로크의 뒤 도장은 앞보다 새 안료가 적다.
   */
  loadDepletion?: number;
  /** 0..1 스트로크 시작 로드. 기본 1(가득). */
  initialLoad?: number;
  /**
   * 섞는 방식. 기본 `lerp` 는 기존 혼색 브러시(RGB 선형 보간), `spectral-wgm` 은 유화 경로의 감산 혼색,
   * `latent-pigment` 는 두 색을 물감 네 가지의 농도로 바꿔 섞는 표 고속 경로(첫 사용 때 표를 굽는다), `ryb` 는 빨노파 색상환 보간.
   */
  mixModel?: StudioWetMixModel;
  /** 0..1 진행 방향 수직 강모 결(Bristle Furrow Streak) 변조 강도. 기본 0. */
  bristleStreak?: number;
  /** 0..1 캔버스 종이 요철(Paper Tooth) 선택적 착색 깊이. 기본 0. */
  paperGrainDepth?: number;
  /** 0..1 수분·용제 희석(Solvent Dilution — 반투명 글레이즈 희석율). 기본 0. */
  solventDilution?: number;
  /** 분광 혼색 파장 밴드 수: `38`(기본 38밴드 CIE 1931 D65 Kubelka-Munk), `7`(클린룸 7밴드 SIMD KM+Oklab), 또는 `10`(레거시 WGM). */
  spectralBands?: 7 | 10 | 38;
  /** 0..1 — 도장 발자국 안 물감을 흐리는 양(Procreate Wet Mix › Blur). 기본 0. */
  blur?: number;
  /** 0..1 — 도장마다 흐림 양을 무작위로 줄이는 폭(Blur Jitter). 기본 0. */
  blurJitter?: number;
  /** 0..1 — 도장마다 혼색율을 무작위로 흔드는 폭(Wetness Jitter). 기본 0. */
  wetnessJitter?: number;
  /** true 면 Kubelka-Munk 감산 고속 테이블(`mixPigmentsKubelkaMunkFast`)로 혼색한다. */
  kubelkaMunkFast?: boolean;
  /** 0..1 — 선명 수채 경계(`Vivid Watercolor Edge`) 후처리 강도. 기본 0(미적용). */
  vividEdgeStrength?: number;
  /** 0..1 — 모별 색상 변주(Per-Bristle Color Jitter) 강도. 기본 0(미적용). */
  perBristleColorJitter?: number;
  /** 0..1 — 알파 임계값(Alpha Threshold). 기본 0(미적용). */
  alphaThreshold?: number;
  /** 그리기 브러시에서 빌린 붓끝. 있으면 머금고 얹고 흐릴 때 둥근 감쇠와 hardness 대신 쓴다. */
  tip?: RetouchTip;
};

// 표시 px 기준 범위 — DODGE_BURN_RADIUS_RANGE 와 동일 관례(자연 해상도 환산은 호출자 몫).
export const WET_MIX_RADIUS_RANGE = { min: 6, max: 160, step: 1 } as const;
export const WET_MIX_RADIUS_DEFAULT = 32;
export const WET_MIX_HARDNESS_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const WET_MIX_HARDNESS_DEFAULT = 0.5;
// %(UI) — 코어엔 /100 한 0..1 로 넘긴다(SMUDGE_STRENGTH_RANGE 와 동일 규례).
export const WET_MIX_STRENGTH_RANGE = { min: 1, max: 100, step: 1 } as const;
export const WET_MIX_STRENGTH_DEFAULT = 60;
export const WET_MIX_WETNESS_RANGE = { min: 0, max: 100, step: 1 } as const;
export const WET_MIX_WETNESS_DEFAULT = 55;
export const WET_MIX_PICKUP_RANGE = { min: 0, max: 100, step: 1 } as const;
export const WET_MIX_PICKUP_DEFAULT = 45;

// 리샘플 간격 = radiusPx * 이 비율(DODGE_BURN_STEP_RATIO 와 동일값 — 도장 겹침 밀도 통일).
const WET_MIX_STEP_RATIO = 0.35;
// 도장 수의 상한을 따로 정하지 않았을 때. 저장된 유화 획도 이 상한으로 그리므로, 늘리면 예전 작품의 긴 획이 달라진다.
const WET_MIX_MAX_DABS = 2000;
// 샘플 가중 합이 이보다 작으면 "발자국 전체가 투명" 으로 본다(0 나눗셈 방어).
const WET_MIX_SAMPLE_EPSILON = 1e-6;

/** 획 첫 점과 도장 순번으로 정해지는 [0, 1) 값(정수 해시라 재생·Worker 와 같다). Math.random 을 쓰지 않는다. */
function wetMixDabUnit(seed: number, index: number, salt: number): number {
  let value = (seed ^ Math.imul((index + 1) >>> 0, 0x9e37_79b1) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / 0x1_0000_0000;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clampChannel(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** 도장에 거는 질감. 진행 접선(tangentX, tangentY)에 수직인 강모 결과 캔버스 직조 요철. */
interface WetMixDabTexture {
  readonly tangentX?: number;
  readonly tangentY?: number;
  readonly bristleStreak?: number;
  readonly paperGrainDepth?: number;
}

const WEAVE_AXIS_FREQUENCY = 1.570796;
const WEAVE_DIAGONAL_FREQUENCY = 1.11072;
const WEAVE_TABLE_SIZE = 4096;

function buildWeaveTables() {
  const table = (height: (at: number) => number) => Float64Array.from({ length: WEAVE_TABLE_SIZE }, (_, at) => height(at));
  return {
    sinX: table((x) => Math.sin(x * WEAVE_AXIS_FREQUENCY)),
    cosY: table((y) => Math.cos(y * WEAVE_AXIS_FREQUENCY)),
    cosDiagonal: table((at) => Math.cos(at * WEAVE_DIAGONAL_FREQUENCY)),
  };
}

/** 직조 요철은 픽셀 자리만 따르므로 한 번 구한 값을 모든 도장이 다시 쓴다. 표에 없는 자리는 그때 셈한다. */
type WeaveTables = ReturnType<typeof buildWeaveTables>;
let weaveTables: WeaveTables | null = null;

/**
 * 강모 결과 캔버스 직조 요철의 가중치(0..1)를 픽셀마다 돌려주는 함수를 만든다. 걸 질감이 없으면 null.
 * 긴 유화 획은 그리는 동안 이 셈을 수천만 번 되풀이한다. 도장마다 같은 값은 여기서 한 번만 구한다. 결정론적이다.
 */
interface WetMixDabTextureParams {
  streak: number; grain: number; cx: number; cy: number; nx: number; ny: number; span: number; weave: WeaveTables | null;
}

const DAB_TEX_SCRATCH: WetMixDabTextureParams = { streak: 0, grain: 0, cx: 0, cy: 0, nx: 0, ny: 0, span: 2, weave: null };

function fillWetMixDabTextureParams(
  center: WetMixPixelPoint, radiusPx: number, options: WetMixDabTexture, out: WetMixDabTextureParams,
): boolean {
  const streak = radiusPx > 0 ? clamp01(options.bristleStreak ?? 0) : 0;
  const grain = clamp01(options.paperGrainDepth ?? 0);
  if (streak <= 0 && grain <= 0) return false;
  const tx = Number.isFinite(options.tangentX) ? (options.tangentX ?? 1) : 1;
  const ty = Number.isFinite(options.tangentY) ? (options.tangentY ?? 0) : 0;
  const tLen = Math.hypot(tx, ty) || 1;
  out.streak = streak; out.grain = grain; out.cx = center.x; out.cy = center.y;
  out.nx = -ty / tLen; out.ny = tx / tLen; out.span = Math.max(2, radiusPx);
  out.weave = grain > 0 ? (weaveTables ??= buildWeaveTables()) : null;
  return true;
}

function evalWetMixDabTexture(params: WetMixDabTextureParams, x: number, y: number): number {
  let weight = 1;
  if (params.streak > 0) {
    const normCross = ((x - params.cx) * params.nx + (y - params.cy) * params.ny) / params.span;
    const tineWave =
      0.5 +
      0.35 * Math.cos(normCross * Math.PI * 6) +
      0.15 * Math.sin(normCross * Math.PI * 13 + 0.7);
    weight *= 1 - params.streak * (1 - clamp01(tineWave));
  }
  const weave = params.weave;
  if (weave) {
    const height =
      0.5 +
      0.25 * (weave.sinX[x] ?? Math.sin(x * WEAVE_AXIS_FREQUENCY)) * (weave.cosY[y] ?? Math.cos(y * WEAVE_AXIS_FREQUENCY)) +
      0.25 * (weave.cosDiagonal[x + y] ?? Math.cos((x + y) * WEAVE_DIAGONAL_FREQUENCY));
    weight *= 1 - params.grain * (1 - clamp01(height));
  }
  return clamp01(weight);
}

function planWetMixDabTexture(
  center: WetMixPixelPoint,
  radiusPx: number,
  options: WetMixDabTexture,
): ((x: number, y: number) => number) | null {
  const params: WetMixDabTextureParams = { streak: 0, grain: 0, cx: 0, cy: 0, nx: 0, ny: 0, span: 2, weave: null };
  if (!fillWetMixDabTextureParams(center, radiusPx, options, params)) return null;
  return (x, y) => evalWetMixDabTexture(params, x, y);
}

/** 한 픽셀의 질감 가중치(0..1). 질감이 없으면 1. */
export function evaluateWetMixBristleGrainWeight(
  x: number,
  y: number,
  center: WetMixPixelPoint,
  radiusPx: number,
  options: WetMixDabTexture = {},
): number {
  return fillWetMixDabTextureParams(center, radiusPx, options, DAB_TEX_SCRATCH)
    ? evalWetMixDabTexture(DAB_TEX_SCRATCH, x, y)
    : 1;
}

/**
 * 도장 발자국 아래 바닥색의 가중 평균(0..255 float 채널) — 가중치는 브러시 감쇠 × 알파.
 * 알파 가중이라 투명 픽셀은 평균을 끌어내리지 않는다(투명 배경 위 선 옆을 지나도 검정이 섞여
 * 들지 않는다). 발자국 전체가 (사실상) 투명이면 null — 머금을 색이 없다. 순수, 결정적.
 */
function sampleWetMixDabAverageInto(
  data: Uint8ClampedArray, w: number, h: number, center: WetMixPixelPoint, radiusPx: number, hardness: number, out3: Float64Array,
): boolean {
  const R = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 0;
  if (R <= 0 || w <= 0 || h <= 0) return false;
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return false;

  const minX = clampInt(Math.floor(center.x - R), 0, w - 1);
  const maxX = clampInt(Math.ceil(center.x + R), 0, w - 1);
  const minY = clampInt(Math.floor(center.y - R), 0, h - 1);
  const maxY = clampInt(Math.ceil(center.y + R), 0, h - 1);
  if (minX > maxX || minY > maxY) return false;

  const rSq = R * R;
  const edgeStart = R * clamp01(hardness);
  const edgeStartSq = edgeStart * edgeStart;
  const invSpan = 1 / Math.max(1e-6, R - edgeStart);
  let sumR = 0, sumG = 0, sumB = 0, sumW = 0;
  for (let y = minY; y <= maxY; y++) {
    const dy = y - center.y;
    const dySq = dy * dy;
    let idx = (y * w + minX) * 4;
    for (let x = minX; x <= maxX; x++, idx += 4) {
      const a = data[idx + 3]!;
      if (a === 0) continue;
      const dx = x - center.x;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;
      const falloff = dSq <= edgeStartSq ? 1 : Math.max(0, 1 - (Math.sqrt(dSq) - edgeStart) * invSpan);
      if (falloff <= 0) continue;
      const weight = falloff * (a / 255);
      sumR += data[idx]! * weight;
      sumG += data[idx + 1]! * weight;
      sumB += data[idx + 2]! * weight;
      sumW += weight;
    }
  }
  if (sumW <= WET_MIX_SAMPLE_EPSILON) return false;
  out3[0] = sumR / sumW; out3[1] = sumG / sumW; out3[2] = sumB / sumW;
  return true;
}

/** 이 방식이 쓰는 표를 미리 굽는다. 이미 구웠거나 표가 없는 방식이면 아무 것도 하지 않는다. */
export function warmWetMixModel(model: StudioWetMixModel): void {
  if (model === "latent-pigment") mixSrgb8PaintPigmentInto(0, 0, 0, 255, 255, 255, 0.5, new Float64Array(3));
}

const SAMPLE_SCRATCH = new Float64Array(3);
let kmBridgePreloadTriggered = false;

export function sampleWetMixDabAverage(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  center: WetMixPixelPoint,
  radiusPx: number,
  hardness: number,
): WetMixColor | null {
  return sampleWetMixDabAverageInto(data, w, h, center, radiusPx, hardness, SAMPLE_SCRATCH)
    ? { r: SAMPLE_SCRATCH[0]!, g: SAMPLE_SCRATCH[1]!, b: SAMPLE_SCRATCH[2]! }
    : null;
}

/**
 * 도장(dab) 1개 적용 — deposit 색을 소스-오버로 얹는다. 각 픽셀:
 *   srcA = strength × dodgeBurnBrushFalloff(dist, radiusPx, hardness)
 *   outA = srcA + destA(1-srcA),  outC = (deposit×srcA + dest×destA(1-srcA)) / outA
 * destA=0(완전 투명)이면 out = deposit 그대로(감쇠 알파로 새 안료) — 파일 헤더의 알파 규칙 참조.
 * 이미지 경계 밖은 클램프된 박스로 안전하게 무시된다(크래시 없음). 순수, 결정적, 픽셀 루프는
 * 지역 변수만 사용(추가 할당 없음).
 */
export function applyWetMixDab(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  center: WetMixPixelPoint,
  deposit: WetMixColor,
  radiusPx: number,
  hardness: number,
  strength: number,
  modulation?: WetMixDabTexture,
): void {
  const R = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 0;
  const S = clamp01(strength);
  if (R <= 0 || S <= 0 || w <= 0 || h <= 0) return;
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return;

  const depR = clampChannel(deposit.r);
  const depG = clampChannel(deposit.g);
  const depB = clampChannel(deposit.b);
  const hasTexture = modulation ? fillWetMixDabTextureParams(center, R, modulation, DAB_TEX_SCRATCH) : false;

  const minX = clampInt(Math.floor(center.x - R), 0, w - 1);
  const maxX = clampInt(Math.ceil(center.x + R), 0, w - 1);
  const minY = clampInt(Math.floor(center.y - R), 0, h - 1);
  const maxY = clampInt(Math.ceil(center.y + R), 0, h - 1);
  if (minX > maxX || minY > maxY) return;

  const rSq = R * R;
  const edgeStart = R * clamp01(hardness);
  const edgeStartSq = edgeStart * edgeStart;
  const invSpan = 1 / Math.max(1e-6, R - edgeStart);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - center.y;
    const dySq = dy * dy;
    let idx = (y * w + minX) * 4;
    for (let x = minX; x <= maxX; x++, idx += 4) {
      const dx = x - center.x;
      const dSq = dx * dx + dySq;
      if (dSq > rSq) continue;
      const falloff = dSq <= edgeStartSq ? 1 : Math.max(0, 1 - (Math.sqrt(dSq) - edgeStart) * invSpan);
      if (falloff <= 0) continue;
      const srcA = S * falloff * (hasTexture ? evalWetMixDabTexture(DAB_TEX_SCRATCH, x, y) : 1);
      if (srcA <= 0) continue;
      const destA = data[idx + 3]! / 255;
      const outA = srcA + destA * (1 - srcA);
      if (outA <= 0) continue;
      const invOutA = 1 / outA;
      const destW = destA * (1 - srcA) * invOutA;
      const srcW = srcA * invOutA;
      data[idx] = depR * srcW + data[idx]! * destW;
      data[idx + 1] = depG * srcW + data[idx + 1]! * destW;
      data[idx + 2] = depB * srcW + data[idx + 2]! * destW;
      data[idx + 3] = outA * 255; // Uint8ClampedArray 대입이 반올림+클램프한다.
    }
  }
}

/** 흐림 상자 반지름(px) — 발자국 반지름의 1/4, 최소 1. */
function wetMixBlurRadius(radiusPx: number): number {
  return Math.max(1, Math.round(radiusPx / 4));
}

/** 가로 또는 세로 한 줄의 4채널 상자 평균(가장자리 복제). line 은 줄 길이 × 4 이상. */
function boxBlurWetMixLine(
  planes: Float32Array, start: number, stride: number, length: number, radius: number, line: Float32Array,
): void {
  const window = 2 * radius + 1;
  for (let channel = 0; channel < 4; channel += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) sum += planes[start + clampInt(k, 0, length - 1) * stride + channel]!;
    for (let i = 0; i < length; i += 1) {
      line[i * 4 + channel] = sum / window;
      sum += planes[start + Math.min(length - 1, i + radius + 1) * stride + channel]!
        - planes[start + Math.max(0, i - radius) * stride + channel]!;
    }
  }
  for (let i = 0; i < length; i += 1) {
    for (let channel = 0; channel < 4; channel += 1) planes[start + i * stride + channel] = line[i * 4 + channel]!;
  }
}

/**
 * 도장 발자국 안 물감을 흐린다(Procreate Wet Mix › Blur: 붓이 캔버스 위 물감을 흐리는 양). 발자국을 감싸는 상자에서 알파를
 * 곱한 색을 반지름 R/4 상자 흐림으로 가로·세로 한 번씩 흐리고, 원 안 픽셀을 경도 감쇠 × 양만큼 그 값 쪽으로 섞는다.
 * planes 는 상자 넓이 × 4 이상, line 은 상자 긴 변 × 4 이상이어야 한다(호출부가 획마다 한 번 만든다).
 */
function blurWetMixFootprint(
  data: Uint8ClampedArray, w: number, h: number, center: WetMixPixelPoint, radiusPx: number, hardness: number,
  amount: number, planes: Float32Array, line: Float32Array, laid?: RetouchTipDab,
): void {
  const R = radiusPx, blurRadius = wetMixBlurRadius(R);
  const footMinX = laid ? laid.minX : Math.floor(center.x - R);
  const footMaxX = laid ? laid.maxX : Math.ceil(center.x + R);
  const footMinY = laid ? laid.minY : Math.floor(center.y - R);
  const footMaxY = laid ? laid.maxY : Math.ceil(center.y + R);
  const minX = clampInt(footMinX - blurRadius, 0, w - 1), maxX = clampInt(footMaxX + blurRadius, 0, w - 1);
  const minY = clampInt(footMinY - blurRadius, 0, h - 1), maxY = clampInt(footMaxY + blurRadius, 0, h - 1);
  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  if (bw <= 0 || bh <= 0 || bw * bh * 4 > planes.length || Math.max(bw, bh) * 4 > line.length) return;
  const rSq = R * R, edgeStart = R * clamp01(hardness), edgeStartSq = edgeStart * edgeStart;
  const span = Math.max(1e-6, R - edgeStart);
  for (let y = 0; y < bh; y += 1) {
    let idx = ((minY + y) * w + minX) * 4, k = y * bw * 4;
    for (let x = 0; x < bw; x += 1, idx += 4, k += 4) {
      const a = data[idx + 3]! / 255;
      planes[k] = data[idx]! * a;
      planes[k + 1] = data[idx + 1]! * a;
      planes[k + 2] = data[idx + 2]! * a;
      planes[k + 3] = a;
    }
  }
  for (let y = 0; y < bh; y += 1) boxBlurWetMixLine(planes, y * bw * 4, 4, bw, blurRadius, line);
  for (let x = 0; x < bw; x += 1) boxBlurWetMixLine(planes, x * 4, bw * 4, bh, blurRadius, line);
  for (let y = 0; y < bh; y += 1) {
    const py = minY + y, dy = py - center.y, dySq = dy * dy;
    let idx = (py * w + minX) * 4, k = y * bw * 4;
    for (let x = 0; x < bw; x += 1, idx += 4, k += 4) {
      const px = minX + x, dx = px - center.x, distSq = dx * dx + dySq;
      if (!laid && distSq > rSq) continue;
      const falloff = laid
        ? weightUnderWetMixTip(laid, px, py)
        : distSq <= edgeStartSq ? 1 : Math.max(0, 1 - (Math.sqrt(distSq) - edgeStart) / span);
      const f = falloff * amount;
      if (f <= 0) continue;
      const a = data[idx + 3]! / 255;
      const outA = a + (planes[k + 3]! - a) * f;
      if (outA <= WET_MIX_SAMPLE_EPSILON) {
        data[idx + 3] = 0;
        continue;
      }
      for (let channel = 0; channel < 3; channel += 1) {
        const own = data[idx + channel]! * a;
        data[idx + channel] = (own + (planes[k + channel]! - own) * f) / outA;
      }
      data[idx + 3] = outA * 255;
    }
  }
}

/**
 * 도장 자리마다 그때의 붓 빠르기. 도장 자리를 이은 거리로 획의 어느 구간에서 찍혔는지 찾는다.
 * 점이 오는 대로 구간을 재므로, 아직 재지 않은 곳에 닿은 도장은 null 을 돌려준다(획이 끝났으면 마지막 구간으로 친다).
 */
function createWetMixDabSpeeds(dabs: readonly WetMixPixelPoint[], radiusPx: number) {
  const arc: number[] = [];
  const speeds: number[] = [];
  let from: WetMixPixelPoint | null = null;
  let walked = 0;
  let measured = 0;
  let segment = 0;
  return {
    add(points: readonly WetMixPixelPoint[]): void {
      for (const point of points) {
        const travel = from ? Math.hypot(point.x - from.x, point.y - from.y) : 0;
        arc.push(from ? arc[arc.length - 1]! + travel : 0);
        speeds.push(from ? studioHandFeelTravelSpeedV1(travel, radiusPx) : 0);
        from = point;
      }
    },
    /** 도장 순서대로만 부른다. */
    at(index: number, ended: boolean): number | null {
      for (; measured < index; measured += 1) {
        walked += Math.hypot(dabs[measured + 1]!.x - dabs[measured]!.x, dabs[measured + 1]!.y - dabs[measured]!.y);
      }
      while (segment + 1 < arc.length && arc[segment + 1]! < walked) segment += 1;
      if (walked <= 1e-6) return 0;
      if (segment + 1 >= arc.length && !ended) return null;
      return speeds[Math.min(segment + 1, speeds.length - 1)] ?? 0;
    },
  };
}

/**
 * 긋는 동안 이어서 섞는다. 붓이 머금은 색·남은 물감·무작위 순번을 들고 있어, 점을 어떻게 나눠 넣어도 한 번에 그은 것과
 * 바이트까지 같다. 다음 도장 자리나 빠르기를 아직 모르는 도장만 다음 점이 올 때까지 기다린다.
 */
export function createWetMixStrokeSession(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  settings: WetMixSettings,
  { dabLimit = WET_MIX_MAX_DABS, beforeDab }: RetouchStrokeSessionOptions = {},
): RetouchStrokeSession {
  const strength = clamp01(settings.strength);
  if (strength <= 0 || w <= 0 || h <= 0) return EMPTY_RETOUCH_STROKE_SESSION;
  const wasmSession = tryCreateWetMixWasmStrokeSession(data, w, h, settings, { dabLimit, beforeDab }, applyVividWatercolorEdgeRgbaInplace);
  if (wasmSession) return wasmSession;
  // sanitizePositive(studio-node-edit.ts)와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(settings.radiusPx) ? Math.max(1, settings.radiusPx) : 1;
  const hardness = clamp01(settings.hardness);
  const wetness = clamp01(settings.wetness);
  const pickup = clamp01(settings.pickup);
  const paintR = clampChannel(settings.paintColor.r);
  const paintG = clampChannel(settings.paintColor.g);
  const paintB = clampChannel(settings.paintColor.b);
  const depletion = clamp01(settings.loadDepletion ?? 0);
  let load = clamp01(settings.initialLoad ?? 1);
  const spectralMix = settings.mixModel === "spectral-wgm";
  const rybMix = settings.mixModel === "ryb";
  const latentMix = settings.mixModel === "latent-pigment";
  // 물감 농도 혼합 결과(0..255 실수 채널)를 담는 스트로크당 1개 버퍼 — 도장마다 할당하지 않는다.
  const latentDeposit = latentMix ? new Float64Array(3) : null;
  const bristleStreak = clamp01(settings.bristleStreak ?? 0);
  const paperGrainDepth = clamp01(settings.paperGrainDepth ?? 0);
  const solventDilution = clamp01(settings.solventDilution ?? 0);
  const dilutionScale = 1 - solventDilution * 0.65;
  const blur = clamp01(settings.blur ?? 0), blurJitter = clamp01(settings.blurJitter ?? 0);
  const wetnessJitter = clamp01(settings.wetnessJitter ?? 0);
  // 무작위는 획 첫 점(1/16 px)과 도장 순번으로 정한다 — 같은 획은 Worker·재시도에서도 같다. 첫 점을 받을 때 정한다.
  let jitterSeed = 0;
  // 붓끝은 앞 도장에서 이 도장까지 쓸고 가므로 도장 하나가 도장 사이만큼 길다.
  const blurSide = Math.ceil((settings.tip ? 2 + WET_MIX_STEP_RATIO : 2) * safeRadius) + 2 * wetMixBlurRadius(safeRadius) + 3;
  const blurPlanes = blur > 0 ? new Float32Array(blurSide * blurSide * 4) : null;
  const blurLine = blur > 0 ? new Float32Array(blurSide * 4) : null;

  const step = safeRadius * WET_MIX_STEP_RATIO;
  const path = createRetouchDabPath(step, dabLimit);
  const dabs = path.dabs;
  const speeds = createWetMixDabSpeeds(dabs, safeRadius);
  const tip = settings.tip ? openRetouchTip(settings.tip, dabs, { radius: safeRadius, gap: step, width: w, height: h }) : null;

  // 붓이 머금은 색(well) — 첫 유효 샘플로 초기화, 이후 도장마다 pickup 비율로 갱신.
  let wellR = 0;
  let wellG = 0;
  let wellB = 0;
  let hasWell = false;
  let cachedMixWellR = -1, cachedMixWellG = -1, cachedMixWellB = -1, cachedMixWet = -1;
  let cachedMixOutR = 0, cachedMixOutG = 0, cachedMixOutB = 0;
  const dabColor = { r: paintR, g: paintG, b: paintB };
  const wellColor = { r: 0, g: 0, b: 0 };
  const spectralDepositScratch = new Float64Array(3);
  const sampleOut = new Float64Array(3);
  const kmPaintTuple: [number, number, number] = [paintR, paintG, paintB];
  const kmWellTuple: [number, number, number] = [0, 0, 0];
  const handFeelInput: { speed: number; family: "oil" | "wash" } = { speed: 0, family: spectralMix ? "oil" : "wash" };
  const hasDabTexture = bristleStreak > 0 || paperGrainDepth > 0;
  const dabTextureScratch = { tangentX: 1, tangentY: 0, bristleStreak, paperGrainDepth };
  const perBristleRgb: [number, number, number] = [0, 0, 0];
  const perBristleStrength = clamp01(settings.perBristleColorJitter ?? 0);
  const perBristleInput = {
    baseRgb: perBristleRgb, bristleIndex: 0, bristleCount: 16,
    hueJitterDeg: 18 * perBristleStrength, saturationJitter01: 0.2 * perBristleStrength,
    lightnessJitter01: 0.16 * perBristleStrength, seed: 0,
  };
  const alphaThresholdValue = settings.alphaThreshold ?? 0;
  const alphaThresholdInput = { baseSpacingPx: step, velocityPxPerSec: 0, rawAlpha: 0, alphaThreshold01: alphaThresholdValue };
  const paintRyb = rybMix ? studioFluidPaintRgbToRyb(paintR / 255, paintG / 255, paintB / 255) : null;
  const paintBack = paintRyb ? studioFluidPaintRybToRgb(paintRyb[0], paintRyb[1], paintRyb[2]) : null;

  const radiusOf = (dabIndex: number): number => Math.max(1, safeRadius * dabs[dabIndex]!.size);
  const stampDab = (dabIndex: number, speed: number): void => {
    const p = dabs[dabIndex]!;
    const dabRadius = radiusOf(dabIndex);
    const prevP = dabIndex > 0 ? dabs[dabIndex - 1]! : p;
    const nextP = dabs[dabIndex + 1] ?? p;
    const tangentX = nextP.x - prevP.x || 1;
    const tangentY = nextP.y - prevP.y;
    handFeelInput.speed = speed;
    const feel = resolveStudioHandFeelMediaLoadV1(handFeelInput);
    const laid = tip?.lay(dabIndex);
    if (laid ? averageUnderWetMixTip(data, w, laid, sampleOut) : sampleWetMixDabAverageInto(data, w, h, p, dabRadius, hardness, sampleOut)) {
      const sR = sampleOut[0]!, sG = sampleOut[1]!, sB = sampleOut[2]!;
      if (!hasWell) {
        wellR = sR;
        wellG = sG;
        wellB = sB;
        hasWell = true;
      } else {
        wellR += (sR - wellR) * pickup;
        wellG += (sG - wellG) * pickup;
        wellB += (sB - wellB) * pickup;
      }
    }
    const dabWetness = wetnessJitter > 0
      ? clamp01(wetness + (wetMixDabUnit(jitterSeed, dabIndex, 0x5bd1_e995) * 2 - 1) * wetnessJitter)
      : wetness;
    // 머금은 색이 아직 없으면(투명 캔버스 시작) 현재 색만 얹는다 — deposit = paint.
    let depR = paintR;
    let depG = paintG;
    let depB = paintB;
    if (hasWell) {
      if (settings.kubelkaMunkFast) {
        const kmRuntime = getPhysicalMediaBridgeRuntime();
        if (kmRuntime) {
          kmWellTuple[0] = wellR; kmWellTuple[1] = wellG; kmWellTuple[2] = wellB;
          const km = kmRuntime.mixColorsKubelkaMunk(kmPaintTuple, kmWellTuple, dabWetness);
          depR = km[0];
          depG = km[1];
          depB = km[2];
        } else {
          if (!kmBridgePreloadTriggered) { kmBridgePreloadTriggered = true; void preloadPhysicalMediaBridgeRuntime(); }
          mixKm7SpectralSrgb8Into(paintR, paintG, paintB, wellR, wellG, wellB, dabWetness, spectralDepositScratch);
          depR = spectralDepositScratch[0]!;
          depG = spectralDepositScratch[1]!;
          depB = spectralDepositScratch[2]!;
        }
      } else if (spectralMix) {
        if (wellR === cachedMixWellR && wellG === cachedMixWellG && wellB === cachedMixWellB && dabWetness === cachedMixWet) {
          depR = cachedMixOutR; depG = cachedMixOutG; depB = cachedMixOutB;
        } else {
          if (settings.spectralBands === 7) {
            mixKm7SpectralSrgb8Into(paintR, paintG, paintB, wellR, wellG, wellB, dabWetness, spectralDepositScratch);
            depR = spectralDepositScratch[0]!; depG = spectralDepositScratch[1]!; depB = spectralDepositScratch[2]!;
          } else if (settings.spectralBands === 10) {
            wellColor.r = wellR; wellColor.g = wellG; wellColor.b = wellB;
            const mixed = mixStudioSpectralWgmSrgb8(
              dabColor,
              wellColor,
              1 - dabWetness,
              STUDIO_OSS_OIL_FILM_RECIPE.paintMode,
            );
            depR = mixed.r; depG = mixed.g; depB = mixed.b;
          } else {
            mixSpectral38BandSrgb8Into(paintR, paintG, paintB, wellR, wellG, wellB, dabWetness, spectralDepositScratch);
            depR = spectralDepositScratch[0]!; depG = spectralDepositScratch[1]!; depB = spectralDepositScratch[2]!;
          }
          cachedMixWellR = wellR; cachedMixWellG = wellG; cachedMixWellB = wellB; cachedMixWet = dabWetness;
          cachedMixOutR = depR; cachedMixOutG = depG; cachedMixOutB = depB;
        }
      } else if (paintRyb && paintBack) {
        // RGB→RYB([1−g, 1−r, 1−b])는 Gossett–Chen 큐브의 역변환이 아니라 왕복하면 색이 바뀐다. 잠재 안료 경로처럼
        // RGB 선형 혼합에 "RYB 혼합 − 두 끝점 왕복값의 선형 혼합"만큼의 차이를 더해, 혼색율 0·1 과 같은 색끼리 섞기에서는
        // 원래 색이 그대로 나오게 한다. 끝점에서 바이트가 정확하도록 a·(1−w) + b·w 꼴로 섞는다.
        const keep = 1 - dabWetness;
        const wellRyb = studioFluidPaintRgbToRyb(wellR / 255, wellG / 255, wellB / 255);
        const mixed = studioFluidPaintRybToRgb(
          paintRyb[0] * keep + wellRyb[0] * dabWetness,
          paintRyb[1] * keep + wellRyb[1] * dabWetness,
          paintRyb[2] * keep + wellRyb[2] * dabWetness,
        );
        const wellBack = studioFluidPaintRybToRgb(wellRyb[0], wellRyb[1], wellRyb[2]);
        depR = clampChannel(paintR * keep + wellR * dabWetness + (mixed[0] - (paintBack[0] * keep + wellBack[0] * dabWetness)) * 255);
        depG = clampChannel(paintG * keep + wellG * dabWetness + (mixed[1] - (paintBack[1] * keep + wellBack[1] * dabWetness)) * 255);
        depB = clampChannel(paintB * keep + wellB * dabWetness + (mixed[2] - (paintBack[2] * keep + wellBack[2] * dabWetness)) * 255);
      } else if (latentDeposit !== null) {
        // 혼색율 = 머금은 색 쪽 비율. 0 이면 현재 색, 1 이면 머금은 색이 그대로 돌아온다(표 경로의 무손실 끝점).
        mixSrgb8PaintPigmentInto(paintR, paintG, paintB, wellR, wellG, wellB, dabWetness, latentDeposit);
        depR = latentDeposit[0];
        depG = latentDeposit[1];
        depB = latentDeposit[2];
      } else {
        depR = paintR + (wellR - paintR) * dabWetness;
        depG = paintG + (wellG - paintG) * dabWetness;
        depB = paintB + (wellB - paintB) * dabWetness;
      }
    }
    if (perBristleStrength > 0) {
      perBristleRgb[0] = depR; perBristleRgb[1] = depG; perBristleRgb[2] = depB;
      perBristleInput.bristleIndex = dabIndex; perBristleInput.seed = jitterSeed;
      const varied = computePerBristleColorVariant(perBristleInput);
      depR = varied[0];
      depG = varied[1];
      depB = varied[2];
    }
    const baseDabStrength = strength * load * feel.coverageScale * dilutionScale * p.strength;
    let dabStrength = baseDabStrength;
    if (alphaThresholdValue > 0) {
      alphaThresholdInput.velocityPxPerSec = speed;
      alphaThresholdInput.rawAlpha = baseDabStrength;
      dabStrength = computeSpeedDynamicsSpacingAndAlphaThreshold(alphaThresholdInput).thresholdedAlpha;
    }
    dabColor.r = depR; dabColor.g = depG; dabColor.b = depB;
    let texture: WetMixDabTexture | undefined;
    if (hasDabTexture) {
      dabTextureScratch.tangentX = tangentX; dabTextureScratch.tangentY = tangentY;
      texture = dabTextureScratch;
    }
    if (laid) {
      const textureAt = texture ? planWetMixDabTexture(p, dabRadius, texture) : null;
      layWetMixTip(data, w, laid, dabColor, clamp01(dabStrength) * laid.travel, textureAt);
    } else applyWetMixDab(data, w, h, p, dabColor, dabRadius, hardness, dabStrength, texture);
    if (blurPlanes && blurLine) {
      const dabBlur = blur * (1 - blurJitter * wetMixDabUnit(jitterSeed, dabIndex, 0x68e3_1da4));
      if (dabBlur > 0) {
        blurWetMixFootprint(data, w, h, p, dabRadius, hardness, dabBlur * p.strength * (laid?.travel ?? 1), blurPlanes, blurLine, laid);
      }
    }
    if (depletion > 0 && load > 0) {
      load = Math.max(0, load * (1 - depletion));
    }
  };

  const area = trackRetouchTouchedArea(w, h, safeRadius, beforeDab);
  let stamped = 0;
  let ended = false;
  const stampReady = () => {
    if (tip && stamped === 0) {
      const start = tip.start(ended);
      if (start === null) return null;
      stamped = start;
    }
    while (stamped < dabs.length) {
      // 강모 결은 다음 도장 쪽을 보고 눕는다.
      if (!ended && bristleStreak > 0 && stamped + 1 >= dabs.length) break;
      const speed = speeds.at(stamped, ended);
      if (speed === null) break;
      if (tip && stamped > 0) area.touch(dabs[stamped - 1]!, radiusOf(stamped));
      area.touch(dabs[stamped]!, radiusOf(stamped));
      stampDab(stamped, speed);
      stamped += 1;
    }
    return area.take();
  };

  return {
    extend(added) {
      const first = added[0];
      if (!first || ended) return null;
      if (dabs.length === 0) {
        jitterSeed = (Math.imul(Math.round(first.x * 16), 0x2c1b_3c6d) ^ Math.imul(Math.round(first.y * 16), 0x297a_2d39)) >>> 0;
      }
      speeds.add(added);
      path.extend(added);
      return stampReady();
    },
    finish() {
      if (ended) return null;
      path.end();
      ended = true;
      const touched = stampReady();
      const vividEdge = clamp01(settings.vividEdgeStrength ?? 0);
      if (vividEdge <= 0 || dabs.length === 0) return touched;
      const whole = { x: 0, y: 0, width: w, height: h };
      beforeDab?.(whole);
      applyVividWatercolorEdgeRgbaInplace(data, w, h, { strength01: vividEdge });
      return whole;
    },
  };
}

/**
 * 혼색 스트로크 적용 — data(RGBA Uint8ClampedArray, w*h*4)를 제자리에서 변형하고 같은 참조를
 * 반환한다(smudgeStroke/dodgeBurnStroke 계약과 동일 — 호출부가 imageData.data 를 그대로 넘기고
 * 그대로 쓴다).
 *
 * points 는 리샘플 전 원시 스트로크(자연 픽셀 좌표, 화면 반전이 이미 걷힌 상태 — 반전 처리는
 * wrapper 책임, smudgeStroke 와 동일 규약). dodge/burn 과 동일하게 점 1개(탭)도 유효하다 —
 * 탭 한 번 = 도장 1개. points 가 비었거나 strength <= 0 이면 무변화로 data 를 그대로 반환한다.
 *
 * 알고리즘: retouch-dab-path 로 radius*0.35 간격 도장 위치를 얻은 뒤(상한 WET_MIX_MAX_DABS)
 * 각 위치에 파일 헤더의 도장 모델(샘플 → 묻힘 → 혼색 → 소스-오버)을 적용한다. 뒤 도장은 앞
 * 도장이 얹어 놓은 색을 다시 샘플할 수 있다(제자리 누적) — 젖은 물감이 서로 섞이는 감각.
 */
export function wetMixStroke(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  points: readonly WetMixPixelPoint[],
  settings: WetMixSettings,
  options?: RetouchStrokeSessionOptions,
): Uint8ClampedArray {
  if (tryRunWetMixWasmOneShot(data, w, h, points, settings, options, applyVividWatercolorEdgeRgbaInplace)) return data;
  const session = createWetMixStrokeSession(data, w, h, settings, options);
  session.extend(points);
  session.finish();
  return data;
}
