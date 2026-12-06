import { afterEach, describe, expect, it } from "vitest";

import {
  clearTextCharacterStyle,
  copyTextCharacterStyle,
  peekTextCharacterStyle,
  textCharacterStylePatch,
} from "./studio-text-style-clipboard";

afterEach(() => clearTextCharacterStyle());

describe("textCharacterStylePatch", () => {
  it("글자 모양만 복사하고 문장과 위치는 빼 둔다", () => {
    const patch = textCharacterStylePatch({
      font: "Pretendard",
      fontSize: 28,
      fill: "#111111",
      fontStyle: "bold",
      letterSpacing: 1,
    });
    expect(patch).toEqual({
      font: "Pretendard",
      fontSize: 28,
      fill: "#111111",
      fontStyle: "bold",
      letterSpacing: 1,
    });
    expect(patch).not.toHaveProperty("text");
    expect(patch).not.toHaveProperty("x");
  });

  it("복사한 모양은 다음 글 블록에 붙일 때까지 남아 있다", () => {
    copyTextCharacterStyle({ fontSize: 18, fill: "#222222", stroke: "#000000" });
    expect(peekTextCharacterStyle()).toEqual({ fontSize: 18, fill: "#222222", stroke: "#000000" });
  });
});
