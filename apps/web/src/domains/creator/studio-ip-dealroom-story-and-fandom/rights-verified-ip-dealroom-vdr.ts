/**
 * 권리 검증 완료 B2B IP 딜룸(VDR) 엔진.
 *
 * - 제작 Rights BOM 검증과 직결되는 국가(KR/JP/US/EU/SEA/GLOBAL) × 매체(웹툰·드라마·애니메이션·게임·단행본·굿즈)
 *   Avails 매트릭스와 이중 독점 계약 자동 잠금(Double-Option Conflict Lock)을 제공한다.
 * - HMAC-SHA-256 + 상수 시간 비교로 NDA 만료 열람 토큰을 발급·검증하고 해시 체인 워터마크 감사 로그를 유지한다.
 * - 표준 옵션 계약 초안(JSON/Markdown)을 생성하며 실제 전자서명·법률 자문은 외부 공인 경계임을 명시한다.
 */

import {
  bytesToHex,
  constantTimeEqual,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  hmacSha256Bytes,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
} from "./hmac-sha256-primitives";

export { bytesToHex, constantTimeEqual, hmacSha256Bytes, hmacSha256Hex, sha256Bytes, sha256Hex };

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
export type OptionLockFailureCode = "BOM_NOT_VERIFIED" | "INVALID_PROPOSAL_INPUT" | "DOUBLE_OPTION_CONFLICT";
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

/** 제작 Rights BOM 검증(1건이라도 미검증·제한·비학습 미보증이면 Fail-Closed 차단). */
export function verifyRightsBomReadiness(assets: readonly RightsBomAssetItem[]): RightsBomVerificationResult {
  const blockingReasonsKo: string[] = [];
  if (assets.length === 0) {
    blockingReasonsKo.push("Rights BOM에 등록된 제작 에셋이 없어 딜룸을 열 수 없습니다.");
  }

  let clearedAssets = 0;
  let ratioSum = 0;
  let allAiTrainingOptOut = assets.length > 0;

  for (const item of assets) {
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
    if (!item.aiTrainingOptOut) {
      allAiTrainingOptOut = false;
      blockingReasonsKo.push(`[${item.title}] AI 비학습 보증 플래그가 비활성 상태입니다.`);
    }
  }

  const averageHumanAuthoredRatio = assets.length > 0 ? Math.round((ratioSum / assets.length) * 1000) / 1000 : 0;
  const canonicalBom = assets
    .map((item) => `${item.assetId}|${item.licenseStatus}|${item.humanAuthoredRatio}|${item.aiTrainingOptOut ? 1 : 0}`)
    .sort()
    .join("\n");

  return {
    isDealRoomReady: blockingReasonsKo.length === 0,
    totalAssets: assets.length,
    clearedAssets,
    averageHumanAuthoredRatio,
    allAiTrainingOptOut,
    blockingReasonsKo,
    bomDigestHex: sha256Hex(canonicalBom),
  };
}

