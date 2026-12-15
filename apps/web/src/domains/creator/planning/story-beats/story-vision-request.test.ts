import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_AI_CONFIGURATION, EMPTY_AI_CONNECTION, type UserAiConfiguration, type UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { userAiJson } from "@/shared/ai/user-ai-transport";
import { storyStyleAnalysisRoutes } from "./story-style-analysis";
import { requestStoryVisionJson, STORY_VISION_LIMITS, type StoryVisionJsonRequest } from "./story-vision-request";
import { storyProductionPng } from "./story-production-test-utils";

vi.mock("@/shared/ai/user-ai-transport", () => ({ userAiJson: vi.fn() }));
const response = (value: unknown = { panels: [] }) => ({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] });
function fixture(costPolicy: "user-funded-byok" | "provider-free-tier" = "user-funded-byok") {
  let revision = 7; let authRevision = 11; let actorId: string | null = "owner-a";
  const configuration: UserAiConfiguration = { ...structuredClone(EMPTY_AI_CONFIGURATION), connections: [{ ...EMPTY_AI_CONNECTION,
    id: "selected-vision", label: "분석 fixture", apiKey: "test-placeholder-not-a-key", apiKeys: undefined, models: undefined,
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", textModel: "gemini-2.5-flash", costPolicy,
  }] };
  const route = storyStyleAnalysisRoutes(configuration)[0]; if (!route) throw new Error("분석 연결 fixture 없음");
  const request = vi.fn(async (_connection: UserAiResolvedConnection, _body: Record<string, unknown>, _revision: number, _signal: AbortSignal): Promise<unknown> => response());
  const dependencies = { snapshot: () => ({ configuration, revision, persisted: false, notice: "fixture" }), actorId: () => actorId, authRevision: () => authRevision, request, remainingTokens: () => 1_000_000 };
  const input: StoryVisionJsonRequest = { selection: { actorId, authRevision, revision, routeId: route.routeId, consentConfirmed: true }, system: "Return a panel JSON object.", prompt: "Analyze this actual panel.", images: [storyProductionPng] };
  return { route, request, dependencies, input, changeRevision: () => { revision++; }, accountRoundtrip: () => { actorId = "owner-b"; authRevision++; actorId = "owner-a"; authRevision++; } };
}
beforeEach(() => vi.clearAllMocks());

describe("검토용 실제 이미지 요청의 연결·인증·전송 경계", () => {
  it("선택한 경로에 실제 이미지와 JSON 계약을 한 번만 전달한다", async () => {
    const f = fixture(); const controller = new AbortController();
    await expect(requestStoryVisionJson(f.input, controller.signal, f.dependencies)).resolves.toEqual({ panels: [] });
    expect(f.request).toHaveBeenCalledOnce(); expect(f.request).toHaveBeenCalledWith(f.route, expect.objectContaining({ model: f.route.textModel, response_format: { type: "json_object" }, messages: [expect.anything(), { role: "user", content: [expect.anything(), { type: "image_url", image_url: { url: storyProductionPng } }] }] }), 7, controller.signal);
    expect(JSON.stringify(f.request.mock.calls[0]?.[1])).not.toContain(f.route.apiKey);
  });
  it("실제 통합 전송기로 연결·revision·취소와 128KiB 응답 상한을 전달한다", async () => {
    const f = fixture(); const controller = new AbortController(); vi.mocked(userAiJson).mockResolvedValue(response());
    const { request: _request, ...dependencies } = f.dependencies;
    await requestStoryVisionJson(f.input, controller.signal, dependencies);
    expect(userAiJson).toHaveBeenCalledOnce(); expect(userAiJson).toHaveBeenCalledWith("text", f.route.chatCompletionsPath, expect.objectContaining({ model: f.route.textModel }), {
      connection: f.route, connectionId: f.route.id, revision: 7, signal: controller.signal, maxBytes: 128 * 1024,
    });
  });
  it("동의·현재 경로·요청 크기·무료 예약을 요청 전에 확인한다", async () => {
    for (const kind of ["consent", "route", "size", "free-budget"] as const) {
      const f = fixture(kind === "free-budget" ? "provider-free-tier" : "user-funded-byok");
      const input = kind === "consent" ? { ...f.input, selection: { ...f.input.selection, consentConfirmed: false } }
        : kind === "route" ? { ...f.input, selection: { ...f.input.selection, routeId: "missing" } }
          : kind === "size" ? { ...f.input, prompt: "x".repeat(STORY_VISION_LIMITS.maxRequestBytes) } : f.input;
      await expect(requestStoryVisionJson(input, new AbortController().signal, { ...f.dependencies, remainingTokens: () => 0 })).rejects.toThrow();
      expect(f.request).not.toHaveBeenCalled();
    }
  });
  it.each(["revision", "account-roundtrip", "abort"])("대기 중 %s이면 늦은 응답을 검토 후보로 채택하지 않는다", async (kind) => {
    const f = fixture(); const controller = new AbortController(); let finish: (value: unknown) => void = () => { throw new Error("대기 응답 없음"); };
    f.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = requestStoryVisionJson(f.input, controller.signal, f.dependencies); const rejected = expect(pending).rejects.toThrow();
    expect(f.request).toHaveBeenCalledOnce();
    if (kind === "revision") f.changeRevision(); else if (kind === "account-roundtrip") f.accountRoundtrip(); else controller.abort();
    finish(response()); await rejected; expect(f.request).toHaveBeenCalledOnce();
  });
  it("시작 전 인증 세대 변경과 취소는 공급자를 호출하지 않는다", async () => {
    const f = fixture(); f.accountRoundtrip(); await expect(requestStoryVisionJson(f.input, new AbortController().signal, f.dependencies)).rejects.toThrow();
    const g = fixture(); const controller = new AbortController(); controller.abort(); await expect(requestStoryVisionJson(g.input, controller.signal, g.dependencies)).rejects.toMatchObject({ name: "AbortError" });
    expect(f.request).not.toHaveBeenCalled(); expect(g.request).not.toHaveBeenCalled();
  });
  it.each([
    { choices: [{ finish_reason: "length", message: { content: "{}" } }] },
    { choices: [{ finish_reason: "stop", message: { content: "{}", refusal: "declined" } }] },
    { choices: [{ finish_reason: "stop", message: { content: "```json\n{}\n```" } }] },
    { choices: [] },
  ])("잘린·거절·비JSON 응답을 성공으로 만들지 않는다", async (raw) => {
    const f = fixture(); f.request.mockResolvedValueOnce(raw);
    await expect(requestStoryVisionJson(f.input, new AbortController().signal, f.dependencies)).rejects.toThrow();
  });
  it("공급자 실패는 재시도나 다른 유료 경로로 전환하지 않는다", async () => {
    const f = fixture(); f.request.mockRejectedValueOnce(new Error("quota fixture"));
    await expect(requestStoryVisionJson(f.input, new AbortController().signal, f.dependencies)).rejects.toThrow("quota fixture"); expect(f.request).toHaveBeenCalledOnce();
  });
  it("응답에 현재 키가 포함되어도 검토 데이터로 남기지 않는다", async () => {
    const f = fixture(); f.request.mockResolvedValueOnce(response({ text: f.route.apiKey }));
    await expect(requestStoryVisionJson(f.input, new AbortController().signal, f.dependencies)).resolves.toEqual({ text: "[redacted]" });
  });
});
