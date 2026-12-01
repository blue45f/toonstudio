/**
 * 캐릭터 페르소나 사용량 정수 KRW 자동 수익 분배 원장 & 시즌제 마일스톤 펀딩 에스크로 원장.
 *
 * - 부동소수점 오차 없는 안전 정수 KRW + BigInt 최대 잉여법(Largest Remainder)으로 1원 단위 합계 보존을 강제한다.
 * - 음수·비유한·소수·지분 합계 !== 10000 bps 입력은 즉시 Fail-Closed 차단한다.
 * - 시즌제 마일스톤 에스크로는 완결 검증 통과 시에만 단계 정산을 해제하고, 중단 시 미집행분을 후원자 지분 비례로
 *   1원 오차 없이 자동 환불 계산한다.
 * - 기본값은 사업자 등록 전 시뮬레이션·원장 계약 모드(paymentsEnabled: false)이며 실결제는 외부 PG 어댑터 경계로 분리한다.
 */

import { sha256Hex } from "./hmac-sha256-primitives";

export const TOTAL_SHARE_BPS = 10_000;

export interface PaymentRuntimePolicy {
  readonly paymentsEnabled: boolean;
  readonly mode: "simulation-ledger-contract" | "live-pg-adapter";
  readonly adapterBoundaryNoticeKo: string;
}

export const DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY: PaymentRuntimePolicy = {
  paymentsEnabled: false,
  mode: "simulation-ledger-contract",
  adapterBoundaryNoticeKo:
    "사업자 등록 전 시뮬레이션·원장 계약 모드(paymentsEnabled: false)입니다. 실제 카드 결제·에스크로 계좌 이체·세무 정산은 사업자 등록 및 외부 공인 PG 어댑터 연동 후 활성화됩니다.",
};

export type RoyaltyStakeholderRole = "original-creator" | "co-writer" | "assistant-artist" | "platform-ops";
export type PersonaUsageEventType = "persona-chat" | "derivative-image" | "voice-clip" | "short-video";
export type EscrowMilestoneStatus = "locked" | "verified-released" | "cancelled-refunded";
export type SeasonEscrowCampaignStatus = "active" | "completed" | "cancelled-refunded";
export type KrwSplitFailureCode =
  | "INVALID_AMOUNT" | "EMPTY_STAKEHOLDERS" | "DUPLICATE_STAKEHOLDER" | "INVALID_SHARE_BPS" | "SHARE_SUM_NOT_10000_BPS";

export const PERSONA_USAGE_TYPE_LABELS_KO: Readonly<Record<PersonaUsageEventType, string>> = {
  "persona-chat": "캐릭터 AI 대화 세션", "derivative-image": "2차 팬아트·스틸 생성",
  "voice-clip": "캐릭터 보이스 클립", "short-video": "숏폼 인터랙티브 클립",
};

export interface RoyaltyStakeholderShare {
  readonly stakeholderId: string; readonly displayName: string;
  readonly role: RoyaltyStakeholderRole; readonly shareBps: number;
}

export interface KrwSplitAllocation {
  readonly stakeholderId: string; readonly displayName: string; readonly role: RoyaltyStakeholderRole;
  readonly shareBps: number; readonly amountKrw: number; readonly remainderBonusKrw: 0 | 1;
}

export type KrwSplitResult =
  | { readonly ok: true; readonly grossAmountKrw: number; readonly allocations: readonly KrwSplitAllocation[]; readonly sumAllocatedKrw: number; readonly conservedExact: true }
  | { readonly ok: false; readonly reasonCode: KrwSplitFailureCode; readonly messageKo: string; readonly allocations: readonly [] };

export interface PersonaUsageEventInput {
  readonly eventId: string; readonly personaId: string; readonly characterName: string;
  readonly usageType: PersonaUsageEventType; readonly unitCount: number;
  readonly unitPriceKrw: number; readonly timestampMs: number;
}

export interface PersonaRoyaltyLedgerEntry {
  readonly entryId: string; readonly eventId: string; readonly personaId: string; readonly characterName: string;
  readonly usageType: PersonaUsageEventType; readonly unitCount: number; readonly unitPriceKrw: number;
  readonly grossAmountKrw: number; readonly timestampMs: number;
  readonly allocations: readonly KrwSplitAllocation[]; readonly entryDigestHex: string;
}

