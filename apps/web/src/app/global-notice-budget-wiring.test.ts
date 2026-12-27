import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const appShell = readFileSync(new URL("./AppShell.tsx", import.meta.url), "utf8");
const bridge = readFileSync(
  new URL("../shared/components/site-experience/GlobalNoticeBudgetBridge.tsx", import.meta.url),
  "utf8",
);

describe("AppShell 전역 안내 단일 상한 브리지 연결", () => {
  it("AppShell 정적 폐포에 예산을 추가하지 않고 lazy 브리지로 외부 알림을 동기화한다", () => {
    expect(appShell).toContain("const GlobalNoticeBudgetBridge = lazy(");
    expect(appShell).toContain("<Suspense fallback={null}><GlobalNoticeBudgetBridge /></Suspense>");
    expect(appShell).not.toContain('from "@/shared/components/site-experience/global-notice-budget"');
    expect(appShell).not.toContain("PageMotionExplainerBanner");
    expect(bridge).toContain("syncExternalGlobalNotices");
    expect(bridge).toContain("GLOBAL_NOTICE_PRIORITY");
    expect(bridge).toContain('NON_BANNER_SERVICE_PLACEMENTS = new Set(["header", "modal-slot", "editor-summary"])');
    expect(bridge).toContain('[data-studio-status-error-dismiss]');
    expect(bridge).toContain('aside.fixed:not(.workspace-activity) a[href="/studio/import"]');
    expect(bridge).not.toContain('querySelector(\'aside a[href="/studio/import"]\')');
  });
});
