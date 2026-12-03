import { Module } from "@nestjs/common";

import { PrivateObjectStorageModule } from "../../platform/adapters/private-object-storage/private-object-storage.module";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { AuthenticatedUploadGuard } from "../creator/studio-asset-upload.guard";

import { StudioChunkedUploadController } from "./studio-chunked-upload.controller";
import { StudioChunkedUploadService } from "./studio-chunked-upload.service";
import {
  PostgresStudioChunkedUploadStore,
  STUDIO_CHUNKED_UPLOAD_STORE,
} from "./studio-chunked-upload.store";

const privateObjectStorageModule =
  PrivateObjectStorageModule.fromEnvironment(process.env);

@Module({
  imports: [
    ...(privateObjectStorageModule ? [privateObjectStorageModule] : []),
  ],
  controllers: [StudioChunkedUploadController],
  providers: [
    AdminMutationGuard,
    AuthenticatedUploadGuard,
    {
      provide: STUDIO_CHUNKED_UPLOAD_STORE,
      useClass: PostgresStudioChunkedUploadStore,
    },
    StudioChunkedUploadService,
  ],
  exports: [StudioChunkedUploadService],
})
export class StudioChunkedUploadModule {}
