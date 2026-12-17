import "reflect-metadata";

import { ForbiddenException, Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sessionAuth } from "../../session-middleware";
import { AdminMutationGuard } from "../admin/admin-mutation.guard";

import { IpGovernanceNotificationService } from "./ip-governance-notification.service";
import { IpGovernanceController } from "./ip-governance.controller";
import { IpGovernanceOperatorGuard } from "./ip-governance.guard";
import { IpGovernanceRepository } from "./ip-governance.repository";
import { IpGovernanceService } from "./ip-governance.service";

import type { AddressInfo } from "node:net";

const { verifySessionToken, isSessionAllowed, requireAdminUser } = vi.hoisted(() => ({
  verifySessionToken: vi.fn(),
  isSessionAllowed: vi.fn(),
  requireAdminUser: vi.fn(),
}));

vi.mock("../../server/session", () => ({ verifySessionToken, SESSION_TOKEN_TTL_MS: 60_000 }));
vi.mock("../../server/user-lifecycle", () => ({ isSessionAllowed }));
vi.mock("../admin/admin-types", () => ({ requireAdminUser }));

/** DB 사용자 표 대신 쓰는 계정별 역할. requireAdminUser처럼 관리자·운영자만 통과시킨다. */
const SERVER_ROLES: Readonly<Record<string, string>> = {
  "admin-01": "admin",
  "operator-01": "operator",
  "member-01": "user",
};
/** session-middleware가 서명 세션으로 받아들이는 토큰. 접두사 없이 보낸 id는 위조로 보고 지운다. */
const signed = (userId: string) => `signed:${userId}`;

const repository = new IpGovernanceRepository();

@Module({
  controllers: [IpGovernanceController],
  providers: [
    { provide: IpGovernanceRepository, useValue: repository },
    IpGovernanceNotificationService,
    IpGovernanceOperatorGuard,
    AdminMutationGuard,
    IpGovernanceService,
  ],
})
class TrustSealHttpTestModule {}

const NOT_ISSUED_BODY = {
  seal: null,
  effectiveStatus: "not-issued",
  effectiveLevel: "unverified",
  matchedRevocation: null,
  tdmReservation: null,
  summary: "발급된 인증이 없어요",
  supersededSealDigestHash: null,
};

const FULLY_VERIFIED_BODY = {
  seriesTitle: "화산귀환",
  verifiedStagesCount: 10,
  totalStagesCount: 10,
  commercialAssetsCleared: true,
  aiTrainingOptOut: true,
  voiceConsentVerified: true,
};

