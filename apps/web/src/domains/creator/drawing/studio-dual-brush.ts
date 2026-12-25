/**
 * studio-dual-brush.ts
 * Clip Studio Paint식 이중 브러시(기본 팁 + 절차적 질감 팁 결합) 및 동적 필압·틸트 변조 모델.
 * 질감 타일 생성과 Float32 합성은 순수 함수이며 결정적 시드 기반 O(1) LRU 캐시를 제공한다.
 */

import {
  compositeDualBrushTipMasks,
  type BrushTipMaskBuffer,
  type DualBrushTipCompositeMode,
  type DualBrushTipCompositeOptions,
  type DualBrushTipCompositeResult,
} from "./colordrop-quickshape/studio-gap-closing-fill-and-dual-brush";
import { tryWasmCompositeDualBrushF32, tryWasmGenerateDualBrushTextureTile } from "../wasm64/runtime-bridge/studio-wasm64-natural-media-bridge";
import { synthesizeCrayonWaxPaperStamp, type CrayonWaxStampResult } from "./brush-quality-soak-guard";
import type { StudioNaturalMediaBrushId } from "./studio-natural-media-brushes";

export type StudioDualBrushBlendMode = "multiply" | "screen" | "overlay" | "linear-burn" | "hard-light";
export type StudioDualBrushTextureId = "paper" | "canvas-weave" | "sand" | "fibers" | "grain" | "mesh";

export interface StudioDualBrushTexture {
  readonly id: StudioDualBrushTextureId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  /** 권장 기본 타일 크기(px). 패턴 타일 한 변. */
  readonly tileSize: number;
}

/** 절차적 질감 6종. 전부 시드 기반 노이즈로 생성, 외부 에셋 없음. */
export const STUDIO_DUAL_BRUSH_TEXTURES: ReadonlyArray<StudioDualBrushTexture> =
  Object.freeze([
    {
      id: "paper",
      labelKo: "종이결",
      labelEn: "Paper grain",
      descriptionKo: "부드러운 저주파 결. 수채화·연필에 어울리는 종이 질감.",
      descriptionEn: "Soft low-frequency grain. Paper feel for watercolor and pencil.",
      tileSize: 128,
    },
    {
      id: "canvas-weave",
      labelKo: "캔버스",
      labelEn: "Canvas weave",
      descriptionKo: "촘촘한 직조결. 유화·마커 채색에 깊이를 더한다.",
      descriptionEn: "Tight woven pattern. Adds depth to oil and marker fills.",
      tileSize: 128,
    },
    {
      id: "sand",
      labelKo: "모래",
      labelEn: "Sand",
      descriptionKo: "고운 고주파 입자. 스프레이·에어브러시 톤에.",
      descriptionEn: "Fine high-frequency particles. For spray and airbrush tones.",
      tileSize: 128,
    },
    {
      id: "fibers",
      labelKo: "섬유결",
      labelEn: "Fibers",
      descriptionKo: "한 방향으로 빳빳하게 난 결. 털·수염 같은 질감 표현에.",
      descriptionEn: "Stiff directional streaks. Fur and bristle textures.",
      tileSize: 128,
    },
    {
      id: "grain",
      labelKo: "입자",
      labelEn: "Grain",
      descriptionKo: "중간 대비의 거친 입자. 목탄·파스텔의 번짐에.",
      descriptionEn: "Medium-contrast coarse grain. Charcoal and pastel smudges.",
      tileSize: 128,
    },
    {
      id: "mesh",
      labelKo: "그물결",
      labelEn: "Mesh",
      descriptionKo: "규칙적인 격자. 메카·패턴 채색의 기계적 질감에.",
      descriptionEn: "Regular grid. Mechanical texture for mecha and pattern fills.",
      tileSize: 128,
    },
  ]);

export function getDualBrushTexture(
  id: StudioDualBrushTextureId,
): StudioDualBrushTexture | undefined {
  return STUDIO_DUAL_BRUSH_TEXTURES.find((t) => t.id === id);
}

/* ------------------------------------------------------------------ */
/* 이중 브러시 설정 모델                                                 */
/* ------------------------------------------------------------------ */

