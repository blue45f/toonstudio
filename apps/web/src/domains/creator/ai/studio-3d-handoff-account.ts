import { getAuthSessionRevision, getAuthUserId, subscribeAuthSession } from "@/platform/auth-session-bridge";
import { getAppStore } from "@/shared/lib/store-registry";
import type { AppState, AppStore } from "@/shared/lib/store-types";
import { useEffect, useMemo, useSyncExternalStore } from "react";

type HandoffAppSnapshot = Pick<AppState, "userId" | "authGeneration">;

const UNINITIALIZED_AUTH_GENERATION = -1;
let storeLoadPromise: Promise<AppStore> | null = null;
const storeReadyListeners = new Set<() => void>();

function tryGetAppStore(): AppStore | null {
  try {
    return getAppStore();
  } catch {
    return null;
  }
}

function ensureAppStore(): void {
  if (tryGetAppStore() || storeLoadPromise) return;
  storeLoadPromise = import("@/shared/lib/store")
    .then((mod) => {
      for (const listener of [...storeReadyListeners]) listener();
      return mod.useApp;
    })
    .catch(() => {
      storeLoadPromise = null;
      return null as unknown as AppStore;
    });
}

function readEditorUserId(): string | null {
  return tryGetAppStore()?.getState().userId ?? null;
}

function readEditorAuthGeneration(): number {
  return tryGetAppStore()?.getState().authGeneration ?? UNINITIALIZED_AUTH_GENERATION;
}

function subscribeEditorStore(onStoreChange: () => void): () => void {
  const existing = tryGetAppStore();
  if (existing) return existing.subscribe(onStoreChange);
  let stopStore: (() => void) | null = null;
  const listener = () => {
    const loaded = tryGetAppStore();
    if (loaded && !stopStore) {
      storeReadyListeners.delete(listener);
      stopStore = loaded.subscribe(onStoreChange);
    }
    onStoreChange();
  };
  storeReadyListeners.add(listener);
  return () => {
    storeReadyListeners.delete(listener);
    stopStore?.();
  };
}

/** 원고의 사용자와 보관함의 로그인 상태가 모두 일치하는 동안만 파일을 넘긴다. */
export function captureStudio3dHandoffAccount(
  snapshot?: HandoffAppSnapshot,
  revision = getAuthSessionRevision(),
) {
  const store = tryGetAppStore();
  const resolved = snapshot ?? store?.getState();
  if (!store || !resolved) {
    return {
      userId: resolved?.userId ?? null,
      revision,
      isCurrent: () => false,
      onChange(discard: () => void) {
        discard();
        return () => undefined;
      },
    };
  }
  const activeStore: AppStore = store;
  const { userId, authGeneration } = resolved;
  function isCurrent() {
    const currentStore = tryGetAppStore();
    if (!currentStore) return false;
    const editor = currentStore.getState();
    return editor.userId === userId && editor.authGeneration === authGeneration
      && getAuthUserId() === userId && getAuthSessionRevision() === revision;
  }
  function onChange(discard: () => void) {
    const check = () => { if (!isCurrent()) discard(); };
    const stopEditor = activeStore.subscribe(check);
    const stopSession = subscribeAuthSession(check);
    check();
    return () => { stopEditor(); stopSession(); };
  }
  return { userId, revision, isCurrent, onChange };
}

export function useStudio3dHandoffAccount() {
  const userId = useSyncExternalStore(subscribeEditorStore, readEditorUserId, readEditorUserId);
  const authGeneration = useSyncExternalStore(
    subscribeEditorStore,
    readEditorAuthGeneration,
    readEditorAuthGeneration,
  );
  const revision = useSyncExternalStore(subscribeAuthSession, getAuthSessionRevision, getAuthSessionRevision);
  useEffect(() => {
    ensureAppStore();
  }, []);
  return useMemo(
    () => captureStudio3dHandoffAccount({ userId, authGeneration }, revision),
    [userId, authGeneration, revision],
  );
}
