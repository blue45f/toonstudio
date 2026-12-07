/**
 * 웹툰 3D 에셋 리텍스처 스킨 팩 · UV 화이트모델 채색 준비 · 실물 굿즈 시제품 7종 ·
 * 캐릭터 3면도 VRM/MToon 30포즈 & AR USDZ 피치 킷 순수 계획 엔진.
 */

import { sha256Hex } from "./cleanroom-sha256";
import {
  WEBTOON_ESSENTIAL_30_POSES,
  assertManifestFreeOfSecrets,
  type WebtoonPoseCategoryId,
} from "./pipeline-poses-and-secret-guard";

/** GLB 삼각형의 보수적인 로컬 계획 예산이다. 공급자의 현재 상한을 보증하지 않는다. */
export const UV_UNWRAP_FACE_CAP = 40_000;
export const UV_PRE_REMESH_CREDITS = 5;
export const UV_UNWRAP_CREDITS = 5;
export const CHARACTER_RIGGING_FACE_CAP = 300_000;
export const AR_USDZ_EXPORT_CREDITS = 1;
export const MERCH_PRINTABILITY_CHECK_CREDITS = 0;
export const MERCH_MULTICOLOR_3MF_CREDITS = 10;
export const MIN_MERCH_WALL_THICKNESS_MM = 1.2;
export const MAX_SELF_SUPPORTING_OVERHANG_DEG = 45;
export const KEYCAP_HEAD_SIZE_MIN_MM = 10;
export const KEYCAP_HEAD_SIZE_MAX_MM = 40;

export const RETEXTURE_SKIN_PRESET_IDS = [
  "day-clear", "golden-sunset", "rainy-night", "ruined-weathered", "watercolor-atelier",
] as const;

export type RetextureSkinPresetId = (typeof RETEXTURE_SKIN_PRESET_IDS)[number];
export type RetextureResolution = "2K" | "4K" | "8K";
export type RetextureStyleInputKind = "text" | "image-style" | "multiview";

const RETEXTURE_TEXTURE_RESOLUTIONS = { "2K": "2k", "4K": "4k", "8K": "8k" } as const;
const RETEXTURE_PROMPT_MAX_LENGTH = 800;

export interface RetextureSkinPresetSpec {
  readonly id: RetextureSkinPresetId;
  readonly labelKo: string;
  readonly atmospherePrompt: string;
  readonly recommendedRoughnessShift: number;
}

export const RETEXTURE_SKIN_PRESETS: Readonly<Record<RetextureSkinPresetId, RetextureSkinPresetSpec>> = Object.freeze({
  "day-clear": { id: "day-clear", labelKo: "맑은 낮 (주간 자연광)", atmospherePrompt: "crisp daylight neutral albedo, clean painted surfaces, subtle ambient dust", recommendedRoughnessShift: 0 },
  "golden-sunset": { id: "golden-sunset", labelKo: "노을 황혼 (골든아워)", atmospherePrompt: "warm amber dusk palette, soft ochre bounce tint on base albedo without baked shadows", recommendedRoughnessShift: 0.05 },
  "rainy-night": { id: "rainy-night", labelKo: "비 오는 밤 (젖은 노면·네온)", atmospherePrompt: "cool indigo night albedo, damp slate sheen, subtle wet surface roughness variation", recommendedRoughnessShift: -0.25 },
  "ruined-weathered": { id: "ruined-weathered", labelKo: "폐허·풍화 (균열·이끼)", atmospherePrompt: "weathered stone cracks, moss patina, desaturated chipped paint, aged wear", recommendedRoughnessShift: 0.18 },
  "watercolor-atelier": { id: "watercolor-atelier", labelKo: "수채 아틀리에 (화지 질감)", atmospherePrompt: "hand-painted watercolor pigment wash, cold-press paper grain, soft pastel edges", recommendedRoughnessShift: 0.22 },
});

export interface RetextureSkinPackInput {
  readonly baseGlbAssetId: string;
  readonly baseGlbSha256: string;
  readonly skinIds?: readonly RetextureSkinPresetId[];
  readonly resolution?: RetextureResolution;
  readonly textStylePrompt?: string;
  readonly imageStyleUrl?: string;
  readonly multiviewImageUrls?: readonly string[];
}

