import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AI_TRANSMISSION_POLICY_VERSION } from "@toonstudio/contracts/studio-ai-transmission-policy";
import { isOpenRouterConnection } from "./ai-data-transfer-policy";
import { TEST_OPENROUTER_CONNECTION, TEST_OPENROUTER_PRIVACY, TEST_PUBLIC_TRANSFER_CONSENT, setReviewedFixtureConfiguration } from "./ai-data-transfer.test-fixtures";
import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import { getUserAiSnapshot, lockUserAi, setUserAiConfiguration, userAiConnectionsForCapability, userAiTextKeyOrder } from "./user-ai-store";
import { completeUserAiTextDetailed, userAiFetch } from "./user-ai-transport";
import { resolvedUserAiRoutes, type UserAiConnection } from "./user-ai-types";

const body = { model: "vendor/text:free", messages: [{ role: "system", content: "Write a fictional scene." }, { role: "user", content: "A fox meets a dragon." }] };
const route = (patch: Partial<UserAiConnection> = {}) => {
  const result = resolvedUserAiRoutes({ ...TEST_OPENROUTER_CONNECTION, ...patch }, "text")[0];
  if (!result) throw new Error("합성 경로가 필요해요.");
  return result;
};
const config = (connection: UserAiConnection = TEST_OPENROUTER_CONNECTION) => ({ version: 1 as const, connections: [connection], assignments: { text: connection.id, image: null, inference: null, "three-d": null } });

beforeEach(() => { lockUserAi(false); resetFreeAiRuntimeBudget(); });
afterEach(() => { lockUserAi(false); resetFreeAiRuntimeBudget(); vi.unstubAllGlobals(); });

