/**
 * 회사 전용 프라이빗 에셋 금고(Org Asset Vault) · 법인 시트 풀 & Rights BOM 출고 게이트 ·
 * 역할 기반 최소 권한(RBAC Allowlist) · 외주 원클릭 회수(Zero-Residue Offboarding).
 * 마스터 3D 프리팹 라이브 링크와 계보 원장은 `./org-prefab-and-lineage-ledger`에서 재노출한다.
 */

import {
  computeOrgLedgerSha256,
  GENESIS_LEDGER_HASH,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidOrgAction,
  isValidOrgRole,
  isValidSha256Digest,
  normalizeNonEmptyText,
  type CommercialUsageChannel,
  type OffboardingRevocationReceipt,
  type OrgAssetVaultEntry,
  type OrgPermissionAction,
  type OrgRole,
  type OrgSeatLease,
  type Sha256Digest,
} from "./org-universe-vault-types";

export {
  appendAssetLineageRecord,
  buildOrgAssetLineageReport,
  resolvePrefabLiveLinkPlan,
  verifyAssetLineageChain,
  type AppendLineageRecordInput,
  type LineageAssetSummary,
  type LineageChainVerification,
  type LineageSettlementRow,
  type OrgAssetLineageReport,
} from "./org-prefab-and-lineage-ledger";

export const VAULT_EXPIRY_WARNING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 역할별 명시적 Allowlist(미등록 행동은 전부 Fail-Closed 거부). */
export const ORG_ROLE_ALLOWLIST: Readonly<Record<OrgRole, readonly OrgPermissionAction[]>> = {
  "studio-pd": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "merge-canon-branch", "override-canon-conflict", "stream-proxy-asset",
    "use-vault-asset", "download-master-source", "manage-vault-licenses",
    "execute-offboarding", "view-lineage-settlement",
  ],
  "canon-steward": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "merge-canon-branch", "stream-proxy-asset", "use-vault-asset", "view-lineage-settlement",
  ],
  "lead-author": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch",
    "edit-assigned-cuts", "stream-proxy-asset", "use-vault-asset",
    "download-master-source", "view-lineage-settlement",
  ],
  "script-writer": [
    "view-published-canon", "view-unreleased-canon", "propose-canon-branch", "stream-proxy-asset",
  ],
  assistant: [
    "view-published-canon", "edit-assigned-cuts", "stream-proxy-asset", "use-vault-asset",
  ],
  // 기간제 외주: 배정된 컷 편집과 프록시 스트리밍만 허용(마스터 원본 다운로드·미공개 세계관 Fail-Closed 차단)
  "external-contractor": ["edit-assigned-cuts", "stream-proxy-asset"],
};

export type RbacReasonCode =
  | "allowed"
  | "invalid-request"
  | "account-offboarded"
  | "session-token-revoked"
  | "offline-lease-invalidated"
  | "role-not-allowed"
  | "unreleased-vault-blocked"
  | "no-active-lease"
  | "cut-not-assigned"
  | "proxy-unavailable";

export interface OrgRbacAccessRequest {
  readonly orgId: string;
  readonly accountId: string;
  readonly role: OrgRole;
  readonly action: OrgPermissionAction;
  readonly serverNowMs: number;
  readonly leases?: readonly OrgSeatLease[];
  readonly revocationReceipts?: readonly OffboardingRevocationReceipt[];
  readonly targetCutId?: string;
  readonly targetAsset?: OrgAssetVaultEntry;
  readonly sessionTokenId?: string;
  readonly offlineCacheKey?: string;
  readonly leaseIssuedAtMs?: number;
}

export interface OrgRbacAccessDecision {
  readonly allowed: boolean;
  readonly decision: "allow" | "deny";
  readonly reasonCode: RbacReasonCode;
  readonly reasonKo: string;
  readonly evaluatedAtMs: number;
}

export interface InHouseReplacementSuggestion {
  readonly assetId: string;
  readonly name: string;
  readonly category: OrgAssetVaultEntry["category"];
  readonly reasonKo: string;
}

export interface RightsBomLedgerEntry {
  readonly rightsBomId: string;
  readonly assetId: string;
  readonly assetName: string;
  readonly licenseHolder: string;
  readonly licenseModel: OrgAssetVaultEntry["licenseModel"];
  readonly channel: CommercialUsageChannel;
  readonly activeSeats: number;
  readonly totalSeats: number;
  readonly expiresAtMs: number | null;
  readonly gate: "pass" | "warn" | "block";
  readonly bomRecordHash: Sha256Digest;
}

