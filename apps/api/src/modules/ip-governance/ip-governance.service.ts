import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";

import {
  IpGovernanceNotificationService,
  type CreatorGovernanceAlert,
} from "./ip-governance-notification.service";
import {
  IpGovernanceRepository,
  type ApiReaderTrustSeal,
  type ApiRevocationReasonCode,
  type ApiRevocationRecord,
  type ApiTrustSealLevel,
} from "./ip-governance.repository";

/** 운영자가 발급한 인증이 있는 작품의 응답. */
export interface ApiIssuedTrustSealResponse {
  readonly seal: ApiReaderTrustSeal;
  readonly effectiveStatus: "active" | "revoked";
  readonly effectiveLevel: ApiTrustSealLevel;
  readonly matchedRevocation: ApiRevocationRecord | null;
  /** AI 학습 거부를 밝혔으면 1, 거부하지 않는다고 밝혔으면 0, 밝히지 않았으면 null(TDM 예약 헤더 없음). */
  readonly tdmReservation: 1 | 0 | null;
  readonly summary: string;
  readonly supersededSealDigestHash: string | null;
}

/**
 * 발급된 인증이 없는 작품의 응답. 권리자를 대신해 아무것도 진술하지 않으므로
 * 인증 내용(`seal`)과 TDM 예약(`tdmReservation`)이 모두 비어 있다.
 */
export interface ApiNotIssuedTrustSealResponse {
  readonly seal: null;
  readonly effectiveStatus: "not-issued";
  readonly effectiveLevel: "unverified";
  readonly matchedRevocation: null;
  readonly tdmReservation: null;
  readonly summary: string;
  readonly supersededSealDigestHash: string | null;
}

export type ApiTrustSealLiveResponse = ApiIssuedTrustSealResponse | ApiNotIssuedTrustSealResponse;

export const TRUST_SEAL_NOT_ISSUED_SUMMARY = "발급된 인증이 없어요";

/** 발급 요청이 전체 단계 수를 밝히지 않았을 때 쓰는 값. 확인한 단계 수는 이 값을 넘을 수 없다. */
export const DEFAULT_TOTAL_STAGES_COUNT = 10;

interface IssueTrustSealInput {
  readonly slug: string;
  readonly seriesTitle: string;
  readonly verifiedStagesCount?: number;
  readonly totalStagesCount?: number;
  readonly commercialAssetsCleared?: boolean;
  readonly aiTrainingOptOut?: boolean | null;
  readonly voiceConsentVerified?: boolean;
  readonly globalLocalesCount?: number;
  readonly masterAuditHash?: string;
  readonly issuedAtIso?: string;
}

