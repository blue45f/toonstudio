// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SiteContextualSubNav, MAX_PRIMARY_RIBBON_ITEMS } from "@/shared/components/site-contextual-subnav";
import { SiteMenuDestinations } from "@/shared/components/SiteMenuDestinations";
import { useI18n } from "@/shared/lib/i18n";

import { ProductTourTechLinks } from "./ProductTourTechLinks";
import { PRODUCT_TOUR_TECH_LINKS } from "./public/product-tour-tech-links";

const ROOT = process.cwd();

function readRepo(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

/** 넓은 화면(1024px 이상) 홈 제목의 clamp(최소rem, 기울기vw + 절편rem, 최대rem)를 폭 하나에서 px로 푼다. */
function desktopHomeTitlePx(css: string, viewportWidth: number): number {
  const match = css.match(/@media \(min-width: 1024px\) \{[^@]*?\.home-reel__title \{ font-size: clamp\(([0-9.]+)rem, ([0-9.]+)vw \+ ([0-9.]+)rem, ([0-9.]+)rem\); \}/u);
  if (!match) throw new Error("넓은 화면 홈 제목 크기 규칙을 찾지 못했다");
  const [min, slope, base, max] = match.slice(1).map(Number) as [number, number, number, number];
  return Math.min(max * 16, Math.max(min * 16, (slope * viewportWidth) / 100 + base * 16));
}

function extractOklchHues(css: string): number[] {
  const hues: number[] = [];
  for (const match of css.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

const OWNED_CSS_FILES = [
  "apps/web/src/domains/marketing/home-scene-reel/home-scene-reel.css",
  "apps/web/src/domains/marketing/home-scene-reel/home-scene-stage.css",
  "apps/web/src/domains/marketing/home-bands/home-bands.css",
  "apps/web/src/app/styles/mobile-first-shell.css",
  "apps/web/src/shared/components/public-site-shell.css",
  "apps/web/src/shared/components/site-menu-progressive.css",
  "apps/web/src/shared/components/site-contextual-subnav.css",
  "apps/web/src/domains/creator/studio-shell/create-start-mobile-first.css",
  "apps/web/src/domains/marketing/product-tour-page.css",
  "apps/web/src/domains/marketing/product-tour-player.css",
  "apps/web/src/domains/marketing/marketing-page.css",
  "apps/web/src/domains/creator/showcase/showcase-page.css",
] as const;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
});

describe("홈·전역 셸·만들기·투어·쇼케이스 비비드 브랜드 & 초직관 UX 계약", () => {
  it("맥락 서브내비 1차 노출 상한은 5개이며, 현재 경로가 5개 밖이면 자동 승격되고 허브 액센트와 스크롤 마스크를 연결한다", () => {
    expect(MAX_PRIMARY_RIBBON_ITEMS).toBe(5);
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/publish"]}>
        <SiteContextualSubNav />
      </MemoryRouter>,
    );
    const primaryLinks = container.querySelectorAll(".site-contextual-subnav__list--primary a");
    expect(primaryLinks).toHaveLength(5);
    const current = container.querySelector('.site-contextual-subnav__list--primary a[aria-current="page"]');
    expect(current?.getAttribute("href")).toBe("/studio/publish");

    const subnavCss = stripComments(readRepo("apps/web/src/shared/components/site-contextual-subnav.css"));
    expect(subnavCss).toContain("background: var(--subnav-accent);");
    expect(subnavCss).toContain("mask-image:");
    expect(subnavCss).toContain("-webkit-mask-image:");
  });

  it("전역 헤더는 불투명 면·한 색 밑줄이고 전체 메뉴 2열 그리드와 data-current-journey 일치가 유지된다", () => {
    const mobileShellCss = stripComments(readRepo("apps/web/src/app/styles/mobile-first-shell.css"));
    const publicShellCss = stripComments(readRepo("apps/web/src/shared/components/public-site-shell.css"));
    const menuProgressiveCss = stripComments(readRepo("apps/web/src/shared/components/site-menu-progressive.css"));

    expect(mobileShellCss.split("\n").length).toBeLessThanOrEqual(800);
    expect(mobileShellCss).toContain(".site-header .site-header__notifications { display: none; }");
    expect(mobileShellCss).toMatch(/@media \(max-width: 1179px\) \{\s*\.site-header \.site-header__search \{ display: none; \}/u);
    expect(publicShellCss).toMatch(/@media \(width >= 1180px\) \{[^@]*?\.site-header \.site-header__search \{ display: inline-flex; \}/u);
    expect(mobileShellCss).not.toMatch(/\.site-header__ink\s*\{/u);
    // 머리는 불투명 면 하나다(유리·반투명 없음).
    expect(publicShellCss).toMatch(/^\.site-header \{[^}]*background: var\(--color-panel\);/mu);
    expect(publicShellCss).not.toMatch(/backdrop-filter\s*:\s*blur/u);
    expect(mobileShellCss).not.toMatch(/\.site-header\s*\{[^}]*backdrop-filter/u);
    expect(publicShellCss).toContain(".site-header[data-site-home]:not([data-scrolled])");
    expect(publicShellCss).toContain("data-current-group=\"true\"");
    expect(publicShellCss).toContain("data-current-journey=\"true\"");
    expect(menuProgressiveCss).toMatch(/@media\s*\(\s*min-width\s*:\s*768px\s*\)[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/u);

    const { container } = render(
      <MemoryRouter initialEntries={["/market"]}>
        <SiteMenuDestinations
          locale="ko"
          currentGroupId="grow"
          isActive={(href) => href === "/market"}
          menuId="vivid-menu"
          currentPathname="/market"
        />
      </MemoryRouter>,
    );
    const currentGroup = container.querySelector('details.site-menu-group[data-current-group="true"]');
    const currentSummary = container.querySelectorAll('[data-current-journey="true"]');
    expect(currentGroup?.getAttribute("data-menu-group")).toBe("grow");
    expect(currentSummary).toHaveLength(1);
    expect(currentSummary[0]?.closest("details")).toBe(currentGroup);
    expect(container.querySelectorAll(".site-purpose-graphic[data-spectrum-domain]")).toHaveLength(7);
  });

  it("공개 홈 CSS는 원고의 입체감과 제목 여백을 지키고 모션 감소에서는 원고를 고정한다", () => {
    const reelCss = stripComments(readRepo("apps/web/src/domains/marketing/home-scene-reel/home-scene-reel.css"));
    const stageCss = stripComments(readRepo("apps/web/src/domains/marketing/home-scene-reel/home-scene-stage.css"));
    const bandsCss = stripComments(readRepo("apps/web/src/domains/marketing/home-bands/home-bands.css"));

    expect(reelCss).toContain("align-self: center;");
    expect(reelCss).toContain("white-space: nowrap;");
    expect(stageCss).not.toContain("clip-path: inset(6.75rem");
    expect(stageCss).toMatch(/\.comic-plate \{[^}]*transform-style: preserve-3d;[^}]*rotateX\(var\(--tilt-rx/u);
    expect(stageCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[^{]*\{\s*\.comic-plate, \.comic-plate__paper \{[^}]*transform: none;/u);
    expect(stageCss).toContain("object-fit: cover;");
    expect(bandsCss).toContain(".hb-start-card:active { scale: 0.98; }");
    // 실제 화면 조각 위의 색 머리선(::before)과 번호 알약은 장식이라 걷었다. 경계는 선 하나만.
    expect(bandsCss).not.toContain(".hb-product-step::before");
    // 화면 조각의 그림은 상자를 덮는다(흐름에서 빠진 그림). 그리드가 늘린 큰 조각 아래에 빈 띠가 생기던 회귀를 막는다.
    expect(bandsCss).toMatch(/^\.hb-product-shot \{[^}]*position: relative;/mu);
    expect(bandsCss).toMatch(/^\.reference-dashboard \.hb-product-step \.hb-product-shot > img \{[^}]*position: absolute;[^}]*inset: 0;[^}]*block-size: 100%;/mu);
    // 넓은 화면 제목은 첫 화면의 주인공이다. 1280에서 5rem, 1440에서 5.35rem 안팎을 지킨다(원고와 겹치지 않는지는 브라우저 계약이 잰다).
    expect(desktopHomeTitlePx(reelCss, 1280)).toBeGreaterThanOrEqual(80);
    expect(desktopHomeTitlePx(reelCss, 1440)).toBeGreaterThanOrEqual(85);
    expect(desktopHomeTitlePx(reelCss, 1440)).toBeLessThanOrEqual(5.35 * 16);
    // 무대·밴드 바탕은 한 색: 빛 번짐(원형 그라디언트)과 조작 요소의 유리 효과가 없다.
    for (const css of [reelCss, stageCss, bandsCss]) {
      expect(css).not.toMatch(/radial-gradient\(/u);
      expect(css).not.toMatch(/backdrop-filter\s*:/u);
    }
  });

  it("marketing-page.css는 보라(270~320°) 0건·Warm Ink 통일과 .mk-rail 스크롤 페이드 마스크를 지킨다", () => {
    const marketingCss = stripComments(readRepo("apps/web/src/domains/marketing/marketing-page.css"));
    const violetHues = extractOklchHues(marketingCss).filter((hue) => hue >= 270 && hue <= 320);
    expect(violetHues).toEqual([]);
    expect(marketingCss).toContain("oklch(0.14 0.012 68");
    expect(marketingCss).toContain("mask-image: linear-gradient(to right");
  });

  it("/create의 핵심 선택 뒤에 도구·학습을 배치하고 그림 카드의 강조·초점 계약을 지킨다", () => {
    const createPage = readRepo("apps/web/src/domains/creator/CreateStartPage.tsx");
    const grandAtelier = readRepo("apps/web/src/domains/creator/studio-shell/CreateStartGrandAtelierSection.tsx");
    const createCss = stripComments(readRepo("apps/web/src/domains/creator/studio-shell/create-start-visual.css"));

    expect(createPage.split("\n").length).toBeLessThanOrEqual(780);
    // 도구 개수·중복 CTA를 강제하던 이전 복사 계약 대신 초기 선택의 우선순위를 유지한다.
    // 실제 열기·입력 보존·딥링크는 CreateStartPage / CreateStartToolbox 상호작용 테스트가 검증한다.
    const primaryPosition = createPage.indexOf('data-testid="create-start-persona-guide"');
    const toolboxPosition = createPage.indexOf("<CreateStartToolbox");
    expect(primaryPosition).toBeGreaterThan(-1);
    expect(toolboxPosition).toBeGreaterThan(primaryPosition);
    expect(createPage.indexOf("<CreateStartLearningTools")).toBeGreaterThan(toolboxPosition);
    expect(grandAtelier).not.toMatch(/data-testid="create-pro-tools-disclosure"\s+className="[^"]*rounded-xl border border-line bg-panel/u);
    expect(createCss).toMatch(/\.create-start-choice-drawing\s+\.create-start-choice-label\s*\{[^}]*background:\s*var\(--color-accent\)/u);
    expect(createCss).toMatch(/\.create-start-choice-select:focus-visible\s*\{[^}]*outline:/u);
  });

  it("ProductTourTechLinks는 기본 접힘 <details>로 요약 개수를 보여 주고 concept 카드 슬레이트와 쇼케이스 입체감을 유지한다", () => {
    const { container } = render(
      <MemoryRouter>
        <ProductTourTechLinks chapterId="draw" />
      </MemoryRouter>,
    );
    const fold = container.querySelector<HTMLDetailsElement>("details.product-tour__tech-fold");
    expect(fold).not.toBeNull();
    expect(fold?.open).toBe(false);
    const expectedCount = PRODUCT_TOUR_TECH_LINKS.draw.atlas.length;
    expect(screen.getByText(`이 장면에 쓰인 기술 · ${expectedCount}`)).toBeTruthy();

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <ProductTourTechLinks chapterId="draw" />
      </MemoryRouter>,
    );
    expect(screen.getByText(`Technology in this scene · ${expectedCount}`)).toBeTruthy();

    const tourCss = stripComments(readRepo("apps/web/src/domains/marketing/product-tour-page.css"));
    expect(tourCss).toMatch(/\.product-tour__chapter-time\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*10/u);

    const showcaseCss = stripComments(readRepo("apps/web/src/domains/creator/showcase/showcase-page.css"));
    expect(showcaseCss).toContain("translate: 0 -3px;");
    expect(showcaseCss).not.toMatch(/\.grid\s*>\s*a:hover\s*\{[^}]*transform:\s*none/u);
  });

  it("소유 CSS 12종 모두 원시 HEX·보라(270~320°)·transition: all 0건이며 backdrop-filter는 -webkit-와 1:1 페어링된다", () => {
    for (const file of OWNED_CSS_FILES) {
      const css = stripComments(readRepo(file));
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/gu) ?? [], `${file} raw HEX`).toEqual([]);
      expect(css.match(/transition(?:-property)?\s*:\s*[^;]*\ball\b/gu) ?? [], `${file} transition: all`).toEqual([]);
      expect(extractOklchHues(css).filter((hue) => hue >= 270 && hue <= 320), `${file} violet hues`).toEqual([]);

      const standardBackdrop = (css.match(/(?<![-\w])backdrop-filter\s*:/gu) ?? []).length;
      const webkitBackdrop = (css.match(/-webkit-backdrop-filter\s*:/gu) ?? []).length;
      expect(webkitBackdrop, `${file} -webkit-backdrop-filter 1:1 pairing`).toBe(standardBackdrop);
    }
  });
});
