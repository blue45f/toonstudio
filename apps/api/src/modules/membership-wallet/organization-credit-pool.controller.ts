/**
 * organization-credit-pool.controller.ts — 조직 풀 지갑 HTTP 경계.
 * 조회·배분은 조직 구성원 권한을 서비스가 다시 확인하고, 운영자 지급은
 * AdminMutationGuard와 서비스의 관리자 확인을 함께 거친다.
 * 구매·충전 경로는 만들지 않는다.
 */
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
  UseGuards,
} from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { OrganizationCreditPoolService } from "./organization-credit-pool.service";

@Controller()
export class OrganizationCreditPoolController {
  constructor(
    @Inject(OrganizationCreditPoolService)
    private readonly service: OrganizationCreditPoolService,
  ) {}

  @Get("production/organizations/:organizationId/credit-pool")
  @Header("Cache-Control", "no-store, max-age=0")
  getOverview(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
  ) {
    return this.service.getOverview(userId, organizationId);
  }

  @Get("production/organizations/:organizationId/credit-pool/ledger")
  @Header("Cache-Control", "no-store, max-age=0")
  listLedger(
    @Headers("x-user-id") userId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Query("limit") limit?: string,
  ) {
    return this.service.listLedger(userId, organizationId, limit);
  }

  @Post("production/organizations/:organizationId/credit-pool/allocations/:userId")
  @Header("Cache-Control", "no-store, max-age=0")
  setAllocation(
    @Headers("x-user-id") actorId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Param("userId") targetUserId: string,
    @Body() body: { monthlyCap?: unknown },
  ) {
    return this.service.setAllocation(
      actorId, organizationId, targetUserId, body?.monthlyCap,
    );
  }

  @Post("admin/organizations/:organizationId/credit-pool/grants")
  @UseGuards(AdminMutationGuard)
  @Header("Cache-Control", "no-store, max-age=0")
  adminGrant(
    @Headers("x-user-id") adminId: string | undefined,
    @Param("organizationId") organizationId: string,
    @Body() body: {
      amount?: unknown;
      requestKey?: unknown;
      reason?: unknown;
      expiresInDays?: unknown;
    },
  ) {
    return this.service.adminGrant({
      adminId,
      organizationId,
      amount: body?.amount,
      requestKey: body?.requestKey,
      reason: body?.reason,
      expiresInDays: body?.expiresInDays,
    });
  }
}