export interface StudioDualBrushConfig {
  /** 기본 팁: 내추럴 미디어 프리셋 id. */
  readonly baseBrushId: StudioNaturalMediaBrushId;
  /** 질감 팁. */
  readonly textureId: StudioDualBrushTextureId;
  readonly blendMode: StudioDualBrushBlendMode;
  /** 0..1 — 질감이 브러시에 미치는 강도. */
  readonly textureStrength: number;
  /** 0.25..4 — 질감 타일 스케일 (작을수록 촘촘). */
  readonly textureScale: number;
}

export const STUDIO_DUAL_BRUSH_DEFAULTS = {
  textureStrength: 0.5,
  textureScale: 1,
  minStrength: 0,
  maxStrength: 1,
  minScale: 0.25,
  maxScale: 4,
} as const;

export function validateDualBrushConfig(
  config: StudioDualBrushConfig,
): { readonly ok: boolean; readonly errors: ReadonlyArray<string> } {
  const errors: string[] = [];
  if (!getDualBrushTexture(config.textureId)) {
    errors.push(`알 수 없는 질감 id: ${String(config.textureId)}`);
  }
  if (!["multiply", "screen", "overlay", "linear-burn", "hard-light"].includes(config.blendMode)) {
    errors.push(`알 수 없는 결합 모드: ${String(config.blendMode)}`);
  }
  if (
    !Number.isFinite(config.textureStrength) ||
    config.textureStrength < STUDIO_DUAL_BRUSH_DEFAULTS.minStrength ||
    config.textureStrength > STUDIO_DUAL_BRUSH_DEFAULTS.maxStrength
  ) {
    errors.push("질감 강도는 0..1 범위여야 해요.");
  }
  if (
    !Number.isFinite(config.textureScale) ||
    config.textureScale < STUDIO_DUAL_BRUSH_DEFAULTS.minScale ||
    config.textureScale > STUDIO_DUAL_BRUSH_DEFAULTS.maxScale
  ) {
    errors.push("질감 스케일은 0.25..4 범위여야 해요.");
  }
  return { ok: errors.length === 0, errors: Object.freeze(errors) };
}

/* ------------------------------------------------------------------ */
/* 조합 프리셋 3종                                                       */
/* ------------------------------------------------------------------ */

export type StudioDualBrushComboId = "bristle-fibers" | "marker-canvas" | "watercolor-paper";

export interface StudioDualBrushCombo {
  readonly id: StudioDualBrushComboId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly config: StudioDualBrushConfig;
}

/** "털 브러시 + 빳빳한 결" 등 대표 조합 3종. */
export const STUDIO_DUAL_BRUSH_COMBOS: ReadonlyArray<StudioDualBrushCombo> =
  Object.freeze([
    {
      id: "bristle-fibers",
      labelKo: "털 브러시 + 빳빳한 결",
      labelEn: "Bristle + stiff grain",
      descriptionKo: "목탄 팁에 섬유결을 오버레이. 동물의 털·수염 묘사에.",
      descriptionEn: "Charcoal tip with fiber overlay. Great for fur and whiskers.",
      config: {
        baseBrushId: "charcoal",
        textureId: "fibers",
        blendMode: "overlay",
        textureStrength: 0.65,
        textureScale: 0.8,
      },
    },
    {
      id: "marker-canvas",
      labelKo: "마커 + 캔버스결",
      labelEn: "Marker + canvas",
      descriptionKo: "마커 팁에 캔버스 직조를 곱셈 결합. 유화 같은 채색 질감.",
      descriptionEn: "Marker tip multiplied with canvas weave. Oil-paint-like fills.",
      config: {
        baseBrushId: "marker",
        textureId: "canvas-weave",
        blendMode: "multiply",
        textureStrength: 0.45,
        textureScale: 1.2,
      },
    },
    {
      id: "watercolor-paper",
      labelKo: "수채 스프레이 + 종이결",
      labelEn: "Watercolor spray + paper",
      descriptionKo: "스프레이 팁에 종이결을 스크린 결합. 은은한 종이 번짐.",
      descriptionEn: "Spray tip screened with paper grain. Soft paper bloom.",
      config: {
        baseBrushId: "spray",
        textureId: "paper",
        blendMode: "screen",
        textureStrength: 0.55,
        textureScale: 1,
      },
    },
  ]);

export function getDualBrushCombo(
  id: StudioDualBrushComboId,
): StudioDualBrushCombo | undefined {
  return STUDIO_DUAL_BRUSH_COMBOS.find((c) => c.id === id);
}

