/**
 * team-subscription-pricing.ts — 팀 요금제 정기결제 금액 규칙(순수 함수).
 *
 * 가격 가정(사용자 결정 필요 — 최종 가격이 아님):
 * - 기본 요금 29,000원/월은 기존 SUBSCRIPTION_CREDIT_PLANS의 팀 등급
 *   월 가격(credit-billing-mode.service.ts)을 그대로 가져온 가정이다.
 * - 기본 요금은 좌석 5개까지 포함하고, 6번째 좌석부터 좌석당 5,000원/월을
 *   더한다. 포함 좌석 수와 추가 좌석 단가는 이 파일의 상수만으로 정해지며,
 *   최종 가격은 사용자가 따로 정해야 한다.
 * - 환율·부가세·할인은 이 규칙에 없다. 금액은 원화(KRW) 정수다.
 */

export const TEAM_SUBSCRIPTION_BASE_PRICE_KRW = 29_000;
/** 기본 요금에 포함되는 좌석 수(가정). */
export const TEAM_SUBSCRIPTION_INCLUDED_SEATS = 5;
/** 포함 좌석을 초과한 좌석 1개당 월 추가 요금(가정). */
export const TEAM_SUBSCRIPTION_EXTRA_SEAT_PRICE_KRW = 5_000;
export const TEAM_SUBSCRIPTION_MIN_SEATS = 1;
export const TEAM_SUBSCRIPTION_MAX_SEATS = 100;
/** 결제 실패 후 자동 재시도 횟수 상한. 상한에 도달하면 구독은 중단(suspended) 상태가 된다. */
export const TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS = 3;
/** 실패 횟수별 다음 재시도까지의 대기 일수. 1차 실패 1일, 2차 3일, 3차 7일 뒤 재시도한다. */
export const TEAM_SUBSCRIPTION_DUNNING_BACKOFF_DAYS: readonly number[] = Object.freeze([1, 3, 7]);

export interface TeamSubscriptionAmount {
  readonly seatCount: number;
  readonly includedSeats: number;
  readonly extraSeats: number;
  readonly basePriceKrw: number;
  readonly extraAmountKrw: number;
  readonly monthlyAmountKrw: number;
}

export function validateSeatCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < TEAM_SUBSCRIPTION_MIN_SEATS || value > TEAM_SUBSCRIPTION_MAX_SEATS) return null;
  return value;
}

/** 좌석 수에 따른 월 요금을 계산한다. 유효하지 않은 좌석 수면 null을 반환한다. */
export function calculateTeamSubscriptionAmount(seatCountValue: unknown): TeamSubscriptionAmount | null {
  const seatCount = validateSeatCount(seatCountValue);
  if (seatCount === null) return null;
  const extraSeats = Math.max(0, seatCount - TEAM_SUBSCRIPTION_INCLUDED_SEATS);
  const extraAmountKrw = extraSeats * TEAM_SUBSCRIPTION_EXTRA_SEAT_PRICE_KRW;
  return {
    seatCount,
    includedSeats: TEAM_SUBSCRIPTION_INCLUDED_SEATS,
    extraSeats,
    basePriceKrw: TEAM_SUBSCRIPTION_BASE_PRICE_KRW,
    extraAmountKrw,
    monthlyAmountKrw: TEAM_SUBSCRIPTION_BASE_PRICE_KRW + extraAmountKrw,
  };
}

/** 다음 정기결제일(월 단위). 실패 재시도와 달리 정상 과금 주기는 달력 기준 1개월이다. */
export function nextMonthlyBillingDate(from: Date): Date {
  const next = new Date(from);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

/** 결제 실패 횟수에 따른 다음 재시도 시각. 상한을 넘으면 null(자동 재시도 없음)이다. */
export function nextDunningRetryDate(failedAttempts: number, from: Date): Date | null {
  const backoffDays = TEAM_SUBSCRIPTION_DUNNING_BACKOFF_DAYS[failedAttempts - 1];
  if (backoffDays === undefined) return null;
  return new Date(from.getTime() + backoffDays * 86_400_000);
}
