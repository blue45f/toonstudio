import { defaultHttp as ky } from "./http-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { creatorWorkReadOptions } from "./creator-work-read-options";

const url = "https://studio.test/api/creator/works/one";
const jsonResponse = () => new Response('{"title":"retained manuscript"}', {
  headers: { "Content-Type": "application/json" },
});

afterEach(() => vi.restoreAllMocks());

function readOptions(signal?: AbortSignal) {
  const options = creatorWorkReadOptions(signal);
  // Preserve the production status/method/attempt policy, but avoid waiting between test attempts.
  return { ...options, retry: { ...options.retry as object, delay: () => 0, jitter: false } };
}

describe("bounded manuscript GET recovery", () => {
  it("recovers a transient 503 and keeps the original snapshot", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(jsonResponse());
    await expect(ky.get(url, { ...readOptions(), fetch }).json()).resolves.toEqual({
      title: "retained manuscript",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("recovers a network failure without enabling mutation retries", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse());
    await expect(ky.get(url, { ...readOptions(), fetch }).json()).resolves.toHaveProperty("title");
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockReset().mockImplementation(async () => new Response("busy", { status: 503 }));
    await expect(ky.patch(url, { ...readOptions(), fetch })).rejects.toHaveProperty("response.status", 503);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404, 409, 422])("does not retry HTTP %i", async (status) => {
    const fetch = vi.fn(async () => new Response("denied", { status }));
    await expect(ky.get(url, { ...readOptions(), fetch })).rejects.toHaveProperty("response.status", status);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("exhausts at three attempts rather than keeping the editor spinning forever", async () => {
    const fetch = vi.fn(async () => new Response("busy", { status: 502 }));
    await expect(ky.get(url, { ...readOptions(), fetch })).rejects.toHaveProperty("response.status", 502);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries response-header timeouts, with finite per-attempt and total budgets", async () => {
    const options = creatorWorkReadOptions();
    expect(options.timeout).toBe(15_000);
    expect(options.retry).toMatchObject({ limit: 2, retryOnTimeout: true });
    const fetch = vi.fn(() => new Promise<Response>(() => {}));
    await expect(ky.get(url, { ...readOptions(), timeout: 5, fetch })).rejects.toHaveProperty("name", "TimeoutError");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("propagates route cancellation through the combined deadline signal", async () => {
    const controller = new AbortController();
    const options = creatorWorkReadOptions(controller.signal);
    expect(options.signal?.aborted).toBe(false);
    controller.abort();
    expect(options.signal?.aborted).toBe(true);
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const request = input instanceof Request ? input : new Request(input);
      request.signal.throwIfAborted();
      return jsonResponse();
    });
    await expect(ky.get(url, { ...options, fetch })).rejects.toHaveProperty("name", "AbortError");
    expect(fetch).toHaveBeenCalledTimes(1);
    const request = fetch.mock.calls[0]?.[0];
    expect(request instanceof Request && request.signal.aborted).toBe(true);
  });

  it("adds an explicit public-preview query without changing retry behavior", () => {
    const options = creatorWorkReadOptions(undefined, { publicPreview: "1" });
    expect(options.params).toEqual({ publicPreview: "1" });
    expect(options.retry).toMatchObject({ limit: 2, methods: ["get"] });
  });

  it("bounds even the body read and preserves the deadline when a caller also supplies a signal", () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const caller = new AbortController();
    const options = creatorWorkReadOptions(caller.signal);
    expect(timeout).toHaveBeenCalledWith(45_000);
    deadline.abort(new DOMException("Read deadline exceeded", "TimeoutError"));
    expect(options.signal?.aborted).toBe(true);
    expect(options.signal?.reason.name).toBe("TimeoutError");
    expect(caller.signal.aborted).toBe(false);
  });

  it.each([
    { missing: ["any"] }, { missing: ["timeout"] }, { missing: ["any", "timeout"] },
  ] as const)(
    "원고 읽기에서 누락된 AbortSignal 헬퍼 $missing 없이도 취소와 총 시간이 유지된다", ({ missing }) => {
      vi.useFakeTimers();
      const descriptors = missing.map((name) => [name, Object.getOwnPropertyDescriptor(AbortSignal, name)] as const);
      try {
        for (const name of missing) Object.defineProperty(AbortSignal, name, { configurable: true, value: undefined });
        const caller = new AbortController();
        const reason = new DOMException("Route changed", "AbortError");
        const route = creatorWorkReadOptions(caller.signal).signal;
        caller.abort(reason);
        expect(route?.aborted).toBe(true);
        expect(route?.reason).toBe(reason);
        expect(vi.getTimerCount()).toBe(0);
        expect(creatorWorkReadOptions(caller.signal).signal?.reason).toBe(reason);

        const next = new AbortController();
        const bounded = creatorWorkReadOptions(next.signal).signal;
        vi.advanceTimersByTime(44_999);
        expect(bounded?.aborted).toBe(false);
        vi.advanceTimersByTime(1);
        expect(bounded?.reason.name).toBe("TimeoutError");
        expect(next.signal.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        for (const [name, descriptor] of descriptors) {
          if (descriptor) Object.defineProperty(AbortSignal, name, descriptor);
          else Reflect.deleteProperty(AbortSignal, name);
        }
        vi.useRealTimers();
      }
    },
  );

  it("does not reinterpret malformed JSON as an empty manuscript or retry it", async () => {
    const fetch = vi.fn(async () => new Response("not JSON"));
    await expect(ky.get(url, { ...readOptions(), fetch }).json()).rejects.toBeInstanceOf(SyntaxError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
