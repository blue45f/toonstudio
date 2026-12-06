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

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status() {
    return { ...this.studioAiService.status(), images: this.studioAiImageService.status() };
  }

  /**
   * 3단계 AI 크레딧 소진 워터폴(Tier 1 BYOK → Tier 2 무료·크레딧 상한 클라우드 풀 → Tier 3 클라이언트 로컬 GPU) 실시간 상태 조회.
   * 비밀 키·토큰을 절대 노출하지 않으며 무료 티어 데이터 약관과 ₩0 초과 과금 차단을 함께 알린다.
   */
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

  /**
   * 작업 유형·개인 키 공급자 목록(식별자만, 비밀 키 금지)·선호 순서·소진 풀·로컬 GPU 사양으로
   * 결정론적 3단계 실행 워터폴과 다음 폴백을 계산한다(외부 AI 호출·과금 없음).
   */
  @Post("credit-cascade/plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCreditCascade(@Body() body: StudioCreditCascadePlanDto) {
    const validated = validateCreditCascadePlanInput(body);
    return this.resolveCreditCascadeRouter().planCreditCascadeRoute(validated);
  }

  /**
   * 3단계 교차 모델 웹툰 연출 파이프라인(Anthropic 연출+프롬프트 캐싱 → OpenAI 구조·배치 교차 검증 → Gemini 시선·말풍선 시각 검수)을
   * 실시간 캐스케이드 가용성과 Tier 3 로컬 GPU 안전 핸드오프까지 포함해 결정론적으로 계획한다(외부 유료 호출 없음).
   */
  @Post("credit-cascade/cross-pipeline-plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCrossModelDirectingPipeline(@Body() body: StudioCrossModelPipelinePlanDto) {
    const validated = validateCrossModelPipelinePlanInput(body);
    return this.resolveCrossModelOptimizer().planCrossModelDirectingPipeline(validated);
  }

  /**
   * 만료 정책(일일 무료 → 월말 소멸 → 12개월 이월 → 선불 보존)과 90% 안전 차단선,
   * Batch API(50% 할인) + 프롬프트 캐싱 배수를 반영한 크레딧 소진 우선순위와 비동기 배치 작업을 계산한다.
   */
  @Post("credit-cascade/burn-rate-plan")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  planCreditBurnRate(@Body() body: StudioCreditBurnRatePlanDto) {
    const validated = validateCreditBurnRatePlanInput(body);
    return this.resolveCrossModelOptimizer().computeCreditBurnRatePlan(validated);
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
