import {
  ArrowLeft,
  AtSign,
  BadgeDollarSign,
  Bot,
  Boxes,
  Check,
  Copy,
  Download,
  Eye,
  GitCompare,
  Heart,
  Library,
  PackagePlus,
  Receipt,
  Share2,
  ShoppingCart,
  Store,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import { marketLicenseMeta } from "../models/market-kind";
import { formatMarketPriceKrw } from "../models/market-price";
import { marketRightsSummary, type MarketRightId } from "../models/market-rights-summary";
import type { MarketDetailFocusTab } from "../pages/market-resource-detail-csv";
import "./market-detail-head.css";

import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

export interface MarketDetailHeadProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly returnTo: string;
  readonly returnLabel: string;
  readonly termsHref: string;
  readonly locationState: unknown;
  readonly focusTab: MarketDetailFocusTab;
  readonly focusOptions: readonly { id: MarketDetailFocusTab; label: string }[];
  readonly onFocus: (next: MarketDetailFocusTab) => void;
  readonly copied: boolean;
  readonly onCopy: () => void;
  readonly onExport: () => void;
  /** 첫 화면의 주인공이 될 소재 그림. */
  readonly children: ReactNode;
}

const RIGHT_ICON: Readonly<Record<MarketRightId, LucideIcon>> = {
  commercial: BadgeDollarSign, credit: AtSign, share: Share2, ai: Bot,
};

/**
 * 상세 첫 화면: 소재 그림 하나, 이름, 값, 이용 조건 그림 넷, 행동 하나.
 * 비교·보관함·보기 전환·주소 복사·CSV·만든 곳은 더보기에 있다.
 */
export function MarketDetailHead({
  record, returnTo, returnLabel, termsHref, locationState, focusTab, focusOptions, onFocus, copied, onCopy, onExport, children,
}: MarketDetailHeadProps) {
  const t = useBilingual("MarketDetailHead");
  const { cartCount } = useMarketCart();
  const { isWishlisted, toggleWishlist } = useMarketWishlist();
  const wished = isWishlisted(record.id);
  const cartLabel = t("장바구니", "Cart");
  const listedPrice = record.catalog?.priceKrw ?? (record.access === "free" ? 0 : undefined);
  const hasPrice = typeof listedPrice === "number" && Number.isSafeInteger(listedPrice) && listedPrice >= 0;
  const publisherName = record.publisher?.name;

  const more: MoreItem[] = [
    ...(publisherName ? [{ label: publisherName, icon: Store, to: `/market/creator/${encodeURIComponent(record.publisher.id)}` }] : []),
    { label: wished ? t("찜 해제", "Remove from wishlist") : t("찜하기", "Add to wishlist"), icon: Heart, onSelect: () => toggleWishlist(record) },
    { label: cartLabel, icon: ShoppingCart, to: "/market/cart" },
    ...focusOptions.map((option) => ({
      label: option.label,
      icon: focusTab === option.id ? Check : Eye,
      active: focusTab === option.id,
      onSelect: () => onFocus(option.id),
    })),
    { label: t("작품 재료", "Project materials"), icon: Wrench, to: "/studio/assets" },
    { label: t("같은 종류", "Same kind"), icon: Boxes, to: `/market/browse?kind=${encodeURIComponent(record.kind)}` },
    { label: t("비교함", "Compare"), icon: GitCompare, to: "/market/compare" },
    { label: t("찜한 소재", "Wishlist"), icon: Heart, to: "/market/wishlist" },
    { label: t("내 소재", "My materials"), icon: Library, to: "/market/library" },
    { label: t("주문 내역", "Orders"), icon: Receipt, to: "/market/orders" },
    { label: t("판매자 센터", "Seller center"), icon: PackagePlus, to: "/market/seller" },
    { label: copied ? t("복사됨", "Copied") : t("주소 복사", "Copy link"), icon: copied ? Check : Copy, onSelect: onCopy },
    { label: t("사양 CSV", "Spec CSV"), icon: Download, onSelect: onExport },
  ];

  return (
    <header className="market-detail-head">
      <nav className="market-detail-head__bar" aria-label={t("마켓", "Market")}>
        <Link href={returnTo} className="market-detail-head__back" aria-label={returnLabel} title={returnLabel}>
          <ArrowLeft size={20} aria-hidden="true" />
          <span aria-hidden="true">{t("목록", "List")}</span>
        </Link>
        {cartCount > 0 ? (
          <Link href="/market/cart" className="market-detail-head__cart">
            <ShoppingCart size={20} aria-hidden="true" />
            <span>{`${cartLabel} ${cartCount}`}</span>
          </Link>
        ) : null}
        <MoreMenu label={t("더보기", "More")} items={more} />
      </nav>
      <div className="market-detail-head__stage">{children}</div>
      <div
        data-testid="market-detail-quick-actions"
        role="group"
        aria-label={t("이름·가격·사용권", "Name, price, license")}
        className="market-detail-head__facts"
      >
        <h1 id="market-detail-name" className="market-detail-head__title">{record.name}</h1>
        {hasPrice ? (
          <strong className="market-detail-head__price">
            <span className="sr-only">{t("표시 가격", "Listed price")}</span>
            <span>
              {listedPrice === 0 ? t("무료", "Free")
                : t(formatMarketPriceKrw(listedPrice), `KRW ${listedPrice.toLocaleString("en-US")}`)}
            </span>
          </strong>
        ) : null}
        <Link
          {...{ href: termsHref, state: locationState }}
          className="market-detail-head__rights"
          aria-label={t("이용 조건 확인", "Check usage terms")}
          title={marketLicenseMeta(record.license).label}
        >
          {marketRightsSummary(record).map((right) => {
            const Icon = RIGHT_ICON[right.id];
            return (
              <span key={right.id} className="market-detail-head__right" data-clear={right.clear}>
                <span className="market-detail-head__right-mark"><Icon size={20} aria-hidden="true" /></span>
                <span>{t(right.ko, right.en)}</span>
              </span>
            );
          })}
        </Link>
        <Link
          href={`/market/fit-lab?slug=${encodeURIComponent(record.id)}`}
          className="market-detail-head__primary"
          aria-label={t("원고 위 시험 (Fit Lab)", "Test in Fit Lab")}
        >
          {t("원고 위 시험", "Test in Fit Lab")}
        </Link>
      </div>
    </header>
  );
}