/* ------------------------------------------------------------------ */
/* 표현력 특화 듀얼 브러시 개성 프로파일 6종 & 동적 필압·틸트 변조       */
/* ------------------------------------------------------------------ */

export type StudioExpressiveDualBrushProfileId =
  | "sumi-dry-rake"
  | "pastel-rough-tooth"
  | "g-pen-halftone-scrape"
  | "oil-knife-canvas-bite"
  | "crayon-wax-skip"
  | "airbrush-stipple-dust";

export interface StudioExpressiveDualBrushProfile {
  readonly id: StudioExpressiveDualBrushProfileId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly craft: "lineart" | "sketch" | "coloring" | "tone" | "effect";
  readonly config: StudioDualBrushConfig;
  /** 저필압에서 종이 요철 산(peak)만 스치며 빈틈이 생기는 감도 (0..1). */
  readonly grazingToothSensitivity01: number;
  /** 고필압에서 안료가 종이 골(valley)까지 메워지는 포화 지수 (0.5..3). */
  readonly valleyFillGamma: number;
  /** 속도·틸트에 따라 질감 입자가 스트로크 방향으로 늘어나는 최대 배율 (1..3). */
  readonly directionalStretchMax: number;
}

/**
 * 클립스튜디오 듀얼 브러시 및 아날로그 화구(갈필 먹붓, 콩테 파스텔, 톤 깎기 나이프,
 * 유화 팔레트 나이프, 왁스 크레용, 에어브러시 분진)를 역공학한 6종 개성 프로파일.
 */
export const STUDIO_EXPRESSIVE_DUAL_BRUSH_PROFILES: ReadonlyArray<StudioExpressiveDualBrushProfile> =
  Object.freeze([
    {
      id: "sumi-dry-rake",
      labelKo: "갈필 먹붓 (Dry Sumi Rake)",
      labelEn: "Dry Sumi Rake",
      craft: "lineart",
      config: {
        baseBrushId: "pen",
        textureId: "fibers",
        blendMode: "linear-burn",
        textureStrength: 0.78,
        textureScale: 0.65,
      },
      grazingToothSensitivity01: 0.88,
      valleyFillGamma: 1.85,
      directionalStretchMax: 2.4,
    },
    {
      id: "pastel-rough-tooth",
      labelKo: "콩테·오일 파스텔 거친 황목",
      labelEn: "Rough Tooth Pastel",
      craft: "coloring",
      config: {
        baseBrushId: "pastel",
        textureId: "grain",
        blendMode: "hard-light",
        textureStrength: 0.72,
        textureScale: 1.15,
      },
      grazingToothSensitivity01: 0.82,
      valleyFillGamma: 1.45,
      directionalStretchMax: 1.6,
    },
    {
      id: "g-pen-halftone-scrape",
      labelKo: "G펜 스크린톤 깎기 (Tone Scrape)",
      labelEn: "G-Pen Halftone Scrape",
      craft: "tone",
      config: {
        baseBrushId: "rotring",
        textureId: "mesh",
        blendMode: "overlay",
        textureStrength: 0.8,
        textureScale: 0.55,
      },
      grazingToothSensitivity01: 0.74,
      valleyFillGamma: 2.1,
      directionalStretchMax: 1.35,
    },
    {
      id: "oil-knife-canvas-bite",
      labelKo: "유화 나이프 캔버스 스침",
      labelEn: "Oil Knife Canvas Bite",
      craft: "coloring",
      config: {
        baseBrushId: "marker",
        textureId: "canvas-weave",
        blendMode: "multiply",
        textureStrength: 0.68,
        textureScale: 1.1,
      },
      grazingToothSensitivity01: 0.79,
      valleyFillGamma: 1.6,
      directionalStretchMax: 1.9,
    },
    {
      id: "crayon-wax-skip",
      labelKo: "왁스 크레용 입자 건너뛰기",
      labelEn: "Wax Crayon Skip",
      craft: "sketch",
      config: {
        baseBrushId: "crayon",
        textureId: "paper",
        blendMode: "hard-light",
        textureStrength: 0.86,
        textureScale: 0.92,
      },
      grazingToothSensitivity01: 0.9,
      valleyFillGamma: 1.55,
      directionalStretchMax: 1.85,
    },
    {
      id: "airbrush-stipple-dust",
      labelKo: "에어브러시 모래 분진 스플래터",
      labelEn: "Airbrush Stipple Dust",
      craft: "effect",
      config: {
        baseBrushId: "spray",
        textureId: "sand",
        blendMode: "screen",
        textureStrength: 0.62,
        textureScale: 0.75,
      },
      grazingToothSensitivity01: 0.65,
      valleyFillGamma: 1.25,
      directionalStretchMax: 2.1,
    },
  ]);

