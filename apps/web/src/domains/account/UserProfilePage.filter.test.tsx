// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SeedReview, Title } from "@/shared/lib/types";
import { useI18n } from "@/shared/lib/i18n";

import { UserProfilePage } from "./UserProfilePage";

const mocks = vi.hoisted(() => ({
  feed: [] as Array<SeedReview & { title: Title }>,
}));

vi.mock("@/platform/creator-client", () => ({
  getCreatorProfile: vi.fn().mockResolvedValue({
    id: "reader-1",
    name: "달빛독자",
    avatar: "var(--accent)",
    bio: "리뷰 아카이브",
    createdAt: null,
    followers: 5,
    following: 2,
    isFollowing: false,
    works: 0,
    series: 0,
    creatorRoleProfile: null,
  }),
  listSeries: vi.fn().mockResolvedValue([]),
  listWorks: vi.fn().mockResolvedValue([]),
  toggleFollow: vi.fn(),
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({
    data: {
      feed: mocks.feed,
      stats: { total: mocks.feed.length, avg: 4.5, spoilerPct: 50, distinctTitles: 2 },
    },
    loading: false,
    error: null,
    reload: vi.fn(),
  }),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) => selector({ userId: null }),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

vi.mock("@/domains/community/public/reviews", async () => ({
  useCommunityResource: (await import("@/platform/use-api-resource")).useApiResource,
  ReviewCard: ({ review }: { review: SeedReview }) => (
    <div data-testid={`review-card-${review.id}`}>{review.text}</div>
  ),
}));

vi.mock("@/shared/components/share-page-button", () => ({ SharePageButton: () => null }));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/domains/creator/public/community-ui", () => ({
  SeriesCard: () => null,
  WorkCard: () => null,
  WorkGridSkeleton: () => null,
}));

function LocationOut() {
  return <output data-testid="profile-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  mocks.feed = [
    {
      id: "r-clean",
      author: "달빛독자",
      avatar: "var(--accent)",
      rating: 5,
      text: "연출과 작화 밀도가 훌륭해요",
      spoiler: false,
      tags: ["작화"],
      likes: 4,
      createdAt: "2026-11-01T00:00:00.000Z",
      title: { slug: "moon-sword", title: "달빛 검객", cover: ["var(--accent)"] } as unknown as Title,
    } as unknown as SeedReview & { title: Title },
    {
      id: "r-spoiler",
      author: "달빛독자",
      avatar: "var(--accent)",
      rating: 4,
      text: "마지막 화 반전이 대단합니다",
      spoiler: true,
      tags: ["반전"],
      likes: 2,
      createdAt: "2026-11-02T00:00:00.000Z",
      title: { slug: "final-arc", title: "종장의 기록", cover: ["var(--accent)"] } as unknown as Title,
    } as unknown as SeedReview & { title: Title },
  ];
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("UserProfilePage URL review search & spoiler filter", () => {
  it("filters reviews by spoiler flag and keyword while syncing URL query params", async () => {
    render(
      <MemoryRouter initialEntries={["/u/reader-1"]}>
        <Routes>
          <Route path="/u/:userId" element={<><UserProfilePage /><LocationOut /></>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("review-card-r-clean")).toBeTruthy();
    expect(screen.getByTestId("review-card-r-spoiler")).toBeTruthy();

    fireEvent.click(screen.getByTestId("user-profile-hide-spoilers"));
    expect(screen.getByTestId("profile-url").textContent).toContain("noSpoiler=1");
    expect(screen.getByTestId("review-card-r-clean")).toBeTruthy();
    expect(screen.queryByTestId("review-card-r-spoiler")).toBeNull();

    fireEvent.click(screen.getByTestId("user-profile-hide-spoilers"));
    fireEvent.change(screen.getByTestId("user-profile-reviews-search"), {
      target: { value: "종장의 기록" },
    });
    expect(screen.queryByTestId("review-card-r-clean")).toBeNull();
    expect(screen.getByTestId("review-card-r-spoiler")).toBeTruthy();
  });
});