export interface PersonaRoyaltyLedgerState {
  readonly workId: string; readonly policy: PaymentRuntimePolicy;
  readonly stakeholders: readonly RoyaltyStakeholderShare[]; readonly entries: readonly PersonaRoyaltyLedgerEntry[];
  readonly cumulativeByStakeholderKrw: Readonly<Record<string, number>>; readonly totalGrossKrw: number;
}

export type RecordPersonaUsageResult =
  | { readonly ok: true; readonly entry: PersonaRoyaltyLedgerEntry; readonly updatedLedger: PersonaRoyaltyLedgerState }
  | {
      readonly ok: false;
      readonly reasonCode: KrwSplitFailureCode | "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION" | "DUPLICATE_EVENT_ID" | "INVALID_USAGE_EVENT";
      readonly messageKo: string; readonly updatedLedger: PersonaRoyaltyLedgerState;
    };

export interface SeasonEscrowMilestone {
  readonly milestoneId: string; readonly episodeRangeLabel: string; readonly requiredEpisodeCount: number;
  readonly releaseBps: number; readonly plannedAmountKrw: number; readonly releasedAmountKrw: number;
  readonly status: EscrowMilestoneStatus; readonly completionProofHash: string | null; readonly releasedAtMs: number | null;
}

export interface EscrowBackerPledge {
  readonly pledgeId: string; readonly backerId: string; readonly backerDisplayName: string;
  readonly amountKrw: number; readonly tierLabel: string; readonly creditListed: boolean;
}

export interface BackerRefundCalculation {
  readonly pledgeId: string; readonly backerId: string; readonly backerDisplayName: string;
  readonly originalPledgeKrw: number; readonly refundAmountKrw: number;
}

export interface SeasonEscrowCampaignState {
  readonly campaignId: string; readonly workId: string; readonly seasonTitleKo: string;
  readonly policy: PaymentRuntimePolicy; readonly status: SeasonEscrowCampaignStatus;
  readonly totalEscrowKrw: number; readonly totalReleasedKrw: number; readonly totalRefundedKrw: number;
  readonly milestones: readonly SeasonEscrowMilestone[]; readonly pledges: readonly EscrowBackerPledge[];
  readonly refunds: readonly BackerRefundCalculation[];
}

export interface MilestoneCompletionProof {
  readonly deliveredEpisodeCount: number; readonly rightsBomVerified: boolean;
  readonly proofHash: string; readonly verifiedAtMs: number;
}

export type ReleaseMilestoneResult =
  | { readonly ok: true; readonly releasedAmountKrw: number; readonly updatedCampaign: SeasonEscrowCampaignState; readonly messageKo: string }
  | {
      readonly ok: false;
      readonly reasonCode:
        | "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION" | "CAMPAIGN_NOT_ACTIVE" | "MILESTONE_NOT_FOUND"
        | "MILESTONE_NOT_LOCKED" | "PREVIOUS_MILESTONE_INCOMPLETE" | "COMPLETION_VERIFICATION_FAILED";
      readonly messageKo: string; readonly updatedCampaign: SeasonEscrowCampaignState;
    };

export type CancelEscrowRefundResult =
  | {
      readonly ok: true; readonly unspentEscrowKrw: number; readonly refunds: readonly BackerRefundCalculation[];
      readonly conservedExact: true; readonly updatedCampaign: SeasonEscrowCampaignState; readonly messageKo: string;
    }
  | { readonly ok: false; readonly reasonCode: "CAMPAIGN_ALREADY_CLOSED" | "NO_UNSPENT_BALANCE"; readonly messageKo: string; readonly updatedCampaign: SeasonEscrowCampaignState };