export interface RetextureSkinVariantPlan {
  readonly skinId: RetextureSkinPresetId;
  readonly labelKo: string;
  readonly sharedBaseGlbAssetId: string;
  readonly sharedBaseGlbSha256: string;
  readonly endpoint: "/openapi/v2/retexture";
  /** 모델 참조를 해석하기 전의 V2 옵션이다. 내부 에셋 ID는 공급자 task ID가 아니다. */
  readonly requestParameters: Readonly<{
    texture_model: "meshy-7";
    uv_mode: "preserve";
    texture_resolution: "2k" | "4k" | "8k";
    /** V2가 허용하지만 현재 텍스처 모델은 무시하는 호환 옵션이며 효과 검증이 아니다. */
    remove_lighting: true;
    texture_prompt?: string;
    texture_image_url?: string;
    multiview_image_urls?: readonly string[];
  }>;
  readonly styleInputKind: RetextureStyleInputKind;
  readonly removeLighting: true;
  readonly enableOriginalUv: true;
  readonly resolution: RetextureResolution;
  readonly creditCost: number;
  readonly textStylePrompt?: string;
  readonly imageStyleUrl?: string;
  readonly multiviewImageUrls?: readonly string[];
}

export interface RetextureSkinPackPlan {
  readonly baseGlbAssetId: string;
  readonly baseGlbSha256: string;
  readonly sharedGeometryCount: 1;
  readonly styleInputKind: RetextureStyleInputKind;
  readonly resolution: RetextureResolution;
  readonly unitCredits: number;
  readonly totalCredits: number;
  readonly removeLighting: true;
  readonly enableOriginalUv: true;
  readonly variants: readonly RetextureSkinVariantPlan[];
  readonly planDigestSha256: string;
}

export interface UvWhiteModelPaintPrepInput {
  readonly assetId: string;
  readonly faceCount: number;
  readonly targetTopology?: "quad" | "triangle";
  /** 최종 GLB의 삼각형 계획 예산이다. 공급자 polygon 개수와 구분한다. */
  readonly targetRemeshFaces?: number;
  readonly uvIslandMargin?: number;
}

export interface UvWhiteModelPrepStep {
  readonly stepId: "remesh" | "uv-unwrap";
  readonly endpoint: "/openapi/v2/remesh" | "/openapi/v2/uv-unwrap";
  /** 실행 시 input_task_id 또는 model_url을 붙인다. assetId와 로컬 UV 설정은 제외한다. */
  readonly requestParameters: Readonly<{
    target_polycount?: number;
    topology?: "quad" | "triangle";
  }>;
  readonly labelKo: string;
  readonly creditCost: number;
  /** 기존 계획에 표시하는 최종 GLB 삼각형 예산이며 실제 결과 면수가 아니다. */
  readonly targetFaceCount?: number;
  readonly topology?: "quad" | "triangle";
  /** 로컬 채색 준비용 설정이며 Meshy API 요청 필드가 아니다. */
  readonly uvIslandMargin?: number;
}

export interface UvWhiteModelPaintPrepPlan {
  readonly assetId: string;
  readonly inputFaceCount: number;
  readonly uvUnwrapFaceCap: typeof UV_UNWRAP_FACE_CAP;
  readonly requiresPreRemesh: boolean;
  /** 계획값이다. UV 실행 전 실제 GLB의 삼각형 면수를 별도로 검증해야 한다. */
  readonly finalExpectedFaceCount: number;
  readonly uvIslandMargin: number;
  readonly whiteModelMaterialMode: "albedo-neutral-matte";
  readonly brushPaintReady: true;
  readonly steps: readonly UvWhiteModelPrepStep[];
  readonly totalCredits: number;
  readonly summaryKo: string;
}

export const MERCH_PROTOTYPE_KINDS = [
  "figure", "vinyl-figure", "brick-figure", "keychain", "fridge-magnet", "lamp", "keycap",
] as const;

export type MerchPrototypeKind = (typeof MERCH_PROTOTYPE_KINDS)[number];

export interface MerchPrototypeCatalogEntry {
  readonly kind: MerchPrototypeKind;
  readonly labelKo: string;
  readonly creditCost: number;
  readonly requiresHeadSizeMm: boolean;
}

