// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppBreadcrumb } from "@/app/components/breadcrumb";
import { appRoutes } from "@/app/routes/groups/app-routes";
import { resolveBreadcrumbTrail } from "@/app/routes/route-breadcrumb";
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

describe("전역 브레드크럼 및 작품 상세 필터 복귀 연속성", () => {
  it.each([
    ["/", 0, null],
    ["/discover", 2, "작품 찾기"],
    ["/explore", 3, "조건 탐색"],
    ["/ranking", 3, "통합 랭킹"],
    ["/calendar", 3, "연재 캘린더"],
    ["/search", 3, "작품 검색"],
    ["/library", 3, "내 서재"],
    ["/market", 2, "마켓"],
    ["/learn", 2, "웹툰 배우기"],
    ["/learn/recipes", 3, "제작 레시피"],
    ["/learn/paths/foundation", 3, "학습 경로"],
    ["/learn/lessons/ep-1", 3, "강좌 레슨"],
    ["/pricing", 2, "요금제"],
    ["/help", 2, "도움말"],
  ] as const)(
    "%s 경로에서 누락 없이 일관된 브레드크럼과 등록된 부모 링크를 제공한다",
    (pathname, expectedLength, expectedLeaf) => {
      const trail = resolveBreadcrumbTrail(pathname);
      expect(trail).toHaveLength(expectedLength);

      const view = render(
        <MemoryRouter initialEntries={[pathname]}>
          <AppBreadcrumb items={trail} />
        </MemoryRouter>,
      );

      if (expectedLength === 0) {
        expect(view.container.querySelector("nav")).toBeNull();
        return;
      }

      const nav = screen.getByRole("navigation", { name: "현재 위치" });
      const registeredPaths = new Set(appRoutes.map((route) => route.path));
      const links = within(nav).getAllByRole("link");
      expect(links.length).toBeGreaterThanOrEqual(1);
      for (const link of links) {
        const href = link.getAttribute("href") ?? "";
        expect(registeredPaths.has(href), `unregistered breadcrumb parent href: ${href}`).toBe(true);
      }
      const current = nav.querySelector('[aria-current="page"]');
      expect(current?.textContent).toBe(expectedLeaf);
    },
  );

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
    "작품 찾기 5대 허브 선택 메뉴(%s)가 등록된 다섯 허브를 빠짐없이 연결하고 현재 허브를 표시한다",
    (currentHub, expectedPath) => {
      const registeredPaths = new Set(appRoutes.map((route) => route.path));
      render(
        <MemoryRouter initialEntries={[expectedPath]}>
          <DiscoverHubNavTabs current={currentHub} />
        </MemoryRouter>,
      );

      const nav = screen.getByTestId("catalog-hub-nav");
      const switcher = within(nav).getByRole("button", { name: /작품 찾기$/u });
      expect(switcher.getAttribute("aria-expanded")).toBe("false");
      fireEvent.keyDown(switcher, { key: "Enter" });
      const choices = screen.getByRole("menu");
      const links = within(choices).getAllByRole("menuitem");
      expect(links).toHaveLength(5);
      for (const link of links) {
        const href = link.getAttribute("href") ?? "";
        expect(registeredPaths.has(href), `unregistered hub href: ${href}`).toBe(true);
        expect(link.className).toContain("more-menu__item");
      }
      const activeLinks = links.filter((link) => link.getAttribute("aria-current") === "page");
      expect(activeLinks).toHaveLength(1);
      expect(activeLinks[0]?.getAttribute("href")).toBe(expectedPath);
    },
  );
});
