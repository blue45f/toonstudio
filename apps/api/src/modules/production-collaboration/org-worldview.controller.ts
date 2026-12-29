import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, Inject, Param, Post, Query } from "@nestjs/common";
import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import {
  OrgWorldviewChangesQuerySchema, OrgWorldviewCommandSchema, OrgWorldviewCreateSchema,
  OrgWorldviewListParamsSchema, OrgWorldviewParamsSchema, OrgWorldviewWorkParamsSchema,
  SharedLibraryCommandSchema, SharedLibraryListQuerySchema, SharedLibraryPlacementCreateSchema,
} from "./org-worldview.dto";
import { OrgWorldviewRepository } from "./org-worldview.repository";

function actor(value: string | undefined): string {
  // Existing session middleware injects a verified user after removing client identity headers.
  if (!value) throw new ForbiddenException("로그인이 필요합니다.");
  return value;
}
@Controller("/production")
export class OrgWorldviewController {
  constructor(@Inject(OrgWorldviewRepository) private readonly repository: OrgWorldviewRepository) {}
  @Get("/organizations/:organizationId/worldviews")
  @Header("Cache-Control", "private, no-store")
  list(@Param(new ZodValidationPipe(OrgWorldviewListParamsSchema)) params: { organizationId: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.list(actor(userId), params.organizationId);
  }
  @Post("/organizations/:organizationId/worldviews")
  @Header("Cache-Control", "private, no-store")
  create(@Param(new ZodValidationPipe(OrgWorldviewListParamsSchema)) params: { organizationId: string },
    @Body(new ZodValidationPipe(OrgWorldviewCreateSchema)) body: { title: string; summary: string; mutationId: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.create(actor(userId), params.organizationId, body);
  }
  @Get("/organizations/:organizationId/worldviews/:worldviewId")
  @Header("Cache-Control", "private, no-store")
  detail(@Param(new ZodValidationPipe(OrgWorldviewParamsSchema)) params: { organizationId: string; worldviewId: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.detail(actor(userId), params.organizationId, params.worldviewId);
  }
  @Post("/organizations/:organizationId/worldviews/:worldviewId/commands")
  @Header("Cache-Control", "private, no-store")
  command(@Param(new ZodValidationPipe(OrgWorldviewParamsSchema)) params: { organizationId: string; worldviewId: string },
    @Body() body: unknown, @Headers("x-user-id") userId?: string) {
    const parsed = OrgWorldviewCommandSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("요청 형식이 올바르지 않습니다.");
    return this.repository.command(actor(userId), params.organizationId, params.worldviewId, parsed.data);
  }
  @Get("/organizations/:organizationId/worldviews/:worldviewId/changes")
  @Header("Cache-Control", "private, no-store")
  changes(@Param(new ZodValidationPipe(OrgWorldviewParamsSchema)) params: { organizationId: string; worldviewId: string },
    @Query(new ZodValidationPipe(OrgWorldviewChangesQuerySchema)) query: { since?: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.changes(actor(userId), params.organizationId, params.worldviewId, query.since);
  }
  @Get("/works/:workId/worldviews")
  @Header("Cache-Control", "private, no-store")
  listByWork(@Param(new ZodValidationPipe(OrgWorldviewWorkParamsSchema)) params: { workId: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.listByWork(actor(userId), params.workId);
  }
  @Get("/shared-library")
  @Header("Cache-Control", "private, no-store")
  listSharedLibrary(@Query(new ZodValidationPipe(SharedLibraryListQuerySchema)) query: { workId?: string; workspaceId?: string; organizationId?: string },
    @Headers("x-user-id") userId?: string) {
    return this.repository.listSharedLibrary(actor(userId), query);
  }
  @Post("/shared-library")
  @Header("Cache-Control", "private, no-store")
  createSharedLibrary(@Body(new ZodValidationPipe(SharedLibraryPlacementCreateSchema)) body: {
    kind: "asset" | "brush" | "template"; title: string;
    placement: { scope: "personal" | "work" | "team" | "organization" | "market";
      workId: string | null; workspaceId: string | null; organizationId: string | null };
  }, @Headers("x-user-id") userId?: string) {
    return this.repository.createSharedLibraryPlacement(actor(userId), body);
  }
  @Post("/shared-library/commands")
  @Header("Cache-Control", "private, no-store")
  commandSharedLibrary(@Body() body: unknown, @Headers("x-user-id") userId?: string) {
    const parsed = SharedLibraryCommandSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("요청 형식이 올바르지 않습니다.");
    return this.repository.commandSharedLibrary(actor(userId), parsed.data);
  }
}
