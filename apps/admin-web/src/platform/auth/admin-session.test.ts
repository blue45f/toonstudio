// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getAuthSession, persistSession, refreshAdminSession, useSession } from "./admin-session";

afterEach(() => {
  cleanup();
  persistSession(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("refreshAdminSession", () => {
  it("AbortSignal을 전달하고 제한 시간 초과 시 기존 세션을 덮어쓰지 않은 채 실패를 닫는다", async () => {
    vi.useFakeTimers();
    let capturedSignal: AbortSignal | null | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      capturedSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        capturedSignal?.addEventListener("abort", () => {
          reject(capturedSignal?.reason ?? new DOMException("aborted", "AbortError"));
        }, { once: true });
      });
    });

    persistSession(null);
    const hook = renderHook(useSession);
    let pending!: Promise<unknown>;
    act(() => { pending = refreshAdminSession(); });
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await expect(pending).resolves.toBeNull();
    expect(capturedSignal?.aborted).toBe(true);
    expect(getAuthSession()).toBeNull();
    expect(hook.result.current).toMatchObject({ ready: true, error: expect.stringContaining("시간이 초과") });
  });

  it("401 응답 시 저장된 세션을 즉시 비운다", async () => {
    persistSession({ user: { id: "admin-1", role: "admin" }, token: null });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));

    await expect(refreshAdminSession()).resolves.toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/session",
      expect.objectContaining({
        credentials: "include",
        cache: "no-store",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(getAuthSession()).toBeNull();
  });
});