function isValidNonNegativeKrw(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isValidPositiveKrw(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/** 부동소수점 오차 없는 BigInt 최대 잉여법(Largest Remainder) KRW 정수 분배. */
export function allocateKrwLargestRemainder(
  grossAmountKrw: number,
  stakeholders: readonly RoyaltyStakeholderShare[],
): KrwSplitResult {
  if (!isValidNonNegativeKrw(grossAmountKrw)) {
    return { ok: false, reasonCode: "INVALID_AMOUNT", messageKo: "분배 금액은 0 이상의 안전한 정수(KRW)여야 합니다.", allocations: [] };
  }
  if (stakeholders.length === 0) {
    return { ok: false, reasonCode: "EMPTY_STAKEHOLDERS", messageKo: "수익을 분배할 이해관계자가 최소 1명 이상 필요합니다.", allocations: [] };
  }

  const seenIds = new Set<string>();
  let bpsSum = 0;
  for (const item of stakeholders) {
    const id = item.stakeholderId.trim();
    if (!id || seenIds.has(id)) {
      return { ok: false, reasonCode: "DUPLICATE_STAKEHOLDER", messageKo: "이해관계자 ID가 비어 있거나 중복되었습니다.", allocations: [] };
    }
    seenIds.add(id);
    if (!Number.isSafeInteger(item.shareBps) || item.shareBps < 0 || item.shareBps > TOTAL_SHARE_BPS) {
      return { ok: false, reasonCode: "INVALID_SHARE_BPS", messageKo: `[${item.displayName}] 지분율(${String(item.shareBps)})은 0~10000 bps 정수여야 합니다.`, allocations: [] };
    }
    bpsSum += item.shareBps;
  }
  if (bpsSum !== TOTAL_SHARE_BPS) {
    return { ok: false, reasonCode: "SHARE_SUM_NOT_10000_BPS", messageKo: `지분율 합계가 ${bpsSum} bps입니다. 정확히 10000 bps(100.00%)가 되어야 정산할 수 있습니다.`, allocations: [] };
  }

  const grossBig = BigInt(grossAmountKrw);
  const bpsTotalBig = BigInt(TOTAL_SHARE_BPS);
  const prelim = stakeholders.map((item, index) => {
    const product = grossBig * BigInt(item.shareBps);
    return { index, item, floorKrw: Number(product / bpsTotalBig), remainder: product % bpsTotalBig };
  });

  const floorSum = prelim.reduce((acc, row) => acc + row.floorKrw, 0);
  const leftoverKrw = grossAmountKrw - floorSum;
  const ranked = [...prelim].sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.item.shareBps !== b.item.shareBps) return b.item.shareBps - a.item.shareBps;
    return a.item.stakeholderId.localeCompare(b.item.stakeholderId);
  });

  const bonusSet = new Set<number>();
  for (let i = 0; i < leftoverKrw; i += 1) bonusSet.add(ranked[i].index);

  const allocations: KrwSplitAllocation[] = prelim.map((row) => {
    const bonus: 0 | 1 = bonusSet.has(row.index) ? 1 : 0;
    return {
      stakeholderId: row.item.stakeholderId, displayName: row.item.displayName,
      role: row.item.role, shareBps: row.item.shareBps, amountKrw: row.floorKrw + bonus, remainderBonusKrw: bonus,
    };
  });

  const sumAllocatedKrw = allocations.reduce((acc, row) => acc + row.amountKrw, 0);
  if (sumAllocatedKrw !== grossAmountKrw) {
    return { ok: false, reasonCode: "INVALID_AMOUNT", messageKo: "정수 합계 보존 검증에 실패했습니다.", allocations: [] };
  }
  return { ok: true, grossAmountKrw, allocations, sumAllocatedKrw, conservedExact: true };
}

function allocateProportionalIntegerKrw(
  totalToDistributeKrw: number,
  weightedItems: readonly { readonly id: string; readonly weight: number }[],
): readonly number[] {
  const totalWeightBig = weightedItems.reduce((acc, item) => acc + BigInt(item.weight), BigInt(0));
  if (totalWeightBig === BigInt(0) || totalToDistributeKrw === 0) return weightedItems.map(() => 0);

  const targetBig = BigInt(totalToDistributeKrw);
  const prelim = weightedItems.map((item, index) => {
    const product = targetBig * BigInt(item.weight);
    return { index, id: item.id, weight: item.weight, floorKrw: Number(product / totalWeightBig), remainder: product % totalWeightBig };
  });

  const leftover = totalToDistributeKrw - prelim.reduce((acc, row) => acc + row.floorKrw, 0);
  const ranked = [...prelim].sort((a, b) => {
    if (a.remainder !== b.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.weight !== b.weight) return b.weight - a.weight;
    return a.id.localeCompare(b.id);
  });
  const bonusSet = new Set<number>();
  for (let i = 0; i < leftover; i += 1) bonusSet.add(ranked[i].index);
  return prelim.map((row) => row.floorKrw + (bonusSet.has(row.index) ? 1 : 0));
}