export interface VaultAssetGateItem {
  readonly assetId: string;
  readonly assetName: string;
  readonly gate: "pass" | "warn" | "block";
  readonly code:
    | "ok"
    | "asset-not-found"
    | "invalid-license-metadata"
    | "license-expired"
    | "license-expiring-d14"
    | "seat-limit-exceeded"
    | "channel-rights-missing";
  readonly activeSeats: number;
  readonly totalSeats: number;
  readonly daysUntilExpiry: number | null;
  readonly messageKo: string;
  readonly replacements: readonly InHouseReplacementSuggestion[];
}

export interface OrgVaultExportGateReport {
  readonly orgId: string;
  readonly channel: CommercialUsageChannel;
  readonly gate: "pass" | "warn" | "block";
  readonly blockedCount: number;
  readonly warningCount: number;
  readonly items: readonly VaultAssetGateItem[];
  readonly rightsBomRecords: readonly RightsBomLedgerEntry[];
  readonly evaluatedAtMs: number;
  readonly reportHash: Sha256Digest;
}

export interface EvaluateOrgVaultExportGateParams {
  readonly orgId: string;
  readonly referencedAssetIds: readonly string[];
  readonly channel: CommercialUsageChannel;
  readonly vaultEntries: readonly OrgAssetVaultEntry[];
  readonly leases: readonly OrgSeatLease[];
  readonly serverNowMs: number;
  readonly requestedAdditionalSeatsByAssetId?: Readonly<Record<string, number>>;
}

export interface ExecuteOffboardingParams {
  readonly orgId: string;
  readonly targetAccountId: string;
  readonly targetRole: OrgRole;
  readonly executedByAccountId: string;
  readonly executedByRole: OrgRole;
  readonly reasonKo: string;
  readonly leases: readonly OrgSeatLease[];
  readonly serverNowMs: number;
  readonly previousReceiptHash?: Sha256Digest;
}

export interface OffboardingExecutionResult {
  readonly ok: boolean;
  readonly errorCode?:
    | "invalid-server-time"
    | "unauthorized-executor"
    | "invalid-target"
    | "self-revocation-blocked";
  readonly errorMessageKo?: string;
  readonly receipt: OffboardingRevocationReceipt | null;
  readonly updatedLeases: readonly OrgSeatLease[];
}

/** 역할별 Allowlist 여부를 정적으로 조회한다(알 수 없는 역할·행동은 false). */
export function isRoleAllowedAction(role: unknown, action: unknown): boolean {
  if (!isValidOrgRole(role) || !isValidOrgAction(action)) return false;
  return ORG_ROLE_ALLOWLIST[role].includes(action);
}

function denyAccess(
  reasonCode: RbacReasonCode,
  reasonKo: string,
  evaluatedAtMs: number,
): OrgRbacAccessDecision {
  return { allowed: false, decision: "deny", reasonCode, reasonKo, evaluatedAtMs };
}

/**
 * RBAC 최소 권한 및 회수 영수증 기반 Fail-Closed 접근 판정.
 * 외주 회수 이후의 잔류 세션 토큰·오프라인 OPFS 리스·배정 외 컷·마스터 원본 다운로드를 100% 차단한다.
 */
