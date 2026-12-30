import { describe, expect, it } from "vitest";
import { measurePage, type ReadBubbles } from "./image-reference";
import { prepareScriptComparison } from "./script-comparison";

function session(text: string, count = 1, recognize = true) {
  const result = prepareScriptComparison(text, count, recognize);
  if ("error" in result) throw new Error(result.error);
  return result.session;
}

describe("대본과 웹툰 이미지 대조", () => {
  it.each([
    ["", 1, "script"],
    ["컷 3 문이 열린다.", 1, "numbering"],
    ["1컷\n3컷", 1, "numbering"],
    ["1컷\n1컷", 1, "numbering"],
    ["지우: 안녕\n1컷", 1, "numbering"],
    ["1컷", 2, "count"],
    ["1화\n1컷\n2화\n1컷", 1, "count"],
    ["1컷", 101, "count"],
    ["1컷", 0, "count"],
    ["1컷 " + "가".repeat(4097), 1, "size"],
  ] as const)("편수와 연속 번호를 사용 전에 확인한다 · %$", (text, count, error) => {
    expect(prepareScriptComparison(text, count, true)).toEqual({ error });
  });

  it("회차마다 별도로 대조해 화자, 원문, 인식 문장을 남기지 않는다", () => {
    const tool = session("1화\n1컷 온유: “먼저 갈래?”\n온유: 기다릴게.\n2컷 문이 열린다.\n2화\n1컷 소리: 먼저 갈래?", 2);
    tool.read(0, 2, "먼저\n갈래!");
    tool.read(0, 2, "기다릴게");
    tool.read(0, 1, "문이 열린다.");
    tool.read(1, 1, "먼저 갈래");
    tool.read(1, 2, "원고에만 있는 문장");
    expect(tool.report(0)).toEqual({ unit: "panel", count: 2, dialogue: {
      matches: [{ script: 1, image: 2, lines: 2 }], unmatched: 0, repeated: 0, excluded: 0,
    } });
    expect(tool.report(1).dialogue?.matches).toEqual([{ script: 1, image: 1, lines: 1 }]);
    expect(JSON.stringify([tool, tool.report(0), tool.report(1)])).not.toMatch(/온유|소리|먼저|기다릴|문이|원고/u);
  });

  it("한두 글자, 숫자, 지문과 다른 컷의 같은 대사는 위치를 확정하지 않는다", () => {
    const tool = session("1컷 온유: 약속해.\n온유: 그래?\n온유: 12345\n2컷 온유: 약속해!\n3컷 소리: 내일 봐.\n4컷 소리: 열차가 떠났어.");
    tool.read(0, 1, "약속해");
    tool.read(0, 2, "그래");
    tool.read(0, 2, "12345");
    tool.read(0, 1, "내일 봐!");
    tool.read(0, 2, "내일 봐");
    tool.read(0, 1, "내일 봐");
    tool.read(0, 4, "열차가 도착했어.");
    expect(tool.report(0).dialogue).toEqual({ matches: [], repeated: 3, excluded: 2, unmatched: 1 });
  });

  it("영문 대소문자와 전각은 맞추되 본문 속 숫자와 부호는 보존한다", () => {
    const tool = session("Ep. 1\nCUT 1 Mira: HELLO!\nPanel 2 Mira: Wait 1.5 hours.\nPanel 3 Mira: Don't stop.");
    tool.read(0, 1, "Ｈｅｌｌｏ");
    tool.read(0, 1, "hello!");
    tool.read(0, 2, "Wait 15 hours.");
    tool.read(0, 3, "Dont stop");
    expect(tool.report(0).dialogue).toEqual({
      matches: [{ script: 1, image: 1, lines: 1 }], repeated: 0, excluded: 0, unmatched: 2,
    });
  });

  it("인식을 선택하지 않으면 분량만 대조한다", () => {
    const tool = session("1컷 온유: 들어가자.", 1, false);
    tool.read(0, 1, "들어가자");
    expect(tool.report(0).dialogue).toBeUndefined();
    expect(tool.report(0).count).toBe(1);
  });

  it("컷 번호를 쓰지 않은 대본은 지문을 빼고 대사 순번으로만 찾는다", () => {
    const tool = session("장면 1 — 숲\n지우: 왜?\n우산을 편다.\n\n장면 2 — 강가\n지우: 두고 가자.");
    tool.read(0, 8, "두고가자");
    expect(tool.report(0)).toEqual({ unit: "line", count: 2, dialogue: {
      matches: [{ script: 2, image: 8, lines: 1 }], unmatched: 0, repeated: 0, excluded: 1,
    } });
  });

  it("경계와 인식 점수가 불확실한 글을 대조 근거에서 뺀다", () => {
    const panel = { x: 0, width: 90, height: 85, warnings: [] };
    const layout = { width: 100, height: 300, level: "high" as const, undetectable: [], panels: [
      { ...panel, y: 0, level: "low" as const, order: 1 },
      { ...panel, y: 100, level: "high" as const, order: 2 },
      { ...panel, y: 200, level: "high" as const, order: 3 },
    ] };
    const speech = (text: string, y: number, confidence = 0.99) => ({
      kind: "bubble-text" as const, text, confidence, textBox: { x1: 5, x2: 85, y1: y, y2: y + 30 },
    });
    const read: ReadBubbles = { width: 100, height: 300, bubbles: 7, skippedEmpty: 0, skippedVertical: 0, blocks: [
      speech("나침반", 10), speech("나침반", 130, Number.NaN), speech("나침반", 130, 1.1), speech("나침반", 130, 0.2),
      speech("나침반", 80), { ...speech("나침반", 130), kind: "free-text" }, speech("여기야", 218),
    ] };
    const tool = session("1컷 지우: 나침반\n2컷 지우: 여기야");
    const page = measurePage("합성", layout, read, (panel, text) => tool.read(0, panel, text));
    expect(page.page.ocr).toMatchObject({ weak: 3, unplaced: 1, freeText: 1 });
    expect(tool.report(0).dialogue).toMatchObject({ matches: [{ script: 2, image: 3, lines: 1 }], unmatched: 1 });
  });

  it("같은 컷에서 이어진 두세 말풍선만 검토 후보로 보여 주고 한 줄 대조와 원문은 분리한다", () => {
    const tool = session("1화\n1컷 소리: 나침반 기다려.\n2컷 온유: 눈앞에서 사라졌어!\n3컷 지우: 두 손을 뻗어.\n2화\n하은: 나침반 기다려.", 2);
    tool.readGroup(0, 3, ["나침반", "기다려!"]);
    tool.readGroup(0, 4, ["눈앞에서", "사라", "졌어"]);
    tool.read(0, 1, "두 손을 뻗어");
    const result = tool.report(0);
    expect(result.dialogue).toEqual({
      matches: [{ script: 3, image: 1, lines: 1 }], unmatched: 2, repeated: 0, excluded: 0,
      splits: [{ script: 1, image: 3, bubbles: 2 }, { script: 2, image: 4, bubbles: 3 }],
    });
    expect(tool.report(1).dialogue?.splits).toBeUndefined();
    tool.readGroup(1, 5, ["나침반", "기다려"]);
    expect(tool.report(1)).toMatchObject({ unit: "line", dialogue: { splits: [{ script: 1, image: 5, bubbles: 2 }] } });
    expect(JSON.stringify([result, tool])).not.toMatch(/나침반|기다려|소리|손을|사라졌어/u);
  });

  it("먼저 또는 나중에 한 말풍선이 그대로 연결되면 확정 위치만 남긴다", () => {
    for (const early of [true, false]) {
      const tool = session("1컷 하은: 사라진 나침반");
      if (early) tool.read(0, 7, "사라진 나침반");
      tool.readGroup(0, 3, ["사라진", "나침반"]);
      if (!early) tool.read(0, 7, "사라진 나침반");
      expect(tool.report(0).dialogue).toEqual({
        matches: [{ script: 1, image: 7, lines: 1 }], unmatched: 0, repeated: 0, excluded: 0,
      });
    }
  });

  it("다른 컷이나 대본에서 반복한 대사, 따로 일치하는 말풍선, 숫자와 짧은 말은 확정하지 않는다", () => {
    const dual = session("가을: 나침반 기다려");
    for (const n of [3, 9]) dual.readGroup(0, n, ["나침반", "기다려"]);
    expect(dual.report(0).dialogue?.splits).toBeUndefined();
    const off = session("소리: 나침반 기다려", 1, false);
    off.readGroup(0, 1, ["나침반", "기다려"]);
    expect(off.report(0).dialogue).toBeUndefined();
    for (const source of ["나침반 기다려\n소리: 나침반 기다려", "나침반 기다려\n소리: 나침반"]) {
      const tool = session("소리: " + source);
      tool.readGroup(0, 1, ["나침반", "기다려"]);
      expect(tool.report(0).dialogue?.splits).toBeUndefined();
    }
    for (const parts of [["기다려"], ["나침반", "나침반"], ["기다려", "12345"], ["왜", "지금이야말로"],
      ["나를", "봐줘"], ["나침반", "기다려", "마지막", "순간"]]) {
      const tool = session("소리: " + parts.join(" "));
      tool.readGroup(0, 1, parts);
      expect(tool.report(0).dialogue?.splits).toBeUndefined();
    }
    const separate = session("소리: 오늘 서둘러야지.\n소리: 오늘!");
    separate.readGroup(0, 1, ["오늘", "서둘러야지"]);
    expect(separate.report(0).dialogue?.splits).toBeUndefined();
    const ordered = session("소리: 나침반 기다려");
    ordered.readGroup(0, 0, ["나침반", "기다려"]);
    ordered.readGroup(0, 1, ["기다려", "나침반"]);
    ordered.readGroup(0, 1, ["나침반!", "기다려"]);
    expect(ordered.report(0).dialogue?.splits).toBeUndefined();
  });

  it("컷 경계, 건너뛴 말풍선과 불확실한 글자를 사이에 두고 잇지 않는다", () => {
    const frame = { x: 0, y: 0, width: 100, height: 120, warnings: [], order: 1, level: "high" as const };
    const layout = { width: 100, height: 240, level: "high" as const, undetectable: [], panels: [frame, { ...frame, y: 120, order: 2 }] };
    const bubble = (text: string, y: number, confidence = 0.99) => ({
      kind: "bubble-text" as const, text, confidence, textBox: { x1: 5, x2: 85, y1: y, y2: y + 25 },
    });
    const left = bubble("내일도", 5), right = bubble("기다려", 80);
    const read = { width: 100, height: 240, bubbles: 2, skippedEmpty: 0, skippedVertical: 0, blocks: [left, right] };
    function verify(input: ReadBubbles) {
      const tool = session("세민: 내일도 기다려");
      const page = measurePage("연습", layout, input, (n, text) => tool.read(0, n, text),
        (n, parts) => tool.readGroup(0, n, parts));
      expect(JSON.stringify(page)).not.toMatch(/내일도|기다려/u);
      return tool.report(0).dialogue?.splits;
    }
    expect(verify(read)).toEqual([{ script: 1, image: 1, bubbles: 2 }]);
    for (const data of [{ ...read, skippedVertical: 1 }, { ...read, skippedEmpty: 1 }, { ...read, height: 238 },
      { ...read, blocks: [left, bubble("기다려", 140)] }, { ...read, blocks: [left, bubble("모호함", 43, 0.4), right] },
      { ...read, blocks: [left, bubble("걸침", 108), right] }]) expect(verify(data)).toBeUndefined();
  });

  it("백 편에서 같은 문장을 서로 다른 컷으로 대조한다", () => {
    const tool = session(Array.from({ length: 100 }, (_, i) => `${i + 1}화\n컷 1 소리: 거기 서!`).join("\n"), 100);
    for (let i = 0; i < 100; i++) tool.read(i, i + 1, "거기서");
    for (let i = 0; i < 100; i++) expect(tool.report(i).dialogue?.matches).toEqual([{ script: 1, image: i + 1, lines: 1 }]);
  });
});
