import { describe, expect, it } from "vitest";

import { readGameDialogue, toDialogueCsv, toRenpyScript, type GameDialogueLabels } from "./script-game-dialogue";

const KO: GameDialogueLabels = {
  intro: "그림과 소리는 직접 넣어 주세요.",
  cut: "컷",
  direction: "연출",
  scene: "장면",
  sound: "효과음",
};

const SCRIPT = [
  "※ 첫 장면은 조용하게",
  "[롱 샷] 옥상, 노을. 민지: 안녕?",
  "",
  "민지(속마음): 떨려. (효과음: 쾅)",
  "나레이션: 그날 밤, 모든 것이 달라졌다.",
  "민지(놀라며): \"뭐라고?!\" 도윤: \"들었잖아.\"",
  "\"거기 누구야?\"",
].join("\n");

describe("대본을 게임 대사 줄로 읽기", () => {
  it("대사, 속마음, 해설, 효과음을 적힌 순서대로 나누고 누가 말했는지 붙인다", () => {
    expect(readGameDialogue(SCRIPT)).toEqual([
      { cut: null, kind: "note", text: "첫 장면은 조용하게" },
      { cut: 1, kind: "direction", text: "롱 샷" },
      { cut: 1, kind: "scene", text: "옥상, 노을." },
      { cut: 1, kind: "dialogue", speaker: "민지", text: "안녕?" },
      { cut: 2, kind: "thought", speaker: "민지", text: "떨려." },
      { cut: 2, kind: "sound", text: "쾅" },
      { cut: 3, kind: "narration", text: "그날 밤, 모든 것이 달라졌다." },
      { cut: 4, kind: "direction", speaker: "민지", text: "놀라며" },
      { cut: 4, kind: "dialogue", speaker: "민지", text: "뭐라고?!" },
      { cut: 4, kind: "dialogue", speaker: "도윤", text: "들었잖아." },
      { cut: 5, kind: "dialogue", text: "거기 누구야?" },
    ]);
  });

  it("같은 컷에서 한 사람이 나눠 말한 글은 잇고, 다른 사람의 말이 끼면 순서를 지킨다", () => {
    const lines = readGameDialogue("민지: 이건 [클로즈업] 내 거야\n민지: 응 (효과음: 쾅) 도윤: 어? 민지: 도망쳐!");
    expect(lines.filter(({ kind }) => kind !== "direction").map(({ speaker, text }) => [speaker, text])).toEqual([
      ["민지", "이건 내 거야"],
      ["민지", "응"],
      [undefined, "쾅"],
      ["도윤", "어?"],
      ["민지", "도망쳐!"],
    ]);
  });

  it("인물의 연기 지문은 그 대사 바로 앞의 연출로 두고, 장면 글에 섞지 않는다", () => {
    expect(readGameDialogue("장면(밤): 옥상. 민지: 여기야 (작게) 도윤(웃으며): \"응.\" 도윤이 다가온다.")).toEqual([
      { cut: 1, kind: "scene", text: "밤, 옥상. 도윤이 다가온다." },
      { cut: 1, kind: "dialogue", speaker: "민지", text: "여기야" },
      { cut: 1, kind: "direction", speaker: "민지", text: "작게" },
      { cut: 1, kind: "direction", speaker: "도윤", text: "웃으며" },
      { cut: 1, kind: "dialogue", speaker: "도윤", text: "응." },
    ]);
  });

  it("이름 없이 적은 독백은 해설로, 대사 옆의 음악 표시는 메모로 둔다", () => {
    expect(readGameDialogue("독백: 왜 그랬을까.\n민지: 안녕? (독백) 큰일 났다. (BGM: 피아노)")).toEqual([
      { cut: 1, kind: "narration", text: "왜 그랬을까." },
      { cut: 2, kind: "dialogue", speaker: "민지", text: "안녕?" },
      { cut: 2, kind: "thought", speaker: "민지", text: "큰일 났다." },
      { cut: 2, kind: "note", text: "BGM: 피아노" },
    ]);
  });

  it("빈 대본에서는 아무 줄도 만들지 않는다", () => {
    expect(readGameDialogue(" \n\n")).toEqual([]);
  });
});

describe("Ren'Py 스크립트", () => {
  it("인물을 정의하고 대사와 해설을 순서대로 쓰며, 그림과 소리 자리는 주석으로 남긴다", () => {
    expect(toRenpyScript(readGameDialogue(SCRIPT), { title: "옥상\n이야기", labels: KO, sceneAsText: false })).toBe(
      [
        "# 옥상 이야기",
        "# 그림과 소리는 직접 넣어 주세요.",
        "",
        "define c1 = Character(\"민지\")",
        "define c2 = Character(\"도윤\")",
        "",
        "label start:",
        "    # 첫 장면은 조용하게",
        "",
        "    # 컷 1",
        "    # 연출: 롱 샷",
        "    # 장면: 옥상, 노을.",
        "    c1 \"안녕?\"",
        "",
        "    # 컷 2",
        "    c1 \"(떨려.)\"",
        "    # 효과음: 쾅",
        "",
        "    # 컷 3",
        "    \"그날 밤, 모든 것이 달라졌다.\"",
        "",
        "    # 컷 4",
        "    # 연출: 놀라며",
        "    c1 \"뭐라고?!\"",
        "    c2 \"들었잖아.\"",
        "",
        "    # 컷 5",
        "    \"“거기 누구야?”\"",
        "",
        "    return",
        "",
      ].join("\n"),
    );
  });

  it("고르면 장면 설명도 화면에 나오는 글로 넣는다", () => {
    const script = toRenpyScript(readGameDialogue("민지가 문을 연다."), { title: "", labels: KO, sceneAsText: true });
    expect(script).toContain("    \"민지가 문을 연다.\"\n");
    expect(script).not.toContain("# 장면");
  });

  it("Ren'Py가 명령으로 읽는 글자를 화면에 그대로 나오게 바꾼다", () => {
    const script = toRenpyScript(
      readGameDialogue("도윤{2세}: 100% {진짜} C:\\폴더 【비밀】\n나레이션: 그는 \"응\"이라고 했다."),
      { title: "", labels: KO, sceneAsText: false },
    );
    expect(script).toContain("Character(\"도윤{{2세}\")");
    expect(script).toContain("\"100%% {{진짜} C:\\\\폴더 【【비밀】\"");
    expect(script).toContain("\"그는 \\\"응\\\"이라고 했다.\"");
  });
});

describe("대사 표(CSV)", () => {
  it("줄마다 번호, 컷, 종류, 말하는 사람, 글을 적는다", () => {
    expect(toDialogueCsv(readGameDialogue("민지: 안녕, 잘 지냈어?\n나레이션: 그는 \"응\"이라고 했다."))).toBe(
      "\uFEFFid,cut,type,speaker,text\r\nline-0001,1,dialogue,민지,\"안녕, 잘 지냈어?\"\r\nline-0002,2,narration,,\"그는 \"\"응\"\"이라고 했다.\"",
    );
  });
});