export function evaluateOrgRbacAccess(request: OrgRbacAccessRequest): OrgRbacAccessDecision {
  const { serverNowMs } = request;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    return denyAccess("invalid-request", "서버 권위 시각(serverNowMs)이 유효하지 않아 접근을 차단했다.", 0);
  }
  const accountId = normalizeNonEmptyText(request.accountId);
  const orgId = normalizeNonEmptyText(request.orgId);
  if (!accountId || !orgId || !isValidOrgRole(request.role) || !isValidOrgAction(request.action)) {
    return denyAccess(
      "invalid-request",
      "식별자·역할·행동 값이 유효하지 않아 Fail-Closed로 차단했다.",
      serverNowMs,
    );
  }

  for (const receipt of request.revocationReceipts ?? []) {
    if (receipt.orgId !== orgId) continue;
    if (receipt.targetAccountId === accountId && receipt.revokedAtMs <= serverNowMs) {
      return denyAccess(
        "account-offboarded",
        `회수 영수증(${receipt.receiptId})에 의해 권한이 종료된 계정이다.`,
        serverNowMs,
      );
    }
    if (request.sessionTokenId && receipt.invalidatedSessionTokenIds.includes(request.sessionTokenId)) {
      return denyAccess(
        "session-token-revoked",
        "만료·폐기된 세션 토큰으로 접근해 즉시 차단했다.",
        serverNowMs,
      );
    }
    if (request.offlineCacheKey && receipt.purgedOfflineOpfsCacheKeys.includes(request.offlineCacheKey)) {
      return denyAccess(
        "offline-lease-invalidated",
        "회수 대상 오프라인 OPFS 캐시 키로 접근해 즉시 차단했다.",
        serverNowMs,
      );
    }
    if (
      request.leaseIssuedAtMs !== undefined &&
      receipt.targetAccountId === accountId &&
      request.leaseIssuedAtMs <= receipt.offlineLeaseExpiryFloorMs
    ) {
      return denyAccess(
        "offline-lease-invalidated",
        "회수 기준 시각 이전 발급된 오프라인 리스는 재사용할 수 없다.",
        serverNowMs,
      );
    }
  }

  if (!ORG_ROLE_ALLOWLIST[request.role].includes(request.action)) {
    const tailored =
      request.action === "download-master-source"
        ? "기간제 외주 및 비허가 역할은 마스터 3D 원본을 내려받을 수 없다(프록시 스트리밍만 허용)."
        : request.action === "view-unreleased-canon"
          ? "미공개 세계관 열람 권한이 없는 역할이므로 Fail-Closed 차단했다."
          : `역할(${request.role})의 허용 목록에 행동(${request.action})이 없어 차단했다.`;
    return denyAccess("role-not-allowed", tailored, serverNowMs);
  }

  if (
    request.targetAsset?.visibility === "unreleased-vault" &&
    !ORG_ROLE_ALLOWLIST[request.role].includes("view-unreleased-canon")
  ) {
    return denyAccess(
      "unreleased-vault-blocked",
      "미공개 금고 에셋은 권한 없는 역할에게 노출하지 않는다.",
      serverNowMs,
    );
  }

  if (request.role === "external-contractor") {
    const activeLeases = (request.leases ?? []).filter(
      (lease) =>
        lease.orgId === orgId &&
        lease.accountId === accountId &&
        lease.status === "active" &&
        isSafePositiveTimestampMs(lease.expiresAtMs) &&
        lease.expiresAtMs > serverNowMs,
    );
    if (activeLeases.length === 0) {
      return denyAccess("no-active-lease", "유효한 활성 외주 시트 리스가 없어 접근을 차단했다.", serverNowMs);
    }
    if (request.action === "edit-assigned-cuts") {
      const targetCut = normalizeNonEmptyText(request.targetCutId);
      const assigned =
        targetCut !== null && activeLeases.some((lease) => lease.assignedCutIds.includes(targetCut));
      if (!assigned) {
        return denyAccess("cut-not-assigned", "배정 목록에 없는 컷은 기간제 외주가 편집할 수 없다.", serverNowMs);
      }
    }
    if (request.action === "stream-proxy-asset" && request.targetAsset && !request.targetAsset.proxyAvailable) {
      return denyAccess(
        "proxy-unavailable",
        "프록시 스트리밍이 준비되지 않은 에셋은 외주에게 제공할 수 없다.",
        serverNowMs,
      );
    }
  }

  return {
    allowed: true,
    decision: "allow",
    reasonCode: "allowed",
    reasonKo: "역할 허용 목록 및 활성 시트 리스 검증을 통과했다.",
    evaluatedAtMs: serverNowMs,
  };
}

