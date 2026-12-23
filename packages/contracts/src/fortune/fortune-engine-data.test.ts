import { describe, expect, it } from "vitest";

import { getCharacters, getFallbackZodiacInterpretation, withParticle } from "./fortune-engine-data";
import { getZodiacSign } from "./zodiac";

describe("운세 문장의 조사", () => {
  it.each([
    ["아라", "아라가"],
    ["레온", "레온이"],
    ["토(土)", "토(土)가"],
    ["금(金)", "금(金)이"],
    ["Luna", "Luna가"],
  ])("%s 뒤에는 받침에 맞는 조사를 붙인다", (word, expected) => {
    expect(withParticle(word, "이", "가")).toBe(expected);
  });

  it("캐릭터와 별자리를 모두 돌려도 '이(가)' 같은 겹친 표기가 남지 않는다", () => {
    const signs = Array.from({ length: 12 }, (_, month) => getZodiacSign(month + 1, 10));
    expect(new Set(signs.map((sign) => sign.ko)).size).toBe(12);
    for (const character of getCharacters()) {
      for (const sign of signs) {
        expect(getFallbackZodiacInterpretation(sign, 70, "황금색", character)).not.toMatch(/[가-힣]\([가-힣]\)/u);
      }
    }
  });
});
