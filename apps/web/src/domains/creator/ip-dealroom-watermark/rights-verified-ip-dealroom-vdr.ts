/**
 * 권리 검증 완료 B2B IP 딜룸(VDR) 엔진.
 *
 * - 제작 Rights BOM 검증 + 6개 국가 × 6개 매체 반열린 구간([start, end)) Avails 매트릭스.
 * - 제안 객체 선행 정규화(trim), 중복 commitmentId 차단, exclusivity 런타임 검증으로 이중 독점 잠금을 강제한다.
 * - 도메인 분리 키("nda-v1") HMAC-SHA-256 + 상수 시간 비교로 NDA 만료 토큰을 발급·검증하고
 *   해시 체인 워터마크 감사 로그의 무결성·시퀀스·타임스탬프 단조 증가를 검증한다.
 */

import {
  bytesToHex, compareCodeUnits, constantTimeEqual, decodeBase64UrlUtf8, deriveDomainSigningKey,
  encodeBase64UrlUtf8, hasUnsafeIdentifierChars, hmacSha256Bytes, hmacSha256Hex,
  serializeCanonicalFields, sha256Bytes, sha256Hex,
} from "./hmac-sha256-primitives";

export { bytesToHex, constantTimeEqual, deriveDomainSigningKey, hmacSha256Bytes, hmacSha256Hex, sha256Bytes, sha256Hex };

export const DEAL_TERRITORIES = ["KR", "JP", "US", "EU", "SEA", "GLOBAL"] as const;
export type DealTerritory = (typeof DEAL_TERRITORIES)[number];

export const DEAL_MEDIA = ["webtoon", "drama", "animation", "game", "print-book", "merchandise"] as const;
export type DealMedium = (typeof DEAL_MEDIA)[number];

export const DEAL_TERRITORY_LABELS_KO: Readonly<Record<DealTerritory, string>> = {
  KR: "한국 (KR)", JP: "일본 (JP)", US: "북미 (US)", EU: "유럽 (EU)", SEA: "동남아 (SEA)", GLOBAL: "전 세계 (GLOBAL)",
};

export const DEAL_MEDIUM_LABELS_KO: Readonly<Record<DealMedium, string>> = {
  webtoon: "웹툰 연재", drama: "드라마·실사", animation: "애니메이션",
  game: "게임화", "print-book": "단행본 출판", merchandise: "굿즈·MD",
};

export type RightsBomAssetCategory = "character-sheet" | "background-3d" | "brush-texture" | "font-lettering" | "audio-bgm";
export type RightsBomLicenseStatus = "cleared-commercial" | "conditional-credit" | "restricted" | "unverified";
export type OptionExclusivity = "exclusive" | "non-exclusive";
export type OptionCommitmentStatus = "option-locked" | "licensed" | "released" | "expired";
export type OptionLockFailureCode =
  | "BOM_NOT_VERIFIED" | "INVALID_PROPOSAL_INPUT" | "DUPLICATE_COMMITMENT_ID" | "DOUBLE_OPTION_CONFLICT";
export type AvailsCellStatus = "available" | "exclusive-locked" | "non-exclusive-active" | "bom-blocked";
export type VdrAuditAction = "view-avails" | "view-manuscript-sample" | "export-option-draft" | "denied-access";
export type NdaTokenVerifyFailureCode =
  | "EMPTY_SIGNING_KEY" | "INVALID_TIME" | "MALFORMED_TOKEN"
  | "SIGNATURE_MISMATCH" | "TOKEN_EXPIRED" | "TOKEN_NOT_YET_VALID";

export interface RightsBomAssetItem {
  readonly assetId: string; readonly title: string; readonly category: RightsBomAssetCategory;
  readonly licenseStatus: RightsBomLicenseStatus; readonly humanAuthoredRatio: number;
  readonly aiTrainingOptOut: boolean; readonly provenanceNote: string;
}

export interface RightsBomVerificationResult {
  readonly isDealRoomReady: boolean; readonly totalAssets: number; readonly clearedAssets: number;
  readonly averageHumanAuthoredRatio: number; readonly allAiTrainingOptOut: boolean;
  readonly blockingReasonsKo: readonly string[]; readonly bomDigestHex: string;
}

export interface DealOptionCommitment {
  readonly commitmentId: string; readonly workId: string; readonly partnerName: string;
  readonly territory: DealTerritory; readonly medium: DealMedium; readonly exclusivity: OptionExclusivity;
  readonly status: OptionCommitmentStatus; readonly startEpochMs: number;
  readonly endEpochMs: number; readonly optionFeeKrw: number;
}

