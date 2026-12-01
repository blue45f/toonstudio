import { Module } from "@nestjs/common";

import { TeamSubscriptionBillingController } from "./team-subscription-billing.controller";
import { TeamSubscriptionBillingService } from "./team-subscription-billing.service";

@Module({
  controllers: [TeamSubscriptionBillingController],
  providers: [TeamSubscriptionBillingService],
  exports: [TeamSubscriptionBillingService],
})
export class TeamSubscriptionBillingModule {}
