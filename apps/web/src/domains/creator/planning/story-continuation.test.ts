import { describe, expect, it } from "vitest";
import { buildAiQuickBlueprint } from "../ai-quick-blueprint/ai-quick-blueprint-engine";
import { composeBlueprintScript } from "../ai-quick-blueprint/ai-quick-blueprint-handoff";
import { buildStudioStoryAdaptationPlan } from "./story-adaptation";
import { draftStoryContinuation, nextChapterNumber, parseStoryContinuation, readLastStoryScene, storyEnding, suggestStoryDirection } from "./story-continuation";

const source = {
  title: "7화 · 밀물", number: 8, logline: "", synopsis: "",
  body: "장면 1 — 방파제 · 저녁\n해나가 젖은 무전기를 주워 든다.\n해나: “아빠, 거기 있어?”",
};
const idea = "무전기에서 기적 소리가 난다.\n해나가 떠난 배의 이름을 알아챈다.";

describe("다음 화 대본 초안", () => {
  it("중심인물을 바꿔 이어 써도 직전 화의 화자와 여러 문장으로 된 대사를 살린다", () => {
    const quote = "해나: “문 닫아. 아직 오지 마!”";
    const previous = { ...source, body: `장면 1 — 방파제\n7컷: ${quote}` };
    expect(storyEnding(previous)).toBe(quote);
    for (const direction of ["clue", "relationship", "reversal"] as const) {
      const draft = draftStoryContinuation({ source: previous, direction, idea, lead: "도윤", ko: true });
      expect(draft?.body).toContain(quote);
      expect(draft?.body).toContain("도윤은");
    }
    expect(storyEnding({ ...source, body: 'Jo: "Stay. Wait!"' })).toBe('Jo: "Stay. Wait!"');
    expect(storyEnding({ ...source, body: "「잠깐. 멈춰!」" })).toBe("「잠깐. 멈춰!」");
    expect(storyEnding({ ...source, body: "솔: “먼저 가.\n꼭 돌아올게.”" })).toBe("솔: “먼저 가. 꼭 돌아올게.”");
    expect(storyEnding({ ...source, body: "선우: 나야. 문 좀 열어 줘." })).toBe("선우: 나야. 문 좀 열어 줘.");
  });

  it.each(["7컷:", "- [컷 7]", "* 7컷:", "Panel 7:"])("%s 다음 줄까지 이어지는 인용은 대사 안의 번호를 유지한다", marker => {
    const body = `장면 1 — 항구\r\n${marker} 솔: “암호는\r\n1. 세 번.”\r\n말풍선(다른 후보): “친구와\r\n열차를 타자.”`;
    const previous = { ...source, body };
    expect(readLastStoryScene(body)).toEqual({ speaker: "솔", location: "항구" });
    expect(storyEnding(previous)).toBe("솔: “암호는 1. 세 번.”");
    expect(suggestStoryDirection(previous)).toBe("clue");
    const draft = draftStoryContinuation({ source: previous, direction: "clue", idea: "", lead: "도윤", ko: true });
    expect(draft?.body).toContain("솔: “암호는 1. 세 번.”");
    expect(draft?.title).not.toContain("막차");
  });

  it("대사 안의 번호는 장소로 바꾸지 않고, 같은 줄에 답한 화자의 대목에서 이어 쓴다", () => {
    const body = "장면 1 — 항구\n솔: (작게) “열쇠 번호는\n#1234\n기억해.” (퇴장)";
    expect(readLastStoryScene(body)).toEqual({ speaker: "솔", location: "항구" });
    expect(storyEnding({ ...source, body })).toBe("솔: (작게) “열쇠 번호는 #1234 기억해.” (퇴장)");
    const reply = body + "\n해나: “갈게.” 유리: “기다려.”";
    expect(readLastStoryScene(reply)).toEqual({ speaker: "유리", location: "항구" });
    expect(storyEnding({ ...source, body: reply })).toBe("유리: “기다려.”");
    expect(draftStoryContinuation({ source: { ...source, body: reply }, direction: "clue", idea: "", ko: true })?.body)
      .toContain("유리는");
  });

  it("퇴장 지문 뒤의 답변이 여러 줄이어도 마지막 화자와 대목에서 이어 쓴다", () => {
    const body = "장면 1 — 항구\n해나: “열쇠 있어?” (퇴장) 유리: “암호는\n#1234\n잊지 마.”";
    expect(readLastStoryScene(body)).toEqual({ speaker: "유리", location: "항구" });
    expect(storyEnding({ ...source, body })).toBe("유리: “암호는 #1234 잊지 마.”");
  });

  it("닫히지 않은 대사 다음의 명시 화자는 이전 인용과 합치지 않는다", () => {
    const body = "장면 1 — 항구\n민아: “아직\n솔: 도착했어.";
    expect(readLastStoryScene(body)).toEqual({ speaker: "솔", location: "항구" });
    expect(storyEnding({ ...source, body })).toBe("솔: 도착했어.");
  });

  it("닫히지 않은 대사와 대사 후보 사이에도 연출 메모는 이어 쓰기 소재가 되지 않는다", () => {
    const selected = "장면 1 — 항구\n솔: “먼저 가";
    const annotated = selected + "\n카메라·구도: 무전기를 비춘다.\n말풍선(다른 후보): “막차를\n타러 가자.”";
    expect(storyEnding({ ...source, body: annotated })).toBe("솔: “먼저 가");
    expect(readLastStoryScene(annotated)).toEqual({ speaker: "솔", location: "항구" });
    const draft = (body: string) => draftStoryContinuation({ source: { ...source, body }, direction: "clue", idea: "", ko: true });
    expect(draft(annotated)).toEqual(draft(selected));
    const nextSpeaker = selected + "\n말풍선(다른 후보): “기다려\n민아: 도착했어.";
    expect(storyEnding({ ...source, body: nextSpeaker })).toBe("민아: 도착했어.");
    expect(readLastStoryScene(nextSpeaker)).toEqual({ speaker: "민아", location: "항구" });
  });

  it("앞 대사를 미완성으로 둬도 다음 장면의 화자와 마지막 대사를 사용한다", () => {
    const body = "장면 1 — 역\n민아: “아직\n장면 2 — 항구\n솔: 도착했어.";
    expect(readLastStoryScene(body)).toEqual({ speaker: "솔", location: "항구" });
    expect(storyEnding({ ...source, body })).toBe("솔: 도착했어.");
  });

  it("작가가 한 줄만 적어도 세 방향의 끝 장면에 그대로 넣고 앞 사건과 중복하지 않는다", () => {
    const last = "해나: “살아 있으면 신호를 보내.”";
    for (const direction of ["clue", "reversal", "relationship"] as const) {
      for (const body of [source.body, ""]) {
        for (const events of [[last], ["해나가 키를 잡는다.", last]]) {
          const draft = draftStoryContinuation({ source: { ...source, body }, direction, idea: events.join("\n"), ko: true, endOnLastEvent: true });
          expect(draft?.body.endsWith(last)).toBe(true);
          for (const event of events) expect(draft?.body.split(event)).toHaveLength(2);
          expect(draft?.body.match(/^장면 \d/guim)).toHaveLength(3);
        }
      }
    }
  });

  it("결말 고정을 끄면 사건을 모두 순서대로 쓰고 전개에 맞는 마지막 장면을 제안한다", () => {
    const lines = idea.split("\n");
    for (const direction of ["clue", "reversal", "relationship"] as const) {
      const draft = draftStoryContinuation({ source, direction, idea, ko: true, endOnLastEvent: false });
      const body = draft?.body ?? "";
      expect(body.endsWith(lines[1]!)).toBe(false);
      for (const line of lines) expect(body.split(line)).toHaveLength(2);
      expect(body.indexOf(lines[0]!)).toBeLessThan(body.indexOf(lines[1]!));
      expect(body.indexOf(lines[1]!)).toBeLessThan(body.indexOf("장면 3 —"));
    }
  });

  it("도입과 같은 한 줄을 마지막에 고정해도 그 문장을 두 번 쓰지 않는다", () => {
    const nextOpening = "무전기가 다시 울린다.";
    const draft = draftStoryContinuation({
      source: { ...source, nextOpening }, direction: "clue", ko: true, idea: nextOpening, endOnLastEvent: true,
    });
    expect(draft?.body.endsWith(nextOpening)).toBe(true);
    expect(draft?.body.split(nextOpening)).toHaveLength(2);
  });

  it("긴 대사는 화자와 인용 부호를 남기고 끝 대목을 글자 단위로 줄인다", () => {
    const line = storyEnding({ ...source, body: `민아: “${"🌊".repeat(199)} 곧 만나.”` });
    expect(Array.from(line)).toHaveLength(180);
    expect(line.startsWith("민아: “…")).toBe(true);
    expect(line.endsWith("곧 만나.”")).toBe(true);
    expect(line).not.toMatch(/[\uD800-\uDFFF]/u);
  });

  it("채택하지 않은 말풍선과 연출 메모는 다음 화 소재나 방향에 섞지 않는다", () => {
    const previous = { ...source, body: "장면 1 — 방파제\n솔: 문을 열어." };
    const notes = [
      "- 말풍선(다른 후보): 친구와 약속한 열차를 타자.",
      "Balloon (other): A love letter on the train.",
      "카메라·구도: 무전기를 비춘다.", "효과음·3D 힌트: 배신과 비밀", "Camera & Shot: station",
      "컷 3: SFX & 3D Stage: radio", "톤: 반전", "빈 칸: 약속",
    ];
    const annotated = { ...previous, body: [previous.body, ...notes].join("\n") };
    const draft = (body: string) => draftStoryContinuation({ source: { ...previous, body }, direction: "clue", idea: "", ko: true });
    expect(storyEnding(annotated)).toBe("솔: 문을 열어.");
    expect(suggestStoryDirection(annotated)).toBe("clue");
    expect(draft(annotated.body)).toEqual(draft(previous.body));
    expect(draft("솔: 이제 열차를 타자.")?.title).toContain("막차");
    for (const body of ["카메라를 꺼냈다.", "효과음이 멎었다.", "Camera operator: Wait.", "Empty seats filled up."]) {
      expect(storyEnding({ ...source, body })).toBe(body);
    }
  });

  it("선택한 회차가 앞쪽에 있거나 중간에 빈 번호가 있어도 마지막 번호를 넘긴다", () => {
    expect(nextChapterNumber([{ title: "1화" }, source, { title: "특별편" }])).toBe(8);
    expect(nextChapterNumber([{ title: "Episode 11 · Sunset" }])).toBe(12);
    expect(nextChapterNumber([{ title: "제3화 결심" }, { title: "18화 — 산" }])).toBe(19);
  });

  it("마지막 사건과 대사, 작가가 적어 둔 사건을 순서대로 사용하고 편집 가능한 장면으로 나눈다", () => {
    const results = (["clue", "reversal", "relationship"] as const).map(direction => {
      const draft = draftStoryContinuation({ source, direction, idea, ko: true });
      if (!draft) throw new Error("초안이 없습니다.");
      expect(draft.title).toMatch(/^8화/u);
      expect(draft.body).toContain("방파제 · 저녁");
      expect(draft.body).toContain("아빠, 거기 있어?");
      expect(draft.body).toContain("해나는");
      expect(draft.body).toContain("무전기에서 기적 소리가 난다.");
      expect(draft.body).toMatch(/해나가 떠난 배의 이름을 알아챈다\.$/u);
      const plan = buildStudioStoryAdaptationPlan(draft.body);
      expect(plan.scenes).toHaveLength(3);
      expect(plan.beats.some(item => item.dialogue.length > 0)).toBe(true);
      return draft.body;
    });
    expect(new Set(results).size).toBe(3);
    expect(suggestStoryDirection({ ...source, logline: "둘의 약속" })).toBe("relationship");
    expect(suggestStoryDirection({ ...source, logline: "거짓말" })).toBe("reversal");
  });

  it("구체적인 사건을 적었을 때 다른 소재를 끼워 넣지 않고 이전 화의 단서에 맞춰 제안한다", () => {
    const input = { source, direction: "clue" as const, ko: true, idea: "" };
    expect(draftStoryContinuation(input)?.body).toContain("종소리");
    const train = { ...source, body: "지우: “열차가 벌써 떠났어?”" };
    expect(draftStoryContinuation({ ...input, source: train })?.body).toContain("전광판");
    const outline = ["지우가 가방을 찾는다.", "가방에 편지가 있다.", "봉투가 비었다.", "지우의 전화가 울린다."];
    const script = draftStoryContinuation({ ...input, source: train, idea: outline.join("\n") })?.body ?? "";
    expect(script).not.toMatch(/종이|전광판|무전기/u);
    for (const [i, line] of outline.entries()) {
      expect(script.split(line)).toHaveLength(2);
      if (i > 0) expect(script.indexOf(line)).toBeGreaterThan(script.indexOf(outline[i - 1]!));
    }
  });

  it("이번 화의 중심인물을 바꿔도 앞 화의 대사와 화자를 고치지 않는다", () => {
    for (const direction of ["clue", "relationship", "reversal"] as const) {
      const input = { source, direction, idea, ko: true };
      const body = draftStoryContinuation({ ...input, lead: "  도윤  " })?.body;
      expect(body).toContain("해나: “아빠, 거기 있어?”");
      expect(body).toContain("도윤은 ");
      expect(body).not.toContain("해나가 젖은");
      expect(draftStoryContinuation({ ...input, lead: "  " })).toEqual(draftStoryContinuation(input));
    }
    const scene = draftStoryContinuation({ source, direction: "clue", idea: "", lead: "지우", ko: true });
    expect(scene?.body).toContain("지우는 숨을 죽이고");
    const english = draftStoryContinuation({ source, direction: "clue", idea: "", lead: "Jin", ko: false });
    expect(english?.body).toContain("Jin holds their breath");
  });

  it("컷 번호가 붙은 대사와 따옴표 없는 대사도 화자를 살리고 메타데이터는 이름으로 읽지 않는다", () => {
    const body = "장면 1 — 선착장\n7컷: 솔: 이제 어디로 가지?\n내레이션: 밤이 깊었다.\n효과음: 철컥\n말풍선 대사: 가자.";
    const input = { source: { ...source, body }, idea: "무전을 끈다.", ko: true, direction: "clue" as const };
    expect(draftStoryContinuation(input)?.body).toContain("솔은 고개를 돌려");
    const english = { ...source, body: "Scene 1 — Pier\nPanel 4: Min Jo: Who’s there?\nSFX: click" };
    const translated = draftStoryContinuation({ ...input, source: english, ko: false, idea: "The line goes quiet." });
    expect(translated?.body).toContain("Min Jo looks around again.");
  });

  it("빠른 콘티와 내 이야기 메타 라벨을 화자로 쓰지 않고 앞 대사나 주인공으로 돌아간다", () => {
    const input = { idea: "무전을 끈다.", ko: true, direction: "clue" as const };
    const blueprint = {
      ...source,
      body: "장면 1 — 선착장\n솔: 이제 어디로 가지?\n- 장면 연출: 등대가 꺼진다.\n- 말풍선 대사: “가자.”\n- 효과음·3D 힌트: (철컥) / 등대",
    };
    expect(draftStoryContinuation({ ...input, source: blueprint })?.body).toContain("솔은 고개를 돌려");
    expect(draftStoryContinuation({ ...input, source: blueprint })?.body).not.toContain("효과음·3D 힌트는");
    const myStory = { ...source, body: "컷 1 · 만남\n장면: 교실\n빈 칸: 결말\n나레이션: 밤이 깊었다.\n말풍선: “잠깐!”" };
    expect(draftStoryContinuation({ ...input, source: myStory })?.body).toContain("주인공은 고개를 돌려");
    expect(draftStoryContinuation({ ...input, source: myStory })?.body).not.toContain("빈 칸은");
    const english = { ...source, body: "Panel 1 · Meeting\nScene: classroom\nEmpty: ending\nBalloon: “Wait!”" };
    const translated = draftStoryContinuation({ ...input, source: english, ko: false, idea: "Open the door." });
    expect(translated?.body).toContain("The lead looks around again.");
    expect(translated?.body).not.toContain("Empty looks around");
  });

  it("블루프린트 스크립트의 등장인물 가이드 목록은 괄호 없는 이름이어도 다음 화 화자로 읽지 않는다", () => {
    const koBlueprint = buildAiQuickBlueprint({ idea: "비 오는 날의 옥상 비밀", toneId: "mystery", locale: "ko" });
    const koScript = composeBlueprintScript({
      ...koBlueprint,
      characters: koBlueprint.characters.map((ch, idx) => ({ ...ch, name: idx === 0 ? "민호" : "수아" })),
    });
    expect(readLastStoryScene(koScript)).toEqual({ speaker: undefined, location: null });
    const koDraft = draftStoryContinuation({
      source: { ...source, body: koScript }, idea: "무전을 끈다.", direction: "clue", ko: true,
    });
    expect(koDraft?.body).toContain("주인공은 고개를 돌려");
    expect(koDraft?.body).not.toMatch(/(?:민호|수아)(?:은|는)/u);

    const enBlueprint = buildAiQuickBlueprint({ idea: "Rainy rooftop secret", toneId: "mystery", locale: "en" });
    const enScript = composeBlueprintScript({
      ...enBlueprint,
      characters: enBlueprint.characters.map((ch, idx) => ({ ...ch, name: idx === 0 ? "Minho" : "Sua" })),
    });
    expect(readLastStoryScene(enScript)).toEqual({ speaker: undefined, location: null });
    const enDraft = draftStoryContinuation({
      source: { ...source, body: enScript }, idea: "Close the door.", direction: "clue", ko: false,
    });
    expect(enDraft?.body).toContain("The lead looks around again.");
    expect(enDraft?.body).not.toMatch(/\b(?:Minho|Sua) looks around/u);

    expect(readLastStoryScene("# 제목\n\n## 등장인물 가이드\n- 민호: 탐정")).toEqual({ speaker: undefined, location: null });
    expect(readLastStoryScene(`${koScript}\n수아: “잠깐만.”`)).toEqual({ speaker: "수아", location: null });
  });

  it("인물 소개를 대본 끝에 붙여도 마지막 장소와 대사에서 이어 쓴다", () => {
    const scene = "장면 1 — 방파제\n수아: “잠깐만.”";
    const cast = "## 등장인물 가이드\n- 민호: 열차에 탄 탐정\n* 해나: 약속을 잊은 아이";
    const previous = { ...source, body: scene };
    const withCast = { ...source, body: `${scene}\n\n${cast}` };
    expect(storyEnding(withCast)).toBe("수아: “잠깐만.”");
    expect(readLastStoryScene(withCast.body)).toEqual({ speaker: "수아", location: "방파제" });
    expect(suggestStoryDirection(withCast)).toBe(suggestStoryDirection(previous));
    const input = { direction: "clue" as const, idea: "", ko: true };
    expect(draftStoryContinuation({ ...input, source: withCast })).toEqual(draftStoryContinuation({ ...input, source: previous }));
    expect(draftStoryContinuation({ ...input, source: { ...source, body: cast } })).toBeNull();
  });

  it("인물 목록 아래에 바로 쓴 대사와 다른 장면의 글머리표는 화자를 남긴다", () => {
    const cast = "## Character Guide\r\n- Minho: detective";
    const body = `${cast}\r\n\r\nSua: Wait.`;
    expect(readLastStoryScene(body)).toEqual({ speaker: "Sua", location: null });
    expect(storyEnding({ ...source, body })).toBe("Sua: Wait.");
    expect(readLastStoryScene(`${cast}\n### The pier\n- Jo: Stop.`).speaker).toBe("Jo");
    expect(readLastStoryScene(`${cast}\n장면 2 — 항구\n- 솔: 가자.`)).toEqual({ speaker: "솔", location: "항구" });

    const bulletSceneBody = "## 등장인물 가이드\n- 민호: 탐정\n\n- 장면 2 — 항구\n- 솔: 가자.";
    expect(readLastStoryScene(bulletSceneBody)).toEqual({ speaker: "솔", location: "항구" });
    expect(storyEnding({ ...source, body: bulletSceneBody })).toBe("솔: 가자.");
    const bulletCutBody = "## 등장인물 가이드\n- 민호: 탐정\n\n* [컷 2] 솔: 가자.";
    expect(storyEnding({ ...source, body: bulletCutBody })).toBe("솔: 가자.");
  });

  it("미리 정한 도입을 첫 사건에도 적으면 한 번만 쓴다", () => {
    const nextOpening = "안개가 걷히자 배가 보인다.";
    const draft = draftStoryContinuation({
      source: { ...source, nextOpening }, direction: "relationship", ko: true,
      idea: nextOpening + "\n배 위에서 신호를 보낸다.\n해나의 손이 떨린다.",
    });
    expect(draft?.body.split(nextOpening)).toHaveLength(2);
    expect(draft?.body).toContain("배 위에서 신호를 보낸다.");
    expect(draft?.body.endsWith("해나의 손이 떨린다.")).toBe(true);
  });

  it("도입이 없을 때 이전 화 마지막 문장으로 시작해도 그 사건을 빼지 않는다", () => {
    const lastLine = "해나가 젖은 무전기를 주워 든다.";
    const events = [lastLine, "무전기에서 기적 소리가 난다.", "해나가 떠난 배의 이름을 알아챈다."];
    const draft = draftStoryContinuation({
      source: { ...source, body: `장면 1 — 방파제 · 저녁\n${lastLine}` },
      direction: "clue", ko: true, idea: events.join("\n"),
    });
    expect(draft?.body.split(lastLine)).toHaveLength(3);
    expect(draft?.body.indexOf("무전기에서 기적 소리가 난다.")).toBeGreaterThan(draft?.body.indexOf(lastLine) ?? -1);
    expect(draft?.body.endsWith("해나가 떠난 배의 이름을 알아챈다.")).toBe(true);
  });

  it("콘티 메타데이터와 채택하지 않은 후보를 제외하고, 미리 쓴 다음 도입을 우선한다", () => {
    const body = "- 장면 연출: 등대가 꺼진다.\n- 말풍선 대사: “불이야!”\n- 나레이션: []\n- 효과음·3D 힌트: 철컥";
    expect(storyEnding({ ...source, body })).toBe("“불이야!”");
    expect(storyEnding({ ...source, body: "말풍선: “잠깐!”\n말풍선(다른 후보): “빨리!”" })).toBe("“잠깐!”");
    expect(storyEnding({ ...source, nextOpening: " 안개가 걷힌다. " })).toBe("안개가 걷힌다.");
    expect(storyEnding({ ...source, body: "기다렸다. 문이 열린다." })).toBe("문이 열린다.");
    for (const marker of ["컷 12:", "12컷:", "[12컷]", "[컷 12]"]) {
      expect(storyEnding({ ...source, body: `문이 열린다.\n${marker} 문 안에 또 문이 있다.` })).toBe("문 안에 또 문이 있다.");
    }
  });

  it("비어 있는 회차는 작가의 메모가 있을 때만 시작한다", () => {
    const empty = { source: { ...source, body: "" }, direction: "clue" as const, ko: false };
    expect(draftStoryContinuation({ ...empty, idea: " " })).toBeNull();
    expect(draftStoryContinuation({ ...empty, idea: "Hana picks up the radio." })?.body).toContain("Scene 1 — Same place\nHana picks up the radio.");
  });

  it("형식이 맞지 않는 AI 결과와 장면 없는 답은 적용하지 않는다", () => {
    const draft = { title: "8화 · 항로", body: "장면 1 — 등대\n빛이 들어온다.\n장면 2 — 객실\n배가 흔들린다." };
    expect(parseStoryContinuation(JSON.stringify(draft))).toEqual(draft);
    for (const content of ["수정했습니다.", "{}", "null", JSON.stringify({ ...draft, title: " " }), JSON.stringify({ ...draft, body: "본문만" })]) {
      expect(parseStoryContinuation(content)).toBeNull();
    }
  });
});