export interface DealOptionProposal {
  readonly commitmentId: string; readonly workId: string; readonly partnerName: string;
  readonly territory: DealTerritory; readonly medium: DealMedium; readonly exclusivity: OptionExclusivity;
  readonly startEpochMs: number; readonly endEpochMs: number; readonly optionFeeKrw: number;
}

export interface OptionConflictDetail {
  readonly existingCommitmentId: string; readonly existingPartnerName: string;
  readonly existingTerritory: DealTerritory; readonly existingMedium: DealMedium;
  readonly existingExclusivity: OptionExclusivity; readonly overlapStartEpochMs: number;
  readonly overlapEndEpochMs: number; readonly reasonKo: string;
}

export type LockDealOptionResult =
  | { readonly ok: true; readonly commitment: DealOptionCommitment; readonly updatedCommitments: readonly DealOptionCommitment[]; readonly conflicts: readonly [] }
  | { readonly ok: false; readonly reasonCode: OptionLockFailureCode; readonly messageKo: string; readonly updatedCommitments: readonly DealOptionCommitment[]; readonly conflicts: readonly OptionConflictDetail[] };

export interface AvailsMatrixCell {
  readonly territory: DealTerritory; readonly medium: DealMedium; readonly status: AvailsCellStatus;
  readonly activeCommitments: readonly DealOptionCommitment[]; readonly nextAvailableAfterEpochMs: number | null;
}

export interface AvailsMatrixResult {
  readonly workId: string; readonly bomReady: boolean; readonly cells: readonly AvailsMatrixCell[];
  readonly availableCount: number; readonly exclusiveLockedCount: number;
  readonly nonExclusiveActiveCount: number; readonly bomBlockedCount: number;
}

export interface NdaAccessTokenPayload {
  readonly tokenId: string; readonly workId: string; readonly viewerEmail: string; readonly viewerOrg: string;
  readonly ndaAgreementId: string; readonly issuedAtMs: number; readonly expiresAtMs: number;
  readonly allowedTerritories: readonly DealTerritory[]; readonly allowedMedia: readonly DealMedium[];
  readonly watermarkCode: string;
}

export interface IssueNdaTokenInput {
  readonly tokenId: string; readonly workId: string; readonly viewerEmail: string; readonly viewerOrg: string;
  readonly ndaAgreementId: string; readonly issuedAtMs: number; readonly ttlMs: number;
  readonly allowedTerritories: readonly DealTerritory[]; readonly allowedMedia: readonly DealMedium[];
}

export type VerifyNdaTokenResult =
  | { readonly valid: true; readonly payload: NdaAccessTokenPayload; readonly watermarkBannerKo: string }
  | { readonly valid: false; readonly reasonCode: NdaTokenVerifyFailureCode; readonly messageKo: string };

export interface VdrWatermarkAuditEntry {
  readonly entryId: string; readonly sequence: number; readonly timestampMs: number; readonly workId: string;
  readonly viewerEmail: string; readonly viewerOrg: string; readonly ndaAgreementId: string;
  readonly watermarkCode: string; readonly action: VdrAuditAction; readonly resourceLabel: string;
  readonly previousEntryHash: string; readonly entryHash: string;
}

export interface OptionAgreementDraftInput {
  readonly workId: string; readonly workTitleKo: string; readonly rightsHolderName: string;
  readonly proposal: DealOptionProposal; readonly bomVerification: RightsBomVerificationResult;
  readonly existingCommitments: readonly DealOptionCommitment[];
}

export interface OptionAgreementDraftOutput {
  readonly ok: boolean; readonly externalEsignRequired: true; readonly legalCounselRequired: true;
  readonly legalBoundaryNoticeKo: string; readonly conflicts: readonly OptionConflictDetail[];
  readonly draftJson: {
    readonly documentType: "standard-ip-option-draft"; readonly workId: string; readonly workTitleKo: string;
    readonly rightsHolderName: string; readonly counterpartyName: string; readonly territory: DealTerritory;
    readonly medium: DealMedium; readonly exclusivity: OptionExclusivity; readonly startIsoDate: string;
    readonly endIsoDate: string; readonly optionFeeKrw: number; readonly bomDigestHex: string;
    readonly bomVerified: boolean; readonly conflictFree: boolean;
    readonly externalEsignRequired: true; readonly legalCounselRequired: true;
  };
  readonly markdownKo: string;
}

const MAX_NDA_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 60_000;
const GENESIS_AUDIT_HASH = "0".repeat(64);

function formatUtcDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

function isTerritoryOverlap(a: DealTerritory, b: DealTerritory): boolean {
  return a === b || a === "GLOBAL" || b === "GLOBAL";
}

