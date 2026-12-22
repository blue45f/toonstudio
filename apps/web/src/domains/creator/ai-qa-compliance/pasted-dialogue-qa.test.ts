import { describe, expect, it } from "vitest";

import {
  checkPastedDialogue,
  PASTED_DIALOGUE_MAX_CHARS,
  PASTED_DIALOGUE_MAX_LINES,
  type PastedDialogueWordHit,
} from "./pasted-dialogue-qa";
import type { AgeRatingTier, ComplianceRegion } from "./webtoon-ai-qa-continuity-engine";

function wordHits(
  text: string,
  region: ComplianceRegion = "KR",
  targetRating: AgeRatingTier = "ALL",
): readonly PastedDialogueWordHit[] {
  return checkPastedDialogue({ text, region, targetRating }).hits.filter((hit) => hit.kind === "word");
}

describe("붙여 넣은 대사 검사", () => {
  it("빈 줄까지 세어 작가가 붙여 넣은 줄 번호를 그대로 알려 준다", () => {
    const report = checkPastedDialogue({
      text: "안녕!\n\n  담배 한 대만 줘.\n몇일 뒤에 봐.",
      region: "KR",
      targetRating: "ALL",
    });
    expect(report.checkedLineCount).toBe(3);
    expect(report.skippedLineCount).toBe(0);
    expect(report.hits.map((hit) => [hit.kind, hit.lineNumber, hit.matchedText])).toEqual([
      ["word", 3, "담배"],
      ["spelling", 4, "몇일"],
    ]);
    expect(report.hits[0]?.lineText).toBe("담배 한 대만 줘.");
  });

  it.each([
    "다음주에 봐",
    "나 혼자해 볼게",
    "사절단이 도착했다",
    "전투신이 멋졌어",
    "기술병이었어",
    "교복 입고 미술실로 와",
    "폭음이 들렸다",
    "카피라이터 불러와",
    "소주제를 정하자",
    "최소주문 금액이 얼마야?",
    "커피를 흘렸어",
    "자살골을 넣었어",
    "고어텍스 재킷 어때?",
    "마술 한 번 보여 줘",
    "Put on your Gore-Tex jacket.",
  ])("평범한 대사 «%s»를 등급 낱말로 잘못 잡지 않는다", (line) => {
    expect(wordHits(line)).toEqual([]);
  });

  it.each([
    ["소주 한잔 하자", "alcohol"],
    ["술 마시러 가자", "alcohol"],
    ["맥주나 마실래?", "alcohol"],
    ["음주 운전은 안 돼", "alcohol"],
    ["빈 술병이 굴러다녔다", "alcohol"],
    ["Let's grab a beer.", "alcohol"],
    ["담배 있어?", "smoking"],
    ["피를 흘리고 있어", "violence"],
    ["온몸이 피투성이야", "violence"],
    ["손가락이 절단됐어", "violence"],
    ["자해한 흔적이야", "self-harm"],
    ["자살하지 마", "self-harm"],
    ["옥상에서 투신했대", "self-harm"],
    ["알몸으로 뛰었대", "exposure"],
    ["카톡 해", "trademark-brand"],
    ["나이키 신발이네", "trademark-brand"],
  ] as const)("확인이 필요한 대사 «%s»를 %s로 찾는다", (line, category) => {
    expect(wordHits(line).map((hit) => hit.category)).toEqual([category]);
  });

  it("지역과 등급에 따라 꼭 확인할 낱말과 참고할 낱말을 나누고, 해당 없으면 알리지 않는다", () => {
    expect(wordHits("담배 있어?", "KR", "12+")[0]?.attention).toBe("check");
    expect(wordHits("담배 있어?", "KR", "15+")[0]?.attention).toBe("note");
    expect(wordHits("담배 있어?", "SEA", "15+")[0]?.attention).toBe("check");
    expect(wordHits("담배 있어?", "KR", "19+")).toEqual([]);
  });

  it("상표 이름에는 바꿔 쓸 이름을 함께 준다", () => {
    const [hit] = wordHits("스타벅스 앞에서 봐");
    expect(hit?.category).toBe("trademark-brand");
    expect(hit?.replacementNames).toContain("별빛카페");
  });

  it("맞춤법 후보를 모두 넣은 글을 만들고 줄과 들여쓰기는 그대로 둔다", () => {
    const report = checkPastedDialogue({
      text: "민수: 이제 갈께!\n\n  할수있어, 몇일이면 돼.",
      region: "KR",
      targetRating: "ALL",
    });
    expect(report.correctedText).toBe("민수: 이제 갈게!\n\n  할 수 있어, 며칠이면 돼.");
  });

  it.each([
    ["내가 할수있을것같아", "내가 할 수 있을 것 같아", ["할수있을것같아"]],
    ["몇일걸릴것같아", "며칠걸릴 것 같아", ["몇일걸릴것같아", "몇일"]],
  ])("%s: 한 어절에 고칠 곳이 겹쳐도 모두 고친다", (text, corrected, matched) => {
    const report = checkPastedDialogue({ text, region: "KR", targetRating: "ALL" });
    expect(report.hits.map((hit) => hit.matchedText).sort()).toEqual([...matched].sort());
    expect(new Set(report.hits.map((hit) => hit.id)).size).toBe(report.hits.length);
    expect(report.correctedText).toBe(corrected);
  });

  it("일부러 되풀이한 말, 줄임표, 이어 붙인 문장은 고치지 않는다", () => {
    const text = "빨리 빨리 가자!\n…그래서?\n정말…뭐야";
    const report = checkPastedDialogue({ text, region: "KR", targetRating: "ALL" });
    expect(report.hits).toEqual([]);
    expect(report.correctedText).toBe(text);
  });

  it("한 번에 검사하는 줄 수를 넘으면 검사하지 않은 줄 수를 알려 준다", () => {
    const text = Array.from({ length: PASTED_DIALOGUE_MAX_LINES + 5 }, () => "담배 있어?").join("\n");
    const report = checkPastedDialogue({ text, region: "KR", targetRating: "ALL" });
    expect(report.checkedLineCount).toBe(PASTED_DIALOGUE_MAX_LINES);
    expect(report.skippedLineCount).toBe(5);
    expect(report.hits).toHaveLength(PASTED_DIALOGUE_MAX_LINES);
    expect(report.correctedText).toBe(text);
  });

  it("글자 수 한도를 넘긴 뒤의 줄은 검사하지 않았다고 알려 준다", () => {
    const text = `안녕.\n${"가".repeat(PASTED_DIALOGUE_MAX_CHARS)}\n담배 있어?`;
    const report = checkPastedDialogue({ text, region: "KR", targetRating: "ALL" });
    expect(report.checkedLineCount).toBe(1);
    expect(report.skippedLineCount).toBe(2);
    expect(report.hits).toEqual([]);
  });

  it("빈 글은 검사할 줄이 없다고 알려 준다", () => {
    const report = checkPastedDialogue({ text: " \n\n", region: "KR", targetRating: "ALL" });
    expect(report).toMatchObject({ checkedLineCount: 0, skippedLineCount: 0, hits: [] });
  });
});
