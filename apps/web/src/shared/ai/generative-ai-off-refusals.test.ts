/**
 * 꺼서 막힌 요청이 작가의 키를 실패·일시 정지로 만들지 않고, 이유를 바르게 말하는지 본다.
 * 실제 클라이언트를 그대로 쓰고 맨 아래 네트워크만 가짜로 바꾼다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { setReviewedFixtureConfiguration, TEST_OPENROUTER_CONNECTION } from "./ai-data-transfer.test-fixtures";
import { managedAssistRoute } from "./assist/assist-route";
import { assistCreate, assistParse } from "./assist/assist-transport";
import { getAssistUsageSnapshot, resetAssistUsage } from "./assist/assist-usage-meter";
import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import { callGeminiNativeGenerateContent } from "./gemini-native-client";
import { auditManuscriptFileWithGemini, runGeminiGroundedFactCheck, uploadGeminiTempFile } from "./gemini-native-tools-files";
import { guardGenerativeAiRequests } from "./generative-ai-request-guard";
import { generativeAiOffMessage, setGenerativeAiOn } from "./generative-ai-switch";
import { completeWithUserTextKey } from "./unified-ai-settings";
import { probeUserAiConnection } from "./user-ai-connection-probe";
import { getUserAiSnapshot, lockUserAi, setUserAiConfiguration } from "./user-ai-store";
import { completeUserAiTextDetailed, userAiFetch, userAiLegacyForm, userAiLegacyJson } from "./user-ai-transport";
import { EMPTY_AI_CONNECTION, type UserAiConnection } from "./user-ai-types";

const network = vi.fn<typeof fetch>();
const groq: UserAiConnection = {
  ...EMPTY_AI_CONNECTION, id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: "groq-key",
  textModel: "text-model", costPolicy: "provider-free-tier", apiKeys: undefined, models: undefined,
};
const openai: UserAiConnection = { ...groq, id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", apiKey: "openai-key", textModel: "gpt-4.1-mini", imageModel: "gpt-image-1", costPolicy: "user-funded-byok", paidAutoUse: true };
const gemini: UserAiConnection = { ...groq, id: "gemini", label: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", apiKey: "gemini-key", textModel: "gemini-2.5-flash" };
const claude: UserAiConnection = { ...openai, imageModel: "", id: "claude", label: "Claude", baseUrl: "https://api.anthropic.com", apiKey: "claude-key", textModel: "claude-sonnet-5-5", costPolicy: "user-funded-byok" };

function connect(...connections: UserAiConnection[]) {
  const configuration = {
    version: 1 as const, connections,
    assignments: { text: connections[0]?.id ?? null, image: connections.find((connection) => connection.imageModel)?.id ?? null, inference: null, "three-d": null },
    routing: { mode: "automatic" as const, allowPaidFallback: true, preferPaidKeys: true, managedPoolPriority: 50, serverProviderOrder: [], paidAutoUsePerKey: false },
  };
  if (connections.some((connection) => connection.openRouterPrivacy)) setReviewedFixtureConfiguration(configuration);
  else setUserAiConfiguration(configuration);
}
/** 신호가 울려야 끝나는 요청. */
function waitForAbort() {
  network.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => { reject(init.signal?.reason); });
  }));
}
const chat = { messages: [{ role: "user", content: "다음 장면" }] };
const turnedOff = { code: "turned-off", message: "" };

beforeEach(() => {
  turnedOff.message = generativeAiOffMessage();
  network.mockReset().mockImplementation(async () => Response.json({ data: [{ id: "text-model" }] }));
  vi.stubGlobal("location", new URL("https://www.toonstudio.cloud/studio"));
  vi.stubGlobal("fetch", guardGenerativeAiRequests(network));
  resetFreeAiRuntimeBudget(); resetAssistUsage();
});
afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); lockUserAi(false); resetFreeAiRuntimeBudget(); resetAssistUsage(); });

