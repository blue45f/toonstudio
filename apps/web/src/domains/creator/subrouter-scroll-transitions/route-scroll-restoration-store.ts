/**
 * 브라우저 Web Storage를 사용하지 않는 유계(maxEntries <= 100) 인메모리 LRU
 * 스크롤 · 필터 상태 복원 저장소.
 *
 * - `locationKey`와 정규화 경로, 정렬된 쿼리 파라미터로 키를 구성해
 *   `?a=1&b=2`와 `?b=2&a=1`을 동일하게 정규화하고 복수 히스토리 항목을 구분한다(P2-12).
 * - 필터 맵은 `Object.create(null)` 위에 생성하고 `__proto__`, `constructor`, `prototype` 키를 차단한다(P2-13).
 */

import { normalizeTransitionPath } from "./view-transition-policy";

export const SCROLL_RESTORATION_MAX_ENTRIES_CAP = 100;
const MAX_FILTER_KEYS = 24;
const MAX_FILTER_TEXT_LENGTH = 120;
const MAX_LOCATION_KEY_LENGTH = 64;

const FORBIDDEN_FILTER_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface RouteRestorationSnapshot {
  readonly routeKey: string;
  readonly locationKey: string | null;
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
  readonly locationKey?: string | null;
  readonly updatedAtMs?: number;
}

export interface RouteRestorationLookupOptions {
  readonly locationKey?: string | null;
}

export interface RouteScrollRestorationStore {
  readonly maxEntries: number;
  readonly save: (routeKey: string, input: RouteRestorationSaveInput) => RouteRestorationSnapshot;
  readonly restore: (
    routeKey: string,
    options?: RouteRestorationLookupOptions,
  ) => RouteRestorationSnapshot | null;
  readonly peek: (
    routeKey: string,
    options?: RouteRestorationLookupOptions,
  ) => RouteRestorationSnapshot | null;
  readonly delete: (routeKey: string, options?: RouteRestorationLookupOptions) => boolean;
  readonly clear: () => void;
  readonly size: () => number;
  readonly keys: () => readonly string[];
}

function sanitizeScrollCoordinate(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function sanitizeLocationKey(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, MAX_LOCATION_KEY_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

function canonicalizeSortedQuery(search: string): string {
  if (!search || search === "?") return "";
  const rawQuery = search.startsWith("?") ? search.slice(1) : search;
  if (!rawQuery) return "";
  const params = new URLSearchParams(rawQuery);
  const pairs = [...params.entries()].sort(
    (left, right) => left[0].localeCompare(right[0], "en") || left[1].localeCompare(right[1], "en"),
  );
  if (pairs.length === 0) return "";
  const sorted = new URLSearchParams();
  for (const [key, value] of pairs) {
    sorted.append(key, value);
  }
  return `?${sorted.toString()}`;
}

/**
 * 경로·정렬된 쿼리·선택적 히스토리 `locationKey`를 결합한 정규화 복원 키를 생성한다.
 */
export function buildScrollRestorationKey(
  rawRouteKey: string,
  locationKey?: string | null,
): string {
  const normalized = normalizeTransitionPath(rawRouteKey);
  const sortedSearch = canonicalizeSortedQuery(normalized.search);
  const routePart = `${normalized.canonicalPathname}${sortedSearch}`;
  const cleanLocationKey = sanitizeLocationKey(locationKey);
  return cleanLocationKey ? `loc:${cleanLocationKey}|${routePart}` : routePart;
}

function createNullProtoFilterMap(
  source: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const map = Object.create(null) as Record<string, string>;
  for (const key of Object.keys(source)) {
    if (FORBIDDEN_FILTER_KEYS.has(key)) continue;
    const value = source[key];
    if (typeof value === "string") {
      map[key] = value;
    }
  }
  return Object.freeze(map);
}

function sanitizeFilters(
  raw: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> {
  const next = Object.create(null) as Record<string, string>;
  if (!raw) return Object.freeze(next);

  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= MAX_FILTER_KEYS) break;
    const cleanKey = key.trim().slice(0, MAX_FILTER_TEXT_LENGTH);
    if (!cleanKey || FORBIDDEN_FILTER_KEYS.has(cleanKey)) continue;
    next[cleanKey] = String(raw[key]).slice(0, MAX_FILTER_TEXT_LENGTH);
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

  const cloneSnapshot = (snapshot: RouteRestorationSnapshot): RouteRestorationSnapshot =>
    Object.freeze({
      ...snapshot,
      filters: createNullProtoFilterMap(snapshot.filters),
    });

  return {
    maxEntries,
    save(rawKey, input) {
      const cleanLocationKey = sanitizeLocationKey(input.locationKey);
      const storageKey = buildScrollRestorationKey(rawKey, cleanLocationKey);
      const snapshot: RouteRestorationSnapshot = Object.freeze({
        routeKey: storageKey,
        locationKey: cleanLocationKey,
        scrollX: sanitizeScrollCoordinate(input.scrollX),
        scrollY: sanitizeScrollCoordinate(input.scrollY),
        filters: sanitizeFilters(input.filters),
        activeSubRouteId: input.activeSubRouteId ?? null,
        updatedAtMs:
          typeof input.updatedAtMs === "number" && Number.isFinite(input.updatedAtMs)
            ? input.updatedAtMs
            : Date.now(),
      });

      if (entries.has(storageKey)) {
        entries.delete(storageKey);
      }
      entries.set(storageKey, snapshot);

      while (entries.size > maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        entries.delete(oldestKey);
      }

      return cloneSnapshot(snapshot);
    },
    restore(rawKey, lookupOptions) {
      const storageKey = buildScrollRestorationKey(rawKey, lookupOptions?.locationKey);
      const found = entries.get(storageKey);
      if (!found) return null;
      entries.delete(storageKey);
      entries.set(storageKey, found);
      return cloneSnapshot(found);
    },
    peek(rawKey, lookupOptions) {
      const storageKey = buildScrollRestorationKey(rawKey, lookupOptions?.locationKey);
      const found = entries.get(storageKey);
      return found ? cloneSnapshot(found) : null;
    },
    delete(rawKey, lookupOptions) {
      return entries.delete(buildScrollRestorationKey(rawKey, lookupOptions?.locationKey));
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
