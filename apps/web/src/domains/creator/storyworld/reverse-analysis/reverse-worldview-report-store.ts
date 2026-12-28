/**
 * 역분석 세계관 보고서(ReverseWorldviewReport) 공유 저장소.
 *
 * - scopeKey별 저장(`toonstudio:reverse-worldview-report:<scopeKey>`)과 `"default"` 별칭을 함께 유지해
 *   현지화 용어집·에이전트 콘티 생성기·실시간 설정 가드가 최신 역분석 결과를 안전하게 읽을 수 있다.
 * - localStorage 접근이 제한된 환경(SSR·프라이빗 브라우징·용량 초과)에서도 메모리 캐시로 안전하게 동작한다.
 */

import type { ReverseWorldviewReport } from "./reverse-analysis-types";

export const REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX = "toonstudio:reverse-worldview-report:";
export const REVERSE_WORLDVIEW_DEFAULT_SCOPE = "default";
export const REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT = "toonstudio:reverse-worldview-report-updated";

export interface ReverseWorldviewReportUpdatedDetail {
  readonly scopeKey: string;
  readonly report: ReverseWorldviewReport | null;
}

export interface SaveReverseWorldviewReportResult {
  readonly scopeKey: string;
  readonly persistedToStorage: boolean;
}

const memoryReportCache = new Map<string, ReverseWorldviewReport>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReverseWorldviewReport(value: unknown): value is ReverseWorldviewReport {
  if (!isRecord(value)) return false;
  return (
    typeof value.projectTitle === "string"
    && typeof value.generatedAtIso === "string"
    && typeof value.episodeCount === "number"
    && Array.isArray(value.characters)
    && Array.isArray(value.relations)
    && Array.isArray(value.locations)
    && Array.isArray(value.factions)
    && Array.isArray(value.props)
    && Array.isArray(value.timeline)
    && Array.isArray(value.foreshadows)
    && Array.isArray(value.conflicts)
    && Array.isArray(value.voiceFingerprints)
    && isRecord(value.directingDna)
    && typeof value.directingPromptHint === "string"
  );
}

function unwrapStoredReport(raw: unknown): ReverseWorldviewReport | null {
  if (isReverseWorldviewReport(raw)) return raw;
  if (isRecord(raw) && isReverseWorldviewReport(raw.report)) return raw.report;
  return null;
}

export function normalizeReverseReportScopeKey(scopeKey?: string | null): string {
  const clean = (scopeKey ?? "").trim();
  return clean.length > 0 ? clean : REVERSE_WORLDVIEW_DEFAULT_SCOPE;
}

export function reverseReportStorageKey(scopeKey?: string | null): string {
  return `${REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX}${normalizeReverseReportScopeKey(scopeKey)}`;
}

function resolveBrowserStorage(): Storage | null {
  try {
    if (typeof globalThis === "undefined" || !("localStorage" in globalThis)) return null;
    const candidate = globalThis.localStorage;
    if (!candidate || typeof candidate.getItem !== "function" || typeof candidate.setItem !== "function") {
      return null;
    }
    return candidate;
  } catch (error) {
    void error;
    return null;
  }
}

function dispatchReportUpdated(detail: ReverseWorldviewReportUpdatedDetail): void {
  if (typeof CustomEvent !== "function") return;
  const target: EventTarget | null =
    typeof window !== "undefined" && typeof window.dispatchEvent === "function"
      ? window
      : typeof globalThis !== "undefined" && typeof globalThis.dispatchEvent === "function"
        ? globalThis
        : null;
  if (!target) return;
  target.dispatchEvent(new CustomEvent<ReverseWorldviewReportUpdatedDetail>(
    REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT,
    { detail },
  ));
}

export function saveReverseWorldviewReport(
  report: ReverseWorldviewReport,
  scopeKey?: string | null,
): SaveReverseWorldviewReportResult {
  const scope = normalizeReverseReportScopeKey(scopeKey);
  memoryReportCache.set(scope, report);
  memoryReportCache.set(REVERSE_WORLDVIEW_DEFAULT_SCOPE, report);

  let persistedToStorage = false;
  const storage = resolveBrowserStorage();
  if (storage) {
    try {
      const serialized = JSON.stringify(report);
      storage.setItem(reverseReportStorageKey(scope), serialized);
      if (scope !== REVERSE_WORLDVIEW_DEFAULT_SCOPE) {
        storage.setItem(reverseReportStorageKey(REVERSE_WORLDVIEW_DEFAULT_SCOPE), serialized);
      }
      persistedToStorage = true;
    } catch (error) {
      void error;
      persistedToStorage = false;
    }
  }

  dispatchReportUpdated({ scopeKey: scope, report });
  return { scopeKey: scope, persistedToStorage };
}

