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
  UseGuards,
} from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { CorporateBillingService } from "./corporate-billing.service";

/**
 * 법인 결제·세금계산서 장부 API. 조직 경로는 조직 구성원만 접근할
 * 수 있고, 발행·기록은 소유자·관리자만, 취소·확인은 관리자만 한다.
 * 사업자 등록 전이라 실제 결제는 하지 않는다 (장부만 기록한다).
 */
@Controller()
export class CorporateBillingController {
  constructor(
    @Inject(CorporateBillingService)
    private readonly billingService: CorporateBillingService,
  ) {}

  @Get("organizations/:organizationId/corporate-billing/report")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getReport(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Query("period") period?: string,
  ) {
    return this.billingService.getReport(userId, organizationId, period);
  }

  @Get("organizations/:organizationId/tax-invoices")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listTaxInvoices(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
  ) {
    return this.billingService.listTaxInvoices(userId, organizationId, {
      status,
      limit,
    });
  }

  @Post("organizations/:organizationId/tax-invoices")
  @HttpCode(HttpStatus.OK)
  issueTaxInvoice(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.issueTaxInvoice(userId, organizationId, body ?? {});
  }

  @Get("organizations/:organizationId/tax-invoices/:id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getTaxInvoice(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
  ) {
    return this.billingService.getTaxInvoice(userId, organizationId, id ?? "");
  }

  @Get("organizations/:organizationId/corporate-payments")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listCorporatePayments(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Query("status") status?: string,
    @Query("period") period?: string,
    @Query("limit") limit?: string,
  ) {
    return this.billingService.listCorporatePayments(userId, organizationId, {
      status,
      period,
      limit,
    });
  }

  @Post("organizations/:organizationId/corporate-payments")
  @HttpCode(HttpStatus.OK)
  createCorporatePayment(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.createCorporatePayment(userId, organizationId, body ?? {});
  }

  @Get("organizations/:organizationId/corporate-payments/:id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getCorporatePayment(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
  ) {
    return this.billingService.getCorporatePayment(userId, organizationId, id ?? "");
  }

  @Get("admin/corporate-billing/tax-invoices")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAdminTaxInvoices(
    @Headers("x-user-id") userId?: string,
    @Query("status") status?: string,
    @Query("organizationId") organizationId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.billingService.listAdminTaxInvoices(userId, {
      status,
      organizationId,
      limit,
    });
  }

  @Post("admin/corporate-billing/tax-invoices/:id/cancel")
  @UseGuards(AdminMutationGuard)
  cancelTaxInvoice(
    @Headers("x-user-id") userId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.cancelTaxInvoice(userId, id ?? "", body);
  }

  @Get("admin/corporate-billing/payments")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAdminPayments(
    @Headers("x-user-id") userId?: string,
    @Query("status") status?: string,
    @Query("period") period?: string,
    @Query("organizationId") organizationId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.billingService.listAdminPayments(userId, {
      status,
      period,
      organizationId,
      limit,
    });
  }

  @Post("admin/corporate-billing/payments/:id/confirm")
  @UseGuards(AdminMutationGuard)
  confirmCorporatePayment(
    @Headers("x-user-id") userId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.confirmCorporatePayment(userId, id ?? "", body);
  }

  @Post("admin/corporate-billing/payments/:id/fail")
  @UseGuards(AdminMutationGuard)
  failCorporatePayment(
    @Headers("x-user-id") userId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.failCorporatePayment(userId, id ?? "", body);
  }

  @Post("admin/corporate-billing/payments/:id/cancel")
  @UseGuards(AdminMutationGuard)
  cancelCorporatePayment(
    @Headers("x-user-id") userId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.billingService.cancelCorporatePayment(userId, id ?? "", body);
  }
}
