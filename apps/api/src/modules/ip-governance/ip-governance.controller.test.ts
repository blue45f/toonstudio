import { BadRequestException, NotFoundException } from "@nestjs/common";
import { HEADERS_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";

import { IpGovernanceNotificationService } from "./ip-governance-notification.service";
import { IpGovernanceController } from "./ip-governance.controller";
import { IpGovernanceOperatorGuard } from "./ip-governance.guard";
import { IpGovernanceRepository } from "./ip-governance.repository";
import { IpGovernanceService, TRUST_SEAL_NOT_ISSUED_SUMMARY } from "./ip-governance.service";

import type { Pool } from "pg";

function createHarness(pool?: Pool) {
  const repository = new IpGovernanceRepository(pool ?? null);
  const notifications = new IpGovernanceNotificationService();
  const service = new IpGovernanceService(repository, notifications);
  const controller = new IpGovernanceController(service);
  const headers = new Map<string, string>();
  const res = {
    setHeader(name: string, value: string) {
      headers.set(name, value);
    },
  };
  return { repository, service, controller, headers, res };
}

/** 운영자가 모든 확인 항목을 직접 밝힌 발급 요청. */
const FULLY_VERIFIED_BODY = {
  seriesTitle: "황녀의 검",
  verifiedStagesCount: 10,
  totalStagesCount: 10,
  commercialAssetsCleared: true,
  aiTrainingOptOut: true,
  voiceConsentVerified: true,
  globalLocalesCount: 2,
};

describe("IpGovernanceController fullstack lifecycle, persistence & creator alerts", () => {
  it("운영자 발급 → 조회(TDMRep 헤더) → 철회(보류 알림) → 정산 보류 → 소재를 다시 확인한 재발급(복구 알림) → 정산 지급", async () => {
    const { controller, headers, res } = createHarness();

    const issued = await controller.issueTitleTrustSeal("empress-sword", FULLY_VERIFIED_BODY);
    expect(issued.effectiveStatus).toBe("active");
    expect(issued.effectiveLevel).toBe("verified-10-stage");

    const live = await controller.getTitleTrustSeal("empress-sword", res);
    expect(live.seal).toEqual(issued.seal);
    expect(headers.get("TDM-Reservation")).toBe("1");
    expect(headers.get("X-ToonStudio-Seal-Digest")).toBe(issued.seal.sealDigestHash);

    const revoked = await controller.revokeTitleTrustSeal("empress-sword", {
      reasonCode: "font-license-expired",
      reasonDetail: "타이틀 폰트 만료",
    });
    expect(revoked.effectiveStatus).toBe("revoked");
    expect(revoked.effectiveLevel).toBe("unverified");

    const holdAlerts = controller.getTitleCreatorAlerts("empress-sword");
    expect(holdAlerts.length).toBe(1);
    expect(holdAlerts[0].kind).toBe("revocation-hold");
    expect(holdAlerts[0].remediationGuide).toContain("Pretendard");

    const held = await controller.executeTitleEscrowSettlement("empress-sword", {
      grossRevenueKrw: 10_000_000,
      unrecoupedAdvanceKrw: 2_000_000,
      creatorSplitPercent: 60,
    });
    expect(held.action).toBe("hold");
    expect(held.creatorPayoutKrw).toBe(0);

    // 폰트 만료로 무너진 상업 소재 사용권은 대체 폰트로 다시 확인했다고 밝혀야 되살아난다.
    const reissued = await controller.reissueTitleTrustSeal("empress-sword", {
      replacementAssetLabel: "Pretendard Commercial (OFL)",
      evidenceReferenceId: "LIC-OFL-2026-01",
      commercialAssetsCleared: true,
    });
    expect(reissued.effectiveStatus).toBe("active");
    expect(reissued.effectiveLevel).toBe("verified-10-stage");
    expect(reissued.supersededSealDigestHash).toBe(issued.seal.sealDigestHash);
    expect(reissued.seal.sealDigestHash).not.toBe(issued.seal.sealDigestHash);

    const restoredAlerts = controller.getTitleCreatorAlerts("empress-sword");
    expect(restoredAlerts.length).toBe(2);
    expect(restoredAlerts[0].kind).toBe("reissuance-restored");
    expect(restoredAlerts[0].title).toContain("[정산 보류 해제]");

    const released = await controller.executeTitleEscrowSettlement("empress-sword", {
      grossRevenueKrw: 10_000_000,
      unrecoupedAdvanceKrw: 2_000_000,
      creatorSplitPercent: 60,
    });
    expect(released.action).toBe("release");
    expect(released.advanceRecoupedKrw).toBe(2_000_000);
    expect(released.creatorPayoutKrw).toBe(4_800_000);
    expect(released.studioShareKrw).toBe(3_200_000);
  });

  it("persists seals and revocations through injected PostgreSQL Pool when configured", async () => {
    const queryMock = vi.fn().mockResolvedValue({ rows: [] });
    const fakePool = { query: queryMock } as unknown as Pool;
    const { service } = createHarness(fakePool);

    await service.issueTrustSeal({ slug: "pg-test-title", seriesTitle: "PG 영속화 테스트작" });
    expect(queryMock).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO public.ip_governance_issued_trust_seals"),
      expect.arrayContaining(["pg-test-title"]),
    );
  });

  it("서로 다른 작품의 인증 해시가 같아도 철회와 재발급 범위를 섞지 않는다", async () => {
    const { controller, service } = createHarness();
    const evidence = { ...FULLY_VERIFIED_BODY, masterAuditHash: "shared-fixture-evidence" };
    const first = await service.issueTrustSeal({ ...evidence, slug: "title-one" });
    const second = await service.issueTrustSeal({ ...evidence, slug: "title-two" });
    expect(first.seal.sealDigestHash).toBe(second.seal.sealDigestHash);

    await controller.revokeTitleTrustSeal("title-one", {
      reasonCode: "font-license-expired", reasonDetail: "첫 작품의 폰트",
    });
    expect((await controller.getTitleTrustSeal("title-two")).effectiveStatus).toBe("active");

    const revokedSecond = await controller.revokeTitleTrustSeal("title-two", {
      reasonCode: "voice-contract-terminated", reasonDetail: "두 번째 작품의 성우",
    });
    const restoredFirst = await controller.reissueTitleTrustSeal("title-one", {
      replacementAssetLabel: "첫 작품 대체 폰트",
      evidenceReferenceId: "fixture-font",
      commercialAssetsCleared: true,
    });
    expect(restoredFirst).toMatchObject({ effectiveStatus: "active", supersededSealDigestHash: first.seal.sealDigestHash });
    expect((await controller.getTitleTrustSeal("title-two")).matchedRevocation).toEqual(revokedSecond.matchedRevocation);
  });

  it("그사이 새 인증이 발급되면 이전 인증을 확인한 재발급은 최신 인증을 덮지 않는다", async () => {
    const { repository, service } = createHarness();
    const input = { ...FULLY_VERIFIED_BODY, slug: "concurrent-title" };
    const previous = await service.issueTrustSeal(input);
    const newest = await service.issueTrustSeal({ ...input, masterAuditHash: "latest-explicit-evidence" });
    expect(await repository.replaceSeal(previous.seal, previous.seal.sealDigestHash)).toBe(false);
    expect(await service.getLiveTrustSeal(input.slug)).toMatchObject({ seal: newest.seal, supersededSealDigestHash: null });
  });

  it("민감한 라우트는 모두 서버 역할 가드를 거친다: 발급·재발급·정산은 관리자만, 철회·정산 보류 알림 조회는 관리자·운영자", () => {
    const guardsOf = (methodName: keyof IpGovernanceController) =>
      (Reflect.getMetadata("__guards__", IpGovernanceController.prototype[methodName]) as unknown[] | undefined) ?? [];

    for (const methodName of ["issueTitleTrustSeal", "reissueTitleTrustSeal", "executeTitleEscrowSettlement"] as const) {
      expect(guardsOf(methodName), `${methodName}는 AdminMutationGuard로 관리자만 허용해야 해요`).toEqual([
        AdminMutationGuard,
      ]);
    }
    expect(guardsOf("revokeTitleTrustSeal")).toEqual([IpGovernanceOperatorGuard]);
    expect(guardsOf("getTitleCreatorAlerts")).toEqual([IpGovernanceOperatorGuard]);
  });
});

