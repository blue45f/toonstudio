// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TitleRow } from "@/shared/components/title-card";
import type { Title } from "@/shared/lib/types";

vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { children?: ReactNode }) => (
    <a {...props} href={href} onClick={(event) => event.preventDefault()}>
      {children}
    </a>
  ),
}));
vi.mock("@/shared/fx", () => ({ playSfx: vi.fn(), triggerParticleBurst: vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("@/shared/components/title-poster", () => ({ TitlePoster: () => <div data-testid="row-poster" /> }));
vi.mock("@/shared/components/bookmark-button", () => ({ BookmarkButton: () => null }));
vi.mock("@/shared/components/availability", () => ({ AvailabilityDots: () => null, PlatformTags: () => null }));
vi.mock("@/shared/components/ui/chip", () => ({ GenreChip: () => null }));
vi.mock("@/shared/components/ui/spectrum-bar", () => ({ GenreSpectrum: () => null }));
vi.mock("@/shared/lib/store", () => ({ useIsBookmarked: () => false }));

const baseTitle: Title = {
  id: "row-rating-1",
  slug: "row-rating-1",
  title: "평점 표기 검증 작품",
  type: "webtoon",
  author: "검증 작가",
  genres: ["드라마"],
  tags: [],
  synopsis: "리스트 행 평점 및 평가 수 표기 검증",
  cover: ["#222222", "#999999"],
  status: "ongoing",
  ageRating: "all",
  releaseYear: 2026,
  availability: [{ platformId: "naver-webtoon", pricing: "free" }],
  stats: {
    views: 120_000,
    likes: 8_000,
    bookmarks: 2_560,
    ratingAvg: 4.8,
    ratingCount: 820,
    ratingDist: [5, 10, 20, 120, 665],
    rankDelta: 0,
    trendingScore: 50,
    completionRate: 70,
    bingeIndex: 60,
  },
};

describe("TitleRow 평점·평가 수 추정치 경계", () => {
  afterEach(() => {
    cleanup();
  });

  it("실측 별점만 있고 평가 수가 추정치(statsEstimated)면 별점은 표시하고 합성 평가 수는 숨긴다", () => {
    render(
      <TitleRow
        title={{
          ...baseTitle,
          statsEstimated: true,
          ratingEstimated: false,
        }}
      />
    );

    expect(screen.getByText("4.8")).toBeTruthy();
    expect(screen.queryByText("(820)")).toBeNull();
  });

  it("별점과 평가 수 모두 실측이면 별점과 평가 수를 함께 표시한다", () => {
    render(
      <TitleRow
        title={{
          ...baseTitle,
          statsEstimated: false,
          ratingEstimated: false,
        }}
      />
    );

    expect(screen.getByText("4.8")).toBeTruthy();
    expect(screen.getByText("(820)")).toBeTruthy();
  });

  it("별점 자체가 추정치(ratingEstimated)면 평점과 평가 수 모두 숨긴다", () => {
    render(
      <TitleRow
        title={{
          ...baseTitle,
          statsEstimated: true,
          ratingEstimated: true,
        }}
      />
    );

    expect(screen.queryByText("4.8")).toBeNull();
    expect(screen.queryByText("(820)")).toBeNull();
  });
});