export const MERCH_PROTOTYPE_CATALOG: Readonly<Record<MerchPrototypeKind, MerchPrototypeCatalogEntry>> = Object.freeze({
  figure: { kind: "figure", labelKo: "캐릭터 피규어", creditCost: 36, requiresHeadSizeMm: false },
  "vinyl-figure": { kind: "vinyl-figure", labelKo: "바이닐 아트 토이", creditCost: 36, requiresHeadSizeMm: false },
  "brick-figure": { kind: "brick-figure", labelKo: "브릭 조립 피규어", creditCost: 36, requiresHeadSizeMm: false },
  keychain: { kind: "keychain", labelKo: "입체 키링", creditCost: 36, requiresHeadSizeMm: false },
  "fridge-magnet": { kind: "fridge-magnet", labelKo: "냉장고 자석 굿즈", creditCost: 36, requiresHeadSizeMm: false },
  lamp: { kind: "lamp", labelKo: "무드등 램프", creditCost: 36, requiresHeadSizeMm: false },
  keycap: { kind: "keycap", labelKo: "커스텀 키캡", creditCost: 62, requiresHeadSizeMm: true },
});

export interface MerchPrintabilityGeometryInput {
  readonly isWatertight: boolean;
  readonly minWallThicknessMm: number;
  readonly maxOverhangDeg: number;
}

export interface MerchPrototypePackInput {
  readonly assetId: string;
  readonly merchType: MerchPrototypeKind;
  readonly headSizeMm?: number;
  readonly includeMulticolor3mf?: boolean;
  readonly maxColors?: number;
  readonly geometryCheck: MerchPrintabilityGeometryInput;
}

export interface MerchPrototypePackPlan {
  readonly assetId: string;
  readonly merchType: MerchPrototypeKind;
  readonly labelKo: string;
  readonly headSizeMm: number | null;
  readonly basePrototypeCredits: number;
  readonly printabilityCheckCredits: 0;
  readonly multicolor3mfCredits: number;
  readonly totalCredits: number;
  readonly includeMulticolor3mf: boolean;
  readonly maxColors: number | null;
  readonly printabilityGate: {
    readonly status: "cleared" | "blocked";
    readonly watertightPassed: boolean;
    readonly wallThicknessPassed: boolean;
    readonly overhangPassed: boolean;
    readonly minWallThicknessMm: number;
    readonly maxOverhangDeg: number;
    readonly issuesKo: readonly string[];
  };
  readonly exportReady: boolean;
  readonly steps: readonly { readonly stepId: "creative-lab" | "printability" | "multicolor-3mf"; readonly labelKo: string; readonly creditCost: number }[];
  readonly summaryKo: string;
}

export type CharacterKitLicenseTier = "paid-api-commercial" | "non-commercial-restricted";

export interface CharacterVrmAndArPitchKitInput {
  readonly characterId: string;
  readonly characterNameKo: string;
  readonly turnaroundImageCount?: number;
  readonly faceCount: number;
  readonly requestedPoseMode?: "t-pose" | "a-pose" | "arbitrary";
  readonly licenseTier: CharacterKitLicenseTier;
  readonly no3dAiTrainingClause: boolean;
  readonly sourceArtworkSha256: string;
  readonly outputGlbSha256: string;
  readonly includeArQuickLookUsdz?: boolean;
  readonly baseGenerationCredits?: number;
  readonly riggingCredits?: number;
}

export interface CharacterVrmAndArPitchKitPlan {
  readonly characterId: string;
  readonly characterNameKo: string;
  readonly turnaroundImageCount: number;
  readonly poseMode: "t-pose";
  readonly faceCount: number;
  readonly riggingFaceCap: typeof CHARACTER_RIGGING_FACE_CAP;
  readonly riggingEligible: boolean;
  readonly vrmMtoonSpec: {
    readonly humanoidStandard: "VRM-1.0";
    readonly shaderMaterial: "MToon-1.0";
    readonly poseCatalogCount: number;
    readonly poseCategories: readonly WebtoonPoseCategoryId[];
    readonly includedFreeLocomotion: readonly ["walk", "run"];
    readonly locomotionCredits: 0;
  };
  readonly arPitchKit: {
    readonly enabled: boolean;
    readonly format: "usdz";
    readonly iosArQuickLookCompatible: true;
    readonly creditCost: number;
    readonly dealRoomShareable: boolean;
  };
  readonly rightsBomGate: {
    readonly licenseTier: CharacterKitLicenseTier;
    readonly no3dAiTrainingClause: boolean;
    readonly commercialExportAllowed: boolean;
    readonly clearanceStatus: "cleared" | "blocked";
    readonly sourceArtworkSha256: string;
    readonly outputGlbSha256: string;
    readonly attestationDigestSha256: string;
  };
  readonly creditBreakdown: {
    readonly baseGenerationCredits: number;
    readonly riggingCredits: number;
    readonly locomotionCredits: 0;
    readonly usdzExportCredits: number;
    readonly totalCredits: number;
  };
  readonly status: "ready" | "blocked";
  readonly exportReady: boolean;
  readonly blockReasonsKo: readonly string[];
  readonly summaryKo: string;
}

