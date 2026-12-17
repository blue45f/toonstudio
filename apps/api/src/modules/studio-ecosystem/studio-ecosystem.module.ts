import { Module } from "@nestjs/common";

import { ProductionCollaborationModule } from "../production-collaboration/production-collaboration.module";

import { HandoffProofAndGuestController } from "./handoff-guest-proof.controller";
import { HandoffProofAndGuestService } from "./handoff-guest-proof.service";
import { PlazaHandoffOpsController } from "./plaza-handoff-ops.controller";
import { PlazaHandoffOpsService } from "./plaza-handoff-ops.service";
import { StudioEcosystemController } from "./studio-ecosystem.controller";
import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";
import { StudioEcosystemService } from "./studio-ecosystem.service";

@Module({
  imports: [ProductionCollaborationModule],
  controllers: [
    StudioEcosystemController,
    PlazaHandoffOpsController,
    HandoffProofAndGuestController,
  ],
  providers: [
    StudioEcosystemEventsService,
    StudioEcosystemService,
    PlazaHandoffOpsService,
    HandoffProofAndGuestService,
  ],
  exports: [
    StudioEcosystemService,
    StudioEcosystemEventsService,
    PlazaHandoffOpsService,
    HandoffProofAndGuestService,
  ],
})
export class StudioEcosystemModule {}
