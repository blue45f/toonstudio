import { describe, expect, it } from "vitest";

import {
  MARKETPLACE_SETTLEMENT_STATUS_LABELS,
  canTransitionSettlementStatus,
  currentSettlementPeriod,
  isSettlementInProgress,
  isSettlementPeriodClosed,
  settlementPeriodFor,
  settlementPeriodRange,
  splitMarketplaceSettlementAmount,
  sumMarketplaceSettlementSplit,
} from "./marketplace-settlement.policy";

describe("마켓 판매자 정산 정책", () => {
  it("판매액 4,900원의 수수료는 980원, 판매자 몫은 3,920원이다", () => {
    const split = splitMarketplaceSettlementAmount(4_900);
    expect(split).toEqual({
      grossAmountKrw: 4_900,
      platformFeeKrw: 980,
      netAmountKrw: 3_920,
    });
  });

  it("수수료는 내림으로 계산해 수수료 + 판매자 몫이 판매액과 정확히 일치한다", () => {
    const split = splitMarketplaceSettlementAmount(4_999);
    expect(split.platformFeeKrw).toBe(999);
    expect(split.netAmountKrw).toBe(4_000);
    expect(split.platformFeeKrw + split.netAmountKrw).toBe(4_999);
  });

  it("0원 이하는 0원으로 나눈다", () => {
    expect(splitMarketplaceSettlementAmount(0)).toEqual({
      grossAmountKrw: 0,
      platformFeeKrw: 0,
      netAmountKrw: 0,
    });
    expect(splitMarketplaceSettlementAmount(-100)).toEqual({
      grossAmountKrw: 0,
      platformFeeKrw: 0,
      netAmountKrw: 0,
    });
  });

  it("여러 판매액의 수수료는 건별로 내림해 합산한다", () => {
    const split = sumMarketplaceSettlementSplit([4_900, 10_000]);
    expect(split).toEqual({
      grossAmountKrw: 14_900,
      platformFeeKrw: 2_980,
      netAmountKrw: 11_920,
    });
  });

  it("정산 기간은 한국 시간 기준 월이다", () => {
    // 2026-11-30 15:00 UTC = 2026-12-01 00:00 KST
    expect(settlementPeriodFor(new Date("2026-11-30T15:00:00Z"))).toBe("2026-12");
    expect(settlementPeriodFor(new Date("2026-11-30T14:59:59Z"))).toBe("2026-11");
    expect(settlementPeriodFor(new Date("2026-12-01T00:00:00+09:00"))).toBe("2026-12");
  });

  it("정산 기간 범위는 한국 시간 1일 00:00부터 다음 달 1일 00:00까지다", () => {
    const { from, to } = settlementPeriodRange("2026-11");
    expect(from.toISOString()).toBe("2026-10-31T15:00:00.000Z");
    expect(to.toISOString()).toBe("2026-11-30T15:00:00.000Z");
  });

  it("잘못된 정산 기간은 범위를 구할 수 없다", () => {
    expect(() => settlementPeriodRange("2026-13")).toThrow();
    expect(() => settlementPeriodRange("2026-1")).toThrow();
    expect(() => settlementPeriodRange("2026/11")).toThrow();
  });

  it("지난 달은 정산 가능하고 이번 달은 정산할 수 없다", () => {
    const now = new Date("2026-12-01T12:00:00+09:00");
    expect(isSettlementPeriodClosed("2026-11", now)).toBe(true);
    expect(isSettlementPeriodClosed("2026-12", now)).toBe(false);
    expect(isSettlementPeriodClosed("2027-01", now)).toBe(false);
    expect(isSettlementPeriodClosed("2026-13", now)).toBe(false);
    expect(currentSettlementPeriod(now)).toBe("2026-12");
  });

  it("정산 상태 전이는 요청·승인·지급·보류 흐름만 허용한다", () => {
    expect(canTransitionSettlementStatus("pending", "requested")).toBe(true);
    expect(canTransitionSettlementStatus("pending", "approved")).toBe(false);
    expect(canTransitionSettlementStatus("pending", "paid")).toBe(false);
    expect(canTransitionSettlementStatus("requested", "approved")).toBe(true);
    expect(canTransitionSettlementStatus("requested", "pending")).toBe(true);
    expect(canTransitionSettlementStatus("approved", "paid")).toBe(true);
    expect(canTransitionSettlementStatus("approved", "requested")).toBe(false);
    expect(canTransitionSettlementStatus("approved", "pending")).toBe(true);
    expect(canTransitionSettlementStatus("paid", "pending")).toBe(false);
    expect(canTransitionSettlementStatus("paid", "on_hold")).toBe(false);
    expect(canTransitionSettlementStatus("pending", "on_hold")).toBe(true);
    expect(canTransitionSettlementStatus("requested", "on_hold")).toBe(true);
    // 보류 해제는 전이표가 아니라 관리자 해제 동작으로만 한다.
    expect(canTransitionSettlementStatus("on_hold", "pending")).toBe(false);
    expect(canTransitionSettlementStatus("on_hold", "requested")).toBe(false);
    expect(canTransitionSettlementStatus("on_hold", "approved")).toBe(false);
  });

  it("요청됨·승인됨이 진행 단계이고 나머지는 아니다", () => {
    expect(isSettlementInProgress("requested")).toBe(true);
    expect(isSettlementInProgress("approved")).toBe(true);
    expect(isSettlementInProgress("pending")).toBe(false);
    expect(isSettlementInProgress("paid")).toBe(false);
    expect(isSettlementInProgress("on_hold")).toBe(false);
  });

  it("상태 라벨은 대기·요청됨·승인됨·지급 완료·보류다", () => {
    expect(MARKETPLACE_SETTLEMENT_STATUS_LABELS).toEqual({
      pending: "대기",
      requested: "정산 요청됨",
      approved: "승인됨",
      paid: "지급 완료",
      on_hold: "보류",
    });
  });
});
