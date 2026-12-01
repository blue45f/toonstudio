/**
 * 마스터 3D 프리팹 라이브 링크(`resolvePrefabLiveLinkPlan`) 및
 * 에셋 계보 · 2차 사업화 정산 원장(SHA-256 해시 체인 검증 포함).
 */

import {
  computeOrgLedgerSha256,
  GENESIS_LEDGER_HASH,
  isFiniteNumber,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  type AssetLineageChannel,
  type AssetLineageRecord,
  type OrgPrefabVersion,
  type PrefabEpisodeReference,
  type PrefabLiveLinkDecision,
  type PrefabLiveLinkPlan,
  type Sha256Digest,
} from "./org-universe-vault-types";

export interface AppendLineageRecordInput {
  readonly recordId: string;
  readonly orgId: string;
  readonly assetId: string;
  readonly assetName: string;
  readonly creatorAccountId: string;
  readonly creatorName: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeId?: string;
  readonly channel: AssetLineageChannel;
  readonly usageCount: number;
  readonly contributionWeight: number;
  readonly revenuePoolKrw: number;
}

export interface LineageChainVerification {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly brokenIndex: number | null;
  readonly reasonKo: string;
}

export interface LineageSettlementRow {
  readonly creatorAccountId: string;
  readonly creatorName: string;
  readonly totalUsageCount: number;
  readonly weightedScore: number;
  readonly shareRatio: number;
  readonly allocatedKrw: number;
}

export interface LineageAssetSummary {
  readonly assetId: string;
  readonly assetName: string;
  readonly totalUsageCount: number;
  readonly titleCount: number;
  readonly channelUsage: Readonly<Record<AssetLineageChannel, number>>;
  readonly totalRevenueKrw: number;
}

export interface OrgAssetLineageReport {
  readonly settlementStatus: "verified" | "blocked-tampered-ledger";
  readonly totalRecords: number;
  readonly totalUsageCount: number;
  readonly totalRevenueKrw: number;
  readonly channelTotals: Readonly<Record<AssetLineageChannel, number>>;
  readonly assetSummaries: readonly LineageAssetSummary[];
  readonly settlementRows: readonly LineageSettlementRow[];
  readonly chainVerification: LineageChainVerification;
  readonly ledgerHeadHash: Sha256Digest;
  readonly evaluatedAtMs: number;
  readonly reportHash: Sha256Digest;
}

/**
 * 마스터 3D 프리팹 버전 업데이트(`v1.4 -> v1.5`) 시 참조 회차별 라이브 링크 정책을 판정한다.
 * 출고 완료·출고 잠금 회차는 화면 일관성을 위해 항상 `pin-current-version`으로 보호한다.
 */
