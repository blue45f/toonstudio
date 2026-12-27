import { useSyncExternalStore } from "react";

export type StudioUiExperienceLevel = "simple" | "expert";

const STORAGE_KEY = "toonstudio-ui-experience-level";
const DEFAULT_LEVEL: StudioUiExperienceLevel = "simple";

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

const listeners = new Set<() => void>();
let memoryFallbackLevel: StudioUiExperienceLevel = DEFAULT_LEVEL;
let usingMemoryFallback = false;
let storageEventAttached = false;

function isStudioUiExperienceLevel(value: unknown): value is StudioUiExperienceLevel {
  return value === "simple" || value === "expert";
}

function normalizeLevel(value: unknown): StudioUiExperienceLevel {
  return isStudioUiExperienceLevel(value) ? value : DEFAULT_LEVEL;
}

function readLevel(storage: ReadableStorage | null | undefined): StudioUiExperienceLevel {
  if (!storage) return DEFAULT_LEVEL;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LEVEL;
    if (isStudioUiExperienceLevel(raw)) return raw;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") return normalizeLevel(parsed);
    if (parsed && typeof parsed === "object" && "level" in parsed) {
      return normalizeLevel((parsed as { readonly level?: unknown }).level);
    }
    return DEFAULT_LEVEL;
  } catch {
    return DEFAULT_LEVEL;
  }
}

function writeLevel(
  level: StudioUiExperienceLevel,
  storage: WritableStorage | null | undefined,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, normalizeLevel(level));
    return true;
  } catch {
    return false;
  }
}

function browserLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function emit(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // 구독자 오류를 격리해 다른 화면의 밀도 동기화를 막지 않는다.
    }
  }
}

function handleCrossTabStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  const storage = browserLocalStorage();
  if (storage) {
    memoryFallbackLevel = readLevel(storage);
    usingMemoryFallback = false;
  } else {
    memoryFallbackLevel = DEFAULT_LEVEL;
    usingMemoryFallback = true;
  }
  emit();
}

function ensureStorageSubscription(): void {
  if (storageEventAttached || typeof window === "undefined") return;
  window.addEventListener("storage", handleCrossTabStorage);
  storageEventAttached = true;
}

function releaseStorageSubscriptionIfIdle(): void {
  if (!storageEventAttached || listeners.size > 0 || typeof window === "undefined") return;
  window.removeEventListener("storage", handleCrossTabStorage);
  storageEventAttached = false;
}

function getSnapshot(): StudioUiExperienceLevel {
  if (usingMemoryFallback) return memoryFallbackLevel;
  const storage = browserLocalStorage();
  if (!storage) return memoryFallbackLevel;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LEVEL;
    return readLevel(storage);
  } catch {
    return memoryFallbackLevel;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  ensureStorageSubscription();
  return () => {
    listeners.delete(listener);
    releaseStorageSubscriptionIfIdle();
  };
}

/** 전 페이지 표시 밀도(간편 · 전문가)를 갱신하고 가능한 경우 localStorage에 저장한다. */
export function setStudioUiExperienceLevel(
  level: StudioUiExperienceLevel,
): StudioUiExperienceLevel {
  const normalized = normalizeLevel(level);
  memoryFallbackLevel = normalized;
  usingMemoryFallback = !writeLevel(normalized, browserLocalStorage());
  emit();
  return normalized;
}

/** 전 페이지에서 공유하는 간편(기본) ↔ 전문가 표시 밀도 상태를 구독한다. */
export function useStudioUiExperienceLevel() {
  const level = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => DEFAULT_LEVEL,
  );
  return {
    level,
    isSimple: level === "simple",
    isExpert: level === "expert",
    setLevel: setStudioUiExperienceLevel,
    toggle: () => setStudioUiExperienceLevel(level === "simple" ? "expert" : "simple"),
  } as const;
}
