import { AI_TRANSMISSION_POLICY_VERSION } from "@toonstudio/contracts/studio-ai-transmission-policy";
import { describe, expect, it, vi } from "vitest";

import { StudioOpenAiCreativeAssistRequestSchema } from "./studio-openai-creative-assist.dto";
import { StudioOpenAiCreativeAssistService } from "./studio-openai-creative-assist.service";

// 실제 입력 스키마와 서비스·라우터를 함께 실행한다. 계정 설정과 마지막 HTTP 전송만 대체한다.
const input = { mode: "dialogue-polish", inputText: "우산을 들고 정류장에서 다시 만나자.", allowZeroBillCascade: true } as const;
const env = {
  ANTHROPIC_API_KEY: "fixture-ordinary",
  STUDIO_AI_FREE_GROQ_API_KEY: "fixture-groq",
  STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
  STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
  OPENAI_API_KEY: "fixture-openai",
  STUDIO_AI_FREE_OPENAI_CONFIRMED: "true",
  GEMINI_API_KEY: "fixture-gemini",
  STUDIO_AI_FREE_GEMINI_CONFIRMED: "true",
  STUDIO_AI_FREE_OPENROUTER_API_KEY: "fixture-router",
  STUDIO_AI_FREE_OPENROUTER_CONFIRMED: "true",
  STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED: "true",
  STUDIO_AI_OPENROUTER_POLICY_VERSION: AI_TRANSMISSION_POLICY_VERSION,
  STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS: "testprovider",
};

describe("무료 창작 도우미 원고와 과금 보호", () => {
  it.each([undefined, "unknown", "private", "personal", "sensitive"] as const)(
    "분류가 %s이면 운영 키와 무료 계정이 있어도 외부에 보내지 않는다",
    async (dataClass) => {
      const service = new StudioOpenAiCreativeAssistService();
      const fetchImpl = vi.fn<typeof fetch>();
      const body = StudioOpenAiCreativeAssistRequestSchema.parse({
        ...input, ...(dataClass === undefined ? {} : { dataClass }),
      });
      const result = await service.assist("user:writer", body, { env, fetchImpl });
      expect(result).toMatchObject({ providerTier: "local-fallback", costGuaranteedZeroUsd: 0, paidBillingBlocked: true });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(service.freeQuotaStatus(env).providers.every((provider) => provider.usedRequests === 0)).toBe(true);
    },
  );

  it("공개 원고에도 개인정보가 남으면 외부 전송을 막고 인증정보는 결과에도 남기지 않는다", async () => {
    const service = new StudioOpenAiCreativeAssistService();
    const fetchImpl = vi.fn<typeof fetch>();
    const body = { ...input, dataClass: "public" } as const;
    const result = await service.assistWithZeroBillCascade("user:writer", {
      ...body, projectTitle: "작가 author@example.test",
    }, { env, fetchImpl });
    expect(result).toMatchObject({ providerTier: "local-fallback", privacy: { piiRedactedCount: 1 } });
    expect(JSON.stringify(result)).not.toContain("author@example.test");
    await expect(service.assistWithZeroBillCascade("user:writer", {
      ...body, genreOrTone: "password=fixture-only",
    }, { env, fetchImpl })).rejects.toMatchObject({ response: { code: "FREE_AI_SENSITIVE_INPUT" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([402, 429])("공개 원고의 무료 계정이 %i를 반환하면 학습·미동의·유료 경로로 전환하지 않는다", async (status) => {
    const service = new StudioOpenAiCreativeAssistService();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status }));
    const body = StudioOpenAiCreativeAssistRequestSchema.parse({ ...input, dataClass: "public" });
    const nowMs = Date.UTC(2026, 11, 13, 8);
    expect(service.freeQuotaStatus(env, nowMs).summary.activePriorityOrder).toEqual(["groq-free", "local-zero-cost-fallback"]);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await service.assistWithZeroBillCascade("user:writer", body, { env, fetchImpl, nowMs });
      expect(result).toMatchObject({ providerTier: "local-fallback", costGuaranteedZeroUsd: 0, paidBillingBlocked: true });
      expect(result.attempts).toEqual(expect.arrayContaining([
        expect.objectContaining({ providerId: "gemini-free", reason: "training_consent_required" }),
        expect.objectContaining({ providerId: "openai-free-share", reason: "training_consent_required" }),
        expect.objectContaining({ providerId: "openrouter-free", reason: "openrouter_transmission_consent_required" }),
      ]));
      expect(JSON.stringify(result)).not.toContain("fixture-");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(service.freeQuotaStatus(env, nowMs).summary.activeCloudCount).toBe(0);
  });

  it("공개 확인과 별도로 무료 계정·OpenRouter 정책 동의·0원 상한을 모두 확인한다", async () => {
    const service = new StudioOpenAiCreativeAssistService();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 402 }));
    const body = { ...input, dataClass: "public", openRouterPolicyVersion: AI_TRANSMISSION_POLICY_VERSION } as const;
    const accounts = { ...env, STUDIO_AI_FREE_GROQ_CONFIRMED: "false" };
    await service.assistWithZeroBillCascade("user:writer", body, {
      env: { ...accounts, STUDIO_AI_FREE_OPENROUTER_CONFIRMED: "false" }, fetchImpl,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    const result = await service.assistWithZeroBillCascade("user:writer", body, { env: accounts, fetchImpl });
    expect(result.providerTier).toBe("local-fallback");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toMatchObject({
      provider: { allow_fallbacks: false, data_collection: "deny", zdr: true, only: ["testprovider"],
        max_price: { prompt: 0, completion: 0, request: 0 } },
    });
  });
});