function isCommitmentActive(commitment: DealOptionCommitment): boolean {
  return commitment.status === "option-locked" || commitment.status === "licensed";
}

function normalizeProposal(proposal: DealOptionProposal): DealOptionProposal {
  return {
    ...proposal,
    commitmentId: typeof proposal.commitmentId === "string" ? proposal.commitmentId.trim() : "",
    workId: typeof proposal.workId === "string" ? proposal.workId.trim() : "",
    partnerName: typeof proposal.partnerName === "string" ? proposal.partnerName.trim() : "",
  };
}

function computeNdaWatermarkCode(workId: string, viewerEmail: string, ndaAgreementId: string, issuedAtMs: number): string {
  return `WM-${sha256Hex(serializeCanonicalFields(["nda-wm-v1", workId, viewerEmail, ndaAgreementId, issuedAtMs])).slice(0, 12).toUpperCase()}`;
}

function computeAuditEntryHash(entry: Omit<VdrWatermarkAuditEntry, "entryId" | "viewerOrg" | "entryHash">): string {
  return sha256Hex(serializeCanonicalFields([
    "vdr-audit-v1", entry.sequence, entry.timestampMs, entry.workId,
    entry.viewerEmail, entry.ndaAgreementId, entry.watermarkCode,
    entry.action, entry.resourceLabel, entry.previousEntryHash,
  ]));
}

/** 제작 Rights BOM 검증(1건이라도 미검증·제한·비학습 미보증·위험 ID면 Fail-Closed 차단). */
export function verifyRightsBomReadiness(assets: readonly RightsBomAssetItem[]): RightsBomVerificationResult {
  const blockingReasonsKo: string[] = [];
  if (assets.length === 0) {
    blockingReasonsKo.push("Rights BOM에 등록된 제작 에셋이 없어 딜룸을 열 수 없습니다.");
  }

  let clearedAssets = 0;
  let ratioSum = 0;
  let allAiTrainingOptOut = assets.length > 0;
  const normalizedRows: { readonly id: string; readonly tuple: readonly unknown[] }[] = [];

  for (const item of assets) {
    const assetId = typeof item.assetId === "string" ? item.assetId.trim() : "";
    if (!assetId || hasUnsafeIdentifierChars(assetId)) {
      blockingReasonsKo.push(`[${item.title}] 에셋 ID가 비어 있거나 허용되지 않은 구분자(|)·제어문자를 포함합니다.`);
    }
    if (!Number.isFinite(item.humanAuthoredRatio) || item.humanAuthoredRatio < 0 || item.humanAuthoredRatio > 1) {
      blockingReasonsKo.push(`[${item.title}] 인간 제작 비중 값이 유효하지 않습니다.`);
    } else {
      ratioSum += item.humanAuthoredRatio;
    }
    if (item.licenseStatus === "cleared-commercial" || item.licenseStatus === "conditional-credit") {
      clearedAssets += 1;
    } else {
      blockingReasonsKo.push(`[${item.title}] 라이선스 상태(${item.licenseStatus})가 상업 거래 기준을 충족하지 않습니다.`);
    }
    if (item.aiTrainingOptOut !== true) {
      allAiTrainingOptOut = false;
      blockingReasonsKo.push(`[${item.title}] AI 비학습 보증 플래그가 비활성 상태입니다.`);
    }
    normalizedRows.push({
      id: assetId,
      tuple: [assetId, item.licenseStatus, item.humanAuthoredRatio, item.aiTrainingOptOut === true],
    });
  }

  normalizedRows.sort((a, b) => compareCodeUnits(a.id, b.id));
  const averageHumanAuthoredRatio = assets.length > 0 ? Math.round((ratioSum / assets.length) * 1000) / 1000 : 0;

  return {
    isDealRoomReady: blockingReasonsKo.length === 0,
    totalAssets: assets.length,
    clearedAssets,
    averageHumanAuthoredRatio,
    allAiTrainingOptOut,
    blockingReasonsKo,
    bomDigestHex: sha256Hex(serializeCanonicalFields(["bom-v1", normalizedRows.map((row) => row.tuple)])),
  };
}

