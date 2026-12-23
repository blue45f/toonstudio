import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import {
  getAuthUserId,
  listeners as authListeners,
} from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export const MARKET_CART_STORAGE_KEY = "toonstudio:market:cart";
export const MARKET_CART_EVENT = "toonstudio:market:cart-changed";
export const MARKET_CART_MAX_ITEMS = 50;
const EMPTY_CART = "[]";
const RESOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getMarketCartOwnerKey(): string {
  const userId = getAuthUserId();
  return userId ? `account:${userId}` : "guest";
}

export function marketCartStorageKey(ownerKey: string): string {
  return `${MARKET_CART_STORAGE_KEY}:${ownerKey}`;
}

function subscribeOwner(listener: () => void): () => void {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}

function readCart(ownerKey: string): string | null {
  if (typeof window === "undefined") return EMPTY_CART;
  try {
    return window.localStorage.getItem(marketCartStorageKey(ownerKey)) ?? EMPTY_CART;
  } catch {
    return null;
  }
}

/** 로컬 값에는 권한·가격을 저장하지 않고, 제한된 릴리스 ID만 보존한다. */
function parseCart(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const ids = new Set<string>();
    for (const candidate of value) {
      if (typeof candidate === "string" && RESOURCE_ID.test(candidate)) ids.add(candidate.toLowerCase());
      if (ids.size === MARKET_CART_MAX_ITEMS) break;
    }
    return [...ids];
  } catch {
    return [];
  }
}

type CartFailure = "storage" | "limit" | "invalid-id";