/** 캐릭터 페르소나 수익 분배 원장을 초기화한다(기본 paymentsEnabled: false). */
export function createPersonaRoyaltyLedger(params: {
  readonly workId: string;
  readonly stakeholders: readonly RoyaltyStakeholderShare[];
  readonly policy?: PaymentRuntimePolicy;
}): PersonaRoyaltyLedgerState {
  const probe = allocateKrwLargestRemainder(0, params.stakeholders);
  if (!probe.ok) throw new Error(probe.messageKo);
  const cumulative: Record<string, number> = {};
  for (const item of params.stakeholders) cumulative[item.stakeholderId] = 0;
  return {
    workId: params.workId.trim(),
    policy: params.policy ?? DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY,
    stakeholders: [...params.stakeholders],
    entries: [],
    cumulativeByStakeholderKrw: cumulative,
    totalGrossKrw: 0,
  };
}

/** 페르소나 2차 생성·대화 사용 이벤트를 정수 KRW 분배 원장에 기록한다. */
export function recordPersonaUsageSettlement(params: {
  readonly ledger: PersonaRoyaltyLedgerState;
  readonly event: PersonaUsageEventInput;
  readonly requestedMode?: "simulation-ledger-contract" | "live-pg-adapter";
}): RecordPersonaUsageResult {
  const { ledger, event, requestedMode = "simulation-ledger-contract" } = params;
  if (requestedMode === "live-pg-adapter" && !ledger.policy.paymentsEnabled) {
    return { ok: false, reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION", messageKo: ledger.policy.adapterBoundaryNoticeKo, updatedLedger: ledger };
  }
  if (
    !event.eventId.trim() || !event.personaId.trim() || !event.characterName.trim() ||
    !isValidPositiveKrw(event.unitCount) || !isValidNonNegativeKrw(event.unitPriceKrw) || !Number.isFinite(event.timestampMs)
  ) {
    return { ok: false, reasonCode: "INVALID_USAGE_EVENT", messageKo: "사용 횟수(양의 정수)와 단가(0 이상 정수 KRW)가 유효하지 않습니다.", updatedLedger: ledger };
  }
  if (ledger.entries.some((row) => row.eventId === event.eventId.trim())) {
    return { ok: false, reasonCode: "DUPLICATE_EVENT_ID", messageKo: `이미 정산 원장에 기록된 이벤트 ID(${event.eventId})입니다.`, updatedLedger: ledger };
  }

  const grossBig = BigInt(event.unitCount) * BigInt(event.unitPriceKrw);
  if (grossBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, reasonCode: "INVALID_AMOUNT", messageKo: "단일 정산 금액이 안전 정수 범위를 초과했습니다.", updatedLedger: ledger };
  }
  const grossAmountKrw = Number(grossBig);
  const split = allocateKrwLargestRemainder(grossAmountKrw, ledger.stakeholders);
  if (!split.ok) return { ok: false, reasonCode: split.reasonCode, messageKo: split.messageKo, updatedLedger: ledger };

  const entryId = `ROY-${(ledger.entries.length + 1).toString().padStart(4, "0")}`;
  const entryDigestHex = sha256Hex(
    `${ledger.workId}|${entryId}|${event.eventId}|${grossAmountKrw}|${split.allocations.map((a) => `${a.stakeholderId}:${a.amountKrw}`).join(",")}`,
  );
  const entry: PersonaRoyaltyLedgerEntry = {
    entryId, eventId: event.eventId.trim(), personaId: event.personaId.trim(), characterName: event.characterName.trim(),
    usageType: event.usageType, unitCount: event.unitCount, unitPriceKrw: event.unitPriceKrw,
    grossAmountKrw, timestampMs: Math.trunc(event.timestampMs), allocations: split.allocations, entryDigestHex,
  };

  const nextCumulative: Record<string, number> = { ...ledger.cumulativeByStakeholderKrw };
  for (const alloc of split.allocations) {
    nextCumulative[alloc.stakeholderId] = (nextCumulative[alloc.stakeholderId] ?? 0) + alloc.amountKrw;
  }
  return {
    ok: true, entry,
    updatedLedger: {
      ...ledger, entries: [...ledger.entries, entry],
      cumulativeByStakeholderKrw: nextCumulative, totalGrossKrw: ledger.totalGrossKrw + grossAmountKrw,
    },
  };
}