/** 만료·시트 초과·권리 누락 시 사내 소유 대체 에셋을 자동 추천한다. */
export function recommendInHouseReplacements(
  blockedAsset: OrgAssetVaultEntry,
  channel: CommercialUsageChannel,
  vaultEntries: readonly OrgAssetVaultEntry[],
  serverNowMs: number,
): readonly InHouseReplacementSuggestion[] {
  const byId = new Map<string, OrgAssetVaultEntry>();
  for (const entry of vaultEntries) byId.set(entry.assetId, entry);

  const suggestions: InHouseReplacementSuggestion[] = [];
  const seen = new Set<string>([blockedAsset.assetId]);

  const isEligible = (candidate: OrgAssetVaultEntry): boolean => {
    if (candidate.orgId !== blockedAsset.orgId) return false;
    if (!candidate.commercialRights.includes(channel)) return false;
    if (candidate.expiresAtMs !== null && candidate.expiresAtMs <= serverNowMs) return false;
    return candidate.inHouseOwned || candidate.activeSeatCount < candidate.totalSeats;
  };

  for (const preferredId of blockedAsset.replacementAssetIds) {
    if (seen.has(preferredId)) continue;
    const candidate = byId.get(preferredId);
    if (candidate && isEligible(candidate)) {
      seen.add(candidate.assetId);
      suggestions.push({
        assetId: candidate.assetId,
        name: candidate.name,
        category: candidate.category,
        reasonKo: candidate.inHouseOwned
          ? "지정 사내 자체 소유 에셋(시트 제한·만료 없음)"
          : "지정 법인 예비 풀 에셋(잔여 시트 확보)",
      });
    }
  }

  for (const candidate of vaultEntries) {
    if (seen.has(candidate.assetId)) continue;
    if (candidate.category === blockedAsset.category && candidate.inHouseOwned && isEligible(candidate)) {
      seen.add(candidate.assetId);
      suggestions.push({
        assetId: candidate.assetId,
        name: candidate.name,
        category: candidate.category,
        reasonKo: "동일 분류 사내 자체 소유 대체 에셋 자동 추천",
      });
    }
  }
  return suggestions;
}

/**
 * 법인 라이선스 풀 출고 게이트를 평가한다.
 * - Rights BOM 자동 기록 + D-14 만료 사전 경고 + 시트 초과·계약 만료 시 출고 block + 사내 대체 에셋 추천.
 */
