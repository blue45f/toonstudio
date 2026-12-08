// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CatalogResearchPage } from "./CatalogResearchPage";
import { buildCatalogFacetDistributionCsv } from "./catalog-facet-distribution-csv";
import { downloadResearchFile, loadCatalogResearch } from "./catalog-research-data";
import { buildResearchSnapshot, parseResearchSnapshot } from "@/shared/lib/catalog-research";

vi.mock("./catalog-research-data", () => ({
  loadCatalogResearch: vi.fn(),
  downloadResearchFile: vi.fn(),
}));

const sampleRecords = [
  {
    id: "w0",
    slug: "w0",
    title: "별빛 회귀록",
    author: "김 작가",
    type: "webtoon",
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2025,
    genres: ["판타지"],
    tags: ["회귀"],
    availability: [{ platformId: "naver-webtoon" }],
  },
];

const sampleDataset = parseResearchSnapshot(
  buildResearchSnapshot(
    sampleRecords,
    { crawledAt: "2026-06-27T03:50:38Z", sourceVersion: "test" },
    "0123456789abcdef",
  ),
);

describe("CatalogResearchPage facet distribution CSV and 44px comparison chip", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(loadCatalogResearch).mockReset().mockResolvedValue({
      dataset: sampleDataset,
      mode: "network",
      offlineReady: true,
    });
    vi.mocked(downloadResearchFile).mockReset();
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator), {
        locks: { request: async (_k: string, op: () => unknown) => op() },
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("serializes facet distribution CSV with UTF-8 BOM and formula neutralization", () => {
    const csv = buildCatalogFacetDistributionCsv({
      snapshotHash: "0123456789abcdef",
      totalFiltered: 10,
      genres: [{ name: "=판타지", count: 7, share: 70 }],
      platforms: [{ name: "naver-webtoon", count: 10, share: 100 }],
      tags: [{ name: "회귀", count: 5, share: 50 }],
    });
    expect(csv.startsWith("\uFEFFsnapshotHash,totalFiltered,facetGroup,name,count,sharePercent\r\n")).toBe(true);
    expect(csv).toContain("'=판타지");
  });

  it("exports facet distribution CSV and enforces 44px on sticky comparison remove button", async () => {
    render(
      <MemoryRouter initialEntries={["/research/catalog"]}>
        <CatalogResearchPage />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "비교할 작품 찾기" });

    fireEvent.click(screen.getByRole("button", { name: "별빛 회귀록 비교 선택" }));
    const removeChipBtn = screen.getByRole("button", { name: "별빛 회귀록 비교에서 제거" });
    expect(removeChipBtn.className).toContain("size-11");

    const exportFacetsBtn = screen.getByTestId("catalog-export-facets-csv");
    expect(exportFacetsBtn.className).toContain("min-h-11");
    fireEvent.click(exportFacetsBtn);

    expect(downloadResearchFile).toHaveBeenCalledWith(
      "toonstudio-catalog-facets.csv",
      expect.stringContaining("\uFEFFsnapshotHash,totalFiltered,facetGroup"),
      "text/csv;charset=utf-8",
    );
  });
});
