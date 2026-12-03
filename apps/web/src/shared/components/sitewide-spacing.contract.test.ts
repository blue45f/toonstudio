import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { supportsRoutePurposeScene } from "./site-experience/site-experience-policy";

const pwaComponent = readFileSync(new URL("./pwa-install-nudge.tsx", import.meta.url), "utf8");
const pwaCss = readFileSync(new URL("./pwa-install-nudge.css", import.meta.url), "utf8");
const homePage = readFileSync(new URL("../../domains/marketing/CreatorHomePage.tsx", import.meta.url), "utf8");
const homeExperience = readFileSync(new URL("../../domains/marketing/CreatorHomeExperience.tsx", import.meta.url), "utf8");
const homeSpacingCss = readFileSync(new URL("../../domains/marketing/creator-home-spacing.css", import.meta.url), "utf8");
const homeRootCss = readFileSync(new URL("../../domains/marketing/home-vivid.css", import.meta.url), "utf8");
const homeBandsCss = readFileSync(new URL("../../domains/marketing/home-bands/home-bands.css", import.meta.url), "utf8");
const sitewideCss = readFileSync(new URL("../../app/styles/sitewide-visual-ux.css", import.meta.url), "utf8");
const mobileShellCss = readFileSync(new URL("../../app/styles/mobile-first-shell.css", import.meta.url), "utf8");
const referenceVisualCss = readFileSync(new URL("../../app/styles/reference-visual-system.css", import.meta.url), "utf8");
const footerCss = readFileSync(new URL("./site-footer.css", import.meta.url), "utf8");
const nextLinksCss = readFileSync(new URL("./site-experience/site-next-links.css", import.meta.url), "utf8");
const carouselSource = readFileSync(new URL("./ui/carousel.tsx", import.meta.url), "utf8");

