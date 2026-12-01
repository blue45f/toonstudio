/**
 * marketplace-settlement.policy.ts — 마켓 판매자 정산 정책 순수 모듈.
 *
 * 사업자 등록 전이라 실결제(현금 지급·PG 호출)는 없다. 이 모듈은
 * 장부 정산만 정의한다: 판매액 집계, 수수료 차감, 월별 정산 주기,
 * 정산 상태 전이. 실제 지급은 관리자가 장부에 지급 참조를 남기는
 * 것으로만 기록한다.
 *
 * 수수료율: 마켓 크레딧 결제의 수수료 정책과 같은 20%를 쓴다.
 * 원천은 `membership-wallet/credit-pricing`의 단일 상수이며, 이 파일은
 * 숫자를 복사하지 않고 재노출한다. 수수료는 내림(floor)으로 계산하고
 * 판매자 몫은 나머지로 정해 합이 판매액과 정확히 일치한다
 * (수수료 + 판매자 몫 = 판매액).
 */
import {
  MARKETPLACE_FEE_RATE_DENOMINATOR,
  MARKETPLACE_FEE_RATE_NUMERATOR,
} from "../membership-wallet/credit-pricing";
import type { MarketplaceSettlementStatus } from "../../platform/database/schema/marketplace-settlement.schema";

export type { MarketplaceSettlementStatus };
export {
  MARKETPLACE_FEE_RATE_DENOMINATOR,
  MARKETPLACE_FEE_RATE_NUMERATOR,
};

/** 정산 통화. 원화만 다룬다. */
export const MARKETPLACE_SETTLEMENT_CURRENCY = "KRW" as const;

/** 정산 기간 형식: `YYYY-MM` (한국 시간 기준 월). */
export const SETTLEMENT_PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/u;

export const MARKETPLACE_SETTLEMENT_STATUSES = [
  "pending",
  "requested",
  "approved",
  "paid",
  "on_hold",
] as const satisfies readonly MarketplaceSettlementStatus[];

export function isMarketplaceSettlementStatus(
  value: unknown,
): value is MarketplaceSettlementStatus {
  return typeof value === "string"
    && (MARKETPLACE_SETTLEMENT_STATUSES as readonly string[]).includes(value);
}

export const MARKETPLACE_SETTLEMENT_STATUS_LABELS: Record<
  MarketplaceSettlementStatus,
  string
> = {
  pending: "대기",
  requested: "정산 요청됨",
  approved: "승인됨",
  paid: "지급 완료",
  on_hold: "보류",
};

/**
 * 진행(진행 중) 단계: 판매자가 요청했거나 관리자가 승인한 상태.
 * 대기·진행·완료·보류 네 단계로 볼 때 requested와 approved가 진행이다.
 */
export const MARKETPLACE_SETTLEMENT_IN_PROGRESS_STATUSES: readonly MarketplaceSettlementStatus[] = [
  "requested",
  "approved",
];

export function isSettlementInProgress(
  status: MarketplaceSettlementStatus,
): boolean {
  return (MARKETPLACE_SETTLEMENT_IN_PROGRESS_STATUSES as readonly string[])
    .includes(status);
}

/** 허용된 정산 상태 전이. 키가 현재 상태, 값이 다음 상태 목록이다.
 * 보류 해제는 전이표가 아니라 관리자의 해제 동작으로만 한다
 * (보류 전 상태로 복원). */
export const MARKETPLACE_SETTLEMENT_TRANSITIONS: Record<
  MarketplaceSettlementStatus,
  readonly MarketplaceSettlementStatus[]
> = {
  pending: ["requested", "on_hold"],
  requested: ["pending", "approved", "on_hold"],
  approved: ["pending", "paid", "on_hold"],
  paid: [],
  on_hold: [],
};

export function canTransitionSettlementStatus(
  from: MarketplaceSettlementStatus,
  to: MarketplaceSettlementStatus,
): boolean {
  return (MARKETPLACE_SETTLEMENT_TRANSITIONS[from] as readonly string[])
    .includes(to);
}

export interface MarketplaceSettlementSplit {
  /** 판매액 합계 (원). */
  grossAmountKrw: number;
  /** 플랫폼 수수료 (원). 내림으로 계산한다. */
  platformFeeKrw: number;
  /** 판매자 몫 (원). 판매액 − 수수료다. */
  netAmountKrw: number;
}

/**
 * 판매액 한 건을 수수료와 판매자 몫으로 나눈다.
 * 수수료 + 판매자 몫 = 판매액을 보장한다.
 */
export function splitMarketplaceSettlementAmount(
  grossAmountKrw: number,
): MarketplaceSettlementSplit {
  const gross = Number.isSafeInteger(grossAmountKrw) && grossAmountKrw > 0
    ? grossAmountKrw
    : 0;
  const fee = Math.floor(
    (gross * MARKETPLACE_FEE_RATE_NUMERATOR) / MARKETPLACE_FEE_RATE_DENOMINATOR,
  );
  return {
    grossAmountKrw: gross,
    platformFeeKrw: fee,
    netAmountKrw: gross - fee,
  };
}

/** 여러 판매액의 수수료 분할 합계. */
export function sumMarketplaceSettlementSplit(
  grossAmountsKrw: readonly number[],
): MarketplaceSettlementSplit {
  return grossAmountsKrw.reduce<MarketplaceSettlementSplit>(
    (acc, gross) => {
      const split = splitMarketplaceSettlementAmount(gross);
      return {
        grossAmountKrw: acc.grossAmountKrw + split.grossAmountKrw,
        platformFeeKrw: acc.platformFeeKrw + split.platformFeeKrw,
        netAmountKrw: acc.netAmountKrw + split.netAmountKrw,
      };
    },
    { grossAmountKrw: 0, platformFeeKrw: 0, netAmountKrw: 0 },
  );
}

const KOREA_UTC_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** 날짜가 속한 정산 기간(한국 시간 기준 `YYYY-MM`)을 구한다. */
export function settlementPeriodFor(date: Date): string {
  const korea = new Date(date.getTime() + KOREA_UTC_OFFSET_MS);
  const year = korea.getUTCFullYear();
  const month = String(korea.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * 정산 기간의 [시작, 끝) 범위를 UTC Date로 구한다.
 * 한국 시간 1일 00:00부터 다음 달 1일 00:00까지다.
 */
export function settlementPeriodRange(period: string): { from: Date; to: Date } {
  if (!SETTLEMENT_PERIOD_PATTERN.test(period)) {
    throw new Error("정산 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.");
  }
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  const from = new Date(Date.UTC(year, month - 1, 1) - KOREA_UTC_OFFSET_MS);
  const to = new Date(Date.UTC(year, month, 1) - KOREA_UTC_OFFSET_MS);
  return { from, to };
}

/** 정산 기간이 완전히 지난 달인지 확인한다 (현재 진행 중인 달은 정산 불가). */
export function isSettlementPeriodClosed(period: string, now: Date = new Date()): boolean {
  if (!SETTLEMENT_PERIOD_PATTERN.test(period)) return false;
  const { to } = settlementPeriodRange(period);
  return to.getTime() <= now.getTime();
}

/** 현재 진행 중인 정산 기간(한국 시간 기준 이번 달). */
export function currentSettlementPeriod(now: Date = new Date()): string {
  return settlementPeriodFor(now);
}
