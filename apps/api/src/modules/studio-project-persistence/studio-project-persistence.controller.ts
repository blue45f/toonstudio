import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { STUDIO_STORY_CONTI_IMAGE_MAX_BYTES } from "@toonstudio/contracts/studio-story-conti-persistence";
import type { Response } from "express";
import { SaveStudioProjectMemberSchema } from "@toonstudio/contracts/studio-project-access";
import { z } from "zod";

import {
  STUDIO_PROJECT_PERSISTENCE_LABELS,
  SaveCandidateDecisionDocumentSchema,
  SaveIdentityAnchorBibleSchema,
  SaveSceneCardDocumentSchema,
  SaveStoryContiDocumentSchema,
  SaveStoryStagePipelineSchema,
  SaveStoryStructureMapSchema,
  type SaveStudioProjectDocument,
  type StudioProjectPersistenceKind,
} from "./studio-project-persistence.dto";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";
import {
  StudioStoryContiImageService,
  type StudioStoryContiImageUploadFile,
} from "./studio-story-conti-image.service";

const CheckStoryContiImagesSchema = z
  .object({
    digests: z
      .array(z.string().regex(/^sha256:[a-f0-9]{64}$/u))
      .max(4_000),
  })
  .strict();
const StoryContiImageDigestSchema = z
  .string()
  .regex(/^sha256:[a-f0-9]{64}$/u);

const SAVE_SCHEMAS: {
  readonly [Kind in StudioProjectPersistenceKind]: z.ZodType<
    SaveStudioProjectDocument<Kind>
  >;
} = {
  "story-structure-map": SaveStoryStructureMapSchema,
  "scene-cards": SaveSceneCardDocumentSchema,
  "story-stage-pipeline": SaveStoryStagePipelineSchema,
  "candidate-decisions": SaveCandidateDecisionDocumentSchema,
  "identity-anchor-bible": SaveIdentityAnchorBibleSchema,
  "story-conti": SaveStoryContiDocumentSchema,
};

/**
 * 프로젝트 기획·생성 문서의 서버 저장 경계.
 * 인증은 세션 미들웨어가 치환한 x-user-id 헤더 규약을 따른다.
 * 소유자 이름공간은 ownerId 쿼리(조회)와 expectedOwnerId(저장)로 받고,
 * 행위자의 역할 판정은 서비스가 공유 권한 모델로 한다. 계정 없는 게스트는
 * 이 경계를 쓰지 않고 공유 링크로만 검토한다.
 */
@Controller("studio/projects/:projectId")
export class StudioProjectPersistenceController {
  constructor(
    @Inject(StudioProjectPersistenceService)
    private readonly service: StudioProjectPersistenceService,
    @Inject(StudioStoryContiImageService)
    private readonly contiImages: StudioStoryContiImageService,
  ) {}

