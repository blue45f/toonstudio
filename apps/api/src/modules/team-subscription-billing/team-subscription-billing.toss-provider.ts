/**
 * team-subscription-billing.toss-provider.ts — Toss 빌링키(정기결제) API 호출.
 *
 * 보류(parked): 사업자 등록 전이라 실제 결제를 하지 않으므로 이 파일은
 * 어떤 서비스에서도 참조하지 않는다. 사업자 등록·Toss 빌링 승인 뒤
 * team-subscription-billing.service.ts에서 다시 연결할 수 있도록 남겨 둔다.
 * 단건 결제(supporter-toss.provider.ts)와 같은 인증·타임아웃·멱등성 규칙을
 * 재사용한다. 같은 Toss 시크릿 키와 apiBaseUrl을 쓴다.
 * 빌링키는 서버에서만 보관하고 클라이언트에는 절대 반환하지 않는다.
 */
import { pinnedExternalFetchJson } from "../production-collaboration/production-integration-http";

import type { SupporterPaymentConfig } from "../supporter-payment/supporter-payment.config";

export interface TossBillingAuthorization {
  readonly billingKey: string;
  readonly cardCompany?: string | null;
  readonly cardNumber?: string | null;
  readonly customerKey?: string | null;
}

export interface TossBillingPayment {
  readonly paymentKey: string;
  readonly orderId: string;
  readonly orderName?: string;
  readonly status: string;
  readonly currency: string;
  readonly totalAmount: number;
  readonly balanceAmount?: number;
  readonly method?: string | null;
  readonly approvedAt?: string | null;
  readonly receipt?: { readonly url?: string | null } | null;
}

function authorization(secretKey: string): string {
  return `Basic ${Buffer.from(`${secretKey}:`, "utf8").toString("base64")}`;
}

function requireServer(config: SupporterPaymentConfig): string {
  if (!config.serverReady || !config.secretKey) {
    throw new Error("team_subscription_toss_not_configured");
  }
  return config.secretKey;
}

/** 빌링키 발급. authKey는 Toss 결제창 SDK가 발급한 1회용 키, customerKey는 가맹점 고객 식별자다. */
export async function issueTossBillingKey(input: {
  config: SupporterPaymentConfig;
  authKey: string;
  customerKey: string;
}): Promise<TossBillingAuthorization> {
  const secretKey = requireServer(input.config);
  return pinnedExternalFetchJson<TossBillingAuthorization>(
    `${input.config.apiBaseUrl}/v1/billing/authorizations/issue`,
    {
      method: "POST",
      headers: {
        Authorization: authorization(secretKey),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ authKey: input.authKey, customerKey: input.customerKey }),
    },
    input.config.timeoutMs,
  );
}

/** 저장된 빌링키로 월 정기결제를 승인한다. */
export async function chargeTossBillingKey(input: {
  config: SupporterPaymentConfig;
  billingKey: string;
  customerKey: string;
  amount: number;
  orderId: string;
  orderName: string;
  idempotencyKey: string;
}): Promise<TossBillingPayment> {
  const secretKey = requireServer(input.config);
  return pinnedExternalFetchJson<TossBillingPayment>(
    `${input.config.apiBaseUrl}/v1/billing/${encodeURIComponent(input.billingKey)}`,
    {
      method: "POST",
      headers: {
        Authorization: authorization(secretKey),
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        customerKey: input.customerKey,
        amount: input.amount,
        orderId: input.orderId,
        orderName: input.orderName,
      }),
    },
    input.config.timeoutMs,
  );
}

/** 승인 결과가 불확실할 때 주문번호로 결제 상태를 다시 조회한다. */
export async function queryTossBillingPaymentByOrderId(input: {
  config: SupporterPaymentConfig;
  orderId: string;
}): Promise<TossBillingPayment> {
  const secretKey = requireServer(input.config);
  return pinnedExternalFetchJson<TossBillingPayment>(
    `${input.config.apiBaseUrl}/v1/payments/orders/${encodeURIComponent(input.orderId)}`,
    {
      method: "GET",
      headers: { Authorization: authorization(secretKey) },
    },
    input.config.timeoutMs,
  );
}
