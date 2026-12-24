/**
 * 멀티 플랫폼 내보내기 프로파일 정본, Rights BOM 화이트리스트 fail-closed 감사 게이트,
 * CP/PD 교정본 HMAC-SHA256 워터마크 서명·완전 검증.
 */

import {
  canonicalSerializeJson,
  computeHmacSha256Hex,
  computeSha256Hex,
  constantTimeEqualHex,
} from "./crypto-digest-utils";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export const PLATFORM_DELIVERY_TARGET_IDS = [
  "naver-webtoon",
  "kakao-page",
  "global-webtoon-en",
  "global-webtoon-jp",
  "global-webtoon-ar",
  "pd-watermarked-proof",
] as const;

export type PlatformDeliveryTargetId = (typeof PLATFORM_DELIVERY_TARGET_IDS)[number];

export type ExportImageFormat = "jpeg" | "png" | "webp";
export type PackagingMode = "folder-slices" | "zip-archive" | "watermarked-proof-zip";
export type WritingMode = "horizontal-tb" | "vertical-rl";

export const EPISODE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const MIN_PROOF_SIGNING_KEY_BYTES = 16;

export interface PlatformDeliveryProfile {
  readonly id: PlatformDeliveryTargetId;
  readonly labelKo: string;
  readonly widthPx: number;
  readonly highResMasterWidthPx: number;
  readonly maxSliceHeightPx: number;
  readonly maxFileBytes: number;
  readonly maxEpisodeBytes: number;
  readonly colorSpace: "srgb-8bit";
  readonly allowedFormats: readonly ExportImageFormat[];
  readonly defaultFormat: ExportImageFormat;
  readonly packaging: PackagingMode;
  readonly safeMarginPx: Readonly<{ top: number; bottom: number; left: number; right: number }>;
  readonly commercial: boolean;
  readonly regionCode: "KR" | "GLOBAL-EN" | "JP" | "MENA" | "INTERNAL";
  readonly localeCode: "ko-KR" | "en-US" | "ja-JP" | "ar-SA";
  readonly writingMode: WritingMode;
  readonly rtlMirrored: boolean;
  readonly requiresWatermarkProof: boolean;
  readonly outputPathPrefix: string;
}

const MB = 1024 * 1024;
const UTF8_ENCODER = new TextEncoder();

export const PLATFORM_DELIVERY_PROFILES: Readonly<
  Record<PlatformDeliveryTargetId, PlatformDeliveryProfile>
