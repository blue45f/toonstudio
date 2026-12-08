import { randomBytes } from "node:crypto";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { AUTH_SESSION_COOKIE_NAME } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { signSession } from "../../server/session";
import { isSessionAllowed } from "../../server/user-lifecycle";
import { StudioLayeredStageController } from "./studio-layered-stage.controller";
import { StudioLayeredStageLedgerService } from "./studio-layered-stage-ledger.service";

vi.mock("../../server/user-lifecycle", () => ({ isSessionAllowed: vi.fn() }));

const service = {
  status: vi.fn(async (userId: string) => ({ owner: userId })),
  getJob: vi.fn(async (userId: string, jobId: string) => ({ owner: userId, jobId })),
  generateRegion: vi.fn(async (userId: string, body: unknown, key: string, _signal: AbortSignal) => ({ owner: userId, body, key })),
  generateCharacterSheet: vi.fn(async (userId: string, body: unknown, key: string) => ({ owner: userId, body, key })),
};

@Module({ controllers: [StudioLayeredStageController], providers: [{ provide: StudioLayeredStageLedgerService, useValue: service }] })
class LayeredStageHttpModule {}

describe("Layered stage 실제 HTTP 인증·중단 경계", () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    vi.stubEnv("AUTH_SESSION_SECRET", randomBytes(32).toString("hex"));
    app = await NestFactory.create(LayeredStageHttpModule, { logger: false });
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware());
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isSessionAllowed).mockImplementation(async (userId) => userId === "owner");
  });
  afterAll(async () => { await app?.close(); vi.unstubAllEnvs(); });

  it("미인증·평문 사용자 ID·위조 서명은 실제 라우트에서 401로 거절한다", async () => {
    const signed = signSession("owner");
    for (const credential of [undefined, "owner", `${signed.slice(0, -1)}!`]) {
      const response = await fetch(`${base}/api/studio-ai/layered-stage/status`, { headers: credential ? { "x-user-id": credential } : {} });
      expect(response.status).toBe(401);
      await response.body?.cancel();
    }
    expect(service.status).not.toHaveBeenCalled();
  });

  it("서명된 세션의 실제 소유자와 no-store 응답을 사용한다", async () => {
    const response = await fetch(`${base}/api/studio-ai/layered-stage/status`, { headers: { "x-user-id": signSession("owner") } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ owner: "owner" });
    expect(service.status).toHaveBeenCalledWith("owner");
  });

  it("지역·캐릭터 생성 라우트에 검증된 사용자와 정확한 멱등키를 전달한다", async () => {
    for (const route of ["region-generate", "character-sheet"]) {
      const response = await fetch(`${base}/api/studio-ai/layered-stage/${route}`, {
        method: "POST", headers: { "x-user-id": signSession("owner"), "idempotency-key": "http-layered-stage-key", "content-type": "application/json" },
        body: JSON.stringify({ requestId: "local-request" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ owner: "owner", body: { requestId: "local-request" }, key: "http-layered-stage-key" });
    }
    expect(service.generateRegion).toHaveBeenCalledTimes(1);
    expect(service.generateCharacterSheet).toHaveBeenCalledTimes(1);
  });

  it("쿠키 인증의 CSRF 증명이 없으면 차단하고 올바른 동일 출처 증명은 허용한다", async () => {
    const headers = { cookie: `${AUTH_SESSION_COOKIE_NAME}=${signSession("owner")}`, "content-type": "application/json", "idempotency-key": "http-layered-stage-key" };
    const rejected = await fetch(`${base}/api/studio-ai/layered-stage/region-generate`, { method: "POST", headers, body: "{}" });
    expect(rejected.status).toBe(403);
    await rejected.body?.cancel();
    expect(service.generateRegion).not.toHaveBeenCalled();
    const allowed = await fetch(`${base}/api/studio-ai/layered-stage/region-generate`, {
      method: "POST", headers: { ...headers, origin: base, [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE }, body: "{}",
    });
    expect(allowed.status).toBe(200);
    await allowed.body?.cancel();
  });

  it("유효하게 서명됐어도 철회·정지된 계정은 생성 경로에 접근하지 못한다", async () => {
    const response = await fetch(`${base}/api/studio-ai/layered-stage/status`, { headers: { "x-user-id": signSession("revoked") } });
    expect(response.status).toBe(401);
    await response.body?.cancel();
    expect(service.status).not.toHaveBeenCalled();
  });

  it("클라이언트 연결 중단은 실제 서비스 AbortSignal에 전달한다", async () => {
    let signal: AbortSignal | undefined;
    service.generateRegion.mockImplementationOnce((userId, body, key, received) => {
      signal = received;
      return new Promise((resolve) => received.addEventListener("abort", () => resolve({ owner: userId, body, key }), { once: true }));
    });
    const abort = new AbortController();
    const pending = fetch(`${base}/api/studio-ai/layered-stage/region-generate`, {
      method: "POST", headers: { "x-user-id": signSession("owner"), "idempotency-key": "http-layered-stage-key", "content-type": "application/json" },
      body: "{}", signal: abort.signal,
    });
    await vi.waitFor(() => expect(service.generateRegion).toHaveBeenCalledTimes(1));
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });
});
