import { Body, Controller, Get, Header, Headers, HttpCode, Inject, Post, Query, Req } from "@nestjs/common";

import { createAnonymousClientLimiter } from "../auth/anonymous-client-limit";

import { CommunityParticipationService } from "./community-participation.service";

import type { Request } from "express";

const submitLimiter = createAnonymousClientLimiter({ name: "community-participation-submit", limit: 10, windowMs: 3_600_000 });
const withdrawalLimiter = createAnonymousClientLimiter({ name: "community-participation-withdraw", limit: 20, windowMs: 3_600_000 });
const statusLimiter = createAnonymousClientLimiter({ name: "community-participation-status", limit: 60, windowMs: 60_000 });

@Controller()
export class CommunityParticipationController {
  constructor(@Inject(CommunityParticipationService) private readonly service: CommunityParticipationService) {}

  @Get("community/participation/status")
  @Header("Cache-Control", "no-store, max-age=0")
  status(@Req() request: Request) {
    statusLimiter.enforce(request);
    return this.service.status();
  }

  @Get("community/participation/summary")
  @Header("Cache-Control", "no-store, max-age=0")
  summary(@Req() request: Request) {
    statusLimiter.enforce(request);
    return this.service.collaborationSummary();
  }

  @Post("community/participation")
  @HttpCode(200)
  @Header("Cache-Control", "no-store, max-age=0")
  create(@Body() body: unknown, @Req() request: Request) {
    submitLimiter.enforce(request);
    return this.service.create(body);
  }

  @Post("community/participation/withdraw")
  @HttpCode(200)
  @Header("Cache-Control", "no-store, max-age=0")
  withdraw(@Body() body: unknown, @Req() request: Request) {
    withdrawalLimiter.enforce(request);
    return this.service.withdraw(body);
  }

  @Get("admin/community-participation")
  @Header("Cache-Control", "no-store, max-age=0")
  list(@Headers("x-user-id") userId: string | undefined, @Query() query: unknown) {
    return this.service.listForAdmin(userId ?? "", query);
  }
}
