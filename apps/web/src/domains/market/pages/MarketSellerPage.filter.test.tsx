// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAssetPointsStore } from "@/domains/account/public/asset-points";
import { useI18n } from "@/shared/lib/i18n";

import { createSellerListing } from "../models/market-seller-listings";
import { buildSellerListingsCsv } from "../models/market-seller-listings-csv";
import { MarketSellerPage } from "./MarketSellerPage";

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => "seller-filter-1",
  getAuthSession: () => ({ user: { id: "seller-filter-1", name: "작가A" } }),
  listeners: new Set(),
}));

vi.mock("@/shared/lib/store", () => {
  const useApp = (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: "seller-filter-1" });
  useApp.getState = () => ({ userId: "seller-filter-1" });
  return { useApp };
});

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

function LocationOut() {
  return <output data-testid="seller-filter-url">{useLocation().search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useAssetPointsStore.getState().resetForTests();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MarketSellerPage listing search/kind filters & CSV export", () => {
  it("filters seller listings by query/kind with URL sync and exports UTF-8 BOM CSV", () => {
    const first = createSellerListing({
      sellerId: "seller-filter-1",
      sellerName: "작가A",
      title: "수채화 구름 브러시",
      kind: "brush",
      description: "하늘 채색용",
      pointPrice: 120,
    });
    const second = createSellerListing({
      sellerId: "seller-filter-1",
      sellerName: "작가A",
      title: "고딕 성당 팔레트",
      kind: "palette",
      description: "배경 배색용",
      pointPrice: 80,
    });
    if (!first.ok || !second.ok) throw new Error("seed failed");

    render(
      <MemoryRouter initialEntries={["/market/seller"]}>
        <MarketSellerPage />
        <LocationOut />
      </MemoryRouter>,
    );

    const listingsSection = within(screen.getByRole("region", { name: "판매자 리스팅" }));
    expect(listingsSection.getByText("수채화 구름 브러시")).toBeTruthy();
    expect(listingsSection.getByText("고딕 성당 팔레트")).toBeTruthy();

    fireEvent.change(screen.getByTestId("seller-listings-kind"), {
      target: { value: "palette" },
    });
    expect(screen.getByTestId("seller-filter-url").textContent).toContain("listingKind=palette");
    expect(listingsSection.queryByText("수채화 구름 브러시")).toBeNull();
    expect(listingsSection.getByText("고딕 성당 팔레트")).toBeTruthy();

    const csv = buildSellerListingsCsv([first.listing, second.listing], true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("수채화 구름 브러시,brush,120");
    expect(csv).toContain("고딕 성당 팔레트,palette,80");
  });
});
