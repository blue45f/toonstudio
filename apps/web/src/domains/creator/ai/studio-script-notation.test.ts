import { describe, expect, it } from "vitest";

import { readScriptCast } from "./assist/assist-script-context";
import { findDialogueCut, replaceCutDialogue } from "./assist/script-cut-lines";
import { SCRIPT_NOTATION_EXAMPLES } from "./assist/script-cut-notation";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";

/** 대본 한 줄을 콘티가 어떻게 읽었는지. 비어 있는 칸은 뺀다. */
function read(line: string) {
  const cut = new StudioAiStoryboardDirector().direct(`${line}\n다음 컷이다.`).cuts[0]!;
  const { speaker, dialogue, replies, narration, stageDirection: scene } = cut;
  return Object.fromEntries(Object.entries({ speaker, dialogue, replies, narration, scene }).filter(([, value]) => value));
}

const prompt = (line: string) => new StudioAiStoryboardDirector().direct(line).cuts[0]!.backgroundPrompt;

describe("콘티가 대본 표기를 읽는 법", () => {
  it.each([
    "나레이션: 비가 온다.",
    "내레이션 : 비가 온다.",
    '나레이션: "비가 온다."',
    "N: 비가 온다.",
    "NA: 비가 온다.",
    "해설: 비가 온다.",
    "독백: 비가 온다.",
    "속마음: 비가 온다.",
    "Narration: 비가 온다.",
    "Caption: 비가 온다.",
    "(나레이션: 비가 온다.)",
    "(내레이션: 비가 온다.)",
    "(나레이션 비가 온다.)",
    "(나레이션) 비가 온다.",
    "[나레이션] 비가 온다.",
    "[내레이션: 비가 온다.]",
    "[롱 샷] [나레이션] 비가 온다. [밤]",
  ])("나레이션으로 읽고, 말하는 인물이나 그림 설명으로 만들지 않는다: %s", (line) => {
    expect(read(line)).toEqual({ narration: "비가 온다." });
    expect(prompt(line)).not.toContain("비가 온다");
  });

  it.each([
    "민지(독백): 왜 그랬을까.",
    "민지 (N): 왜 그랬을까.",
    "민지: (독백) 왜 그랬을까.",
    "민지: [속마음] 왜 그랬을까.",
    "민지: (나레이션: 왜 그랬을까.)",
  ])("인물의 속마음은 누구 것인지 남기고, 소리 내어 한 말로 읽지 않는다: %s", (line) => {
    expect(read(line)).toEqual({ speaker: "민지", narration: "왜 그랬을까." });
  });

  it.each([
    ["민지: 뭐라고?", {}],
    ['민지: "뭐라고?"', {}],
    ["민지(놀라며): 뭐라고?", { scene: "놀라며" }],
    ['민지 (놀라며): "뭐라고?"', { scene: "놀라며" }],
    ["민지: (놀라며) 뭐라고?", { scene: "놀라며" }],
    ["민지: 뭐라고? (컵을 떨어뜨린다)", { scene: "컵을 떨어뜨린다" }],
    ["2. 민지: 뭐라고?", {}],
    ['컷 2: 민지: "뭐라고?"', {}],
    ["2컷: 민지: 뭐라고?", {}],
  ])("인물의 대사만 말풍선에 넣고, 지문은 그림 설명으로 보낸다: %s", (line, scene) => {
    expect(read(line)).toEqual({ speaker: "민지", dialogue: "뭐라고?", ...scene });
    expect(prompt(line)).not.toContain("뭐라고");
  });

  it.each([
    ["장면(밤): 옥상에 선 민지", "밤, 옥상에 선 민지"],
    ["배경(노을): 골목", "노을, 골목"],
    ["Scene (night): Mia stands on the roof", "night, Mia stands on the roof"],
    ["민지(울면서): 가지 마. 장면(밤): 골목길", "울면서 밤, 골목길"],
  ])("장면 이름표 옆에 지문을 적어도 장면 글을 잃지 않고 그림 설명에 넣는다: %s", (line, scene) => {
    expect(read(line).scene).toBe(scene);
    expect(prompt(line)).toContain(scene.split(", ")[1]);
  });

  it("대본 칸 아래에 예시로 보여 주는 표기를 그대로 적으면 안내한 대로 읽는다", () => {
    const { ko, en } = SCRIPT_NOTATION_EXAMPLES;
    expect(read(ko.dialogue)).toEqual({ speaker: "민지", dialogue: "안녕?" });
    expect(read(ko.innerVoice)).toEqual({ speaker: "민지", narration: "떨려." });
    expect(read(ko.narration)).toEqual({ narration: "그날 밤." });
    expect(read(en.dialogue)).toEqual({ speaker: "Mia", dialogue: "Hi!" });
    expect(read(en.innerVoice)).toEqual({ speaker: "Mia", narration: "I'm nervous." });
    expect(read(en.narration)).toEqual({ narration: "That night." });
    for (const [line, sound] of [[ko.sound, "쾅"], [en.sound, "Bang"]] as const) {
      expect(new StudioAiStoryboardDirector().direct(line).cuts[0]).toMatchObject({ suggestedSfx: sound });
      expect(read(line)).toEqual({});
    }
  });

  it("장면과 대사, 나레이션을 한 줄에 적어도 나눠 읽는다", () => {
    expect(read("비 오는 골목. (내레이션: 그날이었다.)")).toEqual({ scene: "비 오는 골목.", narration: "그날이었다." });
    expect(read("민지가 창밖을 본다. [독백] 왜 그랬을까.")).toEqual({ scene: "민지가 창밖을 본다.", narration: "왜 그랬을까." });
    expect(read('민지: "응." (속마음) 거짓말이다.')).toEqual({ speaker: "민지", dialogue: "응.", narration: "거짓말이다." });
    expect(read('나레이션: 민지는 "괜찮아"라고 했다.')).toEqual({ narration: '민지는 "괜찮아"라고 했다.' });
    expect(read("민지: 이거(컵) 네 거야?")).toEqual({ speaker: "민지", dialogue: "이거(컵) 네 거야?" });
    expect(read('시스템: "[나레이션] 모드를 켭니다"')).toEqual({ speaker: "시스템", dialogue: "[나레이션] 모드를 켭니다" });
  });

  it("한 줄이 한 컷이라 이름표 여러 개를 한 줄에 적어도 모두 읽는다", () => {
    const cut = new StudioAiStoryboardDirector().direct("장소: 비 오는 골목. 민지(작게): 늦었네. 효과음: 쏴아. 나레이션: 그날이었다.").cuts[0]!;
    expect([cut.stageDirection, cut.speaker, cut.dialogue, cut.suggestedSfx, cut.narration]).toEqual([
      "비 오는 골목. 작게", "민지", "늦었네.", "쏴아.", "그날이었다.",
    ]);
    expect(read("비가 온다. 민지: 늦었네.")).toEqual({ speaker: "민지", dialogue: "늦었네.", scene: "비가 온다." });
    expect(read("새벽 3:15, 민지: 늦었네.")).toEqual({ speaker: "민지", dialogue: "늦었네.", scene: "새벽 3:15" });
  });

  it.each([
    '민지: "가자." 준호(웃으며): "그래." (둘이 뛴다)',
    "민지: 가자. 준호(웃으며): 그래. (둘이 뛴다)",
    "민지: 가자. / 준호(웃으며): 그래. (둘이 뛴다)",
  ])("두 사람이 한 컷에서 말하면 뒤에 말한 사람의 대사도 따로 읽는다: %s", (line) => {
    expect(read(line)).toEqual({
      speaker: "민지", dialogue: "가자.", replies: [{ speaker: "준호", dialogue: "그래." }], scene: "웃으며 둘이 뛴다",
    });
    expect(readScriptCast(line)).toEqual(["민지", "준호"]);
  });

  it("같은 인물이 이어 말한 대사는 잇고, 함께 말하는 인물은 한 사람씩 등장인물로 센다", () => {
    expect(read('민지: "가자." (문을 연다) "어서."')).toEqual({ speaker: "민지", dialogue: "가자. 어서.", scene: "문을 연다" });
    expect(readScriptCast("민지, 준호: 안녕!\n준호: 어서 와.")).toEqual(["민지", "준호"]);
  });

  it("두 사람이 말하는 컷은 페이지를 나눌 때도 두 인물의 컷으로 보고, 대사 길이도 함께 센다", () => {
    const director = new StudioAiStoryboardDirector();
    const beats = director.toStudioStoryBeats(director.direct('민지: "어디 가?" 준호: "집에 가."\n민지(속마음): 가지 마.\n비가 온다.'));
    expect(beats.map(({ characterIds, dialogue }) => [characterIds, dialogue])).toEqual([
      [["민지", "준호"], "어디 가? 집에 가."],
      [["민지"], "가지 마."],
      [["protagonist"], ""],
    ]);
  });

  it("이름 뒤에 괄호만 있으면 속마음인지 지문인지 알 수 없어 대사 칸에 적힌 대로 두고, 그림 설명에는 넣지 않는다", () => {
    expect(read("카엘: (미안해, 지금 말하면 너까지 위험해져.)")).toEqual({ speaker: "카엘", dialogue: "(미안해, 지금 말하면 너까지 위험해져.)" });
    expect(read("카엘(속마음): (미안해.)")).toEqual({ speaker: "카엘", narration: "미안해." });
    expect(read("- 나레이션: (그날 밤이었다)")).toEqual({ narration: "그날 밤이었다" });
  });

  it.each([
    "**민지:** 뭐라고?",
    '**민지**: "뭐라고?"',
    "- 민지: 뭐라고?",
    "### 컷 2 민지: 뭐라고?",
    "**컷 2:** 민지: 뭐라고?",
    "대사: 민지: 뭐라고?",
    '민지: ""뭐라고?""',
  ])("글머리표나 굵은 글씨 표시가 섞여도 인물과 대사를 읽는다: %s", (line) => {
    expect(read(line)).toEqual({ speaker: "민지", dialogue: "뭐라고?" });
    expect(readScriptCast(line)).toEqual(["민지"]);
  });

  it("대사나 나레이션 안의 따옴표, 괄호, 쌍점은 그대로 둔다", () => {
    expect(read('나레이션: "괜찮아"라고 민지가 말했다.')).toEqual({ narration: '"괜찮아"라고 민지가 말했다.' });
    expect(read('나레이션: 민지가 말했다. "괜찮아"')).toEqual({ narration: '민지가 말했다. "괜찮아"' });
    expect(read("(나레이션: 비(雨)가 온다.)")).toEqual({ narration: "비(雨)가 온다." });
    expect(read('민지: "비밀번호: 1234"')).toEqual({ speaker: "민지", dialogue: "비밀번호: 1234" });
    expect(read('민지: "늦었어.')).toEqual({ speaker: "민지", dialogue: "늦었어." });
    expect(read("민지(17)가 문을 연다.")).toEqual({ scene: "민지(17)가 문을 연다." });
    expect(read("민지: (독백 톤으로) 늦었어.")).toEqual({ speaker: "민지", dialogue: "늦었어.", scene: "독백 톤으로" });
  });

  it("배경음악과 메모는 말풍선에도 그림 설명에도 넣지 않는다", () => {
    expect(read("BGM: 잔잔한 피아노. 민지: 안녕?")).toEqual({ speaker: "민지", dialogue: "안녕?" });
    expect(read("민지가 웃는다. (메모: 넥타이 없음)")).toEqual({ scene: "민지가 웃는다." });
    expect(readScriptCast("BGM: 잔잔한 피아노\n메모: 넥타이 없음")).toEqual([]);
  });

  it.each([
    ["장소: 비 오는 골목", "비 오는 골목"],
    ["배경: 비 오는 골목", "비 오는 골목"],
    ["카메라: 위에서 내려다본다", "위에서 내려다본다"],
    ["컷 1: 민지가 문을 연다.", "민지가 문을 연다."],
    ["1컷: 민지가 문을 연다.", "민지가 문을 연다."],
    ["(민지가 문을 연다.)", "민지가 문을 연다."],
    ["새벽 3:15, 민지가 눈을 뜬다.", "새벽 3:15, 민지가 눈을 뜬다."],
    ["(NPC가 손을 흔든다.) 민지가 웃는다.", "NPC가 손을 흔든다. 민지가 웃는다."],
    ["(독백하듯 조용히) 민지가 창밖을 본다.", "독백하듯 조용히 민지가 창밖을 본다."],
  ])("인물이 아닌 이름표나 장면 글을 대사로 읽지 않는다: %s", (line, scene) => {
    expect(read(line)).toEqual({ scene });
    expect(readScriptCast(line)).toEqual([]);
  });

  it.each(["효과음: 쨍그랑", "SFX: 쨍그랑", "컵이 깨진다. (효과음: 쨍그랑)"])("작가가 적은 효과음을 그대로 쓴다: %s", (line) => {
    const cut = new StudioAiStoryboardDirector().direct(line).cuts[0]!;
    expect(cut.suggestedSfx).toBe("쨍그랑");
    expect([cut.speaker, cut.dialogue, cut.narration]).toEqual([undefined, undefined, undefined]);
    expect(cut.backgroundPrompt).not.toContain("쨍그랑");
  });

  it("AI에 보내는 등장인물에 나레이션과 효과음을 넣지 않고, 지문이나 속마음만 적은 인물은 넣는다", () => {
    expect(readScriptCast("N: 비가 온다.\n해설: 밤이다.\nSFX: 쾅\n민지(놀라며): 뭐라고?\n서연(독백): 들켰다.\n1. 준호: 가자.")).toEqual(["민지", "서연", "준호"]);
  });
});

