import { HttpException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import {
  NewsletterRelayController,
  newsletterRelayEnabled,
} from "./newsletter-relay.controller";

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
