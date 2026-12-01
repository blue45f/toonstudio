/**
 * corporate-quotation.policy.ts — 법인 견적서 정책 순수 모듈.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 모듈은 견적서
 * 장부만 정의한다: 초안→발행→수락(또는 취소) 흐름, 품목 금액 계산,
 * 부가세 포함 총액 분리, 유효기간(만료) 판정, 전환 대상 연결.
 *
 * 금액 규칙: 견적서 총액은 품목 합계(수량 × 단가)이며, 세금계산서
 * 장부와 같은 방식으로 나눈다. 공급가액 = 내림(총액 × 10 / 11),
 * 부가세 = 총액 − 공급가액으로 공급가액 + 부가세 = 총액이 정확히
 * 맞는다.
 *
 * 만료 규칙: 만료는 저장 상태가 아니라 파생 상태다. 발행됨 상태인데
 * 유효기간이 지난 견적서는 조회할 때 만료로 본다 (별도 스윕 작업이
 * 없다). 만료된 견적서는 수락할 수 없고, 다시 진행하려면 취소하고
 * 새로 만든다.
 *
 * 사업자등록번호 규칙: 세금계산서 장부와 같은 체크섬(국세청 표준
 * 가중치)으로 검증하고 응답에서는 마스킹한다. 법인 결제 장부는
 * main에 아직 없어(0145 브랜치) 이 모듈은 그쪽을 import하지 않고
 * 같은 규칙을 독립적으로 둔다.
 */
import type {
  CorporateQuotationConversionTargetType,
  CorporateQuotationEffectiveStatus,
  CorporateQuotationItemKind,
  CorporateQuotationStatus,
} from "../../platform/database/schema/corporate-quotation.schema";

export type {
  CorporateQuotationConversionTargetType,
  CorporateQuotationEffectiveStatus,
  CorporateQuotationItemKind,
  CorporateQuotationStatus,
};

/** 견적서 통화. 원화만 다룬다. */
export const CORPORATE_QUOTATION_CURRENCY = "KRW" as const;

/** 견적서 문서번호 접두사. `TS-QUO-202612-xxxxxxxx` 형태다. */
export const CORPORATE_QUOTATION_DOCUMENT_PREFIX = "TS-QUO" as const;

/** 견적서 총액 상한 (원). 법인 결제 장부와 같은 10억 원이다. */
export const CORPORATE_QUOTATION_MAX_TOTAL_KRW = 1_000_000_000;

/** 품목 수량 상한. */
export const CORPORATE_QUOTATION_MAX_QUANTITY = 10_000;

/** 품목 단가 상한 (원). */
export const CORPORATE_QUOTATION_MAX_UNIT_PRICE_KRW = 1_000_000_000;

/** 견적서 품목 개수 상한. */
export const CORPORATE_QUOTATION_MAX_ITEMS = 50;

/** 유효기간 상한: 발행일 기준 365일. */
export const CORPORATE_QUOTATION_MAX_VALID_DAYS = 365;

export const CORPORATE_QUOTATION_STATUSES = [
  "draft",
  "issued",
  "accepted",
  "cancelled",
] as const satisfies readonly CorporateQuotationStatus[];

export function isCorporateQuotationStatus(
  value: unknown,
): value is CorporateQuotationStatus {
  return typeof value === "string"
    && (CORPORATE_QUOTATION_STATUSES as readonly string[]).includes(value);
}

/** 조회용 상태. 만료는 발행됨의 파생 상태라 목록 필터에만 쓴다. */
export const CORPORATE_QUOTATION_EFFECTIVE_STATUSES = [
  "draft",
  "issued",
  "accepted",
  "cancelled",
  "expired",
] as const satisfies readonly CorporateQuotationEffectiveStatus[];

export function isCorporateQuotationEffectiveStatus(
  value: unknown,
): value is CorporateQuotationEffectiveStatus {
  return typeof value === "string"
    && (CORPORATE_QUOTATION_EFFECTIVE_STATUSES as readonly string[]).includes(value);
}

export const CORPORATE_QUOTATION_STATUS_LABELS: Record<
  CorporateQuotationEffectiveStatus,
  string
> = {
  draft: "초안",
  issued: "발행됨",
  accepted: "수락됨",
  cancelled: "취소됨",
  expired: "만료됨",
};

/** 허용된 견적서 상태 전이. 키가 현재 상태, 값이 다음 상태 목록이다. */
export const CORPORATE_QUOTATION_TRANSITIONS: Record<
  CorporateQuotationStatus,
  readonly CorporateQuotationStatus[]
> = {
  draft: ["issued", "cancelled"],
  issued: ["accepted", "cancelled"],
  accepted: [],
  cancelled: [],
};

