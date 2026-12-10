// @vitest-environment node
import "reflect-metadata";

import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { StudioAiTextFacade, type StudioAiTextRequest } from "./studio-ai-text.facade";
import type { StudioAiService } from "./studio-ai.service";
import { StudioAiChatSchema } from "./studio-ai.dto";
import { parseStudioAiIdempotencyKey } from "./studio-ai-idempotency";
import { assertStudioAiChatTransmissionConsent, resolveStudioAiChatTransmissionProviders } from "./studio-ai-gateway-transmission";

vi.mock("./studio-ai.service", () => ({ StudioAiService: class {} }));

function fixture() {
  const complete = vi.fn<StudioAiService["complete"]>();
  const facade = new StudioAiTextFacade({ complete });
  const request: StudioAiTextRequest = {
    userId: "creator", operationId: "market-recommendation:11111111-1111-4111-8111-111111111111",
    system: "제작용 공개 후보 선택", user: "명시적으로 입력한 설명", dataClass: "private",
    signal: new AbortController().signal,
  };
  return { complete, facade, request };
}

describe("기존 StudioAiService 정책을 사용하는 좁은 텍스트 facade", () => {
  it("사용자 크레딧 상한 0·학습 제공자 금지·명시적 분류·동일 취소 신호를 그대로 전달한다", async () => {
    const { complete, facade, request } = fixture();
    complete.mockResolvedValue({ content: "응답", provider: "groq", model: "test-model", usage: { totalTokens: 12 } });
    expect(await facade.complete(request)).toEqual({ content: "응답", provider: "groq", model: "test-model" });
    expect(complete).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith("creator", {
      task: "assistant", promptVersion: 1, system: request.system, user: request.user,
      dataClass: "private", maxCredits: 0, allowTrainingProviders: false,
    }, request.operationId, request.signal);
    expect(complete.mock.calls[0]?.[1]).not.toHaveProperty("openRouterPolicyVersion");
    expect(complete.mock.calls[0]?.[1]).not.toHaveProperty("provider");
  });

  it("기존 제공자·원장·예산 거부를 대체하거나 재시도하지 않는다", async () => {
    const { complete, facade, request } = fixture();
    const rejection = new ServiceUnavailableException({ code: "FREE_AI_CREDIT_GUARD_UNAVAILABLE" });
    complete.mockRejectedValue(rejection);
    await expect(facade.complete(request)).rejects.toBe(rejection);
    expect(complete).toHaveBeenCalledOnce();
  });

  it("실제 Chat DTO·요청 키·전송 동의·제공자 선택 검사를 통과하는 관리형 경로를 만든다", async () => {
    const { complete, facade, request } = fixture();
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("external_inference_forbidden"));
    try {
      complete.mockImplementation(async (_userId, input, operationId) => {
        const parsed = StudioAiChatSchema.parse(input);
        expect(parseStudioAiIdempotencyKey(operationId)).toBe(request.operationId);
        expect(() => assertStudioAiChatTransmissionConsent(parsed)).not.toThrow();
        // 환경이나 secret을 읽지 않고, 존재하지 않는 테스트용 설정으로 순수 선택 함수만 실행한다.
        const providers = resolveStudioAiChatTransmissionProviders(parsed, false, {
          STUDIO_AI_FREE_POOL_ENABLED: "true", STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
          STUDIO_AI_FREE_GROQ_API_KEY: "fixture-only-not-a-provider-credential",
        });
        expect(providers.map((provider) => provider.id)).toEqual(["groq"]);
        expect(resolveStudioAiChatTransmissionProviders(parsed, false, {})).toEqual([]);
        expect(() => assertStudioAiChatTransmissionConsent({ ...parsed, provider: "openrouter" })).toThrow();
        return { content: "응답", provider: "groq", model: "test-model", usage: {} };
      });
      await expect(facade.complete(request)).resolves.toMatchObject({ provider: "groq" });
      expect(complete).toHaveBeenCalledOnce();
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
});
