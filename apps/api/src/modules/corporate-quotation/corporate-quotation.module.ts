import { Module } from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { CorporateQuotationController } from "./corporate-quotation.controller";
import { CorporateQuotationService } from "./corporate-quotation.service";

@Module({
  controllers: [CorporateQuotationController],
  providers: [CorporateQuotationService, AdminMutationGuard],
  exports: [CorporateQuotationService],
})
export class CorporateQuotationModule {}
