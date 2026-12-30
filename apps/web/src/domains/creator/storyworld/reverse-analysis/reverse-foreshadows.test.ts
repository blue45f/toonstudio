import { describe, expect, it } from "vitest";

import { parseEpisodeSourcesFromStoryworld, parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { STORYWORLD_DEMO_PROJECT } from "../studio-storyworld-causality";
import { foreshadowPosition } from "./reverse-foreshadows";
import { extractReverseWorldviewCore } from "./reverse-worldview-extractor";

function find(text: string, keyword = "편지") {
  return extractReverseWorldviewCore(parseEpisodeSourcesFromText(text)).foreshadows
    .find(item => item.keyword === keyword);
}

describe("복선과 회수 후보의 순서", () => {
  it.each([
    ["비밀이니까 조심해", "비밀"], ["비밀이에요", "비밀"], ["약속이잖아", "약속"],
    ["편지였어", "편지"], ["열쇠일까요?", "열쇠"], ["일기장에는 없었어", "일기"],
  ])("조사와 서술격 어미가 붙어도 단서를 읽는다 · %s", (phrase, word) => {
    const item = find("1화\n1컷 은우: " + phrase.normalize("NFD"), word);
    expect(item?.status).toBe("open");
  });

  it.each([
    "편지의 정체는 대체 뭘까?", "편지의 비밀은 아직 밝혀지지 않았다.",
    "편지를 돌려받았을까？", "편지의 진실을 알아낼 거야.", "편지는 해결되지 않았어.",
    "편지를 돌려받았다면 왜 다시 왔을까?", "편지의 비밀은 밝혀졌을지도 몰라.",
    "편지의 주인은 안 밝혀졌어.", "편지를 돌려받았다는 소문이야.",
    "편지의 주인을 못 밝혔어.", "편지의 수수께끼가 해결된 게 아니었어.",
  ])("질문이나 부정, 추측은 해답으로 세지 않는다 · %s", line => {
    expect(find("8화\n1컷 소리: " + line)).toMatchObject({
      status: "open", openEpisodes: [8], payoffEpisodes: [], basis: "inferred",
    });
  });

  it.each([
    ["일기예보가 틀렸어.", "일기"], ["반지하에서 보자.", "반지"],
    ["편지함을 비운다.", "편지"], ["반지: 내 이름 불렀니?", "반지"],
    ["[편지] 왔어요.", "편지"], ["[소품: 열쇠]", "열쇠"],
  ])("낱말 일부와 화자, 소품 목록은 복선으로 만들지 않는다 · %s", (line, term) => {
    expect(find("8화\n1컷 " + line, term)).toBeUndefined();
  });

  it("한 줄에 있는 다른 문장의 해답을 가져오지 않는다", () => {
    const text = "8화\n1컷 소리: 편지가 올까? 열쇠는 어디 있지?\n2컷 소리: 편지를 기다렸다. 열쇠의 정체가 드러났다.";
    expect(find(text)).toMatchObject({ status: "open", payoffEpisodes: [] });
    expect(find(text, "열쇠")).toMatchObject({ status: "paid", openEpisodes: [8], payoffEpisodes: [8] });
  });

  it.each([
    ["약속", "약속을 지킬 거야.", "약속을 지켰어."],
    ["예언", "예언은 이루어졌을까?", "예언이 이루어졌다."],
    ["봉인", "봉인을 풀기로 했다.", "봉인이 풀렸어."],
  ])("다짐과 질문 뒤 실제로 이뤄진 %s의 회수 후보를 찾는다", (term, setup, answer) => {
    const item = find("1화\n1컷 소리: " + setup + "\n2화\n1컷 소리: " + answer, term);
    expect(item).toMatchObject({ status: "paid", openEpisodes: [1], payoffEpisodes: [2] });
  });

  it.each(["컷 1", "1컷", "CUT 1", "Panel 1"])("컷 번호 뒤 지문과 명시적 회수 표현을 읽는다 · %s", marker => {
    const item = find(`1화\n${marker} 편지를 찾는다\n2화\n${marker} 편지의 비밀을 밝혀냈다`);
    expect(item).toMatchObject({
      status: "paid", openEpisodes: [1], payoffEpisodes: [2],
      evidence: [{ episodeNumber: 1, cutNumber: 1, phase: "setup" }, { episodeNumber: 2, cutNumber: 1, phase: "payoff" }],
    });
  });

  it("명시적 장소와 장면 헤더를 복선으로 세지 않는다", () => {
    expect(find("1화\n장면 1 편지 보관소\n컷 1 장소: 편지 보관소")).toBeUndefined();
  });

  it("완료 표현이라도 부정·추측이면 회수하지 않는다", () => {
    expect(find("1화\n1컷 소리: 편지가 없다.\n2화\n1컷 소리: 편지의 비밀을 밝혀냈다는 소문이다.")).toMatchObject({
      status: "open", payoffEpisodes: [],
    });
  });

  it.each([
    ["편지", "편지만은 꼭 찾아야 해", "편지는 어디에?", "편지를 돌려받았다"],
    ["편지", "편지라도 찾아야 해", "편지가 없다", "편지를 돌려받았다"],
    ["열쇠", "열쇠로는 무엇을 열까?", "열쇠는 어디에?", "열쇠의 정체가 드러났다"],
    ["편지", "편지를 찾는다", "편지가 없다", "편지를 돌려받았지만 아직 읽지는 않았어"],
    ["편지", "편지를 찾는다", "편지가 없다", "편지를 돌려받았다. “고마워”라고 말했다."],
    ["편지", "편지를 찾는다", "편지가 없다", "편지를… 돌려받았다."],
    ["편지", "편지를 찾는다", "편지가 없다", "편지를... 돌려받았다."],
  ])("조사 결합과 문장 내 회수 표현을 보존한다 · %s", (term, setup, alternate, answer) => {
    const item = find("1화\n1컷 " + setup + "\n2화\n1컷 " + answer, term);
    expect(item).toMatchObject({ status: "paid", openEpisodes: [1], payoffEpisodes: [2] });
    expect(find("1화\n1컷 " + alternate + "\n2화\n1컷 " + answer, term)?.status).toBe("paid");
  });

  it("대조절 바로 뒤의 명시적 완료 서술은 유일한 생략 목적어를 이어받는다", () => {
    const item = find("1화\n1컷 편지를 찾는다.\n2화\n1컷 편지를 잃어버렸지만 돌려받았다.");
    expect(item).toMatchObject({ status: "paid", payoffEpisodes: [2] });
    expect(item?.evidence.at(-1)?.quote).toContain("편지를 잃어버렸지만 돌려받았다");
  });

  it.each([
    "편지를 잃어버렸지만 지갑을 돌려받았다.",
    "편지를 찾아서 지갑을 잃어버렸지만 돌려받았다.",
    "편지와 열쇠를 잃어버렸지만 돌려받았다.",
    "편지를 잃어버렸지만 돌려받았을까?",
    "편지를 잃어버렸다. 돌려받았다.",
  ])("다른 대상이나 추측에는 생략 목적어를 연결하지 않는다 · %s", answer => {
    expect(find("1화\n1컷 편지를 찾는다.\n2화\n1컷 " + answer)).toMatchObject({ status: "open", payoffEpisodes: [] });
  });

  it("침묵 표지와 함께 적힌 시각적 지문은 읽고 표지 자체는 단서가 아니다", () => {
    expect(find("1화\n1컷 [침묵] 편지를 줍는다.\n2화\n1컷 편지를 돌려받았다.")).toMatchObject({ status: "paid", openEpisodes: [1], payoffEpisodes: [2] });
    expect(find("1화\n1컷 편지를 줍는다.\n2화\n1컷 [침묵] 편지를 돌려받았다.")).toMatchObject({ status: "paid", openEpisodes: [1], payoffEpisodes: [2] });
    expect(find("1화\n1컷 [침묵]")).toBeUndefined();
  });

  it("실제 스토리월드 계약 ID와 회수 연결은 일반 대사와 구분된다", () => {
    const project = {
      ...STORYWORLD_DEMO_PROJECT,
      setupContracts: [{ id: "letter-a", label: "편지" }, { id: "letter-b", label: "편지", requiredPayoffCount: 2 }],
      scenes: [
        { id: "before", title: "도입", order: 0, episodeNumber: 1, description: "행동\n두 번째 줄" },
        { id: "s1", title: "시작", order: 1, episodeNumber: 1, setupIds: ["letter-a", "letter-b"] },
        { id: "s2", title: "도착", order: 2, episodeNumber: 2, payoffIds: ["letter-a", "letter-b", "letter-b"] },
      ],
    };
    const result = extractReverseWorldviewCore(parseEpisodeSourcesFromStoryworld(project));
    expect(result.foreshadows.find(item => item.id === "foreshadow-contract-letter-a")).toMatchObject({
      keyword: "편지", status: "paid", basis: "measured", openEpisodes: [1], payoffEpisodes: [2],
      evidence: [{ episodeNumber: 1, cutNumber: 2, phase: "setup", basis: "measured" }, { episodeNumber: 2, cutNumber: 1, phase: "payoff", basis: "measured" }],
    });
    expect(result.foreshadows.find(item => item.id === "foreshadow-contract-letter-b")).toMatchObject({ status: "check-needed", payoffEpisodes: [2] });
    expect(result.characters.some(item => item.name === "복선" || item.name === "회수")).toBe(false);
    expect(find("1화\n1컷 복선: 편지\n2화\n1컷 회수: 편지")).toMatchObject({ basis: "inferred", status: "open", payoffEpisodes: [] });
  });

  it("인용문 주변의 발화자 이름과 서로 다른 문장의 단어는 단서로 만들지 않는다", () => {
    expect(find("1화\n1컷 편지가 말했다. “고마워”")).toBeUndefined();
    expect(find("1화\n1컷 소리: 편지를 찾지 못했지만 아직 노력하고 있어.")).toMatchObject({ status: "open", payoffEpisodes: [] });
  });

  it("이전 보고서에 없는 회수 구분과 컷 번호는 만들어 내지 않는다", () => {
    expect(foreshadowPosition({ episodeNumber: 5, episodeTitle: "항구", quote: "편지", basis: "inferred" })).toBe("5화 · 근거");
  });

  it("회차를 순서대로 읽고, 세 번 언급된 뒤의 회수 근거도 남긴다", () => {
    const item = find("10화\n1컷 편지의 비밀이 드러났다.\n8화\n1컷 편지가 없다.\n2컷 편지를 찾는다.\n3컷 편지는 어디에?");
    expect(item).toMatchObject({
      status: "paid", openEpisodes: [8], payoffEpisodes: [10],
      evidence: [
        { episodeNumber: 8, cutNumber: 1, phase: "setup" },
        { episodeNumber: 8, cutNumber: 3, phase: "setup" },
        { episodeNumber: 10, cutNumber: 1, phase: "payoff" },
      ],
    });
  });

  it("같은 컷 안에서도 대사 순서를 구분한다", () => {
    const setup = "소리: 편지는 어디 있어?", payoff = "명우: 편지를 돌려받았어.";
    expect(find("8화\n1컷\n" + setup + "\n" + payoff)?.status).toBe("paid");
    expect(find("8화\n1컷\n" + payoff + "\n" + setup)?.status).toBe("check-needed");
    expect(find("8화\n1컷 " + payoff)?.status).toBe("check-needed");
  });

  it("한번 답을 얻은 다음 새 단서가 등장하면 작가가 확인할 수 있게 표시한다", () => {
    const item = find("8화\n1컷 편지를 찾는다.\n9화\n1컷 편지의 비밀이 드러났다.\n10화\n2컷 의문의 편지가 또 도착했다.");
    expect(item).toMatchObject({ status: "check-needed", openEpisodes: [8, 10], payoffEpisodes: [9] });
    expect(item?.evidence.map(hit => hit.episodeNumber)).toEqual([8, 9, 10]);
  });

  it("컷이 명시된 대사만 번호를 붙이고 다른 장면과 회차에 넘기지 않는다", () => {
    const item = find("8화\n장면 6 대합실\n편지가 왔다.\nPanel 2\n편지를 열었다.\n10화\n편지의 정체가 드러났다.");
    expect(item?.evidence).toMatchObject([{ episodeNumber: 8 }, { episodeNumber: 8, cutNumber: 2 }, { episodeNumber: 10 }]);
    expect(item?.evidence[0]).not.toHaveProperty("cutNumber");
    expect(item?.evidence.at(-1)).not.toHaveProperty("cutNumber");
  });

  it("길게 쓴 대사에서도 단어가 보이는 짧은 부분만 남긴다", () => {
    const line = "처음부터 ".repeat(80) + "편지는 어디 있지?";
    const item = find("8화\n1컷 명우: " + line);
    const quote = item?.evidence[0]?.quote;
    expect(quote).toContain("편지");
    expect(quote?.length).toBeLessThanOrEqual(121);
    expect(JSON.stringify(item)).not.toContain(line);
  });
});