export function getExpressiveDualBrushProfile(
  id: StudioExpressiveDualBrushProfileId,
): StudioExpressiveDualBrushProfile | undefined {
  return STUDIO_EXPRESSIVE_DUAL_BRUSH_PROFILES.find((p) => p.id === id);
}

export interface DynamicDualBrushModulationInput {
  readonly profileId: StudioExpressiveDualBrushProfileId;
  /** 정규화 필압 (0..1). */
  readonly pressure01: number;
  /** 정규화 스트로크 속도 (0..1). */
  readonly velocity01: number;
  /** 정규화 펜 기울기 (0..1, 0=수직, 1=최대 눕힘). */
  readonly tilt01: number;
}

export interface DynamicDualBrushModulationResult {
  /** 필압·속도·기울기가 반영된 실효 질감 강도 (0..1). */
  readonly effectiveTextureStrength: number;
  /** 종이 요철 산(peak)만 스치는 임계 높이 (0..1). 높을수록 여백(갈필)이 많아진다. */
  readonly paperToothCutoff01: number;
  /** 종이 골(valley)까지 안료가 채워진 비율 (0..1). */
  readonly valleyFillRatio01: number;
  /** 스트로크 방향 이방성 질감 스케일 배율 (>= 1). */
  readonly anisotropicScaleX: number;
  readonly anisotropicScaleY: number;
}

/**
 * 필압·속도·펜 기울기에 따라 종이 요철 산(peak) 스침과 골(valley) 메움,
 * 그리고 방향성 질감 늘어남을 동적으로 계산한다.
 * - 저필압 + 고속/고틸트: 종이 산만 스치며 거친 갈필(grazing) 질감을 강조
 * - 고필압 + 저속: 안료가 종이 골까지 밀려 들어가며 진하고 매끄러운 포화 획 형성
 */
export function evaluateDynamicDualBrushModulation(
  input: DynamicDualBrushModulationInput,
): DynamicDualBrushModulationResult {
  const profile =
    getExpressiveDualBrushProfile(input.profileId) ?? STUDIO_EXPRESSIVE_DUAL_BRUSH_PROFILES[0];
  const p = Math.max(0, Math.min(1, Number.isFinite(input.pressure01) ? input.pressure01 : 0.5));
  const v = Math.max(0, Math.min(1, Number.isFinite(input.velocity01) ? input.velocity01 : 0));
  const tilt = Math.max(0, Math.min(1, Number.isFinite(input.tilt01) ? input.tilt01 : 0));

  const valleyFillRatio01 = Math.max(0, Math.min(1, Math.pow(p, profile.valleyFillGamma)));
  const grazingDrive = (1 - valleyFillRatio01) * (0.7 + 0.18 * v + 0.12 * tilt);
  const paperToothCutoff01 = Math.max(
    0.05,
    Math.min(0.92, grazingDrive * profile.grazingToothSensitivity01),
  );

  // 저필압 갈필 구간에서는 질감 대비가 강해지고, 고필압 포화 구간에서는 질감이 완만해져 골이 메워진다
  const dynamicContrastBoost = 1 + 0.35 * paperToothCutoff01 - 0.45 * valleyFillRatio01;
  const effectiveTextureStrength = Math.max(
    0.08,
    Math.min(1, profile.config.textureStrength * dynamicContrastBoost),
  );

  const stretchFactor =
    1 + (profile.directionalStretchMax - 1) * Math.min(1, 0.65 * v + 0.55 * tilt);
  const baseScale = profile.config.textureScale;

  return {
    effectiveTextureStrength,
    paperToothCutoff01,
    valleyFillRatio01,
    anisotropicScaleX: baseScale * stretchFactor,
    anisotropicScaleY: baseScale / Math.sqrt(stretchFactor),
  };
}


function hash2(x: number, y: number, seed: number): number {
  let h = (seed + Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, octaves: number): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let total = 0;
  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * valueNoise(x * frequency, y * frequency, seed + i * 1013);
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value / total;
}

export interface GenerateTextureTileOptions {
  readonly size?: number;
  readonly seed?: number;
}

