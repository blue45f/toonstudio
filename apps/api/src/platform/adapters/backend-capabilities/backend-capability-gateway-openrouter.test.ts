import "reflect-metadata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BackendCapabilityGatewayEnvelopeSchema } from "./backend-capability-gateway-contract";
import { BackendCapabilityGatewayExecutor } from "./backend-capability-gateway-executor";
import { resolveBackendCapabilityPolicy } from "./backend-capability-policy";

const policy = resolveBackendCapabilityPolicy({
  NODE_ENV: "test",
  BACKEND_DISTRIBUTION_ENABLED: "true",
  BACKEND_WEBHOOK_PROVIDER_ORDER: "cloudflare",
  BACKEND_CLOUDFLARE_ENABLED: "true",
  BACKEND_CLOUDFLARE_BASE_URL: "https://gateway.example",
  BACKEND_CLOUDFLARE_AUTH_TOKEN: "fixture-auth-token-at-least-thirty-two-characters",
  BACKEND_CLOUDFLARE_DAILY_REQUEST_BUDGET: "100",
  BACKEND_CLOUDFLARE_DAILY_COST_BUDGET: "1000",
  BACKEND_CLOUDFLARE_MAX_EXECUTION_MS: "30000",
  BACKEND_CLOUDFLARE_MAX_PAYLOAD_BYTES: "1048576",
  BACKEND_CLOUDFLARE_MAX_RESPONSE_BYTES: "1048576",
  BACKEND_CLOUDFLARE_MAX_CONCURRENCY: "1",
});

function command(overrides: Record<string, unknown> = {}) {
  return BackendCapabilityGatewayEnvelopeSchema.parse({
    version: "toonstudio.backend-capability.v1", provider: "cloudflare", tenantId: "fixture-tenant",
    capability: "async-job", workload: "webhook", idempotencyKey: "gateway-privacy-operation-0001", idempotent: true,
    createdAt: "2026-12-09T00:00:00.000Z", nonce: "00000000-0000-4000-8000-000000000001",
    requirements: { fidelity: "exact", allowDegraded: false, latency: "tolerant" },
    execution: { estimatedCostUnits: 2, estimatedDurationMs: 30_000, durability: "best-effort" },
    payload: {
      operation: "studio-ai-chat", capability: "studio-ai-chat", tenant: "fixture-tenant", provider: "zai",
      modelHint: "glm-5.1", temperature: 0.5, maxTokens: 300, responseFormat: "text", task: "composition",
      system: "허구의 장면 구도를 제안하세요.", user: "주인공이 달빛 아래 다시 만난다.", anonymousUserId: null,
      requestKey: "studio-privacy-operation-0001", dataClass: "private", openRouterPolicyVersion: "2027-01-10",
      ...overrides,
    },
  });
}

describe("backend gateway OpenRouter transmission boundary", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("STUDIO_AI_FREE_POOL_ENABLED", "false");
    vi.stubEnv("STUDIO_AI_PROVIDER_ORDER", "zai,openrouter,deepseek");
    vi.stubEnv("ZAI_API_KEY", "fixture-zai");
    vi.stubEnv("DEEPSEEK_API_KEY", "fixture-deepseek");
    vi.stubEnv("OPENROUTER_API_KEY", "fixture-openrouter");
    vi.stubEnv("OPENROUTER_MODEL", "vendor/story-model:free");
    vi.stubEnv("STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED", "true");
    vi.stubEnv("STUDIO_AI_OPENROUTER_POLICY_VERSION", "2027-01-10");
    vi.stubEnv("STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS", "testprovider");
    vi.stubEnv("STUDIO_AI_OPENROUTER_REGION", "europe");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("분산 게이트웨이의 대체 경로에도 지역·무보관·캐시 차단을 강제한다", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: 1113 } }, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ model: "vendor/story-model:free", choices: [{ message: { content: "완료" } }] }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new BackendCapabilityGatewayExecutor(policy).execute(command(), "cloudflare");
    expect(result).toMatchObject({ outcome: "completed", result: { provider: "openrouter" } });
    expect(result.result).not.toHaveProperty("requestId");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://eu.openrouter.ai/api/v1/chat/completions");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("X-OpenRouter-Cache")).toBe("false");
    expect(JSON.parse(String(init?.body))).toMatchObject({ provider: { data_collection: "deny", zdr: true, only: ["testprovider"], allow_fallbacks: false }, store: false });
    expect(JSON.parse(String(init?.body))).not.toHaveProperty("thinking");
  });

  it("OpenRouter가 원문을 거절하면 그 뒤의 공급자에도 재전송하지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: { code: 1113 } }, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new BackendCapabilityGatewayExecutor(policy).execute(command({ user: "담당자 author@example.com" }), "cloudflare");
    expect(result).toMatchObject({ outcome: "rejected", retryable: false, errorCode: "OPENROUTER_TRANSMISSION_BLOCKED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("openrouter");
    expect(JSON.stringify(result)).not.toContain("author@example.com");
  });
});
