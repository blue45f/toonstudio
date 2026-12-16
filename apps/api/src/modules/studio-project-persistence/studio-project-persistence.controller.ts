import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Put,
} from "@nestjs/common";
import type { z } from "zod";

import {
  STUDIO_PROJECT_PERSISTENCE_LABELS,
  SaveCandidateDecisionDocumentSchema,
  SaveIdentityAnchorBibleSchema,
  SaveSceneCardDocumentSchema,
  SaveStoryStagePipelineSchema,
  SaveStoryStructureMapSchema,
  type SaveStudioProjectDocument,
  type StudioProjectPersistenceKind,
} from "./studio-project-persistence.dto";
import { StudioProjectPersistenceService } from "./studio-project-persistence.service";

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
};

/**
 * 프로젝트 기획·생성 문서의 서버 저장 경계.
 * 인증은 세션 미들웨어가 치환한 x-user-id 헤더 규약을 따른다.
 * 게스트는 이 경계를 쓰지 않는다 — 게스트 문서는 기기 로컬이 정본이다.
 */
@Controller("studio/projects/:projectId")
export class StudioProjectPersistenceController {
  constructor(
    @Inject(StudioProjectPersistenceService)
    private readonly service: StudioProjectPersistenceService,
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
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("story-structure-map", userId, projectId);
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
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("scene-cards", userId, projectId);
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
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("story-stage-pipeline", userId, projectId);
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
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("candidate-decisions", userId, projectId);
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
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get("identity-anchor-bible", userId, projectId);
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
}
