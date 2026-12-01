import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Query,
} from "@nestjs/common";

import { TeamSubscriptionBillingService } from "./team-subscription-billing.service";

/**
 * 팀 요금제 정기결제 API. 모든 경로는 조직 구성원만 접근할 수 있고,
 * 결제 수단 등록·과금·좌석 변경·해지·환불은 소유자·관리자만 할 수 있다.
 * 요청 본문 검증은 컨트롤러 경계가 아니라 서비스에서 수행한다.
 */
@Controller()
export class TeamSubscriptionBillingController {
  constructor(
    @Inject(TeamSubscriptionBillingService)
    private readonly service: TeamSubscriptionBillingService,
  ) {}

  @Get("team-subscriptions/:organizationId")
  @Header("Cache-Control", "no-store, max-age=0")
  getStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
  ) {
    return this.service.getStatus(userId, organizationId);
  }

  @Get("team-subscriptions/:organizationId/charges")
  @Header("Cache-Control", "no-store, max-age=0")
  listCharges(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Query("limit") limit?: string,
  ) {
    const parsed = limit === undefined ? undefined : Number(limit);
    return this.service.listCharges(userId, organizationId, parsed);
  }

  @Post("team-subscriptions/:organizationId/billing-key")
  @Header("Cache-Control", "no-store, max-age=0")
  issueBillingKey(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.issueBillingKey(userId, organizationId, body ?? {});
  }

  @Post("team-subscriptions/:organizationId/charges")
  @Header("Cache-Control", "no-store, max-age=0")
  chargeMonthly(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.chargeMonthly(userId, organizationId, body ?? {});
  }

  @Post("team-subscriptions/:organizationId/seats")
  @Header("Cache-Control", "no-store, max-age=0")
  updateSeats(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateSeats(userId, organizationId, body ?? {});
  }

  @Post("team-subscriptions/:organizationId/cancel")
  @Header("Cache-Control", "no-store, max-age=0")
  cancelSubscription(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
  ) {
    return this.service.cancelSubscription(userId, organizationId);
  }

  @Post("team-subscriptions/:organizationId/refund")
  @Header("Cache-Control", "no-store, max-age=0")
  refundLatestCharge(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.refundLatestCharge(userId, organizationId, body ?? {});
  }
}