/** 제안 계약(정규화 후)과 기존 계약 간의 반열린 구간([start, end)) 이중 독점 충돌을 전수 검사한다. */
export function detectDoubleOptionConflicts(
  existingCommitments: readonly DealOptionCommitment[],
  rawProposal: DealOptionProposal,
): readonly OptionConflictDetail[] {
  const proposal = normalizeProposal(rawProposal);
  const conflicts: OptionConflictDetail[] = [];

  for (const existing of existingCommitments) {
    if (!isCommitmentActive(existing)) continue;
    if (existing.workId.trim() !== proposal.workId || existing.medium !== proposal.medium) continue;
    if (!isTerritoryOverlap(existing.territory, proposal.territory)) continue;

    const overlapStartEpochMs = Math.max(existing.startEpochMs, proposal.startEpochMs);
    const overlapEndEpochMs = Math.min(existing.endEpochMs, proposal.endEpochMs);
    // 반열린 구간 [start, end): 이전 종료 시각과 정확히 맞닿은 갱신 계약은 충돌로 보지 않는다.
    if (overlapStartEpochMs >= overlapEndEpochMs) continue;

    if (existing.exclusivity === "exclusive" || proposal.exclusivity === "exclusive") {
      conflicts.push({
        existingCommitmentId: existing.commitmentId.trim(),
        existingPartnerName: existing.partnerName,
        existingTerritory: existing.territory,
        existingMedium: existing.medium,
        existingExclusivity: existing.exclusivity,
        overlapStartEpochMs,
        overlapEndEpochMs,
        reasonKo: `${existing.partnerName}의 ${DEAL_TERRITORY_LABELS_KO[existing.territory]} · ${DEAL_MEDIUM_LABELS_KO[existing.medium]} 계약(${formatUtcDate(overlapStartEpochMs)}~${formatUtcDate(overlapEndEpochMs)})과 독점 권리가 겹쳐 자동 잠금 차단되었습니다.`,
      });
    }
  }
  return conflicts;
}

/** Rights BOM + 정규화·중복 ID·이중 독점 잠금 게이트를 통과한 옵션 계약만 등록한다. */
export function lockDealOptionCommitment(params: {
  readonly bomVerification: RightsBomVerificationResult;
  readonly existingCommitments: readonly DealOptionCommitment[];
  readonly proposal: DealOptionProposal;
}): LockDealOptionResult {
  const { bomVerification, existingCommitments } = params;
  const proposal = normalizeProposal(params.proposal);

  if (!bomVerification.isDealRoomReady) return { ok: false, reasonCode: "BOM_NOT_VERIFIED", messageKo: "Rights BOM 권리 검증이 완료되지 않아 옵션 계약을 잠글 수 없습니다.", updatedCommitments: existingCommitments, conflicts: [] };

  const validExclusivity = proposal.exclusivity === "exclusive" || proposal.exclusivity === "non-exclusive";
  const valid =
    proposal.commitmentId.length > 0 && !hasUnsafeIdentifierChars(proposal.commitmentId) &&
    proposal.workId.length > 0 && !hasUnsafeIdentifierChars(proposal.workId) && proposal.partnerName.length > 0 &&
    DEAL_TERRITORIES.includes(proposal.territory) && DEAL_MEDIA.includes(proposal.medium) && validExclusivity &&
    Number.isSafeInteger(proposal.startEpochMs) && Number.isSafeInteger(proposal.endEpochMs) &&
    proposal.startEpochMs < proposal.endEpochMs && Number.isSafeInteger(proposal.optionFeeKrw) && proposal.optionFeeKrw >= 0;

  if (!valid) return { ok: false, reasonCode: "INVALID_PROPOSAL_INPUT", messageKo: "계약 ID·기간(안전 정수)·독점 여부·대상 국가/매체 또는 정수 옵션 금액(KRW)을 다시 확인해 주세요.", updatedCommitments: existingCommitments, conflicts: [] };
  if (existingCommitments.some((item) => item.commitmentId.trim() === proposal.commitmentId)) return { ok: false, reasonCode: "DUPLICATE_COMMITMENT_ID", messageKo: `이미 등록된 계약 ID(${proposal.commitmentId})는 중복 등록할 수 없습니다.`, updatedCommitments: existingCommitments, conflicts: [] };

  const conflicts = detectDoubleOptionConflicts(existingCommitments, proposal);
  if (conflicts.length > 0) return { ok: false, reasonCode: "DOUBLE_OPTION_CONFLICT", messageKo: conflicts[0].reasonKo, updatedCommitments: existingCommitments, conflicts };

  const commitment: DealOptionCommitment = {
    commitmentId: proposal.commitmentId, workId: proposal.workId, partnerName: proposal.partnerName,
    territory: proposal.territory, medium: proposal.medium, exclusivity: proposal.exclusivity,
    status: "option-locked", startEpochMs: proposal.startEpochMs, endEpochMs: proposal.endEpochMs, optionFeeKrw: proposal.optionFeeKrw,
  };
  return { ok: true, commitment, updatedCommitments: [...existingCommitments, commitment], conflicts: [] };
}

