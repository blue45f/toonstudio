// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCreatorStorefrontPage } from "./MarketCreatorStorefrontPage";
import { buildStorefrontCatalogCsv } from "./market-storefront-catalog-csv";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const OFFICIAL_ID = "00000000-0000-4000-8000-000000000001";

const resourceMocks = vi.hoisted(() => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: resourceMocks.useMarketResources,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resourceMocks.useMarketResources.mockReturnValue({
    items: CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
      (record) => record.publisher.id === OFFICIAL_ID,
    ).slice(0, 2),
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("MarketCreatorStorefrontPage 카탈로그 CSV 내보내기 및 44px 터치 규격", () => {
  it("buildStorefrontCatalogCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const starter = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const csv = buildStorefrontCatalogCsv(OFFICIAL_ID, "=위험배급자", [
      { ...starter, name: "@악성패키지", packageId: "+pkg/1" },
    ]);

    expect(csv.startsWith("\uFEFFpublisherId,publisherName,resourceId,packageId,name")).toBe(true);
    expect(csv).toContain(`${OFFICIAL_ID},'=위험배급자,${starter.id},'+pkg/1,'@악성패키지`);
  });

  it("카탈로그 CSV 버튼이 44px 규격을 충족하고 UTF-8 CSV 다운로드를 실행한다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:storefront-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={[`/market/creator/${OFFICIAL_ID}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const followBtn = screen.getByRole("button", { name: "배급자 팔로우" });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const csvBtn = screen.getByRole("menuitem", { name: "카탈로그 CSV" });
    // 메뉴 항목의 높이(44px 이상)는 공용 scene.css가 정한다.
    expect(csvBtn.className).toContain("more-menu__item");
    expect(followBtn.className).toContain("min-h-11");

    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
