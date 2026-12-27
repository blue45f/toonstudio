import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";

export const GLOBAL_NOTICE_PRIORITY = {
  pwaOffline: 105,
  offline: 100,
  connectionError: 95,
  importantTask: 60,
  betaRequested: 35,
  betaFirstVisit: 30,
  motionGuide: 20,
} as const;

export type GlobalNoticeStorageScope = "session" | "local" | "memory";

export interface GlobalNoticeEntry {
  readonly id: string;
  readonly priority: number;
  readonly order: number;
}

export interface GlobalNoticeDismissOptions {
  readonly scope?: GlobalNoticeStorageScope;
  readonly revision?: string;
}

export interface GlobalNoticeBudgetSnapshot {
  readonly entries: readonly GlobalNoticeEntry[];
  readonly winner: GlobalNoticeEntry | null;
  readonly dismissalVersion: number;
}

const STORAGE_KEY_PREFIX = "toonstudio:notice-dismissed:";
const DEFAULT_REVISION = "1";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const activeEntries = new Map<string, GlobalNoticeEntry>();
const externalIds = new Set<string>();
const memoryDismissals = new Map<string, string>();
const listeners = new Set<() => void>();
let registrationSequence = 0;
let dismissalVersion = 0;

const EMPTY_SNAPSHOT: GlobalNoticeBudgetSnapshot = {
  entries: [],
  winner: null,
  dismissalVersion: 0,
};

let currentSnapshot: GlobalNoticeBudgetSnapshot = EMPTY_SNAPSHOT;

/**
 * 등록된 전역 안내 중 가장 우선순위가 높고 먼저 등록된 단일 항목을 반환한다.
 * 동점이면 먼저 등록된 항목이 자리를 유지해 화면 깜빡임을 막는다.
 */
export function selectGlobalNoticeWinner(
  entries: readonly GlobalNoticeEntry[],
): GlobalNoticeEntry | null {
  let winner: GlobalNoticeEntry | null = null;
  for (const entry of entries) {
    if (
      winner === null
      || entry.priority > winner.priority
      || (entry.priority === winner.priority && entry.order < winner.order)
    ) {
      winner = entry;
    }
  }
  return winner;
}

function rebuildSnapshot(): void {
  const entries = [...activeEntries.values()];
  currentSnapshot = {
    entries,
    winner: selectGlobalNoticeWinner(entries),
    dismissalVersion,
  };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): GlobalNoticeBudgetSnapshot {
  return currentSnapshot;
}

function getServerSnapshot(): GlobalNoticeBudgetSnapshot {
  return EMPTY_SNAPSHOT;
}

