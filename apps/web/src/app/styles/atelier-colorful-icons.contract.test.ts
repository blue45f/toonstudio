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

  it("5대 시맨틱 도메인 안료 패밀리와 대표 Lucide 아이콘 선택자가 모두 정의된다", () => {
    for (const pigment of [
      "--spectrum-pigment-draw",
      "--spectrum-pigment-3d",
      "--spectrum-pigment-character",
      "--spectrum-pigment-market",
      "--spectrum-pigment-collab",
    ]) {
      expect(clean, `누락 안료: ${pigment}`).toContain(`var(${pigment})`);
    }
    for (const sampleClass of [
      ".lucide-pen-tool",
      ".lucide-layers-3",
      ".lucide-graduation-cap",
      ".lucide-shield-check",
      ".lucide-clapperboard",
    ]) {
      expect(clean, `누락 대표 아이콘: ${sampleClass}`).toContain(sampleClass);
    }
    expect(clean).toContain("color-mix(in oklch, var(--atelier-ico-primary) 78%, currentColor)");
    expect(clean).toContain("path:nth-of-type(2n)");
  });

  it("자체 3계층 SVG 소유자·구조 중립 아이콘·채움 CTA(on-accent) 대비 보호 규칙을 유지한다", () => {
    expect(clean).toContain("[data-studio-tool-art]");
    expect(clean).toContain(".spectrum-duotone-icon");
    expect(clean).toContain(".studio-3d-tool-icon");
    expect(clean).toContain('[class*="lucide-chevron-"]');
    expect(clean).toContain('[class*="lucide-arrow-"]');
    expect(clean).toContain(".lucide-search");

    for (const ctaSelector of [
      ".bg-accent",
      ".text-on-accent",
      '[data-nav-tone="on-accent"]',
      '[class*="bg-accent"]',
      '[class*="bg-bad"]',
      '[class*="bg-good"]',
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
