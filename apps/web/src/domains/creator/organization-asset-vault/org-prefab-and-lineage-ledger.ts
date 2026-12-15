/**
 * 에셋 계보 · 2차 사업화 정산 원장(HMAC-SHA256 해시 체인 · 풀별 BigInt 정산 · Fail-Closed 위변조 차단).
 * 마스터 3D 프리팹 라이브 링크(`resolvePrefabLiveLinkPlan`)는 `./org-prefab-livelink`에서 재노출한다.
 */

import {
  ASSET_LINEAGE_CHANNELS,
  computeOrgLedgerHmacSha256,
  computeOrgLedgerSha256,
  constantTimeEqualString,
  GENESIS_LEDGER_HASH,
  isFiniteNumber,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidChainDigest,
  isValidHmacSha256Digest,
  isValidOrgRole,
  isValidSigningSecret,
  normalizeNonEmptyText,
  verifyOrgLedgerHmacSha256,
  type AssetLineageChannel,
  type AssetLineageRecord,
  type LedgerChainDigest,
  type OrgRole,
  type Sha256Digest,
} from "./org-universe-vault-types";

export { resolvePrefabLiveLinkPlan } from "./org-prefab-livelink";

export const MAX_LINEAGE_USAGE_COUNT = 1_000_000;
const LINEAGE_RECORD_HMAC_DOMAIN = "toonstudio.org.lineage.record.v2";
const LINEAGE_APPEND_ROLES: ReadonlySet<OrgRole> = Object.freeze(
  new Set<OrgRole>(["studio-pd", "canon-steward"]),
);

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

export interface AppendLineageRecordOptions {
  readonly actorAccountId: string;
  readonly actorRole: OrgRole;
  readonly signingSecret: string;
}

export interface VerifyLineageChainOptions {
  readonly signingSecret: string;
  readonly trustedHeadHash: LedgerChainDigest;
  readonly trustedCount: number;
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
  readonly settlementStatus: "verified" | "blocked-tampered-chain";
  readonly totalRecords: number;
  readonly totalUsageCount: number;
  readonly totalRevenueKrw: number;
  readonly channelTotals: Readonly<Record<AssetLineageChannel, number>>;
  readonly assetSummaries: readonly LineageAssetSummary[];
  readonly settlementRows: readonly LineageSettlementRow[];
  readonly chainVerification: LineageChainVerification;
  readonly ledgerHeadHash: LedgerChainDigest;
  readonly evaluatedAtMs: number;
  readonly reportHash: Sha256Digest;
}

function makePoolKey(record: {
  readonly orgId: string;
  readonly titleId: string;
  readonly channel: string;
  readonly episodeId?: string;
}): string {
  return `${record.orgId}\0${record.titleId}\0${record.channel}\0${record.episodeId ?? ""}`;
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
    recordedByAccountId: record.recordedByAccountId,
    recordedByRole: record.recordedByRole,
    previousHash: record.previousHash,
  };
}

/**
 * `append`와 `verify` 양쪽이 공유하는 단일 원장 레코드 검증기.
 * 가중치 상한, 사용 횟수 상한, 채널 Allowlist, 단일 조직, 고유 recordId, 풀 금액 일관성을 강제한다.
 */
