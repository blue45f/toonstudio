// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CreateCreatorMarketplaceSocialComment,
  CreatorMarketplaceSocialPage,
  UpsertCreatorMarketplaceSocialReview,
} from "@/shared/lib/creator-marketplace-social-contract";
import { deferredReviewPhoto, photoResourceId, photoReviewFixture, reviewPhotoFixture } from "../test-fixtures/review-photos";
import { resetMarketSocialStoresForTests, useMarketSocial, type MarketSocialLoadStatus } from "./use-market-social";

const mocks = vi.hoisted(() => ({
  getPage: vi.fn<() => Promise<CreatorMarketplaceSocialPage>>(),
  upsertReview: vi.fn<(resourceId: string, input: UpsertCreatorMarketplaceSocialReview, signal?: AbortSignal) => Promise<CreatorMarketplaceSocialPage>>(),
  deleteReview: vi.fn<(resourceId: string, signal?: AbortSignal) => Promise<CreatorMarketplaceSocialPage>>(),
  createComment: vi.fn<(resourceId: string, input: CreateCreatorMarketplaceSocialComment, signal?: AbortSignal) => Promise<CreatorMarketplaceSocialPage>>(),
}));

vi.mock("@/platform/creator-marketplace-social-client", () => ({
  getCreatorMarketplaceSocialPage: mocks.getPage,
  upsertCreatorMarketplaceReview: mocks.upsertReview,
  createCreatorMarketplaceComment: mocks.createComment,
  deleteCreatorMarketplaceComment: vi.fn(),
  deleteCreatorMarketplaceReview: mocks.deleteReview,
  toggleCreatorMarketplaceCommentLike: vi.fn(),
  toggleCreatorMarketplaceReviewHelpful: vi.fn(),
}));

function socialPage(title: string): CreatorMarketplaceSocialPage {
  return {
    resourceId: photoResourceId, publisherId: "photo-publisher", packageId: "review.photo", resourceVersion: "1.0.0",
    comments: [], reviews: [photoReviewFixture({ title })], totalCommentCount: 0,
    stats: { average: 5, totalCount: 1, recommendPercentage: 100, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 } },
    viewer: {
      authenticated: true, libraryMembership: "active", studioVerificationSupported: true,
      studioInstallVerified: false, canComment: true, canReview: true, reviewQualification: "library",
      reviewRequirement: "none", myReviewId: null,
    },
    generatedAt: "2026-12-10T00:00:00.000Z", truncated: { comments: false, reviews: false },
    reviewPhotos: { enabled: true },
  };
}

const input: UpsertCreatorMarketplaceSocialReview = {
  rating: 5, title: "계정별 사진 후기", content: "사진 후기 저장의 계정 경계를 확인해요.", roleTag: "", tags: [],
};

beforeEach(() => {
  resetMarketSocialStoresForTests();
  vi.resetAllMocks();
  mocks.getPage.mockResolvedValue(socialPage("계정 A의 후기"));
});
afterEach(() => { cleanup(); resetMarketSocialStoresForTests(); });

