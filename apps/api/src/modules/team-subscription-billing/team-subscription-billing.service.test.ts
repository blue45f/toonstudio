import { describe, expect, it } from "vitest";

import {
  TeamSubscriptionBillingService,
  type TeamSubscriptionBillingModeProvider,
} from "./team-subscription-billing.service";
import {
  InMemoryTeamSubscriptionStore,
  type TeamSubscriptionOrgAccess,
} from "./team-subscription-billing.store";

const ORG_ID = "org-team-1";
const OWNER = "owner-1";
const ADMIN = "admin-1";
const MEMBER = "member-1";

const orgAccess: TeamSubscriptionOrgAccess = {
  async getRole(userId) {
    if (userId === OWNER) return "owner";
    if (userId === ADMIN) return "admin";
    if (userId === MEMBER) return "member";
    return null;
  },
};

function createModeProvider(mode: "free" | "paid" = "free") {
  let current = mode;
  const provider: TeamSubscriptionBillingModeProvider = {
    async getBillingMode() {
      return current;
    },
  };
  return {
    provider,
    setMode(next: "free" | "paid") {
      current = next;
    },
  };
}

function createService(mode: "free" | "paid" = "free") {
  const store = new InMemoryTeamSubscriptionStore();
  const modeControl = createModeProvider(mode);
  const service = new TeamSubscriptionBillingService(
    store,
    modeControl.provider,
    orgAccess,
  );
  return { store, service, modeControl };
}

