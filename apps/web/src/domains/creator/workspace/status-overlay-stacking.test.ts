import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const appEntry = readFileSync(new URL("../../../app/main.tsx", import.meta.url), "utf8");
const saveCenter = readFileSync(new URL("../StudioDraftSaveCenterImpl.tsx", import.meta.url), "utf8");
const overlayCss = readFileSync(new URL("../../../app/styles/studio-overlay-stacking.css", import.meta.url), "utf8");
const sitewideVisualCss = readFileSync(new URL("../../../app/styles/sitewide-visual-ux.css", import.meta.url), "utf8");
const responsiveCss = readFileSync(new URL("../inspector/inspector-responsive.css", import.meta.url), "utf8");
const offlinePanel = readFileSync(new URL("../offline/StudioOfflinePanel.tsx", import.meta.url), "utf8");
const saveStatusMount = readFileSync(new URL("../StudioSaveStatusChromeMount.tsx", import.meta.url), "utf8");
const editorChrome = readFileSync(new URL("../studio-cuttoon-editor/StudioCuttoonEditorChrome.tsx", import.meta.url), "utf8");
const errorNotice = readFileSync(new URL("../studio-cuttoon-editor/StudioModalErrorNotice.tsx", import.meta.url), "utf8");
const enduranceChip = readFileSync(new URL("../session-endurance/StudioEnduranceGuardChip.tsx", import.meta.url), "utf8");
const betaNotice = readFileSync(new URL("../../../shared/components/site-header-beta-notice.tsx", import.meta.url), "utf8");