export function useMarketCart() {
  const bt = useBilingual("useMarketCart");
  const ownerKey = useSyncExternalStore(subscribeOwner, getMarketCartOwnerKey, () => "guest");
  const [failure, setFailure] = useState<{ ownerKey: string; reason: CartFailure } | null>(null);
  const subscribe = useCallback((listener: () => void) => {
    const update = (event: Event) => {
      if (event instanceof StorageEvent
        && event.key !== null
        && event.key !== marketCartStorageKey(ownerKey)
        && !(ownerKey !== "guest" && event.key === marketCartStorageKey("guest"))) return;
      if (event instanceof CustomEvent
        && event.detail !== ownerKey
        && !(ownerKey !== "guest" && event.detail === "guest")) return;
      listener();
    };
    window.addEventListener("storage", update);
    window.addEventListener(MARKET_CART_EVENT, update);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener(MARKET_CART_EVENT, update);
    };
  }, [ownerKey]);
  const getSnapshot = useCallback(() => readCart(ownerKey), [ownerKey]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_CART);
  const resourceIds = useMemo(() => parseCart(raw), [raw]);
  const getGuestSnapshot = useCallback(
    () => (ownerKey === "guest" ? EMPTY_CART : readCart("guest")),
    [ownerKey],
  );
  const guestRaw = useSyncExternalStore(subscribe, getGuestSnapshot, () => EMPTY_CART);
  const guestItemCount = useMemo(
    () => (ownerKey === "guest" ? 0 : parseCart(guestRaw).length),
    [guestRaw, ownerKey],
  );

  const change = useCallback((resourceId: string, adding: boolean): boolean => {
    // 이전 계정 화면에서 잡힌 이벤트나 늦은 작업은 새 계정의 장바구니를 바꿀 수 없다.
    if (getMarketCartOwnerKey() !== ownerKey) return false;
    const fail = (reason: CartFailure) => {
      setFailure({ ownerKey, reason });
      return false;
    };
    if (!RESOURCE_ID.test(resourceId)) return fail("invalid-id");
    const normalizedId = resourceId.toLowerCase();
    const latest = readCart(ownerKey);
    if (latest === null) return fail("storage");
    const ids = parseCart(latest);
    if (adding && !ids.includes(normalizedId) && ids.length >= MARKET_CART_MAX_ITEMS) return fail("limit");
    const next = adding ? [...new Set([...ids, normalizedId])] : ids.filter((id) => id !== normalizedId);
    try {
      window.localStorage.setItem(marketCartStorageKey(ownerKey), JSON.stringify(next));
    } catch {
      return fail("storage");
    }
    setFailure(null);
    window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: ownerKey }));
    return true;
  }, [ownerKey]);

  const clearCart = useCallback((): boolean => {
    if (getMarketCartOwnerKey() !== ownerKey) return false;
    try {
      window.localStorage.setItem(marketCartStorageKey(ownerKey), EMPTY_CART);
    } catch {
      setFailure({ ownerKey, reason: "storage" });
      return false;
    }
    setFailure(null);
    window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: ownerKey }));
    return true;
  }, [ownerKey]);

  const importGuestCart = useCallback((): number => {
    if (ownerKey === "guest" || getMarketCartOwnerKey() !== ownerKey) return 0;
    const latestOwner = readCart(ownerKey);
    const latestGuest = readCart("guest");
    if (latestOwner === null || latestGuest === null) {
      setFailure({ ownerKey, reason: "storage" });
      return 0;
    }
    const ownerIds = parseCart(latestOwner);
    const guestIds = parseCart(latestGuest);
    if (guestIds.length === 0) return 0;
    const ownerSet = new Set(ownerIds);
    const merged = [...ownerIds];
    const remainingGuest: string[] = [];
    let importedCount = 0;
    for (const candidate of guestIds) {
      if (ownerSet.has(candidate)) {
        // 이미 계정에 담긴 중복 항목은 게스트 버킷에서 소비해 다음 계정으로 새지 않게 한다.
        importedCount += 1;
        continue;
      }
      if (merged.length < MARKET_CART_MAX_ITEMS) {
        merged.push(candidate);
        ownerSet.add(candidate);
        importedCount += 1;
      } else {
        remainingGuest.push(candidate);
      }
    }
    try {
      window.localStorage.setItem(marketCartStorageKey(ownerKey), JSON.stringify(merged));
      if (remainingGuest.length === 0) {
        window.localStorage.removeItem(marketCartStorageKey("guest"));
      } else {
        window.localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify(remainingGuest));
      }
    } catch {
      setFailure({ ownerKey, reason: "storage" });
      return 0;
    }
    setFailure(remainingGuest.length > 0 ? { ownerKey, reason: "limit" } : null);
    window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: ownerKey }));
    window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: "guest" }));
    return importedCount;
  }, [ownerKey]);

  const discardGuestCart = useCallback((): boolean => {
    if (ownerKey === "guest" || getMarketCartOwnerKey() !== ownerKey) return false;
    try {
      window.localStorage.removeItem(marketCartStorageKey("guest"));
    } catch {
      setFailure({ ownerKey, reason: "storage" });
      return false;
    }
    setFailure(null);
    window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: "guest" }));
    return true;
  }, [ownerKey]);

  const lastFailure = failure?.ownerKey === ownerKey ? failure.reason : null;
  const reason = raw === null ? "storage"
    : lastFailure === "limit" && resourceIds.length < MARKET_CART_MAX_ITEMS ? null : lastFailure;
  const storageError = reason === "storage"
    ? bt("장바구니를 저장하지 못했어요. 브라우저 저장 공간과 사이트 권한을 확인한 뒤 다시 시도해 주세요.", "Could not save the cart. Check browser storage and site permissions, then try again.")
    : reason === "limit"
      ? bt(`장바구니에는 최대 ${MARKET_CART_MAX_ITEMS}개 소재를 담을 수 있어요.`, `The cart can hold up to ${MARKET_CART_MAX_ITEMS} materials.`)
      : reason === "invalid-id"
        ? bt("소재 주소를 확인하지 못했어요. 상세 페이지를 다시 열어 주세요.", "Could not verify the material address. Reopen its detail page.")
        : null;

  return {
    ownerKey,
    resourceIds,
    cartCount: resourceIds.length,
    guestItemCount,
    storageError,
    storageReadUnavailable: raw === null,
    isInCart: (resourceId: string) => resourceIds.includes(resourceId.toLowerCase()),
    addToCart: (resourceId: string) => change(resourceId, true),
    removeFromCart: (resourceId: string) => change(resourceId, false),
    clearCart,
    importGuestCart,
    discardGuestCart,
  };
}
