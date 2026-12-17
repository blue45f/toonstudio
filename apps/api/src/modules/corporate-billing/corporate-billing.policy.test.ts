import { describe, expect, it } from "vitest";

import {
  canTransitionCorporatePaymentStatus,
  canTransitionTaxInvoiceStatus,
  corporateBillingPeriodFor,
  corporateBillingPeriodRange,
  currentCorporateBillingPeriod,
  isCorporateBillingPeriodClosed,
  isCorporatePaymentOverdue,
  isValidAccountLast4,
  isValidBusinessNumber,
  maskBusinessNumber,
  normalizeBusinessNumber,
  splitTaxInvoiceAmount,
  taxInvoiceFromSupplyAmount,
} from "./corporate-billing.policy";

describe("사업자등록번호 체크섬", () => {
  it("올바른 번호를 통과시킨다 (123-45-67891은 검사 숫자 1)", () => {
    // 1×1+2×3+3×7+4×1+5×3+6×7+7×1+8×3+9×5 = 165, 9×5의 십의 자리 4를 더하면 169,
    // 169 % 10 = 9, 검사 숫자 (10-9)%10 = 1
    expect(isValidBusinessNumber("123-45-67891")).toBe(true);
    expect(isValidBusinessNumber("1234567891")).toBe(true);
  });

  it("검사 숫자가 틀린 번호를 거부한다", () => {
    expect(isValidBusinessNumber("123-45-67892")).toBe(false);
    expect(isValidBusinessNumber("123-45-67890")).toBe(false);
  });

  it("10자리가 아니거나 숫자가 아닌 값을 거부한다", () => {
    expect(isValidBusinessNumber("123-45-6789")).toBe(false);
    expect(isValidBusinessNumber("123-45-678911")).toBe(false);
    expect(isValidBusinessNumber("123-45-6789a")).toBe(false);
    expect(isValidBusinessNumber("")).toBe(false);
    expect(isValidBusinessNumber(null)).toBe(false);
    expect(isValidBusinessNumber(1234567891)).toBe(false);
  });

  it("하이픈·공백을 빼고 정규화한다", () => {
    expect(normalizeBusinessNumber("123-45-67891")).toBe("1234567891");
    expect(normalizeBusinessNumber(" 123 45 67891 ")).toBe("1234567891");
    expect(normalizeBusinessNumber(123)).toBe("");
  });

  it("마스킹은 앞 3자리·가운데 2자리만 보여준다", () => {
    expect(maskBusinessNumber("1234567891")).toBe("123-45-*****");
    expect(maskBusinessNumber("123-45-67891")).toBe("123-45-*****");
    expect(maskBusinessNumber("12345")).toBe("");
  });
});

describe("계좌 뒤 4자리", () => {
  it("4자리 숫자만 통과시킨다", () => {
    expect(isValidAccountLast4("1234")).toBe(true);
    expect(isValidAccountLast4("123")).toBe(false);
    expect(isValidAccountLast4("12345")).toBe(false);
    expect(isValidAccountLast4("123a")).toBe(false);
    expect(isValidAccountLast4("")).toBe(false);
  });
});

describe("세금계산서 부가세 분할", () => {
  it("총액 11,000원은 공급가액 10,000원 + 부가세 1,000원이다", () => {
    expect(splitTaxInvoiceAmount(11_000)).toEqual({
      supplyAmountKrw: 10_000,
      vatAmountKrw: 1_000,
      totalAmountKrw: 11_000,
    });
  });

  it("나눠떨어지지 않는 총액도 합이 정확히 맞는다", () => {
    const split = splitTaxInvoiceAmount(100_000);
    expect(split.supplyAmountKrw + split.vatAmountKrw).toBe(100_000);
    expect(split.supplyAmountKrw).toBe(90_909);
    expect(split.vatAmountKrw).toBe(9_091);
  });

  it("부가세 별도 공급가액은 부가세를 더해 총액을 만든다", () => {
    expect(taxInvoiceFromSupplyAmount(29_000)).toEqual({
      supplyAmountKrw: 29_000,
      vatAmountKrw: 2_900,
      totalAmountKrw: 31_900,
    });
  });

  it("0원 이하는 0원으로 다룬다", () => {
    expect(splitTaxInvoiceAmount(0)).toEqual({
      supplyAmountKrw: 0,
      vatAmountKrw: 0,
      totalAmountKrw: 0,
    });
    expect(splitTaxInvoiceAmount(-5_000).totalAmountKrw).toBe(0);
  });
});

