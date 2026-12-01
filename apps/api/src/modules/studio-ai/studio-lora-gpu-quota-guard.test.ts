import { describe, expect, it } from "vitest";

import {
  COMMERCIAL_CLEARED_LORA_BASE_MODELS,
  POST_UPGRADE_COOLDOWN_MS,
  StudioLoraGpuQuotaGuard,
  type LoraGpuAdmissionRequest,
} from "./studio-lora-gpu-quota-guard";

const NOW_MS = Date.UTC(2026, 11, 2, 12, 0, 0);
const MATURE_UPGRADE_MS = NOW_MS - POST_UPGRADE_COOLDOWN_MS - 60_000;
const VALID_MANIFEST_SHA256 = "a".repeat(64);

function validLoraRequest(
  overrides: Partial<LoraGpuAdmissionRequest> = {},
): LoraGpuAdmissionRequest {
  return {
    userId: "artist-verified-01",
    accountTier: "pro_verified",
    upgradedAtMs: MATURE_UPGRADE_MS,
    workloadKind: "lora_training",
    idempotencyKey: "lora-train-idem-0001",
    baseModelId: "flux-1-schnell-apache2",
    estimatedCostUsdCents: 120,
    estimatedCostKrw: 1_700,
    creditQuote: 60,
    userConfirmedCreditQuote: true,
    rightsBom: {
      artistOwnsTrainingSamples: true,
      thirdPartyUnauthorizedMaterialExcluded: true,
      licenseId: "artist-original-copyright-2026",
      sampleCount: 16,
      manifestSha256: VALID_MANIFEST_SHA256,
    },
    encryption: {
      algorithm: "AES-256-GCM",
      kmsKeyId: "kms-artist-vault-key-001",
      wrappedDekPresent: true,
      perArtistIsolatedKey: true,
    },
    zdrPolicy: {
      zeroDataRetentionConfirmed: true,
      gpuVramWipeOnExit: true,
      ephemeralDiskPurgeOnExit: true,
      providerTrainingOptOut: true,
    },
    ...overrides,
  };
}