export interface ApiEscrowSettlementResponse {
  readonly slug: string;
  readonly action: "release" | "hold";
  readonly grossRevenueKrw: number;
  readonly advanceRecoupedKrw: number;
  readonly creatorPayoutKrw: number;
  readonly studioShareKrw: number;
  readonly reason: string;
  readonly settlementFinalityHash: string;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function computeSealDigest(base: Omit<ApiReaderTrustSeal, "sealDigestHash">): string {
  return fnv1aHex(
    JSON.stringify({
      seriesTitle: base.seriesTitle,
      level: base.level,
      verifiedStagesCount: base.verifiedStagesCount,
      totalStagesCount: base.totalStagesCount,
      commercialAssetsCleared: base.commercialAssetsCleared,
      aiTrainingOptOut: base.aiTrainingOptOut,
      voiceConsentVerified: base.voiceConsentVerified,
      globalLocalesCount: base.globalLocalesCount,
      masterAuditHash: base.masterAuditHash,
    }),
  );
}

/**
 * TDMRep 예약 값. 운영자가 밝힌 값만 옮기고, 밝히지 않은 값(null, 예전 기록의 빈 칸)은 "허용"으로 읽지 않고 null로 둔다.
 */
function toTdmReservation(aiTrainingOptOut: boolean | null | undefined): 1 | 0 | null {
  if (aiTrainingOptOut === true) return 1;
  if (aiTrainingOptOut === false) return 0;
  return null;
}

/** 철회 사유가 무너뜨리는 확인 항목. */
export type ReissuableTrustFact = "commercialAssetsCleared" | "voiceConsentVerified" | "verifiedStagesCount";

/**
 * 철회 사유 코드별로 무너진 확인 항목. 재발급은 이 항목을 이전 인증에서 옮기지 않는다.
 * 폰트 만료·외부 소재 회수는 상업 소재 사용권을, 성우 계약 해지는 음성권 계약을, 법무·운영 보류는 단계별 검수를 무너뜨린다.
 */
export const REVOCATION_REASON_FACT: Readonly<Record<ApiRevocationReasonCode, ReissuableTrustFact>> = {
  "font-license-expired": "commercialAssetsCleared",
  "asset-takedown": "commercialAssetsCleared",
  "voice-contract-terminated": "voiceConsentVerified",
  "manual-compliance-hold": "verifiedStagesCount",
};

/** 창작자 알림·오류 안내에 쓰는 확인 항목 이름. */
const TRUST_FACT_LABELS: Readonly<Record<ReissuableTrustFact, string>> = {
  commercialAssetsCleared: "상업 소재 사용권",
  voiceConsentVerified: "성우 음성권 계약",
  verifiedStagesCount: "단계별 검수",
};

/** 재발급 때 운영자가 대체 소재로 다시 확인해 밝힌 항목. 철회 사유가 무너뜨린 항목만 받는다. */
export interface ReissueRedeclaredFacts {
  readonly commercialAssetsCleared?: boolean;
  readonly voiceConsentVerified?: boolean;
  readonly verifiedStagesCount?: number;
}

interface ReissuedFacts {
  readonly commercialAssetsCleared: boolean;
  readonly voiceConsentVerified: boolean;
  readonly verifiedStagesCount: number;
}

/**
 * 재발급 인증의 확인 항목을 정한다. 철회 사유가 무너뜨린 항목은 이전 인증에서 옮기지 않고, 운영자가 다시 밝힌 값이
 * 없으면 "확인되지 않음"(false·0)으로 둔다. 철회 사유와 관련 없는 항목을 다시 밝히면 400이다(그런 변경은 새 발급으로 한다).
 */
function resolveReissuedFacts(
  current: ApiReaderTrustSeal,
  revokedFact: ReissuableTrustFact | null,
  redeclared: ReissueRedeclaredFacts,
): ReissuedFacts {
  const redeclaredFacts = (Object.keys(redeclared) as ReissuableTrustFact[]).filter(
    (fact) => redeclared[fact] !== undefined,
  );
  if (redeclaredFacts.some((fact) => fact !== revokedFact)) {
    throw new BadRequestException(
      revokedFact
        ? `재발급에서는 철회 사유와 관련된 확인 항목(${TRUST_FACT_LABELS[revokedFact]}: ${revokedFact})만 다시 밝힐 수 있어요. 다른 항목을 바꾸려면 인증을 새로 발급해 주세요.`
        : "철회되지 않은 인증은 재발급할 때 확인 항목을 다시 밝힐 수 없어요. 항목을 바꾸려면 인증을 새로 발급해 주세요.",
    );
  }
  if (redeclared.verifiedStagesCount !== undefined && redeclared.verifiedStagesCount > current.totalStagesCount) {
    throw new BadRequestException(
      `확인한 단계 수는 전체 단계 수(${current.totalStagesCount})를 넘을 수 없어요. 단계 수를 고쳐 다시 보내 주세요.`,
    );
  }
  return {
    commercialAssetsCleared:
      revokedFact === "commercialAssetsCleared"
        ? (redeclared.commercialAssetsCleared ?? false)
        : current.commercialAssetsCleared,
    voiceConsentVerified:
      revokedFact === "voiceConsentVerified" ? (redeclared.voiceConsentVerified ?? false) : current.voiceConsentVerified,
    verifiedStagesCount:
      revokedFact === "verifiedStagesCount" ? (redeclared.verifiedStagesCount ?? 0) : current.verifiedStagesCount,
  };
}

function isTrustFactConfirmed(seal: ApiReaderTrustSeal, fact: ReissuableTrustFact): boolean {
  return fact === "verifiedStagesCount" ? seal.verifiedStagesCount > 0 : seal[fact] === true;
}

function summarizeActiveSeal(level: ApiTrustSealLevel): string {
  if (level === "verified-10-stage") return "클린 IP 10단계 실시간 유효";
  if (level === "verified-commercial") return "상업 클린 소재 실시간 유효";
  return "저작권 인증 대기";
}

/**
 * 작품별 Reader Trust Seal 발급·조회, 철회 원장 등록(+창작자 보류 알림), 대체 소재 재발급(+복구 알림),
 * 철회 연동 에스크로 정산을 처리한다.
 *
 * 인증은 운영자 가드를 거친 발급(POST)으로만 생긴다. 공개 조회(GET)는 발급된 인증을 읽기만 하고,
 * 없으면 "발급되지 않음"을 돌려준다. 이전 수동 스키마에 남은 인증은 발급 출처가 확인된
 * 레코드와 구별할 수 없어 공개 응답에 사용하지 않는다.
 */
@Injectable()
export class IpGovernanceService {
  constructor(
    @Inject(IpGovernanceRepository)
    private readonly repository: IpGovernanceRepository,
    @Inject(IpGovernanceNotificationService)
    private readonly notifications: IpGovernanceNotificationService,
  ) {}

