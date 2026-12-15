/**
 * 회사 전용 프라이빗 에셋 금고(Org Asset Vault) · 법인 시트 풀 & Rights BOM 출고 게이트.
 * RBAC·외주 회수(`org-offboarding-and-rbac`)와 프리팹·계보 원장(`org-prefab-and-lineage-ledger`)을 재노출한다.
 */

import {
  computeOrgLedgerSha256,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  ORG_ASSET_VISIBILITIES,
  type CommercialUsageChannel,
  type OrgAssetVaultEntry,
  type OrgSeatLease,
  type Sha256Digest,
} from "./org-universe-vault-types";

export {
  admitOffboardingReceipt,
  evaluateOrgRbacAccess,
  executeZeroResidueOffboarding,
  isRoleAllowedAction,
  ORG_ROLE_ALLOWLIST,
  verifyOffboardingReceiptSignature,
  type ExecuteOffboardingParams,
  type OffboardingExecutionResult,
  type OrgRbacAccessDecision,
  type OrgRbacAccessRequest,
  type RbacReasonCode,
} from "./org-offboarding-and-rbac";

export {
  appendAssetLineageRecord,
  buildOrgAssetLineageReport,
  MAX_LINEAGE_USAGE_COUNT,
  resolvePrefabLiveLinkPlan,
  validateLineageRecord,
  verifyAssetLineageChain,
  type AppendLineageRecordInput,
  type AppendLineageRecordOptions,
  type LineageAssetSummary,
  type LineageChainVerification,
  type LineageSettlementRow,
  type OrgAssetLineageReport,
  type VerifyLineageChainOptions,
} from "./org-prefab-and-lineage-ledger";

export const VAULT_EXPIRY_WARNING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    | "duplicate-vault-asset"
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

function isValidVaultEntryMetadata(entry: OrgAssetVaultEntry): boolean {
  return (
    isSafePositiveInt(entry.totalSeats) &&
    isSafeNonNegativeInt(entry.activeSeatCount) &&
    ORG_ASSET_VISIBILITIES.has(entry.visibility) &&
    (entry.expiresAtMs === null || isSafePositiveTimestampMs(entry.expiresAtMs))
  );
}

/** 만료·시트 초과·권리 누락 시 사내 소유 대체 에셋을 자동 추천한다(미공개 금고 및 손상 메타데이터 제외). */
export function recommendInHouseReplacements(
  blockedAsset: OrgAssetVaultEntry,
  channel: CommercialUsageChannel,
  vaultEntries: readonly OrgAssetVaultEntry[],
  serverNowMs: number,
): readonly InHouseReplacementSuggestion[] {
  const byId = new Map<string, OrgAssetVaultEntry>();
  const duplicateIds = new Set<string>();
  for (const entry of vaultEntries) {
    if (byId.has(entry.assetId)) duplicateIds.add(entry.assetId);
    else byId.set(entry.assetId, entry);
  }

  const suggestions: InHouseReplacementSuggestion[] = [];
  const seen = new Set<string>([blockedAsset.assetId]);

  const isEligible = (candidate: OrgAssetVaultEntry): boolean => {
    if (duplicateIds.has(candidate.assetId)) return false;
    if (candidate.orgId !== blockedAsset.orgId) return false;
    if (candidate.visibility === "unreleased-vault") return false;
    if (!isValidVaultEntryMetadata(candidate)) return false;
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

/** 법인 라이선스 풀 출고 게이트: 중복 ID 차단, `Object.hasOwn` 조회, Rights BOM 기록, 전체 결과 해시 커밋. */
export function evaluateOrgVaultExportGate(
  params: EvaluateOrgVaultExportGateParams,
): OrgVaultExportGateReport {
  const { orgId, referencedAssetIds, channel, vaultEntries, leases, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("출고 게이트 판정에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }

  const entryMap = new Map<string, OrgAssetVaultEntry>();
  const duplicateAssetIds = new Set<string>();
  for (const entry of vaultEntries) {
    if (entry.orgId !== orgId) continue;
    if (entryMap.has(entry.assetId)) duplicateAssetIds.add(entry.assetId);
    else entryMap.set(entry.assetId, entry);
  }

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

  const extraMap = params.requestedAdditionalSeatsByAssetId;
  const items: VaultAssetGateItem[] = [];
  const rightsBomRecords: RightsBomLedgerEntry[] = [];

  for (const assetId of Array.from(new Set(referencedAssetIds))) {
    if (duplicateAssetIds.has(assetId)) {
      items.push({
        assetId,
        assetName: assetId,
        gate: "block",
        code: "duplicate-vault-asset",
        activeSeats: 0,
        totalSeats: 0,
        daysUntilExpiry: null,
        messageKo: `금고 목록에 중복 등록된 에셋 ID(${assetId})가 감지되어 덮어쓰기 우회를 차단했다.`,
        replacements: [],
      });
      continue;
    }

    const entry = entryMap.get(assetId);
    if (!entry) {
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

    const extraSeats =
      extraMap !== undefined && Object.hasOwn(extraMap, assetId) ? extraMap[assetId] : 0;
    if (!isValidVaultEntryMetadata(entry) || !isSafeNonNegativeInt(extraSeats)) {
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
      bomRecordHash: computeOrgLedgerSha256("toonstudio.org.rights-bom.v2", {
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
    reportHash: computeOrgLedgerSha256("toonstudio.org.vault-gate.v2", {
      orgId,
      channel,
      overallGate,
      blockedCount,
      warningCount,
      itemCommitments: items.map((item) => ({
        assetId: item.assetId,
        gate: item.gate,
        code: item.code,
        activeSeats: item.activeSeats,
        totalSeats: item.totalSeats,
      })),
      bomHashes: rightsBomRecords.map((record) => record.bomRecordHash),
      evaluatedAtMs: serverNowMs,
    }),
  };
}