describe("StudioLoraGpuQuotaGuard (6중 Fail-Closed 과금 방어)", () => {
  it("Layer 1: 기본 verification_only 미활성 상태 및 미등록 계정은 GPU 큐 진입 전 Fail-Closed 차단한다", () => {
    const defaultGuard = new StudioLoraGpuQuotaGuard();
    const disabled = defaultGuard.admitGpuJob(validLoraRequest(), NOW_MS);
    expect(disabled.accepted).toBe(false);
    if (!disabled.accepted) {
      expect(disabled.httpStatus).toBe(503);
      expect(disabled.code).toBe("LORA_STAGE_DISABLED");
      expect(disabled.fallbackLane).toBe("lane_0_local_lut_free");
    }

    const enabledGuard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-verified-01"],
    });
    const unlisted = enabledGuard.admitGpuJob(
      validLoraRequest({ userId: "artist-not-allowlisted", idempotencyKey: "idem-unlisted-01" }),
      NOW_MS,
    );
    expect(unlisted.accepted).toBe(false);
    if (!unlisted.accepted) {
      expect(unlisted.httpStatus).toBe(403);
      expect(unlisted.code).toBe("LORA_VERIFICATION_ALLOWLIST_REQUIRED");
    }
    expect(enabledGuard.getGlobalBudgetSnapshot(NOW_MS).dailySpentUsdCents).toBe(0);
  });

  it("Layer 2: 익명·무료 계정의 LoRA 우회 시도를 GPU 큐·예산 접근 전에 403으로 즉시 차단한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "production_open",
      loraEnabledForStage: true,
    });

    for (const tier of ["guest", "free"] as const) {
      const denied = guard.admitGpuJob(
        validLoraRequest({
          userId: `user-${tier}`,
          accountTier: tier,
          idempotencyKey: `idem-bypass-${tier}-01`,
        }),
        NOW_MS,
      );
      expect(denied.accepted).toBe(false);
      if (!denied.accepted) {
        expect(denied.httpStatus).toBe(403);
        expect(denied.code).toBe("LORA_VERIFIED_TIER_REQUIRED");
        expect(denied.fallbackLane).toBe("lane_0_local_lut_free");
      }
    }
    expect(guard.getGlobalBudgetSnapshot(NOW_MS).activeGlobalLoraJobs).toBe(0);
    expect(guard.getGlobalBudgetSnapshot(NOW_MS).dailySpentUsdCents).toBe(0);
  });

  it("Layer 2: 일회성 악용 계정(유료 승격 24시간 미만)의 LoRA 학습 스팸을 403 쿨다운으로 차단한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["throwaway-pro-01"],
    });

    const tooFresh = guard.admitGpuJob(
      validLoraRequest({
        userId: "throwaway-pro-01",
        upgradedAtMs: NOW_MS - 2 * 60 * 60 * 1_000, // 승격 후 2시간
        idempotencyKey: "idem-throwaway-01",
      }),
      NOW_MS,
    );
    expect(tooFresh.accepted).toBe(false);
    if (!tooFresh.accepted) {
      expect(tooFresh.httpStatus).toBe(403);
      expect(tooFresh.code).toBe("LORA_POST_UPGRADE_COOLDOWN_ACTIVE");
      expect(tooFresh.retryAfterSeconds).toBeGreaterThan(20 * 3600);
    }

    const missingTimestamp = guard.admitGpuJob(
      validLoraRequest({
        userId: "throwaway-pro-01",
        upgradedAtMs: null,
        idempotencyKey: "idem-throwaway-02",
      }),
      NOW_MS,
    );
    expect(missingTimestamp.accepted).toBe(false);
    if (!missingTimestamp.accepted) {
      expect(missingTimestamp.httpStatus).toBe(403);
      expect(missingTimestamp.code).toBe("LORA_POST_UPGRADE_COOLDOWN_ACTIVE");
    }
  });

  it("Layer 2 저사양 단독 구제: 무료·게스트 사용자는 Lane 1 표준 큐를 일 5회까지 202로 이용하고 6회째 깔끔히 상한 적용된다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: false, // LoRA가 꺼져 있어도 저사양 표준 큐 구제는 동작해야 함
    });

    for (let i = 1; i <= 5; i += 1) {
      const ok = guard.admitGpuJob(
        {
          userId: "low-spec-guest-01",
          accountTier: "guest",
          workloadKind: "standard_gpu_queue",
          idempotencyKey: `lowspec-std-000${i}`,
          estimatedCostUsdCents: 2,
          estimatedCostKrw: 30,
          lowSpecStandaloneDevice: true,
        },
        NOW_MS + i * 1_000,
      );
      expect(ok.accepted).toBe(true);
      if (ok.accepted) {
        expect(ok.httpStatus).toBe(202);
        expect(ok.queueLane).toBe("lane_1_cloud_gpu_standard_queue");
        expect(ok.remainingFreeStandardQueueToday).toBe(5 - i);
      }
    }

    const sixth = guard.admitGpuJob(
      {
        userId: "low-spec-guest-01",
        accountTier: "guest",
        workloadKind: "standard_gpu_queue",
        idempotencyKey: "lowspec-std-0006",
        estimatedCostUsdCents: 2,
        estimatedCostKrw: 30,
        lowSpecStandaloneDevice: true,
      },
      NOW_MS + 10_000,
    );
    expect(sixth.accepted).toBe(false);
    if (!sixth.accepted) {
      expect(sixth.httpStatus).toBe(429);
      expect(sixth.code).toBe("STANDARD_QUEUE_DAILY_FREE_CAP_REACHED");
      expect(sixth.fallbackLane).toBe("lane_0_local_lut_free");
    }
  });

  it("Layer 3: 사용자별 7일당 학습 1회, 동시 학습 1건, 검증 단계 일일 추론 50회 한도를 엄격히 적용한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-verified-01"],
      globalDailyHardCapUsdCents: 10_000,
      globalDailyHardCapKrw: 140_000,
      globalMonthlyHardCapUsdCents: 50_000,
      globalMonthlyHardCapKrw: 700_000,
    });

    const firstTrain = guard.admitGpuJob(validLoraRequest({ idempotencyKey: "train-wk-01" }), NOW_MS);
    expect(firstTrain.accepted).toBe(true);

    // 동시 학습 2건째 차단
    const concurrentTrain = guard.admitGpuJob(
      validLoraRequest({ idempotencyKey: "train-wk-02" }),
      NOW_MS + 1_000,
    );
    expect(concurrentTrain.accepted).toBe(false);
    if (!concurrentTrain.accepted) {
      expect(concurrentTrain.httpStatus).toBe(429);
      expect(concurrentTrain.code).toBe("LORA_USER_CONCURRENT_TRAINING_LIMIT");
    }

    // 작업 종료 후에도 7일 이내 재학습 차단
    if (firstTrain.accepted) guard.completeJob(firstTrain.jobId);
    const secondWeekly = guard.admitGpuJob(
      validLoraRequest({ idempotencyKey: "train-wk-03" }),
      NOW_MS + 2 * 24 * 60 * 60 * 1_000,
    );
    expect(secondWeekly.accepted).toBe(false);
    if (!secondWeekly.accepted) {
      expect(secondWeekly.httpStatus).toBe(429);
      expect(secondWeekly.code).toBe("LORA_USER_WEEKLY_TRAINING_LIMIT");
    }

    // 검증 단계 일일 추론 50회 통과 후 51회째 차단
    for (let i = 1; i <= 50; i += 1) {
      const res = guard.admitGpuJob(
        validLoraRequest({
          workloadKind: "lora_inference",
          idempotencyKey: `infer-day-${String(i).padStart(3, "0")}`,
          estimatedCostUsdCents: 5,
          estimatedCostKrw: 70,
        }),
        NOW_MS + i * 500,
      );
      expect(res.accepted).toBe(true);
      if (res.accepted) guard.completeJob(res.jobId);
    }

    const fiftyFirst = guard.admitGpuJob(
      validLoraRequest({
        workloadKind: "lora_inference",
        idempotencyKey: "infer-day-051",
        estimatedCostUsdCents: 5,
        estimatedCostKrw: 70,
      }),
      NOW_MS + 60_000,
    );
    expect(fiftyFirst.accepted).toBe(false);
    if (!fiftyFirst.accepted) {
      expect(fiftyFirst.httpStatus).toBe(429);
      expect(fiftyFirst.code).toBe("LORA_USER_DAILY_INFERENCE_LIMIT");
    }
  });

  it("Layer 4: 전역 일간/월간 하드 예산 상한 초과 직전에 503 Fail-Closed 서킷 브레이커를 작동한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-verified-01", "artist-verified-02"],
      globalDailyHardCapUsdCents: 200,
      globalDailyHardCapKrw: 3_000,
      globalMonthlyHardCapUsdCents: 500,
      globalMonthlyHardCapKrw: 7_000,
    });

    const first = guard.admitGpuJob(
      validLoraRequest({
        userId: "artist-verified-01",
        idempotencyKey: "budget-job-001",
        estimatedCostUsdCents: 150,
        estimatedCostKrw: 2_000,
      }),
      NOW_MS,
    );
    expect(first.accepted).toBe(true);

    // 150 + 100 = 250 > 200 cents -> 초과 전에 즉시 차단
    const tripped = guard.admitGpuJob(
      validLoraRequest({
        userId: "artist-verified-02",
        idempotencyKey: "budget-job-002",
        estimatedCostUsdCents: 100,
        estimatedCostKrw: 1_500,
      }),
      NOW_MS + 2_000,
    );
    expect(tripped.accepted).toBe(false);
    if (!tripped.accepted) {
      expect(tripped.httpStatus).toBe(503);
      expect(tripped.code).toBe("LORA_GLOBAL_BUDGET_CIRCUIT_OPEN");
      expect(tripped.circuitBreakerTripped).toBe(true);
      expect(tripped.fallbackLane).toBe("lane_0_local_lut_free");
    }
    expect(guard.getGlobalBudgetSnapshot(NOW_MS).dailySpentUsdCents).toBe(150);
  });

  it("Layer 5: 중복 클릭 멱등성 재전송 시 기존 202 영수증을 재사용하고, 변조 재사용은 409, 전역 동시성 >2는 503 차단한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-a", "artist-b", "artist-c"],
      maxGlobalConcurrentLoraJobs: 2,
      globalDailyHardCapUsdCents: 5_000,
      globalDailyHardCapKrw: 70_000,
    });

    const first = guard.admitGpuJob(
      validLoraRequest({ userId: "artist-a", idempotencyKey: "double-click-001" }),
      NOW_MS,
    );
    expect(first.accepted).toBe(true);
    if (!first.accepted) return;

    // 동일 키·동일 페이로드 재클릭 -> 중복 과금 없이 기존 영수증 반환
    const replay = guard.admitGpuJob(
      validLoraRequest({ userId: "artist-a", idempotencyKey: "double-click-001" }),
      NOW_MS + 200,
    );
    expect(replay.accepted).toBe(true);
    if (replay.accepted) {
      expect(replay.jobId).toBe(first.jobId);
      expect(replay.replayedFromIdempotencyCache).toBe(true);
    }
    expect(guard.getGlobalBudgetSnapshot(NOW_MS).dailySpentUsdCents).toBe(120);

    // 동일 키 + 변조 페이로드 -> 409 Conflict
    const conflict = guard.admitGpuJob(
      validLoraRequest({
        userId: "artist-a",
        idempotencyKey: "double-click-001",
        estimatedCostUsdCents: 240,
      }),
      NOW_MS + 300,
    );
    expect(conflict.accepted).toBe(false);
    if (!conflict.accepted) {
      expect(conflict.httpStatus).toBe(409);
      expect(conflict.code).toBe("IDEMPOTENCY_KEY_PAYLOAD_CONFLICT");
    }

    // 2번째 전역 동시 작업 승인, 3번째는 <=2 상한으로 503 차단
    const second = guard.admitGpuJob(
      validLoraRequest({ userId: "artist-b", idempotencyKey: "concurrent-b-001" }),
      NOW_MS + 400,
    );
    expect(second.accepted).toBe(true);

    const third = guard.admitGpuJob(
      validLoraRequest({ userId: "artist-c", idempotencyKey: "concurrent-c-001" }),
      NOW_MS + 500,
    );
    expect(third.accepted).toBe(false);
    if (!third.accepted) {
      expect(third.httpStatus).toBe(503);
      expect(third.code).toBe("LORA_GLOBAL_CONCURRENCY_CAP_REACHED");
      expect(third.fallbackLane).toBe("lane_0_local_lut_free");
    }
  });

  it("Layer 6: 비상업 베이스 모델·권리 BOM 누락·AES-256-GCM 누락·ZDR 증적 누락을 모두 403 차단하고, 정상 요청만 202 승인한다", () => {
    const guard = new StudioLoraGpuQuotaGuard({
      stage: "verification_only",
      loraEnabledForStage: true,
      verificationAllowlist: ["artist-verified-01"],
    });

    expect(COMMERCIAL_CLEARED_LORA_BASE_MODELS.has("flux-1-schnell-apache2")).toBe(true);

    const badBase = guard.admitGpuJob(
      validLoraRequest({ baseModelId: "flux-1-dev-noncommercial", idempotencyKey: "bad-base-001" }),
      NOW_MS,
    );
    expect(badBase.accepted).toBe(false);
    if (!badBase.accepted) expect(badBase.code).toBe("LORA_BASE_MODEL_NOT_COMMERCIALLY_CLEARED");

    const badBom = guard.admitGpuJob(
      validLoraRequest({
        idempotencyKey: "bad-bom-001",
        rightsBom: {
          artistOwnsTrainingSamples: false,
          thirdPartyUnauthorizedMaterialExcluded: true,
          licenseId: "artist-original-copyright-2026",
          sampleCount: 16,
          manifestSha256: VALID_MANIFEST_SHA256,
        },
      }),
      NOW_MS,
    );
    expect(badBom.accepted).toBe(false);
    if (!badBom.accepted) expect(badBom.code).toBe("LORA_RIGHTS_BOM_ATTESTATION_REQUIRED");

    const badEnc = guard.admitGpuJob(
      validLoraRequest({
        idempotencyKey: "bad-enc-001",
        encryption: {
          algorithm: "AES-128-CBC",
          kmsKeyId: "kms-artist-vault-key-001",
          wrappedDekPresent: true,
          perArtistIsolatedKey: true,
        },
      }),
      NOW_MS,
    );
    expect(badEnc.accepted).toBe(false);
    if (!badEnc.accepted) expect(badEnc.code).toBe("LORA_ENVELOPE_ENCRYPTION_REQUIRED");

    const badZdr = guard.admitGpuJob(
      validLoraRequest({
        idempotencyKey: "bad-zdr-001",
        zdrPolicy: {
          zeroDataRetentionConfirmed: true,
          gpuVramWipeOnExit: false,
          ephemeralDiskPurgeOnExit: true,
          providerTrainingOptOut: true,
        },
      }),
      NOW_MS,
    );
    expect(badZdr.accepted).toBe(false);
    if (!badZdr.accepted) expect(badZdr.code).toBe("LORA_ZDR_ATTESTATION_REQUIRED");

    expect(guard.getGlobalBudgetSnapshot(NOW_MS).dailySpentUsdCents).toBe(0);

    const accepted = guard.admitGpuJob(validLoraRequest({ idempotencyKey: "ok-async-202" }), NOW_MS);
    expect(accepted.accepted).toBe(true);
    if (accepted.accepted) {
      expect(accepted.httpStatus).toBe(202);
      expect(accepted.pollUrl).toContain(accepted.jobId);
      expect(accepted.zdrVramWipeEnforced).toBe(true);
      expect(accepted.envelopeEncryptionAlgorithm).toBe("AES-256-GCM");
    }
  });
});