describe("팀 구독 티어·장부 정산 서비스", () => {
  it("팀 5석 요금제를 선택하면 29,000원·좌석 5개·활성 상태가 된다", async () => {
    const { service } = createService();
    const status = await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });

    expect(status.status).toBe("active");
    expect(status.tierId).toBe("team5");
    expect(status.tierName).toBe("팀 5석");
    expect(status.monthlyAmountKrw).toBe(29_000);
    expect(status.seatCount).toBe(5);
    expect(status.storageGb).toBe(80);
    expect(status.seatCap).toBe(5);
    expect(status.nextBillingAt).not.toBeNull();
  });

  it("요금제 목록은 사업계획서 4개 티어를 가격·한도와 함께 돌려준다", () => {
    const { service } = createService();
    const { tiers } = service.listTiers();

    expect(tiers.map((tier) => tier.id)).toEqual(["personal", "team5", "team15", "studio"]);
    expect(tiers.map((tier) => tier.monthlyPriceKrw)).toEqual([9_900, 29_000, 79_000, 990_000]);
    expect(tiers.map((tier) => tier.storageGb)).toEqual([20, 80, 250, null]);
    expect(tiers.map((tier) => tier.seatCap)).toEqual([1, 5, 15, null]);
  });

  it("팀 15석·개인·제작사 요금제가 사업계획서 가격대로 적용된다", async () => {
    const { service } = createService();
    const team15 = await service.assignTier(OWNER, ORG_ID, { tierId: "team15" });
    expect(team15.monthlyAmountKrw).toBe(79_000);
    expect(team15.seatCount).toBe(15);
    expect(team15.storageGb).toBe(250);

    const personal = await service.assignTier(ADMIN, ORG_ID, { tierId: "personal" });
    expect(personal.monthlyAmountKrw).toBe(9_900);
    expect(personal.seatCount).toBe(1);
    expect(personal.storageGb).toBe(20);

    const studio = await service.assignTier(OWNER, ORG_ID, { tierId: "studio", seatCount: 12 });
    expect(studio.monthlyAmountKrw).toBe(990_000);
    expect(studio.seatCount).toBe(12);
    expect(studio.storageGb).toBeNull();
    expect(studio.seatCap).toBeNull();
  });

  it("유효하지 않은 요금제는 거부되고 일반 구성원은 요금제를 바꿀 수 없다", async () => {
    const { service } = createService();
    await expect(service.assignTier(OWNER, ORG_ID, { tierId: "team100" })).rejects.toThrow(
      "요금제",
    );
    await expect(service.assignTier(MEMBER, ORG_ID, { tierId: "team5" })).rejects.toThrow(
      "소유자나 관리자만",
    );
    await expect(service.getStatus("outsider", ORG_ID)).rejects.toThrow("접근 가능한 조직");
  });

  it("무료 모드에서는 장부 기록을 만들지 않고 한도도 적용되지 않는다", async () => {
    const { service } = createService("free");
    await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });

    const status = await service.getStatus(MEMBER, ORG_ID);
    expect(status.billingMode).toBe("free");
    expect(status.recurringSupported).toBe(false);
    expect(status.disabledReason).toBe("free-mode");
    await expect(service.recordLedgerCharge(OWNER, ORG_ID)).rejects.toThrow("무료 모드");
  });

  it("유료 모드에서는 월 이용료 장부 기록이 남고 다음 정산일이 미뤄진다", async () => {
    const { service } = createService("paid");
    await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });

    const status = await service.getStatus(MEMBER, ORG_ID);
    expect(status.billingMode).toBe("paid");
    expect(status.recurringSupported).toBe(true);
    expect(status.disabledReason).toBeNull();

    const result = await service.recordLedgerCharge(OWNER, ORG_ID);
    expect(result.subscription.status).toBe("active");
    expect(result.subscription.lastChargeAt).not.toBeNull();
    expect(result.charge.status).toBe("DONE");
    expect(result.charge.amount).toBe(29_000);
    expect(result.charge.method).toBe("ledger");
    // 장부 기록에는 실제 결제 키·영수증 URL이 없다.
    expect(result.charge.paymentKey).toBeNull();
    expect(result.charge.receiptUrl).toBe("");
    expect(result.charge.orderId.startsWith("TS_TEAM_LEDGER_")).toBe(true);

    // 같은 정산 기간에 다시 기록하면 중복 DONE 청구를 막는다.
    await expect(service.recordLedgerCharge(OWNER, ORG_ID)).rejects.toThrow("이미 있어요");

    const charges = await service.listCharges(MEMBER, ORG_ID, 10);
    expect(charges.charges).toHaveLength(1);
    expect(charges.charges[0]?.status).toBe("DONE");
  });

  it("요금제를 정하지 않은 조직은 장부 기록을 만들 수 없다", async () => {
    const { service } = createService("paid");
    await expect(service.recordLedgerCharge(OWNER, ORG_ID)).rejects.toThrow("요금제");
  });

  it("정산 상태를 장부로 바꾸면 연체·재시도 일정이 기록된다", async () => {
    const { service } = createService("paid");
    await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });

    const pastDue = await service.setStatus(OWNER, ORG_ID, { status: "past_due" });
    expect(pastDue.status).toBe("past_due");
    expect(pastDue.failedAttempts).toBe(1);
    expect(pastDue.nextRetryAt).not.toBeNull();
    const retryAt = new Date(pastDue.nextRetryAt ?? "");
    expect(retryAt.valueOf() - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(retryAt.valueOf() - Date.now()).toBeLessThan(25 * 60 * 60 * 1000);

    const backToActive = await service.setStatus(ADMIN, ORG_ID, { status: "active" });
    expect(backToActive.status).toBe("active");
    expect(backToActive.failedAttempts).toBe(0);
    expect(backToActive.nextRetryAt).toBeNull();
    await expect(service.setStatus(MEMBER, ORG_ID, { status: "past_due" })).rejects.toThrow(
      "소유자나 관리자만",
    );
    await expect(service.setStatus(OWNER, ORG_ID, { status: "cancelled" })).rejects.toThrow(
      "정산 상태",
    );
  });

  it("연체가 3회 반복되면 구독이 중단되고 장부 기록이 멈춘다", async () => {
    const { service, modeControl } = createService("paid");
    await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });
    await service.setStatus(OWNER, ORG_ID, { status: "past_due" });
    await service.setStatus(OWNER, ORG_ID, { status: "past_due" });
    const third = await service.setStatus(OWNER, ORG_ID, { status: "past_due" });
    expect(third.status).toBe("suspended");
    expect(third.failedAttempts).toBe(3);
    expect(third.nextRetryAt).toBeNull();
    await expect(service.recordLedgerCharge(OWNER, ORG_ID)).rejects.toThrow("중단된 구독");

    // 중단 상태에서 활성으로 바꾸면 장부 기록을 다시 만들 수 있다.
    await service.setStatus(OWNER, ORG_ID, { status: "active" });
    const recorded = await service.recordLedgerCharge(OWNER, ORG_ID);
    expect(recorded.subscription.status).toBe("active");
    expect(recorded.charge.status).toBe("DONE");
    expect(modeControl.provider).toBeDefined();
  });

  it("해지하면 이후 정산이 중단되고 해지는 멱등하다", async () => {
    const { store, service } = createService("paid");
    await service.assignTier(OWNER, ORG_ID, { tierId: "team5" });
    await service.recordLedgerCharge(OWNER, ORG_ID);

    const cancelled = await service.cancelSubscription(OWNER, ORG_ID);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(cancelled.nextBillingAt).toBeNull();
    const stored = await store.getSubscription(ORG_ID);
    expect(stored?.billingKey).toBeNull();
    await expect(service.recordLedgerCharge(OWNER, ORG_ID)).rejects.toThrow("해지된 구독");
    const again = await service.cancelSubscription(OWNER, ORG_ID);
    expect(again.status).toBe("cancelled");

    // 해지된 구독은 요금제를 다시 선택하면 활성화된다.
    const reactivated = await service.assignTier(OWNER, ORG_ID, { tierId: "team15" });
    expect(reactivated.status).toBe("active");
    expect(reactivated.tierId).toBe("team15");
    expect(reactivated.monthlyAmountKrw).toBe(79_000);
  });
});
