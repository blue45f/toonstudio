import { describe, expect, it } from "vitest";

import {
  MOBILE_SITE_TABS,
  PRIMARY_SITE_NAVIGATION,
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  TOONSPECTRUM_MOBILE_TABS,
  TOONSPECTRUM_NAVIGATION_GROUPS,
  TOONSPECTRUM_PRIMARY_NAVIGATION,
  TOONSTUDIO_MOBILE_TABS,
  TOONSTUDIO_NAVIGATION_GROUPS,
  TOONSTUDIO_PRIMARY_NAVIGATION,
  UNIFIED_MOBILE_TABS,
  mobileSiteTabsForPath,
  primarySiteNavigationForPath,
  siteNavigationContextForPath,
  siteNavigationGroupForPath,
  siteNavigationGroupsForPath,
  siteNavigationJourneyForPath,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { effectiveNavigationTier } from "./site-navigation-order";

describe("site navigation information architecture", () => {
  it("separates creation and discovery into distinct product navigation", () => {
    expect(TOONSTUDIO_PRIMARY_NAVIGATION.map((item) => item.id)).toEqual([
      "workspace-home",
      "studio",
      "production",
      "explore",
      "community",
      "all-menu",
    ]);
    expect(TOONSPECTRUM_PRIMARY_NAVIGATION.map((item) => item.id)).toEqual([
      "home",
      "studio",
      "explore",
      "community",
      "all-menu",
    ]);
    expect(SITE_NAVIGATION_ITEMS.workspaceHome.href).toBe("/home");
    expect(SITE_NAVIGATION_ITEMS.home.href).toBe("/");

    expect(SITE_NAVIGATION_ITEMS.studio.href).toBe("/studio");
    expect(SITE_NAVIGATION_ITEMS.make.href).toBe("/create");
    expect(SITE_NAVIGATION_ITEMS.studioAssets.href).toBe("/studio/assets");
    expect(SITE_NAVIGATION_ITEMS.learn.href).toBe("/learn");
    expect(SITE_NAVIGATION_ITEMS.studioAssets.label.ko).toBe("작품 재료");
    expect(SITE_NAVIGATION_ITEMS.studioAssets.label.en).toBe("Project Assets");
    expect(SITE_NAVIGATION_ITEMS.production.href).toBe("/production");
    expect(SITE_NAVIGATION_ITEMS.publish.href).toBe("/studio/publish");
    expect(SITE_NAVIGATION_ITEMS.technology.href).toBe("/about/technology");
    expect(SITE_NAVIGATION_ITEMS.technology.label.ko).toBe("제작 기술");
    expect(SITE_NAVIGATION_ITEMS.research.label.ko).toBe("리서치 데스크");
    expect(SITE_NAVIGATION_ITEMS.market.label.ko).toBe("소재 마켓");
    expect(SITE_NAVIGATION_ITEMS.market.label.en).toBe("Asset Market");
    expect(SITE_NAVIGATION_ITEMS.me.label.ko).toBe("내 공간");
    expect(SITE_NAVIGATION_ITEMS.me.label.en).toBe("My Space");
  });

  it("소재·리서치·배움과 커뮤니티·쉬어가기 구간에 관련 목적지를 균형 있게 제공한다", () => {
    const growItems = SITE_NAVIGATION_GROUPS.find(
      (group) => group.id === "grow",
    )?.items;

    expect(growItems?.map((item) => item.id)).toEqual([
      "market",
      "research",
      "learn",
      "insights",
      "opportunities",
      "technology",
    ]);
    const connectItems = SITE_NAVIGATION_GROUPS.find(
      (group) => group.id === "connect",
    )?.items;
    expect(connectItems?.map((item) => item.id)).toEqual([
      "community",
      "collaborate",
      "reviews",
      "now",
      "play",
      "fortune",
    ]);
    expect(SITE_NAVIGATION_ITEMS.fortune.href).toBe("/fortune");
    expect(SITE_NAVIGATION_ITEMS.fortune.label.ko).toBe("운세");
    expect(SITE_NAVIGATION_ITEMS.fortune.description.ko).toContain("타로");
    expect(siteNavigationContextForPath("/fortune")).toBe("spectrum");
  });

  it("exposes the engineering story from the single map", () => {
    const growth = SITE_NAVIGATION_GROUPS.find(
      (group) => group.id === "grow",
    )?.items;

    expect(growth).toContain(SITE_NAVIGATION_ITEMS.technology);
  });

  it("keeps compatibility exports attached to the single map", () => {
    expect(PRIMARY_SITE_NAVIGATION).toBe(TOONSPECTRUM_PRIMARY_NAVIGATION);
    expect(SITE_NAVIGATION_GROUPS).toBe(TOONSPECTRUM_NAVIGATION_GROUPS);
    expect(SITE_NAVIGATION_GROUPS).toBe(TOONSTUDIO_NAVIGATION_GROUPS);
  });

  it("지도는 하나뿐이며 6대 균형 그룹(원고 제작 → 3D 무대 → 연재·출고 → 소재·배움 → 작품 찾기 → 커뮤니티)으로 이어진다", () => {
    expect(SITE_NAVIGATION_GROUPS.map((group) => group.id)).toEqual([
      "create",
      "stage3d",
      "publish",
      "grow",
      "discover",
      "connect",
    ]);
    expect(SITE_NAVIGATION_GROUPS.map((group) => group.journey)).toEqual([
      "create",
      "create",
      "publish",
      "create",
      "start",
      "collaborate",
    ]);
    const create = SITE_NAVIGATION_GROUPS.find((group) => group.id === "create");
    expect(create?.items.map((item) => item.href)).toEqual([
      "/studio",
      "/create",
      "/studio/comic",
      "/studio/easy-comic",
      "/studio/storyworld",
      "/studio/motion-webtoon",
    ]);
    const stage3d = SITE_NAVIGATION_GROUPS.find((group) => group.id === "stage3d");
    expect(stage3d?.items.map((item) => item.href)).toEqual([
      "/studio/bg3d",
      "/studio/assets/characters/new",
      "/studio/poser",
      "/studio/space",
      "/studio/assets",
    ]);
    const publish = SITE_NAVIGATION_GROUPS.find((group) => group.id === "publish");
    expect(publish?.items.map((entry) => [entry.label.ko, entry.href])).toEqual([
      ["연재 관리", "/production"],
      ["검수와 수정", "/studio/review"],
      ["검수·내보내기", "/studio/publish"],
      ["게시 정보 파일", "/publish"],
      ["성장 실험", "/studio/growth"],
      ["팀", "/team"],
    ]);
    expect(siteNavigationGroupForPath("/production/projects/series/schedule")?.id).toBe("publish");
    expect(siteNavigationGroupForPath("/publish")?.id).toBe("publish");
    expect(siteNavigationGroupForPath("/calendar")?.id).toBe("discover");
    expect(SITE_NAVIGATION_ITEMS.virtualStudio.href).toBe("/studio/space");
  });

  it("6대 그룹과 내 공간 유틸리티·셸 진입이 모든 목적지를 중복 없이 담는다", () => {
    const groupHrefs = SITE_NAVIGATION_GROUPS.flatMap((group) =>
      group.items.map((item) => item.href),
    );
    expect(new Set(groupHrefs).size).toBe(groupHrefs.length);
    const allHrefs = [
      ...groupHrefs,
      ...SITE_UTILITY_NAVIGATION.map((item) => item.href),
      SITE_NAVIGATION_ITEMS.home.href,
      SITE_NAVIGATION_ITEMS.workspaceHub.href,
    ];
    expect(new Set(allHrefs).size).toBe(allHrefs.length);
    for (const href of ["/studio/growth", "/studio/assets", "/studio/publish", "/team", "/hub"]) {
      expect(allHrefs, href).toContain(href);
    }
    for (const href of [
      "/create", "/studio/comic", "/studio/assets/characters/new", "/discover",
      "/ranking", "/calendar", "/recommend", "/opportunities", "/insights", "/now",
      "/fortune", "/reviews", "/play", "/library", "/",
    ]) {
      expect(allHrefs, href).toContain(href);
    }
    for (const href of [
      "/home", "/studio/space", "/production", "/research", "/market", "/learn",
      "/about/technology", "/showcase", "/community", "/collaborate",
    ]) {
      expect(allHrefs, href).toContain(href);
    }
  });

  it("현재 경로가 속한 여정 구간을 지도 자체에서 판정한다", () => {
    expect(siteNavigationGroupForPath("/")).toBeNull();
    expect(siteNavigationJourneyForPath("/")).toBeNull();
    expect(siteNavigationGroupForPath("/home")).toBeNull();
    expect(siteNavigationGroupForPath("/ranking")?.id).toBe("discover");
    expect(siteNavigationGroupForPath("/studio/assets/characters/new")?.id).toBe("stage3d");
    expect(siteNavigationGroupForPath("/studio/bg3d")?.id).toBe("stage3d");
    expect(siteNavigationGroupForPath("/studio/space")?.id).toBe("stage3d");
    expect(siteNavigationGroupForPath("/studio/canvas")?.id).toBe("create");
    expect(siteNavigationJourneyForPath("/market")).toBe("create");
    expect(siteNavigationGroupForPath("/studio/publish")?.id).toBe("publish");
    expect(siteNavigationJourneyForPath("/studio/growth")).toBe("publish");
    expect(siteNavigationGroupForPath("/learn")?.id).toBe("grow");
    expect(siteNavigationGroupForPath("/learn/classroom")?.id).toBe("grow");
    expect(siteNavigationGroupForPath("/learn/paths/first-three-panels")?.id).toBe("grow");
    expect(siteNavigationGroupForPath("/learn/recipes")?.id).toBe("grow");
    expect(siteNavigationJourneyForPath("/learn")).toBe("create");
    expect(siteNavigationGroupForPath("/team/people")?.id).toBe("publish");
    expect(siteNavigationJourneyForPath("/collaborate")).toBe("collaborate");
    expect(siteNavigationGroupForPath("/fortune")?.id).toBe("connect");
    expect(siteNavigationJourneyForPath("/fortune")).toBe("collaborate");
    expect(siteNavigationGroupForPath("/play")?.id).toBe("connect");
    expect(siteNavigationGroupForPath("/now")?.id).toBe("connect");
    expect(siteNavigationGroupForPath("/settings")).toBeNull();
    expect(siteNavigationJourneyForPath("/settings")).toBeNull();
  });

  it("switches desktop and mobile navigation from the current audience context", () => {
    for (const pathname of [
      "/", "/brand-film", "/about/technology", "/about/technology/story",
      "/help", "/market", "/showcase", "/collaborate", "/now", "/references",
      "/discover", "/community", "/fortune",
    ]) {
      expect(siteNavigationContextForPath(pathname), pathname).toBe("spectrum");
    }
    for (const pathname of [
      "/home", "/studio", "/production", "/production/projects/sample-project/overview",
      "/studio/canvas", "/studio/assets/brushes/new", "/learn/webtoon", "/help/getting-started",
      "/publishing", "/shaper", "/music", "/brush-lab",
    ]) {
      expect(siteNavigationContextForPath(pathname), pathname).toBe("studio");
    }

    expect(primarySiteNavigationForPath("/")).toBe(TOONSPECTRUM_PRIMARY_NAVIGATION);
    expect(primarySiteNavigationForPath("/discover")).toBe(TOONSPECTRUM_PRIMARY_NAVIGATION);
    expect(primarySiteNavigationForPath("/help")).toBe(TOONSPECTRUM_PRIMARY_NAVIGATION);
    expect(primarySiteNavigationForPath("/home")).toBe(TOONSTUDIO_PRIMARY_NAVIGATION);
    expect(primarySiteNavigationForPath("/studio")).toBe(TOONSTUDIO_PRIMARY_NAVIGATION);
    for (const pathname of ["/", "/about/technology", "/home", "/studio", "/fortune", "/team"]) {
      expect(siteNavigationGroupsForPath(pathname), pathname).toBe(SITE_NAVIGATION_GROUPS);
    }
    expect(mobileSiteTabsForPath("/")).toBe(TOONSPECTRUM_MOBILE_TABS);
    expect(mobileSiteTabsForPath("/discover")).toBe(TOONSPECTRUM_MOBILE_TABS);
    expect(mobileSiteTabsForPath("/home")).toBe(TOONSTUDIO_MOBILE_TABS);
    expect(mobileSiteTabsForPath("/studio")).toBe(TOONSTUDIO_MOBILE_TABS);
  });

  it("모든 모바일 문맥에서 홈·만들기·내 작업·연재 관리 정본을 같은 순서로 제공한다", () => {
    const expected = [SITE_NAVIGATION_ITEMS.home, SITE_NAVIGATION_ITEMS.make, SITE_NAVIGATION_ITEMS.studio, SITE_NAVIGATION_ITEMS.production];
    for (const tabs of [TOONSTUDIO_MOBILE_TABS, TOONSPECTRUM_MOBILE_TABS, UNIFIED_MOBILE_TABS, MOBILE_SITE_TABS]) {
      expect(tabs).toEqual(expected);
      expect(tabs.map((item) => item.href)).toEqual(["/", "/create", "/studio", "/production"]);
      expect(tabs.map((item) => item.label.ko)).toEqual(["사이트 홈", "작품 시작하기", "내 작업", "연재 관리"]);
      expect(tabs.map((item) => item.label.en)).toEqual(["Site home", "Start a work", "My work", "Manage series"]);
    }
    for (const pathname of ["/", "/discover", "/market", "/my", "/home", "/studio", "/studio/p/example/canvas", "/team", "/settings", "/help"]) {
      expect(mobileSiteTabsForPath(pathname), pathname).toBe(TOONSTUDIO_MOBILE_TABS);
    }
    expect(TOONSPECTRUM_MOBILE_TABS).toBe(TOONSTUDIO_MOBILE_TABS);
    expect(SITE_NAVIGATION_ITEMS.allMenu.href).toBe("/sitemap");
    expect(TOONSPECTRUM_PRIMARY_NAVIGATION).toContain(SITE_NAVIGATION_ITEMS.allMenu);
  });

  it("고정 탭 노출은 개인·팀·프로젝트 접근 정책을 승격하지 않는다", () => {
    const guest = { signedIn: false, hasTeam: false, hasProject: false, isSeller: false };
    const member = { ...guest, signedIn: true };
    expect(SITE_NAVIGATION_ITEMS.me.audience).toBe("signed-in");
    expect(effectiveNavigationTier(SITE_NAVIGATION_ITEMS.me, guest)).toBe("directory");
    expect(effectiveNavigationTier(SITE_NAVIGATION_ITEMS.me, member)).toBe("contextual");
    expect(effectiveNavigationTier(SITE_NAVIGATION_ITEMS.workspaceTeam, member)).toBe("directory");
    expect(effectiveNavigationTier(SITE_NAVIGATION_ITEMS.production, member)).toBe("directory");
    expect(SITE_NAVIGATION_ITEMS.studio.exact).toBe(true);
    expect(SITE_NAVIGATION_ITEMS.me.href).not.toBe(SITE_NAVIGATION_ITEMS.settings.href);
    for (const pathname of ["/studio-other", "/marketplace-other", "/discoveries", "/myth"]) {
      expect(siteNavigationGroupForPath(pathname), pathname).toBeNull();
    }
  });

  it("keeps work home, library, account, notifications, settings and help in the fixed personal utility bar", () => {
    expect(SITE_UTILITY_NAVIGATION).toEqual([
      SITE_NAVIGATION_ITEMS.workspaceHome,
      SITE_NAVIGATION_ITEMS.library,
      SITE_NAVIGATION_ITEMS.me,
      SITE_NAVIGATION_ITEMS.notifications,
      SITE_NAVIGATION_ITEMS.settings,
      SITE_NAVIGATION_ITEMS.help,
    ]);
  });

  it("provides complete Korean and English labels for every destination", () => {
    for (const item of Object.values(SITE_NAVIGATION_ITEMS)) {
      expect(item.href).toMatch(/^\//u);
      expect(siteNavigationText(item.label, "ko-KR").length).toBeGreaterThan(0);
      expect(siteNavigationText(item.label, "en-US").length).toBeGreaterThan(0);
      expect(siteNavigationText(item.description, "ko").length).toBeGreaterThan(0);
      expect(siteNavigationText(item.description, "en").length).toBeGreaterThan(0);
    }
    expect(siteNavigationLocale("KO_kr")).toBe("ko");
    expect(siteNavigationLocale("ja-JP")).toBe("en");
  });
});