describe("공개 조회는 인증을 만들지 않는다", () => {
  it("발급된 적 없는 작품은 두 번 조회해도 not-issued이고, 헤더를 붙이지 않으며, 저장하지 않는다", async () => {
    const { controller, repository, headers, res } = createHarness();
    const expected = {
      seal: null,
      effectiveStatus: "not-issued",
      effectiveLevel: "unverified",
      matchedRevocation: null,
      tdmReservation: null,
      summary: TRUST_SEAL_NOT_ISSUED_SUMMARY,
      supersededSealDigestHash: null,
    };

    expect(await controller.getTitleTrustSeal("hwasan-return", res)).toEqual(expected);
    expect(await controller.getTitleTrustSeal("hwasan-return", res)).toEqual(expected);
    expect(TRUST_SEAL_NOT_ISSUED_SUMMARY).toBe("발급된 인증이 없어요");
    expect(headers.size).toBe(0);
    expect(await repository.findSealBySlug("hwasan-return")).toBeNull();
  });

  it("PostgreSQL 모드에서도 조회는 SELECT만 실행한다", async () => {
    const queryMock = vi.fn().mockResolvedValue({ rows: [] });
    const { controller, headers, res } = createHarness({ query: queryMock } as unknown as Pool);

    const live = await controller.getTitleTrustSeal("pg-unknown-title", res);

    expect(live.effectiveStatus).toBe("not-issued");
    expect(live.supersededSealDigestHash).toBeNull();
    expect(headers.size).toBe(0);
    // 인증이 없으면 같은 행에 있는 이전 인증 해시를 다시 읽지 않는다.
    expect(queryMock).toHaveBeenCalledTimes(1);
    for (const [sql] of queryMock.mock.calls) {
      expect(String(sql).trim()).toMatch(/^SELECT\b/u);
    }
  });

  it("운영자가 발급한 인증은 이후 조회에서 같은 인증과 헤더로 돌아온다", async () => {
    const { controller, headers, res } = createHarness();

    const issued = await controller.issueTitleTrustSeal("studio-original", {
      ...FULLY_VERIFIED_BODY,
      seriesTitle: "스튜디오 오리지널",
    });
    const live = await controller.getTitleTrustSeal("studio-original", res);

    expect(live.effectiveStatus).toBe("active");
    expect(live.seal).toEqual(issued.seal);
    expect(live.tdmReservation).toBe(1);
    expect(headers.get("TDM-Reservation")).toBe("1");
    expect(headers.get("X-ToonStudio-Seal-Digest")).toBe(issued.seal.sealDigestHash);
  });
});

