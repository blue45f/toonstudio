import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
} from "@nestjs/common";

import { StudioAiMonthlyCreditsService } from "./studio-ai-monthly-credits.service";

/**
 * 월 기본 크레딧 원장 상태 조회 컨트롤러.
 * 활동 보상 지급과 GPU 크레딧 소비는 클라이언트 주장만으로 처리하면
 * 무활동 적립·이중 차감이 가능하므로 HTTP 표면을 두지 않는다.
 * 지급·소비는 서버 이벤트 지점에서 서비스 메서드로만 수행한다.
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
}