/** 제안 계약과 기존 계약 목록 간의 이중 독점 충돌을 전수 검사한다. */
export function detectDoubleOptionConflicts(
  existingCommitments: readonly DealOptionCommitment[],
  proposal: DealOptionProposal,
): readonly OptionConflictDetail[] {
  const conflicts: OptionConflictDetail[] = [];
  for (const existing of existingCommitments) {
    if (!isCommitmentActive(existing)) continue;
    if (existing.workId !== proposal.workId || existing.medium !== proposal.medium) continue;
    if (!isTerritoryOverlap(existing.territory, proposal.territory)) continue;

    const overlapStartEpochMs = Math.max(existing.startEpochMs, proposal.startEpochMs);
    const overlapEndEpochMs = Math.min(existing.endEpochMs, proposal.endEpochMs);
    if (overlapStartEpochMs > overlapEndEpochMs) continue;

    if (existing.exclusivity === "exclusive" || proposal.exclusivity === "exclusive") {
      conflicts.push({
        existingCommitmentId: existing.commitmentId,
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

/** Rights BOM + 이중 독점 잠금 게이트를 통과한 옵션 계약만 등록한다. */
export function lockDealOptionCommitment(params: {
  readonly bomVerification: RightsBomVerificationResult;
  readonly existingCommitments: readonly DealOptionCommitment[];
  readonly proposal: DealOptionProposal;
}): LockDealOptionResult {
  const { bomVerification, existingCommitments, proposal } = params;
  if (!bomVerification.isDealRoomReady) {
    return {
      ok: false, reasonCode: "BOM_NOT_VERIFIED",
      messageKo: "Rights BOM 권리 검증이 완료되지 않아 옵션 계약을 잠글 수 없습니다.",
      updatedCommitments: existingCommitments, conflicts: [],
    };
  }

  const valid =
    proposal.commitmentId.trim().length > 0 &&
    proposal.workId.trim().length > 0 &&
    proposal.partnerName.trim().length > 0 &&
    DEAL_TERRITORIES.includes(proposal.territory) &&
    DEAL_MEDIA.includes(proposal.medium) &&
    Number.isFinite(proposal.startEpochMs) &&
    Number.isFinite(proposal.endEpochMs) &&
    proposal.startEpochMs < proposal.endEpochMs &&
    Number.isSafeInteger(proposal.optionFeeKrw) &&
    proposal.optionFeeKrw >= 0;

  if (!valid) {
    return {
      ok: false, reasonCode: "INVALID_PROPOSAL_INPUT",
      messageKo: "계약 기간, 대상 국가·매체 또는 정수 옵션 금액(KRW)을 다시 확인해 주세요.",
      updatedCommitments: existingCommitments, conflicts: [],
    };
  }

  const conflicts = detectDoubleOptionConflicts(existingCommitments, proposal);
  if (conflicts.length > 0) {
    return {
      ok: false, reasonCode: "DOUBLE_OPTION_CONFLICT",
      messageKo: conflicts[0].reasonKo, updatedCommitments: existingCommitments, conflicts,
    };
  }

  const commitment: DealOptionCommitment = {
    commitmentId: proposal.commitmentId.trim(),
    workId: proposal.workId.trim(),
    partnerName: proposal.partnerName.trim(),
    territory: proposal.territory,
    medium: proposal.medium,
    exclusivity: proposal.exclusivity,
    status: "option-locked",
    startEpochMs: proposal.startEpochMs,
    endEpochMs: proposal.endEpochMs,
    optionFeeKrw: proposal.optionFeeKrw,
  };
  return { ok: true, commitment, updatedCommitments: [...existingCommitments, commitment], conflicts: [] };
}

/** 6개 국가 × 6개 매체(총 36셀) Avails 매트릭스를 계산한다. */
export function buildAvailsMatrix(params: {
  readonly workId: string;
  readonly bomVerification: RightsBomVerificationResult;
  readonly commitments: readonly DealOptionCommitment[];
  readonly referenceEpochMs: number;
}): AvailsMatrixResult {
  const { workId, bomVerification, commitments, referenceEpochMs } = params;
  const cells: AvailsMatrixCell[] = [];
  let availableCount = 0;
  let exclusiveLockedCount = 0;
  let nonExclusiveActiveCount = 0;
  let bomBlockedCount = 0;

  for (const territory of DEAL_TERRITORIES) {
    for (const medium of DEAL_MEDIA) {
      const activeCommitments = commitments.filter(
        (item) =>
          item.workId === workId &&
          isCommitmentActive(item) &&
          item.medium === medium &&
          isTerritoryOverlap(item.territory, territory) &&
          item.endEpochMs >= referenceEpochMs,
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

/** NDA 서명자별 만료 열람 토큰을 HMAC-SHA-256으로 서명 발급한다. */
export function issueNdaAccessToken(
  input: IssueNdaTokenInput,
  signingKey: string,
): { readonly token: string; readonly payload: NdaAccessTokenPayload } {
  if (!signingKey.trim()) throw new Error("NDA 토큰 서명 키가 비어 있습니다.");
  if (!input.workId.trim() || !input.viewerEmail.trim() || !input.ndaAgreementId.trim()) {
    throw new Error("작품 ID, 열람자 이메일, NDA 계약 번호는 필수입니다.");
  }
  if (!Number.isFinite(input.issuedAtMs) || !Number.isFinite(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > MAX_NDA_TTL_MS) {
    throw new Error("토큰 유효 기간은 1ms 이상 30일 이하이어야 합니다.");
  }

  const watermarkCode = `WM-${sha256Hex(
    `${input.workId}|${input.viewerEmail.toLowerCase()}|${input.ndaAgreementId}|${input.issuedAtMs}`,
  ).slice(0, 12).toUpperCase()}`;

  const payload: NdaAccessTokenPayload = {
    tokenId: input.tokenId.trim(),
    workId: input.workId.trim(),
    viewerEmail: input.viewerEmail.trim().toLowerCase(),
    viewerOrg: input.viewerOrg.trim(),
    ndaAgreementId: input.ndaAgreementId.trim(),
    issuedAtMs: Math.trunc(input.issuedAtMs),
    expiresAtMs: Math.trunc(input.issuedAtMs + input.ttlMs),
    allowedTerritories: [...input.allowedTerritories],
    allowedMedia: [...input.allowedMedia],
    watermarkCode,
  };
  const encodedPayload = encodeBase64UrlUtf8(JSON.stringify(payload));
  const signatureHex = hmacSha256Hex(signingKey, encodedPayload);
  return { token: `vdr.${encodedPayload}.${signatureHex}`, payload };
}

/** NDA 열람 토큰 서명(상수 시간 비교) 및 만료 시각을 검증한다. */
export function verifyNdaAccessToken(token: string, signingKey: string, nowMs: number): VerifyNdaTokenResult {
  if (!signingKey.trim()) return { valid: false, reasonCode: "EMPTY_SIGNING_KEY", messageKo: "검증용 서명 키가 설정되지 않았습니다." };
  if (!Number.isFinite(nowMs)) return { valid: false, reasonCode: "INVALID_TIME", messageKo: "검증 기준 시각이 유효하지 않습니다." };

  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "vdr" || !parts[1] || !parts[2]) {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "NDA 열람 토큰 형식이 손상되었습니다." };
  }
  if (!constantTimeEqual(parts[2], hmacSha256Hex(signingKey, parts[1]))) {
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

  if (typeof parsed.expiresAtMs !== "number" || typeof parsed.issuedAtMs !== "number" || !parsed.watermarkCode || !parsed.viewerEmail) {
    return { valid: false, reasonCode: "MALFORMED_TOKEN", messageKo: "토큰 필수 필드가 누락되었습니다." };
  }
  if (nowMs > parsed.expiresAtMs) {
    return { valid: false, reasonCode: "TOKEN_EXPIRED", messageKo: "만료된 NDA 열람 토큰입니다. 새 열람 권한을 발급받아 주세요." };
  }
  if (nowMs < parsed.issuedAtMs - CLOCK_SKEW_TOLERANCE_MS) {
    return { valid: false, reasonCode: "TOKEN_NOT_YET_VALID", messageKo: "발급 시각 이전의 토큰은 사용할 수 없습니다." };
  }

  return {
    valid: true,
    payload: parsed,
    watermarkBannerKo: `NDA 전용 열람 · ${parsed.viewerOrg} (${parsed.viewerEmail}) · 워터마크 ${parsed.watermarkCode}`,
  };
}

/** 열람자 워터마크 감사 로그에 해시 체인 항목을 추가한다. */
export function appendVdrWatermarkAuditEntry(params: {
  readonly log: readonly VdrWatermarkAuditEntry[];
  readonly payload: NdaAccessTokenPayload;
  readonly action: VdrAuditAction;
  readonly resourceLabel: string;
  readonly timestampMs: number;
}): readonly VdrWatermarkAuditEntry[] {
  const { log, payload, action, resourceLabel, timestampMs } = params;
  const sequence = log.length + 1;
  const previousEntryHash = log.length > 0 ? log[log.length - 1].entryHash : GENESIS_AUDIT_HASH;
  const ts = Math.trunc(timestampMs);
  const canonical = [
    sequence, ts, payload.workId, payload.viewerEmail, payload.ndaAgreementId,
    payload.watermarkCode, action, resourceLabel, previousEntryHash,
  ].join("|");

  return [
    ...log,
    {
      entryId: `audit-${sequence.toString().padStart(4, "0")}`,
      sequence, timestampMs: ts, workId: payload.workId, viewerEmail: payload.viewerEmail,
      viewerOrg: payload.viewerOrg, ndaAgreementId: payload.ndaAgreementId,
      watermarkCode: payload.watermarkCode, action, resourceLabel,
      previousEntryHash, entryHash: sha256Hex(canonical),
    },
  ];
}

/** 감사 로그 해시 체인의 위변조 여부를 검증한다. */
export function verifyVdrAuditLogIntegrity(log: readonly VdrWatermarkAuditEntry[]): boolean {
  let expectedPrev = GENESIS_AUDIT_HASH;
  for (let i = 0; i < log.length; i += 1) {
    const e = log[i];
    if (e.sequence !== i + 1 || e.previousEntryHash !== expectedPrev) return false;
    const canonical = [
      e.sequence, e.timestampMs, e.workId, e.viewerEmail, e.ndaAgreementId,
      e.watermarkCode, e.action, e.resourceLabel, e.previousEntryHash,
    ].join("|");
    if (!constantTimeEqual(e.entryHash, sha256Hex(canonical))) return false;
    expectedPrev = e.entryHash;
  }
  return true;
}

/** 표준 옵션 계약 초안 JSON과 Markdown을 생성한다(외부 전자서명·법률 검토 경계 명시). */
export function generateOptionAgreementDraft(input: OptionAgreementDraftInput): OptionAgreementDraftOutput {
  const conflicts = detectDoubleOptionConflicts(input.existingCommitments, input.proposal);
  const conflictFree = conflicts.length === 0;
  const ok = input.bomVerification.isDealRoomReady && conflictFree;
  const legalBoundaryNoticeKo =
    "본 문서는 제작 Rights BOM 검증과 이중 계약 점검 결과를 반영한 표준 옵션 계약 초안입니다. 법적 효력이 있는 전자서명 체결과 세부 조항 검토는 외부 공인 전자계약 서비스 및 지식재산권 전문 법률 대리인을 통해 진행해야 합니다.";
  const startIsoDate = formatUtcDate(input.proposal.startEpochMs);
  const endIsoDate = formatUtcDate(input.proposal.endEpochMs);

  const draftJson = {
    documentType: "standard-ip-option-draft" as const,
    workId: input.workId, workTitleKo: input.workTitleKo, rightsHolderName: input.rightsHolderName,
    counterpartyName: input.proposal.partnerName, territory: input.proposal.territory,
    medium: input.proposal.medium, exclusivity: input.proposal.exclusivity,
    startIsoDate, endIsoDate, optionFeeKrw: input.proposal.optionFeeKrw,
    bomDigestHex: input.bomVerification.bomDigestHex, bomVerified: input.bomVerification.isDealRoomReady,
    conflictFree, externalEsignRequired: true as const, legalCounselRequired: true as const,
  };

  const exclusivityKo = input.proposal.exclusivity === "exclusive" ? "독점 옵션" : "비독점 옵션";
  const markdownKo = [
    `# IP 옵션 계약 초안 — ${input.workTitleKo}`,
    "",
    `- **작품 ID**: \`${input.workId}\``,
    `- **권리자**: ${input.rightsHolderName}`,
    `- **상대 파트너**: ${input.proposal.partnerName}`,
    `- **대상 지역 · 매체**: ${DEAL_TERRITORY_LABELS_KO[input.proposal.territory]} / ${DEAL_MEDIUM_LABELS_KO[input.proposal.medium]} (${exclusivityKo})`,
    `- **옵션 기간**: ${startIsoDate} ~ ${endIsoDate}`,
    `- **옵션 대가(정수 KRW)**: ${input.proposal.optionFeeKrw.toLocaleString("ko-KR")}원`,
    `- **Rights BOM 검증**: ${input.bomVerification.isDealRoomReady ? "통과" : "보류"} (\`${input.bomVerification.bomDigestHex.slice(0, 16)}\`)`,
    `- **이중 독점 충돌 점검**: ${conflictFree ? "충돌 없음" : `충돌 ${conflicts.length}건 감지`}`,
    "",
    "## 법적 효력 및 전자서명 경계 안내",
    legalBoundaryNoticeKo,
  ].join("\n");

  return {
    ok, externalEsignRequired: true, legalCounselRequired: true,
    legalBoundaryNoticeKo, conflicts, draftJson, markdownKo,
  };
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
    workId: "IP-SILVER-ARCHIVE-01",
    workTitleKo: "은빛 서고의 연대기",
    rightsHolderName: "서연 아틀리에 스튜디오",
    referenceEpochMs: baseMs + 30 * 24 * 60 * 60 * 1000,
    bomAssets: [
      {
        assetId: "BOM-CHAR-01", title: "주인공 3면도 및 표정 시트", category: "character-sheet",
        licenseStatus: "cleared-commercial", humanAuthoredRatio: 1, aiTrainingOptOut: true,
        provenanceNote: "원작자 직접 작화 · 상업 2차 사업화 권리 귀속 확인",
      },
      {
        assetId: "BOM-BG3D-02", title: "고서점 모듈형 3D 배경 세트", category: "background-3d",
        licenseStatus: "cleared-commercial", humanAuthoredRatio: 0.96, aiTrainingOptOut: true,
        provenanceNote: "사내 제작 부품 100% · 외부 저작권 침해 요소 없음",
      },
      {
        assetId: "BOM-FONT-03", title: "대사·효과음 전용 서체 패키지", category: "font-lettering",
        licenseStatus: "conditional-credit", humanAuthoredRatio: 1, aiTrainingOptOut: true,
        provenanceNote: "상업 출판·영상 포함 라이선스(판권 크레딧 표기)",
      },
    ],
    commitments: [
      {
        commitmentId: "OPT-KR-WEBTOON-01", workId: "IP-SILVER-ARCHIVE-01", partnerName: "한울 연재 플랫폼",
        territory: "KR", medium: "webtoon", exclusivity: "exclusive", status: "licensed",
        startEpochMs: baseMs, endEpochMs: baseMs + yearMs * 2, optionFeeKrw: 120_000_000,
      },
      {
        commitmentId: "OPT-JP-PRINT-02", workId: "IP-SILVER-ARCHIVE-01", partnerName: "아오바 출판사",
        territory: "JP", medium: "print-book", exclusivity: "exclusive", status: "option-locked",
        startEpochMs: baseMs, endEpochMs: baseMs + yearMs, optionFeeKrw: 45_000_000,
      },
    ],
  };
}
