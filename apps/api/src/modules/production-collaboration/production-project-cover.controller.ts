import {
  Controller, ForbiddenException, Header, Headers, HttpCode, Inject, Param, Post,
  UploadedFile, UseGuards, UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { AuthenticatedUploadGuard } from "../creator/studio-asset-upload.guard";
import type { StudioWorkAssetUploadFile } from "../creator/studio-work-asset.service";
import { ProductionProjectParamsDto } from "./production-collaboration.dto";
import { ProductionCollaborationService } from "./production-collaboration.service";
import { prepareProductionProjectCover, PRODUCTION_PROJECT_COVER_MAX_BYTES } from "./production-project-cover-image";

export const PRODUCTION_PROJECT_COVER_UPLOAD_LIMITS = {
  // Busboy의 limit 이벤트는 경계값과 같아도 발생한다. 실제 허용량은 준비 함수에서 5MiB 이하로 검사한다.
  fileSize: PRODUCTION_PROJECT_COVER_MAX_BYTES + 1,
  files: 1,
  fields: 0,
  fieldNameSize: 64,
  // Busboy는 마지막 경계에서도 partsLimit 이벤트를 내므로 단일 파일 + 종료 경계까지 허용한다.
  parts: 2,
} as const;

@Controller("/production/projects/:projectId/cover")
export class ProductionProjectCoverController {
  constructor(
    @Inject(ProductionCollaborationService)
    private readonly service: Pick<ProductionCollaborationService, "getProject">,
  ) {}

  /** 준비 단계에는 DB·객체 저장소에 쓰지 않는다. 저장은 기존 revision/idempotency 명령을 거친다. */
  @Post("/prepare")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store, max-age=0")
  @UseGuards(AuthenticatedUploadGuard)
  @UseInterceptors(FileInterceptor("file", { limits: PRODUCTION_PROJECT_COVER_UPLOAD_LIMITS }))
  async prepare(
    @Param(new ZodValidationPipe(ProductionProjectParamsDto)) params: ProductionProjectParamsDto,
    @UploadedFile() file: StudioWorkAssetUploadFile | undefined,
    @Headers("x-user-id") userId?: string,
  ) {
    if (!userId) throw new ForbiddenException("로그인이 필요해요.");
    const project = await this.service.getProject(userId, params.projectId);
    if (!project.access.edit) throw new ForbiddenException("이 제작 프로젝트를 변경할 권한이 없어요.");
    return prepareProductionProjectCover(file);
  }
}
