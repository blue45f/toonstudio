import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { oklchContrastRatio } from "@/shared/lib/spectrum-editorial-tokens";

const read = (path: string) => readFileSync(`${process.cwd()}/${path}`, "utf8");

describe("modern editorial CSS rules and 3-theme contrast", () => {
  const directionCss = read("apps/web/src/shared/components/site-experience/site-art-direction.css");
  const artUiCss = read("apps/web/src/shared/components/site-experience/site-art-ui.css");
  const designThemesCss = read("apps/web/src/app/styles/design-themes.css");

  it("applies the 4 editorial principles without forbidden glass, neon, or transition-all rules", () => {
    for (const css of [directionCss, artUiCss]) {
      expect(css).not.toMatch(/backdrop-filter|backdrop-blur|transition\s*:\s*all|animate-pulse|#[0-9a-f]{3,8}\b/iu);
      expect(css).toContain("word-break: keep-all");
      expect(css).toContain("tabular-nums");
      expect(css).toContain("outline: 1px solid color-mix(in oklch, var(--color-fg) 10%, transparent)");
      expect(css).toContain("outline-offset: -1px");
      expect(css).toContain("forced-colors: active");
    }

    expect(directionCss).toContain("--editorial-radius-outer: 1rem");
    expect(directionCss).toContain("--editorial-radius-inner: 0.625rem");
    expect(directionCss).toContain("box-shadow: none");
    expect(artUiCss).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("keeps >=4.5:1 contrast across light, dark, and contrast themes for editorial surfaces and controls", () => {
    for (const theme of ["light", "dark", "contrast"] as const) {
      const block = designThemesCss.split(`:root[data-design-theme="${theme}"],`)[1]?.split("}")[0] ?? "";
      const pick = (token: string) => block.split(`--ui-palette-${token}:`)[1]?.split(";")[0]?.trim() ?? "";

      const canvas = pick("canvas");
      const panel = pick("panel");
      const card = pick("card");
      const raised = pick("raised");
      const fg = pick("fg");
      const fg2 = pick("fg-2");
      const accent = pick("accent");
      const onAccent = pick("on-accent");

      for (const [label, bg] of [
        ["canvas", canvas],
        ["panel", panel],
        ["card", card],
        ["raised", raised],
      ] as const) {
        expect(oklchContrastRatio(fg, bg), `${theme} fg/${label}`).toBeGreaterThanOrEqual(4.5);
        expect(oklchContrastRatio(fg2, bg), `${theme} fg2/${label}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(oklchContrastRatio(onAccent, accent), `${theme} on-accent/accent`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(accent, card), `${theme} accent/card`).toBeGreaterThanOrEqual(4.5);
      expect(oklchContrastRatio(accent, panel), `${theme} accent/panel`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
