import { Module } from "@nestjs/common";

import { PrivateObjectStorageModule } from "../../platform/adapters/private-object-storage/private-object-storage.module";
import {
  StudioProjectPersistenceController,
  StudioSharedProjectController,
} from "./studio-project-persistence.controller";
import { studioProjectPersistenceRepositoryProvider } from "./studio-project-persistence.repository";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";
import { studioStoryContiImageRepositoryProvider } from "./studio-story-conti-image.repository";
import { StudioStoryContiImageService } from "./studio-story-conti-image.service";

const privateObjectStorageModule =
  PrivateObjectStorageModule.fromEnvironment(process.env);

@Module({
  imports: [
    ...(privateObjectStorageModule ? [privateObjectStorageModule] : []),
  ],
  controllers: [StudioProjectPersistenceController, StudioSharedProjectController],
  providers: [
    studioProjectPersistenceRepositoryProvider,
    studioStoryContiImageRepositoryProvider,
    StudioProjectPersistenceService,
    StudioStoryContiImageService,
  ],
})
export class StudioProjectPersistenceModule {}
