import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function source(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

describe("ToonStudio visual identity contract", () => {
  it("내 작업 첫 화면은 시작 안내 패널(로비) 없이 ⋯ 안의 실습 과정 하나로 안내한다", () => {
    const page = source(
      "apps/web/src/domains/creator/studio-shell/StudioProjectLibraryManagementPage.tsx",
    );
    const content = source(
      "apps/web/src/domains/creator/studio-shell/StudioProjectLibraryManagementContent.tsx",
    );
    // 로비(히어로·5단계 가이드·AI 디렉터·추천 도구)는 지웠다. 시작 안내는 배우기의 Studio 실습 과정으로 간다.
    expect(page).not.toMatch(/StudioCreatorLobby|VoiceGuideButton|<details/u);
    expect(content).toContain('const STUDIO_PRACTICE_COURSE_HREF = "/learn/studio";');
    expect(content).toContain("to: STUDIO_PRACTICE_COURSE_HREF");
    // 새 작품 시작은 원탭 '그리기'와 /create가 맡는다.
    expect(content).toContain('useStudioQuickStartLink("webtoon")');
    expect(content).toContain("STUDIO_START_GATEWAY_HREF");
  });

  it("unifies idle tool surfaces without changing selection, disabled controls or canvas geometry", () => {
    const css = source(
      "apps/web/src/domains/creator/studio-shell/studio-visual-identity-shell.css",
    );
    const polish = css.slice(css.indexOf("/* A single surface language"));
    expect(polish).toContain("@media not (forced-colors: active)");
    expect(polish).toContain(':root:not([data-design-theme="contrast"])');
    expect(polish).toContain('[data-studio-canvas-focus-bar="true"] [role="toolbar"]');
    expect(polish).toContain(".studio-drawing-clarity-tools > [data-studio-rail-tool-id]");
    expect(polish).toContain('[data-studio-mobile-editing-dock="true"] [data-studio-mobile-primary-actions]');
    const idleRules = [...polish.matchAll(/([^{}]+)\{([^{}]*background: var\(--studio-idle-tool-(?:surface|hover)\)[^{}]*)\}/gu)];
    expect(idleRules).toHaveLength(5);
    for (const [, selector] of idleRules) {
      expect(selector).toContain(':not(:disabled, [aria-disabled="true"], [aria-pressed="true"], [aria-expanded="true"], [data-pressed="true"], :active)');
    }
    // Only cosmetic background/shadow properties; never move an interactive hit area or canvas.
    expect(polish).not.toMatch(/(?:^|[;{]\s*)(?:width|height|min-width|min-height|padding|margin|position|inset|display|transform|pointer-events|outline)\s*:/mu);
  });

  it("preserves focus, responsive, accessibility, and editor-shell rules", () => {
    const css = source(
      "apps/web/src/domains/creator/studio-shell/studio-visual-identity.css",
    );

    expect(css).toContain('[data-studio-editor="true"]');
    expect(css).toContain("[data-studio-canvas-viewport]");
    expect(css).toContain("@media (max-width: 620px)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("@media (forced-colors: active)");
  });
});
