import { afterEach, describe, expect, it, vi } from "vitest";

import { READ_RETRY } from "./api";
import { fetchApiResource, NotFoundError, RESOURCE_READ_RETRY, serverRetryWaitMs } from "./use-api-resource";

function retryableFailure(status: number, headers: Record<string, string>) {
  return vi.fn(
    async () => new Response(JSON.stringify({ code: "SERVICE_NOT_READY", retryable: true }), {
      status,
      headers: { "content-type": "application/json", ...headers },
    })
  );
}

describe("useApiResource fetch 계약", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("공개 카탈로그 200 응답은 credentials: omit과 cache: default로 요청한다", async () => {
    const payload = { hello: "world" };
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify(payload), { status: 200 })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const data = await fetchApiResource<typeof payload>("/api/home", "실패");

    expect(data).toEqual(payload);
    const request = mockFetch.mock.calls[0]![0] as unknown as Request;
    expect(request.cache).toBe("default");
    expect(request.credentials).toBe("omit");
  });

  it("작품 상세와 댓글·커뮤니티·개인화 경로는 credentials: include와 cache: no-store를 유지한다", async () => {
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await fetchApiResource("/api/titles/fog-signal", "실패");
    await fetchApiResource("/api/titles/123/reviews", "실패");
    await fetchApiResource("/api/community/posts/1/replies", "실패");
    await fetchApiResource("/api/community/boards", "실패");
    await fetchApiResource("/api/membership/growth-milestones", "실패");
    // 운영 정책 오버라이드를 사용하는 인증 카탈로그 요청을 보존한다.
    await fetchApiResource("/api/membership/catalog", "실패");

    for (const call of mockFetch.mock.calls) {
      const request = call[0] as unknown as Request;
      expect(request.cache).toBe("no-store");
      expect(request.credentials).toBe("include");
    }
  });

  it("비개인화로 검증된 공개 메타데이터 경로는 credentials: omit과 cache: default로 요청한다", async () => {
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const publicPaths = [
      "/api/membership/decorations/catalog",
      "/api/commerce/config",
      "/api/creator-resources/providers",
      "/api/kmas/book-webtoons?pageNo=1",
      "/api/kmas/references?q=sample",
      "/api/studio/ai/modes",
      "/api/integrations/developer-manifest",
    ];
    for (const path of publicPaths) {
      await fetchApiResource(path, "실패");
    }

    expect(mockFetch).toHaveBeenCalledTimes(publicPaths.length);
    for (const call of mockFetch.mock.calls) {
      const request = call[0] as unknown as Request;
      expect(request.cache).toBe("default");
      expect(request.credentials).toBe("omit");
    }
  });

  it("loads public news snapshots from the web origin without an API prefix", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL) => Response.json({ items: [] }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    await fetchApiResource("/data/news.json", "실패");
    const request = mockFetch.mock.calls[0]?.[0] as unknown as Request;
    expect(new URL(request.url).pathname).toBe("/data/news.json");
  });

  it("404 는 NotFoundError 로 던진다(notFound 흐름)", async () => {
    globalThis.fetch = vi.fn(
      async () => new Response("null", { status: 404 })
    ) as unknown as typeof fetch;

    await expect(fetchApiResource("/api/authors/none", "실패")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("그 외 비-OK 응답은 errorMessage 로 던진다", async () => {
    globalThis.fetch = vi.fn(
      async () => new Response("boom", { status: 500 })
    ) as unknown as typeof fetch;

    await expect(fetchApiResource("/api/home", "홈 데이터를 불러오지 못했습니다.")).rejects.toThrow(
      "홈 데이터를 불러오지 못했습니다."
    );
  });

  it("5xx 서버 message는 숨기고 안전한 기능 제한 안내를 사용한다", async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ message: "서버 점검 중입니다." }), {
        status: 503,
        headers: { "content-type": "application/json" },
      })
    ) as unknown as typeof fetch;

    await expect(fetchApiResource("/api/home", "홈 데이터를 불러오지 못했습니다.")).rejects.toThrow(
      "일부 온라인 기능을 일시적으로 사용할 수 없어요."
    );
  });

  it("503 Retry-After가 2초를 넘으면 그 안에 다시 묻지 않고 바로 오류로 끝낸다", async () => {
    const mockFetch = retryableFailure(503, { "retry-after": "30" });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const startedAt = Date.now();
    await expect(fetchApiResource("/api/titles/fog-signal", "작품 상세를 불러오지 못했어요.")).rejects.toThrow(
      "일부 온라인 기능을 일시적으로 사용할 수 없어요."
    );
    // 서버가 30초 뒤에 오라고 했다. 2초 간격으로 다시 물어 봐야 또 거절되므로 한 번으로 끝낸다.
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(Date.now() - startedAt).toBeLessThan(1_500);
  });

  it("429 Retry-After가 2초를 넘어도 한 번으로 끝낸다(요청 제한 창을 늘리지 않는다)", async () => {
    const mockFetch = retryableFailure(429, { "retry-after": "30" });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchApiResource("/api/rankings", "순위를 불러오지 못했어요.")).rejects.toBeInstanceOf(Error);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("Retry-After가 HTTP 날짜여도 2초를 넘으면 한 번으로 끝낸다", async () => {
    const mockFetch = retryableFailure(503, { "retry-after": new Date(Date.now() + 30_000).toUTCString() });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchApiResource("/api/home", "홈 데이터를 불러오지 못했습니다.")).rejects.toBeInstanceOf(Error);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("503 Retry-After가 1초면 서버 지시대로 기다려 최대 두 번 더 묻는다", async () => {
    const mockFetch = retryableFailure(503, { "retry-after": "1" });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const startedAt = Date.now();
    await expect(fetchApiResource("/api/titles/fog-signal", "작품 상세를 불러오지 못했어요.")).rejects.toThrow(
      "일부 온라인 기능을 일시적으로 사용할 수 없어요."
    );
    // 최초 1회 + 재시도 2회, 재시도마다 1초를 기다린다.
    expect(mockFetch).toHaveBeenCalledTimes(3);
    const elapsed = Date.now() - startedAt;
    expect(elapsed).toBeGreaterThanOrEqual(1_900);
    expect(elapsed).toBeLessThan(6_000);
  }, 10_000);

  it("대기 지시가 없는 503은 짧은 간격으로 두 번 더 묻는다", async () => {
    const mockFetch = retryableFailure(503, {});
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchApiResource("/api/home", "홈 데이터를 불러오지 못했습니다.")).rejects.toBeInstanceOf(Error);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  }, 10_000);

  it("재시도 끝에 성공하면 데이터를 돌려준다", async () => {
    let calls = 0;
    const mockFetch = vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? new Response("{}", { status: 503, headers: { "content-type": "application/json", "retry-after": "1" } })
        : Response.json({ title: "안개 신호" });
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchApiResource("/api/titles/fog-signal", "실패")).resolves.toEqual({ title: "안개 신호" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  }, 10_000);
});

