import { describe, expect, it } from "vitest";
import { GLOSSARY_INITIALS, glossaryInitial } from "./learning-glossary-index";

describe("용어 가나다 탐색", () => {
  it.each([["컷새", "ㅋ"], ["  앵글", "ㅇ"], ["빅 클로즈업", "ㅂ"], ["쌍방향", "ㅅ"], ["ㄱ", "#"], ["Ｃｌｏｓｅ up", "ABC"], ["180도 법칙", "#"], ["", "#"]])("%s를 %s로 분류한다", (value, expected) => {
    expect(glossaryInitial(value)).toBe(expected);
    expect(GLOSSARY_INITIALS).toContain(expected);
  });
});
