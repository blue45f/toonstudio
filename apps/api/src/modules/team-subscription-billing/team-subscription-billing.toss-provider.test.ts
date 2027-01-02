import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pinned = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../platform/adapters/network/pinned-fetch", () => ({
  pinnedPublicFetch: pinned.fetch,
}));

import {
  chargeTossBillingKey,
  issueTossBillingKey,
  queryTossBillingPaymentByOrderId,
} from "./team-subscription-billing.toss-provider";

import type { SupporterPaymentConfig } from "../supporter-payment/supporter-payment.config";

const config: SupporterPaymentConfig = {
  checkoutEnabled: true,
  serverReady: true,
  mode: "test",
  clientKey: "test_ck_example",
  secretKey: "test_sk_example",
  apiBaseUrl: "https://api.tosspayments.com",
  timeoutMs: 5_000,
  liveAllowed: false,
  disabledReason: null,
};

function jsonResponse(body: unknown, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    body: Buffer.from(JSON.stringify(body)),
    headers: {},
  };
}

describe("Toss 빌링키 프로바이더", () => {
  beforeEach(() => {
    pinned.fetch.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("빌링키 발급은 /v1/billing/authorizations/issue에 authKey와 customerKey를 보낸다", async () => {
    const fetchMock = pinned.fetch.mockResolvedValue(
      jsonResponse({ billingKey: "billing-key-1", customerKey: "customer-team-1" }),
    );
    const result = await issueTossBillingKey({
      config,
      authKey: "auth-key-1",
      customerKey: "customer-team-1",
    });
    expect(result.billingKey).toBe("billing-key-1");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.tosspayments.com/v1/billing/authorizations/issue");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from("test_sk_example:", "utf8").toString("base64")}`,
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      authKey: "auth-key-1",
      customerKey: "customer-team-1",
    });
  });

  it("빌링키 과금은 /v1/billing/{billingKey}에 금액·주문번호와 멱등성 키를 보낸다", async () => {
    const fetchMock = pinned.fetch.mockResolvedValue(
      jsonResponse({
        paymentKey: "pay_1",
        orderId: "TS_TEAM_SUB_1",
        status: "DONE",
        currency: "KRW",
        totalAmount: 34_000,
      }),
    );
    const result = await chargeTossBillingKey({
      config,
      billingKey: "billing-key-1",
      customerKey: "customer-team-1",
      amount: 34_000,
      orderId: "TS_TEAM_SUB_1",
      orderName: "ToonStudio 팀 요금제 월 구독료",
      idempotencyKey: "idem-1",
    });
    expect(result.status).toBe("DONE");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.tosspayments.com/v1/billing/billing-key-1");
    expect(init?.headers).toMatchObject({ "Idempotency-Key": "idem-1" });
    expect(JSON.parse(String(init?.body))).toEqual({
      customerKey: "customer-team-1",
      amount: 34_000,
      orderId: "TS_TEAM_SUB_1",
      orderName: "ToonStudio 팀 요금제 월 구독료",
    });
  });

  it("주문 조회는 /v1/payments/orders/{orderId}를 조회한다", async () => {
    const fetchMock = pinned.fetch.mockResolvedValue(
      jsonResponse({
        paymentKey: "pay_1",
        orderId: "TS_TEAM_SUB_1",
        status: "DONE",
        currency: "KRW",
        totalAmount: 34_000,
      }),
    );
    const result = await queryTossBillingPaymentByOrderId({ config, orderId: "TS_TEAM_SUB_1" });
    expect(result.paymentKey).toBe("pay_1");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.tosspayments.com/v1/payments/orders/TS_TEAM_SUB_1",
    );
  });

  it("서버 설정이 없으면 Toss를 호출하지 않고 실패한다", async () => {
    const fetchMock = pinned.fetch;
    await expect(
      issueTossBillingKey({
        config: { ...config, serverReady: false, secretKey: null },
        authKey: "auth-key-1",
        customerKey: "customer-team-1",
      }),
    ).rejects.toThrow("team_subscription_toss_not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
