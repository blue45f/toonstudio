// @vitest-environment node
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { auditZeroVioletSlop } from "@/shared/lib/spectrum-editorial-tokens";

const colorfulIconsCss = readFileSync(
  new URL("./atelier-colorful-icons.css", import.meta.url),
  "utf8",
);
const mainTsx = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

describe("atelier-colorful-icons.css 전역 듀오톤 아이콘 계약", () => {
  const clean = stripComments(colorfulIconsCss);

  it("Zero-Violet · 원시 hex/rgb/hsl 0건 · transition-all 0건 · backdrop-filter 0건 · :has() 0건을 충족한다", () => {
    expect(clean).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/iu);
    expect(colorfulIconsCss).not.toMatch(/\btransition-all\b|\btransition(?:-property)?\s*:\s*[^;{}]*\ball\b/iu);
    expect(clean).not.toMatch(/backdrop-filter\s*:/iu);
    expect(clean).not.toContain(":has(");

    const audit = auditZeroVioletSlop(clean);
    expect(audit.ok, `Zero-Violet 위반: ${JSON.stringify(audit.violetViolations)}`).toBe(true);
    expect(audit.rawColorViolations).toEqual([]);
  });

  it("전역 #root 및 Radix 포털 듀오톤 베이스와 구조적 중립 아이콘 제외 규칙을 갖춘다", () => {
    expect(clean).toContain("#root svg.lucide:not(");
    expect(clean).toContain("body > div:not(#root) svg.lucide:not(");
    expect(clean).not.toContain("data-radix-portal");
    expect(clean).not.toContain("#root :where([data-spectrum-domain]) svg.lucide");
    expect(clean).toContain(":is(circle, rect, polygon, ellipse)");
    expect(clean).toContain(":is(path, line, polyline):nth-of-type(2n)");

    for (const neutralSelector of [
      '[class*="lucide-chevron-"]',
      '[class*="lucide-chevrons-"]',
      '[class*="lucide-arrow-"]',
      ".lucide-x",
      ".lucide-plus",
      ".lucide-minus",
      '[class*="lucide-more-"]',
      ".lucide-ellipsis",
      ".lucide-menu",
      '[class*="lucide-grip"]',
      ".lucide-search",
      '[class*="lucide-loader-"]',
    ]) {
      expect(clean, `구조적 중립 아이콘 제외 누락: ${neutralSelector}`).toContain(neutralSelector);
    }
  });

  it("5대 시맨틱 도메인 안료 + 상태 시맨틱 토큰과 250개 이상의 고유 .lucide-* 매핑이 정의된다", () => {
    for (const pigment of [
      "--spectrum-pigment-draw",
      "--spectrum-pigment-3d",
      "--spectrum-pigment-character",
      "--spectrum-pigment-market",
      "--spectrum-pigment-collab",
      "--color-good",
      "--color-warn",
      "--color-bad",
    ]) {
      expect(clean, `누락 안료/상태 토큰: ${pigment}`).toContain(`var(${pigment}`);
    }
    for (const sampleClass of [
      ".lucide-pen-tool",
      ".lucide-layers-3",
      ".lucide-graduation-cap",
      ".lucide-shield-check",
      ".lucide-clapperboard",
      ".lucide-circle-check",
      ".lucide-clipboard-check",
      ".lucide-book-open-check",
      ".lucide-alert-triangle",
      ".lucide-triangle-alert",
      ".lucide-circle-alert",
      ".lucide-shield-alert",
      ".lucide-x-circle",
      ".lucide-circle-x",
      ".lucide-ban",
    ]) {
      expect(clean, `누락 대표 아이콘: ${sampleClass}`).toContain(sampleClass);
    }
    expect(clean).toContain("color-mix(in oklch, var(--atelier-ico-primary) 78%, currentColor)");
    expect(clean).toContain("color-mix(in oklch, var(--atelier-ico-secondary) 78%, currentColor)");

    const section2Start = clean.indexOf(":is(#root, body > div:not(#root)) svg.lucide:is(");
    const section3Start = clean.indexOf(":is(#root, body > div:not(#root)) svg.lucide:is(\n  [class*=\"lucide-chevron-\"]");
    expect(section2Start).toBeGreaterThan(-1);
    expect(section3Start).toBeGreaterThan(section2Start);
    const mappingSlice = clean.slice(section2Start, section3Start);
    const mappedClasses = new Set(mappingSlice.match(/\.lucide-[a-z0-9-]+/gu) ?? []);
    expect(mappedClasses.size).toBeGreaterThanOrEqual(250);
    expect(mappedClasses.has(".lucide-sparkles")).toBe(false);
  });

  it("자체 3계층 SVG 소유자 보호와 정확한 채움 CTA 대비 보호(연한 틴트 배지 비매칭)를 유지한다", () => {
    expect(clean).toContain("[data-studio-tool-art]");
    expect(clean).toContain(".spectrum-duotone-icon");
    expect(clean).toContain(".studio-3d-tool-icon");

    // 연한 틴트 배지(bg-accent-soft, bg-accent/10, bg-good-soft)의 색을 지우던 부분일치 선택자는 금지한다.
    expect(clean).not.toContain('[class*="bg-accent"]');
    expect(clean).not.toContain('[class*="bg-bad"]');
    expect(clean).not.toContain('[class*="bg-good"]');

    for (const ctaSelector of [
      ".bg-accent",
      ".bg-accent\\/90",
      ".bg-bad",
      ".bg-good",
      ".hover\\:bg-accent:hover",
      ".bg-primary",
      ".text-on-accent",
      '.scene-action[data-tone="fill"]',
      ".promo-primary",
      '[data-nav-tone="on-accent"]',
      'button[data-variant="primary"]',
      'a[data-variant="primary"]',
    ]) {
      expect(clean, `채움 CTA 대비 보호 누락: ${ctaSelector}`).toContain(ctaSelector);
    }
    expect(clean).toContain("--atelier-ico-primary: currentColor;");
    expect(clean).toContain("--atelier-ico-secondary: color-mix(in oklch, currentColor 76%, transparent);");
    expect(clean).toContain("--atelier-ico-wash: color-mix(in oklch, currentColor 18%, transparent);");
  });

  it("contrast · forced-colors · prefers-contrast · prefers-reduced-motion 4중 접근성 해제를 제공한다", () => {
    expect(clean).toContain(':root[data-design-theme="contrast"]');
    expect(clean).toMatch(/@media\s*\(forced-colors:\s*active\)/u);
    expect(clean).toMatch(/@media\s*\(prefers-contrast:\s*more\)/u);
    expect(clean).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/u);
    expect(clean).toContain("--atelier-ico-wash: transparent;");
    expect(clean).toContain("transition: none !important;");
  });

  it("main.tsx가 atelier-chromatic-depth.css 직후에 atelier-colorful-icons.css를 import한다", () => {
    expect(mainTsx).toContain(
      'import "./styles/atelier-chromatic-depth.css";\nimport "./styles/atelier-colorful-icons.css";',
    );
  });
});