> = Object.freeze({
  "naver-webtoon": Object.freeze({
    id: "naver-webtoon",
    labelKo: "네이버 웹툰 (KR)",
    widthPx: 690,
    highResMasterWidthPx: 1600,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "png"] as const),
    defaultFormat: "jpeg",
    packaging: "folder-slices",
    safeMarginPx: Object.freeze({ top: 24, bottom: 24, left: 20, right: 20 }),
    commercial: true,
    regionCode: "KR",
    localeCode: "ko-KR",
    writingMode: "horizontal-tb",
    rtlMirrored: false,
    requiresWatermarkProof: false,
    outputPathPrefix: "commercial-clean/naver-webtoon",
  }),
  "kakao-page": Object.freeze({
    id: "kakao-page",
    labelKo: "카카오페이지 (KR)",
    widthPx: 720,
    highResMasterWidthPx: 1440,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 24 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "png"] as const),
    defaultFormat: "jpeg",
    packaging: "zip-archive",
    safeMarginPx: Object.freeze({ top: 24, bottom: 24, left: 24, right: 24 }),
    commercial: true,
    regionCode: "KR",
    localeCode: "ko-KR",
    writingMode: "horizontal-tb",
    rtlMirrored: false,
    requiresWatermarkProof: false,
    outputPathPrefix: "commercial-clean/kakao-page",
  }),
  "global-webtoon-en": Object.freeze({
    id: "global-webtoon-en",
    labelKo: "글로벌 웹툰 (EN)",
    widthPx: 800,
    highResMasterWidthPx: 1600,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "webp"] as const),
    defaultFormat: "webp",
    packaging: "zip-archive",
    safeMarginPx: Object.freeze({ top: 28, bottom: 28, left: 24, right: 24 }),
    commercial: true,
    regionCode: "GLOBAL-EN",
    localeCode: "en-US",
    writingMode: "horizontal-tb",
    rtlMirrored: false,
    requiresWatermarkProof: false,
    outputPathPrefix: "commercial-clean/global-webtoon-en",
  }),
  "global-webtoon-jp": Object.freeze({
    id: "global-webtoon-jp",
    labelKo: "글로벌 웹툰 (JP 세로쓰기)",
    widthPx: 800,
    highResMasterWidthPx: 1600,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "webp"] as const),
    defaultFormat: "jpeg",
    packaging: "zip-archive",
    safeMarginPx: Object.freeze({ top: 40, bottom: 40, left: 32, right: 32 }),
    commercial: true,
    regionCode: "JP",
    localeCode: "ja-JP",
    writingMode: "vertical-rl",
    rtlMirrored: false,
    requiresWatermarkProof: false,
    outputPathPrefix: "commercial-clean/global-webtoon-jp",
  }),
  "global-webtoon-ar": Object.freeze({
    id: "global-webtoon-ar",
    labelKo: "글로벌 웹툰 (AR RTL)",
    widthPx: 800,
    highResMasterWidthPx: 1600,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "webp"] as const),
    defaultFormat: "webp",
    packaging: "zip-archive",
    safeMarginPx: Object.freeze({ top: 28, bottom: 28, left: 28, right: 28 }),
    commercial: true,
    regionCode: "MENA",
    localeCode: "ar-SA",
    writingMode: "horizontal-tb",
    rtlMirrored: true,
    requiresWatermarkProof: false,
    outputPathPrefix: "commercial-clean/global-webtoon-ar",
  }),
  "pd-watermarked-proof": Object.freeze({
    id: "pd-watermarked-proof",
    labelKo: "CP/PD 검수 워터마크 교정본",
    widthPx: 800,
    highResMasterWidthPx: 1200,
    maxSliceHeightPx: 1280,
    maxFileBytes: 2 * MB,
    maxEpisodeBytes: 30 * MB,
    colorSpace: "srgb-8bit",
    allowedFormats: Object.freeze(["jpeg", "png"] as const),
    defaultFormat: "jpeg",
    packaging: "watermarked-proof-zip",
    safeMarginPx: Object.freeze({ top: 24, bottom: 24, left: 24, right: 24 }),
    commercial: false,
    regionCode: "INTERNAL",
    localeCode: "ko-KR",
    writingMode: "horizontal-tb",
    rtlMirrored: false,
    requiresWatermarkProof: true,
    outputPathPrefix: "proof-internal/pd-watermarked-proof",
  }),
});

export interface DeadlineRecipePreset {
  readonly id: "kr-dual-deadline" | "global-simulpub-full" | "pd-review-only";
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly targetIds: readonly PlatformDeliveryTargetId[];
  readonly useHighResMaster: boolean;
}

export const DEADLINE_RECIPE_PRESETS: readonly DeadlineRecipePreset[] = Object.freeze([
  Object.freeze({
    id: "kr-dual-deadline",
    labelKo: "국내 동시 마감 (네이버·카카오·PD 교정본)",
    summaryKo: "네이버 690px · 카카오 720px ZIP · CP/PD 워터마크 교정본 일괄 출력",
    targetIds: Object.freeze(["naver-webtoon", "kakao-page", "pd-watermarked-proof"] as const),
    useHighResMaster: false,
  }),
  Object.freeze({
    id: "global-simulpub-full",
    labelKo: "글로벌 동시 연재 풀패키지 (KR·EN·JP·AR·PD)",
    summaryKo: "국내 2종 + 영문·일문 세로쓰기·아랍어 RTL + 검수 교정본까지 한 번에 패키징",
    targetIds: Object.freeze([
      "naver-webtoon",
      "kakao-page",
      "global-webtoon-en",
      "global-webtoon-jp",
      "global-webtoon-ar",
      "pd-watermarked-proof",
    ] as const),
    useHighResMaster: false,
  }),
  Object.freeze({
    id: "pd-review-only",
    labelKo: "CP/PD 검수 교정본 단독",
    summaryKo: "검수자 ID · HMAC 다이제스트 워터마크를 별도 경로로 안전하게 분리 출력",
    targetIds: Object.freeze(["pd-watermarked-proof"] as const),
    useHighResMaster: false,
  }),
]);

