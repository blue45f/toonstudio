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
      expect(call("GET", "/api/health/live").next).toHaveBeenCalledOnce();
      expect(call("GET", "/api/studio-ecosystem/events/stream").next)
        .toHaveBeenCalledOnce();
    }
  });
});
