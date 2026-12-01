/**
 * 브라우저 Web Storage를 사용하지 않는 유계(maxEntries <= 100) 인메모리 LRU
 * 스크롤 · 필터 상태 복원 저장소.
 *
 * 뒤로가기 복원 시 정확한 유한 `scrollY >= 0`과 필터 상태를 안전하게 복구하며,
 * 입력/출력 객체를 동결·복제해 외부 변이로 인한 오염을 방지한다.
 */

import { normalizeTransitionPath } from "./view-transition-policy";

export const SCROLL_RESTORATION_MAX_ENTRIES_CAP = 100;
const MAX_FILTER_KEYS = 24;
const MAX_FILTER_TEXT_LENGTH = 120;

export interface RouteRestorationSnapshot {
  readonly routeKey: string;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly filters: Readonly<Record<string, string>>;
  readonly activeSubRouteId: string | null;
  readonly updatedAtMs: number;
}

export interface RouteRestorationSaveInput {
  readonly scrollX?: number;
  readonly scrollY: number;
  readonly filters?: Readonly<Record<string, string>>;
  readonly activeSubRouteId?: string | null;
  readonly updatedAtMs?: number;
}

export interface RouteScrollRestorationStore {
  readonly maxEntries: number;
  readonly save: (routeKey: string, input: RouteRestorationSaveInput) => RouteRestorationSnapshot;
  readonly restore: (routeKey: string) => RouteRestorationSnapshot | null;
  readonly peek: (routeKey: string) => RouteRestorationSnapshot | null;
  readonly delete: (routeKey: string) => boolean;
  readonly clear: () => void;
  readonly size: () => number;
  readonly keys: () => readonly string[];
}

function sanitizeScrollCoordinate(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function sanitizeFilters(
  raw: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> {
  if (!raw) return Object.freeze({});
  const next: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_FILTER_KEYS) break;
    const cleanKey = key.trim().slice(0, MAX_FILTER_TEXT_LENGTH);
    if (!cleanKey) continue;
    next[cleanKey] = String(value).slice(0, MAX_FILTER_TEXT_LENGTH);
    count += 1;
  }
  return Object.freeze(next);
}

/**
 * 유계(maxEntries <= 100) 인메모리 Map 기반 LRU 스크롤·필터 복원 저장소를 생성한다.
 */
export function createRouteScrollRestorationStore(options?: {
  readonly maxEntries?: number;
}): RouteScrollRestorationStore {
  const requested = options?.maxEntries ?? SCROLL_RESTORATION_MAX_ENTRIES_CAP;
  const maxEntries = Number.isFinite(requested)
    ? Math.max(1, Math.min(SCROLL_RESTORATION_MAX_ENTRIES_CAP, Math.floor(requested)))
    : SCROLL_RESTORATION_MAX_ENTRIES_CAP;

  const entries = new Map<string, RouteRestorationSnapshot>();
  const normalizeKey = (rawKey: string): string => normalizeTransitionPath(rawKey).full;

  const cloneSnapshot = (snapshot: RouteRestorationSnapshot): RouteRestorationSnapshot =>
    Object.freeze({
      ...snapshot,
      filters: Object.freeze({ ...snapshot.filters }),
    });

  return {
    maxEntries,
    save(rawKey, input) {
      const routeKey = normalizeKey(rawKey);
      const snapshot: RouteRestorationSnapshot = Object.freeze({
        routeKey,
        scrollX: sanitizeScrollCoordinate(input.scrollX),
        scrollY: sanitizeScrollCoordinate(input.scrollY),
        filters: sanitizeFilters(input.filters),
        activeSubRouteId: input.activeSubRouteId ?? null,
        updatedAtMs:
          typeof input.updatedAtMs === "number" && Number.isFinite(input.updatedAtMs)
            ? input.updatedAtMs
            : Date.now(),
      });

      if (entries.has(routeKey)) {
        entries.delete(routeKey);
      }
      entries.set(routeKey, snapshot);

      while (entries.size > maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        entries.delete(oldestKey);
      }

      return cloneSnapshot(snapshot);
    },
    restore(rawKey) {
      const routeKey = normalizeKey(rawKey);
      const found = entries.get(routeKey);
      if (!found) return null;
      entries.delete(routeKey);
      entries.set(routeKey, found);
      return cloneSnapshot(found);
    },
    peek(rawKey) {
      const routeKey = normalizeKey(rawKey);
      const found = entries.get(routeKey);
      return found ? cloneSnapshot(found) : null;
    },
    delete(rawKey) {
      return entries.delete(normalizeKey(rawKey));
    },
    clear() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
    keys() {
      return [...entries.keys()];
    },
  };
}