describe("트러스트 배지 HTTP 경로(/api/ip-governance/titles/:slug/*): 공개 조회와 서버 역할 확인", () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    app = await NestFactory.create(TrustSealHttpTestModule, { logger: false });
    app.use(sessionAuth);
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    verifySessionToken.mockReset();
    verifySessionToken.mockImplementation((token: string) =>
      token.startsWith("signed:")
        ? { userId: token.slice("signed:".length), sessionVersion: 1, expiresAt: Date.now() + 60_000 }
        : null,
    );
    isSessionAllowed.mockReset();
    isSessionAllowed.mockResolvedValue(true);
    requireAdminUser.mockReset();
    requireAdminUser.mockImplementation(async (userId: string) => {
      const role = SERVER_ROLES[userId];
      if (role !== "admin" && role !== "operator") throw new ForbiddenException("관리자 전용 페이지예요.");
      return { id: userId, name: null, email: null, role };
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  function post(slug: string, action: string, body: unknown, headers: Record<string, string> = {}) {
    return fetch(`${origin}/api/ip-governance/titles/${slug}/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  it("발급된 적 없는 작품은 ?title=을 붙여 두 번 조회해도 not-issued이고 TDM·인증 해시 헤더가 없다", async () => {
    const url = `${origin}/api/ip-governance/titles/hwasan-return/trust-seal?${new URLSearchParams({ title: "화산귀환" })}`;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(response.headers.get("tdm-reservation")).toBeNull();
      expect(response.headers.get("x-toonstudio-seal-digest")).toBeNull();
      expect(await response.json()).toEqual(NOT_ISSUED_BODY);
    }
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
  });

  it("로그인·운영자 역할 없이 보낸 발급 요청은 403이고 인증을 만들지 않는다", async () => {
    const response = await post("hwasan-return", "trust-seal", FULLY_VERIFIED_BODY);

    expect(response.status).toBe(403);
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
    const after = await fetch(`${origin}/api/ip-governance/titles/hwasan-return/trust-seal`);
    expect(await after.json()).toEqual(NOT_ISSUED_BODY);
  });

  it("서명 세션으로 로그인한 일반 회원은 역할 헤더를 admin으로 보내도 발급·철회가 403이다", async () => {
    const memberHeaders = { "x-user-id": signed("member-01"), "x-toonstudio-governance-role": "admin" };

    const issue = await post("hwasan-return", "trust-seal", FULLY_VERIFIED_BODY, memberHeaders);
    const revoke = await post(
      "hwasan-return",
      "revoke",
      { reasonCode: "asset-takedown", reasonDetail: "외부 소재 신고" },
      memberHeaders,
    );

    expect(issue.status).toBe(403);
    expect(revoke.status).toBe(403);
    expect(requireAdminUser).toHaveBeenCalledWith("member-01");
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
  });

  it("서명하지 않은 x-user-id는 세션 검증에서 지워져 역할 헤더가 있어도 403이다", async () => {
    const response = await post("hwasan-return", "trust-seal", FULLY_VERIFIED_BODY, {
      "x-user-id": "admin-01",
      "x-toonstudio-governance-role": "admin",
    });

    expect(response.status).toBe(403);
    expect(requireAdminUser).not.toHaveBeenCalled();
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
  });

  it("서버 역할이 관리자면 발급하고, 운영자는 철회만 할 수 있다", async () => {
    const adminHeaders = { "x-user-id": signed("admin-01") };
    const operatorHeaders = { "x-user-id": signed("operator-01") };

    const operatorIssue = await post("studio-original", "trust-seal", FULLY_VERIFIED_BODY, operatorHeaders);
    expect(operatorIssue.status).toBe(403);
    expect(await repository.findSealBySlug("studio-original")).toBeNull();

    const issued = await post("studio-original", "trust-seal", FULLY_VERIFIED_BODY, adminHeaders);
    expect(issued.status).toBe(201);
    const live = await fetch(`${origin}/api/ip-governance/titles/studio-original/trust-seal`);
    expect(live.headers.get("tdm-reservation")).toBe("1");
    expect((await live.json()).effectiveStatus).toBe("active");

    const operatorEscrow = await post(
      "studio-original",
      "escrow-settlement",
      { grossRevenueKrw: 1_000_000 },
      operatorHeaders,
    );
    expect(operatorEscrow.status).toBe(403);

    const revoked = await post(
      "studio-original",
      "revoke",
      { reasonCode: "asset-takedown", reasonDetail: "외부 소재 신고" },
      operatorHeaders,
    );
    expect(revoked.status).toBe(201);
    expect((await revoked.json()).effectiveStatus).toBe("revoked");
    expect(requireAdminUser).toHaveBeenCalledWith("operator-01");
  });

  it("정산 보류 알림은 비인증·일반 회원에게 사유 상세를 내주지 않고 관리자·운영자만 조회한다", async () => {
    const slug = "alerts-guarded";
    const reasonDetail = "공개되면 안 되는 철회 사유 상세";
    const issued = await post(slug, "trust-seal", FULLY_VERIFIED_BODY, {
      "x-user-id": signed("admin-01"),
    });
    expect(issued.status).toBe(201);
    const revoked = await post(
      slug,
      "revoke",
      { reasonCode: "font-license-expired", reasonDetail },
      { "x-user-id": signed("operator-01") },
    );
    expect(revoked.status).toBe(201);

    const alertsUrl = `${origin}/api/ip-governance/titles/${slug}/creator-alerts`;
    const anonymous = await fetch(alertsUrl);
    expect(anonymous.status).toBe(403);
    expect(await anonymous.text()).not.toContain(reasonDetail);

    const member = await fetch(alertsUrl, {
      headers: { "x-user-id": signed("member-01"), "x-toonstudio-governance-role": "admin" },
    });
    expect(member.status).toBe(403);
    expect(await member.text()).not.toContain(reasonDetail);

    for (const userId of ["operator-01", "admin-01"]) {
      const authorized = await fetch(alertsUrl, { headers: { "x-user-id": signed(userId) } });
      expect(authorized.status).toBe(200);
      expect(authorized.headers.get("cache-control")).toBe("private, no-store");
      const alerts = (await authorized.json()) as Array<{ kind: string; title: string }>;
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ kind: "revocation-hold" });
      expect(alerts[0].title).toContain(reasonDetail);
    }
  });

  it("AI 학습 거부를 밝히지 않은 인증은 TDM 헤더 없이 조회되고, 사유 없이 보낸 철회는 400이다", async () => {
    const issued = await post("undeclared-tdm", "trust-seal", { seriesTitle: "학습 거부 미정작" }, {
      "x-user-id": signed("admin-01"),
    });
    expect(issued.status).toBe(201);

    const live = await fetch(`${origin}/api/ip-governance/titles/undeclared-tdm/trust-seal`);
    expect(live.headers.get("tdm-reservation")).toBeNull();
    expect(live.headers.get("x-toonstudio-seal-digest")).toMatch(/^fnv1a-[0-9a-f]{8}$/u);
    expect((await live.json()).tdmReservation).toBeNull();

    const badRevoke = await post("undeclared-tdm", "revoke", {}, { "x-user-id": signed("operator-01") });
    expect(badRevoke.status).toBe(400);
    const after = await fetch(`${origin}/api/ip-governance/titles/undeclared-tdm/trust-seal`);
    expect((await after.json()).effectiveStatus).toBe("active");
  });
});
