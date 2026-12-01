import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductionExternalHttpError } from "../production-collaboration/production-integration-http";

import {
  TeamSubscriptionBillingService,
  type TeamSubscriptionTossClient,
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

type ChargeMode = "success" | "decline" | "uncertain-then-done";

function createTossClient(mode: ChargeMode, onIssue?: () => void): TeamSubscriptionTossClient {
  return {
    async issueBillingKey() {
      onIssue?.();
      return { billingKey: "billing-key-for-test" };
    },
    async chargeBillingKey(input) {
      if (mode === "decline") {
        throw new ProductionExternalHttpError("external_http_400", 400, false, {
          code: "INVALID_CARD",
        });
      }
      if (mode === "uncertain-then-done") {
        throw new ProductionExternalHttpError("external_timeout", null, true);
      }
      return {
        paymentKey: `pay_${input.orderId}`,
        orderId: input.orderId,
        orderName: input.orderName,
        status: "DONE",
        currency: "KRW",
        totalAmount: input.amount,
        balanceAmount: input.amount,
        method: "카드",
        approvedAt: new Date().toISOString(),
        receipt: { url: "https://dashboard.tosspayments.com/receipt/test" },
      };
    },
    async queryPaymentByOrderId(input) {
      return {
        paymentKey: `pay_${input.orderId}`,
        orderId: input.orderId,
        status: "DONE",
        currency: "KRW",
        totalAmount: 34_000,
        approvedAt: new Date().toISOString(),
        receipt: { url: "https://dashboard.tosspayments.com/receipt/test" },
      };
    },
  };
}

function createService(mode: ChargeMode = "success") {
  const store = new InMemoryTeamSubscriptionStore();
  const service = new TeamSubscriptionBillingService(
    store,
    createTossClient(mode),
    orgAccess,
  );
  return { store, service };
}

async function enroll(service: TeamSubscriptionBillingService, seatCount = 6) {
  return service.issueBillingKey(OWNER, ORG_ID, {
    authKey: "auth-key-for-test",
    customerKey: "customer-team-1",
    seatCount,
  });
}

describe("팀 구독 정기결제 서비스", () => {
  beforeEach(() => {
    vi.stubEnv("TOSS_PAYMENTS_CLIENT_KEY", "test_ck_example");
    vi.stubEnv("TOSS_PAYMENTS_SECRET_KEY", "test_sk_example");
    vi.stubEnv("TEAM_SUBSCRIPTIONS_ENABLED", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("빌링키 발급 시 첫 월 요금을 즉시 과금하고 영수증을 기록한다", async () => {
    const { store, service } = createService();
    const result = await enroll(service, 6);

    expect(result.subscription.status).toBe("active");
    expect(result.subscription.seatCount).toBe(6);
    expect(result.subscription.monthlyAmountKrw).toBe(34_000);
    expect(result.subscription.recurringSupported).toBe(true);
    expect(result.subscription.nextBillingAt).not.toBeNull();
    expect(result.charge?.status).toBe("DONE");
    expect(result.charge?.amount).toBe(34_000);
    expect(result.charge?.receiptUrl).toBe("https://dashboard.tosspayments.com/receipt/test");
    expect(result.charge?.paymentKey).not.toBeNull();
    // 빌링키는 응답 어디에도 노출되지 않는다.
    expect(JSON.stringify(result)).not.toContain("billing-key-for-test");
    const stored = await store.getSubscription(ORG_ID);
    expect(stored?.billingKey).toBe("billing-key-for-test");
  });

  it("일반 구성원은 결제 수단을 등록할 수 없고 조직 외부인은 조회도 할 수 없다", async () => {
    const { service } = createService();
    await expect(
      service.issueBillingKey(MEMBER, ORG_ID, {
        authKey: "auth-key-for-test",
        customerKey: "customer-team-1",
        seatCount: 3,
      }),
    ).rejects.toThrow("소유자나 관리자만");
    await expect(service.getStatus("outsider", ORG_ID)).rejects.toThrow("접근 가능한 조직");
  });

  it("잘못된 좌석 수나 고객 키는 빌링키 발급 전에 거부된다", async () => {
    const { service } = createService();
    await expect(
      service.issueBillingKey(OWNER, ORG_ID, {
        authKey: "auth-key-for-test",
        customerKey: "customer-team-1",
        seatCount: 0,
      }),
    ).rejects.toThrow("좌석 수");
    await expect(
      service.issueBillingKey(OWNER, ORG_ID, {
        authKey: "auth-key-for-test",
        customerKey: "not allowed!",
        seatCount: 3,
      }),
    ).rejects.toThrow("고객 키");
  });

  it("이미 활성화된 구독이 있으면 중복 발급을 거부한다", async () => {
    const { service } = createService();
    await enroll(service);
    await expect(enroll(service)).rejects.toThrow("이미 활성화된 팀 구독");
  });

  it("결제 실패 시 연체 상태가 되고 1일 뒤 재시도 일정이 잡힌다", async () => {
    const { service } = createService("decline");
    const result = await enroll(service, 5);

    expect(result.subscription.status).toBe("past_due");
    expect(result.subscription.failedAttempts).toBe(1);
    expect(result.subscription.nextRetryAt).not.toBeNull();
    expect(result.charge?.status).toBe("FAILED");
    expect(result.charge?.failureCode).toBe("external_http_400");
    const retryAt = new Date(result.subscription.nextRetryAt ?? "");
    expect(retryAt.valueOf() - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(retryAt.valueOf() - Date.now()).toBeLessThan(25 * 60 * 60 * 1000);
  });

  it("결제 실패가 3회 반복되면 구독이 중단되고 자동 재시도가 멈춘다", async () => {
    const { service } = createService("decline");
    await enroll(service, 5);
    const second = await service.chargeMonthly(OWNER, ORG_ID, { force: true });
    expect(second.subscription.status).toBe("past_due");
    expect(second.subscription.failedAttempts).toBe(2);
    const third = await service.chargeMonthly(OWNER, ORG_ID, { force: true });
    expect(third.subscription.status).toBe("suspended");
    expect(third.subscription.failedAttempts).toBe(3);
    expect(third.subscription.nextRetryAt).toBeNull();
    await expect(service.chargeMonthly(OWNER, ORG_ID, {})).rejects.toThrow("수동 재시도");
  });

  it("연체 상태에서 결제가 성공하면 활성 상태로 돌아가고 실패 횟수가 초기화된다", async () => {
    const store = new InMemoryTeamSubscriptionStore();
    let mode: ChargeMode = "decline";
    const service = new TeamSubscriptionBillingService(
      store,
      {
        issueBillingKey: async () => ({ billingKey: "billing-key-for-test" }),
        chargeBillingKey: async (input) => {
          if (mode === "decline") {
            throw new ProductionExternalHttpError("external_http_400", 400, false);
          }
          return {
            paymentKey: `pay_${input.orderId}`,
            orderId: input.orderId,
            status: "DONE",
            currency: "KRW",
            totalAmount: input.amount,
            approvedAt: new Date().toISOString(),
            receipt: { url: "https://dashboard.tosspayments.com/receipt/test" },
          };
        },
        queryPaymentByOrderId: async (input) => ({
          paymentKey: `pay_${input.orderId}`,
          orderId: input.orderId,
          status: "DONE",
          currency: "KRW",
          totalAmount: 29_000,
        }),
      },
      orgAccess,
    );
    const enrolled = await service.issueBillingKey(OWNER, ORG_ID, {
      authKey: "auth-key-for-test",
      customerKey: "customer-team-1",
      seatCount: 5,
    });
    expect(enrolled.subscription.status).toBe("past_due");

    mode = "success";
    const retried = await service.chargeMonthly(OWNER, ORG_ID, { force: true });
    expect(retried.subscription.status).toBe("active");
    expect(retried.subscription.failedAttempts).toBe(0);
    expect(retried.subscription.nextRetryAt).toBeNull();
    expect(retried.charge.status).toBe("DONE");
  });

  it("승인 결과가 불확실하면 주문 조회로 확정하고 과금을 성공 처리한다", async () => {
    const { service } = createService("uncertain-then-done");
    const result = await enroll(service, 6);
    expect(result.subscription.status).toBe("active");
    expect(result.charge?.status).toBe("DONE");
  });

  it("결제일이 되지 않았으면 강제 재시도가 아닐 때 과금하지 않는다", async () => {
    const { service } = createService();
    await enroll(service);
    await expect(service.chargeMonthly(OWNER, ORG_ID, {})).rejects.toThrow("다음 결제일");
  });

  it("좌석을 바꾸면 다음 달부터 적용될 월 요금이 바뀐다", async () => {
    const { service } = createService();
    await enroll(service, 6);
    const updated = await service.updateSeats(ADMIN, ORG_ID, { seatCount: 10 });
    expect(updated.seatCount).toBe(10);
    expect(updated.monthlyAmountKrw).toBe(54_000);
    await expect(service.updateSeats(MEMBER, ORG_ID, { seatCount: 10 })).rejects.toThrow(
      "소유자나 관리자만",
    );
  });

  it("해지하면 빌링키가 삭제되고 이후 과금이 중단된다", async () => {
    const { store, service } = createService();
    await enroll(service);
    const cancelled = await service.cancelSubscription(OWNER, ORG_ID);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(cancelled.nextBillingAt).toBeNull();
    const stored = await store.getSubscription(ORG_ID);
    expect(stored?.billingKey).toBeNull();
    await expect(service.chargeMonthly(OWNER, ORG_ID, { force: true })).rejects.toThrow(
      "활성화된 팀 구독이 없어요",
    );
    // 해지된 구독의 해지는 멱등하다.
    const again = await service.cancelSubscription(OWNER, ORG_ID);
    expect(again.status).toBe("cancelled");
  });

  it("최근 승인 과금을 환불하면 영수증 상태가 REFUNDED가 된다", async () => {
    const { service } = createService();
    await enroll(service, 6);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          paymentKey: "pay_test",
          orderId: "TS_TEAM_SUB_test",
          status: "CANCELED",
          currency: "KRW",
          totalAmount: 34_000,
          balanceAmount: 0,
          receipt: { url: "https://dashboard.tosspayments.com/receipt/test" },
          cancels: [{ cancelAmount: 34_000, cancelReason: "팀 구독 환불", canceledAt: new Date().toISOString() }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const refunded = await service.refundLatestCharge(OWNER, ORG_ID, { reason: "팀 구독 환불" });
    expect(refunded.status).toBe("REFUNDED");
    expect(refunded.refundedAt).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const charges = await service.listCharges(MEMBER, ORG_ID, 10);
    expect(charges.charges).toHaveLength(1);
    expect(charges.charges[0]?.status).toBe("REFUNDED");
    expect(JSON.stringify(charges)).not.toContain("billing-key-for-test");
  });

  it("환불할 승인 과금이 없으면 거부하고 사유 없이 환불하지 않는다", async () => {
    const { service } = createService();
    await expect(service.refundLatestCharge(OWNER, ORG_ID, { reason: "환불" })).rejects.toThrow(
      "환불할 승인 과금",
    );
    await enroll(service);
    await expect(service.refundLatestCharge(OWNER, ORG_ID, { reason: " " })).rejects.toThrow(
      "환불 사유",
    );
  });

  it("정기결제 비활성화 상태에서는 구독 상태 조회에 recurringSupported=false가 나온다", async () => {
    vi.stubEnv("TEAM_SUBSCRIPTIONS_ENABLED", "false");
    const { service } = createService();
    const status = await service.getStatus(MEMBER, ORG_ID);
    expect(status.status).toBe("none");
    expect(status.recurringSupported).toBe(false);
  });
});
