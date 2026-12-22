import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { EPISODE_CHECK_REPLIES, EPISODE_SCRIPT } from "./__fixtures__/episode-check-replies";
import { SCRIPT_ONLY_RULE } from "./assist-script-context";
import { EPISODE_CHECK_GROUPS, type EpisodeCheckId } from "./assist-webtoon-episodic-doctor";
import { StudioAiStoryboardDirector } from "../studio-ai-storyboard-director";

import { resolveAssistRoute } from "@/shared/ai/assist/assist-route";
import { AssistBudgetError, assistParse } from "@/shared/ai/assist/assist-transport";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

vi.mock("@/shared/ai/assist/assist-route", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/ai/assist/assist-route")>();
  return { ...actual, resolveAssistRoute: vi.fn(actual.resolveAssistRoute) };
});

const parseMock = vi.mocked(assistParse);
const INPUT = { scriptText: EPISODE_SCRIPT };
const EPISODE_CHECKS = EPISODE_CHECK_GROUPS.flatMap(({ tasks }) => tasks);

/** 실제 전송과 같이 스키마로 답을 걸러 돌려준다. */
function replyWith(reply: unknown) {
  parseMock.mockImplementation(async (_route, _request, schema) => ({
    message: { model: "claude-haiku-5-5", usage: { input_tokens: 900, output_tokens: 300 } } as never,
    parsed: schema.parse(reply) as never,
  }));
}

const checkOf = (id: EpisodeCheckId) => EPISODE_CHECKS.find((check) => check.id === id)!;

async function reportOf(id: EpisodeCheckId, reply: unknown = EPISODE_CHECK_REPLIES[id]) {
  replyWith(reply);
  const outcome = await checkOf(id).run(INPUT);
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.report;
}

const textOf = (details: readonly { readonly label: readonly string[]; readonly text: string }[]) =>
  Object.fromEntries(details.map(({ label, text }) => [label[0], text]));

beforeEach(() => { parseMock.mockReset(); });

describe("연재 점검이 AI에 묻는 것", () => {
  it.each(EPISODE_CHECKS.map((check) => [check.label[0], check] as const))("%s: 대본만 근거로 답하게 하고 점수나 반응 예측은 묻지 않는다", async (_label, check) => {
    replyWith(EPISODE_CHECK_REPLIES[check.id]);
    await check.run(INPUT);
    const [, request, schema] = parseMock.mock.calls[0]!;
    const sent = JSON.stringify(request);
    const own = sent.replace(JSON.stringify(SCRIPT_ONLY_RULE).slice(1, -1), "");
    expect(own.length).toBeLessThan(sent.length);
    expect(own).not.toMatch(/100\s*%|보장|완벽|캐붕|작붕|디렉터|네이버|카카오|클립스튜디오|리얼드로우|오디오툰/u);
    expect(sent).toContain("4. 준호가 계단을 뛰어 내려간다.");
    expect(JSON.stringify(z.toJSONSchema(schema as z.ZodType))).not.toMatch(/score|rating|guarantee|integrity|likes|risk(?:Level|Pct)|dwell|dropOff|completion/iu);
  });

  it("말투를 고쳐 쓸 때 대본의 언어를 바꾸지 않게 부탁한다", async () => {
    replyWith(EPISODE_CHECK_REPLIES["character-voice"]);
    await checkOf("character-voice").run({ scriptText: "Minji: Keep your promise." });
    expect(JSON.stringify(parseMock.mock.calls[0]![1])).toContain("대본에 쓰인 언어");
  });

  it("컷 사이 여백은 콘티와 같은 기준으로 묻는다", async () => {
    replyWith(EPISODE_CHECK_REPLIES["frame-gutter"]);
    await checkOf("frame-gutter").run(INPUT);
    expect(JSON.stringify(parseMock.mock.calls[0]![1])).toContain("보통 200 이상, 시간이나 장소가 바뀌면 600~1000");
  });
});

describe("연재 점검이 고증을 다루는 법", () => {
  it("방향이나 자리가 정해져 있어 뒤집히기 쉬운 것부터 살피게 한다", async () => {
    await reportOf("real-details");
    expect(JSON.stringify(parseMock.mock.calls[0]![1])).toMatch(/옷을 여미는 방향.*악기.*운전석/u);
  });

  it("대본에 나온 것만 묻고, 확실하지 않은 내용은 그렇다고 적게 한다", async () => {
    replyWith(EPISODE_CHECK_REPLIES["real-details"]);
    await checkOf("real-details").run(INPUT);
    const sent = JSON.stringify(parseMock.mock.calls[0]![1]);
    expect(sent).toContain("대본에 실제로 나오는 것만");
    expect(sent).toContain("확실하지 않으면");
  });

  it("틀리기 쉬운 점, 맞는 모습, 자료를 찾을 말을 함께 보여 준다", async () => {
    const [card] = (await reportOf("real-details")).cards;
    expect(card!.tag?.[0]).toBe("건물과 장소");
    expect(textOf(card!.details)).toEqual({
      "확인할 것": "학교 복도의 교실 문",
      "틀리기 쉬운 점": "손잡이를 돌려 여는 문으로 그리기 쉬워요.",
      "맞게 그리려면": "한국 학교의 교실 문은 옆으로 미는 문이 많아요.",
      "자료를 찾을 말": "고등학교 교실 미닫이문",
    });
  });
});

