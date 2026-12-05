import { describe, expect, it } from "vitest";

import { cycleLastGlyph, glyphChoicesFor } from "./studio-glyph-palette";

describe("cycleLastGlyph", () => {
  it("한글 소리 효과와 한자 쌍은 한 바퀴 돌면 처음 글자로 돌아온다", () => {
    expect(cycleLastGlyph("대사가 크")).toBe("대사가 ㅋ");
    expect(cycleLastGlyph("대사가 ㅋ")).toBe("대사가 크");
    expect(cycleLastGlyph("나라 樂")).toBe("나라 楽");
    expect(cycleLastGlyph("나라 楽")).toBe("나라 樂");
    let text = "끝!";
    const seen = new Set<string>();
    for (let step = 0; step < 4; step += 1) {
      text = cycleLastGlyph(text);
      seen.add(text);
    }
    expect(seen.has("끝！")).toBe(true);
    expect(cycleLastGlyph("끝！")).toBe("끝!");
  });

  it("순환에 없는 글자와 빈 문자열은 그대로 둔다", () => {
    expect(cycleLastGlyph("보통 문장")).toBe("보통 문장");
    expect(cycleLastGlyph("")).toBe("");
    expect(glyphChoicesFor("나")).toEqual([]);
    expect(glyphChoicesFor("樂")).toEqual(["樂", "楽"]);
  });
});
