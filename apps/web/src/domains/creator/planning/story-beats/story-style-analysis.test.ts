import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_AI_CONFIGURATION, EMPTY_AI_CONNECTION, type UserAiConfiguration, type UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { userAiJson } from "@/shared/ai/user-ai-transport";
import { createStoryStyleAnalyzer, buildStoryStyleAnalysisBody, storyStyleAnalysisFingerprint, storyStyleAnalysisRoutes, STORY_STYLE_ANALYSIS_LIMITS, type StoryStyleAnalysisRequest } from "./story-style-analysis";
import type { StoryStyleAnalysis } from "./story-style-recipe";

vi.mock("@/shared/ai/user-ai-transport", () => ({ userAiJson: vi.fn() }));
const references = ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQB7CYF4AAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"] as const;
const analysis: StoryStyleAnalysis = {
  recipe: { name: "담백한 연필", line: "가는 회색 윤곽", figure: "길쭉한 웹툰 비례", color: "두 단계 셀 명암", texture: "옅은 종이 입자", background: "단순한 중경",
    visualProfile: { lineWeight: 2, proportionStyle: "webtoon", coloringTone: "cel", textureGrain: 12, backgroundAtmosphere: "차분한 실내" } },
  limitations: ["작은 참조에서 세밀한 붓 결은 확인하기 어려움"],
};
const response = (content: unknown = analysis) => ({ model: "gemini-fixture", choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] });
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("응답 대기가 준비되지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; }); return { promise, resolve };
}
function fixture() {
  let actorId: string | null = "owner-a"; let revision = 7; let authRevision = 11;
  const configuration: UserAiConfiguration = { ...structuredClone(EMPTY_AI_CONFIGURATION), connections: [{
    ...EMPTY_AI_CONNECTION, id: "style-route", label: "이미지 분석 fixture", apiKey: "test-placeholder-not-a-key", apiKeys: undefined, models: undefined,
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", textModel: "gemini-2.5-flash", costPolicy: "provider-free-tier",
  }] };
  const route = storyStyleAnalysisRoutes(configuration)[0]; if (!route) throw new Error("분석 연결 fixture가 필요해요.");
  // 단위 테스트에서는 브라우저 JPEG 재표본화와 공급자만 주입한다. 실제 해독·전송 실행은 브라우저 검증 범위다.
  const prepareImage = vi.fn(async (source: string, _signal: AbortSignal) => source);
  const request = vi.fn(async (_connection: UserAiResolvedConnection, _body: Record<string, unknown>, _revision: number, _signal: AbortSignal): Promise<unknown> => response());
  const dependencies = { prepareImage, request, actorId: () => actorId, authRevision: () => authRevision, snapshot: () => ({ configuration, revision, persisted: false, notice: "fixture" }) };
  const analyzer = createStoryStyleAnalyzer(dependencies);
  const input: StoryStyleAnalysisRequest = { references, actorId, authRevision, revision, routeId: route.routeId, consentConfirmed: true, language: "ko" };
  return { analyzer, input, request, prepareImage, dependencies, route, configuration, changeActor: () => { actorId = "owner-b"; }, changeRevision: () => { revision++; }, relogin: () => { authRevision++; }, accountRoundtrip: () => { actorId = "owner-b"; authRevision++; actorId = "owner-a"; authRevision++; } };
}
beforeEach(() => vi.clearAllMocks());

