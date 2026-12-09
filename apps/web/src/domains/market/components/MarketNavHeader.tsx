import {
  Boxes,
  ChevronDown,
  GitCompareArrows,
  Heart,
  Library,
  PackagePlus,
  Palette,
  ReceiptText,
  ShoppingCart,
  Search,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { useLocation } from "react-router-dom";

import { useMarketCompare } from "../hooks/use-market-compare";
import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketWishlist } from "../hooks/use-market-wishlist";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

interface MarketNavHeaderProps {
  readonly className?: string;
}

type MarketPlaceId = "find" | "library" | "wishlist" | "seller";

const MARKET_PLACES: ReadonlyArray<{
  readonly id: MarketPlaceId;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly label: readonly [string, string];
}> = [
  // "찾아보기"의 도착지는 목록(/market/browse)이다 — 마켓 홈(/market)은 상단 브랜드 링크가 맡는다 (personal P-10).
  { id: "find", href: "/market/browse", icon: Search, label: ["찾아보기", "Browse"] },
  { id: "library", href: "/market/library", icon: Library, label: ["내 소재", "My assets"] },
  { id: "wishlist", href: "/market/wishlist", icon: Heart, label: ["찜한 소재", "Wishlist"] },
  // 판매 진입은 판매자 센터 하나만 노출한다 (S1-5). 등록·관리는 센터의 탭이다.
  { id: "seller", href: "/market/seller", icon: PackagePlus, label: ["판매자 센터", "Seller center"] },
];

/** 후보를 고른 뒤 쓰는 보조 도구 — 상단 탭이 아니라 "선택 도구"로 묶는다. */
const SELECTION_TOOLS: ReadonlyArray<{
  readonly href: "/market/fit" | "/market/compare";
  readonly icon: LucideIcon;
  readonly shortLabel: readonly [string, string];
  readonly label: readonly [string, string];
}> = [
  {
    href: "/market/fit",
    icon: ShieldCheck,
    shortLabel: ["조건 맞춤", "Fit check"],
    label: ["제작 조건으로 맞는 리소스 찾기", "Find resources that fit your production"],
  },
  {
    href: "/market/compare",
    icon: GitCompareArrows,
    shortLabel: ["후보 비교", "Compare"],
    label: ["후보 리소스 비교하기", "Compare candidate resources"],
  },
];

/** 현재 경로가 어느 마켓 장소에 속하는지 — 강조 표시(active)와 정확한 현재 위치(current)를 나눈다. */
function marketPlaceState(id: MarketPlaceId, canonicalPath: string, findingAsset: boolean) {
  switch (id) {
    case "find":
      return { active: findingAsset, current: canonicalPath === "/market/browse" };
    case "library":
      return { active: canonicalPath === "/market/library", current: canonicalPath === "/market/library" };
    case "wishlist":
      return { active: canonicalPath === "/market/wishlist", current: canonicalPath === "/market/wishlist" };
    case "seller": {
      const selling =
        canonicalPath === "/market/manage" ||
        canonicalPath === "/market/publish" ||
        canonicalPath === "/market/seller";
      return { active: selling, current: selling };
    }
  }
}

function isFindingAsset(canonicalPath: string): boolean {
  return (
    canonicalPath === "/market" ||
    canonicalPath === "/market/browse" ||
    canonicalPath === "/market/fit" ||
    canonicalPath === "/market/compare" ||
    canonicalPath.startsWith("/market/resource") ||
    canonicalPath.startsWith("/market/creator")
  );
}

/**
 * 모든 마켓 화면에서 일관된 위치로 두는 스토어 내비게이션.
 * 좁은 화면에서는 네 장소를 4열 격자로 모두 보여 줘 가로 스크롤에 숨지 않게 한다.
 */
