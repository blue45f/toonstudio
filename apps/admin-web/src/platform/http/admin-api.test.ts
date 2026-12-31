import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AdminApiError,
  buildAdminHeaders,
  centsToWon,
  formatDate,
  formatNum,
  formatWon,
  requestAdminJson,
  wonToCents,
} from "./admin-api";
import { createHttpClient } from "./http-client";
import { api } from "./web-api";

describe("admin-api platform transport", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves explicit content-type and avoids overriding FormData boundaries", () => {
    expect(
      buildAdminHeaders({
        method: "POST",
        body: "plain",
        headers: { "content-type": "text/plain" },
      }).get("content-type"),
    ).toBe("text/plain");
    expect(
      buildAdminHeaders({
        method: "POST",
        body: '{"ok":true}',
      }).get("content-type"),
    ).toBe("application/json");
    expect(
      buildAdminHeaders({
        method: "POST",
        body: new FormData(),
      }).has("content-type"),
    ).toBe(false);
  });

  it("converts cents and won accurately and formats display strings", () => {
    expect(centsToWon(150_000)).toBe(1500);
    expect(wonToCents(1500)).toBe(150_000);
    expect(formatWon(150_000, "ko-KR")).toBe("₩1,500");
    expect(formatNum(12345, "ko-KR")).toBe("12,345");
    expect(formatDate(null)).toBe("—");
    const err = new AdminApiError(400, "Bad request");
    expect(err.status).toBe(400);
    expect(err.name).toBe("AdminApiError");
  });

  it("sends CSRF header on POST and surfaces server error messages", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "권한이 없습니다." }), {
          status: 403,
        }),
      );

    await expect(
      requestAdminJson<{ ok: boolean }>("/api/admin/paid", {
        body: { enabled: true },
      }),
    ).resolves.toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await expect(
      requestAdminJson("/api/admin/paid", { body: { enabled: false } }),
    ).rejects.toMatchObject({ name: "AdminApiError", status: 403, message: "권한이 없습니다." });

    fetchSpy
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "이 고위험 변경은 관리자만 실행할 수 있어요." }), { status: 403 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: ["필수 항목이 비어 있어요.", "형식을 확인해 주세요."] }), { status: 400 }),
      );

    await expect(requestAdminJson("/api/admin/paid")).rejects.toMatchObject({
      name: "AdminApiError",
      status: 403,
      message: "이 고위험 변경은 관리자만 실행할 수 있어요.",
    });
    await expect(requestAdminJson("/api/admin/paid")).rejects.toMatchObject({
      name: "AdminApiError",
      status: 400,
      message: "필수 항목이 비어 있어요.\n형식을 확인해 주세요.",
    });
  });

  it("fails closed with AdminApiError when a 200 response returns HTML fallback or null JSON", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("<!doctype html><html><body>SPA</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("null", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    await expect(requestAdminJson("/api/admin/operation-policy")).rejects.toMatchObject({
      name: "AdminApiError",
      status: 502,
    });
    await expect(requestAdminJson("/api/admin/operation-policy")).rejects.toMatchObject({
      name: "AdminApiError",
      status: 502,
    });
  });

  it("strips .env keys and masks internal hosts/credentials in API responses and errors", async () => {
    const synthDsn = ["postgres", "://", "ops", ":", "Pass9988", "@toonstudio-db.db.onpod.local:5432/toonstudio"].join("");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            note: `원격 상태 확인 (${synthDsn} / http://localhost:4174)`,
            DATABASE_URL: synthDsn,
            AUTH_SESSION_SECRET: "hidden",
            internalHost: "toonstudio-db.db.onpod.local:5432",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            message: "연결 실패: 127.0.0.1:5432 / ONPOD_DEPLOY_TOKEN 누락",
          }),
          { status: 503 },
        ),
      );

    const response = await requestAdminJson<Record<string, unknown>>("/api/admin/diagnostics");
    expect(response.ok).toBe(true);
    expect(response.DATABASE_URL).toBeUndefined();
    expect(response.AUTH_SESSION_SECRET).toBeUndefined();
    expect(response.internalHost).toBeUndefined();
    expect(String(response.note)).not.toContain("onpod.local");
    expect(String(response.note)).not.toContain("localhost");
    expect(String(response.note)).not.toContain("postgres://");

    await expect(requestAdminJson("/api/admin/diagnostics")).rejects.toMatchObject({
      name: "AdminApiError",
      status: 503,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: "오류: 127.0.0.1:5432 ONPOD_DEPLOY_TOKEN" }),
        { status: 500 },
      ),
    );
    try {
      await requestAdminJson("/api/admin/diagnostics");
    } catch (error) {
      expect(error).toBeInstanceOf(AdminApiError);
      expect((error as AdminApiError).message).not.toContain("127.0.0.1");
      expect((error as AdminApiError).message).not.toContain("ONPOD_DEPLOY_TOKEN");
    }
  });
});