export function validateLineageRecord(
  record: unknown,
  context: {
    readonly expectedOrgId: string | null;
    readonly seenRecordIds: ReadonlySet<string>;
    readonly poolAmountsByKey: ReadonlyMap<string, number>;
  },
): string | null {
  if (record === null || typeof record !== "object") return "계보 레코드 객체가 올바르지 않다.";
  const item = record as Partial<AssetLineageRecord>;

  const recordId = normalizeNonEmptyText(item.recordId);
  const orgId = normalizeNonEmptyText(item.orgId);
  const assetId = normalizeNonEmptyText(item.assetId);
  const assetName = normalizeNonEmptyText(item.assetName);
  const creatorAccountId = normalizeNonEmptyText(item.creatorAccountId);
  const creatorName = normalizeNonEmptyText(item.creatorName);
  const titleId = normalizeNonEmptyText(item.titleId);
  const titleName = normalizeNonEmptyText(item.titleName);
  const recordedByAccountId = normalizeNonEmptyText(item.recordedByAccountId);

  if (
    !recordId || !orgId || !assetId || !assetName ||
    !creatorAccountId || !creatorName || !titleId || !titleName || !recordedByAccountId
  ) {
    return "계보 레코드의 필수 식별자 또는 이름 필드가 비어 있다.";
  }
  if (item.episodeId !== undefined && normalizeNonEmptyText(item.episodeId) === null) {
    return `${recordId}: 회차 ID(episodeId)가 공백 문자열이다.`;
  }
  if (typeof item.channel !== "string" || !ASSET_LINEAGE_CHANNELS.has(item.channel)) {
    return `${recordId}: 허용되지 않은 정산 채널(channel) 값이다.`;
  }
  if (!isSafePositiveInt(item.usageCount) || item.usageCount > MAX_LINEAGE_USAGE_COUNT) {
    return `${recordId}: 에셋 사용 횟수는 1~${MAX_LINEAGE_USAGE_COUNT} 범위의 안전한 정수여야 한다.`;
  }
  if (!isFiniteNumber(item.contributionWeight) || item.contributionWeight <= 0 || item.contributionWeight > 100) {
    return `${recordId}: 기여도 가중치는 0 초과 100 이하의 유한한 숫자여야 한다.`;
  }
  if (!isSafeNonNegativeInt(item.revenuePoolKrw)) {
    return `${recordId}: 정산 풀 매출액은 0 이상의 안전한 정수여야 한다.`;
  }
  if (!isSafePositiveTimestampMs(item.recordedAtMs)) {
    return `${recordId}: 기록 시각(recordedAtMs)이 유효한 서버 타임스탬프가 아니다.`;
  }
  if (!isValidOrgRole(item.recordedByRole) || !LINEAGE_APPEND_ROLES.has(item.recordedByRole)) {
    return `${recordId}: 계보 원장 기록 권한이 없는 역할(${String(item.recordedByRole)})이다.`;
  }
  if (context.expectedOrgId !== null && orgId !== context.expectedOrgId) {
    return `${recordId}: 단일 조직(${context.expectedOrgId}) 원장에 타 조직(${orgId}) 레코드를 섞을 수 없다.`;
  }
  if (context.seenRecordIds.has(recordId)) {
    return `${recordId}: 중복된 레코드 ID는 원장에 기록할 수 없다.`;
  }

  const poolKey = makePoolKey({
    orgId,
    titleId,
    channel: item.channel,
    episodeId: item.episodeId,
  });
  const existingPoolAmount = context.poolAmountsByKey.get(poolKey);
  if (existingPoolAmount !== undefined && existingPoolAmount !== item.revenuePoolKrw) {
    return `${recordId}: 동일 정산 풀(${titleId}/${item.channel})에 상충하는 매출 풀 금액이 기록되었다.`;
  }
  return null;
}

