// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import { MarketBrowsePage } from "./MarketBrowsePage";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const acquiredSet = vi.hoisted(() => new Set<string>());

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    libraryItems: [...acquiredSet].map((id) => ({ resource: { id } })),
    libraryCount: acquiredSet.size,
    isAcquired: (id: string) => acquiredSet.has(id),
    loading: false,
    error: null,
    acquireResource: vi.fn(),
    removeResource: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: { id: string; name: string } }) => (
    <div data-testid={`resource-${record.id}`}>{record.name}</div>
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

vi.mock("@/shared/hooks/use-media-query", () => ({ useMediaQuery: vi.fn(() => false) }));

const useResources = vi.mocked(useMarketResources);

function makePage(overrides: Partial<MarketResourcesPage> = {}): MarketResourcesPage {
  return {
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

function QueryProbe() {
  const location = useLocation();
  return <output data-testid="location-query">{location.search}</output>;
}

beforeEach(() => {
  acquiredSet.clear();
  window.localStorage.clear();
  useResources.mockReturnValue(makePage());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MarketBrowsePage advanced operators, hideAcquired, exclude chips, and empty relaxation", () => {
  it("parses inline search operators into URL facet params on form submit", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketBrowsePage />
        <QueryProbe />
      </MemoryRouter>,
    );

    const searchbox = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" });
    fireEvent.change(searchbox, {
      target: { value: "티테이블 #로판 kind:3d-asset noai -사이버펑크" },
    });
    fireEvent.submit(searchbox.closest("form")!);

    const queryText = screen.getByTestId("location-query").textContent ?? "";
    expect(queryText).toContain("q=%ED%8B%B0%ED%85%8C%EC%9D%B4%EB%B8%94");
    expect(queryText).toContain("tag=%EB%A1%9C%ED%8C%90");
    expect(queryText).toContain("kind=3d-asset");
    expect(queryText).toContain("containsAi=false");
    expect(queryText).toContain("exclude=%EC%82%AC%EC%9D%B4%EB%B2%84%ED%8E%91%ED%81%AC");
  });

  it("hides acquired items and excluded keywords on the client and offers 1-click relaxation when empty", () => {
    const records = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2);
    acquiredSet.add(records[0]!.id);
    useResources.mockReturnValue(makePage({ items: records }));

    render(
      <MemoryRouter initialEntries={[`/market/browse?hideAcquired=true&exclude=${encodeURIComponent(records[1]!.name.split(" ")[0] ?? "없음")}`]}>
        <MarketBrowsePage />
        <QueryProbe />
      </MemoryRouter>,
    );

    // Both records filtered out -> empty state shows step-by-step relaxation chips
    const relaxRegion = screen.getByTestId("market-empty-relaxation-chips");
    const relaxExcludeBtn = within(relaxRegion).getByRole("button", { name: /제외어.*해제/ });
    fireEvent.click(relaxExcludeBtn);

    // Now record[1] becomes visible while record[0] stays hidden by hideAcquired
    expect(screen.queryByTestId(`resource-${records[0]!.id}`)).toBeNull();
    expect(screen.getByTestId(`resource-${records[1]!.id}`)).toBeTruthy();
  });
});
