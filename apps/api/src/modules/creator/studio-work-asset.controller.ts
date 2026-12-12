import { WORK_VRM_CUT_MAX_ATTACHMENTS } from "@toonstudio/contracts/studio-work-vrm-cut";
import { StudioWorkVrmCutBodyGuard } from "./studio-work-vrm-cut-body.guard";
import type { WorkVrmCutFiles } from "./studio-work-vrm-cut-upload";
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Optional,
  Param,
  Put,
  Query,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor, FileInterceptor } from "@nestjs/platform-express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { StudioGlbPreflightService } from "../creator-intelligence/studio-glb-preflight.service";

import { StudioWorkAssetUploadGuard } from "./studio-asset-upload.guard";
import {
  StudioWorkVrmCutParamsDto, UploadStudioWorkVrmCutDto,
  DeleteStudioWorkAssetGeneratedObjectQueryDto,
  DeleteStudioWorkAssetQueryDto,
  StudioWorkAssetGeneratedParamsDto,
  StudioWorkAssetParamsDto,
  StudioWorkAssetSignedReadQueryDto,
  StudioWorkAssetSourceSignedReadQueryDto,
  StudioWorkAssetTypeQueryDto,
  StudioWorkAssetWorkParamsDto,
  UploadStudioWorkAssetGeneratedObjectDto,
  UploadStudioWorkAssetLayerLiftBatchDto,
  UploadStudioWorkAssetDto,
} from "./studio-work-asset.dto";
import { StudioWorkAssetService } from "./studio-work-asset.service";

import type {
  StudioWorkAssetLayerLiftUploadFiles,
  StudioWorkAssetUploadFile,
} from "./studio-work-asset.service";
import type { Response } from "express";

const MAX_MULTIPART_ASSET_BYTES = 12 * 1024 * 1024;
const MAX_MULTIPART_LAYER_LIFT_IMAGE_BYTES = 8 * 1024 * 1024;
const WORK_ASSET_GLB_JSON_LIMIT = 2 * 1024 * 1024;

function authenticatedUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

@Controller()
export class StudioWorkAssetController {
  private readonly defaultGlbPreflight = new StudioGlbPreflightService();

  constructor(
    @Inject(StudioWorkAssetService)
    private readonly service: StudioWorkAssetService,
    @Optional()
    @Inject(StudioGlbPreflightService)
    private readonly glbPreflight?: StudioGlbPreflightService,
  ) {}

  private async preflightWorkGlbUpload(
    elementType: string,
    file: StudioWorkAssetUploadFile | undefined,
  ): Promise<void> {
    if (elementType === "image" || !file || !Buffer.isBuffer(file.buffer)) {
      return;
    }
    const validator = this.glbPreflight ?? this.defaultGlbPreflight;
    await validator.preflightGlbBytes(
      new Uint8Array(file.buffer.buffer, file.buffer.byteOffset, file.buffer.byteLength),
      { maxJsonBytes: WORK_ASSET_GLB_JSON_LIMIT },
    );
  }

  @Put("/creator/works/:id/vrm-cuts/:anchorId")
  @UseGuards(StudioWorkAssetUploadGuard, StudioWorkVrmCutBodyGuard)
  @UseInterceptors(FileFieldsInterceptor([
    { name: "scene", maxCount: 1 }, { name: "composite", maxCount: 1 }, { name: "attachments", maxCount: WORK_VRM_CUT_MAX_ATTACHMENTS },
  ], { limits: { fileSize: MAX_MULTIPART_ASSET_BYTES, files: WORK_VRM_CUT_MAX_ATTACHMENTS + 2,
    fields: 2, fieldNameSize: 64, fieldSize: 48 * 1024, parts: WORK_VRM_CUT_MAX_ATTACHMENTS + 4 } }))
  async uploadVrmCut(
    @Param(new ZodValidationPipe(StudioWorkVrmCutParamsDto)) params: StudioWorkVrmCutParamsDto,
    @Body(new ZodValidationPipe(UploadStudioWorkVrmCutDto)) body: UploadStudioWorkVrmCutDto,
    @UploadedFiles() files: WorkVrmCutFiles | undefined, @Headers("x-user-id") userId?: string,
  ) {
    return this.service.uploadVrmCut(authenticatedUserId(userId), params.id, params.anchorId, body.metadata, files, body.writeContext);
  }

