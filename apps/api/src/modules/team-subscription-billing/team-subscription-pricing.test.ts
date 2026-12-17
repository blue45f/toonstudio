import { describe, expect, it } from "vitest";

import {
  getSubscriptionTier,
  isSubscriptionTierId,
  nextDunningRetryDate,
  nextMonthlyBillingDate,
  SUBSCRIPTION_TIERS,
  validateStudioSeatCount,
} from "./team-subscription-pricing";

describe("사업계획서 요금제(티어)", () => {
  it("개인 구독은 9,900원/월, 저장용량 20GB, 1석이다", () => {
    expect(SUBSCRIPTION_TIERS.personal).toMatchObject({
      id: "personal",
      monthlyPriceKrw: 9_900,
      storageGb: 20,
      seatCap: 1,
    });
  });

  it("팀 5석은 29,000원/월, 저장용량 80GB, 좌석 5개다", () => {
    expect(SUBSCRIPTION_TIERS.team5).toMatchObject({
      id: "team5",
      monthlyPriceKrw: 29_000,
      storageGb: 80,
      seatCap: 5,
    });
  });

  it("팀 15석은 79,000원/월, 저장용량 250GB, 좌석 15개다", () => {
    expect(SUBSCRIPTION_TIERS.team15).toMatchObject({
      id: "team15",
      monthlyPriceKrw: 79_000,
      storageGb: 250,
      seatCap: 15,
    });
  });

  it("제작사는 990,000원/월이며 고정 저장용량·좌석 수는 별도 협의(null)다", () => {
    expect(SUBSCRIPTION_TIERS.studio).toMatchObject({
      id: "studio",
      monthlyPriceKrw: 990_000,
      storageGb: null,
      seatCap: null,
    });
  });

  it("사업계획서에는 좌석 추가 단가가 없다. 티어는 고정이다", () => {
    expect(getSubscriptionTier("team5")?.monthlyPriceKrw).toBe(29_000);
    expect(getSubscriptionTier("team15")?.monthlyPriceKrw).toBe(79_000);
  });

  it("유효하지 않은 티어 ID는 null을 반환한다", () => {
    expect(getSubscriptionTier("team100")).toBeNull();
    expect(getSubscriptionTier("")).toBeNull();
    expect(getSubscriptionTier(undefined)).toBeNull();
    expect(isSubscriptionTierId("team5")).toBe(true);
    expect(isSubscriptionTierId("studio")).toBe(true);
    expect(isSubscriptionTierId("enterprise")).toBe(false);
  });

  it("제작사 좌석 수는 1~100 사이의 정수만 유효하다", () => {
    expect(validateStudioSeatCount(1)).toBe(1);
    expect(validateStudioSeatCount(100)).toBe(100);
    expect(validateStudioSeatCount(0)).toBeNull();
    expect(validateStudioSeatCount(101)).toBeNull();
    expect(validateStudioSeatCount(2.5)).toBeNull();
    expect(validateStudioSeatCount("10")).toBeNull();
  });
});

describe("다음 정기 정산일(월 단위)", () => {
  it("일반 날짜는 다음 달 같은 날짜로 넘어가고 시각을 유지한다", () => {
    expect(nextMonthlyBillingDate(new Date("2027-01-15T09:30:00.000Z")).toISOString()).toBe(
      "2027-02-15T09:30:00.000Z",
    );
  });

  it("말일은 다음 달 말일로 클램프되어 그다음 달로 넘치지 않는다", () => {
    expect(nextMonthlyBillingDate(new Date("2027-01-31T00:00:00.000Z")).toISOString()).toBe(
      "2027-02-28T00:00:00.000Z",
    );
    expect(nextMonthlyBillingDate(new Date("2027-03-31T00:00:00.000Z")).toISOString()).toBe(
      "2027-04-30T00:00:00.000Z",
    );
    expect(nextMonthlyBillingDate(new Date("2027-10-31T00:00:00.000Z")).toISOString()).toBe(
      "2027-11-30T00:00:00.000Z",
    );
  });

  it("윤년 1월 말일은 2월 29일로 클램프된다", () => {
    expect(nextMonthlyBillingDate(new Date("2028-01-31T00:00:00.000Z")).toISOString()).toBe(
      "2028-02-29T00:00:00.000Z",
    );
  });

  it("연말은 다음 해 1월 같은 날짜로 넘어간다", () => {
    expect(nextMonthlyBillingDate(new Date("2027-12-31T00:00:00.000Z")).toISOString()).toBe(
      "2028-01-31T00:00:00.000Z",
    );
  });
});

describe("정산 실패 재시도 일정(dunning)", () => {
  const from = new Date("2026-12-01T00:00:00.000Z");
  it("1차 실패는 1일, 2차는 3일, 3차는 7일 뒤에 재시도한다", () => {
    expect(nextDunningRetryDate(1, from)?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
    expect(nextDunningRetryDate(2, from)?.toISOString()).toBe("2026-12-04T00:00:00.000Z");
    expect(nextDunningRetryDate(3, from)?.toISOString()).toBe("2026-12-08T00:00:00.000Z");
  });

  it("상한(3회)을 넘으면 자동 재시도가 없다", () => {
    expect(nextDunningRetryDate(4, from)).toBeNull();
  });
});
