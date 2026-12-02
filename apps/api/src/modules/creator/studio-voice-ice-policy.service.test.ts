import { describe, expect, it, vi } from "vitest";

import type { CreatorService } from "./creator.service";
import {
  STUDIO_VOICE_BYTES_PER_GB,
  STUDIO_VOICE_DEFAULT_STUN_URL,
  STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB,
  STUDIO_VOICE_TURN_MAX_FREE_CAP_GB,
  STUDIO_VOICE_TURN_MAX_FREE_TIER_TTL_SECONDS,
  StudioVoiceIcePolicyService,
  evaluateStudioVoiceTurnQuotaGuard,
  issueStudioVoiceIcePolicy,
  resolveStudioVoiceIceConfiguration,
} from "./studio-voice-ice-policy.service";

const NOW_MS = Date.parse("2026-10-11T00:00:00.000Z");
const STRONG_TURN_SECRET = "voice-turn-secret-at-least-thirty-two-characters";

describe("resolveStudioVoiceIceConfiguration", () => {
  it("STUN 미설정 시 Cloudflare STUN과 800GB(80%) 기본 무료 상한을 쓴다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
    });
    expect(configuration.stunUrls).toEqual([STUDIO_VOICE_DEFAULT_STUN_URL]);
    expect(STUDIO_VOICE_DEFAULT_STUN_URL).toBe("stun:stun.cloudflare.com:3478");
    expect(configuration.turnFreeTierOnly).toBe(true);
    expect(configuration.turnMonthlyFreeCapGb).toBe(STUDIO_VOICE_TURN_DEFAULT_FREE_CAP_GB);
    expect(configuration.turnMonthlyFreeCapGb).toBe(800);
    expect(configuration.turnTtlSeconds).toBeLessThanOrEqual(
      STUDIO_VOICE_TURN_MAX_FREE_TIER_TTL_SECONDS
    );
  });

  it("STUDIO_VOICE_STUN_URLS 설정을 그대로 반영한다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_STUN_URLS: "stun:voice.example.com:3478, stun:voice2.example.com:3478",
    });
    expect(configuration.stunUrls).toEqual([
      "stun:voice.example.com:3478",
      "stun:voice2.example.com:3478",
    ]);
  });

  it("STUN 설정에 turn: 주소가 섞이면 거부한다", () => {
    expect(() =>
      resolveStudioVoiceIceConfiguration({
        NODE_ENV: "test",
        STUDIO_VOICE_STUN_URLS: "turn:voice.example.com:3478",
      })
    ).toThrow();
  });

  it("월 무료 상한은 950GB 이하로 클램프하고 비정상 값은 0GB로 fail-closed 차단한다", () => {
    const overMax = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB: "2500",
    } as NodeJS.ProcessEnv);
    expect(overMax.turnMonthlyFreeCapGb).toBe(STUDIO_VOICE_TURN_MAX_FREE_CAP_GB);
    expect(overMax.turnMonthlyFreeCapGb).toBe(950);

    const custom = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB: "700",
    } as NodeJS.ProcessEnv);
    expect(custom.turnMonthlyFreeCapGb).toBe(700);

    const negative = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB: "-50",
    } as NodeJS.ProcessEnv);
    expect(negative.turnMonthlyFreeCapGb).toBe(0);

    const invalid = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_MONTHLY_FREE_CAP_GB: "not-a-number",
    } as NodeJS.ProcessEnv);
    expect(invalid.turnMonthlyFreeCapGb).toBe(0);
  });

  it("단기 TURN 자격 TTL은 900초(15분) 이하로 강제 클램프한다", () => {
    const hugeTtl = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_TTL_SECONDS: "86400",
    } as NodeJS.ProcessEnv);
    expect(hugeTtl.turnTtlSeconds).toBe(900);

    const tinyTtl = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_TTL_SECONDS: "10",
    } as NodeJS.ProcessEnv);
    expect(tinyTtl.turnTtlSeconds).toBe(60);
  });
});

