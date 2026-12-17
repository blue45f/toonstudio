import { Module } from "@nestjs/common";

import {
  StudioProjectPersistenceController,
  StudioSharedProjectController,
} from "./studio-project-persistence.controller";
import { studioProjectPersistenceRepositoryProvider } from "./studio-project-persistence.repository";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";

@Module({
  controllers: [StudioProjectPersistenceController, StudioSharedProjectController],
  providers: [
    studioProjectPersistenceRepositoryProvider,
    StudioProjectPersistenceService,
  ],
})
export class StudioProjectPersistenceModule {}
