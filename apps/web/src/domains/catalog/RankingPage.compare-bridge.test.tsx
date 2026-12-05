// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RankedTitle } from "@/shared/lib/ranking";
import { useI18n } from "@/shared/lib/i18n";

import { RankingPage, RankingTopThreeSpotlight } from "./RankingPage";

const shareSpy = vi.hoisted(() => ({ lastPath: "" }));
vi.mock("@/shared/components/ranking-board", () => ({
  RankingBoard: () => <div data-testid="ranking-board" />,
}));
vi.mock("@/shared/components/ranking-method", () => ({
  RankingMethod: () => <p>산식 본문</p>,
}));
vi.mock("@/shared/components/share-page-button", () => ({
  SharePageButton: ({ path, label }: { path: string; label?: string }) => {
    shareSpy.lastPath = path;
    return <button type="button">{label ?? "공유"}</button>;
  },
}));

function makeRanked(rank: number, slug: string, title: string, score: number): RankedTitle {
  return {
    rank,
    delta: 0,
    score,
    delta: rank,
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
  shareSpy.lastPath = "";
});

describe("RankingPage 1·2위 맞비교 브리지 및 필터 공유 경로 보존", () => {
  it("상위 스포트라이트에 2편 이상이 있으면 /compare?a=...&b=... 44px(min-h-11) 맞비교 링크를 제공한다", () => {
    const items = [
      makeRanked(1, "moon-blade", "달빛 검객", 96.4),
      makeRanked(2, "star-harbor", "별빛 항구", 92.1),
    ];

    render(
      <MemoryRouter>
        <RankingTopThreeSpotlight items={items} axis="popular" axisKey="popular-all" />
      </MemoryRouter>,
    );

    const compareLink = screen.getByTestId("ranking-top2-compare-link");
    expect(compareLink.className).toContain("min-h-11");
    expect(compareLink.getAttribute("href")).toBe("/compare?a=moon-blade&b=star-harbor");
  });

  it("?axis=rating&platform=naver-webtoon 진입 시 공유 단추에 현재 축·플랫폼 쿼리를 그대로 전달한다", () => {
    render(
      <MemoryRouter initialEntries={["/ranking?axis=rating&platform=naver-webtoon"]}>
        <RankingPage />
      </MemoryRouter>,
    );

    expect(shareSpy.lastPath).toBe("/ranking?axis=rating&platform=naver-webtoon");
  });

  it("영문(en) 모드에서 1·2위 비교 브리지에 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const items = [
      makeRanked(1, "moon-blade", "Moon Blade", 96.4),
      makeRanked(2, "star-harbor", "Star Harbor", 92.1),
    ];

    render(
      <MemoryRouter>
        <RankingTopThreeSpotlight items={items} axis="popular" axisKey="popular-all" />
      </MemoryRouter>,
    );

    const compareLink = screen.getByTestId("ranking-top2-compare-link");
    expect(compareLink.textContent).not.toMatch(/[가-힣]/u);
    expect(compareLink.textContent).toContain("Compare #1 vs #2");
  });
});
