// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import {
  buildMarketBrowseResultsCsv,
  buildMarketBrowseShareSearch,
  parseMarketBrowseDisplaySortParam,
} from "./market-browse-csv";
import { MarketBrowsePage } from "./MarketBrowsePage";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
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
    items: CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2),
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

beforeEach(() => {
  useResources.mockReturnValue(makePage());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketBrowsePage ?displaySort deep-link init & results CSV export", () => {
  it("parses displaySort, builds share search, and escapes formulas in CSV", () => {
    expect(parseMarketBrowseDisplaySortParam("nameAsc")).toBe("nameAsc");
    expect(parseMarketBrowseDisplaySortParam("invalid")).toBe("server");
    expect(buildMarketBrowseShareSearch("?kind=brush", "nameAsc")).toBe(
      "?kind=brush&displaySort=nameAsc",
    );

    const csv = buildMarketBrowseResultsCsv(
      [
        {
          ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
          name: "=위험소재",
          publisher: { id: "p1", name: "@배급사", avatar: null },
        },
      ],
      "nameAsc",
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험소재");
    expect(csv).toContain("'@배급사");
  });

  it("restores ?displaySort=nameAsc, copies browse link, and downloads 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:market-browse");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/browse?kind=brush&displaySort=nameAsc"]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );

    // 주소 복사와 CSV 받기는 머리의 더보기 안에 있다.
    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "주소 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("displaySort=nameAsc");

    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "CSV 받기" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
