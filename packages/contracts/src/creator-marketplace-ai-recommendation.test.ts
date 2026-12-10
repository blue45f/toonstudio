import { describe, expect, it } from "vitest";

import {
  CreatorMarketplaceAiRecommendationRequestSchema,
  CreatorMarketplaceAiRecommendationResponseSchema,
  CreatorMarketplaceAiReasonSchema,
} from "./creator-marketplace-ai-recommendation";

const request = { brief: "학교 장면에 쓸 수채화 배경", filters: {}, dataClass: "private", transmissionConfirmed: true };
const id = "11111111-1111-4111-8111-111111111111";
const item = { id, name: "학교", kind: "asset", reason: "학교 장면의 분위기를 잡는 데 어울려요." };

describe("마켓 AI 추천의 명시적 전송 계약", () => {
  it("500자 설명과 공개 필터를 받되 데이터 분류를 자동으로 정하지 않는다", () => {
    expect(CreatorMarketplaceAiRecommendationRequestSchema.parse({ ...request, brief: "가".repeat(500) }).brief).toHaveLength(500);
    expect(CreatorMarketplaceAiRecommendationRequestSchema.safeParse({ ...request, dataClass: undefined }).success).toBe(false);
    const result = CreatorMarketplaceAiRecommendationRequestSchema.parse({ ...request,
      filters: { search: "학교", tag: "배경", kind: "asset", license: "cc0-1.0", publisher: id,
        containsAi: false, commercial: true, engine: "canvas2d", origin: "permissive" },
    });
    expect(result.filters).toMatchObject({ containsAi: false, commercial: true, engine: "canvas2d" });
  });

  it.each([
    { brief: "가".repeat(501) }, { brief: "   " }, { dataClass: "unknown" }, { dataClass: "personal" },
    { dataClass: "sensitive" }, { transmissionConfirmed: false }, { transmissionConfirmed: undefined },
    { candidateIds: [id] }, { manuscript: "저장 원고" }, { apiKey: "caller-value" }, { maxCredits: 1 },
    { model: "caller-model" }, { provider: "openrouter" }, { filters: { hideAcquired: true } },
    { filters: { containsAi: "false" } }, { filters: { cursor: "caller-cursor" } },
  ])("동의·크기·서버 권한 경계 밖 입력을 거부한다: %j", (patch) => {
    expect(CreatorMarketplaceAiRecommendationRequestSchema.safeParse({ ...request, ...patch }).success).toBe(false);
  });

  it.each(["<a>이동</a>", "https://external.example", "[설명](링크)", "줄\n바꿈", "`코드`", "javascript:alert(1)"])(
    "추천 사유에 링크나 마크업을 허용하지 않는다: %s", (reason) => {
      expect(CreatorMarketplaceAiReasonSchema.safeParse(reason).success).toBe(false);
    },
  );

  it("실제 AI 응답만 표시하고 후보 수·중복·최대 5개를 검증한다", () => {
    const response = { source: "ai", candidateCount: 1, provider: "groq", model: "model", items: [item] };
    expect(CreatorMarketplaceAiRecommendationResponseSchema.parse(response).items).toHaveLength(1);
    for (const patch of [
      { source: "heuristic" }, { candidateCount: 21 }, { candidateCount: 0 },
      { items: [item, item] }, { items: Array.from({ length: 6 }, () => item) },
      { items: [{ ...item, href: "https://external.example" }] },
    ]) expect(CreatorMarketplaceAiRecommendationResponseSchema.safeParse({ ...response, ...patch }).success).toBe(false);
  });
});
