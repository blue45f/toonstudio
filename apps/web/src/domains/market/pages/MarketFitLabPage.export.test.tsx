// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { useMarketProductionProfile } from "../hooks/use-market-production-profile";
import { useMarketResources } from "../hooks/use-market-resources";
import {
  DEFAULT_MARKET_PRODUCTION_PROFILE,
  evaluateAndSortMarketProductionRecords,
  mergeMarketProductionProfile,
} from "../models/market-production-fit";
import { buildMarketFitReportCsv } from "../models/market-fit-report-csv";
import { MarketFitLabPage } from "./MarketFitLabPage";

vi.mock("../hooks/use-market-production-profile", () => ({
  useMarketProductionProfile: vi.fn(),
}));
vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: vi.fn(() => ({
    record: null,
    loading: false,
    error: null,
    stale: false,
    staleSavedAt: null,
    reload: vi.fn(),
  })),
}));
vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));
vi.mock("../components/MarketNavHeader", () => ({
  MarketNavHeader: () => <nav>내비</nav>,
}));
vi.mock("../components/MarketProductionProfileEditor", () => ({
  MarketProductionProfileEditor: () => <section>편집기</section>,
}));
vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: CreatorMarketplaceResourceRecord }) => (
    <article data-testid="fit-item">{record.name}</article>
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useProfile = vi.mocked(useMarketProductionProfile);
const useResources = vi.mocked(useMarketResources);

function sampleRecord(name: string, id: string, minVer: string): CreatorMarketplaceResourceRecord {
  return {
    schemaVersion: 1,
    packageId: `original/palette/${name.toLowerCase()}`,
    name,
    description: `${name} 설명`,
    kind: "palette",
    resourceVersion: "1.0.0",
    minimumStudioVersion: minVer,
    tags: [name.toLowerCase()],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [{
      id: `palette/${name.toLowerCase()}`,
      kind: "palette",
      name,
      delivery: { mode: "builtin-ref", runtimeRef: "studio-palette:test", byteSize: 0, sha256: "a".repeat(64) },
    }],
    id,
    manifestHash: "b".repeat(64),
    manifestByteSize: 128,
    publisher: { id: "pub-1", name: "작가", avatar: null },
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    isOwner: false,
    access: "free",
  } as CreatorMarketplaceResourceRecord;
}

function LocationOut() {
  return <output data-testid="fit-url">{useLocation().search}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MarketFitLabPage URL status/search sync & compatibility CSV report", () => {
  it("hydrates and syncs status/q query params while preserving slug and builds UTF-8 BOM CSV", () => {
    const profile = mergeMarketProductionProfile(DEFAULT_MARKET_PRODUCTION_PROFILE, { studioVersion: "1.4.0" });
    const ready = sampleRecord("ReadyAsset", "123e4567-e89b-42d3-a456-426614174011", "1.0.0");
    const blocked = sampleRecord("BlockedAsset", "123e4567-e89b-42d3-a456-426614174012", "9.0.0");

    useProfile.mockReturnValue({
      profile,
      hydrated: true,
      persistenceAvailable: true,
      updateProfile: vi.fn(),
      replaceProfile: vi.fn(),
      resetProfile: vi.fn(),
    });
    useResources.mockReturnValue({
      items: [ready, blocked],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={["/market/fit-lab?status=blocked"]}>
        <MarketFitLabPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getAllByTestId("fit-item").map((n) => n.textContent)).toEqual(["BlockedAsset"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /차단 1/ }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /전체 2/ }));
    expect(screen.getByTestId("fit-url").textContent).toBe("");

    const evaluated = evaluateAndSortMarketProductionRecords([ready, blocked], profile, (_k, fb) => fb);
    const csv = buildMarketFitReportCsv(evaluated, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("ReadyAsset,palette,1.0.0,cc0-1.0,false,ready");
    expect(csv).toContain("BlockedAsset,palette,9.0.0,cc0-1.0,false,blocked");
  });
});
