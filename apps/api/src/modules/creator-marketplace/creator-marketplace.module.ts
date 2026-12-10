import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { marketplaceReviewImageStorageProvider } from "../../platform/adapters/private-object-storage/marketplace-review-image-storage.factory";
import { CreatorMarketplaceReviewAttachmentController } from "./creator-marketplace-review-attachment.controller";
import { MarketplaceReviewUploadAdmissionInterceptor } from "./creator-marketplace-review-upload-admission.interceptor";
import { MarketplaceReviewAttachmentUploadGuard } from "./creator-marketplace-review-attachment.guard";
import { creatorMarketplaceReviewAttachmentRepositoryProvider } from "./creator-marketplace-review-attachment.repository";
import { CreatorMarketplaceReviewAttachmentService } from "./creator-marketplace-review-attachment.service";
import { CreatorMarketplaceReviewCurationController } from "./creator-marketplace-review-curation.controller";
import { CreatorMarketplaceReviewCurationService } from "./creator-marketplace-review-curation.service";
import { CreatorMarketplaceReviewCurationRepository } from "./creator-marketplace-review-curation.repository";

import { CreatorMarketplaceLibraryController } from "./creator-marketplace-library.controller";
import { CREATOR_MARKETPLACE_LIBRARY_REPOSITORY_PROVIDER } from "./creator-marketplace-library.repository";
import { CreatorMarketplaceLibraryService } from "./creator-marketplace-library.service";
import { creatorMarketplacePublishGateProvider } from "./creator-marketplace-publish-gate.repository";
import { CreatorMarketplaceSocialBoundaryGuard } from "./creator-marketplace-social-boundary.guard";
import { CreatorMarketplaceSocialController } from "./creator-marketplace-social.controller";
import { CreatorMarketplaceSocialService } from "./creator-marketplace-social.service";
import { CreatorMarketplaceController } from "./creator-marketplace.controller";
import { creatorMarketplaceResourceRepositoryProvider } from "./creator-marketplace.repository";
import { CreatorMarketplaceService } from "./creator-marketplace.service";

@Module({
  controllers: [
    CreatorMarketplaceController,
    CreatorMarketplaceLibraryController,
    CreatorMarketplaceSocialController,
    CreatorMarketplaceReviewAttachmentController,
    CreatorMarketplaceReviewCurationController,
  ],
  providers: [
    CREATOR_MARKETPLACE_LIBRARY_REPOSITORY_PROVIDER,
    CreatorMarketplaceLibraryService,
    creatorMarketplacePublishGateProvider,
    creatorMarketplaceResourceRepositoryProvider,
    CreatorMarketplaceService,
    CreatorMarketplaceSocialService,
    marketplaceReviewImageStorageProvider,
    creatorMarketplaceReviewAttachmentRepositoryProvider,
    CreatorMarketplaceReviewAttachmentService,
    CreatorMarketplaceReviewCurationService,
    { provide: CreatorMarketplaceReviewCurationRepository, useFactory: () => new CreatorMarketplaceReviewCurationRepository() },
    MarketplaceReviewAttachmentUploadGuard,
    MarketplaceReviewUploadAdmissionInterceptor,
    {
      provide: APP_GUARD,
      useClass: CreatorMarketplaceSocialBoundaryGuard,
    },
  ],
  exports: [CreatorMarketplaceService],
})
export class CreatorMarketplaceModule {}
