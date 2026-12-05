const STORAGE_KEY = "toonstudio:color-history-scope:v1";

export type StudioColorHistoryScope = "global" | "document";

export function normalizeStudioColorHistoryScope(value: unknown): StudioColorHistoryScope {
  return value === "document" ? "document" : "global";
}

/** 작품 기록이 없으면 계정 공용 기록으로 남긴다. */
export function studioRecentColorOwnerScope(input: {
  readonly workspaceScope: string;
  readonly scope: StudioColorHistoryScope;
  readonly workId: string | null | undefined;
}): string {
  if (input.scope === "document" && input.workId) {
    return `${input.workspaceScope}:work:${input.workId}`;
  }
  return input.workspaceScope;
}

let scope: StudioColorHistoryScope | null = null;
const listeners = new Set<() => void>();

function readStoredScope(): StudioColorHistoryScope {
  try {
    return normalizeStudioColorHistoryScope(globalThis.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return "global";
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function readStudioColorHistoryScope(): StudioColorHistoryScope {
  scope ??= readStoredScope();
  return scope;
}

export function setStudioColorHistoryScope(next: StudioColorHistoryScope): void {
  const normalized = normalizeStudioColorHistoryScope(next);
  if (readStudioColorHistoryScope() === normalized) return;
  scope = normalized;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, normalized);
  } catch {
    // 저장소가 막혀도 이번 화면의 기록 범위는 바꾼다.
  }
  notify();
}

export function subscribeStudioColorHistoryScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetStudioColorHistoryScopeForTests(): void {
  scope = "global";
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // 테스트 환경에 저장소가 없어도 메모리 값은 초기화한다.
  }
  notify();
}
