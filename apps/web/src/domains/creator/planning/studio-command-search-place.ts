/**
 * 검색 결과 둘째 줄의 «어디에 있나».
 *
 * 명령의 `origins`에는 그 명령이 실제로 놓인 메뉴 행이 적혀 있고, 카탈로그와 메뉴 목록이 같은지는
 * `studio-command-catalog-inventory.test.ts`가 지킨다. 그래서 위치를 따로 적지 않고 여기서 읽는다.
 * 편집기 `메뉴`는 원본 그룹을 일곱 묶음으로 보여 주므로 이름도 그 묶음을 따른다.
 */
import { STUDIO_MAIN_MENU_GROUP_TITLES } from "../studio-main-menu-group-titles";
import { STUDIO_STANDARD_SEVEN_MENU_GROUPS } from "../studio-shell/studio-standard-seven-menu-projection";

import type { StudioCommandCatalogEntry } from "../studio-command-catalog-base";

const SECTION_NAMES: ReadonlyMap<string, string> = new Map(
  STUDIO_MAIN_MENU_GROUP_TITLES.map(({ id, labelKo }) => [id, labelKo]),
);

function menuPlace(groupId: string): string | null {
  const menu = STUDIO_STANDARD_SEVEN_MENU_GROUPS.find(({ sourceGroupIds }) => sourceGroupIds.includes(groupId));
  const section = SECTION_NAMES.get(groupId);
  if (!menu || section === undefined) return null;
  return section === menu.labelKo ? `메뉴 › ${section}` : `메뉴 › ${menu.labelKo} › ${section}`;
}

/** 명령을 화면에서 직접 찾아가는 자리. 메뉴에 없는 명령은 도구 창·옵션·단축키처럼 실제로 닿는 곳을 말한다. */
export function studioCommandPlace(
  { category, origins, shortcut }: Pick<StudioCommandCatalogEntry, "category" | "origins" | "shortcut">,
): string {
  for (const { source, nativeId } of origins) {
    const place = source === "menu" ? menuPlace(nativeId.split("/")[0] ?? "") : null;
    if (place !== null) return place;
  }
  if (category === "tool") return "메뉴 › 모든 도구";
  if (origins.some(({ source }) => source === "drawing-options")) return "그리기 옵션";
  if (shortcut !== undefined) return "단축키";
  return category === "layer" ? "설정 › 레이어" : "빠른 액세스 팔레트";
}
