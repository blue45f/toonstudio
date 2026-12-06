import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { StudioCreditCascadeRouter } from "./studio-credit-cascade-router";
import {
  computeCreditBurnRatePlan,
  computePromptCachingMetrics,
  CROSS_MODEL_WORKFLOWS,
  planCrossModelDirectingPipeline,
  StudioCrossModelOptimizer,
  validateCreditBurnRatePlanInput,
  validateCrossModelPipelinePlanInput,
} from "./studio-cross-model-optimizer";

const BASE_NOW_MS = Date.parse("2026-12-06T11:00:00.000Z");

function allCloudPoolsConfiguredEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "production",
    STUDIO_AI_FREE_POOL_ENABLED: "true",
    STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
    STUDIO_AI_FREE_GEMINI_API_KEY: "secret-gemini-key-cross-001",
    STUDIO_AI_FREE_GEMINI_CONFIRMED: "true",
    STUDIO_AI_ANTHROPIC_API_KEY: "secret-anthropic-key-cross-002",
    OPENAI_API_KEY: "secret-openai-key-cross-003",
    STUDIO_AI_FREE_OPENAI_CONFIRMED: "true",
    STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "secret-cloudflare-token-cross-004",
    STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
    STUDIO_AI_FREE_GROQ_API_KEY: "secret-groq-key-cross-005",
    STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
    ...overrides,
  };
}

