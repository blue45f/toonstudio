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

interface CachedReportEntry {
  readonly report: ReverseWorldviewReport;
  readonly storageRaw: string | null;
}

type RawStorageRead =
  | { readonly readable: true; readonly value: string | null }
  | { readonly readable: false };

const memoryReportCache = new Map<string, CachedReportEntry>();
// 같은 clear 이벤트를 받는 여러 구독자가 앞선 구독자의 캐시 삭제에 영향을 받지 않게 한다.
const clearedScopesByEvent = new WeakMap<Event, readonly string[]>();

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

function readRawFromStorage(scope: string): RawStorageRead {
  const storage = resolveBrowserStorage();
  if (!storage) return { readable: false };
  try {
    return { readable: true, value: storage.getItem(reverseReportStorageKey(scope)) };
  } catch (error) {
    void error;
    return { readable: false };
  }
}

export function saveReverseWorldviewReport(
  report: ReverseWorldviewReport,
  scopeKey?: string | null,
): SaveReverseWorldviewReportResult {
  const scope = normalizeReverseReportScopeKey(scopeKey);
  const targetScopes = scope === REVERSE_WORLDVIEW_DEFAULT_SCOPE
    ? [scope]
    : [scope, REVERSE_WORLDVIEW_DEFAULT_SCOPE];

  let persistedCount = 0;
  let serialized: string | null = null;
  const storage = resolveBrowserStorage();
  if (storage) {
    try {
      serialized = JSON.stringify(report);
      for (const targetScope of targetScopes) {
        storage.setItem(reverseReportStorageKey(targetScope), serialized);
        persistedCount += 1;
      }
    } catch (error) {
      void error;
    }
  }

  for (let i = 0; i < targetScopes.length; i += 1) {
    const targetScope = targetScopes[i]!;
    if (i < persistedCount && serialized !== null) {
      memoryReportCache.set(targetScope, { report, storageRaw: serialized });
    } else {
      const snapshot = readRawFromStorage(targetScope);
      memoryReportCache.set(targetScope, {
        report,
        storageRaw: snapshot.readable ? snapshot.value : null,
      });
    }
  }

  const persistedToStorage = persistedCount === targetScopes.length;
  dispatchReportUpdated({ scopeKey: scope, report });
  return { scopeKey: scope, persistedToStorage };
}

function readReportFromStorage(scope: string): ReverseWorldviewReport | null {
  const cached = memoryReportCache.get(scope);
  const rawRead = readRawFromStorage(scope);
  if (!rawRead.readable) return cached?.report ?? null;

  // 저장 실패 시 스냅샷(raw)과 localStorage 원문이 같으면 메모리 폴백을 유지하고,
  // 다른 탭에서 저장·삭제되어 원문이 바뀌면 즉시 localStorage 기준으로 캐시를 갱신한다.
  if (cached && rawRead.value === cached.storageRaw) {
    return cached.report;
  }
  if (!rawRead.value) {
    memoryReportCache.delete(scope);
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(rawRead.value);
    const report = unwrapStoredReport(parsed);
    if (report) {
      memoryReportCache.set(scope, { report, storageRaw: rawRead.value });
      return report;
    }
    memoryReportCache.delete(scope);
    return null;
  } catch (error) {
    void error;
    memoryReportCache.delete(scope);
    return null;
  }
}

export function loadReverseWorldviewReport(
  scopeKey?: string | null,
  options: { readonly fallbackToDefault?: boolean } = {},
): ReverseWorldviewReport | null {
  const scope = normalizeReverseReportScopeKey(scopeKey);
  const scoped = readReportFromStorage(scope);
  if (scoped) return scoped;

  if (options.fallbackToDefault && scope !== REVERSE_WORLDVIEW_DEFAULT_SCOPE) {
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
    if (storageEvent.storageArea && storageEvent.storageArea !== resolveBrowserStorage()) return;
    if (storageEvent.key === null) {
      let scopes = clearedScopesByEvent.get(event);
      if (!scopes) {
        scopes = [...new Set([REVERSE_WORLDVIEW_DEFAULT_SCOPE, ...memoryReportCache.keys()])];
        clearedScopesByEvent.set(event, scopes);
      }
      for (const scope of filterScope ? [filterScope] : scopes) {
        listener({ scopeKey: scope, report: readReportFromStorage(scope) });
      }
      return;
    }
    if (!storageEvent.key.startsWith(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX)) return;
    const changedScope = storageEvent.key.slice(REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX.length);
    if (filterScope && changedScope !== filterScope) return;
    // 지연된 이벤트의 newValue 대신 실제 원문으로 읽어 최신 저장과 실패 폴백을 보호한다.
    listener({ scopeKey: changedScope, report: readReportFromStorage(changedScope) });
  };

  target.addEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, handleCustom);
  target.addEventListener("storage", handleStorage);
  return () => {
    target.removeEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, handleCustom);
    target.removeEventListener("storage", handleStorage);
  };
}
