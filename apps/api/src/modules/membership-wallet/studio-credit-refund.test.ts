/**
 * studio-credit-refund.test.ts — 확정된 AI 크레딧 자동 환불 판정 테스트.
 * 지갑·DB는 스텁으로 대체한다.
 */
import { describe, expect, it, vi } from "vitest";

import {
  isAutoRefundableCreditFeature,
  refundCapturedStudioCredit,
  studioCreditRefundExpiry,
  studioCreditRefundSourceKey,
  type CapturedStudioCreditReservation,
  type StudioCreditRefundDeps,
  type StudioCreditRefundGrant,
} from "./studio-credit-refund";

const NOW = new Date("2026-12-16T00:00:00.000Z");

function reservation(
  overrides: Partial<CapturedStudioCreditReservation> = {},
): CapturedStudioCreditReservation {
  return {
    id: "res-1",
    userId: "user-1",
    featureKey: "ai.3d.generate",
    capturedAmount: 12,
    status: "captured",
    lotExpiresAt: [new Date("2026-12-31T00:00:00.000Z")],
    ...overrides,
  };
}

function deps(
  found: CapturedStudioCreditReservation | null,
  granted = true,
) {
  const grants: StudioCreditRefundGrant[] = [];
  const stub: StudioCreditRefundDeps = {
    findReservation: vi.fn(async () => found),
    grantRefund: vi.fn(async (grant) => {
      grants.push(grant);
      return { granted };
    }),
  };
  return { stub, grants };
}

describe("studio-credit-refund 판정", () => {
  it("AI 단가 키만 자동 환불 대상이다", () => {
    expect(isAutoRefundableCreditFeature("ai.3d.generate")).toBe(true);
    expect(isAutoRefundableCreditFeature("ai.text.generate")).toBe(true);
    expect(isAutoRefundableCreditFeature("market.purchase")).toBe(false);
    expect(isAutoRefundableCreditFeature(null)).toBe(false);
  });

  it("환불 멱등키는 예약 식별자 기준이다", () => {
    expect(studioCreditRefundSourceKey("res-1")).toBe("refund:res-1");
  });

  it("만료일은 원래 lot 중 가장 늦은 날을 따른다", () => {
    expect(
      studioCreditRefundExpiry(
        [
          new Date("2026-12-20T00:00:00.000Z"),
          new Date("2027-01-31T00:00:00.000Z"),
        ],
        NOW,
      )?.toISOString(),
    ).toBe("2027-01-31T00:00:00.000Z");
  });

  it("원래 만료일이 지났으면 환불일로부터 90일을 준다", () => {
    expect(
      studioCreditRefundExpiry(
        [new Date("2026-11-30T00:00:00.000Z")],
        NOW,
      )?.toISOString(),
    ).toBe("2027-03-16T00:00:00.000Z");
  });

  it("만료 없는 lot이 섞이면 환불 lot도 만료가 없다", () => {
    expect(
      studioCreditRefundExpiry(
        [new Date("2026-12-31T00:00:00.000Z"), null],
        NOW,
      ),
    ).toBeNull();
  });
});

describe("refundCapturedStudioCredit", () => {
  it("확정된 AI 차감을 전액 돌려준다", async () => {
    const { stub, grants } = deps(reservation());
    const result = await refundCapturedStudioCredit(stub, {
      userId: "user-1",
      idempotencyKey: "studio-3d-credit:studio-3d-abc",
      reason: "AI 생성 실패 자동 환불",
      now: NOW,
    });
    expect(result).toEqual({
      status: "refunded",
      refunded: true,
      amount: 12,
      reservationId: "res-1",
    });
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      userId: "user-1",
      amount: 12,
      sourceKey: "refund:res-1",
      sourceRef: "res-1",
    });
    expect(grants[0]?.expiresAt?.toISOString()).toBe(
      "2026-12-31T00:00:00.000Z",
    );
  });

  it("이미 환불된 예약은 다시 돌려주지 않는다", async () => {
    const { stub } = deps(reservation(), false);
    const result = await refundCapturedStudioCredit(stub, {
      userId: "user-1",
      idempotencyKey: "key",
      reason: "AI 생성 실패 자동 환불",
      now: NOW,
    });
    expect(result.status).toBe("already_refunded");
    expect(result.refunded).toBe(false);
    expect(result.amount).toBe(12);
  });

  it("마켓 구매는 자동 환불하지 않는다", async () => {
    const { stub, grants } = deps(
      reservation({ featureKey: "market.purchase" }),
    );
    const result = await refundCapturedStudioCredit(stub, {
      userId: "user-1",
      idempotencyKey: "key",
      reason: "AI 생성 실패 자동 환불",
      now: NOW,
    });
    expect(result.status).toBe("not_ai_feature");
    expect(grants).toHaveLength(0);
  });

  it("해제·예약 상태는 환불 대상이 아니다", async () => {
    for (const status of ["reserved", "released", "expired"]) {
      const { stub, grants } = deps(reservation({ status }));
      const result = await refundCapturedStudioCredit(stub, {
        userId: "user-1",
        idempotencyKey: "key",
        reason: "AI 생성 실패 자동 환불",
        now: NOW,
      });
      expect(result.status).toBe("not_captured");
      expect(grants).toHaveLength(0);
    }
  });

  it("예약이 없으면 아무것도 하지 않는다", async () => {
    const { stub, grants } = deps(null);
    const result = await refundCapturedStudioCredit(stub, {
      userId: "user-1",
      idempotencyKey: "key",
      reason: "AI 생성 실패 자동 환불",
      now: NOW,
    });
    expect(result).toEqual({
      status: "not_found",
      refunded: false,
      amount: 0,
    });
    expect(grants).toHaveLength(0);
  });
});
