// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SearchPage } from "./SearchPage";
import { useApp } from "@/shared/lib/store";

vi.mock("@/shared/components/search-explorer", () => ({
  SearchExplorer: ({ initialQuery }: { initialQuery: string }) => (
    <section aria-label="작품 검색">
      <input type="search" aria-label="작품 검색어" defaultValue={initialQuery} />
    </section>
  ),
}));
vi.mock("@/shared/components/unified-search-sections", () => ({
  UnifiedSearchSections: () => <section data-testid="unified-search" />,
}));
vi.mock("@/shared/components/page-entrance/PageEntrance", () => ({
  PageEntrance: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav aria-label="문맥 안내" />,
}));
vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
  registerI18nLocaleEntries: () => undefined,
  registerI18nEnglishSourceEntries: () => undefined,
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  useBilingualI18nRevision: () => undefined,
  translateBilingualValueForActiveLocale: (_namespace: string, ko: unknown) => ko,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="search-location">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  window.sessionStorage.clear();
  useApp.setState({ recentSearches: [] });
});

afterEach(cleanup);

describe("SearchPage 활성 조건 칩·최근 검색 기록·주소 복사", () => {
  it("활성 URL 조건 한글 라벨·개별 해제, 공유 최근 검색어 재적용·비우기, 검색 주소 복사를 동작시킨다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/search?q=%ED%9A%8C%EA%B7%80&genres=%ED%8C%90%ED%83%80%EC%A7%80&pricing=free"]}>
        <SearchPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    // 단일 searchbox 불변식 유지 확인
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("search-page-tools").querySelector("summary") as HTMLElement);
    expect(screen.getByTestId("search-active-facets-bar")).toBeTruthy();
    expect(screen.getByTestId("search-remove-facet-genres").textContent).toContain("장르: 판타지");
    expect(screen.getByTestId("search-recent-chip-회귀")).toBeTruthy();
    expect(useApp.getState().recentSearches).toContain("회귀");

    fireEvent.click(screen.getByTestId("search-copy-url-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("pricing=free");

    fireEvent.click(screen.getByTestId("search-remove-facet-genres"));
    expect(screen.getByTestId("search-location").textContent).toBe("/search?q=%ED%9A%8C%EA%B7%80&pricing=free");

    fireEvent.click(screen.getByTestId("search-clear-recent-btn"));
    expect(screen.queryByTestId("search-recent-queries")).toBeNull();
  });

  it("클립보드 복사 실패 시 거짓 성공 대신 직접 복사 안내를 표시한다", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });

    render(
      <MemoryRouter initialEntries={["/search?q=test"]}>
        <SearchPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("search-page-tools").querySelector("summary") as HTMLElement);
    const btn = screen.getByTestId("search-copy-url-btn");
    fireEvent.click(btn);
    await waitFor(() => {
      expect(btn.textContent).toContain("주소창에서 직접 복사해 주세요");
    });
  });
});