/** 로열티 원장 전체의 1원 단위 보존 무결성을 검사한다. */
export function verifyRoyaltyLedgerConservation(ledger: PersonaRoyaltyLedgerState): {
  readonly conservedExact: boolean; readonly sumEntriesGrossKrw: number;
  readonly sumStakeholderPayoutsKrw: number; readonly discrepancyKrw: number;
} {
  const sumEntriesGrossKrw = ledger.entries.reduce((acc, row) => acc + row.grossAmountKrw, 0);
  const sumStakeholderPayoutsKrw = Object.values(ledger.cumulativeByStakeholderKrw).reduce((acc, amt) => acc + amt, 0);
  const discrepancyKrw = sumEntriesGrossKrw - sumStakeholderPayoutsKrw;
  return {
    conservedExact: discrepancyKrw === 0 && sumEntriesGrossKrw === ledger.totalGrossKrw,
    sumEntriesGrossKrw, sumStakeholderPayoutsKrw, discrepancyKrw,
  };
}

/** 시즌제 마일스톤 펀딩 에스크로 캠페인을 생성한다(마일스톤 BPS 합계 === 10000 강제). */
export function createSeasonEscrowCampaign(params: {
  readonly campaignId: string; readonly workId: string; readonly seasonTitleKo: string;
  readonly policy?: PaymentRuntimePolicy;
  readonly milestones: readonly { readonly milestoneId: string; readonly episodeRangeLabel: string; readonly requiredEpisodeCount: number; readonly releaseBps: number }[];
  readonly pledges: readonly EscrowBackerPledge[];
}): SeasonEscrowCampaignState {
  if (params.milestones.length === 0) throw new Error("마일스톤은 최소 1개 이상 정의해야 합니다.");
  let bpsSum = 0;
  for (const ms of params.milestones) {
    if (!Number.isSafeInteger(ms.releaseBps) || ms.releaseBps <= 0) throw new Error(`마일스톤(${ms.episodeRangeLabel}) 해제 비율은 양의 정수 bps여야 합니다.`);
    if (!Number.isSafeInteger(ms.requiredEpisodeCount) || ms.requiredEpisodeCount <= 0) throw new Error(`마일스톤(${ms.episodeRangeLabel}) 완결 화수는 1 이상이어야 합니다.`);
    bpsSum += ms.releaseBps;
  }
  if (bpsSum !== TOTAL_SHARE_BPS) throw new Error(`마일스톤 해제 비율 합계(${bpsSum} bps)는 정확히 10000 bps여야 합니다.`);

  let totalEscrowKrw = 0;
  for (const pledge of params.pledges) {
    if (!isValidPositiveKrw(pledge.amountKrw)) throw new Error(`후원자(${pledge.backerDisplayName}) 후원금은 양의 정수 KRW여야 합니다.`);
    totalEscrowKrw += pledge.amountKrw;
  }

  const plannedTranches = allocateProportionalIntegerKrw(
    totalEscrowKrw,
    params.milestones.map((m) => ({ id: m.milestoneId, weight: m.releaseBps })),
  );
  const milestones: SeasonEscrowMilestone[] = params.milestones.map((ms, idx) => ({
    milestoneId: ms.milestoneId, episodeRangeLabel: ms.episodeRangeLabel,
    requiredEpisodeCount: ms.requiredEpisodeCount, releaseBps: ms.releaseBps,
    plannedAmountKrw: plannedTranches[idx], releasedAmountKrw: 0,
    status: "locked", completionProofHash: null, releasedAtMs: null,
  }));

  return {
    campaignId: params.campaignId.trim(), workId: params.workId.trim(), seasonTitleKo: params.seasonTitleKo.trim(),
    policy: params.policy ?? DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY, status: "active",
    totalEscrowKrw, totalReleasedKrw: 0, totalRefundedKrw: 0, milestones, pledges: [...params.pledges], refunds: [],
  };
}

