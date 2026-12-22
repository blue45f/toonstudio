import { ShoppingCart } from "lucide-react";
import { useState } from "react";

import { MarketCartResource } from "../components/MarketCartResource";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MARKET_CART_MAX_ITEMS, useMarketCart } from "../hooks/use-market-cart";

import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const CART_PAGE_SIZE = 12;

function CartContents({ cart }: { readonly cart: ReturnType<typeof useMarketCart> }) {
  const bt = useBilingual("MarketCartPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const [visibleCount, setVisibleCount] = useState(CART_PAGE_SIZE);
  const visibleIds = cart.resourceIds.slice(0, visibleCount);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5 [word-break:keep-all]">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-fg"><ShoppingCart className="size-5 shrink-0" aria-hidden="true" />{bt("장바구니", "Cart")}<span className="text-sm font-medium text-fg-2">{bt(`${cart.cartCount}개`, `${cart.cartCount} items`)}</span></h1>
          <p className="mt-2 text-sm leading-6 text-fg-2">{bt("가격·이용 조건을 확인한 뒤 소재별로 개별 진행하세요.", "Review price and terms, then proceed with each material individually.")}</p>
          <p className="mt-1 text-xs leading-5 text-fg-3">{cart.ownerKey === "guest"
            ? bt("게스트 장바구니예요. 로그인한 계정의 장바구니와 따로 보관됩니다.", "This is the guest cart. Signed-in accounts keep separate carts.")
            : bt("이 브라우저에서 현재 계정의 장바구니를 보관합니다. 다른 기기와 동기화되지 않습니다.", "This account's cart is saved in this browser and does not sync to other devices.")}</p>
        </div>
        <Link href="/market/browse" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 whitespace-normal [word-break:keep-all]" })}>{bt("소재 더 둘러보기", "Browse more materials")}</Link>
      </div>
      <SurfaceTelemetryAudioHud
        testId="market-cart-telemetry-hud"
        locale={isKo ? "ko" : "en"}
        title={bt("장바구니 수용량·표시 분포", "Cart capacity & visible items")}
        summaryBadge={`${cart.cartCount} / ${MARKET_CART_MAX_ITEMS}`}
        className="mt-4"
        segments={[
          { id: "saved", label: bt("담긴 소재", "In cart"), value: cart.cartCount, tone: "accent" },
          { id: "visible", label: bt("화면 표시", "Displayed"), value: visibleIds.length, tone: "good" },
          { id: "remaining", label: bt("남은 한도", "Remaining slots"), value: Math.max(0, MARKET_CART_MAX_ITEMS - cart.cartCount), tone: "cool" },
        ]}
      />
      {cart.storageError ? <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-panel p-3 text-sm text-fg">{cart.storageError}</p> : null}
      {cart.cartCount === 0 ? (
        <ActionableEmptyState art="market" className="mt-8" icon={ShoppingCart} title={bt("담아 둔 소재가 없어요", "Your cart is empty")} description={bt("소재 상세에서 장바구니에 담아 비교하고, 준비된 소재부터 개별 진행하세요.", "Add materials from their detail pages and continue with them individually when ready.")} primary={{ href: "/market/browse", label: bt("소재 찾아보기", "Browse materials") }} />
      ) : (
        <>
          <p className="my-4 text-xs leading-5 text-fg-3 [word-break:keep-all]">{bt(`최대 ${MARKET_CART_MAX_ITEMS}개를 담을 수 있어요. 담기만으로 구매되거나 내 소재에 추가되지 않습니다.`, `Save up to ${MARKET_CART_MAX_ITEMS} materials. Adding to the cart does not purchase or acquire them.`)}</p>
          <ul className="grid gap-4 md:grid-cols-2" aria-label={bt("장바구니 소재 목록", "Cart materials")}>
            {visibleIds.map((id) => <li key={`${cart.ownerKey}:${id}`}><MarketCartResource resourceId={id} ownerKey={cart.ownerKey} onRemove={cart.removeFromCart} /></li>)}
          </ul>
          {visibleCount < cart.cartCount ? <button type="button" onClick={() => setVisibleCount((count) => count + CART_PAGE_SIZE)} className={buttonClass({ variant: "outline", size: "md", className: "mt-5 min-h-11 w-full whitespace-normal [word-break:keep-all]" })}>{bt(`더 보기 (${Math.min(visibleCount, cart.cartCount)}/${cart.cartCount})`, `Show more (${Math.min(visibleCount, cart.cartCount)}/${cart.cartCount})`)}</button> : null}
        </>
      )}
    </>
  );
}

export function MarketCartPage() {
  const bt = useBilingual("MarketCartPage");
  const cart = useMarketCart();
  useDocumentTitle(bt("장바구니 · 툰스튜디오 마켓", "Cart · ToonStudio Market"));
  return <Container size="wide" className="py-7 sm:py-10"><MarketNavHeader /><CartContents key={cart.ownerKey} cart={cart} /></Container>;
}
