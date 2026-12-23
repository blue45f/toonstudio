import { describe, expect, it } from "vitest";

import type { DialogueBatchItem } from "./studio-dialogue-batch";
import { analyzeDialogueRegister } from "./studio-dialogue-register";

const item = (id: string, text: string, patch: Partial<DialogueBatchItem> = {}): DialogueBatchItem => ({
  id, pageId: "p1", pageIndex: 0, elType: "bubble", text, hidden: false, locked: false, ...patch,
});

const groupOf = (text: string) => analyzeDialogueRegister([item("a", text)]).lines[0]!.group;
const isMixed = (text: string, patch?: Partial<DialogueBatchItem>) =>
  analyzeDialogueRegister([item("a", text, patch)]).mixed.length === 1;

describe("studio-dialogue-register", () => {
  it("대사를 말끝으로 나누고 묶음마다 몇 개인지 센다", () => {
    const report = analyzeDialogueRegister([
      item("a", "어디로 가시나요?"),
      item("b", "우산은 하나뿐이야."),
      item("c", "그럼 같이 쓰자.", { pageId: "p2", pageIndex: 1 }),
      item("d", "이리 오너라."),
      item("e", "쾅!"),
    ]);

    expect(report.lines.map(({ id, pageId, pageIndex, group }) => [id, pageId, pageIndex, group])).toEqual([
      ["a", "p1", 0, "polite"], ["b", "p1", 0, "casual"], ["c", "p2", 1, "casual"], ["d", "p1", 0, "old"], ["e", "p1", 0, "unknown"],
    ]);
    expect(report.counts).toEqual({ polite: 1, casual: 2, old: 1, unknown: 1 });
    expect(report.mixed).toEqual([]);
  });

  it("한 말풍선에 존댓말과 반말이 함께 있으면 어느 문장이 그런지 알려 준다", () => {
    const [line] = analyzeDialogueRegister([item("a", "정말 죄송해요. 내가 잘못했어.")]).mixed;
    expect(line?.sentences).toEqual([
      { text: "정말 죄송해요.", group: "polite" },
      { text: "내가 잘못했어.", group: "casual" },
    ]);
  });

  it("해요체와 하십시오체를 함께 쓰는 건 섞인 말투가 아니다", () => {
    expect(isMixed("안녕하세요. 새로 온 김민지입니다.")).toBe(false);
  });

  it("짧은 부름이나 되묻는 말은 섞인 말투로 보지 않는다", () => {
    expect(isMixed("야! 거기 서세요!")).toBe(false);
    expect(isMixed("어? 선생님, 여기 계셨어요?")).toBe(false);
    expect(isMixed("네? 뭐라고요?")).toBe(false);
  });

  it("남의 말을 옮긴 따옴표 안은 그 사람의 말투로 보지 않는다", () => {
    expect(isMixed("엄마가 “얼른 들어와!”라고 하셨어요.")).toBe(false);
    expect(groupOf("“같이 가자.”")).toBe("casual");
  });

  it("말풍선 모양에 맞춰 나눈 줄을 문장 끝으로 읽지 않는다", () => {
    expect(groupOf("같이 가\n주세요.")).toBe("polite");
    expect(isMixed("같이 가\n주세요.")).toBe(false);
  });

  it("여러 사람의 말이 함께 놓일 수 있는 자유 글자는 섞였다고 하지 않는다", () => {
    expect(isMixed("정말 죄송해요. 내가 잘못했어.", { elType: "text" })).toBe(false);
  });

  it("빈 글과 화면에 없는 대사는 세지 않는다", () => {
    const report = analyzeDialogueRegister([item("a", "  "), item("b", "안녕하세요.", { hidden: true }), item("c", "같이 가자.", { locked: true })]);
    expect(report.lines.map((line) => line.id)).toEqual(["c"]);
  });
});