describe("Studio global status overlay stacking", () => {
  it("오류 안내가 떠 있는 동안 첫 게시 제안 카드가 닫기(✕)를 덮지 않는다", () => {
    // 카드는 메뉴바(z-50 쌓임 맥락)에 붙어 상태 레일의 오류 닫기 버튼 위에 놓일 수 있다 — 오류가 우선이다.
    expect(overlayCss).toMatch(
      /html:has\(\[data-studio-status-error-dismiss\]\)\s+\[data-studio-first-publish-suggestion-anchor="true"\]\s*\{\s*display:\s*none\s*!important;/u,
    );
    // 규칙이 가리키는 두 속성은 실제 마크업에 있어야 한다(이름이 바뀌면 규칙이 조용히 무효가 된다).
    expect(saveStatusMount).toContain('data-studio-first-publish-suggestion-anchor="true"');
    // 오류 안내는 편집기 껍데기와 열린 창이 함께 쓰는 모듈로 옮겼다.
    expect(errorNotice).toContain("data-studio-status-error-dismiss");
    expect(editorChrome).toContain("<StudioEditorErrorFeedback");
  });

  it("loads the narrowly scoped Studio overlay boundary", () => {
    expect(appEntry).toContain('import "./styles/studio-overlay-stacking.css";');
    expect(overlayCss).toContain('[data-studio-status-notice-dismiss="true"]');
    expect(overlayCss).toContain('[role="status"]:has(>');
  });

  it("모바일 시트를 조작하는 동안 부유 세션 진단 버튼만 시트에서 비킨다", () => {
    expect(enduranceChip).toContain('data-studio-endurance-placement={inline ? "menubar" : "floating"}');
    expect(overlayCss).toMatch(
      /html:has\(\[data-studio-mobile-sheet\]:not\(\[hidden\]\):not\(\[aria-hidden="true"\]\)\) \[data-studio-endurance-placement="floating"\]\s*\{\s*display:\s*none\s*;/u,
    );
  });

  it("sequences the beta notice before the quick-start coach", () => {
    // 규칙이 가리키는 표지는 지금 그려지는 베타 안내의 것이어야 한다(옛 표지는 아무것도 잡지 못한다).
    expect(betaNotice).toContain('data-site-beta-notice="true"');
    expect(overlayCss).toContain(
      'html:has([data-site-beta-notice="true"]) [data-studio-creative-starter="true"]',
    );
    expect(overlayCss).toMatch(
      /data-studio-creative-starter="true"\]\s*\{\s*display:\s*none\s*!important;/u,
    );
    expect(overlayCss).not.toMatch(/html:has\(\[data-studio-beta-notice-host="true"\]\) \[data-studio-creative-starter/u);
  });

  it("모달 창을 연 동안 모바일 빠른 도구가 적용 버튼을 가리지 않는다", () => {
    expect(overlayCss).toMatch(
      /html:has\(\[role="dialog"\]\[aria-modal="true"\]\) \[data-studio-mobile-thumb-arc="true"\][^{}]*\{\s*display:\s*none\s*!important;/u,
    );
  });

  it("hides the beta notice while a modal dialog owns the viewport", () => {
    expect(overlayCss).toMatch(
      /html:has\(\[role="dialog"\]\[aria-modal="true"\]\) \[data-site-beta-notice="true"\],[\s\S]*?\{\s*display:\s*none\s*!important;/u,
    );
  });

  it("keeps a dismissible notice above the fixed Draft Save Center", () => {
    const saveCenterZ = saveCenter.match(/data-studio-draft-save-center[\s\S]{0,800}?z-\[(\d+)\]/)?.[1]
      ?? saveCenter.match(/z-\[(58)\]/)?.[1];
    const noticeZ = overlayCss.match(/z-index:\s*(\d+)/)?.[1];

    expect(saveCenterZ).toBeTruthy();
    expect(noticeZ).toBeTruthy();
    expect(Number(noticeZ)).toBeGreaterThan(Number(saveCenterZ));
  });

  it("does not weaken pointer handling on the save control", () => {
    expect(saveCenter).toContain("pointer-events-auto fixed");
    expect(overlayCss).not.toContain("pointer-events: none");
  });

  it("keeps the passive save launcher below the isolated drawing sheet only while it is open", () => {
    const drawingRule = responsiveCss.match(
      /body:has\(\[data-studio-mobile-sheet="draw"\]:not\(\[aria-hidden="true"\]\)\) \[data-studio-draft-save-center\]\s*\{([^}]+)\}/u,
    )?.[1];
    expect(drawingRule).toBeDefined();
    expect(drawingRule).toMatch(/z-index:\s*0\s*!important/u);
    expect(drawingRule).not.toMatch(/display|visibility|pointer-events/u);
    expect(saveCenter).toContain('aria-live="polite"');
    expect(saveCenter).toContain('open ? "z-[58]" : "z-[52]"');
  });

  it("keeps offline recovery controls below an open drawing sheet without disabling the warning", () => {
    const drawingRule = responsiveCss.match(
      /body:has\(\[data-studio-mobile-sheet="draw"\]:not\(\[aria-hidden="true"\]\)\) \[data-studio-shell-floating-target="offline-readiness"\]\s*\{([^}]+)\}/u,
    )?.[1];

    expect(drawingRule).toBeDefined();
    expect(drawingRule).toMatch(/z-index:\s*0\s*!important/u);
    expect(drawingRule).not.toMatch(/display|visibility|pointer-events/u);
    expect(responsiveCss).toContain('@media (max-width: 63.999rem)');
    expect(offlinePanel).toContain('data-studio-shell-floating-target="offline-readiness"');
    expect(offlinePanel).toContain('data-studio-shell-force-visible="true"');
    expect(offlinePanel).toContain('<summary');
    expect(offlinePanel).toContain('z-40');
  });
  it("서비스 알림을 숨기지 않고 실제 높이 위로 베타 확인 버튼을 올린다", () => {
    expect(overlayCss).toContain("var(--service-status-overlay-clearance, 0px)");
    expect(overlayCss).toMatch(
      /bottom:\s*max\(var\(--site-float-base,\s*1rem\),\s*var\(--service-status-overlay-clearance,\s*0px\)\)/u,
    );
    expect(sitewideVisualCss).toContain("--site-float-base: calc(1rem + env(safe-area-inset-bottom));");
    expect(sitewideVisualCss).toContain("--site-float-base: calc(5.75rem + env(safe-area-inset-bottom));");
    expect(overlayCss).not.toMatch(/data-service-degraded-banner[^}]+display:\s*none/u);
  });

  it("lifts the canvas status bar above the fixed service banner", () => {
    expect(overlayCss).toContain(
      'html:has([data-service-degraded-banner="degraded"]) [data-studio-status-bar="true"]',
    );
    expect(overlayCss).toMatch(
      /\[data-studio-status-bar="true"\]\s*\{\s*bottom:\s*max\(0\.875rem, var\(--service-status-overlay-clearance, 0px\)\)/u,
    );
  });

  it("배너의 기본 confirm 층은 모달보다 위에 남는다", () => {
    // immersive=false 라우트에서 배너는 position:static 이라 z-index 가 무효여서 이 규칙이
    // 실효하지 않는다. 그래도 confirm 우선 계층 계약은 유지되므로 제거하지 않는다.
    expect(overlayCss).not.toMatch(
      /html:has\(\[role="dialog"\]\[aria-modal="true"\]\) \[data-service-degraded-banner\]/u,
    );
  });

});
