import { describe, expect, it } from "vitest";

import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { inspectorSectionLabel } from "../studio-inspector-density";
import { STUDIO_MAIN_MENU_GROUP_TITLES } from "../studio-main-menu-group-titles";
import { projectStudioMainMenuToSevenStandardGroups } from "../studio-shell/studio-standard-seven-menu-projection";

import { studioDiscoverableSearchIndex } from "./studio-command-search-unavailability";

const entries = studioDiscoverableSearchIndex().entries;
const placeOf = (id: string) => entries.find((entry) => entry.id === id)?.location;

/** 카탈로그가 적어 둔 메뉴 행. 실제 메뉴와 같은지는 studio-command-catalog-inventory.test.ts가 지킨다. */
const menuRows = STUDIO_COMMAND_CATALOG.flatMap(({ id, origins }) =>
  origins.filter(({ source }) => source === "menu").map(({ nativeId }) => ({ id, groupId: nativeId.split("/")[0] ?? "" })));

/** 편집기가 화면에 그리는 것과 같은 함수로 묶은 메뉴에서 명령마다 보이는 자리. */
function placesOnScreen(): Map<string, Set<string>> {
  const groups = STUDIO_MAIN_MENU_GROUP_TITLES.map(({ id, labelKo }) => ({
    id, label: labelKo, items: menuRows.filter(({ groupId }) => groupId === id).map((row): { id: string; sectionLabel?: string } => ({ id: row.id })),
  }));
  const places = new Map<string, Set<string>>();
  for (const menu of projectStudioMainMenuToSevenStandardGroups(groups, { lang: "ko" })) {
    let section: string | undefined;
    for (const item of menu.items) {
      section = item.sectionLabel ?? section;
      const place = ["메뉴", menu.label, ...(section && section !== menu.label ? [section] : [])].join(" › ");
      places.set(item.id, (places.get(item.id) ?? new Set()).add(place));
    }
  }
  return places;
}

describe("검색 결과가 알려 주는 위치", () => {
  it.each([
    ["edit.undo", "메뉴 › 편집"],
    ["select.quick-mask", "메뉴 › 편집 › 선택"],
    ["filter.gaussian-blur", "메뉴 › 캔버스/레이어 › 필터"],
    ["brush.correct-current-stroke", "메뉴 › 캔버스/레이어 › 그리기"],
    ["insert.image", "메뉴 › 캔버스/레이어 › 레이어"],
    ["insert.page", "메뉴 › 웹툰/식자 › 만화"],
    ["animation.timeline", "메뉴 › 3D/모션 › 애니메이션"],
    ["ai.assist", "메뉴 › 협업/AI › AI"],
    ["window.command-bar", "메뉴 › 보기/도움말 › 창"],
  ])("%s는 «%s»에 있다고 말한다", (id, place) => {
    expect(placeOf(id)).toBe(place);
  });

  it("메뉴에 있는 명령은 모두 화면에 보이는 메뉴와 구역 이름을 말한다", () => {
    const places = placesOnScreen();
    expect(places.size).toBeGreaterThan(200);
    const wrong = [...places].filter(([id, onScreen]) => !onScreen.has(placeOf(id) ?? "")).map(([id]) => `${id}: ${placeOf(id)}`);
    expect(wrong).toEqual([]);
  });

  it("메뉴에 없는 명령은 없는 메뉴를 가리키지 않고 실제로 쓸 수 있는 자리를 말한다", () => {
    const inMenu = new Set(menuRows.map(({ id }) => id));
    const others = STUDIO_COMMAND_CATALOG.filter(({ id }) => !inMenu.has(id));
    expect(others.length).toBeGreaterThan(0);
    for (const { id, shortcut } of others) {
      const place = placeOf(id);
      expect(["메뉴 › 모든 도구", "그리기 옵션", "단축키", "설정 › 레이어", "빠른 액세스 팔레트"], id).toContain(place);
      if (place === "단축키") expect(shortcut, id).toBeDefined();
    }
    expect(placeOf("tool.eyedropper")).toBe("메뉴 › 모든 도구");
    expect(placeOf("brush.quickshape-snap")).toBe("그리기 옵션");
    expect(placeOf("brush.size-increase")).toBe("단축키");
  });

  it("설정 패널 항목은 화면에 보이는 탭 이름을 쓴다", () => {
    const old = entries.filter(({ location }) => /인스펙터|대상|문서|그리기 독|상단 메뉴/u.test(location)).map(({ id, location }) => `${id}: ${location}`);
    expect(old).toEqual([]);
    expect(placeOf("property.layer-mask")).toBe("설정 › 선택 항목 › 이미지 › 가리기");
    expect(placeOf("inspector.selection-order-align")).toBe("설정 › 선택 항목 › 정렬·순서");
  });

  it("페이지 설정은 화면의 탭과 구역 이름을 쓴다", () => {
    expect(placeOf("inspector.canvas")).toBe("설정 › 페이지");
    expect(placeOf("inspector.grade")).toBe("설정 › 페이지 › 색상 보정");
    expect(placeOf("inspector.navigator")).toBe("설정 › 페이지 › 긴 원고 미니맵");
    const sections = entries.flatMap(({ id, location, target }) =>
      target.type === "inspector" && target.primary === "document" && target.focusTarget
        ? [{ id, location, section: inspectorSectionLabel(target.focusTarget) }] : []);
    expect(sections.length).toBeGreaterThan(3);
    for (const { id, location, section } of sections) expect(location, id).toBe(`설정 › 페이지 › ${section}`);
  });
});
