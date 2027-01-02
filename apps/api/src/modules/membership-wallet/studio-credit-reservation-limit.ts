import { BadRequestException, ConflictException } from "@nestjs/common";
import { isStudioAiCreditLimit } from "@toonstudio/contracts/studio-ai-credit-limit";
import type { CreditFeatureKey } from "./credit-pricing";

export interface StudioCreditReservationInput {
  readonly userId: string;
  readonly feature: CreditFeatureKey;
  readonly units?: number;
  readonly idempotencyKey: string;
  readonly metadata?: Record<string, unknown>;
  readonly maxCredits?: number;
}

/** 신규 예약과 같은 멱등키의 기존 예약 모두 실제 요청 금액으로 상한을 검사한다. */
export function assertStudioCreditReservationLimit(amount: number, maxCredits: number | undefined): void {
  if (maxCredits === undefined) return;
  if (!isStudioAiCreditLimit(maxCredits)) throw new BadRequestException({ code: "invalid_credit_limit", message: "크레딧 상한을 확인해 주세요." });
  if (!isStudioAiCreditLimit(amount) || amount > maxCredits) {
    throw new ConflictException({ code: "studio_credit_limit_exceeded", maxCredits, requiredCredits: amount,
      message: "현재 요청 금액이 허용한 크레딧 상한을 넘어 실행하지 않았어요." });
  }
}

/** 미리보기 가격을 재사용하지 않고 최종 단가를 한 번 계산해 검사·예약에 함께 쓴다. */
export async function reserveStudioCreditsWithLimit<T>(input: StudioCreditReservationInput, dependencies: {
  readonly prepare: () => Promise<{ readonly dailyLimit: number; readonly cooldownSeconds: number }>;
  readonly estimate: (feature: CreditFeatureKey, units: number) => Promise<{ readonly credits: number }>;
  readonly reserve: (request: {
    userId: string; asset: "studio_credit"; amount: number; featureKey: CreditFeatureKey;
    idempotencyKey: string; dailyLimit: number; cooldownSeconds: number; metadata: Record<string, unknown>; maxCredits?: number;
  }) => Promise<T>;
}): Promise<T> {
  assertStudioCreditReservationLimit(0, input.maxCredits);
  const { dailyLimit, cooldownSeconds } = await dependencies.prepare();
  const units = input.units ?? 1;
  const estimate = await dependencies.estimate(input.feature, units);
  // 마켓의 units는 작업량이 아니라 서버가 정한 구매 가격이다.
  // 관리 정책이 가격과 불일치하면 승인 가격을 바꾸거나 차감하지 않는다.
  if (input.feature === "market.purchase" && estimate.credits !== units) {
    throw new ConflictException({
      code: "marketplace_credit_price_mismatch",
      message: "상품 가격과 크레딧 정책이 일치하지 않아 예약하지 않았어요.",
      priceCredits: units,
      estimatedCredits: estimate.credits,
    });
  }
  assertStudioCreditReservationLimit(estimate.credits, input.maxCredits);
  return dependencies.reserve({ userId: input.userId, asset: "studio_credit", amount: estimate.credits,
    featureKey: input.feature, idempotencyKey: input.idempotencyKey, dailyLimit, cooldownSeconds, metadata: input.metadata ?? {},
    ...(input.maxCredits === undefined ? {} : { maxCredits: input.maxCredits }),
  });
}
