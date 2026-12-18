// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const cachedUser = { id: "fixture-admin", name: "Fixture", email: null, role: "admin" };

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function start() {
  vi.resetModules();
  sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: cachedUser }));
  const session = Promise.withResolvers<Response>();
  const permissions = Promise.withResolvers<Response>();
  const fetch = vi.fn((request: Request | string) => {
    const path = new URL(typeof request === "string" ? request : request.url, location.origin).pathname;
    if (path === "/api/auth/session") return session.promise;
    if (path === "/api/admin/me") return permissions.promise;
    throw new Error(`예상하지 않은 요청: ${path}`);
  });
  vi.stubGlobal("fetch", fetch);
  const { useAdminGate } = await import("./admin-gate-state");
  const hook = renderHook(useAdminGate);
  const meCalls = () => fetch.mock.calls.filter(([request]) =>
    (typeof request === "string" ? request : request.url).endsWith("/api/admin/me"),
  ).length;
  return { hook, session, permissions, meCalls };
}

describe("관리자 콘솔 세션 확인", () => {
  it("캐시된 사용자가 같은 계정으로 확인돼도 첫 권한 조회가 취소되지 않는다", async () => {
    const { hook, session, permissions, meCalls } = await start();
    await act(async () => {});
    const callsBeforeSession = meCalls();

    await act(async () => { session.resolve(Response.json({ authenticated: true, user: cachedUser })); });
    await waitFor(() => expect(meCalls()).toBe(1));
    await act(async () => { permissions.resolve(Response.json(cachedUser)); });
    await waitFor(() => expect(hook.result.current.gate).toMatchObject({ kind: "admin", me: cachedUser }));
    expect(callsBeforeSession).toBe(0);
  });

  it("캐시된 관리자라도 세션이 만료됐으면 권한 조회를 시작하지 않는다", async () => {
    const { hook, session, meCalls } = await start();
    await act(async () => { session.resolve(new Response(null, { status: 401 })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("guest"));
    expect(meCalls()).toBe(0);
  });
});