describe("마켓 후기 저장의 계정별 진행 상태", () => {
  it.each(["success", "failure"] as const)("이전 계정의 늦은 %s는 새 계정의 같은 저장 action을 해제하지 않는다", async (completion) => {
    const first = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    const second = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    mocks.upsertReview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const view = renderHook(({ owner }) => useMarketSocial(photoResourceId, owner), { initialProps: { owner: "buyer-A" } });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    let firstRequest = Promise.resolve();
    act(() => { firstRequest = view.result.current.saveReview(input); });
    const firstSignal = mocks.upsertReview.mock.calls.at(0)?.[2];
    mocks.getPage.mockResolvedValue(socialPage("계정 B의 후기"));
    view.rerender({ owner: "buyer-B" });
    await waitFor(() => expect(view.result.current.data?.reviews[0]?.title).toBe("계정 B의 후기"));
    expect(firstSignal?.aborted).toBe(true);
    let secondRequest = Promise.resolve();
    act(() => { secondRequest = view.result.current.saveReview(input); });

    await act(async () => {
      if (completion === "success") first.resolve(socialPage("계정 A의 늦은 저장"));
      else first.reject(new Error("이전 계정의 늦은 오류"));
      await firstRequest;
    });
    expect(view.result.current.pendingAction).toBe("review:save");
    expect(view.result.current.isPending("review:")).toBe(true);
    expect(view.result.current.data?.reviews[0]?.title).toBe("계정 B의 후기");
    expect(view.result.current.error).toBeNull();
    expect(mocks.getPage).toHaveBeenCalledTimes(2);

    mocks.getPage.mockResolvedValue(socialPage("계정 B의 저장 완료"));
    await act(async () => { second.resolve(socialPage("계정 B의 저장 완료")); await secondRequest; });
    expect(view.result.current.pendingAction).toBeNull();
    expect(view.result.current.data?.reviews[0]?.title).toBe("계정 B의 저장 완료");
    expect(mocks.getPage).toHaveBeenCalledTimes(3);
  });

  it("비리뷰 변경(댓글)은 후속 협상 GET 완료 전에도 이전 reviewPhotos·attachments·verifiedPurchase·curation 필드를 보존한다", async () => {
    const attachment = reviewPhotoFixture();
    const negotiatedPage: CreatorMarketplaceSocialPage = {
      ...socialPage("기존 협상 리뷰"),
      reviewPhotos: { enabled: true },
      viewer: { ...socialPage("기존 협상 리뷰").viewer, canCurateReviews: true },
      reviews: [
        photoReviewFixture({
          title: "기존 협상 리뷰",
          attachments: [attachment],
          verifiedPurchase: true,
          curation: { placement: "featured", revision: 2 },
        }),
      ],
    };
    const followUpGet = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    mocks.getPage.mockResolvedValueOnce(negotiatedPage).mockReturnValueOnce(followUpGet.promise);

    const rawCommentResponse: CreatorMarketplaceSocialPage = {
      ...socialPage("기존 협상 리뷰"),
      totalCommentCount: 1,
      reviewPhotos: undefined,
      reviews: [
        {
          ...photoReviewFixture({ title: "기존 협상 리뷰" }),
          attachments: undefined,
          verifiedPurchase: undefined,
          curation: undefined,
        },
      ],
    };
    mocks.createComment.mockResolvedValueOnce(rawCommentResponse);

    const view = renderHook(() => useMarketSocial(photoResourceId, "buyer-A"));
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    expect(view.result.current.data?.reviewPhotos).toEqual({ enabled: true });

    let commentPromise = Promise.resolve();
    act(() => {
      commentPromise = view.result.current.createComment({ content: "새 질문", parentId: null });
    });

    await waitFor(() => expect(view.result.current.data?.totalCommentCount).toBe(1));
    expect(view.result.current.data?.reviewPhotos).toEqual({ enabled: true });
    expect(view.result.current.data?.viewer.canCurateReviews).toBe(true);
    expect(view.result.current.data?.reviews[0]?.attachments).toEqual([attachment]);
    expect(view.result.current.data?.reviews[0]?.verifiedPurchase).toBe(true);
    expect(view.result.current.data?.reviews[0]?.curation).toEqual({ placement: "featured", revision: 2 });

    await act(async () => {
      followUpGet.resolve({ ...negotiatedPage, totalCommentCount: 1 });
      await commentPromise;
    });
    expect(view.result.current.pendingAction).toBeNull();
  });

  it("review:save와 review:delete에서 응답이 첨부·사진 필드를 생략해도 이전 사진 URL을 부활시키지 않는다", async () => {
    const removedAttachment = reviewPhotoFixture();
    const initialPage: CreatorMarketplaceSocialPage = {
      ...socialPage("사진이 있던 리뷰"),
      reviewPhotos: { enabled: true },
      reviews: [
        photoReviewFixture({
          title: "사진이 있던 리뷰",
          attachments: [removedAttachment],
          verifiedPurchase: true,
        }),
      ],
    };
    const saveFollowUpGet = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    const deleteFollowUpGet = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    mocks.getPage
      .mockResolvedValueOnce(initialPage)
      .mockReturnValueOnce(saveFollowUpGet.promise)
      .mockReturnValueOnce(deleteFollowUpGet.promise);

    // 사진 삭제 저장 직후 구형/비협상 응답이 attachments·reviewPhotos를 생략한 상황
    const strippedSaveResponse: CreatorMarketplaceSocialPage = {
      ...socialPage("사진 제거한 리뷰"),
      reviewPhotos: undefined,
      reviews: [
        {
          ...photoReviewFixture({ title: "사진 제거한 리뷰" }),
          attachments: undefined,
        },
      ],
    };
    mocks.upsertReview.mockResolvedValueOnce(strippedSaveResponse);

    const view = renderHook(() => useMarketSocial(photoResourceId, "buyer-A"));
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    expect(view.result.current.data?.reviews[0]?.attachments).toEqual([removedAttachment]);

    let savePromise = Promise.resolve();
    act(() => { savePromise = view.result.current.saveReview(input); });

    await waitFor(() => expect(view.result.current.data?.reviews[0]?.title).toBe("사진 제거한 리뷰"));
    expect(view.result.current.data?.reviews[0]?.attachments).toBeUndefined();
    expect(view.result.current.data?.reviewPhotos).toBeUndefined();

    await act(async () => {
      saveFollowUpGet.resolve({
        ...initialPage,
        reviews: [photoReviewFixture({ title: "사진 제거한 리뷰", attachments: [], verifiedPurchase: true })],
      });
      await savePromise;
    });
    expect(view.result.current.data?.reviews[0]?.attachments).toEqual([]);

    const strippedDeleteResponse: CreatorMarketplaceSocialPage = {
      ...socialPage("삭제됨"),
      reviews: [],
      reviewPhotos: undefined,
    };
    mocks.deleteReview.mockResolvedValueOnce(strippedDeleteResponse);

    let deletePromise = Promise.resolve();
    act(() => { deletePromise = view.result.current.deleteReview(); });

    await waitFor(() => expect(view.result.current.data?.reviews).toEqual([]));
    expect(view.result.current.data?.reviewPhotos).toBeUndefined();

    await act(async () => {
      deleteFollowUpGet.resolve({ ...initialPage, reviews: [] });
      await deletePromise;
    });
    expect(view.result.current.pendingAction).toBeNull();
  });

  it("변경 뒤 백그라운드 재조회는 loading으로 깜빡이지 않고 재조회 실패에도 성공한 ready 상태를 error로 내리지 않는다", async () => {
    const initialPage = socialPage("초기 리뷰");
    const followUpGet = deferredReviewPhoto<CreatorMarketplaceSocialPage>();
    mocks.getPage
      .mockResolvedValueOnce(initialPage)
      .mockReturnValueOnce(followUpGet.promise);
    mocks.upsertReview.mockResolvedValueOnce(socialPage("저장 완료 리뷰"));

    const observedAfterReady: MarketSocialLoadStatus[] = [];
    let track = false;
    const view = renderHook(() => {
      const state = useMarketSocial(photoResourceId, "buyer-A");
      if (track) observedAfterReady.push(state.status);
      return state;
    });

    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    track = true;

    let savePromise = Promise.resolve();
    act(() => { savePromise = view.result.current.saveReview(input); });

    await waitFor(() => expect(view.result.current.data?.reviews[0]?.title).toBe("저장 완료 리뷰"));
    expect(view.result.current.status).toBe("ready");

    await act(async () => {
      followUpGet.reject(new Error("일시적 네트워크 오류"));
      await savePromise;
    });

    expect(observedAfterReady).not.toContain("loading");
    expect(observedAfterReady).not.toContain("error");
    expect(view.result.current.status).toBe("ready");
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.pendingAction).toBeNull();
    expect(view.result.current.data?.reviews[0]?.title).toBe("저장 완료 리뷰");
  });
});
