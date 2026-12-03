import "reflect-metadata";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { IpGovernanceNotificationService } from "./ip-governance-notification.service";
import { IpGovernanceController } from "./ip-governance.controller";
import { IpGovernanceOperatorGuard } from "./ip-governance.guard";
import { IpGovernanceRepository } from "./ip-governance.repository";
import { IpGovernanceService } from "./ip-governance.service";

import type { AddressInfo } from "node:net";

const repository = new IpGovernanceRepository();

@Module({
  controllers: [IpGovernanceController],
  providers: [
    { provide: IpGovernanceRepository, useValue: repository },
    IpGovernanceNotificationService,
    IpGovernanceOperatorGuard,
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

describe("공개 트러스트 배지 조회 경로(/api/ip-governance/titles/:slug/trust-seal)", () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    app = await NestFactory.create(TrustSealHttpTestModule, { logger: false });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app?.close();
  });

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
    const response = await fetch(`${origin}/api/ip-governance/titles/hwasan-return/trust-seal`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        seriesTitle: "화산귀환",
        verifiedStagesCount: 10,
        totalStagesCount: 10,
        commercialAssetsCleared: true,
        aiTrainingOptOut: true,
        voiceConsentVerified: true,
      }),
    });

    expect(response.status).toBe(403);
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
    const after = await fetch(`${origin}/api/ip-governance/titles/hwasan-return/trust-seal`);
    expect(await after.json()).toEqual(NOT_ISSUED_BODY);
  });
});