  /**
   * 운영자가 밝힌 사실만 담아 인증을 발급한다. 빠진 확인 항목은 "확인되지 않음"(false·0)으로 두므로
   * 제목만 보내면 `unverified` 인증이 된다. AI 학습 거부는 밝히지 않으면 null로 두어 TDM 예약을 진술하지 않는다.
   */
  async issueTrustSeal(input: IssueTrustSealInput): Promise<ApiIssuedTrustSealResponse> {
    const seal = this.buildTrustSeal(input);
    await this.repository.saveSeal(seal);
    return this.describeIssuedSeal(seal);
  }

  private buildTrustSeal(input: IssueTrustSealInput): ApiReaderTrustSeal {
    const verifiedStagesCount = input.verifiedStagesCount ?? 0;
    const totalStagesCount = input.totalStagesCount ?? DEFAULT_TOTAL_STAGES_COUNT;
    const commercialAssetsCleared = input.commercialAssetsCleared ?? false;
    const aiTrainingOptOut = input.aiTrainingOptOut ?? null;
    const voiceConsentVerified = input.voiceConsentVerified ?? false;
    const globalLocalesCount = Math.max(0, Math.floor(input.globalLocalesCount ?? 0));
    const issuedAtIso = input.issuedAtIso ?? new Date().toISOString();
    const masterAuditHash =
      input.masterAuditHash ?? fnv1aHex(`toonstudio:${input.slug}:${input.seriesTitle}`);

    let level: ApiTrustSealLevel = "unverified";
    if (
      commercialAssetsCleared &&
      verifiedStagesCount >= 10 &&
      verifiedStagesCount === totalStagesCount &&
      voiceConsentVerified
    ) {
      level = "verified-10-stage";
    } else if (commercialAssetsCleared && verifiedStagesCount > 0) {
      level = "verified-commercial";
    }

    const base: Omit<ApiReaderTrustSeal, "sealDigestHash"> = {
      sealSchemaVersion: 1,
      slug: input.slug,
      seriesTitle: input.seriesTitle,
      level,
      verifiedStagesCount,
      totalStagesCount,
      commercialAssetsCleared,
      aiTrainingOptOut,
      voiceConsentVerified,
      globalLocalesCount,
      masterAuditHash,
      issuedAtIso,
    };
    return { ...base, sealDigestHash: computeSealDigest(base) };
  }

  /**
   * 공개 조회. 발급된 인증을 읽기만 하며, 없을 때도 새로 만들거나 저장하지 않는다.
   * 이전 인증 해시는 인증과 같은 행에만 저장되므로(재발급은 발급된 인증이 있어야 한다) 인증이 없으면 다시 조회하지 않는다.
   */
  async getLiveTrustSeal(slug: string): Promise<ApiTrustSealLiveResponse> {
    const seal = await this.repository.findSealBySlug(slug);
    if (!seal) {
      return {
        seal: null,
        effectiveStatus: "not-issued",
        effectiveLevel: "unverified",
        matchedRevocation: null,
        tdmReservation: null,
        summary: TRUST_SEAL_NOT_ISSUED_SUMMARY,
        supersededSealDigestHash: null,
      };
    }
    return this.describeIssuedSeal(seal);
  }