describe("StudioCrossModelOptimizer — 교차 모델 연출 파이프라인", () => {
  it("4개 웹툰 워크플로에서 3단계 교차 모델(Anthropic → OpenAI → Gemini Vision)과 Anthropic 임시 캐시(70~90% 절감)를 설계한다", () => {
    const env = allCloudPoolsConfiguredEnv();

    for (const workflow of CROSS_MODEL_WORKFLOWS) {
      const plan = planCrossModelDirectingPipeline(
        {
          workflow,
          cutCount: 24,
          asyncBatchEligible: true,
        },
        { env, nowMs: BASE_NOW_MS },
      );

      expect(plan.workflow).toBe(workflow);
      expect(plan.pipelineMode).toBe("full-cross-model-cloud");
      expect(plan.crossModelDiversityCount).toBe(3);
      expect(plan.crossModelDiversityAchieved).toBe(true);
      expect(plan.allStagesTier3Local).toBe(false);
      expect(plan.stages).toHaveLength(3);

      const [stage1, stage2, stage3] = plan.stages;
      expect(stage1.stageId).toBe("creative-directing");
      expect(stage1.resolvedProviderId).toBe("anthropic");
      expect(stage1.resolvedModel).toBe("claude-opus-5-5");
      expect(stage1.promptCaching.enabled).toBe(true);
      expect(stage1.promptCaching.cacheControl).toBe("ephemeral");
      expect(stage1.promptCaching.estimatedCachedInputSavingsPct).toBeGreaterThanOrEqual(70);
      expect(stage1.promptCaching.estimatedCachedInputSavingsPct).toBeLessThanOrEqual(90);

      expect(stage2.stageId).toBe("structural-cross-check");
      expect(stage2.targetModel).toBe("gpt-5.5-pro");
      expect(stage2.resolvedProviderId).toBe("openai");
      expect(stage2.batchApi.enabled).toBe(true);
      expect(stage2.batchApi.discountPct).toBe(50);
      expect(stage2.promptCaching.enabled).toBe(true);

      expect(stage3.stageId).toBe("visual-eyeflow-audit");
      expect(stage3.cascadeTaskKind).toBe("vision");
      expect(stage3.resolvedProviderId).toBe("gemini");
      expect(stage3.resolvedModel).toBe("gemini-3.8-flash");

      expect(plan.optimizationSummary.batchApiDiscountApplied).toBe(true);
      expect(plan.optimizationSummary.combinedEffectiveWorkMultiplier).toBeGreaterThan(3);
      expect(plan.invariants).toMatchObject({
        paidOverageBlocked: true,
        serverLocalhostProhibited: true,
        failClosed: true,
        zeroOverageGuaranteed: true,
        livePaidCallsExecuted: false,
        secretKeysAcceptedOnServer: false,
      });

      const serialized = JSON.stringify(plan);
      expect(serialized).not.toContain("secret-gemini-key-cross-001");
      expect(serialized).not.toContain("secret-anthropic-key-cross-002");
      expect(serialized).not.toContain("secret-openai-key-cross-003");
    }
  });

  it("Tier 1 BYOK 3종 연결 시 단계별 특화 모델(claude-fable-5-2 / gpt-5.5-pro / gemini-2.5-pro)을 자동 매칭한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const plan = planCrossModelDirectingPipeline(
      {
        workflow: "dialogue-localization",
        cutCount: 30,
        targetLanguages: ["ko", "en", "ja"],
        preferFableForCreative: true,
        preferGeminiProVision: true,
        userByokProviders: ["gemini", "openai", "anthropic"],
      },
      { env, nowMs: BASE_NOW_MS },
    );

    expect(plan.pipelineMode).toBe("hybrid-byok-cloud");
    expect(plan.stages[0]).toMatchObject({
      activeTier: "tier1-user-byok",
      resolvedProviderId: "anthropic",
      resolvedModel: "claude-fable-5-2",
      degradedToFallback: false,
    });
    expect(plan.stages[1]).toMatchObject({
      activeTier: "tier1-user-byok",
      resolvedProviderId: "openai",
      resolvedModel: "gpt-5.5-pro",
      degradedToFallback: false,
    });
    expect(plan.stages[2]).toMatchObject({
      activeTier: "tier1-user-byok",
      resolvedProviderId: "gemini",
      resolvedModel: "gemini-2.5-pro",
      degradedToFallback: false,
    });
    // 다국어 현지화 3개 언어 × 30컷 = 90패스로 Stage 2 캐시·배치 배수가 높게 나온다.
    expect(plan.stages[1].promptCaching.passCount).toBe(90);
    expect(plan.stages[1].effectiveWorkMultiplier).toBeGreaterThanOrEqual(4);
  });

  it("StudioCreditCascadeRouter의 실시간 소진 원장을 공유해 Anthropic 소진 시 다음 Tier 2 풀로 자동 페일오버한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const router = new StudioCreditCascadeRouter();
    const optimizer = new StudioCrossModelOptimizer(router);

    router.markExhaustedUntilUtcMidnight("anthropic", "http_402", BASE_NOW_MS);

    const plan = optimizer.planCrossModelDirectingPipeline(
      { workflow: "episode-directing", cutCount: 20 },
      { env, nowMs: BASE_NOW_MS },
    );

    expect(plan.pipelineMode).toBe("degraded-cloud-cascade");
    expect(plan.stages[0].degradedToFallback).toBe(true);
    expect(plan.stages[0].fallbackFromProvider).toBe("anthropic");
    expect(plan.stages[0].resolvedProviderId).toBe("gemini");
    expect(plan.stages[0].fallbackReasonKo).toContain("http_402");
    expect(plan.stages[1].resolvedProviderId).toBe("openai");
    expect(plan.stages[2].resolvedProviderId).toBe("gemini");
  });

  it("원고 보호 모드(allowTrainingProviders: false)에서는 학습 비사용 풀(anthropic · cloudflare · groq vision)만 교차 배치한다", () => {
    const env = allCloudPoolsConfiguredEnv({
      STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: undefined,
    });
    const plan = planCrossModelDirectingPipeline(
      { workflow: "cut-continuity-qa", cutCount: 16 },
      { env, nowMs: BASE_NOW_MS },
    );

    expect(plan.stages[0].resolvedProviderId).toBe("anthropic");
    expect(plan.stages[1].resolvedProviderId).toBe("cloudflare");
    expect(plan.stages[1].degradedToFallback).toBe(true);
    expect(plan.stages[2].resolvedProviderId).toBe("groq");
    expect(plan.stages[2].degradedToFallback).toBe(true);
    expect(plan.crossModelDiversityCount).toBe(3);
    expect(plan.crossModelDiversityAchieved).toBe(true);
  });

  it("모든 클라우드 풀이 소진·차단되면 서버 localhost 호출 없이 Tier 3 클라이언트 로컬 GPU(webgpu/ollama/comfyui) 핸드오프를 반환한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const plan = planCrossModelDirectingPipeline(
      {
        workflow: "promo-storyboard",
        exhaustedProviders: ["anthropic", "openai", "gemini", "cloudflare", "groq"],
        localGpu: {
          webGpuAvailable: true,
          ollamaReachableFromClient: true,
          comfyUiReachableFromClient: true,
          vramGb: 16,
        },
      },
      { env, nowMs: BASE_NOW_MS },
    );

    expect(plan.pipelineMode).toBe("tier3-local-gpu-handoff");
    expect(plan.allStagesTier3Local).toBe(true);
    expect(plan.stages.every((stage) => stage.activeTier === "tier3-local-gpu")).toBe(true);
    expect(plan.stages.every((stage) => stage.executionSide === "client-direct")).toBe(true);
    expect(plan.stages.every((stage) => stage.localGpuHandoff.serverLocalhostProhibited)).toBe(true);
    expect(plan.localGpuHandoff).toMatchObject({
      activated: true,
      executionSide: "client-direct",
      serverLocalhostProhibited: true,
      clientDirectLanes: ["webgpu", "ollama", "comfyui", "deterministic-local-coach"],
    });
    expect(plan.invariants.paidOverageBlocked).toBe(true);
    expect(plan.invariants.serverLocalhostProhibited).toBe(true);
  });

  it("프롬프트 캐싱 경계 조건(비활성·최소 토큰 미달·단발 콜드 패스·웜 캐시)을 정직하게 계산한다", () => {
    const belowThreshold = computePromptCachingMetrics({
      providerId: "anthropic",
      tier: "tier2-cloud-pool",
      resolvedModel: "claude-opus-5-5",
      promptCachingEnabled: true,
      sharedPrefixTokens: 900,
      perPassDynamicTokens: 500,
      passCount: 20,
      warmCache: false,
      cachedArtifactsKo: ["요약"],
    });
    expect(belowThreshold.eligible).toBe(false);
    expect(belowThreshold.estimatedCachedInputSavingsPct).toBe(0);

    const singleCold = computePromptCachingMetrics({
      providerId: "anthropic",
      tier: "tier2-cloud-pool",
      resolvedModel: "claude-opus-5-5",
      promptCachingEnabled: true,
      sharedPrefixTokens: 10_000,
      perPassDynamicTokens: 800,
      passCount: 1,
      warmCache: false,
      cachedArtifactsKo: ["스토리 바이블"],
    });
    expect(singleCold.eligible).toBe(false);
    expect(singleCold.estimatedCachedInputSavingsPct).toBe(0);

    const singleWarm = computePromptCachingMetrics({
      providerId: "anthropic",
      tier: "tier2-cloud-pool",
      resolvedModel: "claude-opus-5-5",
      promptCachingEnabled: true,
      sharedPrefixTokens: 10_000,
      perPassDynamicTokens: 800,
      passCount: 1,
      warmCache: true,
      cachedArtifactsKo: ["스토리 바이블"],
    });
    expect(singleWarm.eligible).toBe(true);
    expect(singleWarm.cacheControl).toBe("ephemeral");
    expect(singleWarm.estimatedCachedInputSavingsPct).toBe(90);

    const disabled = computePromptCachingMetrics({
      providerId: "anthropic",
      tier: "tier2-cloud-pool",
      resolvedModel: "claude-opus-5-5",
      promptCachingEnabled: false,
      sharedPrefixTokens: 10_000,
      perPassDynamicTokens: 800,
      passCount: 20,
      warmCache: false,
      cachedArtifactsKo: ["스토리 바이블"],
    });
    expect(disabled.enabled).toBe(false);
    expect(disabled.cacheControl).toBe("none");
  });
});