/** 6개 국가 × 6개 매체(총 36셀) 반열린 구간 기준([start <= ref < end]) Avails 매트릭스를 계산한다. */
export function buildAvailsMatrix(params: {
  readonly workId: string;
  readonly bomVerification: RightsBomVerificationResult;
  readonly commitments: readonly DealOptionCommitment[];
  readonly referenceEpochMs: number;
}): AvailsMatrixResult {
  const workId = params.workId.trim();
  const { bomVerification, commitments, referenceEpochMs } = params;
  const cells: AvailsMatrixCell[] = [];
  let availableCount = 0;
  let exclusiveLockedCount = 0;
  let nonExclusiveActiveCount = 0;
  let bomBlockedCount = 0;

  for (const territory of DEAL_TERRITORIES) {
    for (const medium of DEAL_MEDIA) {
      const activeCommitments = commitments.filter(
        (item) =>
          item.workId.trim() === workId &&
          isCommitmentActive(item) &&
          item.medium === medium &&
          isTerritoryOverlap(item.territory, territory) &&
          item.startEpochMs <= referenceEpochMs &&
          referenceEpochMs < item.endEpochMs,
      );

      if (!bomVerification.isDealRoomReady) {
        bomBlockedCount += 1;
        cells.push({ territory, medium, status: "bom-blocked", activeCommitments, nextAvailableAfterEpochMs: null });
      } else if (activeCommitments.some((item) => item.exclusivity === "exclusive")) {
        exclusiveLockedCount += 1;
        cells.push({
          territory, medium, status: "exclusive-locked", activeCommitments,
          nextAvailableAfterEpochMs: Math.max(...activeCommitments.map((item) => item.endEpochMs)),
        });
      } else if (activeCommitments.length > 0) {
        nonExclusiveActiveCount += 1;
        cells.push({
          territory, medium, status: "non-exclusive-active", activeCommitments,
          nextAvailableAfterEpochMs: Math.max(...activeCommitments.map((item) => item.endEpochMs)),
        });
      } else {
        availableCount += 1;
        cells.push({ territory, medium, status: "available", activeCommitments: [], nextAvailableAfterEpochMs: null });
      }
    }
  }

  return {
    workId, bomReady: bomVerification.isDealRoomReady, cells,
    availableCount, exclusiveLockedCount, nonExclusiveActiveCount, bomBlockedCount,
  };
}

/** NDA 서명자별 만료 열람 토큰을 도메인 분리 키("nda-v1") HMAC-SHA-256으로 발급한다. */
export function issueNdaAccessToken(
  input: IssueNdaTokenInput,
  signingKey: string,
): { readonly token: string; readonly payload: NdaAccessTokenPayload } {
  const ndaKey = deriveDomainSigningKey(signingKey, "nda-v1");
  const tokenId = typeof input.tokenId === "string" ? input.tokenId.trim() : "";
  const workId = typeof input.workId === "string" ? input.workId.trim() : "";
  const viewerEmail = typeof input.viewerEmail === "string" ? input.viewerEmail.trim().toLowerCase() : "";
  const viewerOrg = typeof input.viewerOrg === "string" ? input.viewerOrg.trim() : "";
  const ndaAgreementId = typeof input.ndaAgreementId === "string" ? input.ndaAgreementId.trim() : "";

  if (
    !tokenId || !workId || !viewerEmail || !viewerOrg || !ndaAgreementId ||
    hasUnsafeIdentifierChars(tokenId) || hasUnsafeIdentifierChars(workId) || hasUnsafeIdentifierChars(ndaAgreementId)
  ) {
    throw new Error("토큰 ID, 작품 ID, 열람자 기관·이메일, NDA 계약 번호를 올바르게 입력해 주세요.");
  }
  if (
    !Array.isArray(input.allowedTerritories) || input.allowedTerritories.length === 0 ||
    !input.allowedTerritories.every((t) => DEAL_TERRITORIES.includes(t)) ||
    !Array.isArray(input.allowedMedia) || input.allowedMedia.length === 0 ||
    !input.allowedMedia.every((m) => DEAL_MEDIA.includes(m))
  ) {
    throw new Error("허용 국가 및 매체 목록은 최소 1개 이상의 유효한 항목이 필요합니다.");
  }
  if (
    !Number.isSafeInteger(input.issuedAtMs) || !Number.isSafeInteger(input.ttlMs) ||
    input.ttlMs <= 0 || input.ttlMs > MAX_NDA_TTL_MS
  ) {
    throw new Error("토큰 발급 시각과 유효 기간(1ms~30일)은 안전 정수여야 합니다.");
  }

  const expiresAtMs = input.issuedAtMs + input.ttlMs;
  const watermarkCode = computeNdaWatermarkCode(workId, viewerEmail, ndaAgreementId, input.issuedAtMs);
  const payload: NdaAccessTokenPayload = {
    tokenId, workId, viewerEmail, viewerOrg, ndaAgreementId,
    issuedAtMs: input.issuedAtMs, expiresAtMs,
    allowedTerritories: [...input.allowedTerritories],
    allowedMedia: [...input.allowedMedia],
    watermarkCode,
  };
  const encodedPayload = encodeBase64UrlUtf8(JSON.stringify(payload));
  const signatureHex = hmacSha256Hex(ndaKey, encodedPayload);
  return { token: `vdr.${encodedPayload}.${signatureHex}`, payload };
}