describe("표기가 다른 컷의 대사를 바꿀 때", () => {
  it.each([
    ["민지(놀라며): 뭐라고? [롱 샷]", "dialogue", '민지(놀라며): "먼저 가." [롱 샷]'],
    ["민지(독백): 왜 그랬을까.", "dialogue", '민지: "먼저 가."'],
    ["민지: (독백) 왜 그랬을까.", "dialogue", '민지: "먼저 가."'],
    ["N: 비가 온다.", "dialogue", '"먼저 가."'],
    ["[나레이션] 비가 온다. [롱 샷]", "dialogue", '"먼저 가." [롱 샷]'],
    ["나레이션: 비가 온다.", "narration", "(나레이션: 먼저 가.)"],
    ["해설: 비가 온다. [롱 샷]", "narration", "(나레이션: 먼저 가.) [롱 샷]"],
  ] as const)("앞서 적은 글을 남기지 않는다: %s → %s", (line, kind, expected) => {
    expect(replaceCutDialogue(line, 1, "먼저 가.", kind)).toBe(expected);
    const next = read(expected);
    expect(kind === "narration" ? next.narration : next.dialogue).toBe("먼저 가.");
    expect(kind === "narration" ? next.dialogue : next.narration).toBeUndefined();
  });

  it.each([
    ['비 오는 골목. (나레이션: 그날이었다.) 민지: "응."', "dialogue", '비 오는 골목. (나레이션: 그날이었다.) 민지: "먼저 가."'],
    ['민지: "응." (속마음) 거짓말이다.', "dialogue", '민지: "먼저 가." (속마음) 거짓말이다.'],
    ['민지: "응." (나레이션: 그날이었다.)', "narration", '민지: "응." (나레이션: 먼저 가.)'],
    ['민지: "가자." 준호: "그래."', "dialogue", '민지: "먼저 가." 준호: "그래."'],
    ["민지: 가자. / 준호: 그래.", "dialogue", '민지: "먼저 가." 준호: 그래.'],
    ['민지: "가자." (문을 연다) "어서."', "dialogue", '민지: "먼저 가." (문을 연다)'],
    ["민지: 늦었어. (컵을 떨어뜨린다)", "narration", "(나레이션: 먼저 가.) (컵을 떨어뜨린다)"],
    ["카엘: [롱 샷]", "dialogue", '카엘: "먼저 가." [롱 샷]'],
    ["효과음: 쨍그랑", "dialogue", '(효과음: 쨍그랑) "먼저 가."'],
    ["장소: 비 오는 골목", "narration", "장소: 비 오는 골목 (나레이션: 먼저 가.)"],
  ] as const)("바꾸지 않은 글은 지우지 않는다: %s → %s", (line, kind, expected) => {
    expect(replaceCutDialogue(line, 1, "먼저 가.", kind)).toBe(expected);
    const [before, after] = [read(line), read(expected)];
    expect(kind === "narration" ? after.narration : after.dialogue).toBe("먼저 가.");
    expect([after.scene, after.replies]).toEqual([before.scene, before.replies]);
  });

  it("지문을 이름 옆에 적은 대사는 찾고, 나레이션은 인물의 대사로 고르지 않는다", () => {
    expect(findDialogueCut("비가 내린다.\n민지(작게): 늦었어.", ["늦었어."], 9)).toBe(2);
    expect(findDialogueCut("N: 늦었어.\n민지(독백): 늦었어.", ["늦었어."], 1)).toBeNull();
  });
});
