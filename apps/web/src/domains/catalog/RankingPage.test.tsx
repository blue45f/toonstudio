// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { RANK_AXES, type RankedTitle } from "@/shared/lib/ranking";

import { RankingPage, RankingTopThreeSpotlight } from "./RankingPage";

vi.mock("@/shared/components/ranking-board", () => ({
  RankingBoard: ({
    initialAxis,
    initialPeriod,
    initialPlatform,
    onQuerySync,
  }: {
    initialAxis: string;
    initialPeriod?: string;
    initialPlatform: string;
    onQuerySync?: (patch: { axis?: string; period?: string; platform?: string }) => void;
  }) => (
    <div
      data-testid="ranking-board"
      data-axis={initialAxis}
      data-period={initialPeriod ?? "weekly"}
      data-platform={initialPlatform}
    >
      <button
        type="button"
        data-testid="mock-sync-rating-monthly"
        onClick={() => onQuerySync?.({ axis: "rating", period: "monthly" })}
      >
        동기화
      </button>
    </div>
  ),
}));
vi.mock("@/shared/components/ranking-method", () => ({ RankingMethod: () => <p>산식 본문</p> }));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function renderPage(entry = "/ranking") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RankingPage />
    </MemoryRouter>,
  );
}

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: /더보기|More/u }), { key: "Enter" });
}

describe("통합 랭킹 페이지", () => {
  it("짧은 제목 하나와 1위 읽기 단추 하나로 시작하고, 주소의 기준을 보드에 넘긴다", () => {
    renderPage("/ranking?axis=rating");
    const heading = screen.getByRole("heading", { level: 1, name: "인기" });
    const board = screen.getByTestId("ranking-board");
    expect(board.getAttribute("data-axis")).toBe("rating");
    expect(heading.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 순위를 아직 못 받았으면 1위 읽기는 눌리지 않는다.
    expect((screen.getByRole("button", { name: "1위 읽기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("ranking-visual-guide")).toBeNull();
    expect(document.querySelector("video")).toBeNull();
  });

  it("이웃 허브와 탐색·비교·이야기·작품 시작·공유는 더보기 안에 있다", () => {
    renderPage();
    // 사이트 머리글의 '작품 찾기'와 같은 이름표를 쪽 머리에 또 두지 않는다.
    expect(screen.queryByTestId("catalog-hub-nav")).toBeNull();
    openMore();
    const hrefs = screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")).filter(Boolean);
    expect(hrefs).toEqual(["/discover", "/explore", "/calendar", "/search", "/compare", "/community", "/create"]);
    expect(screen.getByRole("menuitem", { name: "랭킹 공유" })).toBeTruthy();
  });

  it("산식 설명은 접어 두고, 접힌 줄에 관점 수를 알려 준다", () => {
    const { container } = renderPage();
    // 화면 위쪽의 "숫자로 보기" 묶음도 details라서, 산식 설명 묶음만 골라 본다.
    const details = container.querySelector<HTMLDetailsElement>("details:not([data-surface-telemetry-fold])");
    expect(details?.open).toBe(false);
    expect(within(details as HTMLElement).getByText(new RegExp(`${RANK_AXES.length}가지 관점`, "u"))).toBeTruthy();
    expect(within(details as HTMLElement).getByText("산식 본문")).toBeTruthy();
    expect(details?.querySelector("details")).toBeNull();
  });

  it("보드가 바꾼 기준을 주소에 되돌려 쓴다", () => {
    renderPage();
    const board = screen.getByTestId("ranking-board");
    expect(board.getAttribute("data-axis")).toBe("popular");
    expect(board.getAttribute("data-period")).toBe("weekly");
    fireEvent.click(screen.getByTestId("mock-sync-rating-monthly"));
    expect(board.getAttribute("data-axis")).toBe("rating");
    expect(board.getAttribute("data-period")).toBe("monthly");
  });

  it("영어 화면에서는 제목·더보기·접힌 줄을 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Popular");
    expect(screen.getByRole("heading", { level: 2, name: "Ranking board" })).toBeTruthy();
    expect(container.querySelector("summary")?.textContent ?? "").not.toMatch(/[가-힣]/u);
    openMore();
    for (const item of screen.getAllByRole("menuitem")) expect(item.textContent).not.toMatch(/[가-힣]/u);
  });

  it.each([["ko", "2위 검증 작품 · 이작가 · 작품 상세 · 종합 신호 42"], ["en", "Rank 2 검증 작품 · 이작가 · Title details · Signal index 42"]])(
    "상위 작품 링크의 이름에 순위와 작가가 들어간다(%s)",
    (lang, name) => {
      useI18n.setState({ lang });
      const ranked: RankedTitle = { rank: 2, score: 42, delta: 0, title: {
        id: "two", slug: "two", title: "검증 작품", author: "이작가", type: "webtoon", genres: ["판타지"], tags: [], synopsis: "",
        cover: ["#000000", "#ffffff"], status: "ongoing", ageRating: "all", releaseYear: 2026, availability: [],
        stats: { views: 1, likes: 1, bookmarks: 1, ratingAvg: 4, ratingCount: 1, ratingDist: [0, 0, 0, 1, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0 },
      } };
      render(<MemoryRouter><RankingTopThreeSpotlight items={[ranked]} axis="popular" axisKey="popular" /></MemoryRouter>);
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBe("/title/two");
    },
  );
});
