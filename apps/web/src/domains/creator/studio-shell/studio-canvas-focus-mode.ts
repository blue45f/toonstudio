import { useLayoutEffect, useSyncExternalStore } from "react";

import type { StudioDocumentWorkspaceId } from "../project/document-workspace";

export type StudioCanvasFocusMode = "focus" | "full-tools";

export const STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY = "toonstudio-studio-canvas-focus-mode";
export const DEFAULT_STUDIO_CANVAS_FOCUS_MODE: StudioCanvasFocusMode = "focus";

/**
 * 집중 캔버스 단일 44px 상단 바의 핵심 동작 6종(순서 고정).
 * 이 외 보조 도구와 패널은 '모든 도구 보기' 전환 뒤에 둔다.
 */
export const STUDIO_CANVAS_FOCUS_CORE_ACTIONS = [
  "pen",
  "eraser",
  "bubble",
  "undo",
  "save-status",
  "export",
] as const;

export type StudioCanvasFocusCoreActionId =
  (typeof STUDIO_CANVAS_FOCUS_CORE_ACTIONS)[number];

const STUDIO_2D_FOCUS_WORKSPACES: ReadonlySet<StudioDocumentWorkspaceId> = new Set([
  "draw",
  "comic",
  "image",
  "design",
  "slides",
  "storyboard",
  "whiteboard",
]);

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

const listeners = new Set<() => void>();
let memoryFallbackMode: StudioCanvasFocusMode = DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
let storageEventAttached = false;

function isStudioCanvasFocusMode(value: unknown): value is StudioCanvasFocusMode {
  return value === "focus" || value === "full-tools";
}

export function normalizeStudioCanvasFocusMode(value: unknown): StudioCanvasFocusMode {
  return isStudioCanvasFocusMode(value) ? value : DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
}

export function readStudioCanvasFocusMode(
  storage: ReadableStorage | null | undefined,
): StudioCanvasFocusMode {
  if (!storage) return DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
  try {
    const raw = storage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
    if (isStudioCanvasFocusMode(raw)) return raw;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") return normalizeStudioCanvasFocusMode(parsed);
    if (parsed && typeof parsed === "object" && "mode" in parsed) {
      return normalizeStudioCanvasFocusMode((parsed as { readonly mode?: unknown }).mode);
    }
    return DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
  } catch {
    return DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
  }
}

export function writeStudioCanvasFocusMode(
  mode: StudioCanvasFocusMode,
  storage: WritableStorage | null | undefined,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY, normalizeStudioCanvasFocusMode(mode));
    return true;
  } catch {
    return false;
  }
}

/** 2D 캔버스·원고 작업공간에서만 집중 캔버스 기본 모드를 적용한다(3D·오디오 제외). */
export function isStudio2dCanvasFocusWorkspace(
  workspace: StudioDocumentWorkspaceId | null | undefined,
): boolean {
  if (!workspace) return true;
  return STUDIO_2D_FOCUS_WORKSPACES.has(workspace);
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
      // 구독자 오류를 격리해 다른 크롬 구독 갱신을 막지 않는다.
    }
  }
}

function handleCrossTabStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY) return;
  const storage = browserLocalStorage();
  memoryFallbackMode = storage
    ? readStudioCanvasFocusMode(storage)
    : DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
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

function getStudioCanvasFocusModeSnapshot(): StudioCanvasFocusMode {
  const storage = browserLocalStorage();
  if (!storage) return memoryFallbackMode;
  try {
    const raw = storage.getItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_CANVAS_FOCUS_MODE;
    return readStudioCanvasFocusMode(storage);
  } catch {
    return memoryFallbackMode;
  }
}

function subscribeStudioCanvasFocusMode(listener: () => void): () => void {
  listeners.add(listener);
  ensureStorageSubscription();
  return () => {
    listeners.delete(listener);
    releaseStorageSubscriptionIfIdle();
  };
}

export function setStudioCanvasFocusMode(mode: StudioCanvasFocusMode): StudioCanvasFocusMode {
  const normalized = normalizeStudioCanvasFocusMode(mode);
  memoryFallbackMode = normalized;
  writeStudioCanvasFocusMode(normalized, browserLocalStorage());
  emit();
  return normalized;
}

export function useStudioCanvasFocusMode() {
  const mode = useSyncExternalStore(
    subscribeStudioCanvasFocusMode,
    getStudioCanvasFocusModeSnapshot,
    () => DEFAULT_STUDIO_CANVAS_FOCUS_MODE,
  );
  return {
    mode,
    isFocusMode: mode === "focus",
    setMode: setStudioCanvasFocusMode,
    toggle: () => setStudioCanvasFocusMode(mode === "focus" ? "full-tools" : "focus"),
  } as const;
}

const menubarOwnerListeners = new Set<() => void>();
let menubarOwnerCount = 0;

export function hasMenubarFocusBarOwner(): boolean {
  return menubarOwnerCount > 0;
}

export function subscribeMenubarFocusBarOwner(listener: () => void): () => void {
  menubarOwnerListeners.add(listener);
  return () => {
    menubarOwnerListeners.delete(listener);
  };
}

function emitMenubarFocusBarOwners(): void {
  for (const listener of menubarOwnerListeners) {
    try {
      listener();
    } catch {
      // 구독자 오류를 격리해 다른 크롬 구독 갱신을 막지 않는다.
    }
  }
}

/** 데스크톱 메뉴바가 집중 캔버스 바를 직접 소유해 그릴 때 부유 호스트의 중복 바를 숨긴다. */
export function useStudioMenubarFocusBarOwnership(active: boolean): void {
  useLayoutEffect(() => {
    if (!active) return undefined;
    const prev = menubarOwnerCount;
    menubarOwnerCount += 1;
    if (prev === 0) emitMenubarFocusBarOwners();
    return () => {
      menubarOwnerCount = Math.max(0, menubarOwnerCount - 1);
      if (menubarOwnerCount === 0) emitMenubarFocusBarOwners();
    };
  }, [active]);
}
