import { describe, expect, it } from "vitest";

import { studioFontUses, studioUnlistedFonts } from "./studio-font-uses";

describe("원고에 쓰인 글꼴 모으기", () => {
  it("글꼴·굵기·기울기마다 그 모양으로 적은 글자를 한 번씩 모은다", () => {
    const uses = studioFontUses([
      { type: "text", text: "가나가", rubySpans: [{ ruby: "か" }], rangeFormats: [{ start: 1, end: 2, fontStyle: "bold italic" }] },
      { type: "bubble", font: "'Jua', sans-serif", fontStyle: "normal", text: "다" },
      { type: "image" },
      { type: "text", text: "" },
    ]);
    expect([...uses]).toEqual([
      ["700 16px Pretendard, sans-serif", "가나か"],
      ["italic 700 16px Pretendard, sans-serif", "나"],
      ["400 16px 'Jua', sans-serif", "다"],
    ]);
  });

  it("앱이 받아 오지 않는 글꼴의 이름만 고른다", () => {
    const font = (value: string | null) => ({ type: "text", font: value });
    expect(studioUnlistedFonts([
      font("Pretendard, sans-serif"), font("'Jua', sans-serif"), font("'Do Hyeon', sans-serif"), font(null), font("sans-serif"),
      font("'내 글씨', sans-serif"), font("'내 글씨', cursive"), font("\"Apple SD Gothic Neo\", sans-serif"),
    ])).toEqual(["Apple SD Gothic Neo", "내 글씨"]);
  });
});
