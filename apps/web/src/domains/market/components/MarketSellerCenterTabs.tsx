import { Store } from "lucide-react";

import {
  SELLER_CENTER_TABS,
  type SellerCenterTabId,
} from "../models/market-seller-center";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { CreatorMarketplaceResourcePublisherQuerySchema } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface MarketSellerCenterTabsProps {
  readonly activeTab: SellerCenterTabId;
  readonly userId?: string | null;
  readonly className?: string;
}

/**
 * 판매자 센터·소재 등록·패키지 관리 3대 정본 탭과 UUID 검증된 내 스토어 바로가기.
 */
export function MarketSellerCenterTabs({
  activeTab,
  userId,
  className,
}: MarketSellerCenterTabsProps) {
  const bt = useBilingual("MarketSellerCenterTabs");
  const parsedPublisher = userId
    ? CreatorMarketplaceResourcePublisherQuerySchema.safeParse(userId)
    : null;
  const storefrontHref = parsedPublisher?.success
    ? `/market/creator/${encodeURIComponent(parsedPublisher.data.toLowerCase())}`
    : null;

  return (
    <nav
      aria-label={bt("판매자 센터 메뉴", "Seller center navigation")}
      data-testid="market-seller-center-tabs"
      className={cn(
        "mt-3 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-2 [word-break:keep-all]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {SELLER_CENTER_TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={buttonClass({
                variant: active ? "solid" : "ghost",
                size: "sm",
                className: "min-h-11 rounded-lg px-3.5 [word-break:keep-all]",
              })}
            >
              {bt(tab.label[0], tab.label[1])}
            </Link>
          );
        })}
      </div>
      {storefrontHref ? (
        <Link
          href={storefrontHref}
          data-testid="market-seller-open-storefront"
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 gap-1.5 rounded-lg [word-break:keep-all]",
          })}
        >
          <Store className="size-4 shrink-0" aria-hidden="true" />
          <span>{bt("내 스토어 열기", "Open my storefront")}</span>
        </Link>
      ) : null}
    </nav>
  );
}
