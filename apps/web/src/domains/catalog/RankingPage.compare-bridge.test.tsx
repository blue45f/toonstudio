// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RankedTitle } from "@/shared/lib/ranking";
import { useI18n } from "@/shared/lib/i18n";

import { rankingCompareHref } from "./ranking-compare-link";
import { RankingPage, RankingTopThreeSpotlight } from "./RankingPage";

vi.mock("@/shared/components/ranking-board", () => ({
  RankingBoard: () => <div data-testid="ranking-board" />,
}));
vi.mock("@/shared/components/ranking-method", () => ({
  RankingMethod: () => <p>산식 본문</p>,
}));

function makeRanked(rank: number, slug: string, title: string, score: number): RankedTitle {
  return {
    rank,
    delta: 0,
    score,
    title: {
      id: slug,
      slug,
      type: "webtoon",
      title,
      author: "작가",
      genres: ["판타지"],
      tags: [],
      synopsis: "줄거리",
      cover: ["var(--color-panel)", "var(--color-canvas)"],
      status: "ongoing",
      ageRating: "all",
      releaseYear: 2026,
      availability: [{ platformId: "naver-webtoon", pricing: "free" }],
      stats: {
        views: 10000,
        likes: 800,
        bookmarks: 500,
        ratingAvg: 4.8,
        ratingCount: 120,
        ratingDist: [0, 0, 0, 20, 100],
        rankDelta: 1,
        trendingScore: 90,
        completionRate: 84,
        bingeIndex: 78,
      },
    },
  };
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("RankingPage 1·2위 맞비교 브리지 및 필터 공유 경로 보존", () => {
  it("비교 주소는 1위와 2위를 미리 고르고, 두 편이 안 되면 빈 비교 화면으로 간다", () => {
    const lead = makeRanked(1, "moon-blade", "달빛 검객", 96.4);
    const second = makeRanked(2, "star harbor", "별빛 항구", 92.1);

    expect(rankingCompareHref([lead, second])).toBe("/compare?a=moon-blade&b=star%20harbor");
    expect(rankingCompareHref([lead])).toBe("/compare");
    expect(rankingCompareHref([])).toBe("/compare");
  });

  it("비교는 더보기 메뉴에서 연다", () => {
    render(
      <MemoryRouter initialEntries={["/ranking"]}>
        <RankingPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "두 작품 비교" }).getAttribute("href")).toBe("/compare");
    // 순위가 비어 있으면 펼칠 근거도 없다.
    expect(screen.queryByRole("menuitemcheckbox", { name: "왜 이 순위?" })).toBeNull();
  });

  it("상위 작품 카드는 누르는 곳이 하나이고, 순위 근거를 켜면 카드 아래에 펼쳐진다", () => {
    const spotlight = (explain: boolean) => (
      <MemoryRouter>
        <RankingTopThreeSpotlight
          items={[makeRanked(1, "moon-blade", "달빛 검객", 2_593_260_741)]}
          axis="popular"
          axisKey="popular-all"
          explain={explain}
        />
      </MemoryRouter>
    );
    const { rerender } = render(spotlight(false));

    const card = screen.getByRole("article");
    expect(within(card).getAllByRole("link")).toHaveLength(1);
    expect(within(card).queryAllByRole("button")).toHaveLength(0);
    // 큰 수는 읽기 쉬운 단위로 읽힌다.
    expect(within(card).getByRole("link", { name: "1위 달빛 검객 · 작가 · 작품 상세 · 종합 신호 25.9억" }).getAttribute("href")).toBe("/title/moon-blade");
    expect(screen.queryByTestId("ranking-top3-breakdown-moon-blade")).toBeNull();

    rerender(spotlight(true));
    expect(screen.getByTestId("ranking-top3-breakdown-moon-blade")).toBeTruthy();
  });

  it("?axis=rating&platform=naver-webtoon 진입 시 공유는 현재 축·플랫폼 쿼리를 그대로 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <MemoryRouter initialEntries={["/ranking?axis=rating&platform=naver-webtoon"]}>
        <RankingPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "랭킹 공유" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toMatch(/\/ranking\?axis=rating&platform=naver-webtoon$/u);
  });

  it("영문(en) 모드의 상위 작품 카드 이름에 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <RankingTopThreeSpotlight
          items={[makeRanked(1, "moon-blade", "Moon Blade", 96.4)]}
          axis="popular"
          axisKey="popular-all"
        />
      </MemoryRouter>,
    );

    const label = screen.getByRole("link").getAttribute("aria-label");
    expect(label).toContain("Signal index");
    expect(label).toMatch(/^Rank 1 /u);
    // 작가 이름은 자료라서 그대로 읽는다. 나머지에는 한글이 없어야 한다.
    expect(label?.replace(" · 작가 · ", " · ")).not.toMatch(/[가-힣]/u);
  });
});