  @Get("/creator/works/:id/vrm-cuts/:anchorId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getVrmCut(@Param(new ZodValidationPipe(StudioWorkVrmCutParamsDto)) params: StudioWorkVrmCutParamsDto,
    @Headers("x-user-id") userId?: string) {
    return this.service.getVrmCut(authenticatedUserId(userId), params.id, params.anchorId);
  }

  @Put("/creator/works/:id/asset-batches/layer-lift")
  @UseGuards(StudioWorkAssetUploadGuard)
  @UseInterceptors(FileFieldsInterceptor([
    { name: "background", maxCount: 1 },
    { name: "foreground", maxCount: 1 },
  ], {
    limits: {
      fileSize: MAX_MULTIPART_LAYER_LIFT_IMAGE_BYTES,
      files: 2,
      fields: 2,
      fieldNameSize: 64,
      fieldSize: 48 * 1_024,
      parts: 4,
    },
  }))
  async uploadLayerLiftBatch(
    @Param(new ZodValidationPipe(StudioWorkAssetWorkParamsDto))
    params: StudioWorkAssetWorkParamsDto,
    @Body(new ZodValidationPipe(UploadStudioWorkAssetLayerLiftBatchDto))
    body: UploadStudioWorkAssetLayerLiftBatchDto,
    @UploadedFiles() files: StudioWorkAssetLayerLiftUploadFiles | undefined,
    @Headers("x-user-id") userId?: string
  ) {
    return this.service.uploadLayerLiftBatch(
      authenticatedUserId(userId),
      params.id,
      body.metadata,
      files, body.writeContext
    );
  }

