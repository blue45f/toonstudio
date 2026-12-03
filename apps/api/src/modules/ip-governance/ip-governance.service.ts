import { Inject, Injectable, NotFoundException } from "@nestjs/common";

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
 * 없으면 "발급되지 않음"을 돌려준다. 예전 조회는 처음 보는 slug마다 모든 항목이 참인 인증을 만들어
 * 저장했지만, `IP_GOVERNANCE_POOL`이 어디에서도 주입되지 않아(ip-governance.module.ts·app.module.ts)
 * 그 인증은 프로세스 메모리에만 있었다. 배포로 프로세스가 다시 뜨면 사라지므로 데이터 이관은 필요 없다.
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
  async issueTrustSeal(input: {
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
  }): Promise<ApiIssuedTrustSealResponse> {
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
    const seal: ApiReaderTrustSeal = {
      ...base,
      sealDigestHash: computeSealDigest(base),
    };
    await this.repository.saveSeal(seal);
    return this.describeIssuedSeal(seal);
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

  /** 대체 소재 증빙으로 새 해시의 인증을 다시 발급한다. 이전 인증이 밝힌 사실을 그대로 옮기고 새로 보태지 않는다. */
  async reissueTrustSeal(params: {
    readonly slug: string;
    readonly replacementAssetLabel: string;
    readonly evidenceReferenceId: string;
    readonly reissuedAtIso?: string;
  }): Promise<ApiIssuedTrustSealResponse> {
    const current = await this.requireIssuedSeal(params.slug);
    const reissuedAtIso = params.reissuedAtIso ?? new Date().toISOString();
    await this.repository.saveSupersededSealHash(params.slug, current.sealDigestHash);
    const restored = await this.issueTrustSeal({
      slug: params.slug,
      seriesTitle: current.seriesTitle,
      verifiedStagesCount: current.verifiedStagesCount,
      totalStagesCount: current.totalStagesCount,
      commercialAssetsCleared: current.commercialAssetsCleared,
      aiTrainingOptOut: current.aiTrainingOptOut,
      voiceConsentVerified: current.voiceConsentVerified,
      globalLocalesCount: current.globalLocalesCount,
      masterAuditHash: fnv1aHex(
        `${current.masterAuditHash}:${params.evidenceReferenceId}:${params.replacementAssetLabel}`,
      ),
      issuedAtIso: reissuedAtIso,
    });
    this.notifications.notifyReissuanceRestored({
      slug: params.slug,
      seriesTitle: current.seriesTitle,
      replacementAssetLabel: params.replacementAssetLabel,
      occurredAtIso: reissuedAtIso,
    });
    return restored;
  }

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
    const matchedRevocation = await this.repository.findRevocationBySealHash(seal.sealDigestHash);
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
