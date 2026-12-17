import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

// 헤더 폭 예산 — 제품 문맥별 핵심 목적지와 전체 메뉴, 검색, 생성·계정 동작을 한 줄에 유지한다.
// 현재 헤더는 9개 고정 링크 대신 상시 5개(내 작업·작품 찾기·소재 찾기·배우기·커뮤니티)만
// 일반 셸의 1180px 탐색 전환부터 노출하므로(협업은 내 작업 패널의 묶음), 1차 링크는 글자만 두고
// 드롭다운 목적 아이콘, 텍스트 내비, 검색 트리거의 단계별 폭을 계약으로 고정한다.
describe("header width budget", () => {
  it("keeps the purpose navigation compact and gated to the measured desktop width", () => {
    const desktopNavigation = read("apps/web/src/shared/components/site-header-desktop-nav.tsx");
    const start = desktopNavigation.indexOf("<nav ");
    const end = desktopNavigation.indexOf("</nav>", start);
    const navigationBlock = desktopNavigation.slice(start, end);
    // 항목 하나의 마크업(아이콘·강조·aria-current)은 별도 모듈의 HeaderPrimaryNavigationEntry가 그린다.
    // 구역이 하나로 정해지므로 강조 기준은 highlighted다.
    const entrySource = read("apps/web/src/shared/components/site-header-primary-entry.tsx");
    const entryStart = entrySource.indexOf("function HeaderPrimaryNavigationEntry(");
    const entryEnd = entrySource.indexOf("\n}\n", entryStart);
    const entryBlock = entrySource.slice(entryStart, entryEnd);
    const primaryNavigation = `${navigationBlock}\n${entryBlock}`;

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(entryStart).toBeGreaterThan(-1);
    expect(entryEnd).toBeGreaterThan(entryStart);
    expect(navigationBlock).toContain("<HeaderPrimaryNavigationEntry");
    const css = read("apps/web/src/shared/components/public-site-shell.css");
    expect(primaryNavigation).toContain('className="site-header__primary"');
    expect(primaryNavigation).toContain('className="site-header__primary-link group"');
    expect(css).toMatch(/\.site-header__primary\s*\{[^}]*display:\s*none/u);
    expect(css).toMatch(/@media\s*\(width\s*>=\s*1180px\)\s*\{\s*\.site-header__primary\s*\{\s*display:\s*flex/u);
    // 1024~1179px에서 하단 탐색과 주 메뉴가 동시에 노출되지 않는다.
    expect(css).not.toMatch(/@media\s*\(width\s*>=\s*1024px\)\s*\{\s*\.site-header__primary/u);
    const linkRule = css.match(/\.site-header__primary-link\s*\{([^}]*)\}/u)?.[1] ?? "";
    expect(linkRule).toContain("min-height: 44px");
    expect(linkRule).toContain("flex-shrink: 0");
    expect(linkRule).toContain("white-space: nowrap");
    expect(linkRule).toContain("min-width: 44px");
    expect(linkRule).toContain("padding: 8px 10px");
    expect(primaryNavigation).not.toContain("xl:grid");
    expect(primaryNavigation).not.toContain("<Icon");
    expect(primaryNavigation).toContain("size={13}");
    expect(primaryNavigation).toContain('aria-current={highlighted ? (isActive(item.href, true) ? "page" : "true") : undefined}');
    expect(primaryNavigation).toContain('data-navigation-entry={item.id}');
    expect(primaryNavigation).not.toContain('data-navigation-entry="technology"');
  });

  it("keeps the search trigger a 44px icon at every width (⌘K only in the tooltip)", () => {
    const header = read("apps/web/src/shared/components/site-header.tsx");
    const css = read("apps/web/src/shared/components/public-site-shell.css");

    expect(header).toContain("site-header__search");
    expect(header).not.toContain("sm:justify-between sm:px-3");
    const searchRule = css.match(/\.site-header__search\s*\{([^}]*)\}/u)?.[1] ?? "";
    expect(searchRule).toContain("width: 44px");
    expect(searchRule).toContain("padding-inline: 0");
    expect(css).toMatch(/@media\s*\(width < 640px\)\s*\{[^}]*\.site-header__notifications[^}]*\}[\s\S]*?min-width: 48px; min-height: 48px/u);
    expect(header).not.toContain("site-header__search-label");
    // ⌘K 배지는 화면에 그리지 않고 이름 풍선(data-tooltip)과 화면 읽기 이름에만 둔다.
    expect(header).not.toContain("site-header__search-shortcut");
    expect(header).toMatch(/data-tooltip=\{`\$\{bi\("검색", t\("nav\.search"\)\)\} · ⌘K`\}/u);
    expect(css).not.toMatch(/\.site-header__search\s*\{[^}]*clamp\(/u);
  });

  it("keeps EN nav labels within the measured width budget", () => {
    const en = JSON.parse(read("apps/web/public/i18n/app/nav/en.json")) as Record<string, string>;
    const labels = [
      "home",
      "ranking",
      "calendar",
      "recommend",
      "explore",
      "reviews",
      "community",
      "insights",
      "create",
    ].map((key) => en[`nav.${key}`]);

    expect(labels.filter((label) => typeof label === "string")).toHaveLength(9);
    for (const label of labels) {
      expect(label.length, label).toBeLessThanOrEqual(9);
    }
    expect(labels.join("").length).toBeLessThanOrEqual(56);
  });
});
