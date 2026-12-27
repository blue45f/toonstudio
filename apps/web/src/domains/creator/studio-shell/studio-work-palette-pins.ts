import { useCallback, useSyncExternalStore } from "react";

import { normalizeHexColor } from "../color/color-utils";

export const MAX_WORK_PINNED_SWATCHES = 6;

const STORAGE_KEY = "toonstudio:work-palette-pins";
const DEFAULT_WORK_ID = "default-work";
const EMPTY_SWATCHES: readonly string[] = Object.freeze([]);

type PinMutationStatus = "added" | "exists" | "full" | "invalid";

export interface PinWorkSwatchResult {
  readonly colors: readonly string[];
  readonly status: PinMutationStatus;
}

const listeners = new Set<() => void>();
const memoryFallback = new Map<string, readonly string[]>();
const snapshotCache = new Map<string, { readonly raw: string; readonly colors: readonly string[] }>();

let storageListenerAttached = false;

export function normalizeWorkPaletteWorkId(workId?: string | null): string {
  const trimmed = typeof workId === "string" ? workId.trim() : "";
  return trimmed.length > 0 ? trimmed : DEFAULT_WORK_ID;
}

function sanitizeSwatchList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return EMPTY_SWATCHES;
  const unique: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const normalized = normalizeHexColor(item);
    if (!normalized || unique.includes(normalized)) continue;
    unique.push(normalized);
    if (unique.length >= MAX_WORK_PINNED_SWATCHES) break;
  }
  return unique.length > 0 ? Object.freeze(unique) : EMPTY_SWATCHES;
}

function readAllFromStorage(): Record<string, readonly string[]> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const next: Record<string, readonly string[]> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      const sanitized = sanitizeSwatchList(entry);
      if (sanitized.length > 0) next[key] = sanitized;
    }
    return next;
  } catch {
    return null;
  }
}

function persistMap(map: Record<string, readonly string[]>): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

function cacheSnapshot(key: string, colors: readonly string[]): readonly string[] {
  const raw = colors.join(",");
  const existing = snapshotCache.get(key);
  if (existing && existing.raw === raw) return existing.colors;
  const frozen = colors.length > 0 ? Object.freeze([...colors]) : EMPTY_SWATCHES;
  snapshotCache.set(key, { raw, colors: frozen });
  return frozen;
}

function emitChange(): void {
  for (const listener of listeners) listener();
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  snapshotCache.clear();
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!storageListenerAttached && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorageEvent);
    storageListenerAttached = true;
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && storageListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent);
      storageListenerAttached = false;
    }
  };
}

export function readWorkPinnedSwatches(workId?: string | null): readonly string[] {
  const key = normalizeWorkPaletteWorkId(workId);
  const stored = readAllFromStorage();
  if (stored === null) {
    return cacheSnapshot(key, memoryFallback.get(key) ?? EMPTY_SWATCHES);
  }
  const value = stored[key] ?? memoryFallback.get(key) ?? EMPTY_SWATCHES;
  return cacheSnapshot(key, value);
}

function writeWorkSwatches(key: string, nextColors: readonly string[]): readonly string[] {
  const sanitized = sanitizeSwatchList(nextColors);
  const stored = readAllFromStorage();
  if (stored !== null) {
    const nextMap: Record<string, readonly string[]> = { ...stored };
    if (sanitized.length > 0) nextMap[key] = sanitized;
    else delete nextMap[key];
    if (persistMap(nextMap)) memoryFallback.delete(key);
    else memoryFallback.set(key, sanitized);
  } else {
    if (sanitized.length > 0) memoryFallback.set(key, sanitized);
    else memoryFallback.delete(key);
  }
  const cached = cacheSnapshot(key, sanitized);
  emitChange();
  return cached;
}

export function pinWorkSwatch(workId: string | null | undefined, hex: string): PinWorkSwatchResult {
  const key = normalizeWorkPaletteWorkId(workId);
  const current = readWorkPinnedSwatches(key);
  const normalized = normalizeHexColor(hex);
  if (!normalized) return { colors: current, status: "invalid" };
  if (current.includes(normalized)) return { colors: current, status: "exists" };
  if (current.length >= MAX_WORK_PINNED_SWATCHES) return { colors: current, status: "full" };
  return { colors: writeWorkSwatches(key, [...current, normalized]), status: "added" };
}

export function unpinWorkSwatch(workId: string | null | undefined, hex: string): readonly string[] {
  const key = normalizeWorkPaletteWorkId(workId);
  const current = readWorkPinnedSwatches(key);
  const normalized = normalizeHexColor(hex);
  if (!normalized || !current.includes(normalized)) return current;
  return writeWorkSwatches(key, current.filter((color) => color !== normalized));
}

export function useWorkPinnedSwatches(workId?: string | null) {
  const key = normalizeWorkPaletteWorkId(workId);
  const getSnapshot = useCallback(() => readWorkPinnedSwatches(key), [key]);
  const getServerSnapshot = useCallback(() => EMPTY_SWATCHES, []);
  const colors = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const pin = useCallback((hex: string) => pinWorkSwatch(key, hex), [key]);
  const unpin = useCallback((hex: string) => unpinWorkSwatch(key, hex), [key]);
  return { workId: key, colors, pin, unpin };
}
