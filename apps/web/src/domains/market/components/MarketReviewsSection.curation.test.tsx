// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { MarketReviewsSection } from "./MarketReviewsSection";
import { photoResourceId, photoReviewFixture } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({ canCurate: false as boolean | undefined, owner: "viewer", read: vi.fn(), write: vi.fn() }));
vi.mock("@/platform/creator-marketplace-review-curation-client", () => ({ getMarketplaceReviewCuration: mocks.read, setMarketplaceReviewCuration: mocks.write }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => mocks.owner,
  useSession: () => ({ status: "authenticated", ready: true, data: { user: { id: mocks.owner, role: "admin" } } }),
}));
vi.mock("../hooks/use-market-social", () => ({ useMarketSocial: () => ({
  status: "ready", error: null, pendingAction: null, refresh: vi.fn(), saveReview: vi.fn(), deleteReview: vi.fn(), toggleReviewHelpful: vi.fn(),
  data: {
    reviews: [
      photoReviewFixture({ id: "last", title: "하단 배치 후기", rating: 5, helpfulCount: 100, createdAt: "2026-12-10T03:00:00.000Z", curation: { placement: "deprioritized", revision: 2 } }),
      photoReviewFixture({ id: "normal", title: "기본 배치 후기", rating: 4, helpfulCount: 50, createdAt: "2026-12-10T02:00:00.000Z", curation: { placement: "normal", revision: 0 } }),
      photoReviewFixture({ id: "featured", title: "추천 배치 후기", rating: 2, helpfulCount: 1, createdAt: "2026-12-10T01:00:00.000Z", curation: { placement: "featured", revision: 3 } }),
    ],
    stats: { average: 3.7, totalCount: 3, recommendPercentage: 67, distribution: { "1": 0, "2": 1, "3": 0, "4": 1, "5": 1 } },
    viewer: { canReview: false, myReviewId: null, ...(mocks.canCurate === undefined ? {} : { canCurateReviews: mocks.canCurate }) },
  },
}) }));
beforeEach(() => { vi.resetAllMocks(); mocks.canCurate = false; mocks.owner = "viewer"; });
afterEach(cleanup);
const renderSection = () => render(<MemoryRouter><MarketReviewsSection resourceId={photoResourceId} /></MemoryRouter>);

describe("공개 후기의 운영자 배치", () => {
  it.each(["helpful", "newest", "rating", "ratingAsc"])("%s 정렬에서도 지정한 상단·하단 배치를 보존하고 별점은 바꾸지 않는다", (sort) => {
    renderSection();
    fireEvent.change(screen.getByRole("combobox", { name: "리뷰 정렬" }), { target: { value: sort } });
    const articles = screen.getAllByRole("article");
    expect(articles.map((article) => within(article).getByRole("heading", { level: 3 }).textContent)).toEqual(["추천 배치 후기", "기본 배치 후기", "하단 배치 후기"]);
    expect(within(articles[0]!).getByLabelText("2점")).toBeTruthy();
    expect(within(articles[2]!).getByLabelText("5점")).toBeTruthy();
    expect(screen.getByText("운영자 추천")).toBeTruthy();
    expect(screen.getByText(/운영자가 지정한 추천·하단 배치/)).toBeTruthy();
  });

  it.each([false, undefined])("서버 권한 %s에서는 브라우저 프로필이 admin이어도 편집기를 열지 않는다", (capability) => {
    mocks.canCurate = capability;
    renderSection();
    expect(screen.queryByRole("button", { name: "후기 배치 관리" })).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("서버가 허용한 관리자에게만 편집 동선을 표시하고 사유는 아직 읽지 않는다", () => {
    mocks.canCurate = true;
    renderSection();
    expect(screen.getAllByRole("button", { name: "후기 배치 관리" })).toHaveLength(3);
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
