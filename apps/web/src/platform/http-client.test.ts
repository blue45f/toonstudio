import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpClient, HTTPError } from "./http-client";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("http-client retry safety", () => {
  it("기본 maxRetryAfter(60초)로 과도한 Retry-After 헤더 대기를 제한한다", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 503, headers: { "retry-after": "999999" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const client = createHttpClient({ fetch: fetchMock });

    const pending = client.get("https://example.test/items", { retry: 1 }).json<{ ok: boolean }>();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("명시한 maxRetryAfter가 32비트 타이머 한도를 넘어도 2_147_483_647ms로 제한한다", async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("busy", { status: 429, headers: { "retry-after": "9999999" } }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const client = createHttpClient({ fetch: fetchMock });

    const controller = new AbortController();
    const pending = client.get("https://example.test/limited", {
      signal: controller.signal,
      retry: { limit: 1, maxRetryAfter: 9_999_999_999 },
    });
    await vi.waitFor(() => {
      expect(setTimeoutSpy).toHaveBeenCalled();
    });
    expect(setTimeoutSpy.mock.calls.at(-1)?.[1]).toBe(2_147_483_647);

    controller.abort(new Error("stop"));
    await expect(pending).rejects.toThrow("stop");
  });

  it("재시도 전 이전 429/503 응답 본문 스트림을 취소해 누수를 막는다", async () => {
    const cancelSpy = vi.spyOn(ReadableStream.prototype, "cancel");
    const firstResponse = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("busy"));
          controller.close();
        },
      }),
      { status: 503, headers: { "retry-after": "0" } },
    );
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(firstResponse)
      .mockResolvedValueOnce(new Response("recovered", { status: 200 }));
    const client = createHttpClient({ fetch: fetchMock });

    await expect(client.get("https://example.test/stream", { retry: { limit: 1, delay: () => 0 } }).text()).resolves.toBe("recovered");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(cancelSpy.mock.instances[0]).toBe(firstResponse.body);
  });

  it("ReadableStream 본문을 쓰는 PUT 요청은 HTTP 503에서도 재시도하지 않는다", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
    const client = createHttpClient({ fetch: fetchMock });

    await expect(
      client.put("https://example.test/upload", {
        body,
        duplex: "half",
        retry: { limit: 2, delay: () => 0 },
      } as Parameters<typeof client.put>[1]),
    ).rejects.toBeInstanceOf(HTTPError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ReadableStream 본문을 쓰는 PUT 요청은 네트워크 TypeError에서도 재시도하지 않는다", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([4, 5, 6]));
        controller.close();
      },
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network down"));
    const client = createHttpClient({ fetch: fetchMock });

    await expect(
      client.put("https://example.test/upload", {
        body,
        duplex: "half",
        retry: { limit: 2, delay: () => 0 },
      } as Parameters<typeof client.put>[1]),
    ).rejects.toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("사전 중단된 호출부 signal을 결합 signal로 전파하고 타임아웃 리소스를 정리한다", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      request.signal.throwIfAborted();
      return new Response("unexpected", { status: 200 });
    });
    const preAborted = AbortSignal.abort(new Error("already aborted"));
    const client = createHttpClient({ fetch: fetchMock, timeout: 1_000 });

    await expect(
      client.get("https://example.test/pre-aborted", {
        signal: preAborted,
        totalTimeout: 1_000,
      }),
    ).rejects.toThrow("already aborted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const received = fetchMock.mock.calls[0]?.[0];
    expect(received instanceof Request && received.signal.aborted).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it.each(["요청 직전", "응답 직후", "본문을 읽기 시작한 직후"] as const)(
    "%s에 화면이 닫히면 호출자의 취소만 전하고 뒤늦은 실패는 처리한다",
    async (phase) => {
      const controller = new AbortController();
      const cancelled = new DOMException("화면 닫기", "AbortError");
      const lateFailure = new Error("이미 시작한 작업에서 온 실패");
      const unhandled: unknown[] = [];
      const onUnhandled = (error: unknown) => { if (error === lateFailure) unhandled.push(error); };
      const response = new Response("{}");
      vi.spyOn(response, "text").mockImplementation(async () => {
        if (phase === "본문을 읽기 시작한 직후") controller.abort(cancelled);
        throw lateFailure;
      });
      let attempts = 0;
      const client = createHttpClient({
        fetch: async () => {
          attempts++;
          if (phase === "요청 직전") throw lateFailure;
          return response;
        },
        retry: 2,
        hooks: {
          beforeRequest: [({ request }) => request],
          afterResponse: [() => { if (phase === "응답 직후") controller.abort(cancelled); }],
        },
      });
      process.on("unhandledRejection", onUnhandled);
      try {
        const request = client.get("https://example.test/role", { signal: controller.signal }).json();
        if (phase === "요청 직전") controller.abort(cancelled);
        await expect(request).rejects.toBe(cancelled);
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(attempts).toBe(1);
        expect(unhandled).toEqual([]);
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    },
  );

  it("raw Response 헤더를 받고 나서도 호출자의 다운로드 취소가 전달된다", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("download"));
    const client = createHttpClient({ fetch: fetchMock, timeout: 1_000, totalTimeout: 1_000 });
    const response = await client.get("https://example.test/download", { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    const request = fetchMock.mock.calls[0]?.[0];
    expect(request instanceof Request && request.signal.aborted).toBe(true);
    await response.body?.cancel();
  });

  it("명시적 signal을 덮어쓰지 않은 Request의 취소도 헤더 이후 유지한다", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("download"));
    const client = createHttpClient({ fetch: fetchMock });
    const response = await client(new Request("https://example.test/download", { signal: controller.signal }));
    await Promise.resolve();
    controller.abort();
    const sent = fetchMock.mock.calls[0]?.[0];
    expect(sent instanceof Request && sent.signal.aborted).toBe(true);
    await response.body?.cancel();
  });
});
