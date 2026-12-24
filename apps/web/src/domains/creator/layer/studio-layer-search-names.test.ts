/** 레이어 패널이 보여 주는 이름을 검색창에 그대로 치면 그 레이어가 나와야 한다. 이름표와 검색어 표가 따로라 함께 지킨다. */

import { describe, expect, it } from "vitest";

import { studioLayerColorName, studioLayerFlagName, studioLayerKindName, studioLayerRoleName, studioLayerSmartViewName } from "./studio-layer-names";
import {
  DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS,
  filterStudioLayerNavigatorItems,
  parseStudioLayerQuery,
  STUDIO_LAYER_FLAGS,
  STUDIO_LAYER_KINDS,
  STUDIO_LAYER_SMART_VIEWS,
} from "./studio-layer-navigator";
import { STUDIO_LAYER_COLORS, STUDIO_LAYER_ROLES } from "./studio-layer-role-color";

import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

const TYPE_OF_KIND = { image: "image", text: "text", bubble: "bubble", draw: "draw", frame: "frame", sticker: "sticker", effect: "focusLines", other: "future-layer" };
const LANGUAGES = [
  ["한국어", (ko: string, _en: string) => ko],
  ["영어", (_ko: string, en: string) => en],
] as const;

/** 이름만으로는 찾을 수 없는 레이어(제목 «Kitchen»)를 검색어로 찾는다. */
function finds(query: string, item: Partial<StudioLayerNavigatorItem>): boolean {
  const layer = { id: "k1", type: "future-layer", label: "Kitchen", zIndex: 0, ...item };
  return filterStudioLayerNavigatorItems([layer], [], query, { ...DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS, flags: [] }).length === 1;
}

describe.each(LANGUAGES)("%s 화면의 레이어 검색", (_language, bt) => {
  it("종류 이름으로 찾는다", () => {
    const missed = STUDIO_LAYER_KINDS.flatMap((kind) => {
      if (kind === "all") return [];
      const name = studioLayerKindName(bt, kind);
      return [name, `kind:"${name}"`].filter((query) => !finds(query, { type: TYPE_OF_KIND[kind] }));
    });
    expect(missed).toEqual([]);
  });

  it("역할 이름으로 찾는다", () => {
    const missed = STUDIO_LAYER_ROLES.flatMap((role) => {
      const name = studioLayerRoleName(bt, role);
      return [name, `role:"${name}"`].filter((query) => !finds(query, { role }));
    });
    expect(missed).toEqual([]);
  });

  it("색 이름으로 찾는다", () => {
    const missed = STUDIO_LAYER_COLORS.flatMap((color) => {
      const name = studioLayerColorName(bt, color);
      return [name, `color:"${name}"`].filter((query) => !finds(query, { color }));
    });
    expect(missed).toEqual([]);
  });

  it("상태와 모아 보기 이름은 is:와 view:로 알아듣는다", () => {
    const queries = [
      ...STUDIO_LAYER_FLAGS.map((flag) => `is:"${studioLayerFlagName(bt, flag)}"`),
      ...STUDIO_LAYER_SMART_VIEWS.filter((view) => view !== "all").map((view) => `view:"${studioLayerSmartViewName(bt, view)}"`),
    ];
    expect(queries.filter((query) => parseStudioLayerQuery(query).diagnostics.length > 0)).toEqual([]);
  });
});
