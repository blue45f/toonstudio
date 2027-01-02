// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAuthSession, persistSession } from "@/platform/auth-session-bridge";
import { captureStudio3dHandoffAccount, useStudio3dHandoffAccount } from "./studio-3d-handoff-account";

type FakeState = { userId: string | null; authGeneration: number };
type Listener = () => void;

const registry = vi.hoisted(() => {
  let state: FakeState = { userId: null, authGeneration: 0 };
  const listeners = new Set<Listener>();
  let initialized = false;
  const store = {
    getState: () => state,
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState(patch: Partial<FakeState>) {
      state = { ...state, ...patch };
      for (const listener of [...listeners]) listener();
    },
    reset(nextInitialized: boolean, nextState: FakeState) {
      initialized = nextInitialized;
      state = nextState;
      listeners.clear();
    },
  };
  return {
    store,
    getAppStore: () => {
      if (!initialized) throw new Error("App store has not been initialized yet.");
      return store;
    },
    markInitialized: () => {
      initialized = true;
    },
  };
});

vi.mock("@/shared/lib/store-registry", () => ({
  getAppStore: registry.getAppStore,
  registerAppStore: vi.fn(),
}));

vi.mock("@/shared/lib/store", () => {
  registry.markInitialized();
  return { useApp: registry.store };
});

const initialSession = getAuthSession();

describe("studio-3d-handoff-account 지연 store 경계", () => {
  beforeEach(() => {
    registry.store.reset(false, { userId: null, authGeneration: 0 });
    persistSession({ user: { id: "artist" } });
  });

  afterEach(() => {
    persistSession(initialSession);
  });

  it("앱 스토어가 초기화되기 전에는 fail-closed 로 차단하고 즉시 폐기한다", () => {
    const discard = vi.fn();
    const account = captureStudio3dHandoffAccount();
    expect(account.userId).toBeNull();
    expect(account.isCurrent()).toBe(false);
    const stop = account.onChange(discard);
    expect(discard).toHaveBeenCalledTimes(1);
    stop();
  });

  it("마운트 후 앱 스토어를 지연 로드하면 실시간 계정 추적으로 전환한다", async () => {
    registry.store.reset(false, { userId: "artist", authGeneration: 3 });
    const { result } = renderHook(() => useStudio3dHandoffAccount());

    await waitFor(() => {
      expect(result.current.userId).toBe("artist");
      expect(result.current.isCurrent()).toBe(true);
    });

    const previousAccount = result.current;
    const discard = vi.fn();
    const stop = previousAccount.onChange(discard);
    expect(discard).not.toHaveBeenCalled();

    act(() => {
      registry.store.setState({ authGeneration: 4 });
    });
    expect(discard).toHaveBeenCalledTimes(1);
    expect(previousAccount.isCurrent()).toBe(false);
    expect(result.current.isCurrent()).toBe(true);
    stop();
  });
});
