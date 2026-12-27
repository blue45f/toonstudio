// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchResultSummary } from "./search-result-summary";
import type { Title } from "@/shared/lib/types";

vi.mock("@/shared/lib/i18n", async () => {
  const { default: dictionaries } = await import("@/shared/i18n/generated/i18n-search-builtins.json");
  const ko = dictionaries.ko as Record<string, string>;
  return {
    useT: () => (key: string) => ko[key] ?? key,
  };
});

function makeItem(index: number, type: "webtoon" | "webnovel"): Title {
  return {
    id: `title-${index}`,
    slug: `title-${index}`,
    title: `작품 ${index}`,
    type,
    author: "작가",
    artist: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "테스트 작품",
    cover: ["#000000", "#ffffff"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    stats: {
      views: 1,
      likes: 0,
      bookmarks: 0,
      ratingAvg: 4,
      ratingCount: 1,
      ratingDist: [0, 0, 0, 1, 0],
      rankDelta: 0,
      trendingScore: 1,
      completionRate: 50,
      bingeIndex: 50,
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("SearchResultSummary", () => {
  it("typeCountScope가 page이고 모든 페이지를 불러왔으면 전체 items에서 웹툰·웹소설 수를 합산한다", () => {
    const items = [
      ...Array.from({ length: 24 }, (_, idx) => makeItem(idx, "webtoon")),
      makeItem(24, "webnovel"),
      makeItem(25, "webnovel"),
    ];

    render(
      <SearchResultSummary
        query="검증"
        textSettling={false}
        hasConditions={false}
        search={{
          total: 26,
          items,
          loading: false,
          failed: false,
          moreFailed: false,
          data: {
            items: items.slice(24),
            total: 26,
            typeCountScope: "page",
            typeCount: { webtoon: 0, webnovel: 2 },
            topTags: [],
          },
        }}
      />,
    );

    const status = screen.getByRole("status").textContent ?? "";
    expect(status).toContain("26");
    expect(status).toContain("웹툰 24");
    expect(status).toContain("웹소설 2");
  });

  it("typeCountScope가 page이고 아직 전체 결과를 다 불러오지 않았으면 한 페이지 집계를 전체처럼 표시하지 않는다", () => {
    const firstPage = Array.from({ length: 24 }, (_, idx) => makeItem(idx, "webtoon"));

    render(
      <SearchResultSummary
        query="검증"
        textSettling={false}
        hasConditions={false}
        search={{
          total: 30,
          items: firstPage,
          loading: false,
          failed: false,
          moreFailed: false,
          data: {
            items: firstPage,
            total: 30,
            typeCountScope: "page",
            typeCount: { webtoon: 24, webnovel: 0 },
            topTags: [],
          },
        }}
      />,
    );

    const status = screen.getByRole("status").textContent ?? "";
    expect(status).toContain("30");
    expect(status).not.toContain("웹툰 24");
  });

  it("typeCountScope가 page이고 total이 0이면 빈 유형 안내를 유지한다", () => {
    render(
      <SearchResultSummary
        query="없음"
        textSettling={false}
        hasConditions={false}
        search={{
          total: 0,
          items: [],
          loading: false,
          failed: false,
          moreFailed: false,
          data: {
            items: [],
            total: 0,
            typeCountScope: "page",
            typeCount: { webtoon: 0, webnovel: 0 },
            topTags: [],
          },
        }}
      />,
    );

    const status = screen.getByRole("status").textContent ?? "";
    expect(status).toContain("결과가 없어요");
    expect(status).toContain("유형 없음");
  });
});