describe("admin web-api response lifecycle", () => {
  afterEach(() => vi.restoreAllMocks());

  it("StrictMode 정리처럼 요청 훅 양보 중 취소하면 fetch를 시작하지 않는다", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (request) => {
      (request as Request).signal.throwIfAborted();
      return new Response('{"ok":true}');
    });
    const pending = api.get("/admin/status", { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fetch 시작 안에서 취소되어도 시작된 promise의 거절을 소유한다", async () => {
    const controller = new AbortController();
    const reason = new DOMException("취소", "AbortError");
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      controller.abort(reason);
      return Promise.reject(reason);
    });
    const client = createHttpClient({ baseUrl: "http://localhost" });
    await expect(client.get("/admin/status", { signal: controller.signal }).text()).rejects.toBe(reason);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("응답 훅에서 이미 열린 요청을 취소하면 본문 파서를 시작하지 않는다", async () => {
    const controller = new AbortController();
    const response = new Response('{"ok":true}');
    const read = vi.spyOn(response, "text");
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    const client = createHttpClient({ baseUrl: "http://localhost", hooks: { afterResponse: [() => controller.abort()] } });
    await expect(client.get("/admin/status", { signal: controller.signal }).text()).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it("헤더 도착 후 본문을 읽는 중 호출부 취소 신호를 유지한다", async () => {
    const controller = new AbortController();
    const response = new Response('{"ok":true}', { status: 200 });
    let start!: () => void;
    let finish!: (value: string) => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    vi.spyOn(response, "text").mockImplementation(() => new Promise<string>((resolve) => {
      finish = resolve;
      start();
    }));
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    const result = api.get("/admin/status", { signal: controller.signal }).catch((error: unknown) => error);
    await started;
    const request = fetch.mock.calls[0]?.[0];
    try {
      controller.abort();
      expect(request).toBeInstanceOf(Request);
      expect((request as Request).signal.aborted).toBe(true);
    } finally {
      finish('{"ok":true}');
    }
    await expect(result).resolves.toMatchObject({ name: "AbortError" });
  });

  it("헤더 이후 본문 읽기도 요청 시간 제한을 적용한다", async () => {
    vi.useFakeTimers();
    const response = new Response('{"ok":true}');
    let start!: () => void;
    let finish!: (value: string) => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    vi.spyOn(response, "text").mockImplementation(() => new Promise<string>((resolve) => {
      finish = resolve;
      start();
    }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
    const result = api.get("/admin/status", { timeout: 15, totalTimeout: 30 }).catch((error: unknown) => error);
    await started;
    try {
      await vi.advanceTimersByTimeAsync(15);
      finish('{"ok":true}');
      await expect(result).resolves.toMatchObject({ name: "TimeoutError" });
    } finally {
      finish('{"ok":true}');
      vi.useRealTimers();
    }
  });

  it("204 및 공백 본문의 기존 계약을 유지한다", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response("  "));
    await expect(api.get("/admin/status")).resolves.toBeUndefined();
    await expect(api.get("/admin/status")).resolves.toBeUndefined();
  });

  it("raw 관리자 응답도 헤더 이후 호출자의 취소를 유지한다", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("download"));
    const response = await api.raw.get("/api/admin/download", { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    const request = fetch.mock.calls[0]?.[0];
    expect(request instanceof Request && request.signal.aborted).toBe(true);
    await response.body?.cancel();
  });
});
