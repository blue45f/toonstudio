import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";

import type { CreatorGovernanceAlert } from "./ip-governance-notification.service";
import { IpGovernanceOperatorGuard } from "./ip-governance.guard";
import { API_REVOCATION_REASON_CODES } from "./ip-governance.repository";
import {
  DEFAULT_TOTAL_STAGES_COUNT,
  IpGovernanceService,
  type ApiEscrowSettlementResponse,
  type ApiIssuedTrustSealResponse,
  type ApiTrustSealLiveResponse,
} from "./ip-governance.service";

interface HeaderResponseLike {
  setHeader(name: string, value: string): void;
}

/**
 * 인증 발급 본문. 확인 항목은 운영자가 밝힌 값만 쓰므로 문자열 "false"처럼 참으로 읽힐 수 있는 값은
 * 받지 않는다. 빠진 항목은 서비스가 "확인되지 않음"으로 채운다. 확인한 단계 수는 전체 단계 수
 * (밝히지 않으면 DEFAULT_TOTAL_STAGES_COUNT)를 넘을 수 없다.
 */
const IssueTrustSealBodySchema = z
  .object({
    seriesTitle: z.string().trim().min(1).max(200).optional(),
    verifiedStagesCount: z.number().int().min(0).max(100).optional(),
    totalStagesCount: z.number().int().min(1).max(100).optional(),
    commercialAssetsCleared: z.boolean().optional(),
    aiTrainingOptOut: z.boolean().optional(),
    voiceConsentVerified: z.boolean().optional(),
    globalLocalesCount: z.number().int().min(0).max(300).optional(),
    masterAuditHash: z.string().trim().min(1).max(200).optional(),
  })
  .refine(
    (body) =>
      body.verifiedStagesCount === undefined ||
      body.verifiedStagesCount <= (body.totalStagesCount ?? DEFAULT_TOTAL_STAGES_COUNT),
    { path: ["verifiedStagesCount"] },
  );

/** 철회 본문. 사유 코드는 정본 목록 안에서만 받고, 독자·창작자에게 보일 사유 설명은 비워 둘 수 없다. */
const RevokeTrustSealBodySchema = z.object({
  reasonCode: z.enum(API_REVOCATION_REASON_CODES),
  reasonDetail: z.string().trim().min(1).max(500),
});

/**
 * 재발급 본문. 대체 소재와 그 증빙 참조 ID가 있어야 한다. 대체 소재로 철회 사유가 무너뜨린 확인 항목을 다시
 * 확인했으면 그 항목을 함께 밝힌다. 어떤 항목을 받을지는 철회 사유에 따라 서비스(REVOCATION_REASON_FACT)가 정한다.
 */
const ReissueTrustSealBodySchema = z.object({
  replacementAssetLabel: z.string().trim().min(1).max(200),
  evidenceReferenceId: z.string().trim().min(1).max(200),
  commercialAssetsCleared: z.boolean().optional(),
  voiceConsentVerified: z.boolean().optional(),
  verifiedStagesCount: z.number().int().min(0).max(100).optional(),
});

/** 정산 본문. 금액은 0 이상의 원 단위 정수, 창작자 배분율은 0~100 사이 숫자다. */
const EscrowSettlementBodySchema = z.object({
  grossRevenueKrw: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  unrecoupedAdvanceKrw: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  creatorSplitPercent: z.number().min(0).max(100).optional(),
});

@Controller("ip-governance")
export class IpGovernanceController {
  constructor(
    @Inject(IpGovernanceService)
    private readonly governanceService: IpGovernanceService,
  ) {}

  /**
   * 공개 조회. 발급된 인증이 없으면 `effectiveStatus: "not-issued"`를 돌려주고 아무것도 만들지 않는다.
   * 인증이 없을 때는 권리자를 대신한 진술이 되지 않도록 TDM 예약·인증 해시 헤더를 붙이지 않는다.
   * 인증이 있어도 AI 학습 거부 여부를 밝히지 않았으면(tdmReservation null) TDM 예약 헤더는 붙이지 않는다.
   */
  @Get("titles/:slug/trust-seal")
  @Header("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600")
  async getTitleTrustSeal(
    @Param("slug") slug: string,
    @Res({ passthrough: true }) res?: HeaderResponseLike,
  ): Promise<ApiTrustSealLiveResponse> {
    const result = await this.governanceService.getLiveTrustSeal(slug);
    if (res && result.seal) {
      if (result.tdmReservation !== null) {
        res.setHeader("TDM-Reservation", String(result.tdmReservation));
      }
      res.setHeader("X-ToonStudio-Seal-Digest", result.seal.sealDigestHash);
    }
    return result;
  }

