/**
 * 2D 컷 조명 DNA → 3D SunRig·MToon 셀 램프·De-lit 계절 스킨 자동 동기화기 ·
 * 글로벌 8개 언어 간판/책/휴대폰 UV 슬롯(`LOCALE_SIGN_*`) 검증기 · 시맨틱 3D 에셋 검색 점수기.
 */

import { sha256Hex } from "./cleanroom-sha256";
import { srgbByteToLinear, type WebtoonNprPresetId } from "./delight-and-webtoon-npr-presets";
import type { RetextureSkinPresetId } from "./mcp-3d-merch-retexture-vrm-workflows";
import type { Vec3Tuple } from "./parametric-3d-kitbash-editor";
import { assertManifestFreeOfSecrets } from "./pipeline-poses-and-secret-guard";

export type SeasonalSkinMoodId =
  | "spring-morning"
  | "summer-noon"
  | "autumn-dusk"
  | "winter-overcast"
  | "midnight-rain";

export const GLOBAL_SIGNAGE_LOCALES = [
  "ko-KR", "en-US", "ja-JP", "zh-TW", "es-419", "fr-FR", "id-ID", "th-TH",
] as const;
export type GlobalSignageLocale = (typeof GLOBAL_SIGNAGE_LOCALES)[number];

export const LOCALE_SIGN_SLOT_PATTERN =
  /^LOCALE_SIGN_(?:SIGNBOARD|BOOK_COVER|PHONE_SCREEN|POSTER|MENU_BOARD|STREET_SIGN)_(?:0[1-9]|[1-9][0-9])$/u;

export interface Cut2dLightingDnaInput {
  readonly cutId: string;
  readonly litSampleRgb: readonly [number, number, number];
  readonly shadowSampleRgb: readonly [number, number, number];
  readonly lightCentroidNormalized: readonly [number, number];
  readonly backlitRimStrength?: number;
  readonly preferBandCount?: 2 | 3;
}

export interface LightingDnaSyncResult {
  readonly cutId: string;
  readonly sunRig: {
    readonly azimuthDeg: number;
    readonly elevationDeg: number;
    readonly direction: Vec3Tuple;
    readonly kelvin: number;
    readonly temperatureBand: "candle-warm" | "golden-hour" | "neutral-daylight" | "overcast-cool" | "moonlight-indigo";
    readonly keyColorHex: string;
    readonly keyIntensity: number;
    readonly fillColorHex: string;
    readonly fillIntensity: number;
    readonly ambientColorHex: string;
    readonly ambientIntensity: number;
    readonly rimIntensity: number;
    readonly shadowBias: number;
    readonly softShadowRadius: number;
  };
  readonly shadowAnalysis: {
    readonly litLuminance: number;
    readonly shadowLuminance: number;
    readonly contrastRatio: number;
    readonly shadowTintHex: string;
    readonly shadowChroma: number;
  };
  readonly mtoonRamp: {
    readonly celBandCount: 2 | 3;
    readonly shadingShiftFactor: number;
    readonly shadingToonyFactor: number;
    readonly linearRampStops: readonly number[];
    readonly shadeColorHex: string;
    readonly recommendedNprPresetId: WebtoonNprPresetId;
  };
  readonly recommendedRetextureSkinId: RetextureSkinPresetId;
  readonly seasonalMoodId: SeasonalSkinMoodId;
  readonly summaryKo: string;
}

export interface LocaleSignageSlotInput {
  readonly slotName: string;
  readonly uvChannel: 0 | 1;
  readonly uvRect: readonly [number, number, number, number];
  readonly physicalAspectRatio: number;
  readonly textureAspectRatio: number;
  readonly textureUriByLocale: Partial<Record<GlobalSignageLocale, string>>;
}

export interface LocaleSignageResolutionInput {
  readonly sceneId: string;
  readonly fallbackLocale?: GlobalSignageLocale;
  readonly slots: readonly LocaleSignageSlotInput[];
}

export interface ResolvedLocaleSignageSlot {
  readonly slotName: string;
  readonly uvChannel: 0 | 1;
  readonly uvRect: readonly [number, number, number, number];
  readonly aspectDriftRatio: number;
  readonly uvValid: boolean;
  readonly resolvedUriByLocale: Readonly<Record<GlobalSignageLocale, string | null>>;
  readonly missingLocales: readonly GlobalSignageLocale[];
  readonly issuesKo: readonly string[];
}

