// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";
import {
  buildMarketResourceDetailCsv,
  parseMarketDetailFocusParam,
} from "./market-resource-detail-csv";
import { MarketResourceDetailPage } from "./MarketResourceDetailPage";

vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: vi.fn(),
}));

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketNavHeader", () => ({
  MarketNavHeader: () => <nav aria-label="마켓 내비게이션" />,
}));

vi.mock("../components/MarketProductionFitWorkbench", () => ({
  MarketProductionFitWorkbench: () => <section data-testid="fit-workbench">제작 적합성 워크벤치</section>,
}));

vi.mock("../components/MarketResourceDetailArticle", () => ({
  MarketResourceDetailArticle: () => <article data-testid="detail-article">상세 본문</article>,
}));

vi.mock("../components/MarketSceneCompletionJourney", () => ({
  MarketSceneCompletionJourney: () => <section data-testid="scene-journey">장면 완성 여정</section>,
}));

vi.mock("../models/market-jsonld", () => ({
  marketResourceJsonLd: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useDetail = vi.mocked(useMarketResourceDetail);
const useResources = vi.mocked(useMarketResources);

const sampleRecord = {
  id: "brush-ink-pro",
  name: "=프로 먹선 브러시",
  description: "웹툰 선화용 고해상도 먹선 브러시",
  kind: "brush",
  resourceVersion: "1.4.0",
  license: "cc-by-4.0",
  containsAi: false,
  tags: ["선화", "펜선"],
  compatibility: { engines: ["skia", "vello"] },
  publisher: { id: "pub-1", name: "@스튜디오 랩" },
} as unknown as CreatorMarketplaceResourceRecord;

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  vi.restoreAllMocks();
});

describe("MarketResourceDetailPage ?focus= deep-link & spec CSV export", () => {
  it("parses focus params and escapes spreadsheet formula prefixes in CSV", () => {
    expect(parseMarketDetailFocusParam("fit")).toBe("fit");
    expect(parseMarketDetailFocusParam("invalid")).toBe("all");

    const csv = buildMarketResourceDetailCsv(sampleRecord, 3, 2, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=프로 먹선 브러시");
    expect(csv).toContain("'@스튜디오 랩");
    expect(csv).toContain("No-AI");
  });

  it("filters visible detail sections via ?focus=fit, copies resource URL, and exports CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:market-detail");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    useDetail.mockReturnValue({
      record: sampleRecord,
      loading: false,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue({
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
    });

    render(
      <MemoryRouter initialEntries={["/market/resource/brush-ink-pro?focus=fit"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("fit-workbench")).toBeTruthy();
    expect(screen.queryByTestId("detail-article")).toBeNull();
    expect(screen.queryByTestId("scene-journey")).toBeNull();

    fireEvent.click(screen.getByTestId("market-detail-focus-all"));
    expect(screen.getByTestId("detail-article")).toBeTruthy();
    expect(screen.getByTestId("scene-journey")).toBeTruthy();

    const copyBtn = screen.getByTestId("market-detail-copy-link");
    const exportBtn = screen.getByTestId("market-detail-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/market/resource/brush-ink-pro");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
