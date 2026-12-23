import { CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW } from "@toonstudio/contracts/creator-marketplace-resource-sorting";

import type { CommercePaymentMethod, MarketplaceCommerceQuote } from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

type BilingualFn = (ko: string, en: string) => string;

// 표시 이름이 있는 결제 수단만 허용하고, 계약에 항목이 추가되면 타입 검사에서 누락을 잡는다.
const paymentMethodLabels: Record<CommercePaymentMethod, (t: BilingualFn) => string> = {
  card: (t) => t("신용·체크카드", "Credit/debit card"),
  apple_pay: () => "Apple Pay",
  samsung_pay: () => "Samsung Pay",
  naver_pay: (t) => t("네이버페이", "Naver Pay"),
  kakao_pay: (t) => t("카카오페이", "Kakao Pay"),
  toss_pay: (t) => t("토스페이", "Toss Pay"),
  bank_transfer: (t) => t("계좌이체", "Bank transfer"),
  virtual_account: (t) => t("가상계좌", "Virtual account"),
  mobile: (t) => t("휴대폰 결제", "Mobile payment"),
};

export function paymentMethodLabel(method: CommercePaymentMethod, t: BilingualFn): string {
  return paymentMethodLabels[method](t);
}

/** 결제 중단 사유 코드를 화면 문구로 안전하게 변환한다. */
export function isNativePurchaseUnavailable(quote: MarketplaceCommerceQuote): boolean {
  return !quote.checkoutEnabled && quote.disabledReason === "commerce_native_purchase_unavailable";
}

export function nativePurchaseUnavailableMessage(t: BilingualFn): string {
  return t("안전한 결제 정산 전환을 준비 중이에요. 현재 새 유료 구매를 시작할 수 없어요.", "We are preparing a safe payment settlement transition. New paid purchases are temporarily unavailable.");
}

/** 장바구니와 결제 화면에서 다시 받은 견적을 같은 기준으로 검증한다. */
export function isMarketQuoteForRecord(
  quote: MarketplaceCommerceQuote | null,
  record: CreatorMarketplaceResourceRecord,
): quote is MarketplaceCommerceQuote {
  return quote != null && quote.resourceId === record.id
    && quote.productType === "market-resource"
    && quote.productId === `${record.publisher.id.trim()}/${record.packageId.trim()}`
    && quote.currency === "KRW"
    && Number.isSafeInteger(quote.amount)
    && quote.amount >= 0 && quote.amount <= CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW
    && typeof quote.policyNotice === "string"
    && Array.isArray(quote.paymentMethods)
    && quote.paymentMethods.every((method) => typeof method === "string" && Object.hasOwn(paymentMethodLabels, method))
    && new Set(quote.paymentMethods).size === quote.paymentMethods.length
    && typeof quote.alreadyEntitled === "boolean"
    && typeof quote.checkoutEnabled === "boolean"
    && (quote.operationMode === "free" || quote.operationMode === "paid")
    && quote.checkoutRequired === (quote.operationMode === "paid" && quote.amount > 0 && !quote.alreadyEntitled)
    && (quote.operationMode !== "free" || quote.amount === 0);
}