/** 질감 타일 한 변 size px의 그레이스케일 타일(0..1 Float32Array) 생성. */
const TEXTURE_KIND_CODE: Readonly<Record<StudioDualBrushTextureId, 0 | 1 | 2 | 3 | 4 | 5>> = { paper: 0, "canvas-weave": 1, sand: 2, fibers: 3, grain: 4, mesh: 5 };
const BLEND_MODE_CODE: Readonly<Record<StudioDualBrushBlendMode, 0 | 1 | 2 | 3 | 4>> = { multiply: 0, screen: 1, overlay: 2, "linear-burn": 3, "hard-light": 4 };

export function generateTextureTile(id: StudioDualBrushTextureId, options: GenerateTextureTileOptions = {}): Float32Array {
  const texture = getDualBrushTexture(id);
  const size = Math.max(8, Math.min(512, Math.floor(options.size ?? texture?.tileSize ?? 128)));
  const seed = options.seed ?? id.length * 7919 + 17;
  const wasmTile = tryWasmGenerateDualBrushTextureTile(TEXTURE_KIND_CODE[id] ?? 0, size, seed);
  if (wasmTile) return wasmTile;
  const tile = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const ny = y / size;
      let v: number;
      switch (id) {
        case "paper": {
          // 냉압지/황목 2-옥타브 종이 산·골 높이장: 저주파 종이 굴곡 + 고주파 종이 이빨 대비
          const macro = fbm(nx * 5, ny * 5, seed, 3);
          const tooth = fbm(nx * 22, ny * 22, seed + 4099, 2);
          v = 0.5 + (macro * 0.54 + tooth * 0.46 - 0.5) * 1.18;
          break;
        }
        case "canvas-weave": {
          // 촘촘한 직조: sin 격자 + 미세 노이즈
          const weave =
            Math.sin(nx * Math.PI * 24) * Math.sin(ny * Math.PI * 24);
          const n = fbm(nx * 8, ny * 8, seed, 2);
          v = 0.5 + weave * 0.22 + (n - 0.5) * 0.18;
          break;
        }
        case "sand": {
          // 고운 고주파 입자
          const n = valueNoise(nx * 64, ny * 64, seed);
          v = 0.5 + (n - 0.5) * 0.5;
          break;
        }
        case "fibers": {
          // 한 방향(x축)으로 늘인 결
          const n = fbm(nx * 3, ny * 28, seed, 4);
          v = 0.5 + (n - 0.5) * 0.62;
          break;
        }
        case "grain": {
          // 중간 대비 거친 입자
          const n = fbm(nx * 16, ny * 16, seed, 3);
          v = 0.5 + (n - 0.5) * 0.8;
          break;
        }
        case "mesh": {
          // 규칙 격자 + 살짝의 노이즈
          const gx = Math.abs(Math.sin(nx * Math.PI * 16));
          const gy = Math.abs(Math.sin(ny * Math.PI * 16));
          const grid = Math.min(gx, gy);
          const n = fbm(nx * 6, ny * 6, seed, 2);
          v = 0.45 + grid * 0.4 + (n - 0.5) * 0.12;
          break;
        }
        default: {
          v = fbm(nx * 8, ny * 8, seed, 3);
        }
      }
      tile[y * size + x] = Math.max(0, Math.min(1, v));
    }
  }
  return tile;
}

const DUAL_BRUSH_TILE_CACHE_MAX = 64;
const dualBrushTileCache = new Map<string, Float32Array>();
let dualBrushTileCacheHits = 0;
let dualBrushTileCacheMisses = 0;

/**
 * 절차적 이중 브러시 질감 타일 메모이제이션 캐시 조회.
 * 동일 질감 ID·크기·시드 요청 시 128×128 fBm 노이즈 재계산 없이 O(1)로 반환한다.
 */
export function getCachedTextureTile(
  id: StudioDualBrushTextureId,
  options: GenerateTextureTileOptions = {},
): Float32Array {
  const texture = getDualBrushTexture(id);
  const size = Math.max(8, Math.min(512, Math.floor(options.size ?? texture?.tileSize ?? 128)));
  const seed = options.seed ?? id.length * 7919 + 17;
  const key = `${id}:${size}:${seed}`;
  const cached = dualBrushTileCache.get(key);
  if (cached) {
    dualBrushTileCacheHits += 1;
    return cached;
  }
  dualBrushTileCacheMisses += 1;
  const generated = generateTextureTile(id, { size, seed });
  if (dualBrushTileCache.size >= DUAL_BRUSH_TILE_CACHE_MAX) {
    const oldestKey = dualBrushTileCache.keys().next().value;
    if (oldestKey !== undefined) dualBrushTileCache.delete(oldestKey);
  }
  dualBrushTileCache.set(key, generated);
  return generated;
}

