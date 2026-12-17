import {
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";


import { CreatorService } from "../../../../../../apps/api/src/modules/creator/creator.service";
import {
  STUDIO_VOICE_BYTES_PER_GB,
  STUDIO_VOICE_DEFAULT_STUN_URL,
  STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB,
  StudioVoiceIcePolicyService,
  issueStudioVoiceIcePolicy,
  resolveStudioVoiceIceConfiguration,
  type StudioVoiceIceConfiguration,
} from "../../../../../../apps/api/src/modules/creator/studio-voice-ice-policy.service";
import { StudioVoiceIcePolicyResponseSchema } from "../../../../../../apps/web/src/shared/lib/studio-voice-ice-policy-contract";

/** 배포 환경 변수가 하나도 없을 때 서버가 쓰는 구성. TURN은 무료 한도 가드 뒤에서만 쓴다. */
const DEFAULT_CONFIGURATION: StudioVoiceIceConfiguration = {
  stunUrls: [STUDIO_VOICE_DEFAULT_STUN_URL],
  turnUrls: [],
  turnSharedSecret: null,
  turnConfigAttempted: false,
  turnConfigValid: false,
  turnFreeTierOnly: true,
  turnMonthlyFreeCapGb: STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB,
  turnTtlSeconds: 600,
  trackedMonthlyRelayBytes: null,
  production: false,
};

function configuration(
  overrides: Partial<StudioVoiceIceConfiguration> = {}
): StudioVoiceIceConfiguration {
  return { ...DEFAULT_CONFIGURATION, ...overrides };
}

function team(options: { userId: string; workId: string; role?: string }) {
  const role = options.role ?? "editor";
  return {
    workId: options.workId,
    viewer: {
      userId: options.userId,
      role,
      status: "active",
      capabilities: {
        view: true,
        comment: role !== "viewer",
        edit: role === "editor" || role === "admin" || role === "owner",
        manageMembers: role === "admin" || role === "owner",
        respondInvite: false,
      },
    },
    members: [],
  };
}

describe("Studio voice ICE configuration", () => {
  it("defaults to the Cloudflare STUN without contacting third parties", () => {
    expect(resolveStudioVoiceIceConfiguration({})).toEqual(DEFAULT_CONFIGURATION);
    expect(STUDIO_VOICE_DEFAULT_STUN_URL).toBe("stun:stun.cloudflare.com:3478");
  });

  it("parses, deduplicates and bounds deployment-owned STUN settings", () => {
    expect(resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_STUN_URLS: "stun:voice.example.com, stun:voice.example.com stun:voice2.example.com:3478",
    })).toEqual(configuration({
      stunUrls: ["stun:voice.example.com", "stun:voice2.example.com:3478"],
    }));
  });

  it("reads deployment TURN settings without failing and keeps relay usage unknown", () => {
    // 2026-12-02부터 TURN은 무료 한도 가드 뒤에서만 쓴다. 구성은 TURN 변수를 읽지만 월 릴레이
    // 사용량을 계측하지 않으면 값이 비어 있어, 발급은 STUN 전용으로 남는다(아래 발급 시험).
    // 예전 STUDIO_VOICE_TURN_REQUIRED 변수가 남아 있어도 오류 없이 무시한다.
    const secret = "x".repeat(40);
    expect(resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_TURN_URLS: "turn:voice.example.com?transport=udp",
      STUDIO_VOICE_TURN_SHARED_SECRET: secret,
      STUDIO_VOICE_TURN_REQUIRED: "true",
      STUDIO_VOICE_TURN_TTL_SECONDS: "600",
    })).toEqual(configuration({
      turnUrls: ["turn:voice.example.com?transport=udp"],
      turnSharedSecret: secret,
      turnConfigAttempted: true,
      turnConfigValid: true,
    }));
    expect(resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
    })).toMatchObject({ production: true });
  });

  it("rejects non-STUN addresses in the STUN setting", () => {
    expect(() => resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_STUN_URLS: "https://voice.example.com",
    })).toThrow();
    expect(() => resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_STUN_URLS: "turn:voice.example.com:3478",
    })).toThrow(/stun:/u);
    expect(() => resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_STUN_URLS: "stun:user@voice.example.com",
    })).toThrow();
  });
});

