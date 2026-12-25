import {
  CommerceOrderPublicEntrySchema,
  CommerceOrderReceiptSchema,
  type CommerceOrderPublicEntry,
  type CommerceOrderReceipt,
  type CommercePaymentMethod,
  type CommerceProvider,
  type CommerceProviderMode,
  type MarketplaceCommerceQuote,
} from "@toonstudio/contracts/commerce";

import { api, isAppApiError } from "@/platform/api";

export const COMMERCE_ORDER_ALREADY_CONSUMED_CODE = "commerce_order_already_consumed";

const ALREADY_CONSUMED_DEFAULT_MESSAGE =
  "이미 다운로드하거나 스튜디오에서 사용한 주문은 직접 취소할 수 없어요. 환불이 필요하면 고객 지원으로 문의해 주세요.";

export class CommerceOrderAlreadyConsumedError extends Error {
  readonly status = 409;
  readonly code = COMMERCE_ORDER_ALREADY_CONSUMED_CODE;

  constructor(message = ALREADY_CONSUMED_DEFAULT_MESSAGE) {
    super(message);
    this.name = "CommerceOrderAlreadyConsumedError";
  }
}

export function isCommerceOrderAlreadyConsumedError(error: unknown): boolean {
  if (error instanceof CommerceOrderAlreadyConsumedError) return true;
  if (isAppApiError(error)) {
    if (error.code?.toLowerCase() === COMMERCE_ORDER_ALREADY_CONSUMED_CODE) return true;
    const cause = error.cause as { data?: { code?: unknown } } | undefined;
    if (
      error.status === 409
      && typeof cause?.data?.code === "string"
      && cause.data.code.toLowerCase() === COMMERCE_ORDER_ALREADY_CONSUMED_CODE
    ) {
      return true;
    }
  }
  if (error && typeof error === "object") {
    const candidate = error as { code?: unknown; data?: { code?: unknown } };
    if (
      typeof candidate.code === "string"
      && candidate.code.toLowerCase() === COMMERCE_ORDER_ALREADY_CONSUMED_CODE
    ) {
      return true;
    }
    if (
      typeof candidate.data?.code === "string"
      && candidate.data.code.toLowerCase() === COMMERCE_ORDER_ALREADY_CONSUMED_CODE
    ) {
      return true;
    }
  }
  return false;
}

export interface MarketCommerceOrder extends CommerceOrderPublicEntry {
  clientKey: string | null;
  mockPaymentKey: string | null;
  paymentMethods: readonly CommercePaymentMethod[];
  policyNotice: string;
}

export interface CommerceConfigResponse {
  operationMode: "free" | "paid";
  provider: CommerceProvider;
  providerMode: CommerceProviderMode | null;
  checkoutEnabled: boolean;
  disabledReason: string | null;
  clientKey: string | null;
  currency: "KRW";
  paymentMethods: readonly CommercePaymentMethod[];
  defaultMarketPriceKrw: number;
  policyNotice: string;
  termsVersion: string;
}

export function getCommerceConfig(): Promise<CommerceConfigResponse> {
  return api.get<CommerceConfigResponse>("/commerce/config", { cache: "no-store" });
}

export function getMarketplaceCommerceQuote(
  resourceId: string,
  signal?: AbortSignal,
): Promise<MarketplaceCommerceQuote> {
  return api.get<MarketplaceCommerceQuote>(
    "/commerce/market/" + encodeURIComponent(resourceId) + "/quote",
    { cache: "no-store", signal },
  );
}

export function createMarketplaceCommerceOrder(
  resourceId: string,
  requestId: string,
): Promise<MarketCommerceOrder> {
  return api.post<MarketCommerceOrder>(
    "/commerce/market/" + encodeURIComponent(resourceId) + "/orders",
    { requestId, acceptedTerms: true },
  );
}

export function confirmMarketplaceCommercePayment(input: {
  paymentKey: string;
  orderId: string;
  amount: number;
}): Promise<CommerceOrderPublicEntry> {
  return api.post<CommerceOrderPublicEntry>("/commerce/confirm", input);
}

export function listMyCommerceOrders(): Promise<{
  items: CommerceOrderPublicEntry[];
}> {
  return api.get("/commerce/orders", { cache: "no-store" });
}

export async function fetchMyCommerceOrderReceipt(
  orderId: string,
  signal?: AbortSignal,
): Promise<CommerceOrderReceipt> {
  const payload = await api.get<unknown>(
    "/commerce/orders/" + encodeURIComponent(orderId) + "/receipt",
    { cache: "no-store", signal },
  );
  const direct = CommerceOrderReceiptSchema.safeParse(payload);
  if (direct.success) return direct.data;
  if (payload && typeof payload === "object" && "receipt" in payload && payload.receipt) {
    return CommerceOrderReceiptSchema.parse((payload as { receipt: unknown }).receipt);
  }
  return CommerceOrderReceiptSchema.parse(payload);
}

export async function cancelMyCommerceOrder(
  orderId: string,
  reason?: string,
): Promise<CommerceOrderPublicEntry> {
  const trimmedReason = reason?.trim();
  try {
    const payload = await api.post<unknown>(
      "/commerce/orders/" + encodeURIComponent(orderId) + "/cancel",
      trimmedReason ? { reason: trimmedReason } : {},
    );
    const direct = CommerceOrderPublicEntrySchema.safeParse(payload);
    if (direct.success) return direct.data;
    if (payload && typeof payload === "object" && "order" in payload && payload.order) {
      return CommerceOrderPublicEntrySchema.parse((payload as { order: unknown }).order);
    }
    return CommerceOrderPublicEntrySchema.parse(payload);
  } catch (caught) {
    if (isCommerceOrderAlreadyConsumedError(caught)) {
      const serverMessage =
        isAppApiError(caught)
          && caught.cause
          && typeof caught.cause === "object"
          && "data" in caught.cause
          && caught.cause.data
          && typeof caught.cause.data === "object"
          && typeof (caught.cause.data as { message?: unknown }).message === "string"
          && (caught.cause.data as { message: string }).message.trim().length > 0
          ? (caught.cause.data as { message: string }).message.trim()
          : ALREADY_CONSUMED_DEFAULT_MESSAGE;
      throw new CommerceOrderAlreadyConsumedError(serverMessage);
    }
    throw caught;
  }
}
