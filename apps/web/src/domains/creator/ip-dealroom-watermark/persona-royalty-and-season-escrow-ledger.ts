/**
 * 캐릭터 페르소나 사용량 정수 KRW 자동 수익 분배 원장 & 시즌제 마일스톤 펀딩 에스크로 원장.
 */

import {
  constantTimeEqual, hasUnsafeIdentifierChars, isForbiddenObjectKey, serializeCanonicalFields, sha256Hex,
} from "./hmac-sha256-primitives";
import {
  DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY, MAX_SAFE_BIGINT, TOTAL_SHARE_BPS,
  allocateKrwLargestRemainder, allocateProportionalIntegerKrw, cloneNullProtoRecord,
  createBusinessRegistrationAttestation, createNullProtoRecord, isLivePgAdapterAuthorized,
  isValidNonNegativeKrw, isValidPositiveKrw, safeAddKrw,
  type BusinessRegistrationAttestation, type KrwSplitAllocation, type KrwSplitFailureCode,
  type KrwSplitResult, type PaymentRuntimePolicy, type RoyaltyStakeholderRole,
  type RoyaltyStakeholderShare, type SettlementMode,
} from "./krw-largest-remainder-math";

export {
  DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY, TOTAL_SHARE_BPS, allocateKrwLargestRemainder,
  createBusinessRegistrationAttestation, isLivePgAdapterAuthorized,
  type BusinessRegistrationAttestation, type KrwSplitAllocation, type KrwSplitFailureCode,
  type KrwSplitResult, type PaymentRuntimePolicy, type RoyaltyStakeholderRole,
  type RoyaltyStakeholderShare, type SettlementMode,
};

export type PersonaUsageEventType = "persona-chat" | "derivative-image" | "voice-clip" | "short-video";
export type EscrowMilestoneStatus = "locked" | "verified-released" | "cancelled-refunded";
export type SeasonEscrowCampaignStatus = "active" | "completed" | "cancelled-refunded";

export const PERSONA_USAGE_TYPE_LABELS_KO: Readonly<Record<PersonaUsageEventType, string>> = {
  "persona-chat": "캐릭터 AI 대화 세션", "derivative-image": "2차 팬아트·스틸 생성",
  "voice-clip": "캐릭터 보이스 클립", "short-video": "숏폼 인터랙티브 클립",
};

export interface PersonaUsageEventInput {
  readonly eventId: string; readonly personaId: string; readonly characterName: string;
  readonly usageType: PersonaUsageEventType; readonly unitCount: number;
  readonly unitPriceKrw: number; readonly timestampMs: number;
}

export interface PersonaRoyaltyLedgerEntry {
  readonly entryId: string; readonly eventId: string; readonly personaId: string; readonly characterName: string;
  readonly usageType: PersonaUsageEventType; readonly settlementMode: SettlementMode;
  readonly unitCount: number; readonly unitPriceKrw: number; readonly grossAmountKrw: number;
  readonly timestampMs: number; readonly allocations: readonly KrwSplitAllocation[]; readonly entryDigestHex: string;
}

export interface PersonaRoyaltyLedgerState {
  readonly workId: string; readonly policy: PaymentRuntimePolicy;
  readonly stakeholders: readonly RoyaltyStakeholderShare[]; readonly entries: readonly PersonaRoyaltyLedgerEntry[];
  readonly simulatedCumulativeByStakeholderKrw: Readonly<Record<string, number>>;
  readonly liveCumulativeByStakeholderKrw: Readonly<Record<string, number>>;
  readonly simulatedTotalGrossKrw: number; readonly liveTotalGrossKrw: number;
}

export type RecordPersonaUsageResult =
  | { readonly ok: true; readonly entry: PersonaRoyaltyLedgerEntry; readonly updatedLedger: PersonaRoyaltyLedgerState }
  | {
      readonly ok: false;
      readonly reasonCode:
        | KrwSplitFailureCode | "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION"
        | "DUPLICATE_EVENT_ID" | "INVALID_USAGE_EVENT" | "LEDGER_OVERFLOW";
      readonly messageKo: string; readonly updatedLedger: PersonaRoyaltyLedgerState;
    };