describe("install prompt and creator home spacing contracts", () => {
  it("keeps the install prompt inside dynamic viewport and safe-area bounds", () => {
    expect(pwaComponent).toContain('data-pwa-install-nudge="true"');
    expect(pwaComponent).toContain('data-surface={pathname === "/" ? "home" : "route"}');
    expect(pwaComponent).toContain('import "./pwa-install-nudge.css"');
    expect(pwaCss).toContain("--site-header-height");
    expect(pwaCss).toContain("100dvh");
    expect(pwaCss).toContain("100dvw");
    expect(pwaCss).toContain("env(safe-area-inset-top)");
    expect(pwaCss).toContain("env(safe-area-inset-bottom)");
    expect(pwaCss).toContain('[data-surface="home"]');
    expect(pwaCss).toContain("--pwa-install-mobile-nav-offset: 5.5rem");
    expect(pwaCss).toContain("bottom: calc(var(--pwa-install-mobile-nav-offset) + env(safe-area-inset-bottom))");
    // 뒤따르는 규칙이 위치를 바로잡는다: 하단 탭 위 기준선(안전 영역 포함)에서 시작하고 오른쪽 조작 열을 비킨다.
    expect(pwaCss).toContain("bottom: max(var(--site-float-base), var(--service-status-overlay-clearance, 0px))");
    expect(pwaCss).toContain("right: max(0.75rem, var(--site-float-column), env(safe-area-inset-right))");
    expect(pwaCss.lastIndexOf("--site-float-column")).toBeGreaterThan(pwaCss.indexOf("bottom: calc(var(--pwa-install-mobile-nav-offset)"));
    expect(pwaCss).toContain("overflow-y: auto");
    expect(pwaCss).toContain("@media (max-width: 360px)");
    expect(pwaCss).toContain("@media (max-width: 640px) and (max-height: 420px)");
    expect(pwaCss).toContain("grid-template-columns: minmax(0, 1fr) auto auto");
  });

  it("preserves contrast, forced-color and reduced-motion behavior", () => {
    expect(pwaCss).toContain(':root[data-design-theme="contrast"]');
    expect(pwaCss).toContain("prefers-contrast: more");
    expect(pwaCss).toContain("forced-colors: active");
    expect(pwaCss).toContain("prefers-reduced-motion: reduce");
  });

  it("uses one responsive spacing rhythm for both creator-home implementations", () => {
    expect(homePage).toContain('import "./creator-home-spacing.css"');
    expect(homePage.indexOf("creator-film.css")).toBeLessThan(homePage.indexOf("creator-home-spacing.css"));
    expect(homeExperience).toContain('import "./creator-home-spacing.css"');
    // 첫 화면은 ReferenceCreatorDashboard 가 그린다(옛 필름형 cf-hero/cf-shell 마크업은 이 파일에 없다).
    expect(homeExperience).toContain("<ReferenceCreatorDashboard />");
    expect(homeExperience).not.toContain("<CreatorHomeNavigation");
    expect(homeSpacingCss).toContain("--ch-page-gutter");
    expect(homeSpacingCss).toContain("--cf-shell-inline-total");
    expect(homeSpacingCss).toContain(".cf-hero {");
    expect(homeSpacingCss).toContain("margin-inline: auto");
    expect(homeSpacingCss).toContain("env(safe-area-inset-left)");
    expect(homeSpacingCss).toContain("@media (max-width: 390px)");
  });

  it("does not stack a generic route card above the visual home hero", () => {
    expect(supportsRoutePurposeScene("/")).toBe(false);
    expect(supportsRoutePurposeScene("/discover")).toBe(false);
    expect(supportsRoutePurposeScene("/market/browse")).toBe(false);
    expect(supportsRoutePurposeScene("/learn")).toBe(false);
    expect(supportsRoutePurposeScene("/community/events")).toBe(false);
    expect(supportsRoutePurposeScene("/studio/new")).toBe(false);
    expect(supportsRoutePurposeScene("/studio/canvas")).toBe(false);
  });

  it("전 페이지 거터·푸터 여백·헤더 헤어라인·이중 패딩 방지 계약을 지킨다", () => {
    // 홈 히어로 아래 밴드는 전 폭 무대 위에서도 좌우 거터와 안전 영역을 유지한다.
    expect(homeRootCss).toContain("var(--layout-gutter, 1rem)");
    expect(homeRootCss).toContain("env(safe-area-inset-left)");
    expect(homeBandsCss).toContain("inline-size: min(100% - 2 * var(--hb-gutter)");
    expect(homeBandsCss).toContain("margin-inline: auto");

    // 푸터가 있는 화면은 #main-content 하단 공백을 없애고 푸터 최하단 메타 행에만 여백을 둔다.
    expect(sitewideCss).toContain('body:has(nav[data-site-product]):not(:has([data-site-chrome="footer"])) #main-content');
    expect(sitewideCss).toContain('body:has([data-site-chrome="footer"]) #main-content');
    expect(mobileShellCss).toContain(':root:has(nav[data-site-product]):not(:has([data-site-chrome="footer"])) #main-content');
    expect(mobileShellCss).toContain(".site-footer__inner > .site-footer__meta:last-child");
    expect(footerCss).toContain(".site-footer__inner > .site-footer__meta:last-child");

    // 별빛 테마 헤더는 background-color만 지정해 하단 스펙트럼 헤어라인을 지우지 않는다.
    expect(referenceVisualCss).toMatch(/:root\[data-design-theme="starlight"\] \.site-header\s*\{[^}]*background-color:\s*var\(--reference-chrome\);/u);
    expect(referenceVisualCss).toContain('.site-header__utilities :is(button, a)');

    // Container 내부 캐러셀 이중 거터를 방지한다.
    expect(carouselSource).toContain('edgePaddingClassName = "px-0"');
    // 본문 아래 '다음 작업' 줄은 페이지 거터와 안전 영역을 한 번만 쓴다.
    expect(nextLinksCss).toContain("max(var(--site-page-gutter, 1rem), env(safe-area-inset-left))");
  });
});