/** 인가된 역할(`studio-pd`·`canon-steward`)과 서버 HMAC 키로 계보 원장 레코드를 불변 추가한다. */
export function appendAssetLineageRecord(
  existingRecords: readonly AssetLineageRecord[],
  input: AppendLineageRecordInput,
  serverNowMs: number,
  options: AppendLineageRecordOptions,
): readonly AssetLineageRecord[] {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("계보 원장 기록에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (!isValidSigningSecret(options.signingSecret)) {
    throw new Error("계보 원장 서명에는 유효한 HMAC 비밀 키가 필요하다.");
  }
  const actorAccountId = normalizeNonEmptyText(options.actorAccountId);
  if (!actorAccountId || !isValidOrgRole(options.actorRole) || !LINEAGE_APPEND_ROLES.has(options.actorRole)) {
    throw new Error("계보 원장 기록은 총괄 PD(studio-pd) 또는 세계관 관리자(canon-steward)만 수행할 수 있다.");
  }

  const seenRecordIds = new Set<string>();
  const poolAmountsByKey = new Map<string, number>();
  let expectedOrgId: string | null = null;
  for (const existing of existingRecords) {
    if (expectedOrgId === null) expectedOrgId = existing.orgId;
    seenRecordIds.add(existing.recordId);
    const key = makePoolKey(existing);
    if (!poolAmountsByKey.has(key)) poolAmountsByKey.set(key, existing.revenuePoolKrw);
  }

  const previousHash: LedgerChainDigest =
    existingRecords.length > 0
      ? existingRecords[existingRecords.length - 1].recordHash
      : GENESIS_LEDGER_HASH;

  const unsigned: Omit<AssetLineageRecord, "recordHash"> = {
    recordId: typeof input.recordId === "string" ? input.recordId.trim() : "",
    orgId: typeof input.orgId === "string" ? input.orgId.trim() : "",
    assetId: typeof input.assetId === "string" ? input.assetId.trim() : "",
    assetName: typeof input.assetName === "string" ? input.assetName.trim() : "",
    creatorAccountId: typeof input.creatorAccountId === "string" ? input.creatorAccountId.trim() : "",
    creatorName: typeof input.creatorName === "string" ? input.creatorName.trim() : "",
    titleId: typeof input.titleId === "string" ? input.titleId.trim() : "",
    titleName: typeof input.titleName === "string" ? input.titleName.trim() : "",
    episodeId: input.episodeId !== undefined ? input.episodeId.trim() : undefined,
    channel: input.channel,
    usageCount: input.usageCount,
    contributionWeight: input.contributionWeight,
    revenuePoolKrw: input.revenuePoolKrw,
    recordedAtMs: serverNowMs,
    recordedByAccountId: actorAccountId,
    recordedByRole: options.actorRole,
    previousHash,
  };

  const err = validateLineageRecord(unsigned, { expectedOrgId, seenRecordIds, poolAmountsByKey });
  if (err) throw new RangeError(err);

  const recordHash = computeOrgLedgerHmacSha256(
    options.signingSecret,
    LINEAGE_RECORD_HMAC_DOMAIN,
    buildLineageRecordHashPayload(unsigned),
  );
  return [...existingRecords, { ...unsigned, recordHash }];
}

