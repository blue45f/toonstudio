import { describe, expect, it, vi } from "vitest";

import { createApiRateLimitMiddleware } from "./api-rate-limit";

function harness(now = () => 1_000) {
  const middleware = createApiRateLimitMiddleware({
    now,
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