describe("연재 점검이 마지막 컷을 쓰는 법", () => {
  const ending = EPISODE_CHECK_REPLIES.ending;
  const newCutsOf = async (...changes: object[]) =>
    (await reportOf("ending", { ...ending, items: changes.map((change) => ({ ...ending.items[0], ...change })) })).cards.map((card) => card.newCut);

  it("대사는 그 컷의 장면과 함께 한 줄로, 말 없는 끝은 장면만 한 줄로 쓴다", async () => {
    const { cards } = await reportOf("ending");
    expect(cards.map((card) => [card.name, card.tag?.[0], card.newCut])).toEqual([
      ["민지", "질문을 남겨요", "민지: (민지가 계단 난간에 걸린 우산을 내려다본다.) \"우산은 왜 두고 갔지?\""],
      ["", "말없이 끝나요", "빈 계단에 젖은 발자국만 남아 있다."],
    ]);
  });

  it("AI가 이름, 따옴표, 대괄호를 붙여 보내도 콘티가 한 컷의 대사로 읽는다", async () => {
    const added = await newCutsOf(
      { lineKo: "민지: “약속은 내일까지야.”", sceneKo: "[계단] 민지가 돌아선다" },
      { lineKo: "\"먼저 가\"라고 했잖아.", sceneKo: "" },
    );
    expect(added).toEqual(["민지: (계단 민지가 돌아선다) \"약속은 내일까지야.\"", "민지: \"'먼저 가'라고 했잖아.\""]);
    const { cuts } = new StudioAiStoryboardDirector().direct([EPISODE_SCRIPT, ...added].join("\n"));
    expect(cuts.slice(4).map(({ speaker, dialogue }) => [speaker, dialogue])).toEqual([["민지", "약속은 내일까지야."], ["민지", "'먼저 가'라고 했잖아."]]);
    // 장면은 그 컷의 그림 설명에 남아야 한다.
    expect(cuts[4]!.backgroundPrompt).toContain("계단 민지가 돌아선다");
  });

  it("말하는 인물이 없는 글은 나레이션으로 쓴다", async () => {
    const line = "그날 우산은 돌아오지 않았다.";
    const cuts = await newCutsOf({ speakerKo: "나레이션", lineKo: line }, { speakerKo: "", lineKo: line, sceneKo: "" });
    expect(cuts).toEqual([`민지가 계단 난간에 걸린 우산을 내려다본다. (나레이션: ${line})`, `(나레이션: ${line})`]);
    const [read] = new StudioAiStoryboardDirector().direct(cuts[0]!).cuts;
    expect([read!.narration, read!.speaker]).toEqual([line, undefined]);
    expect(read!.backgroundPrompt).toContain("계단 난간에 걸린 우산");
  });

  it("대사도 장면도 없는 답은 버린다", async () => {
    expect(await newCutsOf({ lineKo: " ", sceneKo: "" }, { lineKo: "", sceneKo: "문이 닫힌다." })).toEqual(["문이 닫힌다."]);
  });

  it("지금 끝맺음이 좋으면 그대로 두라고 답할 수 있게 묻는다", async () => {
    await reportOf("ending");
    const sent = JSON.stringify(parseMock.mock.calls[0]![1]);
    expect(sent).toContain("지금 끝으로 충분하면");
    expect(sent).toContain("대본에 쓰인 언어");
  });
});

