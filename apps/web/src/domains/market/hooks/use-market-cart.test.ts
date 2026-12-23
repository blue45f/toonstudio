// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MARKET_CART_EVENT, MARKET_CART_MAX_ITEMS, marketCartStorageKey, useMarketCart } from "./use-market-cart";

const auth = vi.hoisted((): {
  userId: string | null;
  listeners: Set<() => void>;
} => ({ userId: null, listeners: new Set() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => auth.userId,
  listeners: auth.listeners,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const id = (index: number) => `123e4567-e89b-42d3-a456-${String(index).padStart(12, "0")}`;
function switchAccount(userId: string | null) {
  act(() => {
    auth.userId = userId;
    auth.listeners.forEach((listener) => listener());
  });
}

beforeEach(() => { localStorage.clear(); auth.userId = null; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); auth.listeners.clear(); });

describe("계정별 브라우저 장바구니", () => {
  it("게스트를 자동 병합하지 않고 계정을 바꾸는 즉시 이전 목록과 늦은 쓰기를 차단한다", () => {
    const { result } = renderHook(() => useMarketCart());
    act(() => { expect(result.current.addToCart(id(1))).toBe(true); });
    const guestWrite = result.current.addToCart;
    switchAccount("alice");
    expect(result.current.ownerKey).toBe("account:alice");
    expect(result.current.resourceIds).toEqual([]);
    act(() => { expect(guestWrite(id(2))).toBe(false); });
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBe(JSON.stringify([id(1)]));
    act(() => { result.current.addToCart(id(3)); });
    switchAccount("bob");
    expect(result.current.resourceIds).toEqual([]);
    switchAccount(null);
    expect(result.current.resourceIds).toEqual([id(1)]);
    switchAccount("alice");
    expect(result.current.resourceIds).toEqual([id(3)]);
  });

  it("잘못된 저장값을 제외하고 UUID 대소문자를 통일해 중복 없이 최대 50개만 보존한다", () => {
    localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify([id(1), id(1).toUpperCase(), null, 9, "not-a-release"]));
    const { result } = renderHook(() => useMarketCart());
    expect(result.current.resourceIds).toEqual([id(1)]);
    act(() => {
      for (let index = 2; index <= MARKET_CART_MAX_ITEMS; index += 1) expect(result.current.addToCart(id(index))).toBe(true);
    });
    expect(result.current.cartCount).toBe(MARKET_CART_MAX_ITEMS);
    act(() => { expect(result.current.addToCart(id(51))).toBe(false); });
    expect(result.current.storageError).toContain("최대 50개");
    expect(result.current.cartCount).toBe(50);
    act(() => { expect(result.current.addToCart(id(1).toUpperCase())).toBe(true); });
    expect(result.current.cartCount).toBe(50);
    expect(result.current.storageError).toBeNull();
    const stored: unknown = JSON.parse(localStorage.getItem(marketCartStorageKey("guest")) ?? "null");
    expect(stored).toEqual(Array.from({ length: 50 }, (_, index) => id(index + 1)));
  });

  it("담기와 제거의 저장 실패를 성공으로 표시하지 않는다", () => {
    const { result } = renderHook(() => useMarketCart());
    act(() => { result.current.addToCart(id(1)); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    act(() => { expect(result.current.addToCart(id(2))).toBe(false); });
    expect(result.current.resourceIds).toEqual([id(1)]);
    expect(result.current.storageError).toContain("저장하지 못했어요");
    act(() => { expect(result.current.removeFromCart(id(1))).toBe(false); });
    expect(result.current.resourceIds).toEqual([id(1)]);
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBe(JSON.stringify([id(1)]));
  });

  it("저장소 읽기를 거절하는 환경에서도 오류를 표시하고 쓰지 않는다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useMarketCart());
    expect(result.current.storageError).toContain("저장하지 못했어요");
    act(() => { expect(result.current.addToCart(id(1))).toBe(false); });
    expect(setItem).not.toHaveBeenCalled();
  });

  it.each([false, true])("다른 탭에서 자리가 비면 이전 한도 경고를 지운다 (계정 전환 %s)", (switchOwner) => {
    const key = marketCartStorageKey("guest");
    const ids = Array.from({ length: MARKET_CART_MAX_ITEMS }, (_, index) => id(index + 1));
    localStorage.setItem(key, JSON.stringify(ids));
    const { result } = renderHook(() => useMarketCart());
    act(() => { expect(result.current.addToCart(id(51))).toBe(false); });
    expect(result.current.storageError).toContain("최대 50개");
    if (switchOwner) switchAccount("bob");
    act(() => {
      localStorage.setItem(key, JSON.stringify(ids.slice(1)));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    if (switchOwner) switchAccount(null);
    expect(result.current.storageError).toBeNull();
    act(() => { expect(result.current.addToCart(id(51))).toBe(true); });
    expect(result.current.resourceIds).toEqual([...ids.slice(1), id(51)]);
  });

  it("같은 계정의 다른 컴포넌트와 탭 변경을 동기화하고 다른 계정 이벤트는 무시한다", () => {
    auth.userId = "alice";
    const first = renderHook(() => useMarketCart());
    const second = renderHook(() => useMarketCart());
    act(() => { first.result.current.addToCart(id(1)); });
    expect(second.result.current.resourceIds).toEqual([id(1)]);
    act(() => {
      localStorage.setItem(marketCartStorageKey("account:bob"), JSON.stringify([id(2)]));
      window.dispatchEvent(new StorageEvent("storage", { key: marketCartStorageKey("account:bob") }));
      window.dispatchEvent(new CustomEvent(MARKET_CART_EVENT, { detail: "account:bob" }));
    });
    expect(first.result.current.resourceIds).toEqual([id(1)]);
    act(() => {
      localStorage.setItem(marketCartStorageKey("account:alice"), JSON.stringify([id(3)]));
      window.dispatchEvent(new StorageEvent("storage", { key: marketCartStorageKey("account:alice") }));
    });
    expect(first.result.current.resourceIds).toEqual([id(3)]);
    expect(second.result.current.resourceIds).toEqual([id(3)]);
    act(() => { localStorage.clear(); window.dispatchEvent(new StorageEvent("storage", { key: null })); });
    expect(first.result.current.resourceIds).toEqual([]);
  });

  it("로그인 후 사용자의 명시적 요청으로만 게스트 장바구니를 가져오고 게스트 버킷을 비운다", () => {
    const { result } = renderHook(() => useMarketCart());
    act(() => {
      result.current.addToCart(id(1));
      result.current.addToCart(id(2));
    });
    switchAccount("alice");
    expect(result.current.resourceIds).toEqual([]);
    expect(result.current.guestItemCount).toBe(2);
    act(() => { result.current.addToCart(id(2)); });
    act(() => { expect(result.current.importGuestCart()).toBe(2); });
    expect(result.current.resourceIds).toEqual([id(2), id(1)]);
    expect(result.current.guestItemCount).toBe(0);
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBeNull();
    switchAccount("bob");
    expect(result.current.resourceIds).toEqual([]);
    expect(result.current.guestItemCount).toBe(0);
  });

  it("clearCart는 현재 소유자의 장바구니만 비운다", () => {
    auth.userId = "alice";
    localStorage.setItem(marketCartStorageKey("account:bob"), JSON.stringify([id(9)]));
    const { result } = renderHook(() => useMarketCart());
    act(() => { result.current.addToCart(id(1)); });
    act(() => { expect(result.current.clearCart()).toBe(true); });
    expect(result.current.resourceIds).toEqual([]);
    expect(localStorage.getItem(marketCartStorageKey("account:bob"))).toBe(JSON.stringify([id(9)]));
  });
});
