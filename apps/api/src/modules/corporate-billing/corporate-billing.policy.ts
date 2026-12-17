/**
 * corporate-billing.policy.ts — 법인 결제·세금계산서 정책 순수 모듈.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 모듈은 장부만
 * 정의한다: 세금계산서 발급·취소, 법인 결제(법인카드·계좌이체·후불)
 * 기록, 월별 법인 정산 보고서. 실제 송금·카드 승인·국세청 전송은
 * 사업자 등록·PG 계약 뒤 후속 과제로 남긴다.
 *
 * 금액 규칙: 세금계산서는 부가세 포함 총액 기준으로 나눈다.
 * 공급가액 = 내림(총액 × 10 / 11), 부가세 = 총액 − 공급가액으로
 * 공급가액 + 부가세 = 총액이 정확히 맞는다(정산 분할과 같은 방식).
 *
 * 민감 정보 규칙: 사업자등록번호는 체크섬으로 검증하고 저장하되
 * 응답에는 마스킹해서 내보낸다. 계좌번호 전체는 저장하지 않는다
 * (은행명·예금주·뒤 4자리만 둔다). 카드번호는 저장하지 않고
 * 승인 참조(승인번호 등)만 둔다.
 */
import type {
  CorporatePaymentMethod,
  CorporatePaymentStatus,
  CorporateTaxInvoiceSourceType,
  CorporateTaxInvoiceStatus,
} from "../../platform/database/schema/corporate-billing.schema";

export type {
  CorporatePaymentMethod,
  CorporatePaymentStatus,
  CorporateTaxInvoiceSourceType,
  CorporateTaxInvoiceStatus,
};

/** 법인 결제 통화. 원화만 다룬다. */
export const CORPORATE_BILLING_CURRENCY = "KRW" as const;

/** 정산·보고 기간 형식: `YYYY-MM` (한국 시간 기준 월). */
export const CORPORATE_BILLING_PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/u;

/** 세금계산서 문서번호 접두사. `TS-TAX-202612-xxxxxxxx` 형태다. */
export const CORPORATE_TAX_INVOICE_DOCUMENT_PREFIX = "TS-TAX" as const;

export const CORPORATE_TAX_INVOICE_STATUSES = [
  "issued",
  "cancelled",
] as const satisfies readonly CorporateTaxInvoiceStatus[];

export function isCorporateTaxInvoiceStatus(
  value: unknown,
): value is CorporateTaxInvoiceStatus {
  return typeof value === "string"
    && (CORPORATE_TAX_INVOICE_STATUSES as readonly string[]).includes(value);
}

export const CORPORATE_TAX_INVOICE_STATUS_LABELS: Record<
  CorporateTaxInvoiceStatus,
  string
> = {
  issued: "발행됨",
  cancelled: "취소됨",
};

export const CORPORATE_TAX_INVOICE_SOURCE_TYPES = [
  "team_subscription_charge",
  "corporate_payment",
] as const satisfies readonly CorporateTaxInvoiceSourceType[];

export function isCorporateTaxInvoiceSourceType(
  value: unknown,
): value is CorporateTaxInvoiceSourceType {
  return typeof value === "string"
    && (CORPORATE_TAX_INVOICE_SOURCE_TYPES as readonly string[]).includes(value);
}

export const CORPORATE_TAX_INVOICE_SOURCE_TYPE_LABELS: Record<
  CorporateTaxInvoiceSourceType,
  string
> = {
  team_subscription_charge: "팀 요금제 청구",
  corporate_payment: "법인 결제",
};

/** 허용된 세금계산서 상태 전이. 발행됨 → 취소됨만 있다. */
export const CORPORATE_TAX_INVOICE_TRANSITIONS: Record<
  CorporateTaxInvoiceStatus,
  readonly CorporateTaxInvoiceStatus[]
> = {
  issued: ["cancelled"],
  cancelled: [],
};

