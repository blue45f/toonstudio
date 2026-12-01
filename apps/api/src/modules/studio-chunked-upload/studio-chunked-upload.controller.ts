import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { AuthenticatedUploadGuard } from "../creator/studio-asset-upload.guard";

import { StudioChunkedUploadService } from "./studio-chunked-upload.service";
import {
  CreateStudioChunkedUploadSessionDto,
  STUDIO_CHUNK_SIZE_BYTES,
  StudioChunkedUploadChunkParamsDto,
  StudioChunkedUploadSessionParamsDto,
} from "./studio-chunked-upload.types";

interface StudioChunkedUploadFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

function authenticatedUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

@Controller()
export class StudioChunkedUploadController {
  constructor(
    @Inject(StudioChunkedUploadService)
    private readonly service: StudioChunkedUploadService,
  ) {}

  @Post("/creator/uploads")
  async createSession(
    @Body(new ZodValidationPipe(CreateStudioChunkedUploadSessionDto))
    body: CreateStudioChunkedUploadSessionDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.createSession(authenticatedUserId(userId), {
      fileName: body.fileName,
      contentType: body.contentType,
      totalBytes: body.totalBytes,
      expectedSha256: body.expectedSha256,
    });
  }

  @Get("/creator/uploads/:sessionId")
  async getSession(
    @Param(new ZodValidationPipe(StudioChunkedUploadSessionParamsDto))
    params: StudioChunkedUploadSessionParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.getSession(
      authenticatedUserId(userId),
      params.sessionId,
    );
  }

  @Put("/creator/uploads/:sessionId/chunks/:index")
  @UseGuards(AuthenticatedUploadGuard)
  @UseInterceptors(
    FileInterceptor("chunk", {
      limits: {
        fileSize: STUDIO_CHUNK_SIZE_BYTES,
        files: 1,
        fields: 1,
        fieldNameSize: 64,
        fieldSize: 1024,
        parts: 2,
      },
    }),
  )
  async putChunk(
    @Param(new ZodValidationPipe(StudioChunkedUploadChunkParamsDto))
    params: StudioChunkedUploadChunkParamsDto,
    @UploadedFile() file: StudioChunkedUploadFile | undefined,
    @Headers("x-chunk-sha256") chunkSha256?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    if (!file) {
      throw new BadRequestException("청크 파일을 보내주세요.");
    }
    return this.service.putChunk(
      authenticatedUserId(userId),
      params.sessionId,
      params.index,
      new Uint8Array(file.buffer),
      chunkSha256,
    );
  }

  @Post("/creator/uploads/:sessionId/complete")
  async completeSession(
    @Param(new ZodValidationPipe(StudioChunkedUploadSessionParamsDto))
    params: StudioChunkedUploadSessionParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.completeSession(
      authenticatedUserId(userId),
      params.sessionId,
    );
  }

  @Delete("/creator/uploads/:sessionId")
  async abortSession(
    @Param(new ZodValidationPipe(StudioChunkedUploadSessionParamsDto))
    params: StudioChunkedUploadSessionParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.abortSession(
      authenticatedUserId(userId),
      params.sessionId,
    );
  }

  @Post("/admin/chunked-uploads/purge-expired")
  @UseGuards(AdminMutationGuard)
  async purgeExpiredSessions() {
    return this.service.purgeExpiredSessions(new Date());
  }
}
