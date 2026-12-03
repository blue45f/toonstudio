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
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";

import { StudioLoraEligibilityDto } from "./studio-lora-eligibility.dto";
import {
  StudioFreeAiWeightedScheduler,
} from "./openai-assist/studio-free-ai-weighted-scheduler";
import {
  StudioLoraGpuQuotaGuard,
  type LoraAdmissionResult,
  type LoraGpuAdmissionRequest,
  type LoraGpuQuotaStatusReport,
} from "./studio-lora-gpu-quota-guard";
import { StudioApprovedDialogueReviewDto, StudioOpenAiCreativeAssistDto } from "./studio-openai-creative-assist.dto";
import { StudioOpenAiCreativeAssistService } from "./studio-openai-creative-assist.service";

import type { Request, Response } from "express";

function loginRequired(): UnauthorizedException {
  return new UnauthorizedException({
    code: "OPENAI_ASSIST_LOGIN_REQUIRED",
    message:
      "OpenAI 창작 도우미를 사용하려면 먼저 로그인해 주세요. 로그인하지 않아도 기획·원고 편집·내보내기는 그대로 사용할 수 있어요.",
    settingsHref: "/settings/ai",
  });
}

export function resolveOpenAiAssistActorKey(
  userId: string | undefined,
  _request?: Request,
): string {
  const normalizedUser = userId?.trim();
  if (!normalizedUser) {
    throw loginRequired();
  }
  return `user:${normalizedUser}`;
}

async function withRequestAbort<T>(
  request: Request,
  response: Response,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  const onClose = () => {
    if (!response.writableEnded) abort();
  };
  request.once("aborted", abort);
  response.once("close", onClose);
  // Node 18+에서는 body-parser가 POST 본문을 끝까지 읽으면 request.complete === true인 상태로
  // request.destroyed === true가 되므로, 본문 미완료 파기나 응답 소켓 종료만 실제 취소로 판정한다.
  if (
    request.aborted ||
    (response.destroyed && !response.writableEnded) ||
    (request.destroyed && request.complete === false)
  ) {
    abort();
  }

  try {
    return await run(controller.signal);
  } finally {
    request.off("aborted", abort);
    response.off("close", onClose);
  }
}

@Controller("studio-ai/openai-assist")
export class StudioOpenAiCreativeAssistController {
  constructor(
    @Inject(StudioOpenAiCreativeAssistService)
    private readonly assistService: StudioOpenAiCreativeAssistService,
  ) {}

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status() {
    return this.assistService.status();
  }

  @Get("free-quota-status")
  @Header("Cache-Control", "no-store, max-age=0")
  freeQuotaStatus() {
    return this.assistService.freeQuotaStatus();
  }

  @Post("approved-dialogue-review")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  reviewApprovedDialogue(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioApprovedDialogueReviewDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = resolveOpenAiAssistActorKey(userId, request);
    return withRequestAbort(request, response, (signal) =>
      this.assistService.reviewApprovedDialogue(actor, body, { signal }),
    );
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async assist(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioOpenAiCreativeAssistDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = resolveOpenAiAssistActorKey(userId, request);
    return withRequestAbort(request, response, (signal) =>
      this.assistService.assist(actor, body, { signal, idempotencyKey: request.headers?.["idempotency-key"] }),
    );
  }
}

/**
 * ₩0 Fail-Closed 다중 무료 AI 상태·14모드 창작 보조 전용 컨트롤러.
 * 글로벌 프리픽스(`/api`)와 결합해 `GET /api/studio/ai/free-quota-status` 등을 제공한다.
 */
@Controller("studio/ai")
export class StudioFreeAiController {
  constructor(
    @Inject(StudioOpenAiCreativeAssistService)
    private readonly assistService: StudioOpenAiCreativeAssistService,
    @Optional()
    @Inject(StudioLoraGpuQuotaGuard)
    private readonly loraGpuQuotaGuard?: StudioLoraGpuQuotaGuard,
    @Optional()
    @Inject(StudioFreeAiWeightedScheduler)
    private readonly weightedScheduler?: StudioFreeAiWeightedScheduler,
  ) {
    if (
      this.weightedScheduler
      && typeof this.assistService.bindWeightedScheduler === "function"
    ) {
      this.assistService.bindWeightedScheduler(this.weightedScheduler);
    }
  }

  @Get("free-quota-status")
  @Header("Cache-Control", "no-store, max-age=0")
  freeQuotaStatus() {
    return this.assistService.freeQuotaStatus();
  }

  /** 읽기 전용 9-Pool 무료 AI 가중 분산 스케줄러·서킷 브레이커 상태 조회 (`GET /api/studio/ai/scheduler-status`). */
  @Get("scheduler-status")
  @Header("Cache-Control", "no-store, max-age=0")
  schedulerStatus() {
    if (this.weightedScheduler) {
      const quotaReport = this.assistService.freeQuotaStatus();
      return {
        ...this.weightedScheduler.getPoolStatus(quotaReport.providers),
        ...(typeof this.assistService.responseCacheStats === "function"
          ? { cache: this.assistService.responseCacheStats() }
          : {}),
      };
    }
    return this.assistService.schedulerStatus();
  }

  /** 읽기 전용 6중 LoRA GPU 과금 방어 정책·한도·잠금 상태 조회 (`GET /api/studio/ai/lora-quota-status`). */
  @Get("lora-quota-status")
  @Header("Cache-Control", "no-store, max-age=0")
  loraQuotaStatus(): LoraGpuQuotaStatusReport {
    return this.loraGpuQuotaGuard
      ? this.loraGpuQuotaGuard.getQuotaStatusSummary()
      : this.assistService.loraQuotaStatus();
  }

  /**
   * LoRA 학습·추론·표준 GPU 큐 실행 전 6중 Fail-Closed 자격 심사 (`POST /api/studio/ai/lora-eligibility`).
   * 사용자 식별자와 멤버십 등급은 클라이언트 본문을 신뢰하지 않고 인증 헤더 경계에서 고정한다.
   */
  @Post("lora-eligibility")
  @Header("Cache-Control", "no-store, max-age=0")
  loraEligibility(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioLoraEligibilityDto,
    @Res({ passthrough: true }) response: Response,
  ): LoraAdmissionResult {
    const normalizedUser = userId?.trim();
    const admissionRequest: LoraGpuAdmissionRequest = {
      ...body,
      userId: normalizedUser || "guest",
      accountTier: normalizedUser ? "free" : "guest",
      upgradedAtMs: null,
    };
    const decision = this.loraGpuQuotaGuard
      ? this.loraGpuQuotaGuard.admitGpuJob(admissionRequest)
      : this.assistService.evaluateLoraEligibility(admissionRequest);
    response.status(decision.httpStatus);
    return decision;
  }

  @Get("modes")
  @Header("Cache-Control", "no-store, max-age=0")
  modes() {
    return this.assistService.listModes();
  }

  @Post("creative-assist")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  async creativeAssist(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioOpenAiCreativeAssistDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const normalizedUser = userId?.trim();
    const actor = normalizedUser ? `user:${normalizedUser}` : null;
    return withRequestAbort(request, response, (signal) =>
      this.assistService.assistWithZeroBillCascade(actor, body, {
        signal,
        // 미로그인 게스트는 서버 클라우드 무료 풀을 소비하지 않고 즉시 ₩0 로컬 코치로 처리한다.
        localOnly: actor === null,
      }),
    );
  }
}