export function canTransitionTaxInvoiceStatus(
  from: CorporateTaxInvoiceStatus,
  to: CorporateTaxInvoiceStatus,
): boolean {
  return (CORPORATE_TAX_INVOICE_TRANSITIONS[from] as readonly string[])
    .includes(to);
}

export const CORPORATE_PAYMENT_METHODS = [
  "card",
  "bank_transfer",
  "postpaid",
] as const satisfies readonly CorporatePaymentMethod[];

export function isCorporatePaymentMethod(
  value: unknown,
): value is CorporatePaymentMethod {
  return typeof value === "string"
    && (CORPORATE_PAYMENT_METHODS as readonly string[]).includes(value);
}

export const CORPORATE_PAYMENT_METHOD_LABELS: Record<
  CorporatePaymentMethod,
  string
> = {
  card: "법인카드",
  bank_transfer: "계좌이체",
  postpaid: "후불",
};

export const CORPORATE_PAYMENT_STATUSES = [
  "pending",
  "confirmed",
  "failed",
  "cancelled",
] as const satisfies readonly CorporatePaymentStatus[];

export function isCorporatePaymentStatus(
  value: unknown,
): value is CorporatePaymentStatus {
  return typeof value === "string"
    && (CORPORATE_PAYMENT_STATUSES as readonly string[]).includes(value);
}

export const CORPORATE_PAYMENT_STATUS_LABELS: Record<
  CorporatePaymentStatus,
  string
> = {
  pending: "확인 대기",
  confirmed: "확인됨",
  failed: "실패",
  cancelled: "취소됨",
};

/** 허용된 법인 결제 상태 전이. 확인 대기에서만 바꿀 수 있다. */
export const CORPORATE_PAYMENT_TRANSITIONS: Record<
  CorporatePaymentStatus,
  readonly CorporatePaymentStatus[]
> = {
  pending: ["confirmed", "failed", "cancelled"],
  confirmed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionCorporatePaymentStatus(
  from: CorporatePaymentStatus,
  to: CorporatePaymentStatus,
): boolean {
  return (CORPORATE_PAYMENT_TRANSITIONS[from] as readonly string[])
    .includes(to);
}

/**
 * 사업자등록번호 가중치 (국세청 표준 체크섬).
 * 앞 9자리에 1, 3, 7, 1, 3, 7, 1, 3, 5를 곱해 더하고,
 * 9번째 자리 × 5의 십의 자리(버림)를 추가로 더한 뒤
 * 10에서 나머지를 빼 검사 숫자를 구한다.
 */
const BUSINESS_NUMBER_WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5] as const;

/** 하이픈·공백을 뺀 사업자등록번호 10자리 숫자만 남긴다. */
export function normalizeBusinessNumber(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[-\s]/gu, "");
}

/**
 * 사업자등록번호 체크섬을 검증한다. 10자리 숫자이고 마지막 자리가
 * 앞 9자리 가중합에서 계산한 검사 숫자와 일치해야 한다.
 * (형식만 검증한다. 국세청 등록 여부는 확인하지 않는다.)
 */
export function isValidBusinessNumber(value: unknown): boolean {
  const digits = normalizeBusinessNumber(value);
  if (!/^\d{10}$/u.test(digits)) return false;
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    sum += Number(digits[index]) * BUSINESS_NUMBER_WEIGHTS[index];
  }
  // 9번째 자리 × 5의 십의 자리를 추가로 더한다 (예: 9×5=45 → 4).
  sum += Math.floor((Number(digits[8]) * 5) / 10);
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === Number(digits[9]);
}

