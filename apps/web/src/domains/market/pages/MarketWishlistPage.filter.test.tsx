// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { useI18n } from "@/shared/lib/i18n";

import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { MarketWishlistPage } from "./MarketWishlistPage";
import { buildMarketWishlistCsv } from "./market-wishlist-csv";

vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: vi.fn(),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: { name: string } }) => <h2>{record.name}</h2>,
}));

const detail = vi.mocked(useMarketResourceDetail);
const guestKey = "toonspectrum:market:wishlist:guest";

function LocationOut() {
  return <output data-testid="wishlist-url">{useLocation().search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MarketWishlistPage URL search, moodboard deep-linking & CSV export", () => {
  it("filters saved items by search query with URL sync and builds UTF-8 BOM CSV", () => {
    const base = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const reload = vi.fn();
    const palaceRecord = { ...base, id: "item-palace", name: "황궁 대연회장 3D" };
    const brushRecord = { ...base, id: "item-brush", name: "먹선 펜촉 세트" };
    const palaceResult = { record: palaceRecord, loading: false, notFound: false, error: null, staleSavedAt: null, reload };
    const brushResult = { record: brushRecord, loading: false, notFound: false, error: null, staleSavedAt: null, reload };
    detail.mockImplementation((id: string | undefined) => (id === "item-palace" ? palaceResult : brushResult));

    localStorage.setItem(guestKey, JSON.stringify(["item-palace", "item-brush"]));

    render(
      <MemoryRouter initialEntries={["/market/wishlist"]}>
        <MarketWishlistPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "황궁 대연회장 3D" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "먹선 펜촉 세트" })).toBeTruthy();

    fireEvent.change(screen.getByTestId("market-wishlist-search"), {
      target: { value: "황궁" },
    });
    expect(screen.getByTestId("wishlist-url").textContent).toContain("q=%ED%99%A9%EA%B6%81");
    expect(screen.getByRole("heading", { name: "황궁 대연회장 3D" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "먹선 펜촉 세트" })).toBeNull();

    const csv = buildMarketWishlistCsv(
      ["item-palace"],
      { "item-palace": { ...base, id: "item-palace", name: "황궁 대연회장 3D" } },
      [{ id: "c1", name: "1화 배경", description: "", resourceIds: ["item-palace"], updatedAt: "" }],
      { "item-palace": "역광 배치" },
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("item-palace,황궁 대연회장 3D");
    expect(csv).toContain("1화 배경,역광 배치");
  });
});