const SHA256_REGEX = /^[a-f0-9]{64}$/u;

function assertNonEmptyId(value: string, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 180) {
    throw new RangeError(`${label}는 1~180자의 비어 있지 않은 문자열이어야 합니다.`);
  }
  return value.trim();
}

function assertSha256(value: string, label: string): string {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SHA256_REGEX.test(normalized)) {
    throw new RangeError(`${label}는 64자리 SHA-256 16진 문자열이어야 합니다(Fail-Closed).`);
  }
  return normalized;
}

function assertPositiveInt(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label}는 1 이상의 유한한 정수여야 합니다(Fail-Closed).`);
  }
  return value;
}

function assertNonNegativeFinite(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label}는 0 이상의 유한한 숫자여야 합니다(Fail-Closed).`);
  }
  return value;
}

function assertSafeHttpsUrl(rawUrl: string, label: string): string {
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { throw new RangeError(`${label}가 유효한 URL 형식이 아닙니다.`); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new RangeError(`${label}는 자격증명이 없는 HTTPS URL이어야 합니다.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" || host === "127.0.0.1" || host.endsWith(".local") || host.endsWith(".internal") ||
    /^(?:10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./u.test(host)
  ) {
    throw new RangeError(`${label}에는 내부망·로컬 호스트를 지정할 수 없습니다.`);
  }
  return parsed.toString();
}

/** 1. 계절·시간대·화풍 원클릭 스킨 변주 계획 산출. */
export function planRetextureSkinPack(input: RetextureSkinPackInput): RetextureSkinPackPlan {
  const baseGlbAssetId = assertNonEmptyId(input.baseGlbAssetId, "baseGlbAssetId");
  const baseGlbSha256 = assertSha256(input.baseGlbSha256, "baseGlbSha256");
  const resolution: RetextureResolution = input.resolution ?? "4K";
  if (resolution !== "2K" && resolution !== "4K" && resolution !== "8K") {
    throw new RangeError(`지원하지 않는 텍스처 해상도입니다: ${String(resolution)}`);
  }

  const textPrompt = typeof input.textStylePrompt === "string" && input.textStylePrompt.trim() ? input.textStylePrompt.trim() : null;
  const imageUrl = typeof input.imageStyleUrl === "string" && input.imageStyleUrl.trim()
    ? assertSafeHttpsUrl(input.imageStyleUrl.trim(), "imageStyleUrl")
    : null;
  const multiviewUrls = Array.isArray(input.multiviewImageUrls) && input.multiviewImageUrls.length > 0
    ? input.multiviewImageUrls.map((u, idx) => assertSafeHttpsUrl(String(u).trim(), `multiviewImageUrls[${idx}]`))
    : null;

  if ([Boolean(textPrompt), Boolean(imageUrl), Boolean(multiviewUrls)].filter(Boolean).length !== 1) {
    throw new RangeError("리텍스처 스타일 입력(textStylePrompt / imageStyleUrl / multiviewImageUrls)은 상호 배타적이며 정확히 1개만 지정해야 합니다(Fail-Closed).");
  }
  if (multiviewUrls && (multiviewUrls.length < 1 || multiviewUrls.length > 4)) {
    throw new RangeError("multiviewImageUrls는 1~4장 범위로 지정해야 합니다.");
  }

  const requestedSkins = input.skinIds ?? RETEXTURE_SKIN_PRESET_IDS;
  if (requestedSkins.length < 1 || requestedSkins.length > RETEXTURE_SKIN_PRESET_IDS.length) {
    throw new RangeError("skinIds는 1~5종 범위여야 합니다.");
  }
  const uniqueSkins: RetextureSkinPresetId[] = [];
  for (const skinId of requestedSkins) {
    if (!(skinId in RETEXTURE_SKIN_PRESETS)) throw new RangeError(`지원하지 않는 스킨 프리셋입니다: ${String(skinId)}`);
    if (!uniqueSkins.includes(skinId)) uniqueSkins.push(skinId);
  }

  const styleInputKind: RetextureStyleInputKind = textPrompt ? "text" : imageUrl ? "image-style" : "multiview";
  const unitCredits = resolution === "8K" ? 15 : 10;
  const variants: RetextureSkinVariantPlan[] = uniqueSkins.map((skinId) => {
    const preset = RETEXTURE_SKIN_PRESETS[skinId];
    const texturePrompt = textPrompt ? `${textPrompt}; ${preset.atmospherePrompt}` : null;
    if (texturePrompt && texturePrompt.length > RETEXTURE_PROMPT_MAX_LENGTH) {
      throw new RangeError(`스킨 설명을 포함한 texture_prompt는 ${RETEXTURE_PROMPT_MAX_LENGTH}자 이하여야 합니다.`);
    }
    const requestParameters: RetextureSkinVariantPlan["requestParameters"] = Object.freeze({
      texture_model: "meshy-7",
      uv_mode: "preserve",
      texture_resolution: RETEXTURE_TEXTURE_RESOLUTIONS[resolution],
      remove_lighting: true,
      ...(texturePrompt ? { texture_prompt: texturePrompt } : {}),
      ...(imageUrl ? { texture_image_url: imageUrl } : {}),
      ...(multiviewUrls ? { multiview_image_urls: Object.freeze([...multiviewUrls]) } : {}),
    });
    return Object.freeze({
      skinId,
      labelKo: preset.labelKo,
      sharedBaseGlbAssetId: baseGlbAssetId,
      sharedBaseGlbSha256: baseGlbSha256,
      endpoint: "/openapi/v2/retexture" as const,
      requestParameters,
      styleInputKind,
      removeLighting: true as const,
      enableOriginalUv: true as const,
      resolution,
      creditCost: unitCredits,
      ...(texturePrompt ? { textStylePrompt: texturePrompt } : {}),
      ...(imageUrl ? { imageStyleUrl: imageUrl } : {}),
      ...(multiviewUrls ? { multiviewImageUrls: Object.freeze([...multiviewUrls]) } : {}),
    });
  });

  const totalCredits = unitCredits * variants.length;
  const plan: RetextureSkinPackPlan = Object.freeze({
    baseGlbAssetId,
    baseGlbSha256,
    sharedGeometryCount: 1,
    styleInputKind,
    resolution,
    unitCredits,
    totalCredits,
    removeLighting: true,
    enableOriginalUv: true,
    variants: Object.freeze(variants),
    planDigestSha256: sha256Hex(JSON.stringify([
      "retexture-skin-pack/1", baseGlbAssetId, baseGlbSha256, styleInputKind, resolution, uniqueSkins, totalCredits,
      variants.map(({ endpoint, requestParameters }) => ({ endpoint, requestParameters })),
    ])),
  });
  assertManifestFreeOfSecrets(plan);
  return plan;
}

/** 2. 로컬 GLB 삼각형 예산을 기준으로 UV 채색 준비 순서를 계획한다. 실제 결과 검증은 별도다. */
export function planUvWhiteModelPaintPrep(input: UvWhiteModelPaintPrepInput): UvWhiteModelPaintPrepPlan {
  const assetId = assertNonEmptyId(input.assetId, "assetId");
  const faceCount = assertPositiveInt(input.faceCount, "faceCount");
  const topology = input.targetTopology ?? "quad";
  const uvIslandMargin = input.uvIslandMargin ?? 0.02;
  if (!Number.isFinite(uvIslandMargin) || uvIslandMargin < 0.015 || uvIslandMargin > 0.1) {
    throw new RangeError("uvIslandMargin은 0.015~0.1 범위의 유한한 숫자여야 합니다.");
  }

  const requiresPreRemesh = faceCount > UV_UNWRAP_FACE_CAP;
  const targetRemeshFaces = input.targetRemeshFaces !== undefined ? assertPositiveInt(input.targetRemeshFaces, "targetRemeshFaces") : 36_000;
  if (targetRemeshFaces > UV_UNWRAP_FACE_CAP) {
    throw new RangeError(`targetRemeshFaces는 로컬 GLB 삼각형 계획 예산(${UV_UNWRAP_FACE_CAP}면) 이하여야 합니다.`);
  }

  const steps: UvWhiteModelPrepStep[] = [];
  if (requiresPreRemesh) {
    // GLB에서 quad 하나는 삼각형 두 개가 된다. 홀수 예산도 넘기지 않도록 내림한다.
    const targetPolycount = topology === "quad" ? Math.floor(targetRemeshFaces / 2) : targetRemeshFaces;
    if (targetPolycount < 100) {
      throw new RangeError("리메쉬의 target_polycount는 최소 100이어야 합니다. GLB 삼각형 예산은 quad 200면, triangle 100면부터 지정하세요.");
    }
    steps.push(Object.freeze({
      stepId: "remesh", endpoint: "/openapi/v2/remesh", labelKo: "4만 면 이하 자동 리메쉬",
      creditCost: UV_PRE_REMESH_CREDITS, targetFaceCount: targetRemeshFaces, topology,
      requestParameters: Object.freeze({ target_polycount: targetPolycount, topology }),
    }));
  }
  steps.push(Object.freeze({
    stepId: "uv-unwrap", endpoint: "/openapi/v2/uv-unwrap", labelKo: "화이트모델 UV 펼치기",
    creditCost: UV_UNWRAP_CREDITS, uvIslandMargin, requestParameters: Object.freeze({}),
  }));

  const totalCredits = steps.reduce((sum, step) => sum + step.creditCost, 0);
  const plan: UvWhiteModelPaintPrepPlan = Object.freeze({
    assetId,
    inputFaceCount: faceCount,
    uvUnwrapFaceCap: UV_UNWRAP_FACE_CAP,
    requiresPreRemesh,
    finalExpectedFaceCount: requiresPreRemesh ? targetRemeshFaces : faceCount,
    uvIslandMargin,
    whiteModelMaterialMode: "albedo-neutral-matte",
    brushPaintReady: true,
    steps: Object.freeze(steps),
    totalCredits,
    summaryKo: requiresPreRemesh
      ? `입력 면수(${faceCount.toLocaleString("en-US")}면)를 최종 GLB 삼각형 ${targetRemeshFaces.toLocaleString("en-US")}면으로 줄이는 리메쉬(5cr)와 UV 펼치기(5cr), 총 10cr 계획입니다. 실제 리메쉬 결과 GLB의 삼각형 면수가 로컬 예산 ${UV_UNWRAP_FACE_CAP.toLocaleString("en-US")}면 이하인지 검증한 뒤 UV를 실행하세요.`
      : `입력 면수(${faceCount.toLocaleString("en-US")}면)를 기준으로 UV 펼치기(5cr)를 계획했습니다. 실제 입력 GLB의 삼각형 면수가 로컬 예산 ${UV_UNWRAP_FACE_CAP.toLocaleString("en-US")}면 이하인지 검증한 뒤 실행하세요.`,
  });
  assertManifestFreeOfSecrets(plan);
  return plan;
}

/** 3. 3D 실물 굿즈 시제품 7종 + 무료 출력성 검사 + 선택 다색 3MF + 수밀/두께/오버행 사전 검수. */
export function plan3dMerchPrototypePack(input: MerchPrototypePackInput): MerchPrototypePackPlan {
  const assetId = assertNonEmptyId(input.assetId, "assetId");
  const catalog = MERCH_PROTOTYPE_CATALOG[input.merchType];
  if (!catalog) throw new RangeError(`지원하지 않는 3D 굿즈 종류입니다: ${String(input.merchType)}`);

  let headSizeMm: number | null = null;
  if (catalog.requiresHeadSizeMm) {
    if (typeof input.headSizeMm !== "number" || !Number.isFinite(input.headSizeMm) || input.headSizeMm < KEYCAP_HEAD_SIZE_MIN_MM || input.headSizeMm > KEYCAP_HEAD_SIZE_MAX_MM) {
      throw new RangeError(`키캡 굿즈는 ${KEYCAP_HEAD_SIZE_MIN_MM}~${KEYCAP_HEAD_SIZE_MAX_MM}mm 범위의 headSizeMm 값이 필수입니다(Fail-Closed).`);
    }
    headSizeMm = input.headSizeMm;
  } else if (input.headSizeMm !== undefined) {
    headSizeMm = assertNonNegativeFinite(input.headSizeMm, "headSizeMm");
  }

  const minWallThicknessMm = assertNonNegativeFinite(input.geometryCheck.minWallThicknessMm, "minWallThicknessMm");
  const maxOverhangDeg = assertNonNegativeFinite(input.geometryCheck.maxOverhangDeg, "maxOverhangDeg");
  if (maxOverhangDeg > 90) throw new RangeError("maxOverhangDeg는 0~90도 범위여야 합니다.");

  const includeMulticolor3mf = Boolean(input.includeMulticolor3mf);
  const maxColors = includeMulticolor3mf ? assertPositiveInt(input.maxColors ?? 4, "maxColors") : null;
  if (maxColors !== null && (maxColors < 2 || maxColors > 16)) throw new RangeError("다색 3MF 색상 수(maxColors)는 2~16 범위여야 합니다.");

  const watertightPassed = input.geometryCheck.isWatertight === true;
  const wallThicknessPassed = minWallThicknessMm >= MIN_MERCH_WALL_THICKNESS_MM;
  const overhangPassed = maxOverhangDeg <= MAX_SELF_SUPPORTING_OVERHANG_DEG;
  const issuesKo: string[] = [];
  if (!watertightPassed) issuesKo.push("비수밀(구멍·개방 경계) 메쉬가 감지되어 출력 전 수밀 보수가 필요합니다.");
  if (!wallThicknessPassed) issuesKo.push(`최소 벽 두께(${minWallThicknessMm}mm)가 안전 기준(${MIN_MERCH_WALL_THICKNESS_MM}mm)보다 얇아 파손 위험이 있습니다.`);
  if (!overhangPassed) issuesKo.push(`최대 오버행 각도(${maxOverhangDeg}°)가 무서포트 기준(${MAX_SELF_SUPPORTING_OVERHANG_DEG}°)을 초과해 서포트 또는 각도 보정이 필요합니다.`);

  const printGatePassed = issuesKo.length === 0;
  const multicolor3mfCredits = includeMulticolor3mf ? MERCH_MULTICOLOR_3MF_CREDITS : 0;
  const totalCredits = catalog.creditCost + MERCH_PRINTABILITY_CHECK_CREDITS + multicolor3mfCredits;
  const steps: { readonly stepId: "creative-lab" | "printability" | "multicolor-3mf"; readonly labelKo: string; readonly creditCost: number }[] = [
    Object.freeze({ stepId: "creative-lab", labelKo: `${catalog.labelKo} 3D 시제품 생성`, creditCost: catalog.creditCost }),
    Object.freeze({ stepId: "printability", labelKo: "무료 출력성·수밀 검사", creditCost: MERCH_PRINTABILITY_CHECK_CREDITS }),
  ];
  if (includeMulticolor3mf) {
    steps.push(Object.freeze({ stepId: "multicolor-3mf", labelKo: "다색 3MF 분할 변환", creditCost: MERCH_MULTICOLOR_3MF_CREDITS }));
  }

  const plan: MerchPrototypePackPlan = Object.freeze({
    assetId,
    merchType: catalog.kind,
    labelKo: catalog.labelKo,
    headSizeMm,
    basePrototypeCredits: catalog.creditCost,
    printabilityCheckCredits: 0,
    multicolor3mfCredits,
    totalCredits,
    includeMulticolor3mf,
    maxColors,
    printabilityGate: Object.freeze({
      status: printGatePassed ? "cleared" : "blocked",
      watertightPassed,
      wallThicknessPassed,
      overhangPassed,
      minWallThicknessMm,
      maxOverhangDeg,
      issuesKo: Object.freeze(issuesKo),
    }),
    exportReady: printGatePassed,
    steps: Object.freeze(steps),
    summaryKo: printGatePassed
      ? `${catalog.labelKo} 시제품(${totalCredits}cr, 무료 출력성 검사 포함)이 수밀·두께·오버행 사전 검수를 모두 통과했습니다.`
      : `${catalog.labelKo} 시제품이 사전 출력 검수 ${issuesKo.length}건 미달로 출고가 차단되었습니다.`,
  });
  assertManifestFreeOfSecrets(plan);
  return plan;
}

/** 4. 캐릭터 3면도 → VRM/MToon 30포즈 & IP 딜룸 AR USDZ 피치 킷 계획 산출. */
export function planCharacterVrmAndArPitchKit(input: CharacterVrmAndArPitchKitInput): CharacterVrmAndArPitchKitPlan {
  const characterId = assertNonEmptyId(input.characterId, "characterId");
  const characterNameKo = assertNonEmptyId(input.characterNameKo, "characterNameKo");
  const turnaroundImageCount = assertPositiveInt(input.turnaroundImageCount ?? 3, "turnaroundImageCount");
  if (turnaroundImageCount > 4) throw new RangeError("캐릭터 다면도 이미지는 1~4장 범위여야 합니다.");
  if (input.requestedPoseMode !== undefined && input.requestedPoseMode !== "t-pose") {
    throw new RangeError("VRM 휴머노이드 자동 리깅은 반드시 poseMode: 't-pose'만 허용합니다(Fail-Closed).");
  }
  const faceCount = assertPositiveInt(input.faceCount, "faceCount");
  const sourceArtworkSha256 = assertSha256(input.sourceArtworkSha256, "sourceArtworkSha256");
  const outputGlbSha256 = assertSha256(input.outputGlbSha256, "outputGlbSha256");
  if (input.licenseTier !== "paid-api-commercial" && input.licenseTier !== "non-commercial-restricted") {
    throw new RangeError(`허용되지 않은 라이선스 등급입니다: ${String(input.licenseTier)}`);
  }

  const baseGenerationCredits = assertNonNegativeFinite(input.baseGenerationCredits ?? 20, "baseGenerationCredits");
  const riggingCredits = assertNonNegativeFinite(input.riggingCredits ?? 5, "riggingCredits");
  const includeArQuickLookUsdz = input.includeArQuickLookUsdz !== false;
  const usdzExportCredits = includeArQuickLookUsdz ? AR_USDZ_EXPORT_CREDITS : 0;

  const riggingEligible = faceCount <= CHARACTER_RIGGING_FACE_CAP;
  const no3dAiTrainingClause = input.no3dAiTrainingClause === true;
  const commercialExportAllowed = input.licenseTier === "paid-api-commercial" && no3dAiTrainingClause;

  const blockReasonsKo: string[] = [];
  if (!riggingEligible) {
    blockReasonsKo.push(`캐릭터 면수(${faceCount.toLocaleString("en-US")}면)가 자동 리깅 상한(${CHARACTER_RIGGING_FACE_CAP.toLocaleString("en-US")}면)을 초과해 선행 리메쉬가 필요합니다.`);
  }
  if (input.licenseTier === "non-commercial-restricted") {
    blockReasonsKo.push("무료 티어(non-commercial-restricted) 캐릭터는 Rights BOM 상업 출고 및 IP 딜룸 AR 배포가 차단됩니다(Fail-Closed).");
  }
  if (!no3dAiTrainingClause) {
    blockReasonsKo.push("3D AI 학습 금지 조항(no3dAiTrainingClause: true)이 확인되지 않아 상업 출고가 차단됩니다.");
  }

  const exportReady = blockReasonsKo.length === 0;
  const poseCategories = [...new Set(WEBTOON_ESSENTIAL_30_POSES.map((p) => p.category))];
  const attestationDigestSha256 = sha256Hex(
    JSON.stringify(["toonstudio.vrm-ar-pitch-kit.rights-bom/1", characterId, input.licenseTier, no3dAiTrainingClause, sourceArtworkSha256, outputGlbSha256, "t-pose", faceCount, exportReady]),
  );

  const plan: CharacterVrmAndArPitchKitPlan = Object.freeze({
    characterId,
    characterNameKo,
    turnaroundImageCount,
    poseMode: "t-pose",
    faceCount,
    riggingFaceCap: CHARACTER_RIGGING_FACE_CAP,
    riggingEligible,
    vrmMtoonSpec: Object.freeze({
      humanoidStandard: "VRM-1.0",
      shaderMaterial: "MToon-1.0",
      poseCatalogCount: WEBTOON_ESSENTIAL_30_POSES.length,
      poseCategories: Object.freeze(poseCategories),
      includedFreeLocomotion: Object.freeze(["walk", "run"] as const),
      locomotionCredits: 0,
    }),
    arPitchKit: Object.freeze({
      enabled: includeArQuickLookUsdz,
      format: "usdz",
      iosArQuickLookCompatible: true,
      creditCost: usdzExportCredits,
      dealRoomShareable: exportReady && includeArQuickLookUsdz,
    }),
    rightsBomGate: Object.freeze({
      licenseTier: input.licenseTier,
      no3dAiTrainingClause,
      commercialExportAllowed,
      clearanceStatus: commercialExportAllowed ? "cleared" : "blocked",
      sourceArtworkSha256,
      outputGlbSha256,
      attestationDigestSha256,
    }),
    creditBreakdown: Object.freeze({
      baseGenerationCredits,
      riggingCredits,
      locomotionCredits: 0,
      usdzExportCredits,
      totalCredits: baseGenerationCredits + riggingCredits + usdzExportCredits,
    }),
    status: exportReady ? "ready" : "blocked",
    exportReady,
    blockReasonsKo: Object.freeze(blockReasonsKo),
    summaryKo: exportReady
      ? `${characterNameKo} VRM/MToon 30포즈(보행·질주 무료 포함) 및 IP 딜룸 AR USDZ 피치 킷 상업 출고가 승인되었습니다.`
      : `${characterNameKo} 피치 킷 출고가 ${blockReasonsKo.length}건의 게이트 위반으로 차단되었습니다.`,
  });
  assertManifestFreeOfSecrets(plan);
  return plan;
}
