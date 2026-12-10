// @vitest-environment node
import "reflect-metadata";

import type { Server } from "node:http";
import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { CreatorMarketplaceResourceListPageSchema, type CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import type { CreatorMarketplaceAiRecommendationRequest } from "@toonstudio/contracts/creator-marketplace-ai-recommendation";

import { configureCors } from "../../config/cors";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { signSession } from "../../server/session";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { StudioAiTextFacade } from "../studio-ai/studio-ai-text.facade";
import { CreatorMarketplaceService } from "./creator-marketplace.service";
import { CreatorMarketplaceResourceListQuerySchema } from "./creator-marketplace.dto";
import { CreatorMarketplaceAiRecommendationController } from "./creator-marketplace-ai-recommendation.controller";
import { CreatorMarketplaceAiRecommendationService } from "./creator-marketplace-ai-recommendation.service";

vi.mock("../../server/user-lifecycle", () => ({
  isSessionAllowed: vi.fn(async (id: string, version: number) => ["creator", "other"].includes(id) && version === 1),
}));
vi.mock("./creator-marketplace.service", () => ({ CreatorMarketplaceService: class {} }));
vi.mock("../studio-ai/studio-ai-text.facade", () => ({ StudioAiTextFacade: class {} }));

const fixtureAuthorId = "11111111-1111-4111-8111-111111111111";
const candidate: CreatorMarketplaceResourceRecord = {
  schemaVersion: 1, packageId: "fixture/school-background", name: "공개 학교 배경", description: "테스트 공개 소재",
  kind: "asset", resourceVersion: "1.0.0", minimumStudioVersion: "0.1.0", tags: ["학교", "따뜻함"],
  license: "cc0-1.0", attributionText: "", containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true }, compatibility: { engines: ["canvas2d"] },
  entries: [{ id: "fixture/main", kind: "asset", name: "학교", delivery: {
    mode: "builtin-ref", runtimeRef: "studio-asset:sample-v1", byteSize: 0, sha256: "a".repeat(64),
  } }],
  id: "33333333-3333-4333-8333-333333333333", manifestHash: "b".repeat(64), manifestByteSize: 512,
  publisher: { id: fixtureAuthorId, name: "공개 제작자", avatar: null },
  createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z", isOwner: false, access: "free",
};
const list = vi.fn<CreatorMarketplaceService["list"]>();
const complete = vi.fn<StudioAiTextFacade["complete"]>();
const origin = "https://market-ai-app.example.test";
const operationId = "22222222-2222-4222-8222-222222222222";
const input: CreatorMarketplaceAiRecommendationRequest = {
  brief: "웹툰 배경에 쓸 소재", dataClass: "public", transmissionConfirmed: true, filters: {},
};

@Module({
  controllers: [CreatorMarketplaceAiRecommendationController],
  providers: [CreatorMarketplaceAiRecommendationService,
    { provide: CreatorMarketplaceService, useValue: { list } },
    { provide: StudioAiTextFacade, useValue: { complete } },
  ],
})
class MarketAiTransportTestModule {}

describe("마켓 AI 추천 실제 HTTP 세션·CSRF·전송 계약", () => {
  let app: INestApplication;
  let url: string;
  const headers = (extra: Record<string, string> = {}) => ({
    Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("creator", 1)}`,
    Origin: origin, "content-type": "application/json", "Idempotency-Key": operationId,
    [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE, ...extra,
  });

  beforeAll(async () => {
    // 운영 secret을 읽거나 사용하지 않는, 이 테스트에서만 만든 서명 재료다.
    vi.stubEnv("AUTH_SESSION_SECRET", "market-ai-http-test-only-signing-material-0000000000");
    app = await NestFactory.create(MarketAiTransportTestModule, { logger: false, bodyParser: false });
    const environment = { NODE_ENV: "production", API_CORS_ALLOWED_ORIGINS: origin };
    configureCors(app, environment);
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware(environment));
    app.use(json({ limit: "16kb" }));
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer<Server>().address();
    if (!address || typeof address === "string") throw new Error("local_http_address_missing");
    url = `http://127.0.0.1:${address.port}/api/creator/marketplace/resources/recommendations`;
  });
  afterAll(async () => { await app.close(); vi.unstubAllEnvs(); });
  beforeEach(() => {
    list.mockReset().mockImplementation(async (query) => {
      CreatorMarketplaceResourceListQuerySchema.parse(query);
      return CreatorMarketplaceResourceListPageSchema.parse({ items: [candidate], limit: 20, hasMore: false, nextCursor: null });
    });
    complete.mockReset().mockResolvedValue({ provider: "groq", model: "test-model",
      content: JSON.stringify({ items: [{ id: candidate.id, reason: "웹툰 장면의 분위기에 어울려요." }] }),
    });
  });

  it("내부 사용자 헤더 위조와 폐기된 세션은 추론을 시작하지 못한다", async () => {
    const spoofed = await fetch(url, { method: "POST", body: JSON.stringify(input),
      headers: { "x-user-id": "creator", "content-type": "application/json" },
    });
    expect(spoofed.status).toBe(401);
    const revoked = await fetch(url, { method: "POST", body: JSON.stringify(input),
      headers: headers({ Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("creator", 2)}` }),
    });
    expect(revoked.status).toBe(401);
    expect(complete).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it.each(["missing-proof", "foreign-origin"])("정상 세션도 %s인 전송은 거절한다", async (mode) => {
    const response = await fetch(url, { method: "POST", body: JSON.stringify(input),
      headers: headers(mode === "missing-proof" ? { [TOONSPECTRUM_CSRF_HEADER]: "" } : { Origin: "https://untrusted.example" }),
    });
    expect(response.status).toBe(403);
    expect(complete).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    { transmissionConfirmed: false }, { dataClass: "sensitive" }, { dataClass: undefined },
    { brief: "가".repeat(501) }, { manuscript: "자동 첨부 시도" }, { candidateIds: [operationId] },
    { provider: "openrouter" }, { maxCredits: 100 }, { filters: { viewerId: "other" } },
  ])("DTO에서 권한 밖 입력을 거부한다: %j", async (patch) => {
    const response = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify({ ...input, ...patch }) });
    expect(response.status).toBe(400);
    expect(complete).not.toHaveBeenCalled();
  });

  it("요청 키가 없는 유효한 본문도 추론 전에 거절한다", async () => {
    const response = await fetch(url, { method: "POST", headers: headers({ "Idempotency-Key": "" }), body: JSON.stringify(input) });
    expect(response.status).toBe(400);
    expect(complete).not.toHaveBeenCalled();
  });

  it("검증된 세션 사용자만 공개 후보로 추천받고 결과는 캐시하지 않는다", async () => {
    const response = await fetch(url, { method: "POST", headers: headers({ "x-user-id": "spoofed" }), body: JSON.stringify(input) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ source: "ai", candidateCount: 1, items: [{ id: candidate.id }] });
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]?.[0]).toMatchObject({ userId: "creator", dataClass: "public",
      operationId: `market-recommendation:${operationId}`,
    });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("클라이언트 연결을 끊으면 진행 중인 AI의 취소 신호도 바뀐다", async () => {
    complete.mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(input), signal: controller.signal });
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    controller.abort();
    await rejection;
    await vi.waitFor(() => expect(complete.mock.calls[0]?.[0].signal.aborted).toBe(true));
    expect(list).toHaveBeenCalledOnce();
  });
});
