import "reflect-metadata";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { configureApiBodyParserBoundary } from "../../config/api-body-parser-boundary";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { signSession } from "../../server/session";
import { sessionAuth } from "../../session-middleware";
import { CommunityParticipationController } from "./community-participation.controller";
import { COMMUNITY_PARTICIPATION_ADMIN_ACCESS, COMMUNITY_PARTICIPATION_STORE, CommunityParticipationService } from "./community-participation.service";
import type { CommunityParticipationStore } from "./community-participation.store";

vi.mock("../../platform/database", () => ({ dbPool: { query: vi.fn() } }));
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn().mockResolvedValue(false) }));
vi.mock("../../server/user-lifecycle", () => ({ isSessionAllowed: vi.fn().mockResolvedValue(true) }));

const emptyRawSummary = {
  totalResponses: 0,
  teamSizeCounts: { solo: 0, "2-3": 0, "4-6": 0, "7-10": 0, "11-plus": 0, forming: 0 },
  collaborationToolCounts: { chat: 0, email: 0, "shared-drive": 0, spreadsheet: 0, "project-tool": 0, "in-person": 0, none: 0 },
  collaborationPainCounts: { "version-confusion": 0, "unclear-feedback": 0, "approval-delay": 0, "handoff-context": 0, "role-ownership": 0, none: 0, unsure: 0 },
  handoffWaitCounts: { "under-hour": 0, "same-day": 0, "one-two-days": 0, "three-plus-days": 0, unknown: 0, "not-applicable": 0 },
  collaborationIntentCounts: { yes: 0, maybe: 0, no: 0 },
};

