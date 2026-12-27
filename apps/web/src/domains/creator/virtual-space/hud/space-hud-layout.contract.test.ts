import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const hudCss = readFileSync("apps/web/src/domains/creator/virtual-space/hud/space-hud.css", "utf8");
const lobbyCss = readFileSync("apps/web/src/domains/creator/virtual-space/hud/space-lobby.css", "utf8");
const officeStartCss = readFileSync("apps/web/src/domains/creator/virtual-space/studio-virtual-space-office-start.css", "utf8");
const office2dCss = readFileSync("apps/web/src/domains/creator/virtual-space/office2d/studio-office2d.css", "utf8");

describe("space-hud & lobby responsive layout contracts", () => {
  it("엔트리 로비는 좁은 화면에서 비고정 액션, 컴팩트 무대, 불투명 배경과 단일 열 버튼을 보장한다", () => {
    expect(lobbyCss).toContain("background: var(--surface-panel, var(--color-panel));");
    expect(lobbyCss).toContain(".space-lobby__actions:has(> :only-child) { grid-template-columns: 1fr; }");
    expect(lobbyCss).toMatch(/@media \(max-width: 1279\.98px\) \{\s*\.space-lobby__onboarding-steps \{ grid-template-columns: minmax\(0, 1fr\); \}/u);
    expect(lobbyCss).toMatch(/@media \(max-width: 639\.98px\) \{[\s\S]*?\.space-lobby\[data-entry-variant="character-onboarding"\] \.space-lobby__stage \{[\s\S]*?max-height: 176px;/u);
  });

  it("인스페이스 HUD는 슬롯 폭을 클램프하고 채팅 도구·포커스 칩·모바일 조이스틱/시트 규칙을 유지한다", () => {
    expect(hudCss).toMatch(/--space-panel-width:\s*clamp\(/u);
    expect(hudCss).toMatch(/--space-top-left-width:\s*min\(/u);
    expect(hudCss).toMatch(/--space-minimap-width:\s*clamp\(/u);
    expect(hudCss).toMatch(/\.space-focus-chip \{[\s\S]*?flex-wrap:\s*wrap;/u);
    expect(hudCss).toMatch(/\.space-dock \{[\s\S]*?flex-wrap:\s*wrap;/u);
    expect(hudCss).toContain(".space-chat__pinned {");
    expect(hudCss).toContain(".space-chat__pin-button {");
    expect(hudCss).toContain(".space-chat__quick-tools {");
    expect(hudCss).toMatch(/\.space-chat__send,\s*\.space-chat__close \{[\s\S]*?width:\s*44px;\s*height:\s*44px;/u);
    expect(hudCss).toContain('.space-hud[data-control-mode="tap"] .space-hud__prompts');
    expect(hudCss).toContain(".space-hud[data-joystick-visible] .space-hud__prompts");
    expect(hudCss).toContain(".space-hud[data-joystick-visible] .space-chat--open");
    expect(hudCss).toContain(".space-popover--consent:not(.space-sheet),");
    expect(hudCss).toContain(".space-popover--cowork:not(.space-sheet)");
    expect(hudCss).toContain('.space-hud[data-space-hud="full"] .space-hud__slot--top-center');
    expect(office2dCss).toContain("@media (max-width: 767.98px) and (min-height: 521px)");
  });

  it("폰에서 작업 시작 카드는 이동 패드 윗선에서 끝나고, 남은 스크롤은 잘린 줄 대신 아래 흐림으로 알린다", () => {
    const capped = ".space-hud[data-joystick-visible] .space-hud__slot--top-left > .studio-vspace-office-start";
    expect(hudCss).toContain(".space-hud[data-joystick-visible] .space-hud__slot--top-left:has(> .studio-vspace-office-start) {");
    expect(hudCss).toMatch(new RegExp(`${capped.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")} \\{[^}]*overflow-y: auto;[^}]*scroll-padding-bottom: 28px;`, "u"));
    // 흐림 폭은 남은 스크롤 거리만큼(최대 28px) — 스크롤이 없으면 0이라 글자를 가리지 않는다.
    expect(hudCss).toMatch(/@property --office-start-fade \{[^}]*initial-value: 0px;/u);
    expect(hudCss).toContain("mask-image: linear-gradient(to bottom, black calc(100% - var(--office-start-fade)), transparent);");
    expect(hudCss).toContain("animation-timeline: scroll(self);");
    expect(hudCss).toContain("animation-range: calc(100% - 28px) 100%;");
  });

  it("업무 시작 안내는 모든 폭에서 1열 목록이고 44px 이상 터치 대상을 유지한다", () => {
    // 균등 3열 카드 격자 대신 위에서 아래로 읽는 목록(행 높이 48px)으로 바꿨다.
    expect(officeStartCss).toContain(".studio-vspace-office-actions{display:grid;grid-template-columns:minmax(0,1fr);");
    expect(officeStartCss).toMatch(/\.studio-vspace-office-actions>:is\(button,a\)\{[^}]*min-height:48px;/u);
    expect(officeStartCss).toContain(".studio-vspace-role-guide__actions a{display:inline-flex;align-items:center;gap:4px;min-height:44px;");
    expect(officeStartCss).toContain(".studio-vspace-role-guide__places button{min-height:44px;");
  });
});
