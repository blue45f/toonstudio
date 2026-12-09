import { Module } from "@nestjs/common";

import { CommunityParticipationController } from "./community-participation.controller";
import { CommunityParticipationRetention } from "./community-participation.retention";
import { CommunityParticipationService } from "./community-participation.service";

@Module({
  controllers: [CommunityParticipationController],
  providers: [CommunityParticipationService, CommunityParticipationRetention],
})
export class CommunityParticipationModule {}