export interface LocaleSignageResolutionResult {
  readonly sceneId: string;
  readonly valid: boolean;
  readonly geometryRemodelRequired: boolean;
  readonly complete8LocaleCoverage: boolean;
  readonly slots: readonly ResolvedLocaleSignageSlot[];
  readonly manifestDigestSha256: string;
  readonly summaryKo: string;
}

export interface Semantic3dAssetRecord {
  readonly assetId: string;
  readonly titleKo: string;
  readonly tags: readonly string[];
  readonly biome: string;
  readonly era: string;
  readonly mood: string;
  readonly triangleCount: number;
  readonly hasLocaleSignSlots?: boolean;
}

export interface Semantic3dAssetQuery {
  readonly keywords?: readonly string[];
  readonly biome?: string;
  readonly era?: string;
  readonly mood?: string;
  readonly maxTriangles?: number;
  readonly strictPolyBudget?: boolean;
  readonly requireLocaleSignSlots?: boolean;
  readonly limit?: number;
}

export interface Semantic3dAssetMatch {
  readonly assetId: string;
  readonly titleKo: string;
  readonly score: number;
  readonly matchedTags: readonly string[];
  readonly withinPolyBudget: boolean;
  readonly triangleCount: number;
}

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u;
const SAFE_URI_RE = /^(?:https:\/\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._/-]+|asset:\/\/[a-zA-Z0-9._/-]+)$/u;
const DEG_TO_RAD = Math.PI / 180;

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const roundTo = (v: number, digits = 4): number => {
  const s = 10 ** digits;
  const r = Math.round(v * s) / s;
  return Object.is(r, -0) ? 0 : r;
};
const compareLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function assertFiniteRange(name: string, v: number, min: number, max: number): number {
  if (!Number.isFinite(v) || v < min || v > max) {
    throw new RangeError(`${name} 값은 [${min}, ${max}] 범위의 유한한 숫자여야 합니다(입력: ${String(v)}).`);
  }
  return v;
}

