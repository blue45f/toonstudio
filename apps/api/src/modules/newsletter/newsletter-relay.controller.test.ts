import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({
  subscribe: vi.fn(),
  listMine: vi.fn(),
  updateCadence: vi.fn(),
  countSubscribers: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("./newsletter-subscription.service", () => {
  class NewsletterSubscriptionUnavailableError extends Error {
    readonly code = "newsletter_subscription_unavailable";
  }
  class NewsletterAuthorNotFoundError extends Error {
    readonly code = "newsletter_author_not_found";
  }
  return {
    NewsletterSubscriptionUnavailableError,
    NewsletterAuthorNotFoundError,
    subscribeToNewsletter: serviceMocks.subscribe,
    listMyNewsletterSubscriptions: serviceMocks.listMine,
    updateNewsletterCadence: serviceMocks.updateCadence,
    countMyNewsletterSubscribers: serviceMocks.countSubscribers,
    unsubscribeFromNewsletter: serviceMocks.unsubscribe,
  };
});

import {
  NewsletterRelayController,
  NewsletterSubscriptionController,
  newsletterRelayEnabled,
} from "./newsletter-relay.controller";
import { NewsletterAuthorNotFoundError } from "./newsletter-subscription.service";

const validBody = {
  apiKey: "re_test_key",
  authorName: "작가",
  subject: "제목",
  body: "본문",
  recipientIds: ["reader-1"],
  unsubscribePath: "/newsletter",
};

describe("뉴스레터 릴레이 게이트", () => {
  it("게이트 기본값은 꺼짐이다", () => {
    expect(newsletterRelayEnabled({})).toBe(false);
    expect(newsletterRelayEnabled({ NEWSLETTER_RELAY_ENABLED: "true" })).toBe(true);
  });

  it("로그인 없이는 거절한다", () => {
    const controller = new NewsletterRelayController();
    expect(() => controller.deliver(validBody, undefined)).toThrow();
  });

  it("유효한 요청도 실발송 없이 relay_not_ready를 돌려준다", () => {
    const controller = new NewsletterRelayController();
    try {
      controller.deliver(validBody, "user-1");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const exception = error as HttpException;
      expect(exception.getStatus()).toBe(503);
      expect(exception.getResponse()).toMatchObject({ code: "relay_not_ready" });
      expect(JSON.stringify(exception.getResponse())).not.toContain("re_test_key");
    }
  });

  it("형식이 틀리면 400이다", () => {
    const controller = new NewsletterRelayController();
    try {
      controller.deliver({ subject: "제목" }, "user-1");
      expect.unreachable();
    } catch (error) {
      expect((error as HttpException).getStatus()).toBe(400);
    }
  });
});

describe("뉴스레터 서버 구독 경계", () => {
  beforeEach(() => {
    for (const mock of Object.values(serviceMocks)) mock.mockReset();
  });

  it("부존재 작가 구독은 404로 구분한다", async () => {
    serviceMocks.subscribe.mockRejectedValue(new NewsletterAuthorNotFoundError());
    const controller = new NewsletterSubscriptionController();
    await expect(
      controller.subscribe({ authorId: "ghost" }, "reader-1"),
    ).rejects.toMatchObject({ status: 404 });
    try {
      await controller.subscribe({ authorId: "ghost" }, "reader-1");
      expect.unreachable();
    } catch (error) {
      expect((error as HttpException).getResponse()).toMatchObject({
        code: "newsletter_author_not_found",
      });
    }
  });

  it("자기 구독은 서비스 호출 전에 400으로 막는다", async () => {
    const controller = new NewsletterSubscriptionController();
    await expect(
      controller.subscribe({ authorId: "reader-1" }, "reader-1"),
    ).rejects.toMatchObject({ status: 400 });
    expect(serviceMocks.subscribe).not.toHaveBeenCalled();
  });

  it("구독 요청의 주기를 서비스로 전달한다", async () => {
    serviceMocks.subscribe.mockResolvedValue({
      subscription: { id: "sub-1", authorId: "author-1", cadence: "instant" },
      unsubscribeToken: "token",
    });
    const controller = new NewsletterSubscriptionController();
    const result = await controller.subscribe(
      { authorId: "author-1", cadence: "instant" },
      "reader-1",
    );
    expect(serviceMocks.subscribe).toHaveBeenCalledWith({
      authorId: "author-1",
      subscriberId: "reader-1",
      cadence: "instant",
    });
    expect(result.delivery).toBe("not_sent");
  });

  it("주기 변경과 작가 본인 구독자 수를 제공한다", async () => {
    serviceMocks.updateCadence.mockResolvedValue({
      id: "sub-1",
      authorId: "author-1",
      cadence: "instant",
    });
    serviceMocks.countSubscribers.mockResolvedValue(7);
    const controller = new NewsletterSubscriptionController();
    await expect(
      controller.updateCadence("author-1", { cadence: "instant" }, "reader-1"),
    ).resolves.toMatchObject({ subscription: { cadence: "instant" } });
    await expect(controller.subscriberCount("author-1")).resolves.toEqual({
      subscriberCount: 7,
    });
    expect(serviceMocks.countSubscribers).toHaveBeenCalledWith("author-1");
  });

  it("활성 구독이 없으면 주기 변경은 404다", async () => {
    serviceMocks.updateCadence.mockResolvedValue(null);
    const controller = new NewsletterSubscriptionController();
    await expect(
      controller.updateCadence("author-1", { cadence: "weekly" }, "reader-1"),
    ).rejects.toMatchObject({ status: 404 });
  });
});
