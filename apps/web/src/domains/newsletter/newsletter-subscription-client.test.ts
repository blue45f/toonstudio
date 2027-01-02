import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));

vi.mock("@/platform/api", () => ({ api: apiMocks }));

import {
  fetchMyNewsletterSubscriberCount,
  fetchMyNewsletterSubscriptions,
  subscribeToAuthorNewsletter,
  unsubscribeNewsletterByToken,
  updateAuthorNewsletterCadence,
} from "./newsletter-subscription-client";

beforeEach(() => {
  for (const mock of Object.values(apiMocks)) mock.mockReset();
});

describe("newsletter-subscription-client", () => {
  it("구독은 authorId와 주기만 보내고 표시명을 파싱한다", async () => {
    apiMocks.post.mockResolvedValue({
      subscription: {
        id: "sub-1",
        authorId: "author-9",
        authorDisplayName: "밤하늘 작가",
        cadence: "instant",
        createdAt: "2027-01-02T00:00:00.000Z",
      },
      delivery: "not_sent",
    });
    await expect(subscribeToAuthorNewsletter("author-9", "instant")).resolves.toMatchObject({
      authorDisplayName: "밤하늘 작가",
      cadence: "instant",
    });
    expect(apiMocks.post).toHaveBeenCalledWith("/newsletter/subscriptions", {
      authorId: "author-9",
      cadence: "instant",
    });
  });

  it("내 목록·주기 변경·구독자 수·토큰 해지 경로를 구분한다", async () => {
    apiMocks.get
      .mockResolvedValueOnce({
        items: [{ id: "sub-1", authorId: "author-9", authorDisplayName: null, cadence: "weekly", createdAt: null }],
      })
      .mockResolvedValueOnce({ subscriberCount: 3 });
    apiMocks.patch.mockResolvedValue({
      subscription: { id: "sub-1", authorId: "author-9", authorDisplayName: "작가", cadence: "instant", createdAt: null },
    });
    apiMocks.post.mockResolvedValue({ unsubscribed: true });

    await expect(fetchMyNewsletterSubscriptions()).resolves.toHaveLength(1);
    await expect(fetchMyNewsletterSubscriberCount()).resolves.toBe(3);
    await expect(updateAuthorNewsletterCadence("author-9", "instant")).resolves.toMatchObject({
      cadence: "instant",
    });
    await expect(unsubscribeNewsletterByToken("token-value")).resolves.toBe(true);

    expect(apiMocks.get).toHaveBeenNthCalledWith(1, "/newsletter/subscriptions/mine");
    expect(apiMocks.get).toHaveBeenNthCalledWith(2, "/newsletter/subscribers/count");
    expect(apiMocks.patch).toHaveBeenCalledWith("/newsletter/subscriptions/author-9", {
      cadence: "instant",
    });
    expect(apiMocks.post).toHaveBeenCalledWith("/newsletter/unsubscribe", {
      token: "token-value",
    });
  });

  it("형식이 어긋난 응답은 성공으로 보지 않는다", async () => {
    apiMocks.get.mockResolvedValue({ subscriberCount: "3" });
    await expect(fetchMyNewsletterSubscriberCount()).rejects.toThrow();
  });
});
