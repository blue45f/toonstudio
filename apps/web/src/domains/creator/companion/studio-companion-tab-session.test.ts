// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rememberStudioCompanionSession, studioCompanionResumeSearch } from "./studio-companion-tab-session";

let navigation = "reload";

beforeEach(() => {
  navigation = "reload";
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/studio/work/w-1/edit?page=2");
  vi.spyOn(window.performance, "getEntriesByType").mockImplementation(() => [{ type: navigation }] as unknown as PerformanceEntryList);
});

afterEach(() => { vi.restoreAllMocks(); });

describe("보조 창 연결 번호", () => {
  it("같은 원고를 새로고침하면 보조 창과 쓰던 번호를 되찾는다", () => {
    expect(studioCompanionResumeSearch(window)).toBe("?page=2");
    rememberStudioCompanionSession(window, "session-1");
    expect(studioCompanionResumeSearch(window)).toBe("?page=2&session=session-1");
  });

  it("복제하거나 새로 연 탭, 다른 원고에서는 되찾지 않는다", () => {
    rememberStudioCompanionSession(window, "session-1");
    navigation = "navigate";
    expect(studioCompanionResumeSearch(window)).toBe("?page=2");
    navigation = "reload";
    window.history.replaceState({}, "", "/studio/work/w-2/edit?page=2");
    expect(studioCompanionResumeSearch(window)).toBe("?page=2");
  });

  it("주소에 번호가 있으면 그 번호를 쓰고, 저장이 막혀도 멈추지 않는다", () => {
    rememberStudioCompanionSession(window, "session-1");
    window.history.replaceState({}, "", "/studio/canvas?session=from-link");
    expect(studioCompanionResumeSearch(window)).toBe("?session=from-link");

    window.history.replaceState({}, "", "/studio/canvas");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => rememberStudioCompanionSession(window, "session-2")).not.toThrow();
    expect(studioCompanionResumeSearch(window)).toBe("");
  });
});