export function resolvePrefabLiveLinkPlan(params: {
  readonly prefabVersion: OrgPrefabVersion;
  readonly references: readonly PrefabEpisodeReference[];
  readonly serverNowMs: number;
}): PrefabLiveLinkPlan {
  const { prefabVersion, references, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("프리팹 라이브 링크 판정에는 유효한 서버 권위 시각이 필요하다.");
  }

  const decisions: PrefabLiveLinkDecision[] = references.map((ref) => {
    if (!isSafePositiveInt(ref.episodeNumber) || !isSafeNonNegativeInt(ref.referencedCutCount)) {
      throw new RangeError(`회차(${ref.episodeId}) 번호 또는 컷 수가 유효한 안전 정수가 아니다.`);
    }
    if (ref.pinnedVersion === prefabVersion.latestVersion) {
      return {
        episodeId: ref.episodeId,
        titleId: ref.titleId,
        titleName: ref.titleName,
        episodeNumber: ref.episodeNumber,
        fromVersion: ref.pinnedVersion,
        toVersion: prefabVersion.latestVersion,
        action: "pin-current-version",
        reasonKo: `이미 최신 버전(${prefabVersion.latestVersion})을 참조 중이다.`,
      };
    }
    if (ref.episodeStatus === "published" || ref.episodeStatus === "locked-for-publish") {
      return {
        episodeId: ref.episodeId,
        titleId: ref.titleId,
        titleName: ref.titleName,
        episodeNumber: ref.episodeNumber,
        fromVersion: ref.pinnedVersion,
        toVersion: ref.pinnedVersion,
        action: "pin-current-version",
        reasonKo: "출고 완료 또는 출고 잠금 회차는 기존 화면 보존을 위해 현재 버전에 고정한다.",
      };
    }
    if (ref.policyOverride === "force-pin") {
      return {
        episodeId: ref.episodeId,
        titleId: ref.titleId,
        titleName: ref.titleName,
        episodeNumber: ref.episodeNumber,
        fromVersion: ref.pinnedVersion,
        toVersion: ref.pinnedVersion,
        action: "pin-current-version",
        reasonKo: "담당자 고정 정책(force-pin)으로 현재 버전을 유지한다.",
      };
    }
    if (
      prefabVersion.changeSeverity === "breaking-rig-topology" &&
      ref.policyOverride !== "force-upgrade"
    ) {
      return {
        episodeId: ref.episodeId,
        titleId: ref.titleId,
        titleName: ref.titleName,
        episodeNumber: ref.episodeNumber,
        fromVersion: ref.pinnedVersion,
        toVersion: ref.pinnedVersion,
        action: "pin-current-version",
        reasonKo: "리깅·토폴로지 구조 변경 버전이므로 담당자 수동 검토 전까지 현재 버전에 고정한다.",
      };
    }
    return {
      episodeId: ref.episodeId,
      titleId: ref.titleId,
      titleName: ref.titleName,
      episodeNumber: ref.episodeNumber,
      fromVersion: ref.pinnedVersion,
      toVersion: prefabVersion.latestVersion,
      action: "upgrade-to-latest",
      reasonKo: `제작 중 회차(${ref.referencedCutCount}컷)에 ${prefabVersion.latestVersion} 라이브 링크 자동 반영.`,
    };
  });

  const upgradeCount = decisions.filter((item) => item.action === "upgrade-to-latest").length;
  const pinnedCount = decisions.length - upgradeCount;

  return {
    prefabId: prefabVersion.prefabId,
    prefabName: prefabVersion.name,
    fromVersion: prefabVersion.previousVersion,
    toVersion: prefabVersion.latestVersion,
    upgradeCount,
    pinnedCount,
    decisions,
    evaluatedAtMs: serverNowMs,
    planHash: computeOrgLedgerSha256("toonstudio.org.prefab-livelink.v1", {
      prefabId: prefabVersion.prefabId,
      latestVersion: prefabVersion.latestVersion,
      decisions,
      evaluatedAtMs: serverNowMs,
    }),
  };
}

function buildLineageRecordHashPayload(
  record: Omit<AssetLineageRecord, "recordHash">,
): Record<string, unknown> {
  return {
    recordId: record.recordId,
    orgId: record.orgId,
    assetId: record.assetId,
    assetName: record.assetName,
    creatorAccountId: record.creatorAccountId,
    creatorName: record.creatorName,
    titleId: record.titleId,
    titleName: record.titleName,
    episodeId: record.episodeId ?? null,
    channel: record.channel,
    usageCount: record.usageCount,
    contributionWeight: record.contributionWeight,
    revenuePoolKrw: record.revenuePoolKrw,
    recordedAtMs: record.recordedAtMs,
    previousHash: record.previousHash,
  };
}