describe("Studio voice ICE policy issuance", () => {
  it("issues a STUN-only policy with no credentials and no expiry", () => {
    const nowMs = Date.parse("2026-07-18T08:00:00.000Z");
    const policy = issueStudioVoiceIcePolicy({
      configuration: configuration({ stunUrls: ["stun:voice.example.com"] }),
      userId: "private-user-id",
      workId: "private-work-id",
      nowMs,
    });

    expect(StudioVoiceIcePolicyResponseSchema.parse(policy)).toEqual(policy);
    expect(policy).toEqual({
      version: 1,
      mode: "stun",
      transportPolicy: "all",
      iceServers: [{ urls: ["stun:voice.example.com"] }],
      issuedAt: "2026-07-18T08:00:00.000Z",
      expiresAt: null,
      ttlSeconds: 0,
      turnQuotaGuard: {
        freeTierOnly: true,
        monthlyFreeTierLimitGb: 1000,
        safetyCeilingGb: 800,
        trackedMonthlyUsedGb: null,
        utilizationRatio: null,
        turnAllowed: false,
        downgradedToStun: false,
        ttlClampedSeconds: 0,
        reason: "stun-only-default",
        guaranteedOverageUsd: 0,
      },
    });
    expect(JSON.stringify(policy)).not.toMatch(/turn:|username|credential/);
  });

  it("never issues TURN credentials while monthly relay usage is not tracked", () => {
    const configurationFromEnv = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
      STUDIO_VOICE_TURN_URLS: "turn:voice.example.com?transport=udp",
      STUDIO_VOICE_TURN_SHARED_SECRET: "x".repeat(40),
      STUDIO_VOICE_TURN_REQUIRED: "true",
    });
    const policy = issueStudioVoiceIcePolicy({
      configuration: configurationFromEnv,
      userId: "user-1",
      workId: "work-1",
      nowMs: 1,
    });
    expect(StudioVoiceIcePolicyResponseSchema.parse(policy)).toEqual(policy);
    expect(policy.mode).toBe("stun");
    expect(policy.turnQuotaGuard).toMatchObject({
      turnAllowed: false,
      downgradedToStun: true,
      reason: "turn-downgraded-budget-unknown",
      guaranteedOverageUsd: 0,
    });
    expect(JSON.stringify(policy.iceServers)).not.toContain("turn:");
  });

  it("issues short-lived TURN credentials the web contract accepts only below the free-tier ceiling", () => {
    const configured = resolveStudioVoiceIceConfiguration({
      STUDIO_VOICE_TURN_URLS: "turn:voice.example.com?transport=udp",
      STUDIO_VOICE_TURN_SHARED_SECRET: "x".repeat(40),
    });
    const issue = (usedGb: number) => issueStudioVoiceIcePolicy({
      configuration: configured,
      userId: "private-user-id",
      workId: "private-work-id",
      nowMs: Date.parse("2026-12-02T00:00:00.000Z"),
      trackedMonthlyRelayBytes: usedGb * STUDIO_VOICE_BYTES_PER_GB,
    });

    const within = issue(100);
    expect(StudioVoiceIcePolicyResponseSchema.parse(within)).toEqual(within);
    expect(within.mode).toBe("turn");
    expect(within.ttlSeconds).toBe(600);
    expect(within.expiresAt).toBe("2026-12-02T00:10:00.000Z");
    expect(within.iceServers[0]).toEqual({ urls: [STUDIO_VOICE_DEFAULT_STUN_URL] });
    expect(within.iceServers[1]).toMatchObject({
      urls: ["turn:voice.example.com?transport=udp"],
      credentialType: "password",
    });
    expect(JSON.stringify(within)).not.toContain("private-user-id");
    expect(within.turnQuotaGuard).toMatchObject({ turnAllowed: true, reason: "turn-within-free-tier" });

    const atCeiling = issue(STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB);
    expect(StudioVoiceIcePolicyResponseSchema.parse(atCeiling)).toEqual(atCeiling);
    expect(atCeiling.mode).toBe("stun");
    expect(JSON.stringify(atCeiling.iceServers)).not.toContain("turn:");
    expect(atCeiling.turnQuotaGuard).toMatchObject({ turnAllowed: false, downgradedToStun: true });
  });
});

describe("StudioVoiceIcePolicyService", () => {
  it("rate-limits screen-share ICE issuance per user and work", async () => {
    const userId = "screen-rate-user-unique-0720";
    const workId = "screen-rate-work-unique-0720";
    const getWorkTeam = vi.fn().mockResolvedValue(team({ userId, workId }));
    const service = new StudioVoiceIcePolicyService(
      { getWorkTeam } as unknown as CreatorService,
      configuration()
    );

    for (let count = 0; count < 12; count += 1) {
      await expect(service.issueScreenShare(userId, workId)).resolves.toMatchObject({
        mode: "stun",
      });
    }
    await expect(service.issueScreenShare(userId, workId)).rejects.toBeInstanceOf(
      HttpException
    );
    expect(getWorkTeam).toHaveBeenCalledTimes(12);
  });

  it("issues screen-share ICE policies to active viewers", async () => {
    const userId = "screen-viewer-unique-a";
    const workId = "screen-work-unique-a";
    const getWorkTeam = vi.fn().mockResolvedValue(team({
      userId,
      workId,
      role: "viewer",
    }));
    const service = new StudioVoiceIcePolicyService(
      { getWorkTeam } as unknown as CreatorService,
      configuration()
    );

    await expect(service.issueScreenShare(userId, workId)).resolves.toMatchObject({
      mode: "stun",
    });
    expect(getWorkTeam).toHaveBeenCalledTimes(1);
  });

  it("fails closed when a screen-share ICE caller has no active view capability", async () => {
    const userId = "screen-revoked-unique-a";
    const workId = "screen-work-unique-b";
    const snapshot = team({ userId, workId, role: "viewer" });
    const getWorkTeam = vi.fn().mockResolvedValue({
      ...snapshot,
      viewer: {
        ...snapshot.viewer,
        capabilities: { ...snapshot.viewer.capabilities, view: false },
      },
    });
    const service = new StudioVoiceIcePolicyService(
      { getWorkTeam } as unknown as CreatorService,
      configuration()
    );

    await expect(service.issueScreenShare(userId, workId)).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it("keeps production screen sharing on the zero-relay-cost STUN-only path", async () => {
    const userId = "screen-production-unique-a";
    const workId = "screen-production-work-unique-a";
    const getWorkTeam = vi.fn().mockResolvedValue(team({ userId, workId }));
    const service = new StudioVoiceIcePolicyService(
      { getWorkTeam } as unknown as CreatorService,
      configuration({ production: true })
    );

    await expect(service.issueScreenShare(userId, workId)).resolves.toMatchObject({
      mode: "stun",
      iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
    });
  });
});
