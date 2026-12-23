// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AuthorsPage } from "./AuthorsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("./local-catalog-fallback", async () => {
  const actual = await vi.importActual<typeof import("./local-catalog-fallback")>("./local-catalog-fallback");
  return {
    ...actual,
    useLocalCatalogFallback: (_url: string, state: unknown) => state,
  };
});

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="authors-location">{`${loc.pathname}${loc.search}`}</output>;
}

const SAMPLE_AUTHORS = [
  {
    name: "김판타지",
    workCount: 2,
    totalViews: 500_000,
    avgRating: 4.9,
    topGenres: ["판타지"],
    types: ["webnovel" as const],
    cover: ["var(--color-raised)", "var(--color-panel)"] as [string, string],
  },
  {
    name: "박액션",
    workCount: 6,
    totalViews: 1_200_000,
    avgRating: 4.5,
    topGenres: ["액션"],
    types: ["webtoon" as const],
    cover: ["var(--color-raised)", "var(--color-panel)"] as [string, string],
  },
];

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resource.read.mockReturnValue({
    data: { total: 2, authors: SAMPLE_AUTHORS },
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });
}

describe("AuthorsPage 매체 필터·정렬·딥링크 동기화", () => {
  it("URL ?type=&sort= 쿼리를 양방향 동기화하고 정렬·매체 필터·링크 복사를 수행한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/authors?type=webnovel&sort=rating"]}>
        <AuthorsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    openMenu("작가 거르기·정렬");
    expect(screen.getByRole("menuitemcheckbox", { name: "웹소설 작가" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("김판타지")).toBeTruthy();
    expect(screen.queryByText("박액션")).toBeNull();

    // 전체 분야로 해제하고 작품 많은 순 정렬 전환
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "전체 분야" }));
    openMenu("작가 거르기·정렬");
    expect(screen.getByRole("menuitemcheckbox", { name: "평균 평점순" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "작품 많은 순" }));

    // 고른 값은 단추에 그대로 보인다.
    expect(screen.getByRole("button", { name: /작가 거르기·정렬/u }).textContent).toContain("작품 많은 순");

    const grid = screen.getByTestId("authors-card-grid");
    const headings = within(grid).getAllByRole("heading", { level: 2 }).map((el) => el.textContent);
    expect(headings).toEqual(["박액션", "김판타지"]);
    expect(screen.getByTestId("authors-location").textContent).toBe("/authors?sort=works");

    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: /팬카페/ }).getAttribute("href")).toBe("/community/author");
    fireEvent.click(screen.getByRole("menuitem", { name: "필터 링크 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("/authors?sort=works");
  });
});