export interface SeasonEscrowMilestone {
  readonly milestoneId: string; readonly episodeRangeLabel: string; readonly requiredEpisodeCount: number;
  readonly releaseBps: number; readonly plannedAmountKrw: number; readonly releasedAmountKrw: number;
  readonly status: EscrowMilestoneStatus; readonly settlementMode: SettlementMode | null;
  readonly verificationSource: "local-simulation" | "verified-studio-ledger" | null;
  readonly completionProofHash: string | null; readonly releasedAtMs: number | null;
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
  readonly totalEscrowKrw: number;
  readonly simulatedReleasedKrw: number; readonly liveReleasedKrw: number; readonly totalReleasedKrw: number;
  readonly simulatedRefundedKrw: number; readonly liveRefundedKrw: number; readonly totalRefundedKrw: number;
  readonly milestones: readonly SeasonEscrowMilestone[]; readonly pledges: readonly EscrowBackerPledge[];
  readonly refunds: readonly BackerRefundCalculation[];
}

export interface MilestoneCompletionProof {
  readonly deliveredEpisodeCount: number; readonly rightsBomVerified: boolean;
  readonly proofHash: string; readonly verifiedAtMs: number;
  readonly verificationSource?: "local-simulation" | "verified-studio-ledger";
}

export type ReleaseMilestoneResult =
  | { readonly ok: true; readonly releasedAmountKrw: number; readonly updatedCampaign: SeasonEscrowCampaignState; readonly messageKo: string }
  | {
      readonly ok: false;
      readonly reasonCode:
        | "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION" | "CAMPAIGN_NOT_ACTIVE" | "MILESTONE_NOT_FOUND"
        | "MILESTONE_NOT_LOCKED" | "PREVIOUS_MILESTONE_INCOMPLETE" | "DUPLICATE_PROOF_HASH"
        | "COMPLETION_VERIFICATION_FAILED" | "LEDGER_OVERFLOW";
      readonly messageKo: string; readonly updatedCampaign: SeasonEscrowCampaignState;
    };

export type CancelEscrowRefundResult =
  | {
      readonly ok: true; readonly unspentEscrowKrw: number; readonly refundMode: SettlementMode;
      readonly refunds: readonly BackerRefundCalculation[]; readonly conservedExact: true;
      readonly updatedCampaign: SeasonEscrowCampaignState; readonly messageKo: string;
    }
  | {
      readonly ok: false;
      readonly reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION" | "CAMPAIGN_ALREADY_CLOSED" | "NO_UNSPENT_BALANCE" | "LEDGER_OVERFLOW";
      readonly messageKo: string; readonly updatedCampaign: SeasonEscrowCampaignState;
    };

function computeRoyaltyEntryDigest(params: {
  readonly workId: string; readonly entryId: string; readonly eventId: string;
  readonly settlementMode: SettlementMode; readonly grossAmountKrw: number;
  readonly allocations: readonly KrwSplitAllocation[];
}): string {
  return sha256Hex(serializeCanonicalFields([
    "royalty-entry-v1", params.workId, params.entryId, params.eventId, params.settlementMode,
    params.grossAmountKrw, params.allocations.map((a) => [a.stakeholderId, a.shareBps, a.amountKrw, a.remainderBonusKrw]),
  ]));
}

/** 캐릭터 페르소나 수익 분배 원장을 초기화한다(기본 paymentsEnabled: false, 시뮬레이션/실결제 누적 분리). */
export function createPersonaRoyaltyLedger(params: {
  readonly workId: string; readonly stakeholders: readonly RoyaltyStakeholderShare[]; readonly policy?: PaymentRuntimePolicy;
}): PersonaRoyaltyLedgerState {
  const probe = allocateKrwLargestRemainder(0, params.stakeholders);
  if (!probe.ok) throw new Error(probe.messageKo);
  const trimmedStakeholders = params.stakeholders.map((item) => ({ ...item, stakeholderId: item.stakeholderId.trim() }));
  const simCum = createNullProtoRecord();
  const liveCum = createNullProtoRecord();
  for (const item of trimmedStakeholders) { simCum[item.stakeholderId] = 0; liveCum[item.stakeholderId] = 0; }
  return {
    workId: params.workId.trim(),
    policy: params.policy ?? DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY,
    stakeholders: trimmedStakeholders, entries: [],
    simulatedCumulativeByStakeholderKrw: simCum, liveCumulativeByStakeholderKrw: liveCum,
    simulatedTotalGrossKrw: 0, liveTotalGrossKrw: 0,
  };
}

