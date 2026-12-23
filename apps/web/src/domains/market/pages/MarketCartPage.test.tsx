// @vitest-environment jsdom

import { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCartButton } from "../components/MarketCartButton";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { marketCartStorageKey } from "../hooks/use-market-cart";
import { MARKET_LIBRARY_EVENT, MARKET_LIBRARY_STORAGE_KEY } from "../hooks/use-market-library";
import { MarketCartPage } from "./MarketCartPage";

import type { MarketCartRowQuote } from "../components/MarketCartResource";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

const auth = vi.hoisted((): { userId: string | null; listeners: Set<() => void> } => ({ userId: null, listeners: new Set() }));
const renderedRow = vi.hoisted(() => vi.fn());
const batchMocks = vi.hoisted(() => ({
  rowQuote: null as MarketCartRowQuote | null,
  resolveCurrent: vi.fn(),
  getQuote: vi.fn(),
  acquire: vi.fn(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.userId, listeners: auth.listeners }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../hooks/use-market-wishlist", () => ({ useMarketWishlist: () => ({ wishlistCount: 0 }) }));
vi.mock("../hooks/use-market-compare", () => ({ useMarketCompare: () => ({ compareCount: 0 }) }));
vi.mock("../models/market-acquisition-target", () => ({
  resolveCurrentMarketAcquisitionRecord: batchMocks.resolveCurrent,
}));
vi.mock("../commerce-api", () => ({
  getMarketplaceCommerceQuote: batchMocks.getQuote,
}));
vi.mock("@/platform/creator-marketplace-client", () => ({
  acquireCreatorMarketplaceCloudLibraryRelease: batchMocks.acquire,
}));
vi.mock("../components/MarketCartResource", () => ({
  MarketCartResource: ({
    resourceId,
    ownerKey,
    onRemove,
    onQuoteChange,
  }: {
    resourceId: string;
    ownerKey: string;
    onRemove: (id: string) => void;
    onQuoteChange?: (id: string, state: MarketCartRowQuote | null) => void;
  }) => {
    renderedRow(resourceId, ownerKey);
    useEffect(() => {
      if (batchMocks.rowQuote && batchMocks.rowQuote.resourceId === resourceId) {
        onQuoteChange?.(resourceId, batchMocks.rowQuote);
      }
    }, [onQuoteChange, resourceId]);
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
  batchMocks.rowQuote = null;
  batchMocks.resolveCurrent.mockReset();
  batchMocks.getQuote.mockReset();
  batchMocks.acquire.mockReset();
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
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("장바구니");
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
    expect(screen.getByRole("link", { name: "소재 찾기" }).getAttribute("href")).toBe("/market/browse");
    expect(renderedRow).not.toHaveBeenCalled();
  });

  it("로그인 후 게스트 장바구니 가져오기 배너와 장바구니 비우기 확인이 동작한다", () => {
    auth.userId = "alice";
    localStorage.setItem(marketCartStorageKey("guest"), JSON.stringify([id(7)]));
    mount();
    expect(screen.getByRole("region", { name: "게스트 장바구니 가져오기" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "내 장바구니로 가져오기" }));
    expect(screen.getByRole("heading", { name: id(7) })).toBeTruthy();
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "장바구니 비우기" }));
    fireEvent.click(screen.getByRole("button", { name: "비우기 확인" }));
    expect(screen.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeTruthy();
  });

  it("무료 소재 일괄 받기 완료 시 로컬 보관함 캐시를 갱신하고 MARKET_LIBRARY_EVENT를 발행한다", async () => {
    const freeId = id(9);
    const record = {
      id: freeId,
      packageId: "community/brush/free-ink",
      name: "무료 잉크",
      kind: "brush",
      resourceVersion: "1.0.0",
      publisher: { id: "pub-1", name: "작가", avatar: null },
    } as unknown as CreatorMarketplaceResourceRecord;
    auth.userId = "alice";
    localStorage.setItem(marketCartStorageKey("account:alice"), JSON.stringify([freeId]));
    batchMocks.rowQuote = {
      resourceId: freeId,
      record,
      amount: 0,
      checkoutRequired: false,
      alreadyEntitled: false,
    };
    batchMocks.resolveCurrent.mockResolvedValue({
      record,
      redirectedToCurrentHead: false,
      target: { logicalPackId: "community:pack-free" },
    });
    batchMocks.getQuote.mockResolvedValue({
      resourceId: freeId,
      productId: "pub-1/community/brush/free-ink",
      productType: "market-resource",
      productName: record.name,
      operationMode: "free",
      amount: 0,
      currency: "KRW",
      checkoutRequired: false,
      alreadyEntitled: false,
      checkoutEnabled: false,
      policyNotice: "무료 운영",
      paymentMethods: [],
    });
    batchMocks.acquire.mockResolvedValue({
      libraryItemId: "lib-item-9",
      membership: "active",
      logicalPackId: "community:pack-free",
      updatedAt: "2026-12-23T00:00:00.000Z",
    });

    const events: unknown[] = [];
    const onEvent = (event: Event) => events.push((event as CustomEvent).detail);
    window.addEventListener(MARKET_LIBRARY_EVENT, onEvent);
    try {
      mount();
      fireEvent.click(screen.getByRole("checkbox"));
      fireEvent.click(screen.getByRole("button", { name: /무료 소재 1개 한 번에 받기/ }));
      await waitFor(() => expect(batchMocks.acquire).toHaveBeenCalledWith(freeId));
      await waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]).toEqual({ userId: "alice" });
      expect(localStorage.getItem(`${MARKET_LIBRARY_STORAGE_KEY}alice`)).toContain(freeId);
    } finally {
      window.removeEventListener(MARKET_LIBRARY_EVENT, onEvent);
    }
  });
});
