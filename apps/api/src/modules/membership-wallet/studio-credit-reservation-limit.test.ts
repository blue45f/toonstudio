import { BadRequestException, ConflictException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MembershipWalletService } from "./membership-wallet.service";
import { reserveStudioCreditsWithLimit } from "./studio-credit-reservation-limit";

const database = vi.hoisted(() => ({
  requested: 8,
  queries: [] as string[],
  query: vi.fn(),
}));
vi.mock("../../platform/database", () => ({ dbPool: {
  connect: async () => ({ query: database.query, release: () => undefined }),
} }));
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn(async () => false) }));
vi.mock("../admin/admin-types", () => ({ logAuditAction: vi.fn() }));

const input = { userId: "owner-a", feature: "ai.text.generate" as const, idempotencyKey: "credit-operation-0001" };

describe("요청별 최종 크레딧 예약 한도", () => {
  it("최종 단가가 예전 예상치보다 올라도 상한 초과에는 예약·차감이 없다", async () => {
    let currentPrice = 3;
    const dependencies = {
      prepare: vi.fn(async () => { currentPrice = 8; return { dailyLimit: 100, cooldownSeconds: 0 }; }),
      estimate: vi.fn(async () => ({ credits: currentPrice })),
      reserve: vi.fn(async () => ({ id: "unexpected" })),
    };
    await expect(reserveStudioCreditsWithLimit({ ...input, maxCredits: 5 }, dependencies)).rejects.toBeInstanceOf(ConflictException);
    expect(dependencies.estimate).toHaveBeenCalledTimes(1);
    expect(dependencies.reserve).not.toHaveBeenCalled();
  });

  it("견적·상한 검사·예약이 같은 금액을 쓰고 미지정 호출은 기존 계약을 유지한다", async () => {
    const reserve = vi.fn(async (request: { amount: number }) => ({ requestedAmount: request.amount }));
    const dependencies = { prepare: async () => ({ dailyLimit: 100, cooldownSeconds: 0 }), estimate: vi.fn(async () => ({ credits: 4 })), reserve };
    await expect(reserveStudioCreditsWithLimit({ ...input, maxCredits: 4 }, dependencies)).resolves.toEqual({ requestedAmount: 4 });
    expect(reserve).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 4, maxCredits: 4 }));
    await reserveStudioCreditsWithLimit(input, dependencies);
    expect(reserve.mock.calls[1]?.[0]).not.toHaveProperty("maxCredits");
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])("잘못된 상한 %s는 준비 작업 전 거절한다", async maxCredits => {
    const prepare = vi.fn(async () => ({ dailyLimit: 100, cooldownSeconds: 0 }));
    await expect(reserveStudioCreditsWithLimit({ ...input, maxCredits }, {
      prepare, estimate: async () => ({ credits: 1 }), reserve: async () => undefined,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("0 상한은 유효하지만 양수 가격을 차단한다", async () => {
    const reserve = vi.fn();
    await expect(reserveStudioCreditsWithLimit({ ...input, maxCredits: 0 }, {
      prepare: async () => ({ dailyLimit: 100, cooldownSeconds: 0 }), estimate: async () => ({ credits: 1 }), reserve,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(reserve).not.toHaveBeenCalled();
  });
});

describe("실제 지갑 트랜잭션의 예약 재사용·캡처 경계", () => {
  beforeEach(() => {
    database.requested = 8;
    database.queries = [];
    database.query.mockImplementation(async (sql: string) => {
      database.queries.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql) || sql.includes("pg_advisory_xact_lock") || sql.includes("INSERT INTO wallet_account")) return { rows: [] };
      if (sql.includes("FROM wallet_account")) return { rows: [{ id: "wallet-a", userId: "owner-a", asset: "studio_credit", availableAmount: 100, reservedAmount: database.requested }] };
      if (sql.includes("FROM wallet_reservation")) return { rows: [{ id: "reservation-a", accountId: "wallet-a", userId: "owner-a",
        featureKey: input.feature, requestedAmount: database.requested, capturedAmount: 0,
        idempotencyKey: input.idempotencyKey, status: "reserved", expiresAt: "2099-01-01T00:00:00.000Z" }] };
      throw new Error("예상하지 않은 지갑 쓰기");
    });
  });

  it("현재 견적이 낮아져도 같은 멱등키의 기존 고액 예약을 상한 안이라고 재사용하지 않는다", async () => {
    const wallet = new MembershipWalletService();
    await expect(wallet["reserveAsset"]({ userId: input.userId, asset: "studio_credit", featureKey: input.feature, amount: 3,
      idempotencyKey: input.idempotencyKey, maxCredits: 5 })).rejects.toMatchObject({
        response: { code: "wallet_reservation_idempotency_mismatch" },
      });
    expect(database.queries).toContain("ROLLBACK");
    expect(database.queries.some(sql => /UPDATE wallet|INSERT INTO wallet_reservation/u.test(sql))).toBe(false);
  });

  it("금액과 기능이 같은 예약이라도 새 요청의 상한을 넘으면 트랜잭션 전에 거절한다", async () => {
    await expect(new MembershipWalletService()["reserveAsset"]({ userId: input.userId, asset: "studio_credit",
      featureKey: input.feature, amount: database.requested, idempotencyKey: input.idempotencyKey, maxCredits: 5 })).rejects.toMatchObject({
        response: { code: "studio_credit_limit_exceeded" },
      });
    expect(database.queries).toEqual([]);
  });

  it("기존 예약과 같은 금액·기능·멱등키 재시도는 상한 이내에서 실제 requestedAmount를 돌려준다", async () => {
    database.requested = 4;
    const result = await new MembershipWalletService()["reserveAsset"]({ userId: input.userId, asset: "studio_credit",
      featureKey: input.feature, amount: 4, idempotencyKey: input.idempotencyKey, maxCredits: 5 });
    expect(result.requestedAmount).toBe(4);
    expect(database.queries).toContain("COMMIT");
    expect(database.queries.some(sql => /UPDATE wallet|INSERT INTO wallet_reservation/u.test(sql))).toBe(false);
  });

  it("capture가 요청별 상한으로 보호한 실제 예약액보다 커질 수 없다", async () => {
    database.requested = 5;
    await expect(new MembershipWalletService().captureCreditReservation("reservation-a", 6)).rejects.toBeInstanceOf(BadRequestException);
    expect(database.queries).toContain("ROLLBACK");
    expect(database.queries.some(sql => /^\s*UPDATE\s/u.test(sql))).toBe(false);
  });
});

describe("marketplace credit obligation", () => {
  const market = { ...input, feature: "market.purchase" as const, units: 1000 };
  it.each([500, 1250])("rejects policy price %s before reserving an inconsistent market obligation", async credits => {
    const reserve = vi.fn();
    await expect(reserveStudioCreditsWithLimit(market, {
      prepare: async () => ({ dailyLimit: 2000, cooldownSeconds: 0 }),
      estimate: async () => ({ credits }),
      reserve,
    })).rejects.toMatchObject({ response: { code: "marketplace_credit_price_mismatch" } });
    expect(reserve).not.toHaveBeenCalled();
  });
  it("accepts an exact market obligation without changing the policy limit", async () => {
    const reserve = vi.fn(async (request: { amount: number }) => ({ requestedAmount: request.amount }));
    await expect(reserveStudioCreditsWithLimit(market, {
      prepare: async () => ({ dailyLimit: 2000, cooldownSeconds: 0 }),
      estimate: async () => ({ credits: 1000 }),
      reserve,
    })).resolves.toEqual({ requestedAmount: 1000 });
  });
});
