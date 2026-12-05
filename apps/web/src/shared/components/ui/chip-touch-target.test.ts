// 터치 타겟 44px 표준화 계약 테스트.
// 상호작용 칩은 기본 44px(min-h-11)이어야 하고, 예외는 compact 같은 명시 prop 으로만 허용한다.
// CalendarPage 의 주요 칩·버튼도 같은 하한을 지켜 pointer-coarse 우회(36px)로 회귀하지 않는다.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TagChip } from "./chip";

const HERE = dirname(fileURLToPath(import.meta.url));
const calendarSource = readFileSync(
  join(HERE, "../../../domains/catalog/CalendarPage.tsx"),
  "utf-8",
);
const calendarFilters = readFileSync(join(HERE, "../../../domains/catalog/CalendarFilters.tsx"), "utf-8");
const calendarLayout = readFileSync(join(HERE, "../../../domains/catalog/calendar-page-layout.css"), "utf-8");
const panelSource = readFileSync(join(HERE, "../title-filter-panel.tsx"), "utf-8");
const exploreSource = readFileSync(
  join(HERE, "../../../domains/catalog/ExplorePage.tsx"),
  "utf-8",
);

describe("칩 터치 타겟 44px 계약", () => {
  it("TagChip 기본값은 min-h-11 이고 예외는 명시 prop(compact)뿐이다", () => {
    for (const size of ["sm", "md"] as const) {
      const props = { label: "Tag", size, onClick: () => undefined };
      const defaultHtml = renderToStaticMarkup(createElement(TagChip, props));
      const compactHtml = renderToStaticMarkup(createElement(TagChip, { ...props, compact: true }));
      const heightTokens = (html: string) => (/class="([^"]+)"/u.exec(html)?.[1] ?? "")
        .split(/\s+/u).filter((token) => /(?:^|:)min-h-/u.test(token));

      expect(heightTokens(defaultHtml)).toEqual(["min-h-11"]);
      expect(heightTokens(compactHtml)).toEqual([]);
      expect(compactHtml).not.toMatch(/\scompact(?:=|\s|>)/u);
    }
  });

  it("CalendarPage 플랫폼 칩은 44px 이고 coarse 우회(36px)로 되돌아가지 않는다", () => {
    expect(calendarFilters).toContain('className="calendar-platform-option"');
    expect(calendarLayout).toContain(".calendar-controls :is(button, select) { min-height: 44px; }");
    expect(calendarFilters).not.toContain("pointer-coarse:h-9");
    expect(calendarLayout).not.toContain("min-height: 36px");
    expect(calendarSource).not.toContain("pointer-coarse:h-9");
    expect(calendarSource).not.toContain("inline-flex h-7 items-center");
  });

  it("TitleFilterPanel 공용 칩 헬퍼와 ExplorePage 태그 칩도 44px 이다", () => {
    const panelChipClasses = /function chip\(active: boolean\) \{\s*return cn\(\s*"([^"]+)"/u.exec(panelSource)?.[1];
    expect(panelChipClasses?.split(/\s+/u).filter((token) => /(?:^|:)min-h-/u.test(token))).toEqual(["min-h-11"]);
    expect(panelSource).not.toContain('"inline-flex h-7 items-center');
    // 2026-11-18 개편의 모서리 모양과 무관하게 실제 태그 토글의 44px 하한을 검사한다.
    const tagClasses = /visibleTags\.map\([\s\S]*?key=\{entry\}[\s\S]*?aria-pressed=\{active\}[\s\S]*?className=\{cn\(\s*"([^"]+)"/u.exec(exploreSource)?.[1];
    expect(tagClasses?.split(/\s+/u).filter((token) => /(?:^|:)min-h-/u.test(token))).toEqual(["min-h-11"]);
  });

  it("CalendarPage 주요 버튼은 44px 미만 하한을 쓰지 않는다", () => {
    expect(calendarSource).not.toContain("min-h-9");
    // "오늘 보기" 버튼과 "전체 보기" 버튼이 44px 하한을 가진다.
    const todayClasses = /onClick=\{jumpToToday\}\s+className="([^"]+)"/u.exec(calendarSource)?.[1];
    expect(todayClasses?.split(/\s+/u).filter((token) => /(?:^|:)min-h-/u.test(token))).toEqual(["min-h-11"]);
    expect(calendarFilters).toContain('bt("전체 보기", "Show all")');
    expect(calendarLayout).toContain(".calendar-controls :is(button, select) { min-height: 44px; }");
  });
});
