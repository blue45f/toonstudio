import { useCommerceConfig } from "../hooks/use-commerce-config";
import { resolveMarketCardPrice } from "../models/market-price";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 목록과 미리보기는 동일한 공개 가격을 읽는다. 실제 결제 금액은 기존 견적 단계에서 확정한다. */
export function useMarketCardPrice(record: CreatorMarketplaceResourceRecord) {
  const t = useBilingual("MarketResourceCard");
  const { config, isPaidMode, loading } = useCommerceConfig();
  const catalogPriceKrw = record.catalog?.priceKrw;
  if (loading && (typeof catalogPriceKrw !== "number" || !Number.isSafeInteger(catalogPriceKrw) || catalogPriceKrw < 0)) {
    return { kind: "pending", label: t("가격 확인 중", "Checking price"), caption: null } as const;
  }
  const price = resolveMarketCardPrice({
    isPaidMode,
    catalogPriceKrw,
    defaultPriceKrw: config?.defaultMarketPriceKrw,
  });
  return {
    kind: price.kind,
    label: price.kind === "free" ? t("무료", "Free")
      : price.kind === "paid-unknown" ? t("유료", "Paid") : t(price.label, `KRW ${price.label.replace(/원$/u, "")}`),
    caption: price.caption ? t("표준 가격", "Standard price") : null,
  };
}
