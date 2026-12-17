import {
  GitCompareArrows,
  Heart,
  Library,
  PackagePlus,
  Package,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingCart,
  type LucideIcon,
} from "lucide-react";
import { useLocation } from "react-router-dom";

import { useMarketCompare } from "../hooks/use-market-compare";
import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketWishlist } from "../hooks/use-market-wishlist";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { cn } from "@/shared/lib/utils";

interface MarketNavHeaderProps {
  readonly className?: string;
}

type MarketPlaceId = "home" | "find" | "library" | "wishlist" | "cart" | "orders" | "seller" | "fit" | "compare";

const MARKET_PLACES: ReadonlyArray<{
  readonly id: MarketPlaceId;
  readonly href: string;
  readonly icon: LucideIcon;
  readonly label: readonly [string, string];
}> = [
  { id: "home", href: "/market", icon: Package, label: ["마켓 홈", "Market home"] },
  // "찾아보기"의 도착지는 목록(/market/browse)이다 — 마켓 홈(/market)은 따로 둔다 (personal P-10).
  { id: "find", href: "/market/browse", icon: Search, label: ["찾아보기", "Browse"] },
  { id: "library", href: "/market/library", icon: Library, label: ["내 소재", "My assets"] },
  { id: "wishlist", href: "/market/wishlist", icon: Heart, label: ["찜", "Saved"] },
  { id: "cart", href: "/market/cart", icon: ShoppingCart, label: ["장바구니", "Cart"] },
  { id: "orders", href: "/market/orders", icon: ReceiptText, label: ["주문", "Orders"] },
  // 판매 진입은 판매자 센터 하나만 둔다 (S1-5). 등록·관리는 센터의 탭이다.
  { id: "seller", href: "/market/seller", icon: PackagePlus, label: ["판매", "Sell"] },
  { id: "fit", href: "/market/fit", icon: ShieldCheck, label: ["맞춤", "Fit"] },
  { id: "compare", href: "/market/compare", icon: GitCompareArrows, label: ["비교", "Compare"] },
];

/** 현재 경로가 어느 마켓 장소에 속하는지. 장소 하나만 고른다. */
function currentMarketPlace(canonicalPath: string): MarketPlaceId | undefined {
  if (canonicalPath === "/market") return "home";
  if (canonicalPath === "/market/browse" || canonicalPath.startsWith("/market/resource") || canonicalPath.startsWith("/market/creator")) return "find";
  if (canonicalPath === "/market/library") return "library";
  if (canonicalPath === "/market/wishlist") return "wishlist";
  if (canonicalPath === "/market/cart" || canonicalPath.startsWith("/market/checkout")) return "cart";
  if (canonicalPath === "/market/orders") return "orders";
  if (canonicalPath === "/market/manage" || canonicalPath === "/market/publish" || canonicalPath === "/market/seller") return "seller";
  if (canonicalPath === "/market/fit" || canonicalPath === "/market/fit-lab") return "fit";
  if (canonicalPath === "/market/compare") return "compare";
  return undefined;
}

/**
 * 모든 마켓 화면에서 같은 자리에 두는 이름표 하나.
 * 지금 있는 곳의 이름(담은 수가 있으면 뒤에 숫자)이 보이고, 누르면 나머지 마켓 화면이 열린다.
 */
export function MarketNavHeader({ className }: MarketNavHeaderProps) {
  const bt = useBilingual("MarketNavHeader");
  const { pathname } = useLocation();
  const current = currentMarketPlace(canonicalSitePath(pathname));
  const { wishlistCount } = useMarketWishlist();
  const { compareCount } = useMarketCompare();
  const { cartCount } = useMarketCart();
  const counts: Partial<Record<MarketPlaceId, number>> = { wishlist: wishlistCount, cart: cartCount, compare: compareCount };

  return (
    <SceneSwitch
      label={bt("마켓", "Market")}
      className={cn("mb-4", className)}
      items={MARKET_PLACES.map((place) => {
        const count = counts[place.id] ?? 0;
        const name = bt(...place.label);
        return {
          id: place.id,
          label: count > 0 ? `${name} ${count}` : name,
          icon: place.icon,
          to: place.href,
          active: place.id === current,
        };
      })}
    />
  );
}
