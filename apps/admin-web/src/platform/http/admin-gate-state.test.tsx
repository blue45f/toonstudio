// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const cachedUser = { id: "fixture-admin", name: "Fixture", email: null, role: "admin" };

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function start(cached = true) {
  vi.resetModules();
  if (cached) sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: cachedUser }));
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
  return { hook, session, permissions, meCalls, fetch };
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

  it.each([false, true])("세션 503에서 무한 대기 또는 캐시 권한을 사용하지 않고 재시도한다 (cached=%s)", async (cached) => {
    const { hook, session, permissions, meCalls, fetch } = await start(cached);
    await act(async () => { session.resolve(new Response(null, { status: 503 })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("error"));
    expect(meCalls()).toBe(0);
    const retrySession = Promise.withResolvers<Response>();
    fetch.mockImplementationOnce(() => retrySession.promise);
    const gate = hook.result.current.gate;
    if (gate.kind !== "error") throw new Error("expected retry");
    await act(async () => { gate.retry?.(); });
    expect(hook.result.current.gate.kind).toBe("loading");
    await act(async () => { retrySession.resolve(Response.json({ authenticated: true, user: cachedUser })); });
    await waitFor(() => expect(meCalls()).toBe(1));
    await act(async () => { permissions.resolve(Response.json(cachedUser)); });
    await waitFor(() => expect(hook.result.current.gate).toMatchObject({ kind: "admin", me: cachedUser }));
  });

  it("세션 네트워크 장애 처리 중 캐시 사용자를 권한 확인에 보내지 않는다", async () => {
    const { hook, session, meCalls } = await start();
    await act(async () => { session.reject(new TypeError("network")); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("error"));
    expect(meCalls()).toBe(0);
  });

  it("잘못된 세션 성공 응답은 로그인 필요 대신 재시도 상태로 표시한다", async () => {
    const { hook, session, meCalls } = await start();
    await act(async () => { session.resolve(Response.json({ authenticated: true, user: null })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("error"));
    expect(meCalls()).toBe(0);
  });

  it("세션 403 응답은 캐시된 계정도 닫는다", async () => {
    const { hook, session, meCalls } = await start();
    await act(async () => { session.resolve(new Response(null, { status: 403 })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("guest"));
    expect(meCalls()).toBe(0);
  });

  it.each([401, 403, 503])("권한 조회 응답 %s를 접근 거부와 일시 장애로 구분한다", async (status) => {
    const { hook, session, permissions, meCalls } = await start();
    await act(async () => { session.resolve(Response.json({ authenticated: true, user: cachedUser })); });
    await waitFor(() => expect(meCalls()).toBe(1));
    await act(async () => { permissions.resolve(Response.json({ message: "fixture" }, { status })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe(status === 503 ? "error" : status === 401 ? "guest" : "forbidden"));
    if (status === 503) expect(hook.result.current.gate).toMatchObject({ retry: expect.any(Function) });
  });

  it("이전 세션 요청 실패가 새 세션 및 검증된 권한을 덮어쓰지 않는다", async () => {
    const { hook, session, permissions, meCalls } = await start();
    const { persistSession } = await import("../auth/admin-session");
    await act(async () => { persistSession({ user: cachedUser, token: null }); });
    await waitFor(() => expect(meCalls()).toBe(1));
    await act(async () => { permissions.resolve(Response.json(cachedUser)); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("admin"));
    await act(async () => { session.reject(new TypeError("stale network failure")); });
    expect(hook.result.current.gate.kind).toBe("admin");
    expect(meCalls()).toBe(1);
  });

  it("권한 조회 503은 재로그인 없이 /me 재시도로 복구한다", async () => {
    const { hook, session, permissions, meCalls, fetch } = await start();
    await act(async () => { session.resolve(Response.json({ authenticated: true, user: cachedUser })); });
    await waitFor(() => expect(meCalls()).toBe(1));
    await act(async () => { permissions.resolve(Response.json({ message: "temporary failure" }, { status: 503 })); });
    await waitFor(() => expect(hook.result.current.gate.kind).toBe("error"));
    fetch.mockResolvedValueOnce(Response.json(cachedUser));
    const gate = hook.result.current.gate;
    if (gate.kind !== "error") throw new Error("expected retry");
    await act(async () => { gate.retry?.(); });
    await waitFor(() => expect(hook.result.current.gate).toMatchObject({ kind: "admin", me: cachedUser }));
    expect(meCalls()).toBe(2);
  });
});