export type EpisodeAssetCategory = "brush" | "bg3d" | "font" | "texture";
export type AssetLicenseStatus =
  | "commercial-allowed"
  | "attribution-required"
  | "personal-only"
  | "expired"
  | "unknown";

export interface EpisodeUsedAsset {
  readonly assetId: string;
  readonly name: string;
  readonly category: EpisodeAssetCategory;
  readonly licenseStatus: AssetLicenseStatus;
  readonly allowedRegions: readonly string[];
  readonly expiresAtIso?: string;
  readonly attributionText?: string;
}

export type RightsBlockReasonCode =
  | "license-personal-only"
  | "license-expired"
  | "license-unknown"
  | "region-not-licensed";

export interface RightsBomFinding {
  readonly assetId: string;
  readonly assetName: string;
  readonly category: EpisodeAssetCategory;
  readonly targetId: PlatformDeliveryTargetId;
  readonly reasonCode: RightsBlockReasonCode;
  readonly recommendedActionKo: string;
}

export type RightsBomSummaryStatus =
  | "commercial-cleared"
  | "commercial-blocked"
  | "internal-proof-only"
  | "internal-proof-with-warnings";

export interface RightsBomAuditResult {
  readonly evaluatedAtIso: string;
  readonly hasCommercialTargets: boolean;
  readonly commercialCleared: boolean;
  readonly summaryStatus: RightsBomSummaryStatus;
  readonly emptyAssetInventory: boolean;
  readonly inventoryWarningsKo: readonly string[];
  readonly blockedByTarget: Readonly<Record<PlatformDeliveryTargetId, readonly RightsBomFinding[]>>;
  readonly allFindings: readonly RightsBomFinding[];
  readonly attributionNotices: readonly string[];
  readonly internalProofWarningFlags: readonly string[];
  readonly unresolvedAssetCount: number;
  readonly bomDigestHex: string;
}

export interface RightsBomAuditOptions {
  readonly evaluatedAtIso?: string;
  readonly allowInternalProofWithRightsWarning?: boolean;
}

const COMMERCIAL_ALLOWED_LICENSE_WHITELIST = new Set<string>([
  "commercial-allowed",
  "attribution-required",
]);

/** 경로 탈출·트리 혼합 방지를 위해 episodeId를 엄격 검증한다. */
export function assertValidEpisodeId(episodeId: string): string {
  if (typeof episodeId !== "string" || !EPISODE_ID_PATTERN.test(episodeId)) {
    throw new RangeError("episodeId는 영문·숫자·밑줄·하이픈(1~64자)만 허용합니다.");
  }
  return episodeId;
}

/** ISO-8601 타임스탬프를 엄격 검증하고 밀리초 시각을 반환한다. */
export function parseStrictIsoTimestampMs(iso: string, fieldName: string): number {
  if (typeof iso !== "string" || !iso.trim()) {
    throw new RangeError(`${fieldName}는 유효한 ISO-8601 시각 문자열이어야 합니다.`);
  }
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) {
    throw new RangeError(`${fieldName}의 ISO-8601 시각을 파싱할 수 없습니다: ${iso}`);
  }
  return parsedMs;
}

/** 교정본/체크포인트 서명 키의 최소 엔트로피 길이 및 비예측성을 검증한다. */
export function assertStrongSigningKey(
  signingKey: string,
  episodeId: string,
  fieldName = "proofSigningKey",
): string {
  const trimmed = typeof signingKey === "string" ? signingKey.trim() : "";
  if (UTF8_ENCODER.encode(trimmed).byteLength < MIN_PROOF_SIGNING_KEY_BYTES) {
    throw new RangeError(`${fieldName}는 최소 ${MIN_PROOF_SIGNING_KEY_BYTES}바이트 이상의 비예측 키여야 합니다.`);
  }
  if (
    trimmed === episodeId ||
    trimmed.startsWith("proof-session-key:") ||
    trimmed.startsWith("session-proof-key:")
  ) {
    throw new RangeError(`${fieldName}에 episodeId 기반 예측 가능 키를 사용할 수 없습니다.`);
  }
  return trimmed;
}