/** 완결 마일스톤 검증 통과 시에만 해당 단계 에스크로 정산을 해제한다. */
export function releaseMilestoneEscrow(params: {
  readonly campaign: SeasonEscrowCampaignState; readonly milestoneId: string;
  readonly proof: MilestoneCompletionProof; readonly requestedMode?: "simulation-ledger-contract" | "live-pg-adapter";
}): ReleaseMilestoneResult {
  const { campaign, milestoneId, proof, requestedMode = "simulation-ledger-contract" } = params;
  if (requestedMode === "live-pg-adapter" && !campaign.policy.paymentsEnabled) {
    return { ok: false, reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION", messageKo: campaign.policy.adapterBoundaryNoticeKo, updatedCampaign: campaign };
  }
  if (campaign.status !== "active") {
    return { ok: false, reasonCode: "CAMPAIGN_NOT_ACTIVE", messageKo: "종료되거나 환불 처리된 시즌 에스크로 캠페인에서는 정산을 해제할 수 없습니다.", updatedCampaign: campaign };
  }
  const targetIndex = campaign.milestones.findIndex((m) => m.milestoneId === milestoneId);
  if (targetIndex < 0) return { ok: false, reasonCode: "MILESTONE_NOT_FOUND", messageKo: `마일스톤(${milestoneId})을 찾을 수 없습니다.`, updatedCampaign: campaign };

  const target = campaign.milestones[targetIndex];
  if (target.status !== "locked") {
    return { ok: false, reasonCode: "MILESTONE_NOT_LOCKED", messageKo: `[${target.episodeRangeLabel}] 마일스톤은 이미 해제되었거나 취소된 상태입니다.`, updatedCampaign: campaign };
  }
  for (let i = 0; i < targetIndex; i += 1) {
    if (campaign.milestones[i].status !== "verified-released") {
      return { ok: false, reasonCode: "PREVIOUS_MILESTONE_INCOMPLETE", messageKo: `선행 마일스톤(${campaign.milestones[i].episodeRangeLabel}) 완결 검증이 먼저 통과되어야 합니다.`, updatedCampaign: campaign };
    }
  }
  if (
    !Number.isSafeInteger(proof.deliveredEpisodeCount) || proof.deliveredEpisodeCount < target.requiredEpisodeCount ||
    !proof.rightsBomVerified || proof.proofHash.trim().length < 8 || !Number.isFinite(proof.verifiedAtMs)
  ) {
    return {
      ok: false, reasonCode: "COMPLETION_VERIFICATION_FAILED",
      messageKo: `[${target.episodeRangeLabel}] 완결 화수(${target.requiredEpisodeCount}화 이상), Rights BOM 검증, 증빙 해시 조건을 충족하지 못해 정산 해제를 차단했습니다.`,
      updatedCampaign: campaign,
    };
  }

  const nextMilestones = campaign.milestones.map((ms, idx) =>
    idx !== targetIndex ? ms : {
      ...ms, releasedAmountKrw: ms.plannedAmountKrw, status: "verified-released" as const,
      completionProofHash: proof.proofHash.trim(), releasedAtMs: Math.trunc(proof.verifiedAtMs),
    },
  );
  const allReleased = nextMilestones.every((ms) => ms.status === "verified-released");
  return {
    ok: true, releasedAmountKrw: target.plannedAmountKrw,
    updatedCampaign: {
      ...campaign, status: allReleased ? "completed" : "active",
      totalReleasedKrw: campaign.totalReleasedKrw + target.plannedAmountKrw, milestones: nextMilestones,
    },
    messageKo: `[${target.episodeRangeLabel}] 완결 검증 통과 · ${target.plannedAmountKrw.toLocaleString("ko-KR")}원 단계 정산이 해제되었습니다.`,
  };
}

/** 시즌 중단·미이행 시 미집행 잔액을 후원자 지분 비례로 1원 단위 오차 없이 자동 환불 계산한다. */
export function refundUnspentEscrowOnCancellation(campaign: SeasonEscrowCampaignState): CancelEscrowRefundResult {
  if (campaign.status !== "active") {
    return { ok: false, reasonCode: "CAMPAIGN_ALREADY_CLOSED", messageKo: "이미 완료되었거나 환불이 마감된 캠페인입니다.", updatedCampaign: campaign };
  }
  const unspentEscrowKrw = campaign.totalEscrowKrw - campaign.totalReleasedKrw;
  if (unspentEscrowKrw <= 0) {
    return { ok: false, reasonCode: "NO_UNSPENT_BALANCE", messageKo: "환불할 미집행 에스크로 잔액이 없습니다.", updatedCampaign: campaign };
  }

  const perPledgeRefunds = allocateProportionalIntegerKrw(
    unspentEscrowKrw,
    campaign.pledges.map((p) => ({ id: p.pledgeId, weight: p.amountKrw })),
  );
  const refunds: BackerRefundCalculation[] = campaign.pledges.map((pledge, idx) => ({
    pledgeId: pledge.pledgeId, backerId: pledge.backerId, backerDisplayName: pledge.backerDisplayName,
    originalPledgeKrw: pledge.amountKrw, refundAmountKrw: perPledgeRefunds[idx],
  }));
  const refundedSum = refunds.reduce((acc, row) => acc + row.refundAmountKrw, 0);
  const nextMilestones = campaign.milestones.map((ms) =>
    ms.status === "locked" ? { ...ms, status: "cancelled-refunded" as const } : ms,
  );

  return {
    ok: true, unspentEscrowKrw, refunds, conservedExact: true,
    updatedCampaign: { ...campaign, status: "cancelled-refunded", totalRefundedKrw: refundedSum, milestones: nextMilestones, refunds },
    messageKo: `미집행 에스크로 잔액 ${refundedSum.toLocaleString("ko-KR")}원을 후원자 ${refunds.length}명에게 1원 오차 없이 환불 계산했습니다.`,
  };
}

/** UI·테스트용 캐릭터 분배 원장 및 시즌제 에스크로 샘플 상태를 생성한다. */
export function createSampleRoyaltyAndEscrowState(): {
  readonly ledger: PersonaRoyaltyLedgerState; readonly campaign: SeasonEscrowCampaignState;
} {
  const baseLedger = createPersonaRoyaltyLedger({
    workId: "IP-SILVER-ARCHIVE-01",
    stakeholders: [
      { stakeholderId: "creator-seoyeon", displayName: "강서연 (원작자)", role: "original-creator", shareBps: 7000 },
      { stakeholderId: "writer-minsu", displayName: "박민수 (공동 각색)", role: "co-writer", shareBps: 1500 },
      { stakeholderId: "assist-harin", displayName: "윤하린 (어시스턴트)", role: "assistant-artist", shareBps: 500 },
      { stakeholderId: "studio-ops", displayName: "플랫폼 운영 정산", role: "platform-ops", shareBps: 1000 },
    ],
  });
  const seeded = recordPersonaUsageSettlement({
    ledger: baseLedger,
    event: {
      eventId: "EVT-CHAT-0001", personaId: "PERSONA-SEOYEON-01", characterName: "서고 사서 강서연",
      usageType: "persona-chat", unitCount: 137, unitPriceKrw: 333, timestampMs: Date.UTC(2026, 2, 10, 9, 0, 0),
    },
  });
  const campaign = createSeasonEscrowCampaign({
    campaignId: "ESCROW-S1-ARCHIVE", workId: "IP-SILVER-ARCHIVE-01",
    seasonTitleKo: "은빛 서고의 연대기 · 시즌 1 (12화 완결 보장)",
    milestones: [
      { milestoneId: "MS-01", episodeRangeLabel: "1~4화 완결 · 프롤로그 아크", requiredEpisodeCount: 4, releaseBps: 3000 },
      { milestoneId: "MS-02", episodeRangeLabel: "5~8화 완결 · 지하 회랑 아크", requiredEpisodeCount: 8, releaseBps: 3500 },
      { milestoneId: "MS-03", episodeRangeLabel: "9~12화 최종 완결 · 시계탑 아크", requiredEpisodeCount: 12, releaseBps: 3500 },
    ],
    pledges: [
      { pledgeId: "PLG-01", backerId: "fan-01", backerDisplayName: "독자 김하늘", amountKrw: 300_000, tierLabel: "시즌 엔딩 크레딧 후원", creditListed: true },
      { pledgeId: "PLG-02", backerId: "fan-02", backerDisplayName: "독자 이준호", amountKrw: 200_000, tierLabel: "단행본 한정판 후원", creditListed: true },
      { pledgeId: "PLG-03", backerId: "fan-03", backerDisplayName: "독자 최유진", amountKrw: 100_000, tierLabel: "조기 열람권 후원", creditListed: false },
    ],
  });
  return { ledger: seeded.updatedLedger, campaign };
}
