// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { marketCartStorageKey } from "../hooks/use-market-cart";
import { MarketCartButton } from "./MarketCartButton";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => null, listeners: new Set<() => void>() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174001";
function mount() {
  return render(<MemoryRouter><MarketCartButton resourceId={RESOURCE_ID} resourceName="도시 배경" /></MemoryRouter>);
}
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("상세 장바구니 버튼", () => {
  it("담기 후 실제 장바구니 링크 하나를 제공하고 소재를 자동 획득하지 않는다", () => {
    mount();
    const add = screen.getByRole("button", { name: "도시 배경 장바구니 담기" });
    expect(add.className).toContain("min-h-11");
    expect(add.className).toContain("keep-all");
    fireEvent.click(add);
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBe(JSON.stringify([RESOURCE_ID]));
    expect(screen.getByRole("link", { name: "도시 배경 담김 · 장바구니 보기" }).getAttribute("href")).toBe("/market/cart");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("구매 완료")).toBeNull();
  });

  it("저장 실패 시 담김 링크를 만들지 않고 버튼 옆에 오류를 보여준다", () => {
    mount();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.click(screen.getByRole("button", { name: "도시 배경 장바구니 담기" }));
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(screen.queryByRole("link")).toBeNull();
    expect(localStorage.getItem(marketCartStorageKey("guest"))).toBeNull();
  });
});
