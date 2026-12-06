// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import {
  buildMarketHomeFeedCsv,
  buildMarketHomeShareSearch,
  parseMarketHomePresetParam,
  parseMarketHomeRightsParam,
} from "./market-home-csv";
import { MarketHomePage } from "./MarketHomePage";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: { id: string } }) => (
    <div data-testid={`resource-${record.id}`} />
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useResources = vi.mocked(useMarketResources);

const sampleItems = [
  {
    id: "bg-city-01",
    name: "=현대 도시 3D 세트",
    kind: "3d-asset",
    license: "cc0-1.0",
    containsAi: false,
    tags: ["배경", "도시"],
    publisher: { id: "pub-1", name: "@도시공방" },
  },
  {
    id: "brush-ai-02",
    name: "+보조 브러시",
    kind: "brush",
    license: "cc-by-4.0",
    containsAi: true,
    tags: ["브러시"],
    publisher: { id: "pub-2", name: "브러시랩" },
  },
] as unknown as CreatorMarketplaceResourceRecord[];

function marketPage(overrides: Partial<MarketResourcesPage> = {}): MarketResourcesPage {
  return {
    items: sampleItems,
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketHomePage ?preset & ?rights deep-link init + curated CSV export", () => {
  it("parses preset/rights params, builds share search, and escapes formulas in CSV", () => {
    expect(parseMarketHomePresetParam("bg-3d")).toBe("bg-3d");
    expect(parseMarketHomePresetParam("invalid")).toBeNull();
    expect(parseMarketHomeRightsParam("no-ai")).toBe("no-ai");
    expect(buildMarketHomeShareSearch("?context=kept", "bg-3d", "no-ai")).toBe(
      "?context=kept&preset=bg-3d&rights=no-ai",
    );

    const csv = buildMarketHomeFeedCsv(sampleItems, "bg-3d", "no-ai", true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=현대 도시 3D 세트");
    expect(csv).toContain("'@도시공방");
  });

  it("initializes from ?preset=bg-3d&rights=no-ai, copies share link, and downloads CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:market-home");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    useResources.mockReturnValue(marketPage());

    render(
      <MemoryRouter initialEntries={["/market?preset=bg-3d&rights=no-ai"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("resource-bg-city-01")).toBeTruthy();
    expect(screen.queryByTestId("resource-brush-ai-02")).toBeNull();

    const copyBtn = screen.getByTestId("market-home-copy-link");
    const exportBtn = screen.getByTestId("market-home-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("preset=bg-3d");
    expect(String(writeText.mock.calls[0]?.[0])).toContain("rights=no-ai");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
