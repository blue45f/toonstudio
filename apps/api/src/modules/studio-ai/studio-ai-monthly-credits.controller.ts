import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UnauthorizedException,
} from "@nestjs/common";

import {
  StudioAiActivityRewardDto,
  StudioAiCheckGpuBudgetDto,
} from "./studio-ai-monthly-credits.dto";
import { StudioAiMonthlyCreditsService } from "./studio-ai-monthly-credits.service";

function monthlyCreditsLoginRequired(): UnauthorizedException {
  return new UnauthorizedException({
    code: "MONTHLY_CREDITS_LOGIN_REQUIRED",
    message: "커뮤니티 활동 크레딧 적립은 로그인한 사용자만 이용할 수 있어요.",
  });
}

/**
 * 월 기본 크레딧 · 커뮤니티 활동 적립 · 1인 5% 공용 GPU 풀 독점 방지 API 컨트롤러.
 * 글로벌 프리픽스(`/api`)와 결합해 `/api/studio/ai/monthly-credits/*` 엔드포인트를 제공한다.
 */
@Controller("studio/ai/monthly-credits")
export class StudioAiMonthlyCreditsController {
  constructor(
    @Inject(StudioAiMonthlyCreditsService)
    private readonly monthlyCreditsService: StudioAiMonthlyCreditsService,
  ) {}

  @Get("status")
  @Header("Cache-Control", "no-store, max-age=0")
  status(@Headers("x-user-id") userId: string | undefined) {
    return this.monthlyCreditsService.getStatus(userId);
  }

  @Post("activity-reward")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  activityReward(
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: StudioAiActivityRewardDto,
  ) {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) {
      throw monthlyCreditsLoginRequired();
    }
    return this.monthlyCreditsService.grantActivityReward(normalizedUserId, body, {
      idempotencyKey,
    });
  }

  @Post("check-gpu-budget")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store, max-age=0")
  checkGpuBudget(
    @Headers("x-user-id") userId: string | undefined,
    @Body() body: StudioAiCheckGpuBudgetDto,
  ) {
    return this.monthlyCreditsService.checkGpuBudget(userId, body);
  }
}
