import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appShell = readFileSync(new URL("./AppShell.tsx", import.meta.url), "utf8");

describe("AppShell 전역 안내 단일 상한 브리지 연결", () => {
  it("외부 상태 배너와 오프라인 펄스를 global-notice-budget에 동기화한다", () => {
    expect(appShell).toContain("syncExternalGlobalNotices");
    expect(appShell).toContain("GLOBAL_NOTICE_PRIORITY");
    expect(appShell).toContain("<GlobalNoticeBudgetBridge />");
    expect(appShell).toContain('NON_BANNER_SERVICE_PLACEMENTS = new Set(["header", "modal-slot", "editor-summary"])');
    expect(appShell).toContain('[data-studio-status-error-dismiss]');
    expect(appShell).not.toContain("PageMotionExplainerBanner");
  });
});