describe("실제 참조를 사용하는 화풍 분석 계약", () => {
  it("서로 다른 참조 3장을 한 요청에 모두 보내고 검증한 특징과 실제 응답 모델만 반환한다", async () => {
    const f = fixture(); const controller = new AbortController();
    const result = await f.analyzer.analyze(f.input, controller.signal);
    expect(f.prepareImage.mock.calls.map(([source]) => source)).toEqual(references); expect(f.request).toHaveBeenCalledOnce();
    const body = f.request.mock.calls[0]?.[1];
    expect(body).toMatchObject({ model: f.route.textModel, response_format: { type: "json_object" }, messages: [expect.anything(), { role: "user", content: [expect.anything(), ...references.map((url) => ({ type: "image_url", image_url: { url } }))] }] });
    expect(JSON.stringify(body)).not.toContain(f.route.apiKey);
    expect(result).toMatchObject({ ...analysis, model: "gemini-fixture", provider: "generativelanguage.googleapis.com", inputFingerprint: storyStyleAnalysisFingerprint(f.input) });
    expect(f.input.references).toEqual(references);
  });

  it("실제 통합 클라이언트를 사용할 때도 선택한 단일 연결·revision·취소·32KiB 응답 한도를 전달한다", async () => {
    const f = fixture(); const controller = new AbortController(); vi.mocked(userAiJson).mockResolvedValue(response());
    const { request: _request, ...dependencies } = f.dependencies;
    await createStoryStyleAnalyzer(dependencies).analyze(f.input, controller.signal);
    expect(userAiJson).toHaveBeenCalledOnce();
    expect(userAiJson).toHaveBeenCalledWith("text", f.route.chatCompletionsPath, expect.objectContaining({ model: f.route.textModel }), {
      connection: f.route, connectionId: f.route.id, revision: 7, signal: controller.signal, maxBytes: 32 * 1024,
    });
  });

  it("비용·전송 동의 없이는 이미지 처리와 요청을 모두 시작하지 않는다", async () => {
    const f = fixture(); await expect(f.analyzer.analyze({ ...f.input, consentConfirmed: false }, new AbortController().signal)).rejects.toThrow(/비용/);
    expect(f.prepareImage).not.toHaveBeenCalled(); expect(f.request).not.toHaveBeenCalled();
  });

  it.each([
    { name: "빈 입력", images: [] }, { name: "중복", images: [references[0], references[0]] }, { name: "초과", images: [...references, references[0]] },
    { name: "외부 URL", images: ["https://example.com/style.png"] }, { name: "SVG", images: ["data:image/svg+xml;base64,PHN2Zz4="] },
  ])("잘못된 $name 참조를 공급자 호출 전에 거부한다", async ({ images }) => {
    const f = fixture(); await expect(f.analyzer.analyze({ ...f.input, references: images }, new AbortController().signal)).rejects.toThrow(/1~3장/);
    expect(f.prepareImage).not.toHaveBeenCalled(); expect(f.request).not.toHaveBeenCalled();
  });

  it.each(["account", "revision", "abort", "same-account-relogin", "account-roundtrip"])("참조 처리 await 중 %s 변경이면 유료 요청을 보내지 않는다", async (change) => {
    const f = fixture(); const gate = deferred<string>(); const controller = new AbortController();
    f.prepareImage.mockImplementationOnce(() => gate.promise);
    const result = f.analyzer.analyze(f.input, controller.signal); const rejected = expect(result).rejects.toThrow();
    if (change === "account") f.changeActor(); else if (change === "revision") f.changeRevision(); else if (change === "same-account-relogin") f.relogin(); else if (change === "account-roundtrip") f.accountRoundtrip(); else controller.abort();
    gate.resolve(references[0]); await rejected; expect(f.request).not.toHaveBeenCalled();
  });

  it.each(["account", "revision", "abort", "same-account-relogin", "account-roundtrip"])("공급자 응답 await 중 %s 변경이면 늦은 완료를 채택하지 않는다", async (change) => {
    const f = fixture(); const gate = deferred<unknown>(); const controller = new AbortController(); f.request.mockImplementationOnce(() => gate.promise);
    const result = f.analyzer.analyze(f.input, controller.signal); const rejected = expect(result).rejects.toThrow();
    await vi.waitFor(() => expect(f.request).toHaveBeenCalledOnce());
    if (change === "account") f.changeActor(); else if (change === "revision") f.changeRevision(); else if (change === "same-account-relogin") f.relogin(); else if (change === "account-roundtrip") f.accountRoundtrip(); else controller.abort();
    gate.resolve(response()); await rejected;
  });

  it.each([
    { ...analysis, hidden: "unknown" }, { ...analysis, recipe: { ...analysis.recipe, hidden: true } },
    { ...analysis, recipe: { ...analysis.recipe, line: "" } },
    { ...analysis, recipe: { ...analysis.recipe, visualProfile: { ...analysis.recipe.visualProfile, lineWeight: 13 } } },
    { ...analysis, recipe: { ...analysis.recipe, visualProfile: { ...analysis.recipe.visualProfile, textureGrain: -1 } } },
  ])("필드·빈 특징·수치가 검증되지 않은 결과는 원고에 쓸 수 있는 recipe로 반환하지 않는다", async (value) => {
    const f = fixture(); f.request.mockResolvedValueOnce(response(value));
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow(/필드나 범위/);
  });

  it.each([
    { model: "fixture", choices: [{ finish_reason: "length", message: { content: JSON.stringify(analysis) } }] },
    { model: "fixture", choices: [{ finish_reason: "stop", message: { content: "not json" } }] },
    { model: "fixture", choices: [{ finish_reason: "stop", message: { content: JSON.stringify(analysis), refusal: "declined" } }] },
    { ...response(), model: "wrong model with spaces" },
  ])("잘린·비JSON·거절·잘못된 모델 응답을 성공으로 바꾸지 않는다", async (value) => {
    const f = fixture(); f.request.mockResolvedValueOnce(value);
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow();
  });

  it("선택 경로의 실패가 자동 재시도나 다른 유료 경로를 호출하지 않는다", async () => {
    const f = fixture(); f.request.mockRejectedValueOnce(new Error("quota fixture"));
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow("quota fixture"); expect(f.request).toHaveBeenCalledOnce();
  });

  it.each(["relogin", "roundtrip"])("분석 시작 전 같은 계정의 %s도 인증 세대가 다르면 요청하지 않는다", async (change) => {
    const f = fixture(); if (change === "relogin") f.relogin(); else f.accountRoundtrip();
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow();
    expect(f.prepareImage).not.toHaveBeenCalled(); expect(f.request).not.toHaveBeenCalled();
  });

  it("예상치 못하게 빈 키를 돌려받아도 본문 문자 사이에 redaction을 삽입하지 않는다", async () => {
    const f = fixture(); f.request.mockImplementationOnce(async (connection) => { connection.apiKey = ""; return response(); });
    const result = await f.analyzer.analyze(f.input, new AbortController().signal); expect(result.recipe).toEqual(analysis.recipe); expect(result.model).toBe("gemini-fixture");
    f.request.mockImplementationOnce(async (connection) => { connection.apiKey = ""; throw new Error("provider failure"); });
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow("provider failure");
  });

  it("이미지 사본이 무료량 예약을 초과하면 연결을 호출하거나 다른 키로 전환하지 않는다", async () => {
    const f = fixture(); f.prepareImage.mockResolvedValue("data:image/jpeg;base64," + "A".repeat(60_000));
    await expect(f.analyzer.analyze(f.input, new AbortController().signal)).rejects.toThrow(/무료량 예약/);
    expect(f.request).not.toHaveBeenCalled();
  });

  it("공급자 반환 내용에서 현재 키 원문이 사용자 기록으로 나오지 않는다", async () => {
    const f = fixture(); f.request.mockResolvedValueOnce(response({ ...analysis, limitations: [f.route.apiKey] }));
    const result = await f.analyzer.analyze(f.input, new AbortController().signal);
    expect(JSON.stringify(result)).not.toContain(f.route.apiKey); expect(result.limitations).toEqual(["[redacted]"]);
  });

  it("텍스트 전용 무료 OpenRouter는 분석 경로로 노출하지 않고 전송 크기 상한을 지킨다", () => {
    const f = fixture(); const free = { ...f.configuration.connections[0], ...EMPTY_AI_CONNECTION, id: "free", apiKey: "test-free-placeholder", openRouterFreeBillingConfirmed: true };
    expect(storyStyleAnalysisRoutes({ ...f.configuration, connections: [free] })).toEqual([]);
    expect(() => buildStoryStyleAnalysisBody(f.route, ["x".repeat(STORY_STYLE_ANALYSIS_LIMITS.maxRequestBytes)], "ko")).toThrow(/256KiB/);
  });
});
