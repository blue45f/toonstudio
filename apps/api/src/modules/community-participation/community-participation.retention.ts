import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { CommunityParticipationService } from "./community-participation.service";

/** 만료된 원문은 시작 시와 매시간 지운다. 중단 기간의 만료분도 재시작 때 정리한다. */
@Injectable()
export class CommunityParticipationRetention implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommunityParticipationRetention.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(@Inject(CommunityParticipationService) private readonly service: CommunityParticipationService) {}

  onModuleInit(): void {
    void this.run();
    this.timer = setInterval(() => { void this.run(); }, 3_600_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.service.expire();
    } catch {
      this.logger.warn("참여 응답의 보관 기간 정리를 완료하지 못했어요. 다음 주기에 다시 시도해요.");
    } finally {
      this.running = false;
    }
  }
}
