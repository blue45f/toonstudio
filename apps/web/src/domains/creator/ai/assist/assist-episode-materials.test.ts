import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { EPISODE_SCRIPT } from "./__fixtures__/episode-check-replies";
import { EPISODE_MATERIAL_REPLIES } from "./__fixtures__/episode-material-replies";
import { EPISODE_MATERIALS, type EpisodeMaterialId } from "./assist-episode-materials";
import { SCRIPT_FACTS_RULE } from "./assist-script-context";
import { StudioAiStoryboardDirector } from "../studio-ai-storyboard-director";

import { assistParse } from "@/shared/ai/assist/assist-transport";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const parseMock = vi.mocked(assistParse);
const ALL_MATERIALS = EPISODE_MATERIALS.map((material) => [material.label[0], material] as const);

/** 실제 전송과 같이 스키마로 답을 걸러 돌려준다. */
function replyWith(reply: unknown) {
  parseMock.mockImplementation(async (_route, _request, schema) => ({
    message: { model: "claude-haiku-5-5", usage: { input_tokens: 900, output_tokens: 300 } } as never,
    parsed: schema.parse(reply) as never,
  }));
}

async function reportOf(id: EpisodeMaterialId, reply: unknown = EPISODE_MATERIAL_REPLIES[id]) {
  replyWith(reply);
  const outcome = await EPISODE_MATERIALS.find((material) => material.id === id)!.run({ scriptText: EPISODE_SCRIPT });
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.report;
}

const textOf = (details: readonly { readonly label: readonly string[]; readonly text: string }[]) =>
  Object.fromEntries(details.map(({ label, text }) => [label[0], text]));

beforeEach(() => { parseMock.mockReset(); });

describe("AI에 부탁하는 것", () => {
  it.each(ALL_MATERIALS)("%s: 대본만 근거로 쓰게 하고, 팔릴 양이나 반응 예측은 묻지 않는다", async (_label, material) => {
    replyWith(EPISODE_MATERIAL_REPLIES[material.id]);
    await material.run({ scriptText: EPISODE_SCRIPT });
    const [, request, schema] = parseMock.mock.calls[0]!;
    const sent = JSON.stringify(request);
    expect(sent).toContain(JSON.stringify(SCRIPT_FACTS_RULE).slice(1, -1));
    expect(sent).toContain("4. 준호가 계단을 뛰어 내려간다.");
    expect(JSON.stringify(z.toJSONSchema(schema as z.ZodType))).not.toMatch(/score|rating|margin|price|sales|likes|views|probab|confidence/iu);
  });

  it.each(["intro", "four-panels", "reader-quiz"] as const)("%s: 독자가 읽을 글은 대본의 언어로 쓰게 한다", async (id) => {
    await reportOf(id);
    expect(JSON.stringify(parseMock.mock.calls[0]![1])).toContain("대본에 쓰인 언어");
  });
});