export function evaluateOrgVaultExportGate(
  params: EvaluateOrgVaultExportGateParams,
): OrgVaultExportGateReport {
  const { orgId, referencedAssetIds, channel, vaultEntries, leases, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("출고 게이트 판정에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }

  const entryMap = new Map<string, OrgAssetVaultEntry>();
  for (const entry of vaultEntries) entryMap.set(entry.assetId, entry);

  const liveLeaseCounts = new Map<string, number>();
  for (const lease of leases) {
    if (
      lease.orgId === orgId &&
      lease.status === "active" &&
      isSafePositiveTimestampMs(lease.expiresAtMs) &&
      lease.expiresAtMs > serverNowMs
    ) {
      liveLeaseCounts.set(lease.assetId, (liveLeaseCounts.get(lease.assetId) ?? 0) + 1);
    }
  }

  const items: VaultAssetGateItem[] = [];
  const rightsBomRecords: RightsBomLedgerEntry[] = [];

  for (const assetId of Array.from(new Set(referencedAssetIds))) {
    const entry = entryMap.get(assetId);
    if (!entry || entry.orgId !== orgId) {
      items.push({
        assetId,
        assetName: assetId,
        gate: "block",
        code: "asset-not-found",
        activeSeats: 0,
        totalSeats: 0,
        daysUntilExpiry: null,
        messageKo: `금고에 등록되지 않았거나 타 법인 소속 에셋(${assetId})이므로 출고를 차단했다.`,
        replacements: [],
      });
      continue;
    }

    const extraSeats = params.requestedAdditionalSeatsByAssetId?.[assetId] ?? 0;
    const validMeta =
      isSafePositiveInt(entry.totalSeats) &&
      isSafeNonNegativeInt(entry.activeSeatCount) &&
      isSafeNonNegativeInt(extraSeats) &&
      (entry.expiresAtMs === null || isSafePositiveTimestampMs(entry.expiresAtMs));

    if (!validMeta) {
      items.push({
        assetId: entry.assetId,
        assetName: entry.name,
        gate: "block",
        code: "invalid-license-metadata",
        activeSeats: 0,
        totalSeats: 0,
        daysUntilExpiry: null,
        messageKo: `${entry.name}: 시트 또는 만료 시각 메타데이터가 손상되어 Fail-Closed 차단했다.`,
        replacements: recommendInHouseReplacements(entry, channel, vaultEntries, serverNowMs),
      });
      continue;
    }

    const effectiveActiveSeats =
      Math.max(entry.activeSeatCount, liveLeaseCounts.get(entry.assetId) ?? 0) + extraSeats;
    const remainingMs = entry.expiresAtMs !== null ? entry.expiresAtMs - serverNowMs : null;
    const daysUntilExpiry = remainingMs !== null ? Math.ceil(remainingMs / DAY_MS) : null;

    let gate: "pass" | "warn" | "block" = "pass";
    let code: VaultAssetGateItem["code"] = "ok";
    let messageKo = `${entry.name}: 시트(${effectiveActiveSeats}/${entry.totalSeats}) 및 권리 정상.`;

    if (remainingMs !== null && remainingMs <= 0) {
      gate = "block";
      code = "license-expired";
      messageKo = `${entry.name}: 법인 라이선스 계약이 만료되어 출고를 차단했다.`;
    } else if (!entry.commercialRights.includes(channel)) {
      gate = "block";
      code = "channel-rights-missing";
      messageKo = `${entry.name}: 요청 채널(${channel})에 대한 상업 이용 권리가 계약에 없다.`;
    } else if (!entry.inHouseOwned && effectiveActiveSeats > entry.totalSeats) {
      gate = "block";
      code = "seat-limit-exceeded";
      messageKo = `${entry.name}: 법인 시트 한도 초과(${effectiveActiveSeats}/${entry.totalSeats})로 출고를 차단했다.`;
    } else if (remainingMs !== null && remainingMs <= VAULT_EXPIRY_WARNING_DAYS * DAY_MS) {
      gate = "warn";
      code = "license-expiring-d14";
      messageKo = `${entry.name}: 계약 만료 D-${Math.max(1, daysUntilExpiry ?? 1)} 임박(갱신 또는 사내 에셋 교체 필요).`;
    }

    const replacements =
      gate === "block" || gate === "warn"
        ? recommendInHouseReplacements(entry, channel, vaultEntries, serverNowMs)
        : [];

    items.push({
      assetId: entry.assetId,
      assetName: entry.name,
      gate,
      code,
      activeSeats: effectiveActiveSeats,
      totalSeats: entry.totalSeats,
      daysUntilExpiry,
      messageKo,
      replacements,
    });

    rightsBomRecords.push({
      rightsBomId: entry.rightsBomId,
      assetId: entry.assetId,
      assetName: entry.name,
      licenseHolder: entry.licenseHolder,
      licenseModel: entry.licenseModel,
      channel,
      activeSeats: effectiveActiveSeats,
      totalSeats: entry.totalSeats,
      expiresAtMs: entry.expiresAtMs,
      gate,
      bomRecordHash: computeOrgLedgerSha256("toonstudio.org.rights-bom.v1", {
        rightsBomId: entry.rightsBomId,
        assetId: entry.assetId,
        licenseHolder: entry.licenseHolder,
        licenseModel: entry.licenseModel,
        channel,
        activeSeats: effectiveActiveSeats,
        totalSeats: entry.totalSeats,
        expiresAtMs: entry.expiresAtMs,
        gate,
        evaluatedAtMs: serverNowMs,
      }),
    });
  }

  const blockedCount = items.filter((item) => item.gate === "block").length;
  const warningCount = items.filter((item) => item.gate === "warn").length;
  const overallGate: "pass" | "warn" | "block" =
    blockedCount > 0 ? "block" : warningCount > 0 ? "warn" : "pass";

  return {
    orgId,
    channel,
    gate: overallGate,
    blockedCount,
    warningCount,
    items,
    rightsBomRecords,
    evaluatedAtMs: serverNowMs,
    reportHash: computeOrgLedgerSha256("toonstudio.org.vault-gate.v1", {
      orgId,
      channel,
      overallGate,
      blockedCount,
      warningCount,
      bomHashes: rightsBomRecords.map((record) => record.bomRecordHash),
      evaluatedAtMs: serverNowMs,
    }),
  };
}

function buildOffboardingSignaturePayload(
  receipt: Omit<OffboardingRevocationReceipt, "signatureHash">,
): Record<string, unknown> {
  return {
    receiptId: receipt.receiptId,
    orgId: receipt.orgId,
    targetAccountId: receipt.targetAccountId,
    targetRole: receipt.targetRole,
    executedByAccountId: receipt.executedByAccountId,
    executedByRole: receipt.executedByRole,
    reasonKo: receipt.reasonKo,
    revokedAtMs: receipt.revokedAtMs,
    revokedLeaseIds: receipt.revokedLeaseIds,
    invalidatedSessionTokenIds: receipt.invalidatedSessionTokenIds,
    purgedOfflineOpfsCacheKeys: receipt.purgedOfflineOpfsCacheKeys,
    offlineLeaseExpiryFloorMs: receipt.offlineLeaseExpiryFloorMs,
    residualActiveLeases: receipt.residualActiveLeases,
    previousReceiptHash: receipt.previousReceiptHash,
  };
}

function failOffboarding(
  errorCode: NonNullable<OffboardingExecutionResult["errorCode"]>,
  errorMessageKo: string,
  leases: readonly OrgSeatLease[],
): OffboardingExecutionResult {
  return { ok: false, errorCode, errorMessageKo, receipt: null, updatedLeases: leases };
}

/**
 * 외주 종료 원클릭 회수(Zero-Residue Offboarding).
 * 대상 계정의 모든 시트 리스·세션 토큰·오프라인 OPFS 캐시를 일괄 회수하고 SHA-256 서명 영수증을 발급한다.
 */
export function executeZeroResidueOffboarding(
  params: ExecuteOffboardingParams,
): OffboardingExecutionResult {
  const { leases, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    return failOffboarding("invalid-server-time", "유효한 서버 권위 시각(serverNowMs) 없이는 회수를 실행할 수 없다.", leases);
  }
  if (!isRoleAllowedAction(params.executedByRole, "execute-offboarding")) {
    return failOffboarding("unauthorized-executor", "외주 권한 원클릭 회수는 총괄 PD(studio-pd) 권한만 실행할 수 있다.", leases);
  }
  const orgId = normalizeNonEmptyText(params.orgId);
  const targetAccountId = normalizeNonEmptyText(params.targetAccountId);
  const executedByAccountId = normalizeNonEmptyText(params.executedByAccountId);
  const reasonKo = normalizeNonEmptyText(params.reasonKo);
  if (!orgId || !targetAccountId || !executedByAccountId || !reasonKo || !isValidOrgRole(params.targetRole)) {
    return failOffboarding("invalid-target", "회수 대상 계정·조직·사유가 비어 있거나 올바르지 않다.", leases);
  }
  if (targetAccountId === executedByAccountId) {
    return failOffboarding("self-revocation-blocked", "실행자 본인의 계정은 원클릭 외주 회수 대상으로 지정할 수 없다.", leases);
  }

  const receiptId = `offboard-${orgId}-${targetAccountId}-${serverNowMs}`;
  const revokedLeaseIds: string[] = [];
  const tokenSet = new Set<string>();
  const opfsKeySet = new Set<string>();

  const updatedLeases = leases.map((lease) => {
    if (lease.orgId !== orgId || lease.accountId !== targetAccountId) return lease;
    revokedLeaseIds.push(lease.leaseId);
    for (const token of lease.sessionTokenIds) tokenSet.add(token);
    for (const cacheKey of lease.offlineOpfsCacheKeys) opfsKeySet.add(cacheKey);
    return {
      ...lease,
      status: "revoked" as const,
      revokedAtMs: serverNowMs,
      revocationReceiptId: receiptId,
    };
  });

  const residualActiveLeases = updatedLeases.filter(
    (lease) => lease.orgId === orgId && lease.accountId === targetAccountId && lease.status === "active",
  ).length;

  const unsignedReceipt: Omit<OffboardingRevocationReceipt, "signatureHash"> = {
    receiptId,
    orgId,
    targetAccountId,
    targetRole: params.targetRole,
    executedByAccountId,
    executedByRole: params.executedByRole,
    reasonKo,
    revokedAtMs: serverNowMs,
    revokedLeaseIds: revokedLeaseIds.sort(),
    invalidatedSessionTokenIds: Array.from(tokenSet).sort(),
    purgedOfflineOpfsCacheKeys: Array.from(opfsKeySet).sort(),
    offlineLeaseExpiryFloorMs: serverNowMs,
    residualActiveLeases,
    previousReceiptHash: params.previousReceiptHash ?? GENESIS_LEDGER_HASH,
  };

  const signatureHash = computeOrgLedgerSha256(
    "toonstudio.org.offboarding.receipt.v1",
    buildOffboardingSignaturePayload(unsignedReceipt),
  );

  return { ok: true, receipt: { ...unsignedReceipt, signatureHash }, updatedLeases };
}

/** 외주 회수 영수증의 SHA-256 서명 및 잔류 리스 0건 불변 조건을 검증한다. */
export function verifyOffboardingReceiptSignature(receipt: OffboardingRevocationReceipt): boolean {
  if (!isValidSha256Digest(receipt.signatureHash) || receipt.residualActiveLeases !== 0) {
    return false;
  }
  const { signatureHash, ...unsigned } = receipt;
  const expected = computeOrgLedgerSha256(
    "toonstudio.org.offboarding.receipt.v1",
    buildOffboardingSignaturePayload(unsigned),
  );
  return signatureHash === expected;
}
