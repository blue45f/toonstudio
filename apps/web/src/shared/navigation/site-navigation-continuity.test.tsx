// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SearchExplorer } from "@/shared/components/search-explorer";
import {
  headerSectionForPath,
  purposeActive,
} from "@/shared/components/site-header-navigation";
import { PageRoleAndJourneyNavigator } from "@/shared/components/workspace/PageRoleAndJourneyNavigator";
import { resolvePageRoleJourney } from "@/shared/components/workspace/page-role-journey-map";
import {
  CREATOR_JOURNEY_STAGES,
  resolveShellJourneySummary,
} from "@/shared/components/workspace/page-role-journey-shell-lite";
import { workspaceNavigationActiveId } from "@/shared/components/workspace/workspace-active-destination";
import { useI18n } from "@/shared/lib/i18n-core";
import {
  clearRememberedCatalogReturnForTest,
  readRememberedCatalogReturn,
  resolveCatalogReturnTarget,
  sanitizeCatalogOrigin,
} from "@/shared/navigation/catalog-return-context";
import Link from "@/shared/navigation/router-link";

vi.mock("@/platform/search-client", () => ({
  fetchSearchResponse: vi.fn(async () => ({
    items: [],
    total: 0,
    page: 1,
    pageSize: 24,
    totalPages: 1,
    topTags: [],
    catalog: null,
  })),
  isSearchAbortError: (error: unknown) => error instanceof Error && error.name === "AbortError",
}));

const initialLang = useI18n.getState().lang;

beforeEach(() => {
  useI18n.getState().setLang("ko");
  clearRememberedCatalogReturnForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.getState().setLang(initialLang);
  clearRememberedCatalogReturnForTest();
});

function LocationEcho({ testId = "route-location" }: { readonly testId?: string }) {
  const location = useLocation();
  return <output data-testid={testId}>{`${location.pathname}${location.search}`}</output>;
}

