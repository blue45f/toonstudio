/**
 * 에셋 포인트 스토어·트리거 테스트 — 적립/사용/환불의 상태 전이와
 * 트리거 중복 호출 안전성을 검증한다.
 */

// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import { computeBalance } from "./asset-points-ledger";
import { readAssetPointBalance, useAssetPointsStore } from "./asset-points-store";
import { useApp } from "@/shared/lib/store";
import {
  awardCutsClipPublished,
  awardDailyLoginBonus,
} from "./asset-points-triggers";

function day(year: number, month: number, date: number): Date {
  return new Date(year, month - 1, date, 12, 0, 0, 0);
}

beforeEach(() => {
  localStorage.clear();
  useAssetPointsStore.getState().resetForTests();
});

describe("earn", () => {
  it("알 수 없는 규칙은 적립하지 않는다", () => {
    const result = useAssetPointsStore.getState().earn("nope", "ref", day(2026, 10, 2));
    expect(result).toEqual({ granted: false, reason: "unknown-rule" });
    expect(useAssetPointsStore.getState().events).toHaveLength(0);
  });
});

describe("로그인 보너스 트리거", () => {
  it("같은 날 두 번 불러도 한 번만 적립된다", () => {
    const now = day(2026, 10, 2);
    expect(awardDailyLoginBonus(now)).toEqual({ granted: true, points: 10 });
    expect(awardDailyLoginBonus(now).granted).toBe(false);
    expect(computeBalance(useAssetPointsStore.getState().events, now)).toBe(10);
  });

  it("다음 날에는 다시 적립된다", () => {
    expect(awardDailyLoginBonus(day(2026, 10, 2)).granted).toBe(true);
    expect(awardDailyLoginBonus(day(2026, 10, 3)).granted).toBe(true);
    expect(computeBalance(useAssetPointsStore.getState().events, day(2026, 10, 3))).toBe(20);
  });
});

describe("컷츠 게시 트리거", () => {
  it("같은 클립은 한 번만, 하루 최대 2개까지 적립된다", () => {
    const now = day(2026, 10, 2);
    expect(awardCutsClipPublished("clip-1", now)).toEqual({ granted: true, points: 30 });
    expect(awardCutsClipPublished("clip-1", now)).toEqual({
      granted: false,
      reason: "duplicate",
    });
    expect(awardCutsClipPublished("clip-2", now).granted).toBe(true);
    expect(awardCutsClipPublished("clip-3", now)).toEqual({
      granted: false,
      reason: "daily-cap",
    });
  });
});

describe("spend·refund", () => {
  it("구매하면 차감되고, 환불은 한 번만 되며 잔액이 복원된다", () => {
    const now = day(2026, 10, 2);
    awardCutsClipPublished("clip-1", now);
    const store = useAssetPointsStore.getState();

    const spent = store.spendForResource({
      resourceId: "res-1",
      resourceName: "브러시 팩",
      pointPrice: 30,
      now,
    });
    expect(spent.ok).toBe(true);
    if (!spent.ok) throw new Error("구매 실패");
    expect(computeBalance(useAssetPointsStore.getState().events, now)).toBe(0);

    expect(useAssetPointsStore.getState().refundSpend(spent.eventId, now)).toBe(true);
    expect(useAssetPointsStore.getState().refundSpend(spent.eventId, now)).toBe(false);
    expect(computeBalance(useAssetPointsStore.getState().events, now)).toBe(30);
  });

  it("잔액이 부족하면 차감되지 않는다", () => {
    const now = day(2026, 10, 2);
    const result = useAssetPointsStore.getState().spendForResource({
      resourceId: "res-1",
      resourceName: "브러시 팩",
      pointPrice: 10,
      now,
    });
    expect(result).toEqual({ ok: false, reason: "insufficient" });
    expect(useAssetPointsStore.getState().events).toHaveLength(0);
  });
});

