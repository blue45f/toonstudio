import { Body, Controller, Delete, Get, Header, Headers, Inject, Param, Post, Put, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES } from "@toonstudio/contracts/community-attachments";
import type { Response } from "express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { runCommunityAttachmentOperation } from "./community-attachment-error";
import type { CommunityUploadFile } from "./community-attachment-file";
import {
  CommunityAttachmentCafeParamsDto, CommunityAttachmentContentParamsDto, CommunityAttachmentIntentDto,
  CommunityAttachmentUploadAdmissionInterceptor, CommunityAttachmentUploadGuard,
  CommunityAttachmentUploadParamsDto, requireCommunityAttachmentUser,
} from "./community-attachment-http";
import { CommunityAttachmentService } from "./community-attachment.service";

export const COMMUNITY_ATTACHMENT_UPLOAD_LIMITS = {
  fileSize: COMMUNITY_ATTACHMENT_VIDEO_MAX_BYTES + 1, files: 1, fields: 0, fieldNameSize: 64, parts: 2,
} as const;

@Controller("/community")
export class CommunityAttachmentController {
  constructor(@Inject(CommunityAttachmentService) private readonly service: CommunityAttachmentService) {}

  @Get("/cafes/:slug/attachment-policy")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async policy(@Param(new ZodValidationPipe(CommunityAttachmentCafeParamsDto)) params: CommunityAttachmentCafeParamsDto,
    @Headers("x-user-id") userId?: string) {
    return runCommunityAttachmentOperation(() => this.service.policy(params.slug, requireCommunityAttachmentUser(userId)));
  }

  @Post("/cafes/:slug/attachments/intents")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async intent(@Param(new ZodValidationPipe(CommunityAttachmentCafeParamsDto)) params: CommunityAttachmentCafeParamsDto,
    @Body(new ZodValidationPipe(CommunityAttachmentIntentDto)) body: CommunityAttachmentIntentDto,
    @Headers("x-user-id") userId?: string) {
    return runCommunityAttachmentOperation(() => this.service.intent(params.slug, requireCommunityAttachmentUser(userId), body));
  }

  @Put("/cafes/:slug/attachments/:attachmentId/content")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @UseGuards(CommunityAttachmentUploadGuard)
  @UseInterceptors(CommunityAttachmentUploadAdmissionInterceptor, FileInterceptor("file", { limits: COMMUNITY_ATTACHMENT_UPLOAD_LIMITS }))
  async upload(@Param(new ZodValidationPipe(CommunityAttachmentUploadParamsDto)) params: CommunityAttachmentUploadParamsDto,
    @UploadedFile() file: CommunityUploadFile | undefined, @Headers("x-user-id") userId?: string) {
    return runCommunityAttachmentOperation(() => this.service.upload(params.slug, requireCommunityAttachmentUser(userId), params.attachmentId, file));
  }

  @Delete("/cafes/:slug/attachments/:attachmentId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async cancel(@Param(new ZodValidationPipe(CommunityAttachmentUploadParamsDto)) params: CommunityAttachmentUploadParamsDto,
    @Headers("x-user-id") userId?: string) {
    return runCommunityAttachmentOperation(() => this.service.cancel(params.slug, requireCommunityAttachmentUser(userId), params.attachmentId));
  }

  @Get("/posts/:postId/attachments/:attachmentId/content")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Content-Security-Policy", "default-src 'none'; sandbox")
  @Header("Cross-Origin-Resource-Policy", "same-origin")
  async content(@Param(new ZodValidationPipe(CommunityAttachmentContentParamsDto)) params: CommunityAttachmentContentParamsDto,
    @Res({ passthrough: true }) response: Response,
    @Headers("x-user-id") userId?: string) {
    response.vary("Cookie"); response.vary("X-User-Id");
    const result = await runCommunityAttachmentOperation(() => this.service.content(params.postId, params.attachmentId, userId ?? null));
    const name = encodeURIComponent(result.fileName).replace(/[!'()*]/gu, (value) => `%${value.charCodeAt(0).toString(16).toUpperCase()}`);
    return new StreamableFile(result.bytes, { type: result.contentType, length: result.bytes.byteLength,
      disposition: `attachment; filename="attachment"; filename*=UTF-8''${name}` });
  }
}
