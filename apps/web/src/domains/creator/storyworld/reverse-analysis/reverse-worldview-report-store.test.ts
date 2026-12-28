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
});