describe("세금계산서·법인 결제 상태 전이", () => {
  it("세금계산서는 발행됨에서 취소됨으로만 바뀐다", () => {
    expect(canTransitionTaxInvoiceStatus("issued", "cancelled")).toBe(true);
    expect(canTransitionTaxInvoiceStatus("cancelled", "issued")).toBe(false);
    expect(canTransitionTaxInvoiceStatus("issued", "issued")).toBe(false);
  });

  it("법인 결제는 확인 대기에서만 확인·실패·취소할 수 있다", () => {
    expect(canTransitionCorporatePaymentStatus("pending", "confirmed")).toBe(true);
    expect(canTransitionCorporatePaymentStatus("pending", "failed")).toBe(true);
    expect(canTransitionCorporatePaymentStatus("pending", "cancelled")).toBe(true);
    expect(canTransitionCorporatePaymentStatus("confirmed", "failed")).toBe(false);
    expect(canTransitionCorporatePaymentStatus("failed", "confirmed")).toBe(false);
    expect(canTransitionCorporatePaymentStatus("cancelled", "confirmed")).toBe(false);
  });
});

describe("보고 기간", () => {
  it("한국 시간 기준으로 기간을 구한다", () => {
    // 2026-12-01 00:30 KST = 2026-11-30 15:30 UTC
    expect(corporateBillingPeriodFor(new Date("2026-11-30T15:30:00.000Z"))).toBe("2026-12");
    expect(corporateBillingPeriodFor(new Date("2026-11-30T14:59:59.000Z"))).toBe("2026-11");
  });

  it("기간 범위는 한국 시간 1일 00:00부터 다음 달 1일 00:00까지다", () => {
    const { from, to } = corporateBillingPeriodRange("2026-11");
    expect(from.toISOString()).toBe("2026-10-31T15:00:00.000Z");
    expect(to.toISOString()).toBe("2026-11-30T15:00:00.000Z");
  });

  it("형식이 틀린 기간은 범위를 구할 때 오류를 낸다", () => {
    expect(() => corporateBillingPeriodRange("2026-13")).toThrow();
    expect(() => corporateBillingPeriodRange("2026/11")).toThrow();
  });

  it("지난 달은 마감, 이번 달은 미마감이다", () => {
    const now = new Date("2026-12-02T00:00:00.000Z");
    expect(isCorporateBillingPeriodClosed("2026-11", now)).toBe(true);
    expect(isCorporateBillingPeriodClosed("2026-12", now)).toBe(false);
    expect(isCorporateBillingPeriodClosed("2026-13", now)).toBe(false);
  });

  it("이번 달 기간을 구한다", () => {
    expect(currentCorporateBillingPeriod(new Date("2026-12-02T00:00:00.000Z"))).toBe("2026-12");
  });
});

describe("후불 연체 판정", () => {
  it("확인 대기 + 납부기한 지남이면 연체다", () => {
    const now = new Date("2026-12-02T00:00:00.000Z");
    expect(isCorporatePaymentOverdue(
      { method: "postpaid", status: "pending", dueAt: new Date("2026-12-01T00:00:00.000Z") },
      now,
    )).toBe(true);
    expect(isCorporatePaymentOverdue(
      { method: "postpaid", status: "pending", dueAt: new Date("2026-12-03T00:00:00.000Z") },
      now,
    )).toBe(false);
    expect(isCorporatePaymentOverdue(
      { method: "postpaid", status: "confirmed", dueAt: new Date("2026-12-01T00:00:00.000Z") },
      now,
    )).toBe(false);
    expect(isCorporatePaymentOverdue(
      { method: "bank_transfer", status: "pending", dueAt: new Date("2026-12-01T00:00:00.000Z") },
      now,
    )).toBe(false);
    expect(isCorporatePaymentOverdue(
      { method: "postpaid", status: "pending", dueAt: null },
      now,
    )).toBe(false);
  });
});