function isRegionAuthorized(allowedRegions: readonly string[], targetRegion: string): boolean {
  if (!Array.isArray(allowedRegions) || allowedRegions.length === 0) return false;
  const normalized = allowedRegions.map((item) => String(item).trim().toUpperCase());
  return normalized.includes("GLOBAL") || normalized.includes(targetRegion.toUpperCase());
}

/** 화이트리스트(commercial-allowed | attribution-required) 외 모든 상태는 fail-closed 차단한다. */
function resolveLicenseViolation(
  asset: EpisodeUsedAsset,
  evaluatedAtMs: number,
): RightsBlockReasonCode | null {
  const rawStatus = asset.licenseStatus as unknown;
  if (rawStatus === "personal-only") return "license-personal-only";
  if (rawStatus === "expired") return "license-expired";
  if (typeof rawStatus !== "string" || !COMMERCIAL_ALLOWED_LICENSE_WHITELIST.has(rawStatus)) {
    return "license-unknown";
  }
  if (asset.expiresAtIso !== undefined) {
    const expiryMs = Date.parse(asset.expiresAtIso);
    if (!Number.isFinite(expiryMs) || expiryMs <= evaluatedAtMs) {
      return "license-expired";
    }
  }
  return null;
}

function buildRecommendedActionKo(
  asset: EpisodeUsedAsset,
  reasonCode: RightsBlockReasonCode,
  regionCode: string,
): string {
  switch (reasonCode) {
    case "license-personal-only":
      return resolveJosa(`"${asset.name}"(${asset.assetId})은(는) 비상업 전용입니다. 상업 연재 허용 에셋으로 교체하거나 라이선스를 업그레이드하세요.`);
    case "license-expired":
      return `"${asset.name}"(${asset.assetId}) 라이선스가 만료되었습니다. 갱신 증빙을 등록하거나 대체 에셋으로 교체하세요.`;
    case "license-unknown":
      return `"${asset.name}"(${asset.assetId})의 라이선스 출처가 미확인 상태입니다. 권리 증빙을 입력하거나 안전 카탈로그 에셋으로 교체하세요.`;
    case "region-not-licensed":
      return `"${asset.name}"(${asset.assetId})에 ${regionCode} 지역 배포 권리가 없습니다. 글로벌 배포 허용 에셋으로 교체하세요.`;
  }
}

export function normalizeAssetForCanonicalDigest(asset: EpisodeUsedAsset) {
  return {
    assetId: asset.assetId,
    name: asset.name,
    category: asset.category,
    licenseStatus: asset.licenseStatus ?? null,
    allowedRegions: [...(asset.allowedRegions ?? [])],
    expiresAtIso: asset.expiresAtIso ?? null,
    attributionText: asset.attributionText ?? null,
  };
}

