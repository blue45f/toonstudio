import { Module } from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { CorporateBillingController } from "./corporate-billing.controller";
import { CorporateBillingService } from "./corporate-billing.service";

@Module({
  controllers: [CorporateBillingController],
  providers: [CorporateBillingService, AdminMutationGuard],
  exports: [CorporateBillingService],
})
export class CorporateBillingModule {}