describe("답을 읽는 법", () => {
  it.each(ALL_MATERIALS)("%s: 복사해 쓸 글을 카드마다 하나씩 옮긴다", async (_label, material) => {
    const report = await reportOf(material.id);
    expect(report.summary).toBe(EPISODE_MATERIAL_REPLIES[material.id].summaryKo);
    expect(report.cards.length).toBeGreaterThan(0);
    for (const card of report.cards) expect(card.text).toBeTruthy();
  });

  it("소개 글은 한 줄, 본문, 태그로 나누고 태그는 띄어쓰기와 겹친 것을 정리한다", async () => {
    const { cards } = await reportOf("intro");
    expect(cards.map((card) => [card.tag?.[0], card.text])).toEqual([
      ["한 줄 소개", "우산 아래에서 한 약속"],
      ["소개 글", EPISODE_MATERIAL_REPLIES.intro.introduction],
      ["태그", "#학원물 #비밀약속 #비오는날"],
    ]);
  });

  it("네 컷 만화는 콘티 대본에 붙여 넣으면 네 컷으로 읽히는 글 하나로 쓴다", async () => {
    const { cards } = await reportOf("four-panels");
    expect(cards).toHaveLength(1);
    const { cuts } = new StudioAiStoryboardDirector().direct(cards[0]!.text!);
    expect(cuts.map(({ speaker, dialogue, narration }) => [speaker, dialogue, narration])).toEqual([
      [undefined, undefined, "비가 그치지 않던 날"],
      ["민지", "약속은 꼭 지켜.", undefined],
      ["준호", "알겠습니다, 선배님.", undefined],
      [undefined, undefined, undefined],
    ]);
  });

  it("네 컷 만화에서 AI가 대사에 이름과 따옴표를 붙여 보내도 한 번만 적고, 빈 칸은 뺀다", async () => {
    const reply = EPISODE_MATERIAL_REPLIES["four-panels"];
    const messy = { ...reply, opening: { scene: " ", speaker: "", line: "" }, build: { ...reply.build, line: "민지: “약속은\n꼭 지켜.”" } };
    const [card] = (await reportOf("four-panels", messy)).cards;
    expect(card!.text!.split("\n")).toEqual([
      "민지: (민지가 준호를 똑바로 본다) \"약속은 꼭 지켜.\"",
      "준호: (준호가 눈을 피한다) \"알겠습니다, 선배님.\"",
      "준호가 계단을 뛰어 내려간다",
    ]);
  });

  it("영어 대본으로 만든 네 컷 만화에는 한국어 이름표를 섞지 않는다", async () => {
    const reply = EPISODE_MATERIAL_REPLIES["four-panels"];
    const opening = { scene: "Rain falls outside the school", speaker: "나레이션", line: "It rained all day." };
    const [card] = (await reportOf("four-panels", { ...reply, opening })).cards;
    const [first] = card!.text!.split("\n");
    expect(first).toBe("Rain falls outside the school (Narration: It rained all day.)");
    expect(new StudioAiStoryboardDirector().direct(first!).cuts[0]).toMatchObject({ narration: "It rained all day." });
  });

  it("퀴즈는 문제와 보기만 복사할 글에 담고 정답은 따로 보여 준다", async () => {
    const [card] = (await reportOf("reader-quiz")).cards;
    expect(card!.text).toBe("민지가 복도에서 들고 있던 것은?\n1. 우산\n2. 가방\n3. 책");
    expect(textOf(card!.details)).toEqual({ 정답: "1. 우산", 이유: "첫 컷에서 우산을 들고 서 있어요." });
  });

  it("정답 번호가 보기를 벗어난 문제는 버린다", async () => {
    const reply = EPISODE_MATERIAL_REPLIES["reader-quiz"];
    const quiz = (answerNumber: number) => ({ ...reply.items[0], choices: ["우산", "가방", "책"], answerNumber });
    const { cards } = await reportOf("reader-quiz", { ...reply, items: [0, 4, 1.5, 3].map(quiz) });
    expect(cards.map((card) => textOf(card.details)["정답"])).toEqual(["3. 책"]);
  });

  it("대본에 없는 모습은 지어내지 않고 작가가 정할 것으로 보여 준다", async () => {
    const [card] = (await reportOf("look-prompts")).cards;
    expect(card!.name).toBe("민지");
    expect(textOf(card!.details)).toEqual({ "대본에 나온 모습": "비 오는 복도에서 우산을 들고 서 있어요.", "작가가 정할 것": "머리 모양과 교복 색" });
  });

  it("복사할 글이 비었거나 대본에 없는 컷을 가리킨 답은 버린다", async () => {
    const reply = EPISODE_MATERIAL_REPLIES["prop-prompts"];
    const prop = (change: object) => ({ ...reply.items[0], ...change });
    const { cards } = await reportOf("prop-prompts", { ...reply, items: [prop({ promptEn: "  " }), prop({ cutNumber: 9 }), prop({ nameKo: "계단" })] });
    expect(cards.map((card) => card.name)).toEqual(["계단"]);
  });

  it("번역 메모는 어느 대사 이야기인지 알 수 있게 원문을 함께 복사하게 한다", async () => {
    const [card] = (await reportOf("translation-notes")).cards;
    const [item] = EPISODE_MATERIAL_REPLIES["translation-notes"].items;
    expect(card).toMatchObject({ cutNumber: 3, tag: ["높임말", "Honorifics"], text: `“알겠습니다, 선배님.” ${item.noteKo}` });
    expect(textOf(card!.details)).toEqual({ "빠지기 쉬운 것": item.lostKo });
    const quoted = { ...EPISODE_MATERIAL_REPLIES["translation-notes"], items: [{ ...item, original: "\"알겠습니다, 선배님.\"" }] };
    expect((await reportOf("translation-notes", quoted)).cards[0]!.text).toBe(card!.text);
  });

  it("움직일 장면은 길이와 대본에 남길 할 일도 알려 준다", async () => {
    const [card] = (await reportOf("motion-prompts")).cards;
    expect(card).toMatchObject({ cutNumber: 4, stageLine: "준호의 옷자락을 몸과 다른 레이어에 그려요." });
    expect(textOf(card!.details)).toMatchObject({ "길이(초)": "2", "가만히 둘 것": "계단과 난간" });
  });

  it("만들 것이 없다는 답은 이유와 함께 결과로 본다", async () => {
    expect(await reportOf("prop-prompts", { summaryKo: "대본에 물건이 나오지 않아요.", items: [] }))
      .toEqual({ summary: "대본에 물건이 나오지 않아요.", details: [], cards: [] });
  });
});