describe("운영자 발급은 밝힌 사실만 담는다", () => {
  it("제목만 보낸 발급은 확인 항목을 참으로 채우지 않고 unverified가 되며, AI 학습 거부는 밝히지 않음(null)으로 둔다", async () => {
    const { controller, headers, res } = createHarness();

    const issued = await controller.issueTitleTrustSeal("title-only", { seriesTitle: "제목만 있는 작품" });

    expect(issued.seal).toMatchObject({
      seriesTitle: "제목만 있는 작품",
      level: "unverified",
      verifiedStagesCount: 0,
      totalStagesCount: 10,
      commercialAssetsCleared: false,
      aiTrainingOptOut: null,
      voiceConsentVerified: false,
      globalLocalesCount: 0,
    });
    expect(issued.effectiveLevel).toBe("unverified");
    expect(issued.summary).toBe("저작권 인증 대기");
    expect(issued.tdmReservation).toBeNull();

    const live = await controller.getTitleTrustSeal("title-only", res);
    expect(live.tdmReservation).toBeNull();
    // 밝히지 않은 TDM 예약을 "허용(0)"으로 진술하지 않는다. 인증 해시 헤더는 그대로 붙인다.
    expect(headers.has("TDM-Reservation")).toBe(false);
    expect(headers.get("X-ToonStudio-Seal-Digest")).toBe(issued.seal.sealDigestHash);
  });

  it("AI 학습을 거부하지 않는다고 밝힌 인증만 TDM-Reservation: 0을 보낸다", async () => {
    const { controller, headers, res } = createHarness();

    const issued = await controller.issueTitleTrustSeal("tdm-allowed", {
      seriesTitle: "학습 허용작",
      aiTrainingOptOut: false,
    });
    expect(issued.seal.aiTrainingOptOut).toBe(false);
    expect(issued.tdmReservation).toBe(0);

    await controller.getTitleTrustSeal("tdm-allowed", res);
    expect(headers.get("TDM-Reservation")).toBe("0");
  });

  it("AI 학습 거부를 밝히지 않은 인증의 해시는 웹(reader-trust-seal.ts)이 다시 계산한 값과 같다", async () => {
    const { controller } = createHarness();

    const issued = await controller.issueTitleTrustSeal("golden-title", {
      seriesTitle: "골든 해시 작품",
      masterAuditHash: "golden-audit-hash",
    });

    // 웹 독자 화면의 배지 훅 시험(catalog/use-title-trust-seal.test.ts)이 같은 값을 웹 쪽에서 고정한다.
    expect(issued.seal.aiTrainingOptOut).toBeNull();
    expect(issued.seal.sealDigestHash).toBe("fnv1a-0fb397a6");
  });

  it("본문 없이 보낸 발급은 slug를 제목으로 쓰고 unverified가 된다", async () => {
    const { controller } = createHarness();

    const issued = await controller.issueTitleTrustSeal("no-body-title", undefined);

    expect(issued.seal.seriesTitle).toBe("no-body-title");
    expect(issued.seal.level).toBe("unverified");
  });

  it.each([
    ["문자열 \"false\"", { commercialAssetsCleared: "false" }],
    ["문자열 단계 수", { verifiedStagesCount: "10" }],
    ["소수 단계 수", { verifiedStagesCount: 1.5 }],
    ["빈 제목", { seriesTitle: "  " }],
    ["전체보다 많은 확인 단계", { verifiedStagesCount: 11, totalStagesCount: 10 }],
    ["기본 전체 단계(10)보다 많은 확인 단계", { verifiedStagesCount: 11 }],
    ["문자열 AI 학습 거부", { aiTrainingOptOut: "true" }],
  ])("확인 항목 형식이 틀리면(%s) 400이고 아무것도 저장하지 않는다", async (_label, body) => {
    const { controller, repository } = createHarness();

    await expect(controller.issueTitleTrustSeal("bad-body", body)).rejects.toBeInstanceOf(BadRequestException);
    expect(await repository.findSealBySlug("bad-body")).toBeNull();
  });

  it("발급된 인증이 없으면 철회·재발급은 404, 정산은 보류이고 알림·저장이 없다", async () => {
    const { controller, repository } = createHarness();

    await expect(
      controller.revokeTitleTrustSeal("ghost-title", {
        reasonCode: "asset-takedown",
        reasonDetail: "외부 소재 신고",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      controller.reissueTitleTrustSeal("ghost-title", {
        replacementAssetLabel: "CC0 소재",
        evidenceReferenceId: "EVID-1",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const escrow = await controller.executeTitleEscrowSettlement("ghost-title", { grossRevenueKrw: 10_000_000 });
    expect(escrow.action).toBe("hold");
    expect(escrow.advanceRecoupedKrw).toBe(0);
    expect(escrow.creatorPayoutKrw).toBe(0);
    expect(escrow.studioShareKrw).toBe(0);
    expect(escrow.reason).toContain("발급된 트러스트 배지가 없어");

    expect(controller.getTitleCreatorAlerts("ghost-title")).toEqual([]);
    expect(await repository.findSealBySlug("ghost-title")).toBeNull();
    expect(await repository.findSupersededSealHash("ghost-title")).toBeNull();
  });

  it("재발급은 이전 인증이 밝히지 않은 상업 소재 확인을 보태지 않는다", async () => {
    const { controller } = createHarness();
    const issued = await controller.issueTitleTrustSeal("partial-title", {
      seriesTitle: "부분 확인작",
      verifiedStagesCount: 4,
      totalStagesCount: 10,
      commercialAssetsCleared: false,
      aiTrainingOptOut: true,
    });

    const reissued = await controller.reissueTitleTrustSeal("partial-title", {
      replacementAssetLabel: "Pretendard Commercial (OFL)",
      evidenceReferenceId: "LIC-OFL-2026-02",
    });

    expect(reissued.seal).toMatchObject({
      level: "unverified",
      verifiedStagesCount: 4,
      commercialAssetsCleared: false,
      aiTrainingOptOut: true,
      voiceConsentVerified: false,
    });
    expect(reissued.supersededSealDigestHash).toBe(issued.seal.sealDigestHash);
    // 미인증으로 남은 재발급은 보류 해제가 아니라 보류 유지로 알린다.
    const [latest] = controller.getTitleCreatorAlerts("partial-title");
    expect(latest).toMatchObject({ kind: "revocation-hold", reasonCode: "reissued" });
    expect(latest.remediationGuide).toContain("미인증 수준");
  });
});

describe("철회·재발급·정산 요청 본문은 형식을 검사한다", () => {
  async function issuedHarness() {
    const harness = createHarness();
    const issued = await harness.controller.issueTitleTrustSeal("checked-title", FULLY_VERIFIED_BODY);
    return { ...harness, issued };
  }

  it.each([
    ["빈 본문", {}],
    ["본문 없음", undefined],
    ["알 수 없는 사유 코드", { reasonCode: "copyright-strike", reasonDetail: "외부 신고" }],
    ["빈 사유 설명", { reasonCode: "asset-takedown", reasonDetail: "   " }],
    ["사유 설명 없음", { reasonCode: "asset-takedown" }],
  ])("철회 본문이 틀리면(%s) 400이고 철회·알림을 남기지 않는다", async (_label, body) => {
    const { controller, repository, issued } = await issuedHarness();

    await expect(controller.revokeTitleTrustSeal("checked-title", body)).rejects.toBeInstanceOf(BadRequestException);

    expect(await repository.findTitleRevocation("checked-title", issued.seal.sealDigestHash)).toBeNull();
    expect(controller.getTitleCreatorAlerts("checked-title")).toEqual([]);
    const live = await controller.getTitleTrustSeal("checked-title");
    expect(live.effectiveStatus).toBe("active");
    expect(live.summary).not.toContain("undefined");
  });

  it("철회 400 안내는 받을 수 있는 사유 코드를 알려 준다", async () => {
    const { controller } = await issuedHarness();

    await expect(controller.revokeTitleTrustSeal("checked-title", {})).rejects.toThrow(
      "font-license-expired·voice-contract-terminated·asset-takedown·manual-compliance-hold",
    );
  });

  it.each([
    ["빈 본문", {}],
    ["증빙 참조 ID 없음", { replacementAssetLabel: "Pretendard Commercial (OFL)" }],
    ["빈 대체 소재", { replacementAssetLabel: " ", evidenceReferenceId: "LIC-1" }],
    ["숫자 증빙 참조 ID", { replacementAssetLabel: "Pretendard Commercial (OFL)", evidenceReferenceId: 1 }],
  ])("재발급 본문이 틀리면(%s) 400이고 인증을 바꾸지 않는다", async (_label, body) => {
    const { controller, repository, issued } = await issuedHarness();
    await controller.revokeTitleTrustSeal("checked-title", { reasonCode: "asset-takedown", reasonDetail: "외부 소재 신고" });

    await expect(controller.reissueTitleTrustSeal("checked-title", body)).rejects.toBeInstanceOf(BadRequestException);

    expect(await repository.findSupersededSealHash("checked-title")).toBeNull();
    expect((await repository.findSealBySlug("checked-title"))?.sealDigestHash).toBe(issued.seal.sealDigestHash);
    expect((await controller.getTitleTrustSeal("checked-title")).effectiveStatus).toBe("revoked");
  });

  it.each([
    ["빈 본문", {}],
    ["문자열 금액", { grossRevenueKrw: "10000000" }],
    ["음수 금액", { grossRevenueKrw: -1 }],
    ["소수 금액", { grossRevenueKrw: 1000.5 }],
    ["음수 선급금", { grossRevenueKrw: 1_000_000, unrecoupedAdvanceKrw: -5 }],
    ["100을 넘는 배분율", { grossRevenueKrw: 1_000_000, creatorSplitPercent: 120 }],
    ["문자열 배분율", { grossRevenueKrw: 1_000_000, creatorSplitPercent: "60" }],
  ])("정산 본문이 틀리면(%s) 400이다", async (_label, body) => {
    const { controller } = await issuedHarness();

    await expect(controller.executeTitleEscrowSettlement("checked-title", body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe("재발급은 철회 사유가 무너뜨린 확인 항목을 옮기지 않는다", () => {
  const REISSUE_BODY = { replacementAssetLabel: "대체 소재", evidenceReferenceId: "EVID-REISSUE-01" };

  async function revokedHarness(reasonCode: "font-license-expired" | "asset-takedown" | "voice-contract-terminated" | "manual-compliance-hold") {
    const harness = createHarness();
    const issued = await harness.controller.issueTitleTrustSeal("revoked-fact", FULLY_VERIFIED_BODY);
    await harness.controller.revokeTitleTrustSeal("revoked-fact", { reasonCode, reasonDetail: "철회 사유 메모" });
    return { ...harness, issued };
  }

  it.each([
    ["font-license-expired", { commercialAssetsCleared: false }, "상업 소재 사용권"],
    ["asset-takedown", { commercialAssetsCleared: false }, "상업 소재 사용권"],
    ["manual-compliance-hold", { verifiedStagesCount: 0 }, "단계별 검수"],
  ] as const)(
    "%s로 철회된 인증을 다시 확인 없이 재발급하면 그 항목이 빠진 미인증 인증이 되고 정산 보류가 이어진다",
    async (reasonCode, clearedFact, factLabel) => {
      const { controller } = await revokedHarness(reasonCode);

      const reissued = await controller.reissueTitleTrustSeal("revoked-fact", REISSUE_BODY);

      expect(reissued.effectiveStatus).toBe("active");
      expect(reissued.effectiveLevel).toBe("unverified");
      expect(reissued.seal).toMatchObject({ ...FULLY_VERIFIED_BODY, ...clearedFact, level: "unverified" });

      const escrow = await controller.executeTitleEscrowSettlement("revoked-fact", { grossRevenueKrw: 1_000_000 });
      expect(escrow).toMatchObject({ action: "hold", advanceRecoupedKrw: 0, creatorPayoutKrw: 0, studioShareKrw: 0 });
      expect(escrow.reason).toContain("미인증 수준");

      const alerts = controller.getTitleCreatorAlerts("revoked-fact");
      expect(alerts[0]).toMatchObject({ kind: "revocation-hold", reasonCode });
      expect(alerts[0].title).toContain("[정산 보류 유지]");
      expect(alerts[0].remediationGuide).toContain(factLabel);
      expect(alerts.some((alert) => alert.kind === "reissuance-restored")).toBe(false);
    },
  );

  it("성우 계약 해지로 철회된 인증은 음성권 계약을 옮기지 않아 상업 소재 인증 수준으로 다시 발급된다", async () => {
    const { controller } = await revokedHarness("voice-contract-terminated");

    const reissued = await controller.reissueTitleTrustSeal("revoked-fact", REISSUE_BODY);

    expect(reissued.seal).toMatchObject({ ...FULLY_VERIFIED_BODY, voiceConsentVerified: false, level: "verified-commercial" });
    expect(reissued.effectiveLevel).toBe("verified-commercial");
    const escrow = await controller.executeTitleEscrowSettlement("revoked-fact", { grossRevenueKrw: 1_000_000 });
    expect(escrow.action).toBe("release");
    expect(controller.getTitleCreatorAlerts("revoked-fact")[0].kind).toBe("reissuance-restored");
  });

  it("법무 보류로 무너진 단계별 검수를 다시 밝히면 10단계 인증으로 되살아난다", async () => {
    const { controller } = await revokedHarness("manual-compliance-hold");

    const reissued = await controller.reissueTitleTrustSeal("revoked-fact", { ...REISSUE_BODY, verifiedStagesCount: 10 });

    expect(reissued.effectiveLevel).toBe("verified-10-stage");
    expect(reissued.seal.verifiedStagesCount).toBe(10);
  });

  it.each([
    ["철회 사유와 관련 없는 항목", "font-license-expired", { voiceConsentVerified: true }],
    ["전체 단계 수를 넘는 확인 단계", "manual-compliance-hold", { verifiedStagesCount: 11 }],
  ] as const)("재발급에서 %s을 밝히면 400이고 인증·알림을 바꾸지 않는다", async (_label, reasonCode, redeclared) => {
    const { controller, repository, issued } = await revokedHarness(reasonCode);

    await expect(
      controller.reissueTitleTrustSeal("revoked-fact", { ...REISSUE_BODY, ...redeclared }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(await repository.findSupersededSealHash("revoked-fact")).toBeNull();
    expect((await repository.findSealBySlug("revoked-fact"))?.sealDigestHash).toBe(issued.seal.sealDigestHash);
    expect((await controller.getTitleTrustSeal("revoked-fact")).effectiveStatus).toBe("revoked");
    expect(controller.getTitleCreatorAlerts("revoked-fact")).toHaveLength(1);
  });

  it("철회되지 않은 인증은 재발급에서 확인 항목을 다시 밝힐 수 없다(400)", async () => {
    const { controller } = createHarness();
    await controller.issueTitleTrustSeal("active-title", { seriesTitle: "활성 인증작", verifiedStagesCount: 4 });

    await expect(
      controller.reissueTitleTrustSeal("active-title", { ...REISSUE_BODY, commercialAssetsCleared: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("정산은 인증 수준에 오른 활성 인증에서만 지급한다", () => {
  it("활성이어도 미인증 수준(unverified) 인증이면 지급하지 않고 보류한다", async () => {
    const { controller } = createHarness();
    const issued = await controller.issueTitleTrustSeal("unverified-title", { seriesTitle: "제목만 있는 작품" });
    expect(issued).toMatchObject({ effectiveStatus: "active", effectiveLevel: "unverified" });

    const escrow = await controller.executeTitleEscrowSettlement("unverified-title", {
      grossRevenueKrw: 10_000_000,
      unrecoupedAdvanceKrw: 2_000_000,
      creatorSplitPercent: 60,
    });

    expect(escrow).toMatchObject({
      action: "hold",
      grossRevenueKrw: 10_000_000,
      advanceRecoupedKrw: 0,
      creatorPayoutKrw: 0,
      studioShareKrw: 0,
    });
    expect(escrow.reason).toContain("미인증 수준");
  });

  it("상업 소재를 확인한 인증(verified-commercial)은 지급한다", async () => {
    const { controller } = createHarness();
    await controller.issueTitleTrustSeal("commercial-title", {
      seriesTitle: "상업 소재 확인작",
      verifiedStagesCount: 4,
      commercialAssetsCleared: true,
    });

    const escrow = await controller.executeTitleEscrowSettlement("commercial-title", {
      grossRevenueKrw: 1_000_000,
      creatorSplitPercent: 60,
    });

    expect(escrow).toMatchObject({ action: "release", creatorPayoutKrw: 600_000, studioShareKrw: 400_000 });
  });

  it("공개 신뢰 배지 조회 라우트는 뷰어 무관 공개 SWR Cache-Control 메타데이터를 선언한다", () => {
    const headers = Reflect.getMetadata(
      HEADERS_METADATA,
      IpGovernanceController.prototype.getTitleTrustSeal,
    ) as Array<{ name: string; value: string }> | undefined;

    expect(headers).toContainEqual({
      name: "Cache-Control",
      value: "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
    });
  });
});