  private save<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    userId: string | undefined,
    projectId: string,
    body: unknown,
  ) {
    const parsed = SAVE_SCHEMAS[kind].safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_project_document",
        message: `${STUDIO_PROJECT_PERSISTENCE_LABELS[kind]} 문서 형식을 확인해 주세요.`,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    return this.service.save(kind, userId, projectId, parsed.data);
  }

  @Get("story-structure-map")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getStoryStructureMap(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("story-structure-map", userId, projectId, ownerId);
  }

  @Put("story-structure-map")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveStoryStructureMap(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("story-structure-map", userId, projectId, body);
  }

  @Get("scene-cards")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getSceneCards(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("scene-cards", userId, projectId, ownerId);
  }

  @Put("scene-cards")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveSceneCards(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("scene-cards", userId, projectId, body);
  }

  @Get("story-stage-pipeline")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getStoryStagePipeline(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("story-stage-pipeline", userId, projectId, ownerId);
  }

  @Put("story-stage-pipeline")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveStoryStagePipeline(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("story-stage-pipeline", userId, projectId, body);
  }

  @Get("candidate-decisions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getCandidateDecisions(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("candidate-decisions", userId, projectId, ownerId);
  }

  @Put("candidate-decisions")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveCandidateDecisions(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("candidate-decisions", userId, projectId, body);
  }

  @Get("identity-anchor-bible")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getIdentityAnchorBible(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("identity-anchor-bible", userId, projectId, ownerId);
  }

  @Put("identity-anchor-bible")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveIdentityAnchorBible(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("identity-anchor-bible", userId, projectId, body);
  }
  @Get("story-conti")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getStoryConti(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("story-conti", userId, projectId, ownerId);
  }

  @Put("story-conti")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveStoryConti(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.save("story-conti", userId, projectId, body);
  }

  @Post("story-conti/images/check")
  @Header("Cache-Control", "private, no-store, max-age=0")
  checkStoryContiImages(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId: string | undefined,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    const parsed = CheckStoryContiImagesSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_story_conti_image_digests",
        message: "콘티 이미지 digest 목록을 확인해 주세요.",
      });
    }
    return this.contiImages.checkImages(
      userId,
      projectId,
      ownerId,
      parsed.data.digests,
    );
  }

  @Post("story-conti/images")
  @Header("Cache-Control", "private, no-store, max-age=0")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: {
        fileSize: STUDIO_STORY_CONTI_IMAGE_MAX_BYTES + 1,
        files: 1,
        fields: 0,
        fieldNameSize: 64,
        parts: 2,
      },
    }),
  )
  uploadStoryContiImage(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId: string | undefined,
    @UploadedFile() file: StudioStoryContiImageUploadFile | undefined,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.contiImages.uploadImage(userId, projectId, ownerId, file);
  }

  @Get("story-conti/images/:digest")
  @Header("Cache-Control", "private, no-store, max-age=0")
  async storyContiImage(
    @Param("projectId") projectId: string,
    @Param("digest") digest: string,
    @Query("ownerId") ownerId: string | undefined,
    @Res({ passthrough: true }) response: Response,
    @Headers("x-user-id") userId?: string,
  ) {
    const parsed = StoryContiImageDigestSchema.safeParse(digest);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_story_conti_image_digest",
        message: "콘티 이미지 digest를 확인해 주세요.",
      });
    }
    const url = await this.contiImages.signedReadUrl(
      userId,
      projectId,
      ownerId,
      parsed.data,
    );
    response.status(302);
    response.setHeader("Location", url);
    return undefined;
  }

  @Get("access")
  @Header("Cache-Control", "private, no-store, max-age=0")
  getAccess(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.getAccess(userId, projectId, ownerId);
  }

  @Get("members")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listMembers(
    @Param("projectId") projectId: string,
    @Query("ownerId") ownerId?: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.listMembers(userId, projectId, ownerId);
  }

  @Put("members/:memberId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  saveMember(
    @Param("projectId") projectId: string,
    @Param("memberId") memberId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    const parsed = SaveStudioProjectMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_project_member",
        message: "멤버 역할과 만료 시각을 확인해 주세요.",
      });
    }
    return this.service.saveMember(userId, projectId, memberId, parsed.data);
  }

  @Delete("members/:memberId")
  @Header("Cache-Control", "private, no-store, max-age=0")
  revokeMember(
    @Param("projectId") projectId: string,
    @Param("memberId") memberId: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.revokeMember(userId, projectId, memberId);
  }

  @Post("members/respond")
  @Header("Cache-Control", "private, no-store, max-age=0")
  respondMemberInvite(
    @Param("projectId") projectId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    const parsed = z
      .object({
        ownerId: z.string().trim().min(1).max(160),
        accept: z.boolean(),
      })
      .strict()
      .safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: "invalid_project_member_response",
        message: "초대 응답을 확인해 주세요.",
      });
    }
    return this.service.respondMemberInvite(
      userId,
      projectId,
      parsed.data.ownerId,
      parsed.data.accept,
    );
  }
}

/** 내가 초대받거나 참여 중인 공유 프로젝트 목록. */
@Controller("studio")
export class StudioSharedProjectController {
  constructor(
    @Inject(StudioProjectPersistenceService)
    private readonly service: StudioProjectPersistenceService,
  ) {}

  @Get("shared-projects")
  @Header("Cache-Control", "private, no-store, max-age=0")
  listSharedProjects(@Headers("x-user-id") userId?: string) {
    return this.service.listSharedProjects(userId);
  }

}