/** 페르소나 2차 생성·대화 사용 이벤트를 시뮬레이션/실결제 분리 원장에 기록한다. */
export function recordPersonaUsageSettlement(params: {
  readonly ledger: PersonaRoyaltyLedgerState; readonly event: PersonaUsageEventInput;
  readonly requestedMode?: SettlementMode; readonly attestationVerificationKey?: string;
}): RecordPersonaUsageResult {
  const { ledger, event, requestedMode = "simulation-ledger-contract", attestationVerificationKey } = params;
  if (requestedMode === "live-pg-adapter" && !isLivePgAdapterAuthorized(ledger.policy, attestationVerificationKey)) {
    return { ok: false, reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION", messageKo: ledger.policy.adapterBoundaryNoticeKo, updatedLedger: ledger };
  }
  const eventId = typeof event.eventId === "string" ? event.eventId.trim() : "";
  const personaId = typeof event.personaId === "string" ? event.personaId.trim() : "";
  const characterName = typeof event.characterName === "string" ? event.characterName.trim() : "";
  if (
    !eventId || !personaId || !characterName || hasUnsafeIdentifierChars(eventId) || hasUnsafeIdentifierChars(personaId) ||
    !isValidPositiveKrw(event.unitCount) || !isValidNonNegativeKrw(event.unitPriceKrw) || !Number.isSafeInteger(event.timestampMs)
  ) {
    return { ok: false, reasonCode: "INVALID_USAGE_EVENT", messageKo: "사용 횟수(양의 정수), 단가(0 이상 정수 KRW), 시각, 식별자가 유효하지 않습니다.", updatedLedger: ledger };
  }
  if (ledger.entries.some((row) => row.eventId === eventId)) {
    return { ok: false, reasonCode: "DUPLICATE_EVENT_ID", messageKo: `이미 정산 원장에 기록된 이벤트 ID(${eventId})입니다.`, updatedLedger: ledger };
  }

  const grossBig = BigInt(event.unitCount) * BigInt(event.unitPriceKrw);
  if (grossBig > MAX_SAFE_BIGINT) return { ok: false, reasonCode: "LEDGER_OVERFLOW", messageKo: "단일 정산 금액이 안전 정수 범위를 초과했습니다.", updatedLedger: ledger };
  const grossAmountKrw = Number(grossBig);
  const split = allocateKrwLargestRemainder(grossAmountKrw, ledger.stakeholders);
  if (!split.ok) return { ok: false, reasonCode: split.reasonCode, messageKo: split.messageKo, updatedLedger: ledger };

  const isLive = requestedMode === "live-pg-adapter";
  const nextPoolTotal = safeAddKrw(isLive ? ledger.liveTotalGrossKrw : ledger.simulatedTotalGrossKrw, grossAmountKrw);
  if (nextPoolTotal === null) return { ok: false, reasonCode: "LEDGER_OVERFLOW", messageKo: "누적 원장 매출이 안전 정수 범위를 초과했습니다.", updatedLedger: ledger };

  const nextPoolMap = cloneNullProtoRecord(isLive ? ledger.liveCumulativeByStakeholderKrw : ledger.simulatedCumulativeByStakeholderKrw);
  for (const alloc of split.allocations) {
    const nextVal = safeAddKrw(nextPoolMap[alloc.stakeholderId] ?? 0, alloc.amountKrw);
    if (nextVal === null) return { ok: false, reasonCode: "LEDGER_OVERFLOW", messageKo: `[${alloc.displayName}] 누적 배분액이 안전 정수 범위를 초과했습니다.`, updatedLedger: ledger };
    nextPoolMap[alloc.stakeholderId] = nextVal;
  }

  const entryId = `ROY-${(ledger.entries.length + 1).toString().padStart(4, "0")}`;
  const entryDigestHex = computeRoyaltyEntryDigest({
    workId: ledger.workId, entryId, eventId, settlementMode: requestedMode, grossAmountKrw, allocations: split.allocations,
  });
  const entry: PersonaRoyaltyLedgerEntry = {
    entryId, eventId, personaId, characterName, usageType: event.usageType, settlementMode: requestedMode,
    unitCount: event.unitCount, unitPriceKrw: event.unitPriceKrw, grossAmountKrw,
    timestampMs: event.timestampMs, allocations: split.allocations, entryDigestHex,
  };
  return {
    ok: true, entry,
    updatedLedger: {
      ...ledger, entries: [...ledger.entries, entry],
      simulatedCumulativeByStakeholderKrw: isLive ? ledger.simulatedCumulativeByStakeholderKrw : nextPoolMap,
      liveCumulativeByStakeholderKrw: isLive ? nextPoolMap : ledger.liveCumulativeByStakeholderKrw,
      simulatedTotalGrossKrw: isLive ? ledger.simulatedTotalGrossKrw : nextPoolTotal,
      liveTotalGrossKrw: isLive ? nextPoolTotal : ledger.liveTotalGrossKrw,
    },
  };
}

/** 모든 엔트리 할당 합계·entryDigestHex·시뮬레이션/실결제 분리 누적액을 전수 재검증한다. */
export function verifyRoyaltyLedgerConservation(ledger: PersonaRoyaltyLedgerState): {
  readonly conservedExact: boolean; readonly sumSimulatedGrossKrw: number; readonly sumLiveGrossKrw: number;
  readonly discrepancyKrw: number; readonly digestIntact: boolean;
} {
  let simGross = BigInt(0); let liveGross = BigInt(0);
  const simByHolder = createNullProtoRecord(); const liveByHolder = createNullProtoRecord();
  for (const s of ledger.stakeholders) { simByHolder[s.stakeholderId] = 0; liveByHolder[s.stakeholderId] = 0; }
  let digestIntact = true; let allocationValid = true;

  for (const entry of ledger.entries) {
    const expectedDigest = computeRoyaltyEntryDigest({
      workId: ledger.workId, entryId: entry.entryId, eventId: entry.eventId,
      settlementMode: entry.settlementMode, grossAmountKrw: entry.grossAmountKrw, allocations: entry.allocations,
    });
    if (!constantTimeEqual(entry.entryDigestHex, expectedDigest)) digestIntact = false;

    let entryAllocSum = BigInt(0);
    const targetMap = entry.settlementMode === "live-pg-adapter" ? liveByHolder : simByHolder;
    for (const alloc of entry.allocations) {
      if (!isValidNonNegativeKrw(alloc.amountKrw) || isForbiddenObjectKey(alloc.stakeholderId)) { allocationValid = false; continue; }
      entryAllocSum += BigInt(alloc.amountKrw);
      const added = safeAddKrw(targetMap[alloc.stakeholderId] ?? 0, alloc.amountKrw);
      if (added === null) allocationValid = false;
      else targetMap[alloc.stakeholderId] = added;
    }
    if (entryAllocSum !== BigInt(entry.grossAmountKrw)) allocationValid = false;
    if (entry.settlementMode === "live-pg-adapter") liveGross += BigInt(entry.grossAmountKrw);
    else simGross += BigInt(entry.grossAmountKrw);
  }

  let mapsMatch = true;
  for (const s of ledger.stakeholders) {
    if ((ledger.simulatedCumulativeByStakeholderKrw[s.stakeholderId] ?? 0) !== simByHolder[s.stakeholderId]) mapsMatch = false;
    if ((ledger.liveCumulativeByStakeholderKrw[s.stakeholderId] ?? 0) !== liveByHolder[s.stakeholderId]) mapsMatch = false;
  }
  const sumSimulatedGrossKrw = Number(simGross); const sumLiveGrossKrw = Number(liveGross);
  const discrepancyKrw = (sumSimulatedGrossKrw - ledger.simulatedTotalGrossKrw) + (sumLiveGrossKrw - ledger.liveTotalGrossKrw);
  return { conservedExact: digestIntact && allocationValid && mapsMatch && discrepancyKrw === 0, sumSimulatedGrossKrw, sumLiveGrossKrw, discrepancyKrw, digestIntact };
}

/** 시즌제 마일스톤 펀딩 에스크로 캠페인을 생성한다(중복 ID·BPS 합계 !== 10000·오버플로 차단). */
export function createSeasonEscrowCampaign(params: {
  readonly campaignId: string; readonly workId: string; readonly seasonTitleKo: string;
  readonly policy?: PaymentRuntimePolicy;
  readonly milestones: readonly { readonly milestoneId: string; readonly episodeRangeLabel: string; readonly requiredEpisodeCount: number; readonly releaseBps: number }[];
  readonly pledges: readonly EscrowBackerPledge[];
}): SeasonEscrowCampaignState {
  if (params.milestones.length === 0) throw new Error("마일스톤은 최소 1개 이상 정의해야 합니다.");
  const seenMilestones = new Set<string>(); let bpsSum = 0;
  const trimmedMilestones = params.milestones.map((ms) => {
    const id = ms.milestoneId.trim();
    if (!id || seenMilestones.has(id) || isForbiddenObjectKey(id) || hasUnsafeIdentifierChars(id)) throw new Error(`중복되었거나 유효하지 않은 마일스톤 ID(${ms.milestoneId})입니다.`);
    seenMilestones.add(id);
    if (!Number.isSafeInteger(ms.releaseBps) || ms.releaseBps <= 0) throw new Error(`마일스톤(${ms.episodeRangeLabel}) 해제 비율은 양의 정수 bps여야 합니다.`);
    if (!Number.isSafeInteger(ms.requiredEpisodeCount) || ms.requiredEpisodeCount <= 0) throw new Error(`마일스톤(${ms.episodeRangeLabel}) 완결 화수는 1 이상이어야 합니다.`);
    bpsSum += ms.releaseBps;
    return { ...ms, milestoneId: id };
  });
  if (bpsSum !== TOTAL_SHARE_BPS) throw new Error(`마일스톤 해제 비율 합계(${bpsSum} bps)는 정확히 10000 bps여야 합니다.`);

  const seenPledges = new Set<string>(); let totalEscrowBig = BigInt(0);
  const trimmedPledges = params.pledges.map((pledge) => {
    const id = pledge.pledgeId.trim();
    if (!id || seenPledges.has(id) || isForbiddenObjectKey(id) || hasUnsafeIdentifierChars(id)) throw new Error(`중복되었거나 유효하지 않은 후원 ID(${pledge.pledgeId})입니다.`);
    seenPledges.add(id);
    if (!isValidPositiveKrw(pledge.amountKrw)) throw new Error(`후원자(${pledge.backerDisplayName}) 후원금은 양의 정수 KRW여야 합니다.`);
    totalEscrowBig += BigInt(pledge.amountKrw);
    if (totalEscrowBig > MAX_SAFE_BIGINT) throw new Error("총 에스크로 후원금이 안전 정수 범위를 초과했습니다.");
    return { ...pledge, pledgeId: id };
  });

  const totalEscrowKrw = Number(totalEscrowBig);
  const plannedTranches = allocateProportionalIntegerKrw(totalEscrowKrw, trimmedMilestones.map((m) => ({ id: m.milestoneId, weight: m.releaseBps })));
  return {
    campaignId: params.campaignId.trim(), workId: params.workId.trim(), seasonTitleKo: params.seasonTitleKo.trim(),
    policy: params.policy ?? DEFAULT_PRE_REGISTRATION_PAYMENT_POLICY, status: "active", totalEscrowKrw,
    simulatedReleasedKrw: 0, liveReleasedKrw: 0, totalReleasedKrw: 0, simulatedRefundedKrw: 0, liveRefundedKrw: 0, totalRefundedKrw: 0,
    milestones: trimmedMilestones.map((ms, idx) => ({
      milestoneId: ms.milestoneId, episodeRangeLabel: ms.episodeRangeLabel, requiredEpisodeCount: ms.requiredEpisodeCount,
      releaseBps: ms.releaseBps, plannedAmountKrw: plannedTranches[idx], releasedAmountKrw: 0,
      status: "locked", settlementMode: null, verificationSource: null, completionProofHash: null, releasedAtMs: null,
    })),
    pledges: trimmedPledges, refunds: [],
  };
}

/** 완결 마일스톤 순차 검증·중복 증빙 해시 차단·결제 모드 격리를 통과한 단계만 정산 해제한다. */
export function releaseMilestoneEscrow(params: {
  readonly campaign: SeasonEscrowCampaignState; readonly milestoneId: string;
  readonly proof: MilestoneCompletionProof; readonly requestedMode?: SettlementMode;
  readonly attestationVerificationKey?: string;
}): ReleaseMilestoneResult {
  const { campaign, milestoneId, proof, requestedMode = "simulation-ledger-contract", attestationVerificationKey } = params;
  const isLive = requestedMode === "live-pg-adapter";
  if (isLive && !isLivePgAdapterAuthorized(campaign.policy, attestationVerificationKey)) {
    return { ok: false, reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION", messageKo: campaign.policy.adapterBoundaryNoticeKo, updatedCampaign: campaign };
  }
  if (campaign.status !== "active") return { ok: false, reasonCode: "CAMPAIGN_NOT_ACTIVE", messageKo: "종료되거나 환불 처리된 시즌 에스크로 캠페인에서는 정산을 해제할 수 없습니다.", updatedCampaign: campaign };
  const targetIndex = campaign.milestones.findIndex((m) => m.milestoneId === milestoneId.trim());
  if (targetIndex < 0) return { ok: false, reasonCode: "MILESTONE_NOT_FOUND", messageKo: `마일스톤(${milestoneId})을 찾을 수 없습니다.`, updatedCampaign: campaign };

  const target = campaign.milestones[targetIndex];
  if (target.status !== "locked") return { ok: false, reasonCode: "MILESTONE_NOT_LOCKED", messageKo: `[${target.episodeRangeLabel}] 마일스톤은 이미 해제되었거나 취소된 상태입니다.`, updatedCampaign: campaign };
  for (let i = 0; i < targetIndex; i += 1) {
    if (campaign.milestones[i].status !== "verified-released") {
      return { ok: false, reasonCode: "PREVIOUS_MILESTONE_INCOMPLETE", messageKo: `선행 마일스톤(${campaign.milestones[i].episodeRangeLabel}) 완결 검증이 먼저 통과되어야 합니다.`, updatedCampaign: campaign };
    }
  }

  const proofHash = typeof proof.proofHash === "string" ? proof.proofHash.trim() : "";
  const verificationSource = proof.verificationSource ?? "local-simulation";
  if (
    !Number.isSafeInteger(proof.deliveredEpisodeCount) || proof.deliveredEpisodeCount < target.requiredEpisodeCount ||
    proof.rightsBomVerified !== true || proofHash.length < 8 || !Number.isSafeInteger(proof.verifiedAtMs) ||
    (isLive && verificationSource !== "verified-studio-ledger")
  ) {
    return { ok: false, reasonCode: "COMPLETION_VERIFICATION_FAILED", messageKo: `[${target.episodeRangeLabel}] 완결 화수(${target.requiredEpisodeCount}화 이상), Rights BOM 검증, 증빙 해시·출처 조건을 충족하지 못해 정산 해제를 차단했습니다.`, updatedCampaign: campaign };
  }
  if (campaign.milestones.some((ms) => ms.completionProofHash === proofHash)) {
    return { ok: false, reasonCode: "DUPLICATE_PROOF_HASH", messageKo: `이미 다른 마일스톤에서 사용된 완결 증빙 해시(${proofHash})는 재사용할 수 없습니다.`, updatedCampaign: campaign };
  }

  const nextTotalReleased = safeAddKrw(campaign.totalReleasedKrw, target.plannedAmountKrw);
  const nextPoolReleased = safeAddKrw(isLive ? campaign.liveReleasedKrw : campaign.simulatedReleasedKrw, target.plannedAmountKrw);
  if (nextTotalReleased === null || nextPoolReleased === null || nextTotalReleased > campaign.totalEscrowKrw) {
    return { ok: false, reasonCode: "LEDGER_OVERFLOW", messageKo: "해제 누계액이 총 에스크로 한도 또는 안전 정수 범위를 초과했습니다.", updatedCampaign: campaign };
  }

  const nextMilestones = campaign.milestones.map((ms, idx) =>
    idx !== targetIndex ? ms : {
      ...ms, releasedAmountKrw: ms.plannedAmountKrw, status: "verified-released" as const,
      settlementMode: requestedMode, verificationSource, completionProofHash: proofHash, releasedAtMs: proof.verifiedAtMs,
    },
  );
  return {
    ok: true, releasedAmountKrw: target.plannedAmountKrw,
    updatedCampaign: {
      ...campaign, status: nextMilestones.every((ms) => ms.status === "verified-released") ? "completed" : "active",
      simulatedReleasedKrw: isLive ? campaign.simulatedReleasedKrw : nextPoolReleased,
      liveReleasedKrw: isLive ? nextPoolReleased : campaign.liveReleasedKrw,
      totalReleasedKrw: nextTotalReleased, milestones: nextMilestones,
    },
    messageKo: `[${target.episodeRangeLabel}] 완결 검증 통과 · ${target.plannedAmountKrw.toLocaleString("ko-KR")}원 단계 정산이 해제되었습니다.`,
  };
}

/** 시즌 중단·미이행 시 결제 모드 검증 + 미집행 잔액 상한 준수 + 전 마일스톤 종료 + 1원 단위 자동 환불 계산. */
export function refundUnspentEscrowOnCancellation(
  campaign: SeasonEscrowCampaignState,
  options?: { readonly requestedMode?: SettlementMode; readonly attestationVerificationKey?: string },
): CancelEscrowRefundResult {
  const requestedMode: SettlementMode = options?.requestedMode ?? "simulation-ledger-contract";
  const isLive = requestedMode === "live-pg-adapter";
  if (isLive && !isLivePgAdapterAuthorized(campaign.policy, options?.attestationVerificationKey)) {
    return { ok: false, reasonCode: "LIVE_PAYMENT_DISABLED_PRE_REGISTRATION", messageKo: campaign.policy.adapterBoundaryNoticeKo, updatedCampaign: campaign };
  }
  if (campaign.status !== "active") return { ok: false, reasonCode: "CAMPAIGN_ALREADY_CLOSED", messageKo: "이미 완료되었거나 환불이 마감된 캠페인입니다.", updatedCampaign: campaign };
  const unspentEscrowKrw = campaign.totalEscrowKrw - campaign.totalReleasedKrw;
  if (!Number.isSafeInteger(unspentEscrowKrw) || unspentEscrowKrw <= 0) {
    return { ok: false, reasonCode: "NO_UNSPENT_BALANCE", messageKo: "환불할 미집행 에스크로 잔액이 없습니다.", updatedCampaign: campaign };
  }

  const perPledgeRefunds = allocateProportionalIntegerKrw(unspentEscrowKrw, campaign.pledges.map((p) => ({ id: p.pledgeId, weight: p.amountKrw })));
  const refunds: BackerRefundCalculation[] = campaign.pledges.map((pledge, idx) => ({
    pledgeId: pledge.pledgeId, backerId: pledge.backerId, backerDisplayName: pledge.backerDisplayName,
    originalPledgeKrw: pledge.amountKrw, refundAmountKrw: perPledgeRefunds[idx],
  }));
  const refundedSum = refunds.reduce((acc, row) => acc + row.refundAmountKrw, 0);
  if (refundedSum !== unspentEscrowKrw || campaign.totalReleasedKrw + refundedSum > campaign.totalEscrowKrw) {
    return { ok: false, reasonCode: "LEDGER_OVERFLOW", messageKo: "환불 합계가 미집행 잔액 상한과 일치하지 않습니다.", updatedCampaign: campaign };
  }

  const nextMilestones = campaign.milestones.map((ms) =>
    ms.status === "locked" ? { ...ms, status: "cancelled-refunded" as const, settlementMode: requestedMode } : ms,
  );
  return {
    ok: true, unspentEscrowKrw, refundMode: requestedMode, refunds, conservedExact: true,
    updatedCampaign: {
      ...campaign, status: "cancelled-refunded",
      simulatedRefundedKrw: isLive ? campaign.simulatedRefundedKrw : refundedSum,
      liveRefundedKrw: isLive ? refundedSum : campaign.liveRefundedKrw,
      totalRefundedKrw: refundedSum, milestones: nextMilestones, refunds,
    },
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
