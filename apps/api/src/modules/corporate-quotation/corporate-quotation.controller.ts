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
import { CorporateQuotationService } from "./corporate-quotation.service";

/**
 * 법인 견적서 장부 API. 조직 경로는 조직 구성원만 접근할 수 있고,
 * 초안 작성·수정·발행·수락·취소·전환은 소유자·관리자만, 관리자
 * 무효화는 관리자만 한다. 사업자 등록 전이라 실제 결제는 하지
 * 않는다 (장부만 기록한다).
 */
@Controller()
export class CorporateQuotationController {
  constructor(
    @Inject(CorporateQuotationService)
    private readonly quotationService: CorporateQuotationService,
  ) {}

  @Get("organizations/:organizationId/quotations")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listQuotations(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
  ) {
    return this.quotationService.listQuotations(userId, organizationId, {
      status,
      limit,
    });
  }

  @Post("organizations/:organizationId/quotations")
  @HttpCode(HttpStatus.OK)
  createQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Body() body?: unknown,
  ) {
    return this.quotationService.createQuotation(userId, organizationId, body ?? {});
  }

  @Get("organizations/:organizationId/quotations/:id")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
  ) {
    return this.quotationService.getQuotation(userId, organizationId, id ?? "");
  }

  @Post("organizations/:organizationId/quotations/:id/update")
  @HttpCode(HttpStatus.OK)
  updateQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.quotationService.updateQuotation(userId, organizationId, id ?? "", body ?? {});
  }

  @Post("organizations/:organizationId/quotations/:id/issue")
  @HttpCode(HttpStatus.OK)
  issueQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
  ) {
    return this.quotationService.issueQuotation(userId, organizationId, id ?? "");
  }

  @Post("organizations/:organizationId/quotations/:id/accept")
  @HttpCode(HttpStatus.OK)
  acceptQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
  ) {
    return this.quotationService.acceptQuotation(userId, organizationId, id ?? "");
  }

  @Post("organizations/:organizationId/quotations/:id/cancel")
  @HttpCode(HttpStatus.OK)
  cancelQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.quotationService.cancelQuotation(userId, organizationId, id ?? "", body);
  }

  @Post("organizations/:organizationId/quotations/:id/convert")
  @HttpCode(HttpStatus.OK)
  convertQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("organizationId") organizationId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.quotationService.convertQuotation(userId, organizationId, id ?? "", body ?? {});
  }

  @Get("admin/corporate-quotations")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listAdminQuotations(
    @Headers("x-user-id") userId?: string,
    @Query("status") status?: string,
    @Query("organizationId") organizationId?: string,
    @Query("limit") limit?: string,
  ) {
    return this.quotationService.listAdminQuotations(userId, {
      status,
      organizationId,
      limit,
    });
  }

  @Post("admin/corporate-quotations/:id/cancel")
  @UseGuards(AdminMutationGuard)
  cancelAdminQuotation(
    @Headers("x-user-id") userId?: string,
    @Param("id") id?: string,
    @Body() body?: unknown,
  ) {
    return this.quotationService.cancelAdminQuotation(userId, id ?? "", body);
  }
}