/** 에셋 계보 원장에 SHA-256 해시 체인 레코드를 불변 추가한다. */
export function appendAssetLineageRecord(
  existingRecords: readonly AssetLineageRecord[],
  input: AppendLineageRecordInput,
  serverNowMs: number,
): readonly AssetLineageRecord[] {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("계보 원장 기록에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (!isSafePositiveInt(input.usageCount)) {
    throw new RangeError("에셋 사용 횟수(usageCount)는 1 이상의 안전한 정수여야 한다.");
  }
  if (!isFiniteNumber(input.contributionWeight) || input.contributionWeight <= 0 || input.contributionWeight > 100) {
    throw new RangeError("기여도 가중치(contributionWeight)는 0 초과 100 이하의 유한한 숫자여야 한다.");
  }
  if (!isSafeNonNegativeInt(input.revenuePoolKrw)) {
    throw new RangeError("정산 대상 매출액(revenuePoolKrw)은 0 이상의 안전한 정수여야 한다.");
  }

  const previousHash =
    existingRecords.length > 0
      ? existingRecords[existingRecords.length - 1].recordHash
      : GENESIS_LEDGER_HASH;

  const unsigned: Omit<AssetLineageRecord, "recordHash"> = {
    recordId: input.recordId.trim(),
    orgId: input.orgId.trim(),
    assetId: input.assetId.trim(),
    assetName: input.assetName.trim(),
    creatorAccountId: input.creatorAccountId.trim(),
    creatorName: input.creatorName.trim(),
    titleId: input.titleId.trim(),
    titleName: input.titleName.trim(),
    episodeId: input.episodeId?.trim(),
    channel: input.channel,
    usageCount: input.usageCount,
    contributionWeight: input.contributionWeight,
    revenuePoolKrw: input.revenuePoolKrw,
    recordedAtMs: serverNowMs,
    previousHash,
  };

  const recordHash = computeOrgLedgerSha256(
    "toonstudio.org.lineage.record.v1",
    buildLineageRecordHashPayload(unsigned),
  );
  return [...existingRecords, { ...unsigned, recordHash }];
}

/** 에셋 계보 원장의 전체 SHA-256 해시 체인 무결성을 검증한다. */
export function verifyAssetLineageChain(
  records: readonly AssetLineageRecord[],
): LineageChainVerification {
  let expectedPrev: Sha256Digest = GENESIS_LEDGER_HASH;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record.previousHash !== expectedPrev) {
      return {
        valid: false,
        checkedCount: index + 1,
        brokenIndex: index,
        reasonKo: `${index + 1}번째 원장(${record.recordId})의 이전 해시 연결이 깨졌다.`,
      };
    }
    if (
      !isSafePositiveInt(record.usageCount) ||
      !isFiniteNumber(record.contributionWeight) ||
      record.contributionWeight <= 0 ||
      !isSafeNonNegativeInt(record.revenuePoolKrw) ||
      !isSafePositiveTimestampMs(record.recordedAtMs)
    ) {
      return {
        valid: false,
        checkedCount: index + 1,
        brokenIndex: index,
        reasonKo: `${index + 1}번째 원장(${record.recordId})의 수치 또는 시각 필드가 손상되었다.`,
      };
    }
    const { recordHash, ...unsigned } = record;
    const recomputed = computeOrgLedgerSha256(
      "toonstudio.org.lineage.record.v1",
      buildLineageRecordHashPayload(unsigned),
    );
    if (recordHash !== recomputed) {
      return {
        valid: false,
        checkedCount: index + 1,
        brokenIndex: index,
        reasonKo: `${index + 1}번째 원장(${record.recordId})의 SHA-256 다이제스트 위변조가 감지되었다.`,
      };
    }
    expectedPrev = recordHash;
  }

  return {
    valid: true,
    checkedCount: records.length,
    brokenIndex: null,
    reasonKo: `총 ${records.length}건의 원장 SHA-256 해시 체인이 무결하다.`,
  };
}