/** NDA 열람 토큰 서명(도메인 분리 키 + 상수 시간 비교), TTL 상한, 만료 시각을 검증한다. */
export function verifyNdaAccessToken(token: string, signingKey: string, nowMs: number): VerifyNdaTokenResult {
  if (!signingKey.trim()) return { valid: false, reasonCode: "EMPTY_SIGNING_KEY", messageKo: "검증용 서명 키가 설정되지 않았습니다." };
  if (!Number.isSafeInteger(nowMs)) return { valid: false, reasonCode: "INVALID_TIME", messageKo: "검증 기준 시각이 유효하지 않습니다." };

  const ndaKey = deriveDomainSigningKey(signingKey, "nda-v1");
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "vdr" || !parts[1] || !parts[2]) {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "NDA 열람 토큰 형식이 손상되었습니다." };
  }
  if (!constantTimeEqual(parts[2], hmacSha256Hex(ndaKey, parts[1]))) {
    return { valid: false, reasonCode: "SIGNATURE_MISMATCH", messageKo: "NDA 열람 토큰 서명이 위변조되었거나 일치하지 않습니다." };
  }

  const decodedJson = decodeBase64UrlUtf8(parts[1]);
  if (!decodedJson) return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "토큰 본문을 복원할 수 없습니다." };

  let parsed: NdaAccessTokenPayload;
  try {
    parsed = JSON.parse(decodedJson) as NdaAccessTokenPayload;
  } catch {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "토큰 JSON 구문이 올바르지 않습니다." };
  }

  const validStructure =
    typeof parsed.tokenId === "string" && parsed.tokenId.length > 0 &&
    typeof parsed.workId === "string" && parsed.workId.length > 0 &&
    typeof parsed.viewerEmail === "string" && parsed.viewerEmail.length > 0 &&
    typeof parsed.viewerOrg === "string" && parsed.viewerOrg.length > 0 &&
    typeof parsed.ndaAgreementId === "string" && parsed.ndaAgreementId.length > 0 &&
    typeof parsed.watermarkCode === "string" &&
    Number.isSafeInteger(parsed.issuedAtMs) && Number.isSafeInteger(parsed.expiresAtMs) &&
    parsed.expiresAtMs > parsed.issuedAtMs &&
    parsed.expiresAtMs - parsed.issuedAtMs <= MAX_NDA_TTL_MS &&
    Array.isArray(parsed.allowedTerritories) && parsed.allowedTerritories.length > 0 &&
    parsed.allowedTerritories.every((t) => DEAL_TERRITORIES.includes(t)) &&
    Array.isArray(parsed.allowedMedia) && parsed.allowedMedia.length > 0 &&
    parsed.allowedMedia.every((m) => DEAL_MEDIA.includes(m));

  if (!validStructure) {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "토큰 필수 필드 또는 유효 기간 상한(30일)이 올바르지 않습니다." };
  }
  const expectedWm = computeNdaWatermarkCode(parsed.workId, parsed.viewerEmail, parsed.ndaAgreementId, parsed.issuedAtMs);
  if (!constantTimeEqual(parsed.watermarkCode, expectedWm)) {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "토큰 워터마크 코드가 페이로드와 일치하지 않습니다." };
  }
  // 만료 시각에는 클록 스큐 유예를 절대 부여하지 않는다(strict expiry).
  if (nowMs > parsed.expiresAtMs) {
    return { valid: false, reasonCode: "TOKEN_EXPIRED", messageKo: "만료된 NDA 열람 토큰입니다. 새 열람 권한을 발급받아 주세요." };
  }
  if (nowMs < parsed.issuedAtMs - CLOCK_SKEW_TOLERANCE_MS) {
    return { valid: false, reasonCode: "TOKEN_NOT_YET_VALID", messageKo: "발급 시각 이전의 토큰은 사용할 수 없습니다." };
  }

  return {
    valid: true, payload: parsed,
    watermarkBannerKo: `NDA 전용 열람 · ${parsed.viewerOrg} (${parsed.viewerEmail}) · 워터마크 ${parsed.watermarkCode}`,
  };
}

