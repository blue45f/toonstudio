import {
  ArrowLeft,
  AtSign,
  BadgeDollarSign,
  Bot,
  Boxes,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FlaskConical,
  GitCompare,
  Heart,
  Library,
  LogIn,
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
import { useMarketGuestLoginNoticeState } from "../hooks/use-market-guest-login-notice";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import { shouldInterceptMarketAcquireAsLogin } from "../models/market-guest-login-notice";
import { marketLicenseMeta } from "../models/market-kind";
import { canBypassMarketPurchaseForStudio } from "../models/market-price";
import { marketRightsSummary, type MarketRightId } from "../models/market-rights-summary";
import type { MarketStudioHandoff } from "../models/market-studio-handoff";
import type { MarketDetailFocusTab } from "../pages/market-resource-detail-csv";
import { MarketCartButton } from "./MarketCartButton";
import { useMarketCardPrice } from "./use-market-card-price";
import "./market-detail-head.css";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { buttonClass } from "@/shared/components/ui/button-utils";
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
  readonly studioHandoff?: MarketStudioHandoff;
  readonly acquired?: boolean;
  readonly onOpenAcquisition?: () => void;
  /** 첫 화면의 주인공이 될 소재 그림. */
  readonly children: ReactNode;
}

const RIGHT_ICON: Readonly<Record<MarketRightId, LucideIcon>> = {
  commercial: BadgeDollarSign, credit: AtSign, share: Share2, ai: Bot,
};

/**
 * 상세 첫 화면: 소재 그림, 이름, 값, 이용 조건 넷, Studio 바로 적용(주 행동)과
 * 담기·장바구니·원고 위 시험(보조 행동).
 */
