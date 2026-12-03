import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";

import { StudioAiModule } from "./studio-ai.module";
import { StudioLoraEligibilitySchema } from "./studio-lora-eligibility.dto";
import {
  DEFAULT_LORA_GPU_GUARD_CONFIG,
  POST_UPGRADE_COOLDOWN_MS,
  STUDIO_LORA_GPU_GUARD_CONFIG,
  StudioLoraGpuQuotaGuard,
  resolveLoraGpuGuardConfigFromEnv,
  type LoraGpuAdmissionRequest,
} from "./studio-lora-gpu-quota-guard";
import { StudioFreeAiController } from "./studio-openai-creative-assist.controller";
import { StudioOpenAiCreativeAssistService } from "./studio-openai-creative-assist.service";

import type { Response } from "express";

function createResponseMock() {
  const status = vi.fn().mockReturnThis();
  const response = { status } as unknown as Response;
  return { response, status };
}

describe("StudioLoraGpuQuotaGuard NestJS 실전 배선 및 /api/studio/ai/lora-quota-status", () => {
  it("StudioAiModule 메타데이터에 StudioLoraGpuQuotaGuard와 config 프로바이더가 실제 등록되어 있다", () => {
    const providers = Reflect.getMetadata("providers", StudioAiModule) as unknown[];
    const controllers = Reflect.getMetadata("controllers", StudioAiModule) as unknown[];
    expect(controllers).toContain(StudioFreeAiController);
    expect(providers).toContain(StudioLoraGpuQuotaGuard);
    expect(
      providers.some(
        (provider) =>
          typeof provider === "object" &&
          provider !== null &&
          "provide" in provider &&
          (provider as { provide: unknown }).provide === STUDIO_LORA_GPU_GUARD_CONFIG,
      ),
    ).toBe(true);
  });

  it("resolveLoraGpuGuardConfigFromEnv는 누락·비정상 환경변수에서 Fail-Closed 기본값으로 잠긴다", () => {
    const empty = resolveLoraGpuGuardConfigFromEnv({});
    expect(empty.stage).toBe("verification_only");
    expect(empty.loraEnabledForStage).toBe(false);
    expect(empty.verificationAllowlist).toEqual([]);

    const malformed = resolveLoraGpuGuardConfigFromEnv({
      STUDIO_LORA_DEPLOYMENT_STAGE: "invalid_stage",
      STUDIO_LORA_GPU_ENABLED: "yes",
      STUDIO_LORA_DAILY_HARD_CAP_USD_CENTS: "-500",
      STUDIO_LORA_MONTHLY_HARD_CAP_KRW: "999999999",
    });
    expect(malformed.stage).toBe("verification_only");
    expect(malformed.loraEnabledForStage).toBe(false);
    expect(malformed.globalDailyHardCapUsdCents).toBeUndefined();
    expect(malformed.globalMonthlyHardCapKrw).toBeUndefined();

    const configured = resolveLoraGpuGuardConfigFromEnv({
      STUDIO_LORA_DEPLOYMENT_STAGE: "verification_only",
      STUDIO_LORA_GPU_ENABLED: "true",
      STUDIO_LORA_VERIFICATION_ALLOWLIST: "artist-alpha, artist-beta ",
      STUDIO_LORA_DAILY_HARD_CAP_USD_CENTS: "300",
      STUDIO_LORA_MONTHLY_HARD_CAP_KRW: "50000",
    });
    expect(configured.loraEnabledForStage).toBe(true);
    expect(configured.verificationAllowlist).toEqual(["artist-alpha", "artist-beta"]);
    expect(configured.globalDailyHardCapUsdCents).toBe(300);
    expect(configured.globalMonthlyHardCapKrw).toBe(50_000);
  });

  it("GET /api/studio/ai/lora-quota-status는 초과과금 방어 정책·일간/월간 한도·학습 잠금 상태를 반환하고 허용 목록 ID를 노출하지 않는다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: false,
      verificationAllowlist: ["secret-internal-tester-01"],
    });
    const service = new StudioOpenAiCreativeAssistService(undefined, undefined, guard);
    const controller = new StudioFreeAiController(service, guard);

    const status = controller.loraQuotaStatus();
    expect(status.policyId).toBe("six-layer-fail-closed-zero-overage");
    expect(status.zeroOverageGuarded).toBe(true);
    expect(status.loraTrainingGuarded).toBe(true);
    expect(status.deploymentStage).toBe("verification_only");
    expect(status.loraEnabledForStage).toBe(false);
    expect(status.allowlistEnforced).toBe(true);
    expect(status.verificationAllowlistCount).toBe(1);
    expect(status.fallbackLane).toBe("lane_0_local_lut_free");
    expect(status.limits.globalDailyHardCapUsdCents).toBe(DEFAULT_LORA_GPU_GUARD_CONFIG.globalDailyHardCapUsdCents);
    expect(status.limits.globalDailyHardCapKrw).toBe(DEFAULT_LORA_GPU_GUARD_CONFIG.globalDailyHardCapKrw);
    expect(status.limits.globalMonthlyHardCapUsdCents).toBe(DEFAULT_LORA_GPU_GUARD_CONFIG.globalMonthlyHardCapUsdCents);
    expect(status.limits.globalMonthlyHardCapKrw).toBe(DEFAULT_LORA_GPU_GUARD_CONFIG.globalMonthlyHardCapKrw);
    expect(status.limits.maxFreeStandardQueuePerDay).toBe(5);
    expect(status.limits.maxUserTrainingPer7Days).toBe(1);
    expect(status.budget.circuitBreakerOpen).toBe(false);
    expect(JSON.stringify(status)).not.toContain("secret-internal-tester-01");
  });

  it("POST /api/studio/ai/lora-eligibility는 기본 비활성 단계 차단(503)·미인증/무료 등급 LoRA 차단(403)·표준 큐 일일 5회 한도(429)를 강제한다", () => {
    const guard = new StudioLoraGpuQuotaGuard();
    const service = new StudioOpenAiCreativeAssistService(undefined, undefined, guard);
    const controller = new StudioFreeAiController(service, guard);

    // 1) 기본 비활성 단계에서 LoRA 학습 요청 → 503 Fail-Closed + 로컬 LUT 폴백
    const trainDto = StudioLoraEligibilitySchema.parse({
      workloadKind: "lora_training",
      idempotencyKey: "lora-train-check-0001",
      baseModelId: "flux-1-schnell-apache2",
      estimatedCostUsdCents: 120,
      estimatedCostKrw: 1_700,
      userConfirmedCreditQuote: true,
    });
    const res1 = createResponseMock();
    const blockedStage = controller.loraEligibility("artist-user-1", trainDto, res1.response);
    expect(blockedStage.accepted).toBe(false);
    if (!blockedStage.accepted) {
      expect(blockedStage.code).toBe("LORA_STAGE_DISABLED");
      expect(blockedStage.fallbackLane).toBe("lane_0_local_lut_free");
    }
    expect(res1.status).toHaveBeenCalledWith(503);

    // 2) 무료 계정은 표준 GPU 큐를 하루 5회까지 승인(202)받고 6회차에 차단(429)된다
    for (let i = 1; i <= 5; i += 1) {
      const dto = StudioLoraEligibilitySchema.parse({
        workloadKind: "standard_gpu_queue",
        idempotencyKey: `std-queue-req-000${i}`,
        estimatedCostUsdCents: 0,
        estimatedCostKrw: 0,
        lowSpecStandaloneDevice: true,
      });
      const res = createResponseMock();
      const decision = controller.loraEligibility("artist-free-1", dto, res.response);
      expect(decision.accepted).toBe(true);
      expect(res.status).toHaveBeenCalledWith(202);
    }

    const sixthDto = StudioLoraEligibilitySchema.parse({
      workloadKind: "standard_gpu_queue",
      idempotencyKey: "std-queue-req-0006",
      estimatedCostUsdCents: 0,
      estimatedCostKrw: 0,
      lowSpecStandaloneDevice: true,
    });
    const res6 = createResponseMock();
    const sixth = controller.loraEligibility("artist-free-1", sixthDto, res6.response);
    expect(sixth.accepted).toBe(false);
    if (!sixth.accepted) {
      expect(sixth.code).toBe("STANDARD_QUEUE_DAILY_FREE_CAP_REACHED");
    }
    expect(res6.status).toHaveBeenCalledWith(429);

    // 3) 단계가 활성화되어 있어도 HTTP 경로에서 무료 계정은 LoRA 학습 불가(403) — 클라이언트 등급 위조 원천 봉쇄
    const enabledGuard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-user-1"],
    });
    const enabledController = new StudioFreeAiController(
      new StudioOpenAiCreativeAssistService(undefined, undefined, enabledGuard),
      enabledGuard,
    );
    const res3 = createResponseMock();
    const freeBlocked = enabledController.loraEligibility("artist-user-1", trainDto, res3.response);
    expect(freeBlocked.accepted).toBe(false);
    if (!freeBlocked.accepted) {
      expect(freeBlocked.code).toBe("LORA_VERIFIED_TIER_REQUIRED");
    }
    expect(res3.status).toHaveBeenCalledWith(403);
  });

  it("서비스 evaluateLoraEligibility 경로는 서버 검증 프로 계정·컴플라이언스 충족 시 202 승인 후 멱등 캐시와 7일 한도를 집행한다", () => {
    const nowMs = Date.UTC(2026, 11, 2, 12, 0, 0);
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-verified-pro"],
    });
    const service = new StudioOpenAiCreativeAssistService(undefined, undefined, guard);

    const request: LoraGpuAdmissionRequest = {
      userId: "artist-verified-pro",
      accountTier: "pro_verified",
      upgradedAtMs: nowMs - POST_UPGRADE_COOLDOWN_MS - 60_000,
      workloadKind: "lora_training",
      idempotencyKey: "pro-lora-train-0001",
      baseModelId: "flux-1-schnell-apache2",
      estimatedCostUsdCents: 120,
      estimatedCostKrw: 1_700,
      userConfirmedCreditQuote: true,
      rightsBom: {
        artistOwnsTrainingSamples: true,
        thirdPartyUnauthorizedMaterialExcluded: true,
        licenseId: "artist-original-2026",
        sampleCount: 16,
        manifestSha256: "a".repeat(64),
      },
      encryption: {
        algorithm: "AES-256-GCM",
        kmsKeyId: "kms/toonstudio/artist-verified-pro",
        wrappedDekPresent: true,
        perArtistIsolatedKey: true,
      },
      zdrPolicy: {
        zeroDataRetentionConfirmed: true,
        gpuVramWipeOnExit: true,
        ephemeralDiskPurgeOnExit: true,
        providerTrainingOptOut: true,
      },
    };

    const accepted = service.evaluateLoraEligibility(request, nowMs);
    expect(accepted.accepted).toBe(true);
    if (accepted.accepted) {
      expect(accepted.httpStatus).toBe(202);
      expect(accepted.queueLane).toBe("lane_2_cloud_gpu_priority_lora");
      expect(accepted.zdrVramWipeEnforced).toBe(true);
      expect(accepted.envelopeEncryptionAlgorithm).toBe("AES-256-GCM");
    }
    expect(service.loraQuotaStatus(nowMs).budget.dailySpentUsdCents).toBe(120);

    // DTO는 서버 신뢰 필드(accountTier·userId) 주입 시도를 strict 모드로 즉시 거절한다
    const forged = StudioLoraEligibilitySchema.safeParse({
      workloadKind: "lora_training",
      idempotencyKey: "forged-tier-attempt",
      estimatedCostUsdCents: 100,
      estimatedCostKrw: 1_400,
      accountTier: "enterprise_ip",
    });
    expect(forged.success).toBe(false);
  });
});