  async revokeTrustSeal(params: {
    readonly slug: string;
    readonly reasonCode: ApiRevocationReasonCode;
    readonly reasonDetail: string;
    readonly revokedAtIso?: string;
  }): Promise<ApiIssuedTrustSealResponse> {
    const current = await this.requireIssuedSeal(params.slug);
    const revokedAtIso = params.revokedAtIso ?? new Date().toISOString();
    const record: ApiRevocationRecord = {
      revocationId: `REV-${fnv1aHex(`${params.slug}:${params.reasonCode}:${current.sealDigestHash}`).slice(6)}`,
      slug: params.slug,
      sealDigestHash: current.sealDigestHash,
      reasonCode: params.reasonCode,
      reasonDetail: params.reasonDetail,
      revokedAtIso,
    };
    await this.repository.saveRevocation(record);
    this.notifications.notifyRevocationHold({
      slug: params.slug,
      seriesTitle: current.seriesTitle,
      reasonCode: params.reasonCode,
      reasonDetail: params.reasonDetail,
      occurredAtIso: revokedAtIso,
    });
    return this.describeIssuedSeal(current);
  }

  /**
   * 대체 소재 증빙으로 새 해시의 인증을 다시 발급한다. 이전 인증이 밝힌 사실을 옮기되 새로 보태지 않으며,
   * 철회 사유가 무너뜨린 확인 항목(REVOCATION_REASON_FACT)은 옮기지 않는다. 운영자가 대체 소재로 그 항목을 다시
   * 확인했으면 `redeclared`로 밝혀야 한다. 새 인증이 미인증 수준이면 정산 보류가 이어진다고 알리고, 아니면 보류 해제를 알린다.
   */
  async reissueTrustSeal(params: {
    readonly slug: string;
    readonly replacementAssetLabel: string;
    readonly evidenceReferenceId: string;
    readonly redeclared?: ReissueRedeclaredFacts;
    readonly reissuedAtIso?: string;
  }): Promise<ApiIssuedTrustSealResponse> {
    const current = await this.requireIssuedSeal(params.slug);
    const revocation = await this.repository.findTitleRevocation(params.slug, current.sealDigestHash);
    const revokedFact = revocation ? REVOCATION_REASON_FACT[revocation.reasonCode] : null;
    // 형식이 틀린 재발급은 이전 인증 해시를 남기기 전에 막는다.
    const facts = resolveReissuedFacts(current, revokedFact, params.redeclared ?? {});
    const reissuedAtIso = params.reissuedAtIso ?? new Date().toISOString();
    const reissuedSeal = this.buildTrustSeal({
      slug: params.slug,
      seriesTitle: current.seriesTitle,
      verifiedStagesCount: facts.verifiedStagesCount,
      totalStagesCount: current.totalStagesCount,
      commercialAssetsCleared: facts.commercialAssetsCleared,
      aiTrainingOptOut: current.aiTrainingOptOut,
      voiceConsentVerified: facts.voiceConsentVerified,
      globalLocalesCount: current.globalLocalesCount,
      masterAuditHash: fnv1aHex(
        `${current.masterAuditHash}:${params.evidenceReferenceId}:${params.replacementAssetLabel}`,
      ),
      issuedAtIso: reissuedAtIso,
    });
    if (!await this.repository.replaceSeal(reissuedSeal, current.sealDigestHash)) {
      throw new ConflictException("인증이 변경됐어요. 최신 인증 상태를 확인한 뒤 다시 시도해 주세요.");
    }
    const restored = await this.describeIssuedSeal(reissuedSeal);
    if (restored.effectiveLevel === "unverified") {
      this.notifications.notifyReissuanceHeld({
        slug: params.slug,
        seriesTitle: current.seriesTitle,
        reasonCode: revocation?.reasonCode ?? "reissued",
        pendingFactLabel:
          revokedFact && !isTrustFactConfirmed(restored.seal, revokedFact) ? TRUST_FACT_LABELS[revokedFact] : null,
        occurredAtIso: reissuedAtIso,
      });
    } else {
      this.notifications.notifyReissuanceRestored({
        slug: params.slug,
        seriesTitle: current.seriesTitle,
        replacementAssetLabel: params.replacementAssetLabel,
        occurredAtIso: reissuedAtIso,
      });
    }
    return restored;
  }