describe("StudioCrossModelOptimizer — 만료 인지 크레딧 소진·배치 배수 최적화", () => {
  it("일일 무료 → 월말 소멸 구독(Batch+Caching 4x~10x) → 12개월 이월 → 선불 보존 순서를 엄격히 보장하고 구체적 배치 작업을 제안한다", () => {
    const plan = computeCreditBurnRatePlan(
      {
        episodeBacklogCount: 6,
        cutsPerEpisode: 24,
        targetLanguages: ["en", "ja"],
        buckets: [
          {
            serviceId: "meshy-prepaid-3d",
            labelKo: "Meshy 선불 3D 크레딧",
            provider: "meshy",
            resetPolicy: "prepaid-balance",
            unitKind: "credits",
            totalUsdOrUnits: 4_000,
            usedUsdOrUnits: 500,
            daysRemainingInCycle: 365,
          },
          {
            serviceId: "google-ai-studio-annual",
            labelKo: "Google AI Studio 12개월 이월 크레딧",
            provider: "gemini",
            resetPolicy: "annual-rollover",
            unitKind: "usd",
            totalUsdOrUnits: 300,
            usedUsdOrUnits: 20,
            daysRemainingInCycle: 300,
          },
          {
            serviceId: "claude-max-ultra-monthly",
            labelKo: "Claude Max-Ultra 월간 크레딧",
            provider: "anthropic",
            resetPolicy: "monthly-expiring",
            unitKind: "usd",
            totalUsdOrUnits: 200,
            usedUsdOrUnits: 30,
            daysRemainingInCycle: 8,
          },
          {
            serviceId: "gpt-pro-monthly-292",
            labelKo: "OpenAI GPT 월간 크레딧 ($292)",
            provider: "openai",
            resetPolicy: "monthly-expiring",
            unitKind: "usd",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 42,
            daysRemainingInCycle: 4,
          },
          {
            serviceId: "gemini-free-daily",
            labelKo: "Gemini 무료 일일 할당량",
            provider: "gemini",
            resetPolicy: "daily-free",
            unitKind: "requests",
            totalUsdOrUnits: 250,
            usedUsdOrUnits: 40,
            daysRemainingInCycle: 1,
          },
        ],
      },
      { nowMs: BASE_NOW_MS },
    );

    expect(plan.burnOrderServiceIds).toEqual([
      "gemini-free-daily",
      "gpt-pro-monthly-292",
      "claude-max-ultra-monthly",
      "google-ai-studio-annual",
      "meshy-prepaid-3d",
    ]);
    expect(plan.allBucketsCutoffBlocked).toBe(false);
    expect(plan.zeroOverageFallbackAction).toBe("continue-ranked-cloud-burn");

    const byId = new Map(plan.rankedBuckets.map((bucket) => [bucket.serviceId, bucket]));
    const gptBucket = byId.get("gpt-pro-monthly-292")!;
    const claudeBucket = byId.get("claude-max-ultra-monthly")!;
    const meshyBucket = byId.get("meshy-prepaid-3d")!;

    // 90% 안전 차단선 계산 검증: $292 × 0.90 = $262.80, $262.80 - $42 = $220.80
    expect(gptBucket.safeCeilingUsdOrUnits).toBe(262.8);
    expect(gptBucket.safeRemainingUsdOrUnits).toBe(220.8);
    expect(gptBucket.reservedSafetyBufferUsdOrUnits).toBe(29.2);
    expect(gptBucket.expirationRisk).toBe("critical");
    expect(gptBucket.leverage.batchApiDiscountPct).toBe(50);
    expect(gptBucket.leverage.effectiveWorkMultiplier).toBeGreaterThanOrEqual(4);
    expect(gptBucket.leverage.effectiveWorkMultiplier).toBeLessThanOrEqual(10);

    // Claude: 90% 프롬프트 캐싱 + 50% Batch API → 4x~10x 레버리지
    expect(claudeBucket.safeCeilingUsdOrUnits).toBe(180);
    expect(claudeBucket.safeRemainingUsdOrUnits).toBe(150);
    expect(claudeBucket.leverage.promptCacheDiscountPct).toBe(90);
    expect(claudeBucket.leverage.effectiveWorkMultiplier).toBeGreaterThanOrEqual(4);
    expect(claudeBucket.leverage.effectiveWorkMultiplier).toBeLessThanOrEqual(10);

    // Meshy 선불 크레딧은 보존 대상 (일일 소진 권장치 0)
    expect(meshyBucket.expirationRisk).toBe("preserve");
    expect(meshyBucket.recommendedDailyBurnUsdOrUnits).toBe(0);

    // 권장 비동기 배치 작업 검증
    const jobKinds = plan.recommendedBatchJobs.map((job) => job.jobKind);
    expect(jobKinds).toEqual(
      expect.arrayContaining([
        "cut-visual-eyeflow-qa-batch",
        "episode-multilingual-localization-batch",
        "story-bible-continuity-audit-batch",
        "promo-storyboard-variation-batch",
        "prepaid-3d-asset-preserve-policy",
      ]),
    );

    // 배치 작업 할당 합계가 어떤 버킷의 safeRemaining도 넘지 않는다.
    const allocatedPerService = new Map<string, number>();
    for (const job of plan.recommendedBatchJobs) {
      allocatedPerService.set(
        job.assignedServiceId,
        (allocatedPerService.get(job.assignedServiceId) ?? 0) + job.allocatedBudgetUsdOrUnits,
      );
    }
    for (const [serviceId, totalAllocated] of allocatedPerService.entries()) {
      const bucket = byId.get(serviceId)!;
      expect(totalAllocated).toBeLessThanOrEqual(bucket.safeRemainingUsdOrUnits + 0.01);
    }
    expect(
      plan.recommendedBatchJobs.find((job) => job.jobKind === "prepaid-3d-asset-preserve-policy")
        ?.allocatedBudgetUsdOrUnits,
    ).toBe(0);
    expect(plan.summary.expiringMonthlyEffectiveWorkValueUsd).toBeGreaterThan(
      plan.summary.expiringMonthlySafeRemainingUsd * 4,
    );
  });

  it("safetyCutoffRatio(90% 기본 또는 개별 지정)에 도달한 버킷은 0점 차단하고, 전체 차단 시 로컬 GPU 폴백을 안내한다", () => {
    const partialBlocked = computeCreditBurnRatePlan(
      {
        buckets: [
          {
            serviceId: "gpt-at-90-cutoff",
            provider: "openai",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 262.8, // 정확히 90% 도달
            daysRemainingInCycle: 2,
          },
          {
            serviceId: "claude-custom-85-cutoff",
            provider: "anthropic",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 100,
            usedUsdOrUnits: 86, // 85% 초과
            daysRemainingInCycle: 5,
            safetyCutoffRatio: 0.85,
          },
          {
            serviceId: "google-annual-safe",
            provider: "gemini",
            resetPolicy: "annual-rollover",
            totalUsdOrUnits: 300,
            usedUsdOrUnits: 10,
            daysRemainingInCycle: 250,
          },
        ],
      },
      { nowMs: BASE_NOW_MS },
    );

    expect(partialBlocked.burnOrderServiceIds).toEqual(["google-annual-safe"]);
    expect(partialBlocked.cutoffBlockedBucketCount).toBe(2);
    expect(partialBlocked.rankedBuckets[1]).toMatchObject({
      cutoffBlocked: true,
      priorityScore: 0,
      safeRemainingUsdOrUnits: 0,
      recommendedDailyBurnUsdOrUnits: 0,
      expirationRisk: "cutoff-blocked",
    });

    const allBlocked = computeCreditBurnRatePlan(
      {
        buckets: [
          {
            serviceId: "gpt-exhausted",
            provider: "openai",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 270,
            daysRemainingInCycle: 0,
          },
        ],
      },
      { nowMs: BASE_NOW_MS },
    );
    expect(allBlocked.allBucketsCutoffBlocked).toBe(true);
    expect(allBlocked.recommendedBatchJobs).toEqual([]);
    expect(allBlocked.zeroOverageFallbackAction).toBe("tier3-client-local-gpu");
    expect(allBlocked.invariants.zeroOverageGuaranteed).toBe(true);
  });

  it("daysRemainingInCycle가 0인 만료 당일에도 NaN/Infinity 없이 최대 긴급도로 안전 계산한다", () => {
    const plan = computeCreditBurnRatePlan(
      {
        buckets: [
          {
            serviceId: "claude-last-day",
            provider: "anthropic",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 100,
            usedUsdOrUnits: 20,
            daysRemainingInCycle: 0,
          },
        ],
      },
      { nowMs: BASE_NOW_MS },
    );
    const bucket = plan.rankedBuckets[0]!;
    expect(Number.isFinite(bucket.priorityScore)).toBe(true);
    expect(Number.isFinite(bucket.recommendedDailyBurnUsdOrUnits)).toBe(true);
    expect(bucket.recommendedDailyBurnUsdOrUnits).toBe(70);
    expect(bucket.expirationRisk).toBe("critical");
  });
});