export function MarketDetailHead({
  record,
  returnTo,
  returnLabel,
  termsHref,
  locationState,
  focusTab,
  focusOptions,
  onFocus,
  copied,
  onCopy,
  onExport,
  studioHandoff: studioHandoffProp,
  acquired: acquiredProp,
  onOpenAcquisition,
  children,
}: MarketDetailHeadProps) {
  const t = useBilingual("MarketDetailHead");
  const { cartCount } = useMarketCart();
  const { isWishlisted, toggleWishlist } = useMarketWishlist();
  const { isAcquired } = useMarketLibrary();
  const defaultStudioHandoff = useMarketStudioHandoff(record);
  const studioHandoff = studioHandoffProp ?? defaultStudioHandoff;
  const acquired = acquiredProp ?? isAcquired(record.id);
  const guestLoginState = useMarketGuestLoginNoticeState();
  const guestMustLogin = shouldInterceptMarketAcquireAsLogin(guestLoginState);
  const wished = isWishlisted(record.id);
  const cartLabel = t("장바구니", "Cart");
  const price = useMarketCardPrice(record);
  const pricePending = price.kind === "pending" && !acquired;
  const canOpenInStudio = canBypassMarketPurchaseForStudio(price.kind, acquired);
  const requiresPurchase = !pricePending && !canOpenInStudio;
  const publisherName = record.publisher?.name;

  const handlePrimaryAcquire = () => {
    if (onOpenAcquisition) {
      onOpenAcquisition();
      return;
    }
    if (guestMustLogin) {
      requestAuthModalOpen({
        reason: "protected-action",
        source: "market-resource-library",
        mode: "login",
      });
    }
  };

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

  const backLabel = t("목록", "List");
  const backAriaLabel = returnLabel.toLowerCase().includes(backLabel.toLowerCase())
    ? returnLabel
    : `${backLabel} · ${returnLabel}`;

  return (
    <header className="market-detail-head">
      <nav className="market-detail-head__bar" aria-label={t("마켓", "Market")}>
        <Link href={returnTo} className="market-detail-head__back" aria-label={backAriaLabel} title={returnLabel}>
          <ArrowLeft size={20} aria-hidden="true" />
          <span aria-hidden="true">{backLabel}</span>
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
        <h1 id="market-detail-name" className="market-detail-head__title [word-break:keep-all]">{record.name}</h1>
        <strong className="market-detail-head__price" data-market-price={price.kind}>
          <span className="sr-only">{t("표시 가격", "Listed price")}</span>
          <span>{price.label}</span>
          {price.caption ? (
            <span className="ml-1.5 block text-xs font-normal text-fg-2 sm:inline">{price.caption}</span>
          ) : null}
        </strong>
        <Link
          {...{ href: termsHref, state: locationState }}
          className="market-detail-head__rights"
          title={record.license ? marketLicenseMeta(record.license).label : undefined}
        >
          {marketRightsSummary(record).map((right, index) => {
            const Icon = RIGHT_ICON[right.id];
            return (
              <span key={right.id} className="market-detail-head__right" data-clear={right.clear}>
                {index > 0 ? " " : null}
                <span className="market-detail-head__right-mark"><Icon size={20} aria-hidden="true" /></span>
                <span>{t(right.ko, right.en)}</span>
              </span>
            );
          })}
          <span className="sr-only">{t(" · 이용 조건 확인", " · Check usage terms")}</span>
        </Link>
        {pricePending ? (
          <button
            type="button"
            disabled
            className="market-detail-head__primary cursor-not-allowed border-0 opacity-60 [word-break:keep-all]"
            data-testid="market-detail-primary-studio-cta"
          >
            {t("가격 확인 중…", "Checking price…")}
          </button>
        ) : requiresPurchase ? (
          <button
            type="button"
            onClick={handlePrimaryAcquire}
            className="market-detail-head__primary cursor-pointer border-0 [word-break:keep-all]"
            data-testid="market-detail-primary-studio-cta"
          >
            {guestMustLogin
              ? t("로그인하고 구매하기", "Sign in to buy")
              : t("구매하고 스튜디오에서 열기", "Buy & open in Studio")}
          </button>
        ) : (
          <Link
            href={studioHandoff.href}
            className="market-detail-head__primary [word-break:keep-all]"
            data-testid="market-detail-primary-studio-cta"
          >
            {studioHandoff.actionLabel}
          </Link>
        )}
        <div className="col-span-full grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
          {acquired ? (
            <Link
              href={`/market/library?resource=${encodeURIComponent(record.id)}`}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "h-auto min-h-11 w-full gap-1.5 border-good/40 text-good hover:bg-good/10 whitespace-normal [word-break:keep-all]",
              })}
            >
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>{t("내 소재에 보관됨", "Saved in my materials")}</span>
            </Link>
          ) : onOpenAcquisition || guestMustLogin ? (
            <button
              type="button"
              onClick={handlePrimaryAcquire}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "h-auto min-h-11 w-full gap-1.5 border-accent/60 text-accent hover:bg-accent/10 whitespace-normal [word-break:keep-all]",
              })}
            >
              {guestMustLogin ? (
                <LogIn className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Download className="size-4 shrink-0" aria-hidden="true" />
              )}
              <span>{guestMustLogin ? t("로그인하고 담기", "Sign in to save") : t("내 소재에 추가", "Save to library")}</span>
            </button>
          ) : null}
          {!acquired ? (
            <MarketCartButton resourceId={record.id} resourceName={record.name} className="w-full" />
          ) : null}
          <Link
            href={`/market/fit-lab?slug=${encodeURIComponent(record.id)}`}
            aria-label={t("원고 위 시험 (Fit Lab)", "Test in Fit Lab")}
            className={buttonClass({
              variant: "ghost",
              size: "sm",
              className: "h-auto min-h-11 w-full gap-1.5 text-fg-2 hover:text-accent whitespace-normal [word-break:keep-all] sm:col-span-2 lg:col-span-1",
            })}
          >
            <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
            <span>{t("원고 위 시험", "Test in Fit Lab")}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
