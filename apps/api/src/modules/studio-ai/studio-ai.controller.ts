import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Optional,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import {
  InMemoryStudioAiCostLedger,
  STUDIO_AI_COST_ESTIMATE_DISCLAIMER,
  STUDIO_AI_COST_LEDGER,
  summarizeStudioAiCosts,
} from "./studio-ai-cost-ledger";
import { StudioAiImageDto } from "./studio-ai-image.dto";
import { StudioAiImageService } from "./studio-ai-image.service";
import { StudioAiMessagesDto } from "./studio-ai-messages.dto";
import { StudioAiChatDto } from "./studio-ai.dto";
import { StudioAiService } from "./studio-ai.service";

import type { Request, Response } from "express";

function loginRequired(): UnauthorizedException {
  return new UnauthorizedException({
    code: "FREE_AI_LOGIN_REQUIRED",
    message: "자동 무료 AI를 사용하려면 로그인하세요. 로그인하지 않으려면 개인 무료 API 키를 연결할 수 있어요.",
    settingsHref: "/settings/ai",
  });
}

/** 클라이언트가 연결을 끊으면 진행 중인 외부 AI 요청도 취소한다. 같은 요청을 다른 제공자로 재전송하지 않는다. */
async function withClientAbort<T>(
  request: Request,
  response: Response,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const clientController = new AbortController();
  const abortForClientDisconnect = () => {
    if (!clientController.signal.aborted) clientController.abort();
  };
  const abortForResponseClose = () => {
    if (!response.writableEnded) abortForClientDisconnect();
  };

  request.once("aborted", abortForClientDisconnect);
  response.once("close", abortForResponseClose);
  if (request.aborted || response.destroyed) abortForClientDisconnect();

  try {
    return await run(clientController.signal);
  } finally {
    request.off("aborted", abortForClientDisconnect);
    response.off("close", abortForResponseClose);
  }
}

@Controller("studio-ai")
export class StudioAiController {
  constructor(
    @Inject(StudioAiService) private readonly studioAiService: StudioAiService,
    @Inject(StudioAiImageService) private readonly studioAiImageService: StudioAiImageService,
    @Optional() @Inject(STUDIO_AI_COST_LEDGER) private readonly costLedger?: InMemoryStudioAiCostLedger,
  ) {}

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status() {
    return { ...this.studioAiService.status(), images: this.studioAiImageService.status() };
  }

  /** 어드민 전용 AI 추정 원가 원장 집계 조회 (`GET /api/studio-ai/admin/cost-ledger`). */
  @Get("admin/cost-ledger")
  @UseGuards(AdminMutationGuard)
  @Header("Cache-Control", "no-store, max-age=0")
  adminCostLedger(
    @Query("provider") provider?: string,
    @Query("model") model?: string,
    @Query("dayKey") dayKey?: string,
  ) {
    const query = {
      ...(provider?.trim() ? { provider: provider.trim() } : {}),
      ...(model?.trim() ? { model: model.trim() } : {}),
      ...(dayKey?.trim() ? { dayKey: dayKey.trim() } : {}),
    };
    const records = this.costLedger ? this.costLedger.list(query) : [];
    const summary = summarizeStudioAiCosts(records);
    return {
      ...summary,
      disclaimer: STUDIO_AI_COST_ESTIMATE_DISCLAIMER,
      storedRecords: this.costLedger?.size ?? 0,
    };
  }

  @Post("chat")
  @HttpCode(HttpStatus.OK)
  async chat(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: StudioAiChatDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!userId) throw loginRequired();
    return withClientAbort(request, response, (signal) =>
      this.studioAiService.complete(userId, body, idempotencyKey, signal));
  }

  /** 키 없이 쓰는 보조 기능(이미지·구조화 출력 포함). 운영 고성능 경로 → 성능 순 무료 풀. */
  @Post("messages")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async messages(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: StudioAiMessagesDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!userId) throw loginRequired();
    return withClientAbort(request, response, (signal) =>
      this.studioAiService.completeMessages(userId, body, idempotencyKey, signal));
  }

  /** 키 없는 무료 이미지 생성(로그인 필요, 하루 장수 제한). 같은 요청을 다른 제공자로 재전송하지 않는다. */
  @Post("images")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async images(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: StudioAiImageDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!userId) throw loginRequired();
    return withClientAbort(request, response, (signal) =>
      this.studioAiImageService.generate(userId, body, idempotencyKey, signal));
  }
}
