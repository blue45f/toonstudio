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
 * 팀 요금제(구독 티어·장부 정산) API. 모든 경로는 조직 구성원만 접근할 수 있고,
 * 요금제 선택·장부 기록·상태 변경·해지는 소유자·관리자만 할 수 있다.
 * 사업자 등록 전이라 실제 결제는 하지 않는다(Toss 제외). 청구 기록은
 * 월 이용료 장부 항목이다. 요청 본문 검증은 컨트롤러 경계가 아니라
 * 서비스에서 수행한다.
 */
@Controller()
export class TeamSubscriptionBillingController {
  constructor(
    @Inject(TeamSubscriptionBillingService)
    private readonly service: TeamSubscriptionBillingService,
  ) {}

  /**
   * 요금제 목록. 정적 경로라 `:organizationId` 경로보다 먼저 둔다.
   * Express는 등록 순서대로 맞추기 때문에 순서가 바뀌면 "tiers"가
   * 조직 ID로 해석된다.
   */
  @Get("team-subscriptions/tiers")
  @Header("Cache-Control", "no-store, max-age=0")
  listTiers() {
    return this.service.listTiers();
  }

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

  @Post("team-subscriptions/:organizationId/tier")
  @Header("Cache-Control", "no-store, max-age=0")
  assignTier(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.assignTier(userId, organizationId, body ?? {});
  }

  @Post("team-subscriptions/:organizationId/ledger-charge")
  @Header("Cache-Control", "no-store, max-age=0")
  recordLedgerCharge(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
  ) {
    return this.service.recordLedgerCharge(userId, organizationId);
  }

  @Post("team-subscriptions/:organizationId/status")
  @Header("Cache-Control", "no-store, max-age=0")
  setStatus(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: unknown,
  ) {
    return this.service.setStatus(userId, organizationId, body ?? {});
  }

  @Post("team-subscriptions/:organizationId/cancel")
  @Header("Cache-Control", "no-store, max-age=0")
  cancelSubscription(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
  ) {
    return this.service.cancelSubscription(userId, organizationId);
  }
}
