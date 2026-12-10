import { Module } from "@nestjs/common";

import { CollaborationModule } from "../collaboration/collaboration.module";
import { PromotionModule } from "../promotion/promotion.module";
import { MembershipWalletModule } from "../membership-wallet/membership-wallet.module";
import { MembershipOperationsModule } from "../membership-operations/membership-operations.module";

import { CommunityController } from "./community.controller";
import { CommunityService } from "./community.service";
import { communityAttachmentStorageProvider } from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.factory";
import { CommunityAttachmentAccess } from "./community-attachment-access";
import { CommunityAttachmentController } from "./community-attachment.controller";
import { CommunityAttachmentUploadAdmissionInterceptor, CommunityAttachmentUploadGuard } from "./community-attachment-http";
import { communityAttachmentRepositoryProvider } from "./community-attachment.repository";
import { CommunityAttachmentService } from "./community-attachment.service";

@Module({
  imports: [
    CollaborationModule,
    PromotionModule,
    MembershipWalletModule,
    MembershipOperationsModule,
  ],
  controllers: [CommunityController, CommunityAttachmentController],
  providers: [CommunityService, CommunityAttachmentService, CommunityAttachmentAccess,
    communityAttachmentRepositoryProvider, communityAttachmentStorageProvider,
    CommunityAttachmentUploadGuard, CommunityAttachmentUploadAdmissionInterceptor],
})
export class CommunityModule {}
