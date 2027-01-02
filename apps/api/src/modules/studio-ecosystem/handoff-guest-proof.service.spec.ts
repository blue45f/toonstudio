import { ForbiddenException } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";

import { HandoffProofAndGuestController } from "./handoff-guest-proof.controller";
import {
  HANDOFF_PROOF_STORE_MAX_ENTRIES,
  HandoffProofAndGuestService,
} from "./handoff-guest-proof.service";
import { PlazaHandoffOpsController } from "./plaza-handoff-ops.controller";
import { StudioEcosystemModule } from "./studio-ecosystem.module";

function makeService(isOwner: (actor: string, workspaceId: string) => boolean = (actor) => actor === "owner-1") {
  return new HandoffProofAndGuestService({
    async withWorkspaceOwner<T>(actor: string, workspaceId: string, action: () => T): Promise<T> {
      if (!isOwner(actor, workspaceId)) throw new ForbiddenException("작업방 소유자만 접근할 수 있어요.");
      return action();
    },
  });
}

describe("StudioEcosystemModule", () => {
  it("registers HandoffProofAndGuestController and HandoffProofAndGuestService on the public module", () => {
    const controllers = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, StudioEcosystemModule);
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, StudioEcosystemModule);
    const exportsMeta = Reflect.getMetadata(MODULE_METADATA.EXPORTS, StudioEcosystemModule);
    expect(controllers).toContain(PlazaHandoffOpsController);
    expect(controllers).toContain(HandoffProofAndGuestController);
    expect(providers).toContain(HandoffProofAndGuestService);
    expect(exportsMeta).toContain(HandoffProofAndGuestService);
  });
});