describe("전역 탐색 연속성 및 경로 이탈 방지 (shared)", () => {
  it("작품 찾기·검색·상세·요금제 경로에서 5단계 여정 셸과 헤더 활성 표시가 홈으로 무너지지 않는다", () => {
    expect(resolveShellJourneySummary("/search")).toMatchObject({ stageNumber: 5, accentTone: "market" });
    expect(resolveShellJourneySummary("/title/tower-of-god")).toMatchObject({ stageNumber: 5, accentTone: "market" });
    expect(resolveShellJourneySummary("/pricing")).toMatchObject({ stageNumber: 5, accentTone: "support" });
    expect(resolveShellJourneySummary("/library")).toMatchObject({ stageNumber: 5, accentTone: "support" });

    expect(resolvePageRoleJourney("/search").recommendedNextSteps.map((step) => step.href)).toContain("/explore");
    expect(resolvePageRoleJourney("/ranking").recommendedNextSteps.map((step) => step.href)).toContain("/explore");
    expect(resolvePageRoleJourney("/pricing").recommendedNextSteps.map((step) => step.href)).toContain("/membership");

    expect(headerSectionForPath("/discover")).toBe("explore");
    expect(headerSectionForPath("/explore")).toBe("explore");
    expect(headerSectionForPath("/ranking")).toBe("explore");
    expect(headerSectionForPath("/calendar")).toBe("explore");
    expect(headerSectionForPath("/search")).toBe("explore");
    expect(headerSectionForPath("/market")).toBe("market");
    expect(headerSectionForPath("/learn")).toBe("learn");
    expect(headerSectionForPath("/help")).toBe("learn");
    expect(headerSectionForPath("/create")).toBe("studio");
    expect(headerSectionForPath("/create/template")).toBe("studio");
    expect(purposeActive("/library", "/library")).toBe(true);
    expect(purposeActive("/search", "/discover")).toBe(true);

    // 멤버십·포인트·요금제·내 구독 멤버십 경로의 활성 그룹 누락(null 반환) 방지.
    expect(workspaceNavigationActiveId("/membership")).toBe("all-menu");
    expect(workspaceNavigationActiveId("/membership/usage")).toBe("all-menu");
    expect(workspaceNavigationActiveId("/account/points")).toBe("all-menu");
    expect(workspaceNavigationActiveId("/pricing")).toBe("all-menu");
    expect(workspaceNavigationActiveId("/memberships")).toBe("all-menu");

    // 단일 5단계 제작 여정 정본 라벨 확인(기획·콘티 → 3D·소재·리서치 → 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견).
    expect(CREATOR_JOURNEY_STAGES[3]?.shortLabelKo).toBe("검수·연재 협업");
    expect(CREATOR_JOURNEY_STAGES[4]?.badgeKo).toBe("출고·독자 발견");
    expect(CREATOR_JOURNEY_STAGES[4]?.shortLabelKo).toBe("출고·독자 발견");
    expect(resolveShellJourneySummary("/library").stageBadgeKo).toBe("출고·독자 발견");
    expect(resolveShellJourneySummary("/library").stageBadgeKo).not.toContain("AI 고객센터");
  });

  it("/library 여정 내비게이션의 5단계 표시가 'AI 고객센터' 대신 '출고·독자 발견'과 다음 액션을 일관되게 보여준다", () => {
    render(
      <MemoryRouter initialEntries={["/library"]}>
        <PageRoleAndJourneyNavigator pathname="/library" compact defaultCollapsed />
      </MemoryRouter>,
    );
    const bar = document.querySelector('[data-role-journey-bar="true"]');
    expect(bar).not.toBeNull();
    expect(bar?.textContent).toContain("출고·독자 발견");
    expect(bar?.querySelector("[data-journey-location]")?.textContent).toBe("내 서재");
    expect(bar?.textContent).toContain("내 서재");
    expect(bar?.textContent).not.toMatch(/AI 고객센터 ·/u);
    const stageFive = bar?.querySelector('[data-journey-stage="5"]');
    expect(stageFive?.textContent).toContain("출고·독자 발견");
    expect(stageFive?.textContent).not.toContain("AI 고객센터");
  });

  it.each([
    ["/explore?genres=%EB%A1%9C%EB%A7%A8%EC%8A%A4&sort=rating", "조건 탐색"],
    ["/ranking?axis=trending&platform=naver-webtoon", "통합 랭킹"],
    ["/calendar?day=fri", "연재 캘린더"],
    ["/search?q=%ED%99%94%EC%82%B0%EA%B7%80%ED%99%98&genres=%EB%AC%B4%ED%98%91", "작품 검색"],
    ["/library?status=reading", "내 서재"],
    ["/discover", "작품 찾기"],
  ])(
    "%s에서 RouterLink로 작품 상세 진입 시 필터가 포함된 출발 경로가 안전하게 기록된다",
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
              element={<LocationEcho testId="detail-location" />}
            />
          </Routes>
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole("link", { name: "작품 열기" }));
      expect(screen.getByTestId("detail-location").textContent).toBe("/title/sample-slug");
      expect(readRememberedCatalogReturn("sample-slug")).toBe(originUrl);

      const resolved = resolveCatalogReturnTarget({ slug: "sample-slug" });
      expect(resolved.href).toBe(originUrl);
      expect(resolved.labelKo).toBe(expectedBackLabel);
      expect(resolved.isDefaultExplore).toBe(false);
    },
  );

  it("안전하지 않은 외부 복귀 URL(open redirect)은 복귀 컨텍스트에서 차단한다", () => {
    expect(sanitizeCatalogOrigin("https://evil.test/phish")).toBeNull();
    expect(sanitizeCatalogOrigin("//evil.test/explore")).toBeNull();
    expect(sanitizeCatalogOrigin("/studio/secret")).toBeNull();
    expect(sanitizeCatalogOrigin("/explore?sort=rating")).toBe("/explore?sort=rating");
  });

  it("모바일 검색 필터 드로어는 배경을 inert 격리하고 Shift+Tab 및 외부 focusin 이탈을 막으며 Escape로 복귀한다", () => {
    render(
      <MemoryRouter initialEntries={["/search?q=판타지"]}>
        <main data-testid="page-behind-drawer">
          <button type="button" data-testid="outside-button">배경 버튼</button>
          <SearchExplorer />
        </main>
      </MemoryRouter>,
    );

    const openButton = screen.getByRole("button", { name: "필터" });
    fireEvent.click(openButton);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const portalRoot = dialog.closest('[data-search-filter-portal="true"]');
    expect(portalRoot).not.toBeNull();

    const outsideButton = screen.getByTestId("outside-button");
    const pageBehindDrawer = screen.getByTestId("page-behind-drawer");
    expect(pageBehindDrawer.inert).toBe(true);
    expect(pageBehindDrawer.getAttribute("aria-hidden")).toBe("true");

    // 시트 루트에 초점이 머문 상태에서 Shift+Tab을 눌러도 뒤쪽 배경이 아니라 시트 마지막 요소로 순환한다.
    dialog.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(outsideButton);

    // 외부 요소로 focusin이 새어 나가면 즉시 시트 내부로 되돌린다.
    fireEvent.focusIn(outsideButton);
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Escape로 닫으면 inert가 원복되고 필터 열기 버튼으로 초점이 돌아온다.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pageBehindDrawer.inert).toBe(false);
    expect(pageBehindDrawer.hasAttribute("aria-hidden")).toBe(false);
    expect(document.activeElement).toBe(openButton);
  });
});