describe("StudioCrossModelOptimizer — 입력 경계 검증 및 비밀 키 차단", () => {
  it("정상 토큰 수 필드(storyBibleTokens 등)는 허용하고 비밀 키 필드·비밀 값·초과 안전선은 즉시 400 차단한다", () => {
    const validPipeline = validateCrossModelPipelinePlanInput({
      workflow: "episode-directing",
      cutCount: 24,
      sharedContext: {
        storyBibleTokens: 8_000,
        characterSheetTokens: 3_000,
        glossaryOrStyleTokens: 1_500,
        perCutDynamicTokens: 700,
        warmCache: false,
      },
    });
    expect(validPipeline.sharedContext?.storyBibleTokens).toBe(8_000);

    // 비밀 키 필드 차단
    expect(() =>
      validateCrossModelPipelinePlanInput({
        workflow: "episode-directing",
        apiKey: "sk-ant-secret-must-block",
      }),
    ).toThrow(BadRequestException);

    // 중첩 비밀 키 필드 차단
    expect(() =>
      validateCreditBurnRatePlanInput({
        buckets: [
          {
            serviceId: "openai-monthly",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 10,
            daysRemainingInCycle: 10,
            apiToken: "leaked-token",
          },
        ],
      }),
    ).toThrow(BadRequestException);

    // 문자열 값 안에 비밀 키가 섞인 경우도 차단
    expect(() =>
      validateCreditBurnRatePlanInput({
        buckets: [
          {
            serviceId: "openai-monthly",
            labelKo: "sk-proj-1234567890abcdef",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 10,
            daysRemainingInCycle: 10,
          },
        ],
      }),
    ).toThrow(BadRequestException);

    // 95% 초과 safetyCutoffRatio 차단 (₩0 초과 과금 보장)
    expect(() =>
      validateCreditBurnRatePlanInput({
        buckets: [
          {
            serviceId: "openai-monthly",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 292,
            usedUsdOrUnits: 10,
            daysRemainingInCycle: 10,
            safetyCutoffRatio: 1,
          },
        ],
      }),
    ).toThrow(BadRequestException);

    // 중복 serviceId 차단
    expect(() =>
      validateCreditBurnRatePlanInput({
        buckets: [
          {
            serviceId: "dup-bucket",
            resetPolicy: "daily-free",
            totalUsdOrUnits: 100,
            usedUsdOrUnits: 0,
            daysRemainingInCycle: 1,
          },
          {
            serviceId: "DUP-BUCKET",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 100,
            usedUsdOrUnits: 0,
            daysRemainingInCycle: 10,
          },
        ],
      }),
    ).toThrow(BadRequestException);
  });
});