/** 감사 로그 해시 체인의 시퀀스·타임스탬프 단조성·해시 무결성을 전수 검증한다. */
export function verifyVdrAuditLogIntegrity(log: readonly VdrWatermarkAuditEntry[]): boolean {
  let expectedPrev = GENESIS_AUDIT_HASH;
  let lastTimestamp = -Infinity;
  for (let i = 0; i < log.length; i += 1) {
    const e = log[i];
    if (e.sequence !== i + 1 || e.previousEntryHash !== expectedPrev) return false;
    if (!Number.isSafeInteger(e.timestampMs) || e.timestampMs < lastTimestamp) return false;
    const expectedHash = computeAuditEntryHash({
      sequence: e.sequence, timestampMs: e.timestampMs, workId: e.workId,
      viewerEmail: e.viewerEmail, ndaAgreementId: e.ndaAgreementId, watermarkCode: e.watermarkCode,
      action: e.action, resourceLabel: e.resourceLabel, previousEntryHash: e.previousEntryHash,
    });
    if (!constantTimeEqual(e.entryHash, expectedHash)) return false;
    expectedPrev = e.entryHash;
    lastTimestamp = e.timestampMs;
  }
  return true;
}

/** 기존 감사 로그 체인 무결성 및 단조 시각을 재검증한 뒤 새 항목을 추가한다. */
export function appendVdrWatermarkAuditEntry(params: {
  readonly log: readonly VdrWatermarkAuditEntry[];
  readonly payload: NdaAccessTokenPayload;
  readonly action: VdrAuditAction;
  readonly resourceLabel: string;
  readonly timestampMs: number;
}): readonly VdrWatermarkAuditEntry[] {
  const { log, payload, action, resourceLabel, timestampMs } = params;
  if (!verifyVdrAuditLogIntegrity(log)) {
    throw new Error("기존 NDA 감사 로그 해시 체인이 손상되어 항목을 추가할 수 없습니다.");
  }
  if (!Number.isSafeInteger(timestampMs)) {
    throw new Error("감사 로그 타임스탬프는 안전 정수여야 합니다.");
  }
  if (log.length > 0 && timestampMs < log[log.length - 1].timestampMs) {
    throw new Error("감사 로그 타임스탬프가 이전 항목보다 역행할 수 없습니다.");
  }
  const sequence = log.length + 1;
  const previousEntryHash = log.length > 0 ? log[log.length - 1].entryHash : GENESIS_AUDIT_HASH;
  const entryHash = computeAuditEntryHash({
    sequence, timestampMs, workId: payload.workId, viewerEmail: payload.viewerEmail,
    ndaAgreementId: payload.ndaAgreementId, watermarkCode: payload.watermarkCode,
    action, resourceLabel, previousEntryHash,
  });
  return [
    ...log,
    {
      entryId: `audit-${sequence.toString().padStart(4, "0")}`,
      sequence, timestampMs, workId: payload.workId, viewerEmail: payload.viewerEmail,
      viewerOrg: payload.viewerOrg, ndaAgreementId: payload.ndaAgreementId,
      watermarkCode: payload.watermarkCode, action, resourceLabel, previousEntryHash, entryHash,
    },
  ];
}

