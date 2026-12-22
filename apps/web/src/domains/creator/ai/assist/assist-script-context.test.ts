import { describe, expect, it } from "vitest";

import { describeAssistScript, numberedScriptCuts } from "./assist-script-context";

describe("AI에 보내는 대본", () => {
  it("편집기처럼 한 줄에 컷 번호 하나를 붙이고, 대본이 없거나 줄였으면 그 사실을 알린다", () => {
    expect(describeAssistScript("유적 최하층, 횃불이 꺼진다.\n\n카엘: \"뒤를 봐.\"\n")).toEqual([
      "현재 대본 초안(한 줄 = 한 컷):",
      "1. 유적 최하층, 횃불이 꺼진다.",
      "2. 카엘: \"뒤를 봐.\"",
    ]);
    expect(describeAssistScript(undefined)).toEqual(["현재 대본 초안: (없음)"]);
    // 예산을 넘으면 끝 줄(엔딩)을 먼저 남기고, 줄인 줄에는 …를 붙이며 전체 컷 수를 알린다.
    expect(numberedScriptCuts(`${"가".repeat(30)}\n${"나".repeat(30)}`, 40)).toEqual([
      `1. ${"가".repeat(24)}…`,
      "(일부 줄은 길이 제한으로 줄임, 전체 2컷)",
      `2. ${"나".repeat(12)}…`,
    ]);
  });

  it("컷 번호는 앱의 컷 나누기(줄바꿈만 기준)와 같고, 대본이 길면 가운데를 생략해 끝부분(엔딩)과 전체 컷 수를 남긴다", () => {
    // 줄 구분자(U+2028)는 앱에서 한 컷 안의 글자이고, 보이지 않는 문자(U+200B)만 있는 줄도 앱에서는 한 컷이다.
    expect(numberedScriptCuts("가\u2028나\r\n\u200b\n다", 600)).toEqual(["1. 가 나", "2. (빈 컷)", "3. 다"]);
    const shortCuts = (count: number) => Array.from({ length: count }, (_, index) => `컷${index + 1}`).join("\n");
    // 한 화 분량은 모두 보낸다.
    expect(numberedScriptCuts(shortCuts(160))).toHaveLength(160);
    const numbered = numberedScriptCuts(shortCuts(200));
    expect(numbered).toHaveLength(161);
    expect(numbered[119]).toBe("120. 컷120");
    expect(numbered[120]).toBe("(121~160번 컷 40개는 길이 제한으로 생략, 전체 200컷)");
    expect(numbered[121]).toBe("161. 컷161");
    expect(numbered.at(-1)).toBe("200. 컷200");
    // 글자 예산을 넘는 긴 회차도 마지막 컷과 전체 컷 수가 남는다.
    const longCuts = Array.from({ length: 30 }, (_, index) => `${index + 1}번 컷 ${"대사".repeat(13)}`).join("\n");
    const clipped = numberedScriptCuts(longCuts, 500);
    expect(clipped.at(-1)).toMatch(/^30\. 30번 컷 /u);
    expect(clipped.some((line) => /번 컷 \d+개는 길이 제한으로 생략, 전체 30컷\)$/u.test(line))).toBe(true);
    expect(clipped.join("\n").length).toBeLessThan(700);
    // 한 문단짜리 대본이나 긴 엔딩도 예산을 다 쓴다(끝 줄을 끝부분 몫으로만 자르지 않는다).
    expect(numberedScriptCuts("가".repeat(600), 500).at(-1)).toBe(`1. ${"가".repeat(498)}…`);
    const introAndEnding = numberedScriptCuts(`짧은 도입 컷\n${"엔".repeat(495)}`, 500);
    expect(introAndEnding[0]).toBe("1. 짧은 도입 컷");
    expect(introAndEnding.at(-1)).toBe(`2. ${"엔".repeat(490)}…`);
  });
});
