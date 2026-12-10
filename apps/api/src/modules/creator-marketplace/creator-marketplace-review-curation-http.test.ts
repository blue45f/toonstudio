// @vitest-environment node
import "reflect-metadata";

import type { Server } from "node:http";

import { ConflictException, Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import type { SetCreatorMarketplaceReviewCuration } from "@toonstudio/contracts/creator-marketplace-review-curation-contract";

import { configureCors } from "../../config/cors";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { signSession } from "../../server/session";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { CreatorMarketplaceReviewCurationController } from "./creator-marketplace-review-curation.controller";
import { CreatorMarketplaceReviewCurationRepository } from "./creator-marketplace-review-curation.repository";
import { CreatorMarketplaceReviewCurationService } from "./creator-marketplace-review-curation.service";

vi.mock("../../server/user-lifecycle", () => ({
  isSessionAllowed: vi.fn(async (id: string, version: number) => ["admin", "operator", "owner", "publisher"].includes(id) && version === 1),
}));
vi.mock("../../server/app-config", () => ({
  isAdminUser: vi.fn(async (id: string) => id === "admin" || id === "operator"),
}));

const reviewId = "market-review:legacy-id";
const origin = "https://curation-app.example.test";
const initial = { reviewId, placement: "normal" as const, revision: 0,
  reason: null, updatedBy: null, updatedAt: null };
const command: SetCreatorMarketplaceReviewCuration = {
  placement: "featured", expectedRevision: 0, reason: "도움이 되는 실제 사용 후기",
};
const handlers = {
  get: vi.fn(async () => initial),
  set: vi.fn(async (id: string, actor: string, input: SetCreatorMarketplaceReviewCuration) => ({
    reviewId: id, placement: input.placement, revision: input.expectedRevision + 1,
    reason: input.reason, updatedBy: actor, updatedAt: "2026-12-09T00:00:00.000Z",
  })),
};

@Module({
  controllers: [CreatorMarketplaceReviewCurationController],
  providers: [
    CreatorMarketplaceReviewCurationService,
    { provide: CreatorMarketplaceReviewCurationRepository, useValue: handlers },
  ],
})
class CurationTransportTestModule {}

describe("후기 큐레이션 실제 HTTP 세션·CSRF·관리 권한 경계", () => {
  let app: INestApplication;
  let url: string;
  const headers = (actor = "admin", extra: Record<string, string> = {}) => ({
    Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession(actor, 1)}`, Origin: origin,
    "content-type": "application/json",
    [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE, ...extra,
  });

  beforeAll(async () => {
    app = await NestFactory.create(CurationTransportTestModule, { logger: false, bodyParser: false });
    const environment = { NODE_ENV: "production", API_CORS_ALLOWED_ORIGINS: origin };
    configureCors(app, environment);
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware(environment));
    app.use(json({ limit: "16kb" }));
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer<Server>().address();
    if (!address || typeof address === "string") throw new Error("local_http_address_missing");
    url = `http://127.0.0.1:${address.port}/api/creator/marketplace/reviews/${encodeURIComponent(reviewId)}/curation`;
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => { vi.clearAllMocks(); });

  it("평문 내부 헤더와 만료된 세션 버전으로 관리자 상태를 읽거나 바꾸지 못한다", async () => {
    for (const method of ["GET", "PATCH"]) {
      const response = await fetch(url, {
        method, headers: { "x-user-id": "admin", "content-type": "application/json" },
        ...(method === "PATCH" ? { body: JSON.stringify(command) } : {}),
      });
      expect(response.status).toBe(403);
    }
    const revoked = await fetch(url, { headers: headers("admin", {
      Cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("admin", 2)}`,
    }) });
    expect(revoked.status).toBe(403);
    expect(handlers.get).not.toHaveBeenCalled();
    expect(handlers.set).not.toHaveBeenCalled();
  });

  it.each(["owner", "publisher"])("인증된 %s도 운영 권한 없이 큐레이션할 수 없다", async (actor) => {
    expect((await fetch(url, { headers: headers(actor) })).status).toBe(403);
    expect((await fetch(url, { method: "PATCH", headers: headers(actor), body: JSON.stringify(command) })).status).toBe(403);
    expect(handlers.get).not.toHaveBeenCalled();
    expect(handlers.set).not.toHaveBeenCalled();
  });

  it.each(["admin", "operator"])("실제 세션의 %s가 사유를 포함한 상태를 명시적으로 조회·수정한다", async (actor) => {
    const current = await fetch(url, { headers: headers(actor) });
    expect(current.status).toBe(200);
    expect(await current.json()).toEqual(initial);
    expect(current.headers.get("cache-control")).toContain("no-store");
    const response = await fetch(url, {
      method: "PATCH", headers: headers(actor, { "x-user-id": "spoofed" }), body: JSON.stringify(command),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ placement: "featured", revision: 1, updatedBy: actor });
    expect(handlers.set).toHaveBeenCalledWith(reviewId, actor, command);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each(["missing-proof", "foreign-origin"])("정상 관리자 세션도 %s인 변경은 거부한다", async (mode) => {
    const response = await fetch(url, {
      method: "PATCH",
      headers: headers("admin", mode === "missing-proof"
        ? { [TOONSPECTRUM_CSRF_HEADER]: "" } : { Origin: "https://untrusted.example" }),
      body: JSON.stringify(command),
    });
    expect(response.status).toBe(403);
    expect(handlers.set).not.toHaveBeenCalled();
  });

  it("추가 hidden/rating/actor 값은 DTO 단계에서 거부한다", async () => {
    const response = await fetch(url, {
      method: "PATCH", headers: headers(),
      body: JSON.stringify({ ...command, hidden: true, rating: 100, updatedBy: "spoofed" }),
    });
    expect(response.status).toBe(400);
    expect(handlers.set).not.toHaveBeenCalled();
  });

  it("동시 수정 충돌은 409와 현재 revision만 반환하고 자동 재시도하지 않는다", async () => {
    handlers.set.mockRejectedValueOnce(new ConflictException({ code: "market_review_curation_conflict", currentRevision: 2 }));
    const response = await fetch(url, { method: "PATCH", headers: headers(), body: JSON.stringify(command) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "market_review_curation_conflict", currentRevision: 2 });
    expect(handlers.set).toHaveBeenCalledTimes(1);
  });
});
