import { describe, expect, it } from "vitest";

import { addUtcMonths } from "./membership-wallet-service-helpers";

import {
  assertWalletReservationMatches,
  canonicalWalletMetadata,
  type ReservationRow,
} from "./membership-wallet-service-helpers";

describe("addUtcMonths", () => {
  it("목표 달에 없는 말일은 그 달의 마지막 날로 클램프한다", () => {
    expect(addUtcMonths(new Date("2026-01-31T12:34:56.789Z"), 1).toISOString())
      .toBe("2026-02-28T12:34:56.789Z");
    expect(addUtcMonths(new Date("2026-08-31T00:00:00.000Z"), 6).toISOString())
      .toBe("2027-02-28T00:00:00.000Z");
    expect(addUtcMonths(new Date("2026-03-31T00:00:00.000Z"), -1).toISOString())
      .toBe("2026-02-28T00:00:00.000Z");
  });

  it("윤년의 2월 말일을 보존한다", () => {
    expect(addUtcMonths(new Date("2024-01-31T00:00:00.000Z"), 1).toISOString())
      .toBe("2024-02-29T00:00:00.000Z");
  });

  it("존재하는 날짜는 그대로 옮기고 입력 날짜를 바꾸지 않는다", () => {
    const date = new Date("2026-12-15T01:02:03.004Z");

    expect(addUtcMonths(date, 2).toISOString()).toBe("2027-02-15T01:02:03.004Z");
    expect(date.toISOString()).toBe("2026-12-15T01:02:03.004Z");
  });
});

describe("지갑 예약 멱등키 결합", () => {
  const existing: ReservationRow = {
    id: "reservation-1",
    accountId: "account-1",
    userId: "user-1",
    featureKey: "market.purchase",
    requestedAmount: 100,
    capturedAmount: 0,
    idempotencyKey: "request-1",
    status: "reserved",
    expiresAt: new Date("2027-01-02T00:10:00.000Z"),
    metadata: { releaseId: "release-1", sellerId: "seller-1" },
  };
  const expected = {
    accountId: "account-1",
    featureKey: "market.purchase",
    amount: 100,
    metadata: { sellerId: "seller-1", releaseId: "release-1" },
  };

  it("같은 요청의 재시도는 metadata 키 순서와 무관하게 통과한다", () => {
    expect(() => assertWalletReservationMatches(existing, expected)).not.toThrow();
    expect(canonicalWalletMetadata({ b: 1, a: { d: 2, c: 3 } }))
      .toBe(canonicalWalletMetadata({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it("같은 키로 다른 금액·상품·기능을 예약하면 거부한다", () => {
    expect(() => assertWalletReservationMatches(existing, { ...expected, amount: 100_000 })).toThrow();
    expect(() => assertWalletReservationMatches(existing, {
      ...expected,
      metadata: { releaseId: "release-2", sellerId: "seller-1" },
    })).toThrow();
    expect(() => assertWalletReservationMatches(existing, { ...expected, featureKey: "ai.image.generate" })).toThrow();
    expect(() => assertWalletReservationMatches(existing, { ...expected, accountId: "account-2" })).toThrow();
  });
});