/** 상업 납품 전 Rights BOM 화이트리스트 fail-closed 사전 차단 게이트를 수행한다. */
export function auditEpisodeRightsBom(
  usedAssets: readonly EpisodeUsedAsset[],
  targetIds: readonly PlatformDeliveryTargetId[],
  options: RightsBomAuditOptions = {},
): RightsBomAuditResult {
  const evaluatedAtIso = options.evaluatedAtIso ?? new Date().toISOString();
  const evaluatedAtMs = parseStrictIsoTimestampMs(evaluatedAtIso, "evaluatedAtIso");
  const allowInternalWithWarning = options.allowInternalProofWithRightsWarning ?? true;

  const blockedMap: Record<PlatformDeliveryTargetId, RightsBomFinding[]> = {
    "naver-webtoon": [],
    "kakao-page": [],
    "global-webtoon-en": [],
    "global-webtoon-jp": [],
    "global-webtoon-ar": [],
    "pd-watermarked-proof": [],
  };

  const allFindings: RightsBomFinding[] = [];
  const attributionNotices: string[] = [];
  const unresolvedAssetIds = new Set<string>();

  for (const asset of usedAssets) {
    if (asset.licenseStatus === "attribution-required") {
      attributionNotices.push(
        asset.attributionText?.trim() || `${asset.name} (${asset.assetId}) 출처 표기 필요`,
      );
    }
    const licenseViolation = resolveLicenseViolation(asset, evaluatedAtMs);
    for (const targetId of targetIds) {
      const profile = PLATFORM_DELIVERY_PROFILES[targetId];
      let reason: RightsBlockReasonCode | null = licenseViolation;
      if (!reason && profile.commercial && !isRegionAuthorized(asset.allowedRegions, profile.regionCode)) {
        reason = "region-not-licensed";
      }
      if (!reason) continue;

      unresolvedAssetIds.add(asset.assetId);
      const finding: RightsBomFinding = Object.freeze({
        assetId: asset.assetId,
        assetName: asset.name,
        category: asset.category,
        targetId,
        reasonCode: reason,
        recommendedActionKo: buildRecommendedActionKo(asset, reason, profile.regionCode),
      });
      if (profile.commercial || !allowInternalWithWarning) {
        blockedMap[targetId].push(finding);
        allFindings.push(finding);
      }
    }
  }

  const commercialTargets = targetIds.filter((id) => PLATFORM_DELIVERY_PROFILES[id].commercial);
  const hasCommercialTargets = commercialTargets.length > 0;
  const commercialCleared =
    hasCommercialTargets && commercialTargets.every((id) => blockedMap[id].length === 0);

  const unresolvedAssetCount = unresolvedAssetIds.size;
  const internalProofWarningFlags =
    unresolvedAssetCount > 0
      ? Object.freeze([
          `RIGHTS-WARNING:${unresolvedAssetCount}-UNRESOLVED`,
          ...Array.from(unresolvedAssetIds)
            .sort()
            .map((id) => `UNRESOLVED-ASSET:${id}`),
        ])
      : Object.freeze([]);

  const summaryStatus: RightsBomSummaryStatus = hasCommercialTargets
    ? commercialCleared
      ? "commercial-cleared"
      : "commercial-blocked"
    : unresolvedAssetCount > 0
      ? "internal-proof-with-warnings"
      : "internal-proof-only";

  const emptyAssetInventory = usedAssets.length === 0;
  const inventoryWarningsKo = emptyAssetInventory
    ? Object.freeze([
        "등록된 사용 에셋(Rights BOM)이 0건입니다. 실제 사용한 브러시·3D 배경·폰트·텍스처 누락 여부를 확인하세요.",
      ])
    : Object.freeze([]);

  const frozenBlocked = Object.freeze({
    "naver-webtoon": Object.freeze(blockedMap["naver-webtoon"]),
    "kakao-page": Object.freeze(blockedMap["kakao-page"]),
    "global-webtoon-en": Object.freeze(blockedMap["global-webtoon-en"]),
    "global-webtoon-jp": Object.freeze(blockedMap["global-webtoon-jp"]),
    "global-webtoon-ar": Object.freeze(blockedMap["global-webtoon-ar"]),
    "pd-watermarked-proof": Object.freeze(blockedMap["pd-watermarked-proof"]),
  });

  const bomDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      evaluatedAtIso,
      usedAssets: usedAssets.map(normalizeAssetForCanonicalDigest),
      targetIds: [...targetIds],
      hasCommercialTargets,
      commercialCleared,
      findingCount: allFindings.length,
      unresolvedAssetCount,
    }),
  );

  return Object.freeze({
    evaluatedAtIso,
    hasCommercialTargets,
    commercialCleared,
    summaryStatus,
    emptyAssetInventory,
    inventoryWarningsKo,
    blockedByTarget: frozenBlocked,
    allFindings: Object.freeze(allFindings),
    attributionNotices: Object.freeze(attributionNotices),
    internalProofWarningFlags,
    unresolvedAssetCount,
    bomDigestHex,
  });
}

export interface WatermarkedProofSignInput {
  readonly episodeId: string;
  readonly reviewerId: string;
  readonly issuedAtIso: string;
  readonly contentDigestHex: string;
  readonly warningFlags: readonly string[];
  readonly signingKey: string;
}

