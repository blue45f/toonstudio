// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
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

function extractOklchHues(css: string): number[] {
  const hues: number[] = [];
  for (const match of css.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

const OWNED_CSS_FILES = [
  "apps/web/src/domains/marketing/home-scene-reel/home-cover.css",
  "apps/web/src/domains/marketing/home-bands/home-bands.css",
  "apps/web/src/app/styles/mobile-first-shell.css",
  "apps/web/src/shared/components/public-site-shell.css",
  "apps/web/src/shared/components/site-menu-progressive.css",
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
  it("맥락 서브내비는 묶음마다 이름표 단추 하나이고, 현재 경로가 어느 항목이든 열면 그 항목 하나만 현재 위치다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/publish"]}>
        <SiteContextualSubNav />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    const button = screen.getByRole("button", { name: "회차 게시, 창작 스튜디오" });
    fireEvent.keyDown(button, { key: "Enter" });
    const items = screen.getAllByRole("menuitem");
    expect(items).toHaveLength(9);
    const current = items.filter((item) => item.getAttribute("aria-current") === "page");
    expect(current.map((item) => item.getAttribute("href"))).toEqual(["/studio/publish"]);
    expect(readRepo("apps/web/src/shared/components/site-contextual-subnav.tsx")).not.toMatch(/MAX_PRIMARY_RIBBON_ITEMS|site-contextual-subnav\.css/u);
  });

  it("전역 헤더는 불투명 면·한 색 밑줄이고 전체 메뉴의 타일 격자와 현재 묶음 표시 하나가 유지된다", () => {
    const mobileShellCss = stripComments(readRepo("apps/web/src/app/styles/mobile-first-shell.css"));
    const publicShellCss = stripComments(readRepo("apps/web/src/shared/components/public-site-shell.css"));
    const menuProgressiveCss = stripComments(readRepo("apps/web/src/shared/components/site-menu-progressive.css"));

    expect(mobileShellCss.split("\n").length).toBeLessThanOrEqual(800);
    expect(mobileShellCss).toContain(".site-header .site-header__notifications { display: none; }");
    expect(mobileShellCss).toMatch(/@media \(max-width: 1023px\) \{\s*\.site-header \.site-header__search \{ display: none; \}/u);
    expect(publicShellCss).toMatch(/@media \(width >= 1024px\) \{[^@]*?\.site-header \.site-header__search \{ display: inline-flex; \}/u);
    expect(mobileShellCss).not.toMatch(/\.site-header__ink\s*\{/u);
    // 머리는 불투명 면 하나다(유리·반투명 없음).
    expect(publicShellCss).toMatch(/^\.site-header \{[^}]*background: var\(--color-panel\);/mu);
    expect(publicShellCss).not.toMatch(/backdrop-filter\s*:\s*blur/u);
    expect(mobileShellCss).not.toMatch(/\.site-header\s*\{[^}]*backdrop-filter/u);
    expect(publicShellCss).toContain(".site-header[data-site-home]:not([data-scrolled])");
    // 61e77567의 3열 중심 메뉴: 아주 좁은 화면만 2열로 접고 글씨와 간격을 조절한다.
    expect(menuProgressiveCss).toMatch(/^\.site-menu-stage \.site-menu-tiles\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/mu);
    expect(menuProgressiveCss).toMatch(/@media\s*\(\s*max-width\s*:\s*309px\s*\)[^@]*\.site-menu-stage \.site-menu-tiles\s*\{\s*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/u);
    expect(menuProgressiveCss).toMatch(/@media\s*\(\s*max-width\s*:\s*349px\s*\)[^@]*\.site-menu-stage \.site-menu-tiles\s*\{\s*gap:\s*0\.625rem/u);
    expect(menuProgressiveCss).toMatch(/\.site-menu-tile\[aria-current\] \.picture-tile__art\s*\{[^}]*var\(--color-accent\)/u);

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
    const currentGroup = container.querySelectorAll('.site-menu-group[data-current-group="true"]');
    const currentTile = container.querySelectorAll(".site-menu-tile[aria-current]");
    expect(currentGroup).toHaveLength(1);
    expect(currentGroup[0]?.getAttribute("data-menu-group")).toBe("grow");
    expect(currentTile).toHaveLength(1);
    expect(currentTile[0]?.getAttribute("data-menu-opener")).toBe("grow");
    expect(container.querySelectorAll(".site-purpose-graphic[data-spectrum-domain]")).toHaveLength(6);
  });

  it("공개 홈 첫 컷은 충분한 높이와 제목 줄바꿈을 보장하고 사선 거터·모션 감소 계약을 유지한다", () => {
    const coverCss = stripComments(readRepo("apps/web/src/domains/marketing/home-scene-reel/home-cover.css"));
    const bandsCss = stripComments(readRepo("apps/web/src/domains/marketing/home-bands/home-bands.css"));

    // 작은 폭과 큰 글꼴에서는 어절을 우선 보존하되 긴 제목이 잘리지 않게 줄바꿈한다.
    const titleRule = coverCss.match(/\.home-cover \.home-cover__title \{([^}]+)\}/u)?.[1];
    expect(titleRule).toBeDefined();
    expect(titleRule).toMatch(/word-break:\s*keep-all;/u);
    expect(titleRule).toMatch(/overflow-wrap:\s*anywhere;/u);
    expect(titleRule).not.toMatch(/white-space:\s*nowrap/u);
    // 작은 기기에서 시작과 이어 그리기를 찾느라 표지 한 장을 넘기지 않게 한다.
    expect(coverCss).toContain("--home-cover-art-height: clamp(10rem, 35svh, 21rem)");
    expect(coverCss).toMatch(/\.home-cover:has\(\[data-now-card\]\) \{[^}]*clamp\(9rem, 24svh, 14rem\)/u);
    expect(coverCss).toMatch(/@media \(width >= 768px\)[^{]*\{\s*\.home-cover \{[^}]*min-block-size: clamp\(29rem, 56svh, 42rem\)/u);
    expect(bandsCss).toMatch(/\.home-cut \{[^}]*clip-path: polygon\(/u);
    expect(bandsCss).toContain("block-size: clamp(10rem, 24svh, 19rem)");
    expect(bandsCss).toContain(".home-cut__link:focus-visible .home-cut__tag > span");
    expect(bandsCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[^{]*\{\s*\.home-cut__scene,\s*\.home-cut__tag > svg \{[^}]*animation: none;/u);
    // 바탕은 한 색: 빛 번짐(원형 그라디언트)과 조작 요소의 유리 효과가 없다.
    for (const css of [coverCss, bandsCss]) {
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

  it("소유 CSS 모두 원시 HEX·보라(270~320°)·transition: all 0건이며 backdrop-filter는 -webkit-와 1:1 페어링된다", () => {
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