  @Put("/creator/works/:id/assets/:assetId")
  @UseGuards(StudioWorkAssetUploadGuard)
  @UseInterceptors(FileInterceptor("file", {
    limits: {
      fileSize: MAX_MULTIPART_ASSET_BYTES,
      files: 1,
      fields: 3,
      fieldNameSize: 64,
      fieldSize: 48 * 1_024,
      parts: 4,
    },
  }))
  async upload(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto)) params: StudioWorkAssetParamsDto,
    @Body(new ZodValidationPipe(UploadStudioWorkAssetDto)) body: UploadStudioWorkAssetDto,
    @UploadedFile() file: StudioWorkAssetUploadFile | undefined,
    @Headers("x-user-id") userId?: string
  ) {
    const actor = authenticatedUserId(userId);
    await this.preflightWorkGlbUpload(body.elementType, file);
    return this.service.upload(
      actor,
      params.id,
      params.assetId,
      body.elementType,
      body.descriptor,
      file, body.writeContext
    );
  }

  @Put(
    "/creator/works/:id/assets/:assetId/generated/:purpose/:referenceId",
  )
  @UseGuards(StudioWorkAssetUploadGuard)
  @UseInterceptors(FileInterceptor("file", {
    limits: {
      fileSize: MAX_MULTIPART_ASSET_BYTES,
      files: 1,
      fields: 2,
      fieldNameSize: 64,
      fieldSize: 48 * 1_024,
      parts: 3,
    },
  }))
  async uploadGeneratedObject(
    @Param(new ZodValidationPipe(StudioWorkAssetGeneratedParamsDto))
    params: StudioWorkAssetGeneratedParamsDto,
    @Body(new ZodValidationPipe(UploadStudioWorkAssetGeneratedObjectDto))
    body: UploadStudioWorkAssetGeneratedObjectDto,
    @UploadedFile() file: StudioWorkAssetUploadFile | undefined,
    @Headers("x-user-id") userId?: string,
  ) {
    const actor = authenticatedUserId(userId);
    await this.preflightWorkGlbUpload(body.elementType, file);
    return this.service.uploadGeneratedObject(
      actor,
      params.id,
      params.assetId,
      params.purpose,
      params.referenceId,
      body.elementType,
      file, body.writeContext,
    );
  }

  @Get("/creator/works/:id/assets/:assetId/storage-reference")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async sourceStorageReference(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto))
    params: StudioWorkAssetParamsDto,
    @Query(new ZodValidationPipe(StudioWorkAssetTypeQueryDto))
    query: StudioWorkAssetTypeQueryDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.getSourceStorageReference(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      query.elementType,
    );
  }

  @Get("/creator/works/:id/assets/:assetId/content-url")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async sourceSignedReadUrl(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto))
    params: StudioWorkAssetParamsDto,
    @Query(new ZodValidationPipe(StudioWorkAssetSourceSignedReadQueryDto))
    query: StudioWorkAssetSourceSignedReadQueryDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.createSourceSignedReadUrl(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      query.elementType,
      query.expiresInSeconds,
    );
  }

  @Get(
    "/creator/works/:id/assets/:assetId/generated/:purpose/:referenceId",
  )
  @Header("Cache-Control", "private, no-store, max-age=0")
  async generatedStorageReference(
    @Param(new ZodValidationPipe(StudioWorkAssetGeneratedParamsDto))
    params: StudioWorkAssetGeneratedParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.getGeneratedStorageReference(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      params.purpose,
      params.referenceId,
    );
  }

  @Get(
    "/creator/works/:id/assets/:assetId/generated/:purpose/:referenceId/content-url",
  )
  @Header("Cache-Control", "private, no-store, max-age=0")
  async generatedSignedReadUrl(
    @Param(new ZodValidationPipe(StudioWorkAssetGeneratedParamsDto))
    params: StudioWorkAssetGeneratedParamsDto,
    @Query(new ZodValidationPipe(StudioWorkAssetSignedReadQueryDto))
    query: StudioWorkAssetSignedReadQueryDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.createGeneratedSignedReadUrl(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      params.purpose,
      params.referenceId,
      query.expiresInSeconds,
    );
  }

  @Delete(
    "/creator/works/:id/assets/:assetId/generated/:purpose/:referenceId",
  )
  async deleteGeneratedObject(
    @Param(new ZodValidationPipe(StudioWorkAssetGeneratedParamsDto))
    params: StudioWorkAssetGeneratedParamsDto,
    @Query(new ZodValidationPipe(DeleteStudioWorkAssetGeneratedObjectQueryDto))
    query: DeleteStudioWorkAssetGeneratedObjectQueryDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.deleteGeneratedObject(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      params.purpose,
      params.referenceId,
      query.expectedDigest,
    );
  }

  @Get("/creator/works/:id/assets/:assetId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async manifest(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto)) params: StudioWorkAssetParamsDto,
    @Query(new ZodValidationPipe(StudioWorkAssetTypeQueryDto)) query: StudioWorkAssetTypeQueryDto,
    @Headers("x-user-id") userId?: string
  ) {
    return this.service.getManifest(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      query.elementType
    );
  }

  @Get("/creator/works/:id/assets/:assetId/content")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async content(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto)) params: StudioWorkAssetParamsDto,
    @Query(new ZodValidationPipe(StudioWorkAssetTypeQueryDto)) query: StudioWorkAssetTypeQueryDto,
    @Headers("x-user-id") userId: string | undefined,
    @Res() response: Response
  ) {
    const content = await this.service.getContent(
      authenticatedUserId(userId),
      params.id,
      params.assetId,
      query.elementType
    );
    response.setHeader("Cache-Control", "private, no-store, max-age=0");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("ETag", `"${content.manifest.sha256}"`);
    response.setHeader("Content-Type", content.manifest.mimeType);
    response.setHeader("Content-Length", String(content.manifest.byteSize));
    response.setHeader("Content-Disposition", "inline");
    response.end(Buffer.from(content.payload));
  }

  /**
   * Narrow upload-race compensation only. The service/repository retain the payload when another
   * uploader owns it or when the identity ever materialized in the durable CRDT frontier.
   */
  @Delete("/creator/works/:id/assets/:assetId")
  async deleteUnreferencedUpload(
    @Param(new ZodValidationPipe(StudioWorkAssetParamsDto)) params: StudioWorkAssetParamsDto,
    @Query(new ZodValidationPipe(DeleteStudioWorkAssetQueryDto)) query: DeleteStudioWorkAssetQueryDto,
    @Headers("x-user-id") userId?: string
  ) {
    return {
      deleted: await this.service.deleteUnreferencedUpload(
        authenticatedUserId(userId),
        params.id,
        params.assetId,
        query.elementType,
        query.expectedSha256
      ),
    };
  }
}