/** 표준 옵션 계약 초안 JSON과 Markdown을 생성한다(외부 전자서명·법률 검토 경계 명시). */
export function generateOptionAgreementDraft(input: OptionAgreementDraftInput): OptionAgreementDraftOutput {
  const proposal = normalizeProposal(input.proposal);
  const conflicts = detectDoubleOptionConflicts(input.existingCommitments, proposal);
  const conflictFree = conflicts.length === 0;
  const ok = input.bomVerification.isDealRoomReady && conflictFree;
  const legalBoundaryNoticeKo =
    "본 문서는 제작 Rights BOM 검증과 이중 계약 점검 결과를 반영한 표준 옵션 계약 초안입니다. 법적 효력이 있는 전자서명 체결과 세부 조항 검토는 외부 공인 전자계약 서비스 및 지식재산권 전문 법률 대리인을 통해 진행해야 합니다.";
  const startIsoDate = formatUtcDate(proposal.startEpochMs);
  const endIsoDate = formatUtcDate(proposal.endEpochMs);

  const draftJson = {
    documentType: "standard-ip-option-draft" as const,
    workId: input.workId.trim(), workTitleKo: input.workTitleKo, rightsHolderName: input.rightsHolderName,
    counterpartyName: proposal.partnerName, territory: proposal.territory, medium: proposal.medium,
    exclusivity: proposal.exclusivity, startIsoDate, endIsoDate, optionFeeKrw: proposal.optionFeeKrw,
    bomDigestHex: input.bomVerification.bomDigestHex, bomVerified: input.bomVerification.isDealRoomReady,
    conflictFree, externalEsignRequired: true as const, legalCounselRequired: true as const,
  };

  const exclusivityKo = proposal.exclusivity === "exclusive" ? "독점 옵션" : "비독점 옵션";
  const markdownKo = [
    `# IP 옵션 계약 초안 — ${input.workTitleKo}`, "",
    `- **작품 ID**: \`${draftJson.workId}\``,
    `- **권리자**: ${input.rightsHolderName}`,
    `- **상대 파트너**: ${proposal.partnerName}`,
    `- **대상 지역 · 매체**: ${DEAL_TERRITORY_LABELS_KO[proposal.territory]} / ${DEAL_MEDIUM_LABELS_KO[proposal.medium]} (${exclusivityKo})`,
    `- **옵션 기간**: ${startIsoDate} ~ ${endIsoDate}`,
    `- **옵션 대가(정수 KRW)**: ${proposal.optionFeeKrw.toLocaleString("ko-KR")}원`,
    `- **Rights BOM 검증**: ${input.bomVerification.isDealRoomReady ? "통과" : "보류"} (\`${input.bomVerification.bomDigestHex.slice(0, 16)}\`)`,
    `- **이중 독점 충돌 점검**: ${conflictFree ? "충돌 없음" : `충돌 ${conflicts.length}건 감지`}`,
    "", "## 법적 효력 및 전자서명 경계 안내", legalBoundaryNoticeKo,
  ].join("\n");

  return { ok, externalEsignRequired: true, legalCounselRequired: true, legalBoundaryNoticeKo, conflicts, draftJson, markdownKo };
}

/** UI 미리보기와 단위 테스트용 기본 IP 딜룸 샘플 상태를 생성한다. */
export function createSampleIpDealRoomState(): {
  readonly workId: string; readonly workTitleKo: string; readonly rightsHolderName: string;
  readonly referenceEpochMs: number; readonly bomAssets: readonly RightsBomAssetItem[];
  readonly commitments: readonly DealOptionCommitment[];
} {
  const baseMs = Date.UTC(2026, 0, 1);
  const yearMs = 365 * 24 * 60 * 60 * 1000;
  return {
    workId: "IP-SILVER-ARCHIVE-01", workTitleKo: "은빛 서고의 연대기", rightsHolderName: "서연 아틀리에 스튜디오",
    referenceEpochMs: baseMs + 30 * 24 * 60 * 60 * 1000,
    bomAssets: [
      { assetId: "BOM-CHAR-01", title: "주인공 3면도 및 표정 시트", category: "character-sheet", licenseStatus: "cleared-commercial", humanAuthoredRatio: 1, aiTrainingOptOut: true, provenanceNote: "원작자 직접 작화 · 상업 2차 사업화 권리 귀속 확인" },
      { assetId: "BOM-BG3D-02", title: "고서점 모듈형 3D 배경 세트", category: "background-3d", licenseStatus: "cleared-commercial", humanAuthoredRatio: 0.96, aiTrainingOptOut: true, provenanceNote: "사내 제작 부품 100% · 외부 저작권 침해 요소 없음" },
      { assetId: "BOM-FONT-03", title: "대사·효과음 전용 서체 패키지", category: "font-lettering", licenseStatus: "conditional-credit", humanAuthoredRatio: 1, aiTrainingOptOut: true, provenanceNote: "상업 출판·영상 포함 라이선스(판권 크레딧 표기)" },
    ],
    commitments: [
      { commitmentId: "OPT-KR-WEBTOON-01", workId: "IP-SILVER-ARCHIVE-01", partnerName: "한울 연재 플랫폼", territory: "KR", medium: "webtoon", exclusivity: "exclusive", status: "licensed", startEpochMs: baseMs, endEpochMs: baseMs + yearMs * 2, optionFeeKrw: 120_000_000 },
      { commitmentId: "OPT-JP-PRINT-02", workId: "IP-SILVER-ARCHIVE-01", partnerName: "아오바 출판사", territory: "JP", medium: "print-book", exclusivity: "exclusive", status: "option-locked", startEpochMs: baseMs, endEpochMs: baseMs + yearMs, optionFeeKrw: 45_000_000 },
    ],
  };
}
