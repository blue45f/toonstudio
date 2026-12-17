/**
 * team-subscription-pricing.ts — 구독 요금제(티어) 정의와 장부 정산 규칙(순수 함수).
 *
 * 요금제는 2026-12-01 제출된 사업계획서(멘토 최종 검토본)의 가격표에서 가져왔다.
 * 부가세 별도, 과금은 2027년 6월부터 시작(앞 6개월은 검증 기간이라 무료)한다.
 * 사업계획서에는 좌석 추가 단가가 없다. 요금제는 고정 티어(개인·팀 5석·팀 15석·
 * 제작사)이며, 좌석을 더 사서 붙이는 방식이 아니다.
 * - 개인 구독: 9,900원/월, 저장용량 20GB, 1인 창작자·프리랜서.
 * - 팀 5석: 29,000원/월, 저장용량 80GB, 좌석 5개.
 * - 팀 15석: 79,000원/월, 저장용량 250GB, 좌석 15개.
 * - 제작사: 990,000원/월, 회사 단위 세계관·소재 공유와 작품별 권한.
 *   사업계획서에 제작사의 고정 저장용량·좌석 수가 없어 이 파일에서는
 *   별도 협의(null)로 둔다. 임의 숫자를 넣지 않는다.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 유료 모드에서는 이 티어의
 * 한도(저장용량·좌석)만 적용하고 월 이용료는 장부(ledger) 기록으로 남긴다.
 * 환율·할인은 이 규칙에 없다. 금액은 원화(KRW) 정수다.
 */

export type SubscriptionTierId = "personal" | "team5" | "team15" | "studio";

export interface SubscriptionTier {
  readonly id: SubscriptionTierId;
  readonly name: string;
  readonly monthlyPriceKrw: number;
  /** 저장용량 한도(GB). null이면 사업계획서에 고정 값이 없어 별도 협의다. */
  readonly storageGb: number | null;
  /** 좌석 수 상한. null이면 사업계획서에 고정 값이 없어 별도 협의다. */
  readonly seatCap: number | null;
}

export const SUBSCRIPTION_TIERS: Record<SubscriptionTierId, SubscriptionTier> = {
  personal: {
    id: "personal",
    name: "개인 구독",
    monthlyPriceKrw: 9_900,
    storageGb: 20,
    seatCap: 1,
  },
  team5: {
    id: "team5",
    name: "팀 5석",
    monthlyPriceKrw: 29_000,
    storageGb: 80,
    seatCap: 5,
  },
  team15: {
    id: "team15",
    name: "팀 15석",
    monthlyPriceKrw: 79_000,
    storageGb: 250,
    seatCap: 15,
  },
  studio: {
    id: "studio",
    name: "제작사",
    monthlyPriceKrw: 990_000,
    storageGb: null,
    seatCap: null,
  },
};

export const SUBSCRIPTION_TIER_IDS: readonly SubscriptionTierId[] = Object.freeze([
  "personal",
  "team5",
  "team15",
  "studio",
]);

/** 티어 ID가 유효한지 확인한다. */
export function isSubscriptionTierId(value: unknown): value is SubscriptionTierId {
  return (
    typeof value === "string" &&
    (value === "personal" || value === "team5" || value === "team15" || value === "studio")
  );
}

/** 티어 ID로 티어 정의를 찾는다. 유효하지 않으면 null을 반환한다. */
export function getSubscriptionTier(tierId: unknown): SubscriptionTier | null {
  if (!isSubscriptionTierId(tierId)) return null;
  return SUBSCRIPTION_TIERS[tierId];
}

/** 제작사 티어처럼 고정 좌석 수가 없는 티어에 적용할 좌석 수를 검증한다(1~100). */
export function validateStudioSeatCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > 100) return null;
  return value;
}

/** 정산 실패 후 자동 재시도 횟수 상한. 상한에 도달하면 구독은 중단(suspended) 상태가 된다. */
export const TEAM_SUBSCRIPTION_MAX_DUNNING_ATTEMPTS = 3;
/** 실패 횟수별 다음 재시도까지의 대기 일수. 1차 실패 1일, 2차 3일, 3차 7일 뒤 재시도한다. */
export const TEAM_SUBSCRIPTION_DUNNING_BACKOFF_DAYS: readonly number[] = Object.freeze([1, 3, 7]);

/** 다음 정기 정산일(월 단위). 실패 재시도와 달리 정상 정산 주기는 달력 기준 1개월이다. */
export function nextMonthlyBillingDate(from: Date): Date {
  const next = new Date(from);
  const day = next.getUTCDate();
  // 말일(예: 1월 31일)에서 다음 달로 넘치지 않도록 1일로 옮긴 뒤 월을 올리고,
  // 원래 일자를 다음 달 말일 이내로 클램프한다(1월 31일 → 2월 28/29일).
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDayOfNextMonth = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate();
  next.setUTCDate(Math.min(day, lastDayOfNextMonth));
  return next;
}

/** 정산 실패 횟수에 따른 다음 재시도 시각. 상한을 넘으면 null(자동 재시도 없음)이다. */
export function nextDunningRetryDate(failedAttempts: number, from: Date): Date | null {
  const backoffDays = TEAM_SUBSCRIPTION_DUNNING_BACKOFF_DAYS[failedAttempts - 1];
  if (backoffDays === undefined) return null;
  return new Date(from.getTime() + backoffDays * 86_400_000);
}