describe("연재 점검이 답을 읽는 법", () => {
  it.each(EPISODE_CHECKS.map((check) => [check.label[0], check] as const))("%s: 요약과 컷별 할 일을 옮긴다", async (_label, check) => {
    const reply: { summaryKo: string; items: readonly Record<string, unknown>[] } = EPISODE_CHECK_REPLIES[check.id];
    const report = await reportOf(check.id);
    expect(report.summary).toBe(reply.summaryKo);
    expect(report.cards.map((card) => card.cutNumber)).toEqual(reply.items.map((item) => item.cutNumber));
    for (const card of report.cards) expect(Boolean(card.stageLine ?? card.newCut ?? card.direction) || card.rewrites!.length === 3).toBe(true);
  });

  it("배경 값은 단위를 붙여 보여 주고, 쓰지 않는 값과 말이 안 되는 값은 뺀다", async () => {
    const reply = EPISODE_CHECK_REPLIES["background-camera"];
    const [card] = (await reportOf("background-camera")).cards;
    expect(textOf(card!.details)).toMatchObject({ 렌즈: "28mm", "카메라 높이": "90cm", "위로 기울기": "12°", "배경 흐림": "20%", "소품 자리": "왼쪽 벽에 우산꽂이" });
    expect(textOf(card!.details)).not.toHaveProperty("안개");
    const [odd] = (await reportOf("background-camera", { ...reply, items: [{ ...reply.items[0]!, lensMm: 0, cameraHeightCm: -20, tiltDeg: -15, blurPct: 400 }] })).cards;
    expect(textOf(odd!.details)).toMatchObject({ "아래로 기울기": "15°" });
    for (const label of ["렌즈", "카메라 높이", "배경 흐림"]) expect(textOf(odd!.details)).not.toHaveProperty(label);
  });

  it("컷 모양 값은 단위와 방향을 붙여 보여 주고, 쓰지 않는 값과 말이 안 되는 값은 뺀다", async () => {
    const reply = EPISODE_CHECK_REPLIES["frame-gutter"];
    const [card] = (await reportOf("frame-gutter")).cards;
    expect(card!.tag?.[0]).toBe("비스듬한 컷");
    expect(textOf(card!.details)).toEqual({
      "테두리 두께": "3px",
      "오른쪽 내리기": "8°",
      "다음 컷까지": "220px",
      "여백 색": "짙은 회색",
      "컷 밖으로 나올 것": "준호의 옷자락",
      이유: "계단을 뛰어 내려가는 컷이에요.",
    });
    const plain = { ...reply.items[0]!, frame: "full-bleed", borderPx: 0, tiltDeg: 0, gapPx: -40, gapColorKo: "", breakOutKo: "" };
    expect(Object.keys(textOf((await reportOf("frame-gutter", { ...reply, items: [plain] })).cards[0]!.details))).toEqual(["이유"]);
  });

  it("음악과 거리감의 전체 값을 옮긴다", async () => {
    expect(textOf((await reportOf("music-sound")).details)).toEqual({ "전체 분위기": "차분하지만 조금 불안하게", 빠르기: "72 BPM", 조성: "라단조" });
    expect(textOf((await reportOf("music-sound")).cards[0]!.details)["대사 앞 쉼(초)"]).toBe("1.5");
    expect(Object.values(textOf((await reportOf("crowd-depth")).details))).toEqual(["0.65", "0.4", "45%"]);
  });

  it("대본에 없는 컷을 가리킨 답은 버리고 최대 네 곳만 남긴다", async () => {
    const reply = EPISODE_CHECK_REPLIES["reading-flow"];
    const at = (cutNumber: number) => ({ ...reply.items[0]!, cutNumber });
    const report = await reportOf("reading-flow", { ...reply, items: [0, 9, 4, 3, 2, 1, 4].map(at) });
    expect(report.cards.map((card) => card.cutNumber)).toEqual([4, 3, 2, 1]);
  });

  it("앞 컷 번호가 말이 안 되면 뒤 컷만 남긴다", async () => {
    const reply = EPISODE_CHECK_REPLIES["cut-continuity"];
    const [card] = (await reportOf("cut-continuity", { ...reply, items: [{ ...reply.items[0]!, previousCutNumber: 7 }] })).cards;
    expect(card).toMatchObject({ cutNumber: 2 });
    expect(card).not.toHaveProperty("previousCutNumber");
  });

  it("고쳐 쓴 대사에 붙어 온 이름과 따옴표를 떼고, 말하는 중에 쓴 따옴표는 남긴다", async () => {
    const reply = EPISODE_CHECK_REPLIES["character-voice"];
    const [card] = (await reportOf("character-voice", {
      ...reply,
      items: [{ ...reply.items[0]!, voiceLineKo: "준호: \"알았어. 지킬게.\"", subtextLineKo: "네가 말했지. \"먼저 가.\"" }],
    })).cards;
    expect(card!.rewrites!.map(({ text }) => text).slice(0, 2)).toEqual(["알았어. 지킬게.", "네가 말했지. \"먼저 가.\""]);
  });
});