export function clearDualBrushTileCache(): void {
  dualBrushTileCache.clear();
  dualBrushTileCacheHits = 0;
  dualBrushTileCacheMisses = 0;
}

export function getDualBrushTileCacheStats(): {
  readonly size: number;
  readonly hits: number;
  readonly misses: number;
  readonly hitRate: number;
} {
  const total = dualBrushTileCacheHits + dualBrushTileCacheMisses;
  return {
    size: dualBrushTileCache.size,
    hits: dualBrushTileCacheHits,
    misses: dualBrushTileCacheMisses,
    hitRate: total > 0 ? dualBrushTileCacheHits / total : 0,
  };
}

/* ------------------------------------------------------------------ */
/* 결합 연산 (순수 함수)                                                   */
/* ------------------------------------------------------------------ */

/** 단일 픽셀 결합: base(브러시 색, 0..1) × texture(0..1). */
export function blendDualBrushValue(
  base: number,
  texture: number,
  mode: StudioDualBrushBlendMode,
): number {
  const b = Math.max(0, Math.min(1, base));
  const t = Math.max(0, Math.min(1, texture));
  switch (mode) {
    case "multiply":
      return b * t;
    case "screen":
      return 1 - (1 - b) * (1 - t);
    case "overlay":
      return b < 0.5
        ? 2 * b * t
        : 1 - 2 * (1 - b) * (1 - t);
    case "linear-burn":
      return Math.max(0, b + t - 1);
    case "hard-light":
      return t < 0.5
        ? 2 * b * t
        : 1 - 2 * (1 - b) * (1 - t);
    default:
      return b;
  }
}

/**
 * 결합 결과에 강도(strength)를 적용: 결과와 원본을 선형 보간.
 * strength=0이면 질감 없음, 1이면 질감 100%.
 */
export function applyDualBrushStrength(
  base: number,
  blended: number,
  strength: number,
): number {
  const s = Math.max(0, Math.min(1, strength));
  return base + (blended - base) * s;
}

/**
 * 순수 Float32Array 이중 브러시 스트로크 버퍼 합성기.
 * `target` 버퍼를 전달하면 장시간 연속 획에서 재할당 없이 제자리 합성한다.
 */
export function compositeDualBrushFloatBuffer(
  baseMask: Float32Array, textureTile: Float32Array, tileSize: number, width: number, height: number,
  config: Pick<StudioDualBrushConfig, "blendMode" | "textureStrength" | "textureScale">, target?: Float32Array,
): Float32Array {
  const safeTileSize = Math.max(1, Math.floor(Number.isFinite(tileSize) ? tileSize : 1));
  const rawScale = Number.isFinite(config.textureScale) ? config.textureScale : 1;
  const scale = Math.fround(Math.max(0.25, Math.min(4, rawScale || 1)));
  const strength = Math.max(0, Math.min(1, Number.isFinite(config.textureStrength) ? config.textureStrength : 0));
  const modeCode = BLEND_MODE_CODE[config.blendMode];
  if (modeCode !== undefined && baseMask.length >= width * height && textureTile.length >= safeTileSize * safeTileSize) {
    const wasmOut = tryWasmCompositeDualBrushF32(baseMask, textureTile, safeTileSize, width, height, modeCode, strength, scale, target);
    if (wasmOut) return wasmOut;
  }
  const out = target && target.length >= baseMask.length ? target : new Float32Array(baseMask.length);

  for (let y = 0; y < height; y += 1) {
    const ty = Math.floor(y / scale) % safeTileSize;
    const wrappedY = ty < 0 ? ty + safeTileSize : ty;
    const rowTileOffset = wrappedY * safeTileSize;
    const rowMaskOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = rowMaskOffset + x;
      const rawB = baseMask[idx] ?? 0;
      const b = Number.isFinite(rawB) ? rawB : 0;
      if (b <= 0) {
        out[idx] = 0;
        continue;
      }
      const tx = Math.floor(x / scale) % safeTileSize;
      const wrappedX = tx < 0 ? tx + safeTileSize : tx;
      const t = textureTile[rowTileOffset + wrappedX] ?? 1;
      const blended = blendDualBrushValue(b, t, config.blendMode);
      out[idx] = applyDualBrushStrength(b, blended, strength);
    }
  }
  return out;
}