describe("OpenRouter 실제 송신 데이터 정책", () => {
  it.each(["openrouter-free", "user-funded-byok"] as const)("%s 전송 직전 보호값·수신자·보관·헤더를 강제한다", async (costPolicy) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await userAiFetch("text", "/chat/completions", { ...body, store: true, provider: { data_collection: "allow", zdr: false, only: ["unapproved"], allow_fallbacks: true, max_price: { prompt: 5, completion: 5, request: 5 } } }, {
      connection: route({ costPolicy }), ...TEST_PUBLIC_TRANSFER_CONSENT,
      headers: { "X-OpenRouter-Cache": "true", "X-OpenRouter-Preset": "unsafe", "X-OpenRouter-Plugins": "web", "X-User-Id": "hidden", Cookie: "hidden" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent).toMatchObject({ store: false, provider: { data_collection: "deny", zdr: true, only: ["synthetic-provider"], allow_fallbacks: false }, plugins: [{ id: "web", enabled: false }] });
    expect(sent.provider.max_price).toEqual(costPolicy === "openrouter-free" ? { prompt: 0, completion: 0, request: 0 } : { prompt: 5, completion: 5, request: 5 });
    const headers = new Headers(init.headers);
    expect(headers.get("X-OpenRouter-Cache")).toBe("false");
    expect([...headers.keys()].sort()).toEqual(["authorization", "content-type", "x-openrouter-cache"]);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
  });

  it.each([undefined, "unknown", "personal", "sensitive"] as const)("미승인 분류 %s는 fetch와 무료량 예약 전 차단한다", async (dataClass) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const connection = route();
    await expect(userAiFetch("text", "/chat/completions", body, { connection, dataClass, openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION })).rejects.toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getFreeAiRuntimeBudgetSnapshot(connection).requests).toBe(0);
  });

  it.each([
    { openRouterPrivacy: undefined },
    { openRouterPrivacy: { ...TEST_OPENROUTER_PRIVACY, confirmed: false } },
    { openRouterPrivacy: { ...TEST_OPENROUTER_PRIVACY, policyVersion: "old-policy" } },
    { openRouterPrivacy: { ...TEST_OPENROUTER_PRIVACY, allowedProviders: [] } },
    { baseUrl: "https://openrouter.ai./api/v1" },
    { baseUrl: "https://openrouter.ai:8443/api/v1" },
    { baseUrl: "https://eu.openrouter.ai/api/v1" },
    { baseUrl: "https://fake.openrouter.ai/api/v1" },
  ])("유료 연결에도 오래된 확인·빈 목록·잘못된 지역을 허용하지 않는다: %j", async (patch) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(userAiFetch("text", "/chat/completions", body, { connection: route({ ...patch, costPolicy: "user-funded-byok" }), ...TEST_PUBLIC_TRANSFER_CONSENT })).rejects.toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("공식 유럽 주소와 확인한 지역이 같을 때만 그 주소로 전송한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetchMock);
    await userAiFetch("text", "/chat/completions", body, { connection: route({ baseUrl: "https://eu.openrouter.ai/api/v1", openRouterPrivacy: { ...TEST_OPENROUTER_PRIVACY, region: "europe" } }), ...TEST_PUBLIC_TRANSFER_CONSENT });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://eu.openrouter.ai/api/v1/chat/completions");
    expect(isOpenRouterConnection("https://OPENROUTER.AI./api/v1")).toBe(true);
  });

  it.each([
    { ...body, messages: [{ role: "system", content: "Contact me at private@example.com" }] },
    { ...body, messages: [{ role: "user", content: "synthetic-transport-key" }] },
    { ...body, messages: [{ role: "user", content: "password: example-password" }] },
    { ...body, plugins: [{ id: "web" }] },
    { ...body, tools: [{ type: "function" }] },
    { ...body, preset: "unsafe" },
    { ...body, messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://example.com/asset.png" } }] }] },
  ])("본문·system·도구의 금지 데이터는 직접 호출에서도 차단한다: %j", async (request) => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(userAiFetch("text", "/chat/completions", request, { connection: route(), ...TEST_PUBLIC_TRANSFER_CONSENT })).rejects.toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("본문 없는 키 진단은 미확인 연결에서도 허용하지만 생성 동의로 저장하지 않는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetchMock);
    await userAiFetch("text", "/key", undefined, { connection: route({ openRouterPrivacy: undefined }) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getUserAiSnapshot().configuration.connections).toHaveLength(0);
  });

  it("DOM 없는 실행은 내용을 자동 분류하거나 전송하지 않는다", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(completeUserAiTextDetailed("full system", "full user", undefined, { connections: [route()] })).rejects.toMatchObject({ code: "privacy-blocked" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 429, 500])("선택한 OpenRouter 경로가 %i여도 다른 키·제공자로 재전송하지 않는다", async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status })); vi.stubGlobal("fetch", fetchMock);
    const fallback = route({ id: "fallback", baseUrl: "https://api.groq.com/openai/v1", costPolicy: "provider-free-tier", textModel: "test-model" });
    await expect(completeUserAiTextDetailed("system", "user", undefined, { connections: [route(), fallback], ...TEST_PUBLIC_TRANSFER_CONSENT })).rejects.toMatchObject({ code: "privacy-blocked", status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("키 저장과 수동 경로의 확인 격리", () => {
  it("신규·기존 비용확인만으로 데이터 처리 확인을 생성하지 않는다", () => {
    setUserAiConfiguration(config());
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[0]?.openRouterPrivacy).toBeUndefined();
    setReviewedFixtureConfiguration(config());
    expect(userAiConnectionsForCapability("text")).toHaveLength(1);
  });

  it.each(["key", "url", "providers"] as const)("직렬화된 설정의 %s가 바뀌면 기존 확인을 취소한다", (change) => {
    setReviewedFixtureConfiguration(config());
    const current = structuredClone(getUserAiSnapshot().configuration);
    current.connections = current.connections.map((connection) => ({ ...connection,
      ...(change === "url" ? { baseUrl: "https://eu.openrouter.ai/api/v1" } : {}),
      apiKeys: connection.apiKeys?.map((key) => ({ ...key,
        ...(change === "key" ? { apiKey: "rotated-synthetic-key" } : {}),
        ...(change === "providers" ? { openRouterPrivacy: { ...TEST_OPENROUTER_PRIVACY, allowedProviders: ["different-provider"] } } : {}),
      })),
    }));
    setUserAiConfiguration(current);
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[0]?.openRouterPrivacy).toBeUndefined();
  });

  it("확인되지 않은 수동 고정 키가 운영 AI 자동 fallback으로 바뀌지 않는다", () => {
    setUserAiConfiguration({ ...config(), routing: { mode: "manual", allowPaidFallback: false, managedPoolPriority: 50, serverProviderOrder: [] } });
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    expect(userAiTextKeyOrder()).toBe("fixed");
  });

  it("추가한 회전 키는 기존 키의 확인을 복사해도 자동 활성화되지 않는다", () => {
    setReviewedFixtureConfiguration(config());
    const current = structuredClone(getUserAiSnapshot().configuration);
    current.connections = current.connections.map((connection) => ({ ...connection,
      apiKeys: [...(connection.apiKeys ?? []), { id: "key-2", label: "New key", apiKey: "new-synthetic-key", enabled: true, priority: 200, openRouterFreeBillingConfirmed: true, openRouterPrivacy: TEST_OPENROUTER_PRIVACY }],
    }));
    setUserAiConfiguration(current);
    expect(userAiConnectionsForCapability("text").map((connection) => connection.apiKeyProfileId)).toEqual(["key-1"]);
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[1]?.openRouterPrivacy).toBeUndefined();
  });
});
