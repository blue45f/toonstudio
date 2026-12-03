import {
  BadRequestException,
  Body,
  Controller,
  Get,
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
import type { ApiRevocationReasonCode } from "./ip-governance.repository";
import {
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
 * 받지 않는다. 빠진 항목은 서비스가 "확인되지 않음"으로 채운다.
 */
const IssueTrustSealBodySchema = z.object({
  seriesTitle: z.string().trim().min(1).max(200).optional(),
  verifiedStagesCount: z.number().int().min(0).max(100).optional(),
  totalStagesCount: z.number().int().min(1).max(100).optional(),
  commercialAssetsCleared: z.boolean().optional(),
  aiTrainingOptOut: z.boolean().optional(),
  voiceConsentVerified: z.boolean().optional(),
  globalLocalesCount: z.number().int().min(0).max(300).optional(),
  masterAuditHash: z.string().trim().min(1).max(200).optional(),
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
   */
  @Get("titles/:slug/trust-seal")
  async getTitleTrustSeal(
    @Param("slug") slug: string,
    @Res({ passthrough: true }) res?: HeaderResponseLike,
  ): Promise<ApiTrustSealLiveResponse> {
    const result = await this.governanceService.getLiveTrustSeal(slug);
    if (res && result.seal) {
      res.setHeader("TDM-Reservation", String(result.tdmReservation));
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
        "인증 발급 요청 형식이 올바르지 않아요. 확인 항목은 true·false로, 단계 수는 0 이상의 정수로 보내 주세요.",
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
    @Body()
    body: {
      readonly reasonCode: ApiRevocationReasonCode;
      readonly reasonDetail: string;
    },
  ): Promise<ApiIssuedTrustSealResponse> {
    return this.governanceService.revokeTrustSeal({
      slug,
      reasonCode: body.reasonCode,
      reasonDetail: body.reasonDetail,
    });
  }

  /** 재발급은 인증과 정산을 되살리므로 발급처럼 관리자만 한다. */
  @Post("titles/:slug/reissue")
  @UseGuards(AdminMutationGuard)
  async reissueTitleTrustSeal(
    @Param("slug") slug: string,
    @Body()
    body: {
      readonly replacementAssetLabel: string;
      readonly evidenceReferenceId: string;
    },
  ): Promise<ApiIssuedTrustSealResponse> {
    return this.governanceService.reissueTrustSeal({
      slug,
      replacementAssetLabel: body.replacementAssetLabel,
      evidenceReferenceId: body.evidenceReferenceId,
    });
  }

  /** 정산 실행은 금융 변경이라 관리자만 한다. */
  @Post("titles/:slug/escrow-settlement")
  @UseGuards(AdminMutationGuard)
  async executeTitleEscrowSettlement(
    @Param("slug") slug: string,
    @Body()
    body: {
      readonly grossRevenueKrw: number;
      readonly unrecoupedAdvanceKrw?: number;
      readonly creatorSplitPercent?: number;
    },
  ): Promise<ApiEscrowSettlementResponse> {
    return this.governanceService.executeEscrowSettlement({
      slug,
      grossRevenueKrw: body.grossRevenueKrw,
      unrecoupedAdvanceKrw: body.unrecoupedAdvanceKrw ?? 0,
      creatorSplitPercent: body.creatorSplitPercent ?? 60,
    });
  }

  @Get("titles/:slug/creator-alerts")
  getTitleCreatorAlerts(@Param("slug") slug: string): readonly CreatorGovernanceAlert[] {
    return this.governanceService.listCreatorAlerts(slug);
  }
}
