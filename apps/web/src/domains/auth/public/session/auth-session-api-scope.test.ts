import { afterEach, describe, expect, it, vi } from "vitest";

import { api, apiFetch } from "@/platform/api";
import {
  getAuthSession,
  getAuthSessionRevision,
  persistSession,
  subscribeSessionSyncRequests,
} from "./auth-session-state";

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => { throw new Error("대기 객체 초기화 전 호출"); };
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function unauthorized() {
  return new Response(JSON.stringify({ message: "로그인이 필요해요." }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

const transports = [
  { name: "ky", request: (path: string) => api.raw(path, { throwHttpErrors: false }) },
  { name: "apiFetch", request: (path: string) => apiFetch(path) },
];

describe.each(transports)("$name 인증 세대 경계", ({ request }) => {
  const originalFetch = globalThis.fetch;
  const subscriptions: (() => void)[] = [];

  afterEach(() => {
    subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
    globalThis.fetch = originalFetch;
    persistSession(null);
    vi.restoreAllMocks();
  });

  function observeSyncRequests() {
    const reasons: string[] = [];
    subscriptions.push(subscribeSessionSyncRequests((reason) => reasons.push(reason)));
    return reasons;
  }

  function holdResponse() {
    const started = deferred<void>();
    const response = deferred<Response>();
    globalThis.fetch = vi.fn(() => {
      started.resolve();
      return response.promise;
    });
    return { started: started.promise, complete: response.resolve };
  }

  it("A 요청의 늦은 401은 새 B 로그인과 응답의 401 상태를 모두 보존한다", async () => {
    persistSession({ user: { id: "creator-a" }, token: null });
    const reasons = observeSyncRequests();
    const held = holdResponse();
    const pending = request("/api/protected-before-account-switch");
    await held.started;

    persistSession({ user: { id: "creator-b" }, token: null });
    const revision = getAuthSessionRevision();
    held.complete(unauthorized());

    expect((await pending).status).toBe(401);
    expect(getAuthSession()?.user.id).toBe("creator-b");
    expect(getAuthSessionRevision()).toBe(revision);
    expect(reasons).toEqual([]);
  });

  it("같은 A가 다시 로그인해도 이전 세대의 401은 새 세션을 지우지 않는다", async () => {
    persistSession({ user: { id: "creator-a" }, token: null });
    const reasons = observeSyncRequests();
    const held = holdResponse();
    const pending = request("/api/protected-before-relogin");
    await held.started;

    persistSession(null);
    persistSession({ user: { id: "creator-a" }, token: null });
    const revision = getAuthSessionRevision();
    held.complete(unauthorized());

    expect((await pending).status).toBe(401);
    expect(getAuthSession()?.user.id).toBe("creator-a");
    expect(getAuthSessionRevision()).toBe(revision);
    expect(reasons).toEqual([]);
  });

  it("현재 세대의 보호 API 401은 기존대로 로그아웃과 서버 재확인을 요청한다", async () => {
    persistSession({ user: { id: "creator-a" }, token: null });
    const reasons = observeSyncRequests();
    globalThis.fetch = vi.fn(async () => unauthorized());

    expect((await request("/api/protected-current-session")).status).toBe(401);
    expect(getAuthSession()).toBeNull();
    expect(reasons).toEqual(["unauthorized"]);
  });

  it("현재 B의 401만 세션을 종료하고 뒤늦은 A의 응답은 다시 로그아웃하지 않는다", async () => {
    persistSession({ user: { id: "creator-a" }, token: null });
    const reasons = observeSyncRequests();
    const held = holdResponse();
    const pendingA = request("/api/protected-old-a");
    await held.started;

    persistSession({ user: { id: "creator-b" }, token: null });
    globalThis.fetch = vi.fn(async () => unauthorized());
    expect((await request("/api/protected-current-b")).status).toBe(401);
    expect(getAuthSession()).toBeNull();
    const revision = getAuthSessionRevision();
    held.complete(unauthorized());

    expect((await pendingA).status).toBe(401);
    expect(getAuthSessionRevision()).toBe(revision);
    expect(reasons).toEqual(["unauthorized"]);
  });

  it("로그인 자격 증명 오류는 현재 세대여도 기존 세션을 무효화하지 않는다", async () => {
    persistSession({ user: { id: "creator-a" }, token: null });
    const reasons = observeSyncRequests();
    globalThis.fetch = vi.fn(async () => unauthorized());

    expect((await request("/api/auth/login")).status).toBe(401);
    expect(getAuthSession()?.user.id).toBe("creator-a");
    expect(reasons).toEqual([]);
  });
});

it("Ky 호출자가 같은 context를 재사용해도 동시 요청의 인증 세대는 분리된다", async () => {
  const originalFetch = globalThis.fetch;
  const started = deferred<void>();
  const response = deferred<Response>();
  const context = { purpose: "shared-caller-context" };
  try {
    persistSession({ user: { id: "creator-a" }, token: null });
    globalThis.fetch = vi.fn(() => { started.resolve(); return response.promise; });
    const pendingA = api.raw("/api/context-a", { context, throwHttpErrors: false });
    await started.promise;

    persistSession({ user: { id: "creator-b" }, token: null });
    globalThis.fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await api.raw("/api/context-b", { context });
    const revision = getAuthSessionRevision();
    response.resolve(unauthorized());

    expect((await pendingA).status).toBe(401);
    expect(getAuthSession()?.user.id).toBe("creator-b");
    expect(getAuthSessionRevision()).toBe(revision);
    expect(context).toEqual({ purpose: "shared-caller-context" });
  } finally {
    globalThis.fetch = originalFetch;
    persistSession(null);
    vi.restoreAllMocks();
  }
});
