import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { EPISODE_CHECK_REPLIES, EPISODE_SCRIPT } from "./__fixtures__/episode-check-replies";
import { SCRIPT_ONLY_RULE } from "./assist-script-context";
import { EPISODE_CHECKS, type EpisodeCheckId } from "./assist-webtoon-episodic-doctor";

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
});

describe("연재 점검이 고증을 다루는 법", () => {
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

describe("연재 점검이 답을 읽는 법", () => {
  it.each(EPISODE_CHECKS.map((check) => [check.label[0], check] as const))("%s: 요약과 컷별 할 일을 옮긴다", async (_label, check) => {
    const reply: { summaryKo: string; items: readonly { cutNumber: number }[] } = EPISODE_CHECK_REPLIES[check.id];
    const report = await reportOf(check.id);
    expect(report.summary).toBe(reply.summaryKo);
    expect(report.cards.map((card) => card.cutNumber)).toEqual(reply.items.map((item) => item.cutNumber));
    for (const card of report.cards) expect(Boolean(card.stageLine) || card.rewrites!.length === 3).toBe(true);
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