  /** 발급은 모든 독자에게 보이는 진술이자 정산 조건이라 관리자만 한다(AdminMutationGuard 정책). */
  @Post("titles/:slug/trust-seal")
  @UseGuards(AdminMutationGuard)
  async issueTitleTrustSeal(
    @Param("slug") slug: string,
    @Body() body: unknown,
  ): Promise<ApiIssuedTrustSealResponse> {
    const parsed = IssueTrustSealBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        "인증 발급 요청 형식이 올바르지 않아요. 확인 항목은 true·false로, 단계 수는 0 이상의 정수로 보내 주세요. 확인한 단계 수는 전체 단계 수(기본 10)를 넘을 수 없어요.",
      );
    }
    const input = parsed.data;
    return this.governanceService.issueTrustSeal({
      slug,
      seriesTitle: input.seriesTitle ?? slug,
      verifiedStagesCount: input.verifiedStagesCount,
      totalStagesCount: input.totalStagesCount,
      commercialAssetsCleared: input.commercialAssetsCleared,
      aiTrainingOptOut: input.aiTrainingOptOut,
      voiceConsentVerified: input.voiceConsentVerified,
      globalLocalesCount: input.globalLocalesCount,
      masterAuditHash: input.masterAuditHash,
    });
  }

  /** 철회는 인증을 내리고 정산을 멈추는 중재 조치라 관리자와 운영자가 함께 할 수 있다. */
  @Post("titles/:slug/revoke")
  @UseGuards(IpGovernanceOperatorGuard)
  async revokeTitleTrustSeal(
    @Param("slug") slug: string,
    @Body() body: unknown,
  ): Promise<ApiIssuedTrustSealResponse> {
    const parsed = RevokeTrustSealBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        `인증 철회 요청 형식이 올바르지 않아요. 철회 사유 코드(${API_REVOCATION_REASON_CODES.join("·")})와 사유 설명을 함께 보내 주세요.`,
      );
    }
    return this.governanceService.revokeTrustSeal({
      slug,
      reasonCode: parsed.data.reasonCode,
      reasonDetail: parsed.data.reasonDetail,
    });
  }

  /** 재발급은 인증과 정산을 되살리므로 발급처럼 관리자만 한다. */
  @Post("titles/:slug/reissue")
  @UseGuards(AdminMutationGuard)
  async reissueTitleTrustSeal(
    @Param("slug") slug: string,
    @Body() body: unknown,
  ): Promise<ApiIssuedTrustSealResponse> {
    const parsed = ReissueTrustSealBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        "재발급 요청 형식이 올바르지 않아요. 대체 소재 이름과 증빙 참조 ID를 함께 보내고, 다시 밝히는 확인 항목은 true·false나 0 이상의 정수로 보내 주세요.",
      );
    }
    const { replacementAssetLabel, evidenceReferenceId, ...redeclared } = parsed.data;
    return this.governanceService.reissueTrustSeal({
      slug,
      replacementAssetLabel,
      evidenceReferenceId,
      redeclared,
    });
  }

  /** 정산 실행은 금융 변경이라 관리자만 한다. */
  @Post("titles/:slug/escrow-settlement")
  @UseGuards(AdminMutationGuard)
  async executeTitleEscrowSettlement(
    @Param("slug") slug: string,
    @Body() body: unknown,
  ): Promise<ApiEscrowSettlementResponse> {
    const parsed = EscrowSettlementBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        "정산 요청 형식이 올바르지 않아요. 금액은 0 이상의 원 단위 정수로, 창작자 배분율은 0~100 사이 숫자로 보내 주세요.",
      );
    }
    return this.governanceService.executeEscrowSettlement({
      slug,
      grossRevenueKrw: parsed.data.grossRevenueKrw,
      unrecoupedAdvanceKrw: parsed.data.unrecoupedAdvanceKrw ?? 0,
      creatorSplitPercent: parsed.data.creatorSplitPercent ?? 60,
    });
  }

  /**
   * 정산 보류 알림에는 철회 사유 상세와 조치 안내가 담기므로 공개 조회가 아니다.
   * 작품 slug만으로 창작자 소유권을 확인할 수 없어, 철회와 같은 관리자·운영자 권한으로 제한한다.
   */
  @Get("titles/:slug/creator-alerts")
  @UseGuards(IpGovernanceOperatorGuard)
  @Header("Cache-Control", "private, no-store")
  getTitleCreatorAlerts(@Param("slug") slug: string): readonly CreatorGovernanceAlert[] {
    return this.governanceService.listCreatorAlerts(slug);
  }
}