/** 작품·회차·단행본·굿즈·영상별 공유 에셋 사용량 및 2차 사업화 정산 분배표를 산출한다. */
export function buildOrgAssetLineageReport(
  records: readonly AssetLineageRecord[],
  serverNowMs: number,
): OrgAssetLineageReport {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("계보 정산 리포트 산출에는 유효한 서버 권위 시각이 필요하다.");
  }
  const chainVerification = verifyAssetLineageChain(records);
  const channelTotals: Record<AssetLineageChannel, number> = {
    episode: 0,
    "print-volume": 0,
    merchandise: 0,
    "video-adaptation": 0,
  };

  const assetMap = new Map<
    string,
    {
      assetName: string;
      totalUsageCount: number;
      titleIds: Set<string>;
      channelUsage: Record<AssetLineageChannel, number>;
      totalRevenueKrw: number;
    }
  >();
  const creatorMap = new Map<
    string,
    { creatorName: string; totalUsageCount: number; weightedScore: number }
  >();

  let totalUsageCount = 0;
  let totalRevenueKrw = 0;

  for (const record of records) {
    totalUsageCount += record.usageCount;
    totalRevenueKrw += record.revenuePoolKrw;
    channelTotals[record.channel] += record.usageCount;

    const assetEntry = assetMap.get(record.assetId) ?? {
      assetName: record.assetName,
      totalUsageCount: 0,
      titleIds: new Set<string>(),
      channelUsage: { episode: 0, "print-volume": 0, merchandise: 0, "video-adaptation": 0 },
      totalRevenueKrw: 0,
    };
    assetEntry.totalUsageCount += record.usageCount;
    assetEntry.titleIds.add(record.titleId);
    assetEntry.channelUsage[record.channel] += record.usageCount;
    assetEntry.totalRevenueKrw += record.revenuePoolKrw;
    assetMap.set(record.assetId, assetEntry);

    const creatorEntry = creatorMap.get(record.creatorAccountId) ?? {
      creatorName: record.creatorName,
      totalUsageCount: 0,
      weightedScore: 0,
    };
    creatorEntry.totalUsageCount += record.usageCount;
    creatorEntry.weightedScore += record.usageCount * record.contributionWeight;
    creatorMap.set(record.creatorAccountId, creatorEntry);
  }

  const assetSummaries: LineageAssetSummary[] = Array.from(assetMap.entries())
    .map(([assetId, item]) => ({
      assetId,
      assetName: item.assetName,
      totalUsageCount: item.totalUsageCount,
      titleCount: item.titleIds.size,
      channelUsage: item.channelUsage,
      totalRevenueKrw: item.totalRevenueKrw,
    }))
    .sort((left, right) => right.totalUsageCount - left.totalUsageCount);

  const totalWeightedScore = Array.from(creatorMap.values()).reduce(
    (sum, item) => sum + item.weightedScore,
    0,
  );
  const rawCreators = Array.from(creatorMap.entries())
    .map(([creatorAccountId, item]) => {
      const shareRatio = totalWeightedScore > 0 ? item.weightedScore / totalWeightedScore : 0;
      const exactKrw = totalRevenueKrw * shareRatio;
      const floorKrw = Math.floor(exactKrw);
      return {
        creatorAccountId,
        creatorName: item.creatorName,
        totalUsageCount: item.totalUsageCount,
        weightedScore: Number(item.weightedScore.toFixed(2)),
        shareRatio: Number(shareRatio.toFixed(4)),
        floorKrw,
        remainder: exactKrw - floorKrw,
      };
    })
    .sort((left, right) => right.weightedScore - left.weightedScore);

  let remainingKrw =
    totalRevenueKrw - rawCreators.reduce((sum, item) => sum + item.floorKrw, 0);
  const byRemainder = [...rawCreators].sort((left, right) => right.remainder - left.remainder);
  const bonusMap = new Map<string, number>();
  for (const row of byRemainder) {
    if (remainingKrw <= 0) break;
    bonusMap.set(row.creatorAccountId, (bonusMap.get(row.creatorAccountId) ?? 0) + 1);
    remainingKrw -= 1;
  }

  const settlementRows: LineageSettlementRow[] = rawCreators.map((row) => ({
    creatorAccountId: row.creatorAccountId,
    creatorName: row.creatorName,
    totalUsageCount: row.totalUsageCount,
    weightedScore: row.weightedScore,
    shareRatio: row.shareRatio,
    allocatedKrw: row.floorKrw + (bonusMap.get(row.creatorAccountId) ?? 0),
  }));

  const ledgerHeadHash =
    records.length > 0 ? records[records.length - 1].recordHash : GENESIS_LEDGER_HASH;
  const settlementStatus = chainVerification.valid ? "verified" : "blocked-tampered-ledger";

  return {
    settlementStatus,
    totalRecords: records.length,
    totalUsageCount,
    totalRevenueKrw,
    channelTotals,
    assetSummaries,
    settlementRows,
    chainVerification,
    ledgerHeadHash,
    evaluatedAtMs: serverNowMs,
    reportHash: computeOrgLedgerSha256("toonstudio.org.lineage.report.v1", {
      settlementStatus,
      ledgerHeadHash,
      totalUsageCount,
      totalRevenueKrw,
      settlementRows,
      evaluatedAtMs: serverNowMs,
    }),
  };
}
