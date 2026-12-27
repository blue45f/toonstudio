import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Put,
} from "@nestjs/common";

import { BranchingGraphService } from "./branching-graph.service";

/**
 * 분기형 서사 그래프 서버 저장 경계.
 * - 소유자 전용 API(/graphs*): `Cache-Control: private, no-store` 강제, 비소유자는 404.
 * - 공개 리더 API(/public/:graphId): 비인증 읽기 전용, `visibility='public'`만 `max-age=60`.
 */
@Controller("studio-branching")
export class BranchingGraphController {
  constructor(
    @Inject(BranchingGraphService)
    private readonly service: BranchingGraphService,
  ) {}

  @Get("graphs")
  @Header("Cache-Control", "private, no-store")
  listGraphs(@Headers("x-user-id") userId?: string) {
    return this.service.listGraphs(userId);
  }

  @Get("graphs/:graphId")
  @Header("Cache-Control", "private, no-store")
  getGraph(
    @Param("graphId") graphId: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.getGraph(userId, graphId);
  }

  @Put("graphs/:graphId")
  @Header("Cache-Control", "private, no-store")
  saveGraph(
    @Param("graphId") graphId: string,
    @Body() body: unknown,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.saveGraph(userId, graphId, body);
  }

  @Delete("graphs/:graphId")
  @Header("Cache-Control", "private, no-store")
  deleteGraph(
    @Param("graphId") graphId: string,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.deleteGraph(userId, graphId);
  }

  @Get("public/:graphId")
  @Header("Cache-Control", "public, max-age=60")
  getPublicGraph(@Param("graphId") graphId: string) {
    return this.service.getPublicGraph(graphId);
  }
}