/** 사업자등록번호를 `123-45-*****` 형태로 마스킹한다. */
export function maskBusinessNumber(value: string): string {
  const digits = normalizeBusinessNumber(value);
  if (!/^\d{10}$/u.test(digits)) return "";
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-*****`;
}

/** 계좌 뒤 4자리 형식을 검증한다. */
export function isValidAccountLast4(value: unknown): boolean {
  return typeof value === "string" && /^\d{4}$/u.test(value);
}

export interface CorporateTaxInvoiceSplit {
  /** 공급가액 (원). 내림으로 계산한다. */
  readonly supplyAmountKrw: number;
  /** 부가세 (원). 총액 − 공급가액이다. */
  readonly vatAmountKrw: number;
  /** 부가세 포함 총액 (원). */
  readonly totalAmountKrw: number;
}

/**
 * 부가세 포함 총액을 공급가액과 부가세로 나눈다.
 * 공급가액 + 부가세 = 총액을 보장한다.
 */
export function splitTaxInvoiceAmount(
  totalAmountKrw: number,
): CorporateTaxInvoiceSplit {
  const total = Number.isSafeInteger(totalAmountKrw) && totalAmountKrw > 0
    ? totalAmountKrw
    : 0;
  const supply = Math.floor((total * 10) / 11);
  return {
    supplyAmountKrw: supply,
    vatAmountKrw: total - supply,
    totalAmountKrw: total,
  };
}

/**
 * 부가세 별도 공급가액에서 세금계산서 금액을 만든다.
 * 팀 요금제 가격은 부가세 별도라 청구액이 곧 공급가액이다.
 */
export function taxInvoiceFromSupplyAmount(
  supplyAmountKrw: number,
): CorporateTaxInvoiceSplit {
  const supply = Number.isSafeInteger(supplyAmountKrw) && supplyAmountKrw > 0
    ? supplyAmountKrw
    : 0;
  const vat = Math.round(supply / 10);
  return {
    supplyAmountKrw: supply,
    vatAmountKrw: vat,
    totalAmountKrw: supply + vat,
  };
}

const KOREA_UTC_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** 날짜가 속한 보고 기간(한국 시간 기준 `YYYY-MM`)을 구한다. */
export function corporateBillingPeriodFor(date: Date): string {
  const korea = new Date(date.getTime() + KOREA_UTC_OFFSET_MS);
  const year = korea.getUTCFullYear();
  const month = String(korea.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * 보고 기간의 [시작, 끝) 범위를 UTC Date로 구한다.
 * 한국 시간 1일 00:00부터 다음 달 1일 00:00까지다.
 */
export function corporateBillingPeriodRange(period: string): {
  from: Date;
  to: Date;
} {
  if (!CORPORATE_BILLING_PERIOD_PATTERN.test(period)) {
    throw new Error("보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.");
  }
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  const from = new Date(Date.UTC(year, month - 1, 1) - KOREA_UTC_OFFSET_MS);
  const to = new Date(Date.UTC(year, month, 1) - KOREA_UTC_OFFSET_MS);
  return { from, to };
}

/** 보고 기간이 완전히 지난 달인지 확인한다 (현재 진행 중인 달은 제외). */
export function isCorporateBillingPeriodClosed(
  period: string,
  now: Date = new Date(),
): boolean {
  if (!CORPORATE_BILLING_PERIOD_PATTERN.test(period)) return false;
  const { to } = corporateBillingPeriodRange(period);
  return to.getTime() <= now.getTime();
}

/** 현재 진행 중인 보고 기간(한국 시간 기준 이번 달). */
export function currentCorporateBillingPeriod(now: Date = new Date()): string {
  return corporateBillingPeriodFor(now);
}

/** 후불 결제가 연체인지 확인한다 (확인 대기 + 납부기한 지남). */
export function isCorporatePaymentOverdue(
  payment: { readonly method: CorporatePaymentMethod; readonly status: CorporatePaymentStatus; readonly dueAt: Date | null },
  now: Date = new Date(),
): boolean {
  return payment.method === "postpaid"
    && payment.status === "pending"
    && payment.dueAt !== null
    && payment.dueAt.getTime() < now.getTime();
}