describe("연재 점검이 샷, 효과음, 색을 읽는 법", () => {
  it("샷과 앵글은 콘티가 아는 값으로, 이유와 함께 옮긴다", async () => {
    const [card] = (await reportOf("shots")).cards;
    expect(card!.direction).toEqual({ kind: "shot", shotScale: "close-up", cameraAngle: "low-angle" });
    expect(textOf(card!.details)).toEqual({ 이유: "약속을 강조하는 대사라 얼굴이 가까이 보이는 편이 좋아요." });
    // 답을 받은 뒤 컷이 밀려도 같은 컷에 넣도록 그 컷의 글을 함께 둔다.
    expect(card!.sceneId).toBe("민지: 약속은 꼭 지켜.");
  });

  it("효과음은 대본의 한 컷에 적을 수 있는 짧은 글만 남기고, 글이 없으면 카드를 버린다", async () => {
    const reply = EPISODE_CHECK_REPLIES["sfx-lettering"];
    const soundsOf = async (...sounds: string[]) =>
      (await reportOf("sfx-lettering", { ...reply, items: sounds.map((sound) => ({ ...reply.items[0]!, sound })) })).cards.map((card) => card.direction);
    expect(await soundsOf("타다닥", "[효과음: “쾅!”]", " ")).toEqual([{ kind: "sound", text: "타다닥" }, { kind: "sound", text: "쾅!" }]);
  });

  it("색은 색 코드로만 받고, 색이 아닌 값은 다른 색으로 채우지 않고 뺀다", async () => {
    const colorsOf = (card: { readonly colors?: readonly { readonly label: readonly string[]; readonly hex: string }[] }) =>
      (card.colors ?? []).map(({ label, hex }) => [label[0], hex]);
    expect(colorsOf((await reportOf("color-light")).cards[0]!)).toEqual([["바탕색", "#8A97A8"], ["그림자색", "#3C4658"], ["눈에 띌 색", "#D9534F"]]);
    expect(colorsOf((await reportOf("outfits")).cards[0]!)).toEqual([["옷 바탕색", "#26324A"]]);
    const reply = EPISODE_CHECK_REPLIES["color-light"];
    const [odd] = (await reportOf("color-light", { ...reply, items: [{ ...reply.items[0]!, baseColorHex: "하늘색", shadowColorHex: "#12", accentColorHex: "red; x" }] })).cards;
    expect(colorsOf(odd!)).toEqual([]);
  });

  it("새 인물이나 설정을 지어내지 않고 대본의 실마리로만 복선을 묻는다", async () => {
    await reportOf("foreshadow");
    expect(JSON.stringify(parseMock.mock.calls[0]![1])).toContain("새 설정이나 인물은 지어내지 마세요");
  });
});

it("모든 점검을 한 묶음에 한 번씩만 넣는다", () => {
  const ids = EPISODE_CHECKS.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect([...ids].sort()).toEqual(Object.keys(EPISODE_CHECK_REPLIES).sort());
});

describe("연재 점검이 답을 받지 못할 때", () => {
  it("쓸 내용이 없는 답은 결과로 보지 않는다", async () => {
    replyWith({ summaryKo: " ", items: [], readerQuestionsKo: [] });
    expect(await checkOf("reading-flow").run(INPUT)).toEqual({ ok: false, code: "parse_error" });
  });

  it("고칠 컷이 없다는 답은 요약만 있어도 결과다", async () => {
    const report = await reportOf("reading-flow", { summaryKo: "헷갈리는 컷이 없어요.", items: [], readerQuestionsKo: [] });
    expect(report).toEqual({ summary: "헷갈리는 컷이 없어요.", details: [], cards: [] });
  });

  it("앱이 모르는 오류는 원문을 넘기지 않는다", async () => {
    parseMock.mockRejectedValue(new Error("PRIVATE_PROVIDER_DETAIL"));
    expect(await checkOf("reading-flow").run(INPUT)).toEqual({ ok: false, code: "network_error" });
  });

  it.each([
    [new UserAiTransportError("authentication", "로그인해 주세요.", 401), "login_required"],
    [new UserAiTransportError("all-free-exhausted", "한도에 닿았어요.", 429), "free_exhausted"],
    [new UserAiTransportError("not-configured", "준비되지 않았어요.", 503), "not_configured"],
    [new UserAiTransportError("http-error", "요청을 처리하지 못했어요.", 500), "http_error"],
    [new AssistBudgetError("예산 한도를 넘을 수 있어 보내지 않았어요."), "not_configured"],
  ])("%s는 화면의 안내 종류로 바꾸고 앱이 쓴 설명은 함께 넘긴다", async (error, code) => {
    parseMock.mockRejectedValue(error);
    expect(await checkOf("reading-flow").run(INPUT)).toEqual({ ok: false, code, message: error.message });
  });

  it("내가 등록한 키가 거절당하면 로그인 대신 AI 설정으로 안내한다", async () => {
    const managed = resolveAssistRoute();
    vi.mocked(resolveAssistRoute).mockReturnValueOnce({ ...managed, managed: undefined });
    parseMock.mockRejectedValue(new UserAiTransportError("authentication", "키를 확인하세요.", 401));
    expect(await checkOf("reading-flow").run(INPUT)).toEqual({ ok: false, code: "not_configured", message: "키를 확인하세요." });
  });
});
