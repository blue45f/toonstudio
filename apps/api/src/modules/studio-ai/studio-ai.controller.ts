import {
  BadGatewayException,
  BadRequestException,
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
import {
  StudioCreditCascadePlanDto,
  StudioCreditCascadeRouter,
  validateCreditCascadePlanInput,
} from "./studio-credit-cascade-router";
import {
  StudioCreditBurnRatePlanDto,
  StudioCrossModelOptimizer,
  StudioCrossModelPipelinePlanDto,
  validateCreditBurnRatePlanInput,
  validateCrossModelPipelinePlanInput,
} from "./studio-cross-model-optimizer";
import {
  createDefaultStudioRustSidecarRuntime,
  formatRustSseWireFrame,
  resolveStudioRustSidecarConfig,
  streamStudioAiViaRustSidecar,
  STUDIO_RUST_SIDECAR_RUNTIME,
  StudioRustSidecarError,
  type StudioRustSidecarRuntime,
} from "./studio-rust-stream-sidecar-client";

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
  private readonly fallbackCreditCascadeRouter = new StudioCreditCascadeRouter();
  private fallbackCrossModelOptimizer: StudioCrossModelOptimizer | null = null;
  private readonly defaultRustSidecarRuntime = createDefaultStudioRustSidecarRuntime();

  constructor(
    @Inject(StudioAiService) private readonly studioAiService: StudioAiService,
    @Inject(StudioAiImageService) private readonly studioAiImageService: StudioAiImageService,
    @Optional() @Inject(STUDIO_AI_COST_LEDGER) private readonly costLedger?: InMemoryStudioAiCostLedger,
    @Optional()
    @Inject(StudioCreditCascadeRouter)
    private readonly creditCascadeRouter?: StudioCreditCascadeRouter,
    @Optional()
    @Inject(StudioCrossModelOptimizer)
    private readonly crossModelOptimizer?: StudioCrossModelOptimizer,
    @Optional()
    @Inject(STUDIO_RUST_SIDECAR_RUNTIME)
    private readonly rustSidecarRuntime?: StudioRustSidecarRuntime,
  ) {}

  private resolveCreditCascadeRouter(): StudioCreditCascadeRouter {
    return this.creditCascadeRouter ?? this.fallbackCreditCascadeRouter;
  }

  private resolveCrossModelOptimizer(): StudioCrossModelOptimizer {
    if (this.crossModelOptimizer) return this.crossModelOptimizer;
    if (!this.fallbackCrossModelOptimizer) {
      this.fallbackCrossModelOptimizer = new StudioCrossModelOptimizer(
        this.resolveCreditCascadeRouter(),
      );
    }
    return this.fallbackCrossModelOptimizer;
  }

  private resolveRustSidecarRuntime(): StudioRustSidecarRuntime {
    return this.rustSidecarRuntime ?? this.defaultRustSidecarRuntime;
  }

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status() {
    return { ...this.studioAiService.status(), images: this.studioAiImageService.status() };
  }

  @Get("credit-cascade/status")
  @Header("Cache-Control", "no-store, max-age=0")
  creditCascadeStatus(@Query("allowTrainingProviders") allowTrainingProviders?: string) {
    const normalizedOptIn = allowTrainingProviders?.trim().toLowerCase();
    const explicitOptIn =
      normalizedOptIn === "true" ? true : normalizedOptIn === "false" ? false : undefined;
    return this.resolveCreditCascadeRouter().getCreditCascadeStatus({
      ...(explicitOptIn !== undefined ? { allowTrainingProviders: explicitOptIn } : {}),
    });
  }

  @Post("credit-cascade/plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCreditCascade(@Body() body: StudioCreditCascadePlanDto) {
    const validated = validateCreditCascadePlanInput(body);
    return this.resolveCreditCascadeRouter().planCreditCascadeRoute(validated);
  }

  @Post("credit-cascade/cross-pipeline-plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCrossModelDirectingPipeline(@Body() body: StudioCrossModelPipelinePlanDto) {
    const validated = validateCrossModelPipelinePlanInput(body);
    return this.resolveCrossModelOptimizer().planCrossModelDirectingPipeline(validated);
  }

  @Post("credit-cascade/burn-rate-plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCreditBurnRate(@Body() body: StudioCreditBurnRatePlanDto) {
    const validated = validateCreditBurnRatePlanInput(body);
    return this.resolveCrossModelOptimizer().computeCreditBurnRatePlan(validated);
  }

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

  /**
   * 제로포즈 SSE 스트리밍(`POST /api/studio-ai/chat/stream`).
   * 64-bit Rust 사이드카(`studio-ai-stream-gateway`)가 구성되어 있으면 바이트 청크 단위로 즉시 중계하고,
   * 미구성 또는 첫 토큰 송출 전 연결 거부 시에만 기존 `StudioAiService.complete`로 안전 폴백한다.
   * 첫 토큰이 송출된 이후의 중단은 이중 과금을 막기 위해 재전송하지 않는다.
   */
  @Post("chat/stream")
  async chatStream(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: StudioAiChatDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const normalizedUser = userId?.trim();
    if (!normalizedUser) throw loginRequired();
    const normalizedKey = idempotencyKey?.trim();
    if (!normalizedKey) {
      throw new BadRequestException(
        "AI 작업 식별자가 없거나 올바르지 않아요. 페이지를 새로고침한 뒤 다시 시도해 주세요.",
      );
    }

    await withClientAbort(request, response, async (signal) => {
      const runtime = this.resolveRustSidecarRuntime();
      let sidecarConfig;
      try {
        sidecarConfig = resolveStudioRustSidecarConfig(runtime.env());
      } catch (error) {
        throw new BadGatewayException(
          error instanceof Error ? error.message : "Rust AI 사이드카 설정 오류",
        );
      }

      const openSseHeaders = (mode: "rust-sidecar" | "ts-fallback") => {
        response.status(HttpStatus.OK);
        response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cache-Control", "no-store, max-age=0");
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("X-ToonStudio-Ai-Stream-Mode", mode);
      };

      if (sidecarConfig.enabled) {
        let headersSent = false;
        try {
          for await (const frame of streamStudioAiViaRustSidecar(
            sidecarConfig,
            body as unknown as Record<string, unknown>,
            {
              fetchImpl: runtime.fetchImpl,
              signal,
              idempotencyKey: normalizedKey,
              userId: normalizedUser,
            },
          )) {
            if (!headersSent) {
              openSseHeaders("rust-sidecar");
              headersSent = true;
            }
            response.write(formatRustSseWireFrame(frame));
          }
          if (headersSent) {
            response.end();
            return;
          }
        } catch (error) {
          if (error instanceof StudioRustSidecarError && error.canFallbackBeforeFirstToken && !headersSent) {
            // 추론 시작 전 연결 거부만 로컬 TS 서비스로 안전 폴백
          } else if (headersSent) {
            if (!signal.aborted && !response.writableEnded) {
              response.write(
                'event: error\ndata: {"event":"error","code":"STREAM_INTERRUPTED","retryable":false}\n\n',
              );
              response.end();
            }
            return;
          } else if (error instanceof StudioRustSidecarError && error.code === "SIDECAR_BAD_INPUT") {
            throw new BadRequestException(error.message);
          } else if (error instanceof StudioRustSidecarError && error.code === "SIDECAR_ABORTED") {
            if (!response.writableEnded) response.end();
            return;
          } else {
            throw new BadGatewayException(
              error instanceof Error ? error.message : "AI 스트리밍 게이트웨이 연결 오류",
            );
          }
        }
      }

      const completed = await this.studioAiService.complete(
        normalizedUser,
        body,
        normalizedKey,
        signal,
      );
      openSseHeaders("ts-fallback");
      response.write(
        formatRustSseWireFrame({
          event: "meta",
          provider: completed.provider,
          model: completed.model,
          failover_from: completed.failover?.attemptedProvider ?? null,
        }),
      );
      response.write(
        formatRustSseWireFrame({
          event: "delta",
          text: completed.content,
        }),
      );
      response.write(
        formatRustSseWireFrame({
          event: "usage",
          usage: {
            prompt_tokens: completed.usage?.promptTokens ?? 0,
            completion_tokens: completed.usage?.completionTokens ?? 0,
            total_tokens: completed.usage?.totalTokens ?? 0,
          },
        }),
      );
      response.write(
        formatRustSseWireFrame({
          event: "done",
          stop_reason: "stop",
        }),
      );
      response.end();
    });
  }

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
