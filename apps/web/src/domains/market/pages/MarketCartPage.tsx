import { Download, LoaderCircle, Search, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import { getMarketplaceCommerceQuote } from "../commerce-api";
import { MarketCartResource, type MarketCartRowQuote } from "../components/MarketCartResource";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { getMarketCartOwnerKey, MARKET_CART_MAX_ITEMS, useMarketCart } from "../hooks/use-market-cart";
import {
  MARKET_LIBRARY_EVENT,
  MARKET_LIBRARY_STORAGE_KEY,
  type AcquiredMarketItem,
} from "../hooks/use-market-library";
import { resolveCurrentMarketAcquisitionRecord } from "../models/market-acquisition-target";
import { isMarketQuoteForRecord } from "../models/market-quote";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { acquireCreatorMarketplaceCloudLibraryRelease } from "@/platform/creator-marketplace-client";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  NOTEBOOKLM_ATLAS_COMICS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import type { CreatorMarketplaceAcquireReceipt } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const CART_PAGE_SIZE = 12;

function formatKrw(value: number): string {
  return new Intl.NumberFormat("ko-KR", {
    style: "currency",
    currency: "KRW",
    maximumFractionDigits: 0,
  }).format(value);
}

function syncAcquiredToMarketLibraryCache(
  userId: string,
  record: CreatorMarketplaceResourceRecord,
  receipt: Pick<CreatorMarketplaceAcquireReceipt, "libraryItemId" | "updatedAt">,
): void {
  if (typeof window === "undefined") return;
  const key = `${MARKET_LIBRARY_STORAGE_KEY}${encodeURIComponent(userId)}`;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const current = Array.isArray(parsed) ? (parsed as AcquiredMarketItem[]) : [];
    const existing = current.find((entry) => entry?.resourceId === record.id);
    const next: AcquiredMarketItem[] = existing
      ? current.map((entry) =>
          entry?.resourceId === record.id
            ? { ...entry, id: receipt.libraryItemId, archived: false, resource: record }
            : entry,
        )
      : [
          {
            id: receipt.libraryItemId,
            resourceId: record.id,
            acquiredAt: receipt.updatedAt,
            archived: false,
            resource: record,
          },
          ...current,
        ];
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Server acquisition already succeeded; presentation cache failure is non-fatal.
  }
  window.dispatchEvent(
    new CustomEvent(MARKET_LIBRARY_EVENT, {
      detail: { userId },
    }),
  );
}

