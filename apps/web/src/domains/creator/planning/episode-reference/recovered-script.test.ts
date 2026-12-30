import { describe, expect, it } from "vitest";
import { MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";
import { measurePage } from "./image-reference";
import { readScriptReference } from "./read-script-reference";
import { createScriptRecovery } from "./recovered-script";
import { prepareScriptComparison } from "./script-comparison";
import { nextEmptyPanel } from "./script-markers";

describe("작가가 대본에 적은 이름으로 말풍선의 화자 표시", () => {
  function setup(script: string, count = 1) {
    const comparison = prepareScriptComparison(script, count, true, true);
    if ("error" in comparison) throw new Error(comparison.error);
    const copy = createScriptRecovery();
    const { session } = comparison;
    const read = (episode: number, panel: number, text: string) => {
      session.read(episode, panel, text);
      copy.read(episode, panel, text);
    };
    const finish = (counts: readonly number[], ko = true) => copy.finish(counts, ko, session.speakerFor);
    return { read, session, finish };
  }

  it("대사 순서가 바뀌어도 이미지 표기와 빈 컷을 유지하고, 같은 대사가 다른 화에 나오면 따로 연결한다", () => {
    const { read, session, finish } = setup("8화\n1컷 소리: 기다려!\n2컷 [은우] 나침반\n9화\n지우： 나침반?", 2);
    read(0, 1, "나침반.");
    read(0, 3, "기 다려");
    read(1, 1, "나침반");
    const result = finish([3, 1]);
    expect(result).toEqual({
      text: "1화\n1컷\n“나침반.”\n2컷\n3컷\n“기 다려”\n2화\n1컷\n“나침반”", bubbles: 3, blankPanels: 1,
      attributed: { count: 3, text: "1화\n1컷\n은우: “나침반.”\n2컷\n3컷\n소리: “기 다려”\n2화\n1컷\n지우: “나침반”" },
    });
    if (!("attributed" in result) || !result.attributed || !("text" in result.attributed)) throw new Error("화자 연결 누락");
    expect(nextEmptyPanel(result.attributed.text, 0)).toMatchObject({ episode: 1, panel: 2, total: 1 });
    expect(readScriptReference(result.attributed.text, "", true)).toMatchObject({ episodes: [
      { count: 3, script: { speakers: 2, dialogue: 2 } }, { count: 1, script: { speakers: 1, dialogue: 1 } },
    ] });
    expect(session.speakerFor?.(0, 3, "나침반")).toBeUndefined();
    expect(JSON.stringify([session.report(0), session.report(1)])).not.toMatch(/은우|소리|지우|나침반|기다려/u);
  });

  it("대본 또는 같은 컷에 반복된 말, 짧은 대사, 추정한 화자와 지문은 제외한다", () => {
    const { read, finish } = setup([
      "유리: 어디야?", "민아: 어디야!", "유리: 기다려!", "은우: 몰라.", "“보이잖아” 유리가 말했다.",
      "효과음: 드르륵", "“괜찮아요”", "서우: 돌아가자.", "지우: 확인했어!",
    ].join("\n"));
    for (const line of ["어디야", "기다려", "기다려", "몰라", "보이잖아", "드르륵", "괜찮아요", "돌아가자", "확인했어"]) read(0, 1, line);
    read(0, 2, "돌아가자");
    const checked = finish([2]);
    if (!("attributed" in checked) || !checked.attributed || !("text" in checked.attributed)) throw new Error("확실한 화자 누락");
    expect(checked.attributed).toEqual({ count: 1, text: checked.text.replace("“확인했어”", "지우: “확인했어”") });
  });

  it.each([true, false])("일치하는 말풍선과 나뉜 대사가 모두 있으면 순서와 관계없이 이름을 붙이지 않는다 (%s)", early => {
    const { read, session, finish } = setup("주영: 나침반 기다려!");
    if (early) read(0, 1, "나침반 기다려");
    read(0, 2, "나침반");
    read(0, 2, "기다려");
    session.readGroup(0, 2, ["나침반", "기다려"]);
    if (!early) read(0, 1, "나침반 기다려");
    expect(finish([2])).toMatchObject({ attributed: { error: "unmatched" }, bubbles: 3 });
    expect(session.report(0).dialogue?.matches).toEqual([{ script: 1, image: 1, lines: 1 }]);
  });

  it("영어 대본의 화자만 옮긴다. 글자 인식과 복원 중 하나라도 끄면 이름을 조회할 수 없다", () => {
    const script = "Ep. 1\nPanel 1 Nina: It's late.\nPanel 2 Jade: It's late at 10.";
    const { read, finish } = setup(script);
    read(0, 1, "IT'S LATE");
    read(0, 1, "It's late at 11.");
    expect(finish([1], false)).toMatchObject({
      attributed: { count: 1, text: "Ep. 1\nPanel 1\nNina: “IT'S LATE”\n“It's late at 11.”" },
    });
    for (const [recognize, recover] of [[true, false], [false, true], [false, false]] as const) {
      const result = prepareScriptComparison(script, 1, recognize, recover);
      expect("session" in result && result.session.speakerFor).toBeUndefined();
    }
  });

  it("화자를 붙이면 줄 길이나 총 글자 수 한도를 넘을 때는 대사 전체를 그대로 남긴다", () => {
    const line = "가".repeat(4094);
    const large = createScriptRecovery();
    large.read(0, 1, line);
    expect(large.finish([1], true, () => "지우")).toEqual({
      text: "1화\n1컷\n“" + line + "”", bubbles: 1, blankPanels: 0, attributed: { error: "size" },
    });
    const full = createScriptRecovery();
    for (let i = 0; i < 100; i++) full.read(0, 1, "가".repeat(1195));
    const plain = full.finish([1]);
    expect(plain).toMatchObject({ bubbles: 100 });
    expect(full.finish([1], true, () => "하은")).toEqual({ ...plain, attributed: { error: "size" } });
    expect(full.finish([1])).toEqual(plain);
  });
});

describe("말풍선에서 검토용 대본 만들기", () => {
  it("여러 화의 빈 컷을 순환하고 지문이 있는 컷과 따옴표 속 번호는 건너뛴다", () => {
    const text = "제 7화 역에서\r\n컷 1 길을 걷는다.\n2컷\n“제 8화”\n [컷 3]  \n \nEp. 8\nPanel 1\n\nCUT #2\n“3컷”\n3컷";
    const first = nextEmptyPanel(text, 0);
    expect(first).toEqual({ episode: 7, panel: 3, caret: text.indexOf("]") + 1, index: 1, total: 3 });
    const second = nextEmptyPanel(text, first?.caret ?? 0);
    expect(second).toEqual({ episode: 8, panel: 1, caret: text.indexOf("Panel 1") + 7, index: 2, total: 3 });
    expect(nextEmptyPanel(text, second?.caret ?? 0)).toMatchObject({ episode: 8, panel: 3, caret: text.length, index: 3 });
    expect(nextEmptyPanel(text, text.length)).toEqual(first);
    expect(nextEmptyPanel("1화\n1컷\n비가 온다.\n2컷 서진: 정말이야?", 0)).toBeUndefined();
  });

  it("컷 순서와 같은 컷 안의 말풍선 순서를 지키며 빈 컷은 번호만 남긴다", () => {
    const copy = createScriptRecovery();
    copy.read(0, 3, "  저기\r\n누구야? ");
    copy.read(0, 1, "기다려");
    copy.read(0, 1, "  ");
    copy.read(0, 1, "기다려");
    copy.read(1, 2, "2화\n 컷 3\n민아: 노을");
    const result = copy.finish([3, 2]);
    const text = "1화\n1컷\n“기다려”\n“기다려”\n2컷\n3컷\n“저기 누구야?”\n2화\n1컷\n2컷\n“2화 컷 3 민아: 노을”";
    expect(result).toEqual({ text, bubbles: 4, blankPanels: 2 });
    const check = readScriptReference(text, "", true);
    expect(check).toMatchObject({ episodes: [
      { count: 3, script: { dialogue: 3, speakers: 0, numberingIssue: false },
        panels: [{ dialogue: 2 }, { written: false, dialogue: 0 }, { dialogue: 1 }] },
      { count: 2, script: { dialogue: 1, speakers: 0, numberingIssue: false } },
    ] });
    const compare = prepareScriptComparison(text, 2, true);
    if ("error" in compare) throw new Error(compare.error);
    compare.session.read(0, 3, "저기\n누구야?");
    expect(compare.session.report(0).dialogue).toMatchObject({ matches: [{ script: 3, image: 3, lines: 1 }], repeated: 2 });
  });

  it("긴 대사 안의 인용문과 물음표를 보존하고 이름은 추측하지 않는다", () => {
    const copy = createScriptRecovery();
    const quote = `‘왜’라는 낱말과 "기다려" 하은이 물었다 ${"정말".repeat(128)}?`;
    copy.read(0, 1, quote);
    const result = copy.finish([1], false);
    if ("error" in result) throw new Error(result.error);
    expect(result.text).toBe(`Ep. 1\nPanel 1\n“${quote}”`);
    const read: string[] = [];
    const check = readScriptReference(result.text, "", true, (_i, _p, line) => read.push(line));
    expect(check).toMatchObject({ episodes: [{ count: 1, script: { dialogue: 1, speakers: 0, ending: "question" } }] });
    expect(read).toEqual([quote]);
  });

  it("신뢰도가 낮은 글자, 컷 경계, 말풍선 밖 글, 불확실한 컷은 제외한다", () => {
    const copy = createScriptRecovery();
    const block = { kind: "bubble-text" as const, text: "원고검증문장", confidence: 0.89, textBox: { x1: 8, x2: 93, y1: 10, y2: 60 } };
    const frame = { x: 0, y: 0, width: 100, height: 100, level: "high" as const, warnings: [], order: 1 };
    const layout = { width: 100, height: 200, level: "high" as const, undetectable: [], panels: [frame,
      { ...frame, order: 2, y: 100, level: "low" as const }] };
    const page = measurePage("검토.png", layout, {
      width: 100, height: 200, bubbles: 4, skippedEmpty: 0, skippedVertical: 0,
      blocks: [
        block, { ...block, confidence: 0.59, text: "흐림" }, { ...block, kind: "free-text", text: "효과음" },
        { ...block, text: "경계", textBox: { ...block.textBox, y1: 80, y2: 120 } },
        { ...block, text: "확인", textBox: { ...block.textBox, y1: 110, y2: 140 } },
      ],
    }, (panel, text) => copy.read(0, panel, text));
    expect(copy.finish([page.panels.length])).toEqual({ text: "1화\n1컷\n“원고검증문장”\n2컷", bubbles: 1, blankPanels: 1 });
    expect(JSON.stringify(page)).not.toContain("원고검증문장");
  });

  it("대사가 없거나 회차·컷 범위가 맞지 않으면 일부만 내놓지 않는다", () => {
    expect(createScriptRecovery().finish([1])).toEqual({ error: "empty" });
    for (const [i, panel, counts] of [
      [0, 2, [1]], [1, 1, [1]], [0, 1, [1, 0]], [0, 1, [1.5]], [0, 0, [1]], [MAX_STORY_CHAPTERS, 1, [1]],
      [0, 1, Array.from({ length: MAX_STORY_CHAPTERS + 1 }, () => 1)],
    ] as const) {
      const copy = createScriptRecovery();
      copy.read(i, panel, "하나");
      expect(copy.finish(counts)).toEqual({ error: "panels" });
    }
  });

  it("줄 길이와 회차 줄 수, 번호와 줄바꿈을 합친 총 글자 수를 검사한다", () => {
    const copy = createScriptRecovery();
    copy.read(0, 1, "물".repeat(4094));
    expect(copy.finish([7999])).toMatchObject({ blankPanels: 7998 });
    expect(copy.finish([8000])).toEqual({ error: "size" });
    copy.read(0, 1, "물".repeat(4095));
    expect(copy.finish([1])).toEqual({ error: "size" });
    const full = createScriptRecovery();
    for (let i = 0; i < 30; i++) full.read(0, 1, "별".repeat(3997 - (i === 0 ? 5 : 0)));
    const result = full.finish([1]);
    if ("error" in result) throw new Error(result.error);
    expect(result.text).toHaveLength(MAX_STORY_SCRIPT_CHARS);
    expect(full.finish([2])).toEqual({ error: "size" });
    full.read(0, 1, "가득 찼다");
    expect(full.finish([1])).toEqual({ error: "size" });
  });
});