export interface WatermarkedProofSeal {
  readonly episodeId: string;
  readonly reviewerId: string;
  readonly issuedAtIso: string;
  readonly contentDigestHex: string;
  readonly warningFlags: readonly string[];
  readonly hmacSha256Hex: string;
  readonly visibleWatermarkText: string;
  readonly invisibleWatermarkPayload: string;
  readonly commercialDeliveryProhibited: true;
}

/** CP/PD 검수 교정본의 가시·비가시 워터마크와 SHA-256 HMAC 다이제스트 바인딩을 생성한다. */
export function signWatermarkedProofDigest(
  input: WatermarkedProofSignInput,
): WatermarkedProofSeal {
  const safeEpisodeId = assertValidEpisodeId(input.episodeId);
  const safeReviewerId = input.reviewerId.trim();
  if (!safeReviewerId || safeReviewerId === "cp-reviewer-default") {
    throw new RangeError("교정본 서명에는 명시적인 검수자 ID(reviewerId)가 필요합니다.");
  }
  parseStrictIsoTimestampMs(input.issuedAtIso, "issuedAtIso");
  const safeKey = assertStrongSigningKey(input.signingKey, safeEpisodeId, "proofSigningKey");
  const sortedFlags = [...input.warningFlags].sort();

  const canonicalPayload = canonicalSerializeJson({
    episodeId: safeEpisodeId,
    reviewerId: safeReviewerId,
    issuedAtIso: input.issuedAtIso,
    contentDigestHex: input.contentDigestHex,
    warningFlags: sortedFlags,
  });
  const hmacSha256Hex = computeHmacSha256Hex(safeKey, canonicalPayload);
  const shortTag = hmacSha256Hex.slice(0, 12).toUpperCase();
  const unresolvedAssets = sortedFlags.filter((flag) => flag.startsWith("UNRESOLVED-ASSET:")).length;
  const warningCount = unresolvedAssets > 0 ? unresolvedAssets : sortedFlags.length;
  const warningSuffix = warningCount > 0 ? ` · [권리주의:${warningCount}건]` : "";

  const visibleWatermarkText =
    `INTERNAL PROOF · 검수자:${safeReviewerId} · ${safeEpisodeId} · ${input.issuedAtIso} · HMAC:${shortTag}${warningSuffix}`;
  const invisibleWatermarkPayload = canonicalSerializeJson({
    schema: "toonstudio.proof.watermark.v1",
    episodeId: safeEpisodeId,
    reviewerId: safeReviewerId,
    issuedAtIso: input.issuedAtIso,
    contentDigestHex: input.contentDigestHex,
    warningFlags: sortedFlags,
    hmacSha256Hex,
  });

  return Object.freeze({
    episodeId: safeEpisodeId,
    reviewerId: safeReviewerId,
    issuedAtIso: input.issuedAtIso,
    contentDigestHex: input.contentDigestHex,
    warningFlags: Object.freeze(sortedFlags),
    hmacSha256Hex,
    visibleWatermarkText,
    invisibleWatermarkPayload,
    commercialDeliveryProhibited: true,
  });
}

/** 교정본 워터마크 봉인의 HMAC·가시 문구·비가시 페이로드·상업 금지 플래그를 모두 검증한다. */
export function verifyWatermarkedProofDigest(
  seal: WatermarkedProofSeal,
  signingKey: string,
): boolean {
  if (seal.commercialDeliveryProhibited !== true) return false;
  try {
    const expected = signWatermarkedProofDigest({
      episodeId: seal.episodeId,
      reviewerId: seal.reviewerId,
      issuedAtIso: seal.issuedAtIso,
      contentDigestHex: seal.contentDigestHex,
      warningFlags: seal.warningFlags,
      signingKey,
    });
    return (
      constantTimeEqualHex(expected.hmacSha256Hex, seal.hmacSha256Hex) &&
      expected.visibleWatermarkText === seal.visibleWatermarkText &&
      expected.invisibleWatermarkPayload === seal.invisibleWatermarkPayload
    );
  } catch {
    return false;
  }
}
