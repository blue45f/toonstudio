import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  genreBorder,
  genreColor,
  genreTextColor,
  genreTint,
  spectrumGradient,
} from "../../shared/lib/genre-color";
import {
  SPECTRUM_DOMAIN_IDS,
  SPECTRUM_DOMAIN_PIGMENTS,
  auditZeroVioletSlop,
  parseOklchColor,
} from "../../shared/lib/spectrum-editorial-tokens";

const spectrumCss = readFileSync(new URL("./spectrum-editorial-theme.css", import.meta.url), "utf8");
const depthStagesCss = readFileSync(new URL("./atelier-depth-stages.css", import.meta.url), "utf8");
const atelierMotionCss = readFileSync(new URL("./atelier-motion.css", import.meta.url), "utf8");
const inkMotionCss = readFileSync(new URL("./ink-motion.css", import.meta.url), "utf8");
const globalsCss = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const spectacleEffectsCss = readFileSync(
  new URL("../../shared/showcase-ui/showcase-effects.css", import.meta.url),
  "utf8",
);
const chipTsx = readFileSync(new URL("../../shared/components/ui/chip.tsx", import.meta.url), "utf8");

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function extractAtRuleBlocks(css: string, headerPattern: RegExp): string[] {
  const source = stripComments(css);
  const blocks: string[] = [];
  for (const match of source.matchAll(headerPattern)) {
    const start = match.index;
    if (start === undefined) continue;
    const open = source.indexOf("{", start);
    if (open === -1) continue;
    let depth = 0;
    let index = open;
    for (; index < source.length; index += 1) {
      const ch = source[index];
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push(source.slice(open + 1, index));
  }
  return blocks;
}

function mediaWidthValues(css: string): number[] {
  const values: number[] = [];
  for (const media of stripComments(css).matchAll(/@media([^{]*)\{/gu)) {
    for (const feature of (media[1] ?? "").matchAll(/\(([^)]*)\)/gu)) {
      const cond = feature[1] ?? "";
      if (!cond.includes("width") || cond.includes("height")) continue;
      for (const num of cond.matchAll(/(\d+(?:\.\d+)?)(px|rem)/gu)) {
        values.push(Number.parseFloat(num[1] ?? "0") * (num[2] === "rem" ? 16 : 1));
      }
    }
  }
  return values;
}

const STANDARD_BREAKPOINTS = [640, 768, 1024, 1280, 1536] as const;
function isStandardBreakpoint(px: number): boolean {
  return STANDARD_BREAKPOINTS.some((bp) => Math.abs(px - bp) < 0.01 || Math.abs(px - (bp - 1)) < 1.01);
}

describe("비비드 OKLCH 안료 · 스페큘러 깊이 · 키네틱 모션 코어 계약", () => {
  it("spectrum-editorial-theme.css는 Display-P3 광색역 5대 안료 확장·파생 슬롯 4종·브랜드 시그니처 토큰을 안전하게 제공한다", () => {
    expect(spectrumCss.split("\n").length).toBeLessThanOrEqual(780);
    const clean = stripComments(spectrumCss);

    const p3Blocks = extractAtRuleBlocks(clean, /@media\s*\(color-gamut:\s*p3\)[\s\S]*?\{/gu);
    expect(p3Blocks.length).toBe(1);
    const p3HeaderMatch = /@media\s*\(color-gamut:\s*p3\)[^{]*\{/u.exec(clean);
    expect(p3HeaderMatch?.[0]).toContain("forced-colors: none");
    const p3Body = p3Blocks[0] ?? "";
    expect(p3Body).toContain(':not([data-design-theme="contrast"])');

    const p3Audit = auditZeroVioletSlop(p3Body);
    expect(p3Audit.ok).toBe(true);
    expect(p3Audit.violetViolations).toEqual([]);
    expect(p3Audit.rawColorViolations).toEqual([]);

    // P3 다크/라이트 안료 각각이 sRGB 기준과 동일한 Hue·명도 L을 유지하면서 Chroma만 +0.02~+0.035 확장된다.
    for (const domainId of SPECTRUM_DOMAIN_IDS) {
      const spec = SPECTRUM_DOMAIN_PIGMENTS[domainId];
      const matches = [...p3Body.matchAll(new RegExp(`--spectrum-pigment-${domainId}\\s*:\\s*(oklch\\([^)]+\\))`, "gu"))];
      expect(matches.length, `P3 dark+light ${domainId}`).toBe(2);

      const darkSrgb = parseOklchColor(spec.vivid.ink);
      const lightSrgb = parseOklchColor(spec.paper.ink);
      const darkP3 = parseOklchColor(matches[0]?.[1] ?? "");
      const lightP3 = parseOklchColor(matches[1]?.[1] ?? "");

      expect(darkP3, `P3 dark ${domainId}`).not.toBeNull();
      expect(lightP3, `P3 light ${domainId}`).not.toBeNull();
      if (darkSrgb && darkP3 && lightSrgb && lightP3) {
        expect(darkP3.h).toBe(spec.hue);
        expect(darkP3.l).toBe(darkSrgb.l);
        expect(darkP3.c - darkSrgb.c).toBeGreaterThanOrEqual(0.019);
        expect(darkP3.c - darkSrgb.c).toBeLessThanOrEqual(0.036);

        expect(lightP3.h).toBe(spec.hue);
        expect(lightP3.l).toBe(lightSrgb.l);
        expect(lightP3.c - lightSrgb.c).toBeGreaterThanOrEqual(0.019);
        expect(lightP3.c - lightSrgb.c).toBeLessThanOrEqual(0.036);
      }
    }

    for (const token of [
      "--spectrum-domain-pigment-wash",
      "--spectrum-domain-pigment-ring",
      "--spectrum-domain-pigment-specular",
      "--spectrum-domain-duotone",
      "--signature-index-hairline",
      "--cover-motif-ink",
      "--cover-specular-inset",
      "--cover-border-hairline",
      "--cover-title-shadow",
    ]) {
      expect(clean, `필수 토큰 누락: ${token}`).toContain(`${token}:`);
    }
  });

  it("atelier-depth-stages.css는 미정의 --accent/--surface-card가 0건이며 Paper/Ink 스페큘러·표면 클래스·3중 접근성 해제를 갖춘다", () => {
    expect(depthStagesCss.split("\n").length).toBeLessThanOrEqual(350);
    const clean = stripComments(depthStagesCss);

    // 미정의 변수 버그 완전 제거 검증
    expect(clean).not.toMatch(/var\(\s*--accent\b/u);
    expect(clean).not.toMatch(/var\(\s*--surface-card\b/u);
    expect(clean).toContain("var(--spectrum-domain-pigment, var(--color-accent))");
    expect(clean).toContain("var(--color-card)");

    // Paper/Ink 광학 보정 및 공용 표면 클래스
    expect(clean).toContain('--atelier-specular-top: inset 0 1px 0 oklch(1 0 0 / 0.78);');
    expect(clean).toContain("--atelier-pigment-edge:");
    expect(clean).toContain(".atelier-surface-card");
    expect(clean).toContain(".atelier-surface-dock");

    // backdrop-filter 1:1 -webkit-backdrop-filter 페어링
    const standardBackdropCount = (clean.match(/(?<![-\w])backdrop-filter\s*:/gu) ?? []).length;
    const webkitBackdropCount = (clean.match(/-webkit-backdrop-filter\s*:/gu) ?? []).length;
    // 쓰지 않던 `.atelier-depth-glass-plinth`를 지운 뒤 남은 유리 면은 셋이다.
    expect(standardBackdropCount).toBeGreaterThanOrEqual(3);
    expect(webkitBackdropCount).toBe(standardBackdropCount);

    // design-themes.css 중복 3종 제거(midnight만 유지)
    expect(clean).not.toContain('data-design-theme="aurora"');
    expect(clean).not.toContain('data-design-theme="blossom"');
    expect(clean).not.toContain('data-design-theme="starlight"');
    expect(clean).toContain(':root[data-design-theme="midnight"]');

    // Zero-Violet & Zero-Raw-Color
    const audit = auditZeroVioletSlop(clean);
    expect(audit.ok).toBe(true);
    expect(audit.violetViolations).toEqual([]);
    expect(audit.rawColorViolations).toEqual([]);
  });

  it("atelier-motion.css·ink-motion.css·globals.css는 키네틱 토큰·신규 유틸·@theme 안료 별칭·표준 브레이크포인트 계약을 만족한다", () => {
    expect(atelierMotionCss.split("\n").length).toBeLessThanOrEqual(780);
    expect(inkMotionCss.split("\n").length).toBeLessThanOrEqual(350);

    const cleanAtelier = stripComments(atelierMotionCss);
    const cleanInk = stripComments(inkMotionCss);
    const cleanGlobals = stripComments(globalsCss);

    // 모션 시간·이징 토큰 공식 승격
    for (const token of [
      "--atelier-motion-micro: 90ms",
      "--atelier-motion-short: 180ms",
      "--atelier-motion-medium: 260ms",
      "--atelier-ease-crisp:",
      "--atelier-ease-settle:",
    ]) {
      expect(cleanAtelier).toContain(token);
    }

    // .fx-detent-chip :active는 hover 미디어 쿼리 바깥에 배치
    const hoverOnlyBlocks = extractAtRuleBlocks(
      cleanAtelier,
      /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{/gu,
    ).join("\n");
    expect(cleanAtelier).toContain(".fx-detent-chip:active:not(:disabled):not([aria-disabled=\"true\"])");
    expect(cleanAtelier).toContain("scale: 0.965;");
    expect(hoverOnlyBlocks).not.toContain("scale: 0.965");

    // .fx-domain-sheen & .fx-swipe-snap-rail
    expect(cleanAtelier).toContain(".fx-domain-sheen::after");
    expect(cleanAtelier).toContain(".fx-swipe-snap-rail");
    expect(cleanAtelier).toContain("scroll-snap-type: x proximity;");
    expect(cleanAtelier).toContain("overscroll-behavior-x: contain;");

    // 3중 접근성 해제에 신규 유틸 반영
    const reducedBlock = extractAtRuleBlocks(cleanAtelier, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/gu).join("\n");
    const forcedBlock = extractAtRuleBlocks(cleanAtelier, /@media\s*\(forced-colors:\s*active\)\s*\{/gu).join("\n");
    expect(reducedBlock).toContain(".fx-detent-chip");
    expect(reducedBlock).toContain(".fx-domain-sheen::after");
    expect(forcedBlock).toContain(".fx-detent-chip");
    expect(forcedBlock).toContain(".fx-domain-sheen::after");
    expect(forcedBlock).toContain(".fx-swipe-snap-rail");

    // ink-motion.css 신규 유틸리티 및 3중 접근성 해제
    expect(cleanInk).toContain(".ink-domain-underline");
    expect(cleanInk).toContain(".ink-domain-underline::after");
    expect(cleanInk).toContain(".ink-pigment-ribbon");
    const inkAudit = auditZeroVioletSlop(cleanInk);
    expect(inkAudit.ok).toBe(true);

    // globals.css --ease-out-expo 정합화 및 @theme 5대 안료·도메인 별칭
    expect(cleanGlobals).toContain("--ease-out-expo: cubic-bezier(0.22, 1, 0.36, 1);");
    for (const alias of [
      "--color-pigment-draw: var(--spectrum-pigment-draw);",
      "--color-pigment-3d: var(--spectrum-pigment-3d);",
      "--color-pigment-character: var(--spectrum-pigment-character);",
      "--color-pigment-market: var(--spectrum-pigment-market);",
      "--color-pigment-collab: var(--spectrum-pigment-collab);",
      "--color-domain: var(--spectrum-domain-pigment);",
      "--color-domain-soft: var(--spectrum-domain-pigment-soft);",
      "--color-domain-border: var(--spectrum-domain-pigment-border);",
      "--color-domain-on: var(--spectrum-domain-pigment-on);",
    ]) {
      expect(cleanGlobals, `@theme 별칭 누락: ${alias}`).toContain(alias);
    }

    // 수정 CSS 4종에 표준 5브레이크포인트 외 신규 px 미디어 쿼리 0건
    for (const [label, css] of [
      ["spectrum-editorial-theme.css", spectrumCss],
      ["atelier-depth-stages.css", depthStagesCss],
      ["atelier-motion.css", atelierMotionCss],
      ["ink-motion.css", inkMotionCss],
    ] as const) {
      for (const px of mediaWidthValues(css)) {
        expect(isStandardBreakpoint(px), `${label}: 비표준 너비 브레이크포인트 ${px}px`).toBe(true);
      }
    }
  });

  it("spectacle-effects.css에 원시 hex/rgb/rgba/hsl 및 보라색이 0건이다", () => {
    const clean = stripComments(spectacleEffectsCss).replace(/url\("data:image\/svg\+xml[^"]*"\)/gu, 'url("")');
    expect(clean).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/iu);
    const audit = auditZeroVioletSlop(clean);
    expect(audit.ok).toBe(true);
    expect(audit.violetViolations).toEqual([]);
    expect(audit.rawColorViolations).toEqual([]);
    expect(clean).toContain("var(--spectrum-domain-pigment, var(--color-accent))");
    expect(clean).toContain("color: var(--color-fg-2);");
  });

  it("genre-color.ts는 기존 export를 보존하고 genreTint/genreBorder를 light-dark(Paper 0.52 / Ink 0.72)로 반환한다", () => {
    expect(genreColor("액션")).toBe("oklch(0.78 0.18 12)");
    expect(genreTextColor("로맨스")).toBe("light-dark(oklch(0.44 0.16 5), oklch(0.82 0.16 5))");
    expect(genreTint("액션")).toBe("light-dark(oklch(0.52 0.18 12 / 0.16), oklch(0.72 0.18 12 / 0.16))");
    expect(genreTint("액션", 0.26)).toBe("light-dark(oklch(0.52 0.18 12 / 0.26), oklch(0.72 0.18 12 / 0.26))");
    expect(genreBorder("일상")).toBe("light-dark(oklch(0.52 0.12 162 / 0.35), oklch(0.72 0.12 162 / 0.35))");
    expect(genreBorder("미등록장르", 0.28)).toBe("light-dark(oklch(0.52 0.04 70 / 0.28), oklch(0.72 0.04 70 / 0.28))");
    expect(spectrumGradient(["로맨스", "액션"])).toContain("linear-gradient(90deg,");
  });

  it("chip.tsx는 인라인 oklch 리터럴 대신 시맨틱 소프트 토큰을 사용하고 TagChip 촉각 프레스를 적용한다", () => {
    expect(chipTsx).not.toMatch(/oklch\(/u);
    expect(chipTsx).toContain("bg-good-soft text-good border-good/30");
    expect(chipTsx).toContain("bg-warning-soft text-warn border-warn/30");
    expect(chipTsx).toContain("bg-bad-soft text-bad border-bad/35");
    expect(chipTsx).toContain("active:scale-[0.97]");
  });
});
