// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCartButton } from "../components/MarketCartButton";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { marketCartStorageKey } from "../hooks/use-market-cart";
import { MarketCartPage } from "./MarketCartPage";

import { useI18n } from "@/shared/lib/i18n";

const auth = vi.hoisted((): { userId: string | null; listeners: Set<() => void> } => ({ userId: null, listeners: new Set() }));
const renderedRow = vi.hoisted(() => vi.fn());
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.userId, listeners: auth.listeners }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../hooks/use-market-wishlist", () => ({ useMarketWishlist: () => ({ wishlistCount: 0 }) }));
vi.mock("../hooks/use-market-compare", () => ({ useMarketCompare: () => ({ compareCount: 0 }) }));
vi.mock("../components/MarketCartResource", () => ({
  MarketCartResource: ({ resourceId, ownerKey, onRemove }: { resourceId: string; ownerKey: string; onRemove: (id: string) => void }) => {
    renderedRow(resourceId, ownerKey);
    return <article data-testid="cart-resource" data-owner={ownerKey}><h2>{resourceId}</h2><button onClick={() => onRemove(resourceId)} type="button">{resourceId} 제거</button></article>;
  },
}));

const id = (index: number) => `123e4567-e89b-42d3-a456-${String(index).padStart(12, "0")}`;
function mount() { return render(<MemoryRouter initialEntries={["/market/cart"]}><MarketCartPage /></MemoryRouter>); }
beforeEach(() => {
  localStorage.clear();
  useI18n.getState().setLang("ko");
  auth.userId = null;
  renderedRow.mockClear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); auth.listeners.clear(); });

describe("상품별 장바구니 화면", () => {
  it("실제 내비게이션과 담기 버튼에서 장바구니 경로로 연결된다", () => {
    render(<MemoryRouter initialEntries={["/market/browse"]}><Routes>
      <Route path="/market/browse" element={<><MarketNavHeader /><MarketCartButton resourceId={id(1)} resourceName="3D 교실" /></>} />
      <Route path="/market/cart" element={<MarketCartPage />} />
    </Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "3D 교실 장바구니 담기" }));
    fireEvent.click(screen.getByRole("link", { name: "3D 교실 담김 · 장바구니 보기" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("장바구니1개");
    const navigation = screen.getByRole("navigation", { name: "마켓" });
    fireEvent.keyDown(within(navigation).getByRole("button", { name: "장바구니 1, 마켓" }), { key: "Enter" });
    const current = within(screen.getByRole("menu")).getByRole("menuitem", { name: "장바구니 1" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(current.getAttribute("href")).toBe("/market/cart");
    fireEvent.keyDown(current, { key: "Escape" });
    expect(screen.getByTestId("cart-resource").textContent).toContain(id(1));
    expect(screen.queryByRole("button", { name: /전체 결제|일괄 구매/ })).toBeNull();
    expect(screen.queryByText(/합계|총액/)).toBeNull();
  });

  it("최초 열두 개만 조회하고 더 보기를 누를 때 다음 항목을 연다", () => {
    localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify(Array.from({ length: 25 }, (_, index) => id(index))));
    mount();
    expect(screen.getAllByTestId("cart-resource")).toHaveLength(12);
    expect(renderedRow).not.toHaveBeenCalledWith(id(12), "guest");
    fireEvent.click(screen.getByRole("button", { name: "더 보기 (12/25)" }));
    expect(screen.getAllByTestId("cart-resource")).toHaveLength(24);
    fireEvent.click(screen.getByRole("button", { name: "더 보기 (24/25)" }));
    expect(screen.getAllByTestId("cart-resource")).toHaveLength(25);
    expect(screen.queryByRole("button", { name: /더 보기/ })).toBeNull();
  });

  it("계정 전환으로 이전 행을 즉시 없애고 다른 계정이나 게스트의 항목을 합치지 않는다", () => {
    auth.userId = "alice";
    localStorage.setItem(marketCartStorageKey("account:alice"), JSON.stringify([id(1)]));
    localStorage.setItem(marketCartStorageKey("account:bob"), JSON.stringify([id(2)]));
    localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify([id(3)]));
    mount();
    expect(screen.getByTestId("cart-resource").getAttribute("data-owner")).toBe("account:alice");
    act(() => { auth.userId = "bob"; auth.listeners.forEach((listener) => listener()); });
    expect(screen.queryByRole("heading", { name: id(1) })).toBeNull();
    expect(screen.getByTestId("cart-resource").getAttribute("data-owner")).toBe("account:bob");
    expect(screen.getByRole("heading", { name: id(2) })).toBeTruthy();
    act(() => { auth.userId = null; auth.listeners.forEach((listener) => listener()); });
    expect(screen.getByRole("heading", { name: id(3) })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: id(2) })).toBeNull();
  });

  it("제거 저장 실패를 표시하고 사용자가 담은 행을 유지한다", () => {
    localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify([id(1)]));
    mount();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.click(screen.getByRole("button", { name: `${id(1)} 제거` }));
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(screen.getByTestId("cart-resource")).toBeTruthy();
  });

  it("비어 있는 장바구니에서 소재 탐색으로 이어진다", () => {
    mount();
    expect(screen.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "소재 찾아보기" }).getAttribute("href")).toBe("/market/browse");
    expect(renderedRow).not.toHaveBeenCalled();
  });
});
