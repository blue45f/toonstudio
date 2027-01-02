import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  mobileSiteTabsForPath,
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  TOONSTUDIO_PRIMARY_NAVIGATION,
} from "./site-navigation";
import { resolveNavigationGroupsFor } from "./site-navigation-order";

const source = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf8");

describe("mobile route density contract", () => {
  it("replaces long mobile filter rails with compact controls", () => {
    const ranking = source("./ranking-board.tsx");
    const rankingControls = source("./ranking-primary-controls.tsx");
    const discovery = source("./discovery-workspace-nav.tsx");
    const news = source("../../domains/catalog/NewsPage.tsx");
    const cafes = source("../../domains/community/CafesPage.tsx");

    // 여덟 기준은 지금 기준이 적힌 이름표 하나로 고르고 전체 설명 카드는 접어서 보존한다.
    expect(rankingControls).toMatch(/<MoreMenu\s[\s\S]*?bt\("랭킹 기준", "Ranking criterion"\)[\s\S]*?items=\{axes\.map/);
    expect(rankingControls).toContain("const axes = RANK_AXES.map(");
    expect(rankingControls.match(/<button\b/g)).toHaveLength(1);
    expect(ranking).toMatch(/<details data-testid="ranking-supporting-details"[^>]*>[\s\S]*?RANK_AXES\.map/);
    expect(ranking.match(/<details data-testid="ranking-supporting-details"[^>]*>/)?.[0]).not.toMatch(/\sopen(?:[\s=>])/);
    expect(discovery).not.toContain('min-w-[42rem]');
    expect(discovery).toContain('grid grid-cols-3');
    expect(news).toContain("소식 카테고리");
    expect(cafes).toContain("커뮤니티 유형");
    expect(cafes).toContain("관심 장르");
  });

  it("keeps the updated menu surfaces responsive and preserves contrast and focus indicators", () => {
    const progressive = source("./site-menu-progressive.css");
    const base = source("./site-menu.css");
    expect(progressive).toContain("@media not (forced-colors: active)");
    expect(progressive).toContain("width: min(680px, calc(100vw - 48px))");
    expect(progressive).toContain("border-radius: 1.5rem 1.5rem 0 0");
    expect(progressive).toContain("aspect-ratio: 3 / 2");
    expect(progressive).toMatch(/\.site-menu-search__field \{[^}]*border: 1px solid var\(--menu-soft-line\)/u);
    expect(progressive).toMatch(/\.site-menu-search__field:focus-within \{[^}]*border-color: var\(--folio-action\)/u);
    expect(base).toMatch(/:focus-visible \{[^}]*outline: 2px solid var\(--folio-action\)/u);
    // The decorative primary-action border must not replace the keyboard outline.
    expect(progressive).toMatch(/\.site-menu-dock__item\[data-menu-primary="make"\] \{\s*border:/u);
    expect(progressive).toContain(':root[data-design-theme="contrast"] [data-site-menu-panel]');
    expect(progressive).toContain("@media (prefers-contrast: more)");
    expect(progressive).toContain("@media (forced-colors: active)");
  });

  it("keeps research and market destinations reachable without offscreen controls", () => {
    const resources = source("../../domains/creator-resources/ResourceLayout.tsx");
    const researchNavigation = source("../../domains/creator-resources/ResearchNavigation.tsx");
    const marketHeader = source("../../domains/market/components/MarketNavHeader.tsx");
    const marketBrowse = source("../../domains/market/pages/MarketBrowsePage.tsx");

    expect(resources).toContain("<ResearchNavigation");
    expect(researchNavigation).toContain("data-research-task-menu");
    expect(researchNavigation).toContain('aria-label={bt("창작 리서치 메뉴", "Creative research menu")}');
    expect(researchNavigation).toContain("RESOURCE_MENU_GROUPS.map");
    // 검색할 때는 모든 묶음을 찾고, 지우면 선택한 묶음의 링크로 돌아간다.
    expect(researchNavigation).toContain("const pages = phrase");
    expect(researchNavigation).toContain("RESOURCE_PAGES.slice(1).filter");
    expect(researchNavigation).toContain(": resourceMenuGroupPages(group)");
    expect(researchNavigation).toContain("pages.map((page)");
    expect(researchNavigation).toContain("to={page.path}");
    expect(researchNavigation).toContain("grid grid-cols-2");
    expect(researchNavigation).toContain("min-h-11");
    // 마켓 이웃 화면은 이름표 하나로 접힌다. 맞춤·비교도 같은 목록 안에 있다.
    expect(marketHeader).toContain("SceneSwitch");
    expect(marketHeader).toContain('label: ["맞춤", "Fit"]');
    expect(marketHeader).toContain('label: ["비교", "Compare"]');
    // 마켓 화면이 한·영 문구로 옮겨 가도 라이선스 필터는 이름 붙은 조작부로 남는다.
    expect(marketBrowse).toContain('aria-label={t("라이선스 필터", "License filter")}');
  });

  it("reserves safe mobile space for global overlays and keeps four purposes with every other destination reachable", () => {
    const floating = source("./FloatingControls.tsx");
    const beta = source("../../domains/creator/StudioBetaNoticeGate.tsx");
    const betaBubble = source("./site-header-beta-notice.tsx");
    const shell = source("./public-site-shell.css");
    const mobileNavigation = source("./site-header-mobile-nav.tsx");
    const menuDestinations = source("./SiteMenuDestinations.tsx");
    const menuStyles = `${source("./site-menu.css")}\n${source("./site-menu-progressive.css")}`;
    const scene = source("./route-purpose-scene.css");
    const workspace = source("./workspace/workspace-appearance.css");
    const workspaceNavigation = source("./workspace/WorkspaceNavigation.tsx");

    // 휴대폰 ⚙ 묶음은 고정 9rem 대신 실제 하단 탭 높이에서 계산한 기준선 위에 놓인다.
    expect(floating).toContain("max-md:bottom-[var(--site-float-base)]");
    expect(floating).not.toContain("calc(9rem+env(safe-area-inset-bottom))");
    // 베타 안내는 하단 엄지 영역을 쓰지 않는다: 머리(또는 작업공간 윗줄) 바로 아래에 붙는 말풍선 하나다.
    expect(beta).not.toMatch(/bottom-\[/u);
    expect(betaBubble).not.toMatch(/bottom-\[/u);
    expect(betaBubble).toContain('const ANCHOR_SELECTOR = \'[data-site-chrome="header"], .workspace-topbar');
    // 헤더 아래 두 번째 탐색 줄은 주 메뉴와 선택 표시가 겹쳐 제거했다(모바일은 하단 탭이 같은 역할).
    expect(shell).not.toContain(".public-site-journey");
    const purposes = [
      ["/", "사이트 홈"], ["/create", "작품 시작하기"], ["/studio", "내 작업"], ["/production", "연재 관리"],
    ];
    for (const route of ["/", "/studio", "/explore", "/market", "/my"]) {
      expect(mobileSiteTabsForPath(route).map((item) => [item.href, item.label.ko])).toEqual(purposes);
    }
    const header = source("./site-header.tsx");
    const trigger = header.match(/data-site-mobile-menu-trigger="true"[\s\S]*?className="([^"]*)"/u)?.[1] ?? "";
    expect(trigger).not.toBe("");
    expect(trigger).not.toMatch(/(?:^|\s)(?:hidden|\S+:hidden)(?:\s|$)/u);
    // 전체 목록은 별도 목적 페이지와 정본 이름 검색으로 연결한다. 메뉴 안에 전부 쌓지 않는다.
    expect(mobileNavigation).toContain("<SiteMenuDestinations");
    // 잉크 등장 순서용 index를 함께 받아도 목적별 정본 그룹과 링크를 그대로 순회해야 한다.
    expect(menuDestinations).toMatch(/resolveNavigationGroupsFor\(\)\.map\(\(group(?:,\s*index)?\)\s*=>/u);
    expect(menuDestinations).toContain('href={`/sitemap/${group.id}`}');
    expect(menuDestinations).toContain("const results = useMemo(() => {");
    expect(menuDestinations).toContain("const destinations = searchSiteMenu(query);");
    expect(menuDestinations).toContain("const shortcut = searchDrawingShortcut(query);");
    expect(menuDestinations).toContain("return shortcut ? [shortcut, ...destinations] : destinations;");
    expect(menuDestinations).toMatch(/return shortcut \? \[shortcut, \.\.\.destinations\] : destinations;\s*\}, \[query\]\);/u);
    expect(menuDestinations).toContain('type="search"');
    expect(source("./site-header-mobile-tabs.ts")).toContain("SITE_NAVIGATION_ITEMS.allMenu");
    expect(SITE_NAVIGATION_ITEMS.allMenu.href).toBe("/sitemap");
    // 2026-11-18 메뉴 개편은 목적 행과 검색 결과를 분리했다. 각 행과 모바일 바로가기의 터치 크기를 고정한다.
    expect(menuStyles).toMatch(/\.site-menu-dock__item\s*\{[^}]*min-height:\s*56px/u);
    expect(menuStyles).toMatch(/\.site-menu-group__head button\s*\{[^}]*min-height:\s*48px/u);
    expect(menuStyles).toMatch(/\.site-menu-results a\s*\{[^}]*min-height:\s*56px/u);
    expect(menuStyles).toMatch(/@media \(max-width: 767px\)\s*\{[\s\S]*?\.site-menu-task__sublink\s*\{\s*min-height:\s*44px/u);
    expect(menuStyles).toMatch(/\.site-menu-search__field button\s*\{[^}]*min-height:\s*44px/u);
    expect(mobileNavigation).toContain("<SiteMenuUtilities");
    const reachable = new Set([
      ...resolveNavigationGroupsFor().flatMap((group) => group.items),
      ...SITE_UTILITY_NAVIGATION, SITE_NAVIGATION_ITEMS.home, SITE_NAVIGATION_ITEMS.workspaceHub, SITE_NAVIGATION_ITEMS.allMenu,
    ].map((item) => item.href));
    for (const item of Object.values(SITE_NAVIGATION_ITEMS)) expect(reachable.has(item.href), item.id).toBe(true);
    // 하단 탭 그리드는 탭 수에 맞는 균등 열과 최소 폭 0을 유지해 좁은 화면의 넘침을 막는다.
    // 두 셸이 같은 다섯 칸 목록(홈·만들기·내 작업·연재 관리·메뉴)을 쓰고, 칸 수에 맞는 균등 열과 최소 폭 0으로 좁은 화면 넘침을 막는다.
    expect(mobileNavigation).toMatch(/const mobileTabs\s*=\s*SITE_MOBILE_BOTTOM_TABS;/u);
    expect(mobileNavigation).toMatch(/className="site-bottom-tabs__grid [^"]*grid-cols-\[repeat\(5,minmax\(0,1fr\)\)\]/u);
    const mobileTabLinkClasses = mobileNavigation.match(/"site-bottom-tabs__link\s+([^"]*)"/u)?.[1]?.split(/\s+/u) ?? [];
    expect(mobileTabLinkClasses).toEqual(expect.arrayContaining(["min-h-[3.75rem]", "min-w-0", "overflow-hidden"]));
    expect(mobileNavigation).toContain('className="min-w-0 max-w-full truncate text-xs leading-tight"');
    expect(scene).toContain("min-height: 8rem");
    expect(scene).toContain(".route-purpose-scene__cards,");
    expect(workspace).toContain("grid-template-columns:repeat(5,minmax(0,1fr))");
    expect(menuStyles).toContain('[data-site-menu-overlay][data-menu-origin="bottom"] [data-site-menu-panel]');
    expect(menuStyles).toContain('[data-site-menu-overlay][data-menu-origin="bottom"] .site-menu-masthead');
    // 장식 아이콘의 CSS 선택자 대신 실제 마지막 메뉴와 열기 버튼의 연결을 확인한다.
    expect(TOONSTUDIO_PRIMARY_NAVIGATION.map((item) => item.id)).toEqual([
      "workspace-home", "studio", "production", "explore", "community", "all-menu",
    ]);
    expect(workspaceNavigation).toMatch(/if \(item\.id === "all-menu" && onOpenMenu\)[\s\S]*?<button[\s\S]*?data-navigation-entry=\{item\.id\}[\s\S]*?onClick=\{\(event\) => onOpenMenu\(event\.currentTarget\)\}/u);
    expect(workspace).toMatch(/@media\(max-width:767px\)\{[\s\S]*?\.workspace-sidebar \.workspace-nav :is\(a,button\)\{min-height:48px/u);
  });

  /**
   * 리서치 데스크의 작업 영역은 지금 영역이 적힌 단추 하나(ResearchAreaMenu)로 고른다.
   * 계약의 의도(휴대폰에서 화면 밖으로 밀려난 조작부가 없고, 모든 영역이 이름 붙은 조작부로 닿는다)는 그대로다.
   */
  it("keeps every research desk section reachable on a phone without hidden offscreen controls", () => {
    const research = source("../../domains/creator-resources/CreatorHubPage.tsx");
    const areaMenu = source("../../domains/creator-resources/ResearchAreaMenu.tsx");
    const moreMenu = source("./scene/MoreMenu.tsx");
    const sceneStyles = source("./scene/scene.css");

    expect(research).toMatch(/<ResearchAreaMenu areas=\{deskAreas\} value=\{activeTab\} onChange=\{selectTab\}/u);
    expect(research).toContain('label={bt("리서치 데스크 작업 영역", "Research desk workspace")}');

    // 주소(?view=)로 여는 모든 영역이 메뉴에 이름과 함께 한 번씩 있다.
    const deskTabs = [...(/const DESK_TABS[^=]*=\s*\[([^\]]*)\]/u.exec(research)?.[1] ?? "").matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
    const deskAreas = /const deskAreas[^=]*=\s*\[([\s\S]*?)\n\s*\];/u.exec(research)?.[1] ?? "";
    const areaIds = [...deskAreas.matchAll(/\{ id: "([^"]+)", label: bt\("[^"]+", "[^"]+"\)/gu)].map((match) => match[1]);
    expect(deskTabs.length).toBeGreaterThanOrEqual(2);
    expect([...areaIds].sort()).toEqual([...deskTabs].sort());

    // 메뉴는 받은 영역을 거르지 않고 모두 고를 수 있게 하고, 지금 영역을 단추와 목록에 표시한다.
    expect(areaMenu).toMatch(/items=\{areas\.map\(\(area\) => \(\{[\s\S]*?active: area\.id === value,\s*onSelect: \(\) => onChange\(area\.id\),/u);
    expect(areaMenu).toContain("text={current?.label}");
    // 휴대폰에서는 아래에서 올라오는 판이라 항목이 화면 옆으로 밀려나지 않고, 길면 판 안에서 스크롤된다.
    expect(moreMenu).toMatch(/return narrow\s*\? <MoreSheet/u);
    expect(sceneStyles).toMatch(/\.more-menu__sheet \{[^}]*overflow-y: auto/u);
    expect(sceneStyles).toMatch(/\.more-menu__sheet \.more-menu__item \{ min-block-size: 3\.5rem; \}/u);
  });
});
