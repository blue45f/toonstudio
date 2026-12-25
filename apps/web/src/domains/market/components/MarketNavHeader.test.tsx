// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MarketComparePage } from "../pages/MarketComparePage";
import { MARKET_CART_STORAGE_KEY } from "../hooks/use-market-cart";

import { MarketCompareToggle } from "./MarketCompareToggle";
import { MarketNavHeader } from "./MarketNavHeader";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** 마켓 이름표를 키보드로 열고 나온 항목을 돌려준다. */
function openMarketSwitch() {
  const nav = screen.getByRole("navigation", { name: "마켓" });
  const trigger = within(nav).getByRole("button");
  fireEvent.keyDown(trigger, { key: "Enter" });
  return { trigger, items: screen.getAllByRole("menuitem") };
}

describe("MarketNavHeader", () => {
  it("shows one name tag that opens all nine market destinations in a fixed order", () => {
    render(<MemoryRouter initialEntries={["/market/browse"]}><MarketNavHeader /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "마켓" });
    // 열기 전에는 단추 하나뿐이고, 옛 위쪽 띠(작업실 이름·레퍼런스·강좌·Studio)는 없다.
    expect(within(nav).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(nav.textContent).not.toMatch(/소재 작업실|장면 레퍼런스|제작 강좌|Studio/u);
    const { items } = openMarketSwitch();
    const pictures = items.map((item) => item.querySelector("img")?.getAttribute("src"));
    expect(pictures.every(Boolean)).toBe(true);
    expect(new Set(pictures).size).toBe(items.length);
    expect(items.map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["마켓 홈", "/market"],
      ["찾아보기", "/market/browse"],
      ["내 소재", "/market/library"],
      ["찜", "/market/wishlist"],
      ["장바구니", "/market/cart"],
      ["주문", "/market/orders"],
      ["판매", "/market/seller"],
      ["맞춤", "/market/fit"],
      ["비교", "/market/compare"],
    ]);
  });

  it.each([
    ["/market", "마켓 홈"],
    ["/market/browse", "찾아보기"],
    ["/market/resource/abc", "찾아보기"],
    ["/market/creator/abc", "찾아보기"],
    ["/market/library", "내 소재"],
    ["/market/wishlist", "찜"],
    ["/market/cart", "장바구니"],
    ["/market/checkout/abc", "장바구니"],
    ["/market/orders", "주문"],
    // 판매 진입은 판매자 센터 하나만 둔다 (S1-5). 등록·관리 URL에서도 같은 항목이 현재 위치다.
    ["/market/seller", "판매"],
    ["/market/manage", "판매"],
    ["/market/publish", "판매"],
    ["/market/fit", "맞춤"],
    ["/market/compare", "비교"],
  ])("marks exactly one current place for %s: %s", (route, label) => {
    render(<MemoryRouter initialEntries={[route]}><MarketNavHeader /></MemoryRouter>);
    const { trigger, items } = openMarketSwitch();
    expect(trigger.textContent).toBe(label);
    const current = items.filter((item) => item.getAttribute("aria-current") === "page");
    expect(current.map((item) => item.textContent)).toEqual([label]);
  });

  it("sends 찾아보기 to the browse list at /market/browse, not the market home (P-10)", () => {
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketNavHeader />
        <Routes>
          <Route path="/market" element={<p>마켓 홈 화면</p>} />
          <Route path="/market/browse" element={<p>탐색 결과</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const { items } = openMarketSwitch();
    const browse = items.find((item) => item.textContent === "찾아보기");
    expect(browse?.getAttribute("href")).toBe("/market/browse");
    // 마켓 홈에서는 홈 항목이 현재 위치고 찾아보기는 아니다.
    expect(browse?.getAttribute("aria-current")).toBeNull();
    if (browse) fireEvent.click(browse);
    expect(screen.getByText("탐색 결과")).toBeTruthy();
    expect(screen.getByRole("button", { name: "찾아보기, 마켓" }).textContent).toBe("찾아보기");
  });

  it("appends a count after the name only when something is saved", () => {
    const first = "11111111-1111-4111-8111-111111111111";
    const second = "22222222-2222-4222-8222-222222222222";
    localStorage.setItem(`${MARKET_CART_STORAGE_KEY}:guest`, JSON.stringify([first, second]));
    render(<MemoryRouter initialEntries={["/market/cart"]}><MarketNavHeader /></MemoryRouter>);
    const { trigger, items } = openMarketSwitch();
    expect(trigger.textContent).toBe("장바구니 2");
    expect(items.map((item) => item.textContent)).toContain("장바구니 2");
    expect(items.map((item) => item.textContent)).toContain("찜");
    expect(items.map((item) => item.textContent)).toContain("비교");
  });

  it("carries a real comparison selection through the 비교 item into the manifest table", () => {
    const record = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <Routes>
          <Route path="/market/browse" element={<><MarketNavHeader /><MarketCompareToggle record={record} /></>} />
          <Route path="/market/compare" element={<MarketComparePage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: `비교하기 · ${record.name} 비교 목록에 추가` }));
    expect(screen.getByRole("button", { name: `비교 중 · ${record.name} 비교 목록에서 제거` })
      .getAttribute("aria-pressed")).toBe("true");
    const { items } = openMarketSwitch();
    const compare = items.find((item) => item.textContent === "비교 1");
    expect(compare?.getAttribute("href")).toBe("/market/compare");
    if (compare) fireEvent.click(compare);
    expect(screen.getByRole("heading", { name: "소재 비교" })).toBeTruthy();
    expect(screen.getByRole("table").textContent).toContain(record.name);
    expect(screen.getAllByRole("navigation", { name: "마켓" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "비교 1, 마켓" })).toBeTruthy();
  });
});
