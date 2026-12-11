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
        && event.key !== null && event.key !== marketCartStorageKey(ownerKey)) return;
      if (event instanceof CustomEvent && event.detail !== ownerKey) return;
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
    storageError,
    isInCart: (resourceId: string) => resourceIds.includes(resourceId.toLowerCase()),
    addToCart: (resourceId: string) => change(resourceId, true),
    removeFromCart: (resourceId: string) => change(resourceId, false),
  };
}
