// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreatorMarketplacePhotoReviewPage } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { useMarketPhotoReviews } from "./use-market-photo-reviews";
import { deferredReviewPhoto, photoResourceId, photoReviewFixture, photoReviewPageFixture, reviewPhotoFixture, reviewPhotoTestId } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({ owner: "buyer" as string | null, getPage: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => mocks.owner }));
vi.mock("@/platform/creator-marketplace-review-photo-client", () => ({ getMarketplacePhotoReviewPage: mocks.getPage }));
beforeEach(() => { vi.resetAllMocks(); mocks.owner = "buyer"; mocks.getPage.mockResolvedValue(photoReviewPageFixture()); });
afterEach(cleanup);

describe("전체 공개 포토 후기 페이지", () => {
  it("포토 필터를 켰을 때만 서버 첫 페이지와 다음 커서를 요청한다", async () => {
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ nextCursor: "after-first", totalCount: 27 }));
    const view = renderHook(({ enabled }) => useMarketPhotoReviews(photoResourceId, "buyer", enabled), { initialProps: { enabled: false } });
    expect(mocks.getPage).not.toHaveBeenCalled();
    view.rerender({ enabled: true });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    expect(view.result.current.totalCount).toBe(27);
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({
      items: [photoReviewPageFixture().items[0], { review: photoReviewFixture({ id: reviewPhotoTestId(32), title: "다음 포토 후기" }), attachments: [reviewPhotoFixture()] }].filter((item): item is CreatorMarketplacePhotoReviewPage["items"][number] => Boolean(item)),
      totalCount: 27,
    }));
    await act(async () => view.result.current.loadMore());
    expect(mocks.getPage).toHaveBeenLastCalledWith(photoResourceId, "after-first", expect.any(AbortSignal));
    expect(view.result.current.items).toHaveLength(2);
    expect(view.result.current.nextCursor).toBeNull();
  });

  it("계정 변경과 늦은 이전 응답은 새 계정 목록을 덮지 않는다", async () => {
    const previous = deferredReviewPhoto<CreatorMarketplacePhotoReviewPage>();
    mocks.getPage.mockReturnValueOnce(previous.promise);
    const view = renderHook(({ owner }) => useMarketPhotoReviews(photoResourceId, owner, true), { initialProps: { owner: "buyer" } });
    const oldSignal = mocks.getPage.mock.calls.at(0)?.[2];
    mocks.owner = "another-buyer";
    mocks.getPage.mockResolvedValue(photoReviewPageFixture({ items: [], totalCount: 0 }));
    view.rerender({ owner: "another-buyer" });
    expect(view.result.current.items).toEqual([]);
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => previous.resolve(photoReviewPageFixture()));
    expect(view.result.current.items).toEqual([]);
  });

  it("언마운트는 조회를 중단하고 새 요청을 만들지 않는다", async () => {
    const pending = deferredReviewPhoto<CreatorMarketplacePhotoReviewPage>();
    mocks.getPage.mockReturnValueOnce(pending.promise);
    const view = renderHook(() => useMarketPhotoReviews(photoResourceId, "buyer", true));
    const signal = mocks.getPage.mock.calls.at(0)?.[2];
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve(photoReviewPageFixture()));
    expect(mocks.getPage).toHaveBeenCalledTimes(1);
  });

  it("다음 페이지 실패는 이미 읽은 후기와 커서를 보존해 재시도한다", async () => {
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ nextCursor: "retry-cursor", totalCount: 20 }));
    const view = renderHook(() => useMarketPhotoReviews(photoResourceId, "buyer", true));
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    mocks.getPage.mockRejectedValueOnce(new Error("일시적인 조회 오류"));
    await act(async () => view.result.current.loadMore());
    expect(view.result.current.items).toHaveLength(1);
    expect(view.result.current.nextCursor).toBe("retry-cursor");
    expect(view.result.current.error).toBe("일시적인 조회 오류");
    await act(async () => view.result.current.loadMore());
    expect(view.result.current.error).toBeNull();
    expect(mocks.getPage).toHaveBeenLastCalledWith(photoResourceId, "retry-cursor", expect.any(AbortSignal));
  });

  it("invalidate()는 즉시 items를 비우고 진행 중인 응답을 폐기하며, 재활성화 시 오래된 캐시를 노출하지 않는다", async () => {
    const firstPage = photoReviewPageFixture({ totalCount: 1 });
    mocks.getPage.mockResolvedValueOnce(firstPage);
    const view = renderHook(
      ({ enabled }) => useMarketPhotoReviews(photoResourceId, "buyer", enabled),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(view.result.current.items).toHaveLength(1));

    // enabled: false -> true 재활성화 직후 새 응답 도착 전에는 stale items를 노출하지 않는다.
    const secondPage = deferredReviewPhoto<CreatorMarketplacePhotoReviewPage>();
    mocks.getPage.mockReturnValueOnce(secondPage.promise);
    view.rerender({ enabled: false });
    view.rerender({ enabled: true });
    expect(view.result.current.items).toEqual([]);
    expect(view.result.current.loaded).toBe(false);

    // 진행 중 invalidate() 호출 시 늦은 응답을 무시한다.
    act(() => view.result.current.invalidate());
    await act(async () => secondPage.resolve(firstPage));
    expect(view.result.current.items).toEqual([]);
    expect(view.result.current.loaded).toBe(false);
  });
});
