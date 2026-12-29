// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import {
  REVERSE_WORLDVIEW_DEFAULT_SCOPE,
  REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX,
  REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT,
  clearAllReverseWorldviewReports,
  clearReverseWorldviewReport,
  loadReverseWorldviewReport,
  reverseReportStorageKey,
  saveReverseWorldviewReport,
  subscribeReverseWorldviewReport,
  type ReverseWorldviewReportUpdatedDetail,
} from "./reverse-worldview-report-store";

function makeReport(title: string) {
  const episodes = parseEpisodeSourcesFromText(
    `1화: ${title}\n장소: 학교 옥상\n서준: "열쇠는 여기 있어."\n유나: "알겠어요."`,
    title,
  );
  return analyzeReverseWorldview(episodes, { projectTitle: title });
}

describe("reverse-worldview-report-store", () => {
  afterEach(() => {
    clearAllReverseWorldviewReports();
    vi.restoreAllMocks();
  });

  it("scopeKey와 default 별칭 모두에 저장하고 CustomEvent를 발송한다", () => {
    const report = makeReport("옥상 기록");
    const received: ReverseWorldviewReportUpdatedDetail[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<ReverseWorldviewReportUpdatedDetail>).detail);
    };
    window.addEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, listener);

    const saved = saveReverseWorldviewReport(report, "series-alpha");
    window.removeEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, listener);

    expect(saved).toEqual({ scopeKey: "series-alpha", persistedToStorage: true });
    expect(localStorage.getItem(`${REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX}series-alpha`)).not.toBeNull();
    expect(localStorage.getItem(`${REVERSE_WORLDVIEW_REPORT_STORAGE_PREFIX}${REVERSE_WORLDVIEW_DEFAULT_SCOPE}`)).not.toBeNull();
    expect(loadReverseWorldviewReport("series-alpha")?.projectTitle).toBe("옥상 기록");
    expect(loadReverseWorldviewReport()?.projectTitle).toBe("옥상 기록");
    expect(received).toHaveLength(1);
    expect(received[0]?.scopeKey).toBe("series-alpha");
    expect(received[0]?.report?.projectTitle).toBe("옥상 기록");
  });

  it("메모리 캐시가 비어 있어도 localStorage에서 복원하고 fallbackToDefault를 지원한다", () => {
    const report = makeReport("항구 기록");
    localStorage.setItem(reverseReportStorageKey("default"), JSON.stringify(report));

    expect(loadReverseWorldviewReport("unknown-scope")).toBeNull();
    expect(loadReverseWorldviewReport("unknown-scope", { fallbackToDefault: true })?.projectTitle).toBe("항구 기록");
    expect(loadReverseWorldviewReport("default")?.projectTitle).toBe("항구 기록");
  });

  it("localStorage 쓰기 실패(용량 초과 등)에도 메모리 캐시와 이벤트 발송이 안전하게 유지된다", () => {
    const report = makeReport("오프라인 안전성");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });

    const received: ReverseWorldviewReportUpdatedDetail[] = [];
    const unsubscribe = subscribeReverseWorldviewReport((detail) => received.push(detail), {
      scopeKey: "quota-scope",
    });

    const saved = saveReverseWorldviewReport(report, "quota-scope");
    unsubscribe();

    expect(saved.persistedToStorage).toBe(false);
    expect(loadReverseWorldviewReport("quota-scope")?.projectTitle).toBe("오프라인 안전성");
    expect(loadReverseWorldviewReport()?.projectTitle).toBe("오프라인 안전성");
    expect(received).toHaveLength(1);
    expect(received[0]?.report?.projectTitle).toBe("오프라인 안전성");
  });

  it("손상된 JSON이 저장돼 있어도 예외를 던지지 않고 null을 반환하며 삭제 시 이벤트를 보낸다", () => {
    localStorage.setItem(reverseReportStorageKey("corrupt"), "{broken-json");
    expect(loadReverseWorldviewReport("corrupt")).toBeNull();

    const report = makeReport("삭제 검증");
    saveReverseWorldviewReport(report, "temp-scope");
    const events: ReverseWorldviewReportUpdatedDetail[] = [];
    const unsubscribe = subscribeReverseWorldviewReport((detail) => events.push(detail), {
      scopeKey: "temp-scope",
    });

    clearReverseWorldviewReport("temp-scope");
    unsubscribe();

    expect(loadReverseWorldviewReport("temp-scope")).toBeNull();
    expect(events).toEqual([{ scopeKey: "temp-scope", report: null }]);
  });

  it("구독 없이도 다른 탭의 localStorage 저장·삭제가 캐시에 즉시 반영되고 실패 폴백도 이후 변경을 따라간다", () => {
    const first = makeReport("첫 탭 보고서");
    const second = makeReport("다른 탭 보고서");
    const fallback = makeReport("저장 실패 폴백");
    const afterQuota = makeReport("폴백 이후 타 탭 보고서");

    expect(saveReverseWorldviewReport(first, "sync-scope").persistedToStorage).toBe(true);
    expect(loadReverseWorldviewReport("sync-scope")?.projectTitle).toBe("첫 탭 보고서");

    localStorage.setItem(reverseReportStorageKey("sync-scope"), JSON.stringify(second));
    expect(loadReverseWorldviewReport("sync-scope")?.projectTitle).toBe("다른 탭 보고서");

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    expect(saveReverseWorldviewReport(fallback, "sync-scope").persistedToStorage).toBe(false);
    expect(loadReverseWorldviewReport("sync-scope")?.projectTitle).toBe("저장 실패 폴백");

    setItemSpy.mockRestore();
    localStorage.setItem(reverseReportStorageKey("sync-scope"), JSON.stringify(afterQuota));
    expect(loadReverseWorldviewReport("sync-scope")?.projectTitle).toBe("폴백 이후 타 탭 보고서");

    localStorage.removeItem(reverseReportStorageKey("sync-scope"));
    expect(loadReverseWorldviewReport("sync-scope")).toBeNull();
  });

  it("일부 scope만 저장되고 default 쓰기가 실패하면 저장된 scope와 폴백 default를 각각 올바르게 관리한다", () => {
    const report = makeReport("부분 저장 보고서");
    const defaultReport = makeReport("타 탭 기본 보고서");
    const defaultKey = reverseReportStorageKey(REVERSE_WORLDVIEW_DEFAULT_SCOPE);
    const originalSetItem = Storage.prototype.setItem;
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === defaultKey) {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      }
      originalSetItem.call(this, key, value);
    });

    const saved = saveReverseWorldviewReport(report, "partial-scope");
    expect(saved.persistedToStorage).toBe(false);
    expect(loadReverseWorldviewReport("partial-scope")?.projectTitle).toBe("부분 저장 보고서");
    expect(loadReverseWorldviewReport()?.projectTitle).toBe("부분 저장 보고서");

    setItemSpy.mockRestore();
    localStorage.setItem(defaultKey, JSON.stringify(defaultReport));
    expect(loadReverseWorldviewReport()?.projectTitle).toBe("타 탭 기본 보고서");

    localStorage.removeItem(reverseReportStorageKey("partial-scope"));
    expect(loadReverseWorldviewReport("partial-scope")).toBeNull();
  });

  it("지연된 storage 이벤트는 실패 폴백과 실제 최신 원문을 덮어쓰지 않는다", () => {
    const scope = "event-scope";
    const key = reverseReportStorageKey(scope);
    const first = makeReport("이전 타 탭 보고서");
    const fallback = makeReport("현재 메모리 폴백");
    const latest = makeReport("실제 최신 타 탭 보고서");
    saveReverseWorldviewReport(first, scope);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    expect(saveReverseWorldviewReport(fallback, scope).persistedToStorage).toBe(false);
    setItemSpy.mockRestore();

    const received: ReverseWorldviewReportUpdatedDetail[] = [];
    const unsubscribe = subscribeReverseWorldviewReport(detail => received.push(detail), { scopeKey: scope });
    const delayed = () => window.dispatchEvent(new StorageEvent("storage", {
      key, newValue: JSON.stringify(first), storageArea: localStorage,
    }));
    try {
      delayed();
      expect(received.at(-1)?.report?.projectTitle).toBe("현재 메모리 폴백");
      expect(loadReverseWorldviewReport(scope)?.projectTitle).toBe("현재 메모리 폴백");

      localStorage.setItem(key, JSON.stringify(latest));
      delayed();
      expect(received.at(-1)?.report?.projectTitle).toBe("실제 최신 타 탭 보고서");
      expect(loadReverseWorldviewReport(scope)?.projectTitle).toBe("실제 최신 타 탭 보고서");

      const getItemSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new DOMException("SecurityError", "SecurityError");
      });
      delayed();
      expect(received.at(-1)?.report?.projectTitle).toBe("실제 최신 타 탭 보고서");
      getItemSpy.mockRestore();
      expect(loadReverseWorldviewReport(scope)?.projectTitle).toBe("실제 최신 타 탭 보고서");

      window.dispatchEvent(new StorageEvent("storage", {
        key, newValue: JSON.stringify(first), storageArea: sessionStorage,
      }));
      expect(received).toHaveLength(3);
    } finally {
      unsubscribe();
    }
  });

  it("타 탭 clear 이벤트를 모든 관련 구독에 반영하되 저장되지 않은 폴백은 보존한다", () => {
    const first = makeReport("삭제할 A");
    const second = makeReport("삭제할 B");
    const fallback = makeReport("저장소에 없던 폴백");
    saveReverseWorldviewReport(first, "clear-a");
    saveReverseWorldviewReport(second, "clear-b");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    expect(saveReverseWorldviewReport(fallback, "clear-fallback").persistedToStorage).toBe(false);
    setItemSpy.mockRestore();

    const scoped: ReverseWorldviewReportUpdatedDetail[] = [];
    const all: ReverseWorldviewReportUpdatedDetail[] = [];
    const unsubscribeScoped = subscribeReverseWorldviewReport(detail => scoped.push(detail), { scopeKey: "clear-a" });
    const unsubscribeAll = subscribeReverseWorldviewReport(detail => all.push(detail));
    try {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent("storage", { key: null, storageArea: localStorage }));
      expect(scoped).toEqual([{ scopeKey: "clear-a", report: null }]);
      expect(all.map(detail => [detail.scopeKey, detail.report?.projectTitle ?? null]).sort()).toEqual([
        ["clear-a", null], ["clear-b", null], ["clear-fallback", "저장소에 없던 폴백"], ["default", null],
      ]);
      expect(loadReverseWorldviewReport("clear-a")).toBeNull();
      expect(loadReverseWorldviewReport("clear-b")).toBeNull();
      expect(loadReverseWorldviewReport()).toBeNull();
      expect(loadReverseWorldviewReport("clear-fallback")?.projectTitle).toBe("저장소에 없던 폴백");
    } finally {
      unsubscribeScoped();
      unsubscribeAll();
    }
  });
});