function resolveBrowserStorage(scope: GlobalNoticeStorageScope): Storage | null {
  if (scope === "memory" || typeof window === "undefined") return null;
  try {
    return scope === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function storageName(key: string): string {
  return `${STORAGE_KEY_PREFIX}${key}`;
}

export function isGlobalNoticeDismissed(
  key: string,
  options: GlobalNoticeDismissOptions = {},
): boolean {
  const scope = options.scope ?? "session";
  const revision = options.revision ?? DEFAULT_REVISION;
  const fullKey = storageName(key);
  const storage = resolveBrowserStorage(scope);
  if (storage) {
    try {
      const stored = storage.getItem(fullKey);
      if (stored !== null) return stored === revision;
    } catch {
      // Storage may be blocked in restricted contexts; fall back to memory map.
    }
  }
  return memoryDismissals.get(`${scope}:${fullKey}`) === revision;
}

export function dismissGlobalNotice(
  key: string,
  options: GlobalNoticeDismissOptions = {},
): void {
  const scope = options.scope ?? "session";
  const revision = options.revision ?? DEFAULT_REVISION;
  const fullKey = storageName(key);
  memoryDismissals.set(`${scope}:${fullKey}`, revision);
  const storage = resolveBrowserStorage(scope);
  if (storage) {
    try {
      storage.setItem(fullKey, revision);
    } catch {
      // Storage quota/security failures still keep the dismissal for this visit.
    }
  }
  dismissalVersion += 1;
  rebuildSnapshot();
}

export function clearGlobalNoticeDismissal(
  key: string,
  options: GlobalNoticeDismissOptions = {},
): void {
  const scope = options.scope ?? "session";
  const fullKey = storageName(key);
  const memoryKey = `${scope}:${fullKey}`;
  const hadMemory = memoryDismissals.delete(memoryKey);
  let hadStorage = false;
  const storage = resolveBrowserStorage(scope);
  if (storage) {
    try {
      if (storage.getItem(fullKey) !== null) {
        hadStorage = true;
        storage.removeItem(fullKey);
      }
    } catch {
      // Ignore unavailable storage during cleanup.
    }
  }
  if (hadMemory || hadStorage) {
    dismissalVersion += 1;
    rebuildSnapshot();
  }
}

export function registerGlobalNotice(id: string, priority: number): () => void {
  const existing = activeEntries.get(id);
  const order = existing ? existing.order : (registrationSequence += 1);
  if (!existing || existing.priority !== priority) {
    activeEntries.set(id, { id, priority, order });
    rebuildSnapshot();
  }
  return () => {
    const current = activeEntries.get(id);
    if (!current || current.order !== order) return;
    activeEntries.delete(id);
    rebuildSnapshot();
  };
}

export function syncExternalGlobalNotices(
  records: ReadonlyArray<{ readonly id: string; readonly priority: number }>,
): void {
  const nextMap = new Map<string, number>();
  for (const record of records) {
    const prev = nextMap.get(record.id);
    if (prev === undefined || record.priority > prev) {
      nextMap.set(record.id, record.priority);
    }
  }
  let changed = false;
  for (const oldId of externalIds) {
    if (!nextMap.has(oldId)) {
      externalIds.delete(oldId);
      if (activeEntries.delete(oldId)) changed = true;
    }
  }
  for (const [id, priority] of nextMap) {
    externalIds.add(id);
    const existing = activeEntries.get(id);
    if (!existing || existing.priority !== priority) {
      const order = existing ? existing.order : (registrationSequence += 1);
      activeEntries.set(id, { id, priority, order });
      changed = true;
    }
  }
  if (changed) rebuildSnapshot();
}

export interface UseGlobalNoticeBudgetOptions {
  readonly id: string;
  readonly priority: number;
  readonly active: boolean;
  readonly storageKey?: string;
  readonly storageScope?: GlobalNoticeStorageScope;
  readonly revision?: string;
}

export interface UseGlobalNoticeBudgetResult {
  readonly isWinner: boolean;
  readonly yieldedByHigherPriority: boolean;
  readonly winnerId: string | null;
  readonly dismissed: boolean;
  readonly dismiss: () => void;
  readonly clearDismissal: () => void;
}

/**
 * 전역 안내 배너·알림을 단일 상한 예산에 등록하고 현재 표시 권한과 닫기 기억을 돌려준다.
 * 화면에 더 높은 우선순위의 안내가 있으면 양보하고, 그 안내가 내려가면 자동으로 이어받는다.
 */
export function useGlobalNoticeBudget({
  id,
  priority,
  active,
  storageKey,
  storageScope = "session",
  revision,
}: UseGlobalNoticeBudgetOptions): UseGlobalNoticeBudgetResult {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const dismissed = storageKey
    ? isGlobalNoticeDismissed(storageKey, { scope: storageScope, revision })
    : false;
  const effectiveActive = active && !dismissed;

  useIsomorphicLayoutEffect(() => {
    if (!effectiveActive) return undefined;
    return registerGlobalNotice(id, priority);
  }, [effectiveActive, id, priority]);

  const dismiss = useCallback(() => {
    if (!storageKey) return;
    dismissGlobalNotice(storageKey, { scope: storageScope, revision });
  }, [revision, storageKey, storageScope]);

  const clearDismissal = useCallback(() => {
    if (!storageKey) return;
    clearGlobalNoticeDismissal(storageKey, { scope: storageScope, revision });
  }, [revision, storageKey, storageScope]);

  const winner = snapshot.winner;
  const yieldedByHigherPriority =
    effectiveActive && winner !== null && winner.id !== id && winner.priority > priority;
  const isWinner =
    effectiveActive
    && (
      winner === null
      || winner.id === id
      || priority > winner.priority
    );

  return {
    isWinner,
    yieldedByHigherPriority,
    winnerId: winner?.id ?? null,
    dismissed,
    dismiss,
    clearDismissal,
  };
}

/** 시험 전용: 모듈 상태와 메모리 닫기 기록을 초기화한다. */
export function resetGlobalNoticeBudgetForTest(): void {
  activeEntries.clear();
  externalIds.clear();
  memoryDismissals.clear();
  registrationSequence = 0;
  dismissalVersion = 0;
  currentSnapshot = EMPTY_SNAPSHOT;
  for (const listener of listeners) listener();
}
