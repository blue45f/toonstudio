import { describe, expect, it } from "vitest";

import {
  calculateTeamSubscriptionAmount,
  nextDunningRetryDate,
  TEAM_SUBSCRIPTION_BASE_PRICE_KRW,
  TEAM_SUBSCRIPTION_EXTRA_SEAT_PRICE_KRW,
  TEAM_SUBSCRIPTION_INCLUDED_SEATS,
} from "./team-subscription-pricing";

describe("팀 구독 요금 계산", () => {
  it("기본 요금은 포함 좌석(5개)까지 29,000원이다(가정)", () => {
    expect(TEAM_SUBSCRIPTION_BASE_PRICE_KRW).toBe(29_000);
    expect(TEAM_SUBSCRIPTION_INCLUDED_SEATS).toBe(5);
    expect(calculateTeamSubscriptionAmount(1)).toMatchObject({
      seatCount: 1,
      extraSeats: 0,
      monthlyAmountKrw: 29_000,
    });
    expect(calculateTeamSubscriptionAmount(5)).toMatchObject({
      seatCount: 5,
      extraSeats: 0,
      monthlyAmountKrw: 29_000,
    });
  });

  it("포함 좌석을 초과하면 좌석당 5,000원을 더한다(가정)", () => {
    expect(TEAM_SUBSCRIPTION_EXTRA_SEAT_PRICE_KRW).toBe(5_000);
    expect(calculateTeamSubscriptionAmount(6)).toMatchObject({
      seatCount: 6,
      extraSeats: 1,
      extraAmountKrw: 5_000,
      monthlyAmountKrw: 34_000,
    });
    expect(calculateTeamSubscriptionAmount(10)).toMatchObject({
      seatCount: 10,
      extraSeats: 5,
      extraAmountKrw: 25_000,
      monthlyAmountKrw: 54_000,
    });
  });

  it("유효하지 않은 좌석 수는 null을 반환한다", () => {
    expect(calculateTeamSubscriptionAmount(0)).toBeNull();
    expect(calculateTeamSubscriptionAmount(101)).toBeNull();
    expect(calculateTeamSubscriptionAmount(2.5)).toBeNull();
    expect(calculateTeamSubscriptionAmount("5")).toBeNull();
    expect(calculateTeamSubscriptionAmount(undefined)).toBeNull();
  });
});

describe("결제 실패 재시도 일정(dunning)", () => {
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