describe("계정 스코프 (소유자 혼선 차단)", () => {
  it("다른 계정은 잔액을 보지 못하고, 같은 날 보너스도 계정별로 따로 적립된다", () => {
    const now = day(2026, 10, 2);
    useApp.getState().setSessionIdentity("user-a", "session-a");
    expect(awardDailyLoginBonus(now)).toEqual({ granted: true, points: 10 });
    expect(readAssetPointBalance(now)).toBe(10);

    useApp.getState().setSessionIdentity("user-b", "session-b");
    expect(readAssetPointBalance(now)).toBe(0);
    // A의 적립이 B의 일일 보너스를 막지 않는다.
    expect(awardDailyLoginBonus(now)).toEqual({ granted: true, points: 10 });
    expect(readAssetPointBalance(now)).toBe(10);

    useApp.getState().setSessionIdentity("user-a", "session-a");
    expect(readAssetPointBalance(now)).toBe(10);
    useApp.getState().setSessionIdentity(null, null);
  });

  it("다른 계정의 포인트로는 소비할 수 없고, 남의 spend는 환불할 수 없다", () => {
    const now = day(2026, 10, 2);
    useApp.getState().setSessionIdentity("user-a", "session-a");
    awardCutsClipPublished("clip-a", now);
    const spent = useAssetPointsStore.getState().spendForResource({
      resourceId: "res-1",
      resourceName: "브러시 팩",
      pointPrice: 30,
      now,
    });
    expect(spent.ok).toBe(true);
    if (!spent.ok) throw new Error("구매 실패");

    useApp.getState().setSessionIdentity("user-b", "session-b");
    expect(useAssetPointsStore.getState().spendForResource({
      resourceId: "res-2",
      resourceName: "다른 팩",
      pointPrice: 10,
      now,
    })).toEqual({ ok: false, reason: "insufficient" });
    expect(useAssetPointsStore.getState().refundSpend(spent.eventId, now)).toBe(false);

    useApp.getState().setSessionIdentity("user-a", "session-a");
    expect(useAssetPointsStore.getState().refundSpend(spent.eventId, now)).toBe(true);
    useApp.getState().setSessionIdentity(null, null);
  });

  it("미귀속 레거시 이벤트는 첫 로그인 계정이 claim하고 이후 다른 계정에 보이지 않는다", () => {
    const now = day(2026, 10, 2);
    // 소유자 개념 도입 전처럼 게스트 상태에서 쌓인 미귀속 이벤트.
    expect(awardDailyLoginBonus(now).granted).toBe(true);
    expect(useAssetPointsStore.getState().events[0]?.ownerId).toBeUndefined();

    useApp.getState().setSessionIdentity("user-a", "session-a");
    useAssetPointsStore.getState().claimUnownedEvents("user-a");
    expect(useAssetPointsStore.getState().events[0]?.ownerId).toBe("user-a");
    expect(readAssetPointBalance(now)).toBe(10);

    useApp.getState().setSessionIdentity("user-b", "session-b");
    expect(readAssetPointBalance(now)).toBe(0);
    useApp.getState().setSessionIdentity(null, null);
  });
});

describe("비동기 구매의 고정 환불 영수증", () => {
  const now = day(2026, 10, 2);
  const input = { resourceId: "res-receipt", resourceName: "잉크", pointPrice: 30, now };

  function spend() {
    useApp.getState().setSessionIdentity("user-a", "session-a");
    awardCutsClipPublished("clip-receipt", now);
    const result = useAssetPointsStore.getState().spendForResourceWithRefund(input);
    if (!result.ok) throw new Error("차감 영수증 발급 실패");
    return result;
  }

  it("다른 계정으로 바뀌어도 발행한 차감의 소유자와 금액만 복원한다", () => {
    const receipt = spend();
    useApp.getState().setSessionIdentity("user-b", "session-b");
    awardDailyLoginBonus(now);
    expect(useAssetPointsStore.getState().refundSpend(receipt.eventId, now)).toBe(false);
    expect(receipt.refund(now)).toBe(true);
    expect(readAssetPointBalance(now)).toBe(10);
    expect(useAssetPointsStore.getState().events.at(-1)).toMatchObject({
      kind: "spend_refund", spendEventId: receipt.eventId, ownerId: "user-a", amount: 30,
      resourceId: input.resourceId,
    });
    useApp.getState().setSessionIdentity("user-a", "session-a");
    expect(readAssetPointBalance(now)).toBe(30);
    useApp.getState().setSessionIdentity(null, null);
  });

  it("로그아웃 뒤에도 원래 계정으로 한 번만 복원한다", () => {
    const receipt = spend();
    useApp.getState().setSessionIdentity(null, null);
    expect(receipt.refund(now)).toBe(true);
    expect(receipt.refund(now)).toBe(false);
    const refunds = useAssetPointsStore.getState().events.filter((event) => event.kind === "spend_refund");
    expect(refunds).toHaveLength(1);
    expect(refunds[0]?.ownerId).toBe("user-a");
    expect(readAssetPointBalance(now)).toBe(0);
  });

  it("기존 환불 경로에서 이미 복원한 차감을 중복 환불하지 않는다", () => {
    const receipt = spend();
    expect(useAssetPointsStore.getState().refundSpend(receipt.eventId, now)).toBe(true);
    expect(receipt.refund(now)).toBe(false);
    expect(readAssetPointBalance(now)).toBe(30);
    useApp.getState().setSessionIdentity(null, null);
  });

  it.each(["owner", "amount", "resource"] as const)("원장 교체 뒤 같은 ID의 %s가 다르면 환불하지 않는다", (changed) => {
    const receipt = spend();
    useAssetPointsStore.getState().resetForTests();
    if (changed === "owner") useApp.getState().setSessionIdentity("user-b", "session-b");
    awardCutsClipPublished("clip-new", now);
    const newer = useAssetPointsStore.getState().spendForResource({
      ...input,
      pointPrice: changed === "amount" ? 20 : input.pointPrice,
      resourceId: changed === "resource" ? "another-resource" : input.resourceId,
    });
    expect(newer).toEqual({ ok: true, eventId: receipt.eventId });
    expect(receipt.refund(now)).toBe(false);
    expect(useAssetPointsStore.getState().events.some((event) => event.kind === "spend_refund")).toBe(false);
    useApp.getState().setSessionIdentity(null, null);
  });

  it("잔액 부족에는 환불 영수증을 발행하지 않는다", () => {
    useApp.getState().setSessionIdentity("user-a", "session-a");
    expect(useAssetPointsStore.getState().spendForResourceWithRefund(input))
      .toEqual({ ok: false, reason: "insufficient" });
    expect(useAssetPointsStore.getState().events).toHaveLength(0);
    useApp.getState().setSessionIdentity(null, null);
  });
});