  /**
   * 정산을 실행한다. 발급된 인증이 없거나, 철회됐거나, 아직 미인증 수준(`unverified`)이면 지급하지 않고 보류한다.
   * 지급은 활성이면서 운영자가 확인 항목을 밝혀 인증 수준에 오른 인증에서만 한다.
   */
  async executeEscrowSettlement(params: {
    readonly slug: string;
    readonly grossRevenueKrw: number;
    readonly unrecoupedAdvanceKrw: number;
    readonly creatorSplitPercent: number;
  }): Promise<ApiEscrowSettlementResponse> {
    const live = await this.getLiveTrustSeal(params.slug);
    const gross = Math.max(0, Math.round(params.grossRevenueKrw));
    const advance = Math.max(0, Math.round(params.unrecoupedAdvanceKrw));

    if (!live.seal) {
      return {
        slug: params.slug,
        action: "hold",
        grossRevenueKrw: gross,
        advanceRecoupedKrw: 0,
        creatorPayoutKrw: 0,
        studioShareKrw: 0,
        reason: "발급된 트러스트 배지가 없어 정산을 보류해요. 운영자가 배지를 발급한 뒤 다시 실행해 주세요.",
        settlementFinalityHash: fnv1aHex(`hold:${params.slug}:${gross}:not-issued`),
      };
    }

    if (live.effectiveStatus !== "active") {
      return {
        slug: params.slug,
        action: "hold",
        grossRevenueKrw: gross,
        advanceRecoupedKrw: 0,
        creatorPayoutKrw: 0,
        studioShareKrw: 0,
        reason: `트러스트 배지 비활성(${live.summary}) — 배지 재발급 완료 시까지 정산 보류`,
        settlementFinalityHash: fnv1aHex(`hold:${params.slug}:${gross}:${live.seal.sealDigestHash}`),
      };
    }

    if (live.effectiveLevel === "unverified") {
      return {
        slug: params.slug,
        action: "hold",
        grossRevenueKrw: gross,
        advanceRecoupedKrw: 0,
        creatorPayoutKrw: 0,
        studioShareKrw: 0,
        reason:
          "트러스트 배지가 미인증 수준(저작권 인증 대기)이라 정산을 보류해요. 확인 항목을 밝혀 인증을 다시 발급한 뒤 실행해 주세요.",
        settlementFinalityHash: fnv1aHex(`hold:${params.slug}:${gross}:${live.seal.sealDigestHash}:unverified`),
      };
    }

    const advanceRecoupedKrw = Math.min(gross, advance);
    const distributable = gross - advanceRecoupedKrw;
    const creatorPayoutKrw = Math.round((distributable * params.creatorSplitPercent) / 100);
    const studioShareKrw = distributable - creatorPayoutKrw;

    return {
      slug: params.slug,
      action: "release",
      grossRevenueKrw: gross,
      advanceRecoupedKrw,
      creatorPayoutKrw,
      studioShareKrw,
      reason: "클린 IP 트러스트 배지 유효 — 1원 단위 정산 지급 승인",
      settlementFinalityHash: fnv1aHex(
        JSON.stringify({
          slug: params.slug,
          gross,
          advanceRecoupedKrw,
          creatorPayoutKrw,
          studioShareKrw,
          sealDigestHash: live.seal.sealDigestHash,
        }),
      ),
    };
  }

  listCreatorAlerts(slug: string): readonly CreatorGovernanceAlert[] {
    return this.notifications.listAlertsForSlug(slug);
  }

  private async requireIssuedSeal(slug: string): Promise<ApiReaderTrustSeal> {
    const seal = await this.repository.findSealBySlug(slug);
    if (!seal) {
      throw new NotFoundException("이 작품에는 발급된 트러스트 배지가 없어요. 먼저 배지를 발급해 주세요.");
    }
    return seal;
  }

  private async describeIssuedSeal(seal: ApiReaderTrustSeal): Promise<ApiIssuedTrustSealResponse> {
    const matchedRevocation = await this.repository.findTitleRevocation(seal.slug, seal.sealDigestHash);
    return {
      seal,
      effectiveStatus: matchedRevocation ? "revoked" : "active",
      effectiveLevel: matchedRevocation ? "unverified" : seal.level,
      matchedRevocation,
      tdmReservation: toTdmReservation(seal.aiTrainingOptOut),
      summary: matchedRevocation
        ? `인증 철회됨 (${matchedRevocation.reasonCode}: ${matchedRevocation.reasonDetail})`
        : summarizeActiveSeal(seal.level),
      supersededSealDigestHash: await this.repository.findSupersededSealHash(seal.slug),
    };
  }
}
