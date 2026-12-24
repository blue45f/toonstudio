import { describe, expect, it } from "vitest";

import { getCharacters, getFallbackSajuInterpretation, getFallbackZodiacInterpretation, withParticle } from "./fortune-engine-data";
import { analyzeSaju } from "./saju-analysis";
import { calculateSaju } from "./saju-utils";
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

  it("사주 풀이도 힘의 세기와 다섯 기운을 모두 돌려 겹친 표기가 남지 않는다", () => {
    const saju = calculateSaju("1990-06-15");
    const analysis = analyzeSaju(saju);
    const readings = getCharacters().flatMap((character) =>
      (["신강", "신약", "중화"] as const).flatMap((strength) =>
        (["목", "화", "토", "금", "수"] as const).map((usefulElement) =>
          getFallbackSajuInterpretation(saju, character, { ...analysis, strength, usefulElement }))));
    for (const reading of readings) expect(reading).not.toMatch(/[가-힣]\([가-힣]\)/u);
    expect(readings.join("\n")).toContain("넘치는 힘을 목으로 흘려보내면");
    expect(readings.join("\n")).toContain("넘치는 힘을 화로 흘려보내면");
  });
});
