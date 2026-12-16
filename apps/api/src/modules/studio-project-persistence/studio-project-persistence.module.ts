import { Module } from "@nestjs/common";

import { StudioProjectPersistenceController } from "./studio-project-persistence.controller";
import { studioProjectPersistenceRepositoryProvider } from "./studio-project-persistence.repository";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";

@Module({
  controllers: [StudioProjectPersistenceController],
  providers: [
    studioProjectPersistenceRepositoryProvider,
    StudioProjectPersistenceService,
  ],
})
export class StudioProjectPersistenceModule {}