const store: CommunityParticipationStore = {
  ready: vi.fn(), accept: vi.fn(), withdraw: vi.fn(), expire: vi.fn(), list: vi.fn(), summarizeCollaboration: vi.fn(),
};
const adminAccess = { isAdmin: vi.fn(async (id: string) => id === "verified-admin") };
const origin = "https://app.toonstudio.example";
const body = {
  submissionId: "66a1ca20-fc07-455f-9cf0-fd9c930204a7", withdrawalToken: "a".repeat(64),
  role: "reader", ageGroup: "18-29", answers: {}, consent: { storage: true, contact: false, version: "2026-12-09" },
};
const headers = { "content-type": "application/json", origin, [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE };

@Module({
  controllers: [CommunityParticipationController],
  providers: [CommunityParticipationService,
    { provide: COMMUNITY_PARTICIPATION_STORE, useValue: store },
    { provide: COMMUNITY_PARTICIPATION_ADMIN_ACCESS, useValue: adminAccess }],
})
class ParticipationHttpTestModule {}

describe("공개 참여 실제 HTTP 경계", () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    app = await NestFactory.create(ParticipationHttpTestModule, { bodyParser: false, logger: false });
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware({ NODE_ENV: "production", API_CORS_ALLOWED_ORIGINS: origin }));
    configureApiBodyParserBoundary(app, null);
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(store.ready).mockResolvedValue(undefined);
    vi.mocked(store.accept).mockResolvedValue(true);
    vi.mocked(store.withdraw).mockResolvedValue(true);
    vi.mocked(store.list).mockResolvedValue([]);
    vi.mocked(store.summarizeCollaboration).mockResolvedValue(emptyRawSummary);
  });
  afterAll(async () => { await app.close(); });

  it("가용 상태는 공개하지만 준비 실패는 503이며 접수 정보가 포함되지 않는다", async () => {
    const ready = await fetch(`${base}/api/community/participation/status`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ available: true, privacyVersion: "2026-12-09", retentionDays: 180 });
    expect(ready.headers.get("cache-control")).toContain("no-store");
    vi.mocked(store.ready).mockRejectedValue(new Error("missing schema"));
    const unavailable = await fetch(`${base}/api/community/participation/status`);
    expect(unavailable.status).toBe(503);
  });

  it("팀 수요 익명 집계는 로그인 없이 no-store로 응답하고 저장소 실패는 503이다", async () => {
    vi.mocked(store.summarizeCollaboration).mockResolvedValueOnce({
      ...emptyRawSummary,
      totalResponses: 5,
      teamSizeCounts: { ...emptyRawSummary.teamSizeCounts, "2-3": 2, "4-6": 3 },
      collaborationIntentCounts: { yes: 4, maybe: 1, no: 0 },
    });
    const ok = await fetch(`${base}/api/community/participation/summary`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    const json = await ok.json();
    expect(json).toMatchObject({
      source: "self-reported-survey",
      totalResponses: 5,
      minCohortForBreakdown: 5,
      breakdownAvailable: true,
      teamSizeCounts: { solo: 0, "2-3": 2, "4-6": 3, "7-10": 0, "11-plus": 0, forming: 0 },
      collaborationIntentCounts: { yes: 4, maybe: 1, no: 0 },
    });

    vi.mocked(store.summarizeCollaboration).mockRejectedValueOnce(new Error("db-down"));
    const failed = await fetch(`${base}/api/community/participation/summary`);
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain("db-down");
  });

  it.each(["/api/community/participation", "/API/COMMUNITY/PARTICIPATION/", "/api/community/participation/withdraw"])(
    "%s는 비로그인 상태에서도 출처와 앱 헤더를 요구한다", async (path) => {
      for (const extra of [
        { "content-type": "application/json" },
        { "content-type": "application/json", origin },
        { ...headers, origin: "https://untrusted.example" },
      ]) {
        const response = await fetch(`${base}${path}`, { method: "POST", headers: extra, body: JSON.stringify(body) });
        expect(response.status).toBe(403);
      }
      expect(store.accept).not.toHaveBeenCalled();
      expect(store.withdraw).not.toHaveBeenCalled();
    },
  );

  it("허용된 익명 접수는 영수증만 반환한다", async () => {
    const response = await fetch(`${base}/api/community/participation`, { method: "POST", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: true, receiptId: body.submissionId });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("알 수 없는 필드와 연락 동의 누락은 HTTP 400이다", async () => {
    const response = await fetch(`${base}/api/community/participation`, {
      method: "POST", headers, body: JSON.stringify({ ...body, contact: { email: "reader@example.test" } }),
    });
    expect(response.status).toBe(400);
    expect(store.accept).not.toHaveBeenCalled();
  });

  it("원문 16 KiB 한도는 파싱 뒤 사라지는 공백으로 우회할 수 없다", async () => {
    const response = await fetch(`${base}/api/community/participation`, { method: "POST", headers, body: "{}" + " ".repeat(16_384) });
    expect(response.status).toBe(413);
    expect(store.accept).not.toHaveBeenCalled();
  });

  it("저장 실패는 접수 성공으로 응답하지 않는다", async () => {
    vi.mocked(store.accept).mockRejectedValue(new Error("only-test@example.test"));
    const response = await fetch(`${base}/api/community/participation`, { method: "POST", headers, body: JSON.stringify(body) });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("only-test@example.test");
  });

  it("철회는 영수증 자격으로 수행하고 잘못된 키는 404다", async () => {
    const request = { method: "POST", headers, body: JSON.stringify({ submissionId: body.submissionId, withdrawalToken: body.withdrawalToken }) };
    const response = await fetch(`${base}/api/community/participation/withdraw`, request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ withdrawn: true, receiptId: body.submissionId });
    vi.mocked(store.withdraw).mockResolvedValue(false);
    const missing = await fetch(`${base}/api/community/participation/withdraw`, request);
    expect(missing.status).toBe(404);
  });

  it("관리자 목록은 평문 위조 ID와 일반 사용자 세션을 거부한다", async () => {
    const spoofed = await fetch(`${base}/api/admin/community-participation`, { headers: { "x-user-id": "verified-admin" } });
    expect(spoofed.status).toBe(403);
    expect(adminAccess.isAdmin).not.toHaveBeenCalled();
    const member = await fetch(`${base}/api/admin/community-participation`, { headers: { "x-user-id": signSession("member", 1) } });
    expect(member.status).toBe(403);
    expect(store.list).not.toHaveBeenCalled();
    const admin = await fetch(`${base}/api/admin/community-participation?limit=10`, { headers: { "x-user-id": signSession("verified-admin", 1) } });
    expect(admin.status).toBe(200);
    expect(await admin.json()).toEqual({ items: [] });
  });

  it("전달 IP를 바꿔도 공개 접수 한도를 우회할 수 없다", async () => {
    let lastStatus = 0;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await fetch(`${base}/api/community/participation`, {
        method: "POST", headers: { ...headers, "x-forwarded-for": `198.51.100.${attempt + 1}` }, body: JSON.stringify(body),
      });
      lastStatus = response.status;
      await response.text();
    }
    expect(lastStatus).toBe(429);
    expect(vi.mocked(store.accept).mock.calls.length).toBeLessThanOrEqual(10);
  });
});
