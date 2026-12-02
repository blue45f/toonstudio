import {
  studioAiPremiumBudgetAllows,
  type StudioAiPremiumBudgetStore,
} from "./studio-ai-premium-budget";
import { resolveStudioAiPremiumConfig } from "./studio-ai-premium-config";
import { STUDIO_AI_PREMIUM_PROVIDER_ID } from "./studio-ai-provider";
import type { StudioAiChatDto } from "./studio-ai.dto";

export interface StudioAiPremiumDecision {
  readonly allowed: boolean;
  readonly budgetExhausted: boolean;
}

/**
 * 프로세스 내 무상태(stateless) 일일 프리미엄 예산 추적기와 허용 판정기.
 * DB 원장이 준비되면 원장을 우선 사용하고, 원장이 미초기화이거나 일시 오류가 나면
 * 프로세스 내 일일 상한(사용자·전체 요청·토큰)으로 안전하게 제한한다.
 */
export class StudioAiStatelessPremiumBudget {
  private budgetDay = "";
  private readonly userRequests = new Map<string, number>();
  private globalRequests = 0;
  private globalTokens = 0;

  private syncDay(): void {
    const today = new Date().toISOString().slice(0, 10);
    if (this.budgetDay !== today) {
      this.budgetDay = today;
      this.userRequests.clear();
      this.globalRequests = 0;
      this.globalTokens = 0;
    }
  }

  todayUsage(userId: string) {
    this.syncDay();
    return {
      ledgerReady: true,
      userRequests: this.userRequests.get(userId) ?? 0,
      globalRequests: this.globalRequests,
      globalTokens: this.globalTokens,
    };
  }

  recordUsage(userId: string, tokens: number): void {
    this.syncDay();
    this.userRequests.set(userId, (this.userRequests.get(userId) ?? 0) + 1);
    this.globalRequests += 1;
    this.globalTokens += Math.max(0, Math.trunc(tokens));
  }

  async evaluateDecision(
    userId: string,
    preference: StudioAiChatDto["provider"] | "auto",
    premiumBudget: StudioAiPremiumBudgetStore | null,
  ): Promise<StudioAiPremiumDecision> {
    const closed: StudioAiPremiumDecision = { allowed: false, budgetExhausted: false };
    const premium = resolveStudioAiPremiumConfig();
    if (!premium.configured) return closed;
    const wanted = preference === STUDIO_AI_PREMIUM_PROVIDER_ID
      || ((preference ?? "auto") === "auto" && premium.automatic);
    if (!wanted) return closed;

    const limits = premium.limits;
    if (limits.userDailyRequests <= 0 || limits.globalDailyRequests <= 0 || limits.globalDailyTokens <= 0) {
      return { allowed: false, budgetExhausted: true };
    }

    if (premiumBudget) {
      try {
        const usage = await premiumBudget.todayUsage(userId);
        if (usage.ledgerReady) {
          const allowed = studioAiPremiumBudgetAllows(usage, limits);
          return { allowed, budgetExhausted: !allowed };
        }
      } catch {
        // 원장 조회 일시 오류 시 무상태 일일 상한으로 폴백한다.
      }
    }

    const allowed = studioAiPremiumBudgetAllows(this.todayUsage(userId), limits);
    return { allowed, budgetExhausted: !allowed };
  }
}
