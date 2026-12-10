import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceAiRecommendationRequest } from "@toonstudio/contracts/creator-marketplace-ai-recommendation";
import { requestMarketAiRecommendations } from "./market-ai-recommendation-client";

const mocks = vi.hoisted(() => ({ post: vi.fn(), toApiError: vi.fn(async (_error: unknown, message: string) => new Error(message)) }));
vi.mock("@/platform/api", () => ({ api: { post: mocks.post }, toApiError: mocks.toApiError }));

const operationId = "11111111-1111-4111-8111-111111111111";
const input: CreatorMarketplaceAiRecommendationRequest = {
  brief: "수채화로 그린 학교 배경", dataClass: "private", transmissionConfirmed: true, filters: { containsAi: false },
};
const result = { source: "ai", candidateCount: 1, provider: "groq", model: "test-model", items: [
  { id: operationId, name: "학교", kind: "asset", reason: "학교 장면에 어울려요." },
] };

beforeEach(() => { mocks.post.mockReset().mockResolvedValue(result); mocks.toApiError.mockClear(); });

describe("명시적 AI 추천 전송 클라이언트", () => {
  it("기존 세션·CSRF API 클라이언트로 제한 시간과 요청 키를 전달하고 재생은 끈다", async () => {
    const signal = new AbortController().signal;
    expect(await requestMarketAiRecommendations(input, operationId, signal)).toEqual(result);
    expect(mocks.post).toHaveBeenCalledOnce();
    expect(mocks.post).toHaveBeenCalledWith("/creator/marketplace/resources/recommendations", input, {
      signal, headers: { "Idempotency-Key": operationId }, timeout: 35_000, totalTimeout: 35_000, retry: 0,
    });
  });

  it("추가 원고·후보 ID를 붙인 요청은 브라우저에서도 전송 전에 거절한다", async () => {
    const unsafe = { ...input, manuscript: "저장 원고", candidateIds: [operationId] };
    await expect(requestMarketAiRecommendations(unsafe, operationId, new AbortController().signal)).rejects.toThrow();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it.each([
    { ...result, source: "heuristic" }, { ...result, candidateCount: 21 },
    { ...result, items: [{ ...result.items[0], href: "https://external.example" }] },
    { ...result, items: [result.items[0], result.items[0]] },
  ])("응답 계약 밖 결과를 표시하지 않는다", async (response) => {
    mocks.post.mockResolvedValueOnce(response);
    await expect(requestMarketAiRecommendations(input, operationId, new AbortController().signal)).rejects.toThrow();
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it("시간 초과·제공자 오류 후 자동 재요청을 하지 않는다", async () => {
    mocks.post.mockRejectedValueOnce(new Error("opaque network result"));
    await expect(requestMarketAiRecommendations(input, operationId, new AbortController().signal)).rejects.toThrow("일반 검색 결과");
    expect(mocks.post).toHaveBeenCalledOnce();
  });
});
