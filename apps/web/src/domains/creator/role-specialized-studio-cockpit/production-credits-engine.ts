/**
 * WAL 기반 기여도 자동 정산(합계 100.00%) · 엔딩 크레딧 · 키드 HMAC-SHA256 무결성 엔진(F2·F8·F9·F10).
 */

import { canonicalizeJsonDeterministic, computeHmacSha256Hex } from "./cockpit-crypto-hmac";
import {
  PRODUCTION_CREDIT_ROLE_IDS,
  PRODUCTION_CREDIT_ROLE_LABELS_KO,
  RoleCockpitError,
  assertAllowedLiteral,
  assertFiniteInRange,
  assertIntegerInRange,
  assertRoleCapabilityAuthorized,
  assertSafeIdentifier,
  assertSafeMachineId,
  resolveAuthoritativeActorGrant,
  roundTo,
  type ProductionCreditRoleId,
  type ResolveActorGrantFn,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";

const MIN_PAYOUT_HMAC_SECRET_LENGTH = 16;

export interface WalContributionLogEntry {
  readonly entryId: string;
  readonly memberId: string;
  readonly memberName: string;
  readonly creditRole: ProductionCreditRoleId;
  readonly activeMinutes: number;
  readonly panelWeightScore: number;
  readonly approvedByPd: boolean;
  /** F9: 타 작품·타 회차 WAL 이력 혼입 차단용 바인딩 필드. */
  readonly titleId?: string;
  readonly episodeNumber?: number;
}

export interface ProductionCreditsServerPolicy {
  readonly signingSecret?: string;
  readonly requirePdApproval?: boolean;
  readonly requireEntryEpisodeBinding?: boolean;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly isSettled?: (entryId: string) => boolean;
  readonly markSettled?: (entryIds: readonly string[]) => void;
}

export interface CompileProductionCreditsInput {
  readonly actorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly totalPayoutPoolKrw: number;
  readonly authoritativeCompiledAtMs: number;
  /** F9: 정산 매니페스트 위변조 방어용 키드 HMAC-SHA256 서명 키(최소 16자). */
  readonly signingSecret: string;
  /** 서버 정책이 PD 승인을 강제하는 경우 호출자의 false 우회 시도는 거부된다(F2). */
  readonly requirePdApproval?: boolean;
  readonly isSettled?: (entryId: string) => boolean;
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
  readonly contributorMemberIds: readonly string[];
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
  readonly localIntegrityDigestAlgorithm: "HMAC-SHA256";
  readonly localIntegrityDigestSha256: string;
}

const DEFAULT_CREDIT_ROLE_WEIGHTS: Readonly<Record<ProductionCreditRoleId, number>> = Object.freeze({
  planning: 1.05,
  writing: 1.2,
  "line-art": 1.35,
  coloring: 1.15,
  background: 1.1,
  lettering: 0.9,
  pd: 0.95,
});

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

/**
 * WAL 작업 로그를 100.00%(10,000bp) 정규화해 엔딩 크레딧·정산 분배표·키드 HMAC-SHA256 다이제스트를 생성한다.
 */
export function compileProductionCreditsAndPayout(
  input: CompileProductionCreditsInput,
  serverPolicy?: ProductionCreditsServerPolicy,
): ProductionCreditsAndPayoutResult {
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.actorId,
    claimedRole: input.actorRole,
    resolveActorGrant: serverPolicy?.resolveActorGrant ?? input.resolveActorGrant,
  });
  assertRoleCapabilityAuthorized({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "approve-production-credits",
  });

  // F2: 서버 설정이 PD 승인을 강제(기본값 true)할 때 호출자 페이로드로 우회 불가
  const serverRequiresPdApproval = serverPolicy?.requirePdApproval !== false;
  if (serverRequiresPdApproval && input.requirePdApproval === false) {
    throw new RoleCockpitError(
      "UNAUTHORIZED_ROLE_ACTION",
      "서버 정산 정책상 PD 승인 강제를 호출자가 비활성화할 수 없습니다.",
    );
  }
  const requirePdApproval = serverRequiresPdApproval;

  const effectiveSigningSecret = serverPolicy?.signingSecret ?? input.signingSecret;
  if (
    typeof effectiveSigningSecret !== "string" ||
    effectiveSigningSecret.trim().length < MIN_PAYOUT_HMAC_SECRET_LENGTH
  ) {
    throw new RoleCockpitError(
      "CREDIT_NORMALIZATION_FAILED",
      `정산 HMAC 무결성 키는 최소 ${MIN_PAYOUT_HMAC_SECRET_LENGTH}자 이상이어야 합니다.`,
    );
  }

  const titleId = assertSafeMachineId(input.titleId, "titleId");
  const titleName = assertSafeIdentifier(input.titleName, "titleName");
  const episodeNumber = assertIntegerInRange(input.episodeNumber, "episodeNumber", 1, 10000);
  const totalPayoutPoolKrw = assertIntegerInRange(input.totalPayoutPoolKrw, "totalPayoutPoolKrw", 0, 10_000_000_000);
  const compiledAtMs = assertIntegerInRange(input.authoritativeCompiledAtMs, "authoritativeCompiledAtMs", 1_000_000_000_000, 9_999_999_999_999);
  if (!Array.isArray(input.walEntries as unknown) || input.walEntries.length === 0) {
    throw new RoleCockpitError("CREDIT_NORMALIZATION_FAILED", "정산할 WAL 작업 이력이 비어 있습니다.");
  }

  const resolvedWeights: Record<ProductionCreditRoleId, number> = { ...DEFAULT_CREDIT_ROLE_WEIGHTS };
  if (input.roleWeights) {
    for (const role of PRODUCTION_CREDIT_ROLE_IDS) {
      if (!Object.prototype.hasOwnProperty.call(input.roleWeights, role)) continue;
      const override = input.roleWeights[role];
      if (override !== undefined) resolvedWeights[role] = assertFiniteInRange(override, `roleWeights.${role}`, 0.1, 10);
    }
  }

  const checkSettled = serverPolicy?.isSettled ?? input.isSettled;
  const requireEntryBinding = serverPolicy?.requireEntryEpisodeBinding === true;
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
  // F10: 역할별 참여자는 이름이 아닌 memberId로 키잉해 동명이인 병합을 방지한다.
  const roleBuckets = new Map<
    ProductionCreditRoleId,
    { readonly memberIds: Set<string>; weightedEffortPoints: number }
  >(PRODUCTION_CREDIT_ROLE_IDS.map((role) => [role, { memberIds: new Set(), weightedEffortPoints: 0 }]));

  for (const entry of input.walEntries) {
    const entryId = assertSafeMachineId(entry.entryId, "walEntry.entryId");
    if (seenEntryIds.has(entryId)) {
      throw new RoleCockpitError("CREDIT_NORMALIZATION_FAILED", `중복된 WAL 이력(${entryId})이 감지되었습니다.`);
    }
    seenEntryIds.add(entryId);

    // F9: 이미 정산 완료된 이력 재제출(이중 지급) 차단
    if (typeof checkSettled === "function" && checkSettled(entryId) === true) {
      throw new RoleCockpitError(
        "CREDIT_NORMALIZATION_FAILED",
        `이미 정산 완료된 WAL 이력(${entryId})이 재제출되어 중복 정산을 차단했습니다.`,
      );
    }

    // F2: 엄격 불리언 true 검사("false"·1 등 truthy 우회 차단)
    if (requirePdApproval && entry.approvedByPd !== true) {
      throw new RoleCockpitError(
        "CREDIT_NORMALIZATION_FAILED",
        `PD 엄격 승인(true)이 확인되지 않은 WAL 이력(${entryId})이 포함되어 정산을 중단했습니다.`,
      );
    }

    // F9: 작품·회차 바인딩 검증(타 회차 WAL 이력 혼입 차단)
    if (entry.titleId !== undefined || requireEntryBinding) {
      const entryTitleId = assertSafeMachineId(entry.titleId, `${entryId}.titleId`);
      if (entryTitleId !== titleId) {
        throw new RoleCockpitError(
          "CREDIT_NORMALIZATION_FAILED",
          `WAL 이력(${entryId})의 작품 ID(${entryTitleId})가 정산 대상(${titleId})과 일치하지 않습니다.`,
        );
      }
    }
    if (entry.episodeNumber !== undefined || requireEntryBinding) {
      const entryEpisode = assertIntegerInRange(entry.episodeNumber, `${entryId}.episodeNumber`, 1, 10000);
      if (entryEpisode !== episodeNumber) {
        throw new RoleCockpitError(
          "CREDIT_NORMALIZATION_FAILED",
          `WAL 이력(${entryId})의 회차(${entryEpisode}화)가 정산 대상(${episodeNumber}화)과 일치하지 않습니다.`,
        );
      }
    }

    const memberId = assertSafeMachineId(entry.memberId, `${entryId}.memberId`);
    const memberName = assertSafeIdentifier(entry.memberName, `${entryId}.memberName`);
    const creditRole = assertAllowedLiteral(PRODUCTION_CREDIT_ROLE_IDS, entry.creditRole, `${entryId}.creditRole`);
    const activeMinutes = assertFiniteInRange(entry.activeMinutes, `${entryId}.activeMinutes`, 0, 100_000);
    const panelWeightScore = assertFiniteInRange(entry.panelWeightScore, `${entryId}.panelWeightScore`, 0, 10_000);
    const effort = (activeMinutes * 0.6 + panelWeightScore * 16) * resolvedWeights[creditRole];
    if (effort <= 0) {
      throw new RoleCockpitError(
        "CREDIT_NORMALIZATION_FAILED",
        `기여 이력(${entryId})의 작업 시간과 컷 기여도가 모두 0입니다.`,
      );
    }

    const existing = memberBuckets.get(memberId);
    if (existing) {
      // F10: 동일 memberId에 상이한 memberName 충돌 차단
      if (existing.memberName !== memberName) {
        throw new RoleCockpitError(
          "CREDIT_NORMALIZATION_FAILED",
          `작업자 ID(${memberId})에 충돌하는 이름('${existing.memberName}', '${memberName}')이 감지되었습니다.`,
        );
      }
      existing.roles.add(creditRole);
      existing.totalActiveMinutes += activeMinutes;
      existing.totalPanelWeightScore += panelWeightScore;
      existing.weightedEffortPoints += effort;
    } else {
      memberBuckets.set(memberId, {
        memberId,
        memberName,
        roles: new Set([creditRole]),
        totalActiveMinutes: activeMinutes,
        totalPanelWeightScore: panelWeightScore,
        weightedEffortPoints: effort,
      });
    }

    const roleBucket = roleBuckets.get(creditRole);
    if (roleBucket) {
      roleBucket.memberIds.add(memberId);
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
  const roleSummary: RoleCreditSummaryRow[] = activeRoles.map((role, idx) => {
    const memberIds = [...(roleBuckets.get(role)?.memberIds ?? [])].sort();
    const contributorNames = memberIds.map((id) => memberBuckets.get(id)?.memberName ?? id);
    return {
      creditRole: role,
      roleLabelKo: PRODUCTION_CREDIT_ROLE_LABELS_KO[role],
      contributorMemberIds: memberIds,
      contributorNames,
      shareBasisPoints: roleBps[idx],
      sharePercent: roundTo(roleBps[idx] / 100, 2),
    };
  });

  const endingCreditsText = [
    `[엔딩 크레딧] ${titleName} ${episodeNumber}화`,
    ...roleSummary.map(
      (row) => `${row.roleLabelKo} · ${row.contributorNames.join(", ")} (${row.sharePercent.toFixed(2)}%)`,
    ),
    `합계 기여율 100.00% · 총 정산액 ${totalPayoutPoolKrw.toLocaleString("ko-KR")}원`,
  ].join("\n");

  const compiledAtIso = new Date(compiledAtMs).toISOString();
  const totalShareBasisPoints = payoutTable.reduce((acc, row) => acc + row.shareBasisPoints, 0);
  const totalAllocatedPayoutKrw = payoutTable.reduce((acc, row) => acc + row.payoutKrw, 0);
  if (totalShareBasisPoints !== 10_000 || totalAllocatedPayoutKrw !== totalPayoutPoolKrw) {
    throw new RoleCockpitError(
      "CREDIT_NORMALIZATION_FAILED",
      "기여도 합계 100.00% 또는 총 정산액 보존 검증에 실패했습니다.",
    );
  }

  const sortedEntryIds = [...seenEntryIds].sort();
  // F9: 모든 정산 결과 필드·크레딧 텍스트·가중치·WAL 이력 ID를 키드 HMAC-SHA256으로 봉인
  const localIntegrityDigestSha256 = computeHmacSha256Hex(
    effectiveSigningSecret,
    canonicalizeJsonDeterministic({
      compiledAtIso,
      endingCreditsText,
      episodeNumber,
      payoutTable,
      resolvedWeights,
      roleSummary,
      sortedEntryIds,
      titleId,
      titleName,
      totalAllocatedPayoutKrw,
      totalPayoutPoolKrw,
      totalShareBasisPoints,
    }),
  );

  serverPolicy?.markSettled?.(sortedEntryIds);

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
    localIntegrityDigestAlgorithm: "HMAC-SHA256",
    localIntegrityDigestSha256,
  };
}