describe("서버 대기 지시 읽기", () => {
  const now = Date.UTC(2026, 0, 1);

  it("Retry-After 초 값을 ms로 바꾼다", () => {
    expect(serverRetryWaitMs(new Headers({ "retry-after": "30" }), now)).toBe(30_000);
    expect(serverRetryWaitMs(new Headers({ "retry-after": "0" }), now)).toBe(0);
  });

  it("Retry-After HTTP 날짜는 지금부터 남은 시간으로 바꾸고, 지난 시각은 0이다", () => {
    expect(serverRetryWaitMs(new Headers({ "retry-after": new Date(now + 5_000).toUTCString() }), now)).toBe(5_000);
    expect(serverRetryWaitMs(new Headers({ "retry-after": new Date(now - 5_000).toUTCString() }), now)).toBe(0);
  });

  it("Retry-After가 있으면 요청 제한 헤더보다 먼저 따른다", () => {
    expect(serverRetryWaitMs(new Headers({ "retry-after": "1", "ratelimit-reset": "30" }), now)).toBe(1_000);
  });

  it("요청 제한 reset 헤더는 남은 초와 epoch 초를 모두 읽는다", () => {
    expect(serverRetryWaitMs(new Headers({ "ratelimit-reset": "12" }), now)).toBe(12_000);
    expect(serverRetryWaitMs(new Headers({ "x-ratelimit-reset": String(now / 1_000 + 40) }), now)).toBe(40_000);
    expect(serverRetryWaitMs(new Headers({ "x-ratelimit-retry-after": "7" }), now)).toBe(7_000);
  });

  it("헤더가 없거나 읽을 수 없으면 null이다", () => {
    expect(serverRetryWaitMs(new Headers(), now)).toBeNull();
    expect(serverRetryWaitMs(new Headers({ "retry-after": "soon" }), now)).toBeNull();
  });
});

describe("공개 읽기 재시도 설정", () => {
  it("기본 읽기 재시도(api.ts READ_RETRY)를 물려받고, 대기 한도 2초와 한도를 넘는 대기 지시를 거절하는 판정만 더한다", () => {
    expect(READ_RETRY.maxRetryAfter).toBe(20_000);
    expect(READ_RETRY.shouldRetry).toBeUndefined();
    expect(RESOURCE_READ_RETRY).toMatchObject({ ...READ_RETRY, maxRetryAfter: 2_000 });
    expect(typeof RESOURCE_READ_RETRY.shouldRetry).toBe("function");
    expect(Object.keys(RESOURCE_READ_RETRY).sort()).toEqual([...Object.keys(READ_RETRY), "shouldRetry"].sort());
  });
});
