// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketResources } from "../hooks/use-market-resources";

import { MarketHomePage } from "./MarketHomePage";

import type { MarketResourcesPage } from "../hooks/use-market-resources";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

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

function page(items: CreatorMarketplaceResourceRecord[]): MarketResourcesPage {
  return {
    items,
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
  };
}

const SAMPLE_ITEMS = [
  { id: "r-3d", kind: "3d-asset", license: "cc0-1.0", containsAi: false, tags: ["배경"] },
  { id: "r-brush", kind: "brush", license: "toonstudio-standard", containsAi: true, tags: ["선화"] },
] as CreatorMarketplaceResourceRecord[];

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
  useResources.mockReturnValue(page(SAMPLE_ITEMS));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

describe("MarketHomePage 표시 밀도 연동", () => {
  it("간편 모드에서는 보조 메타 줄을 숨기고, 전문가 모드에서 실제 집계·도구 링크를 표시하며 투명성 안내는 두 모드 모두 보존한다", () => {
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId("market-expert-meta-bar")).toBeNull();
    expect(screen.getByTestId("market-ranking-transparency-note").textContent).toContain("스폰서 순위 개입 없음");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    const bar = screen.getByTestId("market-expert-meta-bar");
    expect(bar.textContent).toContain("불러온 소재 2");
    expect(bar.textContent).toContain("3D 1");
    expect(bar.textContent).toContain("상업 허용 2");
    expect(bar.textContent).toContain("No-AI 1");
    expect(screen.getByTestId("market-ranking-transparency-note").textContent).toContain("스폰서 순위 개입 없음");
    expect(screen.getByTestId("market-filters-and-policy-disclosure")).toBeTruthy();
  });

  it("전문가 모드 영어 화면에는 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    setStudioUiExperienceLevel("expert");
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );

    const bar = screen.getByTestId("market-expert-meta-bar");
    expect(bar.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(bar.textContent).toContain("Loaded 2");
  });
});
