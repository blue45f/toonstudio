import {
  Body, Controller, Delete, ForbiddenException, Get, Header, Headers, Inject,
  Param, Post, Put, Query, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";

import {
  MarketplacePhotoReviewQueryDto, MarketplaceReviewAttachmentIntentDto,
  MarketplaceReviewAttachmentParamsDto,
} from "./creator-marketplace-review-attachment.dto";
import { runMarketplaceReviewPhotoOperation } from "./creator-marketplace-review-attachment-error";
import { MarketplaceReviewUploadAdmissionInterceptor } from "./creator-marketplace-review-upload-admission.interceptor";
import { MarketplaceReviewAttachmentUploadGuard } from "./creator-marketplace-review-attachment.guard";
import { CreatorMarketplaceReviewAttachmentService } from "./creator-marketplace-review-attachment.service";
import type { MarketplaceReviewUploadFile } from "./creator-marketplace-review-image";
import { CreatorMarketplaceSocialResourceParamsDto } from "./creator-marketplace-social.dto";
import {
  marketplaceSocialRepresentation,
  type MarketplaceSocialResponseHeaders,
} from "./creator-marketplace-social-representation";

function requireUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

export const MARKETPLACE_REVIEW_ATTACHMENT_UPLOAD_LIMITS = {
  // Busboy의 경계 이벤트 여유만 +1. 실제 바이트 한도는 디코더 진입 전 다시 확인한다.
  fileSize: CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES + 1,
  files: 1, fields: 0, fieldNameSize: 64, parts: 2,
} as const;

@Controller("/creator/marketplace/resources")
export class CreatorMarketplaceReviewAttachmentController {
  constructor(
    @Inject(CreatorMarketplaceReviewAttachmentService)
    private readonly service: CreatorMarketplaceReviewAttachmentService,
  ) {}

  @Post("/:id/review-attachments/intents")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async intent(
    @Param(new ZodValidationPipe(CreatorMarketplaceSocialResourceParamsDto)) params: CreatorMarketplaceSocialResourceParamsDto,
    @Body(new ZodValidationPipe(MarketplaceReviewAttachmentIntentDto)) body: MarketplaceReviewAttachmentIntentDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return runMarketplaceReviewPhotoOperation(() => this.service.intent(params.id, requireUserId(userId), body.operationId));
  }

  @Put("/:id/review-attachments/:attachmentId/content")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @UseGuards(MarketplaceReviewAttachmentUploadGuard)
  @UseInterceptors(MarketplaceReviewUploadAdmissionInterceptor, FileInterceptor("file", { limits: MARKETPLACE_REVIEW_ATTACHMENT_UPLOAD_LIMITS }))
  async upload(
    @Param(new ZodValidationPipe(MarketplaceReviewAttachmentParamsDto)) params: MarketplaceReviewAttachmentParamsDto,
    @UploadedFile() file: MarketplaceReviewUploadFile | undefined,
    @Headers("x-user-id") userId?: string,
  ) {
    return runMarketplaceReviewPhotoOperation(() => this.service.upload(params.id, requireUserId(userId), params.attachmentId, file));
  }

  @Delete("/:id/review-attachments/:attachmentId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async cancel(
    @Param(new ZodValidationPipe(MarketplaceReviewAttachmentParamsDto)) params: MarketplaceReviewAttachmentParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return runMarketplaceReviewPhotoOperation(() => this.service.cancel(params.id, requireUserId(userId), params.attachmentId));
  }

  @Get("/:id/review-attachments/:attachmentId/content")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @Header("X-Content-Type-Options", "nosniff")
  async content(
    @Param(new ZodValidationPipe(MarketplaceReviewAttachmentParamsDto)) params: MarketplaceReviewAttachmentParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    const bytes = await runMarketplaceReviewPhotoOperation(() => this.service.content(params.id, params.attachmentId, userId ?? null));
    return new StreamableFile(bytes, {
      type: "image/png", length: bytes.byteLength, disposition: 'inline; filename="review-image.png"',
    });
  }

  @Get("/:id/photo-reviews")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async photoReviews(
    @Param(new ZodValidationPipe(CreatorMarketplaceSocialResourceParamsDto)) params: CreatorMarketplaceSocialResourceParamsDto,
    @Query(new ZodValidationPipe(MarketplacePhotoReviewQueryDto)) query: MarketplacePhotoReviewQueryDto,
    @Res({ passthrough: true }) response: MarketplaceSocialResponseHeaders,
    @Headers("accept") accept?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return runMarketplaceReviewPhotoOperation(() => this.service.photoPage(params.id, userId ?? null, query, marketplaceSocialRepresentation(accept, response)));
  }
}
