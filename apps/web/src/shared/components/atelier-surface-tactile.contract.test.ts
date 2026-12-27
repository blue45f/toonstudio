import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { oklchContrastRatio } from "@/shared/lib/spectrum-editorial-tokens";

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, "utf8");

describe("atelier surface, header, tooltip, and tactile polish contracts", () => {
  const siteHeader = read("apps/web/src/shared/components/site-header.tsx");
  const desktopNav = read("apps/web/src/shared/components/site-header-desktop-nav.tsx");
  const headerNav = read("apps/web/src/shared/components/site-header-navigation.ts");
  const tooltipLayer = read("apps/web/src/shared/components/AccessibleTooltipLayer.tsx");
  const artUiCss = read("apps/web/src/shared/components/site-experience/site-art-ui.css");
  const experienceCss = read("apps/web/src/shared/components/site-experience/site-experience.css");
  const designThemesCss = read("apps/web/src/app/styles/design-themes.css");

  it("keeps header controls tactile at 150ms with reduced-motion guards and zero forbidden tokens", () => {
    expect(siteHeader).toContain("duration-150");
    expect(siteHeader).toContain("enabled:active:scale-[0.98]");
    expect(siteHeader).toContain("active:scale-[0.98]");
    expect(siteHeader).toContain("motion-reduce:transition-none");
    expect(siteHeader).not.toMatch(/transition-all|backdrop-blur|animate-pulse|Sparkles|bg-surface/u);
    expect(desktopNav).toContain("data-section={currentSection ?? undefined}");
    expect(desktopNav).toContain('className="site-header__primary"');
  });

  it("keeps dropdown extra item descriptions concise and free of Hangul in English", () => {
    const extraBlock = headerNav.match(/const HEADER_EXTRA_CHILDREN = \{([\s\S]*?)\} as const satisfies/u)?.[1] ?? "";
    const enDescriptions = [...extraBlock.matchAll(/\ben:\s*"([^"]+)"/gu)].map((match) => match[1]);
    expect(enDescriptions.length).toBeGreaterThanOrEqual(8);
    for (const copy of enDescriptions) {
      expect(copy).not.toMatch(/[가-힣]/u);
    }
    const koDescriptions = [...extraBlock.matchAll(/description:\s*\{\s*ko:\s*"([^"]+)"/gu)].map((match) => match[1]);
    expect(koDescriptions.length).toBeGreaterThanOrEqual(8);
    for (const copy of koDescriptions) {
      expect(copy.length).toBeLessThanOrEqual(24);
    }
  });

  it("keeps AccessibleTooltipLayer under 795 lines with warm paper styling and synced arrow tokens", () => {
    const lineCount = tooltipLayer.split(/\r?\n/u).length - (tooltipLayer.endsWith("\n") ? 1 : 0);
    expect(lineCount).toBeLessThanOrEqual(795);
    expect(tooltipLayer).toContain("rounded-xl border border-line bg-card");
    expect(tooltipLayer).toContain('var(--app-tooltip-bg, var(--color-card))');
    expect(tooltipLayer).toContain('var(--app-tooltip-border, var(--color-line))');
    expect(tooltipLayer).toContain("[word-break:keep-all]");
    expect(tooltipLayer).toContain("motion-reduce:transition-none");
    expect(tooltipLayer).not.toMatch(/transition-all|backdrop-blur|animate-pulse|Sparkles|bg-surface/u);
  });

  it("maintains >=4.5:1 tooltip text contrast across light, dark, and contrast themes", () => {
    for (const theme of ["light", "dark", "contrast"] as const) {
      const block = designThemesCss.split(`:root[data-design-theme="${theme}"],`)[1]?.split("}")[0] ?? "";
      const pick = (token: string) => block.split(`--ui-palette-${token}:`)[1]?.split(";")[0]?.trim() ?? "";
      const card = pick("card");
      const panel = pick("panel");
      const raised = pick("raised");
      const fg = pick("fg");
      const fg2 = pick("fg-2");

      expect(oklchContrastRatio(fg, card), `${theme} fg/card`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(fg2, card), `${theme} fg2/card`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(fg, panel), `${theme} fg/panel`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(fg2, panel), `${theme} fg2/panel`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(fg, raised), `${theme} fg/raised`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("polishes header opacity, disclosures without double-rotation, cards, and contrast fallbacks", () => {
    expect(experienceCss).toContain('[data-site-experience="vivid"] [data-site-chrome="header"] { border-bottom-color: var(--color-line); background: var(--color-panel); box-shadow: none; }');
    expect(experienceCss).not.toMatch(/transition(?:-property)?\s*:\s*all\b|backdrop-filter\s*:\s*[^;\n]*blur\(/iu);
    expect(experienceCss).toContain("rotate: 180deg;");
    expect(experienceCss).toContain(".learn-library-details");
    expect(experienceCss).toContain(".search-facet-group");
    expect(experienceCss).toContain(".site-footer__more");
    expect(experienceCss).toContain(':not([class*="rotate-"])');
    expect(experienceCss).toContain(':root[data-design-theme="contrast"] [data-app-tooltip-layer="true"]');
    expect(experienceCss).toContain("@media (forced-colors: active)");
    expect(experienceCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(experienceCss).toContain("transform: scale(0.98);");
  });

  it("keeps site-art-ui.css touch targets at 44px with tactile 150ms feedback and reduced-motion reset", () => {
    expect(artUiCss).toContain("min-height: 44px;");
    expect(artUiCss).toContain("150ms cubic-bezier(0.22, 1, 0.36, 1)");
    expect(artUiCss).toContain("transform: scale(0.98);");
    expect(artUiCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(artUiCss).toContain(':root[data-design-theme="contrast"] .site-shortcuts');
    expect(artUiCss).not.toMatch(/transition(?:-property)?\s*:\s*all\b|backdrop-filter|box-shadow|gradient|#[0-9a-f]{3,8}\b|rgba?\(/iu);
  });
});