describe("꺼 둔 채로 부르면", () => {
  it("작가의 키를 쓰는 글·이미지 요청은 하나도 나가지 않고 키의 사용량과 상태도 그대로다", async () => {
    connect(groq, gemini, openai); const before = [groq, gemini].map((connection) => getFreeAiRuntimeBudgetSnapshot(connection));
    setGenerativeAiOn(false);
    await expect(userAiFetch("text", "/chat/completions", chat)).rejects.toMatchObject(turnedOff);
    await expect(completeUserAiTextDetailed("지시", "다음 장면")).rejects.toMatchObject(turnedOff);
    await expect(userAiLegacyJson("text", chat)).rejects.toMatchObject(turnedOff);
    await expect(userAiLegacyJson("image", { prompt: "배경" })).rejects.toMatchObject(turnedOff);
    await expect(userAiLegacyForm(new FormData())).rejects.toMatchObject(turnedOff);
    expect(await completeWithUserTextKey("지시", "다음 장면")).toMatchObject({ ok: false, code: "turned-off", error: turnedOff.message });
    expect(network).not.toHaveBeenCalled();
    expect([groq, gemini].map((connection) => getFreeAiRuntimeBudgetSnapshot(connection))).toEqual(before);
  });

  it("OpenRouter 키도 전송 동의를 묻기 전에 멈추고, 전송 조건 문제로 말하지 않는다", async () => {
    connect(TEST_OPENROUTER_CONNECTION); setGenerativeAiOn(false);
    await expect(completeUserAiTextDetailed("지시", "다음 장면")).rejects.toMatchObject(turnedOff);
    expect(network).not.toHaveBeenCalled();
  });

  it("Claude 키로 부르는 보조 기능도 나가지 않고 사용량에 세지 않는다", async () => {
    connect(claude); setGenerativeAiOn(false);
    const route = { apiKey: "claude-key", revision: getUserAiSnapshot().revision };
    const params = { model: "claude-sonnet-5-5", max_tokens: 100, messages: [{ role: "user" as const, content: "안녕" }] };
    await expect(assistCreate(route, params)).rejects.toMatchObject(turnedOff);
    await expect(assistParse(route, params, z.object({ a: z.string() }))).rejects.toMatchObject(turnedOff);
    await expect(completeUserAiTextDetailed("지시", "다음 장면")).rejects.toMatchObject(turnedOff);
    expect(network).not.toHaveBeenCalled();
    expect(getAssistUsageSnapshot()).toMatchObject({ requests: 0, unconfirmedRequests: 0, pendingUsd: 0 });
  });

  it("키 없이 쓰는 ToonStudio AI도 나가지 않고 로그인이나 한도 문제로 말하지 않는다", async () => {
    connect(); setGenerativeAiOn(false);
    await expect(assistCreate(managedAssistRoute(), { model: "claude-sonnet-5-5", max_tokens: 100, messages: [{ role: "user", content: "안녕" }] })).rejects.toMatchObject(turnedOff);
    expect(network.mock.calls.filter(([input, init]) => (init?.method ?? (input instanceof Request ? input.method : "GET")) !== "GET")).toEqual([]);
  });

  it("Gemini를 바로 부르는 검수·조사·업로드도 나가지 않고 연결 실패로 말하지 않는다", async () => {
    setGenerativeAiOn(false);
    const file = new File(["%PDF"], "a.pdf", { type: "application/pdf" });
    const outcomes = [
      await callGeminiNativeGenerateContent({ connection: gemini, parts: [{ text: "검수" }] }),
      await runGeminiGroundedFactCheck({ connection: gemini, topic: "조선 복식", eraOrGenre: "joseon-historical" }),
      await uploadGeminiTempFile({ connection: gemini, file }),
      await auditManuscriptFileWithGemini({ connection: gemini, file }),
    ];
    for (const outcome of outcomes) expect(outcome).toMatchObject({ ok: false, status: "turned-off", errorKo: turnedOff.message });
    expect(network).not.toHaveBeenCalled(); expect(getFreeAiRuntimeBudgetSnapshot(gemini).blockedReason).toBeNull();
  });

  it("키가 맞는지 보는 확인과 모델 목록은 꺼도 된다", async () => {
    connect(groq); setGenerativeAiOn(false);
    expect(await probeUserAiConnection(groq)).toEqual({ status: "ok", modelCount: 1 });
    expect((await userAiFetch("text", "/models")).status).toBe(200); expect(network).toHaveBeenCalledTimes(2);
  });
});

describe("답을 기다리는 중에 끄면", () => {
  it("다음 키로 넘기지 않고, 끊긴 키를 쉬게 하지도 않는다", async () => {
    connect(groq, gemini); waitForAbort();
    const waiting = expect(completeUserAiTextDetailed("지시", "다음 장면")).rejects.toMatchObject(turnedOff);
    await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
    setGenerativeAiOn(false); await waiting;
    expect(network).toHaveBeenCalledOnce();
    for (const connection of [groq, gemini]) expect(getFreeAiRuntimeBudgetSnapshot(connection).blockedReason).toBeNull();
  });

  it("Claude 요청은 이미 처리됐을 수 있으니 확인되지 않은 요청으로 센다", async () => {
    connect(claude); waitForAbort();
    const waiting = expect(completeUserAiTextDetailed("지시", "다음 장면")).rejects.toMatchObject(turnedOff);
    await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
    setGenerativeAiOn(false); await waiting;
    expect(getAssistUsageSnapshot().unconfirmedRequests).toBe(1);
  });
});
