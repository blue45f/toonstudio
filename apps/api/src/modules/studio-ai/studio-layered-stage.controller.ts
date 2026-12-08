import {
  Body, Controller, Get, Header, Headers, HttpCode, HttpStatus, Inject,
  Param, Post, Req, Res, UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { StudioLayeredStageLedgerService } from "./studio-layered-stage-ledger.service";

/** 전역 sessionAuth가 서명 세션과 대조한 사용자 헤더만 사용한다. 요청 본문의 계정·플랜은 받지 않는다. */
function requireUser(userId: string | undefined): string {
  const clean = userId?.trim();
  if (!clean) throw new UnauthorizedException({ code: "AUTH_REQUIRED", message: "이미지를 생성하거나 저장된 결과를 불러오려면 로그인해 주세요." });
  return clean;
}

async function withClientAbort<T>(request: Request, response: Response, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const close = () => { if (!response.writableEnded) abort(); };
  request.once("aborted", abort);
  response.once("close", close);
  if (request.aborted || response.destroyed) abort();
  try { return await run(controller.signal); }
  finally { request.off("aborted", abort); response.off("close", close); }
}

@Controller("studio-ai/layered-stage")
export class StudioLayeredStageController {
  constructor(@Inject(StudioLayeredStageLedgerService) private readonly service: StudioLayeredStageLedgerService) {}

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status(@Headers("x-user-id") userId: string | undefined) {
    return this.service.status(requireUser(userId));
  }

  @Get("jobs/:jobId")
  @Header("Cache-Control", "no-store, max-age=0")
  job(@Headers("x-user-id") userId: string | undefined, @Param("jobId") jobId: string) {
    return this.service.getJob(requireUser(userId), jobId);
  }

  @Post("region-generate")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  regionGenerate(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const uid = requireUser(userId);
    return withClientAbort(request, response, (signal) => this.service.generateRegion(uid, body, key, signal));
  }

  @Post("character-sheet")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  characterSheet(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const uid = requireUser(userId);
    return withClientAbort(request, response, (signal) => this.service.generateCharacterSheet(uid, body, key, signal));
  }
}
