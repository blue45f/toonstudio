import { Module } from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { MarketplaceSettlementController } from "./marketplace-settlement.controller";
import { MarketplaceSettlementService } from "./marketplace-settlement.service";

@Module({
  controllers: [MarketplaceSettlementController],
  providers: [MarketplaceSettlementService, AdminMutationGuard],
  exports: [MarketplaceSettlementService],
})
export class MarketplaceSettlementModule {}