describe("issueStudioVoiceIcePolicy — 무료 한도 STUN/TURN 0원 방어 가드", () => {
  it("기본 미설정 시 STUN 전용 모드로 발급하고 자격증명을 만들지 않는다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({ NODE_ENV: "test" });
    const policy = issueStudioVoiceIcePolicy({
      configuration,
      userId: "user-1",
      workId: "work-1",
      nowMs: NOW_MS,
    });
    expect(policy.mode).toBe("stun");
    expect(policy.transportPolicy).toBe("all");
    expect(policy.iceServers).toEqual([
      { urls: ["stun:stun.cloudflare.com:3478"] },
    ]);
    expect(policy.expiresAt).toBeNull();
    expect(policy.ttlSeconds).toBe(0);
    expect(policy.turnQuotaGuard).toMatchObject({
      freeTierOnly: true,
      monthlyFreeTierLimitGb: 1000,
      safetyCeilingGb: 800,
      turnAllowed: false,
      downgradedToStun: false,
      reason: "stun-only-default",
      guaranteedOverageUsd: 0,
    });
    expect(JSON.stringify(policy)).not.toMatch(/turn:|credential/);
  });

  it("TURN 변수가 있어도 월 사용량이 미확인(unknown)이면 fail-closed로 STUN 전용 강등한다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "test",
      STUDIO_VOICE_TURN_URLS: "turn:voice.example.com:3478",
      STUDIO_VOICE_TURN_SHARED_SECRET: STRONG_TURN_SECRET,
      STUDIO_VOICE_TURN_FREE_TIER_ONLY: "true",
    } as NodeJS.ProcessEnv);
    const policy = issueStudioVoiceIcePolicy({
      configuration,
      userId: "user-1",
      workId: "work-1",
      nowMs: NOW_MS,
    });
    expect(policy.mode).toBe("stun");
    expect(policy.transportPolicy).toBe("all");
    expect(policy.iceServers).toEqual([{ urls: [STUDIO_VOICE_DEFAULT_STUN_URL] }]);
    expect(policy.turnQuotaGuard).toMatchObject({
      turnAllowed: false,
      downgradedToStun: true,
      trackedMonthlyUsedGb: null,
      reason: "turn-downgraded-budget-unknown",
      guaranteedOverageUsd: 0,
    });
    expect(JSON.stringify(policy.iceServers)).not.toContain("turn:");
  });

  it("월 사용량이 800GB(80%) 안전 상한 미만일 때만 STUN 우선 + 900초 이하 단기 TURN 자격을 발급한다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
      STUDIO_VOICE_TURN_URLS:
        "turn:turn.cloudflare.com:3478?transport=udp,turns:turn.cloudflare.com:5349?transport=tcp",
      STUDIO_VOICE_TURN_SHARED_SECRET: STRONG_TURN_SECRET,
      STUDIO_VOICE_TURN_TTL_SECONDS: "3600",
      STUDIO_VOICE_TURN_FREE_TIER_ONLY: "true",
      STUDIO_VOICE_TURN_MONTHLY_USED_GB: "250",
    } as NodeJS.ProcessEnv);

    const policy = issueStudioVoiceIcePolicy({
      configuration,
      userId: "creator-secret-id",
      workId: "work-secret-id",
      nowMs: NOW_MS,
    });

    expect(policy.mode).toBe("turn");
    expect(policy.transportPolicy).toBe("all");
    expect(policy.ttlSeconds).toBe(900);
    expect(policy.expiresAt).toBe("2026-10-11T00:15:00.000Z");
    // STUN이 반드시 첫 번째 항목이어서 P2P 직결을 우선 시도한다.
    expect(policy.iceServers[0]).toEqual({ urls: [STUDIO_VOICE_DEFAULT_STUN_URL] });
    expect(policy.iceServers[1]).toMatchObject({
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turns:turn.cloudflare.com:5349?transport=tcp",
      ],
      credentialType: "password",
    });
    expect(policy.iceServers[1]?.username).not.toContain("creator-secret-id");
    expect(policy.iceServers[1]?.username).not.toContain("work-secret-id");
    expect(policy.turnQuotaGuard).toMatchObject({
      freeTierOnly: true,
      monthlyFreeTierLimitGb: 1000,
      safetyCeilingGb: 800,
      trackedMonthlyUsedGb: 250,
      utilizationRatio: 0.25,
      turnAllowed: true,
      downgradedToStun: false,
      ttlClampedSeconds: 900,
      reason: "turn-within-free-tier",
      guaranteedOverageUsd: 0,
    });
  });

  it("월 릴레이 사용량이 800GB(80%) 안전 상한에 도달하거나 초과하면 TURN 서버를 제거하고 STUN 전용으로 자동 강등한다", () => {
    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
      STUDIO_VOICE_TURN_URLS: "turns:turn.cloudflare.com:5349?transport=tcp",
      STUDIO_VOICE_TURN_SHARED_SECRET: STRONG_TURN_SECRET,
      STUDIO_VOICE_TURN_FREE_TIER_ONLY: "true",
    } as NodeJS.ProcessEnv);

    // 799.999 GB -> 아직 무료 안전 상한 미만
    const justUnder = issueStudioVoiceIcePolicy({
      configuration,
      userId: "user-1",
      workId: "work-1",
      nowMs: NOW_MS,
      trackedMonthlyRelayBytes: 799_999_000_000,
    });
    expect(justUnder.mode).toBe("turn");
    expect(justUnder.turnQuotaGuard?.turnAllowed).toBe(true);

    // 정확히 800 GB(80%) 도달 -> 즉시 TURN 제거 + STUN 전용 강등
    const atCeiling = issueStudioVoiceIcePolicy({
      configuration,
      userId: "user-1",
      workId: "work-1",
      nowMs: NOW_MS,
      trackedMonthlyRelayBytes: 800 * STUDIO_VOICE_BYTES_PER_GB,
    });
    expect(atCeiling.mode).toBe("stun");
    expect(atCeiling.transportPolicy).toBe("all");
    expect(atCeiling.iceServers).toEqual([{ urls: [STUDIO_VOICE_DEFAULT_STUN_URL] }]);
    expect(atCeiling.expiresAt).toBeNull();
    expect(atCeiling.ttlSeconds).toBe(0);
    expect(atCeiling.turnQuotaGuard).toMatchObject({
      safetyCeilingGb: 800,
      trackedMonthlyUsedGb: 800,
      utilizationRatio: 0.8,
      turnAllowed: false,
      downgradedToStun: true,
      ttlClampedSeconds: 0,
      reason: "turn-downgraded-budget-ceiling",
      guaranteedOverageUsd: 0,
    });
    expect(JSON.stringify(atCeiling)).not.toMatch(/turn:|turns:|credential/);
  });

  it("약한 TURN 시크릿이나 잘못된 TURN URL은 예외를 던지지 않고 STUN 전용으로 fail-closed 강등한다", () => {
    const weakSecretConfig = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
      STUDIO_VOICE_TURN_URLS: "turns:turn.cloudflare.com:5349?transport=tcp",
      STUDIO_VOICE_TURN_SHARED_SECRET: "too-short",
      STUDIO_VOICE_TURN_MONTHLY_USED_GB: "10",
    } as NodeJS.ProcessEnv);

    const guard = evaluateStudioVoiceTurnQuotaGuard({ configuration: weakSecretConfig });
    expect(guard.turnAllowed).toBe(false);
    expect(guard.downgradedToStun).toBe(true);
    expect(guard.reason).toBe("turn-downgraded-invalid-config");
    expect(weakSecretConfig.turnSharedSecret).toBeNull();

    const policy = issueStudioVoiceIcePolicy({
      configuration: weakSecretConfig,
      userId: "user-1",
      workId: "work-1",
      nowMs: NOW_MS,
    });
    expect(policy.mode).toBe("stun");
    expect(JSON.stringify(policy)).not.toContain("too-short");
  });

  it("StudioVoiceIcePolicyService는 화면 공유(대용량 영상)를 항상 STUN 전용으로 강등하고 런타임 누적 사용량 초과 시 음성도 즉시 강등한다", async () => {
    const creatorService = {
      getWorkTeam: vi.fn().mockResolvedValue({
        workId: "work-zero-overage",
        viewer: {
          userId: "creator-1",
          status: "active",
          capabilities: { view: true },
        },
      }),
    } as unknown as CreatorService;

    const configuration = resolveStudioVoiceIceConfiguration({
      NODE_ENV: "production",
      STUDIO_VOICE_TURN_URLS: "turns:turn.cloudflare.com:5349?transport=tcp",
      STUDIO_VOICE_TURN_SHARED_SECRET: STRONG_TURN_SECRET,
      STUDIO_VOICE_TURN_MONTHLY_USED_GB: "790",
    } as NodeJS.ProcessEnv);

    const service = new StudioVoiceIcePolicyService(creatorService, configuration);

    // 1. 화면 공유는 무료 예산이 남아도 대용량 비디오 릴레이 방지를 위해 항상 STUN 전용
    const screenPolicy = await service.issueScreenShare("creator-1", "work-zero-overage");
    expect(screenPolicy.mode).toBe("stun");
    expect(screenPolicy.transportPolicy).toBe("all");
    expect(screenPolicy.turnQuotaGuard?.reason).toBe("turn-downgraded-heavy-media");
    expect(JSON.stringify(screenPolicy.iceServers)).not.toMatch(/turn:|turns:/);

    // 2. 저대역폭 음성은 790 GB < 800 GB이므로 단기 TURN 허용
    const voiceBeforeCap = await service.issueVoice("creator-1", "work-zero-overage");
    expect(voiceBeforeCap.mode).toBe("turn");
    expect(voiceBeforeCap.ttlSeconds).toBeLessThanOrEqual(900);

    // 3. 런타임 10 GB 누적 -> 800 GB 도달 즉시 STUN 전용으로 강등
    service.recordMonthlyRelayBytes(10 * STUDIO_VOICE_BYTES_PER_GB);
    const voiceAtCap = await service.issueVoice("creator-1", "work-zero-overage");
    expect(voiceAtCap.mode).toBe("stun");
    expect(voiceAtCap.turnQuotaGuard?.reason).toBe("turn-downgraded-budget-ceiling");
    expect(JSON.stringify(voiceAtCap.iceServers)).not.toMatch(/turn:|turns:/);

    // 4. 비정상(NaN) 계측값 주입 -> fail-closed unknown 차단
    service.setTrackedMonthlyRelayBytes(Number.NaN);
    expect(service.getTurnQuotaGuard().reason).toBe("turn-downgraded-budget-unknown");
    expect(service.getTurnQuotaGuard().turnAllowed).toBe(false);
  });
});
