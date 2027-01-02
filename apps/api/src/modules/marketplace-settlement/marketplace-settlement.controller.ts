import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";

import type { Request } from "express";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { requireRecentAuthentication } from "../auth/step-up";
import { MarketplaceSettlementService } from "./marketplace-settlement.service";

@Controller()
export class MarketplaceSettlementController {
  constructor(
    @Inject(MarketplaceSettlementService)
    private readonly settlementService: MarketplaceSettlementService,
  ) {}

  @Get("marketplace/settlements/me/summary")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getMySummary(@Headers("x-user-id") userId?: string) {
    return this.settlementService.getSellerSummary(userId);
  }

  @Get("marketplace/settlements/me")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listMySettlements(
    @Headers("x-user-id") userId: string | undefined,
    @Query("status") status?: string,
    @Query("period") period?: string,
    @Query("limit") limit?: string,
  ) {
    return this.settlementService.listSellerSettlements(userId, {
      status,
      period,
      limit,
    });
  }

  @Get("marketplace/settlements/me/sales")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listMySales(
    @Headers("x-user-id") userId: string | undefined,
    @Query("period") period?: string,
  ) {
    return this.settlementService.listSellerSales(userId, period);
  }

  @Get("marketplace/settlements/me/:id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getMySettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    return this.settlementService.getSellerSettlement(userId, id);
  }

  @Post("marketplace/settlements/:id/request")
  @HttpCode(HttpStatus.OK)
  requestSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Req() request: Request,
  ) {
    requireRecentAuthentication(request);
    return this.settlementService.requestSettlement(userId, id);
  }

  @Post("marketplace/settlements/:id/cancel-request")
  @HttpCode(HttpStatus.OK)
  cancelSettlementRequest(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    return this.settlementService.cancelSettlementRequest(userId, id);
  }

  @Post("admin/marketplace/settlements/generate")
  @UseGuards(AdminMutationGuard)
  generateSettlements(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: { period?: unknown },
  ) {
    return this.settlementService.generateSettlements(userId, body?.period);
  }

  @Get("admin/marketplace/settlements")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAdminSettlements(
    @Headers("x-user-id") userId: string | undefined,
    @Query("status") status?: string,
    @Query("period") period?: string,
    @Query("sellerId") sellerId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.settlementService.listAdminSettlements(userId, {
      status,
      period,
      sellerId,
      limit,
    });
  }

  @Get("admin/marketplace/settlements/:id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getAdminSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
  ) {
    return this.settlementService.getAdminSettlement(userId, id);
  }

  @Post("admin/marketplace/settlements/:id/approve")
  @UseGuards(AdminMutationGuard)
  approveSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    requireRecentAuthentication(request);
    return this.settlementService.approveSettlement(userId, id, body);
  }

  @Post("admin/marketplace/settlements/:id/return")
  @UseGuards(AdminMutationGuard)
  returnSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.settlementService.returnSettlement(userId, id, body);
  }

  @Post("admin/marketplace/settlements/:id/pay")
  @UseGuards(AdminMutationGuard)
  paySettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    requireRecentAuthentication(request);
    return this.settlementService.paySettlement(userId, id, body);
  }

  @Post("admin/marketplace/settlements/:id/hold")
  @UseGuards(AdminMutationGuard)
  holdSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    requireRecentAuthentication(request);
    return this.settlementService.holdSettlement(userId, id, body);
  }

  @Post("admin/marketplace/settlements/:id/release")
  @UseGuards(AdminMutationGuard)
  releaseSettlement(
    @Headers("x-user-id") userId: string | undefined,
    @Param("id") id: string,
    @Req() request: Request,
  ) {
    requireRecentAuthentication(request);
    return this.settlementService.releaseSettlement(userId, id);
  }
}
