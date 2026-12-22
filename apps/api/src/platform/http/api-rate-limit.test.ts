import { describe, expect, it, vi } from "vitest";

import { createApiRateLimitMiddleware } from "./api-rate-limit";

function harness(now = () => 1_000, maximumBuckets?: number) {
  const middleware = createApiRateLimitMiddleware({
    now,
    maximumBuckets,
    resolveClientIp: () => "203.0.113.9",
  });
  const call = (method: string, url: string, userId?: string) => {
    const response = {
      status: vi.fn(() => response),
      setHeader: vi.fn(),
      json: vi.fn(),
    };
    const next = vi.fn();
    middleware(
      { method, url, headers: userId ? { "x-user-id": userId } : {} },
      response,
      next,
    );
    return { response, next };
  };
  return { call };
}

describe("createApiRateLimitMiddleware", () => {
  it("서로 다른 기능의 일반 쓰기는 같은 한도를 쓰고 읽기와 분리된다", () => {
    let at = 1_000;
    const { call } = harness(() => at);
    for (let index = 0; index < 600; index += 1) {
      const path = index % 2 === 0 ? "/api/fortune/source/zodiac" : "/api/community/posts";
      expect(call("POST", path, "creator-a").next).toHaveBeenCalledOnce();
    }
    const blocked = call("POST", "/api/fortune/source/zodiac", "creator-a");
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.response.status).toHaveBeenCalledWith(429);
    expect(blocked.response.json).toHaveBeenCalledWith({
      statusCode: 429,
      code: "rate_limited",
      message: "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.",
    });
    expect(call("GET", "/api/integrations/developer-manifest", "creator-a").next)
      .toHaveBeenCalledOnce();
    expect(call("POST", "/api/fortune/source/zodiac", "creator-b").next)
      .toHaveBeenCalledOnce();
    at = 60_999;
    expect(call("POST", "/api/community/posts", "creator-a").response.setHeader)
      .toHaveBeenCalledWith("Retry-After", "1");
    at = 61_000;
    expect(call("POST", "/api/fortune/source/zodiac", "creator-a").next)
      .toHaveBeenCalledOnce();
  });

  it("일반 읽기도 기능별로 나뉘지 않으며 HEAD는 같은 한도에 포함된다", () => {
    const { call } = harness();
    for (let index = 0; index < 1_800; index += 1) {
      const [method, path] = index % 2 === 0
        ? ["GET", "/api/integrations/developer-manifest"]
        : ["HEAD", "/api/community/posts"];
      expect(call(method, path).next).toHaveBeenCalledOnce();
    }
    expect(call("GET", "/api/community/posts").response.status).toHaveBeenCalledWith(429);
    expect(call("POST", "/api/fortune/source/zodiac").next).toHaveBeenCalledOnce();
  });

  it("활성 버킷 보관 상한은 기존 신원을 유지하고 만료된 자리는 재사용한다", () => {
    let at = 1_000;
    const { call } = harness(() => at, 1);
    expect(call("GET", "/api/integrations/developer-manifest", "creator-a").next)
      .toHaveBeenCalledOnce();
    expect(call("GET", "/api/integrations/developer-manifest", "creator-b").response.status)
      .toHaveBeenCalledWith(429);
    expect(call("GET", "/api/community/posts", "creator-a").next).toHaveBeenCalledOnce();
    at = 61_000;
    expect(call("GET", "/api/integrations/developer-manifest", "creator-b").next)
      .toHaveBeenCalledOnce();
  });

  it("게스트 토큰 쓰기는 분당 한도를 넘으면 429로 막는다", () => {
    const { call } = harness();
    for (let index = 0; index < 30; index += 1) {
      expect(call("POST", "/api/studio-ecosystem/handoff/guest-links/pins").next)
        .toHaveBeenCalledOnce();
    }
    const blocked = call("POST", "/api/studio-ecosystem/handoff/guest-links/pins");
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.response.status).toHaveBeenCalledWith(429);
    expect(blocked.response.setHeader).toHaveBeenCalledWith("Retry-After", "60");
  });

  it("사용자별 버킷을 나누고 상태 확인·이벤트 스트림은 제외한다", () => {
    const { call } = harness();
    for (let index = 0; index < 30; index += 1) {
      call("POST", "/api/creator/review/token/feedback", "user-a");
    }
    expect(call("POST", "/api/creator/review/token/feedback", "user-b").next)
      .toHaveBeenCalledOnce();
    for (let index = 0; index < 100; index += 1) {
      expect(call("GET", "/api/studio-ecosystem/events/stream").next)
        .toHaveBeenCalledOnce();
    }
  });

  it("상태 확인 하위 경로는 일반 읽기 한도를 넘어도 제외하고, health로 끝나는 일반 경로는 제외하지 않는다", () => {
    const { call } = harness();
    // 일반 읽기 한도(분당 1,800)를 넘겨도 상태 확인은 막히지 않아야 한다.
    for (let index = 0; index < 1_900; index += 1) {
      expect(call("GET", "/api/health/live").next).toHaveBeenCalledOnce();
      expect(call("GET", "/api/health/ready").next).toHaveBeenCalledOnce();
    }
    // health가 마지막 조각인 일반 쓰기 경로는 한도(분당 600)가 그대로 적용된다.
    for (let index = 0; index < 600; index += 1) {
      expect(call("POST", "/api/community/posts/health").next).toHaveBeenCalledOnce();
    }
    const blocked = call("POST", "/api/community/posts/health");
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.response.status).toHaveBeenCalledWith(429);
  });
});
