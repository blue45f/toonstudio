import { afterEach, describe, expect, it, vi } from "vitest";

import { isAbortError } from "@/platform/api-error";
import {
  StudioRealtimeTicketDeniedError,
} from "../studio-realtime-provider-runtime";
import {
  resetStudioRealtimeTicketCircuit,
  StudioRealtimeHttpTicketIssuer,
} from "../studio-realtime-ticket-client";

import type { StudioRealtimeTicketRequest } from "../studio-realtime-provider-protocol";

const request: StudioRealtimeTicketRequest = {
  version: 1 as const,
  providerId: "cloudflare-realtime",
  sessionId: "session-1",
  scope: { workId: "work-1", roomId: "room-1" },
  workloads: ["presence"],
  capabilities: [
    "presence.snapshot-v1",
    "presence.members-v1",
    "presence.cursor-v1",
    "presence.resume-v1",
  ],
};

describe("StudioRealtimeHttpTicketIssuer", () => {
  it("오프라인 대기 중에는 입장권 타이머를 시작하지 않고 재연결 뒤 현재 세션만 발급한다", async () => {
    const browser = Object.assign(new EventTarget(), { navigator: { onLine: false } });
    vi.stubGlobal("window", browser);
    try {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("{}", { status: 200 }));
      const timeout = vi.fn();
      const issuer = new StudioRealtimeHttpTicketIssuer({
        endpoint: "/api/studio-realtime/tickets", fetch, setTimeout: timeout, clearTimeout: vi.fn(),
      });
      const previous = new AbortController();
      const stale = issuer.issue(request, previous.signal);
      const active = issuer.issue(request, new AbortController().signal);
      previous.abort();
      await expect(stale).rejects.toMatchObject({ name: "AbortError" });
      expect(fetch).not.toHaveBeenCalled();
      expect(timeout).not.toHaveBeenCalled();
      browser.navigator.onLine = true;
      browser.dispatchEvent(new Event("online"));
      await expect(active).resolves.toEqual({});
      expect(fetch).toHaveBeenCalledOnce();
      expect(timeout).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses only the HttpOnly cookie boundary and keeps tickets out of URLs", async () => {
    const response = {
      version: 1,
      providerId: "cloudflare-realtime",
      scope: request.scope,
      workloads: request.workloads,
      capabilities: request.capabilities,
      issuedAt: "2026-07-31T00:00:00.000Z",
      expiresAt: "2026-07-31T00:02:00.000Z",
      ticket: "opaque-provider-ticket-123456789012345678901234567890",
    };
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify(response), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
    });

    await expect(
      issuer.issue(request, new AbortController().signal),
    ).resolves.toEqual(response);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("/api/studio-realtime/tickets");
    expect(String(url)).not.toContain(response.ticket);
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.has("x-user-id")).toBe(false);
    expect(headers.get("x-toonstudio-csrf")).toBe("1");
    expect(init?.credentials).toBe("include");
    expect(JSON.stringify(init)).not.toContain(response.ticket);
  });

  it("treats 401 and 403 as a permanent ticket denial", async () => {
    for (const status of [401, 403]) {
      const issuer = new StudioRealtimeHttpTicketIssuer({
        endpoint: "/api/studio-realtime/tickets",
        fetch: vi.fn<typeof globalThis.fetch>(
          async () =>
            new Response(JSON.stringify({ message: "로그인이 필요해요." }), {
              status,
            }),
        ),
      });
      await expect(
        issuer.issue(request, new AbortController().signal),
      ).rejects.toBeInstanceOf(StudioRealtimeTicketDeniedError);
    }
  });

  it("fails closed on oversized and token-bearing error bodies", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(
          JSON.stringify({
            error: "opaque-provider-ticket-should-never-be-reflected",
          }),
          { status: 503 },
        ),
    );
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
    });

    const error = await issuer
      .issue(request, new AbortController().signal)
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain("opaque-provider-ticket");
  });

  it("cancels a streaming response as soon as it exceeds the byte budget", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(12 * 1024));
        controller.enqueue(new Uint8Array(5 * 1024));
      },
      cancel,
    });
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch: vi.fn<typeof globalThis.fetch>(
        async () => new Response(body, { status: 200 }),
      ),
    });

    await expect(
      issuer.issue(request, new AbortController().signal),
    ).rejects.toThrow("허용 크기를 넘었어요");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("aborts a timed-out request without exposing a browser session credential", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn<typeof globalThis.fetch>(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("aborted", "AbortError"));
            });
          }),
      );
      const issuer = new StudioRealtimeHttpTicketIssuer({
        endpoint: "/api/studio-realtime/tickets",
        fetch,
        timeoutMs: 1_000,
      });
      const pending = issuer.issue(request, new AbortController().signal);
      const rejection = expect(pending).rejects.toMatchObject({
        name: "AbortError",
      });
      await vi.advanceTimersByTimeAsync(1_000);
      await rejection;
    } finally {
      vi.useRealTimers();
    }
  });

  it("503 또는 네트워크 단절 시 서킷을 열어 다중 워크로드 재호출을 차단하고 로컬 단독 모드로 전환한다", async () => {
    let currentTime = 1_000;
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(JSON.stringify({ code: "SERVICE_NOT_READY" }), { status: 503 }),
    );
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
      now: () => currentTime,
      circuitCooldownMs: 60_000,
    });

    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);

    currentTime += 61_000;
    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("로컬 프록시의 무소음 204(realtime-standalone) 응답 시 즉시 로컬 단독 모드로 전환한다", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(null, {
          status: 204,
          headers: { "X-Toonstudio-Offline-Fallback": "realtime-standalone" },
        }),
    );
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
    });

    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  afterEach(() => {
    resetStudioRealtimeTicketCircuit();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("정적 프리뷰(VITE_CATALOG_SOURCE=static)나 데모·단독 모드에서는 요청을 보내기 전에 즉시 로컬 단독 모드로 전환한다", async () => {
    vi.stubEnv("VITE_CATALOG_SOURCE", "static");
    vi.stubEnv("VITE_API_BASE", "");
    vi.stubEnv("VITE_STUDIO_REALTIME_ORIGIN", "");

    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("{}", { status: 200 }));
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
    });

    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).not.toHaveBeenCalled();

    const demoIssuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
      demoPreview: true,
    });
    await expect(demoIssuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("서비스 역량 스냅샷이 realtimeCollaboration=unavailable 이면 /api/studio-realtime/tickets 호출을 생략한다", async () => {
    const storage = new Map<string, string>([
      [
        "toonspectrum:service-capabilities:v1",
        JSON.stringify({
          status: "degraded",
          incidentId: "inc_offline_preview",
          retryAfterSeconds: 30,
          checkedAt: new Date().toISOString(),
          capabilities: {
            publicCatalog: "available",
            authSession: "available",
            communityRead: "unavailable",
            communityWrite: "unavailable",
            marketplaceRead: "unavailable",
            studioLocalEditing: "available",
            studioProjectRead: "unavailable",
            studioCloudSave: "unavailable",
            realtimeCollaboration: "unavailable",
            publishing: "unavailable",
            serverAi: "degraded",
          },
        }),
      ],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, val: string) => storage.set(key, val),
      removeItem: (key: string) => storage.delete(key),
    });

    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("{}", { status: 200 }));
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
    });

    await expect(issuer.issue(request, new AbortController().signal)).rejects.toBeInstanceOf(
      StudioRealtimeTicketDeniedError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("라우트 언마운트로 호출자 signal이 취소되면 fetch 소켓을 ERR_ABORTED로 끊지 않고 AbortError로 정리한다", async () => {
    let observedFetchSignal: AbortSignal | undefined;
    let resolveInFlight!: (res: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_input, init) =>
        new Promise<Response>((resolve) => {
          observedFetchSignal = init?.signal ?? undefined;
          resolveInFlight = resolve;
        }),
    );
    const clearTimeoutSpy = vi.fn();
    const issuer = new StudioRealtimeHttpTicketIssuer({
      endpoint: "/api/studio-realtime/tickets",
      fetch,
      clearTimeout: clearTimeoutSpy,
    });

    const unmountController = new AbortController();
    const pending = issuer.issue(request, unmountController.signal);
    await Promise.resolve();

    unmountController.abort();
    const error = await pending.catch((cause: unknown) => cause);
    expect(isAbortError(error)).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(observedFetchSignal?.aborted).toBe(false);

    // 백그라운드 응답이 뒤늦게 도착해도 unhandled rejection이 나지 않고 서킷만 갱신한다.
    resolveInFlight(new Response(JSON.stringify({ offlineFallback: true }), { status: 200 }));
    await Promise.resolve();
  });

  it("isAbortError는 DOMException과 cause 체인의 AbortError를 모두 식별한다", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError(new Error("wrapped", { cause: { name: "AbortError" } }))).toBe(true);
    expect(isAbortError(new Error("network"))).toBe(false);
  });
});
