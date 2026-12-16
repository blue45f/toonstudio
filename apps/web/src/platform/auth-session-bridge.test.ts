// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAuthSession,
  registerAuthSessionBridge,
  subscribeAuthSession,
  type AuthBridgeSession,
  type AuthSessionBridgeHandlers,
} from "./auth-session-bridge";

function createHandlers(
  initialSession: AuthBridgeSession,
  options: { readonly notifyOnSubscribe?: boolean; readonly expireOnRead?: boolean } = {},
) {
  let current = initialSession;
  let revision = 0;
  const sessionListeners = new Set<(session: AuthBridgeSession) => void>();
  const syncListeners = new Set<(reason: "startup" | "focus" | "unauthorized" | "manual") => void>();
  const handlers: AuthSessionBridgeHandlers = {
    getAuthSession: () => {
      if (options.expireOnRead && current !== null) {
        current = null;
        revision += 1;
        for (const fn of sessionListeners) fn(null);
      }
      return current;
    },
    getAuthSessionRevision: () => revision,
    getAuthUserId: () => current?.user.id ?? null,
    persistSession: (next) => {
      current = next;
      revision += 1;
      for (const fn of sessionListeners) fn(current);
    },
    mergeCurrentSessionProfile: () => current,
    handleUnauthorizedSession: () => {
      current = null;
      revision += 1;
      for (const fn of sessionListeners) fn(null);
      for (const fn of syncListeners) fn("unauthorized");
    },
    subscribeSessionListeners: (fn) => {
      sessionListeners.add(fn);
      if (options.notifyOnSubscribe) fn(current);
      return () => sessionListeners.delete(fn);
    },
    subscribeSessionSyncRequests: (fn) => {
      syncListeners.add(fn);
      return () => syncListeners.delete(fn);
    },
  };
  return { handlers, setSession: (next: AuthBridgeSession) => { current = next; } };
}

describe("auth-session-bridge", () => {
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  it("notifies existing subscribers with the live snapshot when the bridge registers late", () => {
    const received: AuthBridgeSession[] = [];
    const unsubscribe = subscribeAuthSession((session) => received.push(session));
    cleanups.push(unsubscribe);

    const activeSession: AuthBridgeSession = { user: { id: "user-late-sync", name: "작가" }, token: null };
    const { handlers } = createHandlers(activeSession);
    cleanups.push(registerAuthSessionBridge(handlers));

    expect(received).toEqual([activeSession]);
    expect(getAuthSession()).toEqual(activeSession);
  });

  it("deduplicates initial notifications when subscribe or expiry read already emitted", () => {
    const onSubscribeListener = vi.fn();
    cleanups.push(subscribeAuthSession(onSubscribeListener));

    const eager = createHandlers(
      { user: { id: "eager-user" }, token: null },
      { notifyOnSubscribe: true },
    );
    const detachEager = registerAuthSessionBridge(eager.handlers);
    cleanups.push(detachEager);
    expect(onSubscribeListener).toHaveBeenCalledTimes(1);
    expect(onSubscribeListener).toHaveBeenCalledWith({ user: { id: "eager-user" }, token: null });
    detachEager();

    onSubscribeListener.mockClear();
    const expiring = createHandlers(
      { user: { id: "expired-user" }, token: null },
      { expireOnRead: true },
    );
    cleanups.push(registerAuthSessionBridge(expiring.handlers));
    expect(onSubscribeListener).toHaveBeenCalledTimes(1);
    expect(onSubscribeListener).toHaveBeenCalledWith(null);
  });

  it("syncs me-client when me-client imports before auth-session-state with a stored session", async () => {
    vi.resetModules();
    const apiGet = vi.fn().mockResolvedValue({
      profile: {
        id: "stored-user",
        name: "저장된 작가",
        image: null,
        avatar: null,
        email: "stored@example.test",
        bio: null,
      },
    });
    vi.doMock("@/platform/api", () => ({
      api: { get: apiGet, patch: vi.fn(), delete: vi.fn() },
      toApiError: async (err: unknown) => (err instanceof Error ? err : new Error("실패")),
    }));

    const storageMod = await import("@/domains/auth/public/session/auth-session-storage");
    storageMod.persistClientSession({ user: { id: "stored-user", name: "저장된 작가", role: "creator" }, token: null });

    try {
      const meClient = await import("./me-client");
      const authState = await import("@/domains/auth/public/session/auth-session-state");

      await meClient.getMyProfile();
      expect(meClient.getCachedMyProfile()?.id).toBe("stored-user");

      authState.persistSession(null);
      expect(meClient.getCachedMyProfile()).toBeNull();
    } finally {
      storageMod.persistClientSession(null);
      vi.doUnmock("@/platform/api");
      vi.resetModules();
    }
  });

  it("stops notifying remaining listeners safely if a listener unsubscribes or replaces the bridge", () => {
    const second = vi.fn();
    let unsubSecond: () => void = () => undefined;
    const unsubFirst = subscribeAuthSession(() => {
      unsubSecond();
    });
    unsubSecond = subscribeAuthSession(second);
    cleanups.push(unsubFirst, unsubSecond);

    const { handlers } = createHandlers({ user: { id: "reentrant" }, token: null });
    cleanups.push(registerAuthSessionBridge(handlers));
    expect(second).not.toHaveBeenCalled();

    const third = vi.fn();
    const replacement = createHandlers({ user: { id: "replacement" }, token: null });
    let unsubReplace: () => void = () => undefined;
    unsubReplace = subscribeAuthSession(() => {
      unsubReplace();
      cleanups.push(registerAuthSessionBridge(replacement.handlers));
    });
    const unsubThird = subscribeAuthSession(third);
    cleanups.push(unsubReplace, unsubThird);

    const initial = createHandlers({ user: { id: "initial" }, token: null });
    cleanups.push(registerAuthSessionBridge(initial.handlers));
    expect(third).toHaveBeenCalledTimes(1);
    expect(third).toHaveBeenCalledWith({ user: { id: "replacement" }, token: null });
  });
});
