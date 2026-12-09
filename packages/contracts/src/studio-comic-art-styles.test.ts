import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_COMIC_ART_STYLE_ID, STUDIO_COMIC_ART_STYLES, findStudioComicArtStyle } from "./studio-comic-art-styles.mjs";

describe("만화 작화 지침 공용 계약", () => {
  it("웹과 MCP에서 변경할 수 없는 서로 다른 지침을 제공한다", () => {
    expect(STUDIO_COMIC_ART_STYLES).toHaveLength(23);
    expect(new Set(STUDIO_COMIC_ART_STYLES.map((entry) => entry.id)).size).toBe(23);
    expect(new Set(STUDIO_COMIC_ART_STYLES.map((entry) => entry.prompt)).size).toBe(23);
    expect(Object.isFrozen(STUDIO_COMIC_ART_STYLES)).toBe(true);
    for (const entry of STUDIO_COMIC_ART_STYLES) {
      expect(entry.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/u);
      expect(entry.nameKo).toMatch(/[가-힣]/u);
      expect(entry.nameEn.length).toBeGreaterThan(0);
      expect(entry.prompt.length).toBeGreaterThan(80);
      expect(Object.isFrozen(entry)).toBe(true);
    }
  });
  it("알 수 없는 선택은 임의의 작화로 바꾸지 않는다", () => {
    expect(findStudioComicArtStyle(DEFAULT_STUDIO_COMIC_ART_STYLE_ID)?.id).toBe("webtoon-clean");
    expect(findStudioComicArtStyle("unknown")).toBeNull();
    expect(findStudioComicArtStyle({ id: "webtoon-clean" })).toBeNull();
  });
});
