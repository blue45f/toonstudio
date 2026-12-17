import { Module } from "@nestjs/common";
import { dbPool } from "../../platform/database";
import { PrivateObjectStorageModule } from "../../platform/adapters/private-object-storage/private-object-storage.module";
import { TeamWorkspaceController } from "./team-workspace.controller";
import { PRODUCTION_TEAM_POOL, TeamWorkspaceRepository } from "./team-workspace.repository";
import { ProductionCollaborationController } from "./production-collaboration.controller";
import { ProductionProjectCoverController } from "./production-project-cover.controller";
import { ProductionIntegrationController } from "./production-integration.controller";
import { ProductionCollaborationRepository } from "./production-collaboration.repository";
import { ProductionIntegrationRepository } from "./production-integration.repository";
import { ProductionCollaborationService } from "./production-collaboration.service";
import { ProductionIntegrationService } from "./production-integration.service";
import { PresenceController } from "./presence.controller";
import { PresenceService } from "./presence.service";
import { ProductionVoiceCommentaryController } from "./production-voice-commentary.controller";
import { ProductionVoiceCommentaryRepository } from "./production-voice-commentary.repository";
import { ProductionVoiceCommentaryService } from "./production-voice-commentary.service";
import { ProductionDivisionOsController } from "./production-division.controller";
import { ProductionDivisionOsRepository } from "./production-division.repository";
import { ProductionDivisionOsService } from "./production-division.service";
import { OrgWorldviewController } from "./org-worldview.controller";
import { OrgWorldviewRepository } from "./org-worldview.repository";
import { OrganizationController } from "./organization.controller";
import { OrganizationRepository } from "./organization.repository";
import { StageGateController } from "./stage-gate.controller";
import { StageGateRepository } from "./stage-gate.repository";

const privateObjectStorageModule = PrivateObjectStorageModule.fromEnvironment(process.env);

@Module({
  imports: [...(privateObjectStorageModule ? [privateObjectStorageModule] : [])],
  controllers: [
    ProductionCollaborationController,
    ProductionProjectCoverController,
    ProductionIntegrationController,
    TeamWorkspaceController,
    PresenceController,
    ProductionVoiceCommentaryController,
    ProductionDivisionOsController,
    OrgWorldviewController,
    OrganizationController,
    StageGateController,
  ],
  providers: [
    { provide: PRODUCTION_TEAM_POOL, useValue: dbPool },
    PresenceService,
    TeamWorkspaceRepository,
    ProductionCollaborationRepository,
    ProductionCollaborationService,
    ProductionIntegrationRepository,
    ProductionIntegrationService,
    ProductionVoiceCommentaryRepository,
    ProductionVoiceCommentaryService,
    ProductionDivisionOsRepository,
    ProductionDivisionOsService,
    OrgWorldviewRepository,
    OrganizationRepository,
    StageGateRepository,
  ],
  exports: [ProductionCollaborationService, ProductionDivisionOsService, TeamWorkspaceRepository],
})
export class ProductionCollaborationModule {}