/** 에셋 계보 원장의 HMAC-SHA256 체인·신뢰 헤드 해시·레코드 개수 무결성을 Fail-Closed 검증한다. */
export function verifyAssetLineageChain(
  records: readonly AssetLineageRecord[],
  options: VerifyLineageChainOptions,
): LineageChainVerification {
  try {
    if (!Array.isArray(records)) {
      return { valid: false, checkedCount: 0, brokenIndex: 0, reasonKo: "원장 레코드 배열 형식이 올바르지 않다." };
    }
    if (!isValidSigningSecret(options.signingSecret)) {
      return { valid: false, checkedCount: 0, brokenIndex: 0, reasonKo: "유효한 HMAC 검증 키가 없어 원장을 검증할 수 없다." };
    }
    if (!isValidChainDigest(options.trustedHeadHash) || !isSafeNonNegativeInt(options.trustedCount)) {
      return { valid: false, checkedCount: 0, brokenIndex: 0, reasonKo: "신뢰 체인 헤드 또는 기대 레코드 건수가 유효하지 않다." };
    }
    if (records.length !== options.trustedCount) {
      return {
        valid: false,
        checkedCount: records.length,
        brokenIndex: Math.min(records.length, options.trustedCount),
        reasonKo: `원장 건수(${records.length})가 신뢰 기준(${options.trustedCount})과 불일치해 절단·삽입을 차단했다.`,
      };
    }

    const seenRecordIds = new Set<string>();
    const poolAmountsByKey = new Map<string, number>();
    let expectedOrgId: string | null = null;
    let expectedPrev: LedgerChainDigest = GENESIS_LEDGER_HASH;

    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!isValidChainDigest(record?.previousHash) || !constantTimeEqualString(record.previousHash, expectedPrev)) {
        return {
          valid: false,
          checkedCount: index + 1,
          brokenIndex: index,
          reasonKo: `${index + 1}번째 원장(${String(record?.recordId)})의 이전 해시 연결이 깨졌다.`,
        };
      }
      const validationErr = validateLineageRecord(record, { expectedOrgId, seenRecordIds, poolAmountsByKey });
      if (validationErr) {
        return {
          valid: false,
          checkedCount: index + 1,
          brokenIndex: index,
          reasonKo: `${index + 1}번째 원장 검증 실패: ${validationErr}`,
        };
      }
      if (!isValidHmacSha256Digest(record.recordHash)) {
        return {
          valid: false,
          checkedCount: index + 1,
          brokenIndex: index,
          reasonKo: `${index + 1}번째 원장(${record.recordId})의 HMAC 서명 형식이 유효하지 않다.`,
        };
      }
      const { recordHash, ...unsigned } = record;
      if (
        !verifyOrgLedgerHmacSha256(
          options.signingSecret,
          LINEAGE_RECORD_HMAC_DOMAIN,
          buildLineageRecordHashPayload(unsigned),
          recordHash,
        )
      ) {
        return {
          valid: false,
          checkedCount: index + 1,
          brokenIndex: index,
          reasonKo: `${index + 1}번째 원장(${record.recordId})의 HMAC-SHA256 서명 위변조가 감지되었다.`,
        };
      }
      if (expectedOrgId === null) expectedOrgId = record.orgId;
      seenRecordIds.add(record.recordId);
      const poolKey = makePoolKey(record);
      if (!poolAmountsByKey.has(poolKey)) poolAmountsByKey.set(poolKey, record.revenuePoolKrw);
      expectedPrev = recordHash;
    }

    const actualHead: LedgerChainDigest =
      records.length > 0 ? records[records.length - 1].recordHash : GENESIS_LEDGER_HASH;
    if (!constantTimeEqualString(actualHead, options.trustedHeadHash)) {
      return {
        valid: false,
        checkedCount: records.length,
        brokenIndex: records.length > 0 ? records.length - 1 : 0,
        reasonKo: "원장 최종 헤드 해시가 신뢰 기준(trustedHeadHash)과 일치하지 않는다.",
      };
    }
    return {
      valid: true,
      checkedCount: records.length,
      brokenIndex: null,
      reasonKo: `총 ${records.length}건의 원장 HMAC-SHA256 체인 및 신뢰 헤드가 무결하다.`,
    };
  } catch {
    return { valid: false, checkedCount: 0, brokenIndex: 0, reasonKo: "원장 검증 중 비정상 입력이 감지되어 차단했다." };
  }
}

function buildBlockedLineageReport(
  records: readonly AssetLineageRecord[],
  chainVerification: LineageChainVerification,
  serverNowMs: number,
): OrgAssetLineageReport {
  return {
    settlementStatus: "blocked-tampered-chain",
    totalRecords: Array.isArray(records) ? records.length : 0,
    totalUsageCount: 0,
    totalRevenueKrw: 0,
    channelTotals: { episode: 0, "print-volume": 0, merchandise: 0, "video-adaptation": 0 },
    assetSummaries: [],
    settlementRows: [],
    chainVerification,
    ledgerHeadHash: GENESIS_LEDGER_HASH,
    evaluatedAtMs: serverNowMs,
    reportHash: computeOrgLedgerSha256("toonstudio.org.lineage.report.blocked.v2", {
      settlementStatus: "blocked-tampered-chain",
      brokenIndex: chainVerification.brokenIndex,
      reasonKo: chainVerification.reasonKo,
      evaluatedAtMs: serverNowMs,
    }),
  };
}

/**
 * 작품·회차·단행본·굿즈·영상별 공유 에셋 사용량 및 2차 사업화 정산 분배표를 산출한다.
 * - 체인 검증 실패 시 즉시 0원/빈 분배표의 `blocked-tampered-chain`을 반환한다(예외·지급액 노출 0건).
 * - 고유 정산 풀 `(orgId, titleId, channel, episodeId)` 단위로 BigInt 정밀 배분해 이중 집계와 풀 탈취를 원천 차단한다.
 */
