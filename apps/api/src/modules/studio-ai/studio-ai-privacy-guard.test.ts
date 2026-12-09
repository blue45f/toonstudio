import { HttpException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { buildStudioAiMessagesExchange } from "./studio-ai-exchange";
import { prepareStudioAiOpenRouterTransmission } from "./studio-ai-privacy-guard";

import type { OpenRouterPrivacySettings } from "@toonstudio/contracts/studio-ai-transmission-policy";
import type { StudioAiMessagesRequest } from "./studio-ai-messages.dto";
import type { StudioAiProviderConfig } from "./studio-ai-provider";

const privacy: OpenRouterPrivacySettings = {
  confirmed: true,
  policyVersion: "2027-01-10",
  allowedProviders: ["testprovider"],
  region: "europe",
};
const consent = { dataClass: "private" as const, openRouterPolicyVersion: "2027-01-10" };
const endpoint = "https://eu.openrouter.ai/api/v1/chat/completions";
const body = { model: "vendor/story-model:free", messages: [{ role: "user", content: "허구의 두 인물이 다시 만나는 장면" }] };

describe("Studio AI OpenRouter final transmission guard", () => {
  it("확인한 지역·하위 제공자에만 무보관·학습 금지를 고정한다", () => {
    expect(prepareStudioAiOpenRouterTransmission({
      ...body,
      provider: { data_collection: "allow", zdr: false, only: ["unreviewed"], allow_fallbacks: true, max_price: { prompt: 0 } },
      store: true,
    }, privacy, consent, endpoint)).toMatchObject({
      provider: { data_collection: "deny", zdr: true, only: ["testprovider"], allow_fallbacks: false, max_price: { prompt: 0 } },
      store: false,
      plugins: [{ id: "web", enabled: false }],
    });
  });

  it.each([
    "https://openrouter.ai/api/v1/chat/completions",
    "https://us.openrouter.ai/api/v1/chat/completions",
    "https://proxy.example/api/v1/chat/completions",
    `${endpoint}?region=europe`,
    `${endpoint}/`,
  ])("선택한 지역과 다른 실제 목적지 %s를 송신 전에 거절한다", (target) => {
    expect(() => prepareStudioAiOpenRouterTransmission(body, privacy, consent, target)).toThrow(HttpException);
  });

  it("개인정보가 포함된 거절 응답에 원문이나 탐지 상세를 싣지 않는다", () => {
    const privateText = "담당자 author@example.com";
    try {
      prepareStudioAiOpenRouterTransmission({ ...body, messages: [{ role: "user", content: privateText }] }, privacy, consent, endpoint);
      throw new Error("전송이 거절되어야 합니다.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      if (!(error instanceof HttpException)) throw error;
      expect(error.getResponse()).toMatchObject({ code: "OPENROUTER_TRANSMISSION_BLOCKED" });
      expect(JSON.stringify(error.getResponse())).not.toContain(privateText);
    }
  });

  it("Messages 대화·스키마도 최종 변환 후 검증하고 이미지 경로를 다시 막는다", () => {
    const provider: StudioAiProviderConfig = {
      id: "openrouter", label: "OpenRouter", configured: true, endpoint,
      apiKey: "fixture-only", model: "vendor/story-model:free", freePool: true, openRouterPrivacy: privacy,
    };
    const input: StudioAiMessagesRequest = {
      ...consent, max_tokens: 300,
      system: "연속성을 점검해 주세요.",
      messages: [{ role: "assistant", content: "전 장면의 내용" }, { role: "user", content: "다음 장면의 내용" }],
    };
    const request = buildStudioAiMessagesExchange(input, [provider]).request(provider);
    expect(request?.headers["X-OpenRouter-Cache"]).toBe("false");
    expect(request?.body).toMatchObject({ provider: { data_collection: "deny", zdr: true, only: ["testprovider"] }, store: false });
    expect(() => buildStudioAiMessagesExchange({
      ...input, output_config: { format: { type: "json_schema", schema: { description: "연락처 author@example.com", type: "object" } } },
    }, [provider]).request(provider)).toThrow(HttpException);
    expect(() => buildStudioAiMessagesExchange({
      ...input, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "aGVsbG8taW1hZ2U=" } }] }],
    }, [provider]).request(provider)).toThrow(HttpException);
  });
});
