import {
  ArrowLeft,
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
  ShieldCheck,
  ShoppingCart,
  Store,
  Tag,
  Wrench,
} from "lucide-react";

import { useMarketCart } from "../hooks/use-market-cart";
import { marketLicenseMeta } from "../models/market-kind";
import { formatMarketPriceKrw } from "../models/market-price";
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
}

/**
 * 상세 머리: 돌아가는 길, 이름, 돈·사용권·출처 세 가지 사실, 행동 하나.
 * 비교·보관함·보기 전환·주소 복사·CSV는 더보기에 있다.
 */
export function MarketDetailHead({
  record, returnTo, returnLabel, termsHref, locationState, focusTab, focusOptions, onFocus, copied, onCopy, onExport,
}: MarketDetailHeadProps) {
  const t = useBilingual("MarketDetailHead");
  const { cartCount } = useMarketCart();
  const cartLabel = t("장바구니", "Cart");
  const license = marketLicenseMeta(record.license);
  const listedPrice = record.catalog?.priceKrw;
  const hasPrice = typeof listedPrice === "number" && Number.isSafeInteger(listedPrice) && listedPrice >= 0;
  const publisherName = record.publisher?.name;

  const more: MoreItem[] = [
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
        <Link href="/market/cart" className="market-detail-head__cart">
          <ShoppingCart size={20} aria-hidden="true" />
          <span>{cartCount > 0 ? `${cartLabel} ${cartCount}` : cartLabel}</span>
        </Link>
        <MoreMenu label={t("더보기", "More")} items={more} />
      </nav>
      <h1 id="market-detail-name" className="market-detail-head__title">{record.name}</h1>
      <div
        data-testid="market-detail-quick-actions"
        role="group"
        aria-label={t("가격·사용권·출처", "Price, license, source")}
        className="market-detail-head__facts"
      >
        <ul className="market-detail-head__fact-list">
          {hasPrice ? (
            <li className="market-detail-head__fact">
              <Tag size={18} aria-hidden="true" />
              <span className="sr-only">{t("표시 가격", "Listed price")}</span>
              <strong className="market-detail-list-price">
                {listedPrice === 0 ? t("무료", "Free")
                  : t(formatMarketPriceKrw(listedPrice), `KRW ${listedPrice.toLocaleString("en-US")}`)}
              </strong>
            </li>
          ) : null}
          <li className="market-detail-head__fact">
            <ShieldCheck size={18} aria-hidden="true" />
            <span className="sr-only">{license.label}</span>
            <Link
              {...{ href: termsHref, state: locationState }}
              className="market-detail-head__fact-link"
              aria-label={t("이용 조건 확인", "Check usage terms")}
              title={license.label}
            >
              <span aria-hidden="true">{license.label}</span>
            </Link>
          </li>
          {publisherName ? (
            <li className="market-detail-head__fact">
              <Store size={18} aria-hidden="true" />
              <Link href={`/market/creator/${encodeURIComponent(record.publisher.id)}`} className="market-detail-head__fact-link">
                {publisherName}
              </Link>
            </li>
          ) : null}
        </ul>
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
