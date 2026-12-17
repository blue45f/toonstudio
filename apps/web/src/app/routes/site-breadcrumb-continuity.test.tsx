// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { appRoutes } from "@/app/routes/groups/app-routes";
import { DiscoverHubNavTabs, type CatalogHubKey } from "@/domains/catalog/DiscoverHubNavTabs";
import { TitleDetailBreadcrumb } from "@/domains/catalog/TitleDetailBreadcrumb";
import { useI18n } from "@/shared/lib/i18n-core";
import { clearRememberedCatalogReturnForTest } from "@/shared/navigation/catalog-return-context";
import Link from "@/shared/navigation/router-link";

const initialLang = useI18n.getState().lang;

beforeEach(() => {
  useI18n.getState().setLang("ko");
  clearRememberedCatalogReturnForTest();
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang(initialLang);
  clearRememberedCatalogReturnForTest();
});

function LocationEcho({ testId }: { readonly testId: string }) {
  const location = useLocation();
  return <output data-testid={testId}>{`${location.pathname}${location.search}`}</output>;
}

describe("작품 상세 필터 복귀 연속성", () => {
  it.each([
    ["/explore?genres=%EB%A1%9C%EB%A7%A8%EC%8A%A4&sort=rating", "조건 탐색"],
    ["/ranking?axis=trending&platform=naver-webtoon", "통합 랭킹"],
    ["/calendar?day=fri", "연재 캘린더"],
    ["/search?q=%ED%99%94%EC%82%B0%EA%B7%80%ED%99%98&genres=%EB%AC%B4%ED%98%91", "작품 검색"],
    ["/library?status=reading", "내 서재"],
    ["/discover", "작품 찾기"],
  ])(
    "%s에서 작품 상세 진입 후 뒤로가기 링크 클릭 시 출발 경로와 쿼리 필터를 그대로 복원한다",
    (originUrl, expectedBackLabel) => {
      render(
        <MemoryRouter initialEntries={[originUrl]}>
          <Routes>
            <Route
              path="*"
              element={
                <div>
                  <Link href="/title/sample-slug">작품 열기</Link>
                  <LocationEcho testId="origin-location" />
                </div>
              }
            />
            <Route
              path="/title/:slug"
              element={
                <div>
                  <TitleDetailBreadcrumb title="테스트 작품" />
                  <LocationEcho testId="detail-location" />
                </div>
              }
            />
          </Routes>
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole("link", { name: "작품 열기" }));
      expect(screen.getByTestId("detail-location").textContent).toBe("/title/sample-slug");

      const breadcrumb = screen.getByRole("navigation", { name: "작품 탐색 경로" });
      const backLink = within(breadcrumb).getByRole("link", { name: expectedBackLabel });
      expect(backLink.getAttribute("href")).toBe(originUrl);

      fireEvent.click(backLink);
      expect(screen.getByTestId("origin-location").textContent).toBe(originUrl);
    },
  );

  it.each<[CatalogHubKey, string]>([
    ["discover", "/discover"],
    ["explore", "/explore"],
    ["ranking", "/ranking"],
    ["calendar", "/calendar"],
    ["search", "/search"],
  ])(
    "작품 찾기 이름표(%s)가 등록된 다섯 허브를 빠짐없이 연결하고 현재 허브 하나만 표시한다",
    (currentHub, expectedPath) => {
      const registeredPaths = new Set(appRoutes.map((route) => route.path));
      render(
        <MemoryRouter initialEntries={[expectedPath]}>
          <DiscoverHubNavTabs current={currentHub} />
        </MemoryRouter>,
      );

      const nav = screen.getByTestId("catalog-hub-nav");
      fireEvent.keyDown(within(nav).getByRole("button"), { key: "Enter" });
      const links = screen.getAllByRole("menuitem");
      expect(links).toHaveLength(5);
      for (const link of links) {
        const href = link.getAttribute("href") ?? "";
        expect(registeredPaths.has(href), `unregistered hub href: ${href}`).toBe(true);
      }
      const activeLinks = links.filter((link) => link.getAttribute("aria-current") === "page");
      expect(activeLinks).toHaveLength(1);
      expect(activeLinks[0]?.getAttribute("href")).toBe(expectedPath);
    },
  );
});