export function canTransitionQuotationStatus(
  from: CorporateQuotationStatus,
  to: CorporateQuotationStatus,
): boolean {
  return (CORPORATE_QUOTATION_TRANSITIONS[from] as readonly string[])
    .includes(to);
}

/**
 * 저장 상태와 유효기간에서 조회용 유효 상태를 구한다.
 * 발행됨인데 유효기간이 지났으면 만료로 본다.
 */
export function quotationEffectiveStatus(
  status: CorporateQuotationStatus,
  validUntil: Date,
  now: Date = new Date(),
): CorporateQuotationEffectiveStatus {
  if (status === "issued" && validUntil.getTime() <= now.getTime()) {
    return "expired";
  }
  return status;
}

/** 견적서가 만료됐는지 확인한다 (발행됨 + 유효기간 지남). */
export function isQuotationExpired(
  status: CorporateQuotationStatus,
  validUntil: Date,
  now: Date = new Date(),
): boolean {
  return quotationEffectiveStatus(status, validUntil, now) === "expired";
}

export const CORPORATE_QUOTATION_ITEM_KINDS = [
  "team_subscription",
  "studio_service",
  "institution_license",
  "other",
] as const satisfies readonly CorporateQuotationItemKind[];

export function isCorporateQuotationItemKind(
  value: unknown,
): value is CorporateQuotationItemKind {
  return typeof value === "string"
    && (CORPORATE_QUOTATION_ITEM_KINDS as readonly string[]).includes(value);
}

export const CORPORATE_QUOTATION_ITEM_KIND_LABELS: Record<
  CorporateQuotationItemKind,
  string
> = {
  team_subscription: "팀 요금제",
  studio_service: "스튜디오 서비스",
  institution_license: "일괄 이용권",
  other: "기타",
};

export const CORPORATE_QUOTATION_CONVERSION_TARGET_TYPES = [
  "team_subscription_charge",
  "corporate_payment",
] as const satisfies readonly CorporateQuotationConversionTargetType[];

export function isCorporateQuotationConversionTargetType(
  value: unknown,
): value is CorporateQuotationConversionTargetType {
  return typeof value === "string"
    && (CORPORATE_QUOTATION_CONVERSION_TARGET_TYPES as readonly string[]).includes(value);
}

export const CORPORATE_QUOTATION_CONVERSION_TARGET_TYPE_LABELS: Record<
  CorporateQuotationConversionTargetType,
  string
> = {
  team_subscription_charge: "팀 요금제 청구",
  corporate_payment: "법인 결제",
};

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

export interface CorporateQuotationItemInput {
  readonly kind: CorporateQuotationItemKind;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
}

export interface CorporateQuotationItemAmount {
  readonly kind: CorporateQuotationItemKind;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
  /** 품목 금액 (원). 수량 × 단가다. */
  readonly amountKrw: number;
}

/**
 * 품목 1건의 금액을 계산한다. 수량 × 단가이며, 범위를 벗어나면
 * 0으로 둔다 (서비스에서 입력 오류로 거른다).
 */
export function computeQuotationItemAmount(
  item: CorporateQuotationItemInput,
): CorporateQuotationItemAmount {
  const quantity = Number.isSafeInteger(item.quantity)
    && item.quantity >= 1
    && item.quantity <= CORPORATE_QUOTATION_MAX_QUANTITY
    ? item.quantity
    : 0;
  const unitPrice = Number.isSafeInteger(item.unitPriceKrw)
    && item.unitPriceKrw > 0
    && item.unitPriceKrw <= CORPORATE_QUOTATION_MAX_UNIT_PRICE_KRW
    ? item.unitPriceKrw
    : 0;
  return {
    kind: item.kind,
    description: item.description,
    quantity,
    unitPriceKrw: unitPrice,
    amountKrw: quantity * unitPrice,
  };
}

/** 품목 목록의 합계(부가세 포함 총액)를 구한다. */
export function sumQuotationItems(
  items: readonly CorporateQuotationItemInput[],
): number {
  return items.reduce(
    (sum, item) => sum + computeQuotationItemAmount(item).amountKrw,
    0,
  );
}

export interface CorporateQuotationSplit {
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
export function splitQuotationAmount(
  totalAmountKrw: number,
): CorporateQuotationSplit {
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
 * 유효기간이 유효한지 확인한다. 지금보다 뒤이고 발행일 기준
 * 365일 이내여야 한다.
 */
export function isValidQuotationValidUntil(
  validUntil: Date,
  now: Date = new Date(),
): boolean {
  if (Number.isNaN(validUntil.getTime())) return false;
  if (validUntil.getTime() <= now.getTime()) return false;
  const max = now.getTime() + CORPORATE_QUOTATION_MAX_VALID_DAYS * 24 * 60 * 60 * 1_000;
  return validUntil.getTime() <= max;
}
