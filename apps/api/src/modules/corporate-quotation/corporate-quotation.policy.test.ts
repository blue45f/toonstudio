import { describe, expect, it } from "vitest";

import {
  canTransitionQuotationStatus,
  computeQuotationItemAmount,
  isCorporateQuotationEffectiveStatus,
  isCorporateQuotationItemKind,
  isQuotationExpired,
  isValidBusinessNumber,
  isValidQuotationValidUntil,
  maskBusinessNumber,
  quotationEffectiveStatus,
  splitQuotationAmount,
  sumQuotationItems,
} from "./corporate-quotation.policy";

const DAY_MS = 24 * 60 * 60 * 1_000;

describe("견적서 상태 전이", () => {
  it("초안은 발행·취소만 할 수 있다", () => {
    expect(canTransitionQuotationStatus("draft", "issued")).toBe(true);
    expect(canTransitionQuotationStatus("draft", "cancelled")).toBe(true);
    expect(canTransitionQuotationStatus("draft", "accepted")).toBe(false);
  });

  it("발행됨은 수락·취소만 할 수 있다", () => {
    expect(canTransitionQuotationStatus("issued", "accepted")).toBe(true);
    expect(canTransitionQuotationStatus("issued", "cancelled")).toBe(true);
    expect(canTransitionQuotationStatus("issued", "draft")).toBe(false);
  });

  it("수락됨·취소됨은 더 바꿀 수 없다", () => {
    expect(canTransitionQuotationStatus("accepted", "cancelled")).toBe(false);
    expect(canTransitionQuotationStatus("cancelled", "draft")).toBe(false);
  });
});

describe("견적서 만료 판정", () => {
  it("발행됨인데 유효기간이 지나면 만료로 본다", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    const past = new Date("2026-12-01T00:00:00Z");
    expect(quotationEffectiveStatus("issued", past, now)).toBe("expired");
    expect(isQuotationExpired("issued", past, now)).toBe(true);
  });

  it("발행됨인데 유효기간이 남았으면 발행됨이다", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    const future = new Date("2026-12-31T00:00:00Z");
    expect(quotationEffectiveStatus("issued", future, now)).toBe("issued");
    expect(isQuotationExpired("issued", future, now)).toBe(false);
  });

  it("초안·수락됨·취소됨은 유효기간과 무관하게 그대로 본다", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    const past = new Date("2026-12-01T00:00:00Z");
    expect(quotationEffectiveStatus("draft", past, now)).toBe("draft");
    expect(quotationEffectiveStatus("accepted", past, now)).toBe("accepted");
    expect(quotationEffectiveStatus("cancelled", past, now)).toBe("cancelled");
  });

  it("만료는 조회용 상태로만 인정한다", () => {
    expect(isCorporateQuotationEffectiveStatus("expired")).toBe(true);
    expect(isCorporateQuotationEffectiveStatus("issued")).toBe(true);
    expect(isCorporateQuotationEffectiveStatus("unknown")).toBe(false);
  });
});

describe("견적서 품목 금액", () => {
  it("품목 금액은 수량 × 단가다", () => {
    expect(computeQuotationItemAmount({
      kind: "team_subscription",
      description: "팀 5석 12개월",
      quantity: 12,
      unitPriceKrw: 29_000,
    })).toEqual({
      kind: "team_subscription",
      description: "팀 5석 12개월",
      quantity: 12,
      unitPriceKrw: 29_000,
      amountKrw: 348_000,
    });
  });

  it("범위를 벗어난 수량·단가는 0으로 둔다", () => {
    expect(computeQuotationItemAmount({
      kind: "other",
      description: "기타",
      quantity: 0,
      unitPriceKrw: 1_000,
    }).amountKrw).toBe(0);
    expect(computeQuotationItemAmount({
      kind: "other",
      description: "기타",
      quantity: 1,
      unitPriceKrw: 0,
    }).amountKrw).toBe(0);
  });

  it("품목 합계는 각 품목 금액의 합이다", () => {
    expect(sumQuotationItems([
      { kind: "team_subscription", description: "팀 5석 12개월", quantity: 12, unitPriceKrw: 29_000 },
      { kind: "institution_license", description: "일괄 이용권 100석", quantity: 100, unitPriceKrw: 5_000 },
    ])).toBe(348_000 + 500_000);
  });

  it("품목 종류를 구분한다", () => {
    expect(isCorporateQuotationItemKind("team_subscription")).toBe(true);
    expect(isCorporateQuotationItemKind("institution_license")).toBe(true);
    expect(isCorporateQuotationItemKind("studio_service")).toBe(true);
    expect(isCorporateQuotationItemKind("other")).toBe(true);
    expect(isCorporateQuotationItemKind("unknown")).toBe(false);
  });
});

describe("견적서 부가세 분리", () => {
  it("공급가액 + 부가세 = 총액이 정확히 맞는다", () => {
    expect(splitQuotationAmount(1_100_000)).toEqual({
      supplyAmountKrw: 1_000_000,
      vatAmountKrw: 100_000,
      totalAmountKrw: 1_100_000,
    });
    // 11로 나누어떨어지지 않아도 합이 맞는다.
    const split = splitQuotationAmount(1_000_000);
    expect(split.supplyAmountKrw + split.vatAmountKrw).toBe(1_000_000);
    expect(split.supplyAmountKrw).toBe(Math.floor(1_000_000 * 10 / 11));
  });

  it("0 이하는 0으로 둔다", () => {
    expect(splitQuotationAmount(0)).toEqual({
      supplyAmountKrw: 0,
      vatAmountKrw: 0,
      totalAmountKrw: 0,
    });
  });
});

describe("사업자등록번호", () => {
  it("체크섬이 맞는 번호만 유효하다", () => {
    expect(isValidBusinessNumber("123-45-67891")).toBe(true);
    expect(isValidBusinessNumber("1234567891")).toBe(true);
    expect(isValidBusinessNumber("123-45-67890")).toBe(false);
    expect(isValidBusinessNumber("123-45-6789")).toBe(false);
    expect(isValidBusinessNumber("")).toBe(false);
  });

  it("마스킹은 앞 5자리만 보여준다", () => {
    expect(maskBusinessNumber("1234567891")).toBe("123-45-*****");
    expect(maskBusinessNumber("123-45-67891")).toBe("123-45-*****");
    expect(maskBusinessNumber("잘못된번호")).toBe("");
  });
});

describe("견적서 유효기간", () => {
  it("지금보다 뒤이고 365일 이내여야 한다", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    expect(isValidQuotationValidUntil(new Date(now.getTime() + 30 * DAY_MS), now)).toBe(true);
    expect(isValidQuotationValidUntil(new Date(now.getTime() - DAY_MS), now)).toBe(false);
    expect(isValidQuotationValidUntil(now, now)).toBe(false);
    expect(isValidQuotationValidUntil(new Date(now.getTime() + 366 * DAY_MS), now)).toBe(false);
    expect(isValidQuotationValidUntil(new Date(now.getTime() + 365 * DAY_MS), now)).toBe(true);
  });
});