/** 크레용 다층 왁스-종이 요철 스탬프를 종이결 듀얼 브러시 타일과 결합한다. */
export function compositeCrayonWaxDualBrushBuffer(
  options: {
    readonly size?: number;
    readonly pressure01: number;
    readonly velocity01?: number;
    readonly tilt01?: number;
    readonly directionRadians?: number;
    readonly seed?: number;
  },
  reusableStamp?: Float32Array,
  reusableComposite?: Float32Array,
): Readonly<{
  stamp: CrayonWaxStampResult;
  composited: Float32Array;
  modulation: DynamicDualBrushModulationResult;
}> {
  const stamp = synthesizeCrayonWaxPaperStamp(options, reusableStamp);
  const modulation = evaluateDynamicDualBrushModulation({
    profileId: "crayon-wax-skip",
    pressure01: options.pressure01,
    velocity01: options.velocity01 ?? 0.25,
    tilt01: options.tilt01 ?? 0.2,
  });
  const tile = getCachedTextureTile("paper", { size: stamp.size, seed: options.seed ?? 0x51a7 });
  const composited = compositeDualBrushFloatBuffer(
    stamp.buffer,
    tile,
    stamp.size,
    stamp.size,
    stamp.size,
    {
      blendMode: "hard-light",
      textureStrength: modulation.effectiveTextureStrength * 0.55,
      textureScale: 1,
    },
    reusableComposite,
  );
  return { stamp, composited, modulation };
}

/** 그레이스케일 타일 → 회색조 캔버스. 브라우저가 아니면 null. */
export function createTextureCanvasTile(
  tile: Float32Array,
  size: number,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < tile.length; i += 1) {
    const g = Math.round(tile[i] * 255);
    image.data[i * 4] = g;
    image.data[i * 4 + 1] = g;
    image.data[i * 4 + 2] = g;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** 스트로크 마스크 위에 질감 패턴을 결합 모드로 합성한 캔버스를 만든다. */
export function compositeDualBrushStroke(
  strokeCanvas: HTMLCanvasElement,
  textureTile: Float32Array,
  tileSize: number,
  config: Pick<StudioDualBrushConfig, "blendMode" | "textureStrength" | "textureScale">,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const { width, height } = strokeCanvas;
  const tileCanvas = createTextureCanvasTile(textureTile, tileSize);
  if (!tileCanvas) return null;
  const scaled = Math.max(1, Math.round(tileSize * config.textureScale));
  const patternCanvas = document.createElement("canvas");
  patternCanvas.width = width;
  patternCanvas.height = height;
  const pctx = patternCanvas.getContext("2d");
  if (!pctx) return null;
  const pattern = pctx.createPattern(tileCanvas, "repeat");
  if (!pattern) return null;
  pctx.save();
  pctx.scale(scaled / tileSize, scaled / tileSize);
  pctx.fillStyle = pattern;
  pctx.fillRect(0, 0, width * (tileSize / scaled), height * (tileSize / scaled));
  pctx.restore();
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  const rctx = result.getContext("2d");
  if (!rctx) return null;
  rctx.drawImage(strokeCanvas, 0, 0);
  rctx.globalCompositeOperation =
    config.blendMode === "linear-burn" ? "color-burn" : config.blendMode;
  rctx.globalAlpha = Math.max(0, Math.min(1, config.textureStrength));
  rctx.drawImage(patternCanvas, 0, 0);
  rctx.globalAlpha = 1;
  rctx.globalCompositeOperation = "source-over";
  return result;
}

/**
 * 클린룸 듀얼 브러시 팁 마스크 합성(`multiply`/`subtract`/`darken`/`overlay`) 진입점.
 */
export function compositeStudioDualBrushTipMasks(
  primary: BrushTipMaskBuffer,
  secondary: BrushTipMaskBuffer,
  mode: DualBrushTipCompositeMode,
  options: Omit<DualBrushTipCompositeOptions, "mode"> = {},
): DualBrushTipCompositeResult {
  return compositeDualBrushTipMasks(primary, secondary, { ...options, mode });
}
