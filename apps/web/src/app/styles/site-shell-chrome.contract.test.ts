import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SITE_MOBILE_BOTTOM_TABS, siteMobileBottomTabIdForPath } from "@/shared/components/site-header-mobile-tabs";

/**
 * 사이트 머리 · 폰 하단 탭 · 떠 있는 베타 안내가 다시 어긋나지 않게 고정하는 소스 계약.
 * 12/4에 맞춘 불투명 머리·다섯 칸 탭이 그 뒤 다른 작업으로 유리·다섯 칸으로 되돌아간 적이 있다.
 */
const read = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), "utf8");
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//gu, "");

const siteHeader = read("../../shared/components/site-header.tsx");
const mobileNavigation = read("../../shared/components/site-header-mobile-nav.tsx");
const workspaceNavigation = read("../../shared/components/workspace/WorkspaceNavigation.tsx");
const publicShellCss = stripComments(read("../../shared/components/public-site-shell.css"));
const siteMenuCss = stripComments(read("../../shared/components/site-menu.css"));
const mobileFirstShellCss = stripComments(read("./mobile-first-shell.css"));
const betaGate = read("../../domains/creator/StudioBetaNoticeGate.tsx");
const betaBubble = read("../../shared/components/site-header-beta-notice.tsx");

/** `backdrop-filter`를 켜는 선언(값이 none이 아닌 것)만 모은다. 끄는 줄은 허용한다. */
function enabledBackdropFilters(css: string): string[] {
  return [...css.matchAll(/(?:-webkit-)?backdrop-filter\s*:\s*([^;}]+)/gu)]
    .map((match) => match[1]?.trim() ?? "")
    .filter((value) => !/^none(?:\s*!important)?$/u.test(value));
}

describe("사이트 셸 크롬 계약: 머리·하단 탭·베타 안내", () => {
  it("폰 하단 탭은 다섯 칸(홈·만들기·내 작업·연재 관리·더보기)이고 두 셸이 같은 목록·같은 순서를 쓴다", () => {
    expect(SITE_MOBILE_BOTTOM_TABS.map((item) => item.href), "폰 하단 탭은 다섯 칸이어야 한다").toEqual(["/", "/create", "/studio", "/production", "/sitemap"]);
    expect(mobileNavigation, "공개 셸 하단 탭은 공용 다섯 칸 목록을 그대로 써야 한다").toMatch(/const mobileTabs\s*=\s*SITE_MOBILE_BOTTOM_TABS;/u);
    expect(workspaceNavigation, "작업공간 셸 하단 탭도 공용 다섯 칸 목록을 그대로 써야 한다").toMatch(/const WORKSPACE_MOBILE_TABS[^=]*=\s*SITE_MOBILE_BOTTOM_TABS;/u);
    expect(workspaceNavigation, "작업공간 폰 탭에 '탐색' 칸을 다시 넣지 않는다(작품 찾기는 더보기 판·⌘K)").not.toMatch(/explore:\s*\{\s*ko:\s*"탐색"/u);
    expect(mobileFirstShellCss, "작업공간 폰 탭 격자는 다섯 열이다").toMatch(/\.workspace-nav\[data-workspace-mobile-tabs\]\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/u);
    expect(mobileNavigation, "공개 셸 탭 격자는 다섯 열이다").toContain("grid-cols-[repeat(5,minmax(0,1fr))]");
  });

  it("두 셸의 현재 칸 판정은 같은 규칙이다: / 홈, /create 만들기, /studio 내 작업, /production 연재 관리, 작품 찾기는 더보기", () => {
    const expected: Record<string, string> = {
      "/": "home", "/create": "make", "/studio": "studio", "/studio/assets": "studio",
      "/production/projects": "production", "/studio/publish": "production", "/publish": "production",
      "/team/people": "production", "/collaborate": "production", "/discover": "all-menu", "/my": "all-menu",
    };
    for (const [path, id] of Object.entries(expected)) {
      expect(siteMobileBottomTabIdForPath(path), `${path}의 현재 칸`).toBe(id);
    }
    expect(mobileNavigation).toContain("siteMobileBottomTabIdForPath(pathname");
    expect(workspaceNavigation).toContain("siteMobileBottomTabIdForPath(pathname)");
  });

  it("머리와 하단 탭은 불투명 면이다: 소스·CSS에 유리(backdrop-filter·backdrop-blur)를 켜는 줄이 없다", () => {
    for (const [name, source] of [["site-header.tsx", siteHeader], ["site-header-mobile-nav.tsx", mobileNavigation]] as const) {
      expect(source, `${name}: 머리·하단 탭은 유리를 쓰지 않는다`).not.toMatch(/backdrop-blur|backdrop-filter:\s*blur/u);
    }
    expect(enabledBackdropFilters(publicShellCss), "public-site-shell.css: 머리에 유리를 켜지 않는다").toEqual([]);
    expect(enabledBackdropFilters(siteMenuCss), "site-menu.css: 하단 탭·더보기 판에 유리를 켜지 않는다").toEqual([]);
    expect(enabledBackdropFilters(mobileFirstShellCss), "mobile-first-shell.css: 머리·탭·베타 안내에 유리를 켜지 않는다").toEqual([]);
    expect(publicShellCss, "머리 면은 불투명 panel 색이다").toMatch(/^\.site-header \{[^}]*background: var\(--color-panel\);/mu);
    expect(publicShellCss, "현재 위치 밑줄은 강조색 한 색이다").toMatch(/\.site-header__ink \{[^}]*background: var\(--color-accent\);/u);
  });

  it("베타 안내는 머리 아래 말풍선이다: 강조색 채움 단추와 바닥 고정(bottom-) 배치가 없다", () => {
    for (const [name, source] of [["StudioBetaNoticeGate.tsx", betaGate], ["site-header-beta-notice.tsx", betaBubble]] as const) {
      expect(source, `${name}: 화면의 채움 강조는 주 행동 하나라 베타 안내는 채우지 않는다`).not.toMatch(/(?:^|[\s"'`])bg-accent(?:[\s"'`/]|$)/mu);
      expect(source, `${name}: 베타 안내는 엄지 영역(화면 아래)에 고정하지 않는다`).not.toMatch(/(?:^|[\s"'`:])bottom-(?:\[|\d)/mu);
    }
    expect(siteHeader, "머리의 BETA는 눌리지 않는 표시다").toMatch(/<span data-site-brand-beta="true"/u);
    expect(siteHeader, "머리의 BETA는 눌리지 않는 표시다").not.toContain("data-site-beta-trigger");
  });
});
