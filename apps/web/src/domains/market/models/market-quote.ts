import { CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW } from "@toonstudio/contracts/creator-marketplace-resource-sorting";

import type { MarketplaceCommerceQuote } from "@toonstudio/core/commerce";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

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
    && quote.paymentMethods.every((method) => typeof method === "string")
    && new Set(quote.paymentMethods).size === quote.paymentMethods.length
    && typeof quote.alreadyEntitled === "boolean"
    && typeof quote.checkoutEnabled === "boolean"
    && (quote.operationMode === "free" || quote.operationMode === "paid")
    && quote.checkoutRequired === (quote.operationMode === "paid" && quote.amount > 0 && !quote.alreadyEntitled)
    && (quote.operationMode !== "free" || quote.amount === 0);
}