export function MarketNavHeader({ className }: MarketNavHeaderProps) {
  const bt = useBilingual("MarketNavHeader");
  const { pathname } = useLocation();
  const canonicalPath = canonicalSitePath(pathname);
  const findingAsset = isFindingAsset(canonicalPath);
  const { wishlistCount } = useMarketWishlist();
  const { compareCount } = useMarketCompare();
  const { cartCount } = useMarketCart();

  return (
    <nav
      aria-label={bt("마켓 주요 내비게이션", "Market navigation")}
      className={cn("mb-6 border-b border-line pb-4 pt-1", className)}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line/60 pb-2">
        <Link
          href="/market"
          className="inline-flex min-h-11 items-center gap-2 rounded-[8px] text-xs font-medium text-fg-2 transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
          {bt("툰스튜디오 · 웹툰 소재 작업실", "ToonStudio · Webtoon Material Desk")}
        </Link>
        <div className="flex flex-wrap items-center gap-4 text-xs text-fg-2">
          <Link
            href="/market/cart"
            aria-current={canonicalPath === "/market/cart" ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-[8px] [word-break:keep-all] transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              canonicalPath === "/market/cart" && "font-medium text-accent",
            )}
          >
            <ShoppingCart className="size-3.5" aria-hidden="true" />
            {bt("장바구니", "Cart")}
            {cartCount > 0 ? <span aria-hidden="true" className="rounded-full bg-accent/10 px-1.5 text-accent">{cartCount}</span> : null}
          </Link>
          <Link
            href="/market/orders"
            aria-current={canonicalPath === "/market/orders" ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-[8px] transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              canonicalPath === "/market/orders" && "font-medium text-accent",
            )}
          >
            <ReceiptText className="size-3.5" aria-hidden="true" />
            {bt("주문·결제 내역", "Orders")}
          </Link>
          <Link
            href="/research/assets"
            className="inline-flex min-h-11 items-center rounded-[8px] transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bt("장면 레퍼런스", "Scene references")}
          </Link>
          <Link
            href="/learn"
            className="inline-flex min-h-11 items-center rounded-[8px] transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bt("제작 강좌 ↗", "Production lessons ↗")}
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="grid grid-cols-4 gap-1 sm:inline-flex sm:items-center sm:rounded-[10px] sm:border sm:border-line sm:bg-panel sm:p-1">
          {MARKET_PLACES.map((place) => {
            const Icon = place.icon;
            const { active, current } = marketPlaceState(place.id, canonicalPath, findingAsset);
            const labelText = bt(...place.label);
            const badgeCount = place.id === "wishlist" ? wishlistCount : 0;
            return (
              <Link
                key={place.id}
                href={place.href}
                aria-label={labelText}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-[8px] px-1.5 text-xs font-medium transition-colors duration-150",
                  "sm:min-h-11 sm:shrink-0 sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                  active
                    ? "bg-accent text-on-accent"
                    : "border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg sm:border-transparent sm:bg-transparent",
                )}
              >
                <Icon className="size-4 shrink-0 sm:size-3.5" aria-hidden="true" />
                <span>{labelText}</span>
                {badgeCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "numeral tnum hidden rounded-[5px] px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums sm:inline-block",
                      active ? "bg-on-accent/20 text-on-accent" : "bg-accent/15 text-accent",
                    )}
                  >
                    {badgeCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {findingAsset ? (
            <div className="grid flex-1 grid-cols-2 gap-1.5 sm:hidden">
              {SELECTION_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const current = canonicalPath === tool.href;
                const shortText = bt(...tool.shortLabel);
                const toolBadge = tool.href === "/market/compare" ? compareCount : 0;
                return (
                  <Link
                    key={tool.href}
                    href={tool.href}
                    aria-label={shortText}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2 text-xs font-medium",
                      current ? "border-accent/50 bg-accent-soft text-accent" : "border-line bg-card text-fg-2",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span>{shortText}</span>
                    {toolBadge > 0 ? (
                      <span
                        aria-hidden="true"
                        className="numeral tnum rounded-[5px] bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent tabular-nums"
                      >
                        {toolBadge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ) : null}

          {findingAsset ? (
            <details className="group relative hidden sm:block">
              <summary
                className={cn(
                  buttonClass({
                    variant: "ghost",
                    size: "sm",
                    className: "min-h-11 min-w-11 rounded-[8px] border border-line bg-panel",
                  }),
                  "cursor-pointer list-none gap-1.5 [&::-webkit-details-marker]:hidden",
                )}
              >
                <Boxes className="size-3.5 text-fg-3" aria-hidden="true" />
                <span>{bt("선택 도구", "Selection tools")}</span>
                {compareCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="numeral tnum rounded-[5px] bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent tabular-nums"
                  >
                    {compareCount}
                  </span>
                ) : null}
                <ChevronDown
                  className="size-3.5 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <div className="absolute right-0 z-30 mt-1.5 w-64 rounded-[12px] border border-line bg-panel p-2 shadow-lg">
                <p className="px-2 pb-2 pt-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">
                  {bt(
                    "후보를 찾은 뒤 호환성을 점검하거나 여러 리소스를 비교할 때 사용하세요.",
                    "Use these after finding candidates to check compatibility or compare resources.",
                  )}
                </p>
                {SELECTION_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  const fullLabel = bt(...tool.label);
                  const toolBadge = tool.href === "/market/compare" ? compareCount : 0;
                  return (
                    <Link
                      key={tool.href}
                      href={tool.href}
                      aria-label={fullLabel}
                      aria-current={canonicalPath === tool.href ? "page" : undefined}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-[8px] px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="size-4 text-accent" aria-hidden="true" />
                        <span>{fullLabel}</span>
                      </span>
                      {toolBadge > 0 ? (
                        <span
                          aria-hidden="true"
                          className="numeral tnum rounded-[5px] bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent tabular-nums"
                        >
                          {toolBadge}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </details>
          ) : null}

          <Link
            href="/studio"
            aria-label={bt("Studio · ToonStudio 드로잉 화면 열기", "Studio — Open the ToonStudio drawing screen")}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 min-w-11 shrink-0 gap-1.5 rounded-[8px]",
            })}
          >
            <Palette className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Studio</span>
          </Link>
        </div>
      </div>
    </nav>
  );
}
