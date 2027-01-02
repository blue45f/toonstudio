import { describe, expect, it, vi } from "vitest";

import { OrganizationAwareCreditWallet } from "./organization-aware-credit-wallet";

function fixture() {
  const personal = {
    reserveStudioCredits: vi.fn(async () => ({
      id: "personal-1",
      status: "reserved",
      requestedAmount: 1,
    })),
    captureCreditReservation: vi.fn(async () => ({ status: "captured", capturedAmount: 1 })),
    releaseCreditReservation: vi.fn(async () => ({ status: "released", capturedAmount: 0 })),
  };
  const pool = {
    reserve: vi.fn(async () => ({
      id: "pool-1",
      amount: 1,
      capturedAmount: 0,
      status: "reserved",
    })),
    capture: vi.fn(async () => ({
      id: "pool-1",
      amount: 1,
      capturedAmount: 1,
      status: "captured",
    })),
    release: vi.fn(async () => ({
      id: "pool-1",
      amount: 1,
      capturedAmount: 0,
      status: "released",
    })),
  };
  return { personal, pool, wallet: new OrganizationAwareCreditWallet(personal, pool) };
}

describe("OrganizationAwareCreditWallet", () => {
  it("조직 지정이 없으면 개인 지갑을 쓴다", async () => {
    const { personal, pool, wallet } = fixture();
    await expect(wallet.reserveStudioCredits({
      userId: "user-1",
      feature: "ai.text.generate",
      idempotencyKey: "request-1",
    })).resolves.toMatchObject({ id: "personal-1" });
    expect(personal.reserveStudioCredits).toHaveBeenCalledTimes(1);
    expect(pool.reserve).not.toHaveBeenCalled();
  });

  it("조직 지정 시 풀에서만 예약하고 정산도 풀로 보낸다", async () => {
    const { personal, pool, wallet } = fixture();
    const reservation = await wallet.reserveStudioCredits({
      userId: "user-1",
      feature: "ai.text.generate",
      idempotencyKey: "request-1",
      organizationId: "org-1",
    });
    expect(reservation.id).toBe("organization-pool:pool-1");
    expect(pool.reserve).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org-1",
      userId: "user-1",
      amount: 1,
      featureKey: "ai.text.generate",
    }));
    expect(personal.reserveStudioCredits).not.toHaveBeenCalled();

    await expect(wallet.captureCreditReservation(reservation.id)).resolves.toMatchObject({
      status: "captured",
      capturedAmount: 1,
    });
    expect(pool.capture).toHaveBeenCalledWith("pool-1", expect.any(Date), undefined);
    expect(personal.captureCreditReservation).not.toHaveBeenCalled();
  });

  it("상한을 넘는 조직 예약은 만들지 않는다", async () => {
    const { pool, wallet } = fixture();
    await expect(wallet.reserveStudioCredits({
      userId: "user-1",
      feature: "ai.text.generate",
      units: 10,
      maxCredits: 1,
      idempotencyKey: "request-1",
      organizationId: "org-1",
    })).rejects.toThrow("organization_pool_credit_limit_exceeded");
    expect(pool.reserve).not.toHaveBeenCalled();
  });
});