function CartContents({ cart }: { readonly cart: ReturnType<typeof useMarketCart> }) {
  const bt = useBilingual("MarketCartPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const locale: "ko" | "en" = isKo ? "ko" : "en";
  const hero = resolveAtelierUltraHeroLocale("market-cart-basket", locale);
  const [visibleCount, setVisibleCount] = useState(CART_PAGE_SIZE);
  const [confirmClear, setConfirmClear] = useState(false);
  const [rowQuotes, setRowQuotes] = useState<Readonly<Record<string, MarketCartRowQuote>>>({});
  const [freeConsent, setFreeConsent] = useState(false);
  const [batchAcquiring, setBatchAcquiring] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const empty = cart.cartCount === 0;
  const visibleIds = cart.resourceIds.slice(0, visibleCount);

  const handleQuoteChange = useCallback((resourceId: string, state: MarketCartRowQuote | null) => {
    setRowQuotes((previous) => {
      if (state === null) {
        if (!Object.hasOwn(previous, resourceId)) return previous;
        const next = { ...previous };
        delete next[resourceId];
        return next;
      }
      const existing = previous[resourceId];
      if (
        existing
        && existing.record.id === state.record.id
        && existing.amount === state.amount
        && existing.checkoutRequired === state.checkoutRequired
        && existing.alreadyEntitled === state.alreadyEntitled
      ) {
        return previous;
      }
      return { ...previous, [resourceId]: state };
    });
  }, []);

  const quoteSummary = useMemo(() => {
    const activeIds = new Set(cart.resourceIds);
    let verifiedCount = 0;
    let estimatedAmount = 0;
    const freeItems: MarketCartRowQuote[] = [];
    for (const [id, entry] of Object.entries(rowQuotes)) {
      if (!activeIds.has(id)) continue;
      verifiedCount += 1;
      if (entry.checkoutRequired && !entry.alreadyEntitled) {
        estimatedAmount += entry.amount;
      } else {
        freeItems.push(entry);
      }
    }
    return { verifiedCount, estimatedAmount, freeItems };
  }, [cart.resourceIds, rowQuotes]);

  const handleBatchFreeAcquire = async () => {
    if (cart.ownerKey === "guest" || !freeConsent || batchAcquiring || quoteSummary.freeItems.length === 0) return;
    const ownerAtStart = cart.ownerKey;
    setBatchAcquiring(true);
    setBatchNotice(null);
    let acquiredCount = 0;
    let skippedCount = 0;
    try {
      for (const item of quoteSummary.freeItems) {
        if (getMarketCartOwnerKey() !== ownerAtStart) break;
        try {
          const resolved = await resolveCurrentMarketAcquisitionRecord(item.record);
          if (getMarketCartOwnerKey() !== ownerAtStart) break;
          if (resolved.redirectedToCurrentHead) {
            skippedCount += 1;
            continue;
          }
          const latestQuote = await getMarketplaceCommerceQuote(resolved.record.id);
          if (getMarketCartOwnerKey() !== ownerAtStart) break;
          if (!isMarketQuoteForRecord(latestQuote, resolved.record) || latestQuote.checkoutRequired) {
            skippedCount += 1;
            continue;
          }
          const receipt = await acquireCreatorMarketplaceCloudLibraryRelease(resolved.record.id);
          if (getMarketCartOwnerKey() !== ownerAtStart) break;
          if (receipt.membership === "active" && receipt.logicalPackId === resolved.target.logicalPackId) {
            const activeUserId = getAuthUserId();
            if (activeUserId) {
              syncAcquiredToMarketLibraryCache(activeUserId, resolved.record, receipt);
            }
            cart.removeFromCart(item.resourceId);
            acquiredCount += 1;
          } else {
            skippedCount += 1;
          }
        } catch {
          skippedCount += 1;
        }
      }
      if (getMarketCartOwnerKey() === ownerAtStart) {
        setFreeConsent(false);
        setBatchNotice(
          skippedCount > 0
            ? bt(
                `무료 소재 ${acquiredCount}개를 내 소재에 담았어요. ${skippedCount}개는 개별 확인이 필요해 장바구니에 남겼어요.`,
                `Added ${acquiredCount} free material(s) to My assets. ${skippedCount} item(s) remain in your cart for individual review.`,
              )
            : bt(
                `무료 소재 ${acquiredCount}개를 내 소재에 담고 장바구니에서 정리했어요.`,
                `Added ${acquiredCount} free material(s) to My assets and removed them from your cart.`,
              ),
        );
      }
    } finally {
      setBatchAcquiring(false);
    }
  };

  return (
    <>
      <SceneHead
        scene="basket"
        size="strip"
        title={bt("장바구니", "Cart")}
        corner={<MarketNavHeader className="mb-0" />}
        action={{ label: empty ? bt("소재 찾기", "Find materials") : bt("더 담기", "Add more"), icon: Search, to: "/market/browse" }}
      />
      <AtelierPageVisualHero
        {...hero}
        testId="market-cart-visual-hero"
        actions={
          <AtelierDockedMediaDeck
            ko={locale !== "en"}
            heroPreview={{ src: hero.imageSrc, alt: hero.imageAlt }}
            reel={FLOW_ATELIER_SHOWCASE_REELS_10[0]}
            audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[0]}
            visualCard={NOTEBOOKLM_ATLAS_COMICS_4[0]}
            testIdPrefix="market-cart-media"
          />
        }
      />
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt("가격·이용 조건을 확인한 뒤 소재별로 개별 진행하세요.", "Review price and terms, then proceed with each material individually.")}</p>
        <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt(`최대 ${MARKET_CART_MAX_ITEMS}개를 담을 수 있어요. 담기만으로 구매되거나 내 소재에 추가되지 않습니다.`, `Save up to ${MARKET_CART_MAX_ITEMS} materials. Adding to the cart does not purchase or acquire them.`)}</p>
        <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">{cart.ownerKey === "guest"
          ? bt("게스트 장바구니예요. 로그인한 계정의 장바구니와 따로 보관됩니다.", "This is the guest cart. Signed-in accounts keep separate carts.")
          : bt("이 브라우저에서 현재 계정의 장바구니를 보관합니다. 다른 기기와 동기화되지 않습니다.", "This account's cart is saved in this browser and does not sync to other devices.")}</p>
      </PageExtra>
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
      {cart.ownerKey !== "guest" && cart.guestItemCount > 0 ? (
        <div
          role="region"
          aria-label={bt("게스트 장바구니 가져오기", "Import guest cart")}
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-panel p-3.5 text-sm text-fg [word-break:keep-all]"
        >
          <p className="m-0 tabular-nums text-fg-2">
            {bt(
              `로그인 전에 담은 소재 ${cart.guestItemCount}개가 있어요. 현재 계정으로 가져올까요?`,
              `You have ${cart.guestItemCount} item(s) saved before signing in. Move them to this account?`,
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => cart.importGuestCart()}
              className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
            >
              {bt("내 장바구니로 가져오기", "Move to my cart")}
            </button>
            <button
              type="button"
              onClick={() => cart.discardGuestCart()}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
            >
              {bt("버리기", "Discard")}
            </button>
          </div>
        </div>
      ) : null}
      {cart.storageError ? <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-panel p-3 text-sm text-fg [word-break:keep-all]">{cart.storageError}</p> : null}
      {batchNotice ? <p role="status" className="mt-4 rounded-xl border border-good/30 bg-panel p-3 text-sm text-fg [word-break:keep-all]">{batchNotice}</p> : null}
      {empty ? (
        <StatePicture className="mt-8" art="basket" title={bt("담아 둔 소재가 없어요", "Your cart is empty")}>
          <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("필요한 브러시, 3D 배경, 톤 소재를 마켓에서 골라 담아 보세요.", "Browse brushes, 3D backgrounds, and tones in the market to add them here.")}
          </p>
          <Link
            href="/market/browse"
            className={buttonClass({ variant: "solid", size: "md", className: "mt-1 min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            {bt("마켓 소재 둘러보기", "Browse market materials")}
          </Link>
        </StatePicture>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card p-3.5 [word-break:keep-all]">
            <div className="text-sm text-fg-2">
              {quoteSummary.verifiedCount > 0 ? (
                <p className="m-0 tabular-nums">
                  {bt("확인된 예상 금액", "Verified estimate")}{" "}
                  <strong className="text-base font-bold tabular-nums text-fg">{formatKrw(quoteSummary.estimatedAmount)}</strong>
                  <span className="ml-2 text-xs tabular-nums text-fg-3">
                    {bt(`(${quoteSummary.verifiedCount}/${cart.cartCount}개 확인됨)`, `(${quoteSummary.verifiedCount}/${cart.cartCount} checked)`)}
                  </span>
                </p>
              ) : (
                <p className="m-0 tabular-nums">{bt(`담긴 소재 ${cart.cartCount}개`, `${cart.cartCount} material(s) in cart`)}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (cart.clearCart()) {
                        setConfirmClear(false);
                        setRowQuotes({});
                      }
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 border-bad/40 text-bad [word-break:keep-all]" })}
                  >
                    {bt("비우기 확인", "Confirm clear")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
                  >
                    {bt("취소", "Cancel")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  {bt("장바구니 비우기", "Clear cart")}
                </button>
              )}
            </div>
          </div>

          {cart.ownerKey !== "guest" && quoteSummary.freeItems.length > 0 ? (
            <div className="mt-3 flex flex-col gap-3 rounded-xl border border-good/30 bg-panel p-3.5 [word-break:keep-all] sm:flex-row sm:items-center sm:justify-between">
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-fg-2 [word-break:keep-all] sm:text-sm">
                <input
                  type="checkbox"
                  checked={freeConsent}
                  onChange={(event) => setFreeConsent(event.target.checked)}
                  className="size-4 shrink-0 rounded border-line accent-accent focus:ring-accent"
                />
                <span className="tabular-nums">
                  {bt(
                    `추가 결제가 없는 소재 ${quoteSummary.freeItems.length}개의 라이선스·출처 조건을 확인했어요.`,
                    `I reviewed the license terms for ${quoteSummary.freeItems.length} free material(s).`,
                  )}
                </span>
              </label>
              <button
                type="button"
                disabled={!freeConsent || batchAcquiring}
                onClick={() => void handleBatchFreeAcquire()}
                className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 shrink-0 gap-1.5 tabular-nums disabled:opacity-40 [word-break:keep-all]" })}
              >
                {batchAcquiring
                  ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  : <Download className="size-4" aria-hidden="true" />}
                {batchAcquiring
                  ? bt("내 소재에 담는 중…", "Adding to My assets…")
                  : bt(`무료 소재 ${quoteSummary.freeItems.length}개 한 번에 받기`, `Acquire ${quoteSummary.freeItems.length} free item(s)`)}
              </button>
            </div>
          ) : null}

          <ul className="mt-6 grid gap-4 md:grid-cols-2" aria-label={bt("장바구니 소재 목록", "Cart materials")}>
            {visibleIds.map((id) => (
              <li key={`${cart.ownerKey}:${id}`}>
                <MarketCartResource
                  resourceId={id}
                  ownerKey={cart.ownerKey}
                  onRemove={cart.removeFromCart}
                  onQuoteChange={handleQuoteChange}
                />
              </li>
            ))}
          </ul>
          {visibleCount < cart.cartCount ? <button type="button" onClick={() => setVisibleCount((count) => count + CART_PAGE_SIZE)} className={buttonClass({ variant: "outline", size: "md", className: "mt-5 min-h-11 w-full whitespace-normal tabular-nums [word-break:keep-all]" })}>{bt(`더 보기 (${Math.min(visibleCount, cart.cartCount)}/${cart.cartCount})`, `Show more (${Math.min(visibleCount, cart.cartCount)}/${cart.cartCount})`)}</button> : null}
        </>
      )}
    </>
  );
}

export function MarketCartPage() {
  const bt = useBilingual("MarketCartPage");
  const cart = useMarketCart();
  useDocumentTitle(bt("장바구니 · 툰스튜디오 마켓", "Cart · ToonStudio Market"));
  return <Container size="wide" className="py-4 sm:py-6"><CartContents key={cart.ownerKey} cart={cart} /></Container>;
}