export function buildOrgAssetLineageReport(
  records: readonly AssetLineageRecord[],
  serverNowMs: number,
  verifyOptions: VerifyLineageChainOptions,
): OrgAssetLineageReport {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("계보 정산 리포트 산출에는 유효한 서버 권위 시각이 필요하다.");
  }
  const chainVerification = verifyAssetLineageChain(records, verifyOptions);
  if (!chainVerification.valid) {
    return buildBlockedLineageReport(records, chainVerification, serverNowMs);
  }

  const ZERO = BigInt(0);
  const ONE = BigInt(1);
  const channelTotals: Record<AssetLineageChannel, number> = {
    episode: 0,
    "print-volume": 0,
    merchandise: 0,
    "video-adaptation": 0,
  };

  interface PoolBucket {
    readonly poolKrwBig: bigint;
    readonly creatorScores: Map<string, { creatorName: string; scoreBig: bigint }>;
    readonly assetIds: Set<string>;
  }
  const poolBuckets = new Map<string, PoolBucket>();
  const assetMap = new Map<
    string,
    {
      assetName: string;
      totalUsageCount: number;
      titleIds: Set<string>;
      channelUsage: Record<AssetLineageChannel, number>;
      poolKeys: Set<string>;
    }
  >();
  const creatorTotals = new Map<
    string,
    { creatorName: string; totalUsageCount: number; weightedScoreBig: bigint; allocatedKrwBig: bigint }
  >();

  let totalUsageBig = ZERO;
  for (const record of records) {
    const usageBig = BigInt(record.usageCount);
    const weightBpsBig = BigInt(Math.max(1, Math.round(record.contributionWeight * 100)));
    const recordScoreBig = usageBig * weightBpsBig;
    totalUsageBig += usageBig;
    channelTotals[record.channel] += record.usageCount;

    const poolKey = makePoolKey(record);
    let bucket = poolBuckets.get(poolKey);
    if (!bucket) {
      bucket = {
        poolKrwBig: BigInt(record.revenuePoolKrw),
        creatorScores: new Map(),
        assetIds: new Set(),
      };
      poolBuckets.set(poolKey, bucket);
    }
    bucket.assetIds.add(record.assetId);
    const poolCreator = bucket.creatorScores.get(record.creatorAccountId) ?? {
      creatorName: record.creatorName,
      scoreBig: ZERO,
    };
    poolCreator.scoreBig += recordScoreBig;
    bucket.creatorScores.set(record.creatorAccountId, poolCreator);

    const assetEntry = assetMap.get(record.assetId) ?? {
      assetName: record.assetName,
      totalUsageCount: 0,
      titleIds: new Set<string>(),
      channelUsage: { episode: 0, "print-volume": 0, merchandise: 0, "video-adaptation": 0 },
      poolKeys: new Set<string>(),
    };
    assetEntry.totalUsageCount += record.usageCount;
    assetEntry.titleIds.add(record.titleId);
    assetEntry.channelUsage[record.channel] += record.usageCount;
    assetEntry.poolKeys.add(poolKey);
    assetMap.set(record.assetId, assetEntry);

    const creatorEntry = creatorTotals.get(record.creatorAccountId) ?? {
      creatorName: record.creatorName,
      totalUsageCount: 0,
      weightedScoreBig: ZERO,
      allocatedKrwBig: ZERO,
    };
    creatorEntry.totalUsageCount += record.usageCount;
    creatorEntry.weightedScoreBig += recordScoreBig;
    creatorTotals.set(record.creatorAccountId, creatorEntry);
  }

  let totalRevenueKrwBig = ZERO;
  for (const bucket of poolBuckets.values()) {
    totalRevenueKrwBig += bucket.poolKrwBig;
    let poolScoreSum = ZERO;
    for (const c of bucket.creatorScores.values()) poolScoreSum += c.scoreBig;
    if (poolScoreSum === ZERO) continue;

    const parts = Array.from(bucket.creatorScores.entries()).map(([creatorAccountId, info]) => {
      const numerator = bucket.poolKrwBig * info.scoreBig;
      const floorBig = numerator / poolScoreSum;
      const remBig = numerator % poolScoreSum;
      return { creatorAccountId, floorBig, remBig };
    });

    let allocatedInPool = ZERO;
    for (const p of parts) allocatedInPool += p.floorBig;
    let remainingBig = bucket.poolKrwBig - allocatedInPool;

    const sortedByRem = [...parts].sort((left, right) => {
      if (left.remBig !== right.remBig) return right.remBig > left.remBig ? 1 : -1;
      return left.creatorAccountId < right.creatorAccountId ? -1 : 1;
    });
    const bonusSet = new Set<string>();
    for (const p of sortedByRem) {
      if (remainingBig <= ZERO) break;
      bonusSet.add(p.creatorAccountId);
      remainingBig -= ONE;
    }

    let verifiedPoolSum = ZERO;
    for (const p of parts) {
      const finalShare = p.floorBig + (bonusSet.has(p.creatorAccountId) ? ONE : ZERO);
      verifiedPoolSum += finalShare;
      const target = creatorTotals.get(p.creatorAccountId);
      if (target) target.allocatedKrwBig += finalShare;
    }
    if (verifiedPoolSum !== bucket.poolKrwBig) {
      return buildBlockedLineageReport(
        records,
        { valid: false, checkedCount: records.length, brokenIndex: null, reasonKo: "정산 풀 정수 보존 불변식 검증 실패." },
        serverNowMs,
      );
    }
  }

  const maxSafeBig = BigInt(Number.MAX_SAFE_INTEGER);
  if (totalRevenueKrwBig > maxSafeBig || totalUsageBig > maxSafeBig) {
    return buildBlockedLineageReport(
      records,
      { valid: false, checkedCount: records.length, brokenIndex: null, reasonKo: "합계 수치가 안전 정수 범위를 초과해 차단했다." },
      serverNowMs,
    );
  }

  const totalRevenueKrw = Number(totalRevenueKrwBig);
  const totalUsageCount = Number(totalUsageBig);
  const assetSummaries: LineageAssetSummary[] = Array.from(assetMap.entries())
    .map(([assetId, item]) => {
      let assetRevBig = ZERO;
      for (const pk of item.poolKeys) assetRevBig += poolBuckets.get(pk)?.poolKrwBig ?? ZERO;
      return {
        assetId,
        assetName: item.assetName,
        totalUsageCount: item.totalUsageCount,
        titleCount: item.titleIds.size,
        channelUsage: item.channelUsage,
        totalRevenueKrw: Number(assetRevBig),
      };
    })
    .sort((left, right) => right.totalUsageCount - left.totalUsageCount);

  let grandAllocatedBig = ZERO;
  for (const row of creatorTotals.values()) grandAllocatedBig += row.allocatedKrwBig;
  if (grandAllocatedBig !== totalRevenueKrwBig) {
    return buildBlockedLineageReport(
      records,
      { valid: false, checkedCount: records.length, brokenIndex: null, reasonKo: "총 정산액 보존 검증 실패." },
      serverNowMs,
    );
  }

  const settlementRows: LineageSettlementRow[] = Array.from(creatorTotals.entries())
    .map(([creatorAccountId, row]) => {
      const shareRatio =
        totalRevenueKrwBig > ZERO
          ? Number((row.allocatedKrwBig * BigInt(10000)) / totalRevenueKrwBig) / 10000
          : 0;
      return {
        creatorAccountId,
        creatorName: row.creatorName,
        totalUsageCount: row.totalUsageCount,
        weightedScore: Number(row.weightedScoreBig) / 100,
        shareRatio: Number(shareRatio.toFixed(4)),
        allocatedKrw: Number(row.allocatedKrwBig),
      };
    })
    .sort((left, right) => right.allocatedKrw - left.allocatedKrw);

  const ledgerHeadHash: LedgerChainDigest =
    records.length > 0 ? records[records.length - 1].recordHash : GENESIS_LEDGER_HASH;

  return {
    settlementStatus: "verified",
    totalRecords: records.length,
    totalUsageCount,
    totalRevenueKrw,
    channelTotals,
    assetSummaries,
    settlementRows,
    chainVerification,
    ledgerHeadHash,
    evaluatedAtMs: serverNowMs,
    reportHash: computeOrgLedgerSha256("toonstudio.org.lineage.report.v2", {
      settlementStatus: "verified",
      ledgerHeadHash,
      totalUsageCount,
      totalRevenueKrw,
      settlementRows,
      evaluatedAtMs: serverNowMs,
    }),
  };
}