function readReportFromStorage(scope: string): ReverseWorldviewReport | null {
  const storage = resolveBrowserStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(reverseReportStorageKey(scope));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const report = unwrapStoredReport(parsed);
    if (report) memoryReportCache.set(scope, report);
    return report;
  } catch (error) {
    void error;
    return null;
  }
}

export function loadReverseWorldviewReport(
  scopeKey?: string | null,
  options: { readonly fallbackToDefault?: boolean } = {},
): ReverseWorldviewReport | null {
  const scope = normalizeReverseReportScopeKey(scopeKey);
  const cached = memoryReportCache.get(scope);
  if (cached) return cached;

  const fromStorage = readReportFromStorage(scope);
  if (fromStorage) return fromStorage;

  if (options.fallbackToDefault && scope !== REVERSE_WORLDVIEW_DEFAULT_SCOPE) {
    const defaultCached = memoryReportCache.get(REVERSE_WORLDVIEW_DEFAULT_SCOPE);
    if (defaultCached) return defaultCached;
    return readReportFromStorage(REVERSE_WORLDVIEW_DEFAULT_SCOPE);
  }
  return null;
}

export function clearReverseWorldviewReport(scopeKey?: string | null): void {
  const scope = normalizeReverseReportScopeKey(scopeKey);
  memoryReportCache.delete(scope);
  const storage = resolveBrowserStorage();
  if (storage) {
    try {
      storage.removeItem(reverseReportStorageKey(scope));
    } catch (error) {
      void error;
    }
  }
  dispatchReportUpdated({ scopeKey: scope, report: null });
}

export function clearAllReverseWorldviewReports(): void {
  const scopes = new Set(memoryReportCache.keys());
  memoryReportCache.clear();
  const storage = resolveBrowserStorage();
  if (storage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX)) {
          keysToRemove.push(key);
          scopes.add(key.slice(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX.length));
        }
      }
      for (const key of keysToRemove) storage.removeItem(key);
    } catch (error) {
      void error;
    }
  }
  if (scopes.size > 0) {
    dispatchReportUpdated({ scopeKey: REVERSE_WORLDVIEW_DEFAULT_SCOPE, report: null });
  }
}

export function subscribeReverseWorldviewReport(
  listener: (detail: ReverseWorldviewReportUpdatedDetail) => void,
  options: { readonly scopeKey?: string | null } = {},
): () => void {
  const target: EventTarget | null =
    typeof window !== "undefined" && typeof window.addEventListener === "function"
      ? window
      : typeof globalThis !== "undefined" && typeof globalThis.addEventListener === "function"
        ? globalThis
        : null;
  if (!target) return () => undefined;

  const filterScope = options.scopeKey ? normalizeReverseReportScopeKey(options.scopeKey) : null;

  const handleCustom = (event: Event) => {
    const customEvent = event as CustomEvent<ReverseWorldviewReportUpdatedDetail>;
    const detail = customEvent.detail;
    if (!detail) return;
    if (filterScope && detail.scopeKey !== filterScope && filterScope !== REVERSE_WORLDVIEW_DEFAULT_SCOPE) {
      return;
    }
    listener(detail);
  };

  const handleStorage = (event: Event) => {
    const storageEvent = event as StorageEvent;
    if (!storageEvent.key || !storageEvent.key.startsWith(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX)) return;
    const changedScope = storageEvent.key.slice(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX.length);
    if (filterScope && changedScope !== filterScope) return;
    if (!storageEvent.newValue) {
      memoryReportCache.delete(changedScope);
      listener({ scopeKey: changedScope, report: null });
      return;
    }
    try {
      const parsed = unwrapStoredReport(JSON.parse(storageEvent.newValue));
      if (parsed) {
        memoryReportCache.set(changedScope, parsed);
        listener({ scopeKey: changedScope, report: parsed });
      }
    } catch (error) {
      void error;
    }
  };

  target.addEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, handleCustom);
  target.addEventListener("storage", handleStorage);
  return () => {
    target.removeEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, handleCustom);
    target.removeEventListener("storage", handleStorage);
  };
}
