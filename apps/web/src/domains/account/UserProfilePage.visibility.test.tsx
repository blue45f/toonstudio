// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserProfilePage } from "./UserProfilePage";
import { useI18n } from "@/shared/lib/i18n";
import { runMemberBlockMutation } from "@/domains/community/public/member-block-visibility";
import type { SeedReview, Title } from "@/shared/lib/types";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), block: vi.fn(), revision: 0, actor: "reader-a" as string | null,
  listeners: new Set<() => void>(), blocked: new Set<string>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => mocks.revision, getAuthUserId: () => mocks.actor, listeners: mocks.listeners,
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get }, READ_RETRY: {}, httpStatus: () => 0,
  toAppApiError: (_error: unknown, message: string) => ({ message }), apiFetch: vi.fn(),
}));
vi.mock("@/platform/messaging-client", () => ({
  messagingClient: { blockUser: mocks.block },
}));
vi.mock("@/shared/lib/store", () => ({
  useHydrated: () => true,
  useApp: (select: (state: { userId: string | null; authGeneration: number; hydrated: boolean; likedReviews: Record<string, boolean>; toggleLikeReview: () => void }) => unknown) => select({
    userId: mocks.actor, authGeneration: mocks.revision, hydrated: true, likedReviews: {}, toggleLikeReview: vi.fn(),
  }),
}));
vi.mock("@/platform/creator-client", () => ({
  getCreatorProfile: vi.fn().mockResolvedValue({
    id: "writer-b", name: "공개 작가", avatar: "#7c5cfc", bio: "유지되는 공개 소개", createdAt: null,
    followers: 0, following: 0, isFollowing: false, works: 0, series: 0, creatorRoleProfile: null,
  }),
  listWorks: vi.fn().mockResolvedValue([]), listSeries: vi.fn().mockResolvedValue([]), toggleFollow: vi.fn(),
}));
vi.mock("@/domains/community/public/reviews", async () => ({
  ReviewCard: (await import("@/domains/community/components/review-card")).ReviewCard,
  useCommunityResource: (await import("@/domains/community/use-community-resource")).useCommunityResource,
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn(), useMetaDescription: vi.fn(), usePageSocialMeta: vi.fn() }));
vi.mock("@/shared/components/share-page-button", () => ({ SharePageButton: () => null }));
vi.mock("@/shared/components/section", () => ({ Container: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/domains/creator/public/community-ui", () => ({ SeriesCard: () => null, WorkCard: () => null, WorkGridSkeleton: () => null }));

const title: Title = {
  id: "moon-book", slug: "moon-book", type: "webtoon", title: "달빛 서점", author: "공개 작가", genres: [], tags: [], synopsis: "작품 소개",
  cover: ["#000000", "#ffffff"], status: "ongoing", ageRating: "all", releaseYear: 2026, availability: [],
  stats: { views: 0, likes: 0, bookmarks: 0, ratingAvg: 0, ratingCount: 0, ratingDist: [0, 0, 0, 0, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0 },
};
const review: SeedReview & { title: Title } = {
  id: "review-b", titleId: title.id, userId: "writer-b", author: "공개 작가", avatar: "#7c5cfc", rating: 4,
  text: "차단 전 프로필 리뷰", tags: [], spoiler: false, likes: 0, createdAt: "2026-12-09T00:00:00.000Z", progress: "완독", title,
};
function response(visible: boolean) {
  return { feed: visible ? [review] : [], stats: { total: visible ? 1 : 0, avg: visible ? 4 : 0, spoilerPct: 0, distinctTitles: visible ? 1 : 0 } };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("uninitialized test promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function changeActor(actor: string) {
  mocks.actor = actor; mocks.revision += 1; mocks.listeners.forEach((listener) => listener());
}
function renderProfile() {
  return render(<MemoryRouter initialEntries={["/u/writer-b"]}><Routes><Route path="/u/:userId" element={<UserProfilePage />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  mocks.get.mockReset(); mocks.block.mockReset(); mocks.blocked.clear(); changeActor("reader-a");
  useI18n.setState({ lang: "ko" });
  mocks.get.mockImplementation(async () => response(!mocks.actor || !mocks.blocked.has(mocks.actor)));
  mocks.block.mockImplementation(async (id: string) => { if (mocks.actor) mocks.blocked.add(mocks.actor); return { blocked: true, userId: id }; });
});
afterEach(cleanup);

describe("프로필의 실제 리뷰 조회와 회원 차단", () => {
  it("작성자 차단 뒤 focus에서도 저장 전 리뷰를 복원하지 않고 공개 소개는 유지한다", async () => {
    renderProfile();
    expect(await screen.findByText(review.text)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "작성자 차단" }));
    fireEvent.click(screen.getByRole("button", { name: "차단하기" }));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(review.text)).toBeNull();
    const focused = deferred<ReturnType<typeof response>>();
    mocks.get.mockReturnValueOnce(focused.promise);
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(review.text)).toBeNull();
    await act(async () => focused.resolve(response(false)));
    expect(screen.queryByText(review.text)).toBeNull();
    expect(screen.getByText("유지되는 공개 소개")).toBeTruthy();
    expect(mocks.get.mock.calls.every((call) => call[0] === "/api/reviews?userId=writer-b")).toBe(true);
  });

  it("계정 전환 즉시 기존 리뷰를 감추고 새 계정 읽기 실패에도 이전 결과를 돌려놓지 않는다", async () => {
    renderProfile();
    expect(await screen.findByText(review.text)).toBeTruthy();
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    act(() => changeActor("reader-c"));
    expect(screen.queryByText(review.text)).toBeNull();
    await screen.findByRole("alert");
    expect(screen.queryByText(review.text)).toBeNull();
    expect(screen.getByText("유지되는 공개 소개")).toBeTruthy();
  });

  it("늦은 이전 계정 응답을 무시하고 차단 해제 후에는 서버에서 리뷰를 다시 가져온다", async () => {
    const previous = deferred<ReturnType<typeof response>>();
    mocks.get.mockReturnValueOnce(previous.promise);
    renderProfile();
    mocks.blocked.add("reader-c");
    act(() => changeActor("reader-c"));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    await act(async () => previous.resolve(response(true)));
    expect(screen.queryByText(review.text)).toBeNull();
    await act(async () => {
      await runMemberBlockMutation("writer-b", false, async () => {
        mocks.blocked.delete("reader-c"); return { blocked: false, userId: "writer-b" };
      });
    });
    expect(await screen.findByText(review.text)).toBeTruthy();
  });
});