function assertSafeId(name: string, id: string): string {
  if (typeof id !== "string" || !SAFE_ID_RE.test(id)) {
    throw new RangeError(`${name} 식별자가 유효하지 않습니다.`);
  }
  return id;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** 2D 전경 컷 샘플에서 광원 방향·색온도(K)·그림자 색조를 추출해 3D SunRig·MToon 셀 램프·De-lit 스킨을 동기화한다. */
export function syncLightingDnaFrom2dCut(input: Cut2dLightingDnaInput): LightingDnaSyncResult {
  const cutId = assertSafeId("cutId", input.cutId);
  const validateRgb = (name: string, rgb: readonly [number, number, number]) => {
    if (!Array.isArray(rgb) || rgb.length !== 3) throw new RangeError(`${name}는 RGB 3튜플이어야 합니다.`);
    return [
      assertFiniteRange(`${name}[0]`, rgb[0], 0, 255),
      assertFiniteRange(`${name}[1]`, rgb[1], 0, 255),
      assertFiniteRange(`${name}[2]`, rgb[2], 0, 255),
    ] as const;
  };
  const lit = validateRgb("litSampleRgb", input.litSampleRgb);
  const shd = validateRgb("shadowSampleRgb", input.shadowSampleRgb);
  const lx = assertFiniteRange("lightCentroidNormalized[0]", input.lightCentroidNormalized[0], -1, 1);
  const ly = assertFiniteRange("lightCentroidNormalized[1]", input.lightCentroidNormalized[1], -1, 1);
  const rimStrength = assertFiniteRange("backlitRimStrength", input.backlitRimStrength ?? 0.25, 0, 1);

  const [lr, lg, lb] = [srgbByteToLinear(lit[0]), srgbByteToLinear(lit[1]), srgbByteToLinear(lit[2])];
  const [sr, sg, sb] = [srgbByteToLinear(shd[0]), srgbByteToLinear(shd[1]), srgbByteToLinear(shd[2])];
  const litLum = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  const shdLum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
  const contrastRatio = (litLum + 0.05) / (shdLum + 0.05);

  const X = 0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb;
  const Y = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb;
  const Z = 0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb;
  const xyzSum = X + Y + Z;
  const cx = xyzSum > 1e-6 ? X / xyzSum : 0.3127;
  const cy = xyzSum > 1e-6 ? Y / xyzSum : 0.329;
  const rawDenom = 0.1858 - cy;
  const safeDenom = Math.abs(rawDenom) < 0.02 ? (rawDenom >= 0 ? 0.02 : -0.02) : rawDenom;
  const n = (cx - 0.332) / safeDenom;
  const rawKelvin = 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
  const kelvin = Math.round(clamp(Number.isFinite(rawKelvin) ? rawKelvin : 5500, 1800, 12_000));

  const temperatureBand = kelvin < 3000
    ? "candle-warm"
    : kelvin < 4400
      ? "golden-hour"
      : kelvin < 6500
        ? "neutral-daylight"
        : kelvin < 8500
          ? "overcast-cool"
          : "moonlight-indigo";

  const elevationDeg = clamp(45 + ly * 38, 8, 82);
  const frontBack = rimStrength > 0.65 ? -0.55 : Math.sqrt(Math.max(0.04, 1 - Math.min(0.95, lx * lx)));
  const azimuthDeg = Math.atan2(lx, frontBack) * (180 / Math.PI);
  const elRad = elevationDeg * DEG_TO_RAD;
  const azRad = azimuthDeg * DEG_TO_RAD;
  const sunDir: Vec3Tuple = [
    roundTo(Math.cos(elRad) * Math.sin(azRad), 5),
    roundTo(Math.sin(elRad), 5),
    roundTo(Math.cos(elRad) * Math.cos(azRad), 5),
  ];

  const shdMax = Math.max(shd[0], shd[1], shd[2]);
  const shadowChroma = shdMax > 0 ? (shdMax - Math.min(shd[0], shd[1], shd[2])) / shdMax : 0;
  const celBandCount: 2 | 3 = input.preferBandCount ?? (contrastRatio >= 4.2 ? 2 : 3);
  const shadingShiftFactor = roundTo(clamp(-0.08 - (contrastRatio - 2.5) * 0.04, -0.42, 0.18), 3);
  const shadingToonyFactor = roundTo(clamp(0.74 + Math.min(0.2, contrastRatio * 0.03), 0.72, 0.94), 3);
  const linearRampStops = celBandCount === 2
    ? [roundTo(clamp(shdLum / Math.max(0.12, litLum), 0.16, 0.55), 3), 1.0]
    : [roundTo(clamp(shdLum * 0.85, 0.14, 0.36), 3), roundTo(clamp((shdLum + litLum) * 0.5, 0.45, 0.72), 3), 1.0];

  const recommendedNprPresetId: WebtoonNprPresetId =
    contrastRatio >= 6.0
      ? "noir-action-hard-ink"
      : kelvin >= 7500 && litLum < 0.35
        ? "fantasy-dungeon-rim"
        : celBandCount === 3 && kelvin <= 4800
          ? "rofan-luminous-3band"
          : "modern-drama-2band-clean";

  const recommendedRetextureSkinId: RetextureSkinPresetId =
    litLum < 0.22 || kelvin >= 8200
      ? "rainy-night"
      : kelvin <= 4300
        ? "golden-sunset"
        : shadowChroma < 0.12 && contrastRatio < 2.2
          ? "watercolor-atelier"
          : "day-clear";

  const seasonalMoodId: SeasonalSkinMoodId =
    recommendedRetextureSkinId === "rainy-night"
      ? "midnight-rain"
      : recommendedRetextureSkinId === "golden-sunset"
        ? "autumn-dusk"
        : kelvin >= 6500
          ? "winter-overcast"
          : elevationDeg >= 55
            ? "summer-noon"
            : "spring-morning";

  return {
    cutId,
    sunRig: {
      azimuthDeg: roundTo(azimuthDeg, 2),
      elevationDeg: roundTo(elevationDeg, 2),
      direction: sunDir,
      kelvin,
      temperatureBand,
      keyColorHex: rgbToHex(lit[0], lit[1], lit[2]),
      keyIntensity: roundTo(clamp(0.75 + litLum * 1.45, 0.5, 2.3), 3),
      fillColorHex: rgbToHex((lit[0] + shd[0]) * 0.5, (lit[1] + shd[1]) * 0.5, (lit[2] + shd[2]) * 0.5),
      fillIntensity: roundTo(clamp(0.25 + shdLum * 0.6, 0.15, 0.85), 3),
      ambientColorHex: rgbToHex(shd[0], shd[1], shd[2]),
      ambientIntensity: roundTo(clamp(0.2 + shdLum * 0.55, 0.12, 0.75), 3),
      rimIntensity: roundTo(clamp(rimStrength * 1.1, 0, 1.1), 3),
      shadowBias: -0.0004,
      softShadowRadius: roundTo(clamp(3.2 - contrastRatio * 0.35, 0.8, 3.2), 2),
    },
    shadowAnalysis: {
      litLuminance: roundTo(litLum, 4),
      shadowLuminance: roundTo(shdLum, 4),
      contrastRatio: roundTo(contrastRatio, 3),
      shadowTintHex: rgbToHex(shd[0], shd[1], shd[2]),
      shadowChroma: roundTo(shadowChroma, 4),
    },
    mtoonRamp: {
      celBandCount,
      shadingShiftFactor,
      shadingToonyFactor,
      linearRampStops,
      shadeColorHex: rgbToHex(shd[0], shd[1], shd[2]),
      recommendedNprPresetId,
    },
    recommendedRetextureSkinId,
    seasonalMoodId,
    summaryKo: `${kelvin}K(${temperatureBand}) · 방위 ${roundTo(azimuthDeg, 1)}°/고도 ${roundTo(elevationDeg, 1)}° · ${celBandCount}단 셀 & ${recommendedRetextureSkinId} 동기화`,
  };
}

/** 8개 언어 간판·책·휴대폰 화면 텍스처 슬롯(`LOCALE_SIGN_*`) UV 무결성·리모델링 제로 교체 검증기. */
export function resolveLocaleSignageSlots(input: LocaleSignageResolutionInput): LocaleSignageResolutionResult {
  const sceneId = assertSafeId("sceneId", input.sceneId);
  const fallbackLocale: GlobalSignageLocale = input.fallbackLocale ?? "en-US";
  if (!Array.isArray(input.slots) || input.slots.length === 0) {
    throw new RangeError("검증할 LOCALE_SIGN_* 슬롯이 최소 1개 이상 필요합니다.");
  }

  const seenSlots = new Set<string>();
  const resolvedSlots: ResolvedLocaleSignageSlot[] = [];

  for (const slot of input.slots) {
    const issuesKo: string[] = [];
    if (!LOCALE_SIGN_SLOT_PATTERN.test(slot.slotName)) {
      issuesKo.push(`슬롯명 '${slot.slotName}'이 LOCALE_SIGN_<CATEGORY>_<01..99> 규칙과 맞지 않습니다.`);
    }
    if (seenSlots.has(slot.slotName)) issuesKo.push(`중복된 슬롯 이름입니다: '${slot.slotName}'.`);
    seenSlots.add(slot.slotName);

    const [uMin, vMin, uMax, vMax] = slot.uvRect;
    const uvInBounds = [uMin, vMin, uMax, vMax].every((n) => Number.isFinite(n))
      && uMin >= 0 && vMin >= 0 && uMax <= 1 && vMax <= 1 && uMin < uMax && vMin < vMax;
    if (!uvInBounds) issuesKo.push("UV 영역이 [0, 1] 범위를 벗어나거나 역전되었습니다.");
    if (slot.uvChannel !== 0 && slot.uvChannel !== 1) issuesKo.push("uvChannel은 0 또는 1만 허용됩니다.");

    const physAr = assertFiniteRange(`${slot.slotName}.physicalAspectRatio`, slot.physicalAspectRatio, 0.1, 20);
    const texAr = assertFiniteRange(`${slot.slotName}.textureAspectRatio`, slot.textureAspectRatio, 0.1, 20);
    const aspectDriftRatio = Math.abs(texAr - physAr) / physAr;
    if (aspectDriftRatio > 0.35) issuesKo.push(`텍스처 종횡비 편차(${roundTo(aspectDriftRatio * 100, 1)}%)가 35%를 초과합니다.`);

    const resolvedUriByLocale = {} as Record<GlobalSignageLocale, string | null>;
    const missingLocales: GlobalSignageLocale[] = [];
    const fallbackUri = slot.textureUriByLocale[fallbackLocale] ?? slot.textureUriByLocale["ko-KR"] ?? null;

    for (const loc of GLOBAL_SIGNAGE_LOCALES) {
      const direct = slot.textureUriByLocale[loc];
      if (direct !== undefined) {
        if (!SAFE_URI_RE.test(direct) || direct.includes("..")) {
          issuesKo.push(`${loc} 텍스처 URI가 안전 경로 규칙을 위반했습니다.`);
          resolvedUriByLocale[loc] = null;
        } else {
          resolvedUriByLocale[loc] = direct;
        }
      } else {
        missingLocales.push(loc);
        resolvedUriByLocale[loc] = fallbackUri && SAFE_URI_RE.test(fallbackUri) ? fallbackUri : null;
      }
    }

    resolvedSlots.push({
      slotName: slot.slotName,
      uvChannel: slot.uvChannel,
      uvRect: slot.uvRect,
      aspectDriftRatio: roundTo(aspectDriftRatio, 4),
      uvValid: issuesKo.length === 0,
      resolvedUriByLocale,
      missingLocales,
      issuesKo,
    });
  }

  const valid = resolvedSlots.every((s) => s.uvValid);
  const complete8LocaleCoverage = resolvedSlots.every((s) => s.missingLocales.length === 0);
  const result: LocaleSignageResolutionResult = {
    sceneId,
    valid,
    geometryRemodelRequired: !valid,
    complete8LocaleCoverage,
    slots: resolvedSlots,
    manifestDigestSha256: sha256Hex(JSON.stringify({ sceneId, resolvedSlots })),
    summaryKo: valid
      ? `8개 언어 간판 슬롯 ${resolvedSlots.length}종 UV 검증 통과(지오메트리 재모델링 불필요)`
      : `간판 슬롯 ${resolvedSlots.filter((s) => !s.uvValid).length}건 UV 오류 감지`,
  };
  assertManifestFreeOfSecrets(result);
  return result;
}

/** 태그·바이옴·시대·분위기·폴리곤 예산 기준 결정론적 3D 에셋 시맨틱 검색 점수기. */
export function scoreSemantic3dAssets(
  catalog: readonly Semantic3dAssetRecord[],
  query: Semantic3dAssetQuery,
): readonly Semantic3dAssetMatch[] {
  const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase();
  const keywords = (query.keywords ?? []).map(norm).filter(Boolean);
  const qBiome = query.biome ? norm(query.biome) : null;
  const qEra = query.era ? norm(query.era) : null;
  const qMood = query.mood ? norm(query.mood) : null;
  const maxTriangles = query.maxTriangles !== undefined
    ? assertFiniteRange("maxTriangles", query.maxTriangles, 100, 10_000_000)
    : undefined;
  const strictPolyBudget = query.strictPolyBudget ?? true;
  const limit = query.limit !== undefined ? assertFiniteRange("limit", query.limit, 1, 200) : catalog.length;

  const matches: Semantic3dAssetMatch[] = [];
  for (const item of catalog) {
    assertSafeId("catalog.assetId", item.assetId);
    const tris = assertFiniteRange(`${item.assetId}.triangleCount`, item.triangleCount, 1, 20_000_000);
    if (query.requireLocaleSignSlots && !item.hasLocaleSignSlots) continue;
    const withinPolyBudget = maxTriangles === undefined || tris <= maxTriangles;
    if (strictPolyBudget && !withinPolyBudget) continue;

    const itemTags = item.tags.map(norm);
    const matchedTags: string[] = [];
    let tagPoints = keywords.length === 0 ? 20 : 0;
    if (keywords.length > 0) {
      let hits = 0;
      for (const kw of keywords) {
        const exact = itemTags.find((t) => t === kw);
        const partial = exact ? undefined : itemTags.find((t) => t.includes(kw) || kw.includes(t));
        if (exact) {
          hits += 1;
          matchedTags.push(exact);
        } else if (partial) {
          hits += 0.6;
          matchedTags.push(partial);
        }
      }
      tagPoints = (hits / keywords.length) * 40;
    }

    const biomePoints = qBiome ? (norm(item.biome) === qBiome ? 20 : 0) : 10;
    const eraPoints = qEra ? (norm(item.era) === qEra ? 15 : 0) : 7.5;
    const moodPoints = qMood ? (norm(item.mood) === qMood ? 15 : 0) : 7.5;
    const polyPoints = maxTriangles === undefined ? 10 : withinPolyBudget ? 5 + 5 * (1 - tris / maxTriangles) : 0;

    matches.push({
      assetId: item.assetId,
      titleKo: item.titleKo,
      score: roundTo(clamp(tagPoints + biomePoints + eraPoints + moodPoints + polyPoints, 0, 100), 2),
      matchedTags: [...new Set(matchedTags)].sort(compareLex),
      withinPolyBudget,
      triangleCount: tris,
    });
  }

  return matches
    .sort((a, b) => (b.score - a.score) || (a.triangleCount - b.triangleCount) || compareLex(a.assetId, b.assetId))
    .slice(0, limit);
}
