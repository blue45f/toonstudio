import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { genreArt } from "./genre-art";

const GENRES = [
  "로맨스", "로판", "BL", "판타지", "현판", "SF", "게임판타지", "미스터리", "스릴러",
  "공포", "일상", "스포츠", "코미디", "학원", "역사", "드라마", "무협", "액션",
];

describe("genreArt", () => {
  it.each(GENRES)("%s 그림 파일이 실제로 있다", (genre) => {
    const src = genreArt(genre);
    expect(src).toBeDefined();
    expect(existsSync(resolve(process.cwd(), `apps/web/public${src}`))).toBe(true);
  });

  it("장르마다 그림이 다르다", () => {
    expect(new Set(GENRES.map(genreArt)).size).toBe(GENRES.length);
  });

  it("모르는 장르와 객체 기본 속성 이름에는 그림을 주지 않는다", () => {
    expect(genreArt("없는장르")).toBeUndefined();
    expect(genreArt("toString")).toBeUndefined();
  });
});
