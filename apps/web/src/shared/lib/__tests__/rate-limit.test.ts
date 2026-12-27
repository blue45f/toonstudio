import { afterEach, describe, it, expect, vi } from "vitest";

import { rateLimit, clientIp } from "../rate-limit";

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimit", () => {
  it("한도까지 허용하고 초과분은 차단", () => {
    const key = "rl-test-limit";
    expect(rateLimit(key, 3, 60_000)).toBe(true);
    expect(rateLimit(key, 3, 60_000)).toBe(true);
    expect(rateLimit(key, 3, 60_000)).toBe(true);
    expect(rateLimit(key, 3, 60_000)).toBe(false); // 4번째 차단
  });

  it("키별로 독립 카운트", () => {
    expect(rateLimit("rl-test-x", 1, 60_000)).toBe(true);
    expect(rateLimit("rl-test-x", 1, 60_000)).toBe(false);
    expect(rateLimit("rl-test-y", 1, 60_000)).toBe(true); // 다른 키는 영향 없음
  });

  it("5000개 초과 정리 시 각 키 자신의 windowMs로 만료 여부를 판정한다", () => {
    vi.useFakeTimers({ now: Date.now() });
    expect(rateLimit("rl-mixed-long", 2, 60_000)).toBe(true);
    expect(rateLimit("rl-mixed-long", 2, 60_000)).toBe(true);
    for (let i = 0; i < 4990; i += 1) {
      expect(rateLimit(`rl-mixed-short-${i}`, 1, 100)).toBe(true);
    }
    vi.advanceTimersByTime(200);
    // 짧은 windowMs(100ms) 호출자가 5000 초과 정리를 촉발해도 60_000ms 키는 보존되어야 한다.
    for (let i = 0; i < 15; i += 1) {
      expect(rateLimit(`rl-mixed-trigger-${i}`, 1, 100)).toBe(true);
    }
    expect(rateLimit("rl-mixed-long", 2, 60_000)).toBe(false);
  });

  it("5000개 초과 축출 시 최근 접근한 활성 키를 보존하고 LRU 키를 축출한다", () => {
    vi.useFakeTimers({ now: Date.now() });
    for (let i = 0; i < 5000; i += 1) {
      expect(rateLimit(`rl-lru-${i}`, 1, 60_000)).toBe(true);
    }
    // rl-lru-0 을 다시 조회해 최근 사용(MRU)으로 갱신하면 다음 축출 대상은 rl-lru-1 이 된다.
    expect(rateLimit("rl-lru-0", 1, 60_000)).toBe(false);
    expect(rateLimit("rl-lru-overflow", 1, 60_000)).toBe(true);
    expect(rateLimit("rl-lru-0", 1, 60_000)).toBe(false);
    expect(rateLimit("rl-lru-1", 1, 60_000)).toBe(true);
  });
});

describe("clientIp", () => {
  it("x-forwarded-for의 맨 왼쪽 IP", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } });
    expect(clientIp(req)).toBe("1.2.3.4");
  });

  it("x-real-ip 폴백", () => {
    const req = new Request("http://x", { headers: { "x-real-ip": "9.9.9.9" } });
    expect(clientIp(req)).toBe("9.9.9.9");
  });

  it("헤더 없으면 unknown", () => {
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});
