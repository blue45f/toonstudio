/** 영어 화면의 메인 메뉴에 한국어가 섞이지 않는지 지킨다. 다른 언어도 언어 파일에 없는 글은 이 영어를 쓴다. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  STUDIO_MENU_BASE_STATE as base,
  STUDIO_MENU_PACKS as packs,
  STUDIO_MENU_STATES as states,
  studioMenuIn as menuIn,
} from "../__fixtures__/studio-main-menu.test-fixture";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";

const HANGUL = /[가-힣]/u;

describe("영어 메인 메뉴", () => {
  let previous: string;

  beforeEach(() => {
    previous = useI18n.getState().lang;
  });

  afterEach(() => {
    useI18n.setState({ lang: previous });
  });

  it("항목 이름·구역 이름·쓸 수 없는 이유·설명에 한국어가 없다", () => {
    const korean = new Set<string>();
    const look = (path: string, field: string, text: string | undefined) => {
      if (text && HANGUL.test(text)) korean.add(`${path} ${field}: ${text}`);
    };
    for (const state of states) {
      for (const group of [...menuIn("en", state), ...menuIn("en", state, ["correctCurrentStroke", "createAdjustmentLayer"])]) {
        look(group.id, "group", group.label);
        for (const item of group.items) {
          const path = `${group.id}/${item.id}`;
          look(path, "label", item.label);
          look(path, "section", item.sectionLabel);
          look(path, "reason", item.unavailableReason);
          look(path, "hint", [item.hint?.title, item.hint?.description, item.hint?.tip].join(" "));
        }
      }
    }
    expect([...korean].sort()).toEqual([]);
  });

  it("언어 파일이 아직 오지 않아도 앱에서 고른 언어의 이름을 쓴다", () => {
    const names = (lang: "ko" | "en") => new Map(menuIn(lang, base, [], {}).flatMap(({ id, items }) =>
      items.map((item) => [`${id}/${item.id}`, item.label])));
    expect(names("ko").get("select/lasso")).toBe("올가미");
    expect(names("ko").get("window/all-tools")).toBe("모든 도구 보기");
    expect(names("en").get("select/lasso")).toBe("Lasso select");
    expect(names("en").get("window/all-tools")).toBe("All tools");
  });

  it("언어 파일에 이름이 없는 항목은 기능 찾기와 같은 영어 이름을 쓴다", () => {
    const plain = (label: string | undefined) => label?.replace(/…$/u, "");
    const korean = new Map(menuIn("ko", base).flatMap(({ id, items }) => items.map((item) => [`${id}/${item.id}`, item.label])));
    const different: string[] = [];
    for (const group of menuIn("en", base)) {
      for (const item of group.items) {
        const path = `${group.id}/${item.id}`;
        const { labelKey = `studio.mainMenu.item.${(item.legacyPath ?? path).replace("/", ".")}` } = item as { labelKey?: string };
        if (packs.en[labelKey] !== undefined) continue;
        const command = STUDIO_COMMAND_CATALOG.find(({ origins }) =>
          origins.some(({ source, nativeId }) => source === "menu" && nativeId === path));
        const name = (locale: string) => plain(command?.labels.find((label) => label.locale === locale)?.label);
        // 한국어 이름부터 다른 항목(열기·닫기처럼 상태에 따라 바뀌는 이름 등)은 영어도 다를 수 있다.
        if (plain(korean.get(path)) !== name("ko")) continue;
        if (plain(item.label) !== name("en")) different.push(`${path}: ${item.label} ≠ ${name("en")}`);
      }
    }
    expect(different).toEqual([]);
  });
});
