import { Module } from "@nestjs/common";

import { dbPool } from "../../platform/database";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";

import { IpGovernanceNotificationService } from "./ip-governance-notification.service";
import { IpGovernanceController } from "./ip-governance.controller";
import { IpGovernanceOperatorGuard } from "./ip-governance.guard";
import { IP_GOVERNANCE_POOL, IpGovernanceRepository } from "./ip-governance.repository";
import { IpGovernanceService } from "./ip-governance.service";

@Module({
  controllers: [IpGovernanceController],
  providers: [
    { provide: IP_GOVERNANCE_POOL, useValue: dbPool },
    IpGovernanceRepository,
    IpGovernanceNotificationService,
    IpGovernanceOperatorGuard,
    AdminMutationGuard,
    IpGovernanceService,
  ],
  exports: [
    IpGovernanceRepository,
    IpGovernanceNotificationService,
    IpGovernanceService,
  ],
})
export class IpGovernanceModule {}