describe("HandoffProofAndGuestService", () => {
  it("issues and verifies SHA-256 Rights BOM delivery certificate and blocks unverified assets", () => {
    const svc = makeService();

    expect(() =>
      svc.issueDeliveryRightsCertificate({
        workTitle: "게이트 브레이커",
        episodeLabel: "48화 최종",
        creatorName: "김희준",
        verifiedAssets: [
          {
            assetName: "미확인_외부폰트.otf",
            category: "font",
            licenseType: "unknown",
            licenseVerified: false,
          },
        ],
        zeroUnauthorizedAiConfirmed: true,
      }, "issuer-1"),
    ).toThrow(/사용권 미확인 소재/);

    const cert = svc.issueDeliveryRightsCertificate({
      workTitle: "게이트 브레이커",
      episodeLabel: "48화 최종",
      creatorName: "김희준",
      verifiedAssets: [
        {
          assetName: "교실_복도_세미나룸.glb",
          category: "3d-bg",
          licenseType: "스튜디오 상용 영구권",
          licenseVerified: true,
        },
        {
          assetName: "본문_말풍선_서체",
          category: "font",
          licenseType: "OFL-1.1",
          licenseVerified: true,
        },
      ],
      zeroUnauthorizedAiConfirmed: true,
    }, "issuer-1");

    expect(cert.sha256Digest).toHaveLength(64);
    expect(cert.assetCount).toBe(2);
    expect(
      svc.verifyDeliveryRightsCertificate(cert.certificateId, cert.sha256Digest)
        .valid,
    ).toBe(true);
    expect(
      svc.verifyDeliveryRightsCertificate(cert.certificateId, "0".repeat(64))
        .valid,
    ).toBe(false);
    expect(svc.verifyDeliveryRightsCertificate(cert.certificateId).valid).toBe(false);
    expect(cert.attestationBasis).toBe("issuer-declared");
    expect(() => svc.issueDeliveryRightsCertificate({
      workTitle: "x", episodeLabel: "1화", creatorName: "y",
      verifiedAssets: [], zeroUnauthorizedAiConfirmed: true,
    }, undefined)).toThrow(/로그인/);
  });

  it("requires an exact positive integer review cut without changing shared TTL rounding", () => {
    const svc = makeService();
    const link = svc.createGuestReviewLink({ workspaceId: "fixture", episodeCutLabel: "fixture", ttlHours: 24.3 }, "owner-1");
    for (const cutNumber of [undefined, Number.NaN, Infinity, 0, 0.6, 1.2, 100000.1, 100001, "8"]) {
      expect(() => svc.submitGuestReviewPin(link.token!, { reviewerLabel: "fixture", cutNumber: cutNumber as number, noteKo: "fixture" })).toThrow();
    }
    expect(svc.getGuestReviewSession(link.token!).pins).toHaveLength(0);
    for (const cutNumber of [1, 8, 100000]) svc.submitGuestReviewPin(link.token!, { reviewerLabel: "fixture", cutNumber, noteKo: "fixture" });
    expect(svc.getGuestReviewSession(link.token!).pins.map(pin => pin.cutNumber)).toEqual([1, 8, 100000]);
    expect(Date.parse(link.expiresAt) - Date.parse(link.createdAt)).toBe(24 * 3600000);
  });

  it("mints zero-signup guest review link, accepts mandatory pin, and blocks access immediately on revoke", () => {
    const svc = makeService();
    const link = svc.createGuestReviewLink({
      workspaceId: "ws-ep48",
      episodeCutLabel: "48화 08~12컷 비교 검수",
      ttlHours: 24,
    }, "pd-kim");

    expect(link.token?.startsWith("grv_")).toBe(true);
    expect(link.token!.length).toBeGreaterThan(40);
    expect(svc.getGuestReviewSession(link.token!).token).toBeUndefined();
    const withPin = svc.submitGuestReviewPin(link.token!, {
      reviewerLabel: "원작사 담당 편집자",
      cutNumber: 8,
      noteKo: "책상 위 소품 그림자 방향만 창가 쪽으로 맞춰 주세요.",
      mandatory: true,
    });
    expect(withPin.pins).toHaveLength(1);
    expect(withPin.pins[0]?.mandatory).toBe(true);

    expect(() => svc.revokeGuestReviewLink(link.token!, "other-user")).toThrow(/만 회수/);
    svc.revokeGuestReviewLink(link.token!, "pd-kim");
    expect(() => svc.getGuestReviewSession(link.token!)).toThrow(
      /회수된 외부 검수 링크/,
    );
  });

  it("stores studio BYOK routing mode with masked 4-char hint only and zero raw secret retention", async () => {
    const svc = makeService();
    const policy = await svc.configureStudioByokPolicy({
      workspaceId: "ws-ep48",
      enabled: true,
      provider: "openai",
      keyTailHint: "sk-proj-super-secret-9A7F",
    }, "owner-1");

    expect(policy.enabled).toBe(true);
    expect(policy.maskedKeyHint).toBe("****-9A7F");
    expect(JSON.stringify(policy)).not.toContain("super-secret");
    expect(policy.platformTokenChargeKrw).toBe(0);
  });

  it("팀 소유자가 아닌 사람은 설정이 비어 있어도 읽거나 설정할 수 없다", async () => {
    const svc = makeService();
    const input = { workspaceId: "team-owned", enabled: true, provider: "gemini" as const };
    await expect(Promise.resolve().then(() => svc.getStudioByokPolicy(input.workspaceId, "member-1"))).rejects.toMatchObject({ status: 403 });
    await expect(Promise.resolve().then(() => svc.configureStudioByokPolicy(input, "member-1"))).rejects.toMatchObject({ status: 403 });
    await expect(svc.configureStudioByokPolicy(input, "owner-1")).resolves.toMatchObject({ enabled: true });
  });

  it("작업방 소유권 이전 뒤 이전 키 힌트를 숨기고 새 소유자만 변경할 수 있다", async () => {
    let owner = "owner-1";
    const svc = makeService((actor) => actor === owner);
    const input = { workspaceId: "team-owned", enabled: true, provider: "gemini" as const, keyTailHint: "A1B2" };
    await svc.configureStudioByokPolicy(input, owner);
    owner = "owner-2";
    await expect(Promise.resolve().then(() => svc.getStudioByokPolicy(input.workspaceId, "owner-1"))).rejects.toMatchObject({ status: 403 });
    await expect(svc.getStudioByokPolicy(input.workspaceId, owner)).resolves.toMatchObject({ enabled: false, maskedKeyHint: null });
    await expect(svc.configureStudioByokPolicy({ ...input, keyTailHint: "C3D4" }, owner)).resolves.toMatchObject({ maskedKeyHint: "****-C3D4" });
  });

  it("정책 쓰기는 요청 본문의 작업방 대신 검증된 경로 작업방을 사용한다", async () => {
    const ctrl = new HandoffProofAndGuestController(makeService((actor, id) => actor === "owner-1" && id === "team-owned"));
    const body = { workspaceId: "other-team", enabled: true, provider: "gemini" as const };
    await expect(Promise.resolve().then(() => ctrl.configureByokPolicy("owner-1", "team-owned", body)))
      .resolves.toMatchObject({ workspaceId: "team-owned" });
  });

  it("가득 차면 남의 기록을 밀어내지 않고 새 발급을 거절한다", () => {
    const svc = makeService();
    const firstLink = svc.createGuestReviewLink(
      { workspaceId: "ws-oldest", episodeCutLabel: "1화" },
      "pd-0",
    );
    for (let i = 1; i < HANDOFF_PROOF_STORE_MAX_ENTRIES; i += 1) {
      svc.createGuestReviewLink(
        { workspaceId: `ws-${i}`, episodeCutLabel: `${i + 1}화` },
        "pd-loop",
      );
    }
    expect(() =>
      svc.createGuestReviewLink(
        { workspaceId: "ws-overflow", episodeCutLabel: "넘침" },
        "pd-loop",
      ),
    ).toThrow(/가득/);
    expect(svc.getGuestReviewSession(firstLink.token!).workspaceId).toBe("ws-oldest");
  });
});
