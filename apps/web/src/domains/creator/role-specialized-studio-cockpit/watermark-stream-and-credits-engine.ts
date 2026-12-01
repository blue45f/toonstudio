/**
 * 외부 이해관계자용 동적 워터마크 스트리밍 뷰어 토큰(Fail-Closed) 및
 * WAL 기반 기여도 자동 정산(합계 100.00%) · 엔딩 크레딧 생성 엔진.
 */

import {
  canonicalizeJsonDeterministic,
  computeHmacSha256Hex,
  computeSha256Hex,
  constantTimeEqualString,
} from "./cockpit-crypto-hmac";
import {
  PRODUCTION_CREDIT_ROLE_IDS,
  PRODUCTION_CREDIT_ROLE_LABELS_KO,
  RoleCockpitError,
  assertFiniteInRange,
  assertIntegerInRange,
  assertRoleCapabilityAuthorized,
  assertSafeIdentifier,
  formatOklchColor,
  isSafeIdentifier,
  roundTo,
  type ProductionCreditRoleId,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";

export const MAX_WATERMARK_SESSION_TTL_SECONDS = 86_400;
export const MIN_WATERMARK_SESSION_TTL_SECONDS = 60;
const MIN_SIGNING_SECRET_LENGTH = 16;

export interface WatermarkOverlaySpec {
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly viewedAtIso: string;
  readonly sessionFingerprint: string;
  readonly lines: readonly [string, string, string];
  readonly diagonalAngleDeg: number;
  readonly opacity: number;
  readonly tileSpacingPx: number;
  readonly colorOklch: string;
}

export interface IssueWatermarkedReviewSessionInput {
  readonly issuerId: string;
  readonly issuerRole: StudioSpecializedRoleId | string;
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly nonce: string;
  readonly authoritativeIssuedAtMs: number;
  readonly ttlSeconds: number;
  readonly signingSecret: string;
  readonly requestedAllowSourceDownload?: boolean;
}

export interface WatermarkedReviewSessionToken {
  readonly schemaVersion: "tswm-v1";
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly issuerId: string;
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly nonce: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly deliveryMode: "watermarked-tile-stream";
  readonly allowSourceDownload: false;
  readonly drmFlags: {
    readonly disableRightClickSave: true;
    readonly disableClipboardExport: true;
    readonly burnWatermarkIntoTiles: true;
  };
  readonly sessionFingerprint: string;
  readonly watermarkOverlay: WatermarkOverlaySpec;
  readonly signature: string;
  readonly serializedToken: string;
}

export interface VerifyWatermarkedReviewSessionInput {
  readonly token: WatermarkedReviewSessionToken;
  readonly signingSecret: string;
  readonly authoritativeNowMs: number;
  readonly expectedTitleId?: string;
  readonly expectedRecipientId?: string;
  readonly revokedSessionIds?: readonly string[];
  readonly maxClockSkewMs?: number;
}

export type WatermarkVerificationReasonCode =
  | "VALID"
  | "INVALID_SECRET"
  | "INVALID_SERVER_TIME"
  | "POLICY_TAMPERED"
  | "SESSION_REVOKED"
  | "SCOPE_MISMATCH"
  | "TTL_POLICY_VIOLATION"
  | "TOKEN_NOT_YET_VALID"
  | "TOKEN_EXPIRED"
  | "FINGERPRINT_MISMATCH"
  | "SIGNATURE_INVALID";

export interface VerifyWatermarkedReviewSessionResult {
  readonly valid: boolean;
  readonly reasonCode: WatermarkVerificationReasonCode;
  readonly reasonKo: string;
  readonly allowStreamPlayback: boolean;
  readonly allowSourceDownload: false;
  readonly remainingSeconds: number;
  readonly dynamicOverlayForViewer: WatermarkOverlaySpec | null;
}

export interface WalContributionLogEntry {
  readonly entryId: string;
  readonly memberId: string;
  readonly memberName: string;
  readonly creditRole: ProductionCreditRoleId;
  readonly activeMinutes: number;
  readonly panelWeightScore: number;
  readonly approvedByPd: boolean;
}

export interface CompileProductionCreditsInput {
  readonly actorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly totalPayoutPoolKrw: number;
  readonly authoritativeCompiledAtMs: number;
  readonly requirePdApproval?: boolean;
  readonly roleWeights?: Partial<Readonly<Record<ProductionCreditRoleId, number>>>;
  readonly walEntries: readonly WalContributionLogEntry[];
}

export interface ContributorPayoutRow {
  readonly memberId: string;
  readonly memberName: string;
  readonly roles: readonly ProductionCreditRoleId[];
  readonly totalActiveMinutes: number;
  readonly totalPanelWeightScore: number;
  readonly weightedEffortPoints: number;
  readonly shareBasisPoints: number;
  readonly sharePercent: number;
  readonly payoutKrw: number;
}

export interface RoleCreditSummaryRow {
  readonly creditRole: ProductionCreditRoleId;
  readonly roleLabelKo: string;
  readonly contributorNames: readonly string[];
  readonly shareBasisPoints: number;
  readonly sharePercent: number;
}

export interface ProductionCreditsAndPayoutResult {
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly compiledAtIso: string;
  readonly totalPayoutPoolKrw: number;
  readonly totalAllocatedPayoutKrw: number;
  readonly totalShareBasisPoints: number;
  readonly totalSharePercent: number;
  readonly payoutTable: readonly ContributorPayoutRow[];
  readonly roleSummary: readonly RoleCreditSummaryRow[];
  readonly endingCreditsText: string;
  readonly localIntegrityDigestSha256: string;
}

const DEFAULT_CREDIT_ROLE_WEIGHTS: Readonly<Record<ProductionCreditRoleId, number>> = {
  planning: 1.05,
  writing: 1.2,
  "line-art": 1.35,
  coloring: 1.15,
  background: 1.1,
  lettering: 0.9,
  pd: 0.95,
};

function formatUtcIsoFromMs(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

function buildWatermarkOverlay(params: {
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly authoritativeTimestampMs: number;
  readonly sessionFingerprint: string;
}): WatermarkOverlaySpec {
  const viewedAtIso = formatUtcIsoFromMs(params.authoritativeTimestampMs);
  return Object.freeze({
    recipientId: params.recipientId,
    recipientLabel: params.recipientLabel,
    viewedAtIso,
    sessionFingerprint: params.sessionFingerprint,
    lines: Object.freeze([
      `${params.recipientLabel} (${params.recipientId})`,
      `열람 시각 ${viewedAtIso}`,
      `세션 지문 ${params.sessionFingerprint}`,
    ] as const),
    diagonalAngleDeg: -28,
    opacity: 0.22,
    tileSpacingPx: 260,
    colorOklch: formatOklchColor({ l: 0.34, c: 0.032, h: 215 }, 0.22),
  });
}

function computeSessionFingerprint(params: {
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly recipientId: string;
  readonly issuedAtMs: number;
  readonly nonce: string;
}): string {
  return computeSha256Hex(
    canonicalizeJsonDeterministic({
      episodeId: params.episodeId,
      issuedAtMs: params.issuedAtMs,
      nonce: params.nonce,
      recipientId: params.recipientId,
      sessionId: params.sessionId,
      titleId: params.titleId,
    }),
  ).slice(0, 24);
}

function buildWatermarkSignedPayload(token: Pick<
  WatermarkedReviewSessionToken,
  | "schemaVersion"
  | "sessionId"
  | "titleId"
  | "episodeId"
  | "issuerId"
  | "recipientId"
  | "recipientLabel"
  | "nonce"
  | "issuedAtMs"
  | "expiresAtMs"
  | "deliveryMode"
  | "sessionFingerprint"
> & {
  readonly allowSourceDownload: boolean;
  readonly drmFlags: {
    readonly disableRightClickSave: boolean;
    readonly disableClipboardExport: boolean;
    readonly burnWatermarkIntoTiles: boolean;
  };
}): string {
  return canonicalizeJsonDeterministic({
    allowSourceDownload: token.allowSourceDownload,
    deliveryMode: token.deliveryMode,
    drmFlags: token.drmFlags,
    episodeId: token.episodeId,
    expiresAtMs: token.expiresAtMs,
    issuedAtMs: token.issuedAtMs,
    issuerId: token.issuerId,
    nonce: token.nonce,
    recipientId: token.recipientId,
    recipientLabel: token.recipientLabel,
    schemaVersion: token.schemaVersion,
    sessionFingerprint: token.sessionFingerprint,
    sessionId: token.sessionId,
    titleId: token.titleId,
  });
}

/** 원본 다운로드를 원천 차단하고 동적 워터마크 오버레이가 바인딩된 스트리밍 검수 토큰을 발급한다. */
export function issueWatermarkedReviewSession(
  input: IssueWatermarkedReviewSessionInput,
): WatermarkedReviewSessionToken {
  assertRoleCapabilityAuthorized({
    actorId: input.issuerId,
    roleId: input.issuerRole,
    capability: "issue-watermark-review-token",
  });
  if (input.requestedAllowSourceDownload === true) {
    throw new RoleCockpitError(
      "WATERMARK_POLICY_VIOLATION",
      "외부 이해관계자 검수 세션에서는 원본 파일 다운로드를 허용할 수 없습니다.",
    );
  }
  if (typeof input.signingSecret !== "string" || input.signingSecret.trim().length < MIN_SIGNING_SECRET_LENGTH) {
    throw new RoleCockpitError(
      "WATERMARK_POLICY_VIOLATION",
      `서명 비밀키는 최소 ${MIN_SIGNING_SECRET_LENGTH}자 이상이어야 합니다.`,
    );
  }

  const issuerId = assertSafeIdentifier(input.issuerId, "issuerId");
  const sessionId = assertSafeIdentifier(input.sessionId, "sessionId");
  const titleId = assertSafeIdentifier(input.titleId, "titleId");
  const episodeId = assertSafeIdentifier(input.episodeId, "episodeId");
  const recipientId = assertSafeIdentifier(input.recipientId, "recipientId");
  const recipientLabel = assertSafeIdentifier(input.recipientLabel, "recipientLabel");
  const nonce = assertSafeIdentifier(input.nonce, "nonce");
  const issuedAtMs = assertIntegerInRange(input.authoritativeIssuedAtMs, "authoritativeIssuedAtMs", 1_000_000_000_000, 9_999_999_999_999);
  const ttlSeconds = assertIntegerInRange(input.ttlSeconds, "ttlSeconds", MIN_WATERMARK_SESSION_TTL_SECONDS, MAX_WATERMARK_SESSION_TTL_SECONDS);
  const expiresAtMs = issuedAtMs + ttlSeconds * 1000;
  const sessionFingerprint = computeSessionFingerprint({ sessionId, titleId, episodeId, recipientId, issuedAtMs, nonce });
  const drmFlags = Object.freeze({
    disableRightClickSave: true as const,
    disableClipboardExport: true as const,
    burnWatermarkIntoTiles: true as const,
  });

  const payloadString = buildWatermarkSignedPayload({
    schemaVersion: "tswm-v1",
    sessionId,
    titleId,
    episodeId,
    issuerId,
    recipientId,
    recipientLabel,
    nonce,
    issuedAtMs,
    expiresAtMs,
    deliveryMode: "watermarked-tile-stream",
    allowSourceDownload: false,
    drmFlags,
    sessionFingerprint,
  });
  const signature = computeHmacSha256Hex(input.signingSecret, payloadString);

  return Object.freeze({
    schemaVersion: "tswm-v1",
    sessionId,
    titleId,
    episodeId,
    issuerId,
    recipientId,
    recipientLabel,
    nonce,
    issuedAtMs,
    expiresAtMs,
    deliveryMode: "watermarked-tile-stream",
    allowSourceDownload: false,
    drmFlags,
    sessionFingerprint,
    watermarkOverlay: buildWatermarkOverlay({
      recipientId,
      recipientLabel,
      authoritativeTimestampMs: issuedAtMs,
      sessionFingerprint,
    }),
    signature,
    serializedToken: `tswm1.${sessionId}.${signature}`,
  });
}

function rejectWatermarkSession(
  reasonCode: Exclude<WatermarkVerificationReasonCode, "VALID">,
  reasonKo: string,
): VerifyWatermarkedReviewSessionResult {
  return Object.freeze({
    valid: false,
    reasonCode,
    reasonKo,
    allowStreamPlayback: false,
    allowSourceDownload: false,
    remainingSeconds: 0,
    dynamicOverlayForViewer: null,
  });
}

/** 서버 권위 시각 기준으로 워터마크 스트리밍 토큰의 만료·정책·지문·HMAC 서명을 Fail-Closed 검증한다. */
export function verifyWatermarkedReviewSession(
  input: VerifyWatermarkedReviewSessionInput,
): VerifyWatermarkedReviewSessionResult {
  if (typeof input.signingSecret !== "string" || input.signingSecret.trim().length < MIN_SIGNING_SECRET_LENGTH) {
    return rejectWatermarkSession("INVALID_SECRET", "검증 서명 키가 유효하지 않아 열람을 차단했습니다.");
  }
  if (
    typeof input.authoritativeNowMs !== "number" ||
    !Number.isInteger(input.authoritativeNowMs) ||
    input.authoritativeNowMs < 1_000_000_000_000
  ) {
    return rejectWatermarkSession("INVALID_SERVER_TIME", "서버 권위 시각이 유효하지 않아 스트리밍 열람을 차단했습니다.");
  }
  const maxSkewMs =
    input.maxClockSkewMs === undefined
      ? 5_000
      : Number.isFinite(input.maxClockSkewMs) && input.maxClockSkewMs >= 0 && input.maxClockSkewMs <= 60_000
        ? input.maxClockSkewMs
        : -1;
  if (maxSkewMs < 0) {
    return rejectWatermarkSession("INVALID_SERVER_TIME", "허용 시계 오차 범위가 잘못되었습니다.");
  }

  const token = input.token;
  if (
    !token ||
    token.schemaVersion !== "tswm-v1" ||
    token.allowSourceDownload !== false ||
    token.deliveryMode !== "watermarked-tile-stream" ||
    !token.drmFlags ||
    token.drmFlags.disableRightClickSave !== true ||
    token.drmFlags.disableClipboardExport !== true ||
    token.drmFlags.burnWatermarkIntoTiles !== true ||
    !isSafeIdentifier(token.sessionId) ||
    !isSafeIdentifier(token.titleId) ||
    !isSafeIdentifier(token.episodeId) ||
    !isSafeIdentifier(token.recipientId) ||
    !isSafeIdentifier(token.recipientLabel) ||
    !isSafeIdentifier(token.nonce)
  ) {
    return rejectWatermarkSession(
      "POLICY_TAMPERED",
      "다운로드 차단 정책 또는 토큰 메타데이터가 변조되어 열람을 차단했습니다.",
    );
  }

  if (new Set(input.revokedSessionIds ?? []).has(token.sessionId)) {
    return rejectWatermarkSession("SESSION_REVOKED", "PD가 회수한 세션이므로 스트리밍을 차단했습니다.");
  }
  if (input.expectedTitleId !== undefined && token.titleId !== input.expectedTitleId) {
    return rejectWatermarkSession("SCOPE_MISMATCH", "요청 작품 ID와 토큰 범위가 일치하지 않습니다.");
  }
  if (input.expectedRecipientId !== undefined && token.recipientId !== input.expectedRecipientId) {
    return rejectWatermarkSession("SCOPE_MISMATCH", "요청 수신자 ID와 토큰 수신자가 일치하지 않습니다.");
  }
  if (
    !Number.isInteger(token.issuedAtMs) ||
    !Number.isInteger(token.expiresAtMs) ||
    token.expiresAtMs <= token.issuedAtMs ||
    token.expiresAtMs - token.issuedAtMs > MAX_WATERMARK_SESSION_TTL_SECONDS * 1000
  ) {
    return rejectWatermarkSession("TTL_POLICY_VIOLATION", "토큰 유효기간 정책이 위반되었습니다.");
  }
  if (input.authoritativeNowMs + maxSkewMs < token.issuedAtMs) {
    return rejectWatermarkSession(
      "TOKEN_NOT_YET_VALID",
      "발급 시각이 서버 기준 시각보다 미래이므로 열람을 차단했습니다.",
    );
  }
  if (input.authoritativeNowMs >= token.expiresAtMs) {
    return rejectWatermarkSession("TOKEN_EXPIRED", "스트리밍 검수 세션이 만료되어 열람을 차단했습니다.");
  }

  const expectedFingerprint = computeSessionFingerprint({
    sessionId: token.sessionId,
    titleId: token.titleId,
    episodeId: token.episodeId,
    recipientId: token.recipientId,
    issuedAtMs: token.issuedAtMs,
    nonce: token.nonce,
  });
  if (!constantTimeEqualString(expectedFingerprint, token.sessionFingerprint)) {
    return rejectWatermarkSession(
      "FINGERPRINT_MISMATCH",
      "세션 지문이 원본 페이로드와 일치하지 않아 열람을 차단했습니다.",
    );
  }

  const expectedSignature = computeHmacSha256Hex(input.signingSecret, buildWatermarkSignedPayload(token));
  const expectedSerialized = `tswm1.${token.sessionId}.${expectedSignature}`;
  if (
    !constantTimeEqualString(expectedSignature, token.signature) ||
    !constantTimeEqualString(expectedSerialized, token.serializedToken)
  ) {
    return rejectWatermarkSession(
      "SIGNATURE_INVALID",
      "HMAC 서명 위변조가 감지되어 스트리밍을 즉시 차단했습니다.",
    );
  }

  const remainingSeconds = Math.max(0, Math.floor((token.expiresAtMs - input.authoritativeNowMs) / 1000));
  return Object.freeze({
    valid: true,
    reasonCode: "VALID",
    reasonKo: `정상 검증 완료(잔여 ${remainingSeconds}초, 원본 다운로드 차단 유지).`,
    allowStreamPlayback: true,
    allowSourceDownload: false,
    remainingSeconds,
    dynamicOverlayForViewer: buildWatermarkOverlay({
      recipientId: token.recipientId,
      recipientLabel: token.recipientLabel,
      authoritativeTimestampMs: input.authoritativeNowMs,
      sessionFingerprint: expectedFingerprint,
    }),
  });
}

function apportionExactIntegers(weights: readonly number[], targetTotal: number): number[] {
  const sum = weights.reduce((acc, value) => acc + value, 0);
  if (sum <= 0 || !Number.isFinite(sum)) {
    throw new RoleCockpitError("CREDIT_NORMALIZATION_FAILED", "총 기여 점수가 0 이하이므로 배분할 수 없습니다.");
  }
  const exact = weights.map((weight) => (weight / sum) * targetTotal);
  const floors = exact.map((value) => Math.floor(value));
  const remainder = targetTotal - floors.reduce((acc, value) => acc + value, 0);

  const rankedIndices = exact
    .map((value, idx) => ({ idx, frac: value - floors[idx], weight: weights[idx] }))
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.idx - b.idx);

  for (let i = 0; i < remainder; i += 1) {
    floors[rankedIndices[i % rankedIndices.length].idx] += 1;
  }
  return floors;
}

/** WAL 작업 로그를 100.00%(10,000bp) 정규화해 엔딩 크레딧 텍스트·정산 분배표·SHA-256 다이제스트를 생성한다. */
export function compileProductionCreditsAndPayout(
  input: CompileProductionCreditsInput,
): ProductionCreditsAndPayoutResult {
  assertRoleCapabilityAuthorized({
    actorId: input.actorId,
    roleId: input.actorRole,
    capability: "approve-production-credits",
  });
  const titleId = assertSafeIdentifier(input.titleId, "titleId");
  const titleName = assertSafeIdentifier(input.titleName, "titleName");
  const episodeNumber = assertIntegerInRange(input.episodeNumber, "episodeNumber", 1, 10000);
  const totalPayoutPoolKrw = assertIntegerInRange(input.totalPayoutPoolKrw, "totalPayoutPoolKrw", 0, 10_000_000_000);
  const compiledAtMs = assertIntegerInRange(input.authoritativeCompiledAtMs, "authoritativeCompiledAtMs", 1_000_000_000_000, 9_999_999_999_999);
  if (input.walEntries.length === 0) {
    throw new RoleCockpitError("CREDIT_NORMALIZATION_FAILED", "정산할 WAL 작업 이력이 비어 있습니다.");
  }

  const requirePdApproval = input.requirePdApproval !== false;
  const resolvedWeights: Record<ProductionCreditRoleId, number> = { ...DEFAULT_CREDIT_ROLE_WEIGHTS };
  if (input.roleWeights) {
    for (const role of PRODUCTION_CREDIT_ROLE_IDS) {
      const override = input.roleWeights[role];
      if (override !== undefined) resolvedWeights[role] = assertFiniteInRange(override, `roleWeights.${role}`, 0.1, 10);
    }
  }

  const seenEntryIds = new Set<string>();
  const memberBuckets = new Map<
    string,
    {
      readonly memberId: string;
      readonly memberName: string;
      readonly roles: Set<ProductionCreditRoleId>;
      totalActiveMinutes: number;
      totalPanelWeightScore: number;
      weightedEffortPoints: number;
    }
  >();
  const roleBuckets = new Map<ProductionCreditRoleId, { readonly names: Set<string>; weightedEffortPoints: number }>(
    PRODUCTION_CREDIT_ROLE_IDS.map((role) => [role, { names: new Set(), weightedEffortPoints: 0 }]),
  );

  for (const entry of input.walEntries) {
    const entryId = assertSafeIdentifier(entry.entryId, "walEntry.entryId");
    if (seenEntryIds.has(entryId)) {
      throw new RoleCockpitError("CREDIT_NORMALIZATION_FAILED", `중복된 WAL 이력(${entryId})이 감지되었습니다.`);
    }
    seenEntryIds.add(entryId);
    if (requirePdApproval && !entry.approvedByPd) {
      throw new RoleCockpitError(
        "CREDIT_NORMALIZATION_FAILED",
        `PD 미승인 WAL 이력(${entryId})이 포함되어 정산을 중단했습니다.`,
      );
    }

    const memberId = assertSafeIdentifier(entry.memberId, `${entryId}.memberId`);
    const memberName = assertSafeIdentifier(entry.memberName, `${entryId}.memberName`);
    if (!(PRODUCTION_CREDIT_ROLE_IDS as readonly string[]).includes(entry.creditRole)) {
      throw new RoleCockpitError("INVALID_INPUT", `지원하지 않는 크레딧 역할(${entry.creditRole})입니다.`);
    }
    const activeMinutes = assertFiniteInRange(entry.activeMinutes, `${entryId}.activeMinutes`, 0, 100_000);
    const panelWeightScore = assertFiniteInRange(entry.panelWeightScore, `${entryId}.panelWeightScore`, 0, 10_000);
    const effort = (activeMinutes * 0.6 + panelWeightScore * 16) * resolvedWeights[entry.creditRole];
    if (effort <= 0) {
      throw new RoleCockpitError(
        "CREDIT_NORMALIZATION_FAILED",
        `기여 이력(${entryId})의 작업 시간과 컷 기여도가 모두 0입니다.`,
      );
    }

    const existing = memberBuckets.get(memberId);
    if (existing) {
      existing.roles.add(entry.creditRole);
      existing.totalActiveMinutes += activeMinutes;
      existing.totalPanelWeightScore += panelWeightScore;
      existing.weightedEffortPoints += effort;
    } else {
      memberBuckets.set(memberId, {
        memberId,
        memberName,
        roles: new Set([entry.creditRole]),
        totalActiveMinutes: activeMinutes,
        totalPanelWeightScore: panelWeightScore,
        weightedEffortPoints: effort,
      });
    }
    const roleBucket = roleBuckets.get(entry.creditRole);
    if (roleBucket) {
      roleBucket.names.add(memberName);
      roleBucket.weightedEffortPoints += effort;
    }
  }

  const orderedMembers = [...memberBuckets.values()].sort(
    (a, b) => b.weightedEffortPoints - a.weightedEffortPoints || a.memberId.localeCompare(b.memberId),
  );
  const memberWeights = orderedMembers.map((item) => item.weightedEffortPoints);
  const memberBps = apportionExactIntegers(memberWeights, 10_000);
  const memberPayouts = apportionExactIntegers(memberWeights, totalPayoutPoolKrw);

  const payoutTable: ContributorPayoutRow[] = orderedMembers.map((member, idx) => ({
    memberId: member.memberId,
    memberName: member.memberName,
    roles: PRODUCTION_CREDIT_ROLE_IDS.filter((role) => member.roles.has(role)),
    totalActiveMinutes: roundTo(member.totalActiveMinutes, 1),
    totalPanelWeightScore: roundTo(member.totalPanelWeightScore, 2),
    weightedEffortPoints: roundTo(member.weightedEffortPoints, 2),
    shareBasisPoints: memberBps[idx],
    sharePercent: roundTo(memberBps[idx] / 100, 2),
    payoutKrw: memberPayouts[idx],
  }));

  const activeRoles = PRODUCTION_CREDIT_ROLE_IDS.filter(
    (role) => (roleBuckets.get(role)?.weightedEffortPoints ?? 0) > 0,
  );
  const roleBps = apportionExactIntegers(
    activeRoles.map((role) => roleBuckets.get(role)?.weightedEffortPoints ?? 0),
    10_000,
  );
  const roleSummary: RoleCreditSummaryRow[] = activeRoles.map((role, idx) => ({
    creditRole: role,
    roleLabelKo: PRODUCTION_CREDIT_ROLE_LABELS_KO[role],
    contributorNames: [...(roleBuckets.get(role)?.names ?? [])],
    shareBasisPoints: roleBps[idx],
    sharePercent: roundTo(roleBps[idx] / 100, 2),
  }));

  const endingCreditsText = [
    `[엔딩 크레딧] ${titleName} ${episodeNumber}화`,
    ...roleSummary.map(
      (row) => `${row.roleLabelKo} · ${row.contributorNames.join(", ")} (${row.sharePercent.toFixed(2)}%)`,
    ),
    `합계 기여율 100.00% · 총 정산액 ${totalPayoutPoolKrw.toLocaleString("ko-KR")}원`,
  ].join("\n");

  const compiledAtIso = formatUtcIsoFromMs(compiledAtMs);
  const totalShareBasisPoints = payoutTable.reduce((acc, row) => acc + row.shareBasisPoints, 0);
  const totalAllocatedPayoutKrw = payoutTable.reduce((acc, row) => acc + row.payoutKrw, 0);
  if (totalShareBasisPoints !== 10_000 || totalAllocatedPayoutKrw !== totalPayoutPoolKrw) {
    throw new RoleCockpitError(
      "CREDIT_NORMALIZATION_FAILED",
      "기여도 합계 100.00% 또는 총 정산액 보존 검증에 실패했습니다.",
    );
  }

  return {
    titleId,
    titleName,
    episodeNumber,
    compiledAtIso,
    totalPayoutPoolKrw,
    totalAllocatedPayoutKrw,
    totalShareBasisPoints,
    totalSharePercent: roundTo(totalShareBasisPoints / 100, 2),
    payoutTable,
    roleSummary,
    endingCreditsText,
    localIntegrityDigestSha256: computeSha256Hex(
      canonicalizeJsonDeterministic({
        compiledAtIso,
        episodeNumber,
        payoutTable,
        roleSummary,
        titleId,
        totalAllocatedPayoutKrw,
        totalShareBasisPoints,
      }),
    ),
  };
}
